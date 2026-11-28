import { claudeLoggedIn } from "./ai/claude";
import type { Backend } from "./backend";
import { AIS, AI_CMD, type Ai } from "./roles";

/** 연결됨 / 로그인 필요 / 설치 필요. unknown은 아직 확인하는 방법을 붙이지 않은 AI다. */
export type AiStatus = "ok" | "login" | "missing" | "unknown";
export type Statuses = Record<Ai, AiStatus>;

async function output(backend: Backend, cmd: string, args: string[]): Promise<{ ok: boolean; text: string }> {
  const lines: string[] = [];
  try {
    await backend.runCli({ runId: `status-${cmd}-${crypto.randomUUID()}`, cmd, args, prompt: "" }, (l) => lines.push(l));
    return { ok: true, text: lines.join("\n") };
  } catch {
    return { ok: false, text: lines.join("\n") };
  }
}

/** AI 하나의 상태. 로그인은 각 CLI의 상태 명령으로 본다. AI를 부르지 않으므로 사용량이 나가지 않는다. */
export async function checkAi(backend: Backend, ai: Ai): Promise<AiStatus> {
  if (!(await backend.which(AI_CMD[ai]))) return "missing";
  if (ai === "claude") return claudeLoggedIn((await output(backend, "claude", ["auth", "status"])).text) ? "ok" : "login";
  if (ai === "codex") return (await output(backend, "codex", ["login", "status"])).ok ? "ok" : "login";
  return "unknown";
}

export async function checkAll(backend: Backend): Promise<Statuses> {
  const list = await Promise.all(AIS.map((ai) => checkAi(backend, ai)));
  return Object.fromEntries(AIS.map((ai, i) => [ai, list[i]])) as Statuses;
}
