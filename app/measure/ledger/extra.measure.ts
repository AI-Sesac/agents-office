import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";
import { it } from "vitest";

/**
 * 검토가 잡은, 요구사항에 글자로는 없는 문제들이 진짜인지 본다. 측정이 끝난 뒤의 결과물 폴더를 그대로 채점한다.
 * 사용: MEASURE_DIRS=<폴더들이 든 곳> npx vitest run --config measure/vitest.config.ts measure/ledger/extra
 */
const ROOT = process.env.MEASURE_DIRS ?? path.join(process.env.TMPDIR ?? "/tmp", "office-measure");
const ALLOWED = new Set(["index.html", "style.css", "js", "요구사항.md"]);

it("검토가 잡은 문제의 추가 확인", async () => {
  const browser = await chromium.launch();
  const out: Record<string, Record<string, boolean>> = {};
  for (const name of fs.readdirSync(ROOT).filter((n) => n.startsWith("ledger-")).sort()) {
    const dir = path.join(ROOT, name);
    const res: Record<string, boolean> = {};
    const check = async (label: string, run: (p: import("@playwright/test").Page) => Promise<boolean>) => {
      const ctx = await browser.newContext({ locale: "ko-KR" });
      const p = await ctx.newPage();
      p.setDefaultTimeout(2500);
      try { await p.goto("file://" + path.join(dir, "index.html")); res[label] = await run(p); } catch { res[label] = false; }
      await ctx.close();
    };
    const add = async (p: import("@playwright/test").Page, category: string, amount: string) => {
      await p.fill("#date", "2026-11-03"); await p.fill("#category", category); await p.fill("#amount", amount); await p.click("#save");
    };
    const cats = (p: import("@playwright/test").Page) => p.locator("#by-category [data-category]").evaluateAll((els) => els.map((el) => `${el.querySelector(".c-name")?.textContent?.trim()}=${el.querySelector(".c-amount")?.textContent?.trim()}`));
    res["남은 파일이 없다(다섯 파일만)"] = fs.readdirSync(dir).every((f) => ALLOWED.has(f)) && fs.readdirSync(path.join(dir, "js")).sort().join() === "app.js,csv.js,store.js";
    await check("분류 이름 constructor", async (p) => { await add(p, "constructor", "1000"); return (await cats(p)).join() === "constructor=1,000원"; });
    await check("분류 이름 __proto__", async (p) => { await add(p, "__proto__", "2000"); return (await cats(p)).join() === "__proto__=2,000원"; });
    await check("분류 이름 toString과 예산", async (p) => {
      await add(p, "toString", "3000");
      await p.fill("#budget-category", "toString"); await p.fill("#budget-amount", "1000"); await p.click("#budget-save");
      await p.selectOption("#month", "2026-11");
      return (await cats(p)).join() === "toString=3,000원" && (await p.locator('#by-category [data-category="toString"]').evaluate((el) => el.classList.contains("over")));
    });
    await check("따옴표가 안 닫힌 줄 뒤의 정상 줄을 가져온다", async (p) => {
      await p.fill("#import-in", '2026-01-01,지출,식비,100,"닫히지 않은 메모\n2026-01-02,수입,급여,2000,정상');
      await p.click("#import");
      return (await p.locator("#entries [data-entry]").count()) === 1 && /1건 가져옴/.test((await p.locator("#import-result").textContent()) ?? "");
    });
    out[name] = res;
  }
  await browser.close();
  const labels = Object.keys(Object.values(out)[0] ?? {});
  console.log("| 결과물 | " + labels.join(" | ") + " |");
  console.log("| --- |" + labels.map(() => " --- |").join(""));
  for (const [name, res] of Object.entries(out)) console.log(`| ${name.replace("ledger-", "")} | ` + labels.map((l) => (res[l] ? "통과" : "**실패**")).join(" | ") + " |");
  fs.writeFileSync(path.resolve("measure/results-4-extra.json"), JSON.stringify(out, null, 1));
}, 600000);
