import { serverInstructions } from "../ai/codex";
import { ADAPTERS } from "../ai/adapter";
import { denialLines, type AiEvent } from "../ai/events";
import { sdkRoot, type Reach } from "../ai/reach";
import type { Backend } from "../backend";
import { pendingCliUpdates } from "../cliUpdate";
import { WRITES, type Role } from "../roles";
import type { Room } from "../rooms";
import { visible, visibleLead } from "../team";
import { mcpProblemOf, nextFail, turnOk } from "./outcome";
import type { Blocked, Live } from "./types";

export function createTurn(backend: Backend, { show: publish, stopped, stopKey, CODEX_POLL_MS, join, formatBlocked }: {
  show: (room: Room, role: Role, live: Live, change: Partial<Live>) => void;
  stopped: ReadonlySet<string>;
  stopKey: (roomId: string, role: Role) => string;
  CODEX_POLL_MS: number;
  join: (parts: string[]) => string;
  formatBlocked: (list: Blocked[]) => string;
}) {
  // 셸로 닿는 범위의 재료(홈, 사용자 캐시, SDK 폴더). 한 번만 묻는다. 맥이 아니면(사용자 캐시가 없으면) 범위를 넓히지 않는다.
  let paths: Promise<Omit<Reach, "folder"> | null> | null = null;
  async function reach(folder: string): Promise<Reach | null> {
    paths ??= (async () => {
      const { home, userCache } = await backend.reachPaths().catch(() => ({ home: null, userCache: null }));
      if (!home || !userCache) return null;
      const flutter = sdkRoot(await backend.which("flutter").catch(() => null), home);
      return { home, userCache, sdks: flutter ? [flutter] : [] };
    })();
    const p = await paths;
    return p && { ...p, folder };
  }

  /** AI를 한 번 띄워 끝까지 읽는다. */
  async function turn(room: Room, role: Role, prompt: string, resume: string | null, live: Live, images: string[], model: string | null, { silent = false, browser = false } = {}) {
    const blocks: string[] = [];
    // 지금 대화의 크기와 대화창 크기. 마지막에 온 값이 그 대화의 지금 크기다.
    let used: number | null = null;
    let window: number | null = null;
    // 막힌 것. 도구 호출의 id(ref)로 앞의 도구 이름과 대상을 짝짓는다.
    const blocked: Blocked[] = [];
    const calls = new Map<string, { tool: string; detail?: string }>();
    const startedIso = new Date().toISOString();
    let partial = "";
    let session: string | null = null;
    type Failure = Extract<AiEvent, { kind: "fail" }>["reason"] | null;
    let fail: Failure = null;
    let code: number | null = null;
    let limit = false;
    let done: Extract<AiEvent, { kind: "done" }> | null = null;
    let error: string | null = null;
    let lost = false;
    const show = (change: Partial<Live>) => publish(room, role, live, change);
    const shown = role === "lead" && room.mode !== "solo" ? visibleLead : visible;
    const adapter = ADAPTERS[live.ai];
    // 1:1 방의 AI는 혼자 일하므로 파일을 만들고 고칠 수 있다. 팀에서는 만들기만 고친다.
    const write = room.mode === "solo" || WRITES.includes(role);
    const started = Date.now();
    // 코덱스는 코드로 도구를 부르는 방식에서 돌리는 명령을 출력에 알리지 않는다. 일하는 동안 기록 파일을 읽어 작업 중 표시에 띄운다.
    let running = true;
    let seen = 0;
    const poll = live.ai === "codex" ? setInterval(async () => {
      if (!session) return;
      const list = await backend.codexCalls(session, startedIso).catch(() => []);
      if (!running || list.length <= seen) return;
      seen = list.length;
      show({ tool: "Bash", detail: list[list.length - 1].command.split("\n")[0].slice(0, 120) });
    }, CODEX_POLL_MS) : null;
    try {
      // 띄우기도 전에 멈췄으면 띄우지 않는다.
      if (stopped.has(stopKey(room.id, role))) throw "cancelled";
      const hooks = live.ai !== "gemini" ? await backend.hooksGet(live.ai) : undefined;
      const mcp = live.ai === "claude" && hooks !== false
        ? await Promise.all([backend.mcpList("claude"), backend.mcpDisabled("claude")])
          .then(([servers, deny]) => ({ allow: servers.filter((s) => !deny.includes(s.name)).map((s) => s.name), deny }))
          .catch(() => undefined)
        : undefined;
      const args = adapter.args({ resume, write, level: room.levels[role], images, model, reach: await reach(room.folder), folder: room.folder, hooks, mcp, browser });
      if (stopped.has(stopKey(room.id, role))) throw "cancelled";
      // 해석기가 넘긴 사건 하나를 받는다.
      const take = (e: AiEvent) => {
          if (e.kind === "session") {
            session = e.id;
            if (live.hook) show({ hook: false });
            // 없는 대화 id를 줘도 말없이 새 대화로 답하는 AI가 있다. 받은 id가 다르면 바로 끊는다.
            if (resume && e.id !== resume && !lost) { lost = true; void backend.cancel(live.runId); }
          }
          else if (e.kind === "hook" && (!e.ended || session)) show({ hook: !e.ended });
          else if (e.kind === "text") {
            partial += e.delta;
            if (!silent) show({ text: shown(join([...blocks, partial]), true), tool: null, detail: null, retry: null, hook: false });
            else if (live.hook) show({ hook: false });
          }
          else if (e.kind === "message") {
            blocks.push(e.text);
            partial = "";
            if (!silent) show({ text: shown(join(blocks), true), tool: null, detail: null, retry: null, hook: false });
            else if (live.hook) show({ hook: false });
          }
          else if (e.kind === "retry") show({ retry: { attempt: e.attempt, max: e.max, network: e.network, code: e.code } });
          else if (e.kind === "alive") { if (live.retry) show({ retry: null }); }
          else if (e.kind === "usage") { if (e.used !== undefined) used = e.used; if (e.window !== undefined) window = e.window; }
          else if (e.kind === "tool") {
            if (e.ref) calls.set(e.ref, { tool: e.name, detail: e.detail });
            if (!e.denied) show({ tool: e.name, detail: e.detail ?? null, retry: null, hook: false });
            else if (live.hook) show({ hook: false });
          }
          else if (e.kind === "blocked") {
            const call = e.ref ? calls.get(e.ref) : undefined;
            blocked.push({ tool: e.tool ?? call?.tool, detail: e.detail ?? call?.detail, reason: e.reason });
          }
          else if (e.kind === "limit") limit = true;
          else if (e.kind === "fail") ({ fail, code } = nextFail({ fail, code }, e));
          else if (e.kind === "done") done = e;
      };
      if (pendingCliUpdates(backend).has(live.ai)) throw "cli_update_pending";
      const codexTurn = live.ai === "codex"
        ? { write, resume, level: room.levels[role], model, images, instructions: serverInstructions(write, !!browser) }
        : undefined;
      await backend.runCli({ codexTurn, runId: live.runId, cmd: adapter.cmd, args, prompt, cwd: room.folder, streamStderr: live.ai === "gemini" || undefined }, (line) => {
        for (const e of adapter.parse(line)) take(e);
      });
    } catch (e) {
      error = String(e);
    } finally {
      running = false;
      if (poll) clearInterval(poll);
    }
    // 파일을 쓸 수 있는 턴이 끝나면, 그 턴에 바뀐 글 파일을 BOM 없는 UTF-8로 맞춘다. 윈도우의 셸은 지시를 어기면 CP949나 UTF-16으로 쓴다(뒤쪽 text.rs).
    if (write && live.ai !== "codex") await backend.fixText(room.folder, started);
    if (error && adapter.lost(error)) lost = true;
    const result = done as Extract<AiEvent, { kind: "done" }> | null;
    const ok = turnOk(lost, result, error, fail, () => join(blocks));
    // 코덱스는 출력에 대화의 크기를 주지 않고, 코드로 도구를 부르는 방식에서는 돌린 명령도 알려 주지 않는다. 남기는 기록 파일에서 읽는다.
    if (session && live.ai === "codex") {
      if (ok) {
        const c = await backend.codexContext(session).catch(() => null);
        if (c) { used = c.used; window = c.window; }
      }
      for (const call of await backend.codexCalls(session, startedIso).catch(() => [])) {
        const reason = denialLines(call.output);
        if (reason) blocked.push({ tool: "Bash", detail: call.command, reason });
      }
    }
    const mcpProblem = mcpProblemOf(error);
    return { ok, lost, session, fail: (error === "codex_permission_hook" ? "hook" : fail) as Failure, code, limit, mcpProblem, used, window, blocked: formatBlocked(blocked), raw: join(ok ? blocks : [...blocks, partial]) || (ok ? (result?.text ?? "") : "") };
  }

  return turn;
}
