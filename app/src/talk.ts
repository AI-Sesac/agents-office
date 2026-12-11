import { tr } from "./i18n/lang";
import { ko } from "./i18n/ko";
import { ADAPTERS } from "./ai/adapter";
import type { AiEvent } from "./ai/events";
import { sdkRoot, type Reach } from "./ai/reach";
import { denialLines } from "./ai/events";
import type { Backend } from "./backend";
import { BROWSER_STEP_MS, browserOpenAddress, classifyBrowserAddress, formatBrowserResult, MAX_BROWSER_BATCH_MS, MAX_BROWSER_ROUNDS, parseBrowser, stripBrowser, type BrowserLook } from "./browser";
import { fileName, isImage, withFiles } from "./attach";
import { EMPTY, modelName, nextModel, refuseModel, resolveModel, type Catalog } from "./models";
import { ACTION, allowKey, parseConfirms, promptAction, resultPrompt, shownKind, takesFiles, type Confirm } from "./confirm";
import { ROLE_NAME, WRITES, type Ai, type Role } from "./roles";
import type { Room } from "./rooms";
import { refNotes, transcript } from "./ref";
import { withReply } from "./reply";
import { extractUrls, formatPages } from "./web";
import { TERMINAL_REMINDER, keysResult, parseKeys, sendKeys, termNote } from "./terminal";
import { INSTRUCTIONS, MAX_FIXES, MAX_HANDOFFS, PROMPTS, SOLO_INSTRUCTION, changeNote, instructionLanguageLine, parseHandoff, parseNext, parseVerdict, promisedHandoff, visible, type FileStamp, type Handoff } from "./team";

/** 지금 답하고 있는 AI. text는 지금까지 흘러나온 글, tool은 마지막으로 쓴 도구, detail은 그 대상. began은 이 역할이 일을 받은 때(밀리초). */
/** retry: CLI가 서버 오류나 연결 문제로 스스로 다시 시도하는 중이면 몇 번째인지. 글이나 도구가 다시 오면 지운다. */
export type Live = { runId: string; ai: Ai; role: Role; text: string; tool: string | null; detail: string | null; began: number; hook?: boolean; retry?: { attempt: number; max: number; network: boolean; code?: number } | null };
/** 답을 받지 못한 까닭. server: AI 쪽 서버의 오류. network: 서버에 닿지 못했다. failed: 그 밖(까닭을 모른다). */
export type Problem = "auth" | "verify" | "limit" | "server" | "network" | "model" | "hook" | "mcp" | "mcpTimeout" | "failed";
/**
 * live는 팀장(1:1이면 그 AI)이 답하는 중인 것, work는 뒤에서 도는 작업(설계, 만들기, 검토)이 답하는 중인 것이다.
 * 팀장과 작업은 따로 돈다. 작업이 도는 동안에도 사용자는 팀장과 말한다.
 * who는 문제가 난 AI다. 로그인 실패면 그 AI를 다시 로그인하게 한다. code는 서버 오류일 때 서버가 낸 상태 코드다(529 등. 모르면 없다).
 */
export type TalkState = { live: Live | null; work: Live | null; problem: Problem | null; who?: Ai | null; code?: number | null };

export function busyOf(s: TalkState): Live | null {
  return s.live ?? s.work;
}

export function busyRooms(rooms: Room[] | null, state: (id: string) => TalkState): Room[] {
  return (rooms ?? []).filter((room) => busyOf(state(room.id)));
}

export type Ended = { problem: Problem | null; who: Ai | null; cards: number };

type Lane = "live" | "work";

const IDLE: TalkState = { live: null, work: null, problem: null };
/** 그 역할이 도는 자리. 팀장은 live, 나머지는 작업(work)이다. */
const laneOf = (role: Role): Lane => (role === "lead" ? "live" : "work");
/** 팀장이 넘긴 일 하나. 방마다 차례로 돈다. depth는 사용자의 말 하나에서 지금까지 넘긴 횟수, approved는 승인된 합의안이다. */
/** run은 승인한 실행 카드다(명령, 지우기, 내보내기 같은 것). 같은 폴더에서 만들기와 부딪치지 않게 작업 줄에서 돈다. */
type Job = { id: string; handoff: Handoff | null; run?: { card: Confirm; dest?: string }; request: string; images: string[]; depth: number; approved: boolean };
/** 화면에 보이는 기다리는 작업. to는 맡을 역할(실행 카드는 run), label은 보일 이름, task는 맡긴 일이다. */
export type Waiting = { id: string; to: Handoff["to"] | "run"; label: string; task: string };
const taskOf = (j: Job) => (j.run ? j.run.card.summary : j.handoff?.task ?? "");
/** 팀장에게 갈 결과(작업의 결과, 실행 카드의 결과). 팀장이 쉬면 바로, 답하는 중이면 끝난 뒤에 간다. */
type Inbox = { first: string; request: string; images: string[]; depth: number };
/** 일하는 동안 보낸 말. 앞의 일이 끝나면 차례로 보낸다. next는 "먼저 보내기"를 눌러 지금 답이 끝나면 보낼 말이다. */
export type Queued = { id: string; body: string; attachments: string[]; replyTo: string | null; next?: boolean };
const join = (parts: string[]) => parts.filter((s) => s.trim()).join("\n\n");
/** 지시문의 판. 글이 한 자라도 바뀌면 달라진다. */
export const stamp = (text: string) => {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

/** 한 역할이 한 번 답한 것. raw에는 앱이 읽는 넘기기와 판정이 들어 있고, text는 화면에 남은 글이다. */
type Said = { raw: string; text: string; blocked: string };
/** "먼저 보내기": 지금 답하는 역할이 끝나면 남은 넘기기를 건너뛴다. */
class Steer extends Error {}
class Stop extends Error {
  constructor(readonly problem: Problem | null, readonly ai: Ai | null = null, readonly code: number | null = null) {
    super("stop");
  }
}

/** 한 턴에 막힌 것 하나. */
type Blocked = { tool?: string; detail?: string; reason: string };

/** 막힌 것을 글로. 도구와 대상 한 줄, 그 아래 거부 문구의 원문. 같은 것은 한 번만. */
export function formatBlocked(list: Blocked[]): string {
  const blocks = list.map((b) => [b.tool && `${b.tool}${b.detail ? `: ${b.detail.split("\n")[0].slice(0, 200)}` : ""}`, b.reason].filter(Boolean).join("\n"));
  return [...new Set(blocks)].slice(0, 10).join("\n\n");
}

/** 코덱스가 일하는 동안 기록 파일을 읽는 간격. */
export const CODEX_POLL_MS = 1000;

/** 팀장의 대화가 대화창의 이만큼 차면 새 대화로 옮긴다. */
export const ROTATE_AT = 0.7;

/** 사용자의 말 하나에 계속 허용으로 묻지 않고 돌리는 실행 카드의 수. */
export const MAX_AUTO_RUNS = 3;

/** 실행 카드의 명령을 멈추기까지의 시간. */
export const RUN_LIMIT_MS = 10 * 60 * 1000;
/** 사용자의 말 하나에 팀장이 터미널에 키를 보내고 결과를 다시 받는 횟수. 끝없이 주고받지 않게 한다. */
export const MAX_KEY_ROUNDS = 3;
/** 키를 보내거나 계속 실행 카드를 띄운 뒤 출력을 읽기까지 기다리는 시간. */
export const TERM_WAIT_MS = 4000;

/**
 * 방의 대화를 진행한다. (docs/기획서.md 6.4)
 * 사용자의 말을 팀장이 받는다. 팀장이 넘기면 그 역할의 AI가 일하고, 만들기가 끝나면 검토가 확인하고,
 * 고칠 것이 있으면 만들기가 고친 뒤 팀장이 마무리한다. 역할마다 대화가 따로다(팀장만 이어가고, 나머지는 넘겨받은 일마다 새로 연다).
 * 방마다 한 번에 하나만 돈다. 답하는 상태가 바뀌면 onChange(방, "live"), 남은 말이 늘면 onChange(방, "log"), 대화의 크기가 바뀌면 onChange(방, "usage")를 부른다.
 * runLimitMs는 실행 카드의 명령을 멈추기까지의 시간이다. termWaitMs는 터미널의 출력을 읽기 전에 기다리는 시간이다.
 * 터미널이 생기면 onChange(방, "terms"), 모델 거절 기록이 바뀌면 onChange(방, "models"), 흐름이 끝나면 onChange(방, "settled")를 부른다.
 */
export function createTalk(backend: Backend, onChange: (roomId: string, what: "live" | "log" | "usage" | "terms" | "models" | "settled") => void, catalog: () => Promise<Catalog> = async () => EMPTY, runLimitMs = RUN_LIMIT_MS, termWaitMs = TERM_WAIT_MS) {
  const states = new Map<string, TalkState>();
  const stopped = new Set<string>();
  const leadBrowser = new Map<string, Promise<void>>();
  const workBrowser = new Map<string, Role>();
  const queues = new Map<string, Queued[]>();
  /** 거절돼 다른 모델로 답한 것을 이미 알린 것(AI:거절된 모델들). 같은 것을 턴마다 다시 알리지 않는다. */
  const told = new Set<string>();
  /**
   * 고른 모델이 거절돼 다른 모델로 답했다. 화면의 이름과 실제로 돈 모델이 다르므로 대화에 한 줄로 알린다.
   * tried는 거절된 모델들, used는 답한 모델이다(null이면 모델을 정하지 않고 그 CLI의 기본으로 돌았다).
   */
  async function tellRefused(room: Room, ai: Ai, tried: string[], used: string, names: Catalog): Promise<void> {
    const key = `${ai}:${tried.join(",")}`;
    if (told.has(key)) return;
    told.add(key);
    const body = tr().record.modelFallback(tried.map((id) => modelName(ai, id, names)).join(", "), modelName(ai, used, names));
    await backend.addMessage({ id: crypto.randomUUID(), roomId: room.id, author: "app", ai: null, role: null, body, createdAt: new Date().toISOString(), attachments: [] });
    onChange(room.id, "log");
  }
  // 사용자의 말 하나에 묻지 않고 돌린 실행 카드의 수.
  const autoRuns = new Map<string, number>();
  // 팀장이 이번 흐름에서 키를 보낸 방과 보내지 못한 터미널 번호. 흐름이 끝나면 출력을 읽어 팀장에게 돌려준다.
  const keysSent = new Map<string, number[]>();
  /** 팀장(1:1이면 그 AI)이 추천한 다음 말. 새 답이 오면 바뀌고, 사용자가 말을 보내면 지운다. */
  const nexts = new Map<string, string>();
  // 사용자의 말 하나에 키 결과를 돌려준 횟수.
  const keyRounds = new Map<string, number>();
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
  /**
   * 프로젝트의 지침 파일을 방의 AI들이 모두 읽게 맞춘다. AI마다 읽는 이름이 달라(CLAUDE.md, AGENTS.md), 하나만 있으면 나머지는 모른다.
   * 없는 이름을 원본의 바로가기로 만들고(안 되면 같은 파일, 그것도 안 되면 사본), 만든 것을 대화에 한 줄로 남긴다.
   * 사용자의 폴더에 앱이 파일을 만드는 유일한 경우다.
   */
  async function syncRules(room: Room): Promise<void> {
    const made = await backend.syncRules(room.folder, room.ais).catch(() => []);
    for (const m of made) {
      const t = tr().record;
      const format = m.how === "link" ? t.ruleLink : m.how === "same" ? t.ruleSame : t.ruleCopy;
      const body = format(m.made, m.from);
      await backend.addMessage({ id: crypto.randomUUID(), roomId: room.id, author: "app", ai: null, role: null, body, createdAt: new Date().toISOString(), attachments: [] });
    }
    if (made.length) onChange(room.id, "log");
  }
  // "먼저 보내기"를 누른 방. 다음 역할을 띄우기 전에 흐름을 끊고 큐의 맨 앞을 보낸다.
  const steering = new Set<string>();
  // 방마다 차례를 기다리는 작업, 팀장에게 갈 결과, 작업을 돌리고 있는 방, 실패해 다시 할 수 있는 작업.
  const jobs = new Map<string, Job[]>();
  const inbox = new Map<string, Inbox[]>();
  const pumping = new Set<string>();
  const failedJob = new Map<string, Job>();
  // 방마다 지금 도는 작업, 시작한 때, 시작할 때의 폴더(멈추면 이것과 비교해 바뀐 파일을 알린다).
  const current = new Map<string, { job: Job; began: number; before: FileStamp[] | null }>();
  /** 팀장에게 붙이는 작업의 진행. 도는 작업도 기다리는 작업도 없으면 빈 글. */
  function workNote(roomId: string): string {
    const now = current.get(roomId);
    const waiting = jobs.get(roomId) ?? [];
    if (!now && !waiting.length) return "";
    const w = (states.get(roomId) ?? IDLE).work;
    const brief = (t: string) => t.split("\n").map((l) => l.trim()).filter(Boolean).join(" ").slice(0, 300);
    const lines = ["[뒤에서 도는 작업: 앱이 알린다]"];
    if (now) {
      const min = Math.floor((Date.now() - now.began) / 60000);
      lines.push(`- 지금: ${now.job.run ? `사용자가 승인한 ${promptAction(shownKind(now.job.run.card))}을 하는 중` : w ? `${ko.names[w.role]}(${ko.names[w.ai]})가 일하는 중` : "다음 단계로 넘어가는 중"}. 시작한 지 ${min ? `${min}분` : "1분 안"}.${w?.tool ? ` 마지막 작업: ${w.tool}${w.detail ? ` ${w.detail}` : ""}` : ""}`);
      lines.push(`- 맡긴 일: ${brief(taskOf(now.job))}`);
    }
    if (waiting.length) lines.push(`- 차례를 기다리는 작업 ${waiting.length}개:`, ...waiting.map((j) => `  - ${brief(taskOf(j))}`));
    return `${lines.join("\n")}\n\n`;
  }
  /** 멈추기의 표시. 팀장과 작업이 따로 멈춘다. */
  const stopKey = (roomId: string, role: Role) => (role === "lead" ? roomId : `${roomId}|work`);
  /** 그 방에서 팀장도 작업도 돌지 않고, 남은 작업과 결과도 없다(문제가 나서 멈췄으면 남은 것은 셈하지 않는다). */
  const idle = (roomId: string) => {
    const s = states.get(roomId) ?? IDLE;
    if (s.live || s.work || pumping.has(roomId)) return false;
    return s.problem !== null || ((failedJob.has(roomId) || !(jobs.get(roomId) ?? []).length) && !(inbox.get(roomId) ?? []).length);
  };
  const active = new Set<string>();
  const tails = new Map<string, number>();
  const byUser = new Set<string>();
  const fresh = new Map<string, Set<string>>();
  const endings = new Map<string, Ended>();

  const hold = (roomId: string) => { tails.set(roomId, (tails.get(roomId) ?? 0) + 1); };
  function release(roomId: string): void {
    const count = (tails.get(roomId) ?? 1) - 1;
    if (count) tails.set(roomId, count);
    else tails.delete(roomId);
    void quiet(roomId);
  }
  function follow(roomId: string, work: Promise<unknown>): void {
    hold(roomId);
    void work.catch(() => {}).finally(() => release(roomId));
  }

  /** 흐름에 딸린 일과 이번에 생긴 확인 카드의 상태를 모두 확인한 뒤 한 번 알린다. */
  async function quiet(roomId: string): Promise<void> {
    if (!active.has(roomId) || tails.has(roomId) || !idle(roomId)) return;
    if (byUser.delete(roomId)) {
      active.delete(roomId);
      fresh.delete(roomId);
      endings.delete(roomId);
      return;
    }

    const state = states.get(roomId) ?? IDLE;
    const ids = fresh.get(roomId);
    let cards = 0;
    if (ids?.size) {
      hold(roomId);
      const pending = await backend.listConfirms(roomId).catch(() => []);
      cards = pending.filter((card) => card.status === "pending" && ids.has(card.id)).length;
      if (tails.get(roomId) !== 1 || states.get(roomId) !== state || byUser.has(roomId) || !idle(roomId)) {
        release(roomId);
        return;
      }
      tails.delete(roomId);
    }
    active.delete(roomId);
    fresh.delete(roomId);
    endings.set(roomId, { problem: state.problem, who: state.problem ? state.who ?? null : null, cards });
    onChange(roomId, "settled");
  }

  const waiters = new Map<string, (() => void)[]>();
  /** 그 방의 일이 모두 끝날 때까지 기다린다. */
  const settled = (roomId: string) => (idle(roomId) ? Promise.resolve() : new Promise<void>((ok) => waiters.set(roomId, [...(waiters.get(roomId) ?? []), ok])));
  const set = (roomId: string, s: Partial<TalkState>) => {
    states.set(roomId, { ...(states.get(roomId) ?? IDLE), ...s });
    onChange(roomId, "live");
    if (idle(roomId)) {
      const w = waiters.get(roomId) ?? [];
      waiters.delete(roomId);
      w.forEach((ok) => ok());
    }
    void quiet(roomId);
  };

  /** AI를 한 번 띄워 끝까지 읽는다. */
  async function turn(room: Room, role: Role, prompt: string, resume: string | null, live: Live, images: string[], model: string | null, silent = false) {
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
    let fail: Extract<AiEvent, { kind: "fail" }>["reason"] | null = null;
    let code: number | null = null;
    let limit = false;
    let done: Extract<AiEvent, { kind: "done" }> | null = null;
    let error: string | null = null;
    let lost = false;
    const show = (change: Partial<Live>) => set(room.id, { [laneOf(role)]: Object.assign(live, change), problem: null });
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
      const args = adapter.args({ resume, write, level: room.levels[role], images, model, reach: await reach(room.folder), folder: room.folder, hooks, mcp });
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
            if (!silent) show({ text: visible(join([...blocks, partial])), tool: null, detail: null, retry: null, hook: false });
            else if (live.hook) show({ hook: false });
          }
          else if (e.kind === "message") {
            blocks.push(e.text);
            partial = "";
            if (!silent) show({ text: visible(join(blocks)), tool: null, detail: null, retry: null, hook: false });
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
          else if (e.kind === "fail" && fail !== "verify" && ((e.reason !== "other" && e.reason !== "hook") || !fail || (e.reason === "hook" && fail === "other"))) { fail = e.reason; code = e.code ?? null; }
          else if (e.kind === "done") done = e;
      };
      await backend.runCli({ runId: live.runId, cmd: adapter.cmd, args, prompt, cwd: room.folder, streamStderr: live.ai === "gemini" || undefined }, (line) => {
        for (const e of adapter.parse(line)) take(e);
      });
    } catch (e) {
      error = String(e);
    } finally {
      running = false;
      if (poll) clearInterval(poll);
    }
    // 파일을 쓸 수 있는 턴이 끝나면, 그 턴에 바뀐 글 파일을 BOM 없는 UTF-8로 맞춘다. 윈도우의 셸은 지시를 어기면 CP949나 UTF-16으로 쓴다(뒤쪽 text.rs).
    if (write) await backend.fixText(room.folder, started);
    if (error && adapter.lost(error)) lost = true;
    const result = done as Extract<AiEvent, { kind: "done" }> | null;
    const answeredDespiteHook = fail === "hook" && !!(join(blocks) || result?.text) && (!error || error.startsWith("exit:"));
    const ok = !lost && result?.ok === true && ((!error && !fail) || answeredDespiteHook);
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
    const mcpProblem = error === "codex_mcp_timeout" ? "mcpTimeout" as const : error?.startsWith("codex_mcp_") ? "mcp" as const : null;
    return { ok, lost, session, fail, code, limit, mcpProblem, used, window, blocked: formatBlocked(blocked), raw: join(ok ? blocks : [...blocks, partial]) || (ok ? (result?.text ?? "") : "") };
  }

  /** 팀장(1:1이면 그 AI)의 대화가 정해진 만큼(ROTATE_AT) 찼는지. 대화창 크기를 모르면(제미나이) 차지 않은 것으로 본다. */
  async function full(room: Room, ai: Ai): Promise<boolean> {
    const u = (await backend.listUsage(room.id)).find((x) => x.ai === ai && x.role === "lead");
    return !!u && u.used !== null && !!u.window && u.used / u.window >= ROTATE_AT;
  }

  /**
   * 팀장이 새 대화로 시작할 때 건네는 앞선 대화. 인계 노트가 있으면 노트와 그 뒤의 말을, 없으면 앞선 말을 글로 건넨다.
   * 마지막 사용자의 말(지금 보낼 말)은 빼고, 말은 최근 것부터 12,000자까지.
   */
  async function pastFor(room: Room): Promise<string> {
    const all = await backend.listMessages(room.id);
    const prior = all.slice(0, all.map((m) => m.author).lastIndexOf("user"));
    const note = await backend.getHandover(room.id, "lead");
    const after = note ? transcript(prior.filter((m) => m.createdAt > note.createdAt)) : transcript(prior);
    const parts = [
      note && `[앞의 대화가 쓴 인계 노트]\n${note.note}`,
      after && `[${note ? "그 뒤의 대화" : "이 방의 앞선 대화"}. 이어서 일한다.]\n${after}`,
    ].filter(Boolean);
    return parts.length ? `${parts.join("\n\n")}\n\n---\n\n` : "";
  }

  /**
   * 팀장의 대화를 새로 연다. 앞의 대화에게 인계 노트를 받아 적고(화면에 보이지 않고 대화에 남지 않는다) 대화 id를 버린다.
   * 노트를 받지 못해도 대화는 버린다. 그때는 다음 대화가 앞선 말을 글로 받는다.
   */
  async function handover(room: Room, live: Live): Promise<void> {
    const ai = room.roles.lead;
    const resume = await backend.getSession(room.id, ai, "lead");
    if (resume) {
      const model = resolveModel(ai, room.levels.lead, room.models?.lead, await catalog());
      const at = new Date().toISOString();
      // 따로 띄우므로 멈추기가 이 실행을 끊게 상태에 둔다. 끝나면 원래 것으로 돌린다.
      const own: Live = { ...live, runId: crypto.randomUUID() };
      set(room.id, { live: own, problem: null });
      const r = await turn(room, "lead", PROMPTS.handover, resume, own, [], model, true);
      set(room.id, { live, problem: null });
      // 멈췄으면 옮기지 않는다. 앞의 대화를 그대로 둔다.
      if (stopped.has(room.id)) return;
      const note = visible(r.raw).trim();
      if (r.ok && !r.lost && note) await backend.setHandover(room.id, "lead", note, at);
    }
    await backend.setSession(room.id, ai, "lead", null);
    onChange(room.id, "usage");
  }

  async function addCard(room: Room, card: Pick<Confirm, "kind" | "summary" | "detail">): Promise<void> {
    const id = crypto.randomUUID();
    await backend.addConfirm({ ...card, id, roomId: room.id, createdAt: new Date().toISOString() });
    const cards = fresh.get(room.id) ?? new Set<string>();
    cards.add(id);
    fresh.set(room.id, cards);
    onChange(room.id, "log");
  }

  async function browseBatch(room: Room, role: Role, live: Live, steps: string[], stop: string) {
    const notes: string[] = [];
    let shot = false;
    const deadline = Date.now() + MAX_BROWSER_BATCH_MS;
    for (const step of steps) {
      if (stopped.has(stop)) break;
      // 마지막 명령과 화면 읽기에 Rust 명령 두 번의 최대 시간을 남긴다.
      if (Date.now() > deadline - 2 * BROWSER_STEP_MS) {
        notes.push("묶음의 시간 제한에 도달했습니다.");
        break;
      }
      const verb = step.split(/\s/, 1)[0];
      // workNote reads the original tool text; doing translates it for the screen.
      set(room.id, { [laneOf(role)]: Object.assign(live, { tool: ko.settings.browserTitle, detail: ko.browserSteps[verb as keyof typeof ko.browserSteps] }), problem: null });
      const address = browserOpenAddress(step);
      const target = address === null ? null : classifyBrowserAddress(address);
      if (address !== null && !target) {
        notes.push("open 실패: 허용되지 않는 주소입니다.");
        break;
      }
      const result = await backend.browserDo(room.id, step).catch((error) => ({ ok: false, note: String(error) }));
      if (stopped.has(stop)) break;
      if (result.ok) {
        notes.push(`${verb} 됨`);
        shot ||= step === "shot";
        continue;
      }
      if (address !== null && target?.kind === "external" && result.note === `need_allow:${target.host}`) {
        if (role === "review") notes.push("open 실패: 검토는 계속 허용된 사이트만 열 수 있습니다.");
        else {
          await addCard(room, { kind: "browse", summary: tr().record.browserQuestion(target.host), detail: address });
          notes.push("open 대기: 사용자 확인이 필요합니다.");
        }
      } else {
        notes.push(`${verb} 실패: ${result.note}`);
      }
      break;
    }
    let look: BrowserLook | undefined;
    if (!stopped.has(stop) && Date.now() <= deadline - BROWSER_STEP_MS) {
      look = await backend.browserLook(room.id, shot).catch((error) => {
        notes.push(`화면 읽기 실패: ${String(error)}`);
        return undefined;
      });
    }
    return { notes, look };
  }

  /** 역할 하나에게 말을 건네고 답을 받아 남긴다. 받지 못하면 Stop을 던진다. */
  async function ask(room: Room, role: Role, prompt: string, images: string[] = []): Promise<Said> {
    // 바로 보낼 말이 있으면 팀장을 더 띄우지 않는다. 지금까지 남은 말은 그대로 둔다.
    if (role === "lead" && steering.has(room.id)) throw new Steer();
    const ai = room.roles[role];
    const live: Live = { runId: crypto.randomUUID(), ai, role, text: "", tool: null, detail: null, began: Date.now() };
    const stop = stopKey(room.id, role);
    set(room.id, { [laneOf(role)]: live, problem: null });
    const solo = room.mode === "solo";
    const browser = role !== "design" && room.kind !== "sample"
      && await backend.browserStatus().then((status) => status.on && status.apps.length > 0, () => false);
    // 사용자와 직접 말하는 쪽(팀장, 1:1의 AI)이 새 대화로 시작하는데 방에 앞선 대화가 있으면, 그것을 글로 건넨다.
    // 1:1 방을 팀으로 키웠을 때, 이어가던 대화가 사라졌을 때가 그렇다.
    // 대화가 정해진 만큼 찼으면 인계 노트를 받고 새 대화로 옮긴다(대화창 크기를 아는 AI만).
    if (role === "lead" && (await full(room, ai))) await handover(room, live);
    const past = role === "lead" ? await pastFor(room) : "";
    // 사용자와 말하는 쪽(팀장, 1:1의 AI)에게는 방의 터미널 상황을 붙인다.
    if (role === "lead" || (role === "review" && browser)) prompt = (await termNote(backend, room.id).catch(() => "")) + prompt;
    // 팀장에게는 뒤에서 도는 작업의 진행을 붙인다. 사용자가 중간에 바꾸라고 하면 이것을 보고 판단한다.
    if (role === "lead" && !solo) prompt = workNote(room.id) + prompt;
    // 지시문은 그 역할과의 대화 첫 턴에만 붙인다.
    const instruction = solo ? SOLO_INSTRUCTION(browser) : INSTRUCTIONS(role, browser);
    const rules = stamp(instruction);
    const languageLine = instructionLanguageLine();
    const first = (text: string) => `${instruction}\n\n---\n\n${past}${text}`;
    const resume = await backend.getSession(room.id, ai, role);
    // 이어 가는 대화가 다른 판의 지시문을 받았으면(앱이 바뀐 뒤) 이번 턴에 새 지시문을 한 번 다시 붙인다.
    const renew = resume !== null && (await backend.getRules(room.id, ai, role)) !== rules;
    // 모델: 사용자가 이 역할에 직접 고른 것, 없으면 추천.
    const model = resolveModel(ai, room.levels[role], room.models?.[role], await catalog());
    // 이어 가는 팀장 대화에는 터미널 규칙을 짧게 다시 붙인다(지시문은 첫 턴에만 붙는다).
    const again = (text: string) =>
      (renew ? `[앱의 알림: 지시문이 바뀌었다. 앞의 지시문 대신 아래를 따른다.]\n${instruction}\n\n---\n\n` : languageLine ? `${languageLine}\n\n` : "") + (role === "lead" ? TERMINAL_REMINDER + text : text);
    let r = await turn(room, role, resume ? again(prompt) : first(prompt), resume, live, images, model);
    // 이어가려던 대화가 사라졌으면(기록이 지워진 경우) 새 대화로 한 번 더 한다.
    if (resume && r.lost && !stopped.has(stop)) {
      await backend.setSession(room.id, ai, role, null);
      live.runId = crypto.randomUUID();
      r = await turn(room, role, first(prompt), null, live, images, model);
    }
    // 고른 모델을 이 계정으로 쓸 수 없으면, 그 모델을 뺀 목록에서의 추천으로 다시 한다. 더 고를 것이 없으면 멈추고 모델 거절로 알린다.
    // 모델을 정하지 않고 CLI의 기본에 맡기지 않는다. 기본이 가장 비싼 줄일 수 있다(대표님 결정, 2026-11-29).
    // 거절은 모델을 부르기 전에 오므로 사용량이 나가지 않는다. 거절된 모델은 기억해 두고(다음에 목록을 읽을 때 빠진다) 목록을 다시 읽게 한다.
    const tried: string[] = [];
    let used = model;
    while (r.fail === "model" && used && !stopped.has(stop)) {
      tried.push(used);
      refuseModel(ai, used);
      const names = await catalog();
      used = nextModel(ai, room.levels[role], tried, names);
      if (!used) break;
      live.runId = crypto.randomUUID();
      const keep = resume && !r.lost ? resume : null;
      r = await turn(room, role, keep ? again(prompt) : first(prompt), keep, live, images, used);
      if (r.fail !== "model") onChange(room.id, "models");
      // 다른 모델로 실제로 답했을 때만 알린다. 서버 오류나 한도로 끝났으면 그 문제만 보인다.
      if (r.ok) await tellRefused(room, ai, tried, used, names);
    }
    const earlier: string[] = [];
    let lastShot: string | undefined;
    let releaseBrowser: (() => void) | undefined;
    try {
      for (let round = 0; browser && round < MAX_BROWSER_ROUNDS && r.ok && !stopped.has(stop); round++) {
        const steps = parseBrowser(r.raw);
        if (!steps.length) break;
        const worker = workBrowser.get(room.id);
        let notes: string[];
        let look: BrowserLook | undefined;
        if (role === "lead" && worker) {
          notes = [`지금 ${ko.names[worker]} 작업에서 브라우저를 쓰고 있습니다.`];
        } else {
          if (role === "lead") {
            if (!releaseBrowser) {
              leadBrowser.set(room.id, new Promise<void>((resolve) => { releaseBrowser = resolve; }));
            }
          } else {
            // 작업이 먼저 쓴 탭은 일이 끝날 때까지 팀장이 조작하지 않는다.
            while (leadBrowser.has(room.id) && !stopped.has(stop)) await leadBrowser.get(room.id);
            if (stopped.has(stop)) break;
            workBrowser.set(room.id, role);
          }
          ({ notes, look } = await browseBatch(room, role, live, steps, stop));
        }
        if (stopped.has(stop)) break;
        if (look?.shot) lastShot = `첨부/브라우저/${fileName(look.shot)}`;
        earlier.push(visible(r.raw));
        const result = formatBrowserResult(notes, look, look?.shot ? lastShot : undefined, round + 1 === MAX_BROWSER_ROUNDS);
        const pictures = look?.shot ? [look.shot] : [];
        const session = r.session;
        const nextTurn = (text: string, sid: string | null) => {
          set(room.id, { [laneOf(role)]: Object.assign(live, { runId: crypto.randomUUID(), text: join(earlier), tool: null, detail: null }) });
          return turn(room, role, text, sid, live, pictures, used);
        };
        const blocked = r.blocked;
        const context = join([prompt, join(earlier), result]);
        r = await nextTurn(session ? result : first(context), session);
        if (session && r.lost && !stopped.has(stop)) {
          await backend.setSession(room.id, ai, role, null);
          r = await nextTurn(first(context), null);
        } else if (r.ok) {
          r.session ??= session;
        }
        r.blocked = join([blocked, r.blocked]);
      }
    } finally {
      if (releaseBrowser) {
        leadBrowser.delete(room.id);
        releaseBrowser();
      }
    }
    r.raw = stripBrowser(r.raw);
    const cancelled = stopped.has(stop);
    // 검토가 판정 한 줄만 쓰면 보이는 글이 비어 검토의 말이 사라진다(가벼운 모델에서 있었다). 판정을 글로 남긴다.
    const bare = visible(r.raw);
    const finalText = bare || (role === "review" && r.ok && /<verdict>/i.test(r.raw) ? (parseVerdict(r.raw) === "fix" ? tr().record.needsFix : tr().record.passesReview) : "");
    const text = join([...earlier, finalText]) || (lastShot ? tr().record.checkedScreen : "");
    // 멈추면 그때까지 흘러나온 글은 남긴다. 답이 끊겼을 때도 남기고 끊겼다고 적는다(cut). 긴 답이 통째로 사라지지 않게 한다.
    // 모델이 거절된 것, 이어가려던 대화가 사라진 것은 답이 시작되기 전의 일이라 남길 글이 없다.
    const cut = !r.ok && !cancelled;
    if (r.ok && (solo || role === "lead")) {
      const next = parseNext(r.raw);
      if (next) nexts.set(room.id, next);
      else nexts.delete(room.id);
    }
    if (text && (r.ok || cancelled || cut)) {
      // 1:1 방의 말에는 역할이 없다.
      await backend.addMessage({ id: crypto.randomUUID(), roomId: room.id, author: "ai", ai, role: solo ? null : role, body: text, createdAt: new Date().toISOString(), attachments: lastShot ? [lastShot] : [], took: Math.round((Date.now() - live.began) / 1000), blocked: r.blocked || null, cut });
      onChange(room.id, "log");
    }
    if (cancelled) throw new Stop(null);
    if (!r.ok) throw new Stop(r.fail === "auth" || r.fail === "verify" ? r.fail : r.limit ? "limit" : r.fail === "server" || r.fail === "network" || r.fail === "model" || r.fail === "hook" ? r.fail : r.mcpProblem ?? "failed", ai, r.fail === "server" ? r.code : null);
    if (r.session) {
      await backend.setSession(room.id, ai, role, r.session, rules);
      if (r.used !== null) await backend.setUsage(room.id, ai, role, r.used, r.window);
      onChange(room.id, "usage");
    }
    // 되돌리기 어려운 일은 AI가 하지 못한다. 확인을 구하면 카드로 만들어 사용자에게 묻는다.
    // 합의안 카드는 팀 방의 팀장만 낸다. 새 합의안이 오면 옛 합의안은 닫는다.
    const confirms = role === "design" || role === "review" ? [] : parseConfirms(r.raw);
    for (const c of confirms) {
      if ((c.kind === "plan" || c.kind === "halt") && (solo || role !== "lead")) continue;
      // 멈출 작업이 없으면 멈추기 카드는 만들지 않는다.
      if (c.kind === "halt" && !current.has(room.id) && !(jobs.get(room.id) ?? []).length) continue;
      if (c.kind === "plan") await closePlans(room);
      await addCard(room, c);
    }
    // 팀장이 터미널에 보낸 키. 확인을 거치지 않는다(대표님 결정, 2026-12-02).
    const sends = role === "lead" ? parseKeys(r.raw) : [];
    if (sends.length) {
      const { missed } = await sendKeys(backend, room.id, sends);
      keysSent.set(room.id, [...(keysSent.get(room.id) ?? []), ...missed]);
    }
    return { raw: r.raw, text, blocked: r.blocked };
  }

  /**
   * 넘겨받은 일 하나는 새 대화로 시작한다. 받는 쪽은 필요한 것을 머리말로 모두 받으므로 앞의 대화가 필요 없고,
   * 이어가면 대화만 무거워진다. 검토는 앞의 판단에 끌려가지 않는다. 같은 일을 고치는 동안은 이어간다.
   */
  async function resetSessions(room: Room, ...roles: Role[]): Promise<void> {
    for (const role of roles) await backend.setSession(room.id, room.roles[role], role, null);
  }

  /** 아직 누르지 않은 합의안 카드가 있는지. */
  async function openPlan(room: Room): Promise<boolean> {
    return (await backend.listConfirms(room.id)).some((c) => c.kind === "plan" && c.status === "pending");
  }

  /** 열려 있는 합의안 카드를 닫는다. 새 합의안이 오거나 일이 이미 넘어갔으면 옛 카드를 누를 까닭이 없다. */
  async function closePlans(room: Room): Promise<void> {
    for (const c of await backend.listConfirms(room.id)) {
      if (c.kind !== "plan" || (c.status !== "pending" && c.status !== "later")) continue;
      if (c.status === "pending") await backend.decideConfirm(c.id, false);
      await backend.dismissConfirm(c.id);
    }
  }

  /**
   * 만들기에게 시키고, 검토가 통과시킬 때까지(정해진 횟수 안에서) 고치게 한다. 팀장에게 돌려줄 글을 만든다.
   * before는 작업을 시작할 때의 폴더다. 고친 뒤의 검토도 이것과 비교한다(고정점).
   */
  async function build(room: Room, request: string, task: string, images: string[], before: FileStamp[] | null): Promise<string> {
    await resetSessions(room, "build", "review");
    const changes = async () => {
      const after = before && (await backend.folderState(room.folder));
      return before && after ? changeNote(before, after) : "";
    };
    let report = await ask(room, "build", PROMPTS.task(task), images);
    for (let fixes = 0; ; fixes++) {
      const review = await ask(room, "review", PROMPTS.review(request, task, report.text, await changes()), images);
      const verdict = parseVerdict(review.raw);
      if (verdict === "pass" || fixes >= MAX_FIXES) return PROMPTS.built(report.text, verdict, review.text, [report.blocked, review.blocked].filter(Boolean).join("\n\n"));
      report = await ask(room, "build", PROMPTS.fix(review.text));
    }
  }

  /**
   * 팀장의 차례 하나: 사용자의 말(또는 작업이나 확인 카드의 결과)을 팀장이 받아 답한다. first를 주면 팀장에게는 그 글이 먼저 간다.
   * 팀장이 넘기면 작업으로 쌓고 팀장은 바로 쉰다. 작업은 뒤에서 차례로 돌고(pump), 결과는 다시 팀장에게 온다(inbox).
   * from은 작업의 결과를 받을 때 그 작업의 사용자 요청, 이미지, 넘긴 횟수다.
   */
  async function chain(stale: Room, body: string, attachments: string[], first?: string, replyTo?: string | null, from?: Omit<Inbox, "first">): Promise<void> {
    if (states.get(stale.id)?.live) return;
    active.add(stale.id);
    hold(stale.id);
    // 기다리지 않고 바로 자리를 잡는다. 앞의 작업이 끝나고 팀장이 받기까지 쉬는 것으로 보이는 틈이 없게 하고, 둘이 함께 시작하지 않게 한다.
    set(stale.id, { live: placeholder(stale, "lead") });
    let problem: Problem | null = null;
    let who: Ai | null = null;
    let code: number | null = null;
    let room = stale;
    try {
      // 화면이 들고 있는 방은 낡았을 수 있다. 역할과 추론 수준는 저장된 것을 따른다.
      room = (await backend.listRooms()).find((r) => r.id === stale.id) ?? stale;
      await syncRules(room);
      // 붙인 파일은 글 뒤에 경로로 적어 건넨다. 이미지는 옵션으로 받는 AI를 위해 절대 경로도 함께 준다.
      // 답글이면 가리킨 말을 앞에 인용으로 적는다.
      const target = replyTo ? (await backend.listMessages(stale.id)).find((m) => m.id === replyTo) : null;
      // 글에 다른 말이나 방의 아이디를 적었으면 그 내용을 찾아 뒤에 적는다.
      const request = from?.request ?? withFiles(join([withReply(body, target), await refNotes(body, backend)]), attachments);
      const images = from?.images ?? attachments.filter(isImage).map((p) => `${room.folder}/${p}`);
      const depth = from?.depth ?? 0;
      // 사용자 원문은 저장하고, 읽어 온 페이지는 이 요청의 첫 답에만 건넨다.
      const urls = first === undefined ? extractUrls(body) : [];
      const pages = urls.length ? await Promise.all(urls.map(async (url) => {
        try { return await backend.fetchPage(url); } catch { return null; }
      })) : [];
      const references = formatPages(pages.filter((page) => page !== null));
      const prompt = first ?? (references ? join([request, references]) : request);
      // 1:1 방: 넘기기도 검토도 없이 그 AI가 한 번 답한다. 대화는 팀장의 자리에 이어 둔다.
      if (room.mode === "solo") {
        await ask(room, "lead", prompt, images);
        return;
      }
      const lead = await ask(room, "lead", prompt, from ? [] : images);
      // 합의안을 낸 답에서는 넘기지 않는다. 사용자가 카드를 눌러야 넘어간다. 가벼운 모델은 확인을 건너뛰고 일을 시작한다.
      if (parseConfirms(lead.raw).some((c) => c.kind === "plan")) return;
      let handoff = parseHandoff(lead.raw);
      // 넘긴다고 말만 하고 모양을 빠뜨렸으면 한 번 되묻는다. 모양만 오면 글이 비어 새 말로 남지 않는다.
      if (!handoff && promisedHandoff(lead.raw)) handoff = parseHandoff((await ask(room, "lead", PROMPTS.remind)).raw);
      if (!handoff || depth >= MAX_HANDOFFS) return;
      // 합의안 카드가 떠 있으면 설계로는 넘기지 않는다. 합의안의 일은 카드로만 시작한다.
      // 카드와 별개인 작은 일(만들기로 바로 가는 일)은 넘어가고, 카드는 그대로 둔다.
      if (handoff.to === "design" && (await openPlan(room))) return;
      // 먼저 보내기를 눌렀으면 넘기지 않고 그 말을 보낸다.
      if (steering.has(room.id)) return;
      enqueue(room, { handoff, request, images, depth: depth + 1, approved: false });
    } catch (e) {
      problem = e instanceof Stop ? e.problem : e instanceof Steer ? null : "failed";
      who = e instanceof Stop ? e.ai : null;
      code = e instanceof Stop ? e.code : null;
    } finally {
      try {
        // 사용자가 멈췄거나 답을 받지 못했으면 쌓인 말을 보내지 않고 둔다. 먼저 보내기로 하나씩 보낼 수 있다.
        const halted = stopped.has(room.id) || problem !== null;
        stopped.delete(room.id);
        steering.delete(room.id);
        set(room.id, problem ? { live: null, problem, who: who ?? undefined, code: code ?? undefined } : { live: null });
        // 계속 허용한 프로그램의 실행 카드는 묻지 않고 돌린다. 결과는 팀장이 받는다(그 흐름이 끝나면 쌓인 말을 보낸다).
        const auto = halted ? null : await allowedCard(room);
        const missed = keysSent.get(room.id);
        keysSent.delete(room.id);
        const rounds = keyRounds.get(room.id) ?? 0;
        if (auto) follow(room.id, decide(room, auto, true));
        // 팀장이 키를 보냈으면 잠시 뒤 출력을 읽어 돌려준다. 결과는 팀장이 사용자에게 알린다.
        else if (!halted && missed && rounds < MAX_KEY_ROUNDS) {
          keyRounds.set(room.id, rounds + 1);
          follow(room.id, (async () => {
            await new Promise((ok) => setTimeout(ok, termWaitMs));
            if (states.get(room.id)?.live) return;
            await chain(room, "터미널", [], keysResult(missed));
          })());
        } else if (!halted) follow(room.id, leadNext(room));
      } finally {
        release(room.id);
      }
    }
  }

  /** 그 역할이 곧 답할 자리. AI를 띄우기 전까지 일하는 중으로 보인다. */
  const placeholder = (room: Room, role: Role): Live => ({ runId: crypto.randomUUID(), ai: room.roles[role], role, text: "", tool: null, detail: null, began: Date.now() });

  /** 작업을 쌓고 돌린다. */
  function enqueue(room: Room, job: Omit<Job, "id">): void {
    active.add(room.id);
    jobs.set(room.id, [...(jobs.get(room.id) ?? []), { ...job, id: crypto.randomUUID() }]);
    failedJob.delete(room.id);
    onChange(room.id, "live");
    follow(room.id, pump(room));
  }

  /**
   * 쌓인 작업을 하나씩 돌린다. 같은 폴더를 고치므로 방마다 한 번에 하나다.
   * 만들기는 검토가 통과시킬 때까지(정해진 횟수 안에서) 고친다. 설계의 답은 팀장에게 가고, 승인된 합의안의 설계는 앱이 합의안과 함께 만들기에게 건넨다.
   */
  async function pump(stale: Room): Promise<void> {
    if (pumping.has(stale.id)) return;
    const job = (jobs.get(stale.id) ?? []).shift();
    if (!job) return;
    hold(stale.id);
    pumping.add(stale.id);
    const now = { job, began: Date.now(), before: null as FileStamp[] | null };
    current.set(stale.id, now);
    if (job.handoff) set(stale.id, { work: placeholder(stale, job.handoff.to) });
    let room = stale;
    const stop = stopKey(stale.id, "build");
    let problem: Problem | null = null;
    let who: Ai | null = null;
    let code: number | null = null;
    let toLead = "";
    try {
      room = (await backend.listRooms()).find((r) => r.id === stale.id) ?? stale;
      if (job.run) toLead = await runCard(room, job.run.card, job.run.dest);
      else if (job.handoff) {
        now.before = await backend.folderState(room.folder);
        if (job.handoff.to === "build") toLead = await build(room, job.request, job.handoff.task, job.images, now.before);
        else {
          await resetSessions(room, "design");
          const designed = await ask(room, "design", PROMPTS.task(job.handoff.task), job.images);
          // 팀장의 요약에서 빠지는 것이 없게, 승인된 합의안과 설계는 그대로 만들기에게 건넨다.
          if (job.approved && !designed.blocked) toLead = await build(room, job.request, PROMPTS.approved(job.handoff.task, designed.text), job.images, now.before);
          else toLead = PROMPTS.designed(designed.text, designed.blocked);
        }
      }
    } catch (e) {
      problem = e instanceof Stop ? e.problem : "failed";
      who = e instanceof Stop ? e.ai : null;
      code = e instanceof Stop ? e.code : null;
      if (problem) failedJob.set(room.id, job);
    } finally {
      const halted = stopped.has(stop) || problem !== null;
      stopped.delete(stop);
      pumping.delete(room.id);
      current.delete(room.id);
      workBrowser.delete(room.id);
      if (toLead && !halted) inbox.set(room.id, [...(inbox.get(room.id) ?? []), { first: toLead, request: job.request, images: job.images, depth: job.depth }]);
      // 팀장이 먼저 자리를 잡고 나서 작업의 자리를 비운다. 그 사이에 쉬는 것으로 보이지 않게 한다.
      if (!halted) follow(room.id, leadNext(room));
      set(room.id, problem ? { work: null, problem, who: who ?? undefined, code: code ?? undefined } : { work: null });
      // 멈추면 그때 기다리던 작업은 버렸으므로, 남은 것은 멈춘 뒤에 넘긴 것이다. 문제로 끝났으면 기다리게 둔다(다시를 누르면 돈다).
      if (!problem) follow(room.id, pump(room));
      release(room.id);
    }
  }

  /** 팀장이 쉬면 다음 것을 건넨다: 먼저 보내기로 고른 말, 작업의 결과, 쌓인 말의 차례로. */
  async function leadNext(room: Room): Promise<void> {
    if (states.get(room.id)?.live) return;
    if (!(queues.get(room.id) ?? [])[0]?.next) {
      const item = (inbox.get(room.id) ?? []).shift();
      if (item) return chain(room, "", [], item.first, null, item);
    }
    await sendNext(room);
  }

  /**
   * 계속 허용한 프로그램의 실행 카드 가운데 아직 묻는 중인 것 하나. 사용자의 말 하나에 정해진 번만 묻지 않고 돌린다.
   * 같은 명령이 계속 실패해 AI가 다시 구하기를 되풀이해도 끝없이 돌지 않게 한다.
   */
  async function allowedCard(room: Room): Promise<Confirm | null> {
    if ((autoRuns.get(room.id) ?? 0) >= MAX_AUTO_RUNS) return null;
    const allowed = new Set(await backend.listAllows(room.id));
    const card = (await backend.listConfirms(room.id)).find((c) => c.status === "pending" && allowed.has(allowKey(c) ?? ""));
    if (card) autoRuns.set(room.id, (autoRuns.get(room.id) ?? 0) + 1);
    return card ?? null;
  }

  /** 쌓인 말의 맨 앞을 보낸다. */
  async function sendNext(room: Room): Promise<void> {
    if (room.kind === "sample") return;
    const first = (queues.get(room.id) ?? []).shift();
    if (!first) return;
    onChange(room.id, "live");
    await say(room, first.body, first.attachments, first.replyTo);
  }

  /** 사용자의 말과 붙인 파일을 남기고 AI들의 답을 받는다. 일하는 중이면 쌓아 두고, 앞의 일이 끝나면 보낸다. */
  async function say(room: Room, body: string, attachments: string[] = [], replyTo: string | null = null): Promise<void> {
    if (room.kind === "sample") return;
    byUser.delete(room.id);
    nexts.delete(room.id);
    if (states.get(room.id)?.live) {
      queues.set(room.id, [...(queues.get(room.id) ?? []), { id: crypto.randomUUID(), body, attachments, replyTo }]);
      onChange(room.id, "live");
      return;
    }
    await backend.addMessage({ id: crypto.randomUUID(), roomId: room.id, author: "user", ai: null, role: null, body, createdAt: new Date().toISOString(), attachments, replyTo });
    onChange(room.id, "log");
    autoRuns.delete(room.id);
    keyRounds.delete(room.id);
    await chain(room, body, attachments, undefined, replyTo);
    await settled(room.id);
  }

  /**
   * 확인 카드에 대한 사용자의 결정. 승인이 아니면 나중에로 둔다.
   * 승인하면 앱이 실행하고(명령은 방의 폴더에서), 결과를 팀장에게 알려 사용자에게 전하게 한다.
   * dest는 내보내기에서 사용자가 고른 폴더다.
   * remember면 실행 카드의 프로그램을 그 방에서 계속 허용한다(`allowKey`). 다음부터 그 프로그램의 실행 카드는 묻지 않고 돈다.
   */
  async function decide(room: Room, card: Confirm, approve: boolean, dest?: string, remember = false): Promise<void> {
    if (approve) hold(room.id);
    try {
      const key = remember && approve ? allowKey(card) : null;
      await backend.decideConfirm(card.id, approve);
      if (key) {
        try { await backend.addAllow(room.id, key); }
        catch (error) {
          await backend.decideConfirm(card.id, false);
          throw error;
        }
      }
      onChange(room.id, "log");
      if (!approve) return;
      // 합의안: 실행할 것이 없다. 합의한 내용을 그대로 설계에게 넘기고, 검토는 그것에 비추어 본다.
      if (card.kind === "plan") {
        await backend.runConfirm(card.id);
        await backend.finishConfirm(card.id, true, "");
        onChange(room.id, "log");
        enqueue(room, { handoff: { to: "design", task: card.detail }, request: card.detail, images: [], depth: 0, approved: true });
        await settled(room.id);
        return;
      }
      // 멈추기: 도는 작업을 멈추고 기다리는 작업을 버린다. 팀장이 멈추기 전까지 바뀐 파일과 함께 결과를 받아 고칠 일을 넘긴다.
      if (card.kind === "halt") {
        const before = current.get(room.id)?.before ?? null;
        await backend.runConfirm(card.id);
        await stopWork(room.id);
        const after = before && (await backend.folderState(room.folder));
        const changed = before && after ? `\n${changeNote(before, after, "멈추기 전까지 바뀐 파일: 앱이 작업 전후의 폴더를 비교한 것")}` : "";
        await backend.finishConfirm(card.id, true, "");
        onChange(room.id, "log");
        inbox.set(room.id, [...(inbox.get(room.id) ?? []), { first: resultPrompt(card, true, `작업을 멈췄다. 바뀐 파일은 그대로 있다.${changed}`), request: card.summary, images: [], depth: 0 }]);
        await leadNext(room);
        await settled(room.id);
        return;
      }
      // 실행 카드는 작업 줄에서 돈다. 만들기가 돌고 있으면 그 뒤에 돈다. 결과는 팀장에게 간다.
      enqueue(room, { handoff: null, run: { card, dest }, request: card.summary, images: [], depth: 0, approved: false });
      await settled(room.id);
    } finally {
      if (approve) release(room.id);
    }
  }

  /** 승인한 실행 카드를 돌리고 팀장에게 건넬 결과를 만든다. 지우기와 내보내기는 뒤쪽이, 명령은 방의 폴더에서 셸이 한다. */
  async function runCard(room: Room, card: Confirm, dest?: string): Promise<string> {
    let ok = true;
    let result = "";
    const stop = stopKey(room.id, "build");
    if (card.kind === "browse") {
      while (leadBrowser.has(room.id) && !stopped.has(stop)) await leadBrowser.get(room.id);
    }
    if (stopped.has(stop)) {
      await backend.decideConfirm(card.id, false);
      onChange(room.id, "log");
      return "";
    }
    if (card.kind === "browse") {
      workBrowser.set(room.id, "build");
      const step = await backend.browserDo(room.id, `open ${card.detail}`, card.id)
        .catch((error) => ({ ok: false, note: String(error) }));
      try {
        await backend.finishConfirm(card.id, step.ok, step.note);
      } catch (error) {
        if (String(error) !== "not_running") throw error;
        // 꺼짐처럼 시작 전에 거절됐으면 같은 카드로 다시 시도할 수 있다.
        await backend.decideConfirm(card.id, false);
      }
      onChange(room.id, "log");
      return resultPrompt(card, step.ok, step.note);
    }
    try {
      const out = await backend.runConfirm(card.id, dest);
      if (!takesFiles(card.kind) && stopped.has(stop)) {
        await backend.finishConfirm(card.id, false, "");
        onChange(room.id, "log");
        return "";
      }
      if (card.kind === "start") {
        // 끝나지 않는 명령은 방의 터미널에서 띄워 둔다. 시간 제한이 없다. 출력은 팀장에게 터미널 상황으로 붙는다.
        try {
          const t = await backend.openTerm(room.id, room.folder, out);
          onChange(room.id, "terms");
          await new Promise((ok) => setTimeout(ok, termWaitMs));
          result = tr().record.startedTerminal(t.n);
        } catch (e) {
          ok = false;
          result = String(e);
        }
        await backend.finishConfirm(card.id, ok, result);
      } else if (!takesFiles(card.kind)) {
        const lines: string[] = [];
        const runId = `confirm-${card.id}`;
        // 실행 카드의 명령은 끝나지 않을 수 있다(개발 서버 같은 것). 정해진 시간이 지나면 멈춘다.
        let late = false;
        const timer = setTimeout(() => { late = true; void backend.cancel(runId); }, runLimitMs);
        try {
          await backend.runCli({ runId, cmd: "sh", args: ["-lc", out], prompt: "", cwd: room.folder }, (l) => lines.push(l));
        } catch (e) {
          ok = false;
          lines.push(late ? tr().record.commandTimeout(Math.round(runLimitMs / 60000)) : String(e));
        } finally {
          clearTimeout(timer);
        }
        result = lines.join("\n").slice(-2000);
        await backend.finishConfirm(card.id, ok, result);
      }
    } catch (e) {
      ok = false;
      result = String(e);
    }
    onChange(room.id, "log");
    return resultPrompt(card, ok, result);
  }

  /** 나중에로 둔 카드를 삭제한다. 실행하지 않고, AI도 부르지 않는다. */
  async function dismiss(room: Room, card: Confirm): Promise<void> {
    await backend.dismissConfirm(card.id);
    onChange(room.id, "log");
  }

  /** 그 자리에서 답하는 AI를 멈춘다. 막 띄우는 중이면 뒤쪽이 아직 이 실행을 모른다. 알 때까지, 또는 스스로 끝날 때까지 다시 보낸다. */
  async function stopLane(roomId: string, lane: Lane): Promise<void> {
    const key = stopKey(roomId, lane === "live" ? "lead" : "build");
    stopped.add(key);
    for (let live = states.get(roomId)?.[lane]; live && stopped.has(key); live = states.get(roomId)?.[lane]) {
      if (await backend.cancel(live.runId)) break;
      await new Promise((r) => setTimeout(r, 100));
    }
  }

  /** 버린 작업 가운데 승인한 실행 카드는 나중에로 돌린다. 실행하지 않았으므로 다시 누를 수 있다. */
  async function later(roomId: string, gone: Job[]): Promise<void> {
    for (const j of gone) if (j.run) await backend.decideConfirm(j.run.card.id, false).catch(() => {});
    if (gone.some((j) => j.run)) onChange(roomId, "log");
  }

  /** 도는 작업을 멈추고 기다리는 작업을 버린다. 팀장은 멈추지 않는다. */
  async function stopWork(roomId: string): Promise<void> {
    const gone = jobs.get(roomId) ?? [];
    // 실행 카드는 실행 ID가 생기기 전에도 멈춤을 알아야 한다.
    const run = current.get(roomId)?.job.run;
    if (run) {
      stopped.add(stopKey(roomId, "build"));
      jobs.delete(roomId);
      await later(roomId, gone);
      await backend.cancel(`confirm-${run.card.id}`);
      return;
    }
    await later(roomId, gone);
    jobs.delete(roomId);
    if ((states.get(roomId) ?? IDLE).work || pumping.has(roomId)) await stopLane(roomId, "work");
  }

  return {
    ended: (roomId: string): Ended | null => endings.get(roomId) ?? null,
    state: (roomId: string): TalkState => states.get(roomId) ?? IDLE,
    /** 사용자의 말을 보낸다. 일하는 중이면 쌓인다. 곧바로 보낸 경우는 그 일이(실패, 멈춤 포함) 끝나면 돌아온다. replyTo는 답글이 가리키는 말의 id다. */
    say,
    /** 그 방에서 차례를 기다리는 작업(지금 도는 것은 빼고). */
    jobs: (roomId: string): Waiting[] =>
      (jobs.get(roomId) ?? []).map((j) => ({ id: j.id, to: j.run ? "run" : j.handoff!.to, label: j.run ? ACTION[shownKind(j.run.card)] : ROLE_NAME[j.handoff!.to], task: taskOf(j) })),
    /** 기다리는 작업을 지운다. 실행 카드였으면 나중에로 돌린다. 팀장은 다음에 받는 [뒤에서 도는 작업]에서 안다. */
    async unjob(roomId: string, id: string): Promise<void> {
      const gone = (jobs.get(roomId) ?? []).filter((j) => j.id === id);
      jobs.set(roomId, (jobs.get(roomId) ?? []).filter((j) => j.id !== id));
      onChange(roomId, "live");
      await later(roomId, gone);
      void quiet(roomId);
    },
    /** 팀장(1:1이면 그 AI)이 추천한 다음 말. */
    next: (roomId: string): string | null => nexts.get(roomId) ?? null,
    /** 그 방에 쌓인 말. */
    queue: (roomId: string): Queued[] => queues.get(roomId) ?? [],
    /** 쌓인 말을 지운다. */
    unqueue(roomId: string, id: string): void {
      queues.set(roomId, (queues.get(roomId) ?? []).filter((q) => q.id !== id));
      onChange(roomId, "live");
    },
    /**
     * 쌓인 말을 바로 보낸다. 쉬는 중이면 곧바로 보낸다.
     * 일하는 중이면 지금 답하는 AI는 끊지 않고, 그 답이 끝나는 대로 남은 넘기기를 건너뛰고 이 말을 보낸다.
     */
    async sendNow(room: Room, id: string): Promise<void> {
      if (room.kind === "sample") return;
      const q = queues.get(room.id) ?? [];
      const item = q.find((x) => x.id === id);
      if (!item) return;
      queues.set(room.id, [{ ...item, next: true }, ...q.filter((x) => x.id !== id).map((x) => ({ ...x, next: false }))]);
      if (states.get(room.id)?.live) {
        steering.add(room.id);
        onChange(room.id, "live");
        return;
      }
      await sendNext(room);
    },
    /** 답을 받지 못한 마지막 말을 처음부터 다시 한다. 말을 또 남기지는 않는다. */
    async retry(room: Room): Promise<void> {
      if (room.kind === "sample") return;
      // 작업이 실패했으면 그 작업을 다시 한다.
      const job = failedJob.get(room.id);
      if (job) {
        set(room.id, { problem: null });
        enqueue(room, job);
        return settled(room.id);
      }
      const last = (await backend.listMessages(room.id)).filter((m) => m.author === "user").at(-1);
      if (last) await chain(room, last.body, last.attachments, undefined, last.replyTo);
      await settled(room.id);
    },
    decide,
    dismiss,
    /** 팀장(1:1이면 그 AI)의 대화를 지금 새로 연다. 인계 노트를 받아 두고, 다음 말부터 새 대화로 이어간다. 일하는 중이면 하지 않는다. */
    async renew(stale: Room): Promise<void> {
      if (stale.kind === "sample") return;
      if (states.get(stale.id)?.live) return;
      const room = (await backend.listRooms()).find((r) => r.id === stale.id) ?? stale;
      const live: Live = { runId: crypto.randomUUID(), ai: room.roles.lead, role: "lead", text: "", tool: null, detail: null, began: Date.now() };
      hold(room.id);
      set(room.id, { live, problem: null });
      let renewed = false;
      try {
        await handover(room, live);
        renewed = true;
      } finally {
        try {
          const halted = stopped.delete(room.id);
          steering.delete(room.id);
          set(room.id, { live: null, problem: null });
          if (renewed && !halted) follow(room.id, leadNext(room));
        } finally {
          release(room.id);
        }
      }
    },
    /** 답하는 중이면 멈춘다. 팀장도 작업도 멈추고, 쌓인 작업과 결과도 버린다. */
    async stop(roomId: string): Promise<void> {
      const s = states.get(roomId) ?? IDLE;
      if (!s.live && !s.work && !pumping.has(roomId)) return;
      if (active.has(roomId)) byUser.add(roomId);
      inbox.delete(roomId);
      await Promise.all([s.live ? stopLane(roomId, "live") : null, stopWork(roomId)]);
    },
  };
}
export type Talk = ReturnType<typeof createTalk>;
