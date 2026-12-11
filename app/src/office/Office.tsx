import { useT } from "../hooks/useT";
import { useEffect, useRef, useState } from "react";
import { Glyph, RoleIcon } from "../icons";
import { AI_NAME, ROLE_NAME } from "../roles";
import { STATE_NAME, type Look, type Seat } from "./layout";
import { DESK_Z, createStage, type Stage } from "./stage";


/**
 * 오피스. 지금 고른 방 하나를 디오라마로 그린다. AI가 책상에 앉아 있고, 답하는 AI는 일하는 모습이다.
 * 이름표는 장면 위에 얹은 보통 글자다. 장면을 그릴 때마다 자리에 맞춰 옮긴다.
 * onOpen을 주면 대화 화면 옆에 두는 작은 오피스가 된다. 이름표가 없고 움직이지 않으며, 누르면 큰 오피스로 간다.
 */
export default function Office({ roomId, seats, look, solo, onOpen, onBack }: { roomId: string | null; seats: Seat[]; look: Look; solo?: boolean; onOpen?: () => void; onBack?: () => void }) {
  const t = useT();
  const mini = !!onOpen;
  const canvas = useRef<HTMLCanvasElement>(null);
  const stage = useRef<Stage | null>(null);
  const [ready, setReady] = useState(false);
  const drawn = useRef(false);
  const tags = useRef<HTMLElement>(null);

  useEffect(() => {
    let live = true;
    const s = createStage(canvas.current!, (project) => {
      // 한 번 그린 뒤에 이름표를 보인다.
      if (live && !drawn.current) { drawn.current = true; setReady(true); }
      for (const el of tags.current?.querySelectorAll<HTMLElement>("[data-at]") ?? []) {
        const [x, y, z] = el.dataset.at!.split(",").map(Number);
        const p = project(x, y, z);
        el.style.transform = `translate(${Math.round(p.x)}px, ${Math.round(p.y)}px) translate(-50%, -100%)`;
      }
    }, !mini);
    stage.current = s;
    return () => { live = false; drawn.current = false; s.dispose(); stage.current = null; };
  }, []);

  // 큰 오피스에서 Esc를 누르면 대화로 돌아간다. 대화 상자가 떠 있으면 그쪽이 먼저 닫힌다.
  useEffect(() => {
    if (mini || !onBack) return;
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.querySelector('[role="dialog"]')) onBack(); };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [mini, onBack]);

  // 방이나 상태가 바뀐 때에만 장면을 다시 짓는다. 글이 흘러나오는 동안에는 그대로다.
  const key = JSON.stringify([roomId, look, seats]);
  useEffect(() => { stage.current?.show(roomId ? { seats, look } : null); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // 이름표가 생기거나 바뀐 뒤에는 자리를 다시 맞춘다.
  useEffect(() => { if (ready) stage.current?.refresh(); }, [ready, key]);

  // 어느 역할이 일하고 있는지는 이름표가 없는 작은 오피스에서도 알 수 있게 적어 둔다.
  const working = seats.filter((s) => s.state === "working").map((s) => s.role).join(" ");
  if (mini) {
    return (
      <button type="button" className="office mini" id="office-mini" aria-label={t.office.title} data-ready={ready || undefined} data-room={roomId ?? undefined} data-working={working} onClick={onOpen}>
        <canvas ref={canvas} />
        {/* 자리가 좁아 역할은 그림으로 보인다(아래 역할 목록의 그림과 같다). 상태는 점으로 보인다. */}
        <span className="tags" ref={tags}>
          {ready && seats.map((s) => (
            <span key={s.role} className={"tag chip-tag " + s.state} data-office-role={s.role} data-office-ai={s.ai} data-state={s.state} title={`${solo ? AI_NAME[s.ai] : ROLE_NAME[s.role]}: ${STATE_NAME[s.state]}`} data-at={`${s.x},${s.state === "off" ? 0.95 : 1.22},${DESK_Z - 0.6}`}>
              {!solo && <RoleIcon role={s.role} size={16} />}
              <i className={"dot s-" + s.state} />
            </span>
          ))}
        </span>
      </button>
    );
  }
  return (
    <div className="office" id="office" data-ready={ready || undefined} data-room={roomId ?? undefined} data-working={working}>
      <canvas ref={canvas} />
      {/* 오피스는 대화 화면의 작은 오피스를 눌러 들어온다. 돌아가는 길은 이 버튼과 Esc. */}
      <button type="button" className="office-back" id="view-chat" onClick={onBack}><Glyph name="back" size={18} />{t.common.chat}</button>
      <div className="tags" ref={tags as React.RefObject<HTMLDivElement>}>
        {ready && seats.map((s) => (
          <span key={s.role} className={"tag seat-tag " + s.state} data-office-role={s.role} data-office-ai={s.ai} data-state={s.state} data-at={`${s.x},${s.state === "off" ? 1.25 : 1.5},${DESK_Z - 0.6}`}>
            <i className={"dot s-" + s.state} />
            {solo ? AI_NAME[s.ai] : ROLE_NAME[s.role]}
            {!solo && <small>{AI_NAME[s.ai]}</small>}
            <em>{STATE_NAME[s.state]}</em>
          </span>
        ))}
      </div>
    </div>
  );
}
