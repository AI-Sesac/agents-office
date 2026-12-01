import { describe, expect, it } from "vitest";
import { clock, doing, filterMap, firstNew, oneLine, span, spotOf } from "./chatview";
import type { Message } from "./rooms";

const msg = (seq: number, author: "user" | "ai", body = `${seq}`): Message => ({ id: `m${seq}`, roomId: "r", seq, author, ai: author === "ai" ? "claude" : null, role: null, body, createdAt: "2026-12-01T05:38:00Z", attachments: [] });

describe("시각과 걸린 시간", () => {
  const now = new Date(2026, 11, 1, 15, 0);
  it("오늘은 시각만, 다른 날은 날짜", () => {
    expect(clock(new Date(2026, 11, 1, 14, 38).toISOString(), now)).toBe("오후 2:38");
    expect(clock(new Date(2026, 10, 30, 9, 5).toISOString(), now)).toBe("11월 30일");
    expect(clock(new Date(2026, 10, 30, 9, 5).toISOString(), now, true)).toBe("11월 30일 오전 9:05");
    expect(clock("t", now)).toBe("");
  });
  it("초, 분, 시간", () => {
    expect(span(8)).toBe("8초");
    expect(span(72)).toBe("1분 12초");
    expect(span(120)).toBe("2분");
    expect(span(3780)).toBe("1시간 3분");
  });
});

describe("지금 하는 일", () => {
  it("도구와 대상을 쌍점으로 잇는다", () => {
    expect(doing({ text: "", tool: null, detail: null })).toBe("생각 중");
    expect(doing({ text: "", tool: "Bash", detail: "git fetch origin" })).toBe("명령 실행 중: git fetch origin");
    expect(doing({ text: "", tool: "Read", detail: "메뉴.md" })).toBe("읽는 중: 메뉴.md");
    expect(doing({ text: "", tool: "Edit", detail: null })).toBe("고치는 중");
    // 말한 뒤에 도구를 쓰면 그 일을 보인다. 글이 다시 흐르면 대화 진행 쪽이 도구를 지운다.
    expect(doing({ text: "실행하겠습니다.", tool: "Bash", detail: "sh check.sh" })).toBe("명령 실행 중: sh check.sh");
    expect(doing({ text: "답", tool: null, detail: null })).toBe("");
  });
});

describe("새 메시지와 대화 맵", () => {
  const list = [msg(1, "user"), msg(2, "ai"), msg(3, "user"), msg(4, "ai"), msg(5, "ai")];
  it("본 뒤에 온 AI의 첫 말", () => {
    expect(firstNew(list, 3)).toBe("m4");
    expect(firstNew(list, 5)).toBeNull();
    expect(firstNew(list, null)).toBeNull();
  });
  it("찾기는 번호를 지킨다", () => {
    const users = [msg(1, "user", "푸시하고\n오멘도"), msg(3, "user", "기술스택 짧게")];
    expect(oneLine(users[0])).toBe("푸시하고 오멘도");
    expect(filterMap(users, "기술").map((x) => x.n)).toEqual([2]);
    expect(filterMap(users, " ").length).toBe(2);
  });
  it("위쪽 절반 안의 마지막 말이 지금 위치", () => {
    expect(spotOf([-500, -100, 450, 900], 1000)).toBe(2);
    expect(spotOf([600, 900], 1000)).toBe(0);
  });
});
