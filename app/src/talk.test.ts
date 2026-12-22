import { doing } from "./chatview";
import { describe, expect, it, vi } from "vitest";
import L from "./ai/claude.lines.json";
import { memoryBackend, type FakeCli } from "./backend";
import { checkCliVersion, pendingCliUpdates, updateCli } from "./cliUpdate";
import { KINDS } from "./confirm";
import { EMPTY } from "./models";
import { transcript } from "./ref";
import { createTalk, oldLevels, oldRoles } from "./testkit";
import type { Room } from "./rooms";
import { checkAll, installCommand, installSteps, loginUrl } from "./status";
import { CODEX_POLL_MS, MAX_AUTO_RUNS, busyOf, busyRooms, formatBlocked, type Live, type TalkState } from "./talk";
import { TERMINAL_REMINDER } from "./terminal";
import { CODEX_COMMAND_REMINDER, INSTRUCTIONS, PROMPTS, SOLO_INSTRUCTION, WINDOWS_CODEX_REMINDER, windowsWorkRule, type FileStamp } from "./team";
import * as platform from "./platform";

/** 이어 가는 팀장 대화에 붙는 터미널 안내를 뺀 글. */
const bare = (prompt: string) => (prompt.startsWith(TERMINAL_REMINDER) ? prompt.slice(TERMINAL_REMINDER.length) : prompt);

const room: Room = { id: "r", topic: "방", folder: "/b/방", createdAt: "t", ais: ["claude"], roles: oldRoles(["claude"]), levels: oldLevels(), last: null };

it.each([{ rooms: null }, { rooms: [] }])("방이 없으면 상태를 읽지 않는다 (%j)", ({ rooms }) => {
  const state = vi.fn();
  expect(busyRooms(rooms, state)).toEqual([]);
  expect(state).not.toHaveBeenCalled();
});

it("답하거나 작업하는 방만 원래 순서대로 고르고 방마다 상태를 한 번 읽는다", () => {
  const live: Live = { runId: "reply", ai: "claude", role: "lead", text: "", tool: null, detail: null, began: 0 };
  const work: Live = { ...live, runId: "work", ai: "codex", role: "build" };
  const states: Record<string, TalkState> = {
    work: { live: null, work, problem: null },
    idle: { live: null, work: null, problem: "failed" },
    both: { live, work, problem: null },
    live: { live, work: null, problem: null },
  };
  const rooms = ["work", "idle", "both", "live"].map((id) => ({ ...room, id }));
  const state = vi.fn((id: string) => states[id]);

  expect(busyRooms(rooms, state)).toEqual([rooms[0], rooms[2], rooms[3]]);
  expect(state.mock.calls).toEqual([["work"], ["idle"], ["both"], ["live"]]);
  expect(busyOf(states.both)).toBe(live);
  expect(busyOf(states.both, "claude")).toBe(live);
  expect(busyOf(states.both, "codex")).toBe(work);
  expect(busyOf(states.both, "gemini")).toBeNull();
  expect(busyOf(states.work)).toBe(work);
  expect(busyOf(states.idle)).toBeNull();
});
const SID = "8fd6ea18-afc4-47d8-aed7-dc3d39aff83c";
const good: FakeCli = async (_run, out) => { for (const l of [L.init, L.status, L.delta1, L.delta2, L.delta3, L.assistantText, L.rateAllowed, L.result]) out(l); };

async function setup(cli: FakeCli, target = room) {
  const backend = memoryBackend(cli);
  await backend.createRoom(target);
  const seen: string[] = [];
  const talk = createTalk(backend, (id) => seen.push(talk.state(id).live?.text ?? "-"));
  const bodies = async () => (await backend.listMessages("r")).map((m) => `${m.author}:${m.body}`);
  return { backend, talk, seen, bodies };
}

/** 모델을 바꾸는 확인이 뜨기를 기다려 답한다. 뜬 확인을 돌려준다. */
async function answerModel(talk: ReturnType<typeof createTalk>, value: number | false, id = "r") {
  await vi.waitFor(() => expect(talk.approvals(id)).toHaveLength(1), { interval: 1 });
  const [ask] = talk.approvals(id);
  if (ask.kind !== "model") throw new Error("모델 확인이 아니다");
  talk.answer(id, ask.id, value);
  return ask;
}

describe("대화", () => {
  it.each(["team", "solo"] as const)("%s 방에서 웹페이지를 한 번씩 병렬로 읽어 첫 프롬프트에만 붙인다", async (mode) => {
    const target = { ...room, mode };
    const { backend, talk, bodies } = await setup(good, target);
    const url = "https://example.test/page";
    const other = "https://example.test/other";
    const body = `읽어 줘 (${url}). ${url} ${other}`;
    let finish!: () => void;
    const wait = new Promise<void>((resolve) => { finish = resolve; });
    const fetchPage = vi.spyOn(backend, "fetchPage").mockImplementation(async (address) => {
      if (address === other) return { url: other, title: "", text: " " };
      await wait;
      return { url, title: "제목", text: "가져온 본문" };
    });
    const sending = talk.say(target, body);
    try {
      await vi.waitFor(() => expect(fetchPage.mock.calls).toEqual([[url], [other]]));
      expect(await bodies()).toEqual([`user:${body}`]);
      expect(backend.runs).toHaveLength(0);
    } finally {
      finish();
      await sending;
    }
    expect(backend.runs[0].prompt).toContain(`<page url="${url}" title="제목">\n가져온 본문\n</page>`);
    expect(backend.runs[0].prompt).not.toContain(`<page url="${other}"`);
    await talk.say(target, "다음 질문");
    expect(backend.runs[1].prompt).not.toContain("<page");
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("웹페이지 읽기에 실패해도 원문을 보내고 답을 받는다", async () => {
    const { backend, talk, bodies } = await setup(good);
    const url = "https://example.test/unavailable";
    vi.spyOn(backend, "fetchPage").mockRejectedValue(new Error("unavailable"));
    await talk.say(room, url);
    expect(backend.runs[0].prompt.endsWith(url)).toBe(true);
    expect(await bodies()).toEqual([`user:${url}`, "ai:파랑\n1 2 3 4 5"]);
  });

  it("샘플 방에 보낸 말은 저장하거나 AI에 전달하지 않는다", async () => {
    const { backend, talk } = await setup(good);
    const add = vi.spyOn(backend, "addMessage");
    const run = vi.spyOn(backend, "runCli");
    const fetchPage = vi.spyOn(backend, "fetchPage");
    const listRooms = vi.spyOn(backend, "listRooms");
    const listMessages = vi.spyOn(backend, "listMessages");
    const sample: Room = { ...room, kind: "sample", folder: "" };
    await talk.say(sample, "https://example.test");
    await talk.sendNow(sample, "queued");
    await talk.retry(sample);
    await talk.renew(sample);
    expect(add).not.toHaveBeenCalled();
    expect(fetchPage).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    expect(listRooms).not.toHaveBeenCalled();
    expect(listMessages).not.toHaveBeenCalled();
  });

  it("말하면 답이 흘러나오고, 끝나면 둘 다 남는다", async () => {
    const { backend, talk, seen, bodies } = await setup(good);
    await talk.say(room, "세어 줘");
    expect(await bodies()).toEqual(["user:세어 줘", "ai:파랑\n1 2 3 4 5"]);
    expect(seen).toContain("파");
    expect(seen).toContain("파랑\n1 2 3");
    expect(talk.state("r")).toEqual({ live: null, work: null, problem: null });
    const m = (await backend.listMessages("r"))[1];
    expect([m.ai, m.role]).toEqual(["claude", "lead"]);
  });

  it("프로젝트의 지침 파일을 방의 AI들에 맞추고, 만든 것을 대화에 한 줄로 남긴다", async () => {
    const { backend, talk, bodies } = await setup(good);
    const asked: [string, string[]][] = [];
    // 처음 한 번만 만든다. 그다음부터는 만들 것이 없다.
    backend.syncRules = async (folder, ais) => { asked.push([folder, ais]); return asked.length === 1 ? [{ made: "AGENTS.md", from: "CLAUDE.md", how: "link" }] : []; };
    await talk.say(room, "세어 줘");
    // 내 말 다음, AI의 답 앞에 앱의 알림이 남는다.
    expect(await bodies()).toEqual(["user:세어 줘", "app:AGENTS.md를 CLAUDE.md의 바로가기로 만들었습니다.", "ai:파랑\n1 2 3 4 5"]);
    expect(asked[0]).toEqual(["/b/방", ["claude"]]);
    // 사용자 전역의 지침을 빼는 설정은 넘기지 않는다.
    expect(JSON.parse(backend.runs[0].args[backend.runs[0].args.indexOf("--settings") + 1])).not.toHaveProperty("claudeMdExcludes");
    await talk.say(room, "한 번 더");
    expect((await bodies()).filter((b) => b.startsWith("app:")).length).toBe(1);
    // 앱의 알림은 대화가 아니다. AI에게 건네는 대화 기록에 넣지 않는다.
    expect(transcript(await backend.listMessages("r"))).not.toContain("바로가기");
    // 바로가기를 만들지 못한 경우(윈도우의 권한 등)의 문구.
    backend.syncRules = async () => [{ made: "CLAUDE.md", from: "AGENTS.md", how: "same" }, { made: "GEMINI.md", from: "AGENTS.md", how: "copy" }];
    await talk.say(room, "또");
    expect(await bodies()).toContain("app:CLAUDE.md를 AGENTS.md와 같은 파일로 만들었습니다.");
    expect(await bodies()).toContain("app:GEMINI.md를 AGENTS.md의 사본으로 만들었습니다.");
  });

  it("새 앱 알림은 고른 언어로 저장하고 앞서 저장한 알림은 유지한다", async () => {
    const { backend, talk, bodies } = await setup(good);
    backend.syncRules = async () => [{ made: "AGENTS.md", from: "CLAUDE.md", how: "link" }];
    await talk.say(room, "첫 말");
    vi.stubGlobal("navigator", { languages: ["en-US"] });
    await talk.say(room, "둘째 말");
    expect((await bodies()).filter((body) => body.startsWith("app:"))).toEqual([
      "app:AGENTS.md를 CLAUDE.md의 바로가기로 만들었습니다.",
      "app:Created AGENTS.md as a shortcut to CLAUDE.md.",
    ]);
  });

  it("방의 폴더에서, 팀장의 권한과 추론 수준로 띄운다", async () => {
    const { backend, talk } = await setup(good);
    await talk.say(room, "첫째 줄 \"따옴표\"\n둘째 줄 $HOME");
    const run = backend.runs[0];
    expect(run.cmd).toBe("claude");
    expect(run.cwd).toBe("/b/방");
    // 첫 턴에는 역할 지시문이 앞에 붙고, 사용자의 말은 그대로 뒤에 온다.
    expect(run.prompt.startsWith("너는 이 대화방의 팀장이다")).toBe(true);
    expect(run.prompt.endsWith("\n\n---\n\n첫째 줄 \"따옴표\"\n둘째 줄 $HOME")).toBe(true);
    expect(run.args.join(" ")).toContain("--permission-mode manual");
    expect(run.args.join(" ")).toContain("--effort high");
  });

  it("시간 초과된 CLI 업데이트가 남아 있으면 대화를 막고 종료 뒤 다시 보낸다", async () => {
    let finish = () => {};
    const held = new Promise<void>((resolve) => { finish = resolve; });
    const { backend, talk } = await setup(async (run, out, cancelled) => {
      if (run.args[0] === "update") return held;
      if (run.args[0] === "--version") { out("claude 1.9.0"); return; }
      if (run.args[0] === "--help") { out("Commands:\n  update  Install a new release"); return; }
      return good(run, out, cancelled);
    });
    backend.latestCliVersion = async () => "2.0.0";
    const offer = await checkCliVersion(backend, "claude");
    vi.useFakeTimers();
    try {
      const updating = updateCli(backend, "claude", offer, () => false);
      await vi.advanceTimersByTimeAsync(121000);
      expect(await updating).toMatchObject({ result: "timedOut" });
      const ended = pendingCliUpdates(backend).get("claude");
      expect(ended).toBeDefined();
      const runs = backend.runs.length;
      await talk.say(room, "다시 보낼 말");
      expect(backend.runs).toHaveLength(runs);
      expect(talk.state(room.id).problem).toBe("failed");
      finish();
      await ended;
      await talk.retry(room);
      expect(backend.runs).toHaveLength(runs + 1);
      expect(backend.runs.at(-1)?.prompt).toContain("다시 보낼 말");
      expect(talk.state(room.id).problem).toBeNull();
    } finally {
      finish();
      vi.useRealTimers();
    }
  });

  it("답글은 가리킨 말을 남기고, AI에게는 그 말을 인용으로 건넨다. 다시 할 때도 같다", async () => {
    let fail = false;
    const { backend, talk } = await setup(async (run, out, cancelled) => { if (fail) throw "exit:1"; return good(run, out, cancelled); });
    await talk.say(room, "세어 줘");
    const first = (await backend.listMessages("r"))[1];
    fail = true;
    await talk.say(room, "이 부분 다시", [], first.id);
    expect((await backend.listMessages("r")).at(-1)!.replyTo).toBe(first.id);
    const quoted = "[사용자가 앞의 말 하나를 가리켜 답한다. 가리킨 말: 클로드 (팀장)]\n> 파랑\n> 1 2 3 4 5\n\n이 부분 다시";
    expect(bare(backend.runs.at(-1)!.prompt)).toBe(quoted);
    fail = false;
    await talk.retry(room);
    expect(bare(backend.runs.at(-1)!.prompt)).toBe(quoted);
  });

  it("다음 말은 앞의 대화를 이어간다", async () => {
    const { backend, talk } = await setup(good);
    await talk.say(room, "하나");
    await talk.say(room, "둘");
    expect(backend.runs[0].args).not.toContain("--resume");
    expect(backend.runs[1].args.slice(-2)).toEqual(["--resume", SID]);
    // 이어가는 턴에는 지시문을 붙이지 않는다.
    expect(bare(backend.runs[1].prompt)).toBe("둘");
  });

  it("이어가려던 대화가 사라졌으면 새 대화로 다시 한다", async () => {
    let n = 0;
    const { backend, talk, bodies } = await setup(async (run, out, c) => {
      if (n++ === 0) throw "exit:1:No conversation found with session ID: old";
      await good(run, out, c);
    });
    await backend.setSession("r", "claude", "lead", "old");
    await talk.say(room, "하나");
    expect(backend.runs.map((r) => r.args.includes("--resume"))).toEqual([true, false]);
    expect(await bodies()).toEqual(["user:하나", "ai:파랑\n1 2 3 4 5"]);
    expect(await backend.getSession("r", "claude", "lead")).toBe(SID);
  });

  it("서버 오류로 끊기면 그때까지 나온 글을 끊겼다고 적어 남기고, 까닭과 어느 AI인지 알린다", async () => {
    const failed = '{"type":"assistant","message":{"model":"<synthetic>","role":"assistant","content":[{"type":"text","text":"API Error: 529 Overloaded. This is a server-side issue."}]},"error":"server_error"}';
    const end = '{"type":"result","subtype":"success","is_error":true,"api_error_status":529,"result":"API Error: 529 Overloaded."}';
    const seen: string[] = [];
    const backend = memoryBackend(async (_run, out) => { for (const l of [L.init, L.delta1, L.delta2, '{"type":"system","subtype":"api_retry","attempt":2,"max_retries":10,"retry_delay_ms":500,"error_status":529,"error":"overloaded"}', failed, end]) out(l); throw "exit:1:"; });
    await backend.createRoom(room);
    const talk = createTalk(backend, (id) => { const r = talk.state(id).live?.retry; if (r) seen.push(`${r.attempt}/${r.max}:${r.network}:${r.code}`); });
    await talk.say(room, "하나");
    // 다시 시도하는 동안 몇 번째인지 화면에 알린다.
    expect(seen).toContain("2/10:false:529");
    // 오류의 안내문("API Error: …")은 말로 남기지 않는다. 끊기기 전까지 나온 글만 남는다.
    const said = (await backend.listMessages("r")).filter((m) => m.author === "ai");
    expect(said.map((m) => [m.body.includes("API Error"), m.cut, m.body.length > 0])).toEqual([[false, true, true]]);
    // 서버가 낸 상태 코드도 함께 알린다.
    expect(talk.state("r")).toMatchObject({ live: null, work: null, problem: "server", who: "claude", code: 529 });
    // AI에게 건네는 대화에도 끊겼다고 적는다.
    expect(transcript(await backend.listMessages("r"))).toContain("(여기서 답이 끊겼다)");
    // 끊긴 대화의 id는 저장하지 않는다.
    expect(await backend.getSession("r", "claude", "lead")).toBeNull();
  });

  it("서버에 닿지 못했으면 연결 문제로 알리고, 나온 글이 없으면 말을 남기지 않는다", async () => {
    const failed = '{"type":"assistant","message":{"model":"<synthetic>","role":"assistant","content":[{"type":"text","text":"API Error: Connection refused — a firewall or proxy may be blocking it (ECONNREFUSED)"}]},"error":"server_error"}';
    const { backend, talk, bodies } = await setup(async (_run, out) => { for (const l of [L.init, failed, '{"type":"result","subtype":"success","is_error":true,"api_error_status":null,"result":"API Error: Connection refused"}']) out(l); throw "exit:1:"; });
    await talk.say(room, "하나");
    expect(await bodies()).toEqual(["user:하나"]);
    expect(talk.state("r")).toMatchObject({ problem: "network", who: "claude" });
    expect(talk.state("r").code ?? null).toBeNull();
    void backend;
  });

  it("끝까지 한 답과 사용자가 멈춘 답은 끊겼다고 적지 않는다", async () => {
    const { backend, talk } = await setup(good);
    await talk.say(room, "하나");
    expect((await backend.listMessages("r")).filter((m) => m.author === "ai").map((m) => !!m.cut)).toEqual([false]);
  });

  const noModel = (out: (line: string) => void) => { out(JSON.stringify({ type: "assistant", error: "model_not_found", message: { content: [{ type: "text", text: "There's an issue with the selected model." }] } })); throw "exit:1:"; };
  const modelOf = (args: string[]) => (args.includes("--model") ? args[args.indexOf("--model") + 1] : null);

  it("모델이 거절되면 조용히 바꾸지 않고 까닭과 대안을 묻는다. 고른 뒤에만 그 모델로 다시 하고, 고른 것을 저장한다", async () => {
    let n = 0;
    const { backend, talk, bodies } = await setup(async (run, out, c) => {
      if (n++ === 0) noModel(out);
      await good(run, out, c);
    });
    const saying = talk.say(room, "하나");
    await vi.waitFor(() => expect(talk.approvals("r")).toHaveLength(1), { interval: 1 });
    // 답하기 전에는 다시 띄우지 않는다.
    expect(backend.runs.map((r) => modelOf(r.args))).toEqual(["claude-opus-5-5"]);
    expect(talk.state("r").live?.asking).toBe(true);
    const ask = await answerModel(talk, 0);
    expect(ask).toMatchObject({ role: "lead", issue: { reason: "model", ai: "claude", label: "Opus 5.5" } });
    expect(ask.options.map((o) => o.model)).toEqual(["claude-opus-5-6", "claude-sonnet-5-6", "claude-haiku-5-5"]);
    await saying;
    expect(backend.runs.map((r) => modelOf(r.args))).toEqual(["claude-opus-5-5", "claude-opus-5-6"]);
    expect(backend.runs[1].args.join(" ")).toContain("--effort high");
    expect(await bodies()).toEqual(["user:하나", "ai:파랑\n1 2 3 4 5"]);
    expect(talk.state("r").problem).toBeNull();
    // 고른 것은 그 역할에만 남는다. 다음 말은 묻지 않고 그 모델로 간다.
    expect((await backend.listRooms())[0].models).toMatchObject({ lead: "claude-opus-5-6", build: null });
    await talk.say(room, "둘");
    expect(modelOf(backend.runs[2].args)).toBe("claude-opus-5-6");
  });

  it("대안도 거절되면 그것을 뺀 대안을 다시 묻는다. 취소하면 모델 거절로 멈춘다", async () => {
    const { backend, talk, bodies } = await setup(async (_run, out) => noModel(out));
    const saying = talk.say(room, "하나");
    await answerModel(talk, 0);
    await vi.waitFor(() => expect(backend.runs).toHaveLength(2), { interval: 1 });
    const again = await answerModel(talk, false);
    expect(again.options.map((o) => o.model)).not.toContain("claude-opus-5-6");
    await saying;
    expect(backend.runs.map((r) => modelOf(r.args))).toEqual(["claude-opus-5-5", "claude-opus-5-6"]);
    expect(await bodies()).toEqual(["user:하나"]);
    expect(talk.state("r")).toMatchObject({ live: null, problem: "model", who: "claude" });
  });

  it("더 고를 모델이 없으면 모델 거절로 멈춘다. CLI의 기본(가장 비싼 줄일 수 있다)에 맡기지 않는다", async () => {
    let n = 0;
    const backend = memoryBackend(async (_run, out) => {
      if (n++ === 0) { out(JSON.stringify({ type: "error", message: "The 'gpt-x' model is not supported when using Codex with a ChatGPT account." })); throw "exit:1:"; }
      out(JSON.stringify({ type: "thread.started", thread_id: "codex-1" }));
      out(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "파랑" } }));
      out(JSON.stringify({ type: "turn.completed" }));
    });
    // 저장된 모델 하나뿐인 목록.
    await backend.createRoom({ ...room, ais: ["codex"], roles: { lead: "codex", design: "codex", build: "codex", review: "codex" }, models: { lead: "gpt-x" } });
    const talk = createTalk(backend, () => {}, async () => ({ ...EMPTY, codex: [{ id: "gpt-x", name: "x" }] }));
    await talk.say({ ...room, ais: ["codex"], roles: { lead: "codex", design: "codex", build: "codex", review: "codex" }, models: { lead: "gpt-x" } }, "하나");
    expect(backend.runs.map((r) => r.codexTurn?.model)).toEqual(["gpt-x"]);
    expect((await backend.listMessages("r")).filter((m) => m.author === "app")).toEqual([]);
    expect(talk.state("r").problem).toBe("model");
  });

  it("고른 다른 모델로 다시 보냈는데 서버 오류로 끝나면 서버 오류로 알린다", async () => {
    let n = 0;
    const { backend, talk, bodies } = await setup(async (_run, out) => {
      if (n++ === 0) return noModel(out);
      out(L.init);
      out('{"type":"assistant","message":{"model":"<synthetic>","role":"assistant","content":[{"type":"text","text":"API Error: 529 Overloaded. This is a server-side issue."}]},"error":"server_error"}');
      out('{"type":"result","subtype":"success","is_error":true,"api_error_status":529,"result":"API Error: 529 Overloaded."}');
      throw "exit:1:";
    });
    const saying = talk.say(room, "하나");
    await answerModel(talk, 0);
    await saying;
    expect(backend.runs.map((r) => modelOf(r.args))).toEqual(["claude-opus-5-5", "claude-opus-5-6"]);
    expect((await bodies()).filter((b) => b.startsWith("app:"))).toEqual([]);
    expect(talk.state("r")).toMatchObject({ problem: "server", code: 529 });
  });

  it("다시 시도가 받아들여져 답이 시작되면, 글이 오기 전이라도 다시 시도 중 표시를 지운다", async () => {
    const seen: (string | null)[] = [];
    const backend = memoryBackend(async (run, out, c) => {
      out(L.init);
      out('{"type":"system","subtype":"api_retry","attempt":1,"max_retries":10,"retry_delay_ms":500,"error_status":529,"error":"overloaded"}');
      out('{"type":"stream_event","event":{"type":"message_start","message":{}}}');
      await good(run, out, c);
    });
    await backend.createRoom(room);
    const talk = createTalk(backend, (id) => { const l = talk.state(id).live; if (l) seen.push(l.retry ? "retry" : l.text ? "text" : null); });
    await talk.say(room, "하나");
    const i = seen.indexOf("retry");
    expect(i).toBeGreaterThanOrEqual(0);
    // 다시 시도 다음의 첫 바뀜은 글이 아니라 표시를 지운 것이다.
    expect(seen[i + 1]).toBeNull();
  });

  it("역할에 직접 고른 모델이 추천보다 앞선다", async () => {
    const backend = memoryBackend(good);
    await backend.createRoom({ ...room, models: { lead: "claude-fable-5-1" } });
    const talk = createTalk(backend, () => {});
    await talk.say(room, "하나");
    const args = backend.runs[0].args;
    expect(args[args.indexOf("--model") + 1]).toBe("claude-fable-5-1");
  });

  it("고르지 않았으면 추천 모델로 띄운다", async () => {
    const { backend, talk } = await setup(good);
    await talk.say(room, "하나");
    const args = backend.runs[0].args;
    // 추천은 주력 모델(Opus)이다. 별칭이 아니라 정확한 이름으로 넘겨 판을 고정한다. 가장 비싼 모델은 쓰지 않는다.
    expect(args[args.indexOf("--model") + 1]).toBe("claude-opus-5-5");
    expect(args.join(" ")).not.toMatch(/fable/);
  });

  it("로그인이 안 돼 있으면 안내문을 답으로 남기지 않는다", async () => {
    const { backend, talk, bodies } = await setup(async (_r, out) => { for (const l of [L.authAssistant, L.authResult]) out(l); throw "exit:1:"; });
    await talk.say(room, "하나");
    expect(await bodies()).toEqual(["user:하나"]);
    expect(talk.state("r").problem).toBe("auth");
    expect(await backend.getSession("r", "claude", "lead")).toBeNull();
  });

  it("로그인 실패로 끝나면 어느 AI인지 알린다", async () => {
    const { talk } = await setup(async (_run, out) => { out(L.authAssistant); out(L.authResult); throw "exit:1:"; });
    await talk.say(room, "안녕");
    expect(talk.state("r")).toEqual({ live: null, work: null, problem: "auth", who: "claude" });
  });

  const hookFailed = JSON.stringify({ type: "system", subtype: "hook_response", outcome: "error", exit_code: 2 });

  it("모델 거절 뒤 훅이 실패해도 고른 대안으로 다시 한다", async () => {
    let first = true;
    const { backend, talk } = await setup(async (run, out, cancelled) => {
      if (first) {
        first = false;
        out(JSON.stringify({ type: "assistant", error: "model_not_found" }));
        out(hookFailed);
        throw "exit:1:";
      }
      await good(run, out, cancelled);
    });
    const saying = talk.say(room, "하나");
    await answerModel(talk, 0);
    await saying;
    expect(backend.runs.map((run) => modelOf(run.args))).toEqual(["claude-opus-5-5", "claude-opus-5-6"]);
    expect(talk.state("r").problem).toBeNull();
  });

  it("로그인 실패 뒤 훅이 실패해도 로그인 오류를 알린다", async () => {
    const { talk } = await setup(async (_run, out) => {
      out(L.authAssistant);
      out(hookFailed);
      out(L.authResult);
      throw "exit:1:";
    });
    await talk.say(room, "하나");
    expect(talk.state("r").problem).toBe("auth");
  });

  it("정상 답 뒤의 훅 실패는 답을 가리지 않는다", async () => {
    const { talk, bodies } = await setup(async (run, out, cancelled) => {
      await good(run, out, cancelled);
      out(hookFailed);
      throw "exit:1:";
    });
    await talk.say(room, "하나");
    expect(await bodies()).toEqual(["user:하나", "ai:파랑\n1 2 3 4 5"]);
    expect(talk.state("r").problem).toBeNull();
  });

  it("실패한 뒤 다시 하면 말을 또 남기지 않는다", async () => {
    let n = 0;
    const { talk, bodies } = await setup(async (run, out, c) => {
      if (n++ === 0) throw "exit:1:boom";
      await good(run, out, c);
    });
    await talk.say(room, "하나");
    expect(talk.state("r").problem).toBe("failed");
    await talk.retry(room);
    expect(await bodies()).toEqual(["user:하나", "ai:파랑\n1 2 3 4 5"]);
    expect(talk.state("r").problem).toBeNull();
  });

  it("멈추면 그때까지 나온 글만 남고, 문제로 치지 않는다", async () => {
    let started!: () => void;
    const streaming = new Promise<void>((r) => (started = r));
    const { backend, talk, bodies } = await setup(async (_r, out, cancelled) => { out(L.init); out(L.delta1); started(); await cancelled; });
    const saying = talk.say(room, "하나");
    await streaming;
    expect(talk.state("r").live?.text).toBe("파");
    await talk.stop("r");
    await saying;
    expect(await bodies()).toEqual(["user:하나", "ai:파"]);
    expect(talk.state("r")).toEqual({ live: null, work: null, problem: null });
    expect(await backend.getSession("r", "claude", "lead")).toBeNull();
  });

  it("띄우기도 전에 멈추면 띄우지 않는다", async () => {
    const { backend, talk, bodies } = await setup(good);
    const saying = talk.say(room, "하나");
    while (!talk.state("r").live) await Promise.resolve();
    const stopping = talk.stop("r");
    await Promise.all([saying, stopping]);
    expect(backend.runs.length).toBe(0);
    expect(await bodies()).toEqual(["user:하나"]);
    expect(talk.state("r")).toEqual({ live: null, work: null, problem: null });
  });

  it("답하는 중에는 같은 방에서 또 띄우지 않는다", async () => {
    let started!: () => void;
    const streaming = new Promise<void>((r) => (started = r));
    const { backend, talk, bodies } = await setup(async (_r, _out, cancelled) => { started(); await cancelled; });
    const first = talk.say(room, "하나");
    await streaming;
    await talk.say(room, "둘");
    await talk.stop("r");
    await first;
    expect(backend.runs.length).toBe(1);
    expect(await bodies()).toEqual(["user:하나"]);
  });
});

// 가짜 AI: 부를 때마다 차례대로 정해 둔 답을 한다. 명령에 맞는 출력 모양으로 낸다.
function scripted(replies: string[]): FakeCli {
  let n = 0;
  return async (run, out) => {
    const text = replies[n++] ?? "(답이 떨어졌다)";
    // 이어가는 대화는 실제 AI처럼 같은 대화 id로 답한다.
    const resumed = run.cmd === "codex" ? run.codexTurn?.resume : run.args.includes("--resume") ? run.args.at(-1)! : null;
    if (run.cmd === "codex") {
      out(JSON.stringify({ type: "thread.started", thread_id: resumed ?? `codex-${n}` }));
      out(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text } }));
      out(JSON.stringify({ type: "turn.completed" }));
    } else {
      out(JSON.stringify({ type: "system", subtype: "init", session_id: resumed ?? `claude-${n}` }));
      out(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text }] } }));
      out(JSON.stringify({ type: "result", is_error: false, result: text }));
    }
  };
}

describe("1:1 방", () => {
  const solo: Room = { ...room, id: "s", mode: "solo" };
  async function setupSolo(cli: FakeCli) {
    const backend = memoryBackend(cli);
    await backend.createRoom(solo);
    const talk = createTalk(backend, () => {});
    return { backend, talk };
  }

  it("AI 하나가 한 번 답한다. 파일을 고칠 수 있고, 말에는 역할이 없다", async () => {
    const { backend, talk } = await setupSolo(good);
    await talk.say(solo, "세어 줘");
    expect(backend.runs.length).toBe(1);
    const run = backend.runs[0];
    expect(run.prompt.startsWith("너는 이 대화방에서 사용자와 1:1로 일한다")).toBe(true);
    expect(run.prompt.endsWith("\n\n---\n\n세어 줘")).toBe(true);
    // 팀장은 읽기만 하지만, 1:1의 AI는 혼자 일하므로 고칠 수 있다.
    expect(run.args.join(" ")).toContain("--permission-mode acceptEdits");
    expect(backend.fixed.length).toBe(1);
    const said = (await backend.listMessages("s")).map((m) => [m.author, m.ai, m.role]);
    expect(said).toEqual([["user", null, null], ["ai", "claude", null]]);
  });

  it("넘기는 모양을 답에 써도 넘기지 않는다. 다음 말은 같은 대화로 이어간다", async () => {
    const { backend, talk } = await setupSolo(scripted(['할게요.\n<handoff to="build">파일을 만든다</handoff>', "네."]));
    await talk.say(solo, "만들어 줘");
    expect(backend.runs.length).toBe(1);
    expect((await backend.listMessages("s")).at(-1)!.body).toBe("할게요.");
    await talk.say(solo, "고마워");
    expect(backend.runs.length).toBe(2);
    expect(backend.runs[1].args.join(" ")).toContain("--resume");
    expect(bare(backend.runs[1].prompt)).toBe("고마워");
  });

  it("AI가 추천한 다음 말은 화면에 보이지 않고 따로 남는다. 말을 보내면 지워진다", async () => {
    const { backend, talk } = await setupSolo(scripted(["A와 B 중 무엇으로 할까요?\n<next>A로 해 주세요</next>", "네."]));
    await talk.say(solo, "정해 줘");
    expect((await backend.listMessages("s")).at(-1)!.body).toBe("A와 B 중 무엇으로 할까요?");
    expect(talk.next("s")).toBe("A로 해 주세요");
    await talk.say(solo, "B로 해 주세요");
    expect(talk.next("s")).toBeNull();
  });

  it("팀으로 키우면 팀장이 새 대화로 시작하고, 앞의 대화를 글로 건네받는다", async () => {
    const { backend, talk } = await setupSolo(scripted(["메뉴는 커피와 차입니다.", "네, 이어서 하겠습니다."]));
    await talk.say(solo, "메뉴 정해 줘");
    const before = (await backend.listRooms()).find((r) => r.id === "s")!;
    const session = await backend.getSession("s", "claude", "lead");
    expect(session).toBeTruthy();
    const config = { ais: solo.ais, roles: solo.roles, levels: { ...solo.levels, lead: "low" as const } };
    await expect(backend.toTeam("s", { ...config, ais: [] })).rejects.toThrow("no_ai");
    expect((await backend.listRooms()).find((r) => r.id === "s")).toEqual(before);
    expect(await backend.getSession("s", "claude", "lead")).toBe(session);
    await backend.toTeam("s", config);
    expect(await backend.getSession("s", "claude", "lead")).toBeNull();
    const team = (await backend.listRooms()).find((r) => r.id === "s")!;
    expect(team).toMatchObject({ ...config, mode: "team" });
    await talk.say(team, "빵도 넣어 줘");
    const run = backend.runs[1];
    expect(run.args.join(" ")).not.toContain("--resume");
    expect(run.prompt.startsWith("너는 이 대화방의 팀장이다")).toBe(true);
    expect(run.prompt.endsWith("[이 방의 앞선 대화. 이어서 일한다.]\n사용자: 메뉴 정해 줘\n\n클로드: 메뉴는 커피와 차입니다.\n\n---\n\n빵도 넣어 줘")).toBe(true);
    // 팀장은 다시 읽기만 한다.
    expect(run.args.join(" ")).toContain("--permission-mode manual");
    expect((await backend.listMessages("s")).at(-1)!.role).toBe("lead");
    // 팀을 1:1로 줄이는 길은 없다.
    await expect(backend.toTeam("s", config)).rejects.toThrow("not_solo");
  });

  it("AI가 둘 이상이면 1:1 방을 만들 수 없다", async () => {
    const backend = memoryBackend();
    await expect(backend.createRoom({ ...room, id: "x", ais: ["claude", "codex"], mode: "solo" })).rejects.toThrow("bad_mode");
  });
});

describe("넘기기와 교차 검토", () => {
  const duo: Room = { ...room, ais: ["claude", "codex"], roles: oldRoles(["claude", "codex"]) };
  const HANDOFF = '코덱스에게 맡길게요.\n<handoff to="build">\nhello.txt에 안녕이라고 써라.\n</handoff>';
  async function setupDuo(replies: string[], r: Room = duo) {
    const backend = memoryBackend(scripted(replies));
    await backend.createRoom(r);
    const talk = createTalk(backend, () => {});
    const log = async () => (await backend.listMessages("r")).map((m) => (m.author === "user" ? `나: ${m.body}` : `${m.role}/${m.ai}: ${m.body}`));
    return { backend, talk, log };
  }

  it("코덱스 팀장의 공백이 든 인계도 내부 글을 저장하거나 재요청하지 않는다", async () => {
    const r: Room = { ...duo, roles: { ...duo.roles, lead: "codex", build: "claude", review: "codex" } };
    const { backend, talk, log } = await setupDuo([
      '만들기에게 맡기겠습니다.\n< handoff to="build">내부 지시</handoff>',
      "만들었습니다.", "확인했습니다.\n<verdict>pass</verdict>", "마쳤습니다.",
    ], r);
    await talk.say(r, "초대장을 만들어 줘");
    expect(backend.runs).toHaveLength(4);
    expect(backend.runs[1].prompt).toContain("내부 지시");
    expect(await log()).toEqual(["나: 초대장을 만들어 줘", "lead/codex: 만들기에게 맡기겠습니다.", "build/claude: 만들었습니다.", "review/codex: 확인했습니다.", "lead/codex: 마쳤습니다."]);
  });
  it("팀장이 넘기면 만들기가 만들고, 다른 AI가 검토하고, 팀장이 마무리한다", async () => {
    const { backend, talk, log } = await setupDuo([HANDOFF, "hello.txt를 만들었습니다.", "확인했습니다. 문제없습니다.\n<verdict>pass</verdict>", "다 됐어요."]);
    await talk.say(duo, "인사 파일 만들어 줘");
    expect(await log()).toEqual([
      "나: 인사 파일 만들어 줘",
      "lead/claude: 코덱스에게 맡길게요.",
      "build/codex: hello.txt를 만들었습니다.",
      "review/claude: 확인했습니다. 문제없습니다.",
      "lead/claude: 다 됐어요.",
    ]);
    const [lead, build, review, wrap] = backend.runs;
    // 만들기만 폴더 안을 고칠 수 있다.
    expect(build.cmd).toBe("codex");
    // 셸은 읽기 전용이고 만들기의 파일 변경만 따로 검사한다.
    expect(build.args[0]).toBe("app-server");
    expect(build.codexTurn?.write).toBe(true);
    const fs = build.args.find((a) => /^permissions\.office-[\w-]+\.filesystem=/.test(a))!;
    expect(fs).not.toContain('"write"');
    expect(fs).toContain('"/Users/me/.ssh"="none"');
    expect(build.args.join(" ")).toMatch(/permissions\.office-[\w-]+\.network=\{enabled=false\}/);
    expect(lead.args.join(" ")).toContain("--permission-mode manual");
    expect(review.args.join(" ")).toContain("--permission-mode manual");
    // 만들기는 팀장의 지시만 받는다. 사용자와 팀장의 대화는 보지 못한다.
    expect(build.prompt.startsWith("너는 이 팀의 만들기 담당이다")).toBe(true);
    expect(build.prompt.endsWith("[팀장의 지시]\nhello.txt에 안녕이라고 써라.")).toBe(true);
    // 검토는 요청, 지시, 보고를 모두 받는다. 팀장과 같은 AI여도 대화는 따로다.
    expect(review.prompt.startsWith("너는 이 팀의 검토 담당이다")).toBe(true);
    for (const part of ["[사용자의 요청]\n인사 파일 만들어 줘", "[팀장의 지시]\nhello.txt에 안녕이라고 써라.", "[만들기의 보고]\nhello.txt를 만들었습니다."]) expect(review.prompt).toContain(part);
    expect(review.args).not.toContain("--resume");
    // 팀장은 자기 대화를 이어서 결과를 받는다.
    expect(wrap.args.slice(-2)).toEqual(["--resume", "claude-1"]);
    expect(wrap.prompt).toContain("[검토 결과: 통과]\n확인했습니다. 문제없습니다.");
    // 코덱스가 승인받은 변경 밖의 파일을 앱이 다시 쓰지 않는다.
    expect(backend.fixed).toEqual([]);
  });

  it("검토는 만들기 전후의 폴더를 비교한 목록을 받는다. 고친 뒤에도 만들기 전과 비교한다", async () => {
    const { backend, talk } = await setupDuo([HANDOFF, "만들었습니다.", "notes.txt는 시키지 않았습니다.\n<verdict>fix</verdict>", "지웠습니다.", "문제없습니다.\n<verdict>pass</verdict>", "다 됐어요."]);
    // 만들기 전, 처음 만든 뒤, 고친 뒤.
    const states: [string, number, number][][] = [
      [["old.txt", 1, 1], ["keep.txt", 1, 1]],
      [["old.txt", 2, 9], ["keep.txt", 1, 1], ["hello.txt", 1, 9], ["notes.txt", 1, 9]],
      [["old.txt", 2, 9], ["keep.txt", 1, 1], ["hello.txt", 1, 9]],
    ];
    backend.folderState = async () => states.shift() ?? null;
    await talk.say(duo, "인사 파일 만들어 줘");
    const reviews = backend.runs.filter((r) => r.prompt.includes("이 폴더의 파일을 직접 읽고 검토해 줘."));
    expect(reviews[0].prompt).toContain("[만들기가 바꾼 파일: 앱이 만들기 전후의 폴더를 비교한 것]\n새로 생김:\n- hello.txt\n- notes.txt\n바뀜:\n- old.txt\n\n이 폴더의");
    expect(reviews[1].prompt).toContain("새로 생김:\n- hello.txt\n바뀜:\n- old.txt\n\n이 폴더의");
  });

  it("폴더를 읽지 못하면 바꾼 파일 목록을 붙이지 않는다", async () => {
    const { backend, talk } = await setupDuo([HANDOFF, "만들었습니다.", "문제없습니다.\n<verdict>pass</verdict>", "다 됐어요."]);
    await talk.say(duo, "인사 파일 만들어 줘");
    expect(backend.runs[2].prompt).not.toContain("[만들기가 바꾼 파일: 앱이");
  });

  it("검토가 고치라고 하면 만들기가 고치고, 한 번 더 검토한다", async () => {
    const { backend, talk, log } = await setupDuo([
      HANDOFF,
      "hello.txt를 만들었습니다.",
      "내용이 '안녕'이 아니라 '안뇽'입니다.\n<verdict>fix</verdict>",
      "'안녕'으로 고쳤습니다.",
      "고쳐졌습니다.\n<verdict>pass</verdict>",
      "다 됐어요.",
    ]);
    await talk.say(duo, "인사 파일 만들어 줘");
    expect((await log()).slice(2)).toEqual([
      "build/codex: hello.txt를 만들었습니다.",
      "review/claude: 내용이 '안녕'이 아니라 '안뇽'입니다.",
      "build/codex: '안녕'으로 고쳤습니다.",
      "review/claude: 고쳐졌습니다.",
      "lead/claude: 다 됐어요.",
    ]);
    const fix = backend.runs[3];
    expect(fix.codexTurn?.resume).toBe("codex-2");
    expect(fix.prompt).toBe(CODEX_COMMAND_REMINDER + "[검토의 지적]\n내용이 '안녕'이 아니라 '안뇽'입니다.\n\n지적된 것을 고치고 무엇을 고쳤는지 보고해 줘. 사용자가 고치라고 하지 않은 원자료는 고치지 않는다.");
    expect(backend.runs[5].prompt).toContain("[만들기의 보고]\n'안녕'으로 고쳤습니다.");
  });

  it("만들기와 검토는 넘겨받은 일마다 새 대화로 시작한다. 팀장은 이어간다", async () => {
    const pass = "문제없습니다.\n<verdict>pass</verdict>";
    const { backend, talk } = await setupDuo([HANDOFF, "만들었습니다.", pass, "다 됐어요.", HANDOFF, "또 만들었습니다.", pass, "또 됐어요."]);
    await talk.say(duo, "인사 파일 만들어 줘");
    await talk.say(duo, "하나 더 만들어 줘");
    const [lead, build, review] = backend.runs.slice(4);
    expect(lead.args.slice(-2)).toEqual(["--resume", "claude-1"]);
    expect(build.args).not.toContain("resume");
    expect(build.prompt.startsWith("너는 이 팀의 만들기 담당이다")).toBe(true);
    expect(review.args).not.toContain("--resume");
    expect(review.prompt.startsWith("너는 이 팀의 검토 담당이다")).toBe(true);
  });

  it("검토가 판정 한 줄만 써도 검토의 말이 남는다", async () => {
    const { backend, talk, log } = await setupDuo([HANDOFF, "만들었습니다.", "<verdict>pass</verdict>", "다 됐어요."]);
    await talk.say(duo, "인사 파일 만들어 줘");
    expect((await log())[3]).toBe("review/claude: 고칠 것이 없습니다.");
    expect(backend.runs[3].prompt).toContain("[검토 결과: 통과]\n고칠 것이 없습니다.");
  });

  it("고친 뒤에도 남으면 더 돌리지 않고 팀장에게 그대로 알린다", async () => {
    const { backend, talk } = await setupDuo([HANDOFF, "만들었습니다.", "틀렸습니다.\n<verdict>fix</verdict>", "고쳤습니다.", "아직 틀렸습니다.\n<verdict>fix</verdict>", "문제가 남았어요."]);
    await talk.say(duo, "인사 파일 만들어 줘");
    expect(backend.runs.length).toBe(6);
    expect(backend.runs[5].prompt).toContain("[검토 결과: 고칠 것이 남음]\n아직 틀렸습니다.");
  });

  it("팀장이 넘긴다고 말만 하고 모양을 빠뜨리면 한 번 되묻고, 모양이 오면 넘긴다", async () => {
    const { backend, talk, log } = await setupDuo([
      "만들기에게 `index.html` 파일 하나로 가계부를 만드는 일을 맡기겠습니다.\n\n< h >",
      '<handoff to="build">\nindex.html에 가계부를 만들어라.\n</handoff>',
      "index.html을 만들었습니다.",
      "문제없습니다.\n<verdict>pass</verdict>",
      "다 됐어요.",
    ]);
    await talk.say(duo, "가계부 만들어 줘");
    // 되물은 답은 모양뿐이라 대화에 남지 않는다.
    expect(await log()).toEqual([
      "나: 가계부 만들어 줘",
      "lead/claude: 만들기에게 `index.html` 파일 하나로 가계부를 만드는 일을 맡기겠습니다.",
      "build/codex: index.html을 만들었습니다.",
      "review/claude: 문제없습니다.",
      "lead/claude: 다 됐어요.",
    ]);
    // 되묻기는 팀장의 대화를 이어서 한다.
    expect(backend.runs[1].args.slice(-2)).toEqual(["--resume", "claude-1"]);
    expect(bare(backend.runs[1].prompt).startsWith("[앱의 알림]")).toBe(true);
    expect(backend.runs[2].prompt.endsWith("[팀장의 지시]\nindex.html에 가계부를 만들어라.")).toBe(true);
  });

  it("되물었는데 넘기지 않겠다고 하면 거기서 끝나고, 새 말은 남지 않는다", async () => {
    const { backend, talk, log } = await setupDuo(["만들기에게 맡기면 금방 됩니다. 원하시면 말씀해 주세요.", '<handoff to="none"></handoff>']);
    await talk.say(duo, "이거 오래 걸려?");
    expect(await log()).toEqual(["나: 이거 오래 걸려?", "lead/claude: 만들기에게 맡기면 금방 됩니다. 원하시면 말씀해 주세요."]);
    expect(backend.runs.length).toBe(2);
    expect(talk.state("r")).toEqual({ live: null, work: null, problem: null });
  });

  describe("글자 수를 정한 요청", () => {
    const SHORTEN = "문자로 쓰게 같은 파일에 공백 포함 100자 이내로 줄여 줘.";
    const ONLY = '<handoff to="build">[사용자가 한 말]\n100자 이내로 줄여 줘.\n답장.txt를 고친다.</handoff>';
    const pass = "<verdict>pass</verdict>";
    const memo: FileStamp = ["메모.txt", 1, 1];
    const FIX_LINE = "글자 수 정정: 저장한 글 전체는 75자입니다 (공백 포함, 앞뒤 공백 제외).\n\nAI가 쓴 원문:";
    /** 만들기를 부를 때마다 답장.txt가 바뀐다. lengths는 셀 때마다의 값이다. */
    async function setupLength(replies: string[], lengths: (number | null)[], r: Room = duo, files: string[] = ["답장.txt"]) {
      const made = await setupDuo(replies, r);
      const { backend } = made;
      const run = backend.runCli.bind(backend);
      let version = 1;
      backend.runCli = async (...args) => {
        await run(...args);
        if (args[0].codexTurn?.write) version++;
      };
      const folderState = vi.spyOn(backend, "folderState").mockImplementation(async () => [memo, ...files.map((path): FileStamp => [path, 1, version])]);
      const textLength = vi.spyOn(backend, "textLength").mockImplementation(async () => lengths.shift() ?? null);
      return { ...made, textLength, folderState };
    }

    it("75자인 글을 만들기, 검토, 팀장이 67자라고 해도 앱이 센 75자가 먼저 보인다", async () => {
      const wrong = "답장을 67자로 줄였습니다. 100자 이내입니다.";
      const { backend, talk, log, textLength, folderState } = await setupLength([ONLY, "67자로 줄였습니다.", `67자로 확인했습니다.\n${pass}`, wrong], [75]);
      await talk.say(duo, SHORTEN);
      expect(await log()).toEqual([
        `나: ${SHORTEN}`,
        "lead/claude: 만들기에게 맡기겠습니다.",
        `build/codex: ${FIX_LINE}\n\n67자로 줄였습니다.`,
        `review/claude: ${FIX_LINE}\n\n67자로 확인했습니다.`,
        `lead/claude: ${FIX_LINE}\n\n${wrong}`,
      ]);
      expect(textLength.mock.calls).toEqual([["r", "답장.txt"]]);
      // 만들기 전과 뒤에 한 번씩만 읽는다. 글자 수와 바꾼 파일 목록이 같은 결과를 쓴다.
      expect(folderState).toHaveBeenCalledTimes(2);
      const [, build, review, wrap] = backend.runs;
      expect(build.prompt).toContain("그때는 답에 네가 센 글자 수를 적지 않는다");
      expect(review.prompt).toContain("- 답장.txt\n\n[앱이 센 글자 수]\n결과물 파일 전체: 75자");
      expect(wrap.prompt).toContain("[앱이 센 글자 수]\n결과물 파일 전체: 75자");
      expect(backend.runs).toHaveLength(4);
    });

    it("글자 수를 말하지 않은 답에도 실제 값을 먼저 적는다", async () => {
      const { talk, log } = await setupLength([ONLY, "줄였습니다.", pass, "답장을 줄였습니다."], [75]);
      await talk.say(duo, SHORTEN);
      expect((await log()).slice(2)).toEqual(["build/codex: 줄였습니다.", "review/claude: 고칠 것이 없습니다.", "lead/claude: 저장한 글 전체: 75자 (공백 포함, 앞뒤 공백 제외)\n\n답장을 줄였습니다."]);
    });

    it("고친 뒤와 다음 요청에서 다시 세고, 앞의 값을 쓰지 않는다", async () => {
      const { backend, talk, log, textLength } = await setupLength([
        ONLY, "줄였습니다.", "길이를 넘었습니다.\n<verdict>fix</verdict>", "더 줄였습니다.", pass, "마쳤습니다.",
        ONLY, "다시 줄였습니다.", pass, "또 마쳤습니다.",
      ], [120, 75, 60]);
      await talk.say(duo, SHORTEN);
      await talk.say(duo, "답장을 더 짧게 해 줘");
      const reviews = backend.runs.filter((r) => r.prompt.includes("검토해 줘.")).map((r) => /전체: (\d+)자/.exec(r.prompt)?.[1]);
      expect(reviews).toEqual(["120", "75", "60"]);
      expect((await log()).filter((m) => m.includes("저장한 글 전체"))).toEqual(["lead/claude: 저장한 글 전체: 75자 (공백 포함, 앞뒤 공백 제외)\n\n마쳤습니다.", "lead/claude: 저장한 글 전체: 60자 (공백 포함, 앞뒤 공백 제외)\n\n또 마쳤습니다."]);
      expect(textLength).toHaveBeenCalledTimes(3);
    });

    it("제한을 넘은 채 끝나면 통과한 것처럼 알리지 않는다", async () => {
      const fix = "길이를 넘었습니다.\n<verdict>fix</verdict>";
      const { backend, talk, log } = await setupLength([ONLY, "줄였습니다.", fix, "줄였습니다.", fix, "100자 이내로 줄였습니다."], [120, 107]);
      await talk.say(duo, SHORTEN);
      expect(backend.runs[5].prompt).toContain("[검토 결과: 고칠 것이 남음]");
      expect((await log()).at(-1)).toBe("lead/claude: 저장한 글 전체: 107자 (공백 포함, 앞뒤 공백 제외)\n\n100자 이내로 줄였습니다.");
    });

    it.each([
      ["읽지 못하면", ["답장.txt"], 1],
      ["글이 여럿 바뀌면", ["답장.txt", "문자.txt"], 0],
    ])("%s 짐작하지 않고, AI가 적은 수치도 확인된 값이 아니라고 알린다", async (_name, files, calls) => {
      const { backend, talk, log, textLength } = await setupLength([ONLY, "줄였습니다.", pass, "67자로 줄였습니다."], [null], duo, files);
      await talk.say(duo, SHORTEN);
      expect((await log()).at(-1)).toBe("lead/claude: 저장한 글의 글자 수: 확인하지 못했습니다.\n\nAI가 쓴 원문:\n\n67자로 줄였습니다.");
      for (const i of [2, 3]) expect(backend.runs[i].prompt).toContain("[앱이 센 글자 수]\n확인하지 못했다.");
      expect(textLength).toHaveBeenCalledTimes(calls);
    });

    it("길이를 정하지 않은 요청에서는 세지 않고 답도 그대로 둔다", async () => {
      const plain = '<handoff to="build">메모.txt를 보고 답장.txt를 쓴다.</handoff>';
      const { backend, talk, log, textLength } = await setupLength([plain, "썼습니다.", pass, "제3자에게 보낼 글을 67자로 썼습니다."], [75]);
      await talk.say(duo, "제3자에게 보낼 답장을 써 줘");
      expect((await log()).at(-1)).toBe("lead/claude: 제3자에게 보낼 글을 67자로 썼습니다.");
      expect(textLength).not.toHaveBeenCalled();
      expect(backend.runs.every((r) => !r.prompt.includes("[앱이 센 글자 수]") && !r.prompt.includes(PROMPTS.counting))).toBe(true);
    });

    // 맥 실측에서 넘기기 전에 초안과 62자를 보였는데 저장한 글은 80자였다.
    const EARLY = "[추천 답장]\n주문번호와 파손 사진을 보내 주세요.\n\n총 62자이며, `답장.txt`에 줄이겠습니다.";
    const NOTE = "아직 저장 전입니다. 아래 글자 수는 저장한 글을 센 값이 아닙니다.";
    it.each([
      ["바로 넘기면", [`${EARLY}\n${ONLY}`]],
      ["되물어 넘기면", [`${EARLY} 만들기에게 맡기겠습니다.\n< h >`, ONLY]],
    ])("넘기기 전에 적은 글자 수는 저장 전임을 먼저 알린다: %s", async (_name, leads) => {
      const { talk, log } = await setupLength([...leads, "줄였습니다.", pass, "답장을 줄였습니다."], [80]);
      await talk.say(duo, SHORTEN);
      const said = (await log()).filter((m) => m.startsWith("lead"));
      expect(said[0].startsWith(`lead/claude: ${NOTE}\n\n${EARLY}`)).toBe(true);
      expect(said.slice(1)).toEqual(["lead/claude: 저장한 글 전체: 80자 (공백 포함, 앞뒤 공백 제외)\n\n답장을 줄였습니다."]);
    });

    it("이어서 또 넘기는 답에는 붙이지 않고 마지막 답에만 붙인다", async () => {
      const { talk, log } = await setupLength([ONLY, "줄였습니다.", pass, `하나 더 맡기겠습니다.\n${ONLY}`, "고쳤습니다.", pass, "마쳤습니다."], [90, 75]);
      await talk.say(duo, SHORTEN);
      expect((await log()).filter((m) => m.startsWith("lead"))).toEqual(["lead/claude: 만들기에게 맡기겠습니다.", "lead/claude: 하나 더 맡기겠습니다.", "lead/claude: 저장한 글 전체: 75자 (공백 포함, 앞뒤 공백 제외)\n\n마쳤습니다."]);
    });

    const alone: Room = { ...room, mode: "solo", ais: ["codex"], roles: oldRoles(["codex"]) };
    it("1:1에서도 저장한 글을 세어 틀린 값을 정정한다", async () => {
      const { backend, talk, textLength } = await setupLength(["67자로 줄였습니다."], [75], alone);
      await talk.say(alone, SHORTEN);
      expect((await backend.listMessages("r")).at(-1)!.body).toBe(`${FIX_LINE}\n\n67자로 줄였습니다.`);
      expect(textLength.mock.calls).toEqual([["r", "답장.txt"]]);
      expect(backend.runs).toHaveLength(1);
    });

    it("1:1에서 저장한 글이 없으면 답을 그대로 둔다", async () => {
      const { backend, talk, textLength } = await setupLength(["안녕하세요. 반갑습니다. (13자)"], [], alone, []);
      await talk.say(alone, "100자 이내로 인사말 하나 알려 줘");
      expect((await backend.listMessages("r")).at(-1)!.body).toBe("안녕하세요. 반갑습니다. (13자)");
      expect(textLength).not.toHaveBeenCalled();
    });
  });

  it("맡긴다는 말 없이 넘기기 모양이 깨져도 한 번 되물어 넘긴다", async () => {
    const { backend, talk, log } = await setupDuo(["< h >", '<handoff to="build">메모를 정리한다.</handoff>', "정리했습니다.", "<verdict>pass</verdict>", "마쳤습니다."]);
    await talk.say(duo, "메모 정리해 줘");
    expect(backend.runs).toHaveLength(5);
    expect(await log()).toEqual(["나: 메모 정리해 줘", "lead/claude: 만들기에게 맡기겠습니다.", "build/codex: 정리했습니다.", "review/claude: 고칠 것이 없습니다.", "lead/claude: 마쳤습니다."]);
  });

  it.each([["또 깨지면", "< h >"], ["비면", ""], ["넘기지 않겠다고만 하면", '<handoff to="none"></handoff>']])("깨진 넘기기 모양뿐이라 되물은 답도 %s 실패로 알리고, 다시 하면 이어진다", async (_name, second) => {
    const { backend, talk, log } = await setupDuo(["< h >", second, '<handoff to="build">메모를 정리한다.</handoff>', "정리했습니다.", "<verdict>pass</verdict>", "마쳤습니다."]);
    await talk.say(duo, "메모 정리해 줘");
    expect(backend.runs).toHaveLength(2);
    expect(await log()).toEqual(["나: 메모 정리해 줘"]);
    expect(talk.state("r")).toMatchObject({ live: null, work: null, problem: "failed", who: "claude" });
    await talk.retry(duo);
    expect(backend.runs).toHaveLength(6);
    expect((await log()).at(-1)).toBe("lead/claude: 마쳤습니다.");
    expect(talk.state("r").problem).toBeNull();
  });

  describe("<task>로 감싼 내부 지시만 답한 팀장", () => {
    const BARE = "<task>\n[사용자가 한 말]\n메모.txt 보고 정산.txt에 정리해 줘.\n만들 파일: 정산.txt\n</task>";
    it("지시를 드러내지 않고 한 번 되물어, 온전한 모양이 오면 넘긴다", async () => {
      const { backend, talk, log } = await setupDuo([BARE, '<handoff to="build">정산.txt를 만든다.</handoff>', "정리했습니다.", "<verdict>pass</verdict>", "마쳤습니다."]);
      await talk.say(duo, "정산해 줘");
      expect(await log()).toEqual(["나: 정산해 줘", "lead/claude: 만들기에게 맡기겠습니다.", "build/codex: 정리했습니다.", "review/claude: 고칠 것이 없습니다.", "lead/claude: 마쳤습니다."]);
      expect(bare(backend.runs[1].prompt)).toBe(PROMPTS.remind);
      // 만들기는 되물어 받은 지시만 받는다.
      expect(backend.runs[2].prompt).toContain("[팀장의 지시]\n정산.txt를 만든다.");
      expect(backend.runs[2].prompt).not.toContain("만들 파일: 정산.txt");
      expect(backend.runs).toHaveLength(5);
    });
    it("되물어도 같은 모양이면 만들기를 띄우지 않고 실패로 알린다", async () => {
      const { backend, talk, log } = await setupDuo([BARE, BARE]);
      await talk.say(duo, "정산해 줘");
      expect(backend.runs).toHaveLength(2);
      expect(await log()).toEqual(["나: 정산해 줘"]);
      expect(talk.state("r")).toMatchObject({ live: null, work: null, problem: "failed", who: "claude" });
    });
    it("1:1에서는 AI의 글을 그대로 남긴다", async () => {
      const alone: Room = { ...room, mode: "solo" };
      const { backend, talk } = await setupDuo([BARE], alone);
      await talk.say(alone, "예시를 보여 줘");
      expect((await backend.listMessages("r")).at(-1)!.body).toBe(BARE);
      expect(backend.runs).toHaveLength(1);
    });
  });

  describe("맡긴다는 말 뒤에 깨진 넘기기를 쓴 팀장", () => {
    const SAY = "만들기에게 맡기겠습니다.";
    const BROKEN = `${SAY}\n<ھیandoff to="build">\n[사용자가 한 말]\n“메모.txt에서 할 일만 추려 줘.”\n\n볼 자료: \`메모.txt\`\n</handoff>`;
    const GOOD = '<handoff to="build">할일.txt를 만든다.</handoff>';
    it.each([["모양만 오면", GOOD, 1], ["같은 말을 붙여 오면", `${SAY}\n${GOOD}`, 2]])("지시만 가리고 되물어 %s 한 번 넘긴다", async (_name, second, says) => {
      const { backend, talk, log } = await setupDuo([BROKEN, second, "정리했습니다.", "<verdict>pass</verdict>", "마쳤습니다."]);
      await talk.say(duo, "할 일만 추려 줘");
      expect(await log()).toEqual(["나: 할 일만 추려 줘", ...Array(says).fill(`lead/claude: ${SAY}`), "build/codex: 정리했습니다.", "review/claude: 고칠 것이 없습니다.", "lead/claude: 마쳤습니다."]);
      expect(backend.runs[2].prompt).not.toContain("할 일만 추려 줘.”");
      expect(backend.runs).toHaveLength(5);
    });
    it("깨진 모양만 온 뒤 되물은 답에 맡긴다는 말이 있으면 앱이 같은 말을 또 적지 않는다", async () => {
      const { talk, log } = await setupDuo(["< h >", `${SAY}\n${GOOD}`, "정리했습니다.", "<verdict>pass</verdict>", "마쳤습니다."]);
      await talk.say(duo, "할 일만 추려 줘");
      expect((await log()).filter((m) => m.endsWith(SAY))).toHaveLength(1);
    });
    it.each([["또 깨지면", BROKEN], ["맡긴다는 말뿐이면", SAY], ["비면", ""], ["넘기지 않겠다고 하면", '<handoff to="none"></handoff>']])("되물은 답도 %s 맡긴 것처럼 끝내지 않고 실패로 알린다", async (_name, second) => {
      const { backend, talk, log } = await setupDuo([BROKEN, second]);
      await talk.say(duo, "할 일만 추려 줘");
      expect(backend.runs).toHaveLength(2);
      expect((await log()).every((m) => m === "나: 할 일만 추려 줘" || m === `lead/claude: ${SAY}`)).toBe(true);
      expect(talk.state("r")).toMatchObject({ live: null, work: null, problem: "failed", who: "claude" });
    });
    it("되물은 답이 합의안 카드를 내면 넘기기가 함께 와도 시작하지 않는다", async () => {
      const { backend, talk } = await setupDuo([BROKEN, `정리했습니다.\n<confirm kind="plan" summary="진행할까요?">목표: 할 일</confirm>\n${GOOD}`]);
      await talk.say(duo, "할 일만 추려 줘");
      expect(backend.runs).toHaveLength(2);
      expect((await backend.listConfirms("r")).map((c) => [c.kind, c.status])).toEqual([["plan", "pending"]]);
      expect(talk.state("r")).toEqual({ live: null, work: null, problem: null });
    });
    it("되물은 답이 카드뿐이면 카드를 두고 실패로 보지 않는다", async () => {
      const { backend, talk } = await setupDuo([BROKEN, '<confirm kind="run" summary="시험을 돌릴까요?">npm test</confirm>']);
      await talk.say(duo, "할 일만 추려 줘");
      expect((await backend.listConfirms("r")).map((c) => c.kind)).toEqual(["run"]);
      expect(talk.state("r").problem).toBeNull();
    });
  });

  it("되물은 답에 할 말이 있으면 실패로 보지 않는다", async () => {
    const { talk, log } = await setupDuo(["< h >", "어떤 메모인지 알려 주세요."]);
    await talk.say(duo, "메모 정리해 줘");
    expect((await log()).at(-1)).toBe("lead/claude: 어떤 메모인지 알려 주세요.");
    expect(talk.state("r").problem).toBeNull();
  });

  describe("넘기기 모양만 답한 팀장", () => {
    const ONLY = '<handoff to="build">내부 지시</handoff>';
    const rest = ["만들었습니다.", "문제없습니다.\n<verdict>pass</verdict>", "다 됐어요."];

    it("실제로 넘기면 앱이 팀장의 말로 한 번 알리고, AI를 더 부르거나 지시를 드러내지 않는다", async () => {
      const { backend, talk, log } = await setupDuo([ONLY, ...rest]);
      await talk.say(duo, "만들어 줘");
      expect(await log()).toEqual(["나: 만들어 줘", "lead/claude: 만들기에게 맡기겠습니다.", "build/codex: 만들었습니다.", "review/claude: 문제없습니다.", "lead/claude: 다 됐어요."]);
      expect(backend.runs).toHaveLength(4);
      expect(talk.state("r")).toEqual({ live: null, work: null, problem: null });
    });

    it("설계로 넘길 때와 영어 화면에서도 맡는 쪽을 알린다", async () => {
      vi.stubGlobal("navigator", { languages: ["en-US"] });
      const { talk, log } = await setupDuo(['<handoff to="design">Plan it</handoff>', "One file.", "Done."]);
      await talk.say(duo, "Plan a page");
      expect(await log()).toEqual(["나: Plan a page", "lead/claude: I'll hand this to Design.", "design/claude: One file.", "lead/claude: Done."]);
    });

    it("한도를 넘겨 넘기지 않은 답에는 알리지 않는다", async () => {
      const again = '<handoff to="design">다시 정해라.</handoff>';
      const { backend, talk, log } = await setupDuo(Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? again : "정했습니다.")));
      await talk.say(duo, "끝없이");
      expect(backend.runs).toHaveLength(7);
      expect((await log()).filter((m) => m === "lead/claude: 설계에게 맡기겠습니다.")).toHaveLength(3);
      expect((await log()).at(-1)).toBe("design/claude: 정했습니다.");
    });

    it("합의안 카드가 떠 있어 설계로 넘기지 않으면 알리지 않는다", async () => {
      const { backend, talk, log } = await setupDuo(['정리했습니다.\n<confirm kind="plan" summary="진행할까요?">목표: 가계부</confirm>', '<handoff to="design">가계부</handoff>']);
      await talk.say(duo, "가계부 만들자");
      await talk.say(duo, "진행해");
      expect(backend.runs).toHaveLength(2);
      expect(await log()).toEqual(["나: 가계부 만들자", "lead/claude: 정리했습니다.", "나: 진행해"]);
    });

    it("답을 저장하는 사이에 멈추면 알리지도 넘기지도 않는다", async () => {
      const { backend, talk, log } = await setupDuo([ONLY, ...rest]);
      const save = backend.setSession.bind(backend);
      let stopping: Promise<void> | undefined;
      vi.spyOn(backend, "setSession").mockImplementation(async (...args) => {
        await save(...args);
        stopping ??= talk.stop("r");
      });
      await talk.say(duo, "만들어 줘");
      await stopping;
      expect(backend.runs).toHaveLength(1);
      expect(await log()).toEqual(["나: 만들어 줘"]);
    });

    it("알림을 저장하지 못해도 넘긴 일은 실패로 보이지 않고 한 번만 돈다", async () => {
      const { backend, talk, log } = await setupDuo([ONLY, ...rest]);
      const add = backend.addMessage.bind(backend);
      vi.spyOn(backend, "addMessage").mockImplementation(async (m) => {
        if (m.body === "만들기에게 맡기겠습니다.") throw new Error("disk");
        return add(m);
      });
      await talk.say(duo, "만들어 줘");
      expect(await log()).toEqual(["나: 만들어 줘", "build/codex: 만들었습니다.", "review/claude: 문제없습니다.", "lead/claude: 다 됐어요."]);
      expect(backend.runs).toHaveLength(4);
      expect(talk.state("r").problem).toBeNull();
    });
  });

  it("넘긴다는 말이 없으면 되묻지 않는다", async () => {
    const { backend, talk } = await setupDuo(["파랑입니다."]);
    await talk.say(duo, "무슨 색?");
    expect(backend.runs.length).toBe(1);
  });

  it("설계에게 넘기면 답을 팀장이 받아 이어서 정한다", async () => {
    const { backend, talk, log } = await setupDuo(['설계부터 할게요.\n<handoff to="design">구조를 정해라.</handoff>', "파일 하나면 됩니다.", "설계가 끝났어요."]);
    await talk.say(duo, "홈페이지 만들자");
    expect(await log()).toEqual(["나: 홈페이지 만들자", "lead/claude: 설계부터 할게요.", "design/claude: 파일 하나면 됩니다.", "lead/claude: 설계가 끝났어요."]);
    expect(bare(backend.runs[2].prompt)).toBe("[설계의 답]\n파일 하나면 됩니다.\n\n이어서 할 일을 정해 줘.");
  });

  it("팀장이 계속 넘겨도 정해진 횟수에서 멈춘다", async () => {
    const again = '또 맡길게요.\n<handoff to="design">다시 정해라.</handoff>';
    const { backend, talk } = await setupDuo(Array.from({ length: 20 }, (_, i) => (i % 2 === 0 ? again : "정했습니다.")));
    await talk.say(duo, "끝없이");
    // 팀장 4번(처음 + 넘긴 뒤 3번), 설계 3번.
    expect(backend.runs.length).toBe(7);
    // 설계는 넘겨받을 때마다 새 대화로 시작한다.
    for (const i of [1, 3, 5]) {
      expect(backend.runs[i].args).not.toContain("--resume");
      expect(backend.runs[i].prompt.startsWith("너는 이 팀의 설계 담당이다")).toBe(true);
    }
    expect(talk.state("r")).toEqual({ live: null, work: null, problem: null });
  });

  it("AI가 하나뿐이어도 역할마다 대화를 따로 열어 같은 흐름이 끝난다", async () => {
    const { backend, talk, log } = await setupDuo([HANDOFF, "만들었습니다.", "문제없습니다.\n<verdict>pass</verdict>", "다 됐어요."], room);
    await talk.say(room, "인사 파일 만들어 줘");
    expect((await log()).map((l) => l.split(":")[0])).toEqual(["나", "lead/claude", "build/claude", "review/claude", "lead/claude"]);
    expect(backend.runs.map((r) => r.args.includes("--resume"))).toEqual([false, false, false, true]);
    expect(backend.runs[1].args.join(" ")).toContain("--permission-mode acceptEdits");
    expect(await backend.getSession("r", "claude", "build")).toBe("claude-2");
    expect(await backend.getSession("r", "claude", "review")).toBe("claude-3");
  });

  it("붙인 파일은 글 뒤에 경로로 가고, 이미지는 코덱스에게 옵션으로도 간다", async () => {
    const { backend, talk } = await setupDuo([HANDOFF, "만들었습니다.", "문제없습니다.\n<verdict>pass</verdict>", "다 됐어요."]);
    await talk.say(duo, "이 색으로 만들어 줘", ["첨부/pic.png", "메모.txt"]);
    const [lead, build] = backend.runs;
    expect(lead.prompt.endsWith("이 색으로 만들어 줘\n\n[붙인 파일]\n- 첨부/pic.png\n- 메모.txt")).toBe(true);
    expect(lead.args).not.toContain("-i");
    expect(build.codexTurn?.images).toEqual(["/b/방/첨부/pic.png"]);
    const saved = (await backend.listMessages("r"))[0];
    expect([saved.body, saved.attachments]).toEqual(["이 색으로 만들어 줘", ["첨부/pic.png", "메모.txt"]]);
  });

  it("중간에 실패하면 거기서 멈추고 문제를 알린다", async () => {
    let n = 0;
    const backend = memoryBackend(async (run, out, c) => {
      if (n++ === 1) throw "exit:1:boom";
      await scripted([HANDOFF])(run, out, c);
    });
    await backend.createRoom(duo);
    const talk = createTalk(backend, () => {});
    await talk.say(duo, "인사 파일 만들어 줘");
    expect(backend.runs.length).toBe(2);
    expect(talk.state("r").problem).toBe("failed");
  });
});

describe("구체화와 합의안", () => {
  const duo: Room = { ...room, ais: ["claude", "codex"], roles: oldRoles(["claude", "codex"]) };
  const BRIEF = "목표: 가계부\n완료 기준:\n- 지출을 적을 수 있다\n하지 않을 것:\n- 로그인";
  const PLAN = `정리하면 이렇습니다.\n<confirm kind="plan" summary="이대로 진행할까요?">\n${BRIEF}\n</confirm>`;
  async function setupPlan(replies: string[], r: Room = duo) {
    const backend = memoryBackend(scripted(replies));
    await backend.createRoom(r);
    const talk = createTalk(backend, () => {});
    const log = async () => (await backend.listMessages(r.id)).map((m) => (m.author === "user" ? `나: ${m.body}` : `${m.role}/${m.ai}: ${m.body}`));
    return { backend, talk, log };
  }

  it("팀장이 합의안을 내면 카드가 생기고, 같은 답에 넘기기를 써도 넘기지 않는다", async () => {
    const { backend, talk, log } = await setupPlan([`${PLAN}\n<handoff to="design">${BRIEF}</handoff>`]);
    await talk.say(duo, "가계부 만들자");
    expect(backend.runs.length).toBe(1);
    expect(await log()).toEqual(["나: 가계부 만들자", "lead/claude: 정리하면 이렇습니다."]);
    const [card] = await backend.listConfirms("r");
    expect([card.kind, card.summary, card.detail, card.status]).toEqual(["plan", "이대로 진행할까요?", BRIEF, "pending"]);
  });

  it("말 없이 카드만 내면 대화에 아무 말도 더하지 않는다. 카드를 저장하지 못하면 카드도 없고 실패로 알린다", async () => {
    const only = PLAN.replace("정리하면 이렇습니다.\n", "");
    const { backend, talk, log } = await setupPlan([only, only]);
    vi.spyOn(backend, "addConfirm").mockRejectedValueOnce(new Error("disk"));
    await talk.say(duo, "가계부 만들자");
    expect([await backend.listConfirms("r"), talk.state("r").problem]).toEqual([[], "failed"]);
    await talk.say(duo, "다시");
    expect(await log()).toEqual(["나: 가계부 만들자", "나: 다시"]);
    const [card] = await backend.listConfirms("r");
    expect([card.kind, card.status, card.ai]).toEqual(["plan", "pending", "claude"]);
    // 나중에로 두거나 지우면 아무도 부르지 않는다.
    await talk.decide(duo, card, false);
    await talk.dismiss(duo, card);
    expect(backend.runs).toHaveLength(2);
  });

  it("합의안을 승인하면 앱이 설계에게 합의안을, 만들기에게 합의안과 설계를 그대로 건네고 검토까지 간다. 명령으로 돌리지 않는다", async () => {
    const { backend, talk, log } = await setupPlan([
      PLAN,
      "화면 하나, 저장 하나로 갑니다.",
      "만들었습니다.",
      "문제없습니다.\n<verdict>pass</verdict>",
      "다 됐습니다.",
    ]);
    await talk.say(duo, "가계부 만들자");
    const [card] = await backend.listConfirms("r");
    await talk.decide(duo, card, true);
    expect(backend.runs.some((r) => r.cmd === "sh")).toBe(false);
    expect(await backend.listConfirms("r")).toEqual([]);
    expect((await log()).map((l) => l.split(":")[0])).toEqual(["나", "lead/claude", "design/claude", "build/codex", "review/claude", "lead/claude"]);
    const [, design, build, review] = backend.runs;
    expect(design.prompt.startsWith("너는 이 팀의 설계 담당이다")).toBe(true);
    expect(design.prompt.endsWith(`[팀장의 지시]\n${BRIEF}`)).toBe(true);
    // 만들기는 팀장의 요약이 아니라 합의안과 설계를 그대로 받는다.
    expect(build.prompt).toContain(`[사용자가 승인한 합의안]\n${BRIEF}\n\n[설계]\n화면 하나, 저장 하나로 갑니다.`);
    // 검토는 합의안에 비추어 본다.
    expect(review.prompt).toContain(`[사용자의 요청]\n${BRIEF}`);
  });

  it("설계와 검토가 확인을 구해도 카드가 생기지 않고, 팀장과 만들기는 카드를 낼 수 있다", async () => {
    const kinds = KINDS.filter((kind) => kind !== "plan" && kind !== "halt" && kind !== "browse");
    const cards = (role: string) => kinds.map((kind) =>
      `<confirm kind="${kind}" summary="${role} ${kind}?">${role}-${kind}</confirm>`).join("\n");
    const { backend, talk, log } = await setupPlan([
      `${PLAN}\n${cards("lead")}`,
      `설계했습니다.\n${cards("design")}`,
      `만들었습니다.\n${cards("build")}`,
      `문제없습니다.\n<verdict>pass</verdict>\n${cards("review")}`,
      "다 됐습니다.",
    ]);
    await talk.say(duo, "가계부 만들자");
    const plan = (await backend.listConfirms("r")).find((c) => c.kind === "plan")!;
    await talk.decide(duo, plan, true);
    expect((await log()).map((l) => l.split(":")[0])).toEqual(["나", "lead/claude", "design/claude", "build/codex", "review/claude", "lead/claude"]);
    expect((await backend.listConfirms("r")).map((c) => c.detail).sort()).toEqual(
      ["lead", "build"].flatMap((role) => kinds.map((kind) => `${role}-${kind}`)).sort(),
    );
  });

  it("1:1 방의 AI도 확인 카드를 낼 수 있다", async () => {
    const solo: Room = { ...room, id: "s", mode: "solo" };
    const { backend, talk } = await setupPlan(['<confirm kind="export" summary="내보낼까요?">완성.txt</confirm>'], solo);
    await talk.say(solo, "완성본 꺼내 줘");
    expect(await backend.listConfirms("s")).toMatchObject([{ kind: "export", detail: "완성.txt", status: "pending" }]);
  });

  it("고친 합의안이 오면 옛 카드는 닫히고 새 카드 하나만 남는다", async () => {
    const { backend, talk } = await setupPlan([PLAN, PLAN.replace("로그인", "통계")]);
    await talk.say(duo, "가계부 만들자");
    await talk.say(duo, "로그인은 넣고 통계는 빼자");
    const cards = await backend.listConfirms("r");
    expect(cards.map((c) => c.detail)).toEqual([BRIEF.replace("로그인", "통계")]);
  });

  it("합의안 카드가 떠 있으면 설계로는 넘어가지 않고 카드가 남는다. 합의안은 카드로만 시작한다", async () => {
    const { backend, talk } = await setupPlan([PLAN, `설계부터 하겠습니다.\n<handoff to="design">${BRIEF}</handoff>`]);
    await talk.say(duo, "가계부 만들자");
    await talk.say(duo, "진행해");
    expect(backend.runs.length).toBe(2);
    expect((await backend.listConfirms("r")).map((c) => c.status)).toEqual(["pending"]);
  });

  it("합의안 카드가 떠 있어도 별개의 작은 일은 만들기로 넘어가고, 카드는 그대로 남는다", async () => {
    const { backend, talk, log } = await setupPlan([PLAN, '맡기겠습니다.\n<handoff to="build">README의 오타를 고친다.</handoff>', "고쳤습니다.", "문제없습니다.\n<verdict>pass</verdict>", "고쳤습니다."]);
    await talk.say(duo, "가계부 만들자");
    await talk.say(duo, "그건 그렇고 README 오타 좀 고쳐 줘");
    expect((await log()).map((l) => l.split(":")[0])).toEqual(["나", "lead/claude", "나", "lead/claude", "build/codex", "review/claude", "lead/claude"]);
    expect((await backend.listConfirms("r")).map((c) => [c.kind, c.status])).toEqual([["plan", "pending"]]);
  });

  it("만들기나 1:1 방의 AI가 합의안 모양을 써도 카드가 생기지 않는다", async () => {
    const { backend, talk } = await setupPlan(['맡기겠습니다.\n<handoff to="build">만들어라.</handoff>', PLAN, "문제없습니다.\n<verdict>pass</verdict>", "다 됐습니다."]);
    await talk.say(duo, "오타 고쳐 줘");
    expect(await backend.listConfirms("r")).toEqual([]);
    const solo: Room = { ...room, id: "s", mode: "solo" };
    const one = await setupPlan([PLAN], solo);
    await one.talk.say(solo, "가계부 만들자");
    expect(await one.backend.listConfirms("s")).toEqual([]);
  });
});

describe("확인 카드", () => {
  const ASK = '옛 파일을 정리할게요.\n<confirm kind="delete" summary="옛 파일 2개를 지울까요?">\nold/a.txt\nold/b.txt\n</confirm>';
  async function setupCard(replies: string[]) {
    const backend = memoryBackend(scripted(replies));
    await backend.createRoom(room);
    const changed = vi.fn();
    const talk = createTalk(backend, changed);
    await talk.say(room, "정리해 줘");
    return { backend, talk, changed, card: (await backend.listConfirms("r"))[0] };
  }

  it("AI가 같은 확인을 다시 구해도 카드는 하나다. 실행을 마친 뒤에 구하면 새 카드가 생긴다", async () => {
    const { backend, talk, card } = await setupCard([ASK, ASK, "지웠습니다.", ASK]);
    await talk.say(room, "아직이야?");
    expect((await backend.listConfirms("r")).map((c) => c.id)).toEqual([card.id]);
    await talk.decide(room, { ...card, deleteStamp: (await backend.previewDelete(card.id)).stamp }, true);
    expect(await backend.listConfirms("r")).toEqual([]);
    // 끝난 뒤에 같은 일을 또 구하면 그것은 새 물음이다.
    await talk.say(room, "한 번 더 정리해 줘");
    const again = await backend.listConfirms("r");
    expect(again.length).toBe(1);
    expect(again[0].id).not.toBe(card.id);
  });

  it("AI가 확인을 구하면 카드가 생기고, 그 모양은 대화에 남지 않는다", async () => {
    const { backend, card } = await setupCard([ASK]);
    expect([card.kind, card.summary, card.detail, card.status]).toEqual(["delete", "옛 파일 2개를 지울까요?", "old/a.txt\nold/b.txt", "pending"]);
    expect((await backend.listMessages("r")).at(-1)?.body).toBe("옛 파일을 정리할게요.");
  });

  it("승인하지 않은 카드는 실행되지 않는다", async () => {
    const { backend, talk, card } = await setupCard([ASK]);
    await expect(backend.runConfirm(card.id)).rejects.toBe("not_approved");
    await talk.decide(room, card, false);
    expect((await backend.listConfirms("r"))[0].status).toBe("later");
    await expect(backend.runConfirm(card.id)).rejects.toBe("not_approved");
    // 나중에로 둔 것은 AI를 다시 부르지 않는다.
    expect(backend.runs.length).toBe(1);
  });

  it("나중에로 둔 카드만 삭제할 수 있고, 삭제하면 실행하지 않고 목록에서 빠진다", async () => {
    const { backend, talk, card } = await setupCard([ASK]);
    await expect(backend.dismissConfirm(card.id)).rejects.toBe("not_later");
    await talk.decide(room, card, false);
    await talk.dismiss(room, card);
    expect(await backend.listConfirms("r")).toEqual([]);
    await expect(backend.runConfirm(card.id)).rejects.toBe("not_approved");
    await expect(backend.decideConfirm(card.id, true)).rejects.toBe("not_pending");
    expect(backend.runs.length).toBe(1);
  });

  it("승인하면 실행되고, 결과를 팀장이 받아 알린다. 두 번 실행되지 않는다", async () => {
    const { backend, talk, card } = await setupCard([ASK, "지웠어요."]);
    const preview = await backend.previewDelete(card.id);
    await talk.decide(room, { ...card, deleteStamp: preview.stamp }, true);
    expect(await backend.listConfirms("r")).toEqual([]);
    const report = backend.runs.at(-1)!;
    expect(report.cmd).toBe("claude");
    expect(report.prompt).toContain("[확인 카드 결과: 사용자가 승인했고 실행됐다]");
    expect(report.prompt).toContain("old/a.txt\nold/b.txt");
    expect((await backend.listMessages("r")).at(-1)?.body).toBe("지웠어요.");
    await expect(backend.runConfirm(card.id)).rejects.toBe("not_approved");
    await expect(backend.decideConfirm(card.id, true)).rejects.toBe("not_pending");
  });

  it("승인한 삭제 미리보기가 달라지면 AI를 부르지 않고 다시 확인받는다", async () => {
    const { backend, talk, changed, card } = await setupCard([ASK, "지웠어요."]);
    const run = vi.spyOn(backend, "runConfirm");
    await talk.decide(room, card, true);
    expect(run).not.toHaveBeenCalled();
    expect((await backend.listConfirms(room.id))[0].status).toBe("pending");

    vi.spyOn(backend, "previewDelete").mockResolvedValueOnce({ links: [1], affected: ["shortcut.txt"], stamp: "old" });
    const old = await backend.previewDelete(card.id);
    changed.mockClear();
    await talk.decide(room, { ...card, deleteStamp: old.stamp }, true);
    expect(run).toHaveBeenCalledExactlyOnceWith(card.id, undefined, old.stamp);
    expect(changed.mock.calls.filter(([, what]) => what === "log")).toEqual([[room.id, "log"], [room.id, "log"]]);
    expect(backend.runs).toHaveLength(1);
    const [pending] = await backend.listConfirms(room.id);
    expect(pending).toMatchObject({ id: card.id, status: "pending", result: "delete_changed" });
    expect(pending).not.toHaveProperty("deleteStamp");
    await vi.waitFor(() => expect(talk.ended(room.id)?.cards).toBe(1));

    const latest = await backend.previewDelete(card.id);
    await talk.decide(room, { ...pending, deleteStamp: latest.stamp }, true);
    expect(run).toHaveBeenLastCalledWith(card.id, undefined, latest.stamp);
    expect(await backend.listConfirms(room.id)).toEqual([]);
    expect(backend.runs).toHaveLength(2);
  });

  it("설치 같은 명령은 승인한 뒤에만 방의 폴더에서 돈다", async () => {
    const { backend, talk, card } = await setupCard(['<confirm kind="install" summary="도구를 설치할까요?">npm install</confirm>도구가 필요해요.', "", "설치했어요."]);
    expect(backend.runs.some((r) => r.cmd === "sh")).toBe(false);
    await talk.decide(room, card, true);
    const sh = backend.runs.find((r) => r.cmd === "sh")!;
    expect([sh.args, sh.cwd]).toEqual([["-lc", "npm install"], "/b/방"]);
    expect(await backend.listConfirms("r")).toEqual([]);
  });

  it("권한에 막힌 명령은 실행 카드로 구하고, 승인하면 방의 폴더에서 돌린 결과를 팀장이 받는다", async () => {
    const RUN = '빌드는 여기서 돌릴 수 없어요.\n<confirm kind="run" summary="빌드를 실행할까요?">flutter build macos</confirm>';
    const backend = memoryBackend(async (run, out, c) => (run.cmd === "sh" ? out("✓ Built build/macos/app") : scripted([RUN, "빌드됐어요."])(run, out, c)));
    await backend.createRoom(room);
    const talk = createTalk(backend, () => {});
    await talk.say(room, "빌드해 줘");
    const [card] = await backend.listConfirms("r");
    expect([card.kind, card.detail]).toEqual(["run", "flutter build macos"]);
    expect(backend.runs.some((r) => r.cmd === "sh")).toBe(false);
    await talk.decide(room, card, true);
    const sh = backend.runs.find((r) => r.cmd === "sh")!;
    expect([sh.args, sh.cwd]).toEqual([["-lc", "flutter build macos"], "/b/방"]);
    const report = backend.runs.at(-1)!.prompt;
    expect(report).toContain("[확인 카드 결과: 사용자가 승인했고 실행됐다]");
    expect(report).toContain("종류: 실행");
    expect(report).toContain("결과:\n✓ Built build/macos/app");
  });

  it("끝나지 않는 명령은 계속 실행 카드로 구하고, 승인하면 방의 터미널에서 띄운 뒤 팀장이 받는다", async () => {
    const START = '<confirm kind="start" summary="앱을 띄워 둘까요?">flutter run -d chrome</confirm>띄워 둘게요.';
    const backend = memoryBackend(scripted([START, "띄웠어요."]));
    await backend.createRoom(room);
    const talk = createTalk(backend, () => {}, undefined, undefined, 0);
    await talk.say(room, "flutter run 해 줘");
    const [card] = await backend.listConfirms("r");
    expect([card.kind, card.detail]).toEqual(["start", "flutter run -d chrome"]);
    expect(backend.terms).toEqual([]);
    await talk.decide(room, card, true);
    expect(backend.terms.map((t) => [t.n, t.command, t.running])).toEqual([[1, "flutter run -d chrome", true]]);
    expect(backend.runs.some((r) => r.cmd === "sh")).toBe(false);
    expect(await backend.listConfirms("r")).toEqual([]);
    const report = backend.runs.at(-1)!.prompt;
    expect(report).toContain("[확인 카드 결과: 사용자가 승인했고 실행됐다]");
    expect(report).toContain("터미널 1에서 실행 중이다.");
    // 팀장에게는 방의 터미널 상황이 붙는다.
    expect(report).toContain("터미널 1: flutter run -d chrome (실행 중)");
  });

  it("팀장이 키를 보내면 그 터미널에 들어가고, 잠시 뒤 출력을 받아 사용자에게 알린다. 키 표기는 대화에 남지 않는다", async () => {
    const backend = memoryBackend(scripted(['고쳤어요. 핫 리로드할게요.\n<keys to="1">r</keys>', "반영됐어요."]));
    await backend.createRoom(room);
    const t = await backend.openTerm("r", room.folder, "flutter run");
    backend.terms[0].out = "\x1b[1mFlutter run key commands.\x1b[0m\r\nPerformed hot reload.\r\n";
    const talk = createTalk(backend, () => {}, undefined, undefined, 0);
    await talk.say(room, "버튼 색 바꿔 줘");
    expect(talk.state(room.id).live).toBeNull();
    await expect(talk.deleteRoom(room.id)).rejects.toThrow("room_busy");
    await vi.waitFor(() => expect(backend.runs.length).toBe(2));
    await vi.waitFor(() => expect(talk.state("r").live).toBe(null));
    expect(backend.terms.find((x) => x.id === t.id)!.written).toEqual(["r"]);
    const second = backend.runs[1].prompt;
    expect(second).toContain("[터미널에 키를 보낸 결과]");
    expect(second).toContain("Performed hot reload.");
    expect(second).not.toContain("\x1b");
    const said = (await backend.listMessages("r")).filter((m) => m.author === "ai").map((m) => m.body);
    expect(said).toEqual(["고쳤어요. 핫 리로드할게요.", "반영됐어요."]);
  });

  it("이어 가는 팀장 대화에는 터미널 규칙을 짧게 다시 붙이고, 첫 턴에는 지시문에 들어 있다", async () => {
    const backend = memoryBackend(scripted(["네.", "네."]));
    await backend.createRoom(room);
    const talk = createTalk(backend, () => {});
    await talk.say(room, "안녕");
    await talk.say(room, "또 안녕");
    const [first, second] = backend.runs.map((r) => r.prompt);
    expect(first).toContain('kind는 delete');
    expect(first).toContain('<keys to="번호">키</keys>');
    expect(first).not.toContain("[앱 안내: 사용자에게 옮기지 않는다]");
    expect(second.startsWith("[앱 안내: 사용자에게 옮기지 않는다]")).toBe(true);
    expect(second).toContain('kind="start"');
    expect(second).toContain("또 안녕");
  });

  it("없는 터미널에 키를 보내면 보내지 못했다고 팀장에게 알린다", async () => {
    const backend = memoryBackend(scripted(['<keys to="3">r</keys>리로드할게요.', "터미널이 없네요."]));
    await backend.createRoom(room);
    const talk = createTalk(backend, () => {}, undefined, undefined, 0);
    await talk.say(room, "리로드해 줘");
    await vi.waitFor(() => expect(backend.runs.length).toBe(2));
    expect(backend.runs[1].prompt).toContain("보내지 못한 터미널: 3");
  });

  it.each(["run", "install", "uninstall", "publish", "pay"])("%s 명령을 10분 뒤 멈추고, 실패로 팀장에게 알린다", async (kind) => {
    const lead = scripted([`<confirm kind="${kind}" summary="진행할까요?">작업 명령</confirm>`, "멈췄어요."]);
    const backend = memoryBackend(async (run, out, cancelled) => {
      if (run.cmd !== "sh") return lead(run, out, cancelled);
      out("명령 실행 중");
      await cancelled;
    });
    await backend.createRoom(room);
    const talk = createTalk(backend, () => {});
    await talk.say(room, "진행해 줘");
    const [card] = await backend.listConfirms("r");
    const cancel = vi.spyOn(backend, "cancel");
    vi.useFakeTimers();
    try {
      const decision = talk.decide(room, card, true);
      await vi.advanceTimersByTimeAsync(10 * 60 * 1000 - 1);
      expect(backend.runs.filter((r) => r.cmd === "sh")).toHaveLength(1);
      expect(cancel).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      expect(cancel).toHaveBeenCalledExactlyOnceWith(`confirm-${card.id}`);
      await decision;
      const report = backend.runs.at(-1)!.prompt;
      expect(report).toContain("[확인 카드 결과: 사용자가 승인했지만 실행에 실패했다]");
      expect(report).toContain("명령 실행 중\n[10분이 지나 멈췄다]");
      expect(talk.state("r")).toEqual({ live: null, work: null, problem: null });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("대화의 크기와 새 대화", () => {
  // 클로드처럼 답한다. 요청의 입력 크기와 대화창 크기를 함께 낸다. 이어가는 대화는 같은 id로 답한다.
  function claudeLike(replies: string[], used: number[], window = 1000) {
    let n = 0;
    return (async (run, out) => {
      const i = n++;
      const resumed = run.args.includes("--resume") ? run.args.at(-1)! : null;
      out(JSON.stringify({ type: "system", subtype: "init", session_id: resumed ?? `s-${i}` }));
      out(JSON.stringify({ type: "assistant", message: { usage: { input_tokens: 2, cache_read_input_tokens: used[i] ?? 10, cache_creation_input_tokens: 0 }, content: [{ type: "text", text: replies[i] ?? "(끝)" }] } }));
      out(JSON.stringify({ type: "result", is_error: false, result: replies[i] ?? "(끝)", modelUsage: { m: { contextWindow: window } } }));
    }) as FakeCli;
  }

  it("답이 끝나면 그 대화의 크기와 대화창 크기를 적는다", async () => {
    const backend = memoryBackend(claudeLike(["하나"], [398]));
    await backend.createRoom(room);
    const talk = createTalk(backend, () => {});
    await talk.say(room, "안녕");
    expect(await backend.listUsage("r")).toEqual([{ ai: "claude", role: "lead", used: 400, window: 1000 }]);
  });

  it("팀장의 대화가 70% 차면 인계 노트를 받고 새 대화로 옮긴다. 노트는 대화에 남지 않는다", async () => {
    const backend = memoryBackend(claudeLike(["첫 답", "목표: 가계부\n남은 일: 차트", "새 대화의 답"], [100, 800, 50]));
    await backend.createRoom(room);
    const talk = createTalk(backend, () => {});
    await talk.say(room, "가계부 만들자");
    await backend.setUsage("r", "claude", "lead", 700, 1000);
    await talk.say(room, "차트도 넣어 줘");
    const [, note, fresh] = backend.runs;
    expect(note.args.slice(-2)).toEqual(["--resume", "s-0"]);
    expect(note.prompt.startsWith("[앱의 알림]\n이 대화가 길어져 새 대화로 옮긴다")).toBe(true);
    expect(fresh.args).not.toContain("--resume");
    expect(fresh.prompt.startsWith("너는 이 대화방의 팀장이다")).toBe(true);
    expect(fresh.prompt).toContain("[앞의 대화가 쓴 인계 노트]\n목표: 가계부\n남은 일: 차트");
    expect(fresh.prompt.endsWith("차트도 넣어 줘")).toBe(true);
    expect((await backend.listMessages("r")).map((m) => m.body)).toEqual(["가계부 만들자", "첫 답", "차트도 넣어 줘", "새 대화의 답"]);
    expect(await backend.getSession("r", "claude", "lead")).toBe("s-2");
    expect((await backend.listUsage("r"))[0].used).toBe(52);
  });

  it("인계 노트 뒤의 말은 노트와 함께 원문으로 건넨다", async () => {
    const backend = memoryBackend(claudeLike(["첫 답", "노트", "둘째 답", "셋째 답"], [100, 100, 100, 100]));
    await backend.createRoom(room);
    const talk = createTalk(backend, () => {});
    const tick = () => new Promise((r) => setTimeout(r, 5));
    await talk.say(room, "하나");
    await tick();
    await talk.renew(room);
    await tick();
    await talk.say(room, "둘");
    // 둘째 말까지 한 대화. 이어가던 대화가 사라지면 노트와 그 뒤의 말을 받는다.
    await backend.setSession("r", "claude", "lead", null);
    await talk.say(room, "셋");
    const last = backend.runs.at(-1)!.prompt;
    expect(last).toContain("[앞의 대화가 쓴 인계 노트]\n노트");
    expect(last).toContain("[그 뒤의 대화. 이어서 일한다.]\n사용자: 둘");
    expect(last).not.toContain("사용자: 하나");
  });

  it("새 대화를 누르면 노트를 받고 대화를 버린다. 다음 말은 새 대화로 간다", async () => {
    const backend = memoryBackend(claudeLike(["첫 답", "노트", "새 답"], [100, 100, 100]));
    await backend.createRoom(room);
    const talk = createTalk(backend, () => {});
    await talk.say(room, "하나");
    await talk.renew(room);
    expect(await backend.getSession("r", "claude", "lead")).toBeNull();
    expect(await backend.listUsage("r")).toEqual([]);
    expect((await backend.getHandover("r", "lead"))?.note).toBe("노트");
    expect(talk.state("r")).toEqual({ live: null, work: null, problem: null });
    await talk.say(room, "둘");
    expect(backend.runs.at(-1)!.args).not.toContain("--resume");
  });

  it("대화창 크기를 모르는 AI(제미나이)는 스스로 옮기지 않는다", async () => {
    const gem: Room = { ...room, ais: ["gemini"], roles: oldRoles(["gemini"]) };
    let n = 0;
    const backend = memoryBackend(async (run, out) => {
      const id = run.args.includes("--conversation") ? run.args[run.args.indexOf("--conversation") + 1] : `g-${n}`;
      n++;
      out(JSON.stringify({ event: "init", conversation_id: id }));
      out(JSON.stringify({ event: "step_update", step_update: { step_type: "agent_response", text_delta: "네", usage: { input_tokens: 5, cache_read_tokens: 900000 } } }));
      out(JSON.stringify({ event: "result", result: { conversation_id: id, status: "SUCCESS", response: "네" } }));
    });
    await backend.createRoom(gem);
    const talk = createTalk(backend, () => {});
    await talk.say(gem, "하나");
    expect(await backend.listUsage("r")).toEqual([{ ai: "gemini", role: "lead", used: 900005, window: null }]);
    await talk.say(gem, "둘");
    expect(backend.runs.length).toBe(2);
    expect(backend.runs[1].args).toContain("--conversation");
  });

  it("코덱스의 대화 크기는 기록 파일에서 읽는다", async () => {
    const duo: Room = { ...room, ais: ["codex"], roles: oldRoles(["codex"]) };
    const backend = memoryBackend(scripted(["답"]));
    backend.codexContexts.set("codex-1", { used: 20280, window: 258400 });
    await backend.createRoom(duo);
    await createTalk(backend, () => {}).say(duo, "하나");
    expect(await backend.listUsage("r")).toEqual([{ ai: "codex", role: "lead", used: 20280, window: 258400 }]);
  });
});

describe("막힌 것", () => {
  const duo: Room = { ...room, ais: ["claude", "codex"], roles: oldRoles(["claude", "codex"]) };
  const HAND = '코덱스에게 맡길게요.\n<handoff to="build">hello.txt에 안녕이라고 써라.</handoff>';

  it("코덱스가 막힌 명령은 기록 파일에서 모아 말에 적고, 팀장에게 원문을 건넨다", async () => {
    const backend = memoryBackend(scripted([HAND, "만들었지만 폴더 밖에는 쓰지 못했습니다.", "문제없습니다.\n<verdict>pass</verdict>", "다 됐어요."]));
    backend.codexCallLog.set("codex-2", [
      { command: "echo 안녕 > hello.txt", output: "" },
      { command: "echo x > ~/Documents/a.txt", output: "zsh:1: operation not permitted: /Users/me/Documents/a.txt\n" },
    ]);
    await backend.createRoom(duo);
    await createTalk(backend, () => {}).say(duo, "인사 파일 만들어 줘");
    const build = (await backend.listMessages("r")).find((m) => m.role === "build")!;
    expect(build.blocked).toBe("Bash: echo x > ~/Documents/a.txt\nzsh:1: operation not permitted: /Users/me/Documents/a.txt");
    // 화면에 보이는 말은 짧은 그대로다.
    expect(build.body).toBe("만들었지만 폴더 밖에는 쓰지 못했습니다.");
    const wrap = backend.runs.at(-1)!.prompt;
    expect(wrap).toContain("[막힌 것: 앱이 모은 원문. 사용자에게 옮기지 않는다]\nBash: echo x > ~/Documents/a.txt\nzsh:1: operation not permitted");
    // 막힌 것이 없는 말에는 적지 않는다.
    expect((await backend.listMessages("r")).find((m) => m.role === "review")!.blocked).toBeFalsy();
  });

  it("클로드의 거부는 도구 호출과 짝지어 도구, 대상, 원문으로 적는다", async () => {
    const backend = memoryBackend(async (_run, out) => {
      out(JSON.stringify({ type: "system", subtype: "init", session_id: "s1" }));
      out(JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "Bash", input: { command: "xxd hello.txt" } }] } }));
      out(JSON.stringify({ type: "system", subtype: "permission_denied", tool_name: "Bash", tool_use_id: "t1", message: "Permission denied. What required approval: This Bash command contains multiple operations." }));
      out(JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "바이트는 확인하지 못했습니다." }] } }));
      out(JSON.stringify({ type: "result", is_error: false, result: "바이트는 확인하지 못했습니다." }));
    });
    await backend.createRoom(room);
    await createTalk(backend, () => {}).say(room, "확인해 줘");
    expect((await backend.listMessages("r")).at(-1)!.blocked).toBe("Bash: xxd hello.txt\nThis Bash command contains multiple operations.");
  });

  it("코덱스가 일하는 동안 기록 파일의 새 명령을 작업 중 표시에 띄운다", async () => {
    const shown: (string | null)[] = [];
    let talk!: ReturnType<typeof createTalk>;
    const backend = memoryBackend(async (_run, out) => {
      out(JSON.stringify({ type: "thread.started", thread_id: "codex-1" }));
      backend.codexCallLog.set("codex-1", [{ command: "flutter build web\n--release", output: "" }]);
      await new Promise((r) => setTimeout(r, CODEX_POLL_MS + 300));
      out(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "빌드했어요." } }));
      out(JSON.stringify({ type: "turn.completed" }));
    });
    const solo: Room = { ...room, mode: "solo", ais: ["codex"], roles: oldRoles(["codex"]) };
    await backend.createRoom(solo);
    talk = createTalk(backend, (id, what) => { if (what === "live") shown.push(talk.state(id).live?.detail ?? null); });
    await talk.say(solo, "빌드해 줘");
    expect(shown).toContain("flutter build web");
    expect(talk.state("r").live).toBeNull();
  });

  it("같은 것은 한 번만 적는다", () => {
    const one = { tool: "Bash", detail: "ls ~/.ssh", reason: "ls: /Users/me/.ssh: Operation not permitted" };
    expect(formatBlocked([one, one, { reason: "Could not resolve host: x" }])).toBe("Bash: ls ~/.ssh\nls: /Users/me/.ssh: Operation not permitted\n\nCould not resolve host: x");
  });
});

describe("실행 카드의 계속 허용", () => {
  const RUN = (cmd: string) => `<confirm kind="run" summary="실행할까요?">${cmd}</confirm>돌려 볼게요.`;
  function setup(replies: string[]) {
    const lead = scripted(replies);
    const backend = memoryBackend(async (run, out, c) => (run.cmd === "sh" ? out("ok") : lead(run, out, c)));
    const talk = createTalk(backend, () => {});
    return { backend, talk };
  }
  const settle = () => new Promise((r) => setTimeout(r, 20));

  it("계속 허용하면 그 프로그램의 다음 실행 카드는 묻지 않고 돌고, 결과를 팀장이 받는다", async () => {
    const { backend, talk } = setup([RUN("flutter build web"), "빌드됐어요.", RUN("flutter test"), "시험도 통과했어요."]);
    await backend.createRoom(room);
    await talk.say(room, "빌드해 줘");
    const [card] = await backend.listConfirms("r");
    await talk.decide(room, card, true, undefined, true);
    expect(await backend.listAllows("r")).toEqual(["flutter"]);
    await talk.say(room, "시험도 돌려 줘");
    await settle();
    expect(backend.runs.filter((r) => r.cmd === "sh").map((r) => r.args[1])).toEqual(["flutter build web", "flutter test"]);
    expect(await backend.listConfirms("r")).toEqual([]);
    expect(backend.runs.at(-1)!.prompt).toContain("내용:\nflutter test");
  });

  it("허용하지 않은 프로그램은 그대로 묻는다", async () => {
    const { backend, talk } = setup([RUN("flutter build web"), "빌드됐어요.", RUN("make all")]);
    await backend.createRoom(room);
    await talk.say(room, "빌드해 줘");
    await talk.decide(room, (await backend.listConfirms("r"))[0], true, undefined, true);
    await talk.say(room, "make도");
    await settle();
    expect((await backend.listConfirms("r")).map((c) => [c.detail, c.status])).toEqual([["make all", "pending"]]);
  });

  it("허용한 명령을 AI가 계속 다시 구해도 사용자의 말 하나에 정해진 번만 돈다", async () => {
    const again = Array.from({ length: 10 }, (_, i) => RUN(`flutter build web --n${i}`));
    const { backend, talk } = setup([RUN("flutter build web"), "실패했어요.", ...again]);
    await backend.createRoom(room);
    await talk.say(room, "빌드해 줘");
    await talk.decide(room, (await backend.listConfirms("r"))[0], true, undefined, true);
    await talk.say(room, "다시");
    for (let i = 0; i < 10; i++) await settle();
    // 처음 승인한 한 번 + 묻지 않고 돈 세 번.
    expect(backend.runs.filter((r) => r.cmd === "sh").length).toBe(1 + MAX_AUTO_RUNS);
    expect((await backend.listConfirms("r")).length).toBe(1);
  });
});

describe("AI 상태", () => {
  it("제미나이는 모델 목록으로 로그인을 본다. 로그인을 시작해 버리는 /usage는 부르지 않는다", async () => {
    const seen: string[][] = [];
    const make = (signedIn: boolean) => memoryBackend(async (run, out) => {
      if (run.cmd !== "agy") return;
      seen.push(run.args);
      if (!signedIn) throw "exit:1:Error: Please sign in to view available models.";
      out("gemini-4-hydrogen-low\tGemini 4 Hydrogen (Low)");
    });
    expect((await checkAll(make(true))).gemini).toBe("ok");
    expect((await checkAll(make(false))).gemini).toBe("login");
    expect(seen.every((a) => a.join(" ") === "models")).toBe(true);
  });
  it("설치는 각 회사의 공식 설치 스크립트를 돌린다. 코덱스는 묻지 않게 한다", () => {
    expect(installCommand("claude", false)).toEqual({ cmd: "/bin/bash", args: ["-c", "set -o pipefail; curl -fsSL https://claude.ai/install.sh | bash"] });
    expect(installCommand("codex", false).args[1]).toBe("set -o pipefail; curl -fsSL https://chatgpt.com/codex/install.sh | CODEX_NON_INTERACTIVE=1 sh");
    expect(installCommand("gemini", false).args[1]).toContain("https://antigravity.google/cli/install.sh | bash");
    expect(installCommand("claude", true)).toEqual({ cmd: "powershell", args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", "irm https://claude.ai/install.ps1 | iex"] });
    expect(installCommand("codex", true).args.at(-1)).toBe("$env:CODEX_NON_INTERACTIVE='1'; irm https://chatgpt.com/codex/install.ps1 | iex");
    expect(installCommand("gemini", true).args.at(-1)).toBe("irm https://antigravity.google/cli/install.ps1 | iex");
    // 공식 주소만 쓴다.
    for (const ai of ["claude", "codex", "gemini"] as const) for (const w of [false, true]) expect(installCommand(ai, w).args.join(" ")).toMatch(/https:\/\/(claude\.ai|chatgpt\.com|antigravity\.google)\//);
  });
  it("앱 안의 설치가 실패하면 같은 명령을 직접 돌리는 방법을 보인다", () => {
    expect(installSteps("claude", false)).toEqual([
      { text: "터미널에서 아래 명령을 실행합니다.", code: "curl -fsSL https://claude.ai/install.sh | bash" },
      { text: "이 화면에서 다시 찾기를 누릅니다." },
      { text: "로그인을 누릅니다." },
    ]);
    expect(installSteps("gemini", true)[0]).toEqual({ text: "PowerShell에서 아래 명령을 실행합니다.", code: "irm https://antigravity.google/cli/install.ps1 | iex" });
  });
  it("없으면 설치 필요, 있으면 로그인 여부를 본다", async () => {
    const backend = memoryBackend(async (run, out) => {
      if (run.cmd === "claude") out('{ "loggedIn": false }');
      if (run.cmd === "codex") throw "exit:1:Not logged in";
    });
    backend.which = async (cmd) => (cmd === "agy" ? null : `/bin/${cmd}`);
    expect(await checkAll(backend)).toEqual({ claude: "login", codex: "login", gemini: "missing" });
    const ok = memoryBackend(async (run, out) => { if (run.cmd === "claude") out('{ "loggedIn": true }'); });
    expect(await checkAll(ok)).toEqual({ claude: "ok", codex: "ok", gemini: "login" });
  });
  it("제미나이 로그인 출력에서 Google 로그인 주소만 찾는다", () => {
    const url = "https://accounts.google.com/o/oauth2/auth?access_type=offline&client_id=1&redirect_uri=https%3A%2F%2Fantigravity.google%2Foauth-callback&state=x";
    expect(loginUrl(`  ${url}`, "gemini")).toBe(url);
    expect(loginUrl("Open this link in a browser to log in with Google:", "gemini")).toBeNull();
    expect(loginUrl("  https://evil.example.com/o/oauth2/auth", "gemini")).toBeNull();
  });
  it("입력을 열어 둔 실행에 인증 코드를 한 줄 넣는다", async () => {
    let got = "";
    const backend = memoryBackend(async (_run, out, _c, input) => { out("  https://accounts.google.com/x"); got = await input!; });
    const done = backend.runCli({ runId: "l", cmd: "agy", args: ["acp", "--login"], prompt: "", keepStdin: true }, () => {});
    await backend.cliInput("l", "  code-1  ");
    await done;
    expect(got).toBe("code-1");
    await expect(backend.cliInput("l", "again")).rejects.toBe("no_input");
    await expect(backend.openLoginUrl("https://evil.example.com/")).rejects.toBe("bad_url");
  });
  it("느린 AI를 기다리지 않고 끝난 AI부터 알린다", async () => {
    let release = () => {};
    const slow = new Promise<void>((r) => (release = r));
    const backend = memoryBackend(async (run, out) => {
      if (run.cmd === "claude") out('{ "loggedIn": true }');
      if (run.cmd === "agy") await slow;
    });
    const seen: string[] = [];
    const all = checkAll(backend, (ai, status) => seen.push(`${ai}:${status}`));
    await new Promise((r) => setTimeout(r, 0));
    expect(seen.sort()).toEqual(["claude:ok", "codex:ok"]);
    release();
    expect(await all).toEqual({ claude: "ok", codex: "ok", gemini: "login" });
    expect(seen).toContain("gemini:login");
  });
});

describe("쌓인 말과 먼저 보내기", () => {
  const duo: Room = { ...room, ais: ["claude", "codex"], roles: oldRoles(["claude", "codex"]) };
  /** 첫 실행은 문이 열릴 때까지 기다린다. 그동안 다음 말을 보낸다. */
  function gated(replies: string[]) {
    const cli = scripted(replies);
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    let first = true;
    const f: FakeCli = async (run, out, c) => { if (first) { first = false; await gate; } return cli(run, out, c); };
    return { f, open: () => open() };
  }
  const until = async (ok: () => boolean | Promise<boolean>) => { for (let i = 0; i < 400 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 5)); };
  async function setupGated(r: Room, replies: string[]) {
    const g = gated(replies);
    const backend = memoryBackend(g.f);
    await backend.createRoom(r);
    const talk = createTalk(backend, () => {});
    const log = async () => (await backend.listMessages("r")).map((m) => (m.author === "user" ? `나: ${m.body}` : `${m.role}/${m.ai}: ${m.body}`));
    return { backend, talk, log, open: g.open };
  }

  it("일하는 동안 보낸 말은 쌓였다가 차례로 보내진다. 지운 말은 보내지 않는다", async () => {
    const { talk, log, open } = await setupGated(room, ["하나 답", "둘 답"]);
    void talk.say(room, "하나");
    await until(() => !!talk.state("r").live);
    await talk.say(room, "둘", ["첨부/a.txt"]);
    await talk.say(room, "셋");
    expect(talk.queue("r").map((q) => q.body)).toEqual(["둘", "셋"]);
    // 쌓인 말은 보내기 전까지 대화에 남지 않는다.
    expect(await log()).toEqual(["나: 하나"]);
    talk.unqueue(room, talk.queue("r")[1].id);
    open();
    await until(async () => (await log()).length === 4 && !talk.state("r").live);
    expect(await log()).toEqual(["나: 하나", "lead/claude: 하나 답", "나: 둘", "lead/claude: 둘 답"]);
    expect(talk.queue("r")).toEqual([]);
  });

  it("먼저 보내기: 지금 답하는 AI는 끊지 않고, 그 답이 끝나면 남은 넘기기를 건너뛰고 보낸다", async () => {
    const { backend, talk, log, open } = await setupGated(duo, ['맡길게요.\n<handoff to="build">\nhello.txt를 만들어라.\n</handoff>', "방향을 바꿨습니다."]);
    void talk.say(duo, "만들어 줘");
    await until(() => !!talk.state("r").live);
    await talk.say(duo, "잠깐, 다른 걸로");
    await talk.say(duo, "그다음");
    const id = talk.queue("r")[1].id;
    await talk.sendNow(duo, id);
    // 누른 말이 맨 앞으로 오고 다음 차례로 표시된다.
    expect(talk.queue("r").map((q) => [q.body, !!q.next])).toEqual([["그다음", true], ["잠깐, 다른 걸로", false]]);
    open();
    await until(async () => (await log()).length >= 4 && !talk.state("r").live);
    expect((await log()).slice(0, 4)).toEqual(["나: 만들어 줘", "lead/claude: 맡길게요.", "나: 그다음", "lead/claude: 방향을 바꿨습니다."]);
    // 만들기는 띄우지 않았다.
    expect(backend.runs.some((r) => r.cmd === "codex")).toBe(false);
  });

  it("넘기기 모양만 답했어도 먼저 보내기로 넘기지 않으면 맡겼다고 알리지 않는다", async () => {
    const { backend, talk, log, open } = await setupGated(duo, ['<handoff to="build">hello.txt를 만들어라.</handoff>', "방향을 바꿨습니다."]);
    void talk.say(duo, "만들어 줘");
    await until(() => !!talk.state("r").live);
    await talk.say(duo, "잠깐, 다른 걸로");
    await talk.sendNow(duo, talk.queue("r")[0].id);
    open();
    await until(async () => (await log()).length >= 3 && !talk.state("r").live);
    expect(await log()).toEqual(["나: 만들어 줘", "나: 잠깐, 다른 걸로", "lead/claude: 방향을 바꿨습니다."]);
    expect(backend.runs.some((r) => r.cmd === "codex")).toBe(false);
  });

  it("쉬는 중에 먼저 보내기를 누르면 곧바로 보낸다", async () => {
    const { talk, log, open } = await setupGated(room, ["하나 답", "멈춘 뒤 답"]);
    void talk.say(room, "하나");
    await until(() => !!talk.state("r").live);
    await talk.say(room, "다음");
    // 사용자가 멈추면 쌓인 말을 저절로 보내지 않는다.
    await talk.stop("r");
    open();
    await until(() => !talk.state("r").live);
    await new Promise((r) => setTimeout(r, 30));
    expect(talk.queue("r").map((q) => q.body)).toEqual(["다음"]);
    await talk.sendNow(room, talk.queue("r")[0].id);
    expect((await log()).filter((l) => l.startsWith("나:"))).toEqual(["나: 하나", "나: 다음"]);
    expect(talk.queue("r")).toEqual([]);
  });
});

describe("지시문의 판", () => {
  const englishLine = '이 사용자의 언어는 영어다. 사용자에게 보이는 글(답, 보고, 확인 카드의 물음과 요약, 인계 노트)은 모두 영어로 쓴다. 위 규칙의 "우리말"과 "한국어, 존댓말"은 "영어, 정중하게"로 읽는다.';

  it.each([false, true])("역할 넷과 1:1 지시문 끝에 영어일 때만 언어 줄이 붙는다 (브라우저 %s)", (browser) => {
    const read = () => [
      ...(["lead", "design", "build", "review"] as const).map((role) => INSTRUCTIONS(role, browser)),
      SOLO_INSTRUCTION(browser),
    ];
    const korean = read();
    expect(korean.every((text) => !text.includes(englishLine))).toBe(true);
    vi.stubGlobal("navigator", { languages: ["en-US"] });
    expect(read()).toEqual(korean.map((text) => `${text}\n\n${englishLine}`));
  });

  it("이전 코덱스 대화는 기록을 넘겨 한 번만 새로 열고 다음에는 그대로 이어간다", async () => {
    const solo: Room = { ...room, mode: "solo", ais: ["codex"], roles: oldRoles(["codex"]) };
    const { backend, talk } = await setup(scripted(["기억합니다.", "확인했습니다.", "마칩니다."]), solo);
    await talk.say(solo, "이 작업의 별명은 산책입니다.");
    await backend.setSession(solo.id, "codex", "lead", "old-exec", "old-stamp");
    await talk.say(solo, "앞에 말한 별명을 확인해 주세요.");
    expect(backend.runs[1].codexTurn?.resume).toBeNull();
    expect(backend.runs[1].prompt).toContain("이 작업의 별명은 산책입니다.");
    await talk.say(solo, "마쳐 주세요.");
    expect(backend.runs[2].codexTurn?.resume).toBe("codex-2");
    expect(backend.runs[2].prompt).not.toContain("이 작업의 별명은 산책입니다.");
    expect(backend.runs[2].prompt).toContain("실행 결과가 오면 같은 명령을 다시 요청하지 않는다");
  });

  it("Windows 코덱스가 이어갈 때도 삭제 승인과 사본 확인을 잊지 않게 한다", async () => {
    const windows = vi.spyOn(platform, "ON_WINDOWS", "get").mockReturnValue(true);
    try {
      const solo: Room = { ...room, mode: "solo", ais: ["codex"], roles: oldRoles(["codex"]) };
      const { backend, talk } = await setup(scripted(["확인했습니다.", "시험했습니다.", "확인했습니다.", "계속합니다."]), solo);
      for (const text of ["첫 요청", "고친 뒤 다시 시험해 줘", "지워 줘"]) await talk.say(solo, text);
      windows.mockReturnValue(false);
      await talk.say(solo, "다음 요청");
      expect(backend.runs.map(r => r.prompt.includes(WINDOWS_CODEX_REMINDER))).toEqual([false, true, true, false]);
      expect(backend.runs[1].prompt).toContain("설치된 사본");
      expect(backend.runs[2].prompt).toContain("delete");
      expect(backend.runs[2].prompt).toContain(WINDOWS_CODEX_REMINDER + "지워 줘");
    } finally {
      windows.mockRestore();
    }
  });

  it("Windows의 실제 담당에게만 실행 지침을 주고 기존 방도 한 번 갱신한다", async () => {
    const windows = vi.spyOn(platform, "ON_WINDOWS", "get").mockReturnValue(false);
    try {
      const solo = { ...room, mode: "solo" as const };
      const { backend, talk } = await setup(scripted(["네.", "네.", "네."]), solo);
      await talk.say(solo, "첫 요청");
      windows.mockReturnValue(true);
      await talk.say(solo, "두 번째 요청");
      await talk.say(solo, "세 번째 요청");
      const rule = windowsWorkRule("claude");
      expect(backend.runs.map(r => r.prompt.includes(rule))).toEqual([false, true, false]);
      expect(backend.runs[1].prompt).toContain("지시문이 바뀌었다");
      expect(backend.runs[1].prompt).not.toContain(windowsWorkRule("gemini"));
      expect(backend.runs.some(r => r.prompt.includes(WINDOWS_CODEX_REMINDER))).toBe(false);

      const team: Room = { ...room, ais: ["claude", "codex"], roles: { ...room.roles, build: "codex" } };
      const run = await setup(scripted(['맡깁니다.\n<handoff to="build">작업</handoff>', "했습니다.", "합계가 달라요.\n<verdict>fix</verdict>", "고쳤습니다.", "검토했습니다.\n<verdict>pass</verdict>", "끝났습니다."]), team);
      await run.talk.say(team, "작업해 줘");
      expect(run.backend.runs.map(r => r.prompt.includes(windowsWorkRule("codex")))).toEqual([false, true, false, false, false, false]);
      expect(run.backend.runs.map(r => r.prompt.includes(WINDOWS_CODEX_REMINDER))).toEqual([false, false, false, true, false, false]);
      expect(run.backend.runs.some(r => r.prompt.includes(rule))).toBe(false);
      for (const browser of [true, false]) {
        expect(SOLO_INSTRUCTION(browser, "gemini")).toContain(windowsWorkRule("gemini"));
        expect(INSTRUCTIONS("design", browser, "gemini")).not.toContain(windowsWorkRule("gemini"));
      }
    } finally {
      windows.mockRestore();
    }
  });

  it("언어를 바꾸면 같은 세션의 다음 턴에서 규칙을 한 번 갱신한다", async () => {
    const { backend, talk } = await setup(scripted(["네.", "Yes.", "Yes.", "네."]));
    const changed = "[앱의 알림: 지시문이 바뀌었다.";
    await talk.say(room, "안녕");
    expect(backend.runs[0].prompt).not.toContain(englishLine);
    vi.stubGlobal("navigator", { languages: ["en-US"] });
    await talk.say(room, "Hello");
    expect(backend.runs[1].args.slice(-2)).toEqual(["--resume", "claude-1"]);
    expect(backend.runs[1].prompt).toContain(changed);
    expect(backend.runs[1].prompt).toContain(INSTRUCTIONS("lead", true));
    await talk.say(room, "Hello again");
    expect(backend.runs[2].prompt).not.toContain(changed);
    expect(backend.runs[2].prompt).toContain(englishLine);
    vi.stubGlobal("navigator", { languages: ["ko-KR"] });
    await talk.say(room, "또 안녕");
    expect(backend.runs[3].args.slice(-2)).toEqual(["--resume", "claude-1"]);
    expect(backend.runs[3].prompt).toContain(changed);
    expect(backend.runs[3].prompt).not.toContain(englishLine);
  });

  it("앱이 바뀌어 이어 가는 대화가 옛 지시문을 받았으면 다음 턴에 새 지시문을 한 번 다시 붙인다", async () => {
    const backend = memoryBackend(scripted(["네.", "네."]));
    await backend.createRoom(room);
    // 판을 적지 않은 옛 대화(이 판 전에 시작한 대화).
    await backend.setSession("r", "claude", "lead", "old");
    const talk = createTalk(backend, () => {});
    await talk.say(room, "안녕");
    await talk.say(room, "또 안녕");
    const [a, b] = backend.runs;
    expect(a.prompt).toContain("[앱의 알림: 지시문이 바뀌었다.");
    expect(a.prompt).toContain(INSTRUCTIONS("lead"));
    expect(b.prompt).not.toContain(INSTRUCTIONS("lead"));
  });
});

describe("팀장과 작업", () => {
  const duo: Room = { ...room, ais: ["claude", "codex"], roles: oldRoles(["claude", "codex"]) };
  const until = async (ok: () => boolean | Promise<boolean>) => { for (let i = 0; i < 400 && !(await ok()); i++) await new Promise((r) => setTimeout(r, 5)); };
  /** 만들기(codex)의 첫 실행만 열 때까지 붙잡는다. */
  async function setup(replies: string[]) {
    const cli = scripted(replies);
    let open!: () => void;
    const gate = new Promise<void>((r) => (open = r));
    let held = false;
    const backend = memoryBackend(async (run, out, c) => {
      if (run.cmd === "sh") return out(`돌렸다: ${run.args[1]}`);
      if (run.cmd === "codex" && !held) { held = true; await gate; }
      return cli(run, out, c);
    });
    await backend.createRoom(duo);
    const talk = createTalk(backend, () => {});
    const log = async () => (await backend.listMessages("r")).map((m) => (m.author === "user" ? `나: ${m.body}` : `${m.role}/${m.ai}: ${m.body}`));
    return { backend, talk, log, open: () => open() };
  }
  const install = { id: "c-install", roomId: "r", kind: "install" as const, summary: "도구를 설치할까요?", detail: "npm install", createdAt: "2026-12-09T00:00:00Z" };

  it("팀장이 넘기면 작업은 뒤에서 돌고, 그동안에도 팀장과 말한다. 작업의 결과는 팀장에게 간다", async () => {
    const { talk, log, open } = await setup(['맡기겠습니다.\n<handoff to="build">hello.txt를 만든다.</handoff>', "답입니다.", "만들었습니다.", "문제없습니다.\n<verdict>pass</verdict>", "다 됐습니다."]);
    const first = talk.say(duo, "만들어 줘");
    await until(() => talk.state("r").work?.role === "build");
    expect(talk.state("r").live).toBeNull();
    // 작업이 도는 동안 보낸 말은 쌓이지 않고 팀장이 바로 답한다.
    const second = talk.say(duo, "그동안 질문 하나");
    await until(async () => (await log()).includes("lead/claude: 답입니다."));
    expect(talk.queue("r")).toEqual([]);
    expect(talk.state("r").work?.role).toBe("build");
    open();
    await Promise.all([first, second]);
    expect(await log()).toEqual(["나: 만들어 줘", "lead/claude: 맡기겠습니다.", "나: 그동안 질문 하나", "lead/claude: 답입니다.", "build/codex: 만들었습니다.", "review/claude: 문제없습니다.", "lead/claude: 다 됐습니다."]);
    expect(talk.state("r")).toEqual({ live: null, work: null, problem: null });
  });

  it("작업이 도는 동안 넘긴 일은 쌓였다가 앞의 작업이 끝나면 돈다", async () => {
    const { backend, talk, log, open } = await setup([
      '맡기겠습니다.\n<handoff to="build">a.txt를 만든다.</handoff>',
      '이것도 맡기겠습니다.\n<handoff to="build">b.txt를 만든다.</handoff>',
      "a를 만들었습니다.", "문제없습니다.\n<verdict>pass</verdict>",
      "b를 만들었습니다.", "문제없습니다.\n<verdict>pass</verdict>",
      "a가 됐습니다.", "b도 됐습니다.",
    ]);
    const first = talk.say(duo, "a 만들어 줘");
    await until(() => talk.state("r").work?.role === "build");
    const second = talk.say(duo, "b도 만들어 줘");
    await until(async () => (await log()).length === 4);
    // 같은 폴더를 고치므로 만들기는 하나씩 돈다.
    expect(backend.runs.filter((r) => r.cmd === "codex").length).toBe(1);
    open();
    await Promise.all([first, second]);
    const builds = (await log()).filter((l) => l.startsWith("build/"));
    expect(builds).toEqual(["build/codex: a를 만들었습니다.", "build/codex: b를 만들었습니다."]);
    expect((await log()).at(-1)).toMatch(/^lead\/claude: /);
  });

  it("작업 중에 바꾸라고 하면 팀장은 진행을 받아 보고 멈추기를 묻고, 승인하면 작업을 멈춘 뒤 고칠 일을 넘긴다", async () => {
    const HALT = '진행을 보니 멈추고 고치는 편이 낫습니다.\n<confirm kind="halt" summary="지금 작업을 멈추고 고칠까요?">\n파란색으로 바뀌었다. 아직 만드는 중이다.\n</confirm>';
    const { backend, talk, log, open } = await setup([
      '맡기겠습니다.\n<handoff to="build">빨간 단추를 만든다.</handoff>',
      HALT,
      '고칠 일을 맡기겠습니다.\n<handoff to="build">파란 단추를 만든다.</handoff>',
      "(멈춘 작업의 글)",
      "파란 단추를 만들었습니다.", "문제없습니다.\n<verdict>pass</verdict>", "다 됐습니다.",
    ]);
    // 작업을 시작할 때의 폴더와, 멈추기 전까지 만들기가 바꾼 폴더.
    let made = false;
    backend.folderState = async () => (made ? [["a.txt", 1, 1], ["단추.txt", 1, 9]] : [["a.txt", 1, 1]]);
    const first = talk.say(duo, "빨간 단추 만들어 줘");
    await until(() => talk.state("r").work?.role === "build");
    made = true;
    const second = talk.say(duo, "아니 파란색으로 바꿔 줘");
    await until(async () => (await backend.listConfirms("r")).length === 1);
    // 팀장은 도는 작업의 진행을 받았다.
    const asked = backend.runs.filter((r) => r.cmd === "claude")[1].prompt;
    expect(asked).toContain("[뒤에서 도는 작업: 앱이 알린다]");
    expect(asked).toContain("만들기(코덱스)가 일하는 중");
    expect(asked).toContain("맡긴 일: 빨간 단추를 만든다.");
    expect(asked).toContain("넘기기 전에 지금 멈출지 끝난 뒤 고칠지 네 추천과 함께 먼저 묻고 답을 기다린다");
    const [card] = await backend.listConfirms("r");
    expect([card.kind, card.status]).toEqual(["halt", "pending"]);
    // 팀장이 일하지 않아도, 작업이 도는 중에도 누를 수 있다.
    const decided = talk.decide(duo, card, true);
    await until(async () => (await log()).some((l) => l.startsWith("lead/claude: 고칠 일을")));
    open();
    await Promise.all([first, second, decided]);
    const roles = (await log()).map((l) => l.split(":")[0]);
    expect(roles).toEqual(["나", "lead/claude", "나", "lead/claude", "lead/claude", "build/codex", "build/codex", "review/claude", "lead/claude"]);
    expect((await log()).filter((l) => l.startsWith("build/")).at(-1)).toBe("build/codex: 파란 단추를 만들었습니다.");
    const told = backend.runs.find((r) => r.prompt.includes("[확인 카드 결과: 사용자가 승인했고 실행됐다]\n물음: 지금 작업을 멈추고 고칠까요?"))!;
    expect(told.prompt).toContain("작업을 멈췄다. 바뀐 파일은 그대로 있다.\n[멈추기 전까지 바뀐 파일: 앱이 작업 전후의 폴더를 비교한 것]\n새로 생김:\n- 단추.txt");
  });

  it("실행 카드는 작업이 도는 중에도 누를 수 있고, 작업 줄에서 앞의 작업 뒤에 돈다. 결과는 팀장에게 간다", async () => {
    const { backend, talk, log, open } = await setup([
      '맡기겠습니다.\n<handoff to="build">a.txt를 만든다.</handoff>',
      "a를 만들었습니다.", "문제없습니다.\n<verdict>pass</verdict>", "a가 됐습니다.", "설치했습니다.",
    ]);
    const first = talk.say(duo, "a 만들어 줘");
    await until(() => talk.state("r").work?.role === "build");
    await backend.addConfirm(install);
    const [card] = await backend.listConfirms("r");
    const decided = talk.decide(duo, card, true);
    await until(() => talk.jobs("r").length === 1);
    expect(talk.jobs("r").map((j) => [j.to, j.label, j.task])).toEqual([["run", "설치", "도구를 설치할까요?"]]);
    // 만들기가 도는 동안에는 같은 폴더에서 명령을 돌리지 않는다.
    expect(backend.runs.some((r) => r.cmd === "sh")).toBe(false);
    open();
    await Promise.all([first, decided]);
    const order = backend.runs.map((r) => r.cmd);
    expect(order.lastIndexOf("codex")).toBeLessThan(order.indexOf("sh"));
    expect(backend.runs.find((r) => r.cmd === "sh")!.args).toEqual(["-lc", "npm install"]);
    expect(backend.runs.some((r) => r.prompt.includes("[확인 카드 결과: 사용자가 승인했고 실행됐다]\n물음: 도구를 설치할까요?") && r.prompt.includes("돌렸다: npm install"))).toBe(true);
    expect((await log()).at(-1)).toBe("lead/claude: 설치했습니다.");
    expect(await backend.listConfirms("r")).toEqual([]);
  });

  it("기다리는 실행 카드를 지우면 돌지 않고 카드는 나중에로 돌아간다", async () => {
    const { backend, talk, open } = await setup([
      '맡기겠습니다.\n<handoff to="build">a.txt를 만든다.</handoff>',
      "a를 만들었습니다.", "문제없습니다.\n<verdict>pass</verdict>", "a가 됐습니다.",
    ]);
    const first = talk.say(duo, "a 만들어 줘");
    await until(() => talk.state("r").work?.role === "build");
    await backend.addConfirm(install);
    const decided = talk.decide(duo, (await backend.listConfirms("r"))[0], true);
    await until(() => talk.jobs("r").length === 1);
    await talk.unjob("r", talk.jobs("r")[0].id);
    expect((await backend.listConfirms("r")).map((c) => c.status)).toEqual(["later"]);
    open();
    await Promise.all([first, decided]);
    expect(backend.runs.some((r) => r.cmd === "sh")).toBe(false);
  });

  it("도는 작업이 없으면 멈추기 카드는 생기지 않는다", async () => {
    const { backend, talk } = await setup(['<confirm kind="halt" summary="멈출까요?">까닭</confirm>']);
    await talk.say(duo, "멈춰");
    expect(await backend.listConfirms("r")).toEqual([]);
  });

  it("기다리는 작업이 보이고, 지우면 돌지 않는다", async () => {
    const { backend, talk, log, open } = await setup([
      '맡기겠습니다.\n<handoff to="build">a.txt를 만든다.</handoff>',
      '이것도 맡기겠습니다.\n<handoff to="build">b.txt를 만든다.</handoff>',
      "a를 만들었습니다.", "문제없습니다.\n<verdict>pass</verdict>", "a가 됐습니다.",
    ]);
    const first = talk.say(duo, "a 만들어 줘");
    await until(() => talk.state("r").work?.role === "build");
    const second = talk.say(duo, "b도 만들어 줘");
    await until(() => talk.jobs("r").length === 1);
    expect(talk.jobs("r").map((j) => [j.to, j.task])).toEqual([["build", "b.txt를 만든다."]]);
    await talk.unjob("r", talk.jobs("r")[0].id);
    expect(talk.jobs("r")).toEqual([]);
    open();
    await Promise.all([first, second]);
    expect((await log()).filter((l) => l.startsWith("build/"))).toEqual(["build/codex: a를 만들었습니다."]);
    expect(backend.runs.filter((r) => r.cmd === "codex").length).toBe(1);
  });

  it("멈추면 작업도 멈추고, 쌓인 작업과 결과는 버린다", async () => {
    const { talk, log, open } = await setup(['맡기겠습니다.\n<handoff to="build">a.txt를 만든다.</handoff>']);
    const first = talk.say(duo, "만들어 줘");
    await until(() => talk.state("r").work?.role === "build");
    void talk.stop("r");
    // 가짜 CLI는 멈추기를 듣지 않으므로 붙잡은 것을 풀어 끝나게 한다.
    open();
    await first;
    expect(talk.state("r")).toEqual({ live: null, work: null, problem: null });
    // 멈추기 전까지 나온 만들기의 글은 남고, 검토와 팀장은 띄우지 않는다.
    expect((await log()).map((l) => l.split(":")[0])).toEqual(["나", "lead/claude", "build/codex"]);
  });
});

describe("방 흐름 종료", () => {
  const solo: Room = { ...room, mode: "solo" };
  const handoff = '<handoff to="build">단추를 만든다.</handoff>';
  const review = "문제없습니다.\n<verdict>pass</verdict>";
  const done = { problem: null, who: null, cards: 0 };
  const confirm = { ...done, cards: 1 };

  function gate() {
    let resolve!: () => void;
    const promise = new Promise<void>((open) => { resolve = open; });
    return { promise, resolve };
  }

  async function setupEnded(cli: FakeCli, target = room) {
    const backend = memoryBackend(cli);
    await backend.createRoom(target);
    const events: { result: ReturnType<typeof talk.ended>; runs: number }[] = [];
    const changes: string[] = [];
    const talk = createTalk(backend, (id, what): void => {
      changes.push(what);
      if (what === "settled") events.push({ result: talk.ended(id), runs: backend.runs.length });
    }, undefined, undefined, 40);
    const expectEnd = (runs: number, result: ReturnType<typeof talk.ended> = done) =>
      vi.waitFor(() => expect(events).toEqual([{ runs, result }]));
    return { backend, talk, events, changes, expectEnd };
  }

  it("1:1 답 뒤 한 번 알린다", async () => {
    const { talk, expectEnd } = await setupEnded(scripted(["답입니다."]), solo);
    expect(talk.ended(room.id)).toBeNull();
    await talk.say(solo, "질문");
    await expectEnd(1);
  });

  it("팀장, 만들기, 검토를 거쳐 마지막 답 뒤 한 번 알린다", async () => {
    const { talk, expectEnd } = await setupEnded(scripted([handoff, "만들었습니다.", review, "다 됐습니다."]));
    await talk.say(room, "만들어 줘");
    await expectEnd(4);
  });

  it("첫 말 저장이 끝나기 전에 보낸 말도 차례대로 답하고 다른 방은 기다리지 않는다", async () => {
    const { backend, talk } = await setup(scripted(["다른 방 답", "첫 답", "둘째 답"]));
    const other = { ...room, id: "other" };
    await backend.createRoom(other);
    const save = gate();
    const add = backend.addMessage;
    vi.spyOn(backend, "addMessage").mockImplementationOnce(async (m) => {
      await save.promise;
      return add(m);
    });
    const first = talk.say(room, "첫 질문");
    expect(talk.isBusy(room.id)).toBe(true);
    await expect(talk.deleteRoom(room.id)).rejects.toThrow("room_busy");
    const second = talk.say(room, "둘째 질문");
    try {
      await talk.say(other, "다른 방 질문");
      expect((await backend.listMessages(other.id)).at(-1)?.body).toBe("다른 방 답");
      expect(talk.queue(room.id).map(q => q.body)).toEqual(["둘째 질문"]);
    } finally {
      save.resolve();
      await Promise.all([first, second]);
    }
    await vi.waitFor(async () => expect((await backend.listMessages(room.id)).map(m => m.body))
      .toEqual(["첫 질문", "첫 답", "둘째 질문", "둘째 답"]));
    expect(backend.runs).toHaveLength(3);
  });

  it("대기 메시지 저장 실패 시 첨부와 답글을 보존하고 다시 보내면 한 번만 저장한다", async () => {
    const first = gate();
    const reply = scripted(["첫 답", "둘째 답"]);
    const { backend, talk, expectEnd } = await setupEnded(async (run, out, cancel) => {
      await first.promise;
      await reply(run, out, cancel);
    });
    const sending = talk.say(room, "첫 질문");
    await vi.waitFor(() => expect(backend.runs).toHaveLength(1));
    const replyTo = (await backend.listMessages(room.id))[0].id;
    const add = backend.addMessage;
    let fail = true;
    backend.addMessage = async m => {
      if (m.body === "둘째 질문" && fail) throw new Error("storage");
      return add(m);
    };
    await talk.say(room, "둘째 질문", ["첨부/a.txt"], replyTo);
    first.resolve();
    await sending;
    await expectEnd(1, { ...done, problem: "save" });
    expect(talk.queue(room.id)).toMatchObject([{ body: "둘째 질문", attachments: ["첨부/a.txt"], replyTo }]);
    fail = false;
    await talk.retry(room);
    expect(talk.queue(room.id)).toEqual([]);
    const messages = await backend.listMessages(room.id);
    expect(messages.map(m => m.body)).toEqual(["첫 질문", "첫 답", "둘째 질문", "둘째 답"]);
    expect(messages[2]).toMatchObject({ attachments: ["첨부/a.txt"], replyTo });
    expect(talk.state(room.id).problem).toBeNull();
  });

  it("첫 말 저장에 실패하면 쌓인 말로 복구하고, 지우면 재시도도 없어진다", async () => {
    const { backend, talk } = await setup(good);
    vi.spyOn(backend, "addMessage").mockRejectedValueOnce(new Error("storage"));
    await talk.say(room, "보존할 말");
    expect(backend.runs).toHaveLength(0);
    expect(talk.queue(room.id)[0].body).toBe("보존할 말");
    expect(talk.state(room.id).problem).toBe("save");
    talk.unqueue(room, talk.queue(room.id)[0].id);
    expect(talk.state(room.id).problem).toBeNull();
  });

  it("저장은 됐지만 호출 결과만 잃은 말은 중복 저장하지 않고 답한다", async () => {
    const { backend, talk } = await setup(scripted(["답"]));
    const add = backend.addMessage;
    vi.spyOn(backend, "addMessage").mockImplementationOnce(async (m) => {
      await add(m);
      throw new Error("response lost");
    });
    await talk.say(room, "질문");
    expect((await backend.listMessages(room.id)).map(m => m.body)).toEqual(["질문", "답"]);
    expect(talk.queue(room.id)).toEqual([]);
    expect(backend.runs).toHaveLength(1);
  });

  it("저장 오류 뒤 새 말은 앞서지 않고, 실패한 말을 지우면 다음 말부터 보낸다", async () => {
    const { backend, talk } = await setup(scripted(["둘 답", "셋 답"]));
    vi.spyOn(backend, "addMessage").mockRejectedValueOnce(new Error("storage"));
    const first = talk.say(room, "하나");
    await talk.say(room, "둘");
    await first;
    await talk.say(room, "셋");
    expect(talk.queue(room.id).map(q => q.body)).toEqual(["하나", "둘", "셋"]);
    talk.unqueue(room, talk.queue(room.id)[0].id);
    await vi.waitFor(() => expect(talk.isBusy(room.id)).toBe(false));
    expect((await backend.listMessages(room.id)).map(m => m.body)).toEqual(["둘", "둘 답", "셋", "셋 답"]);
  });

  it("삭제 중과 삭제 뒤에 늦은 전송이 시작되지 않고, 삭제가 실패한 방은 다시 쓸 수 있다", async () => {
    const { backend, talk, changes } = await setupEnded(good);
    vi.spyOn(backend, "deleteRoom").mockRejectedValueOnce(new Error("storage"));
    await expect(talk.deleteRoom(room.id)).rejects.toThrow("storage");
    expect(talk.isBusy(room.id)).toBe(false);
    expect(changes).toEqual(["live", "live"]);
    const deleting = talk.deleteRoom(room.id);
    await talk.say(room, "삭제 중");
    await deleting;
    await talk.say(room, "삭제 뒤");
    expect(talk.queue(room.id)).toEqual([]);
    expect(backend.runs).toHaveLength(0);
    expect(await backend.listMessages(room.id)).toEqual([]);
  });

  it("쌓인 말의 저장과 답까지 기다린다", async () => {
    const reply = scripted(["첫 답", "둘째 답"]);
    const first = gate();
    const save = gate();
    const { backend, talk, events, expectEnd } = await setupEnded(async (run, out, cancel) => {
      if (run.prompt.includes("첫 질문")) await first.promise;
      await reply(run, out, cancel);
    });
    const add = backend.addMessage;
    backend.addMessage = async (message) => {
      if (message.author === "user" && message.body === "둘째 질문") await save.promise;
      return add(message);
    };
    const sending = talk.say(room, "첫 질문");
    await vi.waitFor(() => expect(backend.runs).toHaveLength(1));
    await talk.say(room, "둘째 질문");
    first.resolve();
    await sending;
    expect(events).toEqual([]);
    save.resolve();
    await expectEnd(2);
  });

  it("계속 허용한 실행 카드의 결과를 알린 뒤 끝난다", async () => {
    const reply = scripted(['<confirm kind="run" summary="실행할까요?">make all</confirm>', "실행했습니다."]);
    const { backend, talk, expectEnd } = await setupEnded((run, out, cancel) =>
      run.cmd === "sh" ? Promise.resolve(out("ok")) : reply(run, out, cancel));
    await backend.addAllow(room.id, "make");
    await talk.say(room, "만들어 줘");
    await expectEnd(3);
  });

  it("터미널 출력을 기다리고 팀장이 답한 뒤 끝난다", async () => {
    const { backend, talk, events, expectEnd } = await setupEnded(scripted(['<keys to="1">r</keys>', "반영했습니다."]));
    await backend.openTerm(room.id, room.folder, "make");
    await talk.say(room, "다시 불러 줘");
    expect(events).toEqual([]);
    await expectEnd(2);
  });

  it("새 합의안만 이번 흐름의 확인 카드로 센다", async () => {
    const plan = '<confirm kind="plan" summary="합의할까요?">단추를 만듭니다.</confirm>';
    const { backend, talk, events, expectEnd } = await setupEnded(scripted([plan, "단추를 만듭니다."]));
    await talk.say(room, "계획해 줘");
    await expectEnd(1, confirm);
    events.length = 0;
    await talk.say(room, "설명해 줘");
    await expectEnd(2);
    expect(await backend.listConfirms(room.id)).toHaveLength(1);
  });

  it("만들기가 낸 카드는 팀장의 마지막 답 뒤에 알린다", async () => {
    const run = '<confirm kind="run" summary="실행할까요?">make all</confirm>';
    const { talk, expectEnd } = await setupEnded(scripted([handoff, "만들었습니다.\n" + run, review, "다 됐습니다."]));
    await talk.say(room, "만들어 줘");
    await expectEnd(4, confirm);
  });

  it("문제의 종류와 AI를 알린다", async () => {
    const { talk, expectEnd } = await setupEnded(async () => { throw "cancelled by provider"; });
    await talk.say(room, "질문");
    await expectEnd(1, { ...done, problem: "failed", who: "claude" });
  });

  it("사용자가 멈춘 흐름을 건너뛰고 다음 흐름을 알린다", async () => {
    let first = true;
    const { backend, talk, events, expectEnd } = await setupEnded(async (run, out, cancel) => {
      if (first) { first = false; await cancel; return; }
      await good(run, out, cancel);
    });
    const sending = talk.say(room, "첫 질문");
    await vi.waitFor(() => expect(backend.runs).toHaveLength(1));
    await talk.stop(room.id);
    await sending;
    expect(events).toEqual([]);
    expect(talk.ended(room.id)).toBeNull();
    await talk.say(room, "둘째 질문");
    await expectEnd(2);
  });

  it("답이 끝난 뒤 정리 중에 멈추기를 눌러도 완료를 알린다", async () => {
    const { backend, talk, expectEnd } = await setupEnded(scripted(["답입니다."]));
    const cleanup = gate();
    const listAllows = vi.spyOn(backend, "listAllows").mockImplementationOnce(async () => {
      await cleanup.promise;
      return [];
    });
    const sending = talk.say(room, "질문");
    await vi.waitFor(() => expect(listAllows).toHaveBeenCalled());
    expect(talk.state(room.id).live).toBeNull();
    await talk.stop(room.id);
    cleanup.resolve();
    await sending;
    await expectEnd(1);
  });

  it("허용 목록을 읽지 못해도 자동 실행 없이 다음 말을 처리한다", async () => {
    const { backend, talk, expectEnd } = await setupEnded(scripted(["첫 답", "다음 답"]));
    vi.spyOn(backend, "listAllows").mockRejectedValueOnce(new Error("storage"));
    const first = talk.say(room, "첫 질문");
    await talk.say(room, "다음 질문");
    await first;
    await expectEnd(2);
    expect(talk.isBusy(room.id)).toBe(false);
    expect(talk.queue(room.id)).toEqual([]);
  });

  it("새 대화 인계가 실패해도 그동안 끝난 작업의 결과는 팀장이 받는다", async () => {
    const work = gate();
    const note = gate();
    const reply = scripted([handoff, "만들었습니다.", review, "마무리"]);
    const { backend, talk, expectEnd } = await setupEnded(async (run, out, cancel) => {
      if (backend.runs.length === 2) await work.promise;
      await reply(run, out, cancel);
    });
    const first = talk.say(room, "만들어 줘");
    await vi.waitFor(() => expect(backend.runs).toHaveLength(2));
    const read = vi.spyOn(backend, "getSession").mockImplementationOnce(async () => {
      await note.promise;
      throw new Error("storage");
    });
    const renewing = talk.renew(room);
    await vi.waitFor(() => expect(read).toHaveBeenCalled());
    work.resolve();
    await vi.waitFor(() => expect(talk.state(room.id).work).toBeNull());
    note.resolve();
    await expect(renewing).rejects.toThrow("storage");
    await expectEnd(4);
    await first;
    expect(talk.isBusy(room.id)).toBe(false);
  });

  it("작업을 멈추는 중에 새로 보낸 말의 완료를 알린다", async () => {
    const duo: Room = { ...room, ais: ["claude", "codex"], roles: oldRoles(["claude", "codex"]) };
    const reply = scripted([handoff, "새 답입니다."]);
    const { backend, talk, events, expectEnd } = await setupEnded(async (run, out, cancel) => {
      if (run.cmd === "codex") { await cancel; return; }
      await reply(run, out, cancel);
    }, duo);
    const cleanup = gate();
    const cancel = backend.cancel;
    const cancelling = vi.spyOn(backend, "cancel").mockImplementationOnce(async (runId) => {
      await cleanup.promise;
      return cancel(runId);
    });
    const first = talk.say(duo, "만들어 줘");
    await vi.waitFor(() => {
      expect(backend.runs).toHaveLength(2);
      expect(talk.state(duo.id).live).toBeNull();
    });
    const stopping = talk.stop(duo.id);
    await vi.waitFor(() => expect(cancelling).toHaveBeenCalled());
    const second = talk.say(duo, "둘째 질문");
    await vi.waitFor(() => expect(backend.runs).toHaveLength(3));
    expect(events).toEqual([]);
    cleanup.resolve();
    await Promise.all([first, stopping, second]);
    await expectEnd(3);
  });

  it("새 대화와 중단한 새 대화를 건너뛰고 다음 답을 알린다", async () => {
    let count = 0;
    const reply = scripted(["첫 답", "인계 노트", "둘째 답", "마지막 답"]);
    const { backend, talk, events, expectEnd } = await setupEnded(async (run, out, cancel) => {
      if (++count === 4) { await cancel; return; }
      await reply(run, out, cancel);
    });
    await talk.say(room, "질문");
    await expectEnd(1);
    events.length = 0;
    await talk.renew(room);
    expect(events).toEqual([]);
    await talk.say(room, "둘째 질문");
    await expectEnd(3);
    events.length = 0;
    const renewing = talk.renew(room);
    await vi.waitFor(() => expect(backend.runs).toHaveLength(4));
    await talk.stop(room.id);
    await renewing;
    expect(events).toEqual([]);
    await talk.say(room, "마지막 질문");
    await expectEnd(5);
  });

  it("멈추기 카드를 승인하면 팀장의 답까지 기다린다", async () => {
    const duo: Room = { ...room, ais: ["claude", "codex"], roles: oldRoles(["claude", "codex"]) };
    const halt = '<confirm kind="halt" summary="멈출까요?">작업 방향이 바뀌었습니다.</confirm>';
    const reply = scripted([handoff, halt, "멈췄습니다."]);
    const report = gate();
    const { backend, talk, events, expectEnd } = await setupEnded(async (run, out, cancel) => {
      if (run.cmd === "codex") { await cancel; return; }
      if (run.prompt.includes("물음: 멈출까요?")) await report.promise;
      await reply(run, out, cancel);
    }, duo);
    const first = talk.say(duo, "만들어 줘");
    await vi.waitFor(() => expect(backend.runs).toHaveLength(2));
    const second = talk.say(duo, "멈춰 줘");
    await vi.waitFor(async () => expect(await backend.listConfirms(room.id)).toHaveLength(1));
    const [card] = await backend.listConfirms(room.id);
    expect(card.kind).toBe("halt");
    const decided = talk.decide(duo, card, true);
    await vi.waitFor(() => expect(backend.runs).toHaveLength(4));
    expect(events).toEqual([]);
    report.resolve();
    await Promise.all([first, second, decided]);
    await expectEnd(4);
  });

  it("실패 뒤 다시 시도한 흐름도 한 번 알린다", async () => {
    let first = true;
    const { talk, events, expectEnd } = await setupEnded(async (run, out, cancel) => {
      if (first) { first = false; throw "failed"; }
      await good(run, out, cancel);
    });
    await talk.say(room, "질문");
    await expectEnd(1, { ...done, problem: "failed", who: "claude" });
    events.length = 0;
    await talk.retry(room);
    await expectEnd(2);
  });

  it.each([
    "Error: ELIGIBILITY CHECK FAILED",
    JSON.stringify({ event: "result", result: { status: "ERROR", error: "not eligible for Antigravity" } }),
  ])("제미나이의 계정 확인 실패를 따로 알린다 (%s)", async (line) => {
    const gemini: Room = { ...room, mode: "solo", ais: ["gemini"], roles: oldRoles(["gemini"]) };
    const { talk, expectEnd } = await setupEnded(async (run, out) => {
      expect(run.streamStderr).toBe(true);
      out(line);
      throw "exit:1:";
    }, gemini);
    await talk.say(gemini, "질문");
    expect(talk.state(room.id).problem).toBe("verify");
    await expectEnd(1, { ...done, problem: "verify", who: "gemini" });
  });

  it("사용량 값 없이 대화 id만 받아도 usage를 알린다", async () => {
    const gemini: Room = { ...room, mode: "solo", ais: ["gemini"], roles: oldRoles(["gemini"]) };
    const { backend, talk, changes } = await setupEnded(async (_run, out) => {
      out(JSON.stringify({ event: "init", conversation_id: "g-1" }));
      out(JSON.stringify({ event: "result", result: { conversation_id: "g-1", status: "SUCCESS", response: "네" } }));
    }, gemini);
    await talk.say(gemini, "질문");
    expect(await backend.getSession(room.id, "gemini", "lead")).toBe("g-1");
    expect(changes.filter((what) => what === "usage")).toHaveLength(1);
    expect(await backend.listUsage(room.id)).toEqual([]);
  });
});

describe("브라우저 왕복", () => {
  const open = "<browser>\nopen http://localhost:5173\n</browser>";

  it("코덱스가 태그 한쪽을 틀리면 한 번만 다시 묻고 바르게 보낸 명령만 실행한다", async () => {
    const target: Room = { ...room, mode: "solo", ais: ["codex"], roles: oldRoles(["codex"]) };
    const bad = "<browse>\nclick 2\n</browser>";
    const { backend, talk, bodies } = await setup(scripted([bad, open, "열었습니다.", bad, bad]), target);
    await backend.browserSet(true);
    const run = vi.spyOn(backend, "browserDo");
    await talk.say(target, "열기");
    expect(backend.runs[1].prompt).toContain("명령을 실행하지 않았다");
    expect(backend.runs[1].prompt).not.toContain("앱이 실행했다");
    expect(backend.runs[1].codexTurn?.resume).toBe("codex-1");
    expect(await bodies()).toEqual(["user:열기", "ai:열었습니다."]);
    await talk.say(target, "다시");
    expect(backend.runs).toHaveLength(5);
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]).toContain("open http://localhost:5173");
    expect((await bodies()).at(-1)).toContain("마지막 브라우저 명령");
  });

  it("명령 형식을 다시 묻다가 대화가 사라져도 처음부터 신청하지 않는다", async () => {
    const target: Room = { ...room, mode: "solo", ais: ["codex"], roles: oldRoles(["codex"]) };
    const answer = scripted([open, "<browse>\nlook\n</browser>", open]);
    let calls = 0;
    const { backend, talk } = await setup(async (...args) => {
      if (++calls === 3) throw "no rollout found";
      await answer(...args);
    }, target);
    await backend.browserSet(true);
    const run = vi.spyOn(backend, "browserDo");
    await talk.say(target, "신청하고 결과 확인");
    expect(calls).toBe(3);
    expect(run).toHaveBeenCalledTimes(1);
    expect(await backend.getSession("r", "codex", "lead")).toBeNull();
  });

  it("코덱스에 브라우저가 켜진 동안만 새 요청과 이어지는 요청마다 오피스 명령을 안내한다", async () => {
    const target: Room = { ...room, mode: "solo", ais: ["codex"], roles: oldRoles(["codex"]) };
    const { backend, talk } = await setup(scripted(["첫 답", "다음 답", "마지막 답"]), target);
    await backend.browserSet(true);
    await talk.say(target, "열어 주세요");
    await talk.say(target, "다시 확인해 주세요");
    expect(backend.runs[1].codexTurn?.resume).toBe("codex-1");
    for (const { codexTurn } of backend.runs) {
      expect(codexTurn?.instructions).toContain("cua_repl");
      expect(codexTurn?.instructions).toContain("<browser>\nopen ");
    }
    await backend.browserSet(false);
    await talk.say(target, "그만");
    expect(backend.runs[2].codexTurn?.instructions).not.toContain("cua_repl");
  });

  it("같은 세션으로 화면과 이미지를 보내고 보이는 말과 마지막 이미지를 함께 남긴다", async () => {
    const target: Room = { ...room, mode: "solo", ais: ["codex"], roles: oldRoles(["codex"]) };
    const { backend, bodies } = await setup(scripted([
      "열겠습니다.\n<browser>\nopen http://localhost:5173\nshot\n</browser>",
      "홈 화면입니다.",
    ]), target);
    const shot = target.folder + "/첨부/브라우저/화면-001.png";
    vi.spyOn(backend, "browserLook").mockResolvedValue({
      url: "http://localhost:5173", title: "홈", outline: "환영합니다", console: ["TypeError"], shot,
    });
    const events: string[] = [];
    const talk = createTalk(backend, (_, event) => events.push(event));
    await talk.say(target, "홈 확인");
    expect(backend.runs[1].codexTurn?.resume).toBe("codex-1");
    expect(backend.runs[1].codexTurn?.images).toContain(shot);
    expect(backend.runs[1].codexTurn?.instructions).toContain("cua_repl");
    expect(backend.runs[1].prompt).toContain("TypeError");
    expect(backend.runs[1].prompt).toContain("[붙인 파일]\n- 첨부/브라우저/화면-001.png");
    expect(await bodies()).toEqual(["user:홈 확인", "ai:열겠습니다.\n\n홈 화면입니다."]);
    expect((await backend.listMessages("r")).at(-1)?.attachments).toEqual(["첨부/브라우저/화면-001.png"]);
    expect(events.filter((event) => event === "settled")).toHaveLength(1);
  });

  it("여섯 번째 결과에서 상한을 알리고 추가 실행을 막는다", async () => {
    const { backend, talk } = await setup(scripted(Array(8).fill(`확인합니다.\n${open}`)));
    await backend.browserSet(true);
    const run = vi.spyOn(backend, "browserDo");
    await talk.say(room, "열어 주세요");
    expect(run).toHaveBeenCalledTimes(6);
    expect(backend.runs[0].args.join(" ")).not.toContain("cua_repl");
    expect(backend.runs).toHaveLength(7);
    expect(backend.runs[6].prompt).toContain("더 조작하지 못한다. 지금까지 본 것으로 답한다.");
  });

  it("명령 도중 멈추면 나머지 명령과 다음 턴을 실행하지 않는다", async () => {
    const { backend, talk, bodies } = await setup(scripted(["첫 조작입니다.\n<browser>\nlook\nclose\n</browser>"]));
    await backend.browserSet(true);
    let unblock!: () => void;
    const gate = new Promise<void>((resolve) => { unblock = resolve; });
    const run = vi.spyOn(backend, "browserDo").mockImplementation(async () => {
      await gate;
      return { ok: true, note: "" };
    });
    const look = vi.spyOn(backend, "browserLook");
    const sending = talk.say(room, "확인");
    await vi.waitFor(() => expect(run).toHaveBeenCalledTimes(1));
    const stopped = talk.stop(room.id);
    unblock();
    await Promise.all([sending, stopped]);
    expect(run).toHaveBeenCalledTimes(1);
    expect(look).not.toHaveBeenCalled();
    expect(backend.runs).toHaveLength(1);
    expect(await bodies()).toContain("ai:첫 조작입니다.");
  });

  it("꺼져 있으면 태그만 숨기고, 켜진 방의 설계 역할은 실행하지 않는다", async () => {
    const handoff = '<handoff to="design">설계</handoff>';
    const { backend, talk, bodies } = await setup(scripted([`답합니다.\n${open}`, handoff, `설계했습니다.\n${open}`, "요약했습니다."]));
    await backend.browserSet(false);
    const run = vi.spyOn(backend, "browserDo");
    await talk.say(room, "확인");
    expect(await bodies()).toContain("ai:답합니다.");
    await backend.browserSet(true);
    await talk.say(room, "설계");
    expect(run).not.toHaveBeenCalled();
    expect(await bodies()).toContain("ai:설계했습니다.");
  });

  it("켜져 있어도 설치된 브라우저가 없으면 규칙을 붙이거나 명령을 실행하지 않는다", async () => {
    const { backend, talk, bodies } = await setup(scripted([`답합니다.\n${open}`]));
    vi.spyOn(backend, "browserStatus").mockResolvedValue({ on: true, apps: [], app: null, running: false });
    const run = vi.spyOn(backend, "browserDo");
    await talk.say(room, "확인");
    expect(run).not.toHaveBeenCalled();
    expect(backend.runs[0].prompt).not.toContain("<browser>");
    expect(await bodies()).toContain("ai:답합니다.");
  });

  it("왕복 뒤 마지막 넘기기와 판정만 반영하고 검토에 터미널 상황을 붙인다", async () => {
    const more = '<handoff to="design">잘못된 넘기기</handoff>';
    const { backend, talk, bodies } = await setup(scripted([
      `확인합니다.\n${more}\n${open}`,
      '<handoff to="build">만들기 요청</handoff>',
      "만들었습니다.",
      `<verdict>fix</verdict>\n${open}`,
      "<verdict>pass</verdict>",
      "완료했습니다.",
    ]));
    await backend.browserSet(true);
    await backend.openTerm(room.id, room.folder, "npm run dev");
    backend.terms[0].out = "http://localhost:5173";
    await talk.say(room, "화면 확인하고 만들기");
    expect(backend.runs).toHaveLength(6);
    expect(backend.runs[2].prompt).toContain("만들기 요청");
    expect(backend.runs[3].prompt).toContain("http://localhost:5173");
    expect(backend.runs[3].prompt).toContain("브라우저로 화면을 여는 것은 된다");
    expect(backend.runs[5].prompt).not.toContain("잘못된 넘기기");
    expect(await bodies()).toContain("ai:고칠 것이 없습니다.");
  });

  it("이어 갈 대화가 사라지면 새 세션에 원래 요청과 브라우저 결과를 보낸다", async () => {
    const answer = scripted([open, "다시 읽었습니다."]);
    let calls = 0;
    const { backend, talk } = await setup(async (run, out, wait, input) => {
      if (++calls === 2) throw "No conversation found with session ID: claude-1";
      await answer(run, out, wait, input);
    });
    await backend.browserSet(true);
    await talk.say(room, "원래 질문");
    expect(backend.runs).toHaveLength(3);
    expect(backend.runs[1].args).toContain("--resume");
    expect(backend.runs[2].args).not.toContain("--resume");
    expect(backend.runs[2].prompt).toContain("원래 질문");
    expect(backend.runs[2].prompt).toContain("[브라우저 결과:");
    expect(await backend.getSession("r", "claude", "lead")).toBe("claude-2");
  });

  it.each([["ko-KR", "브라우저 조작 중: 열기"], ["en-US", "Using browser: Open"]])(
    "만들기가 탭을 사용하면 팀장에게 거절을 돌려주고 그 명령은 실행하지 않는다 (%s)", async (language, progress) => {
    vi.stubGlobal("navigator", { languages: [language] });
    let entered!: () => void;
    let unblock!: () => void;
    const buildTurn = new Promise<void>((resolve) => { entered = resolve; });
    const done = new Promise<void>((resolve) => { unblock = resolve; });
    const { backend, talk } = await setup(scripted([
      '<handoff to="build">만들기</handoff>', open,
      "<browser>close</browser>", "만들기가 쓰고 있습니다.", "만들었습니다.",
      "<verdict>pass</verdict>", "완료했습니다.",
    ]));
    await backend.browserSet(true);
    const fakeDo = backend.browserDo;
    const run = vi.spyOn(backend, "browserDo").mockImplementation(async (...args) => {
      entered();
      await done;
      return fakeDo(...args);
    });
    const building = talk.say(room, "만들어 주세요");
    try {
      await buildTurn;
      expect(doing(talk.state(room.id).work!)).toBe(progress);
      const checking = talk.say(room, "팀장도 확인해 주세요");
      await vi.waitFor(() => expect(backend.runs[3]?.prompt).toContain("지금 만들기 작업에서 브라우저를 쓰고 있습니다."));
      expect(backend.runs[2].prompt).toContain("마지막 작업: 브라우저 열기");
      expect(run).toHaveBeenCalledTimes(1);
      unblock();
      await checking;
    } finally {
      unblock();
      await building;
    }
  });

  it("검토는 외부 사이트 카드 없이 계속 허용된 사이트만 연다", async () => {
    const { backend, talk } = await setup(scripted([
      '<handoff to="build">만들기</handoff>', "만들었습니다.",
      "<browser>open https://example.test</browser>",
      "<browser>open https://allowed.test</browser>",
      "<verdict>pass</verdict>", "완료했습니다.",
    ]));
    await backend.browserSet(true);
    await backend.addAllow("r", "site:allowed.test");
    await talk.say(room, "만들어 주세요");
    expect(backend.runs[3].prompt).toContain("검토는 계속 허용된 사이트만 열 수 있습니다.");
    expect(backend.runs[4].prompt).toContain("주소: https://allowed.test");
    expect(await backend.listConfirms("r")).toEqual([]);
  });

  it.each([false, true])("외부 사이트 카드의 승인과 계속 허용이 동작한다 (%s)", async (remember) => {
    const url = "https://example.test/page";
    const { backend } = await setup(scripted([
      `<browser>\nopen "${url}"\n</browser>`, "확인을 기다립니다.", "열었습니다.",
      `<browser>open https://example.test/other</browser>`, "확인했습니다.",
    ]));
    await backend.browserSet(true);
    const run = vi.spyOn(backend, "browserDo");
    const events: string[] = [];
    const talk = createTalk(backend, (_, event) => events.push(event));
    await talk.say(room, "사이트 열기");
    const [card] = await backend.listConfirms("r");
    expect(card).toMatchObject({ kind: "browse", detail: url, status: "pending" });
    await vi.waitFor(() => expect(talk.ended(room.id)?.cards).toBe(1));
    expect(events.filter((event) => event === "settled")).toHaveLength(1);
    await talk.decide(room, card, true, undefined, remember);
    expect(run).toHaveBeenLastCalledWith("r", `open ${url}`, card.id);
    expect(await backend.listConfirms("r")).toEqual([]);
    expect(await backend.listAllows("r")).toEqual(remember ? ["site:example.test"] : []);
    expect(backend.runs[2].prompt).toContain("[확인 카드 결과: 사용자가 승인했고 실행됐다]");
    await talk.say(room, "다른 페이지 열기");
    expect((await backend.listConfirms("r")).length).toBe(remember ? 0 : 1);
  });
});

it.each(["mcpList", "mcpDisabled"] as const)("%s 실패 시 MCP 없이 클로드 턴을 진행한다", async (method) => {
  const cli = vi.fn(good);
  const { backend, talk, bodies } = await setup(cli);
  vi.spyOn(backend, method).mockRejectedValue(new Error("mcp"));
  await talk.say(room, "계속");
  expect(cli.mock.calls[0]?.[0].args).toContain("--strict-mcp-config");
  expect(await bodies()).toEqual(["user:계속", "ai:파랑\n1 2 3 4 5"]);
});

it("클로드 턴은 사용자 끄기 목록을 인자에 반영한다", async () => {
  const cli = vi.fn(good);
  const { backend, talk } = await setup(cli);
  await backend.mcpSet("claude", "pencil", false);
  await talk.say(room, "계속");
  const args = cli.mock.calls[0]![0].args;
  expect(args).not.toContain("--strict-mcp-config");
  expect(args[args.indexOf("--allowedTools") + 1]).not.toContain("mcp__pencil");
  expect(JSON.parse(args[args.indexOf("--settings") + 1]).deniedMcpServers).toEqual([{ serverName: "pencil" }]);
});

describe("빈틈 G2~G13", () => {
  const duo: Room = { ...room, ais: ["claude", "codex"], roles: oldRoles(["claude", "codex"]) };
  const solo: Room = { ...room, mode: "solo" };
  const codex: Room = { ...solo, ais: ["codex"], roles: oldRoles(["codex"]) };
  const gemini: Room = { ...solo, ais: ["gemini"], roles: oldRoles(["gemini"]) };
  const limit = '{"type":"rate_limit_event","rate_limit_info":{"status":"rejected"}}';
  const server = '{"type":"assistant","error":"server_error","message":{"content":[{"type":"text","text":"529 Overloaded"}]}}';
  const hook = '{"type":"system","subtype":"hook_response","outcome":"error"}';
  const rejectedModel = '{"type":"assistant","error":"model_not_found"}';
  const handoff = (file: string) => `맡기겠습니다.\n<handoff to="build">${file}을 만들어 주세요.</handoff>`;
  const url = "https://example.test/page";
  const browse = `<browser>open ${url}</browser>`;
  const wait = (check: () => void | Promise<void>) => vi.waitFor(check, { interval: 1 });

  function gate() {
    let open!: () => void;
    const promise = new Promise<void>((resolve) => { open = resolve; });
    return { open, promise };
  }

  it.each([
    ["G2 한도 줄을 한도 문제로 분류한다", [limit], "limit"],
    ["G4 한도보다 로그인 실패를 먼저 알린다", [limit, L.authAssistant, L.authResult], "auth"],
    ["G4 서버 오류보다 한도를 먼저 알린다", [server, limit], "limit"],
    ["G4 뒤이은 훅 실패가 서버 오류를 덮지 않는다", [server, hook], "server"],
  ] as const)("%s", async (_name, lines, problem) => {
    const { talk } = await setup(async (_run, out) => {
      for (const line of lines) out(line);
      throw "exit:1:";
    });
    await talk.say(room, "질문");
    expect(talk.state(room.id)).toMatchObject({ problem, who: "claude" });
  });

  it.each([
    ["G3 MCP 시간 초과를 따로 알린다", "codex_mcp_timeout", undefined, "mcpTimeout"],
    ["G3 MCP 종료 오류를 알린다", "codex_mcp_exit", undefined, "mcp"],
    ["G4 MCP 종료 오류보다 연결 오류를 먼저 알린다", "codex_mcp_exit", "connection refused", "network"],
    ["G4 분류할 수 없는 오류를 일반 실패로 알린다", "exit:1:", "unknown error", "failed"],
  ] as const)("%s", async (_name, error, message, problem) => {
    const { talk } = await setup(async (_run, out) => {
      if (message) out(JSON.stringify({ type: "error", message }));
      throw error;
    }, codex);
    await talk.say(codex, "질문");
    expect(talk.state(codex.id)).toMatchObject({ problem, who: "codex" });
  });

  it("G4 뒤이은 서버 오류가 계정 확인 실패를 덮지 않는다", async () => {
    const { talk } = await setup(async (_run, out) => {
      out("Eligibility check failed");
      out('{"event":"result","result":{"status":"ERROR","error":"529 Overloaded"}}');
      throw "exit:1:";
    }, gemini);
    await talk.say(gemini, "질문");
    expect(talk.state(gemini.id)).toMatchObject({ problem: "verify", who: "gemini" });
  });

  it("G5 클로드 훅을 끄면 MCP 목록과 끄기 목록을 읽지 않는다", async () => {
    const { backend, talk } = await setup(good);
    await backend.hooksSet("claude", false);
    const list = vi.spyOn(backend, "mcpList");
    const disabled = vi.spyOn(backend, "mcpDisabled");
    await talk.say(room, "질문");
    expect(list).not.toHaveBeenCalled();
    expect(disabled).not.toHaveBeenCalled();
    expect(backend.runs).toHaveLength(1);
    expect(talk.state(room.id).problem).toBeNull();
  });

  it("G5 제미나이 턴은 훅 설정을 읽지 않는다", async () => {
    const { backend, talk } = await setup(async (_run, out) => {
      out('{"event":"result","result":{"conversation_id":"g-1","status":"SUCCESS","response":"네"}}');
    }, gemini);
    const hooks = vi.spyOn(backend, "hooksGet");
    await talk.say(gemini, "질문");
    expect(hooks).not.toHaveBeenCalled();
    expect(backend.runs.map((run) => run.cmd)).toEqual(["agy"]);
    expect(talk.state(gemini.id).problem).toBeNull();
  });

  it("G5 MCP 목록을 읽지 못해도 클로드를 띄운다", async () => {
    const { backend, talk } = await setup(good);
    const list = vi.spyOn(backend, "mcpList").mockRejectedValue("목록 읽기 실패");
    const run = vi.spyOn(backend, "runCli");
    await talk.say(room, "질문");
    expect(list).toHaveBeenCalledWith("claude");
    expect(run).toHaveBeenCalledTimes(1);
    expect(talk.state(room.id).problem).toBeNull();
  });

  it.each([
    ["G6 팀장만 답하면 글 파일을 맞추지 않는다", room, ["답했습니다."], []],
    ["G6 코덱스가 만들면 앱이 원문을 다시 쓰지 않는다", duo, [handoff("a.txt"), "만들었습니다.", "<verdict>pass</verdict>", "완료했습니다."], []],
    ["G6 1:1 턴 뒤에 글 파일을 맞춘다", solo, ["답했습니다."], ["claude"]],
  ] as const)("%s", async (_name, target, replies, writers) => {
    const { backend, talk } = await setup(scripted([...replies]), target);
    const fixedAfter: (string | undefined)[] = [];
    const fix = backend.fixText;
    vi.spyOn(backend, "fixText").mockImplementation((...args) => {
      fixedAfter.push(backend.runs.at(-1)?.cmd);
      return fix(...args);
    });
    await talk.say(target, "질문");
    expect(talk.state(target.id).problem).toBeNull();
    expect(backend.runs).toHaveLength(replies.length);
    expect(fixedAfter).toEqual(writers);
    expect(backend.fixed.map((entry) => entry.folder)).toEqual(writers.map(() => target.folder));
  });

  it("G6 쓰기 턴을 띄우기 전에 멈춰도 글 파일을 맞춘다", async () => {
    const { backend, talk } = await setup(good, solo);
    const beforeRun = gate();
    const hooks = vi.spyOn(backend, "hooksGet").mockImplementation(() => beforeRun.promise.then(() => true));
    const flow = talk.say(solo, "질문");
    let stopping: Promise<void> | undefined;
    try {
      await wait(() => expect(hooks).toHaveBeenCalledWith("claude"));
      stopping = talk.stop(solo.id);
    } finally {
      beforeRun.open();
      await Promise.all([flow, stopping]);
    }
    expect(backend.runs).toEqual([]);
    expect(backend.fixed.map((entry) => entry.folder)).toEqual([solo.folder]);
  });

  it("G7 사이트 열기 승인 때 카드 id를 전달하고 실행을 완료한다", async () => {
    const { backend, talk } = await setup(scripted([browse, "승인을 기다립니다.", "열었습니다."]));
    const open = vi.spyOn(backend, "browserDo");
    const finish = vi.spyOn(backend, "finishConfirm");
    await talk.say(room, "사이트를 열어 주세요.");
    const [card] = await backend.listConfirms(room.id);
    expect(card).toMatchObject({ kind: "browse", detail: url });
    await talk.decide(room, card, true);
    expect(open).toHaveBeenLastCalledWith(room.id, `open ${url}`, card.id);
    expect(finish).toHaveBeenCalledWith(card.id, true, expect.any(String));
    expect(await backend.listConfirms(room.id)).toEqual([]);
    expect(backend.runs.at(-1)?.prompt).toContain("사용자가 승인했고 실행됐다");
  });

  it("G7 사이트 열기가 시작 전에 거절되면 카드가 나중에로 돌아간다", async () => {
    const { backend, talk } = await setup(scripted([browse, "승인을 기다립니다.", "열지 못했습니다."]));
    const finish = vi.spyOn(backend, "finishConfirm");
    await talk.say(room, "사이트를 열어 주세요.");
    const [card] = await backend.listConfirms(room.id);
    await backend.browserSet(false);
    await talk.decide(room, card, true);
    expect(finish).toHaveBeenCalledWith(card.id, false, "off");
    await expect(finish.mock.results[0].value).rejects.toBe("not_running");
    expect(await backend.listConfirms(room.id)).toEqual([expect.objectContaining({ id: card.id, status: "later" })]);
  });

  it("G7 팀장의 탭을 기다리는 동안 멈추면 사이트 카드가 나중에로 돌아간다", async () => {
    const local = "open http://localhost:5173";
    const { backend, talk } = await setup(scripted([browse, "승인을 기다립니다.", `<browser>${local}</browser>`]));
    await talk.say(room, "외부 사이트를 열어 주세요.");
    const [card] = await backend.listConfirms(room.id);
    const releaseTab = gate();
    const browserDo = backend.browserDo;
    const open = vi.spyOn(backend, "browserDo").mockImplementation(async (...args) => {
      if (args[1] === local) await releaseTab.promise;
      return browserDo(...args);
    });
    const cancel = vi.spyOn(backend, "cancel");
    const flow = talk.say(room, "로컬 사이트도 열어 주세요.");
    let decision: Promise<void> | undefined;
    let stopping: Promise<void> | undefined;
    try {
      await wait(() => expect(open).toHaveBeenCalledWith(room.id, local));
      decision = talk.decide(room, card, true);
      await wait(async () => {
        expect(await backend.listConfirms(room.id)).toEqual([expect.objectContaining({ id: card.id, status: "approved" })]);
        expect(talk.jobs(room.id)).toEqual([]);
      });
      expect(open).toHaveBeenCalledTimes(1);
      stopping = talk.stop(room.id);
      await wait(() => expect(cancel).toHaveBeenCalled());
    } finally {
      releaseTab.open();
      await Promise.all([flow, decision, stopping]);
    }
    expect(open).toHaveBeenCalledTimes(1);
    expect(await backend.listConfirms(room.id)).toEqual([expect.objectContaining({ id: card.id, status: "later" })]);
  });

  it("G8 계속 허용 저장 실패를 내보내고 카드 승인을 되돌린다", async () => {
    const { backend, talk } = await setup(scripted(['<confirm kind="run" summary="시험할까요?">flutter test</confirm>']));
    const save = vi.spyOn(backend, "addAllow").mockRejectedValue("저장 실패");
    await talk.say(room, "시험해 주세요.");
    const [card] = await backend.listConfirms(room.id);
    await expect(talk.decide(room, card, true, undefined, true)).rejects.toBe("저장 실패");
    expect(save).toHaveBeenCalledWith(room.id, "flutter");
    expect(await backend.listAllows(room.id)).toEqual([]);
    expect(await backend.listConfirms(room.id)).toEqual([expect.objectContaining({ id: card.id, status: "later" })]);
    expect(backend.runs.map((run) => run.cmd)).toEqual(["claude"]);
  });

  it("G9 키를 계속 보내도 터미널 결과는 세 번만 돌려준다", async () => {
    const backend = memoryBackend(scripted(Array(5).fill('키를 보냅니다.\n<keys to="1">r</keys>')));
    await backend.createRoom(room);
    await backend.openTerm(room.id, room.folder, "flutter run");
    backend.terms[0].out = "출력을 받았습니다.";
    const settled = vi.fn();
    const talk = createTalk(backend, (_id, what) => { if (what === "settled") settled(); }, undefined, undefined, 0);
    await talk.say(room, "다시 읽어 주세요.");
    await wait(() => expect(settled).toHaveBeenCalledTimes(1));
    expect(backend.terms[0].written).toEqual(["r", "r", "r", "r"]);
    expect(backend.runs).toHaveLength(4);
    for (const run of backend.runs.slice(1)) {
      expect(run.prompt).toContain("[터미널에 키를 보낸 결과]");
      expect(run.prompt).toContain("출력을 받았습니다.");
    }
  });

  it("G10 터미널 열기 실패를 카드와 팀장에게 알린다", async () => {
    const { backend, talk } = await setup(scripted([
      '<confirm kind="start" summary="띄울까요?">flutter run</confirm>', "터미널을 열지 못했습니다.",
    ]));
    const open = vi.spyOn(backend, "openTerm").mockRejectedValue("터미널 열기 실패");
    const finish = vi.spyOn(backend, "finishConfirm");
    await talk.say(room, "띄워 주세요.");
    const [card] = await backend.listConfirms(room.id);
    await talk.decide(room, card, true);
    expect(open).toHaveBeenCalledWith(room.id, room.folder, "flutter run");
    expect(finish).toHaveBeenCalledWith(card.id, false, "터미널 열기 실패");
    expect(await backend.listConfirms(room.id)).toEqual([]);
    expect(backend.runs.at(-1)?.prompt).toContain("사용자가 승인했지만 실행에 실패했다");
    expect(backend.runs.at(-1)?.prompt).toContain("터미널 열기 실패");
  });

  it("G11 실패한 작업을 다시 하면 기다리던 작업 뒤에 돈다", async () => {
    const releaseBuild = gate();
    const lead = scripted([handoff("a.txt"), handoff("b.txt")]);
    const review = scripted(Array(4).fill("확인했습니다.\n<verdict>pass</verdict>"));
    const build = scripted(["b를 만들었습니다.", "a를 다시 만들었습니다."]);
    let firstBuild = true;
    const { backend, talk } = await setup(async (run, out, cancelled) => {
      if (run.cmd === "codex") {
        if (!firstBuild) return build(run, out, cancelled);
        firstBuild = false;
        await releaseBuild.promise;
        throw "exit:1:";
      }
      if (/\[검토 결과:|이 폴더의 파일을 직접 읽고 검토/.test(run.prompt)) return review(run, out, cancelled);
      await lead(run, out, cancelled);
    }, duo);
    const first = talk.say(duo, "a를 만들어 주세요.");
    let second: Promise<void> | undefined;
    try {
      await wait(() => {
        expect(firstBuild).toBe(false);
        expect(talk.state(duo.id).live).toBeNull();
      });
      second = talk.say(duo, "b도 만들어 주세요.");
      await wait(() => {
        expect(talk.jobs(duo.id)).toEqual([expect.objectContaining({ task: expect.stringContaining("b.txt") })]);
        expect(talk.state(duo.id).live).toBeNull();
      });
    } finally {
      releaseBuild.open();
      await Promise.all([first, second]);
    }
    expect(talk.state(duo.id).problem).toBe("failed");
    expect(talk.jobs(duo.id)).toHaveLength(1);
    await talk.retry(duo);
    const builds = backend.runs.filter((run) => run.cmd === "codex");
    expect(builds.map((run) => run.prompt.match(/[ab]\.txt/)?.[0])).toEqual(["a.txt", "b.txt", "a.txt"]);
    expect(talk.jobs(duo.id)).toEqual([]);
    expect(talk.state(duo.id).problem).toBeNull();
  });

  it.each([
    ["G12 모델이 거절되면 고른 대안으로 같은 세션을 이어간다", false, null],
    ["G12 고른 대안에서 세션을 잃으면 새 대화로 한 번 더 한다", true, null],
  ] as const)("%s", async (_name, lost, problem) => {
    let calls = 0;
    const { backend, talk, bodies } = await setup(async (run, out, cancelled) => {
      if (++calls === 2) {
        out(rejectedModel);
        throw "exit:1:";
      }
      if (calls === 3 && lost) throw `exit:1:No conversation found with session ID: ${SID}`;
      await good(run, out, cancelled);
    });
    await talk.say(room, "첫 질문");
    const saying = talk.say(room, "둘째 질문");
    await answerModel(talk, 0);
    await saying;
    const resumed = backend.runs.slice(1);
    expect(resumed.map((run) => run.args.slice(-2))).toEqual([["--resume", SID], ["--resume", SID], ...(lost ? [expect.not.arrayContaining(["--resume"])] : [])]);
    expect(resumed.map((run) => run.args[run.args.indexOf("--model") + 1])).toEqual(["claude-opus-5-5", "claude-opus-5-6", ...(lost ? ["claude-opus-5-6"] : [])]);
    expect(talk.state(room.id).problem).toBe(problem);
    expect(await backend.getSession(room.id, "claude", "lead")).toBe(SID);
    expect((await bodies()).slice(-2)).toEqual(["user:둘째 질문", "ai:파랑\n1 2 3 4 5"]);
  });

  it("G13 자동 인계 중 멈추면 세션을 유지하고 새 턴을 띄우지 않는다", async () => {
    const { backend, talk, bodies } = await setup(async (run, out, cancelled) => {
      if (run.prompt.includes("이 대화가 길어져 새 대화로 옮긴다")) {
        out(L.init);
        await cancelled;
        return;
      }
      await good(run, out, cancelled);
    });
    await talk.say(room, "첫 질문");
    await backend.setUsage(room.id, "claude", "lead", 700, 1000);
    const cancel = vi.spyOn(backend, "cancel");
    const flow = talk.say(room, "둘째 질문");
    await wait(() => expect(backend.runs[1]?.prompt).toContain("이 대화가 길어져 새 대화로 옮긴다"));
    await talk.stop(room.id);
    await flow;
    expect(backend.runs).toHaveLength(2);
    expect(backend.runs[1].args.slice(-2)).toEqual(["--resume", SID]);
    expect(cancel).toHaveBeenCalledWith(backend.runs[1].runId);
    expect(await backend.getHandover(room.id, "lead")).toBeNull();
    expect(await backend.getSession(room.id, "claude", "lead")).toBe(SID);
    expect(talk.state(room.id).problem).toBeNull();
    expect(await bodies()).toEqual(["user:첫 질문", "ai:파랑\n1 2 3 4 5", "user:둘째 질문"]);
  });
});

describe("잠복 동작 H1~H3", () => {
  const waitOptions = { interval: 1, timeout: 300 };

  function gate() {
    let open!: () => void;
    const promise = new Promise<void>((resolve) => { open = resolve; });
    return { open, promise };
  }

  it("H1 승인 직후 멈추면 셸 명령을 실행하지 않고 카드를 나중에로 돌린다", async () => {
    const reply = scripted(["결과를 받았습니다."]);
    const { backend, talk } = await setup(async (run, out, cancelled) => {
      if (run.cmd === "sh") out("실행했습니다.");
      else await reply(run, out, cancelled);
    });
    await backend.addConfirm({
      id: "c1", roomId: room.id, kind: "run", summary: "시험할까요?",
      detail: "flutter test", createdAt: "2026-12-09T00:00:00Z",
    });
    const [card] = await backend.listConfirms(room.id);
    const beforeRun = gate();
    const listRooms = backend.listRooms;
    const readRoom = vi.spyOn(backend, "listRooms").mockImplementationOnce(async () => {
      await beforeRun.promise;
      return listRooms();
    });
    const decision = talk.decide(room, card, true);
    try {
      await vi.waitFor(() => expect(readRoom).toHaveBeenCalledTimes(1), waitOptions);
      expect(await backend.listConfirms(room.id)).toEqual([expect.objectContaining({ status: "approved" })]);
      expect(backend.runs).toEqual([]);
      await expect(talk.deleteRoom(room.id)).rejects.toThrow("room_busy");
      await talk.stop(room.id);
    } finally {
      beforeRun.open();
      await decision;
    }
    expect({
      shellRuns: backend.runs.filter((run) => run.cmd === "sh").length,
      status: (await backend.listConfirms(room.id)).find((item) => item.id === card.id)?.status,
    }).toEqual({ shellRuns: 0, status: "later" });
  });

  it("H1 카드 실행 응답을 기다리다 멈추면 셸 명령 없이 카드가 실패로 끝난다", async () => {
    const { backend, talk } = await setup(scripted(['<confirm kind="run" summary="시험할까요?">flutter test</confirm>']));
    await talk.say(room, "시험해 주세요.");
    const [card] = await backend.listConfirms(room.id);
    const response = gate();
    const begin = backend.runConfirm;
    vi.spyOn(backend, "runConfirm").mockImplementation(async (...args) => {
      const command = await begin(...args);
      await response.promise;
      return command;
    });
    const finish = vi.spyOn(backend, "finishConfirm");
    const decision = talk.decide(room, card, true);
    try {
      await vi.waitFor(async () => {
        expect(await backend.listConfirms(room.id)).toEqual([expect.objectContaining({ id: card.id, status: "running" })]);
      }, waitOptions);
      await talk.stop(room.id);
    } finally {
      response.open();
      await decision;
    }
    expect(backend.runs.map((run) => run.cmd)).toEqual(["claude"]);
    expect(finish).toHaveBeenCalledExactlyOnceWith(card.id, false, "");
    await expect(finish.mock.results[0].value).resolves.toBeUndefined();
    expect(await backend.listConfirms(room.id)).toEqual([]);
  });

  it("H2 실패 뒤 팀장과 말하면 흐름이 끝나고 대기 작업은 다시를 누를 때까지 남는다", async () => {
    const duo: Room = { ...room, ais: ["claude", "codex"], roles: oldRoles(["claude", "codex"]) };
    const beforeFailure = gate();
    const lead = scripted([
      '맡기겠습니다.\n<handoff to="build">a.txt를 만들어 주세요.</handoff>',
      '이것도 맡기겠습니다.\n<handoff to="build">b.txt를 만들어 주세요.</handoff>',
      "지금까지 진행 상황입니다.",
    ]);
    const review = scripted(Array(2).fill("확인했습니다.\n<verdict>pass</verdict>"));
    const report = scripted(["a.txt를 만들었습니다.", "b.txt를 만들었습니다."]);
    const build = scripted(["a를 만들었습니다.", "b를 만들었습니다."]);
    let builds = 0;
    const backend = memoryBackend(async (run, out, cancelled) => {
      if (run.cmd === "codex") {
        if (++builds !== 1) return build(run, out, cancelled);
        await beforeFailure.promise;
        throw "exit:1:";
      }
      if (run.prompt.includes("이 폴더의 파일을 직접 읽고 검토")) return review(run, out, cancelled);
      if (run.prompt.includes("[검토 결과:")) return report(run, out, cancelled);
      await lead(run, out, cancelled);
    });
    await backend.createRoom(duo);
    const settled = vi.fn();
    const talk = createTalk(backend, (id, what) => {
      if (what === "settled") settled(talk.ended(id)?.problem);
    });
    const first = talk.say(duo, "a를 만들어 주세요.");
    let second: Promise<void> | undefined;
    try {
      await vi.waitFor(() => {
        expect(builds).toBe(1);
        expect(talk.state(duo.id).live).toBeNull();
      }, waitOptions);
      second = talk.say(duo, "b도 만들어 주세요.");
      await vi.waitFor(() => {
        expect(talk.jobs(duo.id)).toEqual([expect.objectContaining({ task: expect.stringContaining("b.txt") })]);
        expect(talk.state(duo.id).live).toBeNull();
      }, waitOptions);
    } finally {
      beforeFailure.open();
      await Promise.all([first, second]);
    }
    await vi.waitFor(() => expect(settled).toHaveBeenCalledWith("failed"), waitOptions);
    const waiting = talk.jobs(duo.id);
    const buildOrder = () => backend.runs.filter((run) => run.cmd === "codex").map((run) => run.prompt.match(/[ab]\.txt/)?.[0]);
    settled.mockClear();

    let returned = false;
    void talk.say(duo, "진행 상황을 알려 주세요.").then(() => { returned = true; });
    await vi.waitFor(async () => {
      const messages = await backend.listMessages(duo.id);
      expect({
        answered: messages.some((message) => message.body === "지금까지 진행 상황입니다."),
        returned,
        settled: settled.mock.calls,
        pending: talk.jobs(duo.id),
        builds: buildOrder(),
      }).toEqual({ answered: true, returned: true, settled: [[null]], pending: waiting, builds: ["a.txt"] });
    }, waitOptions);

    let retried = false;
    void talk.retry(duo).then(() => { retried = true; });
    await vi.waitFor(() => {
      // 다시의 순서는 G11과 같다(실패한 작업이 기다리던 작업 뒤에 붙는다).
      expect(buildOrder()).toEqual(["a.txt", "b.txt", "a.txt"]);
      expect(talk.jobs(duo.id)).toEqual([]);
      expect(retried).toBe(true);
    }, waitOptions);
  });

  it("H3 새 대화 중 먼저 보내기로 고른 말과 그다음 말에 모두 답한다", async () => {
    const waiting = "먼저 쌓인 말";
    const queued = "새 대화 도중 보낸 말";
    const next = "그다음 말";
    const beforeNote = gate();
    const beforeReply = gate();
    const reply = scripted(["첫 답", "인계 노트", "먼저 보내기의 답", "쌓인 말의 답", "그다음 답"]);
    const backend = memoryBackend(async (run, out, cancelled) => {
      if (run.prompt.includes("이 대화가 길어져 새 대화로 옮긴다")) await beforeNote.promise;
      if (run.prompt.endsWith(queued)) await beforeReply.promise;
      await reply(run, out, cancelled);
    });
    await backend.createRoom(room);
    const settled = vi.fn();
    const talk = createTalk(backend, (_id, what) => {
      if (what === "settled") settled(backend.runs.length);
    });
    await talk.say(room, "처음");
    await vi.waitFor(() => expect(settled.mock.calls).toEqual([[1]]), waitOptions);
    const renewing = talk.renew(room);
    try {
      await vi.waitFor(() => expect(backend.runs[1]?.prompt).toContain("이 대화가 길어져 새 대화로 옮긴다"), waitOptions);
      await talk.say(room, waiting);
      await talk.say(room, queued);
      expect(talk.queue(room.id).map((item) => item.body)).toEqual([waiting, queued]);
      await talk.sendNow(room, talk.queue(room.id)[1].id);
    } finally {
      beforeNote.open();
      await renewing;
    }
    try {
      await vi.waitFor(() => expect(backend.runs[2]?.prompt).toContain(queued), waitOptions);
      expect(settled.mock.calls).toEqual([[1]]);
      await talk.say(room, next);
    } finally {
      beforeReply.open();
    }
    await vi.waitFor(() => expect(settled.mock.calls).toEqual([[1], [5]]), waitOptions);
    expect(backend.runs.slice(2).map((run) => run.prompt.split("\n").at(-1))).toEqual([queued, waiting, next]);
    expect((await backend.listMessages(room.id)).slice(2).map(({ author, body }) => `${author}:${body}`)).toEqual([
      `user:${queued}`, "ai:먼저 보내기의 답", `user:${waiting}`, "ai:쌓인 말의 답", `user:${next}`, "ai:그다음 답",
    ]);
  });

  it("H3 새 대화를 멈추면 먼저 보내기로 고른 말도 대기열에 남는다", async () => {
    const queued = "새 대화 도중 보낸 말";
    const { backend, talk, bodies } = await setup(async (run, out, cancelled) => {
      if (run.prompt.includes("이 대화가 길어져 새 대화로 옮긴다")) {
        await cancelled;
        return;
      }
      await good(run, out, cancelled);
    });
    await talk.say(room, "처음");
    const renewing = talk.renew(room);
    try {
      await vi.waitFor(() => expect(backend.runs[1]?.prompt).toContain("이 대화가 길어져 새 대화로 옮긴다"), waitOptions);
      await talk.say(room, queued);
      await talk.sendNow(room, talk.queue(room.id)[0].id);
    } finally {
      await talk.stop(room.id);
      await renewing;
    }
    expect(talk.queue(room.id)).toEqual([expect.objectContaining({ body: queued, next: true })]);
    expect(backend.runs).toHaveLength(2);
    expect(await backend.getSession(room.id, "claude", "lead")).toBe(SID);
    expect(await bodies()).toEqual(["user:처음", "ai:파랑\n1 2 3 4 5"]);
  });
});
