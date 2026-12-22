import { useT } from "../../hooks/useT";
import { Fragment, Suspense, type CSSProperties, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { Backend, TermInfo } from "../../backend";
import { doing } from "../../chatview";
import { HEAD } from "../../columns";
import { Elapsed } from "../../components/Elapsed";
import type { useChatScroll } from "../../hooks/useChatScroll";
import { Glyph } from "../../icons";
import { PROBLEM_NAME } from "../../notify";
import { AI_NAME, type Ai } from "../../roles";
import type { Message, Room } from "../../rooms";
import type { Live, Problem, Talk } from "../../talk";
import { type Draft, Composer, ChatMap, AiSays, JobList, QueueList, MessageRow, type RowHands } from "../chat/Chat";
import { type Pane, Panes, Topic } from "../room/Room";
import { Ask } from "../chat/Ask";
import type { Catalog } from "../../models";
import { Terminals } from "./lazy";

export function ChatPane({
  pane, headWidth, loadFailed, loadRooms, rooms, setSheet, replayTour, room, live, terms, setPane, saveTopic, backend,
  askDelete, scroll, messages, byId, sample, hands, refsRows, refsTick, dayTick, busy, work, problem, who, code, onVerify,
  talk, mapGo, dragging, setReply, setPull, drafts, pull, reply, loadTerms, catalog,
}: {
  catalog: Catalog;
  pane: Pane;
  headWidth: number;
  loadFailed: boolean;
  loadRooms: () => void;
  rooms: Room[] | null;
  setSheet: (sheet: "room" | "ai") => void;
  replayTour: () => Promise<void>;
  room: Room | null;
  live: Live | null;
  terms: TermInfo[];
  setPane: (pane: Pane) => void;
  saveTopic: (topic: string) => Promise<void>;
  backend: Backend;
  askDelete: (id: string) => void;
  scroll: Pick<ReturnType<typeof useChatScroll>,
    "setLog" | "onScroll" | "onWheel" | "toEnd" | "followEnd" | "atEnd" | "spot" | "firstNewId" | "win" | "windowed" | "users">;
  messages: Message[];
  byId: Map<string, Message>;
  sample: boolean;
  hands: RefObject<RowHands>;
  refsRows: Set<Message>;
  refsTick: object;
  dayTick: string;
  busy: Live | null;
  work: Live | null;
  problem: Problem | null;
  who: Ai | null | undefined;
  code: number | null | undefined;
  onVerify: () => void;
  talk: Pick<Talk, "isBusy" | "approvals" | "answer" | "retry" | "jobs" | "unjob" | "queue" | "sendNow" | "unqueue" | "next" | "say" | "stop">;
  mapGo: (id: string) => void;
  dragging: boolean;
  setReply: (message: Message | null) => void;
  setPull: Dispatch<SetStateAction<{ n: number; body: string; files: string[] }>>;
  drafts: RefObject<Map<string, Draft>>;
  pull: { n: number; body: string; files: string[] };
  reply: Message | null;
  loadTerms: () => void;
}) {
  const t = useT();
  const { setLog, onScroll, onWheel, toEnd, followEnd, atEnd, spot, firstNewId, win, windowed, users } = scroll;
  const asks = room && talk.approvals(room.id).map((ask) => <Ask key={ask.id} ask={ask} catalog={catalog} onAnswer={(value) => talk.answer(room.id, ask.id, value)} />);
  return (
      <main className="chat" data-pane={pane}
        data-head-wrap={headWidth <= HEAD.wrap || undefined}
        data-head-tight={headWidth <= HEAD.tight || undefined}
        data-head-icons={headWidth <= HEAD.icons || undefined} style={{
        "--min-chat-width": `${headWidth}px`,
        "--head-width": headWidth <= HEAD.wrap ? `${headWidth}px` : "100%",
      } as CSSProperties}>
        {loadFailed && (
          <div className="fail" id="load-failed">
            <span className="icon-label"><Glyph name="alert" size={18} className="warn" />{t.shell.loadFailed}</span>
            <button className="with-icon" id="load-retry" onClick={loadRooms}><Glyph name="refresh" size={16} />{t.common.retry}</button>
          </div>
        )}
        {rooms && rooms.length === 0 && (
          <div className="empty" id="empty">
            <button className="primary with-icon" onClick={() => setSheet("room")}><Glyph name="plus" size={20} />{t.common.newRoom}</button>
            <button type="button" id="empty-tour" onClick={replayTour}>{t.tour.title}</button>
          </div>
        )}
        {room && (
          <>
            <div className="head-slot">
              <div className="head-width">
              <Topic room={room} busy={talk.isBusy(room.id)} panes={<Panes pane={pane} running={terms.filter((t) => t.running).length} onPane={setPane} />} onSave={saveTopic} onFolder={() => backend.openFolder(room.id)} onDelete={() => askDelete(room.id)} />
              </div>
            </div>
            {/* 가운데: 대화, 터미널, 또는 위아래로 나눠 둘 다(위에 대화, 아래에 터미널). */}
            {pane !== "term" && (
            <div className="part part-talk" id="part-talk">
            <div className="logwrap">
            <div className="log" id="log" ref={setLog} onScroll={() => onScroll()} onWheel={onWheel} style={windowed ? { overflowAnchor: "none" } : undefined}>
              {messages.slice(win.from, win.to).map((m, i) => (
                <Fragment key={m.id}>
                  {m.id === firstNewId && <div className="new-line" id="new-line"><span>{t.chat.newMessages}</span></div>}
                  <MessageRow m={m} number={win.from + i + 1} quote={byId.get(m.replyTo ?? "") ?? null} sample={sample} h={hands}
                    refsTick={refsRows.has(m) ? refsTick : null} dayTick={dayTick} />
                </Fragment>
              ))}
              {busy && (
                <div id="live">
                  {[work, live].filter((l): l is Live => !!l).map((l, i, all) => (
                    <AiSays key={l.runId} ai={l.ai} role={room.mode === "solo" ? null : l.role} text={l.text} note={doing(l)} working took={<Elapsed key={l.began} id={i === all.length - 1 ? "elapsed" : undefined} since={l.began} />} />
                  ))}
                </div>
              )}
              {problem && (
                <div className="problem" id="problem" data-problem={problem}>
                  <Glyph name="alert" size={18} />
                  {/* 어느 AI에서 난 문제인지. 팀 방에서는 역할마다 AI가 다르다. */}
                  {who && <b className="who" id="problem-who" data-ai={who}><i className={"dot " + who} />{AI_NAME[who]}</b>}
                  {/* 서버 오류면 서버가 낸 상태 코드를 붙인다(예: "서버 오류 (529)"). 원인을 찾아볼 때 쓴다. */}
                  <span>{PROBLEM_NAME[problem]}{code ? ` (${code})` : ""}</span>
                  {problem === "auth" && <button id="problem-login" className="small" onClick={() => setSheet("ai")}>{t.common.logIn}</button>}
                  {problem === "verify" && <button id="problem-verify" className="small" onClick={onVerify}>{t.common.verify}</button>}
                  <button id="retry" className="small with-icon" onClick={() => talk.retry(room)}><Glyph name="refresh" size={16} />{t.common.retry}</button>
                </div>
              )}
            </div>
            {users.length >= 2 && <ChatMap users={users} spot={spot} onGo={mapGo} dayTick={dayTick} />}
            <div className="floaters">
              {!atEnd && (
                <button type="button" id="to-end" className="icon to-end" aria-label={t.chat.toEnd} onClick={toEnd}>
                  <Glyph name="down" />
                </button>
              )}
            </div>
            </div>
            {asks}
            {!sample && dragging && <div className="drop" id="drop"><div><Glyph name="plus" size={40} /><b>{t.chat.drop}</b></div></div>}
            {talk.jobs(room.id).length > 0 && <JobList items={talk.jobs(room.id)} onDelete={(id) => void talk.unjob(room.id, id)} />}
            {talk.queue(room.id).length > 0 && <QueueList items={talk.queue(room.id)} onNow={(id) => { followEnd(); void talk.sendNow(room, id); }} onEdit={(id) => {
              const q = talk.queue(room.id).find((x) => x.id === id);
              if (!q) return;
              talk.unqueue(room, id);
              if (q.replyTo) setReply(byId.get(q.replyTo) ?? null);
              setPull((n) => ({ n: n.n + 1, body: q.body, files: q.attachments }));
            }} onDelete={(id) => talk.unqueue(room, id)} />}
            {sample ? (
              <div className="sample-actions">
                <button type="button" id="sample-new" className="primary with-icon" onClick={() => setSheet("room")}><Glyph name="plus" size={20} />{t.common.newRoom}</button>
              </div>
            ) : <Composer key={room.id} backend={backend} room={room} drafts={drafts.current} busy={!!busy} suggest={talk.next(room.id)} since={busy ? Math.min(...[live, work].filter((x) => x !== null).map((x) => x!.began)) : null} pull={pull} reply={reply} onReply={setReply} onSend={(body, files, replyTo) => { followEnd(); talk.say(room, body, files, replyTo); }} onStop={() => talk.stop(room.id)} />}
            </div>
            )}
            {pane !== "talk" && (
              <div className="part part-term" id="part-term">
                {pane === "term" && asks}
                <Suspense fallback={<div className="terms" />}>
                  <Terminals backend={backend} room={room} terms={terms} onChanged={loadTerms} />
                </Suspense>
              </div>
            )}
          </>
        )}
      </main>
  );
}
