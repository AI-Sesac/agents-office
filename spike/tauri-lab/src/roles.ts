export type Ai = "claude" | "codex" | "gemini";
export type Role = "lead" | "design" | "build" | "review";
export type Roles = Record<Role, Ai>;

/** 방에서 켠 AI 목록으로 역할 추천을 만든다. 빈 역할이 생기지 않는다. (docs/ROADMAP.md 역할 추천 표) */
export function recommendRoles(on: Ai[]): Roles {
  if (on.length === 0) throw new Error("AI가 하나는 켜져 있어야 합니다");
  const has = (a: Ai) => on.includes(a);
  if (on.length === 1) return { lead: on[0], design: on[0], build: on[0], review: on[0] };
  if (has("claude") && has("codex") && has("gemini")) return { lead: "claude", design: "claude", build: "codex", review: "gemini" };
  if (has("claude") && has("codex")) return { lead: "claude", design: "claude", build: "codex", review: "codex" };
  if (has("claude") && has("gemini")) return { lead: "claude", design: "claude", build: "claude", review: "gemini" };
  return { lead: "gemini", design: "gemini", build: "codex", review: "codex" };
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
