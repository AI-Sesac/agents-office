import { useCallback, useEffect, useRef, useState } from "react";
import type { Backend, McpAi, McpServer } from "../../backend";
import { RefreshButton } from "../../components/RefreshButton";
import { Switch } from "../../components/Switch";
import { useT } from "../../hooks/useT";
import { mcpAlert, mcpFix, mcpProblem, mcpSourceLabel } from "../../settings";

function McpSwitch({ ai, server, locked, paused, ready, backend, saved, refresh }: {
  ai: McpAi; server: McpServer; locked: boolean; paused: boolean; ready: boolean; backend: Backend; saved: (on: boolean) => void; refresh: () => void;
}) {
  const { settings: t, common } = useT();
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
        {paused && <p className="settings-desc">{t.ocu.paused}</p>}
        {fix?.kind === "note" && <p className="settings-desc">{fix.text}</p>}
        {fix && loginFailed && <p className="fail settings-fail" role="alert">{common.loginFailed}</p>}
        {failed && <p className="fail settings-fail" role="alert">{t.mcpSaveFailed}</p>}
      </div>
      {fix?.kind === "open" && <button type="button" className="small" data-mcp-open={server.name} aria-label={common.actionOn(t.open, label)} disabled={busy}
        onClick={() => void backend.openLoginUrl(fix.url).catch(() => {})}>{t.open}</button>}
      {fix?.kind === "login" && <button type="button" className="small" data-mcp-login={server.name} aria-label={common.actionOn(loggingIn ? common.cancel : common.logIn, label)} disabled={busy}
        onClick={() => void login()}>{loggingIn ? common.cancel : common.logIn}</button>}
      <Switch label={label} on={server.on} disabled={busy || locked || paused || loggingIn} onToggle={() => void toggle()}
        data-mcp-ai={ai} data-mcp-name={server.name} />
    </div>
  );
}

export function McpGroup({ ai, id, hooks, ready, backend, onMcp, computer }: { computer?: boolean; ai: McpAi; id: string; hooks: boolean | null; ready: boolean; backend: Backend; onMcp: (ai: McpAi, alert: boolean) => void }) {
  const { settings: t, common } = useT();
  const paused = useCallback((s: McpServer) => !!computer && ai === "codex" && s.name === "cua_repl", [computer, ai]);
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
      servers: servers?.map((server) => ({ ...server, on: !paused(server) && (switches.get(server.name) ?? server.on) })) ?? null }));
  }, [ai, hooks, ready, servers, switches, failed, onMcp, paused]);

  const name = t.ai[ai];
  const refresh = () => load(ai === "claude" ? { probe: true, fresh: true } : { fresh: true });
  return (
    <div id={id} className="settings-items" role="group" aria-label={name}>
      <div className="settings-item settings-mcp-head">
        <h4 className="settings-item-text">{name}{hooks === false ? t.hooksOff : ""}</h4>
        <RefreshButton data-mcp-refresh={ai} label={t.mcpRefresh(name)} busy={loading} disabled={hooks !== true}
          onClick={refresh} />
      </div>
      {loading && !servers && <span className="settings-empty" role="status">{common.checking}</span>}
      {servers?.length === 0 && <span className="settings-empty">{t.empty}</span>}
      {servers?.map((server) => (
        <McpSwitch paused={paused(server)} key={server.name} ai={ai} backend={backend} locked={hooks !== true} ready={ready} refresh={refresh}
          server={{ ...server, on: !paused(server) && (switches.get(server.name) ?? server.on) }}
          saved={(on) => setSwitches((current) => new Map(current).set(server.name, on))} />
      ))}
      {failed && <p className="fail settings-fail" role="alert">{t.mcpReadFailed}</p>}
    </div>
  );
}
