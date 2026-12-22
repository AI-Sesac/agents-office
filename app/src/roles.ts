import { tr } from "./i18n/lang";
import type { Choice } from "./recommend";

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
/** 방의 팀 구성: 켠 AI, 역할마다의 AI, 역할마다의 추론 수준과 모델. choice는 추천 방식이고, 없으면 저장된 배정을 그대로 쓴다(`recommend.ts`). */
export type Team = { ais: Ai[]; roles: Roles; levels: Levels; models?: Models; choice?: Choice | null };
/** 역할마다의 모델. 추천 방식이 있는 방에서는 지금 배정된 모델이고, 없는 방에서는 사용자가 직접 고른 모델이다(비어 있으면 그 AI의 주력 모델, `models.ts`). */
export type Models = Partial<Record<Role, string | null>>;

/**
 * 만든 쪽과 검토하는 쪽이 같은 AI인데 다른 AI가 켜져 있으면, 검토를 맡길 만한 다른 AI를 돌려준다.
 * 이 앱의 값은 다른 AI가 검토하는 데서 나온다. 막지는 않고 알려 주는 데 쓴다. (docs/기획서.md 6.3)
 */
export function otherReviewer(roles: Roles, on: Ai[]): Ai | null {
  if (roles.build !== roles.review) return null;
  return AIS.find((a) => on.includes(a) && a !== roles.build) ?? null;
}
