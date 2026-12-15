import { describe, expect, it, vi } from "vitest";
import { clock, deleteFilePaths, doing, entryScroll, filterMap, firstNew, jump, keep, mapFrom, mapLayout, oneLine, span, spotOf, windowSlide } from "./chatview";
import type { Message } from "./rooms";

const msg = (seq: number, author: "user" | "ai", body = `${seq}`): Message => ({ id: `m${seq}`, roomId: "r", seq, author, ai: author === "ai" ? "claude" : null, role: null, body, createdAt: "2026-12-01T05:38:00Z", attachments: [] });

describe("대화 이동", () => {
  it.each([
    [false, undefined, "smooth"],
    [true, undefined, "instant"],
    [false, "instant", "instant"],
  ] as const)("모션 감소 %s, 요청 %s일 때 %s로 이동한다", (reduce, requested, expected) => {
    const scrollIntoView = vi.fn();
    const getElementById = vi.fn(() => ({ scrollIntoView, classList: { remove: vi.fn(), add: vi.fn() } }));
    const matchMedia = vi.fn(() => ({ matches: reduce }));
    vi.stubGlobal("document", { getElementById });
    vi.stubGlobal("matchMedia", matchMedia);
    try {
      expect(jump("target", requested)).toBe(true);
      expect(getElementById).toHaveBeenCalledWith("m-target");
      expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
      expect(scrollIntoView).toHaveBeenCalledWith({ block: "center", behavior: expected });
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe("삭제 카드의 파일 경로", () => {
  it("직속 폴더와 파일명을 표시하고 상세 경로에는 방 폴더를 붙인다", () => {
    expect(deleteFilePaths("/Users/me/Work/Room/", "./root.txt\n\n nested/assets/my file.png \r\n/Volumes/Work/x/log.txt")).toEqual([
      { short: "Room/root.txt", full: "~/Work/Room/root.txt" },
      { short: "assets/my file.png", full: "~/Work/Room/nested/assets/my file.png" },
      { short: "x/log.txt", full: "/Volumes/Work/x/log.txt" },
    ]);
    expect(deleteFilePaths("/Work/Room", "build/../.env")[0].short).toBe("/Work/Room/build/../.env");
  });

  it("직속 폴더와 파일명이 같으면 구별에 필요한 상위 폴더를 표시한다", () => {
    const detail = "draft/v1/assets/logo.png\nfinal/v1/assets/logo.png\nother/v2/assets/logo.png\nfinal/v1/assets/readme.txt";
    expect(deleteFilePaths("/Work/Room", detail).map((file) => file.short)).toEqual([
      "draft/v1/assets/logo.png", "final/v1/assets/logo.png", "v2/assets/logo.png", "assets/readme.txt",
    ]);
  });

  it("윈도우의 상대 경로, 드라이브 절대 경로, UNC 경로를 표시한다", () => {
    const folder = String.raw`C:\Users\me\Work\Room`;
    expect(deleteFilePaths(folder, ["root.txt", "D:/Work/assets/a.txt", String.raw`\\server\share\docs\a.txt`].join("\n"))).toEqual([
      { short: "Room\\root.txt", full: "~\\Work\\Room\\root.txt" },
      { short: "assets\\a.txt", full: "D:\\Work\\assets\\a.txt" },
      { short: "docs\\a.txt", full: "\\\\server\\share\\docs\\a.txt" },
    ]);
  });
});

describe("방에 들어설 때의 스크롤", () => {
  it("말이 아직 없으면 이동 요청과 보던 자리가 있어도 기다린다", () => {
    expect(entryScroll(false, "target", { end: false }, "new")).toEqual({ kind: "wait" });
  });

  it("가리킨 말이 먼저고, 못 가면 보던 자리로 돌아간다", () => {
    expect(entryScroll(true, "target", { end: false }, "new")).toEqual({
      kind: "goMessage", id: "target", fallback: { kind: "restore" },
    });
  });

  it("올려 읽던 자리가 새 말보다 먼저다", () => {
    expect(entryScroll(true, undefined, { end: false }, "new")).toEqual({ kind: "restore" });
  });

  it("맨 아래에 있었으면 새 말부터 보인다", () => {
    expect(entryScroll(true, undefined, { end: true }, "new")).toEqual({ kind: "firstNew", id: "new" });
  });

  it("복원할 자리와 새 말이 없으면 맨 아래로 간다", () => {
    expect(entryScroll(true, undefined, undefined, null)).toEqual({ kind: "bottom" });
  });
});

describe("스크롤 중 대화 창 옮기기", () => {
  const win = { from: 40, to: 100 };

  it("위로 움직이고 위쪽 경계보다 가까우면 창을 올린다", () => {
    expect(windowSlide(win, 140, 9, 10, 9, 10, 0)).toEqual({ kind: "up", next: { from: 20, to: 80 } });
    expect(windowSlide(win, 140, 10, 11, 9, 10, 0)).toEqual({ kind: "stay" });
  });

  it("아래로 움직이고 아래쪽 경계보다 가까우면 창을 내린다", () => {
    expect(windowSlide(win, 140, 9, 8, 9, 10, 0)).toEqual({ kind: "down", next: { from: 60, to: 120 } });
    expect(windowSlide(win, 140, 9, 8, 10, 10, 0)).toEqual({ kind: "stay" });
  });

  it("창이 이동 방향의 끝에 닿았으면 그대로 둔다", () => {
    expect(windowSlide({ from: 80, to: 140 }, 140, 9, 8, 0, 10, 0)).toEqual({ kind: "stay" });
    expect(windowSlide({ from: 0, to: 60 }, 140, 0, 1, 9, 10, 0)).toEqual({ kind: "stay" });
  });

  it("휠 값만 있어도 옮기고, 움직인 위치와 휠 방향이 다르면 휠을 따른다", () => {
    expect(windowSlide(win, 140, 0, 0, 9, 10, -1)).toEqual({ kind: "up", next: { from: 20, to: 80 } });
    expect(windowSlide(win, 140, 1, 0, 9, 10, -1)).toEqual({ kind: "up", next: { from: 20, to: 80 } });
    expect(windowSlide(win, 140, 0, 0, 9, 10, 0)).toEqual({ kind: "stay" });
  });
});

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
    expect(mapFrom(20, 5, 0, 20)).toBe(0);
    expect(mapFrom(2, 1, 7, 20)).toBe(0);
    // 맨 아래에서 열면 구간이 끝에 붙는다.
    expect(mapFrom(100, 99, 0, 20)).toBe(80);
    // 구간 안쪽에서 움직이는 동안은 그대로 둔다.
    expect(mapFrom(100, 90, 80, 20)).toBe(80);
    expect(mapFrom(100, 83, 80, 20)).toBe(80);
    // 끝에서 세 칸 안으로 들어오면 따라 움직인다.
    expect(mapFrom(100, 82, 80, 20)).toBe(79);
    expect(mapFrom(100, 97, 70, 20)).toBe(80);
    // 멀리 건너뛰어도 지금 위치가 구간 안에 있고, 처음과 끝을 넘지 않는다.
    expect(mapFrom(100, 0, 80, 20)).toBe(0);
    expect(mapFrom(100, 50, 0, 20)).toBe(34);
    for (let spot = 0; spot < 100; spot++) for (const was of [0, 40, 80]) {
      const from = mapFrom(100, spot, was, 20);
      expect(from >= 0 && from + 20 <= 100 && spot >= from && spot < from + 20).toBe(true);
    }
  });
  it("적은 눈금은 16px로, 많아지면 가용 높이에 맞춰 배치한다", () => {
    expect(mapLayout(320, 5)).toEqual({ max: 5, pitch: 16 });
    expect(mapLayout(320, 40)).toEqual({ max: 40, pitch: 8 });
  });
  it("분할 높이에서도 넘치지 않고 750개 중 들어가는 만큼 보여 준다", () => {
    expect(mapLayout(84, 20)).toEqual({ max: 16, pitch: 5.25 });
    expect(mapLayout(384, 750)).toEqual({ max: 76, pitch: 384 / 76 });
    expect(mapLayout(4, 20)).toEqual({ max: 0, pitch: 0 });
    expect(mapLayout(84, 0)).toEqual({ max: 0, pitch: 0 });
  });
  it("눈금이 적어도 지금 위치는 구간 안에 있다", () => {
    for (const max of [5, 6, 7, 11]) for (let spot = 0; spot < 100; spot++) for (const was of [0, 40, 100 - max]) {
      const from = mapFrom(100, spot, was, max);
      expect(from >= 0 && from + max <= 100 && spot >= from && spot < from + max).toBe(true);
    }
    // 하한에서는 지금 위치가 가운데에 온다.
    expect(mapFrom(100, 50, 0, 5)).toBe(48);
    // 높이가 바뀌어 눈금이 줄면 앞서의 구간에서 지금 위치 쪽으로 다시 잡는다.
    expect(mapFrom(100, 99, 80, 11)).toBe(89);
    expect(mapFrom(100, 80, 80, 11)).toBe(77);
  });
});

describe("다시 읽은 말", () => {
  const a = { ...msg(1, "ai"), attachments: ["a", "b"] };
  const b = msg(2, "user");

  it("말과 목록이 같으면 이전 객체를 쓴다", () => {
    const prev = [a, b];
    expect(keep(prev, [{ ...a, attachments: ["a", "b"] }, { ...b }])).toBe(prev);
    expect(keep(prev, [{ ...b }, { ...a }])[0]).toBe(b);
    expect(keep(prev, [{ ...a }])).toEqual([a]);
  });

  it.each([{ body: "바뀐 말" }, { took: 5 }, { cut: true }, { blocked: "명령" },
    { replyTo: b.id }, { attachments: ["b", "a"] }, { attachments: [] }])("바뀐 말은 새 객체를 쓴다 (%j)", (patch) => {
    const next = { ...a, ...patch };
    expect(keep([a], [next])[0]).toBe(next);
  });
});

it("영어를 고르면 날짜와 시각을 en-US로 표시한다", () => {
  vi.stubGlobal("localStorage", { getItem: () => "en" });
  const now = new Date(2026, 11, 1, 15);
  const today = new Date(2026, 11, 1, 14, 38);
  const yesterday = new Date(2026, 10, 30, 9, 5);
  expect(clock(today.toISOString(), now)).toBe("2:38 PM");
  expect(clock(yesterday.toISOString(), now, true)).toBe("November 30 9:05 AM");
});
