import { expect, it, vi } from "vitest";
import type { Backend, McpServer } from "./backend";
import { watchMcp } from "./mcpWatch";

const problem: McpServer = { name: "test", source: "user", plugin: null, pluginId: null, transport: null, on: true, state: "needs_auth" };
const settle = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

function setup() {
  let time = 0;
  const hooksGet = vi.fn<Backend["hooksGet"]>().mockResolvedValue(true);
  const mcpList = vi.fn<Backend["mcpList"]>().mockResolvedValue([]);
  const onChange = vi.fn();
  const watch = watchMcp({ hooksGet, mcpList }, onChange, () => time);
  return { hooksGet, mcpList, onChange, watch, advance: (ms: number) => { time += ms; } };
}

it("연결된 AI만 바로 확인하고 중복 시작을 피한다", async () => {
  const { hooksGet, mcpList, watch } = setup();
  watch.check();
  expect(hooksGet).not.toHaveBeenCalled();
  watch.ready(["codex"]);
  watch.ready(["codex"]);
  await settle();
  expect(mcpList.mock.calls).toEqual([["codex", { watch: true }]]);
});

it("클로드는 첫 확인과 60초가 지난 경고 중 창 복귀에 실측을 요청한다", async () => {
  const { mcpList, watch, advance } = setup();
  watch.ready(["claude"]);
  await settle();
  advance(30_000);
  mcpList.mockResolvedValueOnce([problem]);
  watch.check();
  await settle();
  advance(30_000);
  watch.check();
  await settle();
  expect(mcpList.mock.calls).toEqual([
    ["claude", { watch: true, probe: true }],
    ["claude", { watch: true }],
    ["claude", { watch: true, probe: true }],
  ]);
});

it("클로드 실측 실패 뒤 2초 복귀는 파일만 읽고 60초 뒤에 실측한다", async () => {
  const { mcpList, onChange, watch, advance } = setup();
  mcpList.mockRejectedValueOnce(new Error("probe"));
  watch.ready(["claude"]);
  await settle();
  expect(onChange).toHaveBeenLastCalledWith("claude", true);

  advance(2_000);
  watch.check();
  await settle();
  expect(mcpList).toHaveBeenLastCalledWith("claude", { watch: true });
  expect(onChange).toHaveBeenLastCalledWith("claude", true);

  advance(58_000);
  watch.check();
  await settle();
  expect(mcpList.mock.calls).toEqual([
    ["claude", { watch: true, probe: true }],
    ["claude", { watch: true }],
    ["claude", { watch: true, probe: true }],
  ]);
  expect(onChange).toHaveBeenLastCalledWith("claude", false);
});

it("창 복귀는 평소 30초, 경고 중 2초 간격이며 제어 탭에서 쉰다", async () => {
  const { hooksGet, watch, advance } = setup();
  watch.ready(["codex"]);
  await settle();
  advance(29_999);
  watch.check();
  expect(hooksGet).toHaveBeenCalledTimes(1);
  advance(1);
  watch.pause(true);
  watch.check();
  expect(hooksGet).toHaveBeenCalledTimes(1);
  watch.pause(false);
  watch.check();
  await settle();
  expect(hooksGet).toHaveBeenCalledTimes(2);
  watch.report("codex", true);
  advance(1_999);
  watch.check();
  expect(hooksGet).toHaveBeenCalledTimes(2);
  advance(1);
  watch.check();
  expect(hooksGet).toHaveBeenCalledTimes(3);
});

it("훅이 꺼져 있으면 목록을 읽지 않는다", async () => {
  const { hooksGet, mcpList, onChange, watch } = setup();
  hooksGet.mockResolvedValue(false);
  watch.ready(["codex"]);
  await settle();
  expect(mcpList).not.toHaveBeenCalled();
  expect(onChange.mock.calls).toEqual([["codex", false]]);
});

it("목록 실패와 켠 문제 서버에 경고하고 성공이나 끈 서버에서 내린다", async () => {
  const { mcpList, onChange, watch, advance } = setup();
  mcpList.mockRejectedValueOnce(new Error("list")).mockResolvedValueOnce([])
    .mockResolvedValueOnce([problem]).mockResolvedValueOnce([{ ...problem, on: false }]);
  watch.ready(["codex"]);
  await settle();
  for (const ms of [2_000, 30_000, 2_000]) {
    advance(ms);
    watch.check();
    await settle();
  }
  expect(onChange.mock.calls).toEqual([["codex", true], ["codex", false], ["codex", true], ["codex", false]]);
});

it.each(["report", "hooksOff", "disconnect", "stop"])("%s 뒤 늦은 확인 결과를 버린다", async (action) => {
  const { mcpList, onChange, watch } = setup();
  let resolve!: (rows: McpServer[]) => void;
  mcpList.mockImplementationOnce(() => new Promise((done) => { resolve = done; }));
  watch.ready(["codex"]);
  await settle();
  if (action === "report") watch.report("codex", false);
  if (action === "hooksOff") watch.hooksChanged("codex", false);
  if (action === "disconnect") watch.ready([]);
  if (action === "stop") watch.stop();
  expect(onChange.mock.calls).toEqual(action === "stop" ? [] : [["codex", false]]);
  resolve([problem]);
  await settle();
  expect(onChange.mock.calls).toEqual(action === "stop" ? [] : [["codex", false]]);
});

it("훅을 켜면 즉시 확인하고 진행 중 요청은 한 번만 더 확인한다", async () => {
  const { mcpList, hooksGet, onChange, watch } = setup();
  watch.ready(["claude"]);
  await settle();
  onChange.mockClear();
  watch.hooksChanged("claude", true);
  expect(hooksGet).toHaveBeenCalledTimes(2);
  watch.hooksChanged("claude", true);
  watch.hooksChanged("claude", true);
  await settle();
  expect(hooksGet).toHaveBeenCalledTimes(3);
  expect(mcpList.mock.lastCall).toEqual(["claude", { watch: true, probe: true }]);
  expect(onChange.mock.calls).toEqual([["claude", false]]);
});
