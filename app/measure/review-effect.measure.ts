import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";
import { ADAPTERS } from "../src/ai/adapter";
import { AI_NAME, type Ai, type Level, type Role } from "../src/roles";
import { INSTRUCTIONS, MAX_FIXES, PROMPTS, parseVerdict, visible } from "../src/team";
import { TASKS, type Task } from "./tasks";

/**
 * 교차 검토의 효과 측정.
 * 앱과 같은 지시문, 같은 옵션, 같은 순서(만들기 → 검토 → 고치기 → 검토)로 실제 AI를 돌리고,
 * 검토 전과 후의 결과물을 기계로 채점한다. 팀장은 빼고 정해 둔 지시를 쓴다(편차와 사용량을 줄이려는 것이다).
 * 구성: 같은 AI가 검토 / 다른 AI가 검토. 추론 수준은 앱의 추천값(만들기 중간, 검토 높음).
 */
const REPS = Number(process.env.MEASURE_REPS ?? 2);
const ONLY = process.env.MEASURE_ONLY?.split(",");
// 만들기를 낮추면 틀리는 일이 늘어 검토가 할 일이 생긴다: MEASURE_BUILD_LEVEL=fast
const LEVELS: Record<"build" | "review", Level> = { build: (process.env.MEASURE_BUILD_LEVEL as Level) ?? "medium", review: "high" };
// 구성: "만들기:검토"를 쉼표로. 예) MEASURE_CONFIGS=claude:gemini
const CONFIGS: { build: Ai; review: Ai }[] = (process.env.MEASURE_CONFIGS ?? "claude:claude,claude:codex,codex:codex,codex:claude")
  .split(",")
  .map((c) => c.split(":") as [Ai, Ai])
  .map(([build, review]) => ({ build, review }));
// 한 회차 안에서 구성들을 함께 돌린다. 폴더가 서로 달라 섞이지 않는다.
const PARALLEL = process.env.MEASURE_SERIAL ? 1 : CONFIGS.length;
// 일하는 폴더는 저장소 밖에 둔다. 폴더를 거슬러 올라가 채점 시험이나 기준 구현을 보는 일이 없게.
const ROOT = path.join(process.env.TMPDIR ?? "/tmp", "office-measure");
const OUT = path.resolve(process.env.MEASURE_OUT ?? "measure/results.json");

type Turn = { ok: boolean; text: string; session: string | null; seconds: number; claudeUse: number | null };

function runAi(ai: Ai, role: Role, cwd: string, prompt: string, resume: string | null): Promise<Turn> {
  const adapter = ADAPTERS[ai];
  const args = adapter.args({ resume, hooks: false, write: role === "build", level: LEVELS[role as "build" | "review"] });
  const env = Object.fromEntries(["HOME", "USER", "LANG", "TMPDIR", "SHELL", "LOGNAME", "PATH", "CLAUDE_CONFIG_DIR"].flatMap((k) => (process.env[k] ? [[k, process.env[k]!]] : [])));
  const started = Date.now();
  return new Promise((resolve) => {
    const child = spawn(adapter.cmd, args, { cwd, env, stdio: ["pipe", "pipe", "ignore"] });
    const blocks: string[] = [];
    let session: string | null = null, ok = false, failed = false, rest = "", claudeUse: number | null = null;
    const timer = setTimeout(() => child.kill("SIGTERM"), 20 * 60 * 1000);
    child.stdout.on("data", (chunk) => {
      const lines = (rest + chunk).split("\n");
      rest = lines.pop() ?? "";
      for (const line of lines) {
        // 클로드는 5시간 한도를 얼마나 썼는지 알려 준다. 넘치기 전에 멈추려고 본다.
        const use = /"five_hour":\{"utilization":([\d.]+)/.exec(line);
        if (use) claudeUse = Number(use[1]);
        for (const e of adapter.parse(line)) {
          if (e.kind === "session") session = e.id;
          else if (e.kind === "message") blocks.push(e.text);
          else if (e.kind === "fail") failed = true;
          else if (e.kind === "done") ok = e.ok;
        }
      }
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ ok: ok && !failed && code === 0, text: blocks.join("\n\n"), session, seconds: Math.round((Date.now() - started) / 1000), claudeUse });
    });
    child.stdin.end(prompt);
  });
}

const score = async (task: Task, dir: string) => (task.grade ? task.grade(dir) : task.checks.map((c) => { try { return c.pass(dir); } catch { return false; } }));
const first = (role: Role, text: string) => `${INSTRUCTIONS(role)}\n\n---\n\n${text}`;

type Row = {
  task: string; build: Ai; review: Ai; rep: number; ok: boolean;
  before: boolean[]; after: boolean[]; verdicts: string[]; findings: string[]; fixed: boolean; seconds: number; turns: number;
  /** 요구사항에 적히지 않은 것까지 본 채점(있는 일만). */
  extraBefore?: boolean[]; extraAfter?: boolean[];
  missedBefore?: string[]; missedAfter?: string[]; extraMissedBefore?: string[]; extraMissedAfter?: string[];
};

it("교차 검토의 효과", async () => {
  const rows: Row[] = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT, "utf8")) : [];
  const done = (t: string, b: Ai, r: Ai, n: number) => rows.some((x) => x.task === t && x.build === b && x.review === r && x.rep === n);
  let claudeUse = 0;
  const n = (b?: boolean[]) => (b ? `${b.filter(Boolean).length}/${b.length}` : "-");

  async function one(task: Task, cfg: { build: Ai; review: Ai }, rep: number) {
    const dir = path.join(ROOT, `${task.id}-${cfg.build}-${cfg.review}-${rep}`);
    for (const d of [dir, dir + ".before"]) fs.rmSync(d, { recursive: true, force: true });
    fs.mkdirSync(dir, { recursive: true });
    for (const [name, body] of Object.entries(task.files)) fs.writeFileSync(path.join(dir, name), body);
    const row: Row = { task: task.id, ...cfg, rep, ok: true, before: [], after: [], verdicts: [], findings: [], fixed: false, seconds: 0, turns: 0 };
    const note = (t: Turn) => { row.seconds += t.seconds; row.turns++; if (t.claudeUse !== null) claudeUse = Math.max(claudeUse, t.claudeUse); if (!t.ok) row.ok = false; return t; };

    let build = note(await runAi(cfg.build, "build", dir, first("build", PROMPTS.task(task.task)), null));
    // 검토 전의 결과물을 떠 둔다. 검토가 무엇을 바꿨는지 나중에 다시 볼 수 있게.
    fs.cpSync(dir, dir + ".before", { recursive: true });
    row.before = await score(task, dir);
    if (task.extra) row.extraBefore = await task.extra(dir);
    let reviewSession: string | null = null;
    for (let fixes = 0; row.ok; fixes++) {
      const prompt = PROMPTS.review(task.request, task.task, visible(build.text));
      const review = note(await runAi(cfg.review, "review", dir, reviewSession ? prompt : first("review", prompt), reviewSession));
      if (!review.ok) break;
      reviewSession = review.session;
      const verdict = parseVerdict(review.text);
      row.verdicts.push(verdict);
      row.findings.push(visible(review.text).slice(0, 1500));
      if (verdict === "pass" || fixes >= MAX_FIXES) break;
      build = note(await runAi(cfg.build, "build", dir, PROMPTS.fix(visible(review.text)), build.session));
      row.fixed = true;
    }
    row.after = await score(task, dir);
    if (task.extra) row.extraAfter = await task.extra(dir);
    const names = task.names ?? task.checks.map((c) => c.name);
    const missed = (list: string[], got?: boolean[]) => (got ? list.filter((_, i) => !got[i]) : undefined);
    row.missedBefore = missed(names, row.before);
    row.missedAfter = missed(names, row.after);
    row.extraMissedBefore = missed(task.extraNames ?? [], row.extraBefore);
    row.extraMissedAfter = missed(task.extraNames ?? [], row.extraAfter);
    rows.push(row);
    fs.writeFileSync(OUT, JSON.stringify(rows, null, 1));
    console.log(`${task.name} | 만들기 ${AI_NAME[cfg.build]} · 검토 ${AI_NAME[cfg.review]} | ${rep}회차 | 검토 전 ${n(row.before)} → 후 ${n(row.after)} | 추가 ${n(row.extraBefore)} → ${n(row.extraAfter)} | 판정 ${row.verdicts.join(",")} | ${row.seconds}초, ${row.turns}턴${row.ok ? "" : " | 실패"}`);
  }

  outer: for (let rep = 1; rep <= REPS; rep++) {
    for (const task of TASKS.filter((t) => !ONLY || ONLY.includes(t.id))) {
      const todo = CONFIGS.filter((cfg) => !done(task.id, cfg.build, cfg.review, rep));
      for (let i = 0; i < todo.length; i += PARALLEL) {
        if (claudeUse > 0.9) { console.log(`클로드 한도 사용률 ${claudeUse}. 여기서 멈춘다.`); break outer; }
        await Promise.all(todo.slice(i, i + PARALLEL).map((cfg) => one(task, cfg, rep)));
      }
    }
  }
  expect(rows.length).toBeGreaterThan(0);
});
