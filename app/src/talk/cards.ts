import type { Backend } from "../backend";
import { resultPrompt, takesFiles, type Confirm } from "../confirm";
import { tr } from "../i18n/lang";
import type { Role } from "../roles";
import type { Room } from "../rooms";

export function createCards(backend: Backend, { stopped, stopKey, tab, onChange, pendingCard, runLimitMs, termWaitMs }: {
  pendingCard: (roomId: string, id: string) => void;
  stopped: ReadonlySet<string>;
  stopKey: (roomId: string, role: Role) => string;
  tab: {
    waitForLead: (roomId: string, stop: string) => Iterable<Promise<void> | undefined>;
    workBrowser: Pick<Map<string, Role>, "set">;
  };
  onChange: (roomId: string, what: "log" | "terms") => void;
  runLimitMs: number;
  termWaitMs: number;
}) {
  /** 아직 누르지 않은 합의안 카드가 있는지. */
  async function openPlan(room: Room): Promise<boolean> {
    return (await backend.listConfirms(room.id)).some((c) => c.kind === "plan" && c.status === "pending");
  }

  /** 열려 있는 합의안 카드를 닫는다. 새 합의안이 오거나 일이 이미 넘어갔으면 옛 카드를 누를 까닭이 없다. */
  async function closePlans(room: Room): Promise<void> {
    for (const c of await backend.listConfirms(room.id)) {
      if (c.kind !== "plan" || (c.status !== "pending" && c.status !== "later")) continue;
      if (c.status === "pending") await backend.decideConfirm(c.id, false);
      await backend.dismissConfirm(c.id);
    }
  }

  /** 승인한 실행 카드를 돌리고 팀장에게 건넬 결과를 만든다. 지우기와 내보내기는 뒤쪽이, 명령은 방의 폴더에서 셸이 한다. */
  async function runCard(room: Room, card: Confirm, dest?: string): Promise<string> {
    let ok = true;
    let result = "";
    const stop = stopKey(room.id, "build");
    if (card.kind === "browse") {
      for (const waiting of tab.waitForLead(room.id, stop)) await waiting;
    }
    if (stopped.has(stop)) {
      await backend.decideConfirm(card.id, false);
      onChange(room.id, "log");
      return "";
    }
    if (card.kind === "browse") {
      tab.workBrowser.set(room.id, "build");
      const step = await backend.browserDo(room.id, `open ${card.detail}`, card.id)
        .catch((error) => ({ ok: false, note: String(error) }));
      try {
        await backend.finishConfirm(card.id, step.ok, step.note);
      } catch (error) {
        if (String(error) !== "not_running") throw error;
        // 꺼짐처럼 시작 전에 거절됐으면 같은 카드로 다시 시도할 수 있다.
        await backend.decideConfirm(card.id, false);
      }
      onChange(room.id, "log");
      return resultPrompt(card, step.ok, step.note);
    }
    try {
      const out = card.kind === "delete"
        ? await backend.runConfirm(card.id, dest, card.deleteStamp)
        : await backend.runConfirm(card.id, dest);
      if (!takesFiles(card.kind) && stopped.has(stop)) {
        await backend.finishConfirm(card.id, false, "");
        onChange(room.id, "log");
        return "";
      }
      if (card.kind === "start") {
        // 끝나지 않는 명령은 방의 터미널에서 띄워 둔다. 시간 제한이 없다. 출력은 팀장에게 터미널 상황으로 붙는다.
        try {
          const t = await backend.openTerm(room.id, room.folder, out);
          onChange(room.id, "terms");
          await new Promise((ok) => setTimeout(ok, termWaitMs));
          result = tr().record.startedTerminal(t.n);
        } catch (e) {
          ok = false;
          result = String(e);
        }
        await backend.finishConfirm(card.id, ok, result);
      } else if (!takesFiles(card.kind)) {
        const lines: string[] = [];
        const runId = `confirm-${card.id}`;
        // 실행 카드의 명령은 끝나지 않을 수 있다(개발 서버 같은 것). 정해진 시간이 지나면 멈춘다.
        let late = false;
        const timer = setTimeout(() => { late = true; void backend.cancel(runId); }, runLimitMs);
        try {
          await backend.runCli({ runId, cmd: "sh", args: ["-lc", out], prompt: "", cwd: room.folder }, (l) => lines.push(l));
        } catch (e) {
          ok = false;
          lines.push(late ? tr().record.commandTimeout(Math.round(runLimitMs / 60000)) : String(e));
        } finally {
          clearTimeout(timer);
        }
        result = lines.join("\n").slice(-2000);
        await backend.finishConfirm(card.id, ok, result);
      }
    } catch (e) {
      if (card.kind === "delete" && String(e) === "delete_changed") {
        pendingCard(room.id, card.id);
        return "";
      }
      ok = false;
      result = String(e);
    }
    onChange(room.id, "log");
    return resultPrompt(card, ok, result);
  }

  return { runCard, openPlan, closePlans };
}
