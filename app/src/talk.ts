import { claudeArgs, parseClaude } from "./ai/claude";
import type { AiEvent } from "./ai/events";
import type { Backend } from "./backend";
import { AI_CMD, WRITES, type Ai, type Role } from "./roles";
import type { Room } from "./rooms";

/** 지금 답하고 있는 AI. text는 지금까지 흘러나온 글, tool은 마지막으로 쓴 도구. */
export type Live = { runId: string; ai: Ai; role: Role; text: string; tool: string | null };
/** 답을 받지 못한 까닭. */
export type Problem = "auth" | "limit" | "failed";
export type TalkState = { live: Live | null; problem: Problem | null };

const IDLE: TalkState = { live: null, problem: null };
const join = (parts: string[]) => parts.filter((s) => s.trim()).join("\n\n");

/**
 * 방의 대화를 진행한다. 사용자의 말을 남기고, 팀장 AI를 띄워 답을 흘려 받고, 끝나면 답을 남긴다.
 * 방마다 한 번에 하나만 돈다. 답하는 상태가 바뀌면 onChange(방, "live"), 남은 말이 늘면 onChange(방, "log")를 부른다.
 */
export function createTalk(backend: Backend, onChange: (roomId: string, what: "live" | "log") => void) {
  const states = new Map<string, TalkState>();
  const stopped = new Set<string>();
  const set = (roomId: string, s: TalkState) => {
    states.set(roomId, s);
    onChange(roomId, "live");
  };

  async function turn(room: Room, role: Role, prompt: string, resume: string | null, live: Live) {
    const blocks: string[] = [];
    let partial = "";
    let session: string | null = null;
    let fail: "auth" | "other" | null = null;
    let limit = false;
    let done: Extract<AiEvent, { kind: "done" }> | null = null;
    let error: string | null = null;
    const show = (change: Partial<Live>) => set(room.id, { live: Object.assign(live, change), problem: null });
    const args = claudeArgs({ resume, write: WRITES.includes(role), level: room.levels[role] });
    try {
      // 띄우기도 전에 멈췄으면 띄우지 않는다.
      if (stopped.has(room.id)) throw "cancelled";
      await backend.runCli({ runId: live.runId, cmd: AI_CMD[live.ai], args, prompt, cwd: room.folder }, (line) => {
        for (const e of parseClaude(line)) {
          if (e.kind === "session") session = e.id;
          else if (e.kind === "text") show({ text: join([...blocks, (partial += e.delta)]) });
          else if (e.kind === "message") { blocks.push(e.text); partial = ""; show({ text: join(blocks) }); }
          else if (e.kind === "tool") { if (!e.denied) show({ tool: e.name }); }
          else if (e.kind === "limit") limit = true;
          else if (e.kind === "fail") fail = e.reason;
          else if (e.kind === "done") done = e;
        }
      });
    } catch (e) {
      error = String(e);
    }
    const ok = !error && done !== null && (done as { ok: boolean }).ok && !fail;
    return { ok, error, session, fail, limit, text: join(ok ? blocks : [...blocks, partial]) || (ok ? ((done as { text?: string } | null)?.text ?? "") : "") };
  }

  async function answer(room: Room, prompt: string): Promise<void> {
    if (states.get(room.id)?.live) return;
    const role: Role = "lead";
    const ai = room.roles[role];
    const live: Live = { runId: crypto.randomUUID(), ai, role, text: "", tool: null };
    set(room.id, { live, problem: null });
    let problem: Problem | null = null;
    try {
      if (ai !== "claude") throw new Error("이 AI는 아직 대화를 붙이지 않았다");
      const resume = await backend.getSession(room.id, ai, role);
      let r = await turn(room, role, prompt, resume, live);
      // 이어가려던 대화가 사라졌으면(기록이 지워진 경우) 새 대화로 한 번 더 한다.
      if (resume && !r.ok && !stopped.has(room.id) && r.error?.includes("No conversation found")) {
        await backend.setSession(room.id, ai, role, null);
        r = await turn(room, role, prompt, null, live);
      }
      const cancelled = stopped.has(room.id);
      // 멈추면 그때까지 흘러나온 글은 남긴다.
      if (r.text && (r.ok || cancelled)) {
        await backend.addMessage({ id: crypto.randomUUID(), roomId: room.id, author: "ai", ai, role, body: r.text, createdAt: new Date().toISOString() });
        onChange(room.id, "log");
      }
      if (r.ok && r.session) await backend.setSession(room.id, ai, role, r.session);
      if (!r.ok && !cancelled) problem = r.fail === "auth" ? "auth" : r.limit ? "limit" : "failed";
    } catch {
      problem = "failed";
    } finally {
      stopped.delete(room.id);
      set(room.id, { live: null, problem });
    }
  }

  return {
    state: (roomId: string): TalkState => states.get(roomId) ?? IDLE,
    /** 사용자의 말을 남기고 AI의 답을 받는다. 답이 끝나면(실패, 멈춤 포함) 돌아온다. */
    async say(room: Room, body: string): Promise<void> {
      if (states.get(room.id)?.live) return;
      await backend.addMessage({ id: crypto.randomUUID(), roomId: room.id, author: "user", ai: null, role: null, body, createdAt: new Date().toISOString() });
      onChange(room.id, "log");
      await answer(room, body);
    },
    /** 답을 받지 못한 마지막 말에 다시 답하게 한다. 말을 또 남기지는 않는다. */
    async retry(room: Room): Promise<void> {
      const last = (await backend.listMessages(room.id)).filter((m) => m.author === "user").at(-1);
      if (last) await answer(room, last.body);
    },
    /** 답하는 중이면 멈춘다. */
    async stop(roomId: string): Promise<void> {
      const live = states.get(roomId)?.live;
      if (!live) return;
      stopped.add(roomId);
      // 막 띄우는 중이면 뒤쪽이 아직 이 실행을 모른다. 알 때까지, 또는 스스로 끝날 때까지 다시 보낸다.
      while (states.get(roomId)?.live === live && !(await backend.cancel(live.runId))) {
        await new Promise((r) => setTimeout(r, 100));
      }
    },
  };
}
export type Talk = ReturnType<typeof createTalk>;
