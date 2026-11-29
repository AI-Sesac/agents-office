import { describe, expect, it } from "vitest";
import { matchSkills, putSkill, slashQuery } from "./skills";

describe("스킬 고르기", () => {
  it("글 맨 앞의 /만 본다", () => {
    expect(slashQuery("/", 1)).toBe("");
    expect(slashQuery("/cav", 4)).toBe("cav");
    expect(slashQuery("/cav 이어서", 4)).toBe("cav");
    expect(slashQuery("/cav 이어서", 7)).toBeNull();
    expect(slashQuery("경로 /usr", 8)).toBeNull();
    expect(slashQuery("/usr/bin", 8)).toBeNull();
  });
  it("친 글자가 든 스킬을 찾고, 그 글자로 시작하는 것을 앞에 둔다", () => {
    const list = [{ name: "lean-build", description: "" }, { name: "caveman:caveman-review", description: "" }, { name: "build-x", description: "" }];
    expect(matchSkills(list, "build").map((s) => s.name)).toEqual(["build-x", "lean-build"]);
    expect(matchSkills(list, "cave").map((s) => s.name)).toEqual(["caveman:caveman-review"]);
    expect(matchSkills(list, "").length).toBe(3);
  });
  it("고른 스킬을 맨 앞에 넣고 뒤의 글은 남긴다", () => {
    expect(putSkill("/cav", "caveman")).toBe("/caveman ");
    expect(putSkill("/cav 짧게 답해", "caveman")).toBe("/caveman 짧게 답해");
  });
});
