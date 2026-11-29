import { describe, expect, it } from "vitest";
import { EMPTY, levelOf, modelName, parseAgyModels, parseCodexModels, recommend, resolveModel, type Catalog } from "./models";

// 실제 출력에서 필요한 칸만 남긴 것(codex-cli 0.169.1의 `debug models --bundled`, agy 1.5.19의 `models`).
const CODEX = JSON.stringify({ models: [
  { slug: "gpt-6.2-sol", display_name: "GPT-6.2-Sol", description: "Fast, go-to model for coding and everyday work.", visibility: "list", priority: 1 },
  { slug: "gpt-6.2-astra", display_name: "GPT-6.2-Astra", description: "Our most capable model for complex coding and professional work.", visibility: "list", priority: 2 },
  { slug: "gpt-6-astra", display_name: "GPT-6-Astra", description: "Previous generation model for complex coding and professional work.", visibility: "list", priority: 5 },
  { slug: "gpt-6.1-sol", display_name: "GPT-6.1-Sol", description: "Previous generation model for coding and everyday work.", visibility: "list", priority: 4 },
  { slug: "gpt-6.1-terra", display_name: "GPT-6.1 Terra", description: "Efficient model that excels at visual understanding and computer use.", visibility: "list", priority: 3 },
  { slug: "gpt-6-luna", display_name: "GPT-6-Luna", description: "Fast and affordable model for easier tasks.", visibility: "list", priority: 7 },
  { slug: "gpt-5.6-luna", display_name: "GPT-5.6-Luna", description: "Legacy fast model for simpler tasks.", visibility: "list", priority: 10 },
  { slug: "gpt-5.5", display_name: "GPT-5.5", description: "Legacy coding model.", visibility: "list", priority: 13 },
  { slug: "gpt-daybreak-red-latest", display_name: "Daybreak Red", visibility: "hide", priority: 12 },
  { slug: "codex-auto-review", display_name: "Codex Auto Review", visibility: "hide", priority: 43 },
] });
const AGY = "Fetching available models...\ngemini-4-hydrogen-high\tGemini 4 Hydrogen (High)\ngemini-4-hydrogen-xhigh\tGemini 4 Hydrogen (XHigh)\ngemini-4-hydrogen-medium\tGemini 4 Hydrogen (Medium)\ngemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)\ngemini-3.8-flash-high\tGemini 3.8 Flash (High)\ngemini-3.8-flash-medium\tGemini 3.8 Flash (Medium)\ngemini-3.8-flash-low\tGemini 3.8 Flash (Low)\nclaude-sonnet-4-6\tClaude Sonnet 4.6 (Thinking)\ngpt-oss-120b-medium\tGPT-OSS 120B (Medium)\n";
const catalog: Catalog = { ...EMPTY, codex: parseCodexModels(CODEX), gemini: parseAgyModels(AGY) };

describe("모델 목록 읽기", () => {
  it("코덱스: 보이는 모델만, 추천 순서대로", () => {
    expect(catalog.codex.map((m) => m.id)).toEqual(["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-terra", "gpt-6.1-sol", "gpt-6-astra", "gpt-6-luna", "gpt-5.6-luna", "gpt-5.5"]);
    expect(parseCodexModels("깨진 것")).toEqual([]);
  });
  it("제미나이: 제미나이 모델만, 추론 수준이 붙은 그대로", () => {
    expect(catalog.gemini.map((m) => `${m.id}=${m.name}`)).toEqual([
      "gemini-4-hydrogen-high=Gemini 4 Hydrogen (High)", "gemini-4-hydrogen-xhigh=Gemini 4 Hydrogen (XHigh)", "gemini-4-hydrogen-medium=Gemini 4 Hydrogen (Medium)", "gemini-4-hydrogen-low=Gemini 4 Hydrogen (Low)",
      "gemini-3.8-flash-high=Gemini 3.8 Flash (High)", "gemini-3.8-flash-medium=Gemini 3.8 Flash (Medium)", "gemini-3.8-flash-low=Gemini 3.8 Flash (Low)",
    ]);
    expect([levelOf("gemini-4-hydrogen-xhigh"), levelOf("gpt-6.2-sol"), levelOf(null)]).toEqual(["xhigh", null, null]);
  });
  it("모델마다 어떤 일에 맞는지 한 줄이 붙는다", () => {
    const note = (ai: "claude" | "codex" | "gemini", id: string) => catalog[ai].find((m) => m.id === id)?.note;
    expect([note("claude", "opus"), note("claude", "fable"), note("claude", "sonnet"), note("claude", "haiku")]).toEqual(["복잡한 작업과 일상 업무", "최고 난도 작업", "단순 작업에 효율적", "빠른 응답"]);
    expect(note("codex", "gpt-6.2-sol")).toBe("코딩과 일상 업무의 주력");
    expect(note("codex", "gpt-6.2-astra")).toBe("복잡한 전문 작업용 최상위 모델");
    expect(note("codex", "gpt-6-luna")).toBe("간단한 작업용, 빠르고 저렴");
    // 이전 세대와 옛 모델은 그렇게 적는다. 모르는 줄은 CLI의 설명을 그대로 보인다.
    expect(note("codex", "gpt-6.1-sol")).toBe("코딩과 일상 업무의 주력 (이전 세대)");
    expect(note("codex", "gpt-5.6-luna")).toBe("간단한 작업용, 빠르고 저렴 (구형)");
    expect(note("codex", "gpt-5.5")).toBe("Legacy coding model (구형)");
    expect(note("gemini", "gemini-3.8-flash-low")).toBe("빠르고 가벼운 작업용");
    expect(note("gemini", "gemini-4-hydrogen-high")).toBe("일상 코딩과 에이전트 작업용 효율 모델");
  });
});

describe("모델 추천", () => {
  it("그 회사의 주력 모델을 고른다. 제미나이는 추론 수준에 맞는 것", () => {
    expect([recommend("claude", catalog), recommend("codex", catalog)]).toEqual(["opus", "gpt-6.2-sol"]);
    expect([recommend("gemini", catalog, "medium"), recommend("gemini", catalog, "high")]).toEqual(["gemini-4-hydrogen-medium", "gemini-4-hydrogen-high"]);
  });
  it("제미나이: 더 비싼 줄이 목록 앞에 와도 hydrogen을 추천한다", () => {
    // 유료 계정에서 보일 것으로 아는 줄(carbon, neon, argon)을 앞에 둔 목록. 이 기기의 무료 계정에서는 보이지 않아 실제 출력은 아니다.
    const paid: Catalog = { ...EMPTY, gemini: parseAgyModels("gemini-4-carbon-high\tGemini 4 Carbon (High)\ngemini-4-neon-high\tGemini 4 Neon (High)\ngemini-4-argon-high\tGemini 4 Argon (High)\n" + AGY) };
    expect(recommend("gemini", paid, "high")).toBe("gemini-4-hydrogen-high");
    expect(paid.gemini.slice(0, 3).map((m) => m.note)).toEqual(["최상위 추론 모델", "고속 최상위급 모델", "속도와 토큰 효율 중시"]);
    // hydrogen이 없는 목록이면 비싼 쪽과 가벼운 쪽을 뺀 첫 줄. 그것도 없으면 정하지 않는다.
    const none: Catalog = { ...EMPTY, gemini: parseAgyModels("gemini-4-carbon-high\tGemini 4 Carbon (High)\ngemini-3.8-flash-low\tGemini 3.8 Flash (Low)\n") };
    expect(recommend("gemini", none, "high")).toBeNull();
  });
  it("가장 비싼 줄과 가벼운 줄은 추천하지 않는다", () => {
    for (const ai of ["claude", "codex", "gemini"] as const) expect(recommend(ai, catalog)).not.toMatch(/fable|astra|carbon|neon|sonnet|haiku|luna|flash|argon/);
  });
  it("목록을 모르면 모델을 정하지 않는다", () => {
    expect(recommend("codex", EMPTY)).toBeNull();
    expect(resolveModel("gemini", "high", null, EMPTY)).toBeNull();
    expect(recommend("claude", EMPTY)).toBe("opus");
  });
  it("사용자가 고른 모델이 추천보다 앞선다", () => {
    expect(resolveModel("claude", "high", "fable", catalog)).toBe("fable");
    expect(resolveModel("codex", "low", "gpt-6-luna", catalog)).toBe("gpt-6-luna");
    expect(resolveModel("codex", "medium", null, catalog)).toBe("gpt-6.2-sol");
    expect(resolveModel("codex", "medium", "", catalog)).toBe("gpt-6.2-sol");
    // 제미나이는 고른 모델이 추론 수준까지 정한다. 방의 추론 수준과 달라도 고른 것을 쓴다.
    expect(resolveModel("gemini", "high", "gemini-3.8-flash-low", catalog)).toBe("gemini-3.8-flash-low");
  });
  it("제미나이: 그 수준의 모델이 없으면 가까운 아래 것", () => {
    expect(resolveModel("gemini", "max", null, catalog)).toBe("gemini-4-hydrogen-xhigh");
    // 추론 수준이 붙지 않은 줄 이름이 저장돼 있어도 받는다.
    expect(resolveModel("gemini", "max", "gemini-3.8-flash", catalog)).toBe("gemini-3.8-flash-high");
  });
  it("화면에는 모델의 이름을 보인다", () => {
    expect(modelName("codex", "gpt-6.2-sol", catalog)).toBe("GPT-6.2-Sol");
    expect(modelName("claude", "opus", catalog)).toBe("Opus");
    expect(modelName("gemini", "gemini-4-hydrogen-high", catalog)).toBe("Gemini 4 Hydrogen (High)");
    expect(modelName("codex", "모르는-모델", catalog)).toBe("모르는-모델");
  });
});
