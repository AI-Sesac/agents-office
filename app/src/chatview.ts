import type { Live } from "./talk";
import type { Message } from "./rooms";

const TIME = new Intl.DateTimeFormat("ko-KR", { hour: "numeric", minute: "2-digit" });
const DAY = new Intl.DateTimeFormat("ko-KR", { month: "long", day: "numeric" });
const sameDay = (a: Date, b: Date) => a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** 말을 남긴 시각. 오늘이면 "오후 2:38", 다른 날이면 "11월 30일"(full이면 "11월 30일 오후 2:38"). 읽을 수 없으면 빈 글. */
export function clock(iso: string, now = new Date(), full = false): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  if (sameDay(d, now)) return TIME.format(d);
  return full ? `${DAY.format(d)} ${TIME.format(d)}` : DAY.format(d);
}

/** 걸린 시간. "8초", "1분 12초", "1시간 3분". */
export function span(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  if (s < 60) return `${s}초`;
  if (s < 3600) return s % 60 ? `${Math.floor(s / 60)}분 ${s % 60}초` : `${s / 60}분`;
  const m = Math.floor((s % 3600) / 60);
  return m ? `${Math.floor(s / 3600)}시간 ${m}분` : `${s / 3600}시간`;
}

/**
 * 답하는 AI가 지금 하는 일. 도구를 쓰는 중이면 그 일, 글이 흘러나오는 중이면 빈 글. 도구의 대상이 있으면 쌍점 뒤에 붙인다.
 * 글이 다시 흐르면 대화 진행 쪽이 도구를 지운다. 말한 뒤에 명령을 돌리는 AI(코덱스)의 일이 가려지지 않게 한다.
 */
export function doing(live: Pick<Live, "text" | "tool" | "detail">): string {
  if (!live.tool) return live.text ? "" : "생각 중";
  const what =
    /^(Read|Grep|Glob|LS)$/.test(live.tool) ? "읽는 중"
    : /^(Write|Edit|MultiEdit|NotebookEdit)$/.test(live.tool) ? "고치는 중"
    : /^Web/.test(live.tool) ? "찾는 중"
    : live.tool === "Bash" ? "명령 실행 중"
    : "작업 중";
  return live.detail ? `${what}: ${live.detail}` : what;
}

/** 마지막으로 본 순번(seen) 뒤에 온 AI의 첫 말. 그 앞에 "새 메시지" 선을 긋는다. 본 적 없는 방이면 null. */
export function firstNew(messages: Message[], seen: number | null): string | null {
  if (seen === null) return null;
  return messages.find((m) => m.seq > seen && m.author === "ai")?.id ?? null;
}

/** 대화 맵의 한 줄: 내 말을 한 줄로 줄인 것. */
export const oneLine = (m: Message) => m.body.replace(/\s+/g, " ").trim() || m.attachments.map((p) => p.split("/").pop()).join(", ");

/** 대화 맵의 찾기. 대소문자를 가리지 않는다. 번호는 원래 차례를 지킨다. */
export function filterMap(users: Message[], query: string): { n: number; m: Message }[] {
  const q = query.trim().toLowerCase();
  return users.map((m, i) => ({ n: i + 1, m })).filter(({ m }) => !q || oneLine(m).toLowerCase().includes(q));
}

/** 위쪽 절반 안에 머리가 들어온 마지막 내 말. 대화 맵에서 지금 위치로 표시한다. 가운데로 찾아간 말이 지금 위치가 된다. tops는 대화창 위에서 잰 각 말의 위치다. */
export function spotOf(tops: number[], height: number): number {
  let at = 0;
  tops.forEach((t, i) => { if (t <= height * 0.5) at = i; });
  return at;
}
