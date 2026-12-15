import { useT } from "../../hooks/useT";
import { useEffect, useState, type ReactNode } from "react";
import type { SessionUsage } from "../../backend";
import { Glyph } from "../../icons";
import { cleanTopic, showPath, type Room } from "../../rooms";
import { Veil } from "../../components/Veil";

/**
 * 팀장(1:1이면 그 AI)의 대화가 대화창을 얼마나 채웠는지와 새 대화 단추. 대화창 크기를 모르면(제미나이) 원그래프 없이 단추만 둔다.
 * 정해진 만큼 차면 앱이 스스로 새 대화로 옮긴다(talk.ts의 ROTATE_AT).
 */
export function TalkMeter({ usage, busy, onRenew }: { usage: SessionUsage | null; busy: boolean; onRenew: () => void }) {
  const t = useT();
  const share = usage?.used != null && usage.window ? Math.min(1, usage.used / usage.window) : null;
  const R = 8, C = 2 * Math.PI * R;
  return (
    <div className="meter" data-share={share === null ? "" : share.toFixed(3)}>
      {share !== null && (
        <span className="ring" role="img" aria-label={t.room.chatUsagePercent(Math.round(share * 100))} title={t.room.chatUsage}>
          <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true">
            <circle cx="10" cy="10" r={R} className="track" />
            <circle cx="10" cy="10" r={R} className="fill" strokeDasharray={`${share * C} ${C}`} transform="rotate(-90 10 10)" />
          </svg>
          {Math.round(share * 100)}%
        </span>
      )}
      <button type="button" className="small with-icon" data-renew disabled={busy || !usage} onClick={onRenew}><Glyph name="chatPlus" size={16} />{t.room.newChat}</button>
    </div>
  );
}

/** 방을 지우기 전에 묻는다. 대화는 되돌릴 수 없고, 폴더와 파일은 남는다. */
export function DeleteRoom({ room, working, onDelete, onClose }: { room: Room; working: boolean; onDelete: () => Promise<void>; onClose: () => void }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function run() {
    setBusy(true);
    setFailed(false);
    try {
      await onDelete();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  }
  return (
    <Veil onClose={onClose}>
      <div className="sheet narrow" role="alertdialog" aria-modal="true" aria-labelledby="delete-title" onKeyDown={(e) => e.key === "Escape" && onClose()}>
        <h2 id="delete-title">{t.room.deleteRoom}</h2>
        <p><strong>{room.topic}</strong><br />
          <span id="delete-effect">{room.kind === "sample" ? t.room.deleteSample : t.room.deleteEffect}</span>
        </p>
        {failed && <p id="delete-failed" className="problem" role="alert">{t.room.deleteFailed}</p>}
        <div className="actions">
          <button type="button" id="delete-cancel" autoFocus onClick={onClose}>{t.common.cancel}</button>
          <button type="button" id="delete-confirm" className="primary" disabled={busy || working} onClick={run}>{t.common.delete}</button>
        </div>
      </div>
    </Veil>
  );
}

/** 방의 가운데: 대화와 터미널. 터미널 탭에는 돌고 있는 터미널 수를 붙인다. */
export type Pane = "talk" | "term" | "split";
export function Panes({ pane, running, onPane }: { pane: Pane; running: number; onPane: (p: Pane) => void }) {
  const t = useT();
  return (
    <div className="views panes" role="group" aria-label={t.room.view}>
      <button type="button" id="pane-talk" className="small with-icon" title={t.common.chat} aria-pressed={pane === "talk"} onClick={() => onPane("talk")}><Glyph name="chat" size={18} /><span className="sr-only">{t.common.chat}</span></button>
      <button type="button" id="pane-term" className="small with-icon" title={t.common.terminal} aria-pressed={pane === "term"} onClick={() => onPane("term")}><Glyph name="terminal" size={18} /><span className="sr-only">{running > 0 ? t.room.terminalCount(running) : t.common.terminal}</span></button>
      <button type="button" id="pane-split" className="small with-icon" title={t.room.split} aria-pressed={pane === "split"} onClick={() => onPane("split")}><Glyph name="split" size={18} /><span className="sr-only">{t.room.split}</span></button>
    </div>
  );
}

export function Topic({ room, busy, panes, onSave, onFolder, onDelete }: { room: Room; busy: boolean; panes: ReactNode; onSave: (topic: string) => Promise<void>; onFolder: () => void; onDelete: () => void }) {
  const t = useT();
  const [draft, setDraft] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => setDraft(null), [room.id]);
  useEffect(() => { if (draft === null) setFailed(false); }, [draft]);

  if (draft === null) {
    return (
      <header className="head">
        <h1 id="topic">{room.topic}</h1>
        <button id="topic-edit" className="icon" aria-label={t.room.renameTopic} onClick={() => setDraft(room.topic)}>
          <Glyph name="pencil" />
        </button>
        <span className="grow" />
        {room.kind !== "sample" && panes}
        <div className="row room-actions">
          {room.kind !== "sample" && <button id="room-folder" className="small with-icon" title={showPath(room.folder)} onClick={onFolder}><Glyph name="folder" size={18} />{t.common.folder}</button>}
          <button id="room-delete" className="small with-icon" disabled={busy} onClick={onDelete}><Glyph name="trash" size={18} />{t.common.delete}</button>
        </div>
      </header>
    );
  }
  const name = cleanTopic(draft);
  return (
    <form
      className="head"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!name) return;
        setFailed(false);
        try {
          if (name !== room.topic) await onSave(name);
          setDraft(null);
        } catch {
          setFailed(true);
        }
      }}
      onKeyDown={(e) => e.key === "Escape" && setDraft(null)}
    >
      <input id="topic-input" aria-label={t.common.topic} autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onFocus={(e) => e.target.select()} />
      {/* 좁을 때 칸과 단추를 두 줄로 나누는 자리. 주제를 보일 때의 두 줄과 높이가 같아야 편집을 오갈 때 대화가 밀리지 않는다. */}
      <span className="grow" />
      {failed && <span id="topic-failed" className="problem" role="alert">{t.common.saveFailed}</span>}
      <button type="submit" id="topic-save" className="primary" disabled={!name}>{t.common.save}</button>
      <button type="button" id="topic-cancel" onClick={() => setDraft(null)}>{t.common.cancel}</button>
    </form>
  );
}
