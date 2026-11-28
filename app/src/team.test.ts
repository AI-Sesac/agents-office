import { describe, expect, it } from "vitest";
import { parseHandoff, parseVerdict, visible } from "./team";

describe("넘기기와 판정 읽기", () => {
  it("팀장의 넘기기를 읽는다", () => {
    const text = '코덱스에게 맡길게요.\n\n<handoff to="build">\nindex.html에 영업시간을 넣어라.\n기준: 평일 9~18시.\n</handoff>';
    expect(parseHandoff(text)).toEqual({ to: "build", task: "index.html에 영업시간을 넣어라.\n기준: 평일 9~18시." });
    expect(parseHandoff("<handoff to='design'>구조를 정해라</handoff>")).toEqual({ to: "design", task: "구조를 정해라" });
  });
  it("넘길 수 없는 곳, 빈 지시, 넘기기 없는 답은 넘기지 않는다", () => {
    expect(parseHandoff('<handoff to="review">봐 줘</handoff>')).toBeNull();
    expect(parseHandoff('<handoff to="build">  </handoff>')).toBeNull();
    expect(parseHandoff("영업시간은 9시부터예요.")).toBeNull();
  });
  it("검토의 마지막 판정을 따르고, 없으면 통과다", () => {
    expect(parseVerdict("제목이 빠졌어요.\n<verdict>fix</verdict>")).toBe("fix");
    expect(parseVerdict("처음엔 <verdict>fix</verdict> 였지만\n<verdict>pass</verdict>")).toBe("pass");
    expect(parseVerdict("문제없어요.")).toBe("pass");
  });
  it("화면에는 넘기기와 판정을 보이지 않는다. 쓰는 중에도", () => {
    expect(visible('맡길게요.\n<handoff to="build">비밀 지시</handoff>')).toBe("맡길게요.");
    expect(visible("제목이 빠졌어요.\n<verdict>fix</verdict>")).toBe("제목이 빠졌어요.");
    expect(visible('맡길게요.\n<handoff to="bui')).toBe("맡길게요.");
    expect(visible("맡길게요.\n<han")).toBe("맡길게요.");
    expect(visible("a < b 이고 <b>굵게</b>")).toBe("a < b 이고 <b>굵게</b>");
  });
});
