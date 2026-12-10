import type { Backend } from "./backend";
import type { HooksPending } from "./settings";

const SLOW_MS = 30_000;
const FAST_MS = 2_000;

export function watchCodexHooks(
  backend: Pick<Backend, "codexHooksPending">,
  onChange: (pending: HooksPending | null) => void,
  now: () => number = () => performance.now(),
) {
  let run = 0, checking = false, again = false, last = -Infinity, fast = false;
  const settled: Array<() => void> = [];
  async function check(force = false) {
    if (checking) {
      again ||= force;
      return;
    }
    if (!force && now() - last < (fast ? FAST_MS : SLOW_MS)) return;
    checking = true;
    last = now();
    const mine = ++run;
    try {
      const pending = await backend.codexHooksPending();
      if (mine === run) onChange(pending);
    } catch {
      // 다음 확인에서 다시 읽는다.
    } finally {
      checking = false;
      if (again) {
        again = false;
        void check(true);
      } else {
        for (const done of settled.splice(0)) done();
      }
    }
  }

  return {
    check: () => void check(),
    refresh() {
      void check(true);
      return checking ? new Promise<void>((done) => settled.push(done)) : Promise.resolve();
    },
    setFast(next: boolean) {
      fast = next;
      if (next) void check();
    },
    hooksChanged(on: boolean) {
      if (on) return void check(true);
      run++;
      again = false;
      onChange(null);
    },
    stop() {
      run++;
      again = false;
    },
  };
}
