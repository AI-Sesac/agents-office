import { useState } from "react";
import { useT } from "../../hooks/useT";
import { Glyph } from "../../icons";
import { AI_NAME, ROLE_NAME } from "../../roles";
import { ON_WINDOWS } from "../../platform";
import type { Live } from "../../talk";

const GUIDE = "office.ocu.guide";

export function AppControl({ live, topic, stop }: { live: Live; topic: string; stop: () => void }) {
  const { chat, settings: { ocu: t } } = useT();
  const task = live.ocu!;
  const [choice, select] = useState(task.visual ? "0" : "");
  const [visual, setVisual] = useState(task.visual);
  const [answered, setAnswered] = useState(false);
  const [first] = useState(() => {
    try { return localStorage.getItem(GUIDE) !== "1"; }
    catch { return true; }
  });
  const target = choice ? task.choices[Number(choice)] : null;
  const ask = task.phase === "ask" && !answered;
  const answer = (n: number | null) => {
    if (first) {
      try { localStorage.setItem(GUIDE, "1"); }
      catch { /* 저장할 수 없으면 다음 요청에도 안내를 펼친다. */ }
    }
    setAnswered(true);
    task.answer(n, visual);
  };
  return (
    <section className="ocu-task" data-ocu={task.id} aria-label={t.enable}>
      <strong>{topic} / {ROLE_NAME[live.role]} / {AI_NAME[live.ai]}</strong>
      <div role="status">{task.scope === "view" ? t.view : t.control} (<bdi>{task.purpose}</bdi>)</div>
      {ask && <>
        <details open={first}>
          <summary>{t.about}</summary>
          {t.guideUse}
        </details>
        {task.visual && <strong>{t.fallback}</strong>}
        <select aria-label={t.pick} disabled={task.visual} value={choice} onChange={e => select(e.target.value)}>
          <option value="" disabled>{t.pick}</option>
          {task.choices.map((w, i) => (
            <option key={i} value={i}>{w.app} / {w.title} (PID {w.pid}, #{w.window}, {w.bounds.join(", ")})</option>
          ))}
        </select>
        {target && <small><bdi>{target.path}</bdi> / #{target.window} / {target.bounds.join(", ")}</small>}
        {!task.visual && <label className="pick">
          <input type="checkbox" data-ocu-visual checked={visual} onChange={e => setVisual(e.target.checked)} />
          <span className="tick"><Glyph name="check" size={16} /></span>
          {t.visual}
        </label>}
        <div>{visual ? t.share : t.notice} {task.scope === "control" && t.change} {visual && task.scope === "control" && <>{!ON_WINDOWS && t.selectionFocus} {t.dragStop}</>}</div>
      </>}
      <div className="actions">
        {ask ? <>
          <button type="button" className="small" data-ocu-deny onClick={() => answer(null)}>{t.deny}</button>
          <button type="button" className="small primary" data-ocu-approve data-ocu-picture={visual || undefined} disabled={!target} onClick={() => answer(Number(choice))}>{visual ? t.shareAllow : t.allow}</button>
        </> : <>
          <span>{task.phase === "active" ? t.active : t.waiting}</span>
          <button type="button" className="small" data-ocu-stop onClick={stop}>{chat.stop}</button>
        </>}
      </div>
    </section>
  );
}
