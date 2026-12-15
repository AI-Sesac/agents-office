import { tr } from "./i18n/lang";
import type { Backend } from "./backend";
import { AI_CMD, LEVEL_NAME, type Ai, type Level, type Role } from "./roles";
import type { Room } from "./rooms";
import { claudePlan } from "./usage";

/**
 * 모델 고르기. (docs/기획서.md 6.3.1, docs/기술명세.md 4.4)
 * - 기본은 앱의 추천이다. 그 회사가 일상 작업에 쓰라고 둔 주력 모델을 고른다(Opus, sol, hydrogen).
 * - 더 가벼운 줄(sonnet, haiku, luna, flash, argon)과 가장 비싼 줄(fable, astra, carbon, neon)은 추천하지 않는다. 사용자가 역할 화면에서 직접 골라야 쓴다.
 * - 모델 이름은 자주 바뀐다. 코덱스와 제미나이는 CLI에 목록을 물어 그 안에서 고른다.
 * - 목록은 이 계정으로 쓸 수 있는 것과 맞춰 보인다. 코덱스는 계정의 목록과 비교하고(`usableCodex`), 클로드는 CLI가 알려 주는 줄과 비교한다(`usableClaude`). 제미나이는 CLI가 계정의 목록을 준다.
 *   그래도 실제로 불렀다가 거절된 모델은 기억해 목록에서 빼고(`refuseModel`, `without`), 그 턴은 남은 것 가운데 추천으로 다시 보낸다(`nextModel`).
 * - 코덱스는 이 계정으로 쓸 수 있는 모델만 보인다(`usableCodex`). 주력 줄을 쓸 수 없는 계정(무료)에서는 쓸 수 있는 것 가운데 첫째를 추천한다.
 */
/** note는 그 모델이 어떤 일에 맞는지 한 줄. 역할 화면의 목록에 이름과 함께 보인다. */
export type ModelOption = { id: string; name: string; note?: string };
/** AI마다 고를 수 있는 모델. */
export type Catalog = Record<Ai, ModelOption[]>;

// 클로드는 목록을 내는 명령이 없어 앱에 적어 둔다. 줄마다 최신 판과 바로 앞 판이다. 설명은 공식 앱의 모델 고르기에 적힌 것을 옮겼다.
// 모두 정확한 모델 이름으로 넘겨 판을 고정한다. 별칭(opus 등)은 쓰지 않는다: CLI가 별칭을 새 모델로 옮기면 화면에 보이는 판과 실제로 도는 판이 어긋난다.
// 새 모델이 나와도 앱의 목록을 고치기 전에는 여기 적힌 판으로 돈다(2026-12-07, 대표님 결정). 여덟 이름 모두 CLI 2.1.337에서 실제로 불러 확인했다.
// 이 구독으로 쓸 수 없거나 없어진 모델이면 모델 없이 한 번 더 띄운다(talk.ts).
const CLAUDE: ModelOption[] = [
  { id: "claude-opus-5-5", name: "Opus 5.5", get note() { return tr().model.opus; } },
  { id: "claude-fable-5-2", name: "Fable 5.2", get note() { return tr().model.fable; } },
  { id: "claude-sonnet-5-5", name: "Sonnet 5.5", get note() { return tr().model.sonnet; } },
  { id: "claude-haiku-5-5", name: "Haiku 5.5", get note() { return tr().model.haiku; } },
  { id: "claude-opus-5", name: "Opus 5", get note() { const t = tr().model; return t.previous(t.opus); } },
  { id: "claude-fable-5-1", name: "Fable 5.1", get note() { const t = tr().model; return t.previous(t.fable); } },
  { id: "claude-sonnet-5", name: "Sonnet 5", get note() { const t = tr().model; return t.previous(t.sonnet); } },
  { id: "claude-haiku-4-5", name: "Haiku 4.5", get note() { const t = tr().model; return t.previous(t.haiku); } },
];
/** 전에는 클로드의 모델을 별칭으로 저장했다. 저장된 별칭은 판을 고정하던 때의 최신 판으로 읽는다. */
const CLAUDE_ALIAS: Record<string, string> = { opus: "claude-opus-5-5", fable: "claude-fable-5-2", sonnet: "claude-sonnet-5-5", haiku: "claude-haiku-5-5" };
/** 모델 이름의 줄. claude-opus-5-5 → opus. */
const lineOf = (id: string) => /^claude-([a-z]+)/.exec(id)?.[1] ?? "";
const CLAUDE_LINES = ["opus", "fable", "sonnet", "haiku"];

/**
 * `claude -p "/model"`의 글에서 이 계정으로 고를 수 있는 줄을 읽는다. AI를 부르지 않는 명령이다.
 * "Usage: /model <name>. Available: sonnet, opus, haiku, fable, best, sonnet[1m], …, or a full model ID."
 * 읽지 못하면 null(거르지 않는다). Max 계정에서는 네 줄이 다 나온다. 다른 플랜에서 줄어드는지는 확인하지 못했다(2026-12-07).
 */
export function parseClaudeLines(text: string): string[] | null {
  const list = /Available:\s*([^\n]+)/.exec(text)?.[1];
  if (!list) return null;
  const names = list.split(",").map((s) => s.trim().toLowerCase());
  const lines = CLAUDE_LINES.filter((l) => names.includes(l));
  return lines.length > 0 ? lines : null;
}

/**
 * 클로드에서 고를 수 있는 모델: 앱에 적어 둔 것 가운데 이 계정의 줄(lines)에 드는 것.
 * 클로드는 쓸 수 있는 모델의 목록을 주지 않는다. 줄은 `/model`로 묻고, 판은 실제로 불렀다가 거절된 것을 기억해 뺀다(`without`). 다 빠지면 적어 둔 것을 그대로 쓴다.
 */
export function usableClaude(all: ModelOption[], lines: string[] | null): ModelOption[] {
  const ok = all.filter((m) => !lines || lines.includes(lineOf(m.id)));
  return ok.length > 0 ? ok : all;
}

/** 목록에서 거절된 모델을 뺀다. 다 빠지면 그대로 둔다. */
export function without(list: ModelOption[], refused: string[]): ModelOption[] {
  const ok = list.filter((m) => !refused.includes(m.id));
  return ok.length > 0 ? ok : list;
}

/** 거절된 모델을 기억하는 시간. 서버가 잠깐 거절한 것이 오래 남지 않게 한다. */
export const REFUSED_FOR_MS = 24 * 60 * 60 * 1000;
/**
 * 거절된 모델의 기록(JSON)에서 그 AI의 것을 읽는다. 표(stamp)가 바뀌었거나, 마지막 거절에서 하루가 지났으면 잊는다:
 * 플랜이나 계정의 목록이 바뀌면, 또는 서버가 잠깐 거절한 것이면 다시 될 수 있다. 표는 클로드는 플랜, 코덱스와 제미나이는 CLI가 준 계정의 목록이다.
 */
export function readRefused(raw: string | null | undefined, ai: Ai, stamp: string, now = Date.now()): string[] {
  try {
    const j = JSON.parse(raw ?? "")?.[ai];
    if (typeof j?.at !== "number" || now - j.at > REFUSED_FOR_MS) return [];
    return j?.stamp === stamp && Array.isArray(j.ids) ? j.ids.filter((x: unknown): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}
/** 거절된 모델 하나를 더한 기록(JSON). 다른 AI의 기록은 그대로 둔다. */
export function addRefused(raw: string | null | undefined, ai: Ai, stamp: string, id: string, now = Date.now()): string {
  let all: Record<string, unknown> = {};
  try {
    const j = JSON.parse(raw ?? "");
    if (j && typeof j === "object" && !Array.isArray(j)) all = j;
  } catch {
    // 깨진 기록은 버린다.
  }
  return JSON.stringify({ ...all, [ai]: { stamp, at: now, ids: [...new Set([...readRefused(raw, ai, stamp, now), id])] } });
}
const REFUSED_KEY = "office.models.refused";
/** 목록을 읽을 때 본 AI마다의 표. 거절된 모델을 이 표와 함께 적는다. */
const stamps: Record<Ai, string> = { claude: "", codex: "", gemini: "" };
function refusedNow(ai: Ai): string[] {
  try {
    return readRefused(localStorage.getItem(REFUSED_KEY), ai, stamps[ai]);
  } catch {
    return [];
  }
}
/** 이 계정으로 쓸 수 없다고 거절된 모델을 기억한다. 다음에 목록을 읽을 때 빠진다. */
export function refuseModel(ai: Ai, id: string) {
  try {
    localStorage.setItem(REFUSED_KEY, addRefused(localStorage.getItem(REFUSED_KEY), ai, stamps[ai], id));
  } catch {
    // 남기지 못해도 이번에는 다른 모델로 답했다.
  }
}

/**
 * 고른 모델이 거절됐을 때 대신 쓸 모델: 거절된 것(tried)을 뺀 목록에서의 추천. 더 고를 것이 없으면 null(거기서 멈춘다).
 * CLI의 기본에 바로 맡기지 않는 까닭: 클로드의 기본은 사용자 설정의 모델이라 가장 비싼 줄일 수 있고, 화면에 어느 모델로 답했는지 적을 수 없다.
 */
export function nextModel(ai: Ai, level: Level, tried: string[], catalog: Catalog): string | null {
  const rest = catalog[ai].filter((m) => !tried.includes(m.id));
  if (rest.length === 0) return null;
  const next = recommend(ai, { ...catalog, [ai]: rest }, level);
  return next && !tried.includes(next) ? next : null;
}

/** 저장된 모델 값을 지금의 이름으로. 클로드의 옛 별칭만 바뀌고 나머지는 그대로다. */
export function pinModel(ai: Ai, id: string | null | undefined): string | null {
  if (!id) return null;
  return ai === "claude" && Object.hasOwn(CLAUDE_ALIAS, id) ? CLAUDE_ALIAS[id] : id;
}
export const EMPTY: Catalog = { claude: CLAUDE, codex: [], gemini: [] };
const ORDER: Level[] = ["low", "medium", "high", "xhigh", "max"];
const LEVEL = /-(low|medium|high|xhigh|max)$/;

// 코덱스의 설명은 CLI가 영어로 준다. 줄 이름으로 우리말 한 줄을 붙이고, 모르는 줄은 CLI의 설명을 그대로 보인다.
const CODEX_NOTE = [
  [/sol/, "sol"],
  [/astra/, "astra"],
  [/luna/, "luna"],
  [/terra/, "terra"],
] as const;
function codexNote(slug: string, description: string): string {
  const t = tr().model;
  const key = CODEX_NOTE.find(([re]) => re.test(slug))?.[1];
  const base = key ? t[key] : description.replace(/\.$/, "");
  return /^previous generation/i.test(description) ? t.previous(base) : /^legacy/i.test(description) ? t.legacy(base) : base;
}

/** `codex debug models --bundled`의 출력에서 고를 수 있는 모델을 추천 순서(priority)대로 뽑는다. */
export function parseCodexModels(json: string): ModelOption[] {
  try {
    const d = JSON.parse(json);
    const list: any[] = Array.isArray(d) ? d : (d.models ?? []);
    return list
      .filter((m) => m && typeof m.slug === "string" && m.visibility === "list")
      .sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999))
      .map((m) => ({
        id: m.slug,
        name: String(m.display_name ?? m.slug),
        get note() { return codexNote(m.slug, String(m.description ?? "")); },
      }));
  } catch {
    return [];
  }
}

/**
 * 코덱스에서 고를 수 있는 모델: 실행 파일에 든 목록(bundled) 가운데 이 계정의 목록(live)에도 보이는 것.
 * 실행 파일의 목록은 계정을 가리지 않아, 무료 계정에서는 쓸 수 없는 모델(Sol, Astra)까지 나온다. 계정의 목록에는 다른 도구가 끼워 넣은 모델이 섞일 수 있다. 그래서 둘에 다 있는 것만 쓴다.
 * 계정의 목록을 읽지 못했거나(로그인 전, 오프라인) 겹치는 것이 없으면 실행 파일의 목록을 그대로 쓴다.
 */
export function usableCodex(bundled: ModelOption[], live: ModelOption[]): ModelOption[] {
  const ok = new Set(live.map((m) => m.id));
  const both = bundled.filter((m) => ok.has(m.id));
  return both.length > 0 ? both : bundled;
}

// 제미나이는 CLI가 설명을 주지 않는다. 줄 이름으로 붙인다(Gemini 4의 구분: carbon 최상위, neon 프런티어급, hydrogen 일상 효율, argon 속도·토큰 효율).
const GEMINI_NOTE = [
  [/carbon/, "carbon"],
  [/neon/, "neon"],
  [/hydrogen/, "hydrogen"],
  [/argon/, "argon"],
  [/flash/, "flash"],
] as const;
/** 제미나이에서 추천하지 않는 줄: 가장 비싼 쪽(carbon, neon)과 가벼운 쪽(flash, argon). */
const GEMINI_SKIP = /carbon|neon|flash|argon/;
/** 그 가운데 가장 비싼 쪽. 주력 줄을 쓸 수 없는 계정에서도 앱이 고르지 않는다. */
const GEMINI_TOP = /carbon|neon/;

/**
 * `agy models`의 출력에서 제미나이 모델을 뽑는다.
 * 제미나이는 모델마다 추론 수준이 정해져 있다(이름 끝의 -high 등, 보이는 이름의 "(High)"). 그래서 하나하나를 그대로 고르게 한다.
 */
export function parseAgyModels(text: string): ModelOption[] {
  const out: ModelOption[] = [];
  for (const line of text.split("\n")) {
    const [id, label] = line.split("\t").map((s) => s?.trim());
    if (!id || !/^gemini-/.test(id)) continue;
    const key = GEMINI_NOTE.find(([re]) => re.test(id))?.[1];
    out.push({ id, name: label || id, get note() { return key ? tr().model[key] : undefined; } });
  }
  return out;
}

/** 모델 이름에 붙은 추론 수준. 제미나이의 모델이 가진다. 없으면 null. */
export function levelOf(model: string | null | undefined): Level | null {
  return (LEVEL.exec(model ?? "")?.[1] as Level | undefined) ?? null;
}
const family = (id: string) => id.replace(LEVEL, "");

/**
 * 그 AI의 추천 모델. 목록을 모르면 null(그 CLI의 기본을 쓴다).
 * 제미나이는 모델에 추론 수준이 붙어 있어, 주력 줄에서 level에 맞는 것을 고른다.
 */
export function recommend(ai: Ai, catalog: Catalog, level: Level = "high"): string | null {
  const pick = (test: (id: string) => boolean) => catalog[ai].find((m) => test(m.id))?.id ?? null;
  // 클로드: Opus가 주력이다. 이 계정으로 Opus를 쓸 수 없으면 쓸 수 있는 것 가운데 첫째. 가장 비싼 줄(Fable)은 그때도 고르지 않는다.
  if (ai === "claude") return pick((id) => lineOf(id) === "opus") ?? pick((id) => lineOf(id) !== "fable");
  // 코덱스: sol이 코딩과 일상 작업의 주력이다. 이 계정으로 sol을 쓸 수 없으면(무료 계정) 쓸 수 있는 것 가운데 첫째. 가장 비싼 줄(astra)은 그때도 고르지 않는다.
  if (ai === "codex") return pick((id) => /sol/.test(id)) ?? pick((id) => !/astra/.test(id));
  // 제미나이: hydrogen이 일상 작업의 주력이다. 없으면 가장 비싼 쪽과 가벼운 쪽을 뺀 첫 번째 줄.
  // 그것도 없으면(이 계정으로 주력 줄을 쓸 수 없다) 쓸 수 있는 것 가운데 첫째. 가장 비싼 줄(carbon, neon)은 그때도 고르지 않는다.
  const main = pick((id) => /hydrogen/.test(id)) ?? pick((id) => !GEMINI_SKIP.test(id)) ?? pick((id) => !GEMINI_TOP.test(id));
  return main && atLevel(family(main), level, catalog);
}

/** 제미나이의 한 줄(family)에서 level에 맞는 모델. 그 수준이 없으면 가까운 아래 것, 그것도 없으면 있는 것 가운데 가장 낮은 것. */
function atLevel(fam: string, level: Level, catalog: Catalog): string | null {
  const has = (l: Level) => catalog.gemini.some((m) => m.id === `${fam}-${l}`);
  const best = ORDER.slice(0, ORDER.indexOf(level) + 1).reverse().find(has) ?? ORDER.find(has);
  return best ? `${fam}-${best}` : null;
}

/** CLI에 넘길 모델 이름. chosen은 사용자가 직접 고른 것이다. */
export function resolveModel(ai: Ai, level: Level, saved: string | null | undefined, catalog: Catalog): string | null {
  return shownModel(ai, saved, catalog, level) ?? recommend(ai, catalog, level);
}

/**
 * 모델 칸에 고른 것으로 보일 값이자 실제로 넘길 값. 고르지 않았으면 null(추천).
 * 고른 모델이 이 계정의 목록에 없으면(플랜이 바뀌었거나 거절됐다) 추천으로 돌아간다. 세 AI가 같다. 실제로 도는 것과 화면이 같아야 한다.
 * 제미나이는 그 전에 같은 줄에서 level에 맞는 모델을 찾는다(추론 수준이 붙지 않은 줄 이름으로 저장된 것, 그 수준만 목록에서 빠진 것). 그 줄이 통째로 없으면 추천이다.
 * 목록을 모르면 고른 것을 그대로 둔다.
 */
export function shownModel(ai: Ai, saved: string | null | undefined, catalog: Catalog, level: Level = "high"): string | null {
  const id = pinModel(ai, saved);
  if (!id) return null;
  if (catalog[ai].length === 0 || catalog[ai].some((m) => m.id === id)) return id;
  return ai === "gemini" ? atLevel(family(id), level, catalog) : null;
}

/** 역할 목록에 보일 모델과 추론 수준. 예: "Opus 5.5 (높음)". 제미나이는 모델에 추론 수준이 붙어 있어 그것을 따른다. */
export function roleDetail(room: Pick<Room, "roles" | "levels" | "models">, role: Role, catalog: Catalog): string {
  const ai = room.roles[role];
  const model = resolveModel(ai, room.levels[role], room.models?.[role], catalog);
  const level = LEVEL_NAME[(ai === "gemini" && levelOf(model)) || room.levels[role]];
  // 이름 끝에 붙은 "(High)" 같은 표시는 뗀다. 추론 수준은 우리말로 따로 적는다.
  const name = modelName(ai, model, catalog).replace(/\s*\([^)]*\)$/, "");
  return name ? `${name} (${level})` : tr().model.default(level);
}

/** 화면에 보일 모델 이름. */
export function modelName(ai: Ai, saved: string | null, catalog: Catalog): string {
  const id = pinModel(ai, saved);
  return (id && catalog[ai].find((m) => m.id === id)?.name) || id || "";
}

/** 목록이 달라진 AI. 계정이나 플랜이 바뀌었다는 표시로 쓴다(그 AI의 사용량을 다시 읽는다). */
export function changedAis(before: Catalog, after: Catalog): Ai[] {
  const ids = (c: Catalog, ai: Ai) => c[ai].map((m) => m.id).join(",");
  return (Object.keys(after) as Ai[]).filter((ai) => ids(before, ai) !== ids(after, ai));
}

/** CLI에 모델 목록을 묻는다. `retained`의 목록은 그대로 쓰고, 조회가 실패하면 해당 목록을 비운다. */
export async function loadCatalog(backend: Backend, retained: Partial<Catalog> = {}): Promise<Catalog> {
  const ask = async (ai: Ai, args: string[]) => {
    if (retained[ai]) return "";
    const cmd = AI_CMD[ai];
    const lines: string[] = [];
    try {
      await backend.runCli({ runId: `models-${cmd}-${crypto.randomUUID()}`, cmd, args, prompt: "" }, (l) => lines.push(l));
    } catch {
      // 깔려 있지 않거나 실패했다. 받은 만큼만 쓴다.
    }
    return lines.join("\n");
  };
  // 코덱스는 두 번 묻는다: 실행 파일에 든 목록(--bundled)과 이 계정의 목록. 둘에 다 있는 것만 쓴다(usableCodex).
  // 클로드는 고를 수 있는 줄(`/model`)과 플랜(`auth status`)을 묻는다. 둘 다 AI를 부르지 않는다. 권한은 읽기만으로 명시한다.
  // `--permission-prompts none`은 붙이지 않는다: 실제 앱 시험이 그 옵션으로 남은 AI 프로세스를 찾는다.
  const [codex, mine, agy, lines, auth] = await Promise.all([
    ask("codex", ["debug", "models", "--bundled"]),
    ask("codex", ["debug", "models"]),
    ask("gemini", ["models"]),
    ask("claude", ["-p", "/model", "--strict-mcp-config", "--permission-mode", "manual"]),
    ask("claude", ["auth", "status"]),
  ]);
  const account = parseCodexModels(mine);
  const gemini = parseAgyModels(agy);
  // 거절된 모델의 기록에 붙이는 표. 플랜이나 계정의 목록이 바뀌면 기록을 잊는다.
  if (!retained.claude) stamps.claude = claudePlan(auth) ?? "";
  if (!retained.codex) stamps.codex = account.map((m) => m.id).join(",");
  if (!retained.gemini) stamps.gemini = gemini.map((m) => m.id).join(",");
  return {
    claude: retained.claude ?? without(usableClaude(CLAUDE, parseClaudeLines(lines)), refusedNow("claude")),
    codex: retained.codex ?? without(usableCodex(parseCodexModels(codex), account), refusedNow("codex")),
    gemini: retained.gemini ?? without(gemini, refusedNow("gemini")),
  };
}
