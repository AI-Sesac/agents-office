import { describe, expect, it } from "vitest";
import { EMPTY, addRefused, changedAis, levelOf, modelName, nextModel, parseAgyModels, parseClaudeLines, parseCodexModels, pinModel, readRefused, recommend, resolveModel, roleDetail, shownModel, usableClaude, usableCodex, without, type Catalog } from "./models";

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
// 무료 계정의 `codex debug models`(--bundled 없이)에서 필요한 칸만 남긴 것(codex-cli 0.173.0, 2026-12-07). 이 계정으로 쓸 수 있는 것만 보인다.
const CODEX_FREE = JSON.stringify({ models: [
  { slug: "gpt-reserve", display_name: "GPT Reserve", visibility: "hide", priority: 1 },
  { slug: "gpt-6-luna", display_name: "GPT-6-Luna", description: "Fast and affordable model for easier tasks.", visibility: "list", priority: 2 },
  { slug: "gpt-5.6-terra", display_name: "GPT-5.6-Terra", visibility: "hide", priority: 3 },
  { slug: "gpt-5.6-luna", display_name: "GPT-5.6-Luna", description: "Legacy fast model for simpler tasks.", visibility: "list", priority: 4 },
  { slug: "codex-auto-review", display_name: "Codex Auto Review", visibility: "hide", priority: 5 },
] });
const AGY = "Fetching available models...\ngemini-4-hydrogen-high\tGemini 4 Hydrogen (High)\ngemini-4-hydrogen-xhigh\tGemini 4 Hydrogen (XHigh)\ngemini-4-hydrogen-medium\tGemini 4 Hydrogen (Medium)\ngemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)\ngemini-3.8-flash-high\tGemini 3.8 Flash (High)\ngemini-3.8-flash-medium\tGemini 3.8 Flash (Medium)\ngemini-3.8-flash-low\tGemini 3.8 Flash (Low)\nclaude-sonnet-4-6\tClaude Sonnet 4.6 (Thinking)\ngpt-oss-120b-medium\tGPT-OSS 120B (Medium)\n";
const catalog: Catalog = { ...EMPTY, codex: parseCodexModels(CODEX), gemini: parseAgyModels(AGY) };

describe("역할의 모델과 추론 수준", () => {
  const room = {
    roles: { lead: "gemini", design: "gemini", build: "gemini", review: "gemini" },
    levels: { lead: "high", design: "high", build: "high", review: "high" },
  } as const;
  it("모델 이름 뒤에 추론 수준을 붙인다", () => {
    expect(roleDetail(room, "lead", catalog)).toBe("Gemini 4 Hydrogen (높음)");
  });
  it("모델 이름이 없으면 기본 모델을 표시한다", () => {
    expect(roleDetail(room, "lead", EMPTY)).toBe("기본 모델 (높음)");
  });
});

describe("모델 목록 읽기", () => {
  it("코덱스: 보이는 모델만, 추천 순서대로", () => {
    expect(catalog.codex.map((m) => m.id)).toEqual(["gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-terra", "gpt-6.1-sol", "gpt-6-astra", "gpt-6-luna", "gpt-5.6-luna", "gpt-5.5"]);
    expect(parseCodexModels("깨진 것")).toEqual([]);
  });
  it("코덱스: 이 계정으로 쓸 수 있는 모델만 남긴다", () => {
    const all = parseCodexModels(CODEX);
    // 무료 계정: 실행 파일의 목록에는 Sol과 Astra가 있지만 계정의 목록에는 Luna 둘뿐이다.
    expect(usableCodex(all, parseCodexModels(CODEX_FREE)).map((m) => m.id)).toEqual(["gpt-6-luna", "gpt-5.6-luna"]);
    // 설명은 실행 파일의 목록에서 온 것을 그대로 쓴다.
    expect(usableCodex(all, parseCodexModels(CODEX_FREE))[0].note).toBe("간단한 작업용, 빠르고 저렴");
    // 계정의 목록에만 있는 것(다른 도구가 끼워 넣은 모델)은 넣지 않는다.
    expect(usableCodex(all, [{ id: "gpt-6.2-sol", name: "x" }, { id: "남이-넣은-모델", name: "y" }]).map((m) => m.id)).toEqual(["gpt-6.2-sol"]);
    // 계정의 목록을 읽지 못했거나 겹치는 것이 없으면 실행 파일의 목록 그대로.
    expect(usableCodex(all, [])).toEqual(all);
    expect(usableCodex(all, parseCodexModels("깨진 것"))).toEqual(all);
    expect(usableCodex(all, [{ id: "남이-넣은-모델", name: "y" }])).toEqual(all);
  });
  it("클로드: 줄마다 최신 판과 바로 앞 판을 고를 수 있고, 모두 정확한 이름으로 판을 고정한다", () => {
    expect(catalog.claude.map((m) => `${m.id}=${m.name}`)).toEqual([
      "claude-opus-5-5=Opus 5.5", "claude-fable-5-2=Fable 5.2", "claude-sonnet-5-5=Sonnet 5.5", "claude-haiku-5-5=Haiku 5.5",
      "claude-opus-5=Opus 5", "claude-fable-5-1=Fable 5.1", "claude-sonnet-5=Sonnet 5", "claude-haiku-4-5=Haiku 4.5",
    ]);
    // 별칭은 넘기지 않는다. CLI가 별칭을 새 모델로 옮겨도 화면에 보이는 판으로 돈다.
    for (const m of catalog.claude) expect(m.id).toMatch(/^claude-[a-z]+-\d+(-\d+)?$/);
    expect(resolveModel("claude", "high", "claude-fable-5-1", catalog)).toBe("claude-fable-5-1");
    // 전에 별칭으로 저장한 것은 그때의 최신 판으로 읽는다. 다른 AI의 값은 건드리지 않는다.
    expect(["opus", "fable", "sonnet", "haiku"].map((a) => resolveModel("claude", "high", a, catalog))).toEqual(["claude-opus-5-5", "claude-fable-5-2", "claude-sonnet-5-5", "claude-haiku-5-5"]);
    expect([pinModel("claude", "fable"), pinModel("claude", "claude-opus-5"), pinModel("codex", "opus"), pinModel("claude", null), pinModel("claude", "toString")]).toEqual(["claude-fable-5-2", "claude-opus-5", "opus", null, "toString"]);
    expect(modelName("claude", "sonnet", catalog)).toBe("Sonnet 5.5");
  });
  it("클로드: 이 계정으로 고를 수 있는 줄만 남기고, 거절된 모델은 뺀다", () => {
    // 실제 출력(claude 2.1.337, Max 계정, 2026-12-07). AI를 부르지 않는 명령이다.
    const MODEL = "Current model: `Fable 5.2` (effort: high)\nUsage: /model <name>. Available: sonnet, opus, haiku, fable, best, sonnet[1m], opus[1m], fable[1m], opusplan, default, or a full model ID.";
    expect(parseClaudeLines(MODEL)).toEqual(["opus", "fable", "sonnet", "haiku"]);
    // 읽지 못하면 거르지 않는다.
    expect([parseClaudeLines(""), parseClaudeLines("깨진 것"), parseClaudeLines("Available: best, default")]).toEqual([null, null, null]);
    const ids = (lines: string[] | null, refused: string[] = []) => without(usableClaude(EMPTY.claude, lines), refused).map((m) => m.id);
    expect(ids(null)).toEqual(EMPTY.claude.map((m) => m.id));
    expect(ids(parseClaudeLines(MODEL))).toEqual(EMPTY.claude.map((m) => m.id));
    // Fable 줄이 없는 계정: Fable의 두 판이 다 빠진다. "opus[1m]" 같은 이름은 줄로 치지 않는다.
    expect(ids(parseClaudeLines("Available: sonnet, haiku, opus[1m], default"))).toEqual(["claude-sonnet-5-5", "claude-haiku-5-5", "claude-sonnet-5", "claude-haiku-4-5"]);
    // 줄은 있지만 그 판이 거절된 적이 있으면 그 판만 빠진다.
    expect(ids(null, ["claude-fable-5-1"])).not.toContain("claude-fable-5-1");
    expect(ids(null, ["claude-fable-5-1"])).toContain("claude-fable-5-2");
    // 다 빠지면 그대로 둔다.
    expect(ids(null, EMPTY.claude.map((m) => m.id))).toEqual(EMPTY.claude.map((m) => m.id));
  });
  it("거절된 모델은 AI마다, 그 플랜(또는 계정의 목록)에서만 기억한다", () => {
    let raw = addRefused(null, "claude", "Pro", "claude-fable-5-2");
    raw = addRefused(raw, "claude", "Pro", "claude-fable-5-1");
    raw = addRefused(raw, "claude", "Pro", "claude-fable-5-2");
    raw = addRefused(raw, "codex", "gpt-6-luna,gpt-5.6-luna", "gpt-5.6-luna");
    expect(readRefused(raw, "claude", "Pro")).toEqual(["claude-fable-5-2", "claude-fable-5-1"]);
    expect(readRefused(raw, "codex", "gpt-6-luna,gpt-5.6-luna")).toEqual(["gpt-5.6-luna"]);
    expect(readRefused(raw, "gemini", "")).toEqual([]);
    // 플랜이나 계정의 목록이 바뀌면 잊는다. 새로 거절된 것부터 다시 적고, 다른 AI의 기록은 그대로다.
    expect(readRefused(raw, "claude", "Max")).toEqual([]);
    // 마지막 거절에서 하루가 지나면 잊는다. 서버가 잠깐 거절한 것이 오래 남지 않게.
    const now = Date.now();
    expect(readRefused(raw, "claude", "Pro", now + 23 * 3600e3)).toEqual(["claude-fable-5-2", "claude-fable-5-1"]);
    expect(readRefused(raw, "claude", "Pro", now + 25 * 3600e3)).toEqual([]);
    // 시각이 없는 옛 기록도 잊는다.
    expect(readRefused(JSON.stringify({ claude: { stamp: "Pro", ids: ["x"] } }), "claude", "Pro")).toEqual([]);
    expect(readRefused(raw, "codex", "gpt-6.2-sol,gpt-6-luna")).toEqual([]);
    raw = addRefused(raw, "claude", "Max", "claude-opus-5");
    expect(readRefused(raw, "claude", "Max")).toEqual(["claude-opus-5"]);
    expect(readRefused(raw, "codex", "gpt-6-luna,gpt-5.6-luna")).toEqual(["gpt-5.6-luna"]);
    expect([readRefused(null, "claude", "Pro"), readRefused("깨진 것", "claude", "Pro"), readRefused('{"claude":{"stamp":"Pro","ids":"x"}}', "claude", "Pro")]).toEqual([[], [], []]);
    expect(readRefused(addRefused("깨진 것", "claude", "Pro", "claude-opus-5"), "claude", "Pro")).toEqual(["claude-opus-5"]);
  });
  it("고른 모델이 거절되면 그것을 뺀 목록에서의 추천으로 다시 보낸다", () => {
    // 클로드: Opus 5.5 → Opus 5 → Sonnet 5.5 → … Fable은 끝까지 앱이 고르지 않는다. 더 없으면 null(모델을 정하지 않는다).
    const tried: string[] = [];
    const order: (string | null)[] = [];
    for (let next = recommend("claude", catalog); next; next = nextModel("claude", "high", tried, catalog)) { order.push(next); tried.push(next); }
    expect(order).toEqual(["claude-opus-5-5", "claude-opus-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-sonnet-5", "claude-haiku-4-5"]);
    expect(nextModel("claude", "high", tried, catalog)).toBeNull();
    // 직접 고른 Fable이 거절돼도 다른 Fable로 가지 않고 주력으로 간다.
    expect(nextModel("claude", "high", ["claude-fable-5-2"], catalog)).toBe("claude-opus-5-5");
    // 코덱스(무료 계정): Luna 둘뿐이다.
    const free: Catalog = { ...catalog, codex: usableCodex(parseCodexModels(CODEX), parseCodexModels(CODEX_FREE)) };
    expect([nextModel("codex", "medium", ["gpt-6-luna"], free), nextModel("codex", "medium", ["gpt-6-luna", "gpt-5.6-luna"], free)]).toEqual(["gpt-5.6-luna", null]);
    // 제미나이: 주력 줄에서 그 수준의 것이 거절되면 가까운 아래 것.
    expect(nextModel("gemini", "high", ["gemini-4-hydrogen-high"], catalog)).toBe("gemini-4-hydrogen-medium");
    // 목록을 모르면 고를 것이 없다.
    expect(nextModel("codex", "medium", ["gpt-x"], EMPTY)).toBeNull();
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
    expect([note("claude", "claude-opus-5-5"), note("claude", "claude-fable-5-2"), note("claude", "claude-sonnet-5-5"), note("claude", "claude-haiku-5-5")]).toEqual(["복잡한 작업과 일상 업무", "최고 난도 작업", "단순 작업에 효율적", "빠른 응답"]);
    expect(note("claude", "claude-fable-5-1")).toBe("최고 난도 작업 (이전 세대)");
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
    expect([recommend("claude", catalog), recommend("codex", catalog)]).toEqual(["claude-opus-5-5", "gpt-6.2-sol"]);
    expect([recommend("gemini", catalog, "medium"), recommend("gemini", catalog, "high")]).toEqual(["gemini-4-hydrogen-medium", "gemini-4-hydrogen-high"]);
  });
  it("제미나이: 더 비싼 줄이 목록 앞에 와도 hydrogen을 추천한다", () => {
    // 유료 계정에서 보일 것으로 아는 줄(carbon, neon, argon)을 앞에 둔 목록. 이 기기의 무료 계정에서는 보이지 않아 실제 출력은 아니다.
    const paid: Catalog = { ...EMPTY, gemini: parseAgyModels("gemini-4-carbon-high\tGemini 4 Carbon (High)\ngemini-4-neon-high\tGemini 4 Neon (High)\ngemini-4-argon-high\tGemini 4 Argon (High)\n" + AGY) };
    expect(recommend("gemini", paid, "high")).toBe("gemini-4-hydrogen-high");
    expect(paid.gemini.slice(0, 3).map((m) => m.note)).toEqual(["최상위 추론 모델", "고속 최상위급 모델", "속도와 토큰 효율 중시"]);
    // hydrogen이 없는 목록이면 비싼 쪽과 가벼운 쪽을 뺀 첫 줄.
    const other: Catalog = { ...EMPTY, gemini: parseAgyModels("gemini-4-carbon-high\tGemini 4 Carbon (High)\ngemini-5-xenon-high\tGemini 5 Xenon (High)\ngemini-3.8-flash-low\tGemini 3.8 Flash (Low)\n") };
    expect(recommend("gemini", other, "high")).toBe("gemini-5-xenon-high");
    // 그것도 없으면(주력 줄을 쓸 수 없는 계정) 쓸 수 있는 것 가운데 첫째. 코덱스의 무료 계정과 같은 규칙이다. 가장 비싼 줄은 그때도 고르지 않는다.
    const none: Catalog = { ...EMPTY, gemini: parseAgyModels("gemini-4-carbon-high\tGemini 4 Carbon (High)\ngemini-3.8-flash-low\tGemini 3.8 Flash (Low)\n") };
    expect(recommend("gemini", none, "high")).toBe("gemini-3.8-flash-low");
    // 가장 비싼 줄뿐이면 정하지 않는다.
    expect(recommend("gemini", { ...EMPTY, gemini: parseAgyModels("gemini-4-carbon-high\tGemini 4 Carbon (High)\ngemini-4-neon-high\tGemini 4 Neon (High)\n") }, "high")).toBeNull();
  });
  it("가장 비싼 줄과 가벼운 줄은 추천하지 않는다", () => {
    for (const ai of ["claude", "codex", "gemini"] as const) expect(recommend(ai, catalog)).not.toMatch(/fable|astra|carbon|neon|sonnet|haiku|luna|flash|argon/);
  });
  it("코덱스: 주력 줄을 쓸 수 없는 계정에서는 쓸 수 있는 것 가운데 첫째를 추천한다", () => {
    const free: Catalog = { ...catalog, codex: usableCodex(parseCodexModels(CODEX), parseCodexModels(CODEX_FREE)) };
    expect(recommend("codex", free)).toBe("gpt-6-luna");
    expect(resolveModel("codex", "medium", null, free)).toBe("gpt-6-luna");
    // 전에 고른 모델이 이제 이 계정의 목록에 없으면 추천으로 돌아간다. 목록에 있으면 고른 것을 쓴다.
    expect(resolveModel("codex", "medium", "gpt-6.2-sol", free)).toBe("gpt-6-luna");
    expect(resolveModel("codex", "medium", "gpt-5.6-luna", free)).toBe("gpt-5.6-luna");
    // 가장 비싼 줄은 그때도 앱이 고르지 않는다. 그것뿐이면 모델을 정하지 않는다.
    const pricey: Catalog = { ...catalog, codex: parseCodexModels(CODEX).filter((m) => /astra|luna/.test(m.id)) };
    expect(recommend("codex", pricey)).toBe("gpt-6-luna");
    expect(recommend("codex", { ...catalog, codex: parseCodexModels(CODEX).filter((m) => /astra/.test(m.id)) })).toBeNull();
    // 목록을 모르면 고른 것을 그대로 넘긴다.
    expect(resolveModel("codex", "medium", "gpt-6.2-sol", EMPTY)).toBe("gpt-6.2-sol");
  });
  it("클로드: Opus를 쓸 수 없는 계정에서는 쓸 수 있는 것 가운데 첫째를 추천하고, 빠진 모델을 골라 둔 것은 추천으로 돌아간다", () => {
    const noOpus55: Catalog = { ...catalog, claude: without(EMPTY.claude, ["claude-opus-5-5"]) };
    expect(recommend("claude", noOpus55)).toBe("claude-opus-5");
    const light: Catalog = { ...catalog, claude: usableClaude(EMPTY.claude, ["sonnet", "haiku", "fable"]) };
    // 가장 비싼 줄은 그때도 앱이 고르지 않는다.
    expect(recommend("claude", light)).toBe("claude-sonnet-5-5");
    expect(resolveModel("claude", "high", "claude-opus-5", light)).toBe("claude-sonnet-5-5");
    // 모델 칸도 실제로 도는 쪽을 보인다: 쓸 수 없는 것을 골라 뒀으면 추천(null).
    expect([shownModel("claude", "claude-opus-5", light), shownModel("claude", "opus", light), shownModel("claude", "claude-fable-5-1", light), shownModel("claude", null, light)]).toEqual([null, null, "claude-fable-5-1", null]);
    const free: Catalog = { ...catalog, codex: usableCodex(parseCodexModels(CODEX), parseCodexModels(CODEX_FREE)) };
    expect([shownModel("codex", "gpt-6.2-sol", free), shownModel("codex", "gpt-5.6-luna", free), shownModel("codex", "gpt-6.2-sol", EMPTY)]).toEqual([null, "gpt-5.6-luna", "gpt-6.2-sol"]);
    // 제미나이도 같다. 다만 같은 줄에 다른 수준이 남아 있으면 그 줄에서 고른다(줄 이름으로 저장된 것도 그렇다).
    expect(shownModel("gemini", "gemini-3.8-flash", catalog, "max")).toBe("gemini-3.8-flash-high");
    const noHigh: Catalog = { ...catalog, gemini: without(catalog.gemini, ["gemini-4-hydrogen-high"]) };
    expect([shownModel("gemini", "gemini-4-hydrogen-high", noHigh, "high"), resolveModel("gemini", "high", "gemini-4-hydrogen-high", noHigh)]).toEqual(["gemini-4-hydrogen-medium", "gemini-4-hydrogen-medium"]);
    // 고른 줄이 통째로 목록에서 빠졌으면 추천으로 돌아간다. 빠진 모델을 그대로 넘기지 않는다.
    const noFlash: Catalog = { ...catalog, gemini: catalog.gemini.filter((m) => !/flash/.test(m.id)) };
    expect([shownModel("gemini", "gemini-3.8-flash-low", noFlash, "high"), resolveModel("gemini", "high", "gemini-3.8-flash-low", noFlash)]).toEqual([null, "gemini-4-hydrogen-high"]);
    // 목록을 모르면 고른 것을 그대로 둔다.
    expect(resolveModel("gemini", "high", "gemini-3.8-flash-low", EMPTY)).toBe("gemini-3.8-flash-low");
  });
  it("목록을 모르면 모델을 정하지 않는다", () => {
    expect(recommend("codex", EMPTY)).toBeNull();
    expect(resolveModel("gemini", "high", null, EMPTY)).toBeNull();
    expect(recommend("claude", EMPTY)).toBe("claude-opus-5-5");
  });
  it("사용자가 고른 모델이 추천보다 앞선다", () => {
    expect(resolveModel("claude", "high", "claude-fable-5-2", catalog)).toBe("claude-fable-5-2");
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
    expect(modelName("claude", "claude-opus-5-5", catalog)).toBe("Opus 5.5");
    expect(modelName("claude", "claude-opus-5", catalog)).toBe("Opus 5");
    expect(modelName("gemini", "gemini-4-hydrogen-high", catalog)).toBe("Gemini 4 Hydrogen (High)");
    expect(modelName("codex", "모르는-모델", catalog)).toBe("모르는-모델");
  });
});

describe("changedAis", () => {
  const m = (id: string) => ({ id, name: id });
  it("목록이 달라진 AI만 고른다(유료에서 무료로 바꿔 로그인하면 목록이 줄어든다)", () => {
    const paid: Catalog = { ...EMPTY, codex: [m("gpt-6.2-sol"), m("gpt-6-luna")], gemini: [m("gemini-4-hydrogen-high"), m("gemini-4-hydrogen-low")] };
    const free: Catalog = { ...paid, gemini: [m("gemini-3.8-flash-low")] };
    expect(changedAis(paid, free)).toEqual(["gemini"]);
    expect(changedAis(paid, { ...paid })).toEqual([]);
    // 로그인 전(빈 목록)에서 로그인 뒤로.
    expect(changedAis(EMPTY, paid)).toEqual(["codex", "gemini"]);
  });
});
