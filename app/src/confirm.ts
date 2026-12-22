import { ko } from "./i18n/ko";
import { tr } from "./i18n/lang";
import { classifyBrowserAddress } from "./browser";
import { AIS, type Ai } from "./roles";

/**
 * 확인 카드. 되돌리기 어려운 일은 AI가 하지 못하고, 사용자가 승인하면 앱이 실행한다. (docs/기획서.md 6.5, docs/기술명세.md 4.6)
 */
export type ConfirmKind = "delete" | "export" | "install" | "uninstall" | "publish" | "pay" | "run" | "start" | "plan" | "halt" | "browse";
export type ConfirmStatus = "pending" | "later" | "approved" | "running" | "done" | "failed" | "dismissed";
export type DeletePreview = { links: number[]; affected: string[]; stamp: string };

export type Confirm = {
  id: string;
  roomId: string;
  kind: ConfirmKind;
  /** 카드의 제목. AI가 쓴 한 줄의 물음. */
  summary: string;
  /** delete, export는 방의 폴더에서 본 파일 경로(줄마다 하나). plan은 팀장이 사용자와 합의한 내용(설계에게 그대로 간다), halt는 작업을 멈추는 까닭. browse는 열 주소. 나머지는 승인 뒤 방의 폴더에서 실행할 명령. */
  detail: string;
  status: ConfirmStatus;
  result: string | null;
  createdAt: string;
  decidedAt: string | null;
  /** 카드를 쓴 AI. 이것을 적기 전에 만든 카드에는 없다. 화면에 보이지 않는다. */
  ai?: Ai | null;
  /** 삭제를 승인할 때 본 미리보기. 실행 대기열에만 둔다. */
  deleteStamp?: string;
};

/** 카드의 글을 쓴 AI. 적혀 있지 않거나 모르는 값이면 짐작하지 않고 모든 AI를 출처로 본다. */
export const cardAuthors = (card: Pick<Confirm, "ai">): Ai[] => (card.ai && AIS.includes(card.ai) ? [card.ai] : [...AIS]);

export const KINDS: ConfirmKind[] = ["delete", "export", "install", "uninstall", "publish", "pay", "run", "start", "plan", "halt", "browse"];
/** 실행 버튼의 이름. */
export const ACTION: Record<ConfirmKind, string> = {
  get delete() { return tr().common.delete; },
  get export() { return tr().confirmAction.export; },
  get install() { return tr().confirmAction.install; },
  get uninstall() { return tr().confirmAction.uninstall; },
  get publish() { return tr().confirmAction.publish; },
  get pay() { return tr().confirmAction.pay; },
  get run() { return tr().confirmAction.run; },
  get start() { return tr().confirmAction.run; },
  get plan() { return tr().confirmAction.plan; },
  get halt() { return tr().confirmAction.halt; },
  get browse() { return tr().confirmAction.browse; },
};
/** 하면 어떻게 되는지 한 줄. */
export const EFFECT: Record<ConfirmKind, string> = {
  get delete() { return tr().confirmEffect.delete; },
  get export() { return tr().confirmEffect.export; },
  get install() { return tr().confirmEffect.install; },
  get uninstall() { return tr().confirmEffect.uninstall; },
  get publish() { return tr().confirmEffect.publish; },
  get pay() { return tr().confirmEffect.pay; },
  get run() { return tr().confirmEffect.run; },
  get start() { return tr().confirmEffect.start; },
  get plan() { return tr().confirmEffect.plan; },
  get browse() { return tr().confirmEffect.browse; },
  get halt() { return tr().confirmEffect.halt; },
};
/**
 * 카드에 보일 종류. 설치로 온 것이라도 명령이 제거이면 제거로 보인다.
 * AI가 설치한 것을 지우는 일을 install로 적어 보내는 일이 있었다. 물음은 "지울까요?"인데 버튼이 "설치"로 나오면 안 된다.
 */
export function shownKind(card: Pick<Confirm, "kind" | "detail">): ConfirmKind {
  return card.kind === "install" && /(^|\s)(uninstall|remove|rm|purge|autoremove)(\s|$)/i.test(card.detail) && !/(^|\s)(install|add)(\s|$)/i.test(card.detail) ? "uninstall" : card.kind;
}

/** 무엇이든 돌릴 수 있는 프로그램. 이것을 계속 허용하면 사실상 모든 명령을 허용하는 것이라 묻지 않는 대상으로 삼지 않는다. */
const OPEN_ENDED = new Set(["sh", "bash", "zsh", "fish", "dash", "env", "sudo", "su", "doas", "eval", "exec", "xargs", "nohup", "time", "command", "osascript", "open",
  "python", "python3", "node", "deno", "bun", "bunx", "npx", "pnpx", "ruby", "perl", "php", "lua", "pwsh", "powershell", "cmd", "rm", "mv", "dd", "chmod", "chown", "curl", "wget", "ssh", "scp", "git"]);

/**
 * 실행 카드를 "계속 허용"할 때 기억하는 프로그램 이름. 한 줄짜리 단순한 명령만 된다(이어 붙이기, 파이프, 치환, 넘겨 쓰기가 없는 것).
 * 무엇이든 돌릴 수 있는 프로그램(셸, 언어 실행기, sudo 등)과 지우기, 내려받기 같은 것은 기억하지 않는다. 안 되면 null.
 */
export function allowKey(card: Pick<Confirm, "kind" | "detail">): string | null {
  if (card.kind === "browse") {
    const target = classifyBrowserAddress(card.detail);
    return target?.kind === "external" ? `site:${target.host}` : null;
  }
  if (card.kind !== "run") return null;
  const line = card.detail.trim();
  if (!line || /[\n;&|`$<>(){}\\]/.test(line)) return null;
  const program = line.split(/\s+/)[0];
  if (!/^[A-Za-z0-9._\/-]+$/.test(program)) return null;
  const name = program.split("/").pop()!;
  return OPEN_ENDED.has(name) ? null : program;
}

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
    if (kind !== "browse" && KINDS.includes(kind) && summary && detail) out.push({ kind, summary, detail });
  }
  return out;
}

/**
 * 역할 지시문에 붙이는 규칙. 카드가 잦으면 사용자가 읽지 않고 누르게 되므로 위험한 일에만 내게 한다(2026-12-19).
 * 명령 카드의 내용은 그대로 실행되므로 목적과 영향은 summary에 쓰게 한다.
 */
export const CONFIRM_RULE = `되돌리기 어려운 일
- 파일 지우기, 이 폴더 밖으로 내보내기, 설치와 제거(전역 설치처럼 이 컴퓨터에 까는 것), 인터넷에 올리기, 결제, 끝나지 않는 명령 띄우기는 직접 하지 않고 사용자의 승인을 구한다.
- 다른 사람에게 보내기, 유료 호출, 데이터 초기화, 되돌리기 어려운 덮어쓰기처럼 위에 없어도 위험한 일은 네 권한으로 되더라도 먼저 묻는다. 맞는 카드가 없으면 실행하지 말고 대상과 영향을 쉬운 말로 설명해 사용자의 확인을 받는다. 사용자와 직접 말하지 않는 담당은 보고에 적어 팀장이 묻게 한다. run 카드로 바꿔 구하지 않고, 확인받은 범위만 한다.
- 그 밖에 네 권한으로 되고 되돌리기 쉬운 일은 승인을 구하지 않는다. 이 폴더 안에 받는 프로젝트의 패키지 설치(npm install, flutter pub get 같은 것), 빌드, 시험이 여기에 든다.
- 명령이 실패하면 까닭부터 가른다. 코드나 설정의 오류, 빠진 패키지, 틀린 명령은 일반 오류다. 카드를 내지 말고 고쳐서 다시 해 본다. 실제로 권한에 막혔을 때(셸이 거부됨, 폴더 밖 쓰기, 네트워크 차단, 로컬 소켓)만 실행을 구한다.
- 승인이 필요한 일을 다른 명령이나 스크립트에 묶거나 터미널로 돌려서 하지 않는다. 카드에는 물음에 밝힌 일만 담는다.
- 승인은 답의 끝에 아래 모양으로 구한다. 사용자가 승인하면 앱이 실행하고, 결과가 [확인 카드 결과]로 온다.

<confirm kind="delete" summary="더 쓰지 않는 옛 사진 3개를 휴지통으로 옮길까요?">
old/a.jpg
old/b.jpg
old/c.jpg
</confirm>

- 이 카드의 kind는 delete(파일 지우기), export(폴더 밖으로 내보내기), install(설치), uninstall(설치한 것 제거), publish(인터넷에 올리기), pay(결제), run(권한에 막힌 명령 실행), start(끝나지 않는 명령을 터미널에서 띄우기) 가운데 하나다.
- run에는 스스로 끝나는 명령만 쓴다(빌드, 시험). 10분이 지나면 멈춘다.
- 개발 서버, flutter run, 앱을 띄워 둔 채 기다리는 명령처럼 끝나지 않는 명령은 start로 구한다. 승인하면 이 방의 터미널에서 계속 돈다. nohup이나 &로 뒤에 띄워 run으로 구하지 않는다(터미널에 붙지 않아 키를 보낼 수 없고, 앱을 꺼도 남는다).
- summary는 사용자에게 보일 한 문장의 물음이다. 무엇을 위해 무엇을 하는지 쉬운 말로 쓰고, 사용자가 알아야 할 영향(비용, 공개 범위, 이 컴퓨터에 남는 것 같은 것)이 있으면 함께 밝힌다.
- 안에는 delete와 export는 이 폴더에서 본 파일 경로를 한 줄에 하나씩, install부터 start까지는 이 폴더에서 실행할 명령의 원문만 쓴다. 명령에 설명을 섞거나 줄여 쓰지 않는다.
- 카드로 물은 것을 채팅에서 다시 묻지 않는다. 승인을 권하거나 재촉하지 않는다.
- 확인을 구했다고 해서 된 것이 아니다. 결과가 오기 전에는 했다고 말하지 않는다.`;

/** 실행 결과를 팀장에게 알리는 글. */
export function promptAction(kind: ConfirmKind): string {
  if (kind === "delete") return ko.common.delete;
  return ko.confirmAction[kind === "start" ? "run" : kind];
}

export function resultPrompt(card: Pick<Confirm, "kind" | "summary" | "detail">, ok: boolean, result: string): string {
  return `[확인 카드 결과: ${ok ? "사용자가 승인했고 실행됐다" : "사용자가 승인했지만 실행에 실패했다"}]\n물음: ${card.summary}\n종류: ${promptAction(shownKind(card))}\n내용:\n${card.detail}${result ? `\n결과:\n${result}` : ""}\n\n사용자에게 결과를 알려 줘.`;
}
