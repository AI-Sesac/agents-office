import { describe, expect, it } from "vitest";
import { panes } from "./panes";

describe("대화 화면의 칸", () => {
  it("카드가 없으면 카드 칸은 없다", () => {
    expect(panes(2000, false, false)).toEqual({ cardCol: false, folded: false, forced: false, columns: "300px minmax(0, 1fr) 340px" });
    expect(panes(2000, true, false)).toEqual({ cardCol: false, folded: true, forced: false, columns: "300px minmax(0, 1fr) 64px" });
    // 좁은 창이어도 카드가 없으면 방과 역할 칸은 그대로다.
    expect(panes(1100, false, false).folded).toBe(false);
  });

  it("카드가 있으면 언제나 카드 칸이 방과 역할 칸의 왼쪽에 생긴다", () => {
    // 기본 크기(1440)에서 방과 역할 칸은 펼친 그대로다.
    expect(panes(1440, false, true)).toEqual({ cardCol: true, folded: false, forced: false, columns: "300px minmax(0, 1fr) 340px 340px" });
    expect(panes(1400, false, true).forced).toBe(false);
    for (const w of [1100, 1300, 1440, 2000]) expect(panes(w, false, true).cardCol).toBe(true);
  });

  it("대화 칸에 420이 남지 않는 좁은 창에서는 카드가 있는 동안 방과 역할 칸을 접은 모습으로 보인다", () => {
    expect(panes(1399, false, true)).toEqual({ cardCol: true, folded: true, forced: true, columns: "300px minmax(0, 1fr) 340px 64px" });
    // 사용자가 접은 것은 자리 때문이 아니다.
    expect(panes(1399, true, true).forced).toBe(false);
    expect(panes(1399, true, true).folded).toBe(true);
  });
});
