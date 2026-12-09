import type { Backend, UpdateOffer, UpdateProgress } from "./backend";

export type AutoCheck = "always" | "start" | "off";
const AUTO_KEY = "office.update.auto";

export function parseAuto(saved: string | null | undefined): AutoCheck {
  return saved === "start" || saved === "off" ? saved : "always";
}

export const savedAuto = () => parseAuto(localStorage.getItem(AUTO_KEY));

export function saveAuto(mode: AutoCheck) {
  if (mode === "always") localStorage.removeItem(AUTO_KEY);
  else localStorage.setItem(AUTO_KEY, mode);
}

export function autoPlan(mode: AutoCheck) {
  return { first: mode === "off" ? null : 3000, every: mode === "always" ? 6 * 60 * 60 * 1000 : null };
}

export function scheduleAuto(check: () => void, initial: AutoCheck) {
  let mode = initial;
  const { first } = autoPlan(initial);
  let startup = first === null ? undefined : setTimeout(() => {
    startup = undefined;
    if (mode !== "off") check();
    setMode(mode);
  }, first);
  let repeat: ReturnType<typeof setInterval> | undefined;
  function setMode(next: AutoCheck) {
    mode = next;
    const { every } = autoPlan(mode);
    if (every === null) {
      clearInterval(repeat);
      repeat = undefined;
    } else if (startup === undefined) {
      repeat ??= setInterval(check, every);
    }
  }
  setMode(initial);
  return { setMode, stop: () => { clearTimeout(startup); clearInterval(repeat); } };
}

export const DOWNLOAD_URL = {
  mac: "https://github.com/cheng80/agent-office-releases/releases/latest/download/Agent-Office-mac.dmg",
  windows: "https://github.com/cheng80/agent-office-releases/releases/latest/download/Agent-Office-windows-setup.exe",
};

type Ready = { kind: "available" | "install-failed"; offer: UpdateOffer };
export type UpdateState =
  | { kind: "idle" | "latest" | "check-failed" }
  | { kind: "checking"; manual: boolean }
  | Ready
  | { kind: "ask"; ready: Ready; terms: number }
  | { kind: "downloading"; offer: UpdateOffer; percent: number | null }
  | { kind: "installing"; offer: UpdateOffer };

type UpdateEvent =
  | { type: "check"; manual: boolean }
  | { type: "checked"; offer: UpdateOffer | null }
  | { type: "check-failed" | "expire" | "cancel" | "start" }
  | { type: "ask"; terms: number }
  | { type: "progress"; progress: UpdateProgress }
  | { type: "install-failed"; error: unknown };

export function percent(got: number, total: number | null): number | null {
  return total != null && total > 0 ? Math.min(100, Math.max(0, Math.floor(got * 100 / total))) : null;
}

export function next(state: UpdateState, event: UpdateEvent): UpdateState {
  switch (event.type) {
    case "check":
      if (!event.manual && state.kind !== "idle") return state;
      if (state.kind === "checking" && !state.manual) return { kind: "checking", manual: true };
      return state.kind === "checking" || state.kind === "ask" || state.kind === "downloading" || state.kind === "installing"
        ? state : { kind: "checking", manual: event.manual };
    case "checked":
      if (state.kind !== "checking") return state;
      if (event.offer) return { kind: "available", offer: event.offer };
      return { kind: state.manual ? "latest" : "idle" };
    case "check-failed":
      return state.kind === "checking" ? { kind: state.manual ? "check-failed" : "idle" } : state;
    case "expire":
      return state.kind === "latest" ? { kind: "idle" } : state;
    case "ask":
      return state.kind === "available" || state.kind === "install-failed" ? { kind: "ask", ready: state, terms: event.terms } : state;
    case "cancel":
      return state.kind === "ask" ? state.ready : state;
    case "start": {
      const ready = state.kind === "ask" ? state.ready : state;
      return (ready.kind === "available" || ready.kind === "install-failed") && !ready.offer.manualOnly
        ? { kind: "downloading", offer: ready.offer, percent: null } : state;
    }
    case "progress":
      if (state.kind !== "downloading") return state;
      if ("installing" in event.progress) return { kind: "installing", offer: state.offer };
      return { ...state, percent: percent(event.progress.got, event.progress.total) };
    case "install-failed":
      if (state.kind === "available" || state.kind === "install-failed" || state.kind === "downloading" || state.kind === "installing") {
        return { kind: event.error === "busy" ? "available" : "install-failed", offer: state.offer };
      }
      return state;
  }
}

type LineButton = { id: "update-run" | "update-retry" | "update-manual"; label: string; disabled?: boolean; title?: string };
type UpdateLine = { text: string; buttons?: LineButton[]; percent?: number };
const UPDATE = "업데이트";
const manual: LineButton = { id: "update-manual", label: "직접 받기" };

export function line(state: UpdateState, working: boolean): UpdateLine | null {
  switch (state.kind) {
    case "idle": return null;
    case "checking": return state.manual ? { text: "확인 중" } : null;
    case "latest": return { text: "최신 버전입니다." };
    case "ask": return line(state.ready, working);
    case "available":
      return {
        text: `새 버전 v${state.offer.version}`,
        buttons: state.offer.manualOnly ? [manual] : [{ id: "update-run", label: UPDATE, disabled: working, title: working ? "AI 작업 중" : undefined }],
      };
    case "downloading":
      return state.percent == null ? { text: "받는 중" } : { text: `받는 중 ${state.percent}%`, percent: state.percent };
    case "installing": return { text: "설치 중" };
    case "check-failed": return { text: "확인하지 못했습니다.", buttons: [{ id: "update-retry", label: "다시" }] };
    case "install-failed":
      return {
        text: "업데이트하지 못했습니다.",
        buttons: [{ id: "update-retry", label: "다시", disabled: working, title: working ? "AI 작업 중" : undefined }, manual],
      };
  }
}

export function askCopy(state: Extract<UpdateState, { kind: "ask" }>) {
  return { title: `v${state.ready.offer.version} 업데이트`, detail: `실행 중인 터미널 ${state.terms}개가 종료됩니다.`, cancel: "취소", confirm: UPDATE };
}

export function createUpdater(backend: Backend) {
  let state: UpdateState = { kind: "idle" };
  let checkingBlockers = false;
  const listeners = new Set<() => void>();
  function send(event: UpdateEvent) {
    const after = next(state, event);
    if (after === state) return false;
    state = after;
    listeners.forEach((notify) => notify());
    return true;
  }

  async function check(manual: boolean) {
    const inFlight = state.kind === "checking";
    if (checkingBlockers || !send({ type: "check", manual }) || inFlight) return;
    try {
      send({ type: "checked", offer: await backend.checkUpdate() });
    } catch {
      send({ type: "check-failed" });
    }
  }

  async function install() {
    if (!send({ type: "start" })) return;
    try {
      await backend.installUpdate((progress) => send({ type: "progress", progress }));
      send({ type: "progress", progress: { installing: true } });
    } catch (error) {
      send({ type: "install-failed", error });
    }
  }

  async function run(isWorking: () => boolean) {
    if (checkingBlockers || isWorking() || (state.kind !== "available" && state.kind !== "install-failed") || state.offer.manualOnly) return;
    checkingBlockers = true;
    try {
      const { working, terms } = await backend.updateBlockers();
      if (working || isWorking()) return;
      if (terms > 0) send({ type: "ask", terms });
      else await install();
    } catch (error) {
      send({ type: "install-failed", error });
    } finally {
      checkingBlockers = false;
    }
  }

  return {
    state: () => state,
    subscribe(notify: () => void) {
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    check,
    run,
    confirm(working: boolean) {
      if (state.kind === "ask" && !working) return install();
    },
    cancel: () => send({ type: "cancel" }),
    expire(shown: UpdateState) {
      if (state === shown) send({ type: "expire" });
    },
  };
}
