import { expect, it, vi } from "vitest";
import { memoryBackend } from "./backend";
import { recommendLevels } from "./roles";
import { seedSample } from "./sample";

it("샘플 대화가 문구 규칙을 지키고 다른 AI가 검토한다", async () => {
  const backend = memoryBackend();
  const id = await seedSample(backend);
  const lines = await backend.listMessages(id);
  expect(lines).toHaveLength(5);
  for (const line of lines) {
    expect(line.body.length).toBeLessThanOrEqual(120);
    expect(line.body).not.toMatch(/[·—–]|웹앱|프로그램|파일|\.html|(?:^|\s)\/\S/u);
    if (line.author === "ai") expect(line.body.endsWith("다.")).toBe(true);
  }
  const review = lines.find((line) => line.role === "review")!;
  const build = lines.find((line) => line.role === "build")!;
  expect(review.ai).not.toBe(build.ai);
});

it("샘플 구성과 추천 수준을 넘기고 이미 있는 방을 다시 연다", async () => {
  const backend = memoryBackend();
  const seed = vi.spyOn(backend, "seedSample");
  const id = await seedSample(backend);
  expect(seed).toHaveBeenCalledWith(expect.objectContaining({
    id,
    topic: "시작 가이드",
    ais: ["claude", "codex", "gemini"],
    roles: { lead: "claude", design: "gemini", build: "claude", review: "codex" },
    levels: recommendLevels(),
  }));
  expect(await seedSample(backend)).toBe(id);
  expect(await backend.listRooms()).toEqual([expect.objectContaining({ id, kind: "sample", folder: "" })]);
});

it("샘플의 첫 언어를 저장하고 언어 변경 뒤에도 같은 방을 연다", async () => {
  vi.stubGlobal("navigator", { languages: ["en-US"] });
  const backend = memoryBackend();
  const id = await seedSample(backend);
  expect(await backend.listRooms()).toEqual([expect.objectContaining({ id, kind: "sample", topic: "Getting started" })]);
  expect((await backend.listMessages(id)).map(({ body }) => body)).toEqual([
    "Please make an introduction page for my shop. Include opening hours and directions.",
    "Claude will build and Codex will review. A different AI checks the work.",
    "I made the page with an introduction, opening hours, and directions.",
    "Two things need fixing. The closing days are missing, and the map overflows the screen on phones.",
    "Build fixed both, and Codex checked again. It is done.",
  ]);
  vi.stubGlobal("navigator", { languages: ["ko-KR"] });
  expect(await seedSample(backend)).toBe(id);
  expect(await backend.listRooms()).toEqual([expect.objectContaining({ id, kind: "sample", topic: "Getting started" })]);
});
