import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Doc, Md } from "./markdown";

const md = (text: string) => renderToStaticMarkup(createElement(Md, { text })).replace(/^<div class="bubble md">|<\/div>$/g, "");
const doc = (text: string) => renderToStaticMarkup(createElement(Doc, { text }));

describe("답의 모양", () => {
  it("굵게, 기울임, 취소선, 코드", () => {
    expect(md("**굵게** *기울임* ~~취소~~ `a ** b`")).toBe("<p><strong>굵게</strong> <em>기울임</em> <del>취소</del> <code>a ** b</code></p>");
    // 짝이 없는 별표는 그대로 둔다.
    expect(md("2 * 3 ** 끝")).toBe("<p>2 * 3 ** 끝</p>");
  });
  it("웹 링크만 누를 수 있고, 나머지 링크는 글자만, 그림은 대체 글만 남긴다", () => {
    expect(md("[note.txt](file:///Users/x/note.txt) 참고, [문서](https://example.com/a?b=1&c=2), www.example.com")).toBe('<p>note.txt 참고, <a href="https://example.com/a?b=1&amp;c=2" data-web="true">문서</a>, <a href="http://www.example.com" data-web="true">www.example.com</a></p>');
    expect(md("[x](javascript:alert(1)) [y](./a.md)")).toBe("<p>x y</p>");
    expect(md("![구조도](./a.png)")).toBe("<p>구조도</p>");
  });
  it("날 HTML은 그리지 않는다", () => {
    expect(md("<b>굵게</b> <script>x()</script>")).not.toMatch(/<b>|<script>/);
  });
  it("줄바꿈은 쓴 그대로 보인다", () => {
    expect(md("첫 줄\n둘째 줄")).toBe("<p>첫 줄<br/>\n둘째 줄</p>");
  });
  it("제목은 단계와 상관없이 같은 크기다", () => {
    expect(md("# 큰\n### 작은")).toBe("<h3>큰</h3>\n<h3>작은</h3>");
  });
  it("목록: 안긴 목록, 할 일, • 글머리", () => {
    expect(md("- 하나\n  - 안\n- 둘")).toBe("<ul>\n<li>하나\n<ul>\n<li>안</li>\n</ul>\n</li>\n<li>둘</li>\n</ul>");
    const tasks = md("- [x] 끝\n- [ ] 남음");
    expect(tasks.match(/role="checkbox" aria-checked="true"/g)?.length).toBe(1);
    expect(tasks.match(/role="checkbox" aria-checked="false"/g)?.length).toBe(1);
    expect(tasks.match(/<svg/g)?.length).toBe(1);
    expect(md("• 사과\n• 배")).toBe("<ul>\n<li>사과</li>\n<li>배</li>\n</ul>");
  });
  it("번호 줄 사이에 다른 줄이 끼어도 번호를 잇는다", () => {
    const html = md("1. 쓰는 곳: 어디서 쓰나요?\n추천: 이 컴퓨터\n\n2. 항목: 무엇을 적나요?\n추천: 날짜, 금액");
    expect(html.match(/<ol/g)?.length).toBe(1);
    expect(html.match(/<li>/g)?.length).toBe(2);
    // 3부터 시작한 목록은 3부터 센다.
    expect(md("3. 셋\n4. 넷")).toContain('<ol start="3">');
  });
  it("인용, 가로줄, 코드 덩어리", () => {
    expect(md("> 인용\n\n---")).toBe("<blockquote>\n<p>인용</p>\n</blockquote>\n<hr/>");
    expect(md("```html\n<b>**그대로**</b>\n```")).toBe('<pre><code class="language-html">&lt;b&gt;**그대로**&lt;/b&gt;\n</code></pre>');
    // 쓰는 중이라 닫히지 않은 코드 덩어리도 코드다.
    expect(md("예:\n```\nls -la")).toBe("<p>예:</p>\n<pre><code>ls -la\n</code></pre>");
  });
  it("표: 정렬, 칸 안의 모양, 코드 안의 세로줄", () => {
    const html = md("| 이름 | 값 |\n|:---|---:|\n| **사과** | `a\\|b` |");
    expect(html).toContain('<div class="table-wrap"><table>');
    expect(html).toContain('<th style="text-align:left">이름</th><th style="text-align:right">값</th>');
    expect(html).toContain("<td style=\"text-align:left\"><strong>사과</strong></td><td style=\"text-align:right\"><code>a|b</code></td>");
    // 구분 줄이 없으면 표가 아니다.
    expect(md("a | b\n1 | 2")).toBe("<p>a | b<br/>\n1 | 2</p>");
  });
  it("각주: 번호와 아래의 각주 목록. 영어 머리말과 돌아가기 기호는 보이지 않는다", () => {
    const html = md("본문[^1]\n\n[^1]: 출처");
    expect(html).toContain("<sup>1</sup>");
    expect(html).toContain("출처");
    expect(html).not.toMatch(/Footnotes|↩/);
  });
  it("평범한 글은 그대로다", () => {
    expect(md("파랑\n1 2 3 4 5")).toBe("<p>파랑<br/>\n1 2 3 4 5</p>");
    expect(md("")).toBe("");
  });
  it("도움말: 두 단계 제목, 원문의 줄바꿈은 이어 쓴다", () => {
    expect(doc("# 큰\n## 작은\n첫 줄\n둘째 줄")).toBe("<h3>큰</h3>\n<h4>작은</h4>\n<p>첫 줄\n둘째 줄</p>");
  });
});
