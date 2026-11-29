/**
 * 확인 카드. 되돌리기 어려운 일은 AI가 하지 못하고, 사용자가 승인하면 앱이 실행한다. (docs/기획서.md 6.5, docs/기술명세.md 4.6)
 */
export type ConfirmKind = "delete" | "export" | "install" | "publish" | "pay";
export type ConfirmStatus = "pending" | "later" | "approved" | "running" | "done" | "failed";

export type Confirm = {
  id: string;
  roomId: string;
  kind: ConfirmKind;
  /** 카드의 제목. AI가 쓴 한 줄의 물음. */
  summary: string;
  /** delete, export는 방의 폴더에서 본 파일 경로(줄마다 하나). 나머지는 승인 뒤 방의 폴더에서 실행할 명령. */
  detail: string;
  status: ConfirmStatus;
  result: string | null;
  createdAt: string;
  decidedAt: string | null;
};

export const KINDS: ConfirmKind[] = ["delete", "export", "install", "publish", "pay"];
/** 실행 버튼의 이름. */
export const ACTION: Record<ConfirmKind, string> = { delete: "지우기", export: "내보내기", install: "설치", publish: "올리기", pay: "결제" };
/** 하면 어떻게 되는지 한 줄. */
export const EFFECT: Record<ConfirmKind, string> = {
  delete: "지우면 휴지통으로 옮겨져요.",
  export: "고른 곳에 복사해 둬요.",
  install: "이 컴퓨터에 설치돼요.",
  publish: "올리면 누구나 볼 수 있어요.",
  pay: "실제로 돈이 나가요.",
};
/** 파일 목록을 받는 종류. 나머지는 명령을 받는다. */
export const takesFiles = (kind: ConfirmKind) => kind === "delete" || kind === "export";

const BLOCK = /<confirm\b([^>]*)>([\s\S]*?)<\/confirm>/gi;
const attr = (attrs: string, name: string) => new RegExp(`${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, "i").exec(attrs)?.slice(1).find((v) => v !== undefined) ?? "";

/** AI의 답에서 확인 요청을 읽는다. 종류를 모르거나 물음이나 내용이 빈 것은 버린다. */
export function parseConfirms(text: string): Pick<Confirm, "kind" | "summary" | "detail">[] {
  const out: Pick<Confirm, "kind" | "summary" | "detail">[] = [];
  for (const m of text.matchAll(BLOCK)) {
    const kind = attr(m[1], "kind").toLowerCase() as ConfirmKind;
    const summary = attr(m[1], "summary").trim();
    const detail = m[2].split("\n").map((l) => l.trim()).filter(Boolean).join("\n");
    if (KINDS.includes(kind) && summary && detail) out.push({ kind, summary, detail });
  }
  return out;
}

/** 역할 지시문에 붙이는 규칙. */
export const CONFIRM_RULE = `되돌리기 어려운 일
- 파일 지우기, 이 폴더 밖으로 내보내기, 설치, 인터넷에 올리기, 결제는 직접 하지 않는다. 권한이 없어 할 수도 없다.
- 그런 일이 필요하면 답의 끝에 아래 모양으로 사용자의 확인을 구한다. 사용자가 승인하면 앱이 실행하고, 결과가 [확인 카드 결과]로 온다.

<confirm kind="delete" summary="옛 사진 3개를 지울까요?">
old/a.jpg
old/b.jpg
old/c.jpg
</confirm>

- kind는 delete(지우기), export(폴더 밖으로 내보내기), install(설치), publish(인터넷에 올리기), pay(결제) 가운데 하나다.
- summary는 사용자에게 보일 한 문장의 물음이다. 쉬운 말로 쓴다.
- 안에는 delete와 export는 이 폴더에서 본 파일 경로를 한 줄에 하나씩, 나머지는 이 폴더에서 실행할 명령을 쓴다.
- 확인을 구했다고 해서 된 것이 아니다. 결과가 오기 전에는 했다고 말하지 않는다.`;

/** 실행 결과를 팀장에게 알리는 글. */
export function resultPrompt(card: Pick<Confirm, "kind" | "summary" | "detail">, ok: boolean, result: string): string {
  return `[확인 카드 결과: ${ok ? "사용자가 승인했고 실행됐다" : "사용자가 승인했지만 실행에 실패했다"}]\n물음: ${card.summary}\n종류: ${ACTION[card.kind]}\n내용:\n${card.detail}${result ? `\n결과:\n${result}` : ""}\n\n사용자에게 결과를 알려 줘.`;
}
