import type { Backend } from "../backend";
import { BROWSER_STEP_MS, MAX_BROWSER_BATCH_MS, browserOpenAddress, classifyBrowserAddress, type BrowserLook } from "../browser";
import type { Confirm } from "../confirm";
import { ko } from "../i18n/ko";
import { tr } from "../i18n/lang";
import type { Ai, Role } from "../roles";
import type { Room } from "../rooms";
import type { Live } from "./types";

export function createTab(backend: Backend, { stopped, show, addCard }: {
  stopped: ReadonlySet<string>;
  show: (room: Room, role: Role, live: Live, change: Partial<Live>) => void;
  addCard: (room: Room, card: Pick<Confirm, "kind" | "summary" | "detail">, ai: Ai) => Promise<void>;
}) {
  const leadBrowser = new Map<string, Promise<void>>();
  const workBrowser = new Map<string, Role>();

  // 팀장이 탭을 놓았는지 기다린 자리에서 바로 다시 확인한다.
  function* waitForLead(roomId: string, stop: string) {
    while (leadBrowser.has(roomId) && !stopped.has(stop)) yield leadBrowser.get(roomId);
  }

  async function browseBatch(room: Room, role: Role, live: Live, steps: string[], stop: string) {
    const notes: string[] = [];
    let shot = false;
    const deadline = Date.now() + MAX_BROWSER_BATCH_MS;
    for (const step of steps) {
      if (stopped.has(stop)) break;
      // 마지막 명령과 화면 읽기에 Rust 명령 두 번의 최대 시간을 남긴다.
      if (Date.now() > deadline - 2 * BROWSER_STEP_MS) {
        notes.push("묶음의 시간 제한에 도달했습니다.");
        break;
      }
      const verb = step.split(/\s/, 1)[0];
      // workNote reads the original tool text; doing translates it for the screen.
      show(room, role, live, { tool: ko.settings.browserTitle, detail: ko.browserSteps[verb as keyof typeof ko.browserSteps] });
      const address = browserOpenAddress(step);
      const target = address === null ? null : classifyBrowserAddress(address);
      if (address !== null && !target) {
        notes.push("open 실패: 허용되지 않는 주소입니다.");
        break;
      }
      const result = await backend.browserDo(room.id, step).catch((error) => ({ ok: false, note: String(error) }));
      if (stopped.has(stop)) break;
      if (result.ok) {
        notes.push(`${verb} 됨`);
        shot ||= step === "shot";
        continue;
      }
      if (address !== null && target?.kind === "external" && result.note === `need_allow:${target.host}`) {
        if (role === "review") notes.push("open 실패: 검토는 계속 허용된 사이트만 열 수 있습니다.");
        else {
          await addCard(room, { kind: "browse", summary: tr().record.browserQuestion(target.host), detail: address }, live.ai);
          notes.push("open 대기: 사용자 확인이 필요합니다.");
        }
      } else {
        notes.push(`${verb} 실패: ${result.note}`);
      }
      break;
    }
    let look: BrowserLook | undefined;
    if (!stopped.has(stop) && Date.now() <= deadline - BROWSER_STEP_MS) {
      look = await backend.browserLook(room.id, shot).catch((error) => {
        notes.push(`화면 읽기 실패: ${String(error)}`);
        return undefined;
      });
    }
    return { notes, look };
  }

  return { leadBrowser, workBrowser, waitForLead, browseBatch };
}
