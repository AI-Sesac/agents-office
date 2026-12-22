import { tr } from "./i18n/lang";
import { AI_NAME } from "./roles";
import type { Ended, Problem } from "./talk";

export const PROBLEM_NAME: Record<Problem, string> = {
  get auth() { return tr().connection.login; },
  get verify() { return tr().connection.verify; },
  get limit() { return tr().limits.limit; },
  get server() { return tr().problems.server; },
  get network() { return tr().problems.network; },
  get model() { return tr().problems.model; },
  get hook() { return tr().problems.hook; },
  get readDenied() { return tr().problems.readDenied; },
  get denied() { return tr().problems.denied; },
  get mcp() { return tr().problems.mcp; },
  get mcpTimeout() { return tr().problems.mcpTimeout; },
  get save() { return tr().common.saveFailed; },
  get held() { return tr().problems.held; },
  get failed() { return tr().problems.failed; },
};

const NOTIFY_KEY = "office.notify";

export function savedNotify(): boolean {
  try { return localStorage.getItem(NOTIFY_KEY) === "1"; }
  catch { return false; }
}

export function saveNotify(enabled: boolean): void {
  try {
    if (enabled) localStorage.setItem(NOTIFY_KEY, "1");
    else localStorage.removeItem(NOTIFY_KEY);
  } catch {}
}

export function shouldNotify(enabled: boolean, focused: boolean): boolean {
  return enabled && !focused;
}

export function noticeText(topic: string, { problem, who, cards }: Ended) {
  const chars = Array.from(topic);
  const title = chars.length > 40 ? chars.slice(0, 40).join("") + "…" : topic;
  if (problem) {
    const name = PROBLEM_NAME[problem];
    return { title, body: who ? `${AI_NAME[who]}: ${name}` : name };
  }
  return { title, body: cards ? tr().notice.needsReview : tr().notice.finished };
}

export const TEST_NOTICE = { title: "Agent Office", get body() { return tr().settings.notifyBody; } };
