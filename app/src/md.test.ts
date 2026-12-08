import { describe, expect, it } from "vitest";
import { parseInline, parseMd } from "./md";

describe("답의 모양 다듬기", () => {
  it("굵게, 코드, 링크를 가린다", () => {
    expect(parseInline("**확인한 것:** `hello.txt`를 읽었습니다.")).toEqual([{ text: "확인한 것:", bold: true }, { text: " " }, { text: "hello.txt", code: true }, { text: "를 읽었습니다." }]);
    // 링크는 글자만 남는다. 주소와 경로는 보이지 않는다.
    expect(parseInline("[note.txt](file:///Users/x/note.txt) 참고")).toEqual([{ text: "note.txt" }, { text: " 참고" }]);
    // 코드 안의 별표와, 짝이 없는 별표는 그대로 둔다.
    expect(parseInline("`a ** b` 그리고 2 * 3 ** 끝")).toEqual([{ text: "a ** b", code: true }, { text: " 그리고 2 * 3 ** 끝" }]);
  });
  it("문단, 목록, 제목, 코드 덩어리로 나눈다", () => {
    const blocks = parseMd("## 결과\n\n첫 줄\n둘째 줄\n\n- 하나\n- **둘**\n  이어진 줄\n\n1. 가\n2) 나\n\n```html\n<b>**그대로**</b>\n```\n끝");
    expect(blocks.map((b) => b.kind)).toEqual(["h", "p", "ul", "ol", "pre", "p"]);
    expect(blocks[1]).toEqual({ kind: "p", lines: [[{ text: "첫 줄" }], [{ text: "둘째 줄" }]] });
    expect((blocks[2] as { items: unknown[] }).items).toEqual([[{ text: "하나" }], [{ text: "둘", bold: true }, { text: " " }, { text: "이어진 줄" }]]);
    expect((blocks[3] as { items: unknown[] }).items.length).toBe(2);
    expect(blocks[4]).toEqual({ kind: "pre", text: "<b>**그대로**</b>" });
  });
  it("번호 줄 사이에 다른 줄이 끼어 목록이 나뉘어도 AI가 쓴 번호를 잇는다", () => {
    const blocks = parseMd("1. 쓰는 곳: 어디서 쓰나요?\n추천: 이 컴퓨터\n\n2. 항목: 무엇을 적나요?\n추천: 날짜, 금액");
    expect(blocks.map((b) => (b.kind === "ol" ? `ol${b.start}` : b.kind))).toEqual(["ol1", "p", "ol2", "p"]);
  });
  it("쓰는 중이라 닫히지 않은 코드 덩어리도 코드로 본다", () => {
    expect(parseMd("예:\n```\nls -la")).toEqual([{ kind: "p", lines: [[{ text: "예:" }]] }, { kind: "pre", text: "ls -la" }]);
  });
  it("평범한 글은 그대로다", () => {
    expect(parseMd("파랑\n1 2 3 4 5")).toEqual([{ kind: "p", lines: [[{ text: "파랑" }], [{ text: "1 2 3 4 5" }]] }]);
    expect(parseMd("")).toEqual([]);
  });
  it("제목의 단계를 읽는다", () => {
    expect(parseMd("# 큰 제목\n## 작은 제목").map((b) => (b.kind === "h" ? b.level : 0))).toEqual([1, 2]);
  });
  it("표를 머리, 정렬, 행으로 나눈다", () => {
    const md = "앞 문단\n| 이름 | 값 | 비고 |\n|:---|---:|:-:|\n| **사과** | `a|b` | 빨강 \\| 초록 |\n| 배 | 2 |\n뒤 문단";
    const b = parseMd(md);
    expect(b.map((x) => x.kind)).toEqual(["p", "table", "p"]);
    const t = b[1] as Extract<(typeof b)[number], { kind: "table" }>;
    expect(t.head).toEqual([[{ text: "이름" }], [{ text: "값" }], [{ text: "비고" }]]);
    expect(t.align).toEqual(["left", "right", "center"]);
    // 코드 안의 세로줄과 \| 는 칸을 나누지 않는다. 모자란 칸은 비워 머리에 맞춘다.
    expect(t.rows).toEqual([
      [[{ text: "사과", bold: true }], [{ text: "a|b", code: true }], [{ text: "빨강 | 초록" }]],
      [[{ text: "배" }], [{ text: "2" }], []],
    ]);
  });
  it("양 끝 세로줄이 없는 표도 읽고, 구분 줄이 없으면 글자 그대로 둔다", () => {
    expect(parseMd("a | b\n--- | ---\n1 | 2")[0]).toMatchObject({ kind: "table", rows: [[[{ text: "1" }], [{ text: "2" }]]] });
    expect(parseMd("a | b\n1 | 2").map((x) => x.kind)).toEqual(["p"]);
    // 칸 수가 머리와 다른 구분 줄은 표가 아니다.
    expect(parseMd("| a | b |\n|---|\n| 1 | 2 |").map((x) => x.kind)).toEqual(["p"]);
  });
});
