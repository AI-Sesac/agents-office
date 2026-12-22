import { tr } from "./i18n/lang";
import { ko } from "./i18n/ko";
import type { Backend } from "./backend";
import { formatBrowserResult, MAX_BROWSER_ROUNDS, mismatchedBrowserTags, parseBrowser, stripBrowser, type BrowserLook } from "./browser";
import { fileName, isImage, withFiles } from "./attach";
import { EMPTY, type Catalog } from "./models";
import { retask, type Known } from "./recommend";
import { ACTION, allowKey, cardAuthors, parseConfirms, promptAction, resultPrompt, shownKind, type Confirm } from "./confirm";
import { ON_WINDOWS } from "./platform";
import { ROLE_NAME, ROLES, WRITES, type Ai, type Role } from "./roles";
import type { Room } from "./rooms";
import { refAis, refNotes, transcript } from "./ref";
import { withReply } from "./reply";
import { extractUrls, formatPages } from "./web";
import { asksLength, beforeSave, savedLength, withLength, type SavedLength } from "./length";
import { TERMINAL_REMINDER, keysResult, parseKeys, sendKeys, termNote } from "./terminal";
import { CODEX_COMMAND_REMINDER, INSTRUCTIONS, MAX_FIXES, MAX_HANDOFFS, PROMPTS, SOLO_INSTRUCTION, WINDOWS_CODEX_REMINDER, changeNote, changedFiles, declinedHandoff, instructionLanguageLine, lengthNote, parseHandoff, parseNext, parseVerdict, promisedHandoff, saysHandoff, visible, visibleLead, type FileStamp } from "./team";
import { Steer, Stop, type Blocked, type Inbox, type Job, type Lane, type Live, type Problem, type Queued, type Said, type Scope, type Step, type TalkState, type Waiting } from "./talk/types";
import { problemOf } from "./talk/outcome";
import { createTurn } from "./talk/turn";
import { createFlow, IDLE } from "./talk/flow";
import { createTab } from "./talk/tab";
import { createCards } from "./talk/cards";
import { createGate } from "./talk/gate";

export type { Approval, Ended, Live, Problem, Queued, TalkState, Waiting } from "./talk/types";

export function busyOf(s: TalkState, ai?: Ai): Live | null {
  if (!ai) return s.live ?? s.work;
  return [s.live, s.work].find((live) => live?.ai === ai) ?? null;
}

export function busyRooms(rooms: Room[] | null, state: (id: string) => TalkState): Room[] {
  return (rooms ?? []).filter((room) => busyOf(state(room.id)));
}

/** 그 역할이 도는 자리. 팀장은 live, 나머지는 작업(work)이다. */
const laneOf = (role: Role): Lane => (role === "lead" ? "live" : "work");
const newLive = (room: Room, role: Role): Live => ({ runId: crypto.randomUUID(), ai: room.roles[role], role, text: "", tool: null, detail: null, began: Date.now() });
const currentRoom = (rooms: Room[], stale: Room) => rooms.find((room) => room.id === stale.id) ?? stale;

function append<T>(map: Map<string, T[]>, id: string, items: T[]): void {
  map.set(id, [...(map.get(id) ?? []), ...items]);
}

/** 답에 합의안 카드가 있는지. */
const planned = (raw: string) => parseConfirms(raw).some((c) => c.kind === "plan");
const taskOf = (j: Job) => (j.run ? j.run.card.summary : j.handoff?.task ?? "");
const newScope = (): Scope => ({ granted: new Set() });
const join = (parts: string[]) => parts.filter((s) => s.trim()).join("\n\n");
/** 지시문의 판. 글이 한 자라도 바뀌면 달라진다. */
export const stamp = (text: string) => {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0;
  return h.toString(36);
};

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
 * known은 앱이 이미 읽어 둔 연결 상태와 사용량이다. 띄우기 전의 확인에 쓰고, 여기서 새로 묻지 않는다.
 * 터미널이 생기면 onChange(방, "terms"), 모델 거절 기록이 바뀌면 onChange(방, "models"), 흐름이 끝나면 onChange(방, "settled")를 부른다.
 */
export function createTalk(backend: Backend, onChange: (roomId: string, what: "live" | "log" | "usage" | "terms" | "models" | "settled") => void, catalog: () => Promise<Catalog> = async () => EMPTY, runLimitMs = RUN_LIMIT_MS, termWaitMs = TERM_WAIT_MS, known: () => Known = () => ({})) {
  const states = new Map<string, TalkState>();
  const stopped = new Set<string>();
  const queues = new Map<string, Queued[]>();
  // 첫 저장이 끝나기 전에는 live가 없어도 이 방의 다음 말은 기다려야 한다.
  const saving = new Set<string>();
  const closed = new Set<string>();
  const leadBusy = (id: string) => closed.has(id) || saving.has(id) || !!states.get(id)?.live;
  const appNote = (roomId: string, body: string) =>
    backend.addMessage({ id: crypto.randomUUID(), roomId, author: "app", ai: null, role: null, body, createdAt: new Date().toISOString(), attachments: [] });
  // 사용자의 말 하나에 묻지 않고 돌린 실행 카드의 수.
  const autoRuns = new Map<string, number>();
  // 팀장이 이번 흐름에서 키를 보낸 방과 보내지 못한 터미널 번호. 흐름이 끝나면 출력을 읽어 팀장에게 돌려준다.
  const keysSent = new Map<string, number[]>();
  /** 팀장(1:1이면 그 AI)이 추천한 다음 말. 새 답이 오면 바뀌고, 사용자가 말을 보내면 지운다. */
  const nexts = new Map<string, string>();
  // 사용자의 말 하나에 키 결과를 돌려준 횟수.
  const keyRounds = new Map<string, number>();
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
      await appNote(room.id, body);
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
  // 자료 보내기를 취소해 팀장에게 건네지 않은 결과. "다시"를 누르면 일을 처음부터 되풀이하지 않고 이것을 다시 묻는다. 다음 말을 보내면 버린다.
  const heldResult = new Map<string, Inbox>();
  // 방마다 지금 도는 작업, 시작한 때, 시작할 때의 폴더(멈추면 이것과 비교해 바뀐 파일을 알린다), 그 작업이 쓰는 배정.
  const current = new Map<string, { job: Job; began: number; before: FileStamp[] | null; room: Room }>();
  /** 팀장에게 붙이는 작업의 진행. 도는 작업도 기다리는 작업도 없으면 빈 글. 맡긴 일의 글은 팀장인 ai가 쓴 것만 옮기고, 다른 AI가 쓴 것(만들기가 낸 카드 따위)은 종류만 알린다. 마지막 도구와 그 대상도 ai가 쓴 것만 옮긴다. */
  function workNote(roomId: string, ai: Ai): string {
    const now = current.get(roomId);
    const waiting = jobs.get(roomId) ?? [];
    if (!now && !waiting.length) return "";
    const w = (states.get(roomId) ?? IDLE).work;
    const brief = (t: string) => t.split("\n").map((l) => l.trim()).filter(Boolean).join(" ").slice(0, 300);
    const own = (j: Job) => j.by.every((a) => a === ai);
    const lines = ["[뒤에서 도는 작업: 앱이 알린다]"];
    if (now) {
      const min = Math.floor((Date.now() - now.began) / 60000);
      lines.push(`- 지금: ${now.job.run ? `사용자가 승인한 ${promptAction(shownKind(now.job.run.card))}을 하는 중` : w ? `${ko.names[w.role]}(${ko.names[w.ai]})가 일하는 중` : "다음 단계로 넘어가는 중"}. 시작한 지 ${min ? `${min}분` : "1분 안"}.${w?.tool && w.ai === ai && own(now.job) ? ` 마지막 작업: ${w.tool}${w.detail ? ` ${w.detail}` : ""}` : ""}`);
      if (own(now.job)) lines.push(`- 맡긴 일: ${brief(taskOf(now.job))}`);
    }
    if (waiting.length) lines.push(`- 차례를 기다리는 작업 ${waiting.length}개:`, ...waiting.map((j) => `  - ${own(j) ? brief(taskOf(j)) : j.run ? promptAction(shownKind(j.run.card)) : ko.names[j.handoff!.to]}`));
    lines.push("- 사용자가 위 작업을 바꾸면 작은 수정도 넘기기 전에 지금 멈출지 끝난 뒤 고칠지 네 추천과 함께 먼저 묻고 답을 기다린다. 이미 정한 순서는 그대로 따르고(멈추기는 halt 카드), 별개 요청과 확인 카드 결과에는 다시 묻지 않는다.");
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
  const flow = createFlow({
    idle: (id) => !saving.has(id) && idle(id),
    stored: (roomId) => states.get(roomId),
    pendingCards: (roomId) => backend.listConfirms(roomId),
    onPending: (roomId) => onChange(roomId, "live"),
    onSettled: (roomId) => onChange(roomId, "settled"),
  });

  const isBusy = (id: string) => closed.has(id) || saving.has(id) || flow.pending(id) || !idle(id);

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
    void flow.quiet(roomId);
  };
  const endLane = (roomId: string, lane: Lane, problem: Problem | null, who: Ai | null, code: number | null) =>
    set(roomId, problem ? { [lane]: null, problem, who: who ?? undefined, code: code ?? undefined } : { [lane]: null });

  const turn = createTurn(backend, {
    show: (room, role, live, change) => set(room.id, { [laneOf(role)]: Object.assign(live, change), problem: null }),
    stopped, stopKey, CODEX_POLL_MS, join, formatBlocked,
  });

  const gate = createGate(backend, {
    catalog, known, onChange, stopped, stopKey, laneOf,
    show: (room, role, live, change) => set(room.id, { [laneOf(role)]: Object.assign(live, change), problem: null }),
  });

  /** 팀장(1:1이면 그 AI)의 대화가 정해진 만큼(ROTATE_AT) 찼는지. 대화창 크기를 모르면(제미나이) 차지 않은 것으로 본다. */
  async function full(room: Room, ai: Ai): Promise<boolean> {
    const u = (await backend.listUsage(room.id)).find((x) => x.ai === ai && x.role === "lead");
    return !!u && u.used !== null && !!u.window && u.used / u.window >= ROTATE_AT;
  }

  /**
   * 팀장이 새 대화로 시작할 때 건네는 앞선 대화. 인계 노트가 있으면 노트와 그 뒤의 말을, 없으면 앞선 말을 글로 건넨다.
   * 마지막 사용자의 말(지금 보낼 말)은 빼고, 말은 최근 것부터 12,000자까지.
   * by는 그 글에 말이 담긴 AI들이다. 글과 같은 목록에서 뽑아, 확인받은 것과 보내는 것이 어긋나지 않게 한다.
   * 받는 AI가 전에 받았을 말도 빼지 않는다. 방에 남은 말은 누가 무엇을 받았는지의 증거가 아니다.
   * 앱이 팀장 대신 적은 안내도 팀장의 말로 남고, 보내기를 취소한 말도 남는다.
   * 되묻기(reminding)에는 지금 보낼 말이 따로 없다. 사용자의 마지막 말과 그 뒤의 답까지 모두 건네야 새 팀장이 무엇을 넘길지 안다.
   */
  async function pastFor(room: Room, reminding: boolean): Promise<{ past: string; by: Ai[] }> {
    const all = await backend.listMessages(room.id);
    const prior = reminding ? all : all.slice(0, all.map((m) => m.author).lastIndexOf("user"));
    const note = await backend.getHandover(room.id, "lead");
    const after = note ? transcript(prior.filter((m) => m.createdAt > note.createdAt)) : transcript(prior);
    const parts = [
      note && `[앞의 대화가 쓴 인계 노트]\n${note.note}`,
      after && `[${note ? "그 뒤의 대화" : "이 방의 앞선 대화"}. 이어서 일한다.]\n${after}`,
    ].filter(Boolean);
    if (!parts.length) return { past: "", by: [] };
    // 인계 노트에는 마지막 사용자의 말 뒤에 오간 일도 담긴다.
    const by = (note ? all : prior).flatMap((m) => (m.author === "ai" && m.ai ? [m.ai] : []));
    return { past: `${parts.join("\n\n")}\n\n---\n\n`, by: [...new Set(by)] };
  }

  /**
   * 팀장의 대화를 새로 연다. 앞의 대화에게 인계 노트를 받아 적고(화면에 보이지 않고 대화에 남지 않는다) 대화 id를 버린다.
   * 노트를 받지 못해도 대화는 버린다. 그때는 다음 대화가 앞선 말을 글로 받는다.
   */
  async function handover(room: Room, live: Live, model: string): Promise<void> {
    const ai = room.roles.lead;
    const resume = await backend.getSession(room.id, ai, "lead");
    if (resume) {
      const at = new Date().toISOString();
      // 따로 띄우므로 멈추기가 이 실행을 끊게 상태에 둔다. 끝나면 원래 것으로 돌린다.
      const own: Live = { ...live, runId: crypto.randomUUID() };
      set(room.id, { live: own, problem: null });
      const r = await turn(room, "lead", PROMPTS.handover, resume, own, [], model, { silent: true });
      set(room.id, { live, problem: null });
      // 멈췄으면 옮기지 않는다. 앞의 대화를 그대로 둔다.
      if (stopped.has(room.id)) return;
      const note = visible(r.raw).trim();
      if (r.ok && !r.lost && note) await backend.setHandover(room.id, "lead", note, at);
    }
    await backend.setSession(room.id, ai, "lead", null);
    onChange(room.id, "usage");
  }

  /** 확인 카드를 만든다. ai는 카드를 쓴 AI다. 승인한 뒤 카드의 글과 결과를 다른 회사로 건네기 전에 이것으로 묻는다(`cardAuthors`). */
  async function addCard(room: Room, card: Pick<Confirm, "kind" | "summary" | "detail">, ai: Ai): Promise<void> {
    const id = crypto.randomUUID();
    await backend.addConfirm({ ...card, id, roomId: room.id, createdAt: new Date().toISOString(), ai });
    pendingCard(room.id, id);
  }

  function pendingCard(roomId: string, id: string) {
    const cards = flow.fresh.get(roomId) ?? new Set<string>();
    cards.add(id);
    flow.fresh.set(roomId, cards);
    onChange(roomId, "log");
  }

  const tab = createTab(backend, {
    stopped,
    show: (room, role, live, change) => set(room.id, { [laneOf(role)]: Object.assign(live, change), problem: null }),
    addCard,
  });

  const { runCard, openPlan, closePlans } = createCards(backend, {
    stopped, stopKey, tab, onChange, pendingCard, runLimitMs, termWaitMs,
  });

  /**
   * 역할 하나에게 말을 건네고 답을 받아 남긴다. 받지 못하면 Stop을 던진다.
   * from은 건넬 글을 만든 AI들, steps는 이 작업에서 이어질 단계다(다른 회사로 보내기 전의 확인에 쓴다, `talk/gate.ts`).
   * 확인받은 대안은 room에 그대로 적용된다. 부르는 쪽의 다음 단계도 바뀐 배정을 쓴다.
   * closing은 답을 다 받은 뒤, 남기기 전에 앱의 줄을 더한 글을 돌려준다. AI의 글은 그대로 둔다.
   */
  async function ask(room: Room, role: Role, prompt: string, images: string[], scope: Scope, from: Ai[] = [], steps: Step[] = [], closing?: (answer: string, raw: string) => string | Promise<string>): Promise<Said> {
    // 바로 보낼 말이 있으면 팀장을 더 띄우지 않는다. 지금까지 남은 말은 그대로 둔다.
    if (role === "lead" && steering.has(room.id)) throw new Steer();
    const live = newLive(room, role);
    const stop = stopKey(room.id, role);
    set(room.id, { [laneOf(role)]: live, problem: null });
    const solo = room.mode === "solo";
    const reminding = prompt === PROMPTS.remind;
    const shown = role === "lead" && !solo ? visibleLead : visible;
    const browser = role !== "design" && room.kind !== "sample"
      && await backend.browserStatus().then((status) => status.on && status.apps.length > 0, () => false);
    // 사용자와 말하는 쪽(팀장, 1:1의 AI)에게는 방의 터미널 상황을 붙인다.
    if (role === "lead" || (role === "review" && browser)) prompt = (await termNote(backend, room.id).catch(() => "")) + prompt;
    // 팀장에게는 뒤에서 도는 작업의 진행을 붙인다. 사용자가 중간에 바꾸라고 하면 이것을 보고 판단한다.
    const note = role === "lead" && !solo ? workNote(room.id, live.ai) : "";
    // 띄우기 직전에 팀장의 AI를 바꾸면 이 글도 다른 AI가 쓴 것이 된다.
    if (note) from = [...from, live.ai];
    prompt = note + prompt;
    const tried: string[] = [];
    /** 지금 배정된 AI로 한 번 띄운다. 띄우기 전의 확인을 모두 마친 뒤에만 띄운다. */
    const start = async () => {
      const model = await gate.ready(room, role, live);
      const { ai } = live;
      // 대화가 정해진 만큼 찼으면 인계 노트를 받고 새 대화로 옮긴다(대화창 크기를 아는 AI만).
      if (role === "lead" && (await full(room, ai))) await handover(room, live, model);
      // 지시문은 그 역할과의 대화 첫 턴에만 붙인다.
      const instruction = solo ? SOLO_INSTRUCTION(browser, ai) : INSTRUCTIONS(role, browser, ai);
      // exec로 만든 대화에는 office_read를 추가할 수 없다. 화면에 남은 대화로 한 번만 새로 시작한다.
      const prefix = ai === "codex" ? "rpc1:" : "";
      const rules = prefix + stamp(instruction);
      const languageLine = instructionLanguageLine();
      const saved = await backend.getSession(room.id, ai, role);
      const previous = saved ? await backend.getRules(room.id, ai, role) : null;
      const resume = prefix && !previous?.startsWith(prefix) ? null : saved;
      /**
       * 새 대화의 첫 글. 새 대화는 모두 이것으로 연다. 담긴 말의 출처를 확인받은 뒤에만 글을 돌려준다.
       * 사용자와 직접 말하는 쪽(팀장, 1:1의 AI)이 새 대화로 시작하는데 방에 앞선 대화가 있으면, 그것을 글로 건넨다.
       * 1:1 방을 팀으로 키웠을 때, 이어가던 대화가 사라졌을 때, 맡는 AI가 바뀌었을 때가 그렇다.
       */
      const first = async (text: string): Promise<string> => {
        const { past, by } = role === "lead" ? await pastFor(room, reminding) : { past: "", by: [] };
        await gate.send(room, role, live, model, [...from, ...by], scope, steps);
        if (stopped.has(stop)) throw new Stop(null);
        return `${instruction}\n\n---\n\n${past}${text}`;
      };
      const opening = resume ? null : await first(prompt);
      if (resume) await gate.send(room, role, live, model, from, scope, steps);
      await gate.commit(room);
      // 이어 가는 대화가 다른 판의 지시문을 받았으면(앱이 바뀐 뒤) 이번 턴에 새 지시문을 한 번 다시 붙인다.
      const renew = resume !== null && previous !== rules;
      // 첫 턴의 지침만으로는 Windows 코덱스가 이전 사본을 시험하거나 직접 삭제한 적이 있다.
      const reminder = ai === "codex" && (solo || WRITES.includes(role))
        ? (ON_WINDOWS ? WINDOWS_CODEX_REMINDER : CODEX_COMMAND_REMINDER) : "";
      const again = (text: string) =>
        (renew ? `[앱의 알림: 지시문이 바뀌었다. 앞의 지시문 대신 아래를 따른다.]\n${instruction}\n\n---\n\n` : languageLine ? `${languageLine}\n\n` : "") +
        (role === "lead" ? TERMINAL_REMINDER : "") + reminder + text;
      let r = await turn(room, role, opening ?? again(prompt), resume, live, images, model, { browser });
      // 이어가려던 대화가 사라졌으면(기록이 지워진 경우) 새 대화로 한 번 더 한다.
      if (resume && r.lost && !stopped.has(stop)) {
        await backend.setSession(room.id, ai, role, null);
        const text = await first(prompt);
        live.runId = crypto.randomUUID();
        r = await turn(room, role, text, null, live, images, model, { browser });
      }
      return { r, ai, model, first, rules };
    };
    let run = await start();
    // 고른 모델이 거절됐거나 한도에 걸렸으면 까닭과 대안을 묻고, 고른 것으로 다시 한다. 조용히 바꾸지 않는다.
    // 답이 나오기 시작한 뒤에 걸렸으면 거기까지를 남기고 멈춘다. 다시 시도하면 그때 묻는다.
    while (!run.r.ok && !run.r.raw && !stopped.has(stop)) {
      const problem = problemOf(run.r);
      if ((problem !== "model" && problem !== "limit") || !(await gate.swap(room, role, live, run.model, problem, tried))) break;
      live.runId = crypto.randomUUID();
      run = await start();
    }
    const { ai, model: used, first, rules } = run;
    let { r } = run;
    const earlier: string[] = [];
    let askedForTags = false;
    let lastShot: string | undefined;
    let releaseBrowser: (() => void) | undefined;
    let halted: Stop | null = null;
    try {
      for (let round = 0; browser && round < MAX_BROWSER_ROUNDS && r.ok && !stopped.has(stop); round++) {
        const steps = parseBrowser(r.raw);
        const worker = tab.workBrowser.get(room.id);
        let notes: string[];
        let look: BrowserLook | undefined;
        if (!steps.length) {
          if (ai !== "codex" || askedForTags || !r.session || round + 1 === MAX_BROWSER_ROUNDS || !mismatchedBrowserTags(r.raw)) break;
          askedForTags = true;
          notes = ["명령을 실행하지 않았다. 시작 태그와 끝 태그가 다르다. <browser>와 </browser> 사이에 명령을 다시 써라."];
        } else if (role === "lead" && worker) {
          notes = [`지금 ${ko.names[worker]} 작업에서 브라우저를 쓰고 있습니다.`];
        } else {
          if (role === "lead") {
            if (!releaseBrowser) {
              tab.leadBrowser.set(room.id, new Promise<void>((resolve) => { releaseBrowser = resolve; }));
            }
          } else {
            // 작업이 먼저 쓴 탭은 일이 끝날 때까지 팀장이 조작하지 않는다.
            for (const waiting of tab.waitForLead(room.id, stop)) await waiting;
            if (stopped.has(stop)) break;
            tab.workBrowser.set(room.id, role);
          }
          ({ notes, look } = await tab.browseBatch(room, role, live, steps, stop));
        }
        if (stopped.has(stop)) break;
        if (look?.shot) lastShot = `첨부/브라우저/${fileName(look.shot)}`;
        if (steps.length) earlier.push(shown(r.raw));
        const result = steps.length ? formatBrowserResult(notes, look, look?.shot ? lastShot : undefined, round + 1 === MAX_BROWSER_ROUNDS) : notes[0];
        const pictures = look?.shot ? [look.shot] : [];
        const session = r.session;
        const nextTurn = (text: string, sid: string | null) => {
          set(room.id, { [laneOf(role)]: Object.assign(live, { runId: crypto.randomUUID(), text: join(earlier), tool: null, detail: null }) });
          return turn(room, role, text, sid, live, pictures, used, { browser });
        };
        const blocked = r.blocked;
        const context = join([prompt, join(earlier), result]);
        r = await nextTurn(session ? result : await first(context), session);
        if (session && r.lost && !stopped.has(stop)) {
          await backend.setSession(room.id, ai, role, null);
          // 태그 오류에는 앞서 실행한 결과가 없다. 새 대화에 원래 요청을 주면 제출이 반복될 수 있다.
          if (!steps.length) break;
          r = await nextTurn(await first(context), null);
        } else if (r.ok) {
          r.session ??= session;
        }
        r.blocked = join([blocked, r.blocked]);
      }
    } catch (e) {
      // 새 대화로 옮기기 전의 확인을 취소했거나 멈췄다. 그때까지 한 말은 남기고 끝낸다.
      if (!(e instanceof Stop)) throw e;
      halted = e;
      r = { ...r, ok: false, raw: "" };
    } finally {
      if (releaseBrowser) {
        tab.leadBrowser.delete(room.id);
        releaseBrowser();
      }
    }
    r.raw = browser && ai === "codex" && mismatchedBrowserTags(r.raw) ? tr().record.browserSyntax : stripBrowser(r.raw);
    const cancelled = stopped.has(stop);
    // 검토가 판정 한 줄만 쓰면 보이는 글이 비어 검토의 말이 사라진다(가벼운 모델에서 있었다). 판정을 글로 남긴다.
    const bare = shown(r.raw);
    const finalText = bare || (role === "review" && r.ok && /<verdict>/i.test(r.raw) ? (parseVerdict(r.raw) === "fix" ? tr().record.needsFix : tr().record.passesReview) : "");
    const answer = join([...earlier, finalText]) || (lastShot ? tr().record.checkedScreen : "");
    // 멈추면 그때까지 흘러나온 글은 남긴다. 답이 끊겼을 때도 남기고 끊겼다고 적는다(cut). 긴 답이 통째로 사라지지 않게 한다.
    // 모델이 거절된 것, 이어가려던 대화가 사라진 것은 답이 시작되기 전의 일이라 남길 글이 없다.
    const cut = !r.ok && !cancelled;
    const text = closing && r.ok && !cancelled ? await closing(answer, r.raw) : answer;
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
    if (halted) throw halted;
    if (cancelled) throw new Stop(null);
    if (!r.ok) throw new Stop(problemOf(r), ai, r.fail === "server" ? r.code : null);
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
      await addCard(room, c, ai);
    }
    // 팀장이 터미널에 보낸 키. 확인을 거치지 않는다(대표님 결정, 2026-12-02).
    const sends = role === "lead" ? parseKeys(r.raw) : [];
    if (sends.length) {
      const { missed } = await sendKeys(backend, room.id, sends);
      append(keysSent, room.id, missed);
    }
    return { raw: r.raw, text, blocked: r.blocked, ai };
  }

  /**
   * 넘겨받은 일 하나는 새 대화로 시작한다. 받는 쪽은 필요한 것을 머리말로 모두 받으므로 앞의 대화가 필요 없고,
   * 이어가면 대화만 무거워진다. 검토는 앞의 판단에 끌려가지 않는다. 같은 일을 고치는 동안은 이어간다.
   */
  async function resetSessions(room: Room, ...roles: Role[]): Promise<void> {
    for (const role of roles) await backend.setSession(room.id, room.roles[role], role, null);
  }

  /**
   * 만들기에게 시키고, 검토가 통과시킬 때까지(정해진 횟수 안에서) 고치게 한다. 팀장에게 돌려줄 글과, 앱이 센 글자 수를 만든다.
   * by는 task를, asked는 request를 쓴 AI들이다. request는 검토만 받는다.
   * before는 작업을 시작할 때의 폴더다. 고친 뒤의 검토도 이것과 비교한다(고정점).
   */
  async function build(room: Room, request: string, task: string, images: string[], before: FileStamp[] | null, scope: Scope, by: Ai[], asked: Ai[]): Promise<Pick<Inbox, "first" | "from" | "length">> {
    await resetSessions(room, "build", "review");
    // 앞의 요청에서 정한 길이는 팀장이 지시에 옮겨 적는다.
    const limits = `${request}\n${task}`;
    const counts = asksLength(limits);
    let length = undefined as SavedLength;
    const note = (to: "review" | "lead") => lengthNote(counts ? length ?? null : undefined, to);
    // 만들고 고칠 때마다 다시 센다. 보고, 검토, 최종 답이 같은 값을 쓴다.
    let after: FileStamp[] | null = null;
    const look = async () => (after = before && (await backend.folderState(room.folder)));
    const built = counts ? async (answer: string) => {
      length = await savedLength(backend, room.id, before, await look());
      return withLength(answer, length, limits, false);
    } : undefined;
    const changes = async () => {
      // 글자 수를 세면서 이미 본 폴더는 다시 읽지 않는다.
      if (!counts) await look();
      return before && after ? changeNote(before, after) : "";
    };
    // 이 작업에서 글이 오가는 길: 맡긴 쪽 → 만들기 ↔ 검토 → 팀장.
    const steps = (): Step[] => [
      { role: "build", from: [room.roles.review] },
      { role: "review", from: [...by, ...asked, room.roles.build] },
      { role: "lead", from: [room.roles.build, room.roles.review] },
    ];
    let report = await ask(room, "build", join([PROMPTS.task(task), counts ? PROMPTS.counting : ""]), images, scope, by, steps(), built);
    const wrote = [report.ai];
    for (let fixes = 0; ; fixes++) {
      const review = await ask(room, "review", PROMPTS.review(request, task, report.text, join([await changes(), note("review")])), images, scope, [...by, ...asked, ...wrote], steps(), (answer) => withLength(answer, length, limits, false));
      wrote.push(review.ai);
      const verdict = parseVerdict(review.raw);
      if (verdict === "pass" || fixes >= MAX_FIXES) return { first: PROMPTS.built(report.text, verdict, review.text, [report.blocked, review.blocked].filter(Boolean).join("\n\n"), note("lead")), from: wrote, length };
      report = await ask(room, "build", PROMPTS.fix(review.text), [], scope, [review.ai], steps(), built);
      wrote.push(report.ai);
    }
  }

  /**
   * 팀장의 차례 하나: 사용자의 말(또는 작업이나 확인 카드의 결과)을 팀장이 받아 답한다. first를 주면 팀장에게는 그 글이 먼저 간다.
   * 팀장이 넘기면 작업으로 쌓고 팀장은 바로 쉰다. 작업은 뒤에서 차례로 돌고(pump), 결과는 다시 팀장에게 온다(inbox).
   * from은 작업의 결과를 받을 때 그 작업의 사용자 요청, 이미지, 넘긴 횟수다.
   */
  async function chain(stale: Room, body: string, attachments: string[], first?: string, replyTo?: string | null, from?: Omit<Inbox, "first">): Promise<void> {
    if (leadBusy(stale.id)) return;
    flow.active.add(stale.id);
    flow.hold(stale.id);
    heldResult.delete(stale.id);
    // 기다리지 않고 바로 자리를 잡는다. 앞의 작업이 끝나고 팀장이 받기까지 쉬는 것으로 보이는 틈이 없게 하고, 둘이 함께 시작하지 않게 한다.
    set(stale.id, { live: newLive(stale, "lead") });
    let problem: Problem | null = null;
    let who: Ai | null = null;
    let code: number | null = null;
    let room = stale;
    try {
      // 화면이 들고 있는 방은 낡았을 수 있다. 역할과 추론 수준는 저장된 것을 따른다.
      room = currentRoom(await backend.listRooms(), stale);
      await syncRules(room);
      // 붙인 파일은 글 뒤에 경로로 적어 건넨다. 이미지는 옵션으로 받는 AI를 위해 절대 경로도 함께 준다.
      // 답글이면 가리킨 말을 앞에 인용으로 적는다.
      const target = replyTo ? (await backend.listMessages(stale.id)).find((m) => m.id === replyTo) : null;
      // 글에 다른 말이나 방의 아이디를 적었으면 그 내용을 찾아 뒤에 적는다.
      const request = from?.request ?? withFiles(join([withReply(body, target), await refNotes(body, backend)]), attachments);
      const images = from?.images ?? attachments.filter(isImage).map((p) => `${room.folder}/${p}`);
      const depth = from?.depth ?? 0;
      const scope = from?.scope ?? newScope();
      // 새 말이면 작업에 맞춰 배정을 다시 본다. 뒤에서 작업이 돌거나 기다리는 동안에는 바꾸지 않는다.
      if (first === undefined && !current.has(room.id) && !(jobs.get(room.id) ?? []).length) {
        const next = room.choice && retask(room, room.mode === "solo", await catalog(), body);
        if (next) {
          room = next;
          gate.touch(room, ...ROLES);
        }
      }
      // 답글과 가리키기로 건넬 글을 만든 AI들.
      const quoted = first === undefined ? [...(target?.ai ? [target.ai] : []), ...await refAis(body, backend)] : [];
      const asked = from?.asked ?? quoted;
      // 사용자 원문은 저장하고, 읽어 온 페이지는 이 요청의 첫 답에만 건넨다.
      const urls = first === undefined ? extractUrls(body) : [];
      const pages = urls.length ? await Promise.all(urls.map(async (url) => {
        try { return await backend.fetchPage(url); } catch { return null; }
      })) : [];
      const references = formatPages(pages.filter((page) => page !== null));
      const prompt = first ?? (references ? join([request, references]) : request);
      // 1:1 방: 넘기기도 검토도 없이 그 AI가 한 번 답한다. 대화는 팀장의 자리에 이어 둔다.
      if (room.mode === "solo") {
        const by = from?.from ?? quoted;
        if (!asksLength(request)) await ask(room, "lead", prompt, images, scope, by);
        else {
          const before = await backend.folderState(room.folder);
          await ask(room, "lead", join([prompt, PROMPTS.counting]), images, scope, by, [], async (answer) => withLength(answer, await savedLength(backend, room.id, before, await backend.folderState(room.folder)), request));
        }
        return;
      }
      // 작업의 결과를 알리는 답에는 앱이 센 글자 수를 붙인다. 이어서 또 넘기면 아직 마지막 답이 아니다.
      // 넘기는 답과, 앞의 결과 없이 넘기겠다고만 한 답은 저장하기 전의 말이다.
      const lead = await ask(room, "lead", prompt, from ? [] : images, scope, from?.from ?? quoted, [], (answer, raw) =>
        depth < MAX_HANDOFFS && (parseHandoff(raw) || (from?.length === undefined && promisedHandoff(raw))) ? beforeSave(answer, from?.length, request) : withLength(answer, from?.length, request));
      // 합의안을 낸 답에서는 넘기지 않는다. 사용자가 카드를 눌러야 넘어간다. 가벼운 모델은 확인을 건너뛰고 일을 시작한다.
      if (planned(lead.raw)) return;
      let handoff = parseHandoff(lead.raw);
      let again: Said | null = null;
      // 넘긴다고 말만 하고 모양을 빠뜨렸으면 한 번 되묻는다. 모양만 오면 글이 비어 새 말로 남지 않는다.
      if (!handoff && promisedHandoff(lead.raw)) {
        again = await ask(room, "lead", PROMPTS.remind, [], scope, [], [], (answer, raw) => (parseHandoff(raw) ? beforeSave(answer, from?.length, request) : answer));
        // 되물은 답이 합의안을 내도 같다. 카드를 누르기 전에는 시작하지 않는다.
        if (planned(again.raw)) return;
        handoff = parseHandoff(again.raw);
        // 되물어도 넘기지 못했는데 맡긴다는 말만 남거나 아무 말도 남지 않으면, 일이 도는 것처럼 보이지 않게 실패로 알린다.
        // 넘기지 않겠다고 했고(none) 앞의 답에 맡긴다는 말 말고 할 말이 있었으면 거기서 끝난 것이다.
        const carded = (raw: string) => parseConfirms(raw).length > 0 || parseKeys(raw).length > 0;
        const blank = (raw: string) => !visibleLead(raw) && !carded(raw);
        const stuck = (promisedHandoff(again.raw) && !carded(again.raw)) || (blank(again.raw) && (blank(lead.raw) || saysHandoff(lead.raw) || !declinedHandoff(again.raw)));
        if (!handoff && stuck && !steering.has(room.id)) throw new Stop("failed", again.ai);
      }
      if (!handoff || depth >= MAX_HANDOFFS) return;
      // 합의안 카드가 떠 있으면 설계로는 넘기지 않는다. 합의안의 일은 카드로만 시작한다.
      // 카드와 별개인 작은 일(만들기로 바로 가는 일)은 넘어가고, 카드는 그대로 둔다.
      if (handoff.to === "design" && (await openPlan(room))) return;
      // 먼저 보내기를 눌렀으면 넘기지 않고 그 말을 보낸다. 답을 저장하는 사이에 멈췄어도 넘기지 않는다.
      if (steering.has(room.id) || stopped.has(room.id)) return;
      // 되묻는 사이에 팀장의 AI가 바뀌었으면 지시는 새 팀장이 앞의 팀장의 답을 받아 쓴 것이다. 둘 다 출처로 알린다.
      enqueue(room, { handoff, request, images, depth: depth + 1, approved: false, scope, by: [...new Set([lead.ai, ...(again ? [again.ai] : [])])], asked });
      // 넘기기 모양만 답하면 누구에게 맡겼는지 대화에 남지 않는다(윈도우에서 있었다). 실제로 넘긴 뒤에 앱이 짧게 적는다.
      // 저장에 실패해도 넘긴 일은 돌고 있으므로 이 차례를 실패로 만들지 않는다.
      if (!lead.text && !again?.text) {
        const body = tr().record.handedOff(tr().names[handoff.to]);
        await backend.addMessage({ id: crypto.randomUUID(), roomId: room.id, author: "ai", ai: (again ?? lead).ai, role: "lead", body, createdAt: new Date().toISOString(), attachments: [], blocked: lead.blocked || null })
          .then(() => onChange(room.id, "log"), () => {});
      }
    } catch (e) {
      problem = e instanceof Stop ? e.problem : e instanceof Steer ? null : "failed";
      if (problem === "held" && first !== undefined && from) heldResult.set(room.id, { ...from, first });
      who = e instanceof Stop ? e.ai : null;
      code = e instanceof Stop ? e.code : null;
    } finally {
      try {
        // 사용자가 멈췄거나 답을 받지 못했으면 쌓인 말을 보내지 않고 둔다. 먼저 보내기로 하나씩 보낼 수 있다.
        const halted = stopped.has(room.id) || problem !== null;
        stopped.delete(room.id);
        steering.delete(room.id);
        endLane(room.id, "live", problem, who, code);
        // 계속 허용한 프로그램의 실행 카드는 묻지 않고 돌린다. 결과는 팀장이 받는다(그 흐름이 끝나면 쌓인 말을 보낸다).
        // 허용 여부를 읽지 못하면 자동 실행 없이 다음 말로 넘어간다.
        const auto = halted ? null : await allowedCard(room).catch(() => null);
        const missed = keysSent.get(room.id);
        keysSent.delete(room.id);
        const rounds = keyRounds.get(room.id) ?? 0;
        if (auto) flow.follow(room.id, decide(room, auto, true));
        // 팀장이 키를 보냈으면 잠시 뒤 출력을 읽어 돌려준다. 결과는 팀장이 사용자에게 알린다.
        else if (!halted && missed && rounds < MAX_KEY_ROUNDS) {
          keyRounds.set(room.id, rounds + 1);
          flow.follow(room.id, (async () => {
            await new Promise((ok) => setTimeout(ok, termWaitMs));
            await chain(room, "터미널", [], keysResult(missed));
          })());
        } else if (!halted) flow.follow(room.id, leadNext(room));
      } finally {
        flow.release(room.id);
      }
    }
  }

  /** 작업을 쌓고 돌린다. */
  function enqueue(room: Room, job: Omit<Job, "id">): void {
    flow.active.add(room.id);
    append(jobs, room.id, [{ ...job, id: crypto.randomUUID() }]);
    failedJob.delete(room.id);
    onChange(room.id, "live");
    flow.follow(room.id, pump(room));
  }

  /**
   * 쌓인 작업을 하나씩 돌린다. 같은 폴더를 고치므로 방마다 한 번에 하나다.
   * 만들기는 검토가 통과시킬 때까지(정해진 횟수 안에서) 고친다. 설계의 답은 팀장에게 가고, 승인된 합의안의 설계는 앱이 합의안과 함께 만들기에게 건넨다.
   */
  async function pump(stale: Room): Promise<void> {
    if (closed.has(stale.id) || pumping.has(stale.id)) return;
    const job = (jobs.get(stale.id) ?? []).shift();
    if (!job) return;
    flow.hold(stale.id);
    pumping.add(stale.id);
    const now = { job, began: Date.now(), before: null as FileStamp[] | null, room: stale };
    current.set(stale.id, now);
    if (job.handoff) set(stale.id, { work: newLive(stale, job.handoff.to) });
    let room = stale;
    const stop = stopKey(stale.id, "build");
    let problem: Problem | null = null;
    let who: Ai | null = null;
    let code: number | null = null;
    let toLead: Pick<Inbox, "first" | "from" | "length"> | null = null;
    try {
      room = now.room = currentRoom(await backend.listRooms(), stale);
      if (job.run) {
        // 멈췄거나 다시 확인받을 카드면 결과가 비어 있다. 그때는 팀장을 부르지 않는다.
        const first = await runCard(room, job.run.card, job.run.dest);
        if (first) toLead = { first, from: job.by };
      } else if (job.handoff) {
        now.before = await backend.folderState(room.folder);
        if (job.handoff.to === "build") toLead = await build(room, job.request, job.handoff.task, job.images, now.before, job.scope, job.by, job.asked);
        else {
          await resetSessions(room, "design");
          const { build: maker, review: checker } = room.roles;
          const designed = await ask(room, "design", PROMPTS.task(job.handoff.task), job.images, job.scope, job.by, job.approved ? [
            { role: "build", from: [...job.by, room.roles.design, checker] },
            { role: "review", from: [...job.by, ...job.asked, room.roles.design, maker] },
            { role: "lead", from: [maker, checker] },
          ] : [{ role: "lead", from: [room.roles.design] }]);
          // 팀장의 요약에서 빠지는 것이 없게, 승인된 합의안과 설계는 그대로 만들기에게 건넨다.
          if (job.approved && !designed.blocked) toLead = await build(room, job.request, PROMPTS.approved(job.handoff.task, designed.text), job.images, now.before, job.scope, [...job.by, designed.ai], job.asked);
          else toLead = { first: PROMPTS.designed(designed.text, designed.blocked), from: [designed.ai] };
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
      tab.workBrowser.delete(room.id);
      if (toLead && !halted) append(inbox, room.id, [{ ...toLead, request: job.request, images: job.images, depth: job.depth, scope: job.scope, asked: job.asked }]);
      // 팀장이 먼저 자리를 잡고 나서 작업의 자리를 비운다. 그 사이에 쉬는 것으로 보이지 않게 한다.
      if (!halted) flow.follow(room.id, leadNext(room));
      endLane(room.id, "work", problem, who, code);
      // 멈추면 그때 기다리던 작업은 버렸으므로, 남은 것은 멈춘 뒤에 넘긴 것이다. 문제로 끝났으면 기다리게 둔다(다시를 누르면 돈다).
      if (!problem) flow.follow(room.id, pump(room));
      flow.release(room.id);
    }
  }

  /** 팀장이 쉬면 다음 것을 건넨다: 먼저 보내기로 고른 말, 작업의 결과, 쌓인 말의 차례로. */
  async function leadNext(room: Room): Promise<void> {
    if (leadBusy(room.id)) return;
    if (!(queues.get(room.id) ?? [])[0]?.next) {
      const item = (inbox.get(room.id) ?? []).shift();
      if (item) return chain(room, "", [], item.first, null, item);
    }
    if (queues.get(room.id)?.[0]?.saveFailed) {
      set(room.id, { problem: "save", who: null, code: null });
      return;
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
    await send(room, first);
  }

  /** 사용자의 말과 붙인 파일을 남기고 AI들의 답을 받는다. 일하는 중이면 쌓아 두고, 앞의 일이 끝나면 보낸다. */
  async function say(room: Room, body: string, attachments: string[] = [], replyTo: string | null = null): Promise<void> {
    if (room.kind === "sample" || closed.has(room.id)) return;
    const item = { id: crypto.randomUUID(), body, attachments, replyTo };
    if (leadBusy(room.id) || queues.get(room.id)?.[0]?.saveFailed) {
      append(queues, room.id, [item]);
      onChange(room.id, "live");
      return;
    }
    await send(room, item);
  }

  async function send(room: Room, { id, body, attachments, replyTo }: Queued): Promise<void> {
    flow.byUser.delete(room.id);
    nexts.delete(room.id);
    saving.add(room.id);
    onChange(room.id, "live");
    try {
      await backend.addMessage({ id, roomId: room.id, author: "user", ai: null, role: null, body, createdAt: new Date().toISOString(), attachments, replyTo });
    } catch {
      // 저장 직후 응답만 끊겼다면 같은 말의 저장을 되풀이하지 않는다.
      const saved = await backend.findMessage(id).catch(() => null);
      if (saved?.id !== id || saved.roomId !== room.id) {
        saving.delete(room.id);
        queues.set(room.id, [{ id, body, attachments, replyTo, saveFailed: true }, ...(queues.get(room.id) ?? [])]);
        flow.active.add(room.id);
        set(room.id, { problem: "save", who: null, code: null });
        return;
      }
    }
    saving.delete(room.id);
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
    if (closed.has(room.id) || (approve && card.kind === "delete" && !card.deleteStamp)) return;
    if (approve) flow.hold(room.id);
    try {
      const key = remember && approve ? allowKey(card) : null;
      // 카드의 물음과 내용은 AI가 쓴 글이다. 이어질 단계에 건네는 것은 모두 이 출처로 묻는다. 묻지 않고 돌린 카드(계속 허용)도 같다.
      const by = cardAuthors(card);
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
        enqueue(room, { handoff: { to: "design", task: card.detail }, request: card.detail, images: [], depth: 0, approved: true, scope: newScope(), by, asked: by });
        await settled(room.id);
        return;
      }
      // 멈추기: 도는 작업을 멈추고 기다리는 작업을 버린다. 팀장이 멈추기 전까지 바뀐 파일과 함께 결과를 받아 고칠 일을 넘긴다.
      if (card.kind === "halt") {
        const working = current.get(room.id);
        const before = working?.before ?? null;
        await backend.runConfirm(card.id);
        await stopWork(room.id);
        const after = before && (await backend.folderState(room.folder));
        const changed = before && after ? `\n${changeNote(before, after, "멈추기 전까지 바뀐 파일: 앱이 작업 전후의 폴더를 비교한 것")}` : "";
        // 바뀐 파일의 이름은 만들던 AI가 지었을 수 있다.
        const from = working && before && after && Object.values(changedFiles(before, after)).some((paths) => paths.length) ? [...new Set([...by, working.room.roles.build])] : by;
        await backend.finishConfirm(card.id, true, "");
        onChange(room.id, "log");
        append(inbox, room.id, [{ first: resultPrompt(card, true, `작업을 멈췄다. 바뀐 파일은 그대로 있다.${changed}`), request: card.summary, images: [], depth: 0, scope: newScope(), from, asked: by }]);
        await leadNext(room);
        await settled(room.id);
        return;
      }
      // 실행 카드는 작업 줄에서 돈다. 만들기가 돌고 있으면 그 뒤에 돈다. 결과는 팀장에게 간다.
      enqueue(room, { handoff: null, run: { card, dest }, request: card.summary, images: [], depth: 0, approved: false, scope: newScope(), by, asked: by });
      await settled(room.id);
    } finally {
      if (approve) flow.release(room.id);
    }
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
    gate.cancel(roomId, lane);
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
    isBusy,
    async deleteRoom(id: string): Promise<void> {
      if (isBusy(id)) throw new Error("room_busy");
      // 삭제 도중과 완료 뒤에 늦게 도착한 요청이 방을 다시 시작하지 못하게 한다.
      closed.add(id);
      onChange(id, "live");
      try {
        await backend.deleteRoom(id);
      } catch (error) {
        closed.delete(id);
        onChange(id, "live");
        throw error;
      }
      for (const map of [states, queues, jobs, inbox, failedJob, heldResult, nexts, autoRuns, keysSent, keyRounds]) map.delete(id);
    },
    ended: flow.ended,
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
      void flow.quiet(roomId);
    },
    /** 팀장(1:1이면 그 AI)이 추천한 다음 말. */
    next: (roomId: string): string | null => nexts.get(roomId) ?? null,
    /** 그 방에 쌓인 말. */
    queue: (roomId: string): Queued[] => queues.get(roomId) ?? [],
    /** 쌓인 말을 지운다. */
    unqueue(room: Room, id: string): void {
      const roomId = room.id;
      const queue = queues.get(roomId) ?? [];
      queues.set(roomId, queue.filter((q) => q.id !== id));
      if (queue[0]?.saveFailed && queue[0].id === id) {
        if (states.get(roomId)?.problem === "save") set(roomId, { problem: null });
        void leadNext(room);
      } else onChange(roomId, "live");
    },
    /**
     * 쌓인 말을 바로 보낸다. 쉬는 중이면 곧바로 보낸다.
     * 일하는 중이면 지금 답하는 AI는 끊지 않고, 그 답이 끝나는 대로 남은 넘기기를 건너뛰고 이 말을 보낸다.
     */
    async sendNow(room: Room, id: string): Promise<void> {
      if (room.kind === "sample" || closed.has(room.id)) return;
      const q = queues.get(room.id) ?? [];
      const item = q.find((x) => x.id === id);
      if (!item) return;
      queues.set(room.id, [{ ...item, next: true }, ...q.filter((x) => x.id !== id).map((x) => ({ ...x, next: false }))]);
      if (leadBusy(room.id)) {
        if (!saving.has(room.id)) steering.add(room.id);
        onChange(room.id, "live");
        return;
      }
      await sendNext(room);
    },
    /** 답을 받지 못한 마지막 말을 처음부터 다시 한다. 말을 또 남기지는 않는다. */
    async retry(room: Room): Promise<void> {
      if (room.kind === "sample") return;
      if (leadBusy(room.id)) return;
      if (states.get(room.id)?.problem === "save") return sendNext(room);
      // 작업이 실패했으면 그 작업을 다시 한다.
      const job = failedJob.get(room.id);
      if (job) {
        set(room.id, { problem: null });
        enqueue(room, job);
        return settled(room.id);
      }
      const result = heldResult.get(room.id);
      if (result) {
        await chain(room, "", [], result.first, null, result);
        return settled(room.id);
      }
      const last = (await backend.listMessages(room.id)).filter((m) => m.author === "user").at(-1);
      if (last) await chain(room, last.body, last.attachments, undefined, last.replyTo);
      await settled(room.id);
    },
    decide,
    dismiss,
    /** 띄우기 전에 사용자의 답을 기다리는 확인(모델 바꾸기, 다른 회사로 자료 보내기). */
    approvals: gate.list,
    answer: gate.answer,
    /** 팀장(1:1이면 그 AI)의 대화를 지금 새로 연다. 인계 노트를 받아 두고, 다음 말부터 새 대화로 이어간다. 일하는 중이면 하지 않는다. */
    async renew(stale: Room): Promise<void> {
      if (stale.kind === "sample") return;
      if (leadBusy(stale.id)) return;
      const room = currentRoom(await backend.listRooms(), stale);
      if (leadBusy(room.id)) return;
      const live = newLive(room, "lead");
      flow.hold(room.id);
      set(room.id, { live, problem: null });
      let renewed = false;
      let problem: Problem | null = null;
      let who: Ai | null = null;
      try {
        const model = await gate.ready(room, "lead", live);
        await gate.commit(room);
        await handover(room, live, model);
        renewed = true;
      } catch (e) {
        if (!(e instanceof Stop)) throw e;
        problem = e.problem;
        who = e.ai;
      } finally {
        try {
          const halted = stopped.delete(room.id);
          steering.delete(room.id);
          endLane(room.id, "live", problem, who, null);
          if (!halted && (renewed || inbox.get(room.id)?.length)) flow.follow(room.id, leadNext(room));
        } finally {
          flow.release(room.id);
        }
      }
    },
    /** 답하는 중이면 멈춘다. 팀장도 작업도 멈추고, 쌓인 작업과 결과도 버린다. */
    async stop(roomId: string): Promise<void> {
      const s = states.get(roomId) ?? IDLE;
      if (!s.live && !s.work && !pumping.has(roomId)) return;
      if (flow.active.has(roomId)) flow.byUser.add(roomId);
      inbox.delete(roomId);
      await Promise.all([s.live ? stopLane(roomId, "live") : null, stopWork(roomId)]);
    },
  };
}
export type Talk = ReturnType<typeof createTalk>;
