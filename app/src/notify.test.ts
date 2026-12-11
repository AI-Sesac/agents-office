import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { noticeText, savedNotify, saveNotify, shouldNotify, TEST_NOTICE } from "./notify";

beforeEach(() => vi.stubGlobal("navigator", { languages: ["ko-KR"] }));
afterEach(() => vi.unstubAllGlobals());

describe("작업 알림", () => {
  const done = { problem: null, who: null, cards: 0 };

  it("기본값은 꺼짐이고 켜면 1을 저장하며 끄면 키를 지운다", () => {
    const storage = new Map<string, string>([["office.notify", "unknown"]]);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    });
    expect(savedNotify()).toBe(false);
    saveNotify(true);
    expect(storage.get("office.notify")).toBe("1");
    expect(savedNotify()).toBe(true);
    saveNotify(false);
    expect(storage.has("office.notify")).toBe(false);
    expect(savedNotify()).toBe(false);
  });

  it("저장소를 사용할 수 없어도 꺼짐으로 읽고 화면에서 오류가 나지 않는다", () => {
    const fail = () => { throw new Error("denied"); };
    vi.stubGlobal("localStorage", { getItem: fail, setItem: fail, removeItem: fail });
    expect(savedNotify()).toBe(false);
    expect(() => saveNotify(true)).not.toThrow();
    expect(() => saveNotify(false)).not.toThrow();
  });

  it("켠 상태에서 창이 뒤에 있을 때만 보낸다", () => {
    expect(shouldNotify(true, false)).toBe(true);
    expect(shouldNotify(true, true)).toBe(false);
    expect(shouldNotify(false, false)).toBe(false);
    expect(shouldNotify(false, true)).toBe(false);
  });

  it("문제, 확인 필요, 완료 차례로 고른다", () => {
    expect(noticeText("방", { problem: "auth", who: "claude", cards: 1 })).toEqual({ title: "방", body: "클로드: 로그인 필요" });
    expect(noticeText("방", { problem: "hook", who: "claude", cards: 0 }).body).toBe("클로드: 훅 실패");
    expect(noticeText("방", { problem: "failed", who: null, cards: 1 }).body).toBe("응답을 받지 못했습니다");
    expect(noticeText("방", { ...done, cards: 1 }).body).toBe("확인이 필요합니다.");
    expect(noticeText("방", done).body).toBe("작업을 마쳤습니다.");
  });

  it("한글과 이모지를 글자 단위로 세고 40자가 넘으면 줄인다", () => {
    const text = "한😀".repeat(20);
    expect(noticeText(text, done).title).toBe(text);
    expect(noticeText(text + "글", done).title).toBe(text + "…");
  });

  it("테스트 알림은 앱 이름과 고정 문구를 보낸다", () => {
    expect(TEST_NOTICE).toEqual({ title: "Agent Office", body: "알림이 이렇게 표시됩니다." });
  });
});
