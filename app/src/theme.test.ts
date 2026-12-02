import { describe, expect, it } from "vitest";
import { parseMode, resolveTheme } from "./theme";

describe("테마", () => {
  it("남겨 둔 값이 없거나 모르는 값이면 시스템을 따른다", () => {
    expect(parseMode(null)).toBe("system");
    expect(parseMode("")).toBe("system");
    expect(parseMode("sepia")).toBe("system");
    expect(parseMode("dark")).toBe("dark");
    expect(parseMode("light")).toBe("light");
  });

  it("시스템을 따르면 시스템의 밝기대로, 고정하면 시스템과 관계없이 보인다", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });
});
