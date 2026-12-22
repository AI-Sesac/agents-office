import type { Backend } from "./backend";
import { EMPTY, type Catalog } from "./models";
import type { Ai, Levels, Roles } from "./roles";
import * as talk from "./talk";

// 시험에서만 쓴다.

/** 추천 방식이 없는 방(예전 방)의 배정. 그런 방의 동작을 보는 시험이 쓴다. */
export function oldRoles(on: Ai[]): Roles {
  const has = (a: Ai) => on.includes(a);
  if (on.length === 1) return { lead: on[0], design: on[0], build: on[0], review: on[0] };
  if (on.length === 3) return { lead: "claude", design: "claude", build: "codex", review: "gemini" };
  if (has("claude") && has("codex")) return { lead: "claude", design: "claude", build: "codex", review: "claude" };
  if (has("claude") && has("gemini")) return { lead: "claude", design: "claude", build: "claude", review: "gemini" };
  return { lead: "gemini", design: "gemini", build: "codex", review: "gemini" };
}
export const oldLevels = (): Levels => ({ lead: "high", design: "high", build: "medium", review: "high" });

const gemini = (family: string, name: string, levels: string[]) => levels.map((l) => ({ id: `${family}-${l}`, name: `${name} (${l[0].toUpperCase()}${l.slice(1)})` }));
/** 세 AI의 모델을 모두 읽은 목록. */
export const CATALOG: Catalog = {
  claude: EMPTY.claude,
  codex: [
    { id: "gpt-6.3-astra", name: "GPT-6.3-Astra", levels: ["low", "medium", "high", "xhigh", "max"] },
    { id: "gpt-6.2-sol", name: "GPT-6.2-Sol", levels: ["low", "medium", "high", "xhigh", "max"] },
    { id: "gpt-6-luna", name: "GPT-6-Luna", levels: ["low", "medium", "high", "xhigh"] },
  ],
  gemini: [
    ...gemini("gemini-4-hydrogen", "Gemini 4 Hydrogen", ["low", "medium", "high"]),
    ...gemini("gemini-4-carbon", "Gemini 4 Carbon", ["low", "medium", "high"]),
    ...gemini("gemini-4-neon", "Gemini 4 Neon", ["medium", "high"]),
    ...gemini("gemini-4-flash", "Gemini 4 Flash", ["low", "medium", "high"]),
  ],
};

/** 다른 회사로 자료를 보내는 확인에 모두 승인하는 대화. 확인 자체는 talk/gate.test.ts에서 본다. */
export const createTalk: typeof talk.createTalk = (backend: Backend, onChange, catalog = async () => CATALOG, ...rest) => {
  const made = talk.createTalk(backend, (roomId, what) => {
    for (const ask of made?.approvals(roomId) ?? []) if (ask.kind === "send") made.answer(roomId, ask.id, true);
    onChange(roomId, what);
  }, catalog, ...rest);
  return made;
};
