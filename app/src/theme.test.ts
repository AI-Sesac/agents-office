import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { SIZE_STEPS, THEMES, THEME_IDS, cssVars, parseMode, parseSize, resolveTheme, saveSize, sizeKey, sizeScale, stepSize, termColors } from "./theme";

/** 두 색의 대비(WCAG). */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// 실제 CSS에서 선택과 hover의 섞는 비율을 읽는다.
const styles = readFileSync(new URL("./styles.css", import.meta.url), "utf8");
const mapMix = [...styles
  .matchAll(/^\.map-list li button\[aria-current="true"\](:hover)? \{ background: color-mix\(in srgb, var\(--sel\) (\d+)%, var\(--ink\)\)/gm)];

function mixHex(a: string, b: string, aPercent: number): string {
  return "#" + [1, 3, 5].map((i) => {
    const first = parseInt(a.slice(i, i + 2), 16);
    const second = parseInt(b.slice(i, i + 2), 16);
    return Math.round((first * aPercent + second * (100 - aPercent)) / 100).toString(16).padStart(2, "0");
  }).join("");
}

describe("테마", () => {
  it("스위치의 켬과 끔이 모든 테마에서 구분된다", () => {
    const token = (suffix: string, property: string) => {
      const rule = styles.split("\n").find((line) => line.startsWith(`button.switch${suffix} {`));
      const match = rule?.match(new RegExp(` ${property}: [^;]*var\\((--[a-z-]+)\\);`));
      expect(match, `button.switch${suffix} ${property}`).toBeTruthy();
      return match![1];
    };
    const offBorder = token("", "border");
    const offBg = token("", "background");
    const offThumb = token("::after", "background");
    const onBg = token('[aria-checked="true"]', "background");
    const onThumb = token('[aria-checked="true"]::after', "background");
    for (const id of THEME_IDS) {
      const vars = cssVars(id);
      for (const [a, b, label] of [
        [offBorder, "--bg", "끔 테두리와 시트"],
        [offThumb, offBg, "끔 손잡이와 바탕"],
        [onBg, "--bg", "켬 바탕과 시트"],
        [onThumb, onBg, "켬 손잡이와 바탕"],
        [onBg, offBg, "켬과 끔 바탕"],
      ]) {
        expect(contrast(vars[a], vars[b]), `${id} ${label}`).toBeGreaterThanOrEqual(3);
      }
    }
  });

  it("대화 맵 눈금과 확인 카드 호버가 모든 테마에서 읽힌다", () => {
    const tick = styles.match(/^button\.tick::before .+ background: var\((--[a-z-]+)\)/m)?.[1];
    const noteMix = styles.match(/^\.card button:not\(\.primary\):not\(:disabled\):hover \{ background: color-mix\(in srgb, var\(--note\) (\d+)%, var\(--ink\)\)/m)?.[1];
    expect(tick).toBeDefined();
    expect(noteMix).toBeDefined();
    for (const id of THEME_IDS) {
      const vars = cssVars(id);
      expect(contrast(vars[tick!], vars["--bg"]), `${id} 대화 맵 눈금`).toBeGreaterThanOrEqual(3);
      const note = vars["--note"];
      const generated = note.match(/^color-mix\(in srgb, (#[a-f0-9]{6}) (\d+)%, (#[a-f0-9]{6})\)$/);
      const noteHex = generated ? mixHex(generated[1], generated[3], Number(generated[2])) : note;
      const hovered = mixHex(noteHex, vars["--ink"], Number(noteMix));
      expect(contrast(hovered, vars["--ink"]), `${id} 확인 카드 글자`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("남겨 둔 값이 없거나 모르는 값이면 시스템을 따른다", () => {
    expect(parseMode(null)).toBe("system");
    expect(parseMode("")).toBe("system");
    expect(parseMode("sepia")).toBe("system");
    expect(parseMode("toString")).toBe("system");
    expect(parseMode("dark")).toBe("dark");
    expect(parseMode("light")).toBe("light");
    expect(parseMode("dracula")).toBe("dracula");
  });

  it("시스템을 따르면 시스템의 밝기대로 기본 라이트와 다크를, 고정하면 고른 색 구성을 보인다", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("nord", false)).toBe("nord");
    expect(resolveTheme("solarized-light", true)).toBe("solarized-light");
  });

  it.each(THEME_IDS)("%s: 글자가 바탕에서 읽힌다", (id) => {
    const t = THEMES[id];
    // 본문은 7, 흐린 글자(보조 설명)는 4.5, 단추의 테두리는 3 이상.
    expect(contrast(t.ink, t.bg)).toBeGreaterThanOrEqual(7);
    expect(contrast(t.ink, t.side)).toBeGreaterThanOrEqual(7);
    expect(contrast(t.muted, t.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.muted, t.side)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(t.border, t.bg)).toBeGreaterThanOrEqual(3);
    const error = cssVars(id)["--error"];
    expect(error).toBe(t.kind === "light" ? "#b91c1c" : "#fca5a5");
    expect(contrast(error, t.bg)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(error, t.side)).toBeGreaterThanOrEqual(3);
    expect(contrast(error, t.sel)).toBeGreaterThanOrEqual(3);
    // 밝은 구성은 밝은 바탕, 어두운 구성은 어두운 바탕이다.
    expect(contrast(t.bg, "#000000") > contrast(t.bg, "#ffffff")).toBe(t.kind === "light");
  });

  it.each(THEME_IDS)("%s: 선택된 줄의 글자와 상태 표시가 바탕과 구별된다", (id) => {
    const vars = cssVars(id);
    expect(contrast(vars["--muted"], vars["--sel"]), "선택된 줄의 보조 글자").toBeGreaterThanOrEqual(4.5);
    expect(contrast(vars["--ok"], vars["--side"]), "연결됨").toBeGreaterThanOrEqual(4.5);
    expect(contrast(vars["--wait"], vars["--bg"]), "대기").toBeGreaterThanOrEqual(3);
    expect(vars["--idle"]).toBe(vars["--border"]);
    expect(contrast(vars["--idle"], vars["--side"]), "슬립").toBeGreaterThanOrEqual(3);
  });

  it.each(THEME_IDS)("%s: 대화 맵의 선택과 호버를 구분할 수 있고 글자가 읽힌다", (id) => {
    const { bg, sel, ink } = THEMES[id];
    const selected = mixHex(sel, ink, Number(mapMix.find((match) => !match[1])?.[2]));
    const hovered = mixHex(sel, ink, Number(mapMix.find((match) => match[1])?.[2]));
    expect(contrast(bg, selected), "팝업과 선택 행").toBeGreaterThanOrEqual(1.5);
    expect(contrast(selected, hovered), "선택 행과 호버").toBeGreaterThanOrEqual(1.17);
    expect(contrast(ink, selected), "선택 행 글자").toBeGreaterThanOrEqual(4.5);
    expect(contrast(ink, hovered), "호버 글자").toBeGreaterThanOrEqual(4.5);
  });

  it.each(THEME_IDS)("%s: 상태 줄의 AI 표시가 바탕과 구별된다", (id) => {
    const vars = cssVars(id);
    for (const [ai, light] of [["claude", "#c2410c"], ["codex", "#2563eb"], ["gemini", "#7c3aed"]]) {
      const mark = vars[`--${ai}-mark`];
      expect(contrast(mark, vars["--side"]), ai).toBeGreaterThanOrEqual(3);
      if (THEMES[id].kind === "light") expect(mark).toBe(light);
    }
  });

  it.each(THEME_IDS)("%s: 터미널의 색이 바탕에서 읽힌다", (id) => {
    const c = termColors(id);
    expect(Object.keys(c)).toHaveLength(21);
    // 검정 둘(어두운 구성)과 흰색 둘(밝은 구성)은 바탕에 묻히는 자리라 빼고 본다. 밝은 검정은 흐린 글에 쓰여 읽혀야 한다.
    for (const [name, value] of Object.entries(c)) {
      if (["background", "cursorAccent", "selectionBackground", "black"].includes(name)) continue;
      expect(contrast(value, c.background), `${id} ${name}`).toBeGreaterThanOrEqual(3);
    }
  });

  it("색 구성마다 같은 변수를 모두 넘긴다", () => {
    const keys = Object.keys(cssVars("light"));
    expect(keys).toHaveLength(21);
    for (const id of THEME_IDS) expect(Object.keys(cssVars(id))).toEqual(keys);
    // 기본 둘은 손으로 고른 값을 그대로 쓴다.
    expect(cssVars("light")["--note"]).toBe("#fcefd2");
    expect(cssVars("dark")["--bg"]).toBe("#17191c");
    expect(cssVars("light")["--tour-scrim"]).toBe("rgb(0 0 0 / 45%)");
    expect(cssVars("dark")["--tour-scrim"]).toBe("rgb(0 0 0 / 60%)");
  });
});

describe("글자 크기", () => {
  it("저장된 다섯 단계와 옛 값을 읽고, 다른 값은 100%로 본다", () => {
    for (const saved of [null, undefined, "", "huge", "toString", "100", "110", "1.15", "115 ", "xlarge"]) {
      expect(parseSize(saved)).toBe(100);
    }
    expect(parseSize("small")).toBe(90);
    expect(parseSize("large")).toBe(115);
    for (const size of SIZE_STEPS) expect(parseSize(String(size))).toBe(size);
  });

  it("배율은 85%부터 125%까지 다섯 단계다", () => {
    expect(SIZE_STEPS).toEqual([85, 90, 100, 115, 125]);
    expect(SIZE_STEPS.map(sizeScale)).toEqual([0.85, 0.9, 1, 1.15, 1.25]);
  });

  it("한 단계씩 옮기고 끝에서 멈춘다. 기본값은 100%다", () => {
    expect(SIZE_STEPS.map((size) => stepSize(size, "up"))).toEqual([90, 100, 115, 125, 125]);
    expect(SIZE_STEPS.map((size) => stepSize(size, "down"))).toEqual([85, 85, 90, 100, 115]);
    for (const size of SIZE_STEPS) expect(stepSize(size, "reset")).toBe(100);
  });

  it("100%는 키를 지우고 다른 단계는 숫자를 글자로 남긴다", () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", { setItem: storage.set.bind(storage), removeItem: storage.delete.bind(storage) });
    try {
      for (const size of [85, 90, 115, 125, 100] as const) {
        saveSize(size);
        expect(storage.get("office.size")).toBe(size === 100 ? undefined : String(size));
      }
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("단축키는 맥은 Cmd, 윈도우는 Ctrl과 함께 +, -, 0이다", () => {
    const key = (code: string, key: string, mods: Partial<Record<"metaKey" | "ctrlKey" | "altKey", boolean>> = {}) => ({ code, key, metaKey: false, ctrlKey: false, altKey: false, ...mods });
    // 맥: Cmd와 함께.
    expect([sizeKey(key("Equal", "=", { metaKey: true }), false), sizeKey(key("Minus", "-", { metaKey: true }), false), sizeKey(key("Digit0", "0", { metaKey: true }), false)]).toEqual(["up", "down", "reset"]);
    // +는 Shift와 함께 치므로 글자가 +여도, 숫자판이어도 듣는다. 한글 자판에서도 같은 자리의 키가 듣는다.
    expect([sizeKey(key("Equal", "+", { metaKey: true }), false), sizeKey(key("NumpadAdd", "+", { metaKey: true }), false), sizeKey(key("NumpadSubtract", "-", { metaKey: true }), false), sizeKey(key("Equal", "Process", { metaKey: true }), false)]).toEqual(["up", "up", "down", "up"]);
    // 윈도우: Ctrl과 함께. 맥에서 Ctrl, 윈도우에서 윈도우 키는 아니다.
    expect([sizeKey(key("Equal", "=", { ctrlKey: true }), true), sizeKey(key("Minus", "-", { ctrlKey: true }), true), sizeKey(key("Digit0", "0", { ctrlKey: true }), true)]).toEqual(["up", "down", "reset"]);
    expect([sizeKey(key("Equal", "=", { ctrlKey: true }), false), sizeKey(key("Equal", "=", { metaKey: true }), true)]).toEqual([null, null]);
    // 보조키 없이 친 글자, Alt가 함께 눌린 것, 다른 키는 아니다.
    expect([sizeKey(key("Equal", "="), false), sizeKey(key("Minus", "-"), true), sizeKey(key("Digit0", "0", { metaKey: true, altKey: true }), false), sizeKey(key("KeyA", "a", { metaKey: true }), false), sizeKey(key("Digit1", "1", { ctrlKey: true }), true)]).toEqual([null, null, null, null, null]);
  });
});
