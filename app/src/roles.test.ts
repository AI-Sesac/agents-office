import { expect, it } from "vitest";
import { otherReviewer } from "./roles";

// 역할 추천과 AI 끄기는 recommend.test.ts에서 본다.
it("만들기와 검토가 같은 AI면 검토를 맡길 다른 AI를 알려 준다", () => {
  const same = { lead: "claude", design: "claude", build: "codex", review: "codex" } as const;
  expect(otherReviewer(same, ["claude", "codex"])).toBe("claude");
  expect(otherReviewer(same, ["codex"])).toBeNull();
  expect(otherReviewer({ ...same, review: "claude" }, ["claude", "codex"])).toBeNull();
});
