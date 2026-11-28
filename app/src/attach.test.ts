import { describe, expect, it } from "vitest";
import { atQuery, dropAt, fileName, isImage, matchFiles, withFiles } from "./attach";

describe("붙인 파일", () => {
  it("커서 앞의 @글자를 찾는다", () => {
    expect(atQuery("@영", 2)).toEqual({ start: 0, query: "영" });
    expect(atQuery("이 파일 @", 6)).toEqual({ start: 5, query: "" });
    expect(atQuery("첫 줄\n@메뉴 뒤", 7)).toEqual({ start: 4, query: "메뉴" });
    // 메일 주소, 이미 끝난 낱말, 커서가 다른 곳에 있을 때는 아니다.
    expect(atQuery("a@b.com", 7)).toBeNull();
    expect(atQuery("@영 ", 3)).toBeNull();
    expect(atQuery("@영업", 0)).toBeNull();
  });
  it("@글자를 지우면 나머지 글은 그대로다", () => {
    const text = "이 파일 @영 보고 고쳐줘";
    expect(dropAt(text, atQuery(text, 7)!)).toBe("이 파일  보고 고쳐줘");
  });
  it("친 글자가 들어간 파일만 고른다", () => {
    const files = ["영업시간.txt", "첨부/영업 안내.jpg", "메뉴판.jpg".normalize("NFD")];
    expect(matchFiles(files, "영")).toEqual(["영업시간.txt", "첨부/영업 안내.jpg"]);
    expect(matchFiles(files, "메뉴")).toEqual([files[2]]);
    expect(matchFiles(files, "JPG").length).toBe(2);
    expect(matchFiles(files, "")).toEqual(files);
  });
  it("이름만 보이고, 이미지를 가린다", () => {
    expect(fileName("첨부/메뉴판.jpg")).toBe("메뉴판.jpg");
    expect(isImage("첨부/메뉴판.JPG")).toBe(true);
    expect(isImage("영업시간.txt")).toBe(false);
  });
  it("AI에게는 글 뒤에 붙인 파일의 경로를 적어 건넨다", () => {
    expect(withFiles("이게 무슨 색이야", ["첨부/pic.png"])).toBe("이게 무슨 색이야\n\n[붙인 파일]\n- 첨부/pic.png");
    expect(withFiles("그냥 말", [])).toBe("그냥 말");
    expect(withFiles("", ["a.txt", "b.txt"])).toBe("[붙인 파일]\n- a.txt\n- b.txt");
  });
});
