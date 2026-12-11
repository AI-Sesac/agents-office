import { memoryBackend } from "./backend";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { allowLabel, alertLabel, mcpAlert, mcpFix, mcpProblem, claudeToolPrefix, hookDetail, hookLabel, mcpSourceLabel, groupAllows, parseRoomMode, settingsKey } from "./settings";

beforeEach(() => vi.stubGlobal("navigator", { languages: ["ko-KR"] }));
afterEach(() => vi.unstubAllGlobals());

describe("설정 단축키", () => {
  const comma = { code: "Comma", key: ",", metaKey: false, ctrlKey: false, altKey: false, shiftKey: false };

  it("맥은 Cmd, 윈도우는 Ctrl과 함께 쉼표 자리나 글자를 듣는다", () => {
    expect(settingsKey({ ...comma, metaKey: true, key: "Process" }, false)).toBe(true);
    expect(settingsKey({ ...comma, ctrlKey: true, code: "" }, true)).toBe(true);
  });

  it("다른 보조키나 다른 글자는 듣지 않는다", () => {
    for (const windows of [false, true]) {
      const correct = { ...comma, metaKey: !windows, ctrlKey: windows };
      const wrong = { ...comma, metaKey: windows, ctrlKey: !windows };
      for (const key of [comma, wrong, { ...correct, metaKey: true, ctrlKey: true }, { ...correct, altKey: true }, { ...correct, shiftKey: true }, { ...correct, code: "Period", key: "." }]) {
        expect(settingsKey(key, windows)).toBe(false);
      }
    }
  });
});

it("새 방은 저장값이 solo일 때만 1:1로 시작한다", () => {
  expect(parseRoomMode("solo")).toBe("solo");
  for (const saved of [null, undefined, "", "team", "SOLO"]) expect(parseRoomMode(saved)).toBe("team");
});

it("계속 허용은 방 ID로 묶고 방과 프로그램의 받은 순서를 지킨다", () => {
  expect(groupAllows([])).toEqual([]);
  expect(groupAllows([
    { roomId: "b", topic: "주제", program: "npm" },
    { roomId: "a", topic: "주제", program: "npm" },
    { roomId: "b", topic: "주제", program: "swift" },
  ])).toEqual([
    { roomId: "b", topic: "주제", programs: ["npm", "swift"] },
    { roomId: "a", topic: "주제", programs: ["npm"] },
  ]);
});

it("기본 폴더를 바꾸고 기본값으로 되돌린다", async () => {
  const backend = memoryBackend();
  const base = await backend.baseFolderDefault();
  await expect(backend.setBaseFolder("relative")).rejects.toBe("not_absolute");
  await expect(backend.setBaseFolder("/tmp/office")).resolves.toBe("/tmp/office");
  await expect(backend.baseFolder()).resolves.toBe("/tmp/office");
  await expect(backend.setBaseFolder(null)).resolves.toBe(base);
  await expect(backend.baseFolder()).resolves.toBe(base);
});

it("계속 허용을 방별로 읽고 한 개 또는 모두 해제한다", async () => {
  const backend = memoryBackend();
  for (const [id, createdAt] of [["older", "2026-12-01"], ["newer", "2026-12-02"]]) {
    await backend.createRoom({ id, topic: id, folder: "/tmp/office", createdAt, ais: ["claude"],
      roles: { lead: "claude", design: "claude", build: "claude", review: "claude" },
      levels: { lead: "high", design: "high", build: "medium", review: "high" } });
    await backend.addAllow(id, "npm");
  }
  await backend.addAllow("newer", "git");
  const rows = [
    { roomId: "newer", topic: "newer", program: "git" },
    { roomId: "newer", topic: "newer", program: "npm" },
    { roomId: "older", topic: "older", program: "npm" },
  ];
  expect(await backend.listAllAllows()).toEqual(rows);
  await backend.removeAllow("newer", "npm");
  expect(await backend.listAllAllows()).toEqual([rows[0], rows[2]]);
  expect(await backend.listAllows("older")).toEqual(["npm"]);
  await backend.clearAllows();
  expect(await backend.listAllAllows()).toEqual([]);
  expect(await backend.listAllows("older")).toEqual([]);
});

it("사용자 훅은 AI별로 기본값이 켜져 있고 독립적으로 저장된다", async () => {
  const backend = memoryBackend();
  expect(await backend.hooksGet("claude")).toBe(true);
  expect(await backend.hooksGet("codex")).toBe(true);
  await backend.hooksSet("claude", false);
  expect(await backend.hooksGet("claude")).toBe(false);
  expect(await backend.hooksGet("codex")).toBe(true);
});

it("MCP 도구 접두어와 플러그인 상태를 표시한다", () => {
  expect(claudeToolPrefix("plugin:test-name:claude.ai X")).toBe("mcp__plugin_test-name_claude_ai_X");
  expect(mcpSourceLabel({ name: "postman-mcp", source: "plugin", plugin: "postman", state: "needs_auth" })).toBe("postman, 로그인 필요");
  expect(mcpSourceLabel({ name: "claude.ai Supabase", source: "connector", plugin: null, state: "failed" })).toBe("연결 실패");
  expect(mcpSourceLabel({ name: "plugin:postman:server", source: "plugin", plugin: "postman", state: "needs_auth" })).toBe("로그인 필요");
  expect(mcpSourceLabel({ name: "pencil", source: "user", plugin: null, state: "connected" })).toBe("");
});

it("MCP 스위치는 기본 켬이며 AI별로 끄기 목록을 저장한다", async () => {
  const backend = memoryBackend();
  expect(await backend.mcpDisabled("claude")).toEqual([]);
  expect(await backend.mcpDisabled("codex")).toEqual([]);
  expect((await backend.mcpList("claude")).every((server) => server.on)).toBe(true);
  await backend.mcpSet("claude", "pencil", false);
  expect((await backend.mcpList("claude")).find(({ name }) => name === "pencil")?.on).toBe(false);
  expect((await backend.mcpList("codex")).find(({ name }) => name === "pencil")?.on).toBe(true);
  expect(await backend.mcpSet("claude", "pencil", true)).toEqual([]);
});


it("코덱스 훅의 승인 상태와 플러그인 이름을 표시한다", () => {
  expect(hookLabel("codex")).toBe("코덱스");
  expect(hookLabel("codex", { pending: 0, names: [] })).toBe("코덱스");
  const labels = [[], ["ponytail"], ["ponytail", "postman"], ["ponytail", "postman", "third"]]
    .map((names) => hookLabel("codex", { pending: 3, names }));
  expect(labels).toEqual([
    "코덱스 (승인 필요)",
    "코덱스 (ponytail, 승인 필요)",
    "코덱스 (ponytail, postman, 승인 필요)",
    "코덱스 (ponytail 외 2개, 승인 필요)",
  ]);
  expect(labels.join("\n")).not.toMatch(/[·—]/);
  expect(hookLabel("claude", { pending: 1, names: [] })).toBe("클로드");
});

it("가짜 백엔드에서는 코덱스 훅의 미승인 항목이 없다", async () => {
  expect(await memoryBackend().codexHooksPending()).toEqual({ pending: 0, names: [] });
});

it("코덱스의 승인 전 훅 이름을 보조 상태로 표시한다", () => {
  expect(hookDetail("codex")).toBe("");
  expect(hookDetail("codex", { pending: 0, names: ["ponytail"] })).toBe("");
  expect(hookDetail("claude", { pending: 1, names: ["ponytail"] })).toBe("");
  const names = ["ponytail", "postman", "orca"];
  expect([0, 1, 2, 3].map((count) => hookDetail("codex", { pending: 3, names: names.slice(0, count) }))).toEqual([
    "승인 필요", "ponytail, 승인 필요", "ponytail, postman, 승인 필요", "ponytail 외 2개, 승인 필요",
  ]);
});

it("가짜 백엔드는 코덱스 MCP 목록을 새로 고칠 수 있다", async () => {
  const backend = memoryBackend();
  await expect(backend.mcpList("codex", { fresh: true })).resolves.toEqual(await backend.mcpList("codex"));
});

it.each([
  ["needs_auth", true], ["failed", true], ["unknown", false], ["connected", false],
] as const)("MCP 상태 %s의 경고는 켠 서버에만 적용한다", (state, expected) => {
  expect(mcpProblem({ on: true, state })).toBe(expected);
  expect(mcpProblem({ on: false, state })).toBe(false);
});

it.each([
  ["claude", "user", "needs_auth", { kind: "note", text: "터미널에서 claude를 열고 /mcp에서 로그인합니다." }],
  ["claude", "plugin", "needs_auth", { kind: "note", text: "터미널에서 claude를 열고 /mcp에서 로그인합니다." }],
  ["claude", "connector", "needs_auth", { kind: "open", url: "https://claude.ai/settings/connectors" }],
  ["codex", "user", "needs_auth", { kind: "login" }],
  ["claude", "connector", "failed", { kind: "note", text: "서버를 실행하지 못했습니다. 쓰지 않으면 끕니다." }],
  ["codex", "plugin", "failed", { kind: "note", text: "서버를 실행하지 못했습니다. 쓰지 않으면 끕니다." }],
  ["claude", "user", "connected", null],
  ["codex", "user", "unknown", null],
] as const)("MCP 서버 %s / %s / %s에 맞는 조치를 고른다", (ai, source, state, expected) => {
  expect(mcpFix(ai, { source, state })).toEqual(expected);
});

it("사용자 훅을 켰을 때만 MCP 목록 실패나 문제 서버를 알린다", () => {
  const problem = { on: true, state: "needs_auth" } as const;
  for (const hooks of [false, null]) {
    expect(mcpAlert({ hooks, failed: true, servers: [problem] })).toBe(false);
  }
  expect(mcpAlert({ hooks: true, failed: true, servers: null })).toBe(true);
  expect(mcpAlert({ hooks: true, failed: false, servers: [problem] })).toBe(true);
  expect(mcpAlert({ hooks: true, failed: false, servers: [{ ...problem, on: false }] })).toBe(false);
  expect(mcpAlert({ hooks: true, failed: false, servers: null })).toBe(false);
});

it.each([
  [false, false, ""],
  [true, false, "코덱스 훅 승인 필요"],
  [false, true, "MCP 서버 확인 필요"],
  [true, true, "코덱스 훅 승인 필요, MCP 서버 확인 필요"],
])("훅(%s)과 MCP(%s) 경고의 이름표를 합친다", (hooks, mcp, label) => {
  expect(alertLabel(hooks, mcp)).toBe(label);
});

it("설정 도우미는 부르는 때의 영어 사전을 쓴다", () => {
  vi.stubGlobal("localStorage", { getItem: () => "en" });
  expect(alertLabel(true, true)).toBe("Codex hooks need approval, Check MCP servers");
  expect(hookLabel("codex", { pending: 1, names: [] })).toBe("Codex (Approval required)");
  expect(allowLabel("site:example.com")).toBe("Site: example.com");
});
