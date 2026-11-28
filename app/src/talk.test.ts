import { describe, expect, it } from "vitest";
import L from "./ai/claude.lines.json";
import { memoryBackend, type FakeCli } from "./backend";
import { recommendLevels, recommendRoles } from "./roles";
import type { Room } from "./rooms";
import { checkAll } from "./status";
import { createTalk } from "./talk";

const room: Room = { id: "r", topic: "방", folder: "/b/방", createdAt: "t", ais: ["claude"], roles: recommendRoles(["claude"]), levels: recommendLevels(), last: null };
const SID = "8fd6ea18-afc4-47d8-aed7-dc3d39aff83c";
const good: FakeCli = async (_run, out) => { for (const l of [L.init, L.status, L.delta1, L.delta2, L.delta3, L.assistantText, L.rateAllowed, L.result]) out(l); };

async function setup(cli: FakeCli) {
  const backend = memoryBackend(cli);
  await backend.createRoom(room);
  const seen: string[] = [];
  const talk = createTalk(backend, (id) => seen.push(talk.state(id).live?.text ?? "-"));
  const bodies = async () => (await backend.listMessages("r")).map((m) => `${m.author}:${m.body}`);
  return { backend, talk, seen, bodies };
}

describe("대화", () => {
  it("말하면 답이 흘러나오고, 끝나면 둘 다 남는다", async () => {
    const { backend, talk, seen, bodies } = await setup(good);
    await talk.say(room, "세어 줘");
    expect(await bodies()).toEqual(["user:세어 줘", "ai:파랑\n1 2 3 4 5"]);
    expect(seen).toContain("파");
    expect(seen).toContain("파랑\n1 2 3");
    expect(talk.state("r")).toEqual({ live: null, problem: null });
    const m = (await backend.listMessages("r"))[1];
    expect([m.ai, m.role]).toEqual(["claude", "lead"]);
  });

  it("방의 폴더에서, 팀장의 권한과 생각 깊이로 띄운다", async () => {
    const { backend, talk } = await setup(good);
    await talk.say(room, "첫째 줄 \"따옴표\"\n둘째 줄 $HOME");
    const run = backend.runs[0];
    expect(run.cmd).toBe("claude");
    expect(run.cwd).toBe("/b/방");
    expect(run.prompt).toBe("첫째 줄 \"따옴표\"\n둘째 줄 $HOME");
    expect(run.args.join(" ")).toContain("--permission-mode manual");
    expect(run.args.join(" ")).toContain("--effort high");
  });

  it("다음 말은 앞의 대화를 이어간다", async () => {
    const { backend, talk } = await setup(good);
    await talk.say(room, "하나");
    await talk.say(room, "둘");
    expect(backend.runs[0].args).not.toContain("--resume");
    expect(backend.runs[1].args.slice(-2)).toEqual(["--resume", SID]);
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

  it("로그인이 안 돼 있으면 안내문을 답으로 남기지 않는다", async () => {
    const { backend, talk, bodies } = await setup(async (_r, out) => { for (const l of [L.authAssistant, L.authResult]) out(l); throw "exit:1:"; });
    await talk.say(room, "하나");
    expect(await bodies()).toEqual(["user:하나"]);
    expect(talk.state("r").problem).toBe("auth");
    expect(await backend.getSession("r", "claude", "lead")).toBeNull();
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
    expect(talk.state("r")).toEqual({ live: null, problem: null });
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
    expect(talk.state("r")).toEqual({ live: null, problem: null });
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

describe("AI 상태", () => {
  it("없으면 설치 필요, 있으면 로그인 여부를 본다", async () => {
    const backend = memoryBackend(async (run, out) => {
      if (run.cmd === "claude") out('{ "loggedIn": false }');
      if (run.cmd === "codex") throw "exit:1:Not logged in";
    });
    backend.which = async (cmd) => (cmd === "agy" ? null : `/bin/${cmd}`);
    expect(await checkAll(backend)).toEqual({ claude: "login", codex: "login", gemini: "missing" });
    const ok = memoryBackend(async (run, out) => { if (run.cmd === "claude") out('{ "loggedIn": true }'); });
    expect(await checkAll(ok)).toEqual({ claude: "ok", codex: "ok", gemini: "unknown" });
  });
});
