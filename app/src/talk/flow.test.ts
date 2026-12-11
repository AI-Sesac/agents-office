import { expect, it, vi } from "vitest";
import type { Confirm } from "../confirm";
import { createFlow, IDLE } from "./flow";
import type { TalkState } from "./types";

const roomId = "r";
const done = { problem: null, who: null, cards: 0 };
const card: Confirm = {
  id: "new", roomId, kind: "run", summary: "실행할까요?", detail: "flutter test",
  status: "pending", result: null, createdAt: "2026-01-01T00:00:00Z", decidedAt: null,
};

function gate<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((ok, fail) => { resolve = ok; reject = fail; });
  return { promise, resolve, reject };
}

function setup(...freshIds: string[]) {
  const idle = vi.fn(() => true);
  const stored = vi.fn((): TalkState => IDLE);
  const pendingCards = vi.fn(async (_roomId: string): Promise<Confirm[]> => []);
  const onSettled = vi.fn();
  const flow = createFlow({ idle, stored, pendingCards, onSettled });
  flow.active.add(roomId);
  if (freshIds.length) flow.fresh.set(roomId, new Set(freshIds));
  return { flow, idle, stored, pendingCards, onSettled };
}

it("hold를 모두 release한 뒤 한 번만 알린다", async () => {
  const { flow, onSettled } = setup();
  flow.hold(roomId);
  flow.hold(roomId);
  flow.release(roomId);
  await flow.quiet(roomId);
  expect(onSettled).not.toHaveBeenCalled();
  flow.release(roomId);
  await flow.quiet(roomId);
  expect(onSettled).toHaveBeenCalledExactlyOnceWith(roomId);
  expect(flow.ended(roomId)).toEqual(done);
});

it.each(["resolve", "reject"] as const)("follow가 %s로 끝날 때까지 기다린다", async (finish) => {
  const { flow, onSettled } = setup();
  const work = gate<void>();
  flow.follow(roomId, work.promise);
  await flow.quiet(roomId);
  expect(onSettled).not.toHaveBeenCalled();
  work[finish](undefined);
  await vi.waitFor(() => expect(onSettled).toHaveBeenCalledExactlyOnceWith(roomId), { interval: 1 });
  expect(flow.ended(roomId)).toEqual(done);
});

it("quiet가 다시 들어와도 카드 조회는 한 번이며 이번 흐름의 대기 카드만 센다", async () => {
  const { flow, pendingCards, onSettled } = setup("new", "later");
  const read = gate<Confirm[]>();
  pendingCards.mockReturnValueOnce(read.promise);
  const first = flow.quiet(roomId);
  await flow.quiet(roomId);
  expect(pendingCards).toHaveBeenCalledExactlyOnceWith(roomId);
  expect(onSettled).not.toHaveBeenCalled();
  read.resolve([card, { ...card, id: "later", status: "later" }, { ...card, id: "old" }]);
  await first;
  expect(onSettled).toHaveBeenCalledExactlyOnceWith(roomId);
  expect(flow.ended(roomId)).toEqual({ ...done, cards: 1 });
});

it("카드를 읽는 중 값이 같은 새 상태가 생겨도 다시 조회한다", async () => {
  const { flow, stored, pendingCards, onSettled } = setup(card.id);
  const first = gate<Confirm[]>();
  const second = gate<Confirm[]>();
  pendingCards.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
  const settling = flow.quiet(roomId);
  stored.mockReturnValue({ ...IDLE });
  first.resolve([card]);
  await settling;
  expect(pendingCards).toHaveBeenCalledTimes(2);
  expect(onSettled).not.toHaveBeenCalled();
  second.resolve([]);
  await vi.waitFor(() => expect(onSettled).toHaveBeenCalledExactlyOnceWith(roomId), { interval: 1 });
  expect(flow.ended(roomId)).toEqual(done);
});

it("카드를 읽는 중 뒷일이 붙으면 그 일이 끝날 때까지 기다린다", async () => {
  const { flow, pendingCards, onSettled } = setup(card.id);
  const read = gate<Confirm[]>();
  pendingCards.mockReturnValueOnce(read.promise);
  const settling = flow.quiet(roomId);
  flow.hold(roomId);
  read.resolve([card]);
  await settling;
  expect(pendingCards).toHaveBeenCalledTimes(1);
  expect(onSettled).not.toHaveBeenCalled();
  flow.release(roomId);
  await vi.waitFor(() => expect(onSettled).toHaveBeenCalledExactlyOnceWith(roomId), { interval: 1 });
  expect(pendingCards).toHaveBeenCalledTimes(2);
});

it("카드를 읽고 돌아왔을 때 방이 바쁘면 알림을 미룬다", async () => {
  const { flow, idle, pendingCards, onSettled } = setup(card.id);
  const read = gate<Confirm[]>();
  pendingCards.mockReturnValueOnce(read.promise);
  const settling = flow.quiet(roomId);
  idle.mockReturnValue(false);
  read.resolve([card]);
  await settling;
  expect(onSettled).not.toHaveBeenCalled();
  expect(pendingCards).toHaveBeenCalledTimes(1);
  idle.mockReturnValue(true);
  await flow.quiet(roomId);
  expect(pendingCards).toHaveBeenCalledTimes(2);
  expect(onSettled).toHaveBeenCalledExactlyOnceWith(roomId);
});

it("카드를 읽는 중 사용자가 멈추면 알림을 건너뛰고 종료 기록을 지운다", async () => {
  const { flow, pendingCards, onSettled } = setup();
  await flow.quiet(roomId);
  expect(flow.ended(roomId)).toEqual(done);
  onSettled.mockClear();
  flow.active.add(roomId);
  flow.fresh.set(roomId, new Set([card.id]));
  const read = gate<Confirm[]>();
  pendingCards.mockReturnValueOnce(read.promise);
  const settling = flow.quiet(roomId);
  flow.byUser.add(roomId);
  read.resolve([card]);
  await settling;
  expect(pendingCards).toHaveBeenCalledTimes(1);
  expect(onSettled).not.toHaveBeenCalled();
  expect(flow.ended(roomId)).toBeNull();
  expect(flow.active.has(roomId)).toBe(false);
  expect(flow.byUser.has(roomId)).toBe(false);
  expect(flow.fresh.has(roomId)).toBe(false);
});
