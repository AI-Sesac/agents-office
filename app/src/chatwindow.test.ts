import { describe, expect, it } from "vitest";
import { all, around, down, follow, retainVisible, tail, up } from "./chatwindow";

describe("대화 창", () => {
  it("80개 이하는 전부 그린다", () => {
    expect(tail(0)).toEqual(all(0));
    expect(tail(80)).toEqual(all(80));
    expect(around(3, 80)).toEqual(all(80));
    expect(up(tail(300), 10)).toEqual(all(10));
    expect(down(tail(300), 10)).toEqual(all(10));
  });

  it("300개에서 가운데를 잡고 양끝에서 멈춘다", () => {
    expect(tail(81)).toEqual({ from: 21, to: 81 });
    expect(around(150, 300)).toEqual({ from: 120, to: 180 });
    expect(around(299, 300)).toEqual(tail(300));
    expect(around(0, 300)).toEqual({ from: 0, to: 60 });
    expect(up(tail(300), 300)).toEqual({ from: 220, to: 280 });
    expect(up(up(around(50, 300), 300), 300)).toEqual({ from: 0, to: 60 });
    expect(down({ from: 220, to: 280 }, 300)).toEqual(tail(300));
  });

  it("위아래로 옮길 때 화면에 걸린 말은 버리지 않는다", () => {
    const w = { from: 80, to: 140 };
    expect(retainVisible(up(w, 200), { from: 82, to: 124 })).toEqual({ from: 60, to: 124 });
    expect(retainVisible(down(w, 200), { from: 96, to: 139 })).toEqual({ from: 96, to: 160 });
    expect(retainVisible(down(w, 200), { from: 115, to: 135 })).toEqual({ from: 100, to: 160 });
  });

  it("새 말은 맨 아래에 있을 때만 따라간다", () => {
    const w = tail(300);
    expect(follow(w, 300, 301, true)).toEqual(tail(301));
    expect(follow(w, 300, 301, false)).toBe(w);
    expect(follow(w, 300, 80, false)).toEqual(all(80));
    expect(follow(w, 300, 85, false)).toEqual(tail(85));
    expect(follow(all(80), 80, 81, false)).toEqual({ from: 0, to: 60 });
  });
});
