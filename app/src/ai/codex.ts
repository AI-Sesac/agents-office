import type { Level } from "../roles";
import type { Adapter } from "./adapter";
import type { AiEvent } from "./events";


/**
 * codex에 넘기는 옵션. (실측은 docs/CLI_FLAGS.md 14번)
 * - 사용자의 설정과 규칙을 끈다. 기기마다 기본 권한과 추론 단계가 다르다.
 * - read-only: 읽기만. workspace-write: 방의 폴더 안 파일 고치기와 셸 명령까지.
 * - workspace-write는 기본으로 임시 폴더에도 쓸 수 있다. 그것을 막아 방의 폴더만 남긴다.
 */
/**
 * 윈도우의 코덱스에게만 주는 지시. 코덱스의 셸(PowerShell)에서 인코딩 없이 `Get-Content`로 읽으면 BOM 없는 UTF-8 파일을
 * 시스템 코드 페이지(한국어 윈도우는 CP949)로 읽어 한글이 깨진다(`첫 줄: 사과 42`가 `泥?以? ?ш낵 42`). 셸 출력이 깨지는 것이 아니다:
 * 같은 격리 안에서 `-Encoding utf8`로 읽으면 바르게 온다. 이 지시를 주면 가벼운 모델도 스스로 붙여 읽었다(윈도우 11, codex 0.167.1, 2026-11-30).
 * TOML 문자열로 들어가므로 큰따옴표와 역슬래시를 쓰지 않는다.
 */
export const WINDOWS_CODEX_NOTE = "PowerShell에서 파일을 읽거나 찾거나 쓸 때는 항상 인코딩을 utf8로 지정한다(Get-Content -Encoding utf8, Select-String -Encoding utf8, Set-Content -Encoding utf8). 지정하지 않으면 한글이 깨져 보인다.";

/** 앱 창이 윈도우에서 도는지. */
const ON_WINDOWS = typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);

export function codexArgs(o: { resume: string | null; write: boolean; level: Level; images?: string[]; model?: string | null }, windows = ON_WINDOWS): string[] {
  const sandbox = o.write ? "workspace-write" : "read-only";
  const common = [
    "--json",
    "--skip-git-repo-check",
    "--ignore-user-config",
    "--ignore-rules",
    "-c", "sandbox_workspace_write.exclude_tmpdir_env_var=true",
    "-c", "sandbox_workspace_write.exclude_slash_tmp=true",
    "-c", "sandbox_workspace_write.network_access=false",
    "-c", `model_reasoning_effort="${o.level}"`,
    // 윈도우의 격리 실행은 방식을 골라야 한다. 기본(elevated)은 관리자 승인으로 한 번 설정해야 하고, 사용자 설정은 끄고 띄우므로
    // 그 설정을 읽지 못해 읽기 명령까지 모두 막혔다(다른 PC의 윈도우판에서 실제로 있었다, 2026-11-30).
    // unelevated는 관리자 승인 없이 현재 사용자의 제한된 권한으로 돌린다. 권한 범위(read-only, workspace-write)는 그대로다.
    // 다만 unelevated는 스토어에서 깐 pwsh(WindowsApps의 실행 별칭)를 띄우지 못한다(CreateProcessAsUserW failed: 5). 코덱스는 PATH의 pwsh를
    // 셸로 먼저 고르므로 그런 PC에서는 명령이 모두 막힌다. prefer_mxc는 그 기기가 MXC(관리자 승인 없는 윈도우의 격리)를 지원하면 MXC를,
    // 아니면 windows.sandbox 값을 쓴다. MXC에서는 스토어 pwsh도 돈다(윈도우 11 빌드 26300, codex 0.167.1에서 확인, 2026-11-30).
    // prefer_mxc는 아직 개발 중 기능이라 켜면 매번 경고 항목이 온다. 그 경고만 끈다.
    // allow_login_shell=false: 셸을 사용자의 PowerShell 프로필 없이 띄운다. 프로필의 명령(예: fnm env)이 격리 안에서 쓰기 거부로 오류를 내면
    // AI가 읽기까지 실패한 것으로 보고 멈췄다(2026-11-30). 맥은 로그인 셸이 PATH를 채우므로 그대로 둔다. 윈도우는 앱도 사용자의 PATH를 받는다.
    ...(windows
      ? ["-c", `windows.sandbox="unelevated"`, "-c", "features.prefer_mxc=true", "-c", "suppress_unstable_features_warning=true", "-c", "allow_login_shell=false", "-c", `developer_instructions="${WINDOWS_CODEX_NOTE}"`]
      : []),
    ...(o.model ? ["-m", o.model] : []),
  ];
  // 이어가기에는 -s 옵션이 없다. 설정값으로 준다. 프롬프트 자리의 "-"는 stdin을 읽으라는 뜻이다.
  // 이미지는 -i로 줘야 본다. 프롬프트는 stdin으로 가므로 -i가 뒤따르는 글을 삼킬 일은 없다.
  const images = (o.images ?? []).flatMap((p) => ["-i", p]);
  return o.resume ? ["exec", "resume", o.resume, "-", ...common, "-c", `sandbox_mode="${sandbox}"`, ...images] : ["exec", ...common, "-s", sandbox, ...images];
}

/** codex는 글자 단위로 흘려 주지 않는다. 말 한 덩어리가 완성되면 한 줄로 온다. */
export function parseCodex(line: string): AiEvent[] {
  let j: any;
  try {
    j = JSON.parse(line);
  } catch {
    return [];
  }
  switch (j?.type) {
    case "thread.started":
      return typeof j.thread_id === "string" ? [{ kind: "session", id: j.thread_id }] : [];
    case "item.started":
      return j.item?.type && j.item.type !== "agent_message" && j.item.type !== "reasoning" ? [{ kind: "tool", name: toolName(j.item.type) }] : [];
    case "item.completed":
      return j.item?.type === "agent_message" && j.item.text ? [{ kind: "message", text: j.item.text }] : [];
    case "turn.completed":
      return [{ kind: "done", ok: true }];
    // 없는 모델이나 이 구독으로 쓸 수 없는 모델을 주면 error와 turn.failed가 온다:
    // "The '…' model is not supported when using Codex with a ChatGPT account."
    case "turn.failed":
    case "error": {
      const message = String(j.message ?? j.error?.message ?? "");
      return [{ kind: "fail", reason: /model/i.test(message) && /not supported|not found|does not exist/i.test(message) ? "model" : "other" }, { kind: "done", ok: false }];
    }
    default:
      return [];
  }
}

const toolName = (type: string) => (type === "command_execution" ? "Bash" : type === "file_change" ? "Edit" : type === "web_search" ? "WebSearch" : type);

export const codex: Adapter = {
  cmd: "codex",
  args: codexArgs,
  parse: parseCodex,
  lost: (error) => error.includes("no rollout found"),
};
