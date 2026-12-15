import { describe, expect, it, vi } from "vitest";
import { memoryBackend } from "./backend";
import { checkAi, geminiStatus, geminiVerifyUrl, logOutAi, loginUrl, usable } from "./status";

const verifyUrl = "https://accounts.google.com/v3/signin/continue?plt=...&continue=https://developers.google.com/gemini-code-assist/auth/auth_success_gemini&sarp=1&scc=1&flowName=GlifWebSignIn&authuser";
const ineligible = `Error: Eligibility check failed: Your current account is not eligible for Antigravity. Verify your account to continue.

Alternatively, try signing in with another personal Google account.

Please verify your account in your browser to continue:
${verifyUrl}`;

describe("제미나이 계정 확인", () => {
  it.each([
    [ineligible, false, "verify"],
    ["not eligible for Antigravity", false, "verify"],
    [ineligible + "\ngemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)", true, "ok"],
    ["gemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)", false, "login"],
    ["Please sign in", false, "login"],
    ["", true, "login"],
  ])("모델 목록과 오류로 상태를 판정한다 (%#)", (text, ok, status) => {
    expect(geminiStatus(text, ok)).toBe(status);
  });

  it("종료 코드가 1이어도 stderr에서 상태와 허용된 주소를 읽는다", async () => {
    const backend = memoryBackend(async (run, onLine) => {
      expect(run).toMatchObject({ cmd: "agy", args: ["models"], streamStderr: true });
      for (const line of ineligible.split("\n")) onLine(line);
      throw new Error("exit 1");
    });
    await expect(checkAi(backend, "gemini")).resolves.toBe("verify");
    await expect(geminiVerifyUrl(backend)).resolves.toBe(verifyUrl);
  });

  it("공식 호스트 주소가 없으면 열 주소도 없다", async () => {
    const backend = memoryBackend(async (_run, onLine) => onLine(ineligible.replace("accounts.google.com/", "accounts.google.com.example.test/")));
    await expect(geminiVerifyUrl(backend)).resolves.toBeNull();
  });

  it("계정 확인이 필요한 AI는 방에서 선택할 수 없다", () => {
    expect(usable({ claude: "ok", gemini: "verify" })).toEqual(["claude"]);
  });
});

describe("loginUrl", () => {
  it.each([
    ["claude", "claude.ai"],
    ["claude", "console.anthropic.com"],
    ["claude", "platform.claude.com"],
    ["codex", "auth.openai.com"],
    ["codex", "chatgpt.com"],
    ["gemini", "accounts.google.com"],
  ] as const)("%s의 공식 주소를 보존한다 (%s)", (ai, host) => {
    const url = `https://${host}/oauth?next=a%2Fb&state=fake`;
    expect(loginUrl(`Visit: "${url}"`, ai)).toBe(url);
  });

  it("클로드 구독 로그인 주소를 허용한다", () => {
    const url = "https://claude.com/cai/oauth/authorize?code=true&state=fake";
    expect(loginUrl(`Visit: ${url}`, "claude")).toBe(url);
  });

  it("로그인 주소에 붙은 문장부호를 뗀다", () => {
    const url = "https://claude.com/cai/oauth/authorize?state=a%29%2E";
    expect(loginUrl(`Visit: (${url}]).,;`, "claude")).toBe(url);
  });

  it.each([
    "https://claude.com.evil.com/cai/oauth/authorize?code=true&state=fake",
    "https://claude.ai.evil.com/oauth", "https://claude.ai@evil.com/oauth",
    "https://claude.ai:444/oauth", "https://claude.ai\\@evil.com/oauth",
    "http://claude.ai/oauth", "https://evil.test/https://claude.ai/oauth",
    "javascript:alert(1)", "file:///tmp/login", "https://auth.openai.com/oauth",
  ])("클로드 주소로 허용하지 않는다 (%s)", (url) => {
    expect(loginUrl(`Visit: ${url}`, "claude")).toBeNull();
  });
});

describe("CLI 로그아웃", () => {
  it.each([
    ["claude", "claude", ["auth", "logout"]],
    ["codex", "codex", ["logout"]],
    ["gemini", "agy", ["logout"]],
  ] as const)("%s에는 정식 하위 명령만 사용한다", async (ai, cmd, args) => {
    const calls: string[][] = [];
    const backend = memoryBackend(async (run, line) => {
      calls.push([run.cmd, ...run.args]);
      if (run.args[0] === "--help") line("Commands:\n  logout  Sign out");
    });
    await expect(logOutAi(backend, ai, () => false)).resolves.toBe("ok");
    expect(calls).toEqual(ai === "gemini" ? [[cmd, "--help"], [cmd, ...args]] : [[cmd, ...args]]);
  });

  it.each(["unsupported", "busy", "failed"] as const)("agy의 %s 상황에서는 로그아웃을 실행하지 않는다", async (result) => {
    const backend = memoryBackend(async (run, line) => {
      expect(run.args).toEqual(["--help"]);
      if (result === "failed") throw new Error("exit 1");
      line(result === "unsupported" ? "  /logout  Interactive command" : "  logout  Sign out");
    });
    let checks = 0;
    await expect(logOutAi(backend, "gemini", () => result === "busy" && ++checks > 1)).resolves.toBe(result);
  });

  it("작업 중에는 CLI를 실행하지 않고, 실행 실패는 성공으로 처리하지 않는다", async () => {
    const calls: string[][] = [];
    const backend = memoryBackend(async (run) => { calls.push(run.args); throw new Error("exit 1"); });
    await expect(logOutAi(backend, "codex", () => true)).resolves.toBe("busy");
    expect(calls).toEqual([]);
    await expect(logOutAi(backend, "codex", () => false)).resolves.toBe("failed");
    expect(calls).toEqual([["logout"]]);
  });

  it.each(["claude", "gemini"] as const)("%s 명령이 멈추면 취소하고 실패로 돌아온다", async (ai) => {
    vi.useFakeTimers();
    try {
      const backend = memoryBackend(() => new Promise<void>(() => {}));
      const cancel = vi.spyOn(backend, "cancel");
      const result = logOutAi(backend, ai, () => false);
      await vi.advanceTimersByTimeAsync(15000);
      await expect(result).resolves.toBe("failed");
      expect(cancel).toHaveBeenCalledOnce();
      expect(cancel).toHaveBeenCalledWith(expect.stringMatching(/^logout-/));
    } finally {
      vi.useRealTimers();
    }
  });
});
