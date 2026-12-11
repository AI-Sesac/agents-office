import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Backend, McpAi } from "../backend";
import { watchCodexHooks } from "../hooksWatch";
import { watchMcp } from "../mcpWatch";
import type { Ai } from "../roles";
import type { HookAi, HooksPending } from "../settings";

export function useSettingsAlerts(backend: Backend, okAis: Ai[]) {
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

  return { codexPending, mcpAlerts, mcpAis, onControlTab, onHooks, onMcp, onHooksRefresh, hooksAlert, mcpAlert, settingsAlert };
}
