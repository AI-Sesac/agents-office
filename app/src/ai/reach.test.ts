import { describe, expect, it } from "vitest";
import { agyArgs, parseAgy } from "./agy";
import { claudeArgs, parseClaude } from "./claude";
import { codexArgs } from "./codex";
import { sdkRoot, type Reach } from "./reach";

// 고치는 쪽이 셸로 닿는 범위. 실측은 docs/CLI_FLAGS.md 15번.
const reach: Reach = { folder: "/Users/me/작업/방 하나", home: "/Users/me", userCache: "/var/folders/xx/C", sdks: ["/Users/me/flutter"] };
const settingsOf = (args: string[]) => JSON.parse(args[args.indexOf("--settings") + 1]);

describe("셸로 닿는 범위", () => {
  it("코덱스: 고치는 쪽은 프로필로 방의 폴더, 캐시, 임시 폴더에 쓰고 네트워크를 쓴다. 로그인 정보는 읽지 못한다", () => {
    for (const resume of [null, "tid"]) {
      const args = codexArgs({ resume, write: true, level: "low", reach }, false);
      const fs = args.find((a) => /^permissions\.office-[\w-]+\.filesystem=/.test(a))!;
      const profile = /^permissions\.([^.]+)\.filesystem=/.exec(fs)![1];
      expect(args).toContain(`default_permissions="${profile}"`);
      expect(args).toContain(`permissions.${profile}.network={enabled=true}`);
      for (const w of ['":root"="read"', '":tmpdir"="write"', '"/Users/me/작업/방 하나"="write"', '"/private/tmp"="write"', '"/Users/me/flutter"="write"', '"/Users/me/Library/Developer"="write"']) expect(fs).toContain(w);
      for (const n of ['"/Users/me/.ssh"="none"', '"/Users/me/.config/gh"="none"', '"/Users/me/.codex/auth.json"="none"']) expect(fs).toContain(n);
      expect(fs).not.toContain('"/Users/me/Documents"');
      expect(args).not.toContain("-s");
      expect(args.join(" ")).not.toMatch(/sandbox_mode|danger|bypass/);
    }
  });
  it("코덱스: 읽는 쪽은 쓸 곳도 네트워크도 없고, 로그인 정보는 읽지 못한다", () => {
    const fs = codexArgs({ resume: null, write: false, level: "low", reach }, false).find((a) => /^permissions\.office-[\w-]+\.filesystem=/.test(a))!;
    expect(fs).not.toContain('="write"');
    expect(fs).toContain('"/Users/me/.ssh"="none"');
    expect(codexArgs({ resume: null, write: false, level: "low", reach }, false).join(" ")).toMatch(/permissions\.office-[\w-]+\.network=\{enabled=false\}/);
  });
  it("코덱스: 윈도우와 범위가 없을 때는 예전대로 방의 폴더 안만 고친다", () => {
    expect(codexArgs({ resume: null, write: true, level: "low", reach }, true).slice(-2)).toEqual(["-s", "workspace-write"]);
    expect(codexArgs({ resume: null, write: true, level: "low" }, false).slice(-2)).toEqual(["-s", "workspace-write"]);
  });
  it("클로드: 고치는 쪽만 샌드박스 안에서 셸을 열고, 샌드박스 밖 명령은 허용하지 않는다", () => {
    const s = settingsOf(claudeArgs({ resume: null, write: true, level: "low", reach }));
    expect(s.sandbox).toMatchObject({ enabled: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false });
    expect(s.sandbox.network.allowedDomains).toEqual(["*"]);
    expect(s.sandbox.filesystem.allowWrite).toContain("/Users/me/.npm");
    expect(s.sandbox.filesystem.denyRead).toContain("/Users/me/.ssh");
    // 다른 덮어쓰기는 그대로다.
    expect(s).toMatchObject({ apiKeyHelper: "" });
    expect(s).not.toHaveProperty("disableAllHooks");
    expect(settingsOf(claudeArgs({ resume: null, write: false, level: "low", reach })).sandbox).toBeUndefined();
    expect(settingsOf(claudeArgs({ resume: null, write: true, level: "low" })).sandbox).toBeUndefined();
  });
  it("제미나이: 고치는 쪽만 agy의 샌드박스 안에서 셸을 허용한다", () => {
    const args = agyArgs({ resume: null, write: true, level: "low", reach });
    expect(args).toContain("--sandbox");
    expect(settingsOf(args)).toEqual({ permissions: { allow: ["command(*)"] } });
    expect(agyArgs({ resume: null, write: true, level: "low" })).not.toContain("--sandbox");
    expect(agyArgs({ resume: null, write: false, level: "low", reach })).not.toContain("--sandbox");
  });
  it("홈 아래에 깔린 flutter만 SDK 폴더로 연다", () => {
    expect(sdkRoot("/Users/me/flutter/bin/flutter", "/Users/me")).toBe("/Users/me/flutter");
    expect(sdkRoot("/opt/homebrew/bin/flutter", "/Users/me")).toBeNull();
    expect(sdkRoot(null, "/Users/me")).toBeNull();
  });
});

describe("대화의 크기 읽기", () => {
  it("클로드: 요청의 입력 전체(캐시 포함)가 크기이고, 대화창 크기는 끝 줄에서 읽는다", () => {
    const a = JSON.stringify({ type: "assistant", message: { usage: { input_tokens: 2, cache_read_input_tokens: 24861, cache_creation_input_tokens: 15692, output_tokens: 1 }, content: [{ type: "text", text: "알겠어" }] } });
    expect(parseClaude(a)[0]).toEqual({ kind: "usage", used: 40555 });
    const r = JSON.stringify({ type: "result", is_error: false, result: "알겠어", modelUsage: { "claude-haiku-5-5": { cacheReadInputTokens: 53080, contextWindow: 1000000 } } });
    expect(parseClaude(r)[0]).toEqual({ kind: "usage", window: 1000000 });
  });
  it("제미나이: 걸음마다 온 입력과 캐시를 더한다. 끝 줄의 합계는 쓰지 않는다", () => {
    const step = JSON.stringify({ event: "step_update", step_update: { step_type: "agent_response", text_delta: "\n", usage: { input_tokens: 2223, cache_read_tokens: 12099 } } });
    expect(parseAgy(step)).toEqual([{ kind: "usage", used: 14322 }, { kind: "text", delta: "\n" }]);
    const end = JSON.stringify({ event: "result", result: { status: "SUCCESS", response: "파랑", usage: { input_tokens: 18420, cache_read_tokens: 23969 } } });
    expect(parseAgy(end).some((e) => e.kind === "usage")).toBe(false);
  });
});
