import type { Catalog, ModelOption } from "./models";
import { levelOf, pinModel, recommend } from "./models";
import { AIS, LEVELS, ROLES, type Ai, type Level, type Role, type Team } from "./roles";
import type { Statuses } from "./status";
import { exhausted, type UsageMap } from "./usage";

/**
 * 모델 추천. (docs/앱_모델_추천_설계안.md 3~8장, docs/기술명세.md 4.4)
 * 화면과 실행이 같은 결과를 쓰도록 표와 판단을 이 파일 한 곳에 둔다. AI를 부르지 않고 저장도 하지 않는다.
 * - 후보는 그 방에서 켠 AI와 CLI가 알려 준 목록 안에서만 고른다. 표의 계열이 목록에 없으면 비워 두고(null), 실행 직전에 대안을 확인받는다.
 * - 계열 안에서는 목록에 있는 가장 새 판을 고른다. 목록에 없는 모델 이름을 만들지 않는다.
 */
export type Mode = "auto" | "fast" | "balanced" | "best";
export const MODES: Mode[] = ["auto", "fast", "balanced", "best"];
export const TEAM_TASKS = ["general", "plan", "code", "dev", "bug", "data", "idea", "decision"] as const;
export const SOLO_TASKS = ["chat", "write", "strategy", "code", "fix", "hard", "sort", "translate", "repeat", "tough", "saver"] as const;
export type Task = (typeof TEAM_TASKS)[number] | (typeof SOLO_TASKS)[number];
export type Fix = "ai" | "model" | "level";
/**
 * 방의 추천 방식. 방에 이것이 없으면(null) 추천을 고르기 전부터 있던 방이고, 저장된 배정을 그대로 쓴다.
 * task는 사용자가 고른 작업(null이면 말에서 판단), seen은 지금 배정을 만든 작업, fixed는 역할마다 사용자가 직접 지정한 항목이다. 1:1은 lead만 쓴다.
 */
export type Choice = { mode: Mode; task: Task | null; seen: Task | null; fixed: Partial<Record<Role, Fix[]>> };
export const newChoice = (mode: Mode = "auto"): Choice => ({ mode, task: null, seen: null, fixed: {} });

export type Family = "opus" | "sonnet" | "fable" | "haiku" | "astra" | "sol" | "luna" | "hydrogen" | "carbon" | "neon" | "flash";
const FAMILY_AI: Record<Family, Ai> = {
  opus: "claude", sonnet: "claude", fable: "claude", haiku: "claude",
  astra: "codex", sol: "codex", luna: "codex",
  hydrogen: "gemini", carbon: "gemini", neon: "gemini", flash: "gemini",
};
const FAMILIES = Object.keys(FAMILY_AI) as Family[];
/** 자료를 받는 회사. */
export const COMPANY: Record<Ai, string> = { claude: "Anthropic", codex: "OpenAI", gemini: "Google" };
export const familyName = (f: Family) => f[0].toUpperCase() + f.slice(1);
export const familyOf = (id: string): Family | null => FAMILIES.find((f) => id.split(/[-.]/).includes(f)) ?? null;

type Row = Record<Role | "solo" | "tough" | "saver", Family>;
const row = (solo: Family, lead: Family, design: Family, build: Family, review: Family, tough: Family, saver: Family): Row => ({ solo, lead, design, build, review, tough, saver });
/** 3장: 균형 모드 기본 표. */
const BALANCED: Record<string, Row> = {
  "claude+codex+gemini": row("opus", "astra", "opus", "opus", "hydrogen", "astra", "flash"),
  "claude+codex": row("opus", "astra", "opus", "opus", "astra", "astra", "haiku"),
  "claude+gemini": row("opus", "opus", "opus", "sonnet", "hydrogen", "fable", "flash"),
  "codex+gemini": row("sol", "astra", "hydrogen", "sol", "hydrogen", "astra", "flash"),
  claude: row("opus", "opus", "opus", "sonnet", "opus", "fable", "haiku"),
  codex: row("sol", "astra", "astra", "sol", "astra", "astra", "luna"),
  gemini: row("hydrogen", "hydrogen", "carbon", "hydrogen", "carbon", "carbon", "flash"),
};
type Four = Record<Role, Family>;
const four = (lead: Family, design: Family, build: Family, review: Family): Four => ({ lead, design, build, review });
/** 4장: 상황별 팀 추천. 2사의 개발은 일반 코딩과 복잡한 개발, 난제는 원인 불명 오류다. 적지 않은 상황은 균형 표로 돌아간다. */
const TEAM: Record<string, Partial<Record<Task, Four>>> = {
  "claude+codex+gemini": {
    general: four("astra", "opus", "sonnet", "hydrogen"),
    plan: four("astra", "opus", "opus", "hydrogen"),
    code: four("astra", "opus", "sol", "hydrogen"),
    dev: four("astra", "astra", "opus", "hydrogen"),
    bug: four("astra", "fable", "opus", "hydrogen"),
    data: four("astra", "hydrogen", "sol", "opus"),
    idea: four("opus", "hydrogen", "opus", "astra"),
    decision: four("astra", "opus", "hydrogen", "fable"),
  },
  "claude+codex": { code: four("astra", "astra", "opus", "astra"), dev: four("astra", "astra", "opus", "astra"), bug: four("astra", "fable", "opus", "astra") },
  "claude+gemini": { code: four("opus", "opus", "opus", "hydrogen"), dev: four("opus", "opus", "opus", "hydrogen"), bug: four("opus", "fable", "opus", "carbon") },
  "codex+gemini": { code: four("astra", "astra", "sol", "hydrogen"), dev: four("astra", "astra", "sol", "hydrogen"), bug: four("astra", "astra", "astra", "carbon") },
};
/** 5장: 상황별 1:1 추천. 앞의 것부터 본다. 고난도와 절약은 균형 표의 칸을 쓴다. */
const SOLO: Partial<Record<Task, Family[]>> = {
  chat: ["sonnet", "sol"], write: ["opus"], strategy: ["astra"], code: ["sol"], fix: ["opus"], hard: ["fable"],
  sort: ["hydrogen", "neon"], translate: ["flash", "haiku"], repeat: ["luna"],
};
/** 6장: 3사의 수동 단계. */
const FAST3 = { solo: "sonnet", ...four("sol", "sonnet", "sol", "flash") } as const;
const BEST3 = { solo: "astra", ...four("astra", "opus", "opus", "carbon") } as const;
/** 2사와 단독의 수동 단계(8장의 결정): 균형 표의 회사는 두고 계열만 바꾼다. */
const LIGHT: Record<Ai, Family[]> = { claude: ["sonnet", "haiku"], codex: ["sol", "luna"], gemini: ["flash"] };
const TOP: Record<Ai, Family[]> = { claude: ["opus", "fable"], codex: ["astra"], gemini: ["carbon", "hydrogen"] };
/** 만들기와 검토가 같은 회사가 됐을 때 직접 지정하지 않은 쪽을 옮길 차례. */
const REVIEWERS: Ai[] = ["gemini", "codex", "claude"];
const BUILDERS: Ai[] = ["claude", "codex", "gemini"];
/** 만들기를 중간으로 두는 단순한 작업. 분명하지 않으면 높음이다. */
const SIMPLE: Task[] = ["general", "chat", "translate", "repeat", "saver"];

const keyOf = (ais: Ai[]) => AIS.filter((a) => ais.includes(a)).join("+");
const balancedRow = (ais: Ai[]): Row => BALANCED[keyOf(ais)] ?? BALANCED.claude;
/** 균형 표의 역할 배정. */
export const balancedRoles = (ais: Ai[]) => {
  const r = balancedRow(ais);
  return Object.fromEntries(ROLES.map((role) => [role, FAMILY_AI[r[role]]])) as Record<Role, Ai>;
};

// 말에서 작업을 판단하는 표현. 분명한 것만 적는다. 둘 이상에 걸리면 판단하지 않는다.
const HINTS = {
  code: /코딩|코드|스크립트|함수|웹 ?페이지|홈페이지|\b(?:cod(?:e|ing)|scripts?|functions?|web ?(?:page|site)s?)\b/i,
  dev: /아키텍처|리팩토링|리팩터링|마이그레이션|시스템 ?설계|복잡한 개발|\b(?:architecture|refactor(?:ing)?|migration|system design)\b/i,
  bug: /원인(?:을|이)? ?(?:모르|못 ?찾|불명|알 ?수 ?없)|간헐적|재현이? ?안|\b(?:intermittent(?:ly)?|root cause|unknown cause|flaky|(?:can(?:'|no)t) reproduce)\b/i,
  mail: /메일|답장|\b(?:e-?mails?|reply)\b/i,
  office: /공지|안내문|회의록|일정표|체크리스트|\b(?:meeting notes|minutes|announcement|checklist)\b/i,
  translate: /번역|요약|\b(?:translat(?:e|ion)|summar(?:y|ize|ise))\b/i,
  plan: /기획서|사업 ?계획|제안서|보고서|소개서|발표 ?자료|\b(?:business plan|proposal|slide deck|presentation)\b/i,
  design: /디자인|시안|\b(?:mock-?up|brochure|logo)\b/i,
  data: /데이터 ?분석|매출 ?분석|통계|상관관계|\b(?:data analysis|statistics|correlation|analy[sz]e (?:the |this )?data)\b/i,
  idea: /브레인 ?스토밍|아이디어|\b(?:brainstorm(?:ing)?|ideas)\b/i,
  decision: /의사 ?결정|결정해야|선택해야|\b(?:decision|decide|trade-?offs?)\b/i,
  write: /글을? ?써|에세이|블로그|카피|대본|\b(?:essay|blog post|short story|copywriting)\b/i,
  strategy: /전략|로드맵|\b(?:strategy|roadmap)\b/i,
  fix: /고쳐 ?(?:줘|주세요)|수정해 ?(?:줘|주세요)|다듬어|교정|오타|\b(?:proofread|typos?|fix)\b/i,
  proof: /난제|증명해|\b(?:prove|proof)\b/i,
  sort: /자료 ?정리|표로 ?정리|목록으로 ?정리|분류해|\b(?:organi[sz]e|categori[sz]e|tabulate)\b/i,
  repeat: /반복|일괄|\b(?:in bulk|batch|repetitive)\b/i,
};
type Hint = keyof typeof HINTS;
const TEAM_HINTS: Partial<Record<Hint, Task>> = { code: "code", dev: "dev", bug: "bug", mail: "general", office: "general", translate: "general", repeat: "general", plan: "plan", design: "plan", data: "data", idea: "idea", decision: "decision" };
const SOLO_HINTS: Partial<Record<Hint, Task>> = { code: "code", dev: "strategy", bug: "hard", mail: "chat", translate: "translate", plan: "strategy", design: "write", write: "write", strategy: "strategy", fix: "fix", proof: "hard", sort: "sort", repeat: "repeat" };
/** 말의 작업 유형. 이 기기에서 글자만 보고 판단한다. 분명하지 않으면 null이다. */
export function classify(text: string, solo: boolean): Task | null {
  const names = solo ? SOLO_HINTS : TEAM_HINTS;
  let hints = (Object.keys(names) as Hint[]).filter((h) => HINTS[h].test(text));
  // 원인 불명 오류와 큰 개발, 난제는 코드 이야기를 함께 하기 마련이다. 더 좁은 쪽을 따른다.
  if (hints.some((h) => h === "bug" || h === "dev" || h === "proof")) hints = hints.filter((h) => h !== "code" && h !== "fix");
  const hit = new Set(hints.map((h) => names[h]!));
  return hit.size === 1 ? [...hit][0] : null;
}

type Want = { families: Family[]; level: Level };
const seatOf = (role: Role, solo: boolean) => (solo ? "solo" : role);

/** 그 자리의 추천 계열과 추론 수준. ai를 주면 그 AI 안에서 고른다(사용자가 AI를 직접 지정했을 때). */
function wantOf(ais: Ai[], solo: boolean, role: Role, { mode, seen: task }: Choice, ai?: Ai, author?: Ai): Want {
  const base = balancedRow(ais);
  const seat = seatOf(role, solo);
  const simple = task !== null && SIMPLE.includes(task);
  if (mode === "fast" || mode === "best") {
    const table = keyOf(ais) === keyOf(AIS) ? (mode === "fast" ? FAST3 : BEST3) : null;
    const own = ai ?? FAMILY_AI[table?.[seat] ?? base[seat]];
    // 최고 품질의 1:1은 균형 표의 고난도 칸이다(3사 값과 같다).
    let families = table && FAMILY_AI[table[seat]] === own ? [table[seat]]
      : mode === "fast" ? LIGHT[own]
      : solo ? [ai && FAMILY_AI[base.tough] !== ai ? BALANCED[ai].tough : base.tough]
      : TOP[own];
    // 만든 쪽이 Anthropic이면 Fable은 검토를 맡지 않는다.
    if (role === "review" && !solo && author === "claude") families = families.filter((f) => f !== "fable");
    return { families, level: mode === "best" ? "high" : role === "build" && !solo ? "low" : "medium" };
  }
  const level: Level = simple && (solo || role === "build") ? "medium" : "high";
  if (solo) {
    const by = mode === "auto" && task ? SOLO[task] ?? (task === "tough" || task === "saver" ? [base[task]] : null) : null;
    const families = by ?? [base.solo];
    const mine = ai ? families.filter((f) => FAMILY_AI[f] === ai) : families;
    return { families: mine.length ? mine : [BALANCED[ai!][task === "tough" || task === "hard" ? "tough" : task === "saver" ? "saver" : "solo"]], level };
  }
  const family = (mode === "auto" && task ? TEAM[keyOf(ais)]?.[task]?.[role] : null) ?? base[role];
  return { families: [ai && FAMILY_AI[family] !== ai ? BALANCED[ai][role] : family], level };
}

const version = (id: string) => (/\d+(?:[.-]\d+)*/.exec(id)?.[0] ?? "").split(/[.-]/).map(Number);
function newer(a: string, b: string): number {
  const [x, y] = [version(a), version(b)];
  for (let i = 0; i < Math.max(x.length, y.length); i++) if ((y[i] ?? 0) !== (x[i] ?? 0)) return (y[i] ?? 0) - (x[i] ?? 0);
  return 0;
}
/** 목록에서 그 계열의 가장 새 판. 제미나이는 같은 판이 추론 수준마다 하나씩 있어 여럿이다. */
function latest(family: Family, catalog: Catalog): ModelOption[] {
  const all = catalog[FAMILY_AI[family]].filter((m) => familyOf(m.id) === family).sort((a, b) => newer(a.id, b.id));
  return all.filter((m) => newer(m.id, all[0].id) === 0);
}
const fits = (m: ModelOption, level: Level) => {
  const own = levelOf(m.id);
  return own ? own === level : !m.levels || m.levels.includes(level);
};
const pickFrom = (families: Family[], level: Level, catalog: Catalog): string | null => {
  for (const f of families) {
    const m = latest(f, catalog).find((x) => fits(x, level));
    if (m) return m.id;
  }
  return null;
};

/** 추천을 채운 팀. 직접 지정한 항목은 그대로 두고 나머지만 채운다. 추천 방식이 없는 방은 그대로 돌려준다. */
export function fill<T extends Team>(team: T, solo: boolean, catalog: Catalog): T {
  if (!team.choice) return team;
  const { ais } = team;
  const choice: Choice = { ...team.choice, seen: team.choice.task ?? team.choice.seen };
  const fixed = (role: Role) => choice.fixed[role] ?? [];
  const holds = (role: Role) => (fixed(role).includes("ai") || fixed(role).includes("model")) && ais.includes(team.roles[role]);
  const roles = { ...team.roles };
  const levels = { ...team.levels };
  const models = { ...team.models };
  const seats: Role[] = solo ? ["lead"] : ROLES;
  if (!solo) {
    for (const role of ROLES) if (!holds(role)) roles[role] = FAMILY_AI[wantOf(ais, false, role, choice).families[0]];
    // 직접 지정 때문에 만든 회사가 스스로 검토하게 되면, 지정하지 않은 쪽을 다른 회사로 옮긴다.
    if (roles.build === roles.review && ais.length > 1) {
      if (!holds("review")) roles.review = REVIEWERS.find((a) => ais.includes(a) && a !== roles.build)!;
      else if (!holds("build")) roles.build = BUILDERS.find((a) => ais.includes(a) && a !== roles.review)!;
    }
  }
  for (const role of seats) {
    const held = holds(role);
    const want = wantOf(ais, solo, role, choice, held || !solo ? roles[role] : undefined, roles.build);
    if (!fixed(role).includes("level")) levels[role] = want.level;
    if (solo && !held) {
      const on = want.families.filter((f) => ais.includes(FAMILY_AI[f]));
      const id = pickFrom(on, levels[role], catalog);
      roles[role] = FAMILY_AI[(id && familyOf(id)) || on[0] || balancedRow(ais).solo];
      models[role] = id;
    } else if (!held || !fixed(role).includes("model")) {
      models[role] = pickFrom(want.families, levels[role], catalog);
    }
    if (roles[role] === "gemini") levels[role] = levelOf(models[role]) ?? levels[role];
  }
  if (solo) for (const role of ROLES) { roles[role] = roles.lead; levels[role] = levels.lead; models[role] = models.lead ?? null; }
  return { ...team, roles, levels, models, choice };
}

/**
 * 이 말로 배정이 달라져야 하면 새 배정, 아니면 null. 직접 지정한 값은 fill이 남긴다.
 * 자동 추천은 말마다 작업을 다시 본다. 분명하지 않으면 앞의 작업을 잇지 않고 균형 표로 돌아간다.
 * 균형 있게는 표가 고정이다. 가벼운 만들기인지만 보고, 분명하지 않으면 앞의 판단을 잇는다.
 */
export function retask<T extends Team>(team: T, solo: boolean, catalog: Catalog, text: string): T | null {
  const { choice } = team;
  if (!choice) return null;
  const heard = choice.mode === "auto" || choice.mode === "balanced" ? classify(text, solo) : null;
  const seen = choice.task ?? (choice.mode === "auto" ? heard : heard ?? choice.seen);
  const empty = (solo ? (["lead"] as Role[]) : ROLES).some((role) => !team.models?.[role]);
  return seen === choice.seen && !empty ? null : fill({ ...team, choice: { ...choice, seen } }, solo, catalog);
}

// ── 화면에서 고치기. 직접 고른 것은 fixed에 적고, 추천으로 돌리면 지운다. ──

const seats = (role: Role, solo: boolean) => (solo ? ROLES : [role]);
const mark = (team: Team, role: Role, add: Fix[], drop: Fix[] = []): Team["choice"] => {
  if (!team.choice) return team.choice;
  const left = (team.choice.fixed[role] ?? []).filter((f) => !drop.includes(f) && !add.includes(f));
  return { ...team.choice, fixed: { ...team.choice.fixed, [role]: [...left, ...add] } };
};
const put = <T,>(record: Partial<Record<Role, T>> | undefined, role: Role, solo: boolean, value: T) =>
  ({ ...record, ...Object.fromEntries(seats(role, solo).map((r) => [r, value])) }) as Record<Role, T>;

/** 역할의 AI를 직접 고른다. 고른 모델은 앞의 AI의 것이라 지운다. */
export const fixAi = (team: Team, role: Role, ai: Ai, solo = false): Team =>
  ({ ...team, roles: put(team.roles, role, solo, ai), models: put(team.models, role, solo, null), choice: mark(team, role, ["ai"], ["model"]) });
/** 모델을 직접 고른다. null이면 모델만 추천으로 돌린다. */
export const fixModel = (team: Team, role: Role, id: string | null, solo = false): Team => ({
  ...team, models: put(team.models, role, solo, id), choice: mark(team, role, id ? ["model"] : [], id ? [] : ["model"]),
  // 제미나이는 모델마다 추론 수준이 정해져 있다. 추론 수준이 모델을 따라간다.
  levels: levelOf(id) && team.roles[role] === "gemini" ? put(team.levels, role, solo, levelOf(id)!) : team.levels,
});
export const fixLevel = (team: Team, role: Role, level: Level | null, solo = false): Team =>
  ({ ...team, levels: level ? put(team.levels, role, solo, level) : team.levels, choice: mark(team, role, level ? ["level"] : [], level ? [] : ["level"]) });
/** 추천 방식을 고른다. 직접 지정한 값은 남긴다. 추천 방식이 없던 방에서는 직접 고른 모델이 있는 역할만 지정한 것으로 본다. */
export function setMode(team: Team, mode: Mode): Team {
  if (team.choice) return { ...team, choice: { ...team.choice, mode } };
  const fixed = Object.fromEntries(ROLES.filter((r) => team.models?.[r]).map((r) => [r, ["ai", "model", "level"] as Fix[]]));
  return { ...team, models: Object.fromEntries(ROLES.map((r) => [r, pinModel(team.roles[r], team.models?.[r])])), choice: { ...newChoice(mode), fixed } };
}
export const setTask = (team: Team, task: Task | null): Team => (team.choice ? { ...team, choice: { ...team.choice, task, seen: task } } : team);
/** 직접 지정을 모두 풀고 추천으로 돌린다. */
export const release = (team: Team): Team => ({ ...team, choice: newChoice(team.choice?.mode) });
/** 그 AI를 직접 지정한 역할. 추천 방식이 없는 방의 배정은 모두 직접 지정이다. */
export const heldBy = (team: Team, ai: Ai, solo = false): Role[] =>
  (solo ? (["lead"] as Role[]) : ROLES).filter((r) => team.roles[r] === ai && (!team.choice || team.choice.fixed[r]?.some((f) => f !== "level")));
/** AI 하나를 끈다. 그 AI의 지정은 풀고 남은 AI로 채운다. 마지막 하나는 끌 수 없다. */
export function dropAi(team: Team, ai: Ai, solo = false): Team {
  const ais = team.ais.filter((a) => a !== ai);
  if (!ais.length) return team;
  const next = heldBy(team, ai, solo).reduce<Team>((t, r) => ({ ...t, models: put(t.models, r, solo, null), choice: mark(t, r, [], ["ai", "model"]) }), team);
  if (next.choice) return { ...next, ais };
  const spare = balancedRoles(ais);
  return { ...next, ais, roles: Object.fromEntries(ROLES.map((r) => [r, team.roles[r] === ai ? spare[r] : team.roles[r]])) as Team["roles"] };
}
export const addAi = (team: Team, ai: Ai): Team => ({ ...team, ais: AIS.filter((a) => a === ai || team.ais.includes(a)) });
/** 새 방의 팀. */
export const newTeam = (ais: Ai[], choice: Choice): Team => {
  const on: Ai[] = ais.length ? ais : ["claude"];
  const level = (v: Level) => Object.fromEntries(ROLES.map((r) => [r, v])) as Team["levels"];
  return { ais, roles: balancedRoles(on), levels: level("high"), models: {}, choice };
};

/** 다른 회사의 검토가 없는 팀. 만든 쪽과 검토하는 쪽의 회사가 같다. */
export const sameCompany = (team: Pick<Team, "roles">) => team.roles.build === team.roles.review;

// ── 실행 직전의 확인 ──

/** 앱이 이미 아는 연결 상태와 사용량. 모르면 비어 있다. */
export type Known = { statuses?: Partial<Statuses>; usage?: UsageMap };
export type Reason = "offline" | "off" | "list" | "model" | "limit" | "level";
export type Issue = { reason: Reason; ai: Ai; label: string; level: Level };
export type Option = { ai: Ai; model: string; level: Level };

const offline = (ai: Ai, { statuses }: Known) => !!statuses?.[ai] && statuses[ai] !== "ok";
const nameOf = (id: string, ai: Ai, catalog: Catalog) => catalog[ai].find((m) => m.id === id)?.name.replace(/\s*\([^)]*\)$/, "") ?? id;

/** 그 역할을 지금 띄울 수 있는지. 띄울 수 있으면 넘길 모델, 아니면 까닭. */
export function check(team: Team, solo: boolean, role: Role, catalog: Catalog, known: Known): { model: string } | { issue: Issue } {
  const ai = team.roles[role];
  const level = team.levels[role];
  const no = (reason: Reason, label = ""): { issue: Issue } => ({ issue: { reason, ai, label, level } });
  const list = catalog[ai];
  let id = pinModel(ai, team.models?.[role]);
  if (offline(ai, known)) return no("offline");
  if (!id && team.choice) {
    const { families } = wantOf(team.ais, solo, role, team.choice, solo && !(team.choice.fixed.lead ?? []).some((f) => f !== "level") ? undefined : ai, team.roles.build);
    const label = families.map(familyName).join(", ");
    if (!families.some((f) => team.ais.includes(FAMILY_AI[f]))) return no("off", label);
    if (!list.length) return no("list");
    return no(families.some((f) => latest(f, catalog).length) ? "level" : "model", label);
  }
  if (!list.length) return no("list");
  // 추천 방식이 없는 방에서 비어 있는 모델은 예전 그대로 그 AI의 주력 모델이다.
  if (!id) id = recommend(ai, catalog, level);
  // 제미나이의 옛 저장값에는 추론 수준이 붙지 않은 줄 이름이 있다.
  if (id && ai === "gemini" && !levelOf(id) && list.some((m) => m.id.startsWith(`${id}-`))) id = `${id}-${level}`;
  if (!id) return no("model");
  const own = ai === "gemini" ? levelOf(id) : null;
  const found = list.find((m) => m.id === id);
  if (!found) return no(own && list.some((m) => m.id.replace(/-[a-z]+$/, "") === id!.replace(/-[a-z]+$/, "") && levelOf(m.id)) ? "level" : "model", nameOf(id, ai, catalog));
  if (!fits(found, level)) return no("level", nameOf(id, ai, catalog));
  if (exhausted(known.usage?.[ai], id)) return no("limit", nameOf(id, ai, catalog));
  return { model: id };
}

const near = (level: Level) => [...LEVELS].sort((a, b) => Math.abs(LEVELS.indexOf(a) - LEVELS.indexOf(level)) - Math.abs(LEVELS.indexOf(b) - LEVELS.indexOf(level)) || LEVELS.indexOf(a) - LEVELS.indexOf(b));

/** 대신 쓸 수 있는 것. 그 방에서 켜고 연결된 AI의 목록에서만 고르고, 한도를 다 쓴 것은 뺀다. 같은 회사가 먼저다. skip은 이번에 거절된 것이다. */
export function options(team: Team, solo: boolean, role: Role, catalog: Catalog, known: Known, issue: Issue, skip: (ai: Ai, model: string) => boolean = () => false): Option[] {
  const seat = seatOf(role, solo);
  const task = team.choice?.seen;
  const out: Option[] = [];
  const add = (ai: Ai, m: ModelOption, level: Level) => {
    if (skip(ai, m.id) || exhausted(known.usage?.[ai], m.id) || out.some((o) => o.model === m.id && o.level === level)) return false;
    out.push({ ai, model: m.id, level });
    return true;
  };
  for (const ai of [issue.ai, ...AIS.filter((a) => a !== issue.ai && team.ais.includes(a))]) {
    if (offline(ai, known) || !catalog[ai].length) continue;
    const saved = ai === issue.ai && team.models?.[role] ? familyOf(team.models[role]!) : null;
    const wanted = team.choice ? wantOf(team.ais, solo, role, team.choice, ai, team.roles.build).families : [];
    const special = solo && (task === "tough" || task === "saver") ? [BALANCED[ai][task]] : [];
    const families = [...new Set([saved, ...wanted, ...special, BALANCED[ai][seat], ...LIGHT[ai], ...TOP[ai]])]
      .filter((f): f is Family => !!f && FAMILY_AI[f] === ai);
    let left = ai === issue.ai ? 3 : 2;
    for (const f of families) {
      if (left <= 0) break;
      const models = latest(f, catalog);
      // 추론 수준이 맞지 않을 때는 같은 모델의 다른 수준을 모두 보인다.
      const levels = near(issue.level).filter((l) => models.some((m) => fits(m, l)));
      for (const l of issue.reason === "level" && ai === issue.ai && f === families[0] ? levels : levels.slice(0, 1)) {
        if (add(ai, models.find((m) => fits(m, l))!, l)) left--;
      }
    }
  }
  return out;
}

/** 확인받은 대안을 그 역할에 적용한다. */
export function apply<T extends Team>(team: T, role: Role, { ai, model, level }: Option, solo: boolean): T {
  return { ...team, roles: put(team.roles, role, solo, ai), models: put(team.models, role, solo, model), levels: put(team.levels, role, solo, level) };
}

/** 저장할 수 있는 추천 방식인지. 뒤쪽(store.rs의 choice_text)과 같은 규칙이다. */
export function validChoice(choice: Choice | null | undefined): boolean {
  if (!choice) return true;
  const task = (t: Task | null) => t === null || [...TEAM_TASKS, ...SOLO_TASKS].includes(t);
  return MODES.includes(choice.mode) && task(choice.task) && task(choice.seen)
    && Object.entries(choice.fixed).every(([role, items]) => ROLES.includes(role as Role) && items.every((f) => ["ai", "model", "level"].includes(f)));
}
