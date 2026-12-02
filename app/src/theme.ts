/**
 * 화면의 테마. 시스템을 따르거나, 라이트나 다크로 고정한다. 고른 것은 이 기기에 남긴다.
 * 색은 styles.css가 <html data-theme>을 보고 바꾼다.
 */
export type ThemeMode = "system" | "light" | "dark";
export type Theme = "light" | "dark";

export const THEME_MODES: ThemeMode[] = ["system", "light", "dark"];
export const THEME_NAME: Record<ThemeMode, string> = { system: "시스템", light: "라이트", dark: "다크" };
/** 테마가 바뀌면 창에 이 이름의 사건을 낸다. 색을 코드로 들고 있는 곳(터미널)이 듣는다. */
export const THEME_EVENT = "office-theme";
const KEY = "office.theme";

/** 남겨 둔 값을 읽는다. 없거나 모르는 값이면 시스템을 따른다. */
export function parseMode(saved: string | null | undefined): ThemeMode {
  return saved === "light" || saved === "dark" ? saved : "system";
}

/** 지금 보일 테마. */
export function resolveTheme(mode: ThemeMode, systemDark: boolean): Theme {
  return mode === "system" ? (systemDark ? "dark" : "light") : mode;
}

const media = () => window.matchMedia("(prefers-color-scheme: dark)");

export function savedMode(): ThemeMode {
  try {
    return parseMode(localStorage.getItem(KEY));
  } catch {
    return "system";
  }
}

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === "dark" ? "dark" : "light";
}

function paint(mode: ThemeMode) {
  const next = resolveTheme(mode, media().matches);
  if (document.documentElement.dataset.theme === next) return;
  document.documentElement.dataset.theme = next;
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
