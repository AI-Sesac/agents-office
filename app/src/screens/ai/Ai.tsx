import { useT } from "../../hooks/useT";
import { useEffect, useRef, useState } from "react";
import type { Backend } from "../../backend";
import { Glyph } from "../../icons";
import { AIS, AI_CMD, AI_NAME, type Ai } from "../../roles";
import { geminiVerifyUrl, installCommand, installSteps, LOGIN, LOGIN_CODE, logOutAi, loginUrl, STATUS_NAME, type LogoutResult, type AiStatus, type Statuses } from "../../status";
import { ON_WINDOWS } from "../../platform";
import { level, pct, topWindow, untilReset, type UsageMap } from "../../usage";
import { clock } from "../../chatview";
import { Bar } from "../../components/Bar";
import { CloseButton } from "../../components/CloseButton";
import { RefreshButton } from "../../components/RefreshButton";
import { Veil } from "../../components/Veil";
import { Who } from "../../components/Who";

function AiList({ statuses, action, busy }: { statuses: Partial<Statuses>; action?: (ai: Ai, status: AiStatus) => React.ReactNode; busy?: Partial<Record<Ai, string>> }) {
  const t = useT();
  return (
    <ul className="ais">
      {AIS.map((ai) => {
        const status = statuses?.[ai];
        return (
          <li key={ai} data-ai={ai} data-status={status ?? ""}>
            <Who ai={ai} off={status !== "ok"} />
            <span className="row">
              <span className={"status " + (status ?? "")}>{busy?.[ai] ?? (status ? STATUS_NAME[status] : t.common.checking)}</span>
              {status && action?.(ai, status)}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export type { UsageMap } from "../../usage";
/**
 * "내 AI" 칸: AI마다 이름과, 연결됐으면 가장 많이 쓴 한도의 막대(%와 초기화까지). 연결되지 않았으면 상태.
 * 연결된 AI는 사용량을 열고, 연결이 필요한 AI는 AI 연결을 연다.
 */
export function MyAis({ statuses, usage, open, onOpen, onManage }: { statuses: Partial<Statuses>; usage: UsageMap; open: boolean; onOpen: () => void; onManage: () => void }) {
  const t = useT();
  const firstConnected = AIS.find((ai) => statuses[ai] === "ok");
  return (
    <div className="usage-sum">
      {AIS.map((ai) => {
        const status = statuses[ai];
        const u = usage[ai];
        const top = status === "ok" ? topWindow(u) : null;
        const checking = !status || (status === "ok" && u === undefined);
        const text = checking ? t.common.checking : STATUS_NAME[status];
        return (
          <button key={ai} type="button" className="ai-row" id={ai === firstConnected ? "usage-open" : undefined}
            data-ai={ai} data-status={status ?? ""} data-used={top?.used}
            aria-label={t.ai.usageOf(AI_NAME[ai], status === "ok" ? t.ai.usage : text)}
            aria-haspopup="dialog" aria-expanded={status === "ok" ? open : undefined} disabled={!status}
            onClick={status === "ok" ? onOpen : onManage}>
            <span className="row1">
              <Who ai={ai} off={status !== "ok"} />
              {top ? <span className={"pct " + level(top.used)}>{pct(top.used)}</span> : <span className={"status " + (checking ? "" : status)}>{text}</span>}
            </span>
            {top && <Bar ai={ai} used={top.used} />}
            {top && <span className="sub"><span>{top.label}</span><span>{untilReset(top.resetsAt)}</span></span>}
          </button>
        );
      })}
    </div>
  );
}

/** 사용량 창: AI마다 플랜, 모든 한도의 막대와 초기화까지, 크레딧. "내 AI" 칸 옆에 붙어 뜬다. 밖을 누르거나 Esc로 닫힌다. */
export function UsagePop({ statuses, usage, reading, at, onRefresh, onClose, onLogin }: { statuses: Partial<Statuses>; usage: UsageMap; reading: boolean; at: number | null; onRefresh: () => void; onClose: () => void; onLogin: (ai: Ai) => void }) {
  const t = useT();
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const out = (e: Event) => {
      const t = e.target as Node;
      if (!box.current?.contains(t) && !(t instanceof Element && t.closest("#my-ais .usage-sum, #rail-ais .usage-sum"))) onClose();
    };
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("pointerdown", out, true);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("pointerdown", out, true); window.removeEventListener("keydown", key); };
  }, [onClose]);
  return (
    <div className="pop" id="usage-pop" role="dialog" aria-label={t.ai.usage} ref={box}>
      <div className="row between">
        <div className="pop-title">
          <h2>{t.ai.usage}</h2>
          {/* 읽는 동안은 "확인 중", 다 읽으면 그 시각. 새로 고침이 됐는지 여기서 보인다. */}
          <span id="usage-at" data-reading={reading || undefined}>{reading ? t.common.checking : at ? t.ai.usageAt(clock(new Date(at).toISOString())) : ""}</span>
        </div>
        <div className="row">
          <RefreshButton id="usage-refresh" label={t.common.refresh} busy={reading} onClick={onRefresh} />
          <CloseButton id="usage-close" onClose={onClose} />
        </div>
      </div>
      {AIS.map((ai) => {
        const status = statuses[ai];
        const u = usage[ai];
        return (
          <section key={ai} className="sec" data-usage={ai}>
            <span className="who-line"><Who ai={ai} off={status !== "ok"} />{status === "ok" && u?.plan && <span className="plan">: {u.plan}</span>}</span>
            {status !== "ok" ? <div className="row">
                <span className={"status " + (status ?? "")}>{status ? STATUS_NAME[status] : t.common.checking}</span>
                {status === "login" && LOGIN[ai] && <button type="button" className="small" onClick={() => onLogin(ai)}>{t.common.logIn}</button>}
                {status === "verify" && <button type="button" className="small" onClick={() => onLogin(ai)}>{t.common.verify}</button>}
              </div>
              : u === undefined ? <span className="status">{t.common.checking}</span>
              : u === null ? <span className="status">{t.ai.usageFailed}</span>
              : (
                <>
                  {u.windows.map((w) => (
                    <div key={w.label} className="wr" data-window={w.label}>
                      <span>{w.label}</span>
                      <Bar ai={ai} used={w.used} />
                      <span className={"pct " + level(w.used)}>{pct(w.used)}</span>
                      <span className="reset">{untilReset(w.resetsAt)}</span>
                    </div>
                  ))}
                  {u.credits && <div className="wr credits"><span>{t.ai.credits}</span><span className="pct">{u.credits}</span></div>}
                </>
              )}
          </section>
        );
      })}
    </div>
  );
}

export function AiSetup({ backend, statuses, checked, onFind, onLoggedIn, onLoggedOut, isBusy, onClose, focusLogin }: {
  backend: Backend; statuses: Partial<Statuses>; checked: Partial<Statuses>;
  onFind: () => Promise<Statuses>; onLoggedIn: (ai: Ai) => void; onLoggedOut: (ai: Ai) => void;
  isBusy: (ai: Ai) => boolean; onClose: () => void; focusLogin: Ai | null;
}) {
  const t = useT();
  // 로그인하는 중인 AI와 그 실행. 브라우저에서 허용하면 명령이 스스로 끝난다.
  const [login, setLogin] = useState<{ ai: Ai; runId: string; url?: string } | null>(null);
  const [loginFailed, setLoginFailed] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [logout, setLogout] = useState<Ai | null>(null);
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState<Exclude<LogoutResult, "ok"> | null>(null);
  const logoutRunning = useRef(false);
  const busyNow = useRef(isBusy);
  busyNow.current = isBusy;

  function finishLogout(ai: Ai, success: boolean) {
    setLogout(null);
    requestAnimationFrame(() => {
      const attr = success ? "login" : "logout";
      (document.querySelector<HTMLElement>(`#ai-setup [data-${attr}="${ai}"]:not(:disabled)`)
        ?? document.getElementById("ai-close"))?.focus();
    });
  }

  async function confirmLogout(ai: Ai) {
    if (logoutRunning.current) return;
    // Keep a focusable button in the Veil trap during logout.
    document.getElementById("logout-confirm")?.focus();
    logoutRunning.current = true;
    setLoggingOut(true);
    setLogoutError(null);
    try {
      const result = await logOutAi(backend, ai, () => busyNow.current(ai));
      if (result === "ok") {
        onLoggedOut(ai);
        finishLogout(ai, true);
      } else setLogoutError(result);
    } finally {
      logoutRunning.current = false;
      setLoggingOut(false);
    }
  }

  // 인증 코드를 받는 중인 로그인(제미나이). 코드를 넣으면 그 실행의 입력으로 넘긴다.
  const [ask, setAsk] = useState<{ ai: Ai; runId: string; url: string } | null>(null);
  // 설치 중인 AI. 앱이 공식 설치 스크립트를 돌린다.
  const [installing, setInstalling] = useState<{ ai: Ai; runId: string } | null>(null);
  // 앱 안의 설치가 실패한 AI. 같은 명령을 사용자가 돌리는 방법을 보인다.
  const [guide, setGuide] = useState<Ai | null>(null);
  async function install(ai: Ai) {
    const runId = `install-${crypto.randomUUID()}`;
    setInstalling({ ai, runId });
    setGuide(null);
    const { cmd, args } = installCommand(ai, ON_WINDOWS);
    let ok = true;
    try {
      await backend.runCli({ runId, cmd, args, prompt: "" }, () => {});
    } catch {
      ok = false;
    }
    setInstalling(null);
    const found = await onFind();
    if (!ok || found?.[ai] === "missing") setGuide(ai);
  }
  async function start(ai: Ai) {
    const runId = `login-${crypto.randomUUID()}`;
    setLogin({ ai, runId });
    setLoginFailed(false);
    const code = !!LOGIN_CODE[ai];
    let cancelled = false;
    let opened = false;
    try {
      await backend.runCli({ runId, cmd: AI_CMD[ai], args: LOGIN[ai]!, prompt: "", keepStdin: code || ai === "claude", streamStderr: true }, (line) => {
        const url = !opened ? loginUrl(line, ai) : null;
        if (!url) return;
        opened = true;
        if (code) setAsk({ ai, runId, url });
        else setLogin({ ai, runId, url });
      });
    } catch (error) {
      cancelled = String(error) === "cancelled";
    }
    setAsk(null);
    setLogin(null);
    if (cancelled) return;
    setVerifying(true);
    try {
      const found = await onFind();
      if (found[ai] === "ok" || found[ai] === "verify") onLoggedIn(ai);
      else setLoginFailed(true);
    } catch {
      setLoginFailed(true);
    } finally {
      setVerifying(false);
    }
  }
  async function verifyAccount() {
    setVerifying(true);
    try {
      const url = await geminiVerifyUrl(backend);
      if (url) await backend.openLoginUrl(url).catch(() => {});
    } finally {
      setVerifying(false);
    }
  }
  function openBrowser(active: { ai: Ai; runId: string; url: string }) {
    // 클로드가 출력한 대체 주소는 code=true일 때 인증 코드를 돌려준다.
    if (active.ai === "claude" && new URL(active.url).searchParams.get("code") === "true") setAsk(active);
    void backend.openLoginUrl(active.url).catch(() => {});
  }
  const button = (ai: Ai, status: AiStatus) => {
    const url = login?.url;
    if (login?.ai === ai) return <>
      {url && <button type="button" className="small with-icon" data-login-open={ai} onClick={() => openBrowser({ ...login, url })}><Glyph name="external" size={18} />{t.ai.openBrowser}</button>}
      <button type="button" className="small" data-login-cancel={ai} onClick={() => backend.cancel(login.runId)}>{t.common.cancel}</button>
    </>;
    const disabled = !!login || verifying;
    const working = isBusy(ai);
    const logoutButton = <button type="button" className="small" data-logout={ai} aria-label={t.ai.logoutTitle(AI_NAME[ai])}
      title={working ? t.ai.logoutBusy(AI_NAME[ai]) : undefined} disabled={disabled || !!installing || working}
      onClick={() => { setLogoutError(null); setLogout(ai); }}>{t.ai.logOut}</button>;
    if (status === "login" && LOGIN[ai]) return <>
      <button type="button" className="small" data-login={ai} autoFocus={focusLogin === ai} disabled={disabled} onClick={() => start(ai)}>{t.common.logIn}</button>
      {checked[ai] === "ok" && logoutButton}
    </>;
    // 연결됨이어도 저장된 로그인이 실제로는 쓸 수 없는 경우가 있다(상태 확인은 로그인 정보가 있는지만 본다). 다시 로그인할 길을 둔다.
    if ((status === "ok" || status === "verify") && LOGIN[ai]) return <>
      {status === "verify" && <button type="button" className="small" data-verify={ai} autoFocus={focusLogin === ai} disabled={!!login || verifying} onClick={verifyAccount}>{t.common.verify}</button>}
      <button type="button" className="small" data-relogin={ai} disabled={disabled} onClick={() => start(ai)}>{t.ai.logInAgain}</button>
      {logoutButton}
    </>;
    if (installing?.ai === ai) return <button type="button" className="small" data-install-cancel={ai} onClick={() => backend.cancel(installing.runId)}>{t.common.cancel}</button>;
    if (status === "missing") return <button type="button" className="small" data-install={ai} disabled={!!installing || !!login} onClick={() => install(ai)}>{t.ai.install}</button>;
    return null;
  };
  const close = () => {
    if (logout) return;
    if (login) void backend.cancel(login.runId);
    onClose();
  };
  return (
    <>
    <Veil onClose={close}>
      <div className="sheet ai-setup-sheet" inert={!!logout} role="dialog" aria-modal="true" aria-labelledby="ai-setup-title" onKeyDown={(e) => e.key === "Escape" && close()}>
        <div className="sheet-head">
          <h2 id="ai-setup-title">{t.ai.setup}</h2>
          <CloseButton id="ai-close" onClose={close} autoFocus={!focusLogin} />
        </div>
        <div id="ai-setup"><AiList statuses={statuses} action={button} busy={installing ? { [installing.ai]: t.common.installing } : undefined} /></div>
        {loginFailed && <p className="fail login-fail" role="alert">{t.common.loginFailed}</p>}
        {guide && statuses?.[guide] === "missing" && (
          <ol className="guide" id="ai-guide">
            {installSteps(guide, ON_WINDOWS).map((step) => (
              <li key={step.text}>{step.text}{step.code && <pre>{step.code}</pre>}</li>
            ))}
          </ol>
        )}
        <div className="actions">
          <button className="with-icon" type="button" id="ai-find" onClick={onFind} disabled={AIS.some((ai) => !statuses[ai])}><Glyph name="refresh" size={18} />{t.ai.findAgain}</button>
        </div>
      </div>
    </Veil>
    {logout && <Veil onClose={() => { if (!logoutRunning.current) finishLogout(logout, false); }}>
      <div className="sheet narrow" id="logout-dialog" role="alertdialog" aria-modal="true" aria-labelledby="logout-title" aria-describedby="logout-effect"
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); if (!logoutRunning.current) finishLogout(logout, false); } }}>
        <h2 id="logout-title">{t.ai.logoutTitle(AI_NAME[logout])}</h2>
        <p id="logout-effect">{t.ai.logoutEffect}</p>
        {isBusy(logout) && <p className="fail" role="alert">{t.ai.logoutBusy(AI_NAME[logout])}</p>}
        {logoutError && (logoutError !== "busy" || !isBusy(logout)) && <p id="logout-failed" className="fail" role="alert">{
          logoutError === "unsupported" ? t.ai.logoutUnsupported : logoutError === "busy" ? t.ai.logoutBusy(AI_NAME[logout]) : t.ai.logoutFailed
        }</p>}
        <div className="actions">
          <button type="button" id="logout-cancel" autoFocus disabled={loggingOut} onClick={() => finishLogout(logout, false)}>{t.common.cancel}</button>
          <button type="button" id="logout-confirm" className="primary" aria-busy={loggingOut} aria-disabled={loggingOut || undefined} disabled={!loggingOut && isBusy(logout)} onClick={() => confirmLogout(logout)}>
            {loggingOut ? t.ai.loggingOut : t.ai.logOut}
          </button>
        </div>
      </div>
    </Veil>}
    {ask && <LoginCode backend={backend} ai={ask.ai} onOpen={() => backend.openLoginUrl(ask.url).catch(() => {})} onSubmit={(code) => backend.cliInput(ask.runId, code)} onCancel={() => backend.cancel(ask.runId)} />}
    </>
  );
}

/** 인증 코드 창. 브라우저에서 로그인을 마치면 나오는 코드를 받는다. 입력은 가려서 보이고 어디에도 남기지 않는다. */
function LoginCode({ backend, ai, onOpen, onSubmit, onCancel }: { backend: Backend; ai: Ai; onOpen: () => void; onSubmit: (code: string) => Promise<void>; onCancel: () => void }) {
  const t = useT();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  // 브라우저가 앞으로 나와 이 창이 가려진다. 작업 표시줄(맥은 Dock) 아이콘으로 돌아올 곳만 알린다.
  // 코드는 사용자가 직접 붙여 넣는다. 클립보드에는 예전 코드가 남아 있을 수 있어 앱이 읽어 채우지 않는다.
  useEffect(() => { void backend.requestAttention(); }, [backend]);
  async function submit() {
    if (!code.trim() || busy) return;
    setBusy(true);
    try {
      await onSubmit(code.trim());
    } catch {
      setBusy(false);
    }
  }
  return (
    <Veil>
      <form
        className="sheet narrow"
        id="login-code"
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-code-title"
        onSubmit={(e) => { e.preventDefault(); submit(); }}
        onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); onCancel(); } }}
      >
        <h2 id="login-code-title">{t.ai.loginTitle(AI_NAME[ai])}</h2>
        <label className="field">
          <span>{t.ai.code}</span>
          <input id="login-code-input" type="password" autoFocus autoComplete="off" spellCheck={false} disabled={busy} value={code} onChange={(e) => setCode(e.target.value)} />
        </label>
        <div className="actions">
          <button type="button" id="login-code-open" className="push with-icon" onClick={onOpen}><Glyph name="external" size={18} />{t.ai.openBrowser}</button>
          <button type="button" id="login-code-cancel" onClick={onCancel}>{t.common.cancel}</button>
          <button type="submit" id="login-code-ok" className="primary" disabled={!code.trim() || busy}>{t.ai.confirm}</button>
        </div>
      </form>
    </Veil>
  );
}
