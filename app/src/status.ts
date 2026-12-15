import { tr } from "./i18n/lang";
import { geminiNeedsVerification } from "./ai/agy";
import { claudeLoggedIn } from "./ai/claude";
import type { Backend } from "./backend";
import { AIS, AI_CMD, READY, type Ai } from "./roles";

/** 연결됨 / 로그인 필요 / 계정 확인 필요 / 설치 필요. */
export type AiStatus = "ok" | "login" | "verify" | "missing";
export type Statuses = Record<Ai, AiStatus>;
export const STATUS_NAME: Record<AiStatus, string> = {
  get ok() { return tr().connection.ok; },
  get login() { return tr().connection.login; },
  get verify() { return tr().connection.verify; },
  get missing() { return tr().connection.missing; },
};

/** 방에서 켤 수 있는 AI: 대화가 붙어 있고 연결된 것. */
export const usable = (statuses: Partial<Statuses>) => AIS.filter((ai) => READY.includes(ai) && statuses[ai] === "ok");

async function output(backend: Backend, cmd: string, args: string[], streamStderr?: boolean, logout = false): Promise<{ ok: boolean; text: string }> {
  const runId = `${logout ? "logout" : "status"}-${cmd}-${crypto.randomUUID()}`;
  const lines: string[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const run = backend.runCli({ runId, cmd, args, prompt: "", streamStderr }, (l) => lines.push(l));
    if (logout) {
      await Promise.race([run, new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          void backend.cancel(runId).catch(() => {});
          reject(new Error("logout timeout"));
        }, 15000);
      })]);
    } else await run;
    return { ok: true, text: lines.join("\n") };
  } catch {
    return { ok: false, text: lines.join("\n") };
  } finally {
    clearTimeout(timer);
  }
}

const geminiModels = (backend: Backend) => output(backend, "agy", ["models"], true);

/** `agy models`의 출력(stdout과 stderr)과 성공 여부로 제미나이 상태를 고른다. 자격 확인에 걸리면 로그인은 됐지만 계정 확인이 필요하다. */
export function geminiStatus(text: string, ok: boolean): "ok" | "verify" | "login" {
  if (ok && /^gemini-/m.test(text)) return "ok";
  return geminiNeedsVerification(text) ? "verify" : "login";
}

/** AI 하나의 상태. 로그인은 각 CLI의 상태 명령으로 본다. AI를 부르지 않으므로 사용량이 나가지 않는다. */
export async function checkAi(backend: Backend, ai: Ai): Promise<AiStatus> {
  if (!(await backend.which(AI_CMD[ai]))) return "missing";
  if (ai === "claude") return claudeLoggedIn((await output(backend, "claude", ["auth", "status"])).text) ? "ok" : "login";
  if (ai === "codex") return (await output(backend, "codex", ["login", "status"])).ok ? "ok" : "login";
  // 모델 목록으로 본다. 로그인 안 된 agy는 `-p "/usage"`를 받으면 스스로 로그인을 시작해(데스크톱에서는 브라우저를 열고)
  // 60초를 기다린다. `models`는 "Please sign in to view available models."를 내고 1초 만에 끝난다(오멘 1.5.21, 2026-12-01).
  const models = await geminiModels(backend);
  return geminiStatus(models.text, models.ok);
}

/**
 * 로그인 명령. 클로드와 코덱스는 앱이 띄우면 브라우저가 열리고, 사용자가 허용하면 명령이 스스로 끝난다. (docs/CLI_FLAGS.md 13, 14번)
 * 확인한 AI만 넣는다. 없는 AI는 화면에 로그인 버튼이 나오지 않는다.
 */
export const LOGIN: Partial<Record<Ai, string[]>> = { claude: ["auth", "login"], codex: ["login"], gemini: ["acp", "--login"] };

const LOGOUT: Record<Ai, string[]> = { claude: ["auth", "logout"], codex: ["logout"], gemini: ["logout"] };

export type LogoutResult = "ok" | "failed" | "unsupported" | "busy";

export async function logOutAi(backend: Backend, ai: Ai, isBusy: () => boolean): Promise<LogoutResult> {
  if (isBusy()) return "busy";
  if (ai === "gemini") {
    // Top-level help is safe even in versions where logout is not a subcommand.
    const help = await output(backend, AI_CMD.gemini, ["--help"], true, true);
    if (!help.ok) return "failed";
    if (!/^[ \t]+logout(?:[ \t]|$)/m.test(help.text)) return "unsupported";
    if (isBusy()) return "busy";
  }
  return (await output(backend, AI_CMD[ai], LOGOUT[ai], false, true)).ok ? "ok" : "failed";
}

/**
 * 로그인 주소를 내고 인증 코드를 입력으로 받는 AI. 제미나이(`agy acp --login`)는 주소를 출력한 뒤
 * 로그인을 마친 페이지의 인증 코드(또는 그 페이지의 주소)를 표준 입력으로 기다린다. (docs/CLI_FLAGS.md)
 * 브라우저는 `agy`가 스스로 연다(1.5.21, 2026-12-01: 맥은 `open`, 윈도우는 `rundll32`). 앱은 열지 않는다.
 */
export const LOGIN_CODE: Partial<Record<Ai, true>> = { gemini: true };

const LOGIN_HOSTS: Record<Ai, string[]> = {
  claude: ["claude.ai", "claude.com", "console.anthropic.com", "platform.claude.com"],
  codex: ["auth.openai.com", "chatgpt.com"],
  gemini: ["accounts.google.com"],
};

/** 로그인 명령의 출력 한 줄에서 해당 AI의 공식 로그인 주소를 찾는다. */
export function loginUrl(line: string, ai: Ai): string | null {
  for (const [, candidate, host] of line.matchAll(/(?:^|[\s("'<=])((?:https:\/\/)([^/\s"'<>]+)\/[^\s"'<>]+)/g)) {
    const url = candidate.replace(/[).,;\]}]+$/, "");
    if (LOGIN_HOSTS[ai].includes(host) && url.length <= 4096 && !/[\\\x00-\x1f\x7f-\x9f]/.test(url)) return url;
  }
  return null;
}

export async function geminiVerifyUrl(backend: Backend): Promise<string | null> {
  const { text } = await geminiModels(backend);
  for (const line of text.split("\n")) {
    const url = loginUrl(line, "gemini");
    if (url) return url;
  }
  return null;
}

/**
 * 각 회사의 공식 설치 스크립트. 사용자 폴더에만 깔고 관리자 권한이 필요 없으며, 받은 파일의 체크섬을 검사한다.
 * 관리 화면의 "설치"가 이것을 돌린다. 주소는 앱에 박아 둔 것만 쓴다. (docs/CLI_FLAGS.md 19번, 2026-12-01 내용 확인)
 * 데스크톱 앱 안의 CLI는 믿을 수 없다: 윈도우의 Gemini 앱에는 agy가 없고, Claude 앱은 CLI를 앱 폴더가 아니라 데이터 폴더에 따로 받는다.
 */
export const INSTALL_SCRIPT: Record<Ai, { mac: string; windows: string }> = {
  claude: { mac: "https://claude.ai/install.sh", windows: "https://claude.ai/install.ps1" },
  codex: { mac: "https://chatgpt.com/codex/install.sh", windows: "https://chatgpt.com/codex/install.ps1" },
  gemini: { mac: "https://antigravity.google/cli/install.sh", windows: "https://antigravity.google/cli/install.ps1" },
};

/** 설치를 돌리는 명령. 코덱스의 스크립트는 중간에 묻는 것이 있어 묻지 않게 한다. 맥의 셸은 스크립트가 적은 것(bash, sh)을 따른다. */
export function installCommand(ai: Ai, windows: boolean): { cmd: string; args: string[] } {
  const url = INSTALL_SCRIPT[ai][windows ? "windows" : "mac"];
  if (windows) {
    const env = ai === "codex" ? "$env:CODEX_NON_INTERACTIVE='1'; " : "";
    return { cmd: "powershell", args: ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", `${env}irm ${url} | iex`] };
  }
  const shell = ai === "codex" ? "CODEX_NON_INTERACTIVE=1 sh" : "bash";
  return { cmd: "/bin/bash", args: ["-c", `set -o pipefail; curl -fsSL ${url} | ${shell}`] };
}

/** 앱 안의 설치가 실패했을 때 보이는 방법. 같은 명령을 사용자가 터미널에서 돌린다. */
export function installSteps(ai: Ai, windows: boolean): { text: string; code?: string }[] {
  const url = INSTALL_SCRIPT[ai][windows ? "windows" : "mac"];
  const code = windows ? `irm ${url} | iex` : `curl -fsSL ${url} | ${ai === "codex" ? "sh" : "bash"}`;
  return [{ text: windows ? tr().connection.installPowerShell : tr().connection.installTerminal, code }, { text: tr().connection.installFind }, { text: tr().connection.installLogin }];
}

/** 상태를 다시 읽은 AI마다 `onOne`을 호출한다. `retained`의 상태는 다시 읽지 않는다. */
export async function checkAll(backend: Backend, onOne?: (ai: Ai, status: AiStatus) => void, retained: Partial<Statuses> = {}): Promise<Statuses> {
  const list = await Promise.all(AIS.map(async (ai) => {
    if (retained[ai]) return retained[ai];
    const status = await checkAi(backend, ai);
    onOne?.(ai, status);
    return status;
  }));
  return Object.fromEntries(AIS.map((ai, i) => [ai, list[i]])) as Statuses;
}
