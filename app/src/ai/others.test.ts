import { describe, expect, it } from "vitest";
import { agyArgs, parseAgy } from "./agy";
import A from "./agy.lines.json";
import { OFFICE_BROWSER_NOTE, WINDOWS_CODEX_NOTE, codexArgs, serverArgs, parseCodex } from "./codex";
import { failCode, failKind, failed } from "./events";
import C from "./codex.lines.json";

// 실제 codex 0.169.1, agy 1.5.19의 출력 줄.
describe("코덱스", () => {
  it("대화 id, 완성된 말, 끝을 읽는다", () => {
    expect(parseCodex(C.started)).toEqual([{ kind: "session", id: "01a223b0-8005-7992-8d1f-4155b33ede0b" }]);
    expect(parseCodex(C.message)).toEqual([{ kind: "message", text: "파랑\n1 2 3 4 5" }]);
    expect(parseCodex(C.done)).toEqual([{ kind: "done", ok: true }]);
  });
  it("셸 명령은 도구로 알리고, 나머지 줄은 버린다", () => {
    expect(parseCodex(C.commandStarted)).toEqual([{ kind: "tool", name: "Bash", detail: "cat note.txt" }]);
    for (const l of [C.turnStarted, "", "Reading prompt from stdin..."]) expect(parseCodex(l)).toEqual([]);
    // 명령의 결과에서 막혔다는 줄을 모은다. 거부 신호가 따로 오지 않는다.
    expect(parseCodex(C.commandDone)).toEqual([{ kind: "blocked", tool: "Bash", detail: expect.stringContaining("printf '%s' '안녕' > hello.txt"), reason: "zsh:2: operation not permitted: hello.txt\nzsh:3: operation not permitted: ../outside-x.txt" }]);
  });
  it("권한을 항상 명시하고, 전부 허용하는 옵션은 쓰지 않는다", () => {
    const fresh = codexArgs({ resume: null, write: false, level: "high" });
    expect(fresh.slice(-2)).toEqual(["-s", "read-only"]);
    expect(codexArgs({ resume: null, write: true, level: "high" }).slice(-2)).toEqual(["-s", "workspace-write"]);
    const resumed = codexArgs({ resume: "tid", write: true, level: "low" });
    expect(resumed.slice(0, 4)).toEqual(["exec", "resume", "tid", "-"]);
    expect(resumed).toContain('sandbox_mode="workspace-write"');
    expect(resumed).toContain('model_reasoning_effort="low"');
    expect(codexArgs({ resume: null, write: false, level: "high", images: ["/b/첨부/a.png", "/b/b.jpg"] }).slice(-4)).toEqual(["-i", "/b/첨부/a.png", "-i", "/b/b.jpg"]);
    expect(codexArgs({ resume: "tid", write: false, level: "high", images: ["/b/a.png"] }).slice(-2)).toEqual(["-i", "/b/a.png"]);
    for (const args of [fresh, resumed]) {
      expect(args.join(" ")).not.toMatch(/danger|bypass|approve-for-me/);
      expect(args).toContain("sandbox_workspace_write.exclude_slash_tmp=true");
      expect(args).not.toContain("--ignore-user-config");
      for (const option of ["--ignore-rules", 'approval_policy="never"', 'openai_base_url=""',
        'model_provider="openai"', "notify=[]", "sandbox_workspace_write.writable_roots=[]"]) expect(args).toContain(option);
    }
  });
});

it.each([true, false])("훅을 끄면 코덱스의 사용자 설정을 읽지 않는다 (쓰기: %s)", (write) => {
  expect(codexArgs({ write, resume: null, level: "low", hooks: false }, false)).toEqual([
    "exec", "--json", "--skip-git-repo-check", "--ignore-user-config", "--ignore-rules",
    "-c", "sandbox_workspace_write.exclude_tmpdir_env_var=true",
    "-c", "sandbox_workspace_write.exclude_slash_tmp=true",
    "-c", "sandbox_workspace_write.network_access=false",
    "-c", 'model_reasoning_effort="low"', "-s", write ? "workspace-write" : "read-only",
  ]);
});

describe("모델 지정", () => {
  it("코덱스: -m으로 넘기고, 쓸 수 없는 모델이라는 답을 가린다", () => {
    expect(codexArgs({ resume: null, write: false, level: "low", model: "gpt-6-luna" })).toContain("gpt-6-luna");
    const resumed = codexArgs({ resume: "tid", write: false, level: "low", model: "gpt-6-luna" });
    expect(resumed[resumed.indexOf("-m") + 1]).toBe("gpt-6-luna");
    expect(codexArgs({ resume: null, write: false, level: "low" })).not.toContain("-m");
  });
  it("브라우저 지시를 윈도우 인코딩 지시와 같은 인자에 담고 권한 설정을 보존한다", () => {
    for (const windows of [true, false]) {
      for (const resume of [null, "tid"]) {
        const base = { resume, write: false, level: "low" } as const;
        const args = codexArgs({ ...base, browser: true }, windows);
        const note = windows ? WINDOWS_CODEX_NOTE + "\n" + OFFICE_BROWSER_NOTE : OFFICE_BROWSER_NOTE;
        const index = args.indexOf(`developer_instructions=${JSON.stringify(note)}`);
        expect(args[index - 1]).toBe("-c");
        if (windows) args[index] = `developer_instructions="${WINDOWS_CODEX_NOTE}"`;
        else args.splice(index - 1, 2);
        expect(args).toEqual(codexArgs(base, windows));
      }
    }
  });
  it("윈도우에서는 관리자 승인 없이 도는 격리 방식을 고른다", () => {
    const win = codexArgs({ resume: null, write: true, level: "low" }, true);
    expect(win[win.indexOf('windows.sandbox="unelevated"') - 1]).toBe("-c");
    expect(win[win.indexOf("features.prefer_mxc=true") - 1]).toBe("-c");
    expect(win.slice(-2)).toEqual(["-s", "workspace-write"]);
    expect(codexArgs({ resume: "tid", write: false, level: "low" }, true)).toContain('windows.sandbox="unelevated"');
    // 한글 파일을 utf8로 읽으라는 지시. 새 대화와 이어가기 모두. TOML 문자열을 깨뜨리는 글자가 없어야 한다.
    for (const args of [win, codexArgs({ resume: "tid", write: false, level: "low" }, true)]) {
      expect(args[args.indexOf(`developer_instructions="${WINDOWS_CODEX_NOTE}"`) - 1]).toBe("-c");
    }
    expect(WINDOWS_CODEX_NOTE).not.toMatch(/["\\]/);
    expect(WINDOWS_CODEX_NOTE).toContain("-Encoding utf8");
    // 쓰기는 BOM 없는 UTF-8로만: 5.1의 Set-Content, Out-File, >는 CP949, BOM, UTF-16으로 쓴다.
    expect(WINDOWS_CODEX_NOTE).toContain("apply_patch");
    expect(WINDOWS_CODEX_NOTE).toContain("UTF8Encoding $false");
    expect(codexArgs({ resume: "tid", write: false, level: "low" }, true)).toContain("features.prefer_mxc=true");
    const mac = codexArgs({ resume: null, write: true, level: "low" }, false).join(" ");
    expect(mac).not.toContain("windows.sandbox");
    expect(mac).not.toContain("prefer_mxc");
    expect(mac).not.toContain("developer_instructions");
    // 실제 출력(codex-cli 0.169.1).
    const line = `{"type":"error","message":"The 'no-such-model-x' model is not supported when using Codex with a ChatGPT account."}`;
    expect(parseCodex(line)).toEqual([{ kind: "fail", reason: "model" }, { kind: "done", ok: false }]);
    // 그 밖의 실패는 글로 까닭을 가린다: 서버에 닿지 못한 것, 서버가 낸 오류, 모르는 것.
    expect(parseCodex('{"type":"turn.failed","error":{"message":"stream disconnected"}}')).toEqual([{ kind: "fail", reason: "network" }, { kind: "done", ok: false }]);
    expect(parseCodex('{"type":"error","message":"unexpected status 503 Service Unavailable"}')).toEqual([{ kind: "fail", reason: "server", code: 503 }, { kind: "done", ok: false }]);
    // 상태 코드는 서버 오류일 때만 읽는다. 글에 코드가 없으면 붙이지 않는다.
    expect([failCode("API Error: 529 Overloaded."), failCode("Overloaded"), failCode("2026-12-07 status 200")]).toEqual([529, undefined, undefined]);
    expect(failed("Overloaded")).toEqual({ kind: "fail", reason: "server" });
    expect(failed("connect ETIMEDOUT 10.0.0.5:443")).toEqual({ kind: "fail", reason: "network" });
    expect(parseCodex('{"type":"turn.failed","error":{"message":"something else"}}')).toEqual([{ kind: "fail", reason: "other" }, { kind: "done", ok: false }]);
    expect([failKind("API Error: 500 Internal server error."), failKind("Overloaded"), failKind("getaddrinfo ENOTFOUND api"), failKind("request timed out"), failKind("권한이 없습니다"), failKind("")]).toEqual(["server", "server", "network", "network", "other", "other"]);
  });
  it("제미나이: --model로 넘기고, 잘못된 모델이라는 답을 가린다", () => {
    const args = agyArgs({ resume: null, write: true, level: "low", model: "gemini-3.8-flash-low" });
    expect(args[args.indexOf("--model") + 1]).toBe("gemini-3.8-flash-low");
    expect(args[args.indexOf("--effort") + 1]).toBe("low");
    // 실제 출력(agy 1.5.19).
    const line = `{"event":"result","result":{"conversation_id":"","status":"ERROR","response":"","error":"invalid model selection (--model \\"no-such-model-x\\" --effort \\"low\\"): --effort is not supported for model \\"no-such-model-x\\"","finished_reason":"error"}}`;
    expect(parseAgy(line)).toEqual([{ kind: "fail", reason: "model" }, { kind: "done", ok: false }]);
  });
});

describe("제미나이", () => {
  it("대화 id와 글자 조각을 읽는다", () => {
    expect(parseAgy(A.init)).toEqual([{ kind: "session", id: "22dc87af-85b7-4fe2-b88f-28f401ff0977" }]);
    expect(parseAgy(A.delta)).toEqual([{ kind: "text", delta: "얼룩말" }]);
    expect(parseAgy(A.userInput)).toEqual([]);
  });
  it("끝 줄의 답을 완성된 말로 삼는다", () => {
    expect(parseAgy(A.result)).toEqual([{ kind: "message", text: "얼룩말" }, { kind: "done", ok: true, text: "얼룩말" }]);
  });
  it("파일 링크의 경로를 지운다", () => {
    const text = (parseAgy(A.resultLinks)[0] as { text: string }).text;
    expect(text).toContain("note.txt의 내용은 `얼룩말`");
    expect(text).not.toContain("file://");
  });
  it("권한이 거부돼 답이 비면 성공이 아니다", () => {
    expect(parseAgy(A.toolActive)).toEqual([{ kind: "tool", name: "Edit", detail: "hello.txt" }]);
    expect(parseAgy(A.toolDone)).toEqual([]);
    expect(parseAgy(A.toolDenied)).toEqual([
      { kind: "tool", name: "Edit", denied: true },
      { kind: "blocked", tool: "Edit", detail: "outside-x.txt", reason: 'permission check failed for write_file "/w/outside-x.txt": user denied permission for write_file(/w/outside-x.txt)' },
    ]);
    expect(parseAgy(A.resultDenied)).toEqual([{ kind: "fail", reason: "denied" }, { kind: "done", ok: false }]);
  });
  it("제미나이가 파일 읽기를 거부해 답이 빈 경우를 구분한다", () => {
    const line = (response: string) => JSON.stringify({ event: "result", result: {
      status: "SUCCESS", response, denied_actions: [{ action: "read_file" }],
    } });
    expect(parseAgy(line(""))).toEqual([{ kind: "fail", reason: "readDenied" }, { kind: "done", ok: false }]);
    expect(parseAgy(line("대답"))).toContainEqual({ kind: "done", ok: true, text: "대답" });
  });
  it("읽기만 할 때는 쓰기와 셸을 거부 규칙으로 막는다", () => {
    const read = agyArgs({ resume: null, write: false, level: "high" });
    expect(read[read.indexOf("--settings") + 1]).toContain('"deny":["write_file(*)","command(*)"]');
    const write = agyArgs({ resume: "cid", write: true, level: "medium" });
    expect(write).not.toContain("--settings");
    expect(write.slice(-2)).toEqual(["--conversation", "cid"]);
    for (const args of [read, write]) {
      expect(args[args.indexOf("--mode") + 1]).toBe("accept-edits");
      expect(args.join(" ")).not.toMatch(/dangerously|auto\b/);
      expect(args).not.toContain("-p");
    }
  });
});

it("코덱스 MCP 도구 이름과 승인 거부를 읽는다", () => {
  expect(parseCodex(C.mcpStarted)).toEqual([{ kind: "tool", name: "probe:mark_rw" }]);
  expect(parseCodex(C.mcpFailed)).toEqual([{
    kind: "blocked", tool: "probe:mark_rw", reason: "MCP tool call requires approval, but approval policy is never",
  }]);
});


it("코덱스 앱 서버는 이어가기와 만들기에도 읽기 전용이고, 사용자 훅 끄기를 반영한다", () => {
  for (const windows of [true, false]) {
    for (const resume of [null, "saved"]) {
      const args = serverArgs({ resume, write: true, hooks: false, level: "low" }, windows);
      expect(args[0]).toBe("app-server");
      expect(args).toContain('approval_policy="on-request"');
      expect(args).toContain('approvals_reviewer="user"');
      expect(args).toContain('sandbox_mode="read-only"');
      expect(args).toContain("features.hooks=false");
      expect(args).toContain("features.shell_tool=false");
      expect(args).toContain("features.unified_exec=false");
      expect(args).toContain("features.apply_patch_streaming_events=false");
      expect(args).not.toContain("workspace-write");
      expect(args.includes("features.prefer_mxc=true")).toBe(windows);
    }
  }
});
