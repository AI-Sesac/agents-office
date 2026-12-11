import { tr } from "./i18n/lang";
export type Ai = "claude" | "codex" | "gemini";
export type Role = "lead" | "design" | "build" | "review";
export type Roles = Record<Role, Ai>;

export const AIS: Ai[] = ["claude", "codex", "gemini"];
export const ROLES: Role[] = ["lead", "design", "build", "review"];
/** 화면에 쓰는 이름 (docs/기획서.md 5장). */
export const AI_NAME: Record<Ai, string> = {
  get claude() { return tr().names.claude; },
  get codex() { return tr().names.codex; },
  get gemini() { return tr().names.gemini; },
};
export const ROLE_NAME: Record<Role, string> = {
  get lead() { return tr().names.lead; },
  get design() { return tr().names.design; },
  get build() { return tr().names.build; },
  get review() { return tr().names.review; },
};
/** AI를 띄우는 명령. 제미나이는 Antigravity CLI다. */
export const AI_CMD: Record<Ai, string> = { claude: "claude", codex: "codex", gemini: "agy" };
/** 대화가 붙어 있는 AI. */
export const READY: Ai[] = ["claude", "codex", "gemini"];
/** 방의 폴더 안 파일을 고칠 수 있는 역할. 나머지는 읽기만 한다. */
export const WRITES: Role[] = ["build"];

/** 추론 수준 (docs/기획서.md 6.3.1). 각 AI의 공식 앱에서 고르는 것과 같은 것이고, CLI에 그대로 넘긴다. */
export type Level = "low" | "medium" | "high" | "xhigh" | "max";
export type Levels = Record<Role, Level>;
export const LEVELS: Level[] = ["low", "medium", "high", "xhigh", "max"];
export const LEVEL_NAME: Record<Level, string> = {
  get low() { return tr().names.low; },
  get medium() { return tr().names.medium; },
  get high() { return tr().names.high; },
  get xhigh() { return tr().names.xhigh; },
  get max() { return tr().names.max; },
};
/** 추천: 지시를 내리는 쪽과 확인하는 쪽은 높음, 지시대로 만드는 쪽은 중간. 매우 높음과 최대는 한도를 빨리 써서 추천하지 않는다. */
export const recommendLevels = (): Levels => ({ lead: "high", design: "high", build: "medium", review: "high" });

/** 방에서 켠 AI 목록으로 역할 추천을 만든다. 빈 역할이 생기지 않고, AI가 둘 이상이면 만들기와 검토가 서로 다른 AI다. (docs/기획서.md 6.3 추천 규칙) */
export function recommendRoles(on: Ai[]): Roles {
  if (on.length === 0) throw new Error(tr().names.needAi);
  const has = (a: Ai) => on.includes(a);
  if (on.length === 1) return { lead: on[0], design: on[0], build: on[0], review: on[0] };
  if (has("claude") && has("codex") && has("gemini")) return { lead: "claude", design: "claude", build: "codex", review: "gemini" };
  if (has("claude") && has("codex")) return { lead: "claude", design: "claude", build: "codex", review: "claude" };
  if (has("claude") && has("gemini")) return { lead: "claude", design: "claude", build: "claude", review: "gemini" };
  return { lead: "gemini", design: "gemini", build: "codex", review: "gemini" };
}

/** 방의 팀 구성: 켠 AI, 역할마다의 AI, 역할마다의 추론 수준. */
export type Team = { ais: Ai[]; roles: Roles; levels: Levels; models?: Models };
/** 역할마다 사용자가 직접 고른 모델. 비어 있으면 앱의 추천을 쓴다(`models.ts`). */
export type Models = Partial<Record<Role, string | null>>;

/**
 * 만든 쪽과 검토하는 쪽이 같은 AI인데 다른 AI가 켜져 있으면, 검토를 맡길 만한 다른 AI를 돌려준다.
 * 이 앱의 값은 다른 AI가 검토하는 데서 나온다. 막지는 않고 알려 주는 데 쓴다. (docs/기획서.md 6.3)
 */
export function otherReviewer(roles: Roles, on: Ai[]): Ai | null {
  if (roles.build !== roles.review) return null;
  return AIS.find((a) => on.includes(a) && a !== roles.build) ?? null;
}

/** AI 하나를 끄면 그 AI가 맡던 역할을 남은 AI에게 옮긴다. */
export function turnOff(roles: Roles, on: Ai[], off: Ai): { roles: Roles; on: Ai[] } {
  const rest = on.filter((a) => a !== off);
  if (rest.length === 0) return { roles, on }; // 마지막 하나는 끌 수 없다
  const fallback = recommendRoles(rest);
  const next = { ...roles };
  (Object.keys(next) as Role[]).forEach((r) => { if (next[r] === off) next[r] = fallback[r]; });
  return { roles: next, on: rest };
}
