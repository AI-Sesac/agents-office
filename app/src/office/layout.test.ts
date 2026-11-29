import { describe, expect, it } from "vitest";
import { recommendLevels, recommendRoles, type Ai } from "../roles";
import type { Room } from "../rooms";
import { LOOKS, SEAT_GAP, lookOf, seatsOf } from "./layout";

const room = (id: string, ais: Ai[]): Room => ({ id, topic: `방 ${id}`, folder: `/b/${id}`, createdAt: "t", ais, roles: recommendRoles(ais), levels: recommendLevels(), last: null });

describe("오피스의 자리", () => {
  it("켠 AI마다 책상 하나, 방의 가운데에 맞춰 나란히 놓인다", () => {
    const seats = seatsOf(room("a", ["claude", "codex", "gemini"]), ["claude"], null);
    expect(seats.map((s) => [s.ai, s.x])).toEqual([["claude", -SEAT_GAP], ["codex", 0], ["gemini", SEAT_GAP]]);
    expect(seatsOf(room("a", ["codex"]), [], null).map((s) => s.x)).toEqual([0]);
    expect(seatsOf(room("a", ["claude", "gemini"]), [], null).map((s) => s.x)).toEqual([-SEAT_GAP / 2, SEAT_GAP / 2]);
  });

  it("답하고 있으면 일하는 중, 쓸 수 있으면 대기, 아니면 꺼짐", () => {
    const seats = seatsOf(room("a", ["claude", "codex", "gemini"]), ["claude", "codex"], { ai: "codex", role: "build" });
    expect(seats.map((s) => [s.state, s.role])).toEqual([["idle", null], ["working", "build"], ["off", null]]);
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
