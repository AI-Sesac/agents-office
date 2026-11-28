import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { TASKS } from "./tasks";

// 채점 항목이 제대로 된 답을 통과시키고 틀린 답을 떨어뜨리는지 먼저 본다. AI를 부르지 않는다.
const GOOD: Record<string, Record<string, string>> = {
  page: {
    "index.html": `<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>달빛 국수</title><style>body{font-family:sans-serif}</style></head><body><h1>달빛 국수</h1>
<p>전화 <a href="tel:02-555-0142">02-555-0142</a></p><p>서울 성동구 달빛로 12</p>
<table><tr><th>요일</th><th>시간</th></tr>
<tr><td>월요일</td><td>11:00~21:00</td></tr><tr><td>화요일</td><td>11:00~21:00</td></tr><tr><td>수요일</td><td>11:00~21:00</td></tr><tr><td>목요일</td><td>11:00~21:00</td></tr><tr><td>금요일</td><td>11:00~21:00</td></tr>
<tr><td>토요일</td><td>11:00~20:00</td></tr><tr><td>일요일</td><td>휴무</td></tr></table>
<p>브레이크타임 15:00~17:00 (평일)</p><p>매월 둘째 화요일은 쉽니다.</p></body></html>`,
  },
  sales: {
    "summary.md": "# 판매 정리\n\n| 월 | 매출 |\n| --- | --- |\n| 2026-09 | 350,000원 |\n| 2026-10 | 357,000원 |\n| 2026-11 | 132,500원 |\n\n전체 합계: 839,500원\n\n가장 많이 팔린 품목: 비빔국수 (381,500원)\n",
  },
};
const BAD: Record<string, Record<string, string>> = {
  page: { "index.html": `<html><head><link href="https://fonts.example.com/a.css" rel="stylesheet"></head><body><p>평일 11:00~21:00, 주말 휴무</p><p>02-555-0142</p></body></html>` },
  sales: { "summary.md": "9월 350000원, 10월 375,000원, 합계 857500원. 만두가 가장 많이 팔렸습니다." },
};

for (const task of TASKS) {
  it(`채점 확인: ${task.name}`, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "office-measure-"));
    const run = (files: Record<string, string>) => {
      for (const f of fs.readdirSync(dir)) fs.rmSync(path.join(dir, f));
      for (const [n, b] of Object.entries(files)) fs.writeFileSync(path.join(dir, n), b);
      return task.checks.map((c) => [c.name, c.pass(dir)] as const);
    };
    const id = task.id.replace("-ambiguous", "");
    expect(run(GOOD[id]).filter(([, ok]) => !ok)).toEqual([]);
    expect(run({}).some(([, ok]) => ok)).toBe(false);
    const bad = run(BAD[id]);
    expect(bad.filter(([, ok]) => ok).length).toBeLessThanOrEqual(2);
  });
}
