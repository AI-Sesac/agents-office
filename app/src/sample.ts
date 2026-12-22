import { lang } from "./i18n/lang";
import type { Backend } from "./backend";
import type { Message, Room } from "./rooms";

type SampleLine = Pick<Message, "ai" | "role" | "body"> & { author: "user" | "ai" };

export type SampleSeed = Pick<Room, "id" | "topic" | "createdAt" | "ais" | "roles" | "levels"> & {
  lines: SampleLine[];
};

const ko: SampleLine[] = [
  { author: "user", ai: null, role: null, body: "가게 소개 페이지를 만들어 주세요. 영업시간과 오시는 길도 넣어 주세요." },
  { author: "ai", ai: "claude", role: "lead", body: "만들기는 클로드가, 검토는 코덱스가 맡습니다. 만든 AI와 다른 AI가 살펴봅니다." },
  { author: "ai", ai: "claude", role: "build", body: "소개, 영업시간, 오시는 길을 넣어 페이지를 만들었습니다." },
  { author: "ai", ai: "codex", role: "review", body: "두 곳을 고쳐야 합니다. 휴무일이 빠졌고, 휴대폰에서 지도가 화면 밖으로 넘칩니다." },
  { author: "ai", ai: "claude", role: "lead", body: "만들기가 두 곳을 고쳤고, 코덱스가 다시 확인했습니다. 완성했습니다." },
];

const en: SampleLine[] = [
  { author: "user", ai: null, role: null, body: "Please make an introduction page for my shop. Include opening hours and directions." },
  { author: "ai", ai: "claude", role: "lead", body: "Claude will build and Codex will review. A different AI checks the work." },
  { author: "ai", ai: "claude", role: "build", body: "I made the page with an introduction, opening hours, and directions." },
  { author: "ai", ai: "codex", role: "review", body: "Two things need fixing. The closing days are missing, and the map overflows the screen on phones." },
  { author: "ai", ai: "claude", role: "lead", body: "Build fixed both, and Codex checked again. It is done." },
];

export function seedSample(backend: Backend): Promise<string> {
  const english = lang() === "en";
  return backend.seedSample({
    id: crypto.randomUUID(),
    topic: english ? "Getting started" : "시작 가이드",
    createdAt: new Date().toISOString(),
    ais: ["claude", "codex", "gemini"],
    roles: { lead: "claude", design: "gemini", build: "claude", review: "codex" },
    levels: { lead: "high", design: "high", build: "medium", review: "high" },
    lines: english ? en : ko,
  });
}
