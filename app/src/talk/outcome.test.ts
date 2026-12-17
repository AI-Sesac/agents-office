import { describe, expect, it } from "vitest";
import { mcpProblemOf, nextFail, problemOf, turnOk } from "./outcome";

describe("실패 분류", () => {
  it.each([
    ["auth", true, "mcpTimeout", "auth"],
    ["verify", true, "mcpTimeout", "verify"],
    ["server", true, "mcpTimeout", "limit"],
    [null, true, null, "limit"],
    ["server", false, "mcp", "server"],
    ["network", false, "mcp", "network"],
    ["model", false, "mcp", "model"],
    ["hook", false, "mcp", "hook"],
    ["readDenied", false, null, "readDenied"],
    ["denied", false, null, "denied"],
    ["other", false, "mcp", "mcp"],
    [null, false, "mcpTimeout", "mcpTimeout"],
    ["other", false, null, "failed"],
    [null, false, null, "failed"],
  ] as const)("fail=%s limit=%s mcp=%s이면 %s", (fail, limit, mcpProblem, expected) => {
    expect(problemOf({ fail, limit, mcpProblem })).toBe(expected);
  });

  it.each([
    ["codex_mcp_timeout", "mcpTimeout"],
    ["codex_mcp_exit", "mcp"],
    ["codex_mcp_timeout_extra", "mcp"],
    ["exit:1:codex_mcp_timeout", null],
    [null, null],
  ] as const)("CLI 오류 %s를 %s로 분류한다", (error, expected) => {
    expect(mcpProblemOf(error)).toBe(expected);
  });
});

describe("실패 사건 우선순위", () => {
  it.each([
    [null, null, "other", undefined, "other", null],
    [null, null, "server", 529, "server", 529],
    ["verify", null, "auth", undefined, "verify", null],
    ["auth", null, "verify", undefined, "verify", null],
    ["server", 529, "server", 503, "server", 503],
    ["server", 529, "network", undefined, "network", null],
    ["server", 529, "hook", undefined, "server", 529],
    ["server", 529, "other", undefined, "server", 529],
    ["other", null, "hook", undefined, "hook", null],
    ["hook", null, "other", undefined, "hook", null],
    ["model", null, "hook", undefined, "model", null],
  ] as const)("%s(%s) 뒤에 %s(%s)가 오면 %s(%s)를 남긴다", (fail, code, reason, newCode, expected, expectedCode) => {
    expect(nextFail({ fail, code }, { kind: "fail", reason, code: newCode })).toEqual({ fail: expected, code: expectedCode });
  });
});

describe("턴 성공 판정", () => {
  const done = { kind: "done", ok: true } as const;

  it.each([
    ["정상 종료", false, done, null, null, "", true],
    ["종료 사건이 없음", false, null, null, null, "답", false],
    ["실패 종료", false, { ...done, ok: false }, null, null, "답", false],
    ["대화 유실", true, done, null, null, "답", false],
    ["완성된 답 뒤 훅 오류", false, done, "exit:1:", "hook", "답", true],
    ["결과에만 답이 있는 훅 오류", false, { ...done, text: "답" }, null, "hook", "", true],
    ["답이 없는 훅 오류", false, done, null, "hook", "", false],
    ["답을 받다가 취소", false, done, "cancelled", "hook", "답", false],
    ["결과가 성공이어도 서버 오류", false, done, null, "server", "답", false],
  ] as const)("%s", (_name, lost, result, error, fail, reply, expected) => {
    expect(turnOk(lost, result, error, fail, () => reply)).toBe(expected);
  });
});
