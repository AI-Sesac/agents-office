import { expect, test } from "vitest";
import { cardArrived, minChatWidth, savedFold, widthQueries } from "./columns";

test("왼쪽을 펼쳤을 때의 대화 칸 너비", () => {
  expect(minChatWidth(1440, false)).toBe(800);
  expect(minChatWidth(1440, true)).toBe(1081);
  expect(minChatWidth(1100, false)).toBe(460);
});

test("오른쪽 띠의 접힘에 따른 방 머리 경계", () => {
  expect(widthQueries()).toEqual([1341, 1261, 1041, 1060, 980, 760]);
});

test("저장된 값이 없거나 읽을 수 없으면 기본값을 쓴다", () => {
  const missing = { getItem: () => null };
  const blocked = { getItem: () => { throw new Error("blocked"); } };
  for (const storage of [missing, blocked]) {
    expect(savedFold("fold", true, storage)).toBe(true);
    expect(savedFold("fold", false, storage)).toBe(false);
  }
});

test("저장된 접힘이 기본값보다 우선한다", () => {
  expect(savedFold("fold", false, { getItem: () => "1" })).toBe(true);
  expect(savedFold("fold", true, { getItem: () => "0" })).toBe(false);
});

test("같은 방에서 대기 카드가 늘었을 때만 새 카드다", () => {
  expect(cardArrived({ room: "a", n: 1 }, { room: "a", n: 2 })).toBe(true);
  expect(cardArrived({ room: "a", n: 2 }, { room: "a", n: 2 })).toBe(false);
  expect(cardArrived({ room: "a", n: 2 }, { room: "a", n: 1 })).toBe(false);
  expect(cardArrived({ room: "a", n: 0 }, { room: "b", n: 3 })).toBe(false);
});
