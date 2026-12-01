import { claudeLoggedIn } from "./ai/claude";
import type { Backend } from "./backend";
import { AIS, AI_CMD, type Ai } from "./roles";

/** 연결됨 / 로그인 필요 / 설치 필요. */
export type AiStatus = "ok" | "login" | "missing";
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
  // 로그인돼 있으면 AI를 부르지 않고 남은 한도를 낸다. 로그인 안 된 경우의 출력은 아직 보지 못했다.
  const usage = await output(backend, "agy", ["-p", "/usage"]);
  return usage.ok && /Limit/.test(usage.text) ? "ok" : "login";
}

/**
 * 로그인 명령. 클로드와 코덱스는 앱이 띄우면 브라우저가 열리고, 사용자가 허용하면 명령이 스스로 끝난다. (docs/CLI_FLAGS.md 13, 14번)
 * 확인한 AI만 넣는다. 없는 AI는 화면에 로그인 버튼이 나오지 않는다.
 */
export const LOGIN: Partial<Record<Ai, string[]>> = { claude: ["auth", "login"], codex: ["login"], gemini: ["acp", "--login"] };

/**
 * 로그인 주소를 내고 인증 코드를 입력으로 받는 AI. 제미나이(`agy acp --login`)는 브라우저를 스스로 열지 않고,
 * 주소를 출력한 뒤 로그인을 마친 페이지의 인증 코드(또는 그 페이지의 주소)를 표준 입력으로 기다린다. (docs/CLI_FLAGS.md)
 */
export const LOGIN_CODE: Partial<Record<Ai, true>> = { gemini: true };

/** 로그인 명령의 출력 한 줄에서 Google 로그인 주소를 찾는다. */
export const loginUrl = (line: string): string | null => /https:\/\/accounts\.google\.com\/\S+/.exec(line)?.[0] ?? null;

/** 그 AI가 들어 있는 공식 맥 앱의 이름. 앱은 공식 앱 안의 AI를 찾아 쓴다. 설치 방법을 알릴 때 쓴다. */
export const OFFICIAL_APP: Record<Ai, string> = { claude: "Claude", codex: "ChatGPT", gemini: "Gemini" };

/** 윈도우의 공식 앱. 코덱스는 Codex 앱(스토어의 OpenAI.Codex)에 들어 있다. 제미나이는 공식 앱에 들어 있지 않다. (docs/배포.md) */
const WINDOWS_APP: Partial<Record<Ai, string>> = { claude: "Claude", codex: "Codex" };

/** 윈도우의 제미나이를 까는 명령. 실행 파일이 사용자 PATH에 놓여 앱이 찾는다. (docs/배포.md "윈도우의 제미나이") */
export const WINDOWS_GEMINI_INSTALL = "winget install --id Google.AntigravityCLI -e";

/** 설치 방법의 단계. code가 있으면 그 단계에서 실행할 명령이다. */
export function installSteps(ai: Ai, windows: boolean): { text: string; code?: string }[] {
  const again = { text: "이 화면에서 다시 찾기를 누릅니다." };
  const app = windows ? WINDOWS_APP[ai] : OFFICIAL_APP[ai];
  if (app) return [{ text: `${app} 앱을 설치합니다.` }, { text: "앱을 실행해 로그인합니다." }, again];
  return [{ text: "터미널에서 아래 명령을 실행합니다.", code: WINDOWS_GEMINI_INSTALL }, again, { text: "로그인을 누릅니다." }];
}

/** 모든 AI의 상태. `onOne`은 AI 하나의 확인이 끝날 때마다 불린다. */
export async function checkAll(backend: Backend, onOne?: (ai: Ai, status: AiStatus) => void): Promise<Statuses> {
  const list = await Promise.all(AIS.map(async (ai) => {
    const status = await checkAi(backend, ai);
    onOne?.(ai, status);
    return status;
  }));
  return Object.fromEntries(AIS.map((ai, i) => [ai, list[i]])) as Statuses;
}
