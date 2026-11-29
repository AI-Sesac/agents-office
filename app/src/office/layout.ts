/**
 * 오피스의 자리. 오피스는 한 번에 방 하나를 그린다. 그 방에 켠 AI마다 책상 하나가 있다. (docs/기획서.md 7.2)
 * 그림과 따로 떼어 둔 순수 계산이다.
 */
import type { Ai, Role } from "../roles";
import type { Room } from "../rooms";

/** 자리의 상태. 일하는 중, 대기, 꺼짐(그 AI를 지금 쓸 수 없다). */
export type SeatState = "working" | "idle" | "off";
/** x는 방의 가운데에서 본 책상의 자리다. */
export type Seat = { ai: Ai; state: SeatState; role: Role | null; x: number };

/** 책상 사이의 간격. */
export const SEAT_GAP = 1.5;

/** usable은 지금 쓸 수 있는 AI, working은 이 방에서 지금 답하고 있는 AI와 역할이다. */
export function seatsOf(room: Room, usable: Ai[], working: { ai: Ai; role: Role } | null): Seat[] {
  return room.ais.map((ai, n) => {
    const busy = working?.ai === ai;
    return { ai, state: busy ? "working" : usable.includes(ai) ? "idle" : "off", role: busy ? working!.role : null, x: (n - (room.ais.length - 1) / 2) * SEAT_GAP };
  });
}

/** 방마다 분위기가 다르다. 방의 id로 정해 두어 다시 열어도 같다. */
export function themeOf(roomId: string, count: number): number {
  let h = 0;
  for (const ch of roomId) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return h % count;
}
