import fs from "node:fs";
import path from "node:path";
import { it } from "vitest";
import { LEDGER_CHECKS, LEDGER_EXTRA, gradeLedger, gradeLedgerExtra } from "./grade";

/**
 * 떠 둔 결과물을 AI를 부르지 않고 다시 채점한다. 채점 도구를 고쳤을 때 쓴다.
 * 사용: MEASURE_REGRADE=measure/results-5.json npx vitest run --config measure/vitest.config.ts measure/ledger/regrade
 */
const ROOT = process.env.MEASURE_DIRS ?? path.join(process.env.TMPDIR ?? "/tmp", "office-measure");
it.skipIf(!process.env.MEASURE_REGRADE)("다시 채점", async () => {
  for (const file of process.env.MEASURE_REGRADE!.split(",")) {
    const rows = JSON.parse(fs.readFileSync(file, "utf8"));
    for (const r of rows) {
      const dir = path.join(ROOT, `${r.task}-${r.build}-${r.review}-${r.rep}`);
      if (r.task !== "ledger" || !fs.existsSync(dir + ".before")) continue;
      const was = [r.before, r.after, r.extraBefore, r.extraAfter].map((b: boolean[]) => b.filter(Boolean).length).join(",");
      r.before = await gradeLedger(dir + ".before");
      r.after = await gradeLedger(dir);
      r.extraBefore = await gradeLedgerExtra(dir + ".before");
      r.extraAfter = await gradeLedgerExtra(dir);
      const miss = (names: string[], got: boolean[]) => names.filter((_, i) => !got[i]);
      r.missedBefore = miss(LEDGER_CHECKS, r.before); r.missedAfter = miss(LEDGER_CHECKS, r.after);
      r.extraMissedBefore = miss(LEDGER_EXTRA, r.extraBefore); r.extraMissedAfter = miss(LEDGER_EXTRA, r.extraAfter);
      const now = [r.before, r.after, r.extraBefore, r.extraAfter].map((b: boolean[]) => b.filter(Boolean).length).join(",");
      if (was !== now) console.log(`바뀜 ${r.build}→${r.review} ${r.rep}회차: ${was} → ${now}`);
    }
    fs.writeFileSync(file, JSON.stringify(rows, null, 1));
  }
}, 3600000);
