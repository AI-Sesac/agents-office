/// <reference types="node" />
import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { holePolygon, placeCard, shouldSeed } from "./tour";
import { TOUR_STEPS } from "./tour-steps";

describe("placeCard", () => {
  const screen = { width: 1000, height: 600 };
  const card = { width: 360, height: 140 };
  it.each([
    ["아래쪽 대상 위", { left: 250, top: 475, right: 400, bottom: 525 }, { left: 145, top: 321 }],
    ["오른쪽", { left: 200, top: 250, right: 300, bottom: 350 }, { left: 314, top: 230 }],
    ["왼쪽", { left: 750, top: 250, right: 850, bottom: 350 }, { left: 376, top: 230 }],
    ["아래", { left: 120, top: 30, right: 880, bottom: 150 }, { left: 320, top: 164 }],
    ["위", { left: 120, top: 300, right: 880, bottom: 455 }, { left: 320, top: 146 }],
    ["가운데", { left: 0, top: 10, right: 1000, bottom: 590 }, { left: 320, top: 230 }],
    ["가운데 대상 없음", null, { left: 320, top: 230 }],
    ["여백", { left: 5, top: 0, right: 40, bottom: 15 }, { left: 54, top: 12 }],
  ] as const)("%s", (_, rect, expected) => {
    expect(placeCard(rect, card, screen)).toEqual(expected);
  });
  it("좁은 창에서 카드 바깥 여백을 확보한다", () => {
    expect(placeCard({ left: 20, top: 190, right: 220, bottom: 250 },
      { width: 216, height: 200 }, { width: 240, height: 224 })).toEqual({ left: 12, top: 12 });
  });
});

it("전체 막에서 대상의 사각형만 뺀다", () => {
  expect(holePolygon({ left: 10, top: 20, right: 30, bottom: 40 }, { width: 100, height: 80 }))
    .toBe("polygon(evenodd, 0 0, 100px 0, 100px 80px, 0 80px, 0 0, 10px 20px, 30px 20px, 30px 40px, 10px 40px, 10px 20px)");
});

describe("shouldSeed", () => {
  it.each([0, 1].flatMap((rooms) =>
    [null, "done", "skipped", "old", "unknown"].flatMap((saved) =>
      [false, true].flatMap((auto) =>
        [false, true].map((existing) => ({
          rooms, saved, auto, existing,
          expected: !auto || saved !== null ? false : rooms || existing ? "old" : true,
        }))))))("방 $rooms, 기록 $saved, 자동 $auto, 기존 설정 $existing", ({ rooms, saved, auto, existing, expected }) => {
    const keys = existing ? ["office.theme"] : ["unrelated"];
    expect(shouldSeed(rooms ? [{}] : [], saved, auto, keys)).toBe(expected);
  });

  it("샘플 방만 있으면 이전 설정이 있어도 기록 없는 환영 카드를 다시 띄운다", () => {
    const sample = { kind: "sample" } as const;
    const keys = ["office.theme"];
    expect(shouldSeed([sample], null, true, keys)).toBe(true);
    expect(shouldSeed([sample], "skipped", true, keys)).toBe(false);
    expect(shouldSeed([sample], null, false, keys)).toBe(false);
    expect(shouldSeed([sample, {}], null, true, keys)).toBe("old");
  });
});

it("가이드 제목과 본문에 금지 문구나 문장부호를 쓰지 않는다", () => {
  for (const { title, body } of TOUR_STEPS) {
    for (const copy of [title, body]) {
      expect(copy).not.toMatch(/[·—–]|웹앱|프로그램|파일|\.html|(?:^|\s)\/\S/u);
    }
  }
});

it("새 방을 직접 여는 안내를 합니다체로 표시한다", () => {
  expect(TOUR_STEPS.at(-1)?.direct).toBe("누르면 새 방을 만듭니다.");
});

it("내 AI 단계는 좌측 칸과 하단 상태 줄을 차례로 찾는다", () => {
  const step = TOUR_STEPS.find(({ title }) => title === "내 AI");
  expect(step?.selectors).toEqual(["#my-ais", "#rail-ais"]);
  expect(step?.missing).toBe("skip");
});

it("단계의 id 선택자가 뷰 소스에 있다", () => {
  const cwd = fileURLToPath(new URL(".", import.meta.url));
  const views = globSync("**/*.tsx", { cwd, exclude: ["**/*.test.tsx", "**/*.spec.tsx"] })
    .map((file) => readFileSync(new URL(file, import.meta.url), "utf8"))
    .join("\n");
  for (const { selectors } of TOUR_STEPS) {
    for (const selector of selectors) {
      for (const [, id] of selector.matchAll(/#([\w-]+)/g)) {
        expect(views).toMatch(new RegExp(`\\sid\\s*=\\s*(["'])${id}\\1`));
      }
    }
  }
  expect(views).toMatch(/\sdata-role\s*=\s*\{\s*role\s*\}/);
});
