import { describe, expect, it } from "vitest";
import { MAP_MIN, MAP_PITCH, MAP_TICKS, clock, doing, filterMap, firstNew, mapFrom, mapMax, oneLine, span, spotOf } from "./chatview";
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
    expect(doing({ text: "", tool: null, detail: null, hook: true })).toBe("훅 실행 중");
    // CLI가 서버 오류나 연결 문제로 스스로 다시 시도하는 중이면 그것을 알린다. 글이나 도구보다 앞선다.
    expect(doing({ text: "쓰던 글", tool: "Bash", detail: "npm test", retry: { attempt: 2, max: 10, network: false } })).toBe("서버 오류: 다시 시도 중 (2/10)");
    // 서버가 낸 상태 코드를 알면 붙인다.
    expect(doing({ text: "", tool: null, detail: null, retry: { attempt: 2, max: 10, network: false, code: 529 } })).toBe("서버 오류 (529): 다시 시도 중 (2/10)");
    expect(doing({ text: "", tool: null, detail: null, retry: { attempt: 1, max: 0, network: true } })).toBe("연결 끊김: 다시 시도 중 (1)");
    expect(doing({ text: "", tool: null, detail: null, retry: null })).toBe("생각 중");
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
  it("눈금은 상한까지만 그리고, 구간은 지금 위치가 끝에 가까워질 때만 움직인다", () => {
    // 상한 이하면 전부 그린다.
    expect(mapFrom(MAP_TICKS, 5, 0)).toBe(0);
    expect(mapFrom(2, 1, 7)).toBe(0);
    // 맨 아래에서 열면 구간이 끝에 붙는다.
    expect(mapFrom(100, 99, 0)).toBe(80);
    // 구간 안쪽에서 움직이는 동안은 그대로 둔다.
    expect(mapFrom(100, 90, 80)).toBe(80);
    expect(mapFrom(100, 83, 80)).toBe(80);
    // 끝에서 세 칸 안으로 들어오면 따라 움직인다.
    expect(mapFrom(100, 82, 80)).toBe(79);
    expect(mapFrom(100, 97, 70)).toBe(80);
    // 멀리 건너뛰어도 지금 위치가 구간 안에 있고, 처음과 끝을 넘지 않는다.
    expect(mapFrom(100, 0, 80)).toBe(0);
    expect(mapFrom(100, 50, 0)).toBe(34);
    for (let spot = 0; spot < 100; spot++) for (const was of [0, 40, 80]) {
      const from = mapFrom(100, spot, was);
      expect(from >= 0 && from + MAP_TICKS <= 100 && spot >= from && spot < from + MAP_TICKS).toBe(true);
    }
  });
  it("눈금의 수는 대화 칸의 높이를 따른다", () => {
    // 넉넉하면 상한까지.
    expect(mapMax(596)).toBe(MAP_TICKS);
    expect(mapMax(MAP_TICKS * MAP_PITCH)).toBe(MAP_TICKS);
    // 낮으면 들어가는 만큼만.
    expect(mapMax(MAP_TICKS * MAP_PITCH - 1)).toBe(MAP_TICKS - 1);
    expect(mapMax(270)).toBe(11);
    // 아주 낮아도 하한만큼은 그린다.
    expect(mapMax(115)).toBe(MAP_MIN);
    expect(mapMax(0)).toBe(MAP_MIN);
    expect(mapMax(-64)).toBe(MAP_MIN);
  });
  it("눈금이 적어도 지금 위치는 구간 안에 있다", () => {
    for (const max of [MAP_MIN, 6, 7, 11]) for (let spot = 0; spot < 100; spot++) for (const was of [0, 40, 100 - max]) {
      const from = mapFrom(100, spot, was, max);
      expect(from >= 0 && from + max <= 100 && spot >= from && spot < from + max).toBe(true);
    }
    // 하한에서는 지금 위치가 가운데에 온다.
    expect(mapFrom(100, 50, 0, MAP_MIN)).toBe(48);
    // 높이가 바뀌어 눈금이 줄면 앞서의 구간에서 지금 위치 쪽으로 다시 잡는다.
    expect(mapFrom(100, 99, 80, 11)).toBe(89);
    expect(mapFrom(100, 80, 80, 11)).toBe(77);
  });
});
