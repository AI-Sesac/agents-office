import { AppControl } from "./screens/shell/AppControl";
import { useT } from "./hooks/useT";
import { minChatWidth, cardArrived } from "./columns";
import { Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useAccounts } from "./hooks/useAccounts";
import { useChatScroll } from "./hooks/useChatScroll";
import { useFold } from "./hooks/useFold";
import { useGlobalKeys } from "./hooks/useGlobalKeys";
import { useRoomData } from "./hooks/useRoomData";
import { useRooms } from "./hooks/useRooms";
import { useSettingsAlerts } from "./hooks/useSettingsAlerts";
import { useTalk } from "./hooks/useTalk";
import { useUpdater } from "./hooks/useUpdater";
import { useWidth } from "./hooks/useWidth";
import { checkCliVersion, savedCliStartup, type CliVersion } from "./cliUpdate";
import type { Backend } from "./backend";
import { AIS, recommendLevels, type Ai, type Team } from "./roles";
import type { Message } from "./rooms";
import { msgRef, parseRefs, splitRefs } from "./ref";
import { snippet, speaker } from "./reply";
import { lookOf, seatsOf, spokeAfterUser, statesOf } from "./office/layout";
import { usable } from "./status";
import { roomBrief } from "./statusbar";
import { busyRooms } from "./talk";
import { SIZE_EVENT, THEMES, saveSize, savedMode, setMode, sizeScale, type SizeId, type ThemeMode } from "./theme";
import { writeTour } from "./tour";
import { Tour } from "./screens/tour/Tour.tsx";
import { Menu, type MenuAt, type MenuItem } from "./components/Menu";
import { UsagePop, AiSetup } from "./screens/ai/Ai";
import { NewRoom } from "./screens/newroom/NewRoom";
import { TalkMeter, DeleteRoom, type Pane } from "./screens/room/Room";
import { RoleSheet, SoloSheet } from "./screens/team/Team";
import { SettingsUpdateLine, UpdateAsk } from "./screens/update/Update";
import { type Draft, type RowHands } from "./screens/chat/Chat";
import { Help } from "./screens/help/Help";
import { Settings } from "./screens/settings/Settings";
import { ChatPane } from "./screens/shell/ChatPane";
import { InfoPane } from "./screens/shell/InfoPane";
import { SideNav } from "./screens/shell/SideNav";
import { StatusBar } from "./screens/shell/StatusBar";
import { Office } from "./screens/shell/lazy";

// server는 AI 쪽 서버의 오류, network는 서버에 닿지 못한 것이다. failed는 까닭을 모를 때다.


export default function App({ backend }: { backend: Backend }) {
  const t = useT();
  const [sheet, setSheet] = useState<"room" | "ai" | "roles" | "solo" | "toteam" | "delete" | "help" | "settings" | null>(null);
  const closeSheet = () => setSheet(null);
  const [cliVersions, setCliVersions] = useState<Partial<Record<Ai, CliVersion>>>({});
  const cliScan = useRef({ started: false, running: false, again: false });
  const scanCli = useCallback((refresh = false, ai?: Ai) => {
    const scan = cliScan.current;
    if (!refresh && scan.started) return false;
    if (scan.running) {
      if (!ai) scan.again = true;
      return false;
    }
    scan.started = true;
    scan.running = true;
    const run = (target?: Ai) => {
      setCliVersions((prev) => target ? { ...prev, [target]: undefined } : {});
      void Promise.all((target ? [target] : AIS).map(async (ai) => {
        const version = await checkCliVersion(backend, ai);
        setCliVersions((prev) => ({ ...prev, [ai]: version }));
      })).finally(() => {
        if (scan.again) {
          scan.again = false;
          run();
        } else scan.running = false;
      });
    };
    run(ai);
    return true;
  }, [backend]);
  useEffect(() => { if (savedCliStartup()) scanCli(); }, [scanCli]);
  useEffect(() => { if (sheet === "ai") scanCli(); }, [sheet, scanCli]);
  const [, redraw] = useState(0);
  const [dayTick, setDayTick] = useState(() => new Date().toDateString());
  // 대화 화면과 오피스 화면.
  const [view, setView] = useState<"chat" | "office">("chat");
  const {
    statuses, checked, setAuthBad, markGeminiVerify, markLoggedOut, catalog, reloadCatalog, catalogNow, find, findAgain, okAis,
    withAccountReadsPaused, usage, usageAt, reading, refreshAllUsage, usageOpen, setUsageOpen, closeUsage, focusLogin, setFocusLogin,
  } = useAccounts(backend, { sheet, setDayTick, redraw });
  const { rooms, setRooms, currentId, setCurrentId, current, loadRooms, loadFailed, welcome, setWelcome, tour, setTour, replayTour } = useRooms(backend, { setView, setSheet });
  // 쌓인 말을 고치려고 입력칸으로 돌려놓은 것. n이 바뀔 때마다 입력칸이 받는다.
  const [refill, setRefill] = useState<{ n: number; body: string; files: string[] }>({ n: 0, body: "", files: [] });
  const [connectionChecked, setConnectionChecked] = useState(false);
  // 방의 가운데에 보이는 것(대화, 터미널)과 지금 방의 터미널.
  const room = rooms?.find((r) => r.id === currentId) ?? null;
  const [editRoomId, setEditRoomId] = useState<string | null>(null);
  const editRoom = rooms?.find((r) => r.id === editRoomId);
  const sample = room?.kind === "sample";
  const [chosenPane, setPane] = useState<Pane>("talk");
  const pane = sample ? "talk" : chosenPane;
  // 창 위로 파일을 끌고 들어온 동안에는 대화 영역 전체가 놓는 곳이 된다.
  const [dragging, setDragging] = useState(false);
  // 방마다 입력칸에 쓰다 만 것.
  const drafts = useRef(new Map<string, Draft>());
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
  const openMenu = (e: React.MouseEvent, items: MenuItem[]) => { e.preventDefault(); setMenu({ x: e.clientX, y: e.clientY, items }); };

  const { messages, setMessages, talkUsage, setTalkUsage, reply, setReply, cards, setCards, terms, loadTermsFor, loadTerms, foreignRefs, refMsg, clearRefs, lastWaiting } = useRoomData(backend, { currentId, current });
  const { talk, forgetLive, busyOf, running, done } = useTalk(backend, {
    redraw, rooms, setRooms, currentId, setCurrentId, current, reloadCatalog, catalogNow, markGeminiVerify,
    sink: { setMessages, setCards, setTalkUsage, loadTermsFor },
  });
  const saveTeam = async (team: Team) => {
    if (!editRoom || talk.isBusy(editRoom.id)) throw new Error("room_busy");
    const convert = sheet === "toteam";
    if (convert) await backend.toTeam(editRoom.id, team);
    else await backend.setTeam(editRoom.id, team);
    setRooms((list) => list!.map((r) => r.id === editRoom.id ? { ...r, ...team, mode: convert ? "team" : r.mode } : r));
    closeSheet();
  };
  const askDelete = (id: string) => {
    if (talk.isBusy(id)) return;
    setDoomedId(id);
    setSheet("delete");
  };

  const openAiSetup = (ai: Ai | null = null) => {
    closeUsage();
    setFocusLogin(ai);
    setSheet("ai");
  };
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

  useEffect(() => backend.onDrag((e) => setDragging(e.type === "enter")), [backend]);

  const { live, work, problem, who, code } = talk.state(currentId ?? "");
  // 팀장이 답하는 중이거나 작업이 도는 중. 멈추기와 일하는 중 표시는 둘을 함께 본다.
  const busy = live ?? work;
  const applySize = useCallback((next: SizeId) => {
    saveSize(next);
    window.dispatchEvent(new CustomEvent(SIZE_EVENT, { detail: next }));
    void backend.setWindowZoom(sizeScale(next)).catch(() => {});
  }, [backend]);
  const { picked } = useGlobalKeys({ backend, sheet, setSheet, applySize, talk, current });
  const meter = room && !sample && (
    <TalkMeter usage={talkUsage.find((u) => u.role === "lead" && u.ai === room.roles.lead) ?? null} busy={!!live} onRenew={() => talk.renew(room)} />
  );
  const isWorking = () => busyRooms(rooms, talk.state).length > 0;
  const working = isWorking();
  const { updater, update, checkUpdate, checkDisabled, setAutoMode } = useUpdater(backend);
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
  const { codexPending, mcpAis, onControlTab, onHooks, onMcp, onHooksRefresh, hooksAlert, mcpAlert, settingsAlert } = useSettingsAlerts(backend, okAis);

  const updateLineProps = { state: update, working, updater, backend, isWorking };
  const wasWorking = useRef(false);
  useEffect(() => {
    if (wasWorking.current && !working) refreshAllUsage();
    wasWorking.current = working;
  }, [working, refreshAllUsage]);
  // 로그인 실패로 끝났으면 그 AI를 로그인 필요로 둔다.
  useEffect(() => { if (problem === "auth" && who) setAuthBad((list) => (list.includes(who) ? list : [...list, who])); }, [problem, who]);
  const byId = useMemo(() => new Map(messages.map((m) => [m.id, m])), [messages]);
  // 지금 방의 역할마다의 상태: 진행 중, 완료, 대기, 슬립, 꺼짐.
  const states = room ? statesOf(room, usable(statuses), [work, live], sample ? [] : spokeAfterUser(messages)) : null;
  const scroll = useChatScroll({ currentId, setCurrentId, view, pane, messages, live, work, problem });
  const { users, goTo, goMsg } = scroll;
  /** 내 말의 글. 가리킨 말과 방은 누를 수 있게 그린다. 찾지 못한 것은 적힌 그대로 둔다. */
  const withRefs = (text: string) =>
    splitRefs(text).map((part, i) => {
      if (typeof part === "string") return part;
      if (part.kind === "room") {
        const r = rooms?.find((x) => x.id.startsWith(part.key));
        return r ? <button key={i} type="button" className="ref" data-ref={part.token} onClick={() => setCurrentId(r.id)}>{t.room.ref(r.topic)}</button> : part.token;
      }
      const m = refMsg(part.key);
      return m && rooms?.some((r) => r.id === m.roomId) ? <button key={i} type="button" className="ref" data-ref={part.token} onClick={() => goMsg(m)}>{speaker(m)}: {snippet(m, 30)}</button> : part.token;
    });
  // 복사: 그 말 안에서 끌어 고른 글이 있으면 그것만, 없으면 말 전체.
  const deleteItem = (id: string): MenuItem => ({ label: t.common.delete, icon: "trash", disabled: () => talk.isBusy(id), run: () => askDelete(id) });
  const msgMenu = (m: Message, e: React.MouseEvent) => {
    if (sample) {
      openMenu(e, [deleteItem(m.roomId)]);
      return;
    }
    const p = picked.current;
    const part = p && (e.currentTarget as HTMLElement).contains(p.node) ? p.text : "";
    openMenu(e, [
      { label: t.common.reply, icon: "reply", run: () => setReply(m) },
      { label: t.common.copy, icon: "copy", run: () => void backend.copyText(part || m.body) },
      { label: t.chat.copyMessageId, icon: "copy", run: () => void backend.copyText(msgRef(m.id)) },
    ]);
  };
  const rowActionsNow: RowHands = { menu: msgMenu, reply: setReply, copy: (m) => backend.copyText(m.body), go: goTo, refs: withRefs };
  const rowActions = useRef(rowActionsNow);
  rowActions.current = rowActionsNow;
  const refsTick = useMemo(() => ({}), [rooms, foreignRefs, messages]);
  const refsRows = useMemo(() => new Set(users.filter((m) => parseRefs(m.body).length)), [users]);
  const mapGo = useCallback((id: string) => rowActions.current.go(id), []);

  async function saveTopic(topic: string) {
    await backend.setTopic(room!.id, topic);
    setRooms((list) => list!.map((r) => (r.id === room!.id ? { ...r, topic } : r)));
  }

  // 띠로 접어 둔 동안 이 방에 새 확인 카드가 오면 펼친다. 카드는 사용자가 답해야 일이 이어진다. 방을 바꿔 생긴 차이는 새 카드로 치지 않는다.
  const waitingCards = cards.filter((c) => c.status === "pending").length;
  const brief = roomBrief({ room: room ? { solo: room.mode === "solo", sample } : null, busy, problem, waiting: waitingCards });
  const [reveal, setReveal] = useState(0);
  useEffect(() => {
    const prevWaiting = lastWaiting.current;
    const now = { room: currentId, n: waitingCards };
    lastWaiting.current = now;
    if (cardArrived(prevWaiting, now)) {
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
  const firstConnected = AIS.find((ai) => statuses[ai] === "ok");
  const onOpenUsage = () => {
    if (!usageOpen) refreshAllUsage();
    setUsageOpen(!usageOpen);
  };

  const layout = (
    <div className="app" inert={sheet === "ai"} data-side-rail={sideRailed || undefined} data-rail={infoRailed || undefined}>
      <SideNav
        sideRailed={sideRailed} setSideRailed={setSideRailed} toggleSide={toggleSide} settingsAlert={settingsAlert}
        sheet={sheet} setSheet={setSheet} hooksAlert={hooksAlert} mcpAlert={mcpAlert} checkDisabled={checkDisabled}
        checkUpdate={checkUpdate} updateLineProps={updateLineProps} rooms={rooms} currentId={currentId}
        setCurrentId={setCurrentId} openMenu={openMenu} deleteItem={deleteItem} backend={backend} busyOf={busyOf}
        aisFolded={aisFolded} toggleAis={toggleAis} openAiSetup={openAiSetup} statuses={statuses} usage={usage}
        usageOpen={usageOpen} onOpenUsage={onOpenUsage}
      />

      {view === "office" ? (
        <Suspense fallback={<div className="office" />}>
          <Office roomId={room?.id ?? null} seats={room && states ? seatsOf(room, states) : []} look={lookOf(room?.id ?? "")} solo={room?.mode === "solo"} onBack={() => setView("chat")} />
        </Suspense>
      ) : (
        <>
          <ChatPane
            pane={pane} headWidth={headWidth} loadFailed={loadFailed} loadRooms={loadRooms} rooms={rooms} setSheet={setSheet}
            replayTour={replayTour} room={room} live={live} terms={terms} setPane={setPane} saveTopic={saveTopic}
            backend={backend} askDelete={askDelete} scroll={scroll} messages={messages} byId={byId} sample={sample}
            hands={rowActions} refsRows={refsRows} refsTick={refsTick} dayTick={dayTick} busy={busy} work={work} problem={problem}
            who={who} code={code} onVerify={() => openAiSetup("gemini")} talk={talk} mapGo={mapGo} dragging={dragging} setReply={setReply} setPull={setRefill}
            drafts={drafts} pull={refill} reply={reply} loadTerms={loadTerms}
          />

          <InfoPane
            infoRailed={infoRailed} railed={railed} room={room} toggleRail={toggleRail} officeShut={officeShut}
            toggleOffice={toggleOffice} states={states} cards={cards} setView={setView} rolesShut={rolesShut}
            toggleRoles={toggleRoles} setSheet={(kind) => { setEditRoomId(currentId); setSheet(kind); }} catalog={catalog} meter={meter} sample={sample}
            backend={backend} talk={talk}
          />
        </>
      )}

      {sheet === "room" && rooms && (
        <NewRoom
          backend={backend}
          rooms={rooms}
          statuses={statuses}
          catalog={catalog}
          onClose={closeSheet}
          onCreated={(created) => {
            setRooms([created, ...rooms]);
            setCurrentId(created.id);
            closeSheet();
          }}
        />
      )}
      {sheet === "roles" && editRoom && (
        <RoleSheet
          room={editRoom}
          statuses={statuses}
          catalog={catalog}
          onClose={closeSheet}
          onSave={saveTeam}
        />
      )}
      {sheet === "solo" && editRoom && (
        <SoloSheet
          room={editRoom}
          statuses={statuses}
          catalog={catalog}
          onClose={closeSheet}
          onSave={saveTeam}
        />
      )}
      {sheet === "toteam" && editRoom && (
        // 1:1 방을 팀으로 키운다. 역할을 정해 저장해야 바뀐다. 추론 수준과 모델은 팀의 추천에서 시작한다.
        <RoleSheet
          room={{ ...editRoom, levels: recommendLevels(), models: {} }}
          statuses={statuses}
          catalog={catalog}
          onClose={closeSheet}
          onSave={saveTeam}
        />
      )}
      {sheet === "delete" && doomed && (
        <DeleteRoom
          room={doomed}
          working={talk.isBusy(doomed.id)}
          onClose={closeSheet}
          onDelete={async () => {
            await talk.deleteRoom(doomed.id);
            forgetLive(doomed.id);
            clearRefs();
            const left = await backend.listRooms();
            setRooms(left);
            // 보던 방을 지웠으면 남은 방 가운데 맨 위의 것을 연다. 다른 방을 지웠으면 보던 방에 그대로 있는다.
            if (doomed.id === currentId) setCurrentId(left[0]?.id ?? null);
            closeSheet();
          }}
        />
      )}
      {sheet === "help" && <Help onClose={closeSheet} onTour={replayTour} />}
      {menu && <Menu menu={menu} onClose={closeMenu} />}
      {sheet === "settings" && <Settings mode={mode} onPick={pickTheme} onSize={applySize} onClose={closeSheet}
        codexPending={codexPending} onControlTab={onControlTab} mcpAlert={mcpAlert} mcpAis={mcpAis} onHooks={onHooks} onMcp={onMcp} onHooksRefresh={onHooksRefresh}
        onAuto={setAutoMode} check={checkUpdate} checkDisabled={checkDisabled} backend={backend}
        updateLine={<SettingsUpdateLine {...updateLineProps} />} />}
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
      <div className="ocu-tasks">
        {busyRooms(rooms, talk.state).map(r => {
          const lanes = talk.state(r.id);
          return [lanes.live, lanes.work].map(l => l?.ocu && <AppControl key={l.ocu.id + ":" + l.ocu.visual} live={l} topic={r.topic} stop={() => void talk.stopApp(r.id, l.role)} />);
        })}
      </div>
      <StatusBar
        inert={sheet === "ai"} cliVersions={cliVersions}
        sideRailed={sideRailed} statuses={statuses} usage={usage} openAiSetup={openAiSetup} onOpenUsage={onOpenUsage}
        firstConnected={firstConnected} usageOpen={usageOpen} brief={brief} running={running} done={done}
        setCurrentId={setCurrentId}
      />
      {sheet === "ai" && <AiSetup backend={backend} versions={cliVersions} setVersions={setCliVersions} scanCli={scanCli} statuses={statuses} checked={checked} focusLogin={focusLogin} onFind={findAgain}
        isBusy={(ai) => !!rooms?.some((r) => busyOf(r.id, ai))}
        isUpdateBusy={(ai) => !!rooms?.some((r) => Object.values(r.roles).includes(ai) && talk.isBusy(r.id))}
        withAccountReadsPaused={withAccountReadsPaused} onLoggedOut={markLoggedOut} onLoggedIn={(ai) => setAuthBad((list) => list.filter((a) => a !== ai))} onClose={() => { setFocusLogin(null); closeSheet(); }} />}
      {usageOpen && sheet !== "ai" && <UsagePop statuses={statuses} usage={usage} reading={reading.length > 0} at={usageAt} onRefresh={refreshAllUsage} onClose={closeUsage} onLogin={openAiSetup} />}
    </div>
  );
}
