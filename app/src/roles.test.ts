import { describe, expect, it } from "vitest";
import { otherReviewer, recommendRoles, turnOff, type Ai } from "./roles";

describe("역할 추천", () => {
  it("구독 1개면 한 AI가 네 역할을 모두 맡는다", () => {
    expect(recommendRoles(["codex"])).toEqual({ lead: "codex", design: "codex", build: "codex", review: "codex" });
  });
  it("2개 이상이면 만든 쪽과 검토하는 쪽이 다른 AI다", () => {
    const sets: Ai[][] = [["claude", "codex"], ["claude", "gemini"], ["codex", "gemini"], ["claude", "codex", "gemini"]];
    for (const s of sets) { const r = recommendRoles(s); expect(r.review).not.toBe(r.build); }
  });
  it("코덱스가 있으면 만들기는 코덱스, 팀장은 다른 AI다", () => {
    const sets: Ai[][] = [["claude", "codex"], ["codex", "gemini"], ["claude", "codex", "gemini"]];
    for (const s of sets) { const r = recommendRoles(s); expect(r.build).toBe("codex"); expect(r.lead).not.toBe("codex"); }
  });
  it("추천은 켜진 AI만 쓴다", () => {
    const r = recommendRoles(["claude", "gemini"]);
    expect(Object.values(r)).not.toContain("codex");
  });
  it("AI를 꺼도 빈 역할이 없고, 꺼진 AI는 남지 않는다", () => {
    const on: Ai[] = ["claude", "codex", "gemini"];
    const out = turnOff(recommendRoles(on), on, "codex");
    expect(Object.values(out.roles)).not.toContain("codex");
    expect(Object.values(out.roles).every(Boolean)).toBe(true);
  });
  it("만들기와 검토가 같은 AI면 검토를 맡길 다른 AI를 알려 준다", () => {
    const same = { lead: "claude", design: "claude", build: "codex", review: "codex" } as const;
    expect(otherReviewer(same, ["claude", "codex"])).toBe("claude");
    expect(otherReviewer(same, ["codex"])).toBeNull();
    expect(otherReviewer(recommendRoles(["claude", "codex"]), ["claude", "codex"])).toBeNull();
  });
  it("마지막 하나는 끌 수 없다", () => {
    const out = turnOff(recommendRoles(["claude"]), ["claude"], "claude");
    expect(out.on).toEqual(["claude"]);
  });
});
