import { describe, expect, it } from "vitest";
import { type Ai, type Role } from "../roles";
import { oldLevels, oldRoles } from "../testkit";
import type { Room } from "../rooms";
import { LOOKS, SEAT_GAP, STATE_NAME, lookOf, seatsOf, spokeAfterUser, statesOf } from "./layout";

const room = (id: string, ais: Ai[]): Room => ({ id, topic: `방 ${id}`, folder: `/b/${id}`, createdAt: "t", ais, roles: oldRoles(ais), levels: oldLevels(), last: null });

describe("오피스의 자리", () => {
  it("역할마다 책상 하나. AI가 하나뿐이어도 네 자리다", () => {
    const r = room("a", ["claude"]);
    const one = seatsOf(r, statesOf(r, ["claude"], null, []));
    expect(one.map((s) => [s.role, s.ai])).toEqual([["lead", "claude"], ["design", "claude"], ["build", "claude"], ["review", "claude"]]);
    expect(one.map((s) => s.x)).toEqual([-1.5 * SEAT_GAP, -0.5 * SEAT_GAP, 0.5 * SEAT_GAP, 1.5 * SEAT_GAP]);
    const r2 = room("a", ["claude", "codex"]);
    expect(seatsOf(r2, statesOf(r2, ["claude", "codex"], null, [])).map((s) => s.ai)).toEqual(["claude", "claude", "codex", "claude"]);
  });

  it("상태: 진행 중, 완료, 대기, 슬립, 꺼짐", () => {
    const r = room("a", ["claude", "codex"]);
    const all: Ai[] = ["claude", "codex"];
    // 돌고 있는 일이 없고 아무도 나서지 않았으면 모두 슬립.
    expect(Object.values(statesOf(r, all, null, []))).toEqual(["sleep", "sleep", "sleep", "sleep"]);
    // 팀장이 넘기고 만들기가 일하는 중: 팀장은 완료, 나머지는 차례를 기다린다.
    expect(statesOf(r, all, { role: "build" }, ["lead"])).toEqual({ lead: "done", design: "waiting", build: "working", review: "waiting" });
    // 다시 팀장 차례가 오면 팀장은 진행 중이다.
    expect(statesOf(r, all, { role: "lead" }, ["lead", "build", "review"])).toEqual({ lead: "working", design: "waiting", build: "done", review: "done" });
    // 일이 끝나면 나선 역할은 완료, 나서지 않은 역할은 슬립.
    expect(statesOf(r, all, null, ["lead", "build", "review"])).toEqual({ lead: "done", design: "sleep", build: "done", review: "done" });
    // 쓸 수 없는 AI의 역할은 꺼짐.
    expect(statesOf(r, ["claude"], { role: "lead" }, [])).toEqual({ lead: "working", design: "waiting", build: "off", review: "waiting" });
    expect(Object.keys(STATE_NAME).sort()).toEqual(["done", "off", "sleep", "waiting", "working"]);
  });

  it("1:1 방은 자리가 하나다. 답이 있으면 완료다", () => {
    const r: Room = { ...room("a", ["codex"]), mode: "solo" };
    const seats = (working: { role: Role } | null, spoke: Role[]) => seatsOf(r, statesOf(r, ["codex"], working, spoke)).map((s) => [s.role, s.ai, s.state, s.x]);
    expect(seats(null, [])).toEqual([["lead", "codex", "sleep", 0]]);
    expect(seats({ role: "lead" }, [])).toEqual([["lead", "codex", "working", 0]]);
    // 1:1 방의 말에는 역할이 없다. 답이 있으면 그 자리의 몫으로 친다.
    expect(seats(null, spokeAfterUser([{ author: "user", role: null }, { author: "ai", role: null }]))).toEqual([["lead", "codex", "done", 0]]);
  });

  it("마지막 사용자의 말 뒤에 답한 역할을 뽑는다", () => {
    const m = (author: "user" | "ai", role: Role | null = null) => ({ author, role });
    expect(spokeAfterUser([])).toEqual([]);
    expect(spokeAfterUser([m("user"), m("ai", "lead"), m("ai", "build"), m("ai", "lead")])).toEqual(["lead", "build"]);
    expect(spokeAfterUser([m("user"), m("ai", "lead"), m("user")])).toEqual([]);
    expect(spokeAfterUser([m("ai", "lead")])).toEqual(["lead"]);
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
