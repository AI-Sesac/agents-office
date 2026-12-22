import { describe, expect, it } from "vitest";
import { EMPTY, type Catalog } from "./models";
import { MODES, SOLO_TASKS, TEAM_TASKS, addAi, apply, check, classify, dropAi, familyOf, fill, fixAi, fixLevel, fixModel, heldBy, newChoice, newTeam, options, release, retask, sameCompany, setMode, setTask, validChoice, type Mode, type Task } from "./recommend";
import { ROLES, type Ai, type Role, type Team } from "./roles";
import { CATALOG, oldLevels, oldRoles } from "./testkit";

const ALL: Ai[] = ["claude", "codex", "gemini"];
const NAME: Record<string, string> = { O: "opus", N: "sonnet", A: "astra", S: "sol", H: "hydrogen", C: "carbon" };
const names = (cells: string) => cells.trim().split(/\s+/).map((c) => NAME[c] ?? c.toLowerCase());
const made = (ais: Ai[], mode: Mode = "auto", task: Task | null = null, solo = false, catalog = CATALOG) => fill(newTeam(ais, { ...newChoice(mode), task }), solo, catalog);
const families = (team: Team) => ROLES.map((r) => familyOf(team.models?.[r] ?? ""));
const one = (team: Team) => familyOf(team.models?.lead ?? "");

// 설계안(docs/앱_모델_추천_설계안.md) 3장의 표 그대로. 1:1, 팀장, 설계, 만들기, 검토, 고난도, 절약.
const BALANCED: [Ai[], string][] = [
  [ALL, "O A O O H Astra Flash"],
  [["claude", "codex"], "O A O O A Astra Haiku"],
  [["claude", "gemini"], "O O O N H Fable Flash"],
  [["codex", "gemini"], "S A H S H Astra Flash"],
  [["claude"], "O O O N O Fable Haiku"],
  [["codex"], "S A A S A Astra Luna"],
  [["gemini"], "H H C H C Carbon Flash"],
];

describe("추천 표", () => {
  it.each(BALANCED)("3장 균형: %j", (ais, cells) => {
    const [solo, ...rest] = names(cells);
    for (const mode of ["auto", "balanced"] as const) {
      const team = made(ais, mode);
      expect(families(team)).toEqual(rest.slice(0, 4));
      // 실제로 넘길 AI와 모델이 맞고, 켠 AI만 쓴다.
      for (const r of ROLES) expect(CATALOG[team.roles[r]].map((m) => m.id)).toContain(team.models![r]);
      for (const r of ROLES) expect(ais).toContain(team.roles[r]);
      expect(Object.values(team.levels)).toEqual(["high", "high", "high", "high"]);
      expect(one(made(ais, mode, null, true))).toBe(solo);
    }
    expect([one(made(ais, "auto", "tough", true)), one(made(ais, "auto", "saver", true))]).toEqual(rest.slice(4));
  });

  it.each<[Ai[], Task, string]>([
    [ALL, "general", "A O N H"], [ALL, "plan", "A O O H"], [ALL, "code", "A O S H"], [ALL, "dev", "A A O H"],
    [ALL, "bug", "A Fable O H"], [ALL, "data", "A H S O"], [ALL, "idea", "O H O A"], [ALL, "decision", "A O H Fable"],
    [["claude", "codex"], "dev", "A A O A"], [["claude", "codex"], "bug", "A Fable O A"],
    [["claude", "gemini"], "dev", "O O O H"], [["claude", "gemini"], "bug", "O Fable O C"],
    [["codex", "gemini"], "dev", "A A S H"], [["codex", "gemini"], "bug", "A A A C"],
    // 따로 정하지 않은 상황은 균형 표로 돌아간다.
    [["claude", "codex"], "data", "A O O A"], [["gemini"], "bug", "H C H C"],
  ])("4장 상황별 팀: %j %s", (ais, task, cells) => {
    const team = made(ais, "auto", task);
    expect(families(team)).toEqual(names(cells));
    // 가벼운 만들기만 중간이다.
    expect(team.levels).toEqual({ lead: "high", design: "high", build: task === "general" ? "medium" : "high", review: "high" });
  });

  it.each<[Task, string, string]>([
    ["chat", "sonnet", "medium"], ["write", "opus", "high"], ["strategy", "astra", "high"], ["code", "sol", "high"], ["fix", "opus", "high"],
    ["hard", "fable", "high"], ["sort", "hydrogen", "high"], ["translate", "flash", "medium"], ["repeat", "luna", "medium"],
  ])("5장 상황별 1:1: %s → %s", (task, family, level) => {
    const team = made(ALL, "auto", task, true);
    expect([one(team), team.levels.lead]).toEqual([family, level]);
    // 1:1은 AI 하나다. 네 자리가 모두 같다.
    expect(new Set(ROLES.map((r) => `${team.roles[r]}:${team.models![r]}:${team.levels[r]}`)).size).toBe(1);
  });
  it("5장의 둘째 후보는 첫째의 회사를 켜지 않았을 때 쓴다", () => {
    expect([one(made(["codex", "gemini"], "auto", "chat", true)), one(made(["claude", "codex"], "auto", "translate", true))]).toEqual(["sol", "haiku"]);
    const noHydrogen: Catalog = { ...CATALOG, gemini: CATALOG.gemini.filter((m) => !/hydrogen/.test(m.id)) };
    expect(one(made(["gemini"], "auto", "sort", true, noHydrogen))).toBe("neon");
  });

  it.each<[Mode, string, string, string]>([
    ["fast", "N S N S Flash", "medium", "low"], ["balanced", "O A O O H", "high", "high"], ["best", "A A O O Carbon", "high", "high"],
  ])("6장 3사 수동 단계: %s", (mode, cells, level, build) => {
    const [solo, ...team] = names(cells);
    const t = made(ALL, mode);
    expect(families(t)).toEqual(team);
    expect(t.levels).toEqual({ lead: level, design: level, build, review: level });
    const s = made(ALL, mode, null, true);
    expect([one(s), s.levels.lead]).toEqual([solo, level]);
  });

  // 8장에서 정한 것: 균형 표의 회사는 그대로 두고 그 회사의 가벼운 줄과 상위 줄을 쓴다.
  it.each<[Ai[], string, string]>([
    [["claude", "codex"], "N S N N S", "A A O O A"], [["claude", "gemini"], "N N N N Flash", "Fable O O O C"], [["codex", "gemini"], "S S Flash S Flash", "A A C A C"],
    [["claude"], "N N N N N", "Fable O O O O"], [["codex"], "S S S S S", "A A A A A"], [["gemini"], "Flash Flash Flash Flash Flash", "C C C C C"],
  ])("8장 2사와 단독의 빠르게, 최고 품질: %j", (ais, fast, best) => {
    for (const [mode, cells] of [["fast", fast], ["best", best]] as const) {
      const [solo, ...team] = names(cells);
      expect([one(made(ais, mode, null, true)), ...families(made(ais, mode))]).toEqual([solo, ...team]);
      expect(made(ais, mode).roles).toEqual(made(ais, "balanced").roles);
    }
  });
  it("만든 쪽이 Anthropic이면 어느 추천도 Anthropic의 검토를 타사 검토로 두지 않는다", () => {
    for (const [ais] of BALANCED.filter(([a]) => a.length > 1)) for (const mode of MODES) for (const task of [null, ...TEAM_TASKS]) {
      expect(sameCompany(made(ais, mode, task)), `${ais} ${mode} ${task}`).toBe(false);
    }
    expect(sameCompany(made(["claude"]))).toBe(true);
  });
});

describe("모델 찾기", () => {
  it("버전을 적지 않은 줄은 목록에서 가장 새 판이다. 없는 이름을 만들지 않는다", () => {
    expect(made(["claude"]).models).toMatchObject({ lead: "claude-opus-5-6", build: "claude-sonnet-5-6" });
    const old: Catalog = { ...CATALOG, codex: [{ id: "gpt-6.1-sol", name: "a" }, { id: "gpt-6.10-sol", name: "b" }, { id: "gpt-6-astra", name: "c" }] };
    expect(made(["codex"], "auto", null, false, old).models).toMatchObject({ lead: "gpt-6-astra", build: "gpt-6.10-sol" });
  });
  it("목록이 비었거나 그 줄이 없으면 비워 둔다. 다른 모델로 채우지 않는다", () => {
    expect(made(["codex"], "auto", null, false, EMPTY).models!.lead).toBeNull();
    const luna: Catalog = { ...CATALOG, codex: [{ id: "gpt-6-luna", name: "Luna" }] };
    expect(made(["codex"], "auto", null, false, luna).models!.lead).toBeNull();
  });
});

it.each<[string, Task | null, Task | null]>([
  ["거래처에 보낼 메일을 써 주세요", "general", "chat"], ["이 문서를 번역해 줘", "general", "translate"], ["파이썬 스크립트를 짜 줘", "code", "code"],
  ["간헐적으로 앱이 꺼지는데 원인을 모르겠어요. 코드를 봐 줘", "bug", "hard"], ["사업계획서 초안", "plan", "strategy"], ["지난달 매출 분석", "data", null],
  ["신제품 이름을 브레인스토밍 하자", "idea", null], ["Please translate this page", "general", "translate"], ["Refactor the code", "dev", "strategy"],
  ["안녕하세요", null, null], ["", null, null], ["메일 문구와 코드를 함께 봐 줘", null, null],
])("말에서 분명한 작업만 판단한다: %s", (text, team, solo) => {
  expect([classify(text, false), classify(text, true)]).toEqual([team, solo]);
});

describe("직접 지정", () => {
  const start = made(ALL);
  it("추천 방식을 바꿔도 직접 지정한 AI, 모델, 추론 수준은 남고 나머지만 바뀐다", () => {
    let team = fixModel(start, "design", "claude-fable-5-1");
    team = fixLevel(team, "review", "max");
    team = fill(fixAi(team, "lead", "gemini"), false, CATALOG);
    for (const mode of MODES) {
      const next = fill(setMode(team, mode), false, CATALOG);
      expect(next.models!.design).toBe("claude-fable-5-1");
      expect([next.roles.design, next.roles.lead]).toEqual(["claude", "gemini"]);
      expect(next.choice!.fixed).toEqual({ design: ["model"], review: ["level"], lead: ["ai"] });
    }
    expect(fill(setMode(team, "fast"), false, CATALOG).roles.build).toBe("codex");
    // 추천으로 돌리면 모두 풀린다. 고른 단계는 남는다.
    const back = fill(release(setMode(team, "best")), false, CATALOG);
    expect(back).toEqual(made(ALL, "best"));
  });
  it("작업이 바뀌어도 직접 지정한 것은 남는다", () => {
    const team = fill(fixModel(start, "build", "claude-opus-5"), false, CATALOG);
    const next = retask(team, false, CATALOG, "파이썬 스크립트를 짜 줘")!;
    expect([next.models!.build, next.models!.lead, next.choice!.seen]).toEqual(["claude-opus-5", "gpt-6.3-astra", "code"]);
  });
  it.each<[string, string]>([["표현이 없는 말", "고마워"], ["서로 다른 작업이 섞인 말", "코드를 짜고 메일도 써 줘"]])("자동 추천은 %s에서 앞의 작업을 잇지 않고 균형 표로 돌아간다", (_, text) => {
    for (const solo of [false, true]) {
      expect(classify(text, solo)).toBeNull();
      const plain = made(ALL, "auto", null, solo);
      const code = retask(plain, solo, CATALOG, "스크립트를 짜 줘")!;
      expect(code.choice!.seen).toBe("code");
      expect(code.models).not.toEqual(plain.models);
      expect(retask(code, solo, CATALOG, text)).toEqual(plain);
      // 이미 균형 표면 바꿀 것이 없다.
      expect(retask(plain, solo, CATALOG, text)).toBeNull();
    }
  });
  it("균형 표로 돌아가도 직접 지정한 AI, 모델, 추론 수준은 남는다", () => {
    const own = fixLevel(fixModel(fixAi(start, "lead", "gemini"), "design", "claude-fable-5-1"), "review", "max");
    const code = retask(own, false, CATALOG, "스크립트를 짜 줘")!;
    const back = retask(code, false, CATALOG, "고마워")!;
    expect(back).toEqual(fill(own, false, CATALOG));
    expect([back.roles.lead, back.models!.design, back.levels.review, back.choice!.seen]).toEqual(["gemini", "claude-fable-5-1", "max", null]);
  });
  it("자동 추천이 아니면 분명하지 않은 말로 배정이 바뀌지 않는다", () => {
    const mail = retask(made(ALL, "balanced"), false, CATALOG, "메일을 써 줘")!;
    expect(mail.levels.build).toBe("medium");
    expect(retask(mail, false, CATALOG, "고마워")).toBeNull();
    for (const mode of ["fast", "best"] as const) {
      const seen = { ...made(ALL, mode), choice: { ...newChoice(mode), seen: "code" as const } };
      expect(retask(fill(seen, false, CATALOG), false, CATALOG, "고마워")).toBeNull();
    }
  });
  it("사용자가 고른 작업은 말보다 앞선다", () => {
    const chosen = fill(setTask(start, "data"), false, CATALOG);
    for (const text of ["스크립트를 짜 줘", "고마워", "코드를 짜고 메일도 써 줘"]) expect(retask(chosen, false, CATALOG, text)).toBeNull();
    for (const mode of ["fast", "best"] as const) expect(retask(made(ALL, mode), false, CATALOG, "스크립트를 짜 줘")).toBeNull();
  });
  it("지정 때문에 만들기와 검토의 회사가 같아지면 지정하지 않은 쪽을 옮긴다. 둘 다 지정했으면 그대로 둔다", () => {
    const build = fill(fixAi(start, "build", "gemini"), false, CATALOG);
    expect([build.roles.build, build.roles.review]).toEqual(["gemini", "codex"]);
    const both = fill(fixAi(build, "review", "gemini"), false, CATALOG);
    expect(sameCompany(both)).toBe(true);
  });
  it("AI를 끄면 그 AI의 지정을 풀고 남은 AI로 채운다. 마지막 하나는 끌 수 없다", () => {
    const team = fill(fixModel(start, "design", "claude-fable-5-1"), false, CATALOG);
    expect([heldBy(team, "claude"), heldBy(team, "codex")]).toEqual([["design"], []]);
    const off = fill(dropAi(team, "claude"), false, CATALOG);
    expect(off).toEqual({ ...made(["codex", "gemini"]), choice: { ...newChoice(), fixed: { design: [] } } });
    expect(fill(addAi(off, "claude"), false, CATALOG).ais).toEqual(ALL);
    expect(dropAi(made(["claude"]), "claude").ais).toEqual(["claude"]);
  });
  it("1:1의 지정은 네 자리에 함께 적용된다", () => {
    const team = fill(fixLevel(fixModel(fixAi(made(ALL, "auto", null, true), "lead", "codex", true), "lead", "gpt-6-luna", true), "lead", "low", true), true, CATALOG);
    for (const r of ROLES) expect([team.roles[r], team.models![r], team.levels[r]]).toEqual(["codex", "gpt-6-luna", "low"]);
  });
});

describe("추천 방식이 없는 방", () => {
  const old: Team = { ais: ["claude", "codex"], roles: oldRoles(["claude", "codex"]), levels: oldLevels(), models: { build: "gpt-6-luna" }, choice: null };
  it("추천을 고르기 전에는 배정이 달라지지 않는다", () => {
    expect(fill(old, false, CATALOG)).toBe(old);
    for (const text of ["스크립트를 짜 줘", "고마워", "코드를 짜고 메일도 써 줘"]) expect(retask(old, false, CATALOG, text)).toBeNull();
    // 비어 있는 모델은 예전의 주력 그대로다. 상위 모델이나 새 판으로 바뀌지 않는다.
    expect(check(old, false, "lead", CATALOG, {})).toEqual({ model: "claude-opus-5-5" });
    expect(check({ ...old, roles: { ...old.roles, lead: "codex" } }, false, "lead", CATALOG, {})).toEqual({ model: "gpt-6.2-sol" });
  });
  it("추천 방식을 고르면 모델을 직접 골랐던 역할만 남기고 채운다", () => {
    const next = fill(setMode(old, "balanced"), false, CATALOG);
    expect([next.models!.build, next.levels.build, next.roles.build]).toEqual(["gpt-6-luna", "medium", "codex"]);
    expect(next.models).toMatchObject({ lead: "gpt-6.3-astra", design: "claude-opus-5-6" });
    expect(sameCompany(next)).toBe(false);
  });
  it("AI를 끄면 맡던 역할만 옮긴다", () => {
    expect(heldBy(old, "codex")).toEqual(["build"]);
    expect(dropAi(old, "codex")).toMatchObject({ ais: ["claude"], roles: { build: "claude", lead: "claude" }, models: { build: null } });
  });
});

describe("실행 직전 확인", () => {
  const team = made(ALL);
  const see = (role: Role, t = team, known = {}, catalog = CATALOG) => check(t, false, role, catalog, known);
  it("쓸 수 있으면 넘길 모델을, 아니면 까닭을 돌려준다", () => {
    expect(see("lead")).toEqual({ model: "gpt-6.3-astra" });
    expect(see("lead", team, { statuses: { codex: "login" } })).toMatchObject({ issue: { reason: "offline", ai: "codex" } });
    // 상태를 아직 모르면 끊긴 것으로 보지 않는다.
    expect(see("lead", team, { statuses: {} })).toEqual({ model: "gpt-6.3-astra" });
    expect(see("lead", team, {}, { ...CATALOG, codex: [] })).toMatchObject({ issue: { reason: "list" } });
    expect(see("lead", { ...team, models: { ...team.models, lead: "gpt-9" } })).toMatchObject({ issue: { reason: "model", label: "gpt-9" } });
    expect(see("lead", { ...team, roles: { ...team.roles, lead: "codex" }, models: { lead: "gpt-6-luna" }, levels: { ...team.levels, lead: "max" } })).toMatchObject({ issue: { reason: "level", level: "max" } });
    expect(see("review", { ...team, models: { review: "gemini-4-carbon-max" } })).toMatchObject({ issue: { reason: "level" } });
    // 켠 AI 밖의 후보뿐인 작업.
    expect(check(made(["claude"], "auto", "strategy", true), true, "lead", CATALOG, {})).toMatchObject({ issue: { reason: "off", label: "Astra" } });
  });
  it("한도는 아는 것만 본다. Fable의 주간 한도는 Fable에만 건다", () => {
    const resetsAt = Date.now() + 3600e3;
    const usage = (windows: { used: number; scope?: string }[]) => ({ usage: { claude: { plan: null, windows: windows.map((w) => ({ label: "주간", resetsAt, ...w })) } } });
    const fable = { ...team, models: { ...team.models, design: "claude-fable-5-2" } };
    expect(see("design", team, {})).toEqual({ model: "claude-opus-5-6" });
    expect(see("design", fable, usage([{ used: 100, scope: "Fable" }]))).toMatchObject({ issue: { reason: "limit", label: "Fable 5.2" } });
    expect(see("design", team, usage([{ used: 100, scope: "Fable" }]))).toEqual({ model: "claude-opus-5-6" });
    expect(see("design", team, usage([{ used: 100 }]))).toMatchObject({ issue: { reason: "limit" } });
  });
  it("대안은 켜고 연결된 AI의 목록에서만 나온다", () => {
    const bad = { ...made(["claude", "codex"]), models: { lead: "gpt-9" } };
    const issue = (see("lead", bad) as { issue: Parameters<typeof options>[5] }).issue;
    const found = options(bad, false, "lead", CATALOG, {}, issue);
    expect(found[0]).toEqual({ ai: "codex", model: "gpt-6.3-astra", level: "high" });
    expect(new Set(found.map((o) => o.ai))).toEqual(new Set(["codex", "claude"]));
    expect(options(bad, false, "lead", CATALOG, { statuses: { claude: "missing" } }, issue).every((o) => o.ai === "codex")).toBe(true);
    for (const o of found) expect(check(apply(bad, "lead", o, false), false, "lead", CATALOG, {})).toEqual({ model: o.model });
  });
  it("추론 수준이 맞지 않으면 같은 모델의 다른 수준을 보인다. 저절로 낮추지 않는다", () => {
    const bad = { ...team, roles: { ...team.roles, lead: "codex" as const }, models: { lead: "gpt-6-luna" }, levels: { ...team.levels, lead: "max" as const } };
    const { issue } = see("lead", bad) as { issue: Parameters<typeof options>[5] };
    expect(options(bad, false, "lead", CATALOG, {}, issue)[0]).toEqual({ ai: "codex", model: "gpt-6-luna", level: "xhigh" });
  });
});

it("저장할 수 있는 추천 방식만 받는다", () => {
  expect([null, undefined, newChoice(), { ...newChoice("best"), task: SOLO_TASKS[0], fixed: { lead: ["ai"] } }].map((c) => validChoice(c as never))).toEqual([true, true, true, true]);
  for (const bad of [{ mode: "x" }, { task: "x" }, { fixed: { boss: ["ai"] } }, { fixed: { lead: ["x"] } }]) expect(validChoice({ ...newChoice(), ...bad } as never)).toBe(false);
});
