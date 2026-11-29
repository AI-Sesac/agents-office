/**
 * 오피스의 자리. 오피스는 한 번에 방 하나를 그린다. (docs/기획서.md 7.2)
 * 역할마다 책상 하나가 있다. AI가 하나뿐이어도 역할마다 대화를 따로 이어가므로(방, AI, 역할마다 세션 하나), 로봇도 역할마다 하나씩 앉는다.
 * 그림과 따로 떼어 둔 순수 계산이다.
 */
import { ROLES, type Ai, type Role } from "../roles";
import type { Room } from "../rooms";

/** 자리의 상태. 일하는 중, 대기, 꺼짐(그 AI를 지금 쓸 수 없다). */
export type SeatState = "working" | "idle" | "off";
/** 역할 하나의 자리. ai는 그 역할을 맡은 AI, x는 방의 가운데에서 본 책상의 자리다. */
export type Seat = { role: Role; ai: Ai; state: SeatState; x: number };

/** 책상 사이의 간격. */
export const SEAT_GAP = 1.4;

/** usable은 지금 쓸 수 있는 AI, working은 이 방에서 지금 답하고 있는 역할이다. */
export function seatsOf(room: Room, usable: Ai[], working: { role: Role } | null): Seat[] {
  return ROLES.map((role, n) => {
    const ai = room.roles[role];
    return { role, ai, state: working?.role === role ? "working" : usable.includes(ai) ? "idle" : "off", x: (n - (ROLES.length - 1) / 2) * SEAT_GAP };
  });
}

/**
 * 방의 생김새. 색, 쉬는 자리, 벽 장식, 창, 바닥, 구석의 소품을 따로 고른다. 곱하면 3,456가지다.
 * 책상과 로봇의 자리는 모든 방에서 같다(AI의 상태를 찾는 자리가 바뀌지 않게).
 */
export const LOOKS = { color: 6, lounge: 4, wall: 4, window: 3, floor: 3, prop: 4 };
export type Look = Record<keyof typeof LOOKS, number>;

/** 방의 id로 생김새를 정한다. 다시 열어도 같은 방이 나온다. */
export function lookOf(roomId: string): Look {
  // FNV-1a. 비슷한 id도 고르게 흩어진다.
  let h = 0x811c9dc5;
  for (let i = 0; i < roomId.length; i++) h = Math.imul(h ^ roomId.charCodeAt(i), 0x01000193) >>> 0;
  // 섞은 값을 요소마다 나눠 쓴다. 모두 곱해도 32비트 안이다.
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  const look = {} as Look;
  for (const key of Object.keys(LOOKS) as (keyof typeof LOOKS)[]) {
    look[key] = h % LOOKS[key];
    h = Math.floor(h / LOOKS[key]);
  }
  return look;
}
