import { expect, it, vi } from "vitest";
import { watchCodexHooks } from "./hooksWatch";
import type { HooksPending } from "./settings";

const pending = { pending: 1, names: ["ponytail"] };

function setup() {
  let time = 0;
  const codexHooksPending = vi.fn<() => Promise<HooksPending>>().mockResolvedValue(pending);
  const onChange = vi.fn();
  const watch = watchCodexHooks({ codexHooksPending }, onChange, () => time);
  return { codexHooksPending, onChange, watch, advance: (ms: number) => { time += ms; } };
}

it("처음 확인한 훅 상태를 전달한다", async () => {
  const { codexHooksPending, onChange, watch } = setup();
  watch.check();
  await Promise.resolve();
  expect(codexHooksPending).toHaveBeenCalledTimes(1);
  expect(onChange).toHaveBeenCalledWith(pending);
});

it("창 복귀 확인은 30초 간격을 지킨다", async () => {
  const { codexHooksPending, watch, advance } = setup();
  watch.check();
  await Promise.resolve();
  advance(29_999);
  watch.check();
  expect(codexHooksPending).toHaveBeenCalledTimes(1);
  advance(1);
  watch.check();
  expect(codexHooksPending).toHaveBeenCalledTimes(2);
});

it("제어 탭에서는 2초 간격으로 확인하고 탭을 닫으면 30초로 돌아간다", async () => {
  const { codexHooksPending, watch, advance } = setup();
  watch.check();
  await Promise.resolve();
  advance(2_000);
  watch.setFast(true);
  expect(codexHooksPending).toHaveBeenCalledTimes(2);
  await Promise.resolve();
  advance(1_999);
  watch.check();
  expect(codexHooksPending).toHaveBeenCalledTimes(2);
  advance(1);
  watch.check();
  expect(codexHooksPending).toHaveBeenCalledTimes(3);
  await Promise.resolve();
  watch.setFast(false);
  advance(2_000);
  watch.check();
  expect(codexHooksPending).toHaveBeenCalledTimes(3);
  advance(28_000);
  watch.check();
  expect(codexHooksPending).toHaveBeenCalledTimes(4);
});

it("훅을 끄면 경고를 바로 지우고 확인 중이던 답을 버린다", async () => {
  const { onChange, watch } = setup();
  watch.check();
  watch.hooksChanged(false);
  expect(onChange).toHaveBeenCalledWith(null);
  await Promise.resolve();
  expect(onChange).toHaveBeenCalledTimes(1);
});

it("훅을 켜면 즉시 확인하고 확인 중 요청은 한 번만 더 처리한다", async () => {
  const { codexHooksPending, watch } = setup();
  watch.check();
  await Promise.resolve();
  watch.hooksChanged(true);
  watch.hooksChanged(true);
  watch.hooksChanged(true);
  expect(codexHooksPending).toHaveBeenCalledTimes(2);
  await Promise.resolve();
  expect(codexHooksPending).toHaveBeenCalledTimes(3);
  await Promise.resolve();
  expect(codexHooksPending).toHaveBeenCalledTimes(3);
});

it("확인에 실패하면 이전 상태를 유지하고 다음 확인에서 다시 읽는다", async () => {
  const { codexHooksPending, onChange, watch, advance } = setup();
  watch.check();
  await Promise.resolve();
  codexHooksPending.mockRejectedValueOnce(new Error("failed"));
  advance(30_000);
  watch.check();
  await Promise.resolve();
  expect(onChange.mock.calls).toEqual([[pending]]);
  advance(30_000);
  watch.check();
  await Promise.resolve();
  expect(onChange).toHaveBeenCalledTimes(2);
});

it("감시 종료 뒤 도착한 답과 대기 중 요청을 버린다", async () => {
  const { codexHooksPending, onChange, watch } = setup();
  watch.check();
  watch.hooksChanged(true);
  watch.stop();
  await Promise.resolve();
  expect(onChange).not.toHaveBeenCalled();
  expect(codexHooksPending).toHaveBeenCalledTimes(1);
});

it("새로 고침은 간격을 무시하고 바로 확인하며 끝나면 풀린다", async () => {
  const { codexHooksPending, onChange, watch } = setup();
  watch.check();
  await Promise.resolve();
  const done = watch.refresh();
  expect(codexHooksPending).toHaveBeenCalledTimes(2);
  await done;
  expect(onChange.mock.calls).toEqual([[pending], [pending]]);
});

it("확인 중에 새로 고침하면 그 확인 뒤에 한 번 더 확인하고 풀린다", async () => {
  const { codexHooksPending, watch } = setup();
  let resolveFirst!: (value: HooksPending) => void;
  codexHooksPending.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }));
  watch.check();
  let settled = false;
  const done = watch.refresh().then(() => { settled = true; });
  await Promise.resolve();
  expect(codexHooksPending).toHaveBeenCalledTimes(1);
  expect(settled).toBe(false);
  resolveFirst(pending);
  await done;
  expect(codexHooksPending).toHaveBeenCalledTimes(2);
});

it("새로 고침 중에 훅을 끄면 답을 버리고 기다림은 풀린다", async () => {
  const { codexHooksPending, onChange, watch } = setup();
  let resolveFirst!: (value: HooksPending) => void;
  codexHooksPending.mockImplementationOnce(() => new Promise(resolve => { resolveFirst = resolve; }));
  const done = watch.refresh();
  watch.hooksChanged(false);
  expect(onChange.mock.calls).toEqual([[null]]);
  resolveFirst(pending);
  await done;
  expect(onChange.mock.calls).toEqual([[null]]);
});
