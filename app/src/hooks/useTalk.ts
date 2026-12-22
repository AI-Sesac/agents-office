import type { Ai } from "../roles";
import { useEffect, useMemo, useRef, useState, type Dispatch, type RefObject, type SetStateAction } from "react";
import type { Backend, SessionUsage } from "../backend";
import { keep } from "../chatview";
import type { Confirm } from "../confirm";
import { EMPTY, type Catalog } from "../models";
import { tr } from "../i18n/lang";
import type { Known } from "../recommend";
import { noticeText, savedNotify, shouldNotify } from "../notify";
import type { Message, Room } from "../rooms";
import { busyOf as busyState, busyRooms, createTalk, type Problem } from "../talk";
import { listen } from "../listen";

export function useTalk(backend: Backend, {
  redraw, rooms, setRooms, currentId, setCurrentId, current, reloadCatalog, catalogNow, known, markGeminiVerify,
  sink: { setMessages, setCards, setTalkUsage, loadTermsFor },
}: {
  redraw: Dispatch<SetStateAction<number>>;
  rooms: Room[] | null;
  setRooms: Dispatch<SetStateAction<Room[] | null>>;
  currentId: string | null;
  setCurrentId: Dispatch<SetStateAction<string | null>>;
  current: RefObject<string | null>;
  reloadCatalog: () => Promise<Catalog>;
  markGeminiVerify: () => void;
  catalogNow: RefObject<Promise<Catalog> | null>;
  /** 앱이 이미 읽어 둔 연결 상태와 사용량. */
  known: RefObject<Known>;
  sink: {
    setMessages: Dispatch<SetStateAction<Message[]>>;
    setCards: Dispatch<SetStateAction<Confirm[]>>;
    setTalkUsage: Dispatch<SetStateAction<SessionUsage[]>>;
    loadTermsFor: (roomId: string) => Promise<false | void>;
  };
}) {
  const isCurrent = (roomId: string) => roomId === current.current;
  const noticeRooms = useRef(rooms);
  noticeRooms.current = rooms;
  useEffect(() => backend.onNoticeOpen((id) => {
    if (id && noticeRooms.current?.some((r) => r.id === id)) setCurrentId(id);
  }), [backend]);

  const { engine: talk, watchLive, forgetLive } = useMemo(
    () => {
      let frame = 0, timer = 0;
      let mounted = false;
      let cardRead = 0;
      const shown = new Map<string, string>();
      const asked = new Set<string>();
      const cancelLive = () => {
        cancelAnimationFrame(frame);
        clearTimeout(timer);
        frame = timer = 0;
      };
      const flush = () => {
        cancelLive();
        redraw((n) => n + 1);
      };
      const engine = createTalk(backend, (roomId, what) => {
        if (what === "settled") {
          const ended = engine.ended(roomId);
          if (ended?.problem === "verify") markGeminiVerify();
          if (!shouldNotify(savedNotify(), document.hasFocus())) return;
          const room = noticeRooms.current?.find((r) => r.id === roomId);
          if (room && ended) {
            const { title, body } = noticeText(room.topic, ended);
            void backend.notify(title, body, roomId).catch(() => {});
          }
          return;
        }
        if (what === "live") {
          if (!mounted) return;
          const { live, work, problem, who, code } = engine.state(roomId);
          const asks = engine.approvals(roomId);
          for (const ask of asks) {
            if (asked.has(ask.id)) continue;
            asked.add(ask.id);
            const room = noticeRooms.current?.find((r) => r.id === roomId);
            if (room && shouldNotify(savedNotify(), document.hasFocus())) void backend.notify(room.topic, tr().notice.needsReview, roomId).catch(() => {});
          }
          const flag = JSON.stringify([engine.isBusy(roomId), live?.runId, live?.role, work?.runId, work?.role, problem, who, code, asks.map((a) => a.id)]);
          if (shown.get(roomId) !== flag) {
            shown.set(roomId, flag);
            return flush();
          }
          if (isCurrent(roomId) && !frame) {
            frame = requestAnimationFrame(flush);
            timer = window.setTimeout(flush, 50);
          }
          return;
        }
        if (what === "terms") return void (isCurrent(roomId) && loadTermsFor(roomId));
        if (what === "models") return void reloadCatalog();
        if (what === "usage") {
          if (isCurrent(roomId)) backend.listUsage(roomId).then((list) => isCurrent(roomId) && setTalkUsage(list));
          return;
        }
        backend.listRooms().then(setRooms);
        if (!isCurrent(roomId)) return;
        backend.listMessages(roomId).then((list) => isCurrent(roomId) && setMessages((prev) => keep(prev, list)));
        const read = ++cardRead;
        backend.listConfirms(roomId).then((list) => read === cardRead && isCurrent(roomId) && setCards(list));
      }, () => catalogNow.current ?? Promise.resolve(EMPTY), undefined, undefined, () => known.current);
      return { engine, forgetLive: (id: string) => shown.delete(id), watchLive: () => {
        mounted = true;
        return () => {
          mounted = false;
          cancelLive();
        };
      } };
    },
    [backend, reloadCatalog, markGeminiVerify],
  );
  useEffect(watchLive, [watchLive]);

  const busyOf = (id: string, ai?: Ai) => busyState(talk.state(id), ai);
  // 다른 방에서 돌고 있는 일과, 방금 끝난 다른 방의 일(6초 동안 보인다).
  const running = busyRooms(rooms, talk.state).filter((r) => r.id !== currentId).map((r) => ({ room: r, live: busyOf(r.id)! }));
  const [done, setDone] = useState<{ room: Room; problem: Problem | null } | null>(null);
  const liveRooms = useRef(new Set<string>());
  useEffect(() => {
    const now = new Set(busyRooms(rooms, talk.state).map((r) => r.id));
    for (const id of liveRooms.current) {
      const r = rooms?.find((x) => x.id === id);
      if (now.has(id) || id === currentId || !r) continue;
      const problem = talk.state(id).problem;
      setDone({ room: r, problem });
    }
    liveRooms.current = now;
  });
  useEffect(() => {
    if (!done) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const pause = () => clearTimeout(timer);
    const start = () => {
      pause();
      if (document.hasFocus()) timer = setTimeout(() => {
        if (document.hasFocus()) setDone(null);
      }, 6000);
    };
    const unlistenFocus = listen(window, "focus", start);
    const unlistenBlur = listen(window, "blur", pause);
    start();
    return () => {
      pause();
      unlistenFocus();
      unlistenBlur();
    };
  }, [done]);
  // 그 방으로 가면 끝났다는 표시는 필요 없다.
  useEffect(() => { if (done && done.room.id === currentId) setDone(null); }, [currentId, done]);
  return { talk, forgetLive, busyOf, running, done, setDone };
}
