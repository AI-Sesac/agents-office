import type { Confirm } from "../confirm";
import type { Ai, Role } from "../roles";
import type { Handoff } from "../team";

/** 지금 답하고 있는 AI. text는 지금까지 흘러나온 글, tool은 마지막으로 쓴 도구, detail은 그 대상. began은 이 역할이 일을 받은 때(밀리초). */
/** retry: CLI가 서버 오류나 연결 문제로 스스로 다시 시도하는 중이면 몇 번째인지. 글이나 도구가 다시 오면 지운다. */
export type Live = { ocu?: import("./ocu").Approval; runId: string; ai: Ai; role: Role; text: string; tool: string | null; detail: string | null; began: number; hook?: boolean; retry?: { attempt: number; max: number; network: boolean; code?: number } | null };
/** 답을 받지 못한 까닭. server: AI 쪽 서버의 오류. network: 서버에 닿지 못했다. failed: 그 밖(까닭을 모른다). */
export type Problem = "auth" | "verify" | "limit" | "server" | "network" | "model" | "hook" | "readDenied" | "denied" | "mcp" | "mcpTimeout" | "save" | "failed";
/**
 * live는 팀장(1:1이면 그 AI)이 답하는 중인 것, work는 뒤에서 도는 작업(설계, 만들기, 검토)이 답하는 중인 것이다.
 * 팀장과 작업은 따로 돈다. 작업이 도는 동안에도 사용자는 팀장과 말한다.
 * who는 문제가 난 AI다. 로그인 실패면 그 AI를 다시 로그인하게 한다. code는 서버 오류일 때 서버가 낸 상태 코드다(529 등. 모르면 없다).
 */
export type TalkState = { live: Live | null; work: Live | null; problem: Problem | null; who?: Ai | null; code?: number | null };

export type Ended = { problem: Problem | null; who: Ai | null; cards: number };

export type Lane = "live" | "work";

/** 팀장이 넘긴 일 하나. 방마다 차례로 돈다. depth는 사용자의 말 하나에서 지금까지 넘긴 횟수, approved는 승인된 합의안이다. */
/** run은 승인한 실행 카드다(명령, 지우기, 내보내기 같은 것). 같은 폴더에서 만들기와 부딪치지 않게 작업 줄에서 돈다. */
export type Job = { id: string; handoff: Handoff | null; run?: { card: Confirm; dest?: string }; request: string; images: string[]; depth: number; approved: boolean };
/** 화면에 보이는 기다리는 작업. to는 맡을 역할(실행 카드는 run), label은 보일 이름, task는 맡긴 일이다. */
export type Waiting = { id: string; to: Handoff["to"] | "run"; label: string; task: string };

/** 팀장에게 갈 결과(작업의 결과, 실행 카드의 결과). 팀장이 쉬면 바로, 답하는 중이면 끝난 뒤에 간다. */
export type Inbox = { first: string; request: string; images: string[]; depth: number };
/** 일하는 동안 보낸 말. 앞의 일이 끝나면 차례로 보낸다. next는 "먼저 보내기"를 눌러 지금 답이 끝나면 보낼 말이다. */
export type Queued = { id: string; body: string; attachments: string[]; replyTo: string | null; next?: boolean; saveFailed?: boolean };

/** 한 역할이 한 번 답한 것. raw에는 앱이 읽는 넘기기와 판정이 들어 있고, text는 화면에 남은 글이다. */
export type Said = { raw: string; text: string; blocked: string; desktop: boolean };
/** "먼저 보내기": 지금 답하는 역할이 끝나면 남은 넘기기를 건너뛴다. */
export class Steer extends Error {}
export class Stop extends Error {
  constructor(readonly problem: Problem | null, readonly ai: Ai | null = null, readonly code: number | null = null) {
    super("stop");
  }
}

/** 한 턴에 막힌 것 하나. */
export type Blocked = { tool?: string; detail?: string; reason: string };
