import { expect, it } from "vitest";
import { PROBLEM_NAME } from "./notify";
import { AIS, ROLES } from "./roles";
import { othersBrief, roomBrief } from "./statusbar";
import type { Problem } from "./talk";
import { aiBrief, type Usage } from "./usage";

const team = { solo: false, sample: false };
const solo = { solo: true, sample: false };
const busy = { ai: "codex", role: "build" } as const;
const idle = { room: team, busy: null, problem: null, waiting: 0 };
const none = { work: null, cards: null, problem: null };

it("방 없음, 샘플 방, 쉬는 방은 빈 상태를 보인다", () => {
  expect(roomBrief(idle)).toEqual(none);
  for (const room of [null, { solo: false, sample: true }]) {
    expect(roomBrief({ room, busy, problem: "limit", waiting: 2 })).toEqual(none);
  }
});

it("팀 작업에는 역할을 붙이고 확인 대기를 함께 표시한다", () => {
  expect(roomBrief({ ...idle, busy, waiting: 2, problem: "limit" }))
    .toEqual({ work: "만들기(코덱스) 작업 중", cards: "확인 대기 2", problem: null });
  expect(roomBrief({ ...idle, room: solo, busy: { ai: "claude", role: "lead" } }))
    .toEqual({ work: "클로드 작업 중", cards: null, problem: null });
});

it("쉬는 방의 확인 대기와 문제를 각각 표시한다", () => {
  expect(roomBrief({ ...idle, waiting: 2, problem: "limit" }))
    .toEqual({ work: null, cards: "확인 대기 2", problem: "한도 초과" });
});

it("다른 방 칩의 두 조각을 합치면 예전 글과 같다", () => {
  const { head, tail } = othersBrief(2);
  expect(head + tail).toBe("다른 방 2개 실행 중");
});

it("방과 AI의 상태 줄에는 가운뎃점과 줄표가 없다", () => {
  const usage: Usage = { plan: null, windows: [{ label: "주간", used: 42, resetsAt: 60_000 }] };
  const full: Usage = { plan: null, windows: [{ label: "5시간", used: 100, resetsAt: null }] };
  const copy: string[] = [];
  for (const ai of AIS) {
    for (const role of ROLES) copy.push(roomBrief({ ...idle, busy: { ai, role } }).work!);
    copy.push(roomBrief({ ...idle, room: solo, busy: { ai, role: "lead" } }).work!);
    for (const [status, value] of [
      [undefined, undefined], ["ok", undefined], ["ok", null], ["ok", { plan: null, windows: [] } as Usage],
      ["ok", usage], ["ok", full], ["login", null], ["missing", null],
    ] as const) {
      const brief = aiBrief(ai, status, value, 0);
      copy.push(brief.label, brief.title);
    }
  }
  for (const problem of Object.keys(PROBLEM_NAME) as Problem[]) copy.push(roomBrief({ ...idle, problem }).problem!);
  for (const n of [1, 2, 3]) {
    const { head, tail } = othersBrief(n);
    copy.push(head + tail);
  }
  for (const text of copy) expect(text).not.toMatch(/[·—]/u);
});

it("훅 실패를 상태 줄에 표시한다", () => {
  expect(roomBrief({ ...idle, problem: "hook" }).problem).toBe("훅 실패");
});

it("MCP 서버 확인 실패와 시간 초과를 구분한다", () => {
  expect(roomBrief({ ...idle, problem: "mcp" }).problem).toBe("MCP 서버 확인 실패");
  expect(roomBrief({ ...idle, problem: "mcpTimeout" }).problem).toBe("MCP 서버 확인 시간 초과");
});
