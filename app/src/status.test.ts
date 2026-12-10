import { describe, expect, it } from "vitest";
import { loginUrl } from "./status";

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
