import { afterEach, beforeEach, expect, it, vi } from "vitest";
import L from "./ai/claude.lines.json";
import { OFFICE_BROWSER_NOTE } from "./ai/codex";
import { memoryBackend, type FakeCli } from "./backend";
import { createTalk, oldLevels, oldRoles } from "./testkit";
import type { Room } from "./rooms";
import { stamp, type Live, type Talk } from "./talk";
import { CODEX_COMMAND_REMINDER, INSTRUCTIONS, SOLO_INSTRUCTION } from "./team";
import { TERMINAL_REMINDER } from "./terminal";

const room: Room = {
  id: "r", topic: "방", folder: "/b/방", createdAt: "2026-01-01T00:00:00Z",
  ais: ["claude"], roles: oldRoles(["claude"]), levels: oldLevels(), last: null,
};
const solo: Room = { ...room, mode: "solo" };
const duo: Room = { ...room, ais: ["claude", "codex"], roles: oldRoles(["claude", "codex"]) };
const handoff = '맡기겠습니다.\n<handoff to="build">hello.txt를 만들어 주세요.</handoff>';
const pass = "문제없습니다.\n<verdict>pass</verdict>";
const good: FakeCli = async (_run, out) => {
  for (const line of [L.init, L.status, L.delta1, L.delta2, L.delta3, L.assistantText, L.rateAllowed, L.result]) out(line);
};

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"] });
  vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
});
afterEach(() => vi.useRealTimers());

function norm(ids: Map<string, string>, value: unknown) {
  return JSON.stringify(value, (key, item: unknown) => {
    if ((key === "took" || key === "sinceMs") && typeof item === "number") return "<n>";
    if (typeof item === "function") return "<callback>";
    if (typeof item !== "string") return item;
    return item
      .replace(/\b\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?Z\b/g, "<t>")
      .replace(/[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}/gi, (id) => {
        if (!ids.has(id)) ids.set(id, `#${ids.size + 1}`);
        return ids.get(id)!;
      });
  });
}

function brief(talk: Talk, id: string) {
  const lane = (value: Live | null) => {
    if (!value) return null;
    const { role, ai, text, tool, detail, retry, hook } = value;
    return { role, ai, text, tool, detail, retry, hook };
  };
  const { live, work, problem, who, code } = talk.state(id);
  return {
    live: lane(live), work: lane(work), problem, who, code,
    jobs: talk.jobs(id).length, queue: talk.queue(id).length, next: talk.next(id),
  };
}

async function traced(cli: FakeCli, target = room) {
  const backend = memoryBackend(cli);
  await backend.createRoom(target);
  const trace: string[] = [];
  const ids = new Map<string, string>();
  const instructions = [true, false].flatMap((browser) => [
    [SOLO_INSTRUCTION(browser), "<지시문:solo>"],
    ...(["lead", "build", "design", "review"] as const)
      .map((role) => [INSTRUCTIONS(role, browser), `<지시문:${role}>`]),
  ]);
  const rules = new Map(instructions.map(([content, marker]) => [stamp(content), marker]));
  const proxy = new Proxy(backend, {
    get(object, key, receiver) {
      const method = Reflect.get(object, key, receiver);
      if (typeof method !== "function" || key === "createRoom") return method;
      return (...args: unknown[]) => {
        const recorded = [...args];
        if (key === "runCli") {
          const run = args[0] as Parameters<FakeCli>[0];
          const prompt = [...instructions, [CODEX_COMMAND_REMINDER, "<지시문:codex>"], [TERMINAL_REMINDER, "<지시문:terminal>"]]
            .reduce((body, [content, marker]) => body.replaceAll(content, () => marker), run.prompt);
          const rpc = run.codexTurn;
          const codexTurn = rpc && { ...rpc, instructions: rpc.instructions.replace(OFFICE_BROWSER_NOTE, "<지시문:browser>") };
          recorded[0] = { ...run, codexTurn, streamStderr: run.streamStderr ?? null, prompt };
        }
        if (key === "fixText") recorded[1] = { sinceMs: args[1] };
        // 지시문 본문과 함께 지시문의 해시도 바뀐다.
        if (key === "setSession" && typeof args[4] === "string") recorded[4] = rules.get(args[4].replace(/^rpc1:/, "")) ?? args[4];
        trace.push(`→ ${String(key)} ${norm(ids, recorded)}`);
        return method.apply(object, args);
      };
    },
  });
  const talk = createTalk(proxy, (id, what) => trace.push(`◆ ${what} ${norm(ids, brief(talk, id))}`), undefined, undefined, 0);
  const waitSettled = (count = 1) => vi.waitFor(() => {
    expect(trace.filter((line) => line.startsWith("◆ settled "))).toHaveLength(count);
  }, { interval: 1 });
  return { backend, talk, trace, waitSettled };
}

function gate() {
  let resolve!: () => void;
  const promise = new Promise<void>((open) => { resolve = open; });
  return { promise, resolve };
}

function scripted(replies: string[], usage: number[] = []): FakeCli {
  let n = 0;
  return async (run, out) => {
    const i = n++;
    const text = replies[i];
    if (text === undefined) throw new Error("예상 밖의 실행");
    if (run.cmd === "codex") {
      const id = run.codexTurn?.resume ?? `codex-${n}`;
      out(JSON.stringify({ type: "thread.started", thread_id: id }));
      out(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text } }));
      out(JSON.stringify({ type: "turn.completed" }));
    } else {
      const id = run.args.includes("--resume") ? run.args.at(-1) : `claude-${n}`;
      const used = usage[i];
      out(JSON.stringify({ type: "system", subtype: "init", session_id: id }));
      out(JSON.stringify({ type: "assistant", message: {
        content: [{ type: "text", text }], usage: used === undefined ? undefined : { input_tokens: used },
      } }));
      out(JSON.stringify({ type: "result", is_error: false, result: text,
        modelUsage: used === undefined ? undefined : { m: { contextWindow: 1000 } },
      }));
    }
  };
}

it("T1 1:1 스트리밍과 저장", async () => {
  const { talk, trace, waitSettled } = await traced(good, solo);
  await talk.say(solo, "세어 주세요.");
  await waitSettled();
  expect(trace).toMatchSnapshot();
});

it.each([
  ["T2 팀 넘기기와 검토 통과", ["만들었습니다.", pass]],
  ["T3 검토 지적과 고친 뒤 재검토", ["만들었습니다.", "notes.txt를 지워 주세요.\n<verdict>fix</verdict>", "지웠습니다.", pass]],
] as const)("%s", async (_name, replies) => {
  const { backend, talk, trace, waitSettled } = await traced(scripted([handoff, ...replies, "완료했습니다."]), duo);
  const release = gate();
  const states: Awaited<ReturnType<typeof backend.folderState>>[] = [
    [["old.txt", 1, 1]],
    [["old.txt", 2, 9], ["hello.txt", 1, 9], ["notes.txt", 1, 9]],
    [["old.txt", 2, 9], ["hello.txt", 1, 9]],
  ];
  backend.folderState = async () => {
    await release.promise;
    return states.shift() ?? null;
  };
  backend.codexContexts.set("codex-2", { used: 42, window: 1000 });
  const flow = talk.say(duo, "인사 파일을 만들어 주세요.");
  try {
    await vi.waitFor(() => {
      expect(talk.state(duo.id).work?.role).toBe("build");
      expect(talk.state(duo.id).live).toBeNull();
    }, { interval: 1 });
  } finally {
    release.resolve();
    await flow;
  }
  await waitSettled();
  expect(backend.runs).toHaveLength(replies.length + 2);
  expect(trace).toMatchSnapshot();
});

it("T4 합의안 승인 후 설계와 만들기", async () => {
  const plan = '정리했습니다.\n<confirm kind="plan" summary="진행할까요?">가계부를 만듭니다.</confirm>';
  const { backend, talk, trace, waitSettled } = await traced(scripted([plan, "화면 하나로 설계했습니다.", "만들었습니다.", pass, "완료했습니다."]), duo);
  await talk.say(duo, "가계부를 만들어 주세요.");
  await waitSettled();
  const [card] = await backend.listConfirms(duo.id);
  await talk.decide(duo, card, true);
  await waitSettled(2);
  expect(trace).toMatchSnapshot();
});

it("T5 사라진 대화에서 새 대화로 다시", async () => {
  const reply = scripted(["첫 답입니다.", "새 대화의 답입니다."]);
  let calls = 0;
  const { talk, trace, waitSettled } = await traced(async (...args) => {
    if (++calls === 2) throw "exit:1:No conversation found with session ID: claude-1";
    await reply(...args);
  });
  await talk.say(room, "첫 질문입니다.");
  await waitSettled();
  await talk.say(room, "이어서 답해 주세요.");
  await waitSettled(2);
  expect(trace).toMatchSnapshot();
});

it("T6 모델 거절과 고른 대안", async () => {
  let first = true;
  const { talk, trace, waitSettled } = await traced(async (...args) => {
    if (first) {
      first = false;
      args[1](JSON.stringify({ type: "assistant", error: "model_not_found",
        message: { content: [{ type: "text", text: "There's an issue with the selected model." }] },
      }));
      throw "exit:1:";
    }
    await good(...args);
  });
  const saying = talk.say(room, "세어 주세요.");
  await vi.waitFor(() => expect(talk.approvals(room.id)).toHaveLength(1), { interval: 1 });
  talk.answer(room.id, talk.approvals(room.id)[0].id, 0);
  await saying;
  await waitSettled();
  expect(trace).toMatchSnapshot();
});

it("T7 서버 오류로 끊긴 답과 다시", async () => {
  let first = true;
  const { talk, trace, waitSettled } = await traced(async (run, out, cancelled) => {
    if (!first) return good(run, out, cancelled);
    first = false;
    for (const line of [
      L.init, L.delta1, L.delta2,
      '{"type":"system","subtype":"api_retry","attempt":2,"max_retries":10,"retry_delay_ms":500,"error_status":529,"error":"overloaded"}',
      '{"type":"assistant","message":{"model":"<synthetic>","role":"assistant","content":[{"type":"text","text":"API Error: 529 Overloaded."}]},"error":"server_error"}',
      '{"type":"result","subtype":"success","is_error":true,"api_error_status":529,"result":"API Error: 529 Overloaded."}',
    ]) out(line);
    throw "exit:1:";
  });
  await talk.say(room, "세어 주세요.");
  await waitSettled();
  await talk.retry(room);
  await waitSettled(2);
  expect(trace).toMatchSnapshot();
});

it("T8 이어지는 답을 사용자가 멈춤", async () => {
  const started = gate();
  const { talk, trace } = await traced(async (_run, out, cancelled) => {
    out(L.init);
    out(L.delta1);
    started.resolve();
    await cancelled;
  });
  const flow = talk.say(room, "세어 주세요.");
  await started.promise;
  await talk.stop(room.id);
  await flow;
  expect(talk.ended(room.id)).toBeNull();
  expect(trace).toMatchSnapshot();
});

it("T9 실행 카드 승인과 계속 허용", async () => {
  const runCard = (cmd: string) => `<confirm kind="run" summary="실행할까요?">${cmd}</confirm>돌려 보겠습니다.`;
  const reply = scripted([runCard("flutter build web"), "빌드했습니다.", runCard("flutter test"), "시험을 마쳤습니다."]);
  const { backend, talk, trace, waitSettled } = await traced(async (run, out, cancelled) => {
    if (run.cmd === "sh") out("완료");
    else await reply(run, out, cancelled);
  });
  await talk.say(room, "빌드해 주세요.");
  await waitSettled();
  const [card] = await backend.listConfirms(room.id);
  await talk.decide(room, card, true, undefined, true);
  await waitSettled(2);
  await talk.say(room, "시험도 해 주세요.");
  await waitSettled(3);
  expect(trace).toMatchSnapshot();
});

it("T10 터미널에 키를 보내고 결과를 이어 받음", async () => {
  const { backend, talk, trace, waitSettled } = await traced(scripted([
    '고쳤습니다.\n<keys to="1">r</keys>', "반영됐습니다.",
  ]));
  await backend.openTerm(room.id, room.folder, "flutter run");
  backend.terms[0].out = "\x1b[1mFlutter run key commands.\x1b[0m\r\nPerformed hot reload.\r\n";
  await talk.say(room, "버튼 색을 바꿔 주세요.");
  await waitSettled();
  expect(backend.runs).toHaveLength(2);
  expect(trace).toMatchSnapshot();
});

it("T11 쌓인 말과 먼저 보내기", async () => {
  const started = gate();
  const release = gate();
  const reply = scripted([handoff, "먼저 보낸 말의 답입니다.", "기다리던 말의 답입니다."]);
  const { talk, trace, waitSettled } = await traced(async (...args) => {
    started.resolve();
    await release.promise;
    await reply(...args);
  });
  const flow = talk.say(room, "첫 질문입니다.");
  await started.promise;
  try {
    await talk.say(room, "기다리는 질문입니다.");
    await talk.say(room, "먼저 답해 주세요.");
    await talk.sendNow(room, talk.queue(room.id)[1].id);
  } finally {
    release.resolve();
    await flow;
  }
  await waitSettled();
  expect(trace).toMatchSnapshot();
});

it("T12 70%에서 인계 노트를 받아 새 대화로", async () => {
  const { talk, trace, waitSettled } = await traced(scripted(
    ["첫 답입니다.", "목표: 가계부\n남은 일: 차트", "새 대화의 답입니다."], [700, 800, 50],
  ));
  await talk.say(room, "가계부를 만들어 주세요.");
  await waitSettled();
  await talk.say(room, "차트도 넣어 주세요.");
  await waitSettled(2);
  expect(trace).toMatchSnapshot();
});

it("T13 브라우저 왕복 두 번과 외부 사이트 카드", async () => {
  const target: Room = { ...solo, ais: ["codex"], roles: oldRoles(["codex"]) };
  const home = "http://localhost:5173";
  const shot = target.folder + "/첨부/브라우저/화면-001.png";
  const { backend, talk, trace, waitSettled } = await traced(scripted([
    `화면을 열겠습니다.\n<browser>\nopen ${home}\nshot\n</browser>`,
    "외부 사이트도 확인하겠습니다.\n<browser>open https://example.test/</browser>",
    "승인을 기다리겠습니다.",
  ]), target);
  backend.browserLook = async (_id, takeShot) => ({
    url: home, title: "홈", outline: "환영합니다", console: ["TypeError"], shot: takeShot ? shot : undefined,
  });
  await talk.say(target, "홈과 외부 사이트를 확인해 주세요.");
  await waitSettled();
  expect(backend.runs).toHaveLength(3);
  expect(trace).toMatchSnapshot();
});

it("T14 뒤에서 도는 작업을 멈추는 카드 승인", async () => {
  const started = gate();
  const stopWork = gate();
  const reporting = gate();
  const finishReport = gate();
  const halt = '멈추는 편이 낫겠습니다.\n<confirm kind="halt" summary="지금 멈출까요?">아직 만드는 중입니다.</confirm>';
  const reply = scripted([handoff, halt, "멈췄습니다."]);
  let building = false;
  const { backend, talk, trace, waitSettled } = await traced(async (run, out, cancelled) => {
    if (run.cmd === "codex") {
      building = true;
      started.resolve();
      await cancelled;
      await stopWork.promise;
      return;
    }
    if (run.prompt.includes("[확인 카드 결과:")) {
      reporting.resolve();
      await finishReport.promise;
    }
    await reply(run, out, cancelled);
  }, duo);
  backend.folderState = async () => building ? [["hello.txt", 1, 9]] : [];
  const first = talk.say(duo, "인사 파일을 만들어 주세요.");
  let second: Promise<void> | undefined;
  let decision: Promise<void> | undefined;
  try {
    await started.promise;
    await vi.waitFor(() => expect(talk.state(duo.id).live).toBeNull(), { interval: 1 });
    second = talk.say(duo, "잠깐 멈추는 게 어때요?");
    await vi.waitFor(async () => {
      expect(await backend.listConfirms(duo.id)).toHaveLength(1);
      expect(talk.state(duo.id).live).toBeNull();
    }, { interval: 1 });
    const [card] = await backend.listConfirms(duo.id);
    decision = talk.decide(duo, card, true);
    await reporting.promise;
    stopWork.resolve();
    await vi.waitFor(() => expect(talk.state(duo.id).work).toBeNull(), { interval: 1 });
  } finally {
    stopWork.resolve();
    finishReport.resolve();
    await Promise.all([first, second, decision]);
  }
  await waitSettled();
  expect(trace).toMatchSnapshot();
});

it("T15 제미나이 표준 오류 스트림", async () => {
  const gemini: Room = { ...room, ais: ["gemini"], roles: oldRoles(["gemini"]) };
  const { talk, trace, waitSettled } = await traced(async (_run, out) => {
    out(JSON.stringify({ event: "init", conversation_id: "g-1" }));
    out(JSON.stringify({ event: "step_update", step_update: { step_type: "agent_response", text_delta: "네", usage: { input_tokens: 5 } } }));
    out(JSON.stringify({ event: "result", result: { conversation_id: "g-1", status: "SUCCESS", response: "네" } }));
  }, gemini);
  await talk.say(gemini, "인사해 주세요.");
  await waitSettled();
  expect(trace).toMatchSnapshot();
});
