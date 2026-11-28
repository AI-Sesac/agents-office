import { describe, expect, it } from "vitest";
import { parseConfirms } from "./confirm";
import { visible } from "./team";

describe("확인 요청 읽기", () => {
  const text = '옛 사진을 정리할게요.\n\n<confirm kind="delete" summary="옛 사진 2개를 지울까요?">\n old/a.jpg \n\nold/b.jpg\n</confirm>';
  it("종류, 물음, 내용을 읽는다", () => {
    expect(parseConfirms(text)).toEqual([{ kind: "delete", summary: "옛 사진 2개를 지울까요?", detail: "old/a.jpg\nold/b.jpg" }]);
    expect(parseConfirms("<confirm summary='도구를 설치할까요?' kind='install'>npm install</confirm>")).toEqual([{ kind: "install", summary: "도구를 설치할까요?", detail: "npm install" }]);
  });
  it("모르는 종류, 빈 물음, 빈 내용은 버린다", () => {
    expect(parseConfirms('<confirm kind="format" summary="밀까요?">rm -rf /</confirm>')).toEqual([]);
    expect(parseConfirms('<confirm kind="delete" summary="">a.txt</confirm>')).toEqual([]);
    expect(parseConfirms('<confirm kind="delete" summary="지울까요?">\n \n</confirm>')).toEqual([]);
    expect(parseConfirms("그냥 답")).toEqual([]);
  });
  it("화면에는 확인 요청의 모양을 보이지 않는다. 쓰는 중에도", () => {
    expect(visible(text)).toBe("옛 사진을 정리할게요.");
    expect(visible('정리할게요.\n<confirm kind="delete" summary="지울')).toBe("정리할게요.");
    expect(visible("정리할게요.\n<conf")).toBe("정리할게요.");
  });
});
