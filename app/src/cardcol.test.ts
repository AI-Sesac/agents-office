import { describe, expect, it } from "vitest";
import { cardPlace, colMin } from "./cardcol";

describe("확인 카드의 자리", () => {
  it("카드가 없으면 none", () => {
    expect(cardPlace(2000, false, false)).toBe("none");
    expect(cardPlace(2000, true, false)).toBe("none");
  });

  it("펼친 오른쪽 칸: 1400부터 카드 칸, 그보다 좁으면 역할 아래", () => {
    expect(colMin(false)).toBe(1400);
    expect(cardPlace(1400, false, true)).toBe("col");
    expect(cardPlace(1399, false, true)).toBe("info");
    expect(cardPlace(1100, false, true)).toBe("info");
  });

  it("띠로 접은 오른쪽 칸: 1119부터 카드 칸, 그보다 좁으면 띠의 수만", () => {
    expect(colMin(true)).toBe(1119);
    expect(cardPlace(1119, true, true)).toBe("col");
    expect(cardPlace(1118, true, true)).toBe("rail");
  });
});

it.each([[false, 1159, "info"], [true, 878, "rail"]] as const)(
  "왼쪽 띠, 오른쪽 접힘 %s: %i부터 카드 칸",
  (infoRailed, threshold, narrow) => {
    expect(colMin(infoRailed, true)).toBe(threshold);
    expect(cardPlace(threshold, infoRailed, true, true)).toBe("col");
    expect(cardPlace(threshold - 1, infoRailed, true, true)).toBe(narrow);
    expect(cardPlace(threshold, infoRailed, false, true)).toBe("none");
    expect(cardPlace(threshold, infoRailed, true)).toBe(cardPlace(threshold, infoRailed, true, false));
  },
);
