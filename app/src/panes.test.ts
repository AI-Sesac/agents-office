import { describe, expect, it } from "vitest";
import { panes } from "./panes";

describe("대화 화면의 칸", () => {
  it("카드가 없으면 카드 칸은 없다", () => {
    expect(panes(2000, false, false)).toEqual({ cardCol: false, columns: "300px minmax(0, 1fr) 340px" });
    expect(panes(2000, true, false)).toEqual({ cardCol: false, columns: "300px minmax(0, 1fr) 64px" });
  });

  it("카드가 있고 대화 칸에 480이 남으면 카드 칸이 방과 역할 칸의 왼쪽에 생긴다", () => {
    expect(panes(1460, false, true)).toEqual({ cardCol: true, columns: "300px minmax(0, 1fr) 340px 340px" });
    // 기본 크기(1440)에서는 자리가 모자라 역할 아래에 둔다.
    expect(panes(1440, false, true).cardCol).toBe(false);
    expect(panes(1459, false, true).columns).toBe("300px minmax(0, 1fr) 340px");
  });

  it("방과 역할 칸을 접었으면 좁은 창에서도 카드 칸을 만든다", () => {
    expect(panes(1440, true, true)).toEqual({ cardCol: true, columns: "300px minmax(0, 1fr) 340px 64px" });
    expect(panes(1100, true, true).cardCol).toBe(true);
  });
});
