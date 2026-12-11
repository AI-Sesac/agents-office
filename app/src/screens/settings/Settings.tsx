import type { McpAi, McpServer } from "../../backend";
import { Fragment, useCallback, useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from "react";
import Markdown from "react-markdown";
import privacy from "../../privacy.md?raw";
import type { Backend } from "../../backend";
import type { BrowserStatus } from "../../browser";
import { Glyph, type GlyphName } from "../../icons";
import { hasHangul, showPath } from "../../rooms";
import { MOD_KEY } from "../../platform";
import { savedNotify, saveNotify, TEST_NOTICE } from "../../notify";
import { saveAuto, savedAuto, type AutoCheck } from "../../update";
import { SIZE_EVENT, SIZE_STEPS, SYSTEM_NAME, THEMES, THEME_IDS, savedSize, sizeScale, stepSize, type SizeId, type ThemeMode } from "../../theme";
import { alertLabel, allowLabel, groupAllows, HOOK_AIS, hookDetail, hookLabel, type HookAi, type HooksPending, MCP_AIS, mcpAlert, mcpFix, mcpProblem, mcpSourceLabel, parseRoomMode, ROOM_MODE_KEY, SETTINGS_TABS } from "../../settings";
import { RefreshButton } from "../../components/RefreshButton";
import { Switch } from "../../components/Switch";
import { Veil } from "../../components/Veil";
import { CloseButton } from "../../components/CloseButton";

const SETTINGS_THEME_MODES: ThemeMode[] = ["system", ...THEME_IDS];
const SETTINGS_THEME_ICONS: Partial<Record<ThemeMode, GlyphName>> = { system: "monitor", light: "sun", dark: "moon" };

function RoomSettings({ backend }: { backend: Backend }) {
  const [folder, setFolder] = useState<{ path: string; defaultPath: string } | null>(null);
  const [roomMode, setRoomMode] = useState(() => parseRoomMode(localStorage.getItem(ROOM_MODE_KEY)));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    Promise.all([backend.baseFolder(), backend.baseFolderDefault()]).then(([path, defaultPath]) => {
      setFolder({ path, defaultPath });
    }).catch(() => setError("폴더를 확인하지 못했습니다."));
  }, [backend]);

  async function changeFolder(reset: boolean) {
    if (!folder || busy) return;
    setBusy(true);
    try {
      const path = reset ? null : await backend.pickFolder();
      if (!reset && path === null) return;
      if (path && hasHangul(path)) {
        setError("폴더 경로에는 한글을 쓸 수 없습니다.");
        return;
      }
      setFolder({ ...folder, path: await backend.setBaseFolder(path) });
      setError("");
    } catch {
      setError("폴더를 바꾸지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  function pickMode(next: typeof roomMode) {
    if (next === "team") localStorage.removeItem(ROOM_MODE_KEY);
    else localStorage.setItem(ROOM_MODE_KEY, next);
    setRoomMode(next);
  }

  return (
    <>
      <section>
        <h3 id="settings-base-label">기본 폴더</h3>
        <p className="settings-desc">새 방을 만들 때 기본으로 쓰는 폴더입니다. 이미 만든 방은 옮기지 않습니다.</p>
        <div className="row settings-row">
          <output id="settings-base" className="box path" aria-labelledby="settings-base-label">{folder && (showPath(folder.path) || folder.path)}</output>
          <button type="button" id="settings-base-pick" disabled={!folder || busy} onClick={() => void changeFolder(false)}>바꾸기</button>
          <button type="button" id="settings-base-reset" disabled={!folder || busy || folder.path === folder.defaultPath} onClick={() => void changeFolder(true)}>기본값</button>
        </div>
        {(error || hasHangul(folder?.path ?? "")) && <p id="settings-base-error" className="fail" role="alert">{error || "폴더 경로에는 한글을 쓸 수 없습니다."}</p>}
      </section>
      <section>
        <h3 id="settings-mode-label">기본 방식</h3>
        <p className="settings-desc">새 방 화면을 열 때 먼저 선택되는 방식입니다.</p>
        <div className="views" role="group" aria-labelledby="settings-mode-label">
          <button type="button" id="settings-mode-team" aria-pressed={roomMode === "team"} onClick={() => pickMode("team")}>팀</button>
          <button type="button" id="settings-mode-solo" aria-pressed={roomMode === "solo"} onClick={() => pickMode("solo")}>1:1</button>
        </div>
      </section>
    </>
  );
}

function AllowSettings({ backend }: { backend: Backend }) {
  const [groups, setGroups] = useState<ReturnType<typeof groupAllows> | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    backend.listAllAllows().then((rows) => setGroups(groupAllows(rows))).catch(() => setError("계속 허용 목록을 불러오지 못했습니다."));
  }, [backend]);

  async function revoke(roomId?: string, program?: string) {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      if (roomId !== undefined && program !== undefined) await backend.removeAllow(roomId, program);
      else await backend.clearAllows();
      setGroups(groupAllows(await backend.listAllAllows()));
    } catch {
      setError("계속 허용 목록을 갱신하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section>
      <div className="row settings-allow-head">
        <div>
          <h3 id="allow-title">계속 허용</h3>
          <p className="settings-desc">확인 카드에서 계속 허용한 명령과 사이트입니다. 해제하면 다음부터 다시 묻습니다.</p>
        </div>
        <button type="button" id="allow-clear" disabled={busy || !groups?.length} onClick={() => void revoke()}>모두 해제</button>
      </div>
      {error && <p className="fail" role="alert">{error}</p>}
      <ul id="allow-list" aria-labelledby="allow-title">
        {groups?.map(({ roomId, topic, programs }) => (
          <li key={roomId} data-allow-room={roomId}>
            <h4>{topic}</h4>
            <ul>
              {programs.map((program) => (
                <li key={program} data-allow={program} className="row settings-allow-row">
                  <span>{allowLabel(program)}</span>
                  <button type="button" data-allow-remove={program} aria-label={`${topic}: ${allowLabel(program)} 해제`} disabled={busy} onClick={() => void revoke(roomId, program)}>해제</button>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>
      {groups?.length === 0 && <p id="allow-empty">없음</p>}
    </section>
  );
}

function HookSwitch({ backend, ai, id, on, setOn, pending, note }: {
  backend: Backend; ai: HookAi; id: string; on: boolean | null; setOn: (on: boolean) => void; pending?: HooksPending | null; note?: ReactNode;
}) {
  const name = HOOK_AIS[ai];
  const detail = hookDetail(ai, on ? pending : null);
  const label = hookLabel(ai, on ? pending : null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    backend.hooksGet(ai).then(setOn).catch(() => setError("훅 설정을 불러오지 못했습니다."));
  }, [backend, ai, setOn]);

  async function toggle() {
    setBusy(true);
    setError("");
    try {
      await backend.hooksSet(ai, !on);
      setOn(!on);
    } catch {
      setError("훅 설정을 저장하지 못했습니다.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="settings-item" data-alert={detail ? true : undefined}>
      <div className="settings-item-text">
        <div className="settings-item-label" title={label}>
          <span className="settings-item-name">{name}</span>
          {detail && <span className="settings-item-state">({detail})</span>}
        </div>
        {note}
        {error && <p className="fail settings-fail" role="alert">{error}</p>}
      </div>
      <Switch id={id} label={label} on={on === true} disabled={on === null || busy} onToggle={() => void toggle()} />
    </div>
  );
}

function McpSwitch({ ai, server, locked, ready, backend, saved, refresh }: {
  ai: McpAi; server: McpServer; locked: boolean; ready: boolean; backend: Backend; saved: (on: boolean) => void; refresh: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const [loggingIn, setLoggingIn] = useState(false);
  const [loginFailed, setLoginFailed] = useState(false);
  const loginRun = useRef<string | null>(null);
  const alert = ready && !locked && mcpProblem(server);
  const fix = alert ? mcpFix(ai, server) : null;
  const detail = mcpSourceLabel(server);
  const label = detail ? server.name + " (" + detail + ")" : server.name;

  useEffect(() => () => {
    if (loginRun.current) void backend.cancel(loginRun.current).catch(() => {});
    loginRun.current = null;
  }, [backend]);

  async function login() {
    const active = loginRun.current;
    if (active) {
      await backend.cancel(active).catch(() => {});
      return;
    }
    const runId = `mcp-login-${crypto.randomUUID()}`;
    loginRun.current = runId;
    setLoggingIn(true);
    setLoginFailed(false);
    try {
      await backend.runCli({ runId, cmd: "codex", args: ["mcp", "login", server.name], prompt: "" }, () => {});
    } catch (error) {
      if (loginRun.current === runId && String(error) !== "cancelled") setLoginFailed(true);
    } finally {
      if (loginRun.current === runId) {
        loginRun.current = null;
        setLoggingIn(false);
        refresh();
      }
    }
  }

  async function toggle() {
    setBusy(true);
    setFailed(false);
    try {
      await backend.mcpSet(ai, server.name, !server.on);
      saved(!server.on);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="settings-item" data-alert={alert ? true : undefined}>
      <div className="settings-item-text">
        <div className="settings-item-label" title={label}>
          <span className="settings-item-name">{server.name}</span>
          {detail && <span className="settings-item-state">({detail})</span>}
        </div>
        {fix?.kind === "note" && <p className="settings-desc">{fix.text}</p>}
        {fix && loginFailed && <p className="fail settings-fail" role="alert">로그인을 완료하지 못했습니다.</p>}
        {failed && <p className="fail settings-fail" role="alert">MCP 설정을 저장하지 못했습니다.</p>}
      </div>
      {fix?.kind === "open" && <button type="button" className="small" data-mcp-open={server.name} disabled={busy}
        onClick={() => void backend.openLoginUrl(fix.url).catch(() => {})}>열기</button>}
      {fix?.kind === "login" && <button type="button" className="small" data-mcp-login={server.name} disabled={busy}
        onClick={() => void login()}>{loggingIn ? "취소" : "로그인"}</button>}
      <Switch label={label} on={server.on} disabled={busy || locked || loggingIn} onToggle={() => void toggle()}
        data-mcp-ai={ai} data-mcp-name={server.name} />
    </div>
  );
}

function McpGroup({ ai, id, hooks, ready, backend, onMcp }: { ai: McpAi; id: string; hooks: boolean | null; ready: boolean; backend: Backend; onMcp: (ai: McpAi, alert: boolean) => void }) {
  const [servers, setServers] = useState<McpServer[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [switches, setSwitches] = useState<Map<string, boolean>>(new Map());
  const run = useRef(0);
  const load = useCallback((opts?: { probe?: boolean; fresh?: boolean }) => {
    const mine = ++run.current;
    setLoading(true);
    setFailed(false);
    backend.mcpList(ai, opts).then(
      (list) => {
        if (mine !== run.current) return;
        setServers(list);
        setLoading(false);
      },
      () => {
        if (mine !== run.current) return;
        setFailed(true);
        setLoading(false);
      },
    );
  }, [backend, ai]);

  useEffect(() => { load(); return () => { run.current++; }; }, [load]);
  const loaded = servers !== null;
  useEffect(() => {
    if (loaded && ai === "claude" && hooks === true) load({ probe: true });
  }, [loaded, ai, hooks, load]);

  useEffect(() => {
    if (!ready || hooks === null || (hooks && servers === null && !failed)) return;
    onMcp(ai, mcpAlert({ hooks, failed,
      servers: servers?.map((server) => ({ ...server, on: switches.get(server.name) ?? server.on })) ?? null }));
  }, [ai, hooks, ready, servers, switches, failed, onMcp]);

  const name = MCP_AIS[ai];
  const refresh = () => load(ai === "claude" ? { probe: true, fresh: true } : { fresh: true });
  return (
    <div id={id} className="settings-items" role="group" aria-label={name}>
      <div className="settings-item settings-mcp-head">
        <h4 className="settings-item-text">{name}{hooks === false ? " (사용자 훅 끔)" : ""}</h4>
        <RefreshButton data-mcp-refresh={ai} label={`${name} MCP 서버 새로 고침`} busy={loading} disabled={hooks !== true}
          onClick={refresh} />
      </div>
      {loading && !servers && <span className="settings-empty" role="status">확인 중</span>}
      {servers?.length === 0 && <span className="settings-empty">없음</span>}
      {servers?.map((server) => (
        <McpSwitch key={server.name} ai={ai} backend={backend} locked={hooks !== true} ready={ready} refresh={refresh}
          server={{ ...server, on: switches.get(server.name) ?? server.on }}
          saved={(on) => setSwitches((current) => new Map(current).set(server.name, on))} />
      ))}
      {failed && <p className="fail settings-fail" role="alert">MCP 서버 목록을 불러오지 못했습니다.</p>}
    </div>
  );
}

function ControlSettings({ backend, codexPending, onHooks, onMcp, mcpAis, onHooksRefresh }: {
  backend: Backend; codexPending: HooksPending | null; onHooks: (ai: HookAi, on: boolean) => void; onMcp: (ai: McpAi, alert: boolean) => void; mcpAis: McpAi[]; onHooksRefresh: () => Promise<void>;
}) {
  const [hooksChecking, setHooksChecking] = useState(false);
  async function refreshHooks() {
    setHooksChecking(true);
    try { await onHooksRefresh(); } finally { setHooksChecking(false); }
  }

  const [claudeHooks, setClaudeHooks] = useState<boolean | null>(null);
  const [codexHooks, setCodexHooks] = useState<boolean | null>(null);
  const [status, setStatus] = useState<BrowserStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [line, setLine] = useState({ text: "", failed: false });
  const confirmClear = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    backend.browserStatus().then(setStatus).catch(() => setLine({ text: "브라우저 설정을 불러오지 못했습니다.", failed: true }));
  }, [backend]);

  const beforeClaude = useRef<boolean | null>(null);
  useEffect(() => {
    if (beforeClaude.current !== null && claudeHooks !== null && beforeClaude.current !== claudeHooks) onHooks("claude", claudeHooks);
    beforeClaude.current = claudeHooks;
  }, [claudeHooks, onHooks]);
  const beforeCodex = useRef<boolean | null>(null);
  useEffect(() => {
    if (beforeCodex.current !== null && codexHooks !== null && beforeCodex.current !== codexHooks) onHooks("codex", codexHooks);
    beforeCodex.current = codexHooks;
  }, [codexHooks, onHooks]);

  async function change(action: () => Promise<void>, failure: string, success = "") {
    setBusy(true);
    setLine({ text: "", failed: false });
    try {
      await action();
      setLine({ text: success, failed: false });
    } catch {
      setLine({ text: failure, failed: true });
    } finally {
      setBusy(false);
    }
  }
  const pick = (on?: boolean, app?: string) => change(async () => {
    setStatus(await backend.browserSet(on, app));
  }, "브라우저 설정을 저장하지 못했습니다.");
  const clear = () => {
    confirmClear.current?.close();
    void change(() => backend.browserClear(), "로그인 정보를 삭제하지 못했습니다.", "로그인 정보를 삭제했습니다.");
  };

  return (
    <>
      <BrowserSettings status={status} busy={busy} pick={pick} change={change} backend={backend} confirmClear={confirmClear} clear={clear} line={line} />
      <section aria-labelledby="settings-hooks-title">
        <div className="settings-item settings-hooks-head">
          <h3 id="settings-hooks-title" className="settings-item-text">사용자 훅</h3>
          <RefreshButton id="settings-hooks-refresh" label="사용자 훅 새로 고침" busy={hooksChecking}
            disabled={codexHooks !== true} onClick={() => void refreshHooks()} />
        </div>
        <div className="settings-items">
          <HookSwitch backend={backend} ai="claude" id="settings-hooks-claude" on={claudeHooks} setOn={setClaudeHooks} />
          <HookSwitch backend={backend} ai="codex" id="settings-hooks-codex" on={codexHooks} setOn={setCodexHooks} pending={codexPending}
            note={codexHooks && codexPending && codexPending.pending > 0
              ? <p id="settings-hooks-codex-note" className="settings-desc">코덱스를 열어 승인해야 실행됩니다.</p>
              : null} />
        </div>
      </section>
      <section aria-labelledby="settings-mcp-title">
        <h3 id="settings-mcp-title">MCP 서버</h3>
        <p className="settings-desc">AI에 설치된 MCP 서버입니다. 끈 서버는 실행하지 않습니다.</p>
        <McpGroup id="settings-mcp-claude" ai="claude" hooks={claudeHooks} backend={backend} ready={mcpAis.includes("claude")} onMcp={onMcp} />
        <McpGroup id="settings-mcp-codex" ai="codex" hooks={codexHooks} backend={backend} ready={mcpAis.includes("codex")} onMcp={onMcp} />
      </section>
    </>
  );
}

const AUTO_CHECK_LABELS: Record<AutoCheck, string> = {
  always: "실행할 때와 6시간마다", start: "실행할 때만", off: "안 함",
};

export function Settings({ mode, onPick, onSize, onClose, onAuto, check, checkDisabled, updateLine, backend, codexPending, onControlTab, mcpAlert: mcpWarning, onHooks, onMcp, mcpAis, onHooksRefresh }: {
  mcpAlert: boolean; codexPending: HooksPending | null; onControlTab: (open: boolean) => void; onHooks: (ai: HookAi, on: boolean) => void; onMcp: (ai: McpAi, alert: boolean) => void; mcpAis: McpAi[]; onHooksRefresh: () => Promise<void>;
  onAuto: (auto: AutoCheck) => void; check: () => void; checkDisabled: boolean; updateLine: ReactNode; backend: Backend;
  mode: ThemeMode; onPick: (mode: ThemeMode) => void; onSize: (size: SizeId) => void; onClose: () => void;
}) {
  const [tab, setTab] = useState<keyof typeof SETTINGS_TABS>("theme");
  const hooksAlert = (codexPending?.pending ?? 0) > 0;
  const alert = hooksAlert || mcpWarning;
  useEffect(() => {
    onControlTab(tab === "control");
    return () => onControlTab(false);
  }, [tab, onControlTab]);
  const [size, setSize] = useState(savedSize);
  const [sizeAtOpen, setSizeAtOpen] = useState(size);
  const [auto, setAuto] = useState(savedAuto);
  const [notify, setNotify] = useState(savedNotify);
  const [notifyLine, setNotifyLine] = useState<"idle" | "waiting" | "sending" | "sent" | "failed">("idle");
  const notifyTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifyLifetime = useRef<AbortController | null>(null);
  useEffect(() => {
    const lifetime = new AbortController();
    notifyLifetime.current = lifetime;
    return () => {
      lifetime.abort();
      if (notifyTimer.current !== null) clearTimeout(notifyTimer.current);
      notifyTimer.current = null;
    };
  }, []);

  function pickNotify(enabled: boolean) {
    saveNotify(enabled);
    setNotify(enabled);
  }

  function testNotify() {
    const signal = notifyLifetime.current?.signal;
    if (!signal || notifyTimer.current !== null || notifyLine === "sending") return;
    setNotifyLine("waiting");
    notifyTimer.current = setTimeout(async () => {
      notifyTimer.current = null;
      setNotifyLine("sending");
      const sent = await backend.notify(TEST_NOTICE.title, TEST_NOTICE.body).then(() => true, () => false);
      if (!signal.aborted) setNotifyLine(sent ? "sent" : "failed");
    }, 5000);
  }

  useEffect(() => {
    const sync = (event: Event) => setSize((event as CustomEvent<SizeId>).detail);
    window.addEventListener(SIZE_EVENT, sync);
    return () => window.removeEventListener(SIZE_EVENT, sync);
  }, []);
  return (
    <Veil onClose={onClose}>
      <div id="settings-sheet" data-tab={tab} style={tab === "size" ? { "--settings-scale": sizeScale(size), "--settings-scale0": sizeScale(sizeAtOpen) } as CSSProperties : undefined} className="sheet settings" role="dialog" aria-modal="true" aria-labelledby="settings-title">
        <div className="sheet-head">
          <h2 id="settings-title">설정</h2>
          <CloseButton id="settings-close" onClose={onClose} />
        </div>
        <div className="settings-content">
          <SettingsTabs tab={tab} alert={alert} size={size} setSizeAtOpen={setSizeAtOpen} setTab={setTab} hooksAlert={hooksAlert} mcpWarning={mcpWarning} />
          <div id="settings-body" key={tab} role="region" aria-labelledby={`settings-tab-${tab}`} tabIndex={tab === "privacy" || tab === "control" ? 0 : undefined}>
            {tab === "theme" && <ThemeSettings mode={mode} onPick={onPick} />}
            {tab === "size" && <SizeSettings size={size} onSize={onSize} />}
            {tab === "update" && <UpdateSettings checkDisabled={checkDisabled} check={check} updateLine={updateLine} auto={auto} setAuto={setAuto} onAuto={onAuto} />}
            {tab === "newroom" && <RoomSettings backend={backend} />}
            {tab === "allow" && <AllowSettings backend={backend} />}
            {tab === "control" && <ControlSettings backend={backend} codexPending={codexPending} onHooks={onHooks} onMcp={onMcp} mcpAis={mcpAis} onHooksRefresh={onHooksRefresh} />}
            {tab === "privacy" && <PrivacySettings />}
            {tab === "notify" && <NotifySettings notify={notify} pickNotify={pickNotify} notifyLine={notifyLine} testNotify={testNotify} backend={backend} />}
          </div>
        </div>
      </div>
    </Veil>
  );
}

function BrowserSettings({ status, busy, pick, change, backend, confirmClear, clear, line }: {
  status: BrowserStatus | null; busy: boolean; pick: (on?: boolean, app?: string) => Promise<void>;
  change: (action: () => Promise<void>, failure: string, success?: string) => Promise<void>;
  backend: Backend; confirmClear: RefObject<HTMLDialogElement | null>; clear: () => void; line: { text: string; failed: boolean };
}) {
  return (
    <section aria-labelledby="settings-browser-title">
      <div className="settings-items">
        <div className="settings-item">
          <div className="settings-item-text">
            <h3 id="settings-browser-title">브라우저</h3>
            <p className="settings-desc">AI가 웹 화면을 직접 열어 확인합니다.</p>
          </div>
          <Switch id="settings-browser-switch" labelledBy="settings-browser-title" on={status?.on === true}
            disabled={!status || busy} onToggle={() => { if (status) void pick(!status.on); }} />
        </div>
        {status && (
          <div className="settings-item">
            {status.apps.length === 0 ? <>
              <span className="settings-item-text" id="settings-browser-none">Chrome 또는 Edge가 필요합니다.</span>
              <button className="small" type="button" id="settings-browser-get" disabled={busy} onClick={() => void change(() => backend.browserDownloadOpen(), "Chrome 다운로드 페이지를 열지 못했습니다.")}>Chrome 받기</button>
            </> : <>
              <div className="settings-item-text">
                {status.apps.length > 1 ? (
                  <select aria-label="브라우저 선택" id="settings-browser-app" value={status.app ?? ""} disabled={busy} onChange={(e) => void pick(undefined, e.target.value)}>
                    {status.apps.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
                  </select>
                ) : <span className="settings-item-name">{status.apps[0].name}</span>}
              </div>
              <button className="small" type="button" id="settings-browser-open" disabled={!status.on || busy} onClick={() => void change(() => backend.browserOpen(), "브라우저를 열지 못했습니다.", "열었습니다.")}>창 열기</button>
            </>}
          </div>
        )}
        <div className="settings-item">
          <div className="settings-item-text">
            <span className="settings-item-name" id="settings-browser-login">로그인 정보</span>
            <p className="settings-desc">AI용 창의 로그인 정보는 따로 저장됩니다.</p>
          </div>
          <button className="small" type="button" id="settings-browser-clear" disabled={busy} onClick={() => confirmClear.current?.showModal()}>삭제</button>
        </div>
      </div>
      <dialog ref={confirmClear} id="settings-browser-confirm" className="sheet narrow" role="alertdialog" aria-labelledby="settings-browser-confirm-title" aria-describedby="settings-browser-confirm-effect" onKeyDown={(e) => e.stopPropagation()}>
        <h2 id="settings-browser-confirm-title">로그인 정보 삭제</h2>
        <p id="settings-browser-confirm-effect">삭제하면 다시 로그인해야 합니다.</p>
        <div className="actions">
          <button type="button" onClick={() => confirmClear.current?.close()}>취소</button>
          <button type="button" className="primary" onClick={clear}>삭제</button>
        </div>
      </dialog>
      <p id="settings-browser-line" className={line.failed ? "fail" : undefined} role={line.failed ? "alert" : "status"}>{line.text}</p>
    </section>
  );
}

function SettingsTabs({ tab, alert, size, setSizeAtOpen, setTab, hooksAlert, mcpWarning }: {
  tab: keyof typeof SETTINGS_TABS; alert: boolean; size: SizeId; setSizeAtOpen: (size: SizeId) => void;
  setTab: (tab: keyof typeof SETTINGS_TABS) => void; hooksAlert: boolean; mcpWarning: boolean;
}) {
  return (
    <div className="settings-tabs" role="group" aria-labelledby="settings-title">
      {(Object.keys(SETTINGS_TABS) as (keyof typeof SETTINGS_TABS)[]).map((id) => (
        <button type="button" key={id} data-tab={id} id={`settings-tab-${id}`} aria-pressed={tab === id}
          data-alert={id === "control" && alert ? true : undefined} onClick={() => {
          if (id === "size" && tab !== id) setSizeAtOpen(size);
          setTab(id);
        }}>
          {SETTINGS_TABS[id]}
          {id === "control" && alert && <span className="alert-dot" role="img" aria-label={alertLabel(hooksAlert, mcpWarning)} />}
        </button>
      ))}
    </div>
  );
}

function ThemeSettings({ mode, onPick }: { mode: ThemeMode; onPick: (mode: ThemeMode) => void; }) {
  return (
    <section>
      <h3 id="settings-theme-title">테마</h3>
      <p className="settings-desc">화면 전체의 색 구성을 바꿉니다.</p>
      <ul id="settings-theme" role="radiogroup" aria-labelledby="settings-theme-title">
        {SETTINGS_THEME_MODES.map((m) => {
          const icon = SETTINGS_THEME_ICONS[m];
          return (
            <Fragment key={m}>
              {(m === "light" || m === "dark") && <li role="separator" />}
              <li role="none">
                <button type="button" role="radio" aria-checked={m === mode} data-item={m} className={icon ? "theme-head" : "theme-sub"} onClick={() => onPick(m)}>
                  {icon && <Glyph name={icon} size={16} className="theme-icon" />}
                  {m === "system" ? SYSTEM_NAME : THEMES[m].name}
                  <Glyph name="check" size={18} className="theme-check" />
                </button>
              </li>
            </Fragment>
          );
        })}
      </ul>
    </section>
  );
}

function SizeSettings({ size, onSize }: { size: SizeId; onSize: (size: SizeId) => void; }) {
  return (
    <section>
      <h3 id="settings-size-title">글자 크기</h3>
      <p className="settings-desc">화면 전체의 글자 크기를 조절합니다.</p>
      <div className="size-stepper" role="group" aria-labelledby="settings-size-title">
        <button type="button" id="size-down" aria-label="작게" title={`작게 (${MOD_KEY} -)`} disabled={size === SIZE_STEPS[0]} onClick={() => onSize(stepSize(size, "down"))}><Glyph name="minus" /></button>
        <output id="size-now">{size}%</output>
        <button type="button" id="size-up" aria-label="크게" title={`크게 (${MOD_KEY} +)`} disabled={size === SIZE_STEPS.at(-1)} onClick={() => onSize(stepSize(size, "up"))}><Glyph name="plus" /></button>
        <button type="button" id="size-reset" title={`기본값 (${MOD_KEY} 0)`} disabled={size === 100} onClick={() => onSize(100)}>기본값</button>
      </div>
      <p id="size-preview">Agent Office 가나다 123</p>
    </section>
  );
}

function UpdateSettings({ checkDisabled, check, updateLine, auto, setAuto, onAuto }: {
  checkDisabled: boolean; check: () => void; updateLine: ReactNode; auto: AutoCheck;
  setAuto: (auto: AutoCheck) => void; onAuto: (auto: AutoCheck) => void;
}) {
  return (
    <>
      <section>
        <h3>버전</h3>
        <div className="row settings-row">
          <span id="settings-version">v{__APP_VERSION__}</span>
          <button type="button" id="settings-update-check" disabled={checkDisabled} onClick={check}>지금 확인</button>
          {updateLine}
        </div>
      </section>
      <section>
        <h3><label htmlFor="settings-update-auto">자동 확인</label></h3>
        <p className="settings-desc">새 버전이 있는지 자동으로 확인하는 주기를 정합니다.</p>
        <select id="settings-update-auto" value={auto} onChange={(e) => {
          const next = e.target.value as AutoCheck;
          saveAuto(next);
          setAuto(next);
          onAuto(next);
        }}>
          {Object.entries(AUTO_CHECK_LABELS).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </select>
      </section>
    </>
  );
}

function PrivacySettings() {
  return (
    <section>
      <h3 id="settings-privacy-title">개인정보 처리 방침 및 보안 안내</h3>
      <div id="settings-privacy" className="md">
        <Markdown skipHtml components={{ h2: "h4", h3: "h5" }}>{privacy}</Markdown>
      </div>
    </section>
  );
}

function NotifySettings({ notify, pickNotify, notifyLine, testNotify, backend }: {
  notify: boolean; pickNotify: (enabled: boolean) => void;
  notifyLine: "idle" | "waiting" | "sending" | "sent" | "failed"; testNotify: () => void; backend: Backend;
}) {
  return (
    <>
      <section>
        <div className="settings-item">
          <div className="settings-item-text">
            <h3 id="settings-notify-label">작업 알림</h3>
            <p className="settings-desc">창이 뒤에 있을 때 작업이 끝나거나 확인이 필요하면 알립니다.</p>
          </div>
          <Switch id="settings-notify-switch" labelledBy="settings-notify-label" on={notify} onToggle={() => pickNotify(!notify)} />
        </div>
      </section>
      <section>
        <h3>알림 확인</h3>
        <p className="settings-desc">알림이 보이지 않으면 시스템 설정에서 Agent Office의 알림을 허용합니다.</p>
        <div className="row settings-row">
          <button type="button" id="settings-notify-test" disabled={notifyLine === "waiting" || notifyLine === "sending"} onClick={testNotify}>테스트 알림 보내기</button>
          <button type="button" id="settings-notify-system" onClick={() => void backend.openNotifySettings().catch(() => {})}>시스템 설정 열기</button>
        </div>
        <p id="settings-notify-line" className={notifyLine === "failed" ? "fail" : undefined} role={notifyLine === "failed" ? "alert" : "status"}>
          {notifyLine === "waiting" ? "5초 뒤에 보냅니다." : notifyLine === "sent" ? "보냈습니다." : notifyLine === "failed" ? "알림을 보내지 못했습니다." : ""}
        </p>
      </section>
    </>
  );
}
