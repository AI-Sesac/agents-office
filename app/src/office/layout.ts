import { tr } from "../i18n/lang";
/**
 * 오피스의 자리. 오피스는 한 번에 방 하나를 그린다. (docs/기획서.md 7.2)
 * 역할마다 책상 하나가 있다. AI가 하나뿐이어도 역할마다 대화를 따로 이어가므로(방, AI, 역할마다 세션 하나), 로봇도 역할마다 하나씩 앉는다.
 * 그림과 따로 떼어 둔 순수 계산이다.
 */
import { ROLES, type Ai, type Role } from "../roles";
import type { Room } from "../rooms";

/**
 * 자리의 상태.
 * - working(진행 중): 지금 답하고 있다.
 * - done(완료): 이번 일에서 제 몫을 마쳤다.
 * - waiting(대기): 일이 돌고 있고, 제 차례를 기다린다.
 * - sleep(슬립): 돌고 있는 일이 없고, 지난 일에도 나서지 않았다.
 * - off(꺼짐): 그 AI를 지금 쓸 수 없다.
 */
export type SeatState = "working" | "done" | "waiting" | "sleep" | "off";
/** 화면에 적는 상태 이름. */
export const STATE_NAME: Record<SeatState, string> = {
  get working() { return tr().seat.working; },
  get done() { return tr().seat.done; },
  get waiting() { return tr().seat.waiting; },
  get sleep() { return tr().seat.sleep; },
  get off() { return tr().seat.off; },
};
/** 역할 하나의 자리. ai는 그 역할을 맡은 AI, x는 방의 가운데에서 본 책상의 자리다. */
export type Seat = { role: Role; ai: Ai; state: SeatState; x: number };

/** 책상 사이의 간격. */
export const SEAT_GAP = 1.4;

/** 역할마다의 상태. usable은 지금 쓸 수 있는 AI, working은 지금 답하고 있는 역할, spoke는 마지막 사용자의 말 뒤에 답을 남긴 역할이다. */
export function statesOf(room: Room, usable: Ai[], working: { role: Role } | null | ({ role: Role } | null)[], spoke: Role[]): Record<Role, SeatState> {
  // 팀장과 작업이 함께 돌 수 있어 일하는 역할은 여럿일 수 있다.
  const now = [working].flat().filter((w): w is { role: Role } => !!w);
  const state = (role: Role): SeatState =>
    !usable.includes(room.roles[role]) ? "off" : now.some((w) => w.role === role) ? "working" : spoke.includes(role) ? "done" : now.length ? "waiting" : "sleep";
  return Object.fromEntries(ROLES.map((role) => [role, state(role)])) as Record<Role, SeatState>;
}

/** 마지막 사용자의 말 뒤에 답을 남긴 역할. 그 일에서 제 몫을 마친 역할이다. 1:1 방의 말에는 역할이 없어, 답이 있으면 팀장의 자리로 친다. */
export function spokeAfterUser(messages: { author: "user" | "ai" | "app"; role: Role | null }[]): Role[] {
  const from = messages.map((m) => m.author).lastIndexOf("user");
  return [...new Set(messages.slice(from + 1).flatMap((m) => (m.author === "ai" ? [m.role ?? "lead"] : [])))];
}

/** 자리. 팀은 역할마다 하나, 1:1 방은 그 AI의 자리 하나(팀장의 자리를 쓴다). */
export function seatsOf(room: Room, states: Record<Role, SeatState>): Seat[] {
  const roles: Role[] = room.mode === "solo" ? ["lead"] : ROLES;
  return roles.map((role, n) => ({ role, ai: room.roles[role], state: states[role], x: (n - (roles.length - 1) / 2) * SEAT_GAP }));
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
