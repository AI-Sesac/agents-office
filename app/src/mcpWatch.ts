import type { Backend, McpAi } from "./backend";
import { mcpAlert } from "./settings";

const AIS = ["claude", "codex"] as const;
const SLOW_MS = 30_000;
const FAST_MS = 2_000;
const PROBE_MS = 60_000;

const slot = () => ({
  ready: false, alert: false, run: 0, checking: false, again: false, last: -Infinity,
  probedAt: -Infinity, probeFailed: false,
});

export function watchMcp(
  backend: Pick<Backend, "mcpList" | "hooksGet">,
  onChange: (ai: McpAi, alert: boolean) => void,
  now: () => number = () => performance.now(),
) {
  const slots = { claude: slot(), codex: slot() };
  let paused = false, stopped = false;

  function publish(ai: McpAi, alert: boolean) {
    slots[ai].alert = alert;
    onChange(ai, alert);
  }

  async function check(ai: McpAi, force = false) {
    const state = slots[ai];
    if (stopped || !state.ready) return;
    if (state.checking) {
      state.again ||= force;
      return;
    }
    if (!force && now() - state.last < (state.alert ? FAST_MS : SLOW_MS)) return;
    state.checking = true;
    state.last = now();
    const mine = ++state.run;
    let hooks: boolean | null = null;
    let probe = false;
    try {
      hooks = await backend.hooksGet(ai);
      if (mine !== state.run) return;
      probe = hooks && ai === "claude" && (force || (state.alert && now() - state.probedAt >= PROBE_MS));
      if (probe) state.probedAt = now();
      const servers = hooks ? await backend.mcpList(ai, probe ? { watch: true, probe } : { watch: true }) : null;
      if (mine !== state.run) return;
      if (!hooks || probe) state.probeFailed = false;
      // 파일 목록으로는 앞선 실측의 복구를 확인할 수 없다.
      publish(ai, mcpAlert({ hooks, servers, failed: state.probeFailed }));
    } catch {
      if (mine === state.run && hooks === true) {
        if (probe) state.probeFailed = true;
        publish(ai, true);
      }
    } finally {
      state.checking = false;
      if (state.again) {
        state.again = false;
        void check(ai, true);
      }
    }
  }

  return {
    ready(ais: McpAi[]) {
      if (stopped) return;
      for (const ai of AIS) {
        const state = slots[ai];
        const ready = ais.includes(ai);
        if (ready === state.ready) continue;
        state.ready = ready;
        if (ready) void check(ai, true);
        else {
          state.run++;
          state.again = false;
          publish(ai, false);
        }
      }
    },
    check() {
      if (!paused) for (const ai of AIS) void check(ai);
    },
    pause(open: boolean) { paused = open; },
    hooksChanged(ai: McpAi, on: boolean) {
      const state = slots[ai];
      if (stopped || !state.ready) return;
      state.run++;
      if (on) void check(ai, true);
      else {
        state.again = false;
        state.probeFailed = false;
        publish(ai, false);
      }
    },
    report(ai: McpAi, alert: boolean) {
      const state = slots[ai];
      if (stopped || !state.ready) return;
      state.run++;
      state.again = false;
      state.probeFailed = false;
      publish(ai, alert);
    },
    stop() {
      stopped = true;
      for (const state of Object.values(slots)) {
        state.run++;
        state.again = false;
      }
    },
  };
}
