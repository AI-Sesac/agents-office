import { tr } from "./i18n/lang";
import { AI_NAME } from "./roles";
import type { Ended, Problem } from "./talk";

export const PROBLEM_NAME: Record<Problem, string> = { auth: "로그인 필요", limit: "한도 초과", server: "서버 오류", network: "연결 끊김", model: "쓸 수 있는 모델 없음", hook: "훅 실패", mcp: "MCP 서버 확인 실패", mcpTimeout: "MCP 서버 확인 시간 초과", failed: "응답을 받지 못했습니다" };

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
  return { title, body: cards ? "확인이 필요합니다." : "작업을 마쳤습니다." };
}

export const TEST_NOTICE = { title: "Agent Office", get body() { return tr().settings.notifyBody; } };
