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
    expect(parseClaude(L.assistantTool)).toEqual([{ kind: "tool", name: "Read", detail: "note.txt", ref: "toolu_01CHzhw2xfZm5odVZH7SK6MQ" }]);
    // 막힌 것의 원문은 앱이 따로 모은다. 무엇이 막혔는지는 message 끝에 있다.
    expect(parseClaude(L.denied)).toEqual([
      { kind: "tool", name: "Write", denied: true },
      { kind: "blocked", tool: "Write", reason: "Claude requested permissions to write to /w/w3/hello.txt, but you haven't granted it yet.", ref: "toolu_018oMJ24odbb4MAnBSJQpfQ7" },
    ]);
    // 샌드박스 안의 명령이 막히면 결과 글로만 온다.
    const result = JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", content: "zsh:1: operation not permitted: /Users/me/Documents/a" }] } });
    expect(parseClaude(result)).toEqual([{ kind: "blocked", reason: "zsh:1: operation not permitted: /Users/me/Documents/a", ref: "t1" }]);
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
      const args = claudeArgs({ resume: null, write, level: "high" });
      expect(args[args.indexOf("--permission-mode") + 1]).toBe(write ? "acceptEdits" : "manual");
      expect(args[args.indexOf("--permission-prompts") + 1]).toBe("none");
      for (const bad of ALL) expect(args).not.toContain(bad);
    }
  });
  it("스킬은 읽고, 훅, MCP 서버, 지침은 끈다", () => {
    const args = claudeArgs({ resume: null, write: true, level: "high" });
    expect(args).not.toContain("--safe-mode");
    expect(args).not.toContain("--bare");
    expect(args).not.toContain("--disable-slash-commands");
    expect(args[args.indexOf("--setting-sources") + 1]).toBe("user,project");
    expect(args).toContain("--strict-mcp-config");
    const settings = JSON.parse(args[args.indexOf("--settings") + 1]);
    expect(settings).toMatchObject({ disableAllHooks: true });
    // 방 폴더의 CLAUDE.md는 따른다(코덱스와 제미나이가 AGENTS.md를 따르는 것과 맞춘다). 모두 끄는 무늬는 주지 않는다.
    expect(settings).not.toHaveProperty("claudeMdExcludes");
    // 사용자 전역의 지침 폴더를 받으면 그 안만 뺀다. 읽기만 하는 역할과 고치는 역할 모두.
    for (const write of [false, true]) {
      const a = claudeArgs({ resume: null, write, level: "high", userRuleDirs: ["/Users/me/Library/Application Support/x/home", "/Users/me/.claude"] });
      expect(JSON.parse(a[a.indexOf("--settings") + 1]).claudeMdExcludes).toEqual(["/Users/me/Library/Application Support/x/home/**", "/Users/me/.claude/**"]);
    }
    // 구독 로그인만 쓴다. 사용자 설정의 API 키, 키를 만드는 명령, 다른 서버 주소는 빈 값으로 덮어 끈다.
    expect(settings.apiKeyHelper).toBe("");
    for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX"]) expect(settings.env[k]).toBe("");
  });
  it("추론 수준을 그대로 넘긴다", () => {
    const effort = (level: "low" | "medium" | "high") => {
      const args = claudeArgs({ resume: null, write: false, level });
      return args[args.indexOf("--effort") + 1];
    };
    expect([effort("low"), effort("medium"), effort("high")]).toEqual(["low", "medium", "high"]);
  });
  it("받은 모델을 넘기고, 없으면 모델 옵션을 주지 않는다", () => {
    const withModel = claudeArgs({ resume: null, write: false, level: "high", model: "opus" });
    expect(withModel[withModel.indexOf("--model") + 1]).toBe("opus");
    // 고른 모델을 쓸 수 없을 때는 모델 옵션 없이 다시 띄운다. 추론 단계는 그대로 준다.
    const plain = claudeArgs({ resume: null, write: false, level: "high", model: null });
    expect(plain).not.toContain("--model");
    expect(plain[plain.indexOf("--effort") + 1]).toBe("high");
  });
  it("지정한 모델을 쓸 수 없다는 답을 가린다", () => {
    const line = JSON.stringify({ type: "assistant", error: "model_not_found", message: { content: [{ type: "text", text: "There's an issue with the selected model (x)." }] } });
    expect(parseClaude(line)).toEqual([{ kind: "fail", reason: "model" }]);
  });
  it("이어가는 대화에만 대화 id를 붙인다", () => {
    expect(claudeArgs({ resume: null, write: false, level: "high" })).not.toContain("--resume");
    expect(claudeArgs({ resume: "abc", write: false, level: "high" }).slice(-2)).toEqual(["--resume", "abc"]);
  });
  it("로그인 상태를 읽는다", () => {
    expect(claudeLoggedIn('{\n "loggedIn": true,\n "authMethod": "claude.ai"\n}')).toBe(true);
    expect(claudeLoggedIn('{ "loggedIn": false, "authMethod": "none" }')).toBe(false);
    expect(claudeLoggedIn("")).toBe(false);
  });
});
