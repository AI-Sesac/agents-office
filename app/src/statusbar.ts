import { AI_NAME, ROLE_NAME, type Ai, type Role } from "./roles";
import { PROBLEM_NAME } from "./notify";
import type { Problem } from "./talk";

export type RoomBrief = { work: string | null; cards: string | null; problem: string | null };
const NONE: RoomBrief = { work: null, cards: null, problem: null };

/** 하단 상태 줄 왼쪽(펼침): 지금 방의 상태. 쉬는 방, 샘플 방, 방 없음은 모두 null. */
export function roomBrief(a: {
  room: { solo: boolean; sample: boolean } | null;
  busy: { ai: Ai; role: Role } | null;
  problem: Problem | null;
  waiting: number;
}): RoomBrief {
  if (!a.room || a.room.sample) return NONE;
  const who = a.busy && (a.room.solo ? AI_NAME[a.busy.ai] : `${ROLE_NAME[a.busy.role]}(${AI_NAME[a.busy.ai]})`);
  return {
    work: who ? `${who} 작업 중` : null,
    cards: a.waiting > 0 ? `확인 대기 ${a.waiting}` : null,
    problem: !a.busy && a.problem ? PROBLEM_NAME[a.problem] : null,
  };
}

/** 다른 방 칩의 글. tail은 좁은 상태 줄에서 숨긴다. */
export const othersBrief = (n: number) => ({ head: `다른 방 ${n}개`, tail: " 실행 중" });
