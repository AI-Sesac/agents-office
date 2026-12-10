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
  it("서버 오류와 연결 문제를 가리고, 그 안내문은 말로 치지 않는다", () => {
    // 실제 claude 2.1.337의 출력 줄(2026-12-07). 서버가 529로 답할 때와, 서버에 닿지 못할 때.
    const retry529 = '{"type":"system","subtype":"api_retry","attempt":3,"max_retries":10,"retry_delay_ms":514,"error_status":529,"error":"overloaded"}';
    const retryNet = '{"type":"system","subtype":"api_retry","attempt":1,"max_retries":10,"retry_delay_ms":545,"error_status":null,"error":"unknown"}';
    const said529 = '{"type":"assistant","message":{"model":"<synthetic>","role":"assistant","content":[{"type":"text","text":"API Error: 529 Overloaded. This is a server-side issue, usually temporary — try again in a moment. If it persists, check your inference gateway (127.0.0.1:18529)."}]},"error":"server_error"}';
    const saidNet = '{"type":"assistant","message":{"model":"<synthetic>","role":"assistant","content":[{"type":"text","text":"API Error: Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)"}]},"error":"server_error"}';
    const end529 = '{"type":"result","subtype":"success","is_error":true,"api_error_status":529,"api_error_type":"overloaded_error","result":"API Error: 529 Overloaded."}';
    // CLI가 스스로 다시 시도하는 동안 몇 번째인지 온다. error_status가 없으면 서버에 닿지 못한 것이다.
    expect(parseClaude(retry529)).toEqual([{ kind: "retry", attempt: 3, max: 10, network: false, code: 529 }]);
    expect(parseClaude(retryNet)).toEqual([{ kind: "retry", attempt: 1, max: 10, network: true }]);
    // 둘 다 "server_error"로 오므로 글로 가린다.
    // 서버 오류면 서버가 낸 상태 코드도 함께 넘긴다.
    expect(parseClaude(said529)).toEqual([{ kind: "fail", reason: "server", code: 529 }]);
    expect(parseClaude(saidNet)).toEqual([{ kind: "fail", reason: "network" }]);
    // 글을 읽지 못하면 서버 오류로 본다.
    expect(parseClaude('{"type":"assistant","message":{"content":[]},"error":"server_error"}')).toEqual([{ kind: "fail", reason: "server" }]);
    expect(parseClaude(end529)).toEqual([{ kind: "done", ok: false, text: "API Error: 529 Overloaded." }]);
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
  it("읽기 역할에만 웹 도구를 사전 허용한다", () => {
    const read = claudeArgs({ resume: null, write: false, level: "high" });
    const allow = read.indexOf("--allowedTools");
    expect(allow).toBeGreaterThan(-1);
    expect(read[allow + 1]).toBe("WebFetch,WebSearch");
    expect(claudeArgs({ resume: null, write: true, level: "high" })).not.toContain("--allowedTools");
  });
  it.each([true, false])("사용자 훅 %s에서 방 설정과 MCP를 차단한다", (hooks) => {
    for (const write of [false, true]) {
      const args = claudeArgs({ resume: null, write, level: "high", folder: "/room", hooks });
      expect(args).toEqual([
        "-p", "--output-format", "stream-json", "--verbose", "--include-partial-messages",
        "--setting-sources", "user", "--add-dir", "/room", "--strict-mcp-config", "--settings",
        expect.any(String), "--permission-prompts", "none", "--permission-mode", write ? "acceptEdits" : "manual",
        ...(!write ? ["--allowedTools", "WebFetch,WebSearch"] : []), "--effort", "high",
      ]);
      const settings = JSON.parse(args[args.indexOf("--settings") + 1]);
      expect(settings.disableAllHooks).toBe(hooks ? undefined : true);
      expect(settings.permissions).toEqual(write ? undefined : { deny: ["Write", "Edit", "NotebookEdit", "Bash"] });
      expect(settings).not.toHaveProperty("claudeMdExcludes");
      expect(settings.apiKeyHelper).toBe("");
      expect(settings.env.CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD).toBe("1");
      for (const k of ["ANTHROPIC_API_KEY", "ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_BASE_URL", "CLAUDE_CODE_USE_BEDROCK", "CLAUDE_CODE_USE_VERTEX"]) expect(settings.env[k]).toBe("");
    }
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
    expect(claudeLoggedIn("Error: auth status failed")).toBe(false);
  });
  it("상태 앞뒤에 공지가 있어도 JSON의 로그인 여부를 읽는다", () => {
    const output = (loggedIn: boolean) => `Update available
Warning: unknown setting {theme}
{
  "details": {
    "message": "Use {literal} here"
  },
  "loggedIn": ${loggedIn}
}
Warning: deprecated setting
Try again after updating`;
    expect(claudeLoggedIn(output(true))).toBe(true);
    expect(claudeLoggedIn(output(false))).toBe(false);
    expect(claudeLoggedIn('{\n"details":\n{\n"loggedIn":true\n}\n}')).toBe(false);
  });
});

it("훅 실행과 실패를 표시하고 생각 토큰 줄을 건너뛴다", () => {
  expect(parseClaude(L.hookStarted)).toEqual([{ kind: "hook" }]);
  expect(parseClaude(L.hookResponse)).toEqual([{ kind: "hook", ended: true }]);
  expect(parseClaude(JSON.stringify({ ...JSON.parse(L.hookResponse), exit_code: 2, outcome: "error" }))).toEqual([
    { kind: "hook", ended: true }, { kind: "fail", reason: "hook" },
  ]);
  expect(parseClaude(L.thinkingTokens)).toEqual([]);
});

it("켜 둔 서버만 두 역할의 도구 목록에 추가한다", () => {
  const mcp = { allow: ["pencil", "claude.ai Supabase"], deny: ["groble", "plugin:x:y"] };
  for (const write of [false, true]) {
    const args = claudeArgs({ resume: null, write, level: "low", mcp });
    expect(args).not.toContain("--strict-mcp-config");
    expect(args[args.indexOf("--allowedTools") + 1]).toBe(
      (write ? "" : "WebFetch,WebSearch,") + "mcp__pencil,mcp__claude_ai_Supabase",
    );
    const settings = JSON.parse(args[args.indexOf("--settings") + 1]);
    expect(settings.deniedMcpServers).toEqual([{ serverName: "groble" }, { serverName: "plugin:x:y" }]);
    expect(settings.permissions?.deny).toEqual(write ? undefined : ["Write", "Edit", "NotebookEdit", "Bash"]);
  }
  for (const input of [{ hooks: false, mcp }, { mcp: { ...mcp, allow: [] } }]) {
    const args = claudeArgs({ resume: null, write: true, level: "low", ...input });
    expect(args).toContain("--strict-mcp-config");
    expect(args).not.toContain("--allowedTools");
    expect(JSON.parse(args[args.indexOf("--settings") + 1]).deniedMcpServers).toBeUndefined();
  }
});
