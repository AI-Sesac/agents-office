import { tr } from "./i18n/lang";
/**
 * 화면의 테마. 시스템을 따르거나(기본 라이트와 다크를 오간다), 색 구성 하나로 고정한다. 고른 것은 이 기기에 남긴다.
 * 색은 모두 여기서 정하고 <html>의 변수로 넣는다. styles.css는 그 변수만 쓴다.
 */
export type Kind = "light" | "dark";
/** 터미널(xterm.js)의 열여섯 색. */
type Ansi = [string, string, string, string, string, string, string, string, string, string, string, string, string, string, string, string];
export type Palette = {
  name: string;
  kind: Kind;
  /** 바탕, 옆 칸, 고른 것, 글자, 흐린 글자, 가는 줄, 테두리, 꺼진 것. */
  bg: string; side: string; sel: string; ink: string; muted: string; line: string; border: string; off: string;
  /** 오피스의 배경(안쪽과 바깥쪽). 없으면 바탕색에서 만든다. */
  office?: [string, string];
  /** 확인 카드의 바탕. 없으면 바탕색에 대기의 색을 섞는다. */
  note?: string;
  /** 연결됨 글자색. 없으면 밝기에 맞춘 상태색을 쓴다. */
  ok?: string;
  /** 검정, 빨강, 초록, 노랑, 파랑, 자주, 청록, 흰색과 그 밝은 쪽 여덟. 바탕에서 읽히게 고른 값이다. */
  ansi: Ansi;
};

export const THEMES = {
  light: {
    get name() { return tr().settings.themes.light; }, kind: "light",
    bg: "#ffffff", side: "#f4f5f6", sel: "#e4e7ea", ink: "#1c1f23", muted: "#59616b", line: "#dadde1", border: "#7f8791", off: "#b4bac1",
    office: ["#fdfaf5", "#f1ece4"], note: "#fcefd2",
    ansi: ["#1c1f23", "#b42318", "#1f7a4d", "#8a5300", "#2563eb", "#7c3aed", "#0e7490", "#59616b", "#59616b", "#d92d20", "#1f9d57", "#a15c07", "#3b82f6", "#8b5cf6", "#0891b2", "#1c1f23"],
  },
  "solarized-light": {
    name: "Solarized Light", kind: "light",
    bg: "#fdf6e3", side: "#eee8d5", sel: "#e2dbc4", ink: "#073642", muted: "#4f646b", line: "#ddd6c1", border: "#748587", off: "#c3c7b9", ok: "#1b7248",
    ansi: ["#073642", "#dc322f", "#667a00", "#946f00", "#1f78b8", "#d33682", "#1f8a82", "#586e75", "#657b83", "#cb4b16", "#667a00", "#946f00", "#1f78b8", "#6c71c4", "#1f8a82", "#073642"],
  },
  "catppuccin-latte": {
    name: "Catppuccin Latte", kind: "light",
    bg: "#eff1f5", side: "#e6e9ef", sel: "#ccd0da", ink: "#3c3f58", muted: "#53566d", line: "#dce0e8", border: "#818497", off: "#bcc0cc", ok: "#1b7248",
    ansi: ["#4c4f69", "#d20f39", "#2f7d1f", "#a8650a", "#1e66f5", "#c73fa6", "#11787e", "#5c5f77", "#6c6f85", "#d20f39", "#2f7d1f", "#a8650a", "#1e66f5", "#8839ef", "#11787e", "#4c4f69"],
  },
  dark: {
    get name() { return tr().settings.themes.dark; }, kind: "dark",
    bg: "#17191c", side: "#1f2226", sel: "#2e333a", ink: "#e9ebee", muted: "#a2aab4", line: "#31363d", border: "#666e78", off: "#555c65",
    office: ["#353941", "#1d2024"], note: "#3a3122",
    ansi: ["#31363d", "#f47067", "#4cc38a", "#e3a64c", "#6ea8fe", "#b392f0", "#39c5cf", "#a2aab4", "#6b7480", "#ff938a", "#6bdc9f", "#f2c26b", "#91bfff", "#cbb2ff", "#56d4dd", "#e9ebee"],
  },
  "one-dark": {
    name: "One Dark", kind: "dark",
    bg: "#282c34", side: "#21252b", sel: "#3a3f4b", ink: "#d7dae0", muted: "#a5adbc", line: "#3b4048", border: "#747b89", off: "#4b5263",
    ansi: ["#3f4451", "#e06c75", "#98c379", "#e5c07b", "#61afef", "#c678dd", "#56b6c2", "#abb2bf", "#7f848e", "#e06c75", "#98c379", "#e5c07b", "#61afef", "#c678dd", "#56b6c2", "#d7dae0"],
  },
  dracula: {
    name: "Dracula", kind: "dark",
    bg: "#282a36", side: "#21222c", sel: "#44475a", ink: "#f8f8f2", muted: "#b5b9d0", line: "#3a3d4d", border: "#6272a4", off: "#4d5066",
    ansi: ["#21222c", "#ff5555", "#50fa7b", "#f1fa8c", "#bd93f9", "#ff79c6", "#8be9fd", "#f8f8f2", "#7a88b8", "#ff6e6e", "#69ff94", "#ffffa5", "#d6acff", "#ff92df", "#a4ffff", "#ffffff"],
  },
  nord: {
    name: "Nord", kind: "dark",
    bg: "#2e3440", side: "#292e39", sel: "#434c5e", ink: "#eceff4", muted: "#b6bfcf", line: "#3b4252", border: "#7885a2", off: "#4c566a",
    ansi: ["#3b4252", "#bf616a", "#a3be8c", "#ebcb8b", "#81a1c1", "#b48ead", "#88c0d0", "#e5e9f0", "#7b88a1", "#d08770", "#a3be8c", "#ebcb8b", "#81a1c1", "#b48ead", "#8fbcbb", "#eceff4"],
  },
  monokai: {
    name: "Monokai", kind: "dark",
    bg: "#272822", side: "#1e1f1c", sel: "#49483e", ink: "#f8f8f2", muted: "#bab9a7", line: "#3b3c35", border: "#75715e", off: "#55564b",
    ansi: ["#333428", "#f92672", "#a6e22e", "#e6db74", "#66d9ef", "#ae81ff", "#a1efe4", "#f8f8f2", "#8f8b76", "#f92672", "#a6e22e", "#fd971f", "#66d9ef", "#ae81ff", "#a1efe4", "#f9f8f5"],
  },
  "tokyo-night": {
    name: "Tokyo Night", kind: "dark",
    bg: "#1a1b26", side: "#16161e", sel: "#2f3549", ink: "#c0caf5", muted: "#9aa5ce", line: "#24283b", border: "#6b74a2", off: "#414868",
    ansi: ["#15161e", "#f7768e", "#9ece6a", "#e0af68", "#7aa2f7", "#bb9af7", "#7dcfff", "#a9b1d6", "#6b7399", "#f7768e", "#9ece6a", "#e0af68", "#7aa2f7", "#bb9af7", "#7dcfff", "#c0caf5"],
  },
  "solarized-dark": {
    name: "Solarized Dark", kind: "dark",
    bg: "#002b36", side: "#073642", sel: "#0f4a59", ink: "#eee8d5", muted: "#a7b6b6", line: "#0a4050", border: "#6f888f", off: "#2f5762",
    ansi: ["#073642", "#e5534f", "#9fb300", "#c99a00", "#3d9ce0", "#e0569a", "#35b5ab", "#eee8d5", "#7c9198", "#e06b3a", "#9fb300", "#c99a00", "#3d9ce0", "#8f93dd", "#35b5ab", "#fdf6e3"],
  },
  "catppuccin-mocha": {
    name: "Catppuccin Mocha", kind: "dark",
    bg: "#1e1e2e", side: "#181825", sel: "#313244", ink: "#cdd6f4", muted: "#a6adc8", line: "#2a2b3c", border: "#6c7086", off: "#45475a",
    ansi: ["#45475a", "#f38ba8", "#a6e3a1", "#f9e2af", "#89b4fa", "#f5c2e7", "#94e2d5", "#bac2de", "#7f849c", "#f38ba8", "#a6e3a1", "#f9e2af", "#89b4fa", "#cba6f7", "#94e2d5", "#cdd6f4"],
  },
} satisfies Record<string, Palette>;

export type ThemeId = keyof typeof THEMES;
/** 고른 것: 시스템을 따르거나, 색 구성 하나. */
export type ThemeMode = "system" | ThemeId;
export const THEME_IDS = Object.keys(THEMES) as ThemeId[];
export const SYSTEM_NAME = () => tr().settings.system;
/** 테마가 바뀌면 창에 이 이름의 사건을 낸다. 색을 코드로 들고 있는 곳(터미널)이 듣는다. */
export const THEME_EVENT = "office-theme";
const KEY = "office.theme";

/** 남겨 둔 값을 읽는다. 없거나 모르는 값이면 시스템을 따른다. */
export function parseMode(saved: string | null | undefined): ThemeMode {
  return saved && Object.hasOwn(THEMES, saved) ? (saved as ThemeId) : "system";
}

/** 지금 보일 색 구성. 시스템을 따르면 기본 라이트와 다크 가운데 하나다. */
export function resolveTheme(mode: ThemeMode, systemDark: boolean): ThemeId {
  return mode === "system" ? (systemDark ? "dark" : "light") : mode;
}

/** 상태의 색은 밝은 바탕과 어두운 바탕에 한 벌씩 둔다. */
const STATE: Record<Kind, { ok: string; warn: string; run: string; wait: string; error: string }> = {
  light: { ok: "#1f7a4d", warn: "#8a5300", run: "#1f9d57", wait: "#b7791f", error: "#b91c1c" },
  dark: { ok: "#4cc38a", warn: "#e3a64c", run: "#3ecf7c", wait: "#e9b53d", error: "#fca5a5" },
};

/** 색 구성 하나가 styles.css에 넘기는 변수. */
export function cssVars(id: ThemeId): Record<string, string> {
  const t: Palette = THEMES[id];
  const s = STATE[t.kind];
  const office = t.office ?? (t.kind === "dark" ? [t.sel, t.side] : [t.bg, t.sel]);
  return {
    "--bg": t.bg, "--side": t.side, "--sel": t.sel, "--ink": t.ink, "--muted": t.muted, "--line": t.line, "--border": t.border, "--off": t.off,
    "--idle": t.border, "--ok": t.ok ?? s.ok, "--warn": s.warn, "--run": s.run, "--wait": s.wait, "--error": s.error,
    "--claude-mark": t.kind === "dark" ? "#d17149" : "#c2410c",
    "--codex-mark": t.kind === "dark" ? "#5c8af0" : "#2563eb",
    "--gemini-mark": t.kind === "dark" ? "#9d6bf2" : "#7c3aed",
    "--note": t.note ?? `color-mix(in srgb, ${s.wait} 20%, ${t.bg})`,
    "--office-in": office[0], "--office-out": office[1],
    "--tour-scrim": t.kind === "dark" ? "rgb(0 0 0 / 60%)" : "rgb(0 0 0 / 45%)",
  };
}

const NAMES = ["black", "red", "green", "yellow", "blue", "magenta", "cyan", "white"] as const;
/** 색 구성 하나의 터미널 색(xterm.js의 theme). */
export function termColors(id: ThemeId): Record<string, string> {
  const t: Palette = THEMES[id];
  const out: Record<string, string> = { background: t.bg, foreground: t.ink, cursor: t.ink, cursorAccent: t.bg, selectionBackground: t.sel };
  NAMES.forEach((n, i) => {
    out[n] = t.ansi[i];
    out["bright" + n[0].toUpperCase() + n.slice(1)] = t.ansi[i + 8];
  });
  return out;
}

/**
 * 글자 크기. 화면 전체의 배율로 바꾼다(브라우저의 확대와 같다). 글자만 키우면 높이를 px로 잡은 단추와 줄에서 잘리기 때문이다.
 * 고른 것은 이 기기에 남긴다. 배율을 창에 거는 것은 뒤쪽 창구(`setWindowZoom`)가 한다.
 */
export const SIZE_STEPS = [85, 90, 100, 115, 125] as const;
export type SizeId = (typeof SIZE_STEPS)[number];
export const sizeScale = (size: SizeId) => size / 100;
const SIZE_KEY = "office.size";

/** 남겨 둔 값을 읽는다. 없거나 모르는 값이면 보통이다. */
export function parseSize(saved: string | null | undefined): SizeId {
  if (saved === "small") return 90;
  if (saved === "large") return 115;
  return SIZE_STEPS.find((size) => String(size) === saved) ?? 100;
}

export function savedSize(): SizeId {
  try {
    return parseSize(localStorage.getItem(SIZE_KEY));
  } catch {
    return 100;
  }
}

export function saveSize(size: SizeId) {
  try {
    if (size === 100) localStorage.removeItem(SIZE_KEY);
    else localStorage.setItem(SIZE_KEY, String(size));
  } catch {
    // 남기지 못해도 이번 실행에서는 바뀐다.
  }
}

/** 글자 크기가 바뀌면 창에 나는 사건. 설정 창이 듣고 고른 것의 표시를 맞춘다. */
export const SIZE_EVENT = "office-size";

/** 단축키로 옮긴 글자 크기. up은 한 단계 크게, down은 한 단계 작게(끝에서는 그대로), reset은 보통. */
export function stepSize(now: SizeId, how: "up" | "down" | "reset"): SizeId {
  if (how === "reset") return 100;
  const i = SIZE_STEPS.indexOf(now) + (how === "up" ? 1 : -1);
  return SIZE_STEPS[Math.max(0, Math.min(SIZE_STEPS.length - 1, i))];
}

/**
 * 글자 크기 단축키인지. 브라우저의 확대와 같은 키다: 맥은 Cmd, 윈도우는 Ctrl과 함께 +(=), -, 0.
 * +는 Shift와 함께 치는 자판이 있어 Shift는 가리지 않는다. Alt나 다른 쪽 보조키가 함께 눌렸으면 아니다.
 * 글자(key)가 아니라 자리(code)로도 본다. 한글 자판이나 숫자판에서도 같은 자리의 키가 듣는다.
 */
export function sizeKey(e: Pick<KeyboardEvent, "code" | "key" | "metaKey" | "ctrlKey" | "altKey">, windows: boolean): "up" | "down" | "reset" | null {
  if (e.altKey || (windows ? !e.ctrlKey || e.metaKey : !e.metaKey || e.ctrlKey)) return null;
  if (e.code === "Equal" || e.code === "NumpadAdd" || e.key === "+" || e.key === "=") return "up";
  if (e.code === "Minus" || e.code === "NumpadSubtract" || e.key === "-") return "down";
  if (e.code === "Digit0" || e.code === "Numpad0" || e.key === "0") return "reset";
  return null;
}

const media = () => window.matchMedia("(prefers-color-scheme: dark)");

export function savedMode(): ThemeMode {
  try {
    return parseMode(localStorage.getItem(KEY));
  } catch {
    return "system";
  }
}

export function currentTheme(): ThemeId {
  return parseMode(document.documentElement.dataset.palette) === "system" ? "light" : (document.documentElement.dataset.palette as ThemeId);
}

function paint(mode: ThemeMode) {
  const next = resolveTheme(mode, media().matches);
  const root = document.documentElement;
  if (root.dataset.palette === next) return;
  root.dataset.palette = next;
  root.dataset.theme = THEMES[next].kind;
  for (const [k, v] of Object.entries(cssVars(next))) root.style.setProperty(k, v);
  window.dispatchEvent(new Event(THEME_EVENT));
}

/** 앱을 그리기 전에 한 번 부른다. 시스템을 따르는 동안에는 시스템이 바뀔 때 함께 바뀐다. */
export function startTheme() {
  paint(savedMode());
  media().addEventListener("change", () => paint(savedMode()));
}

export function setMode(mode: ThemeMode) {
  try {
    if (mode === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, mode);
  } catch {
    // 남기지 못해도 이번 실행에서는 바뀐다.
  }
  paint(mode);
}
