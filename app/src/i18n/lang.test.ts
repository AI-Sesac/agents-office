import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { en } from "./en";
import { ko } from "./ko";
import { lang, locale, savedLang, setLang, subscribe, systemLang, tr } from "./lang";

const KEY = "office.lang";

beforeEach(() => {
  const storage = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
  vi.stubGlobal("navigator", { languages: ["ko-KR"] });
  vi.stubGlobal("document", { documentElement: { lang: "" } });
});

afterEach(() => vi.unstubAllGlobals());

it.each([
  [["ko"], "ko"], [["ko-KR"], "ko"], [["KO-kr"], "ko"],
  [["en-US"], "en"], [["ja-JP"], "en"], [["zh-CN"], "en"],
  [[], "en"], [["en-US", "ko"], "en"],
] as const)("systemLang(%j) → %s", (languages, expected) => {
  expect(systemLang(languages)).toBe(expected);
});

it.each([[null, "system"], ["ko", "ko"], ["en", "en"], ["fr", "system"]])(
  "savedLang(%s) → %s", (saved, expected) => {
    if (saved !== null) localStorage.setItem(KEY, saved);
    expect(savedLang()).toBe(expected);
  },
);

it("동기화한 언어를 알리고 시스템으로 돌아갈 때 저장 값을 지운다", () => {
  const observed = vi.fn(() => [lang(), document.documentElement.lang, locale()]);
  const unsubscribe = subscribe(observed);
  setLang("en");
  expect(localStorage.getItem(KEY)).toBe("en");
  expect(observed).toHaveLastReturnedWith(["en", "en", "en-US"]);
  expect(tr()).toBe(en);
  setLang("system");
  expect(localStorage.getItem(KEY)).toBeNull();
  expect(observed).toHaveLastReturnedWith(["ko", "ko", "ko-KR"]);
  expect(tr()).toBe(ko);
  unsubscribe();
  setLang("ko");
  expect(observed).toHaveBeenCalledTimes(2);
});

const samples: Record<string, unknown[]> = {
  site: ["example.com"], revokeLabel: ["Demo", "Git"], morePlugins: ["Demo", 2],
  hookApproval: ["Demo"], mcpRefresh: ["Codex"], available: ["0.1.26"], progress: [50],
  removeFile: ["notes.txt"], usageOf: ["Codex", "Usage"], usageAt: ["2:38 PM"], loginTitle: ["Codex"],
  reasoningFor: ["Lead"], modelFor: ["Lead"], changeReviewer: ["Claude"], cardCount: [3], settingsShortcut: ["Ctrl"],
  chatUsagePercent: [50], terminalCount: [2], ref: ["Demo"], allowCommand: ["git"], messageNumber: [5], fileCount: [2],
};

function shape(value: unknown, key = ""): unknown {
  if (typeof value === "function") {
    expect(samples).toHaveProperty(key);
    expect(value(...samples[key])).not.toMatch(/\p{Script=Hangul}/u);
    return "function";
  }
  if (typeof value === "string") {
    expect(value).not.toMatch(/\p{Script=Hangul}/u);
    return "string";
  }
  return Object.fromEntries(Object.entries(value as Record<string, unknown>)
    .map(([name, item]) => [name, shape(item, name)]));
}

function koreanShape(value: unknown): unknown {
  if (typeof value !== "object" || value === null) return typeof value;
  return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, koreanShape(item)]));
}

it("영어 사전의 키 모양은 한국어와 같고 모든 글에 한글이 없다", () => {
  expect(shape(en)).toEqual(koreanShape(ko));
});
