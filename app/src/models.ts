import type { Backend } from "./backend";
import type { Ai, Level } from "./roles";

/**
 * 모델 고르기. (docs/기획서.md 6.3.1, docs/기술명세.md 4.4)
 * - 기본은 앱의 추천이다. 그 회사가 일상 작업에 쓰라고 둔 주력 모델을 고른다(opus, sol, hydrogen).
 * - 더 가벼운 줄(sonnet, haiku, luna, flash, argon)과 가장 비싼 줄(fable, astra, carbon, neon)은 추천하지 않는다. 사용자가 역할 화면에서 직접 골라야 쓴다.
 * - 모델 이름은 자주 바뀐다. 코덱스와 제미나이는 CLI에 목록을 물어 그 안에서 고른다.
 */
/** note는 그 모델이 어떤 일에 맞는지 한 줄. 역할 화면의 목록에 이름과 함께 보인다. */
export type ModelOption = { id: string; name: string; note?: string };
/** AI마다 고를 수 있는 모델. */
export type Catalog = Record<Ai, ModelOption[]>;

// 클로드는 목록을 내는 명령이 없어 별칭을 적어 둔다. 설명은 공식 앱의 모델 고르기에 적힌 것을 옮겼다.
const CLAUDE: ModelOption[] = [
  { id: "opus", name: "Opus", note: "복잡한 작업과 일상 업무" },
  { id: "fable", name: "Fable", note: "최고 난도 작업" },
  { id: "sonnet", name: "Sonnet", note: "단순 작업에 효율적" },
  { id: "haiku", name: "Haiku", note: "빠른 응답" },
];
export const EMPTY: Catalog = { claude: CLAUDE, codex: [], gemini: [] };
const ORDER: Level[] = ["low", "medium", "high", "xhigh", "max"];
const LEVEL = /-(low|medium|high|xhigh|max)$/;

// 코덱스의 설명은 CLI가 영어로 준다. 줄 이름으로 우리말 한 줄을 붙이고, 모르는 줄은 CLI의 설명을 그대로 보인다.
const CODEX_NOTE: [RegExp, string][] = [
  [/sol/, "코딩과 일상 업무의 주력"],
  [/astra/, "복잡한 전문 작업용 최상위 모델"],
  [/luna/, "간단한 작업용, 빠르고 저렴"],
  [/terra/, "화면 인식과 컴퓨터 조작에 특화"],
];
function codexNote(slug: string, description: string): string {
  const base = CODEX_NOTE.find(([re]) => re.test(slug))?.[1] ?? description.replace(/\.$/, "");
  return /^previous generation/i.test(description) ? `${base} (이전 세대)` : /^legacy/i.test(description) ? `${base} (구형)` : base;
}

/** `codex debug models --bundled`의 출력에서 고를 수 있는 모델을 추천 순서(priority)대로 뽑는다. */
export function parseCodexModels(json: string): ModelOption[] {
  try {
    const d = JSON.parse(json);
    const list: any[] = Array.isArray(d) ? d : (d.models ?? []);
    return list
      .filter((m) => m && typeof m.slug === "string" && m.visibility === "list")
      .sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999))
      .map((m) => ({ id: m.slug, name: String(m.display_name ?? m.slug), note: codexNote(m.slug, String(m.description ?? "")) }));
  } catch {
    return [];
  }
}

// 제미나이는 CLI가 설명을 주지 않는다. 줄 이름으로 붙인다(Gemini 4의 구분: carbon 최상위, neon 프런티어급, hydrogen 일상 효율, argon 속도·토큰 효율).
const GEMINI_NOTE: [RegExp, string][] = [
  [/carbon/, "최상위 추론 모델"],
  [/neon/, "고속 최상위급 모델"],
  [/hydrogen/, "일상 코딩과 에이전트 작업용 효율 모델"],
  [/argon/, "속도와 토큰 효율 중시"],
  [/flash/, "빠르고 가벼운 작업용"],
];
/** 제미나이에서 추천하지 않는 줄: 가장 비싼 쪽(carbon, neon)과 가벼운 쪽(flash, argon). */
const GEMINI_SKIP = /carbon|neon|flash|argon/;

/**
 * `agy models`의 출력에서 제미나이 모델을 뽑는다.
 * 제미나이는 모델마다 추론 수준이 정해져 있다(이름 끝의 -high 등, 보이는 이름의 "(High)"). 그래서 하나하나를 그대로 고르게 한다.
 */
export function parseAgyModels(text: string): ModelOption[] {
  const out: ModelOption[] = [];
  for (const line of text.split("\n")) {
    const [id, label] = line.split("\t").map((s) => s?.trim());
    if (!id || !/^gemini-/.test(id)) continue;
    out.push({ id, name: label || id, note: GEMINI_NOTE.find(([re]) => re.test(id))?.[1] });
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
  if (ai === "claude") return "opus";
  const pick = (test: (id: string) => boolean) => catalog[ai].find((m) => test(m.id))?.id ?? null;
  // 코덱스: sol이 코딩과 일상 작업의 주력이다.
  if (ai === "codex") return pick((id) => /sol/.test(id));
  // 제미나이: hydrogen이 일상 작업의 주력이다. 없으면 가장 비싼 쪽과 가벼운 쪽을 뺀 첫 번째 줄.
  const main = pick((id) => /hydrogen/.test(id)) ?? pick((id) => !GEMINI_SKIP.test(id));
  return main && atLevel(family(main), level, catalog);
}

/** 제미나이의 한 줄(family)에서 level에 맞는 모델. 그 수준이 없으면 가까운 아래 것, 그것도 없으면 있는 것 가운데 가장 낮은 것. */
function atLevel(fam: string, level: Level, catalog: Catalog): string | null {
  const has = (l: Level) => catalog.gemini.some((m) => m.id === `${fam}-${l}`);
  const best = ORDER.slice(0, ORDER.indexOf(level) + 1).reverse().find(has) ?? ORDER.find(has);
  return best ? `${fam}-${best}` : null;
}

/** CLI에 넘길 모델 이름. chosen은 사용자가 직접 고른 것이다. */
export function resolveModel(ai: Ai, level: Level, chosen: string | null | undefined, catalog: Catalog): string | null {
  if (!chosen) return recommend(ai, catalog, level);
  if (ai !== "gemini" || catalog.gemini.some((m) => m.id === chosen)) return chosen;
  // 추론 수준이 붙지 않은 줄 이름이 저장돼 있으면 그 줄에서 level에 맞는 것을 고른다.
  return atLevel(family(chosen), level, catalog) ?? chosen;
}

/** 화면에 보일 모델 이름. */
export function modelName(ai: Ai, id: string | null, catalog: Catalog): string {
  return (id && catalog[ai].find((m) => m.id === id)?.name) || id || "";
}

/** 각 CLI에 모델 목록을 묻는다. AI를 부르지 않는다. 실패하면 그 AI의 목록은 비어 있고, 모델을 지정하지 않게 된다. */
export async function loadCatalog(backend: Backend): Promise<Catalog> {
  const ask = async (cmd: string, args: string[]) => {
    const lines: string[] = [];
    try {
      await backend.runCli({ runId: `models-${cmd}-${crypto.randomUUID()}`, cmd, args, prompt: "" }, (l) => lines.push(l));
    } catch {
      // 깔려 있지 않거나 실패했다. 받은 만큼만 쓴다.
    }
    return lines.join("\n");
  };
  const [codex, agy] = await Promise.all([ask("codex", ["debug", "models", "--bundled"]), ask("agy", ["models"])]);
  return { claude: CLAUDE, codex: parseCodexModels(codex), gemini: parseAgyModels(agy) };
}
