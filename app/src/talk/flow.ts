import type { Confirm } from "../confirm";
import type { Ended, TalkState } from "./types";

export const IDLE: TalkState = { live: null, work: null, problem: null };

export function createFlow({ idle, stored, pendingCards, onSettled, onPending }: {
  idle: (roomId: string) => boolean;
  stored: (roomId: string) => TalkState | undefined;
  pendingCards: (roomId: string) => Promise<Confirm[]>;
  onPending?: (roomId: string) => void;
  onSettled: (roomId: string) => void;
}) {
  const active = new Set<string>();
  const tails = new Map<string, number>();
  const byUser = new Set<string>();
  const fresh = new Map<string, Set<string>>();
  const endings = new Map<string, Ended>();

  function hold(roomId: string) {
    const count = tails.get(roomId) ?? 0;
    tails.set(roomId, count + 1);
    if (!count) onPending?.(roomId);
  }
  function release(roomId: string): void {
    const count = (tails.get(roomId) ?? 1) - 1;
    if (count) tails.set(roomId, count);
    else {
      tails.delete(roomId);
      onPending?.(roomId);
    }
    void quiet(roomId);
  }
  function follow(roomId: string, work: Promise<unknown>): void {
    hold(roomId);
    void work.catch(() => {}).finally(() => release(roomId));
  }

  /** 흐름에 딸린 일과 이번에 생긴 확인 카드의 상태를 모두 확인한 뒤 한 번 알린다. */
  async function quiet(roomId: string): Promise<void> {
    if (!active.has(roomId) || tails.has(roomId) || !idle(roomId)) return;
    if (byUser.delete(roomId)) {
      active.delete(roomId);
      fresh.delete(roomId);
      endings.delete(roomId);
      return;
    }

    const state = stored(roomId) ?? IDLE;
    const ids = fresh.get(roomId);
    let cards = 0;
    if (ids?.size) {
      hold(roomId);
      const pending = await pendingCards(roomId).catch(() => []);
      cards = pending.filter((card) => card.status === "pending" && ids.has(card.id)).length;
      if (tails.get(roomId) !== 1 || stored(roomId) !== state || byUser.has(roomId) || !idle(roomId)) {
        release(roomId);
        return;
      }
      tails.delete(roomId);
      onPending?.(roomId);
    }
    active.delete(roomId);
    fresh.delete(roomId);
    endings.set(roomId, { problem: state.problem, who: state.problem ? state.who ?? null : null, cards });
    onSettled(roomId);
  }

  return {
    pending: (roomId: string) => tails.has(roomId),
    active, byUser, fresh, hold, release, follow, quiet,
    ended: (roomId: string): Ended | null => endings.get(roomId) ?? null,
  };
}
