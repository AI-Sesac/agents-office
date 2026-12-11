import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryBackend } from "./backend";
import { askCopy, autoPlan, createUpdater, line, next, parseAuto, percent, scheduleAuto, type UpdateState } from "./update";

beforeEach(() => vi.stubGlobal("navigator", { languages: ["ko-KR"] }));
afterEach(() => vi.unstubAllGlobals());

const idle: UpdateState = { kind: "idle" };
const offer = { version: "99.0.0", manualOnly: false };
const available: UpdateState = { kind: "available", offer };
const checking = (manual: boolean) => next(idle, { type: "check", manual });
const downloading = next(available, { type: "start" });
const installing = next(downloading, { type: "progress", progress: { installing: true } });
const installFailed = next(installing, { type: "install-failed", error: "install_failed:test" });

describe("업데이트 상태", () => {
  it.each([
    available,
    installFailed,
    next(checking(true), { type: "check-failed" }),
  ])("자동 확인 중에도 $kind 상태를 유지한다", (state) => {
    expect(next(state, { type: "check", manual: false })).toBe(state);
  });

  it("자동 확인 도중 버전 버튼을 누르면 진행 중인 확인을 표시한다", async () => {
    const backend = memoryBackend();
    const check = vi.spyOn(backend, "checkUpdate").mockResolvedValue(null);
    const updater = createUpdater(backend);
    const automatic = updater.check(false);
    await updater.check(true);
    expect(check).toHaveBeenCalledTimes(1);
    await automatic;
    expect(updater.state()).toEqual({ kind: "latest" });
  });

  it.each([
    [false, "idle", null],
    [true, "check-failed", "확인하지 못했습니다."],
  ] as const)("확인 실패를 직접 확인 여부(%s)에 맞춰 표시한다", (manual, kind, text) => {
    const state = next(checking(manual), { type: "check-failed" });
    expect(state.kind).toBe(kind);
    expect(line(state, false)?.text ?? null).toBe(text);
    if (manual) expect(line(state, false)?.buttons).toEqual([{ id: "update-retry", label: "다시" }]);
  });

  it.each([
    [false, "idle", null],
    [true, "latest", "최신 버전입니다."],
  ] as const)("최신 결과를 직접 확인 여부(%s)에 맞춰 표시한다", (manual, kind, text) => {
    const state = next(checking(manual), { type: "checked", offer: null });
    expect(state.kind).toBe(kind);
    expect(line(state, false)?.text ?? null).toBe(text);
    if (manual) expect(next(state, { type: "check", manual: false })).toBe(state);
    expect(next(state, { type: "expire" })).toEqual(idle);
  });

  it("새 판을 찾으면 받을 수 있는 방법을 표시한다", () => {
    const state = next(checking(false), { type: "checked", offer });
    expect(line(state, false)).toMatchObject({ text: "새 버전 v99.0.0", buttons: [{ id: "update-run", label: "업데이트", disabled: false }] });
    const manual = next(checking(false), { type: "checked", offer: { ...offer, manualOnly: true } });
    expect(line(manual, false)?.buttons).toEqual([{ id: "update-manual", label: "직접 받기" }]);
    expect(next(manual, { type: "start" })).toBe(manual);
  });

  it("AI가 작업 중이면 업데이트 버튼을 비활성화한다", () => {
    expect(line(available, true)?.buttons).toMatchObject([{ id: "update-run", disabled: true, title: "AI 작업 중" }]);
  });

  it.each([[42, 100, 42], [42, null, null], [42, 0, null], [102, 100, 100], [-1, 100, 0]] as const)(
    "받은 양 %s, 전체 %s의 백분율은 %s이다", (got, total, expected) => {
      expect(percent(got, total)).toBe(expected);
      const state = next(downloading, { type: "progress", progress: { got, total } });
      expect(line(state, false)).toEqual(expected == null ? { text: "받는 중" } : { text: `받는 중 ${expected}%`, percent: expected });
    },
  );

  it("busy 오류는 새 버전 상태로 돌아가고 그 밖의 오류는 다시 받을 수 있다", () => {
    expect(next(downloading, { type: "install-failed", error: "busy" })).toEqual(available);
    expect(next(installing, { type: "install-failed", error: "busy" })).toEqual(available);
    expect(installFailed.kind).toBe("install-failed");
    expect(line(installFailed, false)).toMatchObject({ text: "업데이트하지 못했습니다.", buttons: [{ id: "update-retry", label: "다시" }, { id: "update-manual", label: "직접 받기" }] });
  });

  it("모든 상태와 확인 창의 문구에 가운뎃점과 줄표가 없다", () => {
    const ask = next(available, { type: "ask", terms: 2 });
    if (ask.kind !== "ask") throw new Error("확인 상태가 필요합니다.");
    const states = [
      idle, checking(false), checking(true),
      next(checking(true), { type: "checked", offer: null }),
      next(checking(true), { type: "check-failed" }),
      available, next(checking(false), { type: "checked", offer: { ...offer, manualOnly: true } }),
      downloading, next(downloading, { type: "progress", progress: { got: 42, total: 100 } }),
      installing, installFailed, ask,
    ];
    expect(line(idle, false)).toBeNull();
    expect(line(checking(false), false)).toBeNull();
    expect(line(checking(true), false)?.text).toBe("확인 중");
    expect(line(installing, false)?.text).toBe("설치 중");
    expect(askCopy(ask)).toEqual({
      title: "v99.0.0 업데이트", detail: "실행 중인 터미널 2개가 종료됩니다.", cancel: "취소", confirm: "업데이트",
    });
    expect(JSON.stringify([states.map((state) => [line(state, false), line(state, true)]), askCopy(ask)])).not.toMatch(/[·—]/);
  });
});

describe("업데이트 실행", () => {
  async function ready() {
    const backend = memoryBackend();
    backend.update = offer;
    const install = vi.spyOn(backend, "installUpdate");
    const updater = createUpdater(backend);
    await updater.check(true);
    return { backend, install, updater };
  }

  it("실행 중인 터미널이 없으면 바로 설치한다", async () => {
    const { updater, install } = await ready();
    await updater.run(() => false);
    expect(install).toHaveBeenCalledOnce();
    expect(updater.state().kind).toBe("installing");
  });

  it("실행 중인 터미널이 있으면 확인을 거친 뒤 설치한다", async () => {
    const { backend, updater, install } = await ready();
    await backend.openTerm("room-1", "/tmp", null);
    await updater.run(() => false);
    expect(updater.state()).toMatchObject({ kind: "ask", terms: 1 });
    expect(install).not.toHaveBeenCalled();
    updater.cancel();
    expect(updater.state()).toEqual(available);
    expect(install).not.toHaveBeenCalled();
    await updater.run(() => false);
    await updater.confirm(true);
    expect(install).not.toHaveBeenCalled();
    await updater.confirm(false);
    expect(install).toHaveBeenCalledOnce();
  });

  it("뒤쪽이 작업 중이라고 응답하면 설치를 시작하지 않는다", async () => {
    const { backend, updater, install } = await ready();
    backend.blockers = { working: true, terms: 0 };
    await updater.run(() => false);
    expect(updater.state()).toEqual(available);
    expect(install).not.toHaveBeenCalled();
  });

  it("확인 요청을 겹치지 않고 받는 중이나 설치 중에는 자동 확인을 건너뛴다", async () => {
    const { backend, updater } = await ready();
    const check = vi.spyOn(backend, "checkUpdate");
    await Promise.all([updater.check(true), updater.check(true)]);
    expect(check).toHaveBeenCalledOnce();
    backend.installResult = async (progress) => {
      expect(updater.state().kind).toBe("downloading");
      await updater.check(false);
      progress({ installing: true });
      await updater.check(false);
    };
    await updater.run(() => false);
    expect(updater.state().kind).toBe("installing");
    expect(check).toHaveBeenCalledOnce();
  });
});

describe("자동 확인", () => {
  const sixHours = 6 * 60 * 60 * 1000;

  it("자동 확인 저장값과 예약을 읽는다", () => {
    for (const saved of [null, undefined, "", "always", "other"]) expect(parseAuto(saved)).toBe("always");
    expect(parseAuto("start")).toBe("start");
    expect(parseAuto("off")).toBe("off");
    expect(autoPlan("always")).toEqual({ first: 3000, every: sixHours });
    expect(autoPlan("start")).toEqual({ first: 3000, every: null });
    expect(autoPlan("off")).toEqual({ first: null, every: null });
  });

  it.each([["always", 3], ["start", 1], ["off", 0]] as const)("%s 예약 횟수", (mode, count) => {
    vi.useFakeTimers();
    try {
      const check = vi.fn();
      const timer = scheduleAuto(check, mode);
      vi.advanceTimersByTime(2999);
      expect(check).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      expect(check).toHaveBeenCalledTimes(mode === "off" ? 0 : 1);
      vi.advanceTimersByTime(sixHours - 1);
      expect(check).toHaveBeenCalledTimes(mode === "off" ? 0 : 1);
      vi.advanceTimersByTime(sixHours + 1);
      expect(check).toHaveBeenCalledTimes(count);
      timer.stop();
    } finally {
      vi.useRealTimers();
    }
  });

  it("모드를 바꿔도 다시 첫 확인을 예약하지 않는다", () => {
    vi.useFakeTimers();
    try {
      const check = vi.fn();
      const timer = scheduleAuto(check, "start");
      vi.advanceTimersByTime(3000);
      timer.setMode("always");
      vi.advanceTimersByTime(sixHours - 1);
      expect(check).toHaveBeenCalledTimes(1);
      vi.advanceTimersByTime(1);
      expect(check).toHaveBeenCalledTimes(2);
      timer.setMode("off");
      vi.advanceTimersByTime(sixHours);
      expect(check).toHaveBeenCalledTimes(2);
      timer.setMode("start");
      vi.advanceTimersByTime(3000);
      expect(check).toHaveBeenCalledTimes(2);
      timer.stop();
    } finally {
      vi.useRealTimers();
    }
  });
});
