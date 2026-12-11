import { en } from "./en";
import { ko, type Dict } from "./ko";

export type Lang = "ko" | "en";
export type LangChoice = Lang | "system";

const KEY = "office.lang";
const listeners = new Set<() => void>();

export function systemLang(languages: readonly string[] = globalThis.navigator?.languages ?? []): Lang {
  return languages[0]?.toLowerCase().startsWith("ko") ? "ko" : "en";
}

export function savedLang(): LangChoice {
  const saved = globalThis.localStorage?.getItem(KEY);
  return saved === "ko" || saved === "en" ? saved : "system";
}

export function lang(): Lang {
  const saved = savedLang();
  return saved === "system" ? systemLang() : saved;
}

function syncLang() {
  document.documentElement.lang = lang();
  for (const listener of listeners) listener();
}

export function startLang() {
  syncLang();
  window.addEventListener("languagechange", syncLang);
  window.addEventListener("storage", (event) => {
    if (event.key === KEY || event.key === null) syncLang();
  });
}

export function setLang(choice: LangChoice) {
  if (choice === "system") localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, choice);
  syncLang();
}

export function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => { listeners.delete(fn); };
}

export const locale = (): "ko-KR" | "en-US" => lang() === "ko" ? "ko-KR" : "en-US";
export const tr = (): Dict => lang() === "ko" ? ko : en;
