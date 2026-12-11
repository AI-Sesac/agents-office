import { describe, expect, it } from "vitest";
import type { AiStatus } from "./status";
import { aiBrief, agyWindowName, claudePlan, parseAgyUsage, parseClaudeUsage, parseCodexLimits, parseReset, topWindow, untilReset, type Usage } from "./usage";

// 실제 출력(2026-12-01, claude 2.1.333, codex 0.172.0, agy 1.5.19).
const CLAUDE = `You are currently using your subscription to power your Claude Code usage

Current session: 27% used · resets Dec 1 at 5:59pm (Asia/Seoul)
Current week (all models): 13% used · resets Dec 7 at 2:59am (Asia/Seoul)
Current week (Fable): 8% used · resets Dec 7 at 2:59am (Asia/Seoul)

What's contributing to your usage?`;
const CODEX = { ordinaryUsageAllowed: true, rateLimits: { limitId: "codex", primary: { usedPercent: 3, windowDurationMins: 10080, resetsAt: 1796212889 }, secondary: null, credits: { hasCredits: true, unlimited: false, balance: "62500.0000000000" }, planType: "pro" } };
const now = new Date(2026, 11, 1, 15, 0);

describe("클로드", () => {
  it("세 창과 초기화 시각을 읽는다", () => {
    const w = parseClaudeUsage(CLAUDE, now);
    expect(w.map((x) => [x.label, x.used])).toEqual([["5시간", 27], ["주간", 13], ["주간 (Fable)", 8]]);
    expect(new Date(w[0].resetsAt!).toString()).toBe(new Date(2026, 11, 1, 17, 59).toString());
    expect(new Date(w[1].resetsAt!).toString()).toBe(new Date(2026, 11, 7, 2, 59).toString());
  });
  it("시각 모양 여러 가지", () => {
    expect(parseReset("resets 6pm", now)).toBe(new Date(2026, 11, 1, 18, 0).getTime());
    expect(parseReset("resets Jan 2 at 12am", now)).toBe(new Date(2027, 0, 2, 0, 0).getTime());
    expect(parseReset("곧", now)).toBeNull();
    // 윈도우의 CLI(2026-12-01 오멘에서 봤다): 쉼표, "at" 없음.
    expect(parseReset("resets Dec 7, 3am (Asia/Seoul)", now)).toBe(new Date(2026, 11, 7, 3, 0).getTime());
    expect(parseReset("resets Dec 1, 6pm (Asia/Seoul)", now)).toBe(new Date(2026, 11, 1, 18, 0).getTime());
    // 날짜 없이 이미 지난 시각은 내일이다.
    expect(parseReset("resets 3am", now)).toBe(new Date(2026, 11, 2, 3, 0).getTime());
  });
  it("플랜은 auth status에서", () => {
    expect(claudePlan('{"loggedIn":true,"subscriptionType":"max"}')).toBe("Max");
    expect(claudePlan("깨진 글")).toBeNull();
  });
});

describe("코덱스", () => {
  it("주간 창, 플랜, 크레딧", () => {
    expect(parseCodexLimits(CODEX)).toEqual({ plan: "Pro", windows: [{ label: "주간", used: 3, resetsAt: 1796212889000 }], credits: "62,500" });
  });
  it("5시간 창이 있으면 앞에 둔다", () => {
    const u = parseCodexLimits({ rateLimits: { primary: { usedPercent: 40, windowDurationMins: 10080 }, secondary: { usedPercent: 70, windowDurationMins: 300 } } });
    expect(u.windows.map((w) => w.label)).toEqual(["5시간", "주간"]);
    expect(topWindow(u)?.used).toBe(70);
  });
});

describe("제미나이", () => {
  it("남은 양을 쓴 양으로 바꾼다", () => {
    expect(parseAgyUsage("Gemini Models\tWeekly Limit Remaining\t98%\t2026-12-05T17:19:14Z")).toEqual([{ label: "주간", used: 2, resetsAt: Date.parse("2026-12-05T17:19:14Z") }]);
    expect(parseAgyUsage("로그인 필요")).toEqual([]);
    // 맥북에어의 agy는 5시간 한도도 낸다(2026-12-02).
    expect(parseAgyUsage("Gemini Models\tFive Hour Limit Remaining\t99%\t2026-12-02T06:00:00Z")).toEqual([{ label: "5시간", used: 1, resetsAt: Date.parse("2026-12-02T06:00:00Z") }]);
  });

  it("제미나이 한도의 이름을 우리말로 바꾸고, 모르는 이름은 꼬리만 뗀다", () => {
    expect(["Weekly Limit Remaining", "Daily Limit Remaining", "Five Hour Limit Remaining", "5 Hour Limit Remaining", "24-hour limit", "Burst Limit Remaining"].map(agyWindowName)).toEqual(["주간", "1일", "5시간", "5시간", "1일", "Burst"]);
  });
});

describe("초기화까지", () => {
  const t = now.getTime();
  it("분, 시간, 일", () => {
    expect(untilReset(t + 21 * 60000, t)).toBe("21분 후 초기화");
    expect(untilReset(t + (4 * 60 + 21) * 60000, t)).toBe("4시간 21분 후 초기화");
    expect(untilReset(t + 31 * 3600000, t)).toBe("1일 7시간 후 초기화");
    expect(untilReset(null, t)).toBe("");
  });
});

describe("상태 줄의 사용량", () => {
  const empty = { used: null, pct: null, window: null };
  it.each<[AiStatus | undefined, Usage | null | undefined, string, string, string]>([
    [undefined, undefined, "checking", "클로드: 확인 중", "클로드: 확인 중"],
    ["ok", undefined, "checking", "클로드 사용량", "클로드: 확인 중"],
    ["ok", null, "ok", "클로드 사용량", "클로드: 연결됨"],
    ["ok", { plan: null, windows: [] }, "ok", "클로드 사용량", "클로드: 연결됨"],
    ["login", null, "off", "클로드: 로그인 필요", "클로드: 로그인 필요"],
    ["verify", null, "off", "클로드: 계정 확인 필요", "클로드: 계정 확인 필요"],
    ["missing", null, "off", "클로드: 설치 필요", "클로드: 설치 필요"],
  ])("상태 %s, 사용량 %j", (status, usage, kind, label, title) => {
    const brief = aiBrief("claude", status, usage);
    expect(brief).toEqual({ ...empty, kind, label, title });
    expect(brief.title + brief.label).not.toMatch(/[·—]/u);
  });

  it.each([
    [42, 60_000, "42%", "코덱스: 42% (주간, 1분 후 초기화)"],
    [100, null, "한도 초과", "코덱스: 한도 초과 (주간)"],
  ] as const)("가장 많이 쓴 한도를 표시한다 (%i%%)", (used, resetsAt, pct, title) => {
    const brief = aiBrief("codex", "ok", { plan: null, windows: [
      { label: "5시간", used: 12, resetsAt: null }, { label: "주간", used, resetsAt },
    ] }, 0);
    expect(brief).toEqual({ kind: "ok", label: "코덱스 사용량", used, pct, window: "주간", title });
    expect(brief.title + brief.label).not.toMatch(/[·—]/u);
  });
});
