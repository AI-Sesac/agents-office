import { describe, expect, it } from "vitest";
import { EMPTY, modelName, parseAgyModels, parseCodexModels, recommend, resolveModel, type Catalog } from "./models";

// 실제 출력에서 필요한 칸만 남긴 것(codex-cli 0.169.1의 `debug models --bundled`, agy 1.5.19의 `models`).
const CODEX = JSON.stringify({ models: [
  { slug: "gpt-6.2-sol", display_name: "GPT-6.2-Sol", visibility: "list", priority: 1 },
  { slug: "gpt-6.2-astra", display_name: "GPT-6.2-Astra", visibility: "list", priority: 2 },
  { slug: "gpt-6-astra", display_name: "GPT-6-Astra", visibility: "list", priority: 5 },
  { slug: "gpt-6.1-sol", display_name: "GPT-6.1-Sol", visibility: "list", priority: 4 },
  { slug: "gpt-6.1-terra", display_name: "GPT-6.1 Terra", visibility: "list", priority: 3 },
  { slug: "gpt-6-luna", display_name: "GPT-6-Luna", visibility: "list", priority: 7 },
  { slug: "gpt-5.6-luna", display_name: "GPT-5.6-Luna", visibility: "list", priority: 10 },
  { slug: "gpt-daybreak-red-latest", display_name: "Daybreak Red", visibility: "hide", priority: 12 },
  { slug: "codex-auto-review", display_name: "Codex Auto Review", visibility: "hide", priority: 43 },
] });
const AGY = "Fetching available models...\ngemini-4-hydrogen-high\tGemini 4 Hydrogen (High)\ngemini-4-hydrogen-xhigh\tGemini 4 Hydrogen (XHigh)\ngemini-4-hydrogen-medium\tGemini 4 Hydrogen (Medium)\ngemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)\ngemini-3.8-flash-high\tGemini 3.8 Flash (High)\ngemini-3.8-flash-medium\tGemini 3.8 Flash (Medium)\ngemini-3.8-flash-low\tGemini 3.8 Flash (Low)\nclaude-sonnet-4-6\tClaude Sonnet 4.6 (Thinking)\ngpt-oss-120b-medium\tGPT-OSS 120B (Medium)\n";
const g = parseAgyModels(AGY);
const catalog: Catalog = { ...EMPTY, codex: parseCodexModels(CODEX), gemini: g.models, variants: g.variants };

describe("모델 목록 읽기", () => {
  it("코덱스: 보이는 모델만, 추천 순서대로", () => {
    expect(catalog.codex.map((m) => m.id)).toEqual(["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-terra", "gpt-6.1-sol", "gpt-6-astra", "gpt-6-luna", "gpt-5.6-luna"]);
    expect(parseCodexModels("깨진 것")).toEqual([]);
  });
  it("제미나이: 제미나이 모델만, 추론 단계를 떼어 묶는다", () => {
    expect(catalog.gemini).toEqual([{ id: "gemini-4-hydrogen", name: "Gemini 4 Hydrogen" }, { id: "gemini-3.8-flash", name: "Gemini 3.8 Flash" }]);
    expect(catalog.variants.length).toBe(7);
  });
});

describe("모델 추천", () => {
  it("생각 깊이에 맞춰 그 회사가 나눠 둔 모델을 고른다", () => {
    const rec = (ai: "claude" | "codex" | "gemini") => (["fast", "normal", "deep"] as const).map((l) => recommend(ai, l, catalog));
    expect(rec("claude")).toEqual(["sonnet", "opus", "opus"]);
    expect(rec("codex")).toEqual(["gpt-6-luna", "gpt-6.2-sol", "gpt-6.2-sol"]);
    expect(rec("gemini")).toEqual(["gemini-3.8-flash", "gemini-4-hydrogen", "gemini-4-hydrogen"]);
  });
  it("가장 비싼 줄은 추천하지 않는다", () => {
    for (const ai of ["claude", "codex", "gemini"] as const) for (const l of ["fast", "normal", "deep"] as const) expect(recommend(ai, l, catalog)).not.toMatch(/fable|astra/);
  });
  it("목록을 모르면 모델을 정하지 않는다", () => {
    expect(recommend("codex", "deep", EMPTY)).toBeNull();
    expect(resolveModel("gemini", "deep", null, EMPTY)).toBeNull();
    expect(recommend("claude", "deep", EMPTY)).toBe("opus");
  });
  it("사용자가 고른 모델이 추천보다 앞선다", () => {
    expect(resolveModel("claude", "deep", "fable", catalog)).toBe("fable");
    expect(resolveModel("codex", "fast", "gpt-6.2-astra", catalog)).toBe("gpt-6.2-astra");
    expect(resolveModel("codex", "normal", null, catalog)).toBe("gpt-6.2-sol");
    expect(resolveModel("codex", "normal", "", catalog)).toBe("gpt-6.2-sol");
  });
  it("제미나이는 모델 이름에 추론 단계를 붙여 넘긴다", () => {
    expect(resolveModel("gemini", "fast", null, catalog)).toBe("gemini-3.8-flash-low");
    expect(resolveModel("gemini", "deep", null, catalog)).toBe("gemini-4-hydrogen-high");
    expect(resolveModel("gemini", "normal", "gemini-3.8-flash", catalog)).toBe("gemini-3.8-flash-medium");
  });
  it("화면에는 모델의 이름을 보인다", () => {
    expect(modelName("codex", "gpt-6.2-sol", catalog)).toBe("GPT-6.2-Sol");
    expect(modelName("claude", "opus", catalog)).toBe("Opus");
    expect(modelName("codex", "모르는-모델", catalog)).toBe("모르는-모델");
  });
});
