/**
 * 방의 터미널과 팀장. 팀장은 터미널의 마지막 출력을 받고, 답에 적은 키를 터미널에 보낼 수 있다(대표님 결정, 2026-12-02).
 * 키 보내기는 확인을 거치지 않는다. 지우기, 설치, 올리기, 결제에는 키를 쓰지 않도록 지시한다. (docs/기술명세.md 4.13)
 */
import type { Backend, TermInfo } from "./backend";

/** 팀장에게 보이는 터미널 하나의 마지막 출력 줄 수. */
export const TAIL_LINES = 30;

const KEYS = /<keys\b([^>]*)>([\s\S]*?)<\/keys>/gi;

/** 답에서 키 보내기를 읽는다. to는 터미널 번호다. 번호가 없거나 키가 빈 것은 버린다. 덩어리는 바깥 줄바꿈을 떼고, 같은 줄에서 시작하면 끝 줄바꿈을 Enter로 남긴다. */
export function parseKeys(text: string): { to: number; keys: string }[] {
  const out: { to: number; keys: string }[] = [];
  for (const m of text.matchAll(KEYS)) {
    const to = Number(/to\s*=\s*["']?(\d+)/i.exec(m[1])?.[1]);
    const body = m[2];
    const keys = /^\s*\n/.test(body)
      ? body.replace(/^\s*\n|\n\s*$/g, "")
      : body.replace(/(\n)[ \t]+$/, "$1");
    if (to > 0 && keys) out.push({ to, keys });
  }
  return out;
}

const NAMED: Record<string, string> = {
  enter: "\r", tab: "\t", esc: "\x1b", space: " ", backspace: "\x7f",
  up: "\x1b[A", down: "\x1b[B", right: "\x1b[C", left: "\x1b[D",
};

/** 키 표기를 터미널에 넣을 글로 바꾼다. {enter}, {ctrl-c} 같은 이름을 쓰고, 줄바꿈은 Enter다. 모르는 이름은 그대로 둔다. */
export function keyBytes(keys: string): string {
  return keys.replace(/\r?\n/g, "\r").replace(/\{([a-z]+(?:-[a-z])?)\}/gi, (whole, name: string) => {
    const n = name.toLowerCase();
    const ctrl = /^ctrl-([a-z])$/.exec(n);
    if (ctrl) return String.fromCharCode(ctrl[1].charCodeAt(0) - 96);
    return NAMED[n] ?? whole;
  });
}

/** 터미널 출력에서 색과 커서 이동 같은 제어 문자를 뺀다. 덮어쓴 줄(\r)은 마지막 것만 남긴다. */
export function plain(text: string): string {
  return text
    .replace(/\x1b\][^\x07\x1b]*(\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, "")
    .replace(/\x1b[@-Z\\-_]/g, "")
    .split("\n")
    .map((l) => l.replace(/\r+$/, "").split("\r").at(-1) ?? "")
    .join("\n")
    .replace(/[\x00-\x08\x0b-\x1f\x7f]/g, "");
}

export const tail = (text: string, lines = TAIL_LINES) => plain(text).trimEnd().split("\n").slice(-lines).join("\n");

const label = (t: TermInfo) => `터미널 ${t.n}: ${t.command ?? "셸"} (${t.running ? "실행 중" : `끝남${t.code !== null ? `, 종료 코드 ${t.code}` : ""}`})`;

/** 팀장에게 붙이는 방의 터미널 상황. 터미널이 없으면 빈 글. */
export async function termNote(backend: Backend, roomId: string): Promise<string> {
  const terms = await backend.listTerms(roomId);
  if (terms.length === 0) return "";
  const parts = await Promise.all(
    terms.map(async (t) => {
      if (!t.running) return label(t);
      const out = tail((await backend.termBuffer(t.id).catch(() => ({ data: "" }))).data);
      return `${label(t)}\n마지막 출력:\n${out || "(없음)"}`;
    }),
  );
  return `[이 방의 터미널: 앱이 붙인 것]\n${parts.join("\n\n")}\n\n`;
}

/** 키를 보낸다. 없는 번호나 끝난 터미널은 건너뛰고, 보낸 것과 못 보낸 것을 돌려준다. */
export async function sendKeys(backend: Backend, roomId: string, sends: { to: number; keys: string }[]): Promise<{ sent: number[]; missed: number[] }> {
  const terms = await backend.listTerms(roomId);
  const sent: number[] = [];
  const missed: number[] = [];
  for (const s of sends) {
    const t = terms.find((x) => x.n === s.to && x.running);
    if (!t) {
      missed.push(s.to);
      continue;
    }
    try {
      await backend.writeTerm(t.id, keyBytes(s.keys));
      sent.push(s.to);
    } catch {
      missed.push(s.to);
    }
  }
  return { sent, missed };
}

/** 팀장의 지시문에 붙이는 규칙. */
export const TERMINAL_RULE = `터미널
- 이 방에는 터미널이 있다. 사용자가 연 셸과, 승인된 start 카드의 명령이 거기서 돈다. 터미널이 있으면 [이 방의 터미널]로 번호, 명령, 마지막 출력이 온다.
- 터미널에 키를 보낼 수 있다. 답의 끝에 <keys to="번호">키</keys>를 쓴다. 예: flutter run의 핫 리로드는 <keys to="1">r</keys>, 핫 리스타트는 <keys to="1">R</keys>, 끝내기는 <keys to="1">q</keys>.
- 특수 키는 {enter}, {ctrl-c}, {esc}, {tab}, {up}, {down}으로 쓴다. 줄을 바꾸면 Enter다.
- 키를 보내면 잠시 뒤 [터미널에 키를 보낸 결과]로 그 뒤의 출력이 온다. 그것을 보고 사용자에게 알린다.
- 지우기, 설치, 인터넷에 올리기, 결제는 터미널에 키를 보내서 하지 않는다. 지우기, 올리기, 결제는 확인 카드로 구한다.
- 설치는 둘로 가른다. 이 폴더 안에 받는 프로젝트의 패키지는 카드 없이 권한 안에서 일반 도구로 진행한다. 전역 설치처럼 이 컴퓨터에 까는 것과 실제로 권한에 막힌 설치만 확인 카드로 구한다.`;

/**
 * 이어 가는 팀장 대화에 매번 붙이는 짧은 규칙. 지시문은 대화의 첫 턴에만 붙어, 이 기능 전에 시작한 대화는 start와 키 보내기를 모른다.
 * 그런 팀장이 nohup으로 뒤에 띄우는 실행 카드를 냈다(2026-12-02).
 */
export const TERMINAL_REMINDER = `[앱 안내: 사용자에게 옮기지 않는다] 끝나지 않는 명령(flutter run, 개발 서버)은 <confirm kind="start" summary="물음">명령</confirm>으로 구한다. 승인하면 이 방의 터미널에서 돈다. nohup이나 &로 뒤에 띄우지 않는다. 터미널에 키를 보낼 때는 <keys to="번호">키</keys>를 쓴다.\n\n`;

/** 키를 보낸 뒤 팀장에게 보내는 글. 그 뒤의 출력은 앞에 붙는 [이 방의 터미널]에 있다. */
export const keysResult = (missed: number[]) =>
  `[터미널에 키를 보낸 결과]\n${missed.length ? `보내지 못한 터미널: ${missed.join(", ")} (없거나 끝났다)\n` : ""}위 [이 방의 터미널]의 마지막 출력을 보고 사용자에게 결과를 알려 줘.`;
