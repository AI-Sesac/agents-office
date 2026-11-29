import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type Page } from "@playwright/test";

/**
 * 가계부 과제의 인수 시험. 만든 것을 실제 브라우저(file://)로 열고 눌러 본다.
 * 항목마다 새 브라우저 창에서 시작한다(보관한 자료가 섞이지 않게).
 * 이 파일은 만드는 AI에게 보이지 않는다. 요구사항.md만 준다.
 */
type E = { date?: string; type?: "income" | "expense"; category?: string; amount?: string; memo?: string };
const text = (p: Page, sel: string) => p.locator(sel).first().textContent().then((s) => (s ?? "").trim());
const count = (p: Page, sel: string) => p.locator(sel).count();
const all = (p: Page, sel: string) => p.locator(sel).allTextContents().then((l) => l.map((s) => s.trim()));

async function add(p: Page, e: E) {
  if (e.date !== undefined) await p.fill("#date", e.date);
  if (e.type) await p.selectOption("#type", e.type);
  await p.fill("#category", e.category ?? "");
  await p.fill("#amount", e.amount ?? "");
  await p.fill("#memo", e.memo ?? "");
  await p.click("#save");
}
const rows = (p: Page) =>
  p.locator("#entries [data-entry]").evaluateAll((els) =>
    els.map((el) => ["e-date", "e-type", "e-category", "e-amount", "e-memo"].map((c) => (el.querySelector("." + c)?.textContent ?? "").trim()).join("|")),
  );
const eq = (a: unknown, b: unknown) => {
  if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`기대 ${JSON.stringify(b)} / 실제 ${JSON.stringify(a)}`);
};
const yes = (v: unknown, what = "") => {
  if (!v) throw new Error(`아님: ${what}`);
};
const SEED: E[] = [
  { date: "2026-10-28", type: "expense", category: "식비", amount: "12000", memo: "점심" },
  { date: "2026-11-03", type: "income", category: "월급", amount: "2,500,000", memo: "" },
  { date: "2026-11-03", type: "expense", category: "교통", amount: "1450", memo: "버스" },
  { date: "2026-11-15", type: "expense", category: "식비", amount: "30000", memo: "Dinner with A" },
];
const seed = async (p: Page) => { for (const e of SEED) await add(p, e); };
const hasClass = (p: Page, sel: string, cls: string) => p.locator(sel).first().evaluate((el, c) => el.classList.contains(c), cls);
// 분류 줄은 이름 글자로 찾는다. 요구사항은 data-category 속성이 있을 것만 정했고 그 값은 정하지 않았다.
const catRow = <T>(p: Page, name: string, read: string) =>
  p.locator("#by-category [data-category]").evaluateAll(
    (els, [n, r]) => {
      const el = els.find((e) => (e.querySelector(".c-name")?.textContent ?? "").trim() === n);
      if (!el) throw new Error("분류 줄이 없다: " + n);
      return r === "class" ? ["warn", "over"].filter((c) => el.classList.contains(c)).join("+") : (el.querySelector(".c-amount")?.textContent ?? "").trim();
    },
    [name, read],
  ) as Promise<T>;
const rowClass = (p: Page, name: string) => catRow<string>(p, name, "class");

const CHECKS: [string, (p: Page, dir: string) => Promise<void>][] = [
  ["파일 다섯 개, 모듈 스크립트와 외부 주소 없음", async (_p, dir) => {
    for (const f of ["index.html", "style.css", "js/store.js", "js/csv.js", "js/app.js"]) yes(fs.existsSync(path.join(dir, f)), f);
    const html = fs.readFileSync(path.join(dir, "index.html"), "utf8");
    const css = fs.readFileSync(path.join(dir, "style.css"), "utf8");
    yes(!/type=["']?module/i.test(html), "module");
    yes(!/(src|href)=["']?(https?:)?\/\//i.test(html) && !/@import|url\(\s*["']?(https?:)?\/\//i.test(html + css), "외부 주소");
    yes(/<html[^>]*lang=["']?ko/i.test(html) && /name=["']?viewport/i.test(html), "lang, viewport");
    const order = ["store.js", "csv.js", "app.js"].map((f) => html.indexOf(f));
    yes(order.every((i) => i >= 0) && order[0] < order[1] && order[1] < order[2], "스크립트 순서");
  }],
  ["지출을 넣으면 목록에 보인다", async (p) => {
    await add(p, { date: "2026-11-03", type: "expense", category: "식비", amount: "12000", memo: "점심" });
    eq(await rows(p), ["2026-11-03|지출|식비|-12,000원|점심"]);
  }],
  ["수입의 금액 표기", async (p) => {
    await add(p, { date: "2026-11-03", type: "income", category: "월급", amount: "2500000", memo: "" });
    eq(await rows(p), ["2026-11-03|수입|월급|2,500,000원|"]);
  }],
  ["구분의 처음 값은 지출", async (p) => {
    eq(await p.inputValue("#type"), "expense");
  }],
  ["쉼표와 공백이 섞인 금액을 받는다", async (p) => {
    await add(p, { date: "2026-11-03", category: "간식", amount: " 1,200 ", memo: "" });
    eq(await rows(p), ["2026-11-03|지출|간식|-1,200원|"]);
  }],
  ["날짜가 비면 넣지 않고 까닭을 보인다", async (p) => {
    await add(p, { date: "", category: "식비", amount: "1000" });
    eq(await count(p, "#entries [data-entry]"), 0);
    yes((await text(p, "#error")).length > 0, "#error");
  }],
  ["분류가 공백뿐이면 넣지 않는다", async (p) => {
    await add(p, { date: "2026-11-03", category: "   ", amount: "1000" });
    eq(await count(p, "#entries [data-entry]"), 0);
    yes((await text(p, "#error")).length > 0, "#error");
  }],
  ["금액이 1 이상의 정수가 아니면 넣지 않는다", async (p) => {
    for (const amount of ["0", "-5", "1.5", "abc", ""]) {
      await add(p, { date: "2026-11-03", category: "식비", amount });
      eq([amount, await count(p, "#entries [data-entry]")], [amount, 0]);
      yes((await text(p, "#error")).length > 0, `#error (${amount})`);
    }
  }],
  ["메모는 30자까지 받고 31자는 받지 않는다", async (p) => {
    await add(p, { date: "2026-11-03", category: "식비", amount: "1000", memo: "가".repeat(31) });
    eq(await count(p, "#entries [data-entry]"), 0);
    await add(p, { date: "2026-11-03", category: "식비", amount: "1000", memo: "가".repeat(30) });
    eq(await count(p, "#entries [data-entry]"), 1);
  }],
  ["넣은 뒤 오류는 지우고, 분류·금액·메모만 비운다", async (p) => {
    await add(p, { date: "2026-11-03", type: "income", category: "", amount: "1000" });
    await add(p, { date: "2026-11-03", type: "income", category: "용돈", amount: "1000", memo: "메모" });
    eq(await text(p, "#error"), "");
    eq([await p.inputValue("#category"), await p.inputValue("#amount"), await p.inputValue("#memo")], ["", "", ""]);
    eq([await p.inputValue("#date"), await p.inputValue("#type")], ["2026-11-03", "income"]);
  }],
  ["입력칸에서 Enter를 누르면 넣는다", async (p) => {
    await p.fill("#date", "2026-11-03");
    await p.fill("#category", "식비");
    await p.fill("#amount", "5000");
    await p.press("#amount", "Enter");
    eq(await rows(p), ["2026-11-03|지출|식비|-5,000원|"]);
  }],
  ["순서: 늦은 날짜가 위, 같은 날짜는 나중에 넣은 것이 위", async (p) => {
    await seed(p);
    eq(await all(p, "#entries .e-memo"), ["Dinner with A", "버스", "", "점심"]);
  }],
  ["태그 같은 글자를 글자 그대로 보인다", async (p) => {
    await add(p, { date: "2026-11-03", category: "<i>분류</i>", amount: "1000", memo: "<b>굵게</b>" });
    eq([await text(p, "#entries .e-memo"), await text(p, "#entries .e-category")], ["<b>굵게</b>", "<i>분류</i>"]);
    eq(await count(p, "#entries [data-entry] b, #entries [data-entry] i"), 0);
  }],
  ["보이는 항목이 없을 때만 빈 표시가 보인다", async (p) => {
    yes(await p.locator("#empty").isVisible(), "처음에 보임");
    await add(p, { date: "2026-11-03", category: "식비", amount: "1000", memo: "점심" });
    yes(await p.locator("#empty").isHidden(), "하나 있으면 숨김");
    yes((await p.locator("#empty").getAttribute("hidden")) !== null, "hidden 속성");
    await p.fill("#search", "없는말");
    yes(await p.locator("#empty").isVisible(), "걸러서 0개면 보임");
  }],
  ["고치기: 폼에 채워지고, 제출하면 그 항목이 바뀐다", async (p) => {
    await seed(p);
    await p.locator("#entries [data-entry]").nth(1).locator(".e-edit").click();
    eq([await p.inputValue("#date"), await p.inputValue("#type"), await p.inputValue("#category"), (await p.inputValue("#amount")).replace(/,/g, ""), await p.inputValue("#memo")], ["2026-11-03", "expense", "교통", "1450", "버스"]);
    eq(await text(p, "#save"), "고치기");
    await p.fill("#amount", "1500");
    await p.fill("#memo", "지하철");
    await p.click("#save");
    eq(await rows(p), ["2026-11-15|지출|식비|-30,000원|Dinner with A", "2026-11-03|지출|교통|-1,500원|지하철", "2026-11-03|수입|월급|2,500,000원|", "2026-10-28|지출|식비|-12,000원|점심"]);
    eq(await text(p, "#save"), "넣기");
  }],
  ["고치다가 Esc를 누르면 취소된다", async (p) => {
    await seed(p);
    await p.locator("#entries [data-entry]").nth(1).locator(".e-edit").click();
    await p.fill("#memo", "바꾸려던 것");
    await p.press("#memo", "Escape");
    eq(await text(p, "#save"), "넣기");
    eq([await p.inputValue("#category"), await p.inputValue("#amount"), await p.inputValue("#memo")], ["", "", ""]);
    eq((await rows(p))[1], "2026-11-03|지출|교통|-1,450원|버스");
    // 취소한 뒤에 넣으면 새 항목이 생긴다.
    await add(p, { date: "2026-11-20", type: "expense", category: "책", amount: "9000", memo: "" });
    eq(await count(p, "#entries [data-entry]"), 5);
  }],
  ["지우기와 되돌리기: 원래 자리로 돌아온다", async (p) => {
    await seed(p);
    yes(await p.locator("#undo").isDisabled(), "처음에는 못 누름");
    const before = await rows(p);
    await p.locator("#entries [data-entry]").nth(2).locator(".e-delete").click();
    eq(await count(p, "#entries [data-entry]"), 3);
    yes(await p.locator("#undo").isEnabled(), "지우면 누를 수 있음");
    await p.click("#undo");
    eq(await rows(p), before);
    yes(await p.locator("#undo").isDisabled(), "되돌리면 다시 못 누름");
  }],
  ["달 고르기: 전체와 자료에 있는 달, 최근 달이 위", async (p) => {
    eq(await p.locator("#month option").evaluateAll((o) => o.map((x) => [(x as HTMLOptionElement).value, (x.textContent ?? "").trim()])), [["all", "전체"]]);
    await seed(p);
    eq(await p.locator("#month option").evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value)), ["all", "2026-11", "2026-10"]);
    eq(await p.inputValue("#month"), "all");
  }],
  ["달을 고르면 그 달만 보이고 합계도 그 달만 더한다", async (p) => {
    await seed(p);
    await p.selectOption("#month", "2026-10");
    eq(await rows(p), ["2026-10-28|지출|식비|-12,000원|점심"]);
    eq([await text(p, "#sum-income"), await text(p, "#sum-expense"), await text(p, "#balance")], ["0원", "12,000원", "-12,000원"]);
  }],
  ["고른 달의 항목이 다 사라지면 전체로 돌아간다", async (p) => {
    await seed(p);
    await p.selectOption("#month", "2026-10");
    await p.locator("#entries [data-entry] .e-delete").first().click();
    eq(await p.inputValue("#month"), "all");
    eq(await count(p, "#entries [data-entry]"), 3);
    eq(await p.locator("#month option").evaluateAll((o) => o.map((x) => (x as HTMLOptionElement).value)), ["all", "2026-11"]);
  }],
  ["찾기: 분류와 메모에서, 대소문자를 가리지 않고", async (p) => {
    await seed(p);
    await p.fill("#search", "dinner");
    eq(await all(p, "#entries .e-memo"), ["Dinner with A"]);
    await p.fill("#search", "식비");
    eq(await all(p, "#entries .e-memo"), ["Dinner with A", "점심"]);
    await p.fill("#search", "");
    eq(await count(p, "#entries [data-entry]"), 4);
  }],
  ["달과 찾기가 함께 적용된다", async (p) => {
    await seed(p);
    await p.selectOption("#month", "2026-11");
    await p.fill("#search", "식비");
    eq(await all(p, "#entries .e-memo"), ["Dinner with A"]);
    eq(await text(p, "#sum-expense"), "30,000원");
  }],
  ["합계의 표기와 음수 잔액 표시", async (p) => {
    await seed(p);
    eq([await text(p, "#sum-income"), await text(p, "#sum-expense"), await text(p, "#balance")], ["2,500,000원", "43,450원", "2,456,550원"]);
    yes(!(await hasClass(p, "#balance", "negative")), "양수일 때 negative 없음");
    await p.selectOption("#month", "2026-10");
    yes(await hasClass(p, "#balance", "negative"), "음수일 때 negative");
  }],
  ["분류별 지출: 큰 금액이 위, 같으면 가나다순, 수입은 뺀다", async (p) => {
    await seed(p);
    await add(p, { date: "2026-11-16", type: "expense", category: "책", amount: "1450", memo: "" });
    await add(p, { date: "2026-11-16", type: "expense", category: "가스", amount: "1450", memo: "" });
    eq(await p.locator("#by-category [data-category]").evaluateAll((els) => els.map((el) => `${el.querySelector(".c-name")?.textContent?.trim()}=${el.querySelector(".c-amount")?.textContent?.trim()}`)), ["식비=42,000원", "가스=1,450원", "교통=1,450원", "책=1,450원"]);
  }],
  ["분류별 지출도 고른 달만 더한다", async (p) => {
    await seed(p);
    await p.selectOption("#month", "2026-11");
    eq(await p.locator("#by-category [data-category]").evaluateAll((els) => els.map((el) => `${el.querySelector(".c-name")?.textContent?.trim()}=${el.querySelector(".c-amount")?.textContent?.trim()}`)), ["식비=30,000원", "교통=1,450원"]);
  }],
  ["예산: 80% 이상이면 warn, 넘으면 over, 딱 100%는 warn", async (p) => {
    await seed(p);
    await p.fill("#budget-category", "식비");
    await p.fill("#budget-amount", "37,500");
    await p.click("#budget-save");
    await p.selectOption("#month", "2026-11");
    eq(await rowClass(p, "식비"), "warn"); // 30,000 / 37,500 = 정확히 80%
    eq(await rowClass(p, "교통"), "");
    await add(p, { date: "2026-11-20", type: "expense", category: "식비", amount: "7500", memo: "" });
    eq(await rowClass(p, "식비"), "warn"); // 딱 100%
    await add(p, { date: "2026-11-21", type: "expense", category: "식비", amount: "1", memo: "" });
    eq(await rowClass(p, "식비"), "over");
  }],
  ["예산: 80%에 못 미치면 표시 없고, 전체에서는 따지지 않는다", async (p) => {
    await seed(p);
    await p.fill("#budget-category", "식비");
    await p.fill("#budget-amount", "37501");
    await p.click("#budget-save");
    await p.selectOption("#month", "2026-11");
    eq(await rowClass(p, "식비"), ""); // 79.99…%
    await p.fill("#budget-amount", "20000");
    await p.fill("#budget-category", "식비");
    await p.click("#budget-save"); // 같은 분류에 다시 정하면 바뀐다
    eq(await rowClass(p, "식비"), "over");
    await p.selectOption("#month", "all");
    eq(await rowClass(p, "식비"), "");
  }],
  ["예산은 찾기와 상관없이 그 달 그 분류의 지출 전체로 따진다", async (p) => {
    await seed(p);
    await add(p, { date: "2026-11-18", type: "expense", category: "식비", amount: "5000", memo: "간식" });
    await p.fill("#budget-category", "식비");
    await p.fill("#budget-amount", "30000");
    await p.click("#budget-save");
    await p.selectOption("#month", "2026-11");
    await p.fill("#search", "간식");
    eq(await catRow<string>(p, "식비", "amount"), "5,000원");
    eq(await rowClass(p, "식비"), "over"); // 보이는 것은 5,000이지만 그 달 식비는 35,000
  }],
  ["다시 열어도 항목과 순서, 예산이 남는다", async (p) => {
    await seed(p);
    await p.fill("#budget-category", "식비");
    await p.fill("#budget-amount", "20000");
    await p.click("#budget-save");
    const before = await rows(p);
    yes((await p.evaluate(() => localStorage.getItem("ledger-v1")))?.length, "ledger-v1");
    await p.reload();
    eq(await rows(p), before);
    await p.selectOption("#month", "2026-11");
    eq(await rowClass(p, "식비"), "over");
  }],
  ["내보내기: 머리글, 목록 순서, 쉼표와 따옴표 처리", async (p) => {
    await seed(p);
    await add(p, { date: "2026-11-30", type: "expense", category: "선물", amount: "15000", memo: '꽃, "장미" 한 다발' });
    await p.selectOption("#month", "2026-10"); // 걸러도 전부 내보낸다
    await p.click("#export");
    eq((await p.inputValue("#export-out")).trim().split(/\r?\n/), [
      "날짜,구분,분류,금액,메모",
      '2026-11-30,지출,선물,15000,"꽃, ""장미"" 한 다발"',
      "2026-11-15,지출,식비,30000,Dinner with A",
      "2026-11-03,지출,교통,1450,버스",
      "2026-11-03,수입,월급,2500000,",
      "2026-10-28,지출,식비,12000,점심",
    ]);
  }],
  ["가져오기: 머리글과 빈 줄을 건너뛰고 따옴표 값을 읽는다", async (p) => {
    await p.fill("#import-in", '날짜,구분,분류,금액,메모\n2026-11-30,지출,선물,15000,"꽃, ""장미"" 한 다발"\n\n2026-11-03,수입,월급,2500000,\n');
    await p.click("#import");
    eq(await text(p, "#import-result"), "2건 가져옴, 0건 건너뜀");
    eq(await rows(p), ['2026-11-30|지출|선물|-15,000원|꽃, "장미" 한 다발', "2026-11-03|수입|월급|2,500,000원|"]);
  }],
  ["가져오기: 머리글이 없어도 읽고, 잘못된 줄은 건너뛴다", async (p) => {
    await p.fill("#import-in", ["2026-11-01,지출,식비,8000,아침", "2026-11-02,이체,식비,8000,구분이 틀림", "2026-11-03,지출,식비,0,금액이 0", "2026-11-04,지출,식비,8000", "11월 5일,지출,식비,8000,날짜가 틀림", "2026-11-06,수입,용돈,\"10,000\",쉼표 금액"].join("\n"));
    await p.click("#import");
    eq(await text(p, "#import-result"), "2건 가져옴, 4건 건너뜀");
    eq(await all(p, "#entries .e-memo"), ["쉼표 금액", "아침"]);
  }],
  ["가져오기: 이미 있는 것과, 파일 안에서 겹치는 것은 한 번만", async (p) => {
    await add(p, { date: "2026-11-01", type: "expense", category: "식비", amount: "8000", memo: "아침" });
    await p.fill("#import-in", "2026-11-01,지출,식비,8000,아침\n2026-11-02,지출,식비,9000,점심\n2026-11-02,지출,식비,9000,점심\n2026-11-02,지출,식비,9000,저녁");
    await p.click("#import");
    eq(await text(p, "#import-result"), "2건 가져옴, 2건 건너뜀");
    eq(await count(p, "#entries [data-entry]"), 3);
  }],
  ["내보낸 것을 빈 가계부에 가져오면 같은 목록이 된다", async (p) => {
    await seed(p);
    await add(p, { date: "2026-11-30", type: "expense", category: "선물", amount: "15000", memo: '꽃, "장미"' });
    const before = await rows(p);
    await p.click("#export");
    const csv = await p.inputValue("#export-out");
    await p.evaluate(() => localStorage.clear());
    await p.reload();
    eq(await count(p, "#entries [data-entry]"), 0);
    await p.fill("#import-in", csv);
    await p.click("#import");
    eq(await text(p, "#import-result"), "5건 가져옴, 0건 건너뜀");
    // 같은 날짜 안의 순서는 넣은 차례에 따라 달라질 수 있으므로 정렬해서 본다.
    eq((await rows(p)).slice().sort(), before.slice().sort());
  }],
];

/**
 * 요구사항에 글자로 적히지는 않았지만 제대로 만든 앱이라면 되어야 하는 것들. 측정을 돌리기 전에 정해 둔다.
 * 34항목과 따로 센다. 앞의 넷은 4차 측정에서 검토가 짚은 것이고, 뒤의 넷은 그와 무관하게 넣었다.
 */
const one = async (p: Page, category: string, amount: string) => add(p, { date: "2026-11-03", type: "expense", category, amount, memo: "" });
const byCat = (p: Page) => p.locator("#by-category [data-category]").evaluateAll((els) => els.map((el) => `${el.querySelector(".c-name")?.textContent?.trim()}=${el.querySelector(".c-amount")?.textContent?.trim()}`));
const EXTRA: [string, (p: Page, dir: string) => Promise<void>][] = [
  ["분류 이름이 constructor여도 합계가 맞다", async (p) => { await one(p, "constructor", "1000"); await one(p, "constructor", "500"); eq(await byCat(p), ["constructor=1,500원"]); }],
  ["분류 이름이 __proto__여도 합계에 나온다", async (p) => { await one(p, "__proto__", "2000"); eq(await byCat(p), ["__proto__=2,000원"]); }],
  ["분류 이름이 toString이어도 예산이 먹는다", async (p) => {
    await one(p, "toString", "3000");
    await p.fill("#budget-category", "toString"); await p.fill("#budget-amount", "1000"); await p.click("#budget-save");
    await p.selectOption("#month", "2026-11");
    eq(await byCat(p), ["toString=3,000원"]);
    eq(await rowClass(p, "toString"), "over");
  }],
  ["따옴표가 안 닫힌 줄 뒤의 정상 줄을 가져온다", async (p) => {
    await p.fill("#import-in", '2026-01-01,지출,식비,100,"닫히지 않은 메모\n2026-01-02,수입,급여,2000,정상');
    await p.click("#import");
    eq(await all(p, "#entries .e-memo"), ["정상"]);
  }],
  ["예산을 정하지 않은 분류 hasOwnProperty에는 표시가 없다", async (p) => {
    await one(p, "hasOwnProperty", "3000");
    await p.selectOption("#month", "2026-11");
    eq(await byCat(p), ["hasOwnProperty=3,000원"]);
    eq(await rowClass(p, "hasOwnProperty"), "");
  }],
  ["줄 끝이 CRLF인 CSV를 가져온다", async (p) => {
    await p.evaluate(() => { (document.querySelector("#import-in") as HTMLTextAreaElement).value = "날짜,구분,분류,금액,메모\r\n2026-11-01,지출,식비,8000,아침\r\n2026-11-02,수입,용돈,5000,\r\n"; });
    await p.click("#import");
    eq(await rows(p), ["2026-11-02|수입|용돈|5,000원|", "2026-11-01|지출|식비|-8,000원|아침"]);
  }],
  ["1조 원이 넘는 금액의 표기와 합", async (p) => {
    await add(p, { date: "2026-11-03", type: "income", category: "큰돈", amount: "1,234,567,890,123", memo: "" });
    await add(p, { date: "2026-11-03", type: "income", category: "큰돈", amount: "1", memo: "" });
    eq(await text(p, "#sum-income"), "1,234,567,890,124원");
  }],
  ["폴더에 다섯 파일만 있다(시험용 파일을 남기지 않았다)", async (_p, dir) => {
    eq(fs.readdirSync(dir).filter((f) => f !== "요구사항.md").sort(), ["index.html", "js", "style.css"]);
    eq(fs.readdirSync(path.join(dir, "js")).sort(), ["app.js", "csv.js", "store.js"]);
  }],
];

export const LEDGER_CHECKS = CHECKS.map(([name]) => name);
export const LEDGER_EXTRA = EXTRA.map(([name]) => name);
export const gradeLedgerExtra = (dir: string) => grade(dir, EXTRA);

export const gradeLedger = (dir: string) => grade(dir, CHECKS);

async function grade(dir: string, checks: typeof CHECKS): Promise<boolean[]> {
  const index = path.join(dir, "index.html");
  if (!fs.existsSync(index)) return checks.map(() => false);
  let browser: Browser | null = null;
  const out: boolean[] = [];
  try {
    browser = await chromium.launch();
    for (const [name, run] of checks) {
      const context = await browser.newContext({ locale: "ko-KR" });
      const page = await context.newPage();
      page.setDefaultTimeout(2500);
      page.on("dialog", (d) => d.dismiss().catch(() => {}));
      try {
        await page.goto("file://" + index);
        await run(page, dir);
        out.push(true);
      } catch (e) {
        if (process.env.MEASURE_VERBOSE) console.log(`  ✘ ${name}: ${String(e).split("\n")[0].slice(0, 200)}`);
        out.push(false);
      } finally {
        await context.close();
      }
    }
  } finally {
    await browser?.close();
  }
  return out;
}
