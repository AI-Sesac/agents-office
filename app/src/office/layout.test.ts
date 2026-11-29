import { describe, expect, it } from "vitest";
import { recommendLevels, recommendRoles, type Ai } from "../roles";
import type { Room } from "../rooms";
import { LOOKS, SEAT_GAP, lookOf, seatsOf } from "./layout";

const room = (id: string, ais: Ai[]): Room => ({ id, topic: `방 ${id}`, folder: `/b/${id}`, createdAt: "t", ais, roles: recommendRoles(ais), levels: recommendLevels(), last: null });

describe("오피스의 자리", () => {
  it("역할마다 책상 하나. AI가 하나뿐이어도 네 자리다", () => {
    const one = seatsOf(room("a", ["claude"]), ["claude"], null);
    expect(one.map((s) => [s.role, s.ai])).toEqual([["lead", "claude"], ["design", "claude"], ["build", "claude"], ["review", "claude"]]);
    expect(one.map((s) => s.x)).toEqual([-1.5 * SEAT_GAP, -0.5 * SEAT_GAP, 0.5 * SEAT_GAP, 1.5 * SEAT_GAP]);
    const two = seatsOf(room("a", ["claude", "codex"]), ["claude", "codex"], null);
    expect(two.map((s) => s.ai)).toEqual(["claude", "claude", "codex", "claude"]);
  });

  it("답하고 있는 역할만 일하는 중, 쓸 수 있으면 대기, 아니면 꺼짐", () => {
    // 같은 AI가 여러 역할을 맡아도 지금 답하는 역할의 자리만 일한다.
    const seats = seatsOf(room("a", ["claude", "codex"]), ["claude"], { role: "review" });
    expect(seats.map((s) => [s.role, s.state])).toEqual([["lead", "idle"], ["design", "idle"], ["build", "off"], ["review", "working"]]);
  });

  it("방의 생김새는 id로 정해져 다시 열어도 같고, 요소마다 고르게 나뉜다", () => {
    expect(lookOf("abc")).toEqual(lookOf("abc"));
    const ids = Array.from({ length: 600 }, () => crypto.randomUUID());
    const looks = ids.map(lookOf);
    for (const key of Object.keys(LOOKS) as (keyof typeof LOOKS)[]) {
      const seen = new Set(looks.map((l) => l[key]));
      expect([key, seen.size]).toEqual([key, LOOKS[key]]);
      expect([...seen].every((n) => Number.isInteger(n) && n >= 0 && n < LOOKS[key])).toBe(true);
    }
    // 방이 수백 개여도 거의 겹치지 않는다.
    expect(new Set(looks.map((l) => JSON.stringify(l))).size).toBeGreaterThan(520);
    expect(Object.values(LOOKS).reduce((a, b) => a * b)).toBe(3456);
  });
});
