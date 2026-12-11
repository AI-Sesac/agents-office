import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { anchorOf, boxOf, entryScroll, firstNew, jump, spotOf, windowSlide } from "../chatview";
import { EDGE, WIN, WIN_MIN, all, around, follow, retainVisible, tail, type Win } from "../chatwindow";
import type { Message } from "../rooms";
import type { Live, Problem } from "../talk";

export function useChatScroll({ currentId, setCurrentId, view, pane, messages, live, work, problem }: {
  currentId: string | null;
  setCurrentId: (id: string) => void;
  view: "chat" | "office";
  pane: string;
  messages: Message[];
  live: Live | null;
  work: Live | null;
  problem: Problem | null;
}) {
  const log = useRef<HTMLDivElement | null>(null);
  /** 대화 칸의 크기(마지막으로 자리를 맞춘 때의 것)와 그 크기를 지켜보는 것. */
  const box = useRef("");
  const watch = useRef<ResizeObserver | null>(null);
  // 방마다 마지막으로 보던 자리. 오피스에 다녀오거나 방을 바꿨다 돌아와도 그 자리로 간다. end면 맨 아래에 있었다.
  const spots = useRef(new Map<string, { top: number; end: boolean; win?: Win; id?: string; off?: number }>());
  const [win, setWin] = useState(() => all(0));
  const lastTop = useRef(0);
  const keepAt = useRef<{ id: string; top: number } | null>(null);

  // 맨 아래에 있는 동안만 새 글을 따라 내려간다. 위로 올려 읽는 중이면 자리를 지킨다.
  const stick = useRef(true);
  const [atEnd, setAtEnd] = useState(true);
  // 대화 맵에서 지금 위치인 내 말의 차례.
  const [spot, setSpot] = useState(0);
  // 방마다 마지막으로 본 말의 순번. 대화 화면에 그 방이 떠 있는 동안 늘어난다.
  const seen = useRef(new Map<string, number>());
  // 방(또는 대화 화면)에 들어온 때 그 방의 seen. 그 뒤에 온 AI의 말 앞에 "새 메시지" 선을 긋는다.
  // 터미널만 보는 동안에는 대화가 화면에서 빠진다. 오피스에 가 있는 것과 같다.
  const entryKey = view === "chat" && pane !== "term" && currentId ? currentId : "";
  const [entry, setEntry] = useState<{ key: string; seen: number | null }>({ key: "", seen: null });
  if (entry.key !== entryKey) setEntry({ key: entryKey, seen: entryKey ? (seen.current.get(entryKey) ?? null) : null });
  // 들어온 뒤 말이 뜨면 자리를 한 번 맞춘다.
  const entering = useRef(true);

  // 다른 방의 말로 가려고 방을 바꾼 경우, 그 방의 말이 뜬 뒤에 갈 말.
  const pending = useRef<{ roomId: string; id: string } | null>(null);

  const goTo = (id: string) => {
    if (jump(id)) return;
    const idx = messageIndex.get(id);
    if (idx === undefined || !currentId) return;
    pending.current = { roomId: currentId, id };
    keepAt.current = null;
    setWin(around(idx, messages.length));
  };
  const goMsg = (m: Message) => {
    if (m.roomId === currentId) return goTo(m.id);
    pending.current = { roomId: m.roomId, id: m.id };
    setCurrentId(m.roomId);
  };

  const users = useMemo(() => messages.filter((m) => m.author === "user"), [messages]);
  const firstNewId = useMemo(() => firstNew(messages, entry.key === entryKey ? entry.seen : null), [messages, entry, entryKey]);
  const messageIndex = useMemo(() => new Map(messages.map((m, i) => [m.id, i])), [messages]);
  const len = messages.length;
  const windowed = len > WIN_MIN;
  const [windowEntry, setWindowEntry] = useState({ key: "", roomId: currentId, len: 0 });
  const savedSpot = currentId ? spots.current.get(currentId) : undefined;
  const target = pending.current?.roomId === currentId ? pending.current?.id : undefined;
  if (windowEntry.key !== entryKey || windowEntry.roomId !== currentId || windowEntry.len !== len) {
    setWindowEntry({ key: entryKey, roomId: currentId, len });
    const restoring = windowEntry.key !== entryKey || windowEntry.roomId !== currentId || entering.current;
    let next = tail(len);
    if (windowed) {
      const idx = target ? messageIndex.get(target) : undefined;
      const first = firstNewId ? messageIndex.get(firstNewId) : undefined;
      if (restoring && idx !== undefined) next = around(idx, len);
      else if (restoring && savedSpot && !savedSpot.end) {
        const at = savedSpot.id ? messageIndex.get(savedSpot.id) : undefined;
        next = savedSpot.win ? follow(savedSpot.win, savedSpot.win.to, len, false) : around(at ?? 0, len);
      } else if (restoring && first !== undefined && first < next.from) {
        const from = Math.max(0, first - 2);
        next = { from, to: from + WIN };
      } else if (!restoring) {
        const at = savedSpot?.id ? messageIndex.get(savedSpot.id) : undefined;
        next = !stick.current && windowEntry.len <= WIN_MIN && at !== undefined
          ? around(at, len) : follow(win, windowEntry.len, len, stick.current);
      }
    }
    setWin(next);
  }
  /** 스크롤할 때마다: 맨 아래인지, 대화 맵의 지금 위치, 이 방의 자리를 적어 둔다. */
  const onScroll = (slide = true, wheel = 0) => {
    const el = log.current;
    if (!el || !currentId || entering.current) return;
    // 칸의 크기가 바뀌는 사이에 난 스크롤은 사용자가 움직인 것이 아니다.
    if (boxOf(el) !== box.current) return;
    const y = el.scrollTop;
    const prevTop = lastTop.current;
    lastTop.current = y;
    const gap = el.scrollHeight - y - el.clientHeight;
    const bottom = win.to === len && gap < 80;
    stick.current = bottom;
    setAtEnd(bottom);
    const { top, bottom: bottomEdge } = el.getBoundingClientRect();
    const visible = bottom ? null : anchorOf(el, top);
    anchor.current = visible;
    const row = visible?.el.id.startsWith("m-") ? visible.el : visible?.el.nextElementSibling;
    const id = row?.id.startsWith("m-") ? row.id.slice(2) : undefined;
    const off = id && row ? row.getBoundingClientRect().top - top : undefined;
    spots.current.set(currentId, { top: y, end: bottom, win: windowed ? win : undefined, id, off });

    const edge = el.clientHeight * EDGE;
    if (slide && windowed && !keepAt.current) {
      const change = windowSlide(win, len, y, prevTop, gap, edge, wheel);
      if (change.kind !== "stay") {
        const next = change.next;
        const first = (id ? messageIndex.get(id) : undefined) ?? win.from;
        const lower = next.to < win.to ? anchorOf(el, bottomEdge)?.el : null;
        const last = (lower?.id.startsWith("m-") ? messageIndex.get(lower.id.slice(2)) : undefined) ?? win.to - 1;
        const anchorRow = document.getElementById(`m-${messages[first].id}`);
        if (anchorRow) {
          keepAt.current = { id: anchorRow.id, top: anchorRow.getBoundingClientRect().top };
          setWin(retainVisible(next, { from: first, to: last + 1 }));
          return;
        }
      }
    }
    setSpot(spotOf(users.map((m) => {
      const idx = messageIndex.get(m.id)!;
      if (idx < win.from) return -Infinity;
      if (idx >= win.to) return Infinity;
      return (document.getElementById(`m-${m.id}`)?.getBoundingClientRect().top ?? top) - top;
    }), el.clientHeight));
  };
  // 끝에 닿은 뒤 더 움직이는 휠은 scroll 이벤트를 내지 않는다.
  const onWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (!windowed || e.ctrlKey || Math.abs(e.deltaX) >= Math.abs(e.deltaY)) return;
    const el = e.currentTarget;
    if ((e.deltaY < 0 && el.scrollTop <= 0) ||
        (e.deltaY > 0 && el.scrollHeight - el.scrollTop <= el.clientHeight + 1)) onScroll(true, e.deltaY);
  };
  // 창의 크기나 글자 크기가 바뀌거나 오른쪽 칸을 옆으로 접으면 대화 칸의 크기와 글의 높이가 함께 바뀐다. 맨 아래를 보고 있었으면 맨 아래를, 올려 읽는 중이었으면 보던 말을 지킨다.
  const anchor = useRef<{ el: Element; off: number } | null>(null);
  const scrolled = useRef(onScroll);
  scrolled.current = onScroll;
  const setLog = useCallback((el: HTMLDivElement | null) => {
    log.current = el;
    watch.current?.disconnect();
    watch.current = null;
    if (!el) return;
    box.current = boxOf(el);
    watch.current = new ResizeObserver(() => {
      if (boxOf(el) === box.current) return;
      box.current = boxOf(el);
      // 방에 들어서는 중이면 들어서는 쪽이 자리를 정한다.
      const at = anchor.current;
      if (entering.current) { /* 그대로 둔다 */ }
      else if (stick.current) el.scrollTop = el.scrollHeight;
      // 위로 올려 읽는 중이면 보던 말이 같은 높이에 오게 한다. 칸의 너비가 바뀌면 줄이 다시 나뉘어 위의 글의 높이가 달라진다.
      else if (at?.el.isConnected) el.scrollTop += at.el.getBoundingClientRect().top - el.getBoundingClientRect().top - at.off;
      scrolled.current(false);
    });
    watch.current.observe(el);
  }, []);
  const followEnd = () => {
    stick.current = true;
    if (win.to === len) return;
    keepAt.current = null;
    setWin(tail(len));
  };
  const toEnd = () => {
    if (win.to < len) followEnd();
    else log.current?.scrollTo({ top: log.current.scrollHeight, behavior: typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };

  // 방을 바꾸거나 오피스, 터미널에서 돌아오면 자리를 다시 맞춘다.
  useLayoutEffect(() => {
    entering.current = true;
    keepAt.current = null;
    if (pending.current && pending.current.roomId !== currentId) pending.current = null;
  }, [entryKey, currentId]);
  // 대화 화면에 떠 있는 방의 말은 본 것으로 친다.
  useEffect(() => {
    const last = messages.at(-1);
    if (entryKey && last) seen.current.set(entryKey, last.seq);
  }, [entryKey, messages]);
  useLayoutEffect(() => {
    const at = keepAt.current;
    keepAt.current = null;
    const row = at && document.getElementById(at.id);
    const el = log.current;
    if (el && row) {
      el.scrollTop += row.getBoundingClientRect().top - at.top;
      lastTop.current = el.scrollTop;
      scrolled.current(false);
    }
  }, [win]);
  // 그리기 전에 맞춘다. 그린 뒤에 맞추면 방을 열 때 맨 위가 잠깐 보였다가 내려간다.
  useLayoutEffect(() => {
    const el = log.current;
    if (!el || !currentId) return;
    // 여기서 자리를 맞추므로 칸의 크기도 지금 것으로 적는다(분할을 켜고 끄면 높이가, 글이 늘어 스크롤 막대가 생기면 너비가 바뀐다).
    // 적지 않으면 크기를 지켜보는 쪽이 알아채기 전(같은 프레임)에 난 스크롤을 버리고, 뒤늦게 맨 아래로 되돌린다.
    box.current = boxOf(el);
    const restore = () => {
      if (!savedSpot) return;
      const row = savedSpot.id ? document.getElementById(`m-${savedSpot.id}`) : null;
      if (windowed && row && savedSpot.off !== undefined) el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top - savedSpot.off;
      else el.scrollTop = savedSpot.top;
    };
    if (entering.current) {
      // 방의 말이 아직 뜨지 않았다.
      const plan = entryScroll(messages.length > 0 || !!live || !!problem, target, savedSpot, firstNewId);
      if (plan.kind === "wait") return;
      entering.current = false;
      const position = plan.kind === "goMessage" ? plan.fallback : plan;
      // 다른 방의 말을 찾아온 것이면 그 말로 간다.
      if (plan.kind === "goMessage" && jump(plan.id, windowed ? "instant" : "smooth")) pending.current = null;
      // 위로 올려 읽던 방이면 그 자리로.
      else if (position.kind === "restore") restore();
      // 맨 아래에 있었는데(또는 처음 여는데) 그 뒤에 새 말이 왔으면 새 말의 처음으로.
      else if (position.kind === "firstNew") document.getElementById(`m-${position.id}`)?.scrollIntoView({ block: "start" });
      else el.scrollTop = el.scrollHeight;
      onScroll(false);
      return;
    }
    if (target && jump(target, "instant")) {
      pending.current = null;
      onScroll(false);
      return;
    }
    if (windowed && savedSpot && !savedSpot.end && !savedSpot.win && !stick.current) {
      restore();
      onScroll(false);
    }
    // 분할을 켜고 끄면 대화 칸의 높이가 바뀐다. 맨 아래를 보고 있었으면 맨 아래를 지킨다.
    if (stick.current) {
      el.scrollTop = el.scrollHeight;
      lastTop.current = el.scrollTop;
    }
  }, [win, messages, live?.text, !!live, live?.detail, work?.text, !!work, work?.detail, problem, entryKey, pane]); // eslint-disable-line react-hooks/exhaustive-deps

  return { setLog, onScroll, onWheel, toEnd, followEnd, atEnd, spot, firstNewId, win, windowed, users, goTo, goMsg };
}
