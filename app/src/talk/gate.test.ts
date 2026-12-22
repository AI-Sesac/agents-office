import { afterEach, describe, expect, it, vi } from "vitest";
import { memoryBackend, type FakeCli } from "../backend";
import { EMPTY, type Catalog } from "../models";
import { fill, fixLevel, fixModel, newChoice, newTeam, type Known, type Mode, type Task } from "../recommend";
import type { Ai, Team } from "../roles";
import type { Room } from "../rooms";
import { createTalk } from "../talk";
import { CATALOG, oldLevels, oldRoles } from "../testkit";

// 모두 가짜 CLI다. 실제 AI를 부르지 않는다.
type Run = Parameters<FakeCli>[0];
const ALL: Ai[] = ["claude", "codex", "gemini"];
const HANDOFF = '<handoff to="build">인사 파일을 만든다</handoff>만들기에 넘깁니다.';
const PASS = "확인했습니다.\n<verdict>pass</verdict>";

const opt = (run: Run, name: string) => (run.args.includes(name) ? run.args[run.args.indexOf(name) + 1] : null);
/** 실제로 넘긴 AI, 모델, 추론 수준. */
const sent = (run: Run) => (run.codexTurn ? `codex ${run.codexTurn.model} ${run.codexTurn.level}` : `${run.cmd} ${opt(run, "--model")} ${opt(run, "--effort")}`);

/** 그 AI의 출력 모양으로 답한다. */
const say = (run: Run, out: (line: string) => void, text: string, id: string) => {
  if (run.cmd === "codex") {
    out(JSON.stringify({ type: "thread.started", thread_id: id }));
    out(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text } }));
    out(JSON.stringify({ type: "turn.completed" }));
  } else if (run.cmd === "agy") {
    out(JSON.stringify({ event: "init", conversation_id: id }));
    out(JSON.stringify({ event: "result", result: { conversation_id: id, status: "SUCCESS", response: text } }));
  } else {
    out(JSON.stringify({ type: "system", subtype: "init", session_id: id }));
    out(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text }] } }));
    out(JSON.stringify({ type: "result", is_error: false, result: text }));
  }
};
const replies = (texts: string[]): FakeCli => {
  let n = 0;
  return async (run, out) => {
    if (run.cmd === "sh") return;
    // 이어 가는 대화는 실제 AI처럼 같은 대화 id로 답한다.
    const resumed = run.codexTurn ? run.codexTurn.resume : opt(run, "--resume") ?? opt(run, "--conversation");
    say(run, out, texts[n] ?? "네", resumed ?? `s-${n}`);
    n++;
  };
};
const refuse = (run: Run, out: (line: string) => void) => {
  out(JSON.stringify(run.cmd === "codex" ? { type: "error", message: "The 'x' model is not supported when using Codex with a ChatGPT account." } : { type: "assistant", error: "model_not_found", message: { content: [] } }));
  throw "exit:1:";
};

const roomOf = (team: Team, mode: "team" | "solo" = "team", id = "r"): Room => ({ ...team, id, topic: id, folder: `/b/${id}`, createdAt: "t", last: null, mode });
const picked = (ais: Ai[], solo = false, mode: Mode = "auto", task: Task | null = null) => fill(newTeam(ais, { ...newChoice(mode), task }), solo, CATALOG);

async function setup(cli: FakeCli, rooms: Room[], known: Known = {}, catalog: Catalog = CATALOG) {
  const backend = memoryBackend(cli);
  for (const room of rooms) await backend.createRoom(room);
  const list = { now: catalog };
  const talk = createTalk(backend, () => {}, async () => list.now, undefined, 0, () => known);
  const asked = async (id = "r") => {
    await vi.waitFor(() => expect(talk.approvals(id)).toHaveLength(1), { interval: 1 });
    return talk.approvals(id)[0];
  };
  const saved = async (id = "r") => (await backend.listRooms()).find((r) => r.id === id)!;
  return { backend, talk, asked, saved, list };
}

afterEach(() => vi.unstubAllGlobals());

describe("다른 회사로 자료 보내기", () => {
  it("승인 전에는 받는 AI를 띄우지 않는다. 이어질 단계를 한 번에 보이고, 승인하면 추천한 AI, 모델, 추론 수준으로 돈다", async () => {
    const room = roomOf(picked(ALL));
    const { backend, talk, asked } = await setup(replies([HANDOFF, "만들었습니다.", PASS, "끝났습니다."]), [room]);
    const saying = talk.say(room, "인사 파일");
    const ask = await asked();
    expect(backend.runs.map(sent)).toEqual(["codex gpt-6.3-astra high"]);
    expect(ask).toMatchObject({ kind: "send", routes: [
      { from: ["codex", "gemini"], ai: "claude", role: "build", model: "claude-opus-5-6" },
      { from: ["claude", "codex"], ai: "gemini", role: "review", model: "gemini-4-hydrogen-high" },
      { from: ["claude", "gemini"], ai: "codex", role: "lead", model: "gpt-6.3-astra" },
    ] });
    await new Promise((ok) => setTimeout(ok, 20));
    expect(backend.runs).toHaveLength(1);
    talk.answer("r", ask.id, true);
    await saying;
    expect(backend.runs.map(sent)).toEqual(["codex gpt-6.3-astra high", "claude claude-opus-5-6 high", "agy gemini-4-hydrogen-high high", "codex gpt-6.3-astra high"]);
    expect(talk.approvals("r")).toEqual([]);
    expect(talk.state("r").problem).toBeNull();
  });

  it("취소하면 보내지 않고 보류한다. 다시를 누르면 다시 묻는다", async () => {
    const room = roomOf(picked(ALL));
    const { backend, talk, asked } = await setup(replies([HANDOFF, "만들었습니다.", PASS]), [room]);
    const saying = talk.say(room, "인사 파일");
    talk.answer("r", (await asked()).id, false);
    await saying;
    expect(backend.runs).toHaveLength(1);
    expect(talk.state("r")).toMatchObject({ live: null, work: null, problem: "held" });
    const again = talk.retry(room);
    const ask = await asked();
    expect(backend.runs).toHaveLength(1);
    talk.answer("r", ask.id, true);
    await again;
    expect(backend.runs).toHaveLength(4);
  });

  it("승인은 그 작업에서만 통한다. 다음 말로 시작한 작업은 다시 묻는다", async () => {
    const room = roomOf(picked(ALL));
    const { backend, talk, asked } = await setup(replies([HANDOFF, "만들었습니다.", PASS, "끝", HANDOFF, "만들었습니다.", PASS, "끝"]), [room]);
    const first = talk.say(room, "인사 파일");
    const one = await asked();
    talk.answer("r", one.id, true);
    await first;
    const second = talk.say(room, "하나 더");
    const two = await asked();
    expect(two.id).not.toBe(one.id);
    expect(backend.runs).toHaveLength(5);
    // 끝난 확인의 답은 아무 일도 하지 않는다.
    talk.answer("r", one.id, true);
    expect(talk.approvals("r")).toHaveLength(1);
    talk.answer("r", two.id, true);
    await second;
    expect(backend.runs).toHaveLength(8);
  });

  it("고친 뒤 재검토까지 같은 승인으로 돈다", async () => {
    const room = roomOf(picked(ALL));
    const { backend, talk, asked } = await setup(replies([HANDOFF, "만들었습니다.", "빠졌습니다.\n<verdict>fix</verdict>", "고쳤습니다.", PASS, "끝"]), [room]);
    const saying = talk.say(room, "인사 파일");
    talk.answer("r", (await asked()).id, true);
    await saying;
    expect(backend.runs.map((r) => r.cmd)).toEqual(["codex", "claude", "agy", "claude", "agy", "codex"]);
  });

  it("한 회사만 쓰는 방은 묻지 않는다", async () => {
    const room = roomOf(picked(["claude"]));
    const { backend, talk } = await setup(replies([HANDOFF, "만들었습니다.", PASS, "끝"]), [room]);
    await talk.say(room, "인사 파일");
    expect(backend.runs.map(sent)).toEqual(["claude claude-opus-5-6 high", "claude claude-sonnet-5-6 high", "claude claude-opus-5-6 high", "claude claude-opus-5-6 high"]);
  });

  it("추천 방식이 없는 방도 다른 회사로 보내기 전에 묻는다. 배정은 그대로다", async () => {
    const room = roomOf({ ais: ["claude", "codex"], roles: oldRoles(["claude", "codex"]), levels: oldLevels() });
    const { backend, talk, asked, saved } = await setup(replies([HANDOFF, "만들었습니다.", PASS, "끝"]), [room]);
    const before = await saved();
    const saying = talk.say(room, "파이썬 스크립트를 짜 줘");
    const ask = await asked();
    expect(backend.runs.map(sent)).toEqual(["claude claude-opus-5-5 high"]);
    talk.answer("r", ask.id, true);
    await saying;
    expect(backend.runs.map(sent)).toEqual(["claude claude-opus-5-5 high", "codex gpt-6.2-sol medium", "claude claude-opus-5-5 high", "claude claude-opus-5-5 high"]);
    const after = await saved();
    expect([after.roles, after.levels, after.models, after.choice]).toEqual([before.roles, before.levels, before.models, before.choice]);
  });

  it("멈추면 확인이 사라지고 보내지 않는다. 다른 방의 답은 통하지 않는다", async () => {
    const [a, b] = [roomOf(picked(ALL), "team", "a"), roomOf(picked(ALL), "team", "b")];
    const { backend, talk, asked } = await setup(replies([HANDOFF, HANDOFF]), [a, b]);
    const [one, two] = [talk.say(a, "하나"), talk.say(b, "둘")];
    const [askA, askB] = [await asked("a"), await asked("b")];
    talk.answer("b", askA.id, true);
    expect([talk.approvals("a").length, talk.approvals("b").length]).toEqual([1, 1]);
    await talk.stop("a");
    await one;
    expect([talk.approvals("a"), talk.state("a").problem, talk.isBusy("a")]).toEqual([[], null, false]);
    expect(talk.approvals("b").map((x) => x.id)).toEqual([askB.id]);
    expect(backend.runs).toHaveLength(2);
    await talk.stop("b");
    await two;
    expect(backend.runs).toHaveLength(2);
  });
});

describe("<task>로 감싼 지시를 되물은 뒤", () => {
  const BARE = "<task>\n[사용자가 한 말]\n인사 파일\n</task>";
  const team: Team = { ais: ["claude", "codex"], roles: oldRoles(["claude", "codex"]), levels: oldLevels() };
  it.each([true, false])("다른 회사의 만들기에 보내기 전에 그대로 확인을 받는다 (승인: %s)", async (yes) => {
    const room = roomOf(team);
    const { backend, talk, asked } = await setup(replies([BARE, HANDOFF, "만들었습니다.", PASS, "끝났습니다."]), [room]);
    const saying = talk.say(room, "인사 파일");
    const ask = await asked();
    expect(ask).toMatchObject({ kind: "send" });
    expect(ask).toHaveProperty("routes.0", expect.objectContaining({ from: ["claude"], ai: "codex", role: "build" }));
    expect(backend.runs.map((r) => r.cmd)).toEqual(["claude", "claude"]);
    talk.answer("r", ask.id, yes);
    await saying;
    expect(backend.runs).toHaveLength(yes ? 5 : 2);
    expect(talk.state("r").problem).toBe(yes ? null : "held");
  });
});

describe("되묻는 사이에 팀장의 AI가 바뀌면", () => {
  const team: Team = { ais: ["claude", "codex"], roles: { lead: "claude", design: "claude", build: "claude", review: "claude" }, levels: oldLevels() };
  it.each([true, false])("새 팀장에게 앞의 답을 보내기 전에 묻고, 만들기에는 새 팀장의 글로 다시 묻는다 (승인: %s)", async (yes) => {
    let n = 0;
    const ok = replies(["제 생각을 적었습니다. 만들기에게 맡기겠습니다.\n< h >", HANDOFF, "만들었습니다.", PASS, "끝났습니다."]);
    const { backend, talk, asked } = await setup(async (run, out, c) => { if (++n === 2) refuse(run, out); await ok(run, out, c); }, [roomOf(team)]);
    const saying = talk.say(roomOf(team), "인사 파일을 만들어 줘");
    const swap = await asked();
    if (swap.kind !== "model") throw new Error("모델 확인이 아니다");
    talk.answer("r", swap.id, swap.options.findIndex((o) => o.ai === "codex"));
    await vi.waitFor(() => expect(talk.approvals("r")[0]?.kind).toBe("send"), { interval: 1 });
    const toLead = talk.approvals("r")[0];
    expect(toLead).toHaveProperty("routes.0", expect.objectContaining({ from: ["claude"], ai: "codex", role: "lead" }));
    expect(backend.runs).toHaveLength(2);
    talk.answer("r", toLead.id, yes);
    if (!yes) {
      await saying;
      expect(backend.runs).toHaveLength(2);
      expect(talk.state("r").problem).toBe("held");
      return;
    }
    // 새 팀장은 사용자의 마지막 말과 앞의 팀장의 답을 함께 받는다.
    await vi.waitFor(() => expect(talk.approvals("r")[0]).toHaveProperty("routes.0", expect.objectContaining({ from: ["codex"], ai: "claude", role: "build" })), { interval: 1 });
    expect(backend.runs[2].cmd).toBe("codex");
    expect(backend.runs[2].prompt).toContain("사용자: 인사 파일을 만들어 줘");
    expect(backend.runs[2].prompt).toContain("제 생각을 적었습니다.");
    expect(backend.runs).toHaveLength(3);
    talk.answer("r", talk.approvals("r")[0].id, false);
    await saying;
    expect(backend.runs).toHaveLength(3);
  });
});

describe("확인 카드를 쓴 AI와 자료 보내기", () => {
  type Backend = Awaited<ReturnType<typeof setup>>["backend"];
  const PLAN = '<confirm kind="plan" summary="진행할까요?">목표: 인사 파일</confirm>';
  const RUN = '<confirm kind="run" summary="시험할까요?">npm test</confirm>';
  const all = (ai: Ai): Team => ({ ais: ALL, roles: { lead: ai, design: ai, build: ai, review: ai }, levels: oldLevels() });
  const mixed: Team = { ...all("claude"), roles: { lead: "claude", design: "claude", build: "codex", review: "claude" } };
  const cardOf = async (backend: Backend) => (await backend.listConfirms("r")).at(-1)!;
  /** 자료 보내기를 물을 때마다 받아들이며 끝까지 간다. */
  const through = async (talk: ReturnType<typeof createTalk>, run: Promise<unknown>) => {
    let done = false;
    void run.finally(() => { done = true; });
    while (!done) {
      for (const a of talk.approvals("r")) talk.answer("r", a.id, true);
      await new Promise((ok) => setTimeout(ok, 1));
    }
    await run;
  };
  /** 셸의 명령은 빼고 AI를 띄운 수. */
  const calls = (backend: Backend) => backend.runs.filter((r) => r.cmd !== "sh").length;
  /** 받는 AI를 띄우기 전에 묻고, 답한 대로만 띄우는지 본다. */
  async function checks(made: Pick<Awaited<ReturnType<typeof setup>>, "backend" | "talk" | "asked">, deciding: Promise<unknown>, count: number, route: { from: Ai[]; ai: Ai; role: string }, yes: boolean) {
    const ask = await made.asked();
    expect(ask).toHaveProperty("routes.0", expect.objectContaining(route));
    await new Promise((ok) => setTimeout(ok, 20));
    expect(calls(made.backend)).toBe(count);
    made.talk.answer("r", ask.id, yes);
    await deciding;
    if (yes) expect(calls(made.backend)).toBeGreaterThan(count);
    else expect(calls(made.backend)).toBe(count);
    await vi.waitFor(() => expect(made.talk.state("r").problem).toBe(yes ? null : "held"), { interval: 1 });
  }

  it.each([true, false])("만들기가 낸 실행 카드의 결과를 다른 회사의 팀장에게 건네기 전에 묻는다 (승인: %s)", async (yes) => {
    const made = await setup(replies([HANDOFF, `만들었습니다.\n${RUN}`, PASS, "끝났습니다."]), [roomOf(mixed)]);
    await through(made.talk, made.talk.say(roomOf(mixed), "인사 파일"));
    const card = await cardOf(made.backend);
    expect(card.ai).toBe("codex");
    await checks(made, made.talk.decide(roomOf(mixed), card, true), calls(made.backend), { from: ["codex"], ai: "claude", role: "lead" }, yes);
    // 명령은 사용자가 승인했으므로 돌았다. 결과만 건네지 않는다.
    expect(await made.backend.listConfirms("r")).toEqual([]);
    if (yes) return;
    // 다시를 누르면 일도 명령도 되풀이하지 않고, 그 결과를 보낼지 다시 묻는다.
    const count = calls(made.backend);
    await checks(made, made.talk.retry(roomOf(mixed)), count, { from: ["codex"], ai: "claude", role: "lead" }, true);
    expect(made.backend.runs.at(-1)!.prompt).toContain("npm test");
    expect([calls(made.backend), made.backend.runs.filter((r) => r.cmd === "sh").length]).toEqual([count + 1, 1]);
  });

  it("계속 허용해서 묻지 않고 돌린 명령의 결과도 건네기 전에 묻는다", async () => {
    const made = await setup(replies([HANDOFF, `만들었습니다.\n${RUN}`, PASS, "끝났습니다."]), [roomOf(mixed)]);
    await made.backend.addAllow("r", "npm");
    const saying = made.talk.say(roomOf(mixed), "인사 파일");
    while (!made.backend.runs.some((r) => r.cmd === "sh")) {
      for (const a of made.talk.approvals("r")) made.talk.answer("r", a.id, true);
      await new Promise((ok) => setTimeout(ok, 1));
    }
    await checks(made, saying, 4, { from: ["codex"], ai: "claude", role: "lead" }, false);
  });

  it.each([["plan", PLAN, "design"], ["run", RUN, "lead"]])("역할을 바꾸고 앱을 다시 켜도 카드를 쓴 AI로 묻는다 (%s)", async (_kind, text, role) => {
    const { backend, talk } = await setup(replies([text]), [roomOf(all("codex"))]);
    await talk.say(roomOf(all("codex")), "인사 파일");
    await backend.setTeam("r", all("claude"));
    const again = createTalk(backend, () => {}, async () => CATALOG, undefined, 0, () => ({}));
    const asked = async () => {
      await vi.waitFor(() => expect(again.approvals("r")).toHaveLength(1), { interval: 1 });
      return again.approvals("r")[0];
    };
    await checks({ backend, talk: again, asked }, again.decide(roomOf(all("claude")), await cardOf(backend), true), 1, { from: ["codex"], ai: "claude", role }, false);
  });

  it("되묻는 사이에 바뀐 팀장이 카드만 내도 그 AI를 카드에 적는다", async () => {
    let n = 0;
    const ok = replies(["만들기에게 맡기겠습니다.\n< h >", PLAN]);
    const { backend, talk, asked } = await setup(async (run, out, c) => { if (++n === 2) refuse(run, out); await ok(run, out, c); }, [roomOf(all("claude"))]);
    const saying = talk.say(roomOf(all("claude")), "인사 파일을 만들어 줘");
    const swap = await asked();
    if (swap.kind !== "model") throw new Error("모델 확인이 아니다");
    talk.answer("r", swap.id, swap.options.findIndex((o) => o.ai === "codex"));
    await through(talk, saying);
    expect(await cardOf(backend)).toMatchObject({ kind: "plan", ai: "codex" });
    expect((await backend.listMessages("r")).filter((m) => m.author === "ai").map((m) => m.ai)).toEqual(["claude"]);
  });

  it("사이트를 여는 카드에도 주소를 고른 AI를 적는다", async () => {
    const { backend, talk } = await setup(replies(["<browser>\nopen https://example.test/\n</browser>", "기다립니다."]), [roomOf(all("codex"))]);
    await backend.browserSet(true);
    vi.spyOn(backend, "browserDo").mockResolvedValue({ ok: false, note: "need_allow:example.test" } as never);
    await talk.say(roomOf(all("codex")), "사이트를 봐 줘");
    expect(await cardOf(backend)).toMatchObject({ kind: "browse", ai: "codex" });
  });

  it("같은 회사로만 이어지면 묻지 않는다", async () => {
    const { backend, talk } = await setup(replies([PLAN, "설계했습니다.", "만들었습니다.", PASS, `끝났습니다.\n${RUN}`, "통과했습니다."]), [roomOf(all("claude"))]);
    await talk.say(roomOf(all("claude")), "인사 파일을 만들어 줘");
    await talk.decide(roomOf(all("claude")), await cardOf(backend), true);
    await talk.decide(roomOf(all("claude")), await cardOf(backend), true);
    expect([calls(backend), talk.state("r").problem]).toEqual([6, null]);
  });

  it.each([["plan", undefined, "design"], ["run", undefined, "lead"], ["halt", undefined, "lead"], ["run", "other", "lead"]] as const)("쓴 AI를 모르는 카드는 짐작하지 않고 다른 회사를 모두 출처로 묻는다 (%s, %s)", async (kind, ai, role) => {
    const made = await setup(replies([]), [roomOf(all("claude"))]);
    await made.backend.addMessage({ id: "m1", roomId: "r", author: "ai", ai: "claude", role: "lead", body: "네", createdAt: "2026-12-01T00:00:00Z", attachments: [] });
    await made.backend.addConfirm({ id: "c1", roomId: "r", kind, summary: "할까요?", detail: "npm test", createdAt: "2026-12-01T00:00:01Z", ...(ai ? { ai: ai as Ai } : {}) });
    await checks(made, made.talk.decide(roomOf(all("claude")), await cardOf(made.backend), true), 0, { from: ["codex", "gemini"], ai: "claude", role }, false);
  });

  it.each([[true, ["codex", "gemini"]], [false, ["gemini"]]] as const)("멈춘 결과에 바뀐 파일이 있으면 만들던 AI도 출처로 묻는다 (바뀜: %s)", async (changed, from) => {
    const base = replies([HANDOFF]);
    let building = false;
    const made = await setup(async (run, out, cancelled) => {
      if (run.cmd !== "codex") return base(run, out, cancelled);
      building = true;
      await cancelled;
      throw "cancelled";
    }, [roomOf(mixed)]);
    vi.spyOn(made.backend, "folderState").mockImplementation(async () => (building && changed ? [["인사.txt", 1, 1]] : []));
    const saying = made.talk.say(roomOf(mixed), "인사 파일");
    made.talk.answer("r", (await made.asked()).id, true);
    await vi.waitFor(() => expect(building).toBe(true), { interval: 1 });
    await made.backend.addConfirm({ id: "h", roomId: "r", kind: "halt", summary: "멈출까요?", detail: "바뀐 요청", createdAt: "2026-12-01T00:00:01Z", ai: "gemini" });
    await checks(made, made.talk.decide(roomOf(mixed), await cardOf(made.backend), true), 2, { from: [...from], ai: "claude", role: "lead" }, false);
    await saying;
  });

  it("카드의 물음이나 답글로 가리킨 말이 검토까지 가면, 그 글을 쓴 AI도 검토에 건네기 전에 묻는다", async () => {
    const team: Team = { ...all("claude"), roles: { lead: "claude", design: "claude", build: "claude", review: "codex" } };
    for (const start of ["card", "reply"]) {
      const { backend, talk, asked } = await setup(replies([HANDOFF, "만들었습니다.", PASS, "끝"]), [roomOf(team)]);
      await backend.addMessage({ id: "m1", roomId: "r", author: "ai", ai: "gemini", role: "build", body: "제미나이의 말", createdAt: "2026-12-01T00:00:00Z", attachments: [] });
      await backend.addConfirm({ id: "c1", roomId: "r", kind: "run", summary: "제미나이의 물음", detail: "npm test", createdAt: "2026-12-01T00:00:01Z", ai: "gemini" });
      const running = start === "card" ? talk.decide(roomOf(team), await cardOf(backend), true) : talk.say(roomOf(team), "이대로 해 줘", [], "m1");
      const first = await asked();
      expect(first).toHaveProperty("routes.0", expect.objectContaining({ from: ["gemini"], ai: "claude", role: "lead" }));
      talk.answer("r", first.id, true);
      await vi.waitFor(() => expect(talk.approvals("r").some((a) => a.id !== first.id)).toBe(true), { interval: 1 });
      const second = talk.approvals("r")[0];
      expect(second).toHaveProperty("routes.0", expect.objectContaining({ from: ["claude", "gemini"], ai: "codex", role: "review" }));
      talk.answer("r", second.id, false);
      await running;
    }
  });

  it("뒤에서 도는 명령을 팀장에게 알릴 때, 다른 회사의 AI가 쓴 카드의 글은 옮기지 않는다", async () => {
    const base = replies(["네", "네"]);
    let running = false;
    const { backend, talk } = await setup(async (run, out, cancelled) => {
      if (run.cmd !== "sh") return base(run, out, cancelled);
      running = true;
      await cancelled;
    }, [roomOf(mixed)]);
    for (const [id, ai] of [["c1", "codex"], ["c2", "claude"], ["c3", "codex"]] as const)
      await backend.addConfirm({ id, roomId: "r", kind: "run", summary: `${ai}의 물음 ${id}`, detail: `npm test ${id}`, createdAt: "2026-12-01T00:00:01Z", ai });
    const deciding = (await backend.listConfirms("r")).map((card) => talk.decide(roomOf(mixed), card, true));
    await vi.waitFor(() => expect(running).toBe(true), { interval: 1 });
    const saying = talk.say(roomOf(mixed), "어디까지 됐어?");
    await vi.waitFor(() => expect(calls(backend)).toBe(1), { interval: 1 });
    const { prompt } = backend.runs.find((r) => r.cmd !== "sh")!;
    expect(prompt).toContain("차례를 기다리는 작업 2개");
    expect(prompt).toContain("claude의 물음 c2");
    expect(prompt).not.toMatch(/codex의 물음|npm test/);
    expect(talk.approvals("r")).toEqual([]);
    await talk.stop("r");
    await Promise.all([saying, ...deciding]);
  });

  it.each([
    ["같은 회사", "claude", false, true],
    ["다른 회사", "codex", false, false],
    ["다른 회사의 AI가 쓴 합의안", "claude", true, false],
  ] as const)("도는 작업의 도구와 그 대상은 팀장과 같은 AI의 것만 팀장에게 알리고, 화면에는 늘 보인다 (%s)", async (_name, worker, plan, shared) => {
    const team: Team = { ...all("claude"), roles: { lead: "claude", design: worker, build: worker, review: "claude" } };
    const base = replies(plan ? ["네"] : [HANDOFF, "네"]);
    const isLead = (run: Run) => run.prompt.includes("어디까지 됐어?") || run.prompt.includes("인사 파일을 부탁해");
    const { backend, talk } = await setup(async (run, out, cancelled) => {
      if (isLead(run)) return base(run, out, cancelled);
      out(JSON.stringify(run.cmd === "codex"
        ? { type: "item.started", item: { id: "t1", type: "command_execution", command: "cat 비밀.txt" } }
        : { type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "cat 비밀.txt" } }] } }));
      await cancelled;
    }, [roomOf(team)]);
    if (plan) await backend.addConfirm({ id: "p", roomId: "r", kind: "plan", summary: "진행할까요?", detail: "코덱스의 합의안", createdAt: "2026-12-01T00:00:01Z", ai: "codex" });
    const working = plan ? talk.decide(roomOf(team), await cardOf(backend), true) : talk.say(roomOf(team), "인사 파일을 부탁해");
    await vi.waitFor(() => {
      for (const a of talk.approvals("r")) talk.answer("r", a.id, true);
      expect(talk.state("r").work).toMatchObject({ ai: worker, tool: "Bash", detail: expect.stringContaining("비밀.txt") });
    }, { interval: 1 });
    const saying = talk.say(roomOf(team), "어디까지 됐어?");
    const asked = () => backend.runs.find((r) => r.prompt.includes("어디까지 됐어?"));
    await vi.waitFor(() => expect(asked()).toBeDefined(), { interval: 1 });
    const { prompt } = asked()!;
    expect(prompt).toContain(`(${worker === "codex" ? "코덱스" : "클로드"})가 일하는 중. 시작한 지 1분 안.`);
    expect(prompt.includes("마지막 작업: Bash")).toBe(shared);
    expect(prompt.includes("비밀.txt")).toBe(shared);
    expect(prompt).not.toContain("코덱스의 합의안");
    expect(talk.state("r").work).toMatchObject({ tool: "Bash", detail: expect.stringContaining("비밀.txt") });
    await talk.stop("r");
    await Promise.all([saying, working]);
  });

  it("승인을 저장하지 못하면 카드가 남고, 명령도 AI도 돌지 않는다", async () => {
    const { backend, talk } = await setup(replies([RUN]), [roomOf(all("codex"))]);
    await talk.say(roomOf(all("codex")), "시험해 줘");
    vi.spyOn(backend, "decideConfirm").mockRejectedValueOnce("db_locked");
    await expect(talk.decide(roomOf(all("claude")), await cardOf(backend), true)).rejects.toBe("db_locked");
    expect([backend.runs.length, (await cardOf(backend)).status, talk.isBusy("r")]).toEqual([1, "pending", false]);
  });
});

// 앱이 팀장 대신 적은 "맡기겠습니다"는 팀장의 말로 남지만, 그 AI가 앞선 자료를 받았다는 증거가 아니다.
describe("앱이 대신 적은 안내와 자료 보내기", () => {
  const ONLY = '<handoff to="build">인사 파일을 만든다</handoff>';
  const old = (lead: Ai): Team => ({ ais: ["claude", "codex"], roles: { ...oldRoles(["claude", "codex"]), lead }, levels: oldLevels() });
  const notes = async (backend: Awaited<ReturnType<typeof setup>>["backend"]) => (await backend.listMessages("r")).filter((m) => /맡기겠습니다|hand this/.test(m.body)).map((m) => `${m.author}/${m.ai}/${m.role}`);
  /** 확인이 뜬 채로 잠시 두어도 띄운 수가 그대로인지 본다. */
  const held = async (runs: Run[], count: number) => { await new Promise((ok) => setTimeout(ok, 20)); expect(runs).toHaveLength(count); };

  it.each(["ko", "en-US"])("첨부가 딸린 다른 회사의 말과 안내 뒤에 팀장이 새 대화를 열면 다시 묻는다 (%s)", async (language) => {
    vi.stubGlobal("navigator", { languages: [language] });
    const room = roomOf(old("codex"));
    const { backend, talk, asked } = await setup(replies([ONLY, "네"]), [room]);
    await backend.addMessage({ id: "m1", roomId: "r", author: "ai", ai: "claude", role: "build", body: "표를 만들었습니다", createdAt: "2026-12-01T00:00:00Z", attachments: ["첨부/표.png"] });
    // 앞선 말이 있는 새 대화: 처음에도 묻는다.
    const first = talk.say(room, "이어서 해 줘");
    const one = await asked();
    expect(one).toMatchObject({ kind: "send", routes: [{ from: ["claude"], ai: "codex", role: "lead" }] });
    await held(backend.runs, 0);
    talk.answer("r", one.id, true);
    await vi.waitFor(async () => expect(await notes(backend)).toEqual(["ai/codex/lead"]), { interval: 1 });
    await talk.stop("r");
    await first;
    const count = backend.runs.length;
    // 팀장의 대화가 사라졌다. 안내가 마지막 팀장의 말이어도 앞선 자료를 새로 건네는 것이다.
    await backend.setSession("r", "codex", "lead", null);
    const second = talk.say(room, "하나 더 봐 줘");
    const two = await asked();
    expect(two).toMatchObject({ kind: "send", routes: [{ from: ["claude"], ai: "codex", role: "lead" }] });
    await held(backend.runs, count);
    talk.answer("r", two.id, false);
    await second;
    expect(backend.runs).toHaveLength(count);
    expect(talk.state("r").problem).toBe("held");
  });

  it("안내를 남긴 팀장의 AI를 바꾸면 새 팀장에게 건네기 전에 묻고, 되돌려도 다시 묻는다", async () => {
    const room = roomOf(old("claude"));
    const { backend, talk, asked, saved } = await setup(replies([ONLY, "만들었습니다.", PASS, "끝", "네"]), [room]);
    const first = talk.say(room, "인사 파일");
    // 팀장(claude)이 만들기(codex)에 넘긴다.
    talk.answer("r", (await asked()).id, true);
    await first;
    expect(await notes(backend)).toEqual(["ai/claude/lead"]);
    const count = backend.runs.length;
    for (const [lead, from] of [["codex", "claude"], ["claude", "codex"]] as const) {
      await backend.setTeam("r", old(lead));
      const saying = talk.say(await saved(), "이어서 해 줘");
      const ask = await asked();
      expect(ask).toMatchObject({ kind: "send", routes: [{ from: [from], ai: lead, role: "lead" }] });
      await held(backend.runs, count);
      talk.answer("r", ask.id, false);
      await saying;
      expect(backend.runs).toHaveLength(count);
    }
  });

  it("취소해서 건네지 않은 다른 회사의 말을 답글로 가리키면 다시 묻는다", async () => {
    const room = roomOf(old("claude"));
    const { backend, talk, asked } = await setup(replies(["네", "네"]), [room]);
    await talk.say(room, "안녕하세요");
    await backend.addMessage({ id: "m1", roomId: "r", author: "ai", ai: "codex", role: "build", body: "만들었습니다", createdAt: "2026-12-01T00:00:00Z", attachments: [] });
    await backend.addMessage({ id: "m2", roomId: "r", author: "ai", ai: "claude", role: "lead", body: "만들기에게 맡기겠습니다.", createdAt: "2026-12-01T00:00:01Z", attachments: [] });
    const saying = talk.say(room, "이것을 봐 줘", [], "m1");
    const ask = await asked();
    expect(ask).toMatchObject({ kind: "send", routes: [{ from: ["codex"], ai: "claude", role: "lead" }] });
    await held(backend.runs, 1);
    talk.answer("r", ask.id, false);
    await saying;
    expect(backend.runs).toHaveLength(1);
  });
});

describe("브라우저를 쓰다가 새 대화로 옮기기", () => {
  const OPEN = "열어 보겠습니다.\n<browser>\nopen http://localhost:5173\n</browser>";
  const PAST = "만들기가 적은 표";
  /** 이어 가는 대화로 브라우저를 한 번 쓴 뒤, 다음 턴에서 대화가 사라진다(lost) 또는 AI가 대화 id를 주지 않는다(none). */
  async function moving(how: "lost" | "none", team: Room, before = 1) {
    const base = replies([...Array<string>(before).fill("네"), OPEN, "확인했습니다."]);
    let n = 0;
    const made = await setup(async (run, out, cancelled) => {
      n++;
      if (how === "lost" && n === before + 2) throw "exit:1:No conversation found with session ID: s-0";
      await base(run, (line) => {
        const parsed = JSON.parse(line) as { type?: string };
        if (how === "none" && n === before + 1 && parsed.type === "system") return;
        out(line);
      }, cancelled);
    }, [team]);
    await made.backend.browserSet(true);
    return made;
  }
  const other = (backend: Awaited<ReturnType<typeof setup>>["backend"]) =>
    backend.addMessage({ id: "m1", roomId: "r", author: "ai", ai: "codex", role: "build", body: PAST, createdAt: "2026-12-01T00:00:00Z", attachments: [] });
  const rooms: [string, Room][] = [
    ["1:1", roomOf({ ais: ["claude"], roles: oldRoles(["claude"]), levels: oldLevels() }, "solo")],
    ["팀", roomOf({ ais: ["claude", "codex"], roles: { ...oldRoles(["claude", "codex"]), lead: "claude" }, levels: oldLevels() })],
  ];
  const cases = rooms.flatMap(([name, room]) => (["lost", "none"] as const).map((how) => [name, how, room] as const));

  it.each(cases)("%s, %s: 앞선 다른 회사의 말을 새로 건네기 전에 묻고, 승인한 뒤에만 띄운다", async (_name, how, room) => {
    const { backend, talk, asked } = await moving(how, room);
    await talk.say(room, "안녕하세요");
    await other(backend);
    const saying = talk.say(room, "화면을 봐 줘");
    const ask = await asked();
    const count = how === "lost" ? 3 : 2;
    expect(ask).toMatchObject({ kind: "send", routes: [{ from: ["codex"], ai: "claude", role: "lead" }] });
    await new Promise((ok) => setTimeout(ok, 20));
    expect(backend.runs).toHaveLength(count);
    expect(backend.runs.map((run) => run.prompt).join()).not.toContain(PAST);
    talk.answer("r", ask.id, true);
    await saying;
    expect(backend.runs).toHaveLength(count + 1);
    expect(backend.runs[count].args).not.toContain("--resume");
    expect(backend.runs[count].prompt).toContain(PAST);
    expect(talk.state("r").problem).toBeNull();
  });

  it.each(cases.flatMap((c) => ([["취소", "held"], ["멈추기", null]] as const).map((end) => [...c, ...end] as const)))("%s, %s: 건네지 않으면 새로 띄우지 않고, 그때까지 한 말은 한 번만 남긴다 (%4$s)", async (_name, how, room, end, problem) => {
    const { backend, talk, asked } = await moving(how, room);
    await talk.say(room, "안녕하세요");
    await other(backend);
    const saying = talk.say(room, "화면을 봐 줘");
    const ask = await asked();
    const count = backend.runs.length;
    if (end === "취소") talk.answer("r", ask.id, false);
    else await talk.stop("r");
    await saying;
    expect(backend.runs).toHaveLength(count);
    expect([talk.state("r").problem, talk.approvals("r"), talk.isBusy("r")]).toEqual([problem, [], false]);
    expect((await backend.listMessages("r")).filter((m) => m.body.includes("열어 보겠습니다")).map((m) => m.body)).toEqual(["열어 보겠습니다."]);
  });

  it("처음에 승인한 전송과 같으면 다시 묻지 않는다", async () => {
    const room = rooms[0][1];
    const { backend, talk, asked } = await moving("lost", room, 0);
    await other(backend);
    const saying = talk.say(room, "화면을 봐 줘");
    talk.answer("r", (await asked()).id, true);
    await saying;
    expect(backend.runs).toHaveLength(3);
    expect(backend.runs[2].prompt).toContain(PAST);
    expect(talk.state("r").problem).toBeNull();
  });

  it("이어 가는 대화는 앞선 대화와 인계 노트를 읽지 않는다", async () => {
    const room = rooms[0][1];
    const { backend, talk } = await setup(replies(["네", "네"]), [room]);
    await talk.say(room, "안녕하세요");
    const note = vi.spyOn(backend, "getHandover");
    await talk.say(room, "하나 더");
    expect(backend.runs[1].args).toContain("--resume");
    expect(note).not.toHaveBeenCalled();
  });
});

describe("작업에 맞춘 배정", () => {
  it("1:1은 말에서 작업을 판단해 모델을 바꾼다. 앞선 대화가 다른 회사로 가기 전에 묻고, 승인한 뒤에 저장한다", async () => {
    const room = roomOf(picked(ALL, true), "solo");
    const { backend, talk, asked, saved } = await setup(replies(["네", "짰습니다", "네"]), [room]);
    await talk.say(room, "안녕하세요");
    const saying = talk.say(room, "파이썬 스크립트를 짜 줘");
    const ask = await asked();
    expect(ask).toMatchObject({ kind: "send", routes: [{ from: ["claude"], ai: "codex", role: "lead", model: "gpt-6.2-sol" }] });
    expect(backend.runs.map(sent)).toEqual(["claude claude-opus-5-6 high"]);
    expect((await saved()).roles.lead).toBe("claude");
    talk.answer("r", ask.id, true);
    await saying;
    // 넘기기도 검토도 없이 한 번만 답한다.
    expect(backend.runs.map(sent)).toEqual(["claude claude-opus-5-6 high", "codex gpt-6.2-sol high"]);
    expect(await saved()).toMatchObject({ roles: { lead: "codex", build: "codex" }, models: { lead: "gpt-6.2-sol" }, choice: { seen: "code" } });
    // 분명하지 않은 말은 균형 표로 돌아간다. 코덱스가 한 말이 클로드로 가기 전에 다시 묻는다.
    const thanks = talk.say(room, "고마워요");
    const back = await asked();
    expect(back).toMatchObject({ kind: "send", routes: [{ from: ["codex"], ai: "claude", role: "lead", model: "claude-opus-5-6" }] });
    expect(backend.runs).toHaveLength(2);
    talk.answer("r", back.id, true);
    await thanks;
    expect(sent(backend.runs[2])).toBe("claude claude-opus-5-6 high");
    expect((await saved()).choice!.seen).toBeNull();
  });
  it("1:1에서 보내기를 취소하면 앞의 배정과 대화가 그대로 남는다", async () => {
    const room = roomOf(picked(ALL, true), "solo");
    const { backend, talk, asked, saved } = await setup(replies(["네"]), [room]);
    await talk.say(room, "안녕하세요");
    const saying = talk.say(room, "파이썬 스크립트를 짜 줘");
    talk.answer("r", (await asked()).id, false);
    await saying;
    expect(backend.runs).toHaveLength(1);
    expect(talk.state("r").problem).toBe("held");
    expect((await saved()).roles.lead).toBe("claude");
    expect(await backend.getSession("r", "claude", "lead")).toBe("s-0");
  });
  it("팀도 말에 맞춰 역할의 모델을 바꾼다. 직접 지정한 역할은 그대로다", async () => {
    const team = fill(fixLevel(fixModel(newTeam(ALL, newChoice()), "review", "claude-fable-5-1"), "review", "max"), false, CATALOG);
    const { talk, saved } = await setup(replies(["네"]), [roomOf({ ...team, roles: { ...team.roles, review: "claude" } })]);
    await talk.say(await saved(), "코드를 봐 줘");
    expect((await saved()).models).toMatchObject({ lead: "gpt-6.3-astra", review: "claude-fable-5-1" });
    expect((await saved()).levels.review).toBe("max");
    expect((await saved()).choice!.seen).toBe("code");
  });
});

describe("쓸 수 없는 모델", () => {
  const solo = (ais: Ai[] = ["claude", "codex"]) => roomOf(picked(ais, true), "solo");
  it.each<[string, Known, Catalog, string]>([
    ["연결 끊김", { statuses: { claude: "login" } }, CATALOG, "offline"],
    ["목록에 없음", {}, { ...CATALOG, claude: CATALOG.claude.filter((m) => m.id !== "claude-opus-5-6") }, "model"],
    ["한도 소진", { usage: { claude: { plan: null, windows: [{ label: "주간", used: 100, resetsAt: null }] } } }, CATALOG, "limit"],
    ["추론 수준 불일치", {}, { ...CATALOG, claude: [{ id: "claude-opus-5-6", name: "Opus 5.6", levels: ["low", "medium"] }] }, "level"],
  ])("%s: 띄우기 전에 까닭과 대안을 묻고, 고른 뒤에만 그것으로 띄운다", async (_name, known, catalog, reason) => {
    const room = solo();
    const { backend, talk, asked, saved } = await setup(replies(["네"]), [room], known, catalog);
    const saying = talk.say(room, "안녕하세요");
    const ask = await asked();
    if (ask.kind !== "model") throw new Error("모델 확인이 아니다");
    expect(ask.issue).toMatchObject({ reason, ai: "claude" });
    expect(backend.runs).toEqual([]);
    const choice = ask.options[0];
    talk.answer("r", ask.id, 0);
    await saying;
    expect(backend.runs.map(sent)).toEqual([`${choice.ai} ${choice.model} ${choice.level}`]);
    expect((await saved()).models!.lead).toBe(choice.model);
  });
  it("취소하면 띄우지 않고 보류한다. 배정도 바꾸지 않는다", async () => {
    const room = solo();
    const { backend, talk, asked, saved } = await setup(replies(["네"]), [room], { statuses: { claude: "login" } });
    const saying = talk.say(room, "안녕하세요");
    talk.answer("r", (await asked()).id, false);
    await saying;
    expect([backend.runs.length, talk.state("r").problem, (await saved()).models!.lead]).toEqual([0, "held", "claude-opus-5-6"]);
  });
  it("대안이 없으면 그 까닭으로 멈춘다. CLI의 기본 모델로 띄우지 않는다", async () => {
    const { backend, talk } = await setup(replies(["네"]), [solo(["codex"])], {}, EMPTY);
    await talk.say(solo(["codex"]), "안녕하세요");
    expect([backend.runs.length, talk.state("r").problem, talk.state("r").who]).toEqual([0, "model", "codex"]);
    const off = await setup(replies(["네"]), [solo(["codex"])], { statuses: { codex: "login" } });
    await off.talk.say(solo(["codex"]), "안녕하세요");
    expect([off.backend.runs.length, off.talk.state("r").problem]).toEqual([0, "auth"]);
  });
  it("켠 AI 안에 그 작업의 후보가 없으면 묻는다. 켜지 않은 AI는 대안에 넣지 않는다", async () => {
    const room = solo(["claude"]);
    const { talk, asked, backend } = await setup(replies(["네"]), [room]);
    const saying = talk.say(room, "반복 작업을 해 줘");
    const ask = await asked();
    if (ask.kind !== "model") throw new Error("모델 확인이 아니다");
    expect(ask.issue).toMatchObject({ reason: "off", label: "Luna" });
    expect(new Set(ask.options.map((o) => o.ai))).toEqual(new Set(["claude"]));
    talk.answer("r", ask.id, 0);
    await saying;
    expect(backend.runs).toHaveLength(1);
  });
  it("띄운 뒤 거절되면 묻는다. 다른 회사의 대안을 골라도 앞선 자료가 있으면 보내기를 따로 묻는다", async () => {
    let n = 0;
    const ok = replies(["네", "네"]);
    const room = solo();
    const { backend, talk, asked } = await setup(async (run, out, c) => { if (++n === 2) refuse(run, out); await ok(run, out, c); }, [room]);
    await talk.say(room, "안녕하세요");
    const saying = talk.say(room, "고마워요");
    const ask = await asked();
    if (ask.kind !== "model") throw new Error("모델 확인이 아니다");
    expect(ask.issue.reason).toBe("model");
    talk.answer("r", ask.id, ask.options.findIndex((o) => o.ai === "codex"));
    await vi.waitFor(() => expect(talk.approvals("r")[0]?.kind).toBe("send"), { interval: 1 });
    expect(backend.runs).toHaveLength(2);
    talk.answer("r", talk.approvals("r")[0].id, true);
    await saying;
    expect(backend.runs).toHaveLength(3);
    expect(backend.runs[2].cmd).toBe("codex");
  });
  it("띄운 뒤 한도에 걸리면 묻는다. 고르지 않으면 한도 문제로 멈춘다", async () => {
    const room = solo();
    const limit: FakeCli = async (_run, out) => {
      out(JSON.stringify({ type: "rate_limit_event", rate_limit_info: { status: "rejected" } }));
      throw "exit:1:";
    };
    const { backend, talk, asked } = await setup(limit, [room]);
    const saying = talk.say(room, "안녕하세요");
    const ask = await asked();
    if (ask.kind !== "model") throw new Error("모델 확인이 아니다");
    expect(ask.issue.reason).toBe("limit");
    // 어느 한도인지 모르면 같은 회사의 다른 모델을 권하지 않는다.
    expect(new Set(ask.options.map((o) => o.ai))).toEqual(new Set(["codex"]));
    talk.answer("r", ask.id, false);
    await saying;
    expect([backend.runs.length, talk.state("r").problem]).toEqual([1, "limit"]);
  });
  it("확인을 기다리다 멈추면 문제 없이 끝나고, 다음 말을 바로 보낼 수 있다", async () => {
    const known: Known = { statuses: { claude: "login" } };
    const { backend, talk, asked } = await setup(replies(["네"]), [solo()], known);
    const saying = talk.say(solo(), "안녕하세요");
    await asked();
    await talk.stop("r");
    await saying;
    expect([talk.approvals("r"), talk.state("r").problem, talk.isBusy("r")]).toEqual([[], null, false]);
    known.statuses = {};
    await talk.say(solo(), "다시");
    expect(backend.runs).toHaveLength(1);
  });
  it("기다리는 방을 지우면 확인도 사라진다", async () => {
    const { talk, asked } = await setup(replies(["네"]), [solo()], { statuses: { claude: "login" } });
    const saying = talk.say(solo(), "안녕하세요");
    await asked();
    await expect(talk.deleteRoom("r")).rejects.toThrow("room_busy");
    await talk.stop("r");
    await saying;
    await talk.deleteRoom("r");
    expect(talk.approvals("r")).toEqual([]);
  });
});
