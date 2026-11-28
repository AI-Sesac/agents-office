export type Ai = "claude" | "codex" | "gemini";
export type Role = "lead" | "design" | "build" | "review";
export type Roles = Record<Role, Ai>;

export const AIS: Ai[] = ["claude", "codex", "gemini"];
export const ROLES: Role[] = ["lead", "design", "build", "review"];
/** 화면에 쓰는 이름 (docs/기획서.md 5장). */
export const AI_NAME: Record<Ai, string> = { claude: "클로드", codex: "코덱스", gemini: "제미나이" };
export const ROLE_NAME: Record<Role, string> = { lead: "팀장", design: "설계", build: "만들기", review: "검토" };
/** AI를 띄우는 명령. 제미나이는 Antigravity CLI다. */
export const AI_CMD: Record<Ai, string> = { claude: "claude", codex: "codex", gemini: "agy" };
/** 대화가 붙어 있는 AI. */
export const READY: Ai[] = ["claude", "codex", "gemini"];
/** 방의 폴더 안 파일을 고칠 수 있는 역할. 나머지는 읽기만 한다. */
export const WRITES: Role[] = ["build"];

/** 생각 깊이 (docs/기획서.md 6.3.1). AI별 모델과 추론 단계로 바뀐다. */
export type Level = "fast" | "normal" | "deep";
export type Levels = Record<Role, Level>;
export const LEVELS: Level[] = ["fast", "normal", "deep"];
export const LEVEL_NAME: Record<Level, string> = { fast: "빠르게", normal: "보통", deep: "깊게" };
/** 추천: 지시를 내리는 쪽과 확인하는 쪽은 깊게, 지시대로 만드는 쪽은 보통. */
export const recommendLevels = (): Levels => ({ lead: "deep", design: "deep", build: "normal", review: "deep" });

/** 방에서 켠 AI 목록으로 역할 추천을 만든다. 빈 역할이 생기지 않고, AI가 둘 이상이면 만들기와 검토가 서로 다른 AI다. (docs/기획서.md 6.3 추천 규칙) */
export function recommendRoles(on: Ai[]): Roles {
  if (on.length === 0) throw new Error("AI가 하나는 켜져 있어야 합니다");
  const has = (a: Ai) => on.includes(a);
  if (on.length === 1) return { lead: on[0], design: on[0], build: on[0], review: on[0] };
  if (has("claude") && has("codex") && has("gemini")) return { lead: "claude", design: "claude", build: "codex", review: "gemini" };
  if (has("claude") && has("codex")) return { lead: "claude", design: "claude", build: "codex", review: "claude" };
  if (has("claude") && has("gemini")) return { lead: "claude", design: "claude", build: "claude", review: "gemini" };
  return { lead: "gemini", design: "gemini", build: "codex", review: "gemini" };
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
