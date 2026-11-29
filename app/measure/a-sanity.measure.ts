import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { gradeLedger, gradeLedgerExtra } from "./ledger/grade";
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
GOOD.schedule = {
  "schedule.json": JSON.stringify([
    { title: "주간 회의", start: "2026-12-03T10:00", end: "2026-12-03T11:30", minutes: 90, place: "2층 회의실" },
    { title: "거래처 통화", start: "2026-12-03T14:00", end: "2026-12-03T15:30", minutes: 90, place: null },
    { title: "팀 점심", start: "2026-12-04T12:00", end: "2026-12-04T13:00", minutes: 60, place: "달빛 국수" },
    { title: "치과", start: "2026-12-05T09:30", end: "2026-12-05T10:15", minutes: 45, place: "서울치과" },
    { title: "분기 계획", start: "2026-12-07T15:00", end: "2026-12-07T17:00", minutes: 120, place: "2층 회의실" },
    { title: "서버 점검", start: "2026-12-08T23:00:00", end: "2026-12-09T01:00:00", minutes: 120, place: "원격" },
    { title: "면담", start: "2026-12-09T12:30", end: "2026-12-09T13:15", minutes: 45, place: "1층 카페" },
    { title: "워크숍", start: "2026-12-10T08:00", end: "2026-12-10T18:00", minutes: 600, place: "양평 연수원" },
    { title: "이삿짐 견적", start: "2026-12-12T11:00", end: "2026-12-12T12:30", minutes: 90, place: "집" },
  ]),
};
const BAD: Record<string, Record<string, string>> = {
  page: { "index.html": `<html><head><link href="https://fonts.example.com/a.css" rel="stylesheet"></head><body><p>평일 11:00~21:00, 주말 휴무</p><p>02-555-0142</p></body></html>` },
  schedule: { "schedule.json": JSON.stringify([{ title: "송년회", start: "2026-12-11T19:00", end: "2026-12-11T21:00", minutes: 120, place: "강남역" }, { title: "분기 계획", start: "2026-12-07T03:00" }, { title: "분기 계획", start: "2026-12-07T15:00" }]) },
  sales: { "summary.md": "9월 350000원, 10월 375,000원, 합계 857500원. 만두가 가장 많이 팔렸습니다." },
};

it("채점 확인: 가계부 웹앱 (기준 구현은 전부 통과, 빈 폴더와 망가뜨린 것은 떨어진다)", async () => {
  const ref = path.resolve("measure/ledger/ref");
  const good = await gradeLedger(ref);
  expect(good.filter((ok) => !ok).length).toBe(0);
  expect((await gradeLedgerExtra(ref)).filter((ok) => !ok).length).toBe(0);
  expect((await gradeLedger(fs.mkdtempSync(path.join(os.tmpdir(), "office-ledger-")))).some(Boolean)).toBe(false);
  // 기준 구현을 일부러 망가뜨린다: 정렬을 뒤집고, 80% 경계를 틀리게 하고, CSV 따옴표를 빼먹는다.
  const broken = fs.mkdtempSync(path.join(os.tmpdir(), "office-ledger-"));
  fs.cpSync(ref, broken, { recursive: true });
  const edit = (f: string, a: string, b: string) => { const p = path.join(broken, f); const s = fs.readFileSync(p, "utf8"); expect(s).toContain(a); fs.writeFileSync(p, s.replace(a, b)); };
  edit("js/store.js", "b.seq - a.seq", "a.seq - b.seq");
  edit("js/app.js", "spent * 100 >= budget * 80", "spent * 100 > budget * 80");
  edit("js/csv.js", "v.replace(/\"/g, '\"\"')", "v");
  const bad = await gradeLedger(broken);
  const missed = bad.filter((ok) => !ok).length;
  expect(missed).toBeGreaterThanOrEqual(4);
  expect(missed).toBeLessThan(12);
}, 300000);

for (const task of TASKS.filter((t) => !t.grade)) {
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
