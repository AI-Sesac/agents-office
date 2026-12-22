import { span } from "../chatview";
import { EMPTY } from "../models";
import { noticeText } from "../notify";
import { msgRef, parseRefs, roomRef } from "../ref";
import { STATUS_NAME } from "../status";
import { parseClaudeUsage } from "../usage";
import { beforeEach, expect, it, vi } from "vitest";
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
  vi.stubGlobal("document", { documentElement: { lang: "" } });
});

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

it("navigator가 없는 환경은 영어를 기본으로 쓴다", () => {
  vi.stubGlobal("navigator", undefined);
  expect(systemLang()).toBe("en");
});

it("언어를 바꾸면 상태, 시간, 알림과 이미 읽은 사용량·모델을 영어로 표시한다", () => {
  const [window] = parseClaudeUsage("Current session: 27% used");
  const [model] = EMPTY.claude;
  expect(window.label).toBe("5시간");
  expect(model.note).toBe("복잡한 작업과 일상 업무");
  setLang("en");
  expect(STATUS_NAME).toEqual({ ok: "Connected", login: "Login required", verify: "Verification required", missing: "Not installed" });
  expect(span(8)).toBe("8s");
  expect(span(72)).toBe("1 min 12s");
  expect(noticeText("Demo", { problem: null, who: null, cards: 1 })).toEqual({ title: "Demo", body: "Confirmation required." });
  expect(window.label).toBe("5 hr");
  expect(model.note).toBe("Complex tasks and everyday work");
});

it("새 참조는 고른 언어로 쓰고 저장된 두 언어 형식을 모두 읽는다", () => {
  const id = "1234567890ab";
  const old = msgRef(id);
  setLang("en");
  expect(msgRef(id)).toBe("#message:12345678");
  expect(roomRef(id)).toBe("#room:12345678");
  expect(parseRefs(`${old} ${msgRef(id)} ${roomRef(id)}`)).toEqual([
    { kind: "msg", key: "12345678", token: old },
    { kind: "room", key: "12345678", token: roomRef(id) },
  ]);
  setLang("ko");
  expect(parseRefs("#message:12345678 #방:12345678").map(({ kind }) => kind)).toEqual(["msg", "room"]);
});

const samples: Record<string, unknown[]> = {
  actionOn: ["Open", "Example server"],
  site: ["example.com"], licensesCount: [2], revokeLabel: ["Demo", "Git"], morePlugins: ["Demo", 2],
  hookApproval: ["Demo"], mcpRefresh: ["Codex"], available: ["0.1.26"], progress: [50],
  removeFile: ["notes.txt"], usageOf: ["Codex", "Usage"], usageAt: ["2:38 PM"], loginTitle: ["Codex"],
  logoutTitle: ["Codex"], logoutBusy: ["Codex"],
  updateAi: ["Codex"], retryAi: ["Codex"],
  reasoningFor: ["Lead"], modelFor: ["Lead"], changeReviewer: ["Claude"], cardCount: [3], settingsShortcut: ["Ctrl"],
  chatUsagePercent: [50], terminalCount: [2], ref: ["Demo"], allowCommand: ["git"], messageNumber: [5], fileCount: [2], deleteAffected: [2],
  seconds: [8], minutes: [1], hours: [5], days: [2], resetAfter: ["1 min"],
  retry: ["Network", "1/3"], working: ["Claude"], cards: [2], otherRooms: [2], usage: ["Claude"],
  previous: ["Opus"], legacy: ["Luna"], default: ["High"],
  holds: ["Claude", "Lead"], offline: ["Claude"], off: ["Opus"], list: ["Claude"], model: ["Opus"], limit: ["Opus"], level: ["Opus", "Max"],
  ruleLink: ["AGENTS.md", "CLAUDE.md"],
  ruleSame: ["AGENTS.md", "CLAUDE.md"], ruleCopy: ["AGENTS.md", "CLAUDE.md"],
  handedOff: ["Build"], savedLength: [75], savedLengthFix: [75], browserQuestion: ["example.com"], startedTerminal: [1], commandTimeout: [10],
  title: ["0.1.26"], detail: [2],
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
