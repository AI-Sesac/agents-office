import type { Backend } from "./backend";
import type { Ai, Level } from "./roles";

/**
 * 모델 고르기. (docs/기획서.md 6.3.1, docs/기술명세.md 4.4)
 * - 기본은 앱의 추천이다. 생각 깊이에 맞춰 그 회사가 용도별로 나눠 둔 모델 가운데 하나를 고른다.
 * - 가장 비싼 줄(클로드의 fable, 코덱스의 astra)은 추천하지 않는다. 사용자가 역할 화면에서 직접 골라야 쓴다.
 * - 모델 이름은 자주 바뀐다. 코덱스와 제미나이는 CLI에 목록을 물어 그 안에서 고른다.
 */
export type ModelOption = { id: string; name: string };
/** AI마다 고를 수 있는 모델. variants는 제미나이처럼 이름에 추론 단계가 붙는 모델의 전체 이름들이다. */
export type Catalog = Record<Ai, ModelOption[]> & { variants: string[] };

const CLAUDE: ModelOption[] = [
  { id: "haiku", name: "Haiku" },
  { id: "sonnet", name: "Sonnet" },
  { id: "opus", name: "Opus" },
  { id: "fable", name: "Fable" },
];
export const EMPTY: Catalog = { claude: CLAUDE, codex: [], gemini: [], variants: [] };
const EFFORT: Record<Level, string> = { fast: "low", normal: "medium", deep: "high" };

/** `codex debug models --bundled`의 출력에서 고를 수 있는 모델을 추천 순서(priority)대로 뽑는다. */
export function parseCodexModels(json: string): ModelOption[] {
  try {
    const d = JSON.parse(json);
    const list: any[] = Array.isArray(d) ? d : (d.models ?? []);
    return list
      .filter((m) => m && typeof m.slug === "string" && m.visibility === "list")
      .sort((a, b) => (a.priority ?? 999) - (b.priority ?? 999))
      .map((m) => ({ id: m.slug, name: String(m.display_name ?? m.slug) }));
  } catch {
    return [];
  }
}

/** `agy models`의 출력에서 제미나이 모델을 뽑는다. 이름 끝의 추론 단계(-low 등)를 떼어 한 줄로 묶는다. */
export function parseAgyModels(text: string): { models: ModelOption[]; variants: string[] } {
  const models: ModelOption[] = [];
  const variants: string[] = [];
  for (const line of text.split("\n")) {
    const [id, label] = line.split("\t").map((s) => s?.trim());
    if (!id || !/^gemini-/.test(id)) continue;
    variants.push(id);
    const family = id.replace(/-(low|medium|high|xhigh|max)$/, "");
    if (!models.some((m) => m.id === family)) models.push({ id: family, name: (label ?? family).replace(/\s*\([^)]*\)\s*$/, "") });
  }
  return { models, variants };
}

/** 그 AI에서 생각 깊이에 맞는 추천 모델. 목록을 모르면 null(그 CLI의 기본을 쓴다). */
export function recommend(ai: Ai, level: Level, catalog: Catalog): string | null {
  if (ai === "claude") return level === "fast" ? "sonnet" : "opus";
  const list = catalog[ai];
  const pick = (test: (id: string) => boolean) => list.find((m) => test(m.id))?.id ?? null;
  if (ai === "codex") {
    // luna: 쉬운 일에 빠르고 싼 모델. sol: 코딩과 일상 작업의 주력. astra(가장 유능하고 비싼 줄)는 추천하지 않는다.
    const sol = pick((id) => /sol/.test(id));
    return level === "fast" ? (pick((id) => /luna/.test(id)) ?? sol) : sol;
  }
  // gemini. flash: 가벼운 모델. 그 밖의 첫 번째가 주력이다.
  const main = pick((id) => !/flash/.test(id));
  return level === "fast" ? (pick((id) => /flash/.test(id)) ?? main) : main;
}

/** CLI에 넘길 모델 이름. chosen은 사용자가 직접 고른 것이다. */
export function resolveModel(ai: Ai, level: Level, chosen: string | null | undefined, catalog: Catalog): string | null {
  const id = chosen || recommend(ai, level, catalog);
  if (!id) return null;
  // 제미나이는 모델 이름에 추론 단계가 붙는다.
  const variant = `${id}-${EFFORT[level]}`;
  return ai === "gemini" && catalog.variants.includes(variant) ? variant : id;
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
  const gemini = parseAgyModels(agy);
  return { claude: CLAUDE, codex: parseCodexModels(codex), gemini: gemini.models, variants: gemini.variants };
}
