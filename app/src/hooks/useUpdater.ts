import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import type { Backend } from "../backend";
import { createUpdater, savedAuto, scheduleAuto, type AutoCheck } from "../update";

export function useUpdater(backend: Backend) {
  const updater = useMemo(() => createUpdater(backend), [backend]);
  const update = useSyncExternalStore(updater.subscribe, updater.state);
  const autoTimer = useRef<ReturnType<typeof scheduleAuto> | null>(null);
  useEffect(() => {
    const timer = scheduleAuto(() => void updater.check(false), savedAuto());
    autoTimer.current = timer;
    return () => { timer.stop(); autoTimer.current = null; };
  }, [updater]);
  const checkUpdate = () => void updater.check(true);
  const checkDisabled = (update.kind === "checking" && update.manual) || update.kind === "ask" || update.kind === "downloading" || update.kind === "installing";
  useEffect(() => {
    if (update.kind !== "latest") return;
    const timer = setTimeout(() => updater.expire(update), 4000);
    return () => clearTimeout(timer);
  }, [update, updater]);
  const setAutoMode = (next: AutoCheck) => autoTimer.current?.setMode(next);
  return { updater, update, checkUpdate, checkDisabled, setAutoMode };
}
