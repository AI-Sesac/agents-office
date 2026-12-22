import { locale, tr } from "./i18n/lang";
import type { Backend } from "./backend";
import { AI_NAME, type Ai } from "./roles";
import { STATUS_NAME, type AiStatus } from "./status";

/**
 * 구독 사용량. AI를 부르지 않고 읽으므로 사용량이 나가지 않는다. (docs/CLI_FLAGS.md "사용량 읽기")
 * 클로드: `claude -p "/usage"`(글)와 `claude auth status`(플랜). 코덱스: `codex app-server`의 `account/rateLimits/read`. 제미나이: `agy -p "/usage"`.
 */
/** scope는 일부 모델에만 걸리는 한도의 이름이다(예: Fable). 없으면 그 AI 전체의 한도다. */
export type Window = { label: string; used: number; resetsAt: number | null; scope?: string };
export type Usage = { plan: string | null; windows: Window[]; credits?: string | null };
export type UsageMap = Partial<Record<Ai, Usage | null>>;

const MONTH: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11 };

/**
 * "Dec 1 at 5:59pm", "Dec 7, 3am"(윈도우의 CLI가 이렇게 쓴다), "5:59pm"(날짜 없음)을 이 기기의 시각으로 읽는다.
 * 날짜가 없는데 이미 지난 시각이면 내일로, 날짜가 있는데 하루 넘게 지났으면 다음 해로 본다.
 */
export function parseReset(text: string, now = new Date()): number | null {
  const m = /(?:([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2})(?:\s+at\s+|,\s*|\s+))?(\d{1,2})(?::(\d{2}))?\s*(am|pm)/i.exec(text);
  if (!m) return null;
  let hour = Number(m[3]) % 12;
  if (m[5].toLowerCase() === "pm") hour += 12;
  const d = new Date(now);
  if (m[1]) {
    const month = MONTH[m[1].toLowerCase()];
    if (month === undefined) return null;
    d.setMonth(month, Number(m[2]));
  }
  d.setHours(hour, Number(m[4] ?? 0), 0, 0);
  if (!m[1] && d.getTime() < now.getTime() - 60000) d.setDate(d.getDate() + 1);
  if (m[1] && d.getTime() < now.getTime() - 86400000) d.setFullYear(d.getFullYear() + 1);
  return d.getTime();
}

/** `claude -p "/usage"`의 글. "Current session: 27% used · resets Dec 1 at 5:59pm (Asia/Seoul)" 같은 줄을 읽는다. */
export function parseClaudeUsage(text: string, now = new Date()): Window[] {
  const out: Window[] = [];
  for (const line of text.split("\n")) {
    const m = /^\s*Current (session|week)(?:\s*\(([^)]+)\))?:\s*(\d+(?:\.\d+)?)%\s*used(.*)$/i.exec(line);
    if (!m) continue;
    const scope = m[2] && !/all models/i.test(m[2]) ? m[2] : null;
    const session = m[1].toLowerCase() === "session";
    out.push({
      get label() {
        const t = tr();
        return session ? t.format.hours(5) : scope ? `${t.limits.weekly} (${scope})` : t.limits.weekly;
      },
      ...(scope && { scope }),
      used: Number(m[3]),
      resetsAt: /resets/i.test(m[4]) ? parseReset(m[4], now) : null,
    });
  }
  return out;
}

/** `claude auth status`의 플랜. max → Max. */
export function claudePlan(json: string): string | null {
  try {
    const t = JSON.parse(json)?.subscriptionType;
    return typeof t === "string" && t ? t[0].toUpperCase() + t.slice(1) : null;
  } catch {
    return null;
  }
}

const windowName = (mins: number) => {
  const t = tr();
  if (mins === 10080) return t.limits.weekly;
  return mins % 1440 === 0 ? t.format.days(mins / 1440) : t.format.hours(Math.round(mins / 60));
};

const fiveHourWindow = (w: { windowDurationMins: unknown }) => Math.round(Number(w.windowDurationMins) / 60) === 5;

/** `account/rateLimits/read`의 결과. primary와 secondary 창, 플랜, 크레딧. */
export function parseCodexLimits(result: any): Usage {
  const r = result?.rateLimits ?? {};
  const windows = [r.primary, r.secondary]
    .filter((w) => w && typeof w.usedPercent === "number")
    .sort((a, b) => (fiveHourWindow(a) ? -1 : fiveHourWindow(b) ? 1 : 0))
    .map((w): Window => {
      const minutes = Number(w.windowDurationMins);
      return {
        get label() { return windowName(minutes); },
        used: w.usedPercent,
        resetsAt: typeof w.resetsAt === "number" ? w.resetsAt * 1000 : null,
      };
    });
  const plan = typeof r.planType === "string" && r.planType ? r.planType[0].toUpperCase() + r.planType.slice(1) : null;
  const balance = r.credits && !r.credits.unlimited && r.credits.balance != null ? Math.floor(Number(r.credits.balance)) : null;
  return { plan, windows, get credits() { return balance?.toLocaleString(locale()) ?? null; } };
}

const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12, "twenty-four": 24 };

/**
 * 제미나이 한도의 이름을 우리말로. "Weekly Limit Remaining"은 주간, "Five Hour Limit Remaining"은 5시간(맥북에어 2026-12-02).
 * 모르는 이름은 "Limit Remaining"을 떼고 그대로 둔다.
 */
export function agyWindowName(name: string): string {
  const n = name.trim();
  const t = tr();
  if (/weekly/i.test(n)) return t.limits.weekly;
  if (/daily/i.test(n)) return t.limits.daily;
  if (/monthly/i.test(n)) return t.limits.monthly;
  const hours = /(\d+|[a-z]+(?:-[a-z]+)?)[ -]hours?\b/i.exec(n);
  const h = hours ? Number(hours[1]) || NUMBERS[hours[1].toLowerCase()] : NaN;
  if (h > 0) return h % 24 === 0 ? t.format.days(h / 24) : t.format.hours(h);
  return n.replace(/\s*(limit\s*)?remaining$/i, "").trim() || n;
}

/** `agy -p "/usage"`의 탭 구분 줄: "Gemini Models\tWeekly Limit Remaining\t98%\t2026-12-05T17:19:14Z". 남은 양을 쓴 양으로 바꾼다. */
export function parseAgyUsage(text: string): Window[] {
  const rows = text.split("\n").map((l) => l.split("\t")).filter((c) => c.length >= 3 && /%/.test(c[2]));
  return rows.map((c) => {
    const left = Number(c[2].replace("%", ""));
    const group = c[0].trim().replace(/^Gemini Models$/i, "");
    const at = c[3] ? Date.parse(c[3].trim()) : NaN;
    return {
      get label() {
        const kind = agyWindowName(c[1]);
        return group && rows.length > 1 ? `${kind} (${group})` : kind;
      },
      ...(group && { scope: group }),
      used: Math.max(0, Math.min(100, 100 - left)), resetsAt: Number.isNaN(at) ? null : at,
    };
  });
}

/** 가장 많이 쓴 창. "내 AI" 칸에는 이것 하나만 보인다. */
export const topWindow = (u: Usage | null | undefined): Window | null => (u?.windows.length ? u.windows.reduce((a, b) => (b.used > a.used ? b : a)) : null);

/** 읽어 둔 사용량으로 그 모델의 한도를 다 썼는지. 읽지 못했으면 다 쓴 것으로 보지 않는다. 일부 모델의 한도는 이름이 맞는 모델에만 건다. */
export function exhausted(usage: Usage | null | undefined, model: string, now = Date.now()): boolean {
  const id = model.toLowerCase().split(/[-.]/);
  return !!usage?.windows.some((w) => w.used >= 100 && (w.resetsAt === null || w.resetsAt > now)
    && (!w.scope || w.scope.toLowerCase().split(/[^a-z0-9]+/).some((part) => /^[a-z]{3,}$/.test(part) && id.slice(1).includes(part))));
}

/** 초기화까지 남은 시간. "4시간 21분 후 초기화", "1일 7시간 후 초기화". */
export function untilReset(at: number | null, now = Date.now()): string {
  if (at === null) return "";
  const min = Math.max(0, Math.round((at - now) / 60000));
  const t = tr().format;
  if (min < 60) return t.resetAfter(t.minutes(min));
  const h = Math.floor(min / 60);
  if (h < 24) return t.resetAfter(min % 60 ? `${t.hours(h)} ${t.minutes(min % 60)}` : t.hours(h));
  const days = t.days(Math.floor(h / 24));
  return t.resetAfter(h % 24 ? `${days} ${t.hours(h % 24)}` : days);
}

/** 80% 이상은 경고색, 100%는 한도 초과. */
export const level = (used: number) => (used >= 100 ? "full" : used >= 80 ? "high" : "");
export const pct = (used: number) => (used >= 100 ? tr().limits.limit : `${Math.round(used)}%`);

type AiBrief = {
  kind: "ok" | "off" | "checking";
  used: number | null;
  pct: string | null;
  window: string | null;
  label: string;
  title: string;
};

export function aiBrief(ai: Ai, status: AiStatus | undefined, usage: Usage | null | undefined, now?: number): AiBrief {
  const name = AI_NAME[ai];
  const empty = { used: null, pct: null, window: null };
  if (!status || status === "ok" && usage === undefined) {
    const title = `${name}: ${tr().common.checking}`;
    return { ...empty, kind: "checking", label: status ? tr().bar.usage(name) : title, title };
  }
  if (status !== "ok") {
    const title = `${name}: ${STATUS_NAME[status]}`;
    return { ...empty, kind: "off", label: title, title };
  }
  const label = tr().bar.usage(name);
  const w = topWindow(usage);
  if (!w) return { ...empty, kind: "ok", label, title: `${name}: ${STATUS_NAME.ok}` };
  const percent = pct(w.used);
  const reset = untilReset(w.resetsAt, now);
  return {
    kind: "ok", used: w.used, pct: percent, window: w.label, label,
    title: `${name}: ${percent} (${w.label}${reset ? `, ${reset}` : ""})`,
  };
}

async function lines(backend: Backend, cmd: string, args: string[]): Promise<string> {
  const out: string[] = [];
  try {
    await backend.runCli({ runId: `usage-${cmd}-${crypto.randomUUID()}`, cmd, args, prompt: "" }, (l) => out.push(l));
  } catch {
    // 실패해도 나온 만큼은 읽어 본다.
  }
  return out.join("\n");
}

/** 코덱스: app-server를 띄워 한도를 묻고 답을 받으면 끈다. 입력을 닫으면 답하기 전에 끝나므로 열어 둔다. */
async function codexLimits(backend: Backend): Promise<Usage | null> {
  const runId = `usage-codex-${crypto.randomUUID()}`;
  const ask = [
    { id: 1, method: "initialize", params: { clientInfo: { name: "agent-office", version: "1" } } },
    { method: "initialized" },
    { id: 2, method: "account/rateLimits/read" },
  ].map((m) => JSON.stringify(m)).join("\n") + "\n";
  let got: Usage | null = null;
  const timer = setTimeout(() => void backend.cancel(runId), 15000);
  try {
    await backend.runCli({ runId, cmd: "codex", args: ["app-server"], prompt: ask, keepStdin: true }, (line) => {
      try {
        const j = JSON.parse(line);
        if (j?.id === 2) {
          if (j.result) got = parseCodexLimits(j.result);
          void backend.cancel(runId);
        }
      } catch {
        // 알림 줄 등은 버린다.
      }
    });
  } catch {
    // 끈 것도 여기로 온다.
  } finally {
    clearTimeout(timer);
  }
  return got;
}

/** AI 하나의 사용량. 읽지 못하면 null. */
export async function readUsage(backend: Backend, ai: Ai): Promise<Usage | null> {
  if (ai === "claude") {
    const [text, auth] = await Promise.all([lines(backend, "claude", ["-p", "/usage"]), lines(backend, "claude", ["auth", "status"])]);
    const windows = parseClaudeUsage(text);
    return windows.length ? { plan: claudePlan(auth), windows } : null;
  }
  if (ai === "codex") return codexLimits(backend);
  const windows = parseAgyUsage(await lines(backend, "agy", ["-p", "/usage"]));
  return windows.length ? { plan: null, windows } : null;
}
