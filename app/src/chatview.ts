import { ko } from "./i18n/ko";
import { locale, tr } from "./i18n/lang";
import { down, up, type Win } from "./chatwindow";
import type { Live } from "./talk";
import { showPath, type Message } from "./rooms";

/** 삭제 카드에는 직속 폴더부터 보이고, 이름이 겹칠 때만 부모를 더 붙인다. */
export function deleteFilePaths(folder: string, detail: string) {
  const windowsPath = /^(?:[A-Za-z]:[\\/]|\\\\)/;
  const counts = new Map<string, number>();
  const paths = detail.split("\n").map((line) => line.trim()).filter(Boolean).map((path) => {
    const windows = windowsPath.test(path) || windowsPath.test(folder);
    const sep = windows ? "\\" : "/";
    const absolute = path.startsWith("/") || windowsPath.test(path) || (windows && path.startsWith("\\"));
    const root = folder.replace(windows ? /[\\/]+$/ : /\/+$/, "");
    const full = absolute || !folder ? path : root + sep + path;
    const display = (windows ? full.replaceAll("/", "\\") : full).split(sep).filter((part) => part !== ".").join(sep);
    const parts = display.split(sep).filter(Boolean);
    for (let i = parts.length - 2; i >= 0; i--) {
      const suffix = parts.slice(i).join(sep);
      counts.set(suffix, (counts.get(suffix) ?? 0) + 1);
    }
    return { full: showPath(display), parts, sep };
  });
  return paths.map(({ full, parts, sep }) => {
    // 심볼릭 링크 다음의 ..은 단순히 한 칸 지우면 다른 위치가 될 수 있다.
    if (parts.includes("..")) return { short: full, full };
    for (let i = parts.length - 2; i >= 0; i--) {
      const short = parts.slice(i).join(sep);
      if (counts.get(short) === 1) return { short, full };
    }
    return { short: full, full };
  });
}

const formatters = (language: ReturnType<typeof locale>) => ({
  time: new Intl.DateTimeFormat(language, { hour: "numeric", minute: "2-digit" }),
  day: new Intl.DateTimeFormat(language, { month: "long", day: "numeric" }),
});
const FORMATS = { "ko-KR": formatters("ko-KR"), "en-US": formatters("en-US") };
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** 말을 남긴 시각. 오늘이면 "오후 2:38", 다른 날이면 "11월 30일"(full이면 "11월 30일 오후 2:38"). 읽을 수 없으면 빈 글. */
export function clock(iso: string, now = new Date(), full = false): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const { time, day } = FORMATS[locale()];
  if (sameDay(d, now)) return time.format(d);
  return full ? `${day.format(d)} ${time.format(d)}` : day.format(d);
}

/** 걸린 시간. "8초", "1분 12초", "1시간 3분". */
export function span(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const t = tr().format;
  if (s < 60) return t.seconds(s);
  if (s < 3600) {
    const minutes = t.minutes(Math.floor(s / 60));
    return s % 60 ? `${minutes} ${t.seconds(s % 60)}` : minutes;
  }
  const hours = t.hours(Math.floor(s / 3600));
  const m = Math.floor((s % 3600) / 60);
  return m ? `${hours} ${t.minutes(m)}` : hours;
}

/**
 * 답하는 AI가 지금 하는 일. 도구를 쓰는 중이면 그 일, 글이 흘러나오는 중이면 빈 글. 도구의 대상이 있으면 쌍점 뒤에 붙인다.
 * 글이 다시 흐르면 대화 진행 쪽이 도구를 지운다. 말한 뒤에 명령을 돌리는 AI(코덱스)의 일이 가려지지 않게 한다.
 */
export function doing(live: Pick<Live, "text" | "tool" | "detail" | "retry" | "hook" | "asking">): string {
  // CLI가 서버 오류나 연결 문제로 스스로 다시 시도하는 중이다. 길면 몇 분이 걸려, 멈춘 것이 아님을 알린다.
  const t = tr();
  if (live.asking) return t.live.asking;
  if (live.retry) {
    const { network, code, attempt, max } = live.retry;
    const reason = network ? t.problems.network : `${t.problems.server}${code ? ` (${code})` : ""}`;
    return t.live.retry(reason, max ? `${attempt}/${max}` : String(attempt));
  }
  if (live.hook) return t.live.hook;
  if (!live.tool) return live.text ? "" : t.live.thinking;
  const what =
    /^(Read|Grep|Glob|LS)$/.test(live.tool) ? t.live.reading
    : /^(Write|Edit|MultiEdit|NotebookEdit)$/.test(live.tool) ? t.live.editing
    : /^Web/.test(live.tool) ? t.live.searching
    : live.tool === ko.settings.browserTitle ? t.live.browser
    : live.tool === "Bash" ? t.live.command
    : t.chat.working;
  const step = live.tool === ko.settings.browserTitle
    ? (Object.keys(ko.browserSteps) as (keyof typeof ko.browserSteps)[]).find((key) => ko.browserSteps[key] === live.detail)
    : undefined;
  const detail = step ? t.browserSteps[step] : live.detail;
  return detail ? `${what}: ${detail}` : what;
}

/** 마지막으로 본 순번(seen) 뒤에 온 AI의 첫 말. 그 앞에 "새 메시지" 선을 긋는다. 본 적 없는 방이면 null. */
export function firstNew(messages: Message[], seen: number | null): string | null {
  if (seen === null) return null;
  return messages.find((m) => m.seq > seen && m.author === "ai")?.id ?? null;
}

type EntryPosition = { kind: "restore" } | { kind: "firstNew"; id: string } | { kind: "bottom" };
type EntryScroll = { kind: "wait" } | { kind: "goMessage"; id: string; fallback: EntryPosition } | EntryPosition;

export function entryScroll(ready: boolean, target: string | undefined, savedSpot: { end: boolean } | undefined, firstNewId: string | null): EntryScroll {
  if (!ready) return { kind: "wait" };
  const fallback: EntryPosition = savedSpot && !savedSpot.end ? { kind: "restore" }
    : firstNewId ? { kind: "firstNew", id: firstNewId } : { kind: "bottom" };
  return target ? { kind: "goMessage", id: target, fallback } : fallback;
}

type WindowSlide = { kind: "up" | "down"; next: Win } | { kind: "stay" };

export function windowSlide(win: Win, len: number, top: number, prevTop: number, gap: number, edge: number, wheel: number): WindowSlide {
  const movement = wheel || top - prevTop;
  if (movement < 0 && win.from > 0 && top < edge) return { kind: "up", next: up(win, len) };
  if (movement > 0 && win.to < len && gap < edge) return { kind: "down", next: down(win, len) };
  return { kind: "stay" };
}

/** 대화 맵의 한 줄: 내 말을 한 줄로 줄인 것. */
export const oneLine = (m: Message) => m.body.replace(/\s+/g, " ").trim() || m.attachments.map((p) => p.split("/").pop()).join(", ");

/** 대화 맵의 찾기. 대소문자를 가리지 않는다. 번호는 원래 차례를 지킨다. */
export function filterMap(users: Message[], query: string): { n: number; m: Message }[] {
  const q = query.trim().toLowerCase();
  return users.map((m, i) => ({ n: i + 1, m })).filter(({ m }) => !q || oneLine(m).toLowerCase().includes(q));
}

/** 높이에 맞춰 눈금 사이를 5~16px로 두고, 넘치는 눈금은 구간을 옮겨 보여 준다. */
export function mapLayout(room: number, count: number): { max: number; pitch: number } {
  const max = Math.max(0, Math.min(count, Math.floor(room / 5)));
  return { max, pitch: max ? Math.min(16, room / max) : 0 };
}

/**
 * 대화 맵에 그릴 눈금의 첫 차례. 내 말이 max개를 넘으면 from부터 max개만 그린다.
 * 구간은 지금 위치가 끝에서 edge칸 안으로 들어올 때만 따라 움직인다. 그래야 지금 위치의 눈금이 띠 안에서 움직여 보인다. was는 앞서 그린 구간의 첫 차례다.
 * 눈금이 적으면 edge를 줄여 지금 위치가 가운데에 머물게 한다.
 */
export function mapFrom(count: number, spot: number, was: number, max: number, edge = 3): number {
  if (max <= 0 || count <= max) return 0;
  const e = Math.min(edge, Math.floor((max - 1) / 2));
  const from = Math.min(Math.max(was, spot + e + 1 - max), spot - e);
  return Math.max(0, Math.min(from, count - max));
}

/** 위쪽 절반 안에 머리가 들어온 마지막 내 말. 대화 맵에서 지금 위치로 표시한다. 가운데로 찾아간 말이 지금 위치가 된다. tops는 대화창 위에서 잰 각 말의 위치다. */
export function spotOf(tops: number[], height: number): number {
  let at = 0;
  tops.forEach((t, i) => { if (t <= height * 0.5) at = i; });
  return at;
}

/** 다시 읽은 말이 같으면 그리던 객체를 그대로 쓴다. */
export function keep(prev: Message[], next: Message[]): Message[] {
  const old = new Map(prev.map((m) => [m.id, m]));
  const kept = next.map((m) => {
    const p = old.get(m.id);
    return p && p.roomId === m.roomId && p.seq === m.seq && p.author === m.author && p.ai === m.ai
      && p.role === m.role && p.createdAt === m.createdAt && p.body === m.body && p.took === m.took
      && p.cut === m.cut && p.blocked === m.blocked && p.replyTo === m.replyTo
      && p.attachments.length === m.attachments.length && p.attachments.every((file, i) => file === m.attachments[i])
      ? p : m;
  });
  return kept.length === prev.length && kept.every((m, i) => m === prev[i]) ? prev : kept;
}

/** 그 말로 스크롤하고 잠깐 표시한다. 화면에 그 말이 없으면 false. */
export function jump(id: string, behavior: ScrollBehavior = "smooth"): boolean {
  const el = document.getElementById(`m-${id}`);
  if (!el) return false;
  const reducedMotion = typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.scrollIntoView({ block: "center", behavior: reducedMotion ? "instant" : behavior });
  // 다시 눌러도 표시되게 지웠다가 붙인다.
  el.classList.remove("flash");
  void el.offsetWidth;
  el.classList.add("flash");
  return true;
}

/** 대화 칸의 크기를 한 줄로. 크기가 바뀌었는지 볼 때 쓴다. */
export const boxOf = (el: HTMLElement) => `${el.clientWidth}x${el.clientHeight}`;
/** 대화 칸의 위쪽 끝(top)에 걸친 첫 말과, 그 말의 머리가 위쪽 끝에서 떨어진 거리. 말은 위에서 아래로 놓이므로 반씩 좁혀 찾는다. */
export function anchorOf(el: HTMLElement, top: number): { el: Element; off: number } | null {
  const kids = el.children;
  let lo = 0, hi = kids.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (kids[mid].getBoundingClientRect().bottom > top) hi = mid;
    else lo = mid + 1;
  }
  return lo < kids.length ? { el: kids[lo], off: kids[lo].getBoundingClientRect().top - top } : null;
}
