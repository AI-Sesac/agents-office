import { useT } from "../../hooks/useT";
import { Suspense, type ReactNode } from "react";
import type { Backend } from "../../backend";
import { RoleList } from "../../components/RoleList";
import { RoleRow } from "../../components/RoleRow";
import { RoleStates } from "../../components/RoleStates";
import type { Confirm } from "../../confirm";
import { Glyph } from "../../icons";
import { roleDetail, type Catalog } from "../../models";
import { lookOf, seatsOf, type SeatState } from "../../office/layout";
import { ROLES, type Role } from "../../roles";
import type { Room } from "../../rooms";
import type { Talk } from "../../talk";
import { Card } from "../chat/Chat";
import { NoCross } from "../team/Team";
import { Office } from "./lazy";

const SOLO: readonly Role[] = ["lead"];

export function InfoPane({
  infoRailed, railed, room, toggleRail, officeShut, toggleOffice, states, cards, setView,
  rolesShut, toggleRoles, setSheet, catalog, meter, sample, backend, talk,
}: {
  infoRailed: boolean;
  railed: boolean;
  room: Room | null;
  toggleRail: () => void;
  officeShut: boolean;
  toggleOffice: () => void;
  states: Record<Role, SeatState> | null;
  cards: Confirm[];
  setView: (view: "office") => void;
  rolesShut: boolean;
  toggleRoles: () => void;
  setSheet: (sheet: "toteam" | "solo" | "roles") => void;
  catalog: Catalog;
  meter: ReactNode;
  sample: boolean;
  backend: Pick<Backend, "pickFolder" | "previewDelete">;
  talk: Pick<Talk, "isBusy" | "decide" | "dismiss">;
}) {
  const t = useT();
  const cardList = room && cards.length > 0 && (
            <ul className="cards" id="cards">
            {cards.map((card) => (
              <Card
                key={card.kind === "delete" ? `${card.id}:${card.status}:${card.decidedAt}` : card.id}
                card={card}
                folder={room.folder}
                previewDelete={backend.previewDelete}
                onDecide={async (approve, remember, deleteStamp) => {
                  // 내보내기는 어디로 꺼낼지 사용자가 고른다. 고르지 않으면 아무 일도 하지 않는다.
                  const dest = approve && card.kind === "export" ? await backend.pickFolder() : undefined;
                  if (dest !== null) talk.decide(room, deleteStamp === undefined ? card : { ...card, deleteStamp }, approve, dest, remember);
                }}
                onDismiss={() => talk.dismiss(room, card)}
              />
            ))}
          </ul>
  );

  const rolesTitle = <h2><button type="button" id="roles-fold" className="fold-title" aria-expanded={!rolesShut} title={rolesShut ? t.common.expand : t.common.collapse} onClick={toggleRoles}><Glyph name={rolesShut ? "chevDown" : "chevUp"} size={18} />{t.common.roles}</button></h2>;
  return (
      <aside className="info" id="info" data-rail={infoRailed || undefined} onClick={railed && room ? toggleRail : undefined}>
        {/* 옆으로 접는 단추: 칸의 맨 위, 작은 오피스 위에 자리를 두고 오른쪽 끝에 둔다. 접어도 같은 자리에 있고, 방 머리줄의 단추들과 높이가 같다. */}
        {room && (
          <div className="info-top">
            {!railed && <h2><button type="button" id="office-fold" className="fold-title" aria-expanded={!officeShut} title={officeShut ? t.common.expand : t.common.collapse} onClick={toggleOffice}><Glyph name={officeShut ? "chevDown" : "chevUp"} size={18} />{t.office.title}</button></h2>}
            <button type="button" id="info-side" className="icon" aria-label={railed ? t.shell.expandRight : t.shell.collapseRight} title={railed ? t.common.expand : t.common.collapse} aria-expanded={!railed} onClick={(e) => { e.stopPropagation(); toggleRail(); }}><Glyph name={railed ? "panelRight" : "panelRightOpen"} size={20} /></button>
          </div>
        )}
        {/* 옆으로 접은 띠: 역할의 그림과 상태 점을 세로로, 그 아래에 카드의 수. 어디를 눌러도 펼쳐진다. */}
        {railed && room && (
          <>
            {states && <RoleStates id="info-rail" className="rail" roles={room.mode === "solo" ? SOLO : ROLES} states={states} />}
            {cards.length > 0 && <button type="button" id="rail-cards" className="rail-cards" aria-label={t.shell.cardCount(cards.length)} title={t.shell.cards}><Glyph name="cards" />{cards.length}</button>}
          </>
        )}
        {!(railed && room) && (
          <>
        {room && !officeShut && (
          <Suspense fallback={<div className="office mini" />}>
            <Office roomId={room.id} seats={states ? seatsOf(room, states) : []} look={lookOf(room.id)} solo={room.mode === "solo"} onOpen={() => setView("office")} />
          </Suspense>
        )}
        {room && room.mode === "solo" && (
          <section id="room-solo" data-folded={rolesShut}>
            <div className="row between">
              {rolesTitle}
              <div className="row">
                {!rolesShut && <button id="to-team" className="small with-icon" disabled={talk.isBusy(room.id)} onClick={() => setSheet("toteam")}><Glyph name="team" size={16} />{t.shell.toTeam}</button>}
                <button id="roles-edit" className="small" disabled={talk.isBusy(room.id)} onClick={() => setSheet("solo")}>{t.common.change}</button>
              </div>
            </div>
            {rolesShut && states && <RoleStates id="roles-strip" className="role-strip" roles={SOLO} states={states} />}
            {/* 1:1 방의 역할은 팀장 하나다. 팀 방의 역할 줄과 같은 모양으로 보인다. */}
            {!rolesShut && <ul className="roles detailed">
              <RoleRow role="lead" ai={room.roles.lead} state={states?.lead} detail={roleDetail(room, "lead", catalog)}>
                {meter}
              </RoleRow>
            </ul>}
          </section>
        )}
        {room && room.mode !== "solo" && (
          <section id="room-roles" data-folded={rolesShut}>
            <div className="row between">
              {rolesTitle}
              {!sample && <button id="roles-edit" className="small" disabled={talk.isBusy(room.id)} onClick={() => setSheet("roles")}>{t.common.change}</button>}
            </div>
            {rolesShut && states && <RoleStates id="roles-strip" className="role-strip" roles={ROLES} states={states} />}
            {!rolesShut && <RoleList roles={room.roles} detail={(role) => roleDetail(room, role, catalog)} states={states} extra={(role) => role === "lead" && meter} />}
            <NoCross team={room} />
          </section>
        )}
        {cardList}
          </>
        )}
      </aside>
  );
}
