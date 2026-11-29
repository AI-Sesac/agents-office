import { describe, expect, it } from "vitest";
import { claudeArgs, claudeLoggedIn, parseClaude } from "./claude";
// 실제 claude 2.1.332의 출력 줄. 긴 목록만 덜어 냈다.
import L from "./claude.lines.json";

describe("클로드 출력 해석", () => {
  it("대화 id는 시작 줄에서 얻는다", () => {
    expect(parseClaude(L.init)).toEqual([{ kind: "session", id: "8fd6ea18-afc4-47d8-aed7-dc3d39aff83c" }]);
  });
  it("글자가 조각으로 오고, 완성된 말이 따로 온다", () => {
    const text = [L.delta1, L.delta2, L.delta3].flatMap(parseClaude).map((e) => (e.kind === "text" ? e.delta : "")).join("");
    expect(text).toBe("파랑\n1 2 3 4 5");
    expect(parseClaude(L.assistantText)).toEqual([{ kind: "message", text: "파랑\n1 2 3 4 5" }]);
  });
  it("끝 줄에서 성공과 마지막 답을 얻는다", () => {
    expect(parseClaude(L.result)).toEqual([{ kind: "done", ok: true, text: "파랑\n1 2 3 4 5" }]);
  });
  it("도구를 쓴 것과 권한이 막힌 것을 구분한다", () => {
    expect(parseClaude(L.assistantTool)).toEqual([{ kind: "tool", name: "Read" }]);
    expect(parseClaude(L.denied)).toEqual([{ kind: "tool", name: "Write", denied: true }]);
  });
  it("로그인이 안 됐을 때의 안내문은 말로 치지 않는다", () => {
    expect(parseClaude(L.authAssistant)).toEqual([{ kind: "fail", reason: "auth" }]);
    expect(parseClaude(L.authResult)).toEqual([{ kind: "done", ok: false, text: "Not logged in · Please run /login" }]);
  });
  it("그 밖의 줄과 깨진 줄은 버린다", () => {
    for (const line of [L.status, L.toolStart, L.toolResult, L.thinking, L.thinkingTokens, L.rateAllowed, "", "{깨진 줄", "null"]) {
      expect(parseClaude(line)).toEqual([]);
    }
  });
  it("한도에 걸리면 알린다", () => {
    const j = JSON.parse(L.rateAllowed);
    j.rate_limit_info.status = "rejected";
    expect(parseClaude(JSON.stringify(j))).toEqual([{ kind: "limit" }]);
  });
});

describe("클로드 옵션", () => {
  const ALL = ["--dangerously-skip-permissions", "bypassPermissions", "auto", "dontAsk"];
  it("권한을 항상 명시하고, 전부 허용하는 옵션은 쓰지 않는다", () => {
    for (const write of [true, false]) {
      const args = claudeArgs({ resume: null, write, level: "deep" });
      expect(args[args.indexOf("--permission-mode") + 1]).toBe(write ? "acceptEdits" : "manual");
      expect(args[args.indexOf("--permission-prompts") + 1]).toBe("none");
      for (const bad of ALL) expect(args).not.toContain(bad);
    }
  });
  it("생각 깊이를 추론 단계로 넘긴다", () => {
    const effort = (level: "fast" | "normal" | "deep") => {
      const args = claudeArgs({ resume: null, write: false, level });
      return args[args.indexOf("--effort") + 1];
    };
    expect([effort("fast"), effort("normal"), effort("deep")]).toEqual(["low", "medium", "high"]);
  });
  it("모델을 앱이 정하고, 가장 비싼 모델은 고르지 않는다", () => {
    const model = (level: "fast" | "normal" | "deep") => {
      const args = claudeArgs({ resume: null, write: false, level });
      return args[args.indexOf("--model") + 1];
    };
    expect([model("fast"), model("normal"), model("deep")]).toEqual(["sonnet", "opus", "opus"]);
    for (const level of ["fast", "normal", "deep"] as const) expect(claudeArgs({ resume: null, write: false, level }).join(" ")).not.toMatch(/fable/i);
    // 지정한 모델을 쓸 수 없을 때는 모델 옵션 없이 다시 띄운다. 추론 단계는 그대로 준다.
    const plain = claudeArgs({ resume: null, write: false, level: "deep", noModel: true });
    expect(plain).not.toContain("--model");
    expect(plain[plain.indexOf("--effort") + 1]).toBe("high");
  });
  it("지정한 모델을 쓸 수 없다는 답을 가린다", () => {
    const line = JSON.stringify({ type: "assistant", error: "model_not_found", message: { content: [{ type: "text", text: "There's an issue with the selected model (x)." }] } });
    expect(parseClaude(line)).toEqual([{ kind: "fail", reason: "model" }]);
  });
  it("이어가는 대화에만 대화 id를 붙인다", () => {
    expect(claudeArgs({ resume: null, write: false, level: "deep" })).not.toContain("--resume");
    expect(claudeArgs({ resume: "abc", write: false, level: "deep" }).slice(-2)).toEqual(["--resume", "abc"]);
  });
  it("로그인 상태를 읽는다", () => {
    expect(claudeLoggedIn('{\n "loggedIn": true,\n "authMethod": "claude.ai"\n}')).toBe(true);
    expect(claudeLoggedIn('{ "loggedIn": false, "authMethod": "none" }')).toBe(false);
    expect(claudeLoggedIn("")).toBe(false);
  });
});
