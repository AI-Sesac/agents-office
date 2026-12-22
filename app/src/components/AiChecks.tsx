import { useState, type ReactNode } from "react";
import { useT } from "../hooks/useT";
import { Glyph } from "../icons";
import { heldBy } from "../recommend";
import { AIS, AI_NAME, ROLE_NAME, type Ai, type Team } from "../roles";
import { Who } from "./Who";

/** AI를 켜고 끄는 일. 직접 지정한 역할이 있는 AI는 끄기 전에 그 역할을 보이고 확인받는다. */
export function useAiToggle({ id, team, solo = false, onAdd, onDrop }: { id: string; team: Team; solo?: boolean; onAdd: (ai: Ai) => void; onDrop: (ai: Ai) => void }): { toggle: (ai: Ai) => void; ask: ReactNode } {
  const t = useT();
  const [pending, setPending] = useState<Ai | null>(null);
  const held = pending && team.ais.includes(pending) && team.ais.length > 1 ? heldBy(team, pending, solo) : [];
  function toggle(ai: Ai) {
    setPending(null);
    if (!team.ais.includes(ai)) onAdd(ai);
    else if (heldBy(team, ai, solo).length) setPending(ai);
    else onDrop(ai);
  }
  const ask = pending && held.length > 0 && (
    <div className="notice" id={`${id}-drop`} role="alert">
      <span className="icon-label"><Glyph name="alert" size={18} className="warn" />{t.pick.holds(AI_NAME[pending], solo ? t.pick.answer : held.map((r) => ROLE_NAME[r]).join(", "))}</span>
      <span className="row">
        <button type="button" id={`${id}-drop-no`} onClick={() => setPending(null)}>{t.common.cancel}</button>
        <button type="button" id={`${id}-drop-ok`} onClick={() => { setPending(null); onDrop(pending); }}>{t.pick.drop}</button>
      </span>
    </div>
  );
  return { toggle, ask };
}

/** 이 방에서 쓸 AI. 추천은 켠 AI 안에서만 고른다. */
export function AiChecks({ on, can, onToggle }: { on: Ai[]; can: Ai[]; onToggle: (ai: Ai) => void }) {
  return (
    <div className="checks">
      {AIS.map((ai) => {
        const checked = on.includes(ai);
        return (
          <label key={ai} className="pick">
            <input type="checkbox" data-ai={ai} checked={checked} disabled={checked ? on.length === 1 : !can.includes(ai)} onChange={() => onToggle(ai)} />
            <span className="tick"><Glyph name="check" size={16} /></span>
            <Who ai={ai} off={!checked} />
          </label>
        );
      })}
    </div>
  );
}
