import { useT } from "../../hooks/useT";
import { useEffect, useRef, useState } from "react";
import { Glyph, RoleIcon } from "../../icons";
import { ROLE_NAME } from "../../roles";
import { type Room } from "../../rooms";
import { othersBrief } from "../../statusbar";
import { PROBLEM_NAME } from "../../notify";
import { type Live, type Problem } from "../../talk";
import { Elapsed } from "../../components/Elapsed";
import { Who } from "../../components/Who";

/**
 * 다른 방 실행 칩: 지금 보는 방 말고 일하는 방이 있으면 "다른 방 2개 실행 중". 누르면 방 목록(방, AI와 역할, 흐른 시간)이 뜨고, 누르면 그 방으로 간다.
 * 다른 방의 일이 끝나면 잠깐 "방: 완료"(또는 받지 못한 까닭)를 보이고, 누르면 그 방으로 간다.
 */
export function Others({ running, done, onGo }: { running: { room: Room; live: Live }[]; done: { room: Room; problem: Problem | null } | null; onGo: (id: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const out = (e: Event) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("pointerdown", out, true);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("pointerdown", out, true); window.removeEventListener("keydown", key); };
  }, [open]);
  const go = (id: string) => { setOpen(false); onGo(id); };
  const { head, tail } = othersBrief(running.length);
  return (
    <div className="others" ref={box}>
      {open && running.length > 0 && (
        <ul className="others-list" id="others-list">
          {running.map(({ room, live }) => (
            <li key={room.id}>
              <button type="button" data-other={room.id} onClick={() => go(room.id)}>
                <b>{room.topic}</b>
                <span className="row">
                  <Who ai={live.ai} />
                  {room.mode !== "solo" && <span className="role"><RoleIcon role={live.role} size={16} />{ROLE_NAME[live.role]}</span>}
                  <Elapsed since={live.began} />
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {running.length > 0 ? (
        <button type="button" className="chip-run" id="others" aria-expanded={open} onClick={() => setOpen(!open)}>
          <i className="dot s-working" />{head}<span className="tail">{tail}</span>
        </button>
      ) : done && (
        <button type="button" className="chip-run" id="others" data-done={done.room.id} onClick={() => go(done.room.id)}>
          <Glyph name={done.problem ? "alert" : "check"} size={16} className={done.problem ? "warn" : "ok"} />
          <b>{done.room.topic}</b>: {done.problem ? PROBLEM_NAME[done.problem] : t.status.completed}
        </button>
      )}
    </div>
  );
}
