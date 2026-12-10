import { HEAD, minChatWidth, savedFold, widthQueries, cardArrived } from "./columns";
import { Fragment, lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { WEB } from "./markdown";
import { EMPTY, changedAis, loadCatalog, roleDetail, type Catalog } from "./models";
import type { Backend, McpAi, SessionUsage, TermInfo } from "./backend";
import { type Confirm } from "./confirm";
import { Glyph } from "./icons";
import { AIS, AI_NAME, ROLES, recommendLevels, type Ai, type Role } from "./roles";
import { type Message, type Room } from "./rooms";
import { msgRef, parseRefs, roomRef, splitRefs } from "./ref";
import { snippet, speaker } from "./reply";
import { lookOf, seatsOf, spokeAfterUser, statesOf } from "./office/layout";
import { checkAll, usable, type AiStatus, type Statuses } from "./status";
import { roomBrief } from "./statusbar";
import { MOD_KEY, ON_WINDOWS } from "./platform";
import { noticeText, PROBLEM_NAME, savedNotify, shouldNotify } from "./notify";
import { createTalk, type Live, type Problem } from "./talk";
import { aiBrief, level, readUsage } from "./usage";
import { createUpdater, savedAuto, scheduleAuto } from "./update";
import { SIZE_EVENT, THEMES, saveSize, savedMode, savedSize, setMode, sizeKey, sizeScale, stepSize, type SizeId, type ThemeMode } from "./theme";
import { alertLabel, settingsKey, type HookAi, type HooksPending } from "./settings";
import { watchMcp } from "./mcpWatch";
import { watchCodexHooks } from "./hooksWatch";
import { doing, firstNew, keep, spotOf } from "./chatview";
import { EDGE, WIN, WIN_MIN, all, around, down, follow, retainVisible, tail, up, type Win } from "./chatwindow";
import { seedSample } from "./sample";
import { readTour, shouldSeed, writeTour } from "./tour";
import { Tour } from "./screens/tour/Tour.tsx";
import { Bar } from "./components/Bar";
import { Elapsed } from "./components/Elapsed";
import { Menu, type MenuAt, type MenuItem } from "./components/Menu";
import { RoleList } from "./components/RoleList";
import { RoleRow } from "./components/RoleRow";
import { RoleStates } from "./components/RoleStates";
import { type UsageMap, MyAis, UsagePop, AiSetup } from "./screens/ai/Ai";
import { NewRoom } from "./screens/newroom/NewRoom";
import { TalkMeter, DeleteRoom, type Pane, Panes, Topic } from "./screens/room/Room";
import { RoleSheet, SoloSheet } from "./screens/team/Team";
import { UpdateLine, UpdateAsk } from "./screens/update/Update";
import { type Draft, Composer, Card, jump, boxOf, anchorOf, ChatMap, AiSays, JobList, QueueList, MessageRow, type RowHands } from "./screens/chat/Chat";
import { Help } from "./screens/help/Help";
import { Settings } from "./screens/settings/Settings";
import { Others } from "./screens/status/Others";

// server는 AI 쪽 서버의 오류, network는 서버에 닿지 못한 것이다. failed는 까닭을 모를 때다.

const SOLO: readonly Role[] = ["lead"];

// 오피스는 3D 그리기 도구가 커서, 처음 열 때 따로 불러온다.
const Office = lazy(() => import("./office/Office"));
const Terminals = lazy(() => import("./screens/terminal/Terminals"));

/** 접힘 상태 하나. 누를 때만 바뀌고, 이 기기에 남는다. */
function useFold(key: string, initial = false): [boolean, () => void, (f: boolean) => void] {
  const [folded, setFolded] = useState(() => savedFold(key, initial));
  const set = (f: boolean) => { try { localStorage.setItem(key, f ? "1" : "0"); } catch { /* 남기지 못해도 이번 실행에서는 바뀐다. */ } setFolded(f); };
  const toggle = () => set(!folded);
  return [folded, toggle, set];
}

function useWidth(): number {
  const [width, setWidth] = useState(() => window.innerWidth);
  useEffect(() => {
    const read = () => setWidth(window.innerWidth);
    // 웹뷰 배율 변경은 resize가 오지 않을 수 있어 기준 너비의 미디어 질의도 듣는다.
    const queries = widthQueries().map((n) => window.matchMedia(`(min-width: ${n}px)`));
    const viewport = new ResizeObserver(read);
    viewport.observe(document.documentElement);
    window.addEventListener("resize", read);
    queries.forEach((q) => q.addEventListener("change", read));
    return () => {
      viewport.disconnect();
      window.removeEventListener("resize", read);
      queries.forEach((q) => q.removeEventListener("change", read));
    };
  }, []);
  return width;
}

export default function App({ backend }: { backend: Backend }) {
  const [rooms, setRooms] = useState<Room[] | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  // 읽어 온 말과 카드. 방을 바꾼 직후에는 앞 방의 것이 잠깐 남아 있을 수 있어, 화면에는 지금 방의 것만 보인다.
  const [loaded, setMessages] = useState<Message[]>([]);
  // 이 방에서 이어가는 대화들의 크기. 팀장의 원그래프에 쓴다.
  const [talkUsage, setTalkUsage] = useState<SessionUsage[]>([]);
  const messages = useMemo(() => loaded.filter((m) => m.roomId === currentId), [loaded, currentId]);
  // 답글로 가리킨 말. 보내거나 방을 바꾸면 비운다.
  const [reply, setReply] = useState<Message | null>(null);
  // 쌓인 말을 고치려고 입력칸으로 돌려놓은 것. n이 바뀔 때마다 입력칸이 받는다.
  const [pull, setPull] = useState<{ n: number; body: string; files: string[] }>({ n: 0, body: "", files: [] });
  // AI마다 확인이 끝나는 대로 채운다. 제미나이는 5초 남짓 걸려 다른 AI를 기다리게 하지 않는다.
  const [checked, setStatuses] = useState<Partial<Statuses>>({});
  // 대화가 로그인 실패로 끝난 AI. 상태 확인은 저장된 로그인이 있는지만 봐서 "연결됨"으로 나올 수 있다.
  // 다시 로그인할 때까지 "로그인 필요"로 보여, AI 연결 창에 로그인 버튼이 나오게 한다.
  const [authBad, setAuthBad] = useState<Ai[]>([]);
  const statuses = useMemo<Partial<Statuses>>(() => ({ ...checked, ...Object.fromEntries(authBad.filter((ai) => checked[ai]).map((ai) => [ai, "login" as AiStatus])) }), [checked, authBad]);
  const findRun = useRef(0);
  const [sheet, setSheet] = useState<"room" | "ai" | "roles" | "solo" | "toteam" | "delete" | "help" | "settings" | null>(null);
  const [initialTour] = useState(() => {
    try {
      return { saved: readTour(), keys: Object.keys(localStorage) };
    } catch {
      return null;
    }
  });
  const [welcome, setWelcome] = useState(false);
  const [connectionChecked, setConnectionChecked] = useState(false);
  const [tour, setTour] = useState<"first" | "replay" | null>(null);
  const seedingTour = useRef(false);
  const [, redraw] = useState(0);
  const [dayTick, setDayTick] = useState(() => new Date().toDateString());
  // 대화 화면과 오피스 화면.
  const [view, setView] = useState<"chat" | "office">("chat");
  // 방의 가운데에 보이는 것(대화, 터미널)과 지금 방의 터미널.
  const room = rooms?.find((r) => r.id === currentId) ?? null;
  const sample = room?.kind === "sample";
  const [chosenPane, setPane] = useState<Pane>("talk");
  const pane = sample ? "talk" : chosenPane;
  const [terms, setTerms] = useState<TermInfo[]>([]);
  const loadTermsFor = (roomId: string) => backend.listTerms(roomId).then((list) => roomId === current.current && setTerms(list)).catch(() => {});
  // 창 위로 파일을 끌고 들어온 동안에는 대화 영역 전체가 놓는 곳이 된다.
  const [dragging, setDragging] = useState(false);
  const [allCards, setCards] = useState<Confirm[]>([]);
  const lastWaiting = useRef<{ room: string | null; n: number }>({ room: null, n: 0 });
  const cards = useMemo(() => allCards.filter((c) => c.roomId === currentId), [allCards, currentId]);
  // 각 AI에서 고를 수 있는 모델. 한 번만 묻는다. 대화를 띄울 때의 추천과 역할 화면이 같은 목록을 쓴다.
  // 목록은 앱을 켤 때, 역할을 고르는 창을 열 때, 고른 모델이 거절됐을 때 다시 읽는다. 로그인하거나 다시 찾을 때, 다른 곳에 다녀와 앱으로 돌아왔을 때도
  // 다시 읽는다(아래 accountsChanged). 플랜이 바뀌어도 앱을 다시 켜지 않고 맞춰진다. AI를 부르지 않는다.
  const [catalog, setCatalog] = useState<Catalog>(EMPTY);
  const catalogNow = useRef<Promise<Catalog> | null>(null);
  /** 마지막으로 화면에 반영한 목록. 다시 읽은 목록과 견주어 계정이 바뀐 AI를 안다. */
  const catalogShown = useRef<Catalog>(EMPTY);
  const reloadCatalog = useCallback(() => {
    const p = loadCatalog(backend).catch(() => EMPTY);
    catalogNow.current = p;
    // 늦게 온 앞의 답이 새 답을 덮지 않게 한다.
    void p.then((c) => { if (catalogNow.current === p) { catalogShown.current = c; setCatalog(c); } });
    return p;
  }, [backend]);
  // 대화가 첫 말부터 같은 목록을 쓰도록, 그리기 전에 읽기 시작한다.
  if (!catalogNow.current) reloadCatalog();
  useEffect(() => { if (sheet === "room" || sheet === "roles" || sheet === "solo" || sheet === "toteam") void reloadCatalog(); }, [sheet, reloadCatalog]);
  const log = useRef<HTMLDivElement | null>(null);
  /** 대화 칸의 크기(마지막으로 자리를 맞춘 때의 것)와 그 크기를 지켜보는 것. */
  const box = useRef("");
  const watch = useRef<ResizeObserver | null>(null);
  // 방마다 마지막으로 보던 자리. 오피스에 다녀오거나 방을 바꿨다 돌아와도 그 자리로 간다. end면 맨 아래에 있었다.
  const spots = useRef(new Map<string, { top: number; end: boolean; win?: Win; id?: string; off?: number }>());
  const [win, setWin] = useState(() => all(0));
  const lastTop = useRef(0);
  const keepAt = useRef<{ id: string; top: number } | null>(null);
  // 방마다 입력칸에 쓰다 만 것.
  const drafts = useRef(new Map<string, Draft>());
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
  const [menu, setMenu] = useState<MenuAt | null>(null);
  // 접어 둔 것은 이 기기에 남긴다: 오른쪽의 오피스와 역할 묶음, 왼쪽의 내 AI.
  const [sideRailed, toggleSide, setSideRailed] = useFold("office.side.rail");
  const [aisFolded, toggleAis] = useFold("office.ais.folded");
  // 오른쪽 칸을 옆으로 접은 것. 접으면 좁은 띠(역할의 그림과 상태 점, 카드의 수)만 남고 대화 칸이 넓어진다.
  const [railed, toggleRail, setRailed] = useFold("office.info.rail");
  const [rolesFolded, toggleRoles] = useFold("office.roles.folded", true);
  const [officeFolded, toggleOffice] = useFold("office.mini.folded");
  const width = useWidth();
  // 테마: 시스템을 따르거나 색 구성 하나로 고정한다. 창의 제목줄도 그 구성의 밝기에 맞춘다.
  const [mode, setModeState] = useState<ThemeMode>(savedMode);
  useEffect(() => { void backend.setWindowTheme(mode === "system" ? null : THEMES[mode].kind).catch(() => {}); }, [backend, mode]);
  const pickTheme = useCallback((m: ThemeMode) => { setMode(m); setModeState(m); }, []);
  const closeMenu = useCallback(() => setMenu(null), []);
  // 삭제를 물을 방. 방 머리의 삭제는 지금 방을, 방 목록의 오른쪽 버튼 메뉴는 누른 방을 가리킨다.
  const [doomedId, setDoomedId] = useState<string | null>(null);
  const doomed = rooms?.find((r) => r.id === doomedId) ?? null;
  const askDelete = (id: string) => { setDoomedId(id); setSheet("delete"); };
  const openMenu = (e: React.MouseEvent, items: MenuItem[]) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, items }); };
  // 글에서 가리킨 다른 방의 말. 아이디(앞 여덟 글자)로 찾아 둔다. 없으면 null.
  const [found, setFound] = useState<Record<string, Message | null>>({});
  // 다른 방의 말로 가려고 방을 바꾼 경우, 그 방의 말이 뜬 뒤에 갈 말.
  const pending = useRef<{ roomId: string; id: string } | null>(null);
  const current = useRef<string | null>(null);
  current.current = currentId;

  const noticeRooms = useRef(rooms);
  noticeRooms.current = rooms;
  useEffect(() => backend.onNoticeOpen((id) => {
    if (id && noticeRooms.current?.some((r) => r.id === id)) setCurrentId(id);
  }), [backend]);

  const { engine: talk, watchLive, forgetLive } = useMemo(
    () => {
      let frame = 0, timer = 0;
      let mounted = false;
      const shown = new Map<string, string>();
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
          if (!shouldNotify(savedNotify(), document.hasFocus())) return;
          const room = noticeRooms.current?.find((r) => r.id === roomId);
          const ended = engine.ended(roomId);
          if (room && ended) {
            const { title, body } = noticeText(room.topic, ended);
            void backend.notify(title, body, roomId).catch(() => {});
          }
          return;
        }
        if (what === "live") {
          if (!mounted) return;
          const { live, work, problem, who, code } = engine.state(roomId);
          const flag = JSON.stringify([live?.runId, live?.role, work?.runId, work?.role, problem, who, code]);
          if (shown.get(roomId) !== flag) {
            shown.set(roomId, flag);
            return flush();
          }
          if (roomId === current.current && !frame) {
            frame = requestAnimationFrame(flush);
            timer = window.setTimeout(flush, 50);
          }
          return;
        }
        if (what === "terms") return void (roomId === current.current && loadTermsFor(roomId));
        if (what === "models") return void reloadCatalog();
        if (what === "usage") {
          if (roomId === current.current) backend.listUsage(roomId).then((list) => roomId === current.current && setTalkUsage(list));
          return;
        }
        backend.listRooms().then(setRooms);
        if (roomId !== current.current) return;
        backend.listMessages(roomId).then((list) => roomId === current.current && setMessages((prev) => keep(prev, list)));
        backend.listConfirms(roomId).then((list) => roomId === current.current && setCards(list));
      }, () => catalogNow.current ?? Promise.resolve(EMPTY));
      return { engine, forgetLive: (id: string) => shown.delete(id), watchLive: () => {
        mounted = true;
        return () => {
          mounted = false;
          cancelLive();
        };
      } };
    },
    [backend, reloadCatalog],
  );
  useEffect(watchLive, [watchLive]);

  // 사용량. 아직 읽지 않은 AI는 없고(undefined), 읽지 못하면 null이다. 다시 읽는 동안에는 앞의 값을 그대로 보인다.
  const [usage, setUsage] = useState<UsageMap>({});
  // 마지막으로 다 읽은 때. 사용량 창 머리에 "오후 4:12 기준"으로 보인다.
  const [usageAt, setUsageAt] = useState<number | null>(null);
  const [reading, setReading] = useState<Ai[]>([]);
  const readingNow = useRef(new Set<Ai>());
  const [usageOpen, setUsageOpen] = useState(false);
  const [focusLogin, setFocusLogin] = useState<Ai | null>(null);
  const closeUsage = useCallback(() => setUsageOpen(false), []);
  const openAiSetup = (ai: Ai | null = null) => {
    closeUsage();
    setFocusLogin(ai);
    setSheet("ai");
  };
  const refreshUsage = useCallback((ais: Ai[]) => {
    for (const ai of ais) {
      if (readingNow.current.has(ai)) continue;
      readingNow.current.add(ai);
      setReading([...readingNow.current]);
      readUsage(backend, ai)
        .catch(() => null)
        .then((u) => setUsage((prev) => ({ ...prev, [ai]: u })))
        .finally(() => {
          readingNow.current.delete(ai);
          setReading([...readingNow.current]);
          if (readingNow.current.size === 0) setUsageAt(Date.now());
        });
    }
  }, [backend]);

  /** 마지막으로 로그인 상태를 확인한 때. 앱으로 돌아올 때마다 확인하지 않도록 간격을 둔다. */
  const checkedAt = useRef(0);
  const find = useCallback(() => {
    const run = ++findRun.current;
    checkedAt.current = Date.now();
    setStatuses({});
    return checkAll(backend, (ai, status) => run === findRun.current && setStatuses((prev) => ({ ...prev, [ai]: status })));
  }, [backend]);
  // 계정이 바뀌었을 수 있을 때(로그인, 다시 찾기, 앱으로 돌아옴) 모델 목록을 다시 읽는다. 유료에서 무료로 바꿔 로그인하면 고를 수 있는 모델과 한도가 달라진다.
  // 사용량은 all이면 연결된 AI 모두, 아니면 목록이나 연결 상태가 달라진 AI만 다시 읽는다. AI를 부르지 않는다.
  const accountsChanged = useCallback(async (found: Partial<Statuses>, before: Partial<Statuses>, all: boolean) => {
    const was = catalogShown.current;
    const now = await reloadCatalog();
    const moved = changedAis(was, now);
    refreshUsage(AIS.filter((ai) => found[ai] === "ok" && (all || moved.includes(ai) || before[ai] !== "ok")));
  }, [reloadCatalog, refreshUsage]);
  /** 다시 찾기와 로그인 뒤. 상태를 처음부터 다시 확인하고 계정에 딸린 것을 다시 읽는다. */
  const findAgain = useCallback(async () => {
    const found = await find();
    void accountsChanged(found, found, true);
    return found;
  }, [find, accountsChanged]);
  // 다른 곳(터미널, 공식 앱, 브라우저)에서 로그인하거나 계정을 바꾸고 돌아오면 맞춘다. 화면을 비우지 않고 조용히 확인한다. 15초 안에 다시 확인하지 않는다.
  const checkedNow = useRef(checked);
  checkedNow.current = checked;
  useEffect(() => {
    const back = () => {
      if (Date.now() - checkedAt.current < 15000) return;
      checkedAt.current = Date.now();
      const run = ++findRun.current;
      const before = checkedNow.current;
      void checkAll(backend).then((found) => {
        if (run !== findRun.current) return;
        setStatuses(found);
        void accountsChanged(found, before, false);
      });
    };
    window.addEventListener("focus", back);
    return () => window.removeEventListener("focus", back);
  }, [backend, accountsChanged]);

  // 방 목록을 읽지 못하면 가운데에 알리고 다시 읽을 단추를 둔다.
  const [loadFailed, setLoadFailed] = useState(false);
  const firstRooms = useRef<Promise<{ list: Room[]; id: string | null; welcome: boolean }> | null>(null);
  const loadRooms = useCallback(() => {
    setLoadFailed(false);
    firstRooms.current ??= backend.listRooms().then(async (list) => {
      const auto = initialTour && await backend.tourAuto().catch(() => false);
      const seed = auto && shouldSeed(list, initialTour.saved, true, initialTour.keys);
      if (seed === "old") writeTour("old");
      if (seed === true) {
        if (list[0]?.kind === "sample") return { list, id: list[0].id, welcome: true };
        try {
          const id = await seedSample(backend);
          const seeded = await backend.listRooms();
          return { list: seeded, id, welcome: true };
        } catch {
          // 다음 실행에 다시 시도한다.
        }
      }
      return { list, id: list[0]?.id ?? null, welcome: false };
    });
    firstRooms.current.then(({ list, id, welcome }) => {
      setRooms(list);
      setCurrentId(id);
      setWelcome(welcome);
    }).catch(() => {
      firstRooms.current = null;
      setLoadFailed(true);
    });
  }, [backend, initialTour]);
  useEffect(() => {
    loadRooms();
    // 쓸 수 있는 AI가 하나도 없으면 연결 화면부터 보여 준다.
    let stale = false;
    find().then((found) => {
      if (stale) return;
      if (usable(found).length === 0) setSheet("ai");
      setConnectionChecked(true);
    });
    return () => { stale = true; };
  }, [backend, find, loadRooms]);

  const replayTour = async () => {
    if (!rooms || seedingTour.current) return;
    seedingTour.current = true;
    try {
      const id = await seedSample(backend);
      setRooms(await backend.listRooms());
      setCurrentId(id);
      setView("chat");
      setSheet((open) => open === "help" ? null : open);
      setWelcome(false);
      setTour("replay");
    } catch {
      // 다시 보기 버튼으로 시드를 다시 시도할 수 있다.
    } finally {
      seedingTour.current = false;
    }
  };

  useEffect(() => backend.onDrag((e) => setDragging(e.type === "enter")), [backend]);

  useEffect(() => {
    setMessages([]);
    setCards([]);
    setReply(null);
    setTalkUsage([]);
    if (!currentId) return;
    let stale = false;
    backend.listMessages(currentId).then((list) => { if (!stale) setMessages((prev) => keep(prev, list)); });
    backend.listConfirms(currentId).then((list) => {
      if (stale) return;
      // 방을 열며 읽어 온 카드는 새 카드 도착의 기준으로 삼는다.
      lastWaiting.current = { room: currentId, n: list.filter((card) => card.status === "pending").length };
      setCards(list);
    });
    backend.listUsage(currentId).then((list) => { if (!stale) setTalkUsage(list); });
    return () => { stale = true; };
  }, [backend, currentId]);

  // 지금 방의 터미널. 방을 바꾸면 다시 읽고, 터미널이 끝나면 다시 읽는다(끝남 표시).
  useEffect(() => {
    setTerms([]);
    if (currentId) void loadTermsFor(currentId);
  }, [backend, currentId]);
  useEffect(() => backend.onTerm((e) => { if ("exit" in e && current.current) void loadTermsFor(current.current); }), [backend]);
  const loadTerms = () => { if (current.current) void loadTermsFor(current.current); };

  const { live, work, problem, who, code } = talk.state(currentId ?? "");
  // 팀장이 답하는 중이거나 작업이 도는 중. 멈추기와 일하는 중 표시는 둘을 함께 본다.
  const busy = live ?? work;
  const busyOf = (id: string) => talk.state(id).live ?? talk.state(id).work;
  const applySize = useCallback((next: SizeId) => {
    saveSize(next);
    window.dispatchEvent(new CustomEvent(SIZE_EVENT, { detail: next }));
    void backend.setWindowZoom(sizeScale(next)).catch(() => {});
  }, [backend]);
  // 터미널이 키를 가져가기 전에 듣는다. 윈도우의 크기 조합은 터미널에도 뜻이 있어 그쪽에 맡긴다.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (settingsKey(e, ON_WINDOWS)) {
        if (document.querySelector("#update-ask, #settings-browser-confirm[open]")) return;
        if (sheet !== "settings" && (sheet || document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]'))) return;
        e.preventDefault();
        if (!e.repeat) setSheet(sheet === "settings" ? null : "settings");
        return;
      }
      if (sheet === "settings" && !document.querySelector("#update-ask, #settings-browser-confirm[open]") && e.key === "Escape" && !e.isComposing && e.keyCode !== 229) {
        e.preventDefault();
        setSheet(null);
        return;
      }
      const how = sizeKey(e, ON_WINDOWS);
      if (!how) return;
      if (ON_WINDOWS && (e.target as Element | null)?.closest?.(".xterm")) return;
      e.preventDefault();
      const now = savedSize();
      const next = stepSize(now, how);
      if (how === "reset" || next !== now) applySize(next);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [applySize, sheet]);
  // Esc로 멈춘다. 멈추기 단추가 보이는 동안에만 듣는다. Esc를 먼저 받을 것이 있으면 그쪽에 맡긴다:
  // 열려 있는 창과 메뉴와 목록, 답글 취소, 메시지 칸이 아닌 입력칸, 터미널, 대화 맵. 한글을 조합하는 중의 Esc는 조합을 지우는 것이다.
  // 창과 메뉴는 Esc를 받으면 바로 닫히므로, 닫히기 전에 보도록 잡는 단계(capture)에서 듣는다.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.repeat || e.isComposing || e.keyCode === 229 || !document.getElementById("stop")) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], #others-list, #replying')) return;
      const at = document.activeElement;
      if (at instanceof HTMLElement && at.id !== "msg" && (at.closest("#part-term, #map") || at.matches("input, textarea, select, [contenteditable]"))) return;
      if (current.current) void talk.stop(current.current);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [talk]);
  const meter = room && !sample && (
    <TalkMeter usage={talkUsage.find((u) => u.role === "lead" && u.ai === room.roles.lead) ?? null} busy={!!live} onRenew={() => talk.renew(room)} />
  );
  const okAis = useMemo(() => AIS.filter((ai) => statuses[ai] === "ok"), [statuses]);
  // 연결이 확인된 AI는 한 번 읽고, 어느 방이든 일이 끝나면 다시 읽고, 10분마다 다시 읽는다. 초기화까지 남은 시간은 1분마다 다시 그린다.
  const askedUsage = useRef(new Set<Ai>());
  useEffect(() => {
    const fresh = okAis.filter((ai) => !askedUsage.current.has(ai));
    fresh.forEach((ai) => askedUsage.current.add(ai));
    refreshUsage(fresh);
  }, [okAis, refreshUsage]);
  const isWorking = () => !!rooms?.some((r) => busyOf(r.id));
  const working = isWorking();
  const updater = useMemo(() => createUpdater(backend), [backend]);
  const update = useSyncExternalStore(updater.subscribe, updater.state);
  const modalOpen = !!sheet || update.kind === "ask";
  const guided = !!tour && sample && !modalOpen;
  const rolesShut = rolesFolded && !guided;
  const officeShut = officeFolded && !guided;
  useLayoutEffect(() => {
    if (tour && (modalOpen || !sample)) setTour(null);
    if (welcome && connectionChecked && !modalOpen && sample && !tour) {
      setWelcome(false);
      setTour("first");
    }
  }, [welcome, connectionChecked, modalOpen, sample, tour]);
  const [codexPending, setCodexPending] = useState<HooksPending | null>(null);
  const hooksWatch = useRef<ReturnType<typeof watchCodexHooks> | null>(null);
  useEffect(() => {
    const watch = watchCodexHooks(backend, setCodexPending);
    hooksWatch.current = watch;
    watch.check();
    window.addEventListener("focus", watch.check);
    return () => {
      window.removeEventListener("focus", watch.check);
      watch.stop();
      hooksWatch.current = null;
    };
  }, [backend]);
  const [mcpAlerts, setMcpAlerts] = useState<Record<McpAi, boolean>>({ claude: false, codex: false });
  const mcpWatch = useRef<ReturnType<typeof watchMcp> | null>(null);
  useLayoutEffect(() => {
    const watch = watchMcp(backend, (ai, alert) => setMcpAlerts((prev) => prev[ai] === alert ? prev : { ...prev, [ai]: alert }));
    mcpWatch.current = watch;
    window.addEventListener("focus", watch.check);
    return () => {
      window.removeEventListener("focus", watch.check);
      watch.stop();
      mcpWatch.current = null;
    };
  }, [backend]);
  const mcpAis = useMemo(() => okAis.filter((ai): ai is McpAi => ai === "claude" || ai === "codex"), [okAis]);
  useLayoutEffect(() => mcpWatch.current?.ready(mcpAis), [backend, mcpAis]);

  const onControlTab = useCallback((open: boolean) => {
    hooksWatch.current?.setFast(open);
    mcpWatch.current?.pause(open);
  }, []);
  const onHooks = useCallback((ai: HookAi, on: boolean) => {
    if (ai === "codex") hooksWatch.current?.hooksChanged(on);
    mcpWatch.current?.hooksChanged(ai, on);
  }, []);
  const onMcp = useCallback((ai: McpAi, alert: boolean) => mcpWatch.current?.report(ai, alert), []);
  const onHooksRefresh = useCallback(() => hooksWatch.current?.refresh() ?? Promise.resolve(), []);
  const hooksAlert = (codexPending?.pending ?? 0) > 0;
  const mcpAlert = mcpAlerts.claude || mcpAlerts.codex;
  const settingsAlert = hooksAlert || mcpAlert;

  const autoTimer = useRef<ReturnType<typeof scheduleAuto> | null>(null);
  useEffect(() => {
    const timer = scheduleAuto(() => void updater.check(false), savedAuto());
    autoTimer.current = timer;
    return () => { timer.stop(); autoTimer.current = null; };
  }, [updater]);
  const checkUpdate = () => void updater.check(true);
  const checkDisabled = (update.kind === "checking" && update.manual) || update.kind === "ask" || update.kind === "downloading" || update.kind === "installing";
  const updateLineProps = { state: update, working, updater, backend, isWorking };
  useEffect(() => {
    if (update.kind !== "latest") return;
    const timer = setTimeout(() => updater.expire(update), 4000);
    return () => clearTimeout(timer);
  }, [update, updater]);
  // 다른 방에서 돌고 있는 일과, 방금 끝난 다른 방의 일(6초 동안 보인다).
  const running = (rooms ?? []).filter((r) => r.id !== currentId && busyOf(r.id)).map((r) => ({ room: r, live: busyOf(r.id)! }));
  const [done, setDone] = useState<{ room: Room; problem: Problem | null } | null>(null);
  const liveRooms = useRef(new Set<string>());
  useEffect(() => {
    const now = new Set((rooms ?? []).filter((r) => busyOf(r.id)).map((r) => r.id));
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
    window.addEventListener("focus", start);
    window.addEventListener("blur", pause);
    start();
    return () => {
      pause();
      window.removeEventListener("focus", start);
      window.removeEventListener("blur", pause);
    };
  }, [done]);
  // 그 방으로 가면 끝났다는 표시는 필요 없다.
  useEffect(() => { if (done && done.room.id === currentId) setDone(null); }, [currentId, done]);
  const wasWorking = useRef(false);
  useEffect(() => {
    if (wasWorking.current && !working) refreshUsage(okAis);
    wasWorking.current = working;
  }, [working, okAis, refreshUsage]);
  useEffect(() => {
    const t = setInterval(() => refreshUsage(okAis), 600000);
    const m = setInterval(() => {
      setDayTick(new Date().toDateString());
      redraw((n) => n + 1);
    }, 60000);
    return () => { clearInterval(t); clearInterval(m); };
  }, [okAis, refreshUsage]);
  // 로그인 실패로 끝났으면 그 AI를 로그인 필요로 둔다.
  useEffect(() => { if (problem === "auth" && who) setAuthBad((list) => (list.includes(who) ? list : [...list, who])); }, [problem, who]);
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  // 지금 방의 역할마다의 상태: 진행 중, 완료, 대기, 슬립, 꺼짐.
  const states = room ? statesOf(room, usable(statuses), [work, live], sample ? [] : spokeAfterUser(messages)) : null;
  const refMsg = (key: string) => messages.find((m) => m.id.startsWith(key)) ?? found[key] ?? null;
  useEffect(() => {
    const keys = messages.flatMap((m) => (m.author === "user" ? parseRefs(m.body) : [])).filter((r) => r.kind === "msg" && !(r.key in found) && !messages.some((m) => m.id.startsWith(r.key))).map((r) => r.key);
    for (const key of new Set(keys)) backend.findMessage(key).then((m) => setFound((f) => ({ ...f, [key]: m })));
  }, [backend, messages, found]);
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
  /** 내 말의 글. 가리킨 말과 방은 누를 수 있게 그린다. 찾지 못한 것은 적힌 그대로 둔다. */
  const withRefs = (text: string) =>
    splitRefs(text).map((part, i) => {
      if (typeof part === "string") return part;
      if (part.kind === "room") {
        const r = rooms?.find((x) => x.id.startsWith(part.key));
        return r ? <button key={i} type="button" className="ref" data-ref={part.token} onClick={() => setCurrentId(r.id)}>방: {r.topic}</button> : part.token;
      }
      const m = refMsg(part.key);
      return m ? <button key={i} type="button" className="ref" data-ref={part.token} onClick={() => goMsg(m)}>{speaker(m)}: {snippet(m, 30)}</button> : part.token;
    });
  const users = useMemo(() => messages.filter((m) => m.author === "user"), [messages]);
  const fresh = useMemo(() => firstNew(messages, entry.key === entryKey ? entry.seen : null), [messages, entry, entryKey]);
  const messageIndex = useMemo(() => new Map(messages.map((m, i) => [m.id, i])), [messages]);
  const len = messages.length;
  const windowed = len > WIN_MIN;
  const [windowEntry, setWindowEntry] = useState({ key: "", roomId: currentId, len: 0 });
  const was = currentId ? spots.current.get(currentId) : undefined;
  const target = pending.current?.roomId === currentId ? pending.current?.id : undefined;
  if (windowEntry.key !== entryKey || windowEntry.roomId !== currentId || windowEntry.len !== len) {
    setWindowEntry({ key: entryKey, roomId: currentId, len });
    const restoring = windowEntry.key !== entryKey || windowEntry.roomId !== currentId || entering.current;
    let next = tail(len);
    if (windowed) {
      const idx = target ? messageIndex.get(target) : undefined;
      const first = fresh ? messageIndex.get(fresh) : undefined;
      if (restoring && idx !== undefined) next = around(idx, len);
      else if (restoring && was && !was.end) {
        const at = was.id ? messageIndex.get(was.id) : undefined;
        next = was.win ? follow(was.win, was.win.to, len, false) : around(at ?? 0, len);
      } else if (restoring && first !== undefined && first < next.from) {
        const from = Math.max(0, first - 2);
        next = { from, to: from + WIN };
      } else if (!restoring) {
        const at = was?.id ? messageIndex.get(was.id) : undefined;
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
    const movement = wheel || y - lastTop.current;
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
      const next = movement < 0 && win.from > 0 && y < edge ? up(win, len)
        : movement > 0 && win.to < len && gap < edge ? down(win, len) : null;
      if (next) {
        const first = (id ? messageIndex.get(id) : undefined) ?? win.from;
        const lower = next.to < win.to ? anchorOf(el, bottomEdge)?.el : null;
        const last = (lower?.id.startsWith("m-") ? messageIndex.get(lower.id.slice(2)) : undefined) ?? win.to - 1;
        const keep = document.getElementById(`m-${messages[first].id}`);
        if (keep) {
          keepAt.current = { id: keep.id, top: keep.getBoundingClientRect().top };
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
  // 답의 웹 링크는 브라우저로 연다. 앱 창은 어떤 링크로도 다른 페이지로 넘어가지 않는다.
  useEffect(() => {
    const openLink = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (!a) return;
      e.preventDefault();
      const href = a.getAttribute("href") ?? "";
      if (WEB.test(href)) void backend.openWebUrl(href).catch(() => {});
    };
    document.addEventListener("click", openLink);
    return () => document.removeEventListener("click", openLink);
  }, [backend]);
  // 오른쪽 버튼을 누르는 순간의 선택. 맥은 선택 없이 오른쪽 버튼을 누르면 그 자리의 단어를 골라 버리므로 메뉴가 뜬 뒤에는 읽지 않는다.
  const picked = useRef<{ text: string; node: Node } | null>(null);
  useEffect(() => {
    const keep = (e: MouseEvent) => {
      if (e.button !== 2 && !e.ctrlKey) return;
      const s = window.getSelection();
      picked.current = s && !s.isCollapsed && s.rangeCount ? { text: s.toString(), node: s.getRangeAt(0).commonAncestorContainer } : null;
    };
    document.addEventListener("mousedown", keep, true);
    return () => document.removeEventListener("mousedown", keep, true);
  }, []);
  // 복사: 그 말 안에서 끌어 고른 글이 있으면 그것만, 없으면 말 전체.
  const deleteItem = (id: string): MenuItem => ({ label: "삭제", icon: "trash", disabled: !!busyOf(id), run: () => askDelete(id) });
  const msgMenu = (m: Message, e: React.MouseEvent) => {
    if (sample) {
      openMenu(e, [deleteItem(m.roomId)]);
      return;
    }
    const p = picked.current;
    const part = p && (e.currentTarget as HTMLElement).contains(p.node) ? p.text : "";
    openMenu(e, [
      { label: "답글", icon: "reply", run: () => setReply(m) },
      { label: "복사", icon: "copy", run: () => void backend.copyText(part || m.body) },
      { label: "메시지 아이디 복사", icon: "copy", run: () => void backend.copyText(msgRef(m.id)) },
    ]);
  };
  const rowHands: RowHands = { menu: msgMenu, reply: setReply, copy: (m) => backend.copyText(m.body), go: goTo, refs: withRefs };
  const hands = useRef(rowHands);
  hands.current = rowHands;
  const refsTick = useMemo(() => ({}), [rooms, found, messages]);
  const refsRows = useMemo(() => new Set(users.filter((m) => parseRefs(m.body).length)), [users]);
  const mapGo = useCallback((id: string) => hands.current.go(id), []);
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
      if (!was) return;
      const row = was.id ? document.getElementById(`m-${was.id}`) : null;
      if (windowed && row && was.off !== undefined) el.scrollTop += row.getBoundingClientRect().top - el.getBoundingClientRect().top - was.off;
      else el.scrollTop = was.top;
    };
    if (entering.current) {
      // 방의 말이 아직 뜨지 않았다.
      if (messages.length === 0 && !live && !problem) return;
      entering.current = false;
      // 다른 방의 말을 찾아온 것이면 그 말로 간다.
      if (target && jump(target, windowed ? "instant" : "smooth")) pending.current = null;
      // 위로 올려 읽던 방이면 그 자리로.
      else if (was && !was.end) restore();
      // 맨 아래에 있었는데(또는 처음 여는데) 그 뒤에 새 말이 왔으면 새 말의 처음으로.
      else if (fresh) document.getElementById(`m-${fresh}`)?.scrollIntoView({ block: "start" });
      else el.scrollTop = el.scrollHeight;
      onScroll(false);
      return;
    }
    if (target && jump(target, "instant")) {
      pending.current = null;
      onScroll(false);
      return;
    }
    if (windowed && was && !was.end && !was.win && !stick.current) {
      restore();
      onScroll(false);
    }
    // 분할을 켜고 끄면 대화 칸의 높이가 바뀐다. 맨 아래를 보고 있었으면 맨 아래를 지킨다.
    if (stick.current) {
      el.scrollTop = el.scrollHeight;
      lastTop.current = el.scrollTop;
    }
  }, [win, messages, live?.text, !!live, live?.detail, work?.text, !!work, work?.detail, problem, entryKey, pane]); // eslint-disable-line react-hooks/exhaustive-deps

  async function saveTopic(topic: string) {
    await backend.setTopic(room!.id, topic);
    setRooms((list) => list!.map((r) => (r.id === room!.id ? { ...r, topic } : r)));
  }

  // 띠로 접어 둔 동안 이 방에 새 확인 카드가 오면 펼친다. 카드는 사용자가 답해야 일이 이어진다. 방을 바꿔 생긴 차이는 새 카드로 치지 않는다.
  const waitingCards = cards.filter((c) => c.status === "pending").length;
  const brief = roomBrief({ room: room ? { solo: room.mode === "solo", sample } : null, busy, problem, waiting: waitingCards });
  const [reveal, setReveal] = useState(0);
  useEffect(() => {
    const was = lastWaiting.current;
    const now = { room: currentId, n: waitingCards };
    lastWaiting.current = now;
    if (cardArrived(was, now)) {
      if (railed) setRailed(false);
      setReveal((n) => n + 1);
    }
  }, [currentId, waitingCards]); // eslint-disable-line react-hooks/exhaustive-deps

  useLayoutEffect(() => {
    if (!reveal) return;
    const info = document.getElementById("info");
    const list = document.getElementById("cards");
    if (!info || !list) return;
    const bounds = info.getBoundingClientRect();
    const cardsTop = list.getBoundingClientRect().top;
    if (cardsTop >= bounds.bottom) info.scrollTop += cardsTop - bounds.top - 22;
  }, [reveal]);

  const infoRailed = railed && !!room;
  // 좌측 칸을 접고 펴도 방 머리와 첨부 파일 줄의 높이는 좁은 쪽을 기준으로 유지한다.
  const headWidth = minChatWidth(width, infoRailed);
  const cardList = room && cards.length > 0 && (
            <ul className="cards" id="cards">
            {cards.map((card) => (
              <Card
                key={card.id}
                card={card}
                onDecide={async (approve, remember) => {
                  // 내보내기는 어디로 꺼낼지 사용자가 고른다. 고르지 않으면 아무 일도 하지 않는다.
                  const dest = approve && card.kind === "export" ? await backend.pickFolder() : undefined;
                  if (dest !== null) talk.decide(room, card, approve, dest, remember);
                }}
                onDismiss={() => talk.dismiss(room, card)}
              />
            ))}
          </ul>
  );

  const firstConnected = AIS.find((ai) => statuses[ai] === "ok");
  const onOpenUsage = () => {
    if (!usageOpen) refreshUsage(okAis);
    setUsageOpen(!usageOpen);
  };

  const rolesTitle = <h2><button type="button" id="roles-fold" className="fold-title" aria-expanded={!rolesShut} title={rolesShut ? "펼치기" : "접기"} onClick={toggleRoles}><Glyph name={rolesShut ? "chevDown" : "chevUp"} size={18} />역할</button></h2>;
  const layout = (
    <div className="app" data-side-rail={sideRailed || undefined} data-rail={infoRailed || undefined}>
      <nav className="side" data-rail={sideRailed || undefined} onClick={sideRailed ? (e) => {
        if (!(e.target as Element).closest("button, a, input, [role=dialog]")) setSideRailed(false);
      } : undefined}>
        <header className="side-head">
          <div className="brand">
            <button type="button" id="side-rail" className="icon" aria-label={sideRailed ? "왼쪽 칸 펼치기" : "왼쪽 칸 접기"} title={sideRailed ? "펼치기" : "접기"} aria-expanded={!sideRailed} onClick={(e) => { e.stopPropagation(); toggleSide(); }}><Glyph name={sideRailed ? "panelLeft" : "panelLeftOpen"} size={20} /></button>
            <span className="brand-name">Agent Office</span>
            <span className="row tools">
              <button type="button" id="settings" className="icon" aria-label="설정" title={`설정 (${MOD_KEY} ,)`}
                data-alert={settingsAlert || undefined} aria-describedby={settingsAlert ? "settings-alert" : undefined}
                aria-haspopup="dialog" aria-expanded={sheet === "settings"} onClick={() => setSheet("settings")}>
                <Glyph name="settings" size={22} />
                {settingsAlert && <span id="settings-alert" className="alert-dot" role="img" aria-label={alertLabel(hooksAlert, mcpAlert)} />}
              </button>
              <button type="button" id="help" className="icon" aria-label="도움말" title="도움말" onClick={() => setSheet("help")}><Glyph name="help" size={22} /></button>
            </span>
          </div>
          <div className="version-area">
            <button id="version" className="ver" type="button" aria-label="업데이트 확인" title="업데이트 확인"
              disabled={checkDisabled} onClick={checkUpdate}>v{__APP_VERSION__}<Glyph name="refresh" size={14} /></button>
            <UpdateLine {...updateLineProps} />
          </div>
        </header>
        <button id="new-room" className="wide with-icon" onClick={() => setSheet("room")}><Glyph name="plus" size={18} />새 방</button>
        <ul className="rooms" id="rooms">
          {rooms?.map((r) => (
            <li key={r.id}>
              <button className="room" data-room={r.id} aria-current={r.id === currentId} onClick={() => setCurrentId(r.id)} onContextMenu={(e) => openMenu(e, r.kind === "sample" ? [deleteItem(r.id)] : [{ label: "방 아이디 복사", icon: "copy", run: () => void backend.copyText(roomRef(r.id)) }, deleteItem(r.id)])}>
                <b>{r.topic}</b>
                {busyOf(r.id) && <i className="dot s-working busy" data-busy={busyOf(r.id)!.ai} />}
                {r.last && <small>{r.last.replace(/\*\*|`/g, "")}</small>}
              </button>
            </li>
          ))}
        </ul>
        {/* 방 목록과 내 AI 사이의 줄. 가운데의 단추로 내 AI를 접는다. 접으면 AI마다 점과 사용량만 한 줄로 남는다. */}
        <div className="fold-line">
          <button type="button" id="ais-fold" className="fold" aria-label={aisFolded ? "내 AI 펼치기" : "내 AI 접기"} title={aisFolded ? "펼치기" : "접기"} aria-expanded={!aisFolded} onClick={toggleAis}><Glyph name={aisFolded ? "chevUp" : "chevDown"} size={18} /></button>
        </div>
        <section className="mine" id="my-ais" data-folded={aisFolded}>
          <div className="row between">
            <h2>내 AI</h2>
            <button id="ai-manage" className="small with-icon" onClick={() => openAiSetup()}><Glyph name="plug" size={16} />관리</button>
          </div>
          <MyAis statuses={statuses} usage={usage} open={usageOpen} onManage={() => openAiSetup()} onOpen={onOpenUsage} />
        </section>
      </nav>

      {view === "office" ? (
        <Suspense fallback={<div className="office" />}>
          <Office roomId={room?.id ?? null} seats={room && states ? seatsOf(room, states) : []} look={lookOf(room?.id ?? "")} solo={room?.mode === "solo"} onBack={() => setView("chat")} />
        </Suspense>
      ) : (
        <>
      <main className="chat" data-pane={pane}
        data-head-wrap={headWidth <= HEAD.wrap || undefined}
        data-head-tight={headWidth <= HEAD.tight || undefined}
        data-head-icons={headWidth <= HEAD.icons || undefined} style={{
        "--min-chat-width": `${headWidth}px`,
        "--head-width": headWidth <= HEAD.wrap ? `${headWidth}px` : "100%",
      } as CSSProperties}>
        {loadFailed && (
          <div className="fail" id="load-failed">
            <span className="icon-label"><Glyph name="alert" size={18} className="warn" />불러오지 못했습니다.</span>
            <button className="with-icon" id="load-retry" onClick={loadRooms}><Glyph name="refresh" size={16} />다시</button>
          </div>
        )}
        {rooms && rooms.length === 0 && (
          <div className="empty" id="empty">
            <button className="primary with-icon" onClick={() => setSheet("room")}><Glyph name="plus" size={20} />새 방</button>
            <button type="button" id="empty-tour" onClick={replayTour}>시작 가이드</button>
          </div>
        )}
        {room && (
          <>
            <div className="head-slot">
              <div className="head-width">
              <Topic room={room} busy={!!live} panes={<Panes pane={pane} running={terms.filter((t) => t.running).length} onPane={setPane} />} onSave={saveTopic} onFolder={() => backend.openFolder(room.id)} onDelete={() => askDelete(room.id)} />
              </div>
            </div>
            {/* 가운데: 대화, 터미널, 또는 위아래로 나눠 둘 다(위에 대화, 아래에 터미널). */}
            {pane !== "term" && (
            <div className="part part-talk" id="part-talk">
            <div className="logwrap">
            <div className="log" id="log" ref={setLog} onScroll={() => onScroll()} onWheel={onWheel} style={windowed ? { overflowAnchor: "none" } : undefined}>
              {messages.slice(win.from, win.to).map((m) => (
                <Fragment key={m.id}>
                  {m.id === fresh && <div className="new-line" id="new-line"><span>새 메시지</span></div>}
                  <MessageRow m={m} quote={byId.get(m.replyTo ?? "") ?? null} sample={sample} h={hands}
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
                  {problem === "auth" && <button id="problem-login" className="small" onClick={() => setSheet("ai")}>로그인</button>}
                  <button id="retry" className="small with-icon" onClick={() => talk.retry(room)}><Glyph name="refresh" size={16} />다시</button>
                </div>
              )}
            </div>
            {users.length >= 2 && <ChatMap users={users} spot={spot} onGo={mapGo} dayTick={dayTick} />}
            <div className="floaters">
              {!atEnd && (
                <button type="button" id="to-end" className="icon to-end" aria-label="맨 아래로" onClick={toEnd}>
                  <Glyph name="down" />
                </button>
              )}
            </div>
            </div>
            {!sample && dragging && <div className="drop" id="drop"><div><Glyph name="plus" size={40} /><b>여기에 놓기</b></div></div>}
            {talk.jobs(room.id).length > 0 && <JobList items={talk.jobs(room.id)} onDelete={(id) => void talk.unjob(room.id, id)} />}
            {talk.queue(room.id).length > 0 && <QueueList items={talk.queue(room.id)} onNow={(id) => { followEnd(); void talk.sendNow(room, id); }} onEdit={(id) => {
              const q = talk.queue(room.id).find((x) => x.id === id);
              if (!q) return;
              talk.unqueue(room.id, id);
              if (q.replyTo) setReply(byId.get(q.replyTo) ?? null);
              setPull((n) => ({ n: n.n + 1, body: q.body, files: q.attachments }));
            }} onDelete={(id) => talk.unqueue(room.id, id)} />}
            {sample ? (
              <div className="sample-actions">
                <button type="button" id="sample-new" className="primary with-icon" onClick={() => setSheet("room")}><Glyph name="plus" size={20} />새 방</button>
              </div>
            ) : <Composer key={room.id} backend={backend} room={room} drafts={drafts.current} busy={!!busy} suggest={talk.next(room.id)} since={busy ? Math.min(...[live, work].filter((x) => x !== null).map((x) => x!.began)) : null} pull={pull} reply={reply} onReply={setReply} onSend={(body, files, replyTo) => { followEnd(); talk.say(room, body, files, replyTo); }} onStop={() => talk.stop(room.id)} />}
            </div>
            )}
            {pane !== "talk" && (
              <div className="part part-term" id="part-term">
                <Suspense fallback={<div className="terms" />}>
                  <Terminals backend={backend} room={room} terms={terms} onChanged={loadTerms} />
                </Suspense>
              </div>
            )}
          </>
        )}
      </main>

      <aside className="info" id="info" data-rail={infoRailed || undefined} onClick={railed && room ? toggleRail : undefined}>
        {/* 옆으로 접는 단추: 칸의 맨 위, 작은 오피스 위에 자리를 두고 오른쪽 끝에 둔다. 접어도 같은 자리에 있고, 방 머리줄의 단추들과 높이가 같다. */}
        {room && (
          <div className="info-top">
            {!railed && <h2><button type="button" id="office-fold" className="fold-title" aria-expanded={!officeShut} title={officeShut ? "펼치기" : "접기"} onClick={toggleOffice}><Glyph name={officeShut ? "chevDown" : "chevUp"} size={18} />오피스</button></h2>}
            <button type="button" id="info-side" className="icon" aria-label={railed ? "오른쪽 칸 펼치기" : "오른쪽 칸 접기"} title={railed ? "펼치기" : "접기"} aria-expanded={!railed} onClick={(e) => { e.stopPropagation(); toggleRail(); }}><Glyph name={railed ? "panelRight" : "panelRightOpen"} size={20} /></button>
          </div>
        )}
        {/* 옆으로 접은 띠: 역할의 그림과 상태 점을 세로로, 그 아래에 카드의 수. 어디를 눌러도 펼쳐진다. */}
        {railed && room && (
          <>
            {states && <RoleStates id="info-rail" className="rail" roles={room.mode === "solo" ? SOLO : ROLES} states={states} />}
            {cards.length > 0 && <button type="button" id="rail-cards" className="rail-cards" aria-label={`확인 카드 ${cards.length}`} title="확인 카드"><Glyph name="cards" />{cards.length}</button>}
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
                {!rolesShut && <button id="to-team" className="small with-icon" disabled={!!live} onClick={() => setSheet("toteam")}><Glyph name="team" size={16} />팀으로</button>}
                <button id="roles-edit" className="small" disabled={!!live} onClick={() => setSheet("solo")}>바꾸기</button>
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
              {!sample && <button id="roles-edit" className="small" disabled={!!live} onClick={() => setSheet("roles")}>바꾸기</button>}
            </div>
            {rolesShut && states && <RoleStates id="roles-strip" className="role-strip" roles={ROLES} states={states} />}
            {!rolesShut && <RoleList roles={room.roles} detail={(role) => roleDetail(room, role, catalog)} states={states} extra={(role) => role === "lead" && meter} />}
          </section>
        )}
        {cardList}
          </>
        )}
      </aside>
        </>
      )}

      {sheet === "room" && rooms && (
        <NewRoom
          backend={backend}
          rooms={rooms}
          statuses={statuses}
          catalog={catalog}
          onClose={() => setSheet(null)}
          onCreated={(created) => {
            setRooms([created, ...rooms]);
            setCurrentId(created.id);
            setSheet(null);
          }}
        />
      )}
      {sheet === "roles" && room && (
        <RoleSheet
          room={room}
          statuses={statuses}
          catalog={catalog}
          onClose={() => setSheet(null)}
          onSave={async (team) => {
            await backend.setTeam(room.id, team);
            setRooms((list) => list!.map((r) => (r.id === room.id ? { ...r, ...team } : r)));
            setSheet(null);
          }}
        />
      )}
      {sheet === "solo" && room && (
        <SoloSheet
          room={room}
          statuses={statuses}
          catalog={catalog}
          onClose={() => setSheet(null)}
          onSave={async (team) => {
            await backend.setTeam(room.id, team);
            setRooms((list) => list!.map((r) => (r.id === room.id ? { ...r, ...team } : r)));
            setSheet(null);
          }}
        />
      )}
      {sheet === "toteam" && room && (
        // 1:1 방을 팀으로 키운다. 역할을 정해 저장해야 바뀐다. 추론 수준과 모델은 팀의 추천에서 시작한다.
        <RoleSheet
          room={{ ...room, levels: recommendLevels(), models: {} }}
          statuses={statuses}
          catalog={catalog}
          onClose={() => setSheet(null)}
          onSave={async (team) => {
            await backend.toTeam(room.id);
            await backend.setTeam(room.id, team);
            setRooms((list) => list!.map((r) => (r.id === room.id ? { ...r, ...team, mode: "team" } : r)));
            setSheet(null);
          }}
        />
      )}
      {sheet === "delete" && doomed && (
        <DeleteRoom
          room={doomed}
          onClose={() => setSheet(null)}
          onDelete={async () => {
            await backend.deleteRoom(doomed.id);
            forgetLive(doomed.id);
            const left = await backend.listRooms();
            setRooms(left);
            // 보던 방을 지웠으면 남은 방 가운데 맨 위의 것을 연다. 다른 방을 지웠으면 보던 방에 그대로 있는다.
            if (doomed.id === currentId) setCurrentId(left[0]?.id ?? null);
            setSheet(null);
          }}
        />
      )}
      {sheet === "help" && <Help onClose={() => setSheet(null)} onTour={replayTour} />}
      {sheet === "ai" && <AiSetup backend={backend} statuses={statuses} focusLogin={focusLogin} onFind={findAgain} onLoggedIn={(ai) => setAuthBad((list) => list.filter((a) => a !== ai))} onClose={() => { setFocusLogin(null); setSheet(null); }} />}
      {menu && <Menu menu={menu} onClose={closeMenu} />}
      {sheet === "settings" && <Settings mode={mode} onPick={pickTheme} onSize={applySize} onClose={() => setSheet(null)}
        codexPending={codexPending} onControlTab={onControlTab} mcpAlert={mcpAlert} mcpAis={mcpAis} onHooks={onHooks} onMcp={onMcp} onHooksRefresh={onHooksRefresh}
        onAuto={(next) => autoTimer.current?.setMode(next)} check={checkUpdate} checkDisabled={checkDisabled} backend={backend}
        updateLine={<UpdateLine {...updateLineProps} prefix="settings-" />} />}
      {update.kind === "ask" && <UpdateAsk state={update} working={working} onConfirm={() => void updater.confirm(isWorking())} onClose={updater.cancel} />}
      {guided && <Tour first={tour === "first"} onExit={(done) => {
        if (done || tour === "first") writeTour(done ? "done" : "skipped");
        setTour(null);
        document.getElementById("help")?.focus();
      }} />}
    </div>
  );

  return (
    <div className="frame" data-side-rail={sideRailed || undefined}>
      {layout}
      <footer id="statusbar" className="statusbar">
        {sideRailed ? (
          <div id="rail-ais" className="bar-start" role="group" aria-label="내 AI">
            <div className="usage-sum">
              {AIS.map((ai) => {
                const status = statuses[ai];
                const b = aiBrief(ai, status, usage[ai]);
                const open = b.kind === "off" ? () => openAiSetup() : status === "ok" ? onOpenUsage : undefined;
                return (
                  <button key={ai} type="button" className="rail-ai" id={ai === firstConnected ? "rail-usage-open" : undefined}
                    data-ai={ai} data-status={status ?? ""} data-used={b.used ?? undefined}
                    aria-label={b.label} title={b.title} aria-haspopup={b.kind === "ok" ? "dialog" : undefined}
                    aria-expanded={b.kind === "ok" ? usageOpen : undefined} disabled={b.kind === "checking" && !status} onClick={open}>
                    {b.kind === "off" ? <Glyph name="ban" size={16} className={"mark " + ai} /> : <i className={"dot " + (b.kind === "checking" ? "wait" : "mark " + ai)} />}
                    <span className="name">{AI_NAME[ai]}</span>
                    {b.used != null && <Bar ai={ai} used={b.used} />}
                    {b.pct && <span className={"pct " + level(b.used!)}>{b.pct}</span>}
                    {b.window && <span className="win">{b.window}</span>}
                  </button>
                );
              })}
            </div>
            <button type="button" id="rail-ai-manage" className="small with-icon" onClick={() => openAiSetup()}><Glyph name="plug" size={16} />관리</button>
          </div>
        ) : (
          <div id="bar-room" className="bar-start">
            {brief.work && <span className="bar-work"><i className="dot s-working" />{brief.work}</span>}
            {brief.cards && <span className="bar-cards"><i className="dot s-waiting" />{brief.cards}</span>}
            {brief.problem && <span className="bar-problem"><Glyph name="alert" size={16} className="warn" />{brief.problem}</span>}
          </div>
        )}
        <div id="bar-global" className="bar-end">
          {(running.length > 0 || done) && <Others running={running} done={done} onGo={setCurrentId} />}
        </div>
      </footer>
      {usageOpen && <UsagePop statuses={statuses} usage={usage} reading={reading.length > 0} at={usageAt} onRefresh={() => refreshUsage(okAis)} onClose={closeUsage} onLogin={openAiSetup} />}
    </div>
  );
}
