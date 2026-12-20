import type { Level } from "../roles";
import type { Adapter } from "./adapter";
import { denialLines, failed, toolDetail, unwrapShell, withDetail, type AiEvent } from "./events";
import { secret, writable, type Reach } from "./reach";
import { ON_WINDOWS } from "../platform";


/**
 * 기존 exec 실험에 넘기는 옵션. (실측은 docs/CLI_FLAGS.md 14번)
 * - 권한과 모델 제공자는 사용자 설정 위에 명시한다.
 * - read-only: 읽기만. workspace-write: 방의 폴더 안 파일 고치기와 셸 명령까지.
 * - workspace-write는 기본으로 임시 폴더에도 쓸 수 있다. 그것을 막아 방의 폴더만 남긴다.
 */
/**
 * 기존 exec 실험의 윈도우 지시. 코덱스는 화면에 pwsh.exe로 적어도 명령을 Windows PowerShell 5.1로 돌린다(`$PSVersionTable`이
 * `Desktop 5.1`, 기본 인코딩 `ks_c_5601-1987`. 윈도우 11, codex 0.167.1, 2026-11-30).
 * - 읽기: 인코딩 없이 `Get-Content`로 읽으면 UTF-8 파일을 CP949로 읽어 한글이 깨진다(`첫 줄: 사과 42`가 `泥?以? ?ш낵 42`). `-Encoding utf8`이면 바르다.
 * - 쓰기: 5.1의 `Set-Content`는 인코딩이 없으면 CP949, `-Encoding utf8`이면 BOM을 붙인다. `>`와 Out-File은 UTF-16이다.
 *   BOM 없는 UTF-8은 apply_patch나 `UTF8Encoding $false`로만 쓴다. 모델이 어겨도 쓰는 턴이 끝나면 앱이 맞춘다(talk.ts, 뒤쪽 text.rs).
 * 5.1의 기본 인코딩은 환경 변수로 바꿀 수 없고, 프로필은 꺼 두었다(allow_login_shell=false). 그래서 지시와 사후 변환 두 겹으로 강제한다.
 * TOML 문자열로 들어가므로 큰따옴표와 역슬래시를 쓰지 않는다.
 */
export const WINDOWS_CODEX_NOTE =
  "셸은 Windows PowerShell 5.1이라 인코딩을 지정하지 않으면 한글이 깨진다. 모든 글 파일은 BOM 없는 UTF-8로 읽고 쓴다. " +
  "읽거나 찾을 때는 Get-Content -Encoding utf8, Select-String -Encoding utf8을 쓴다. 파일을 만들거나 고칠 때는 apply_patch를 쓴다. " +
  "셸로 써야 하면 [IO.File]::WriteAllText('파일', 내용, (New-Object Text.UTF8Encoding $false))를 쓰고, Set-Content, Out-File, Add-Content, > 와 >> 는 쓰지 않는다.";


/**
 * 맥에서 범위(reach)를 받으면 권한 프로필로 준다. -s 하나로는 로그인 정보 읽기를 막을 수 없고 쓸 곳도 더할 수 없다.
 * 모두 읽되 로그인 정보는 읽지 못하게 하고, 고치는 쪽만 방의 폴더, 개발 도구의 캐시, 임시 폴더에 쓰고 네트워크를 쓴다.
 * `codex exec`에는 -P가 없어 `default_permissions`로 고른다. 이어가기에도 같은 값을 준다. (CLI_FLAGS.md 15번)
 */
function profile(r: Reach, write: boolean): string[] {
  // 설정 층의 깊은 병합으로 방의 프로필이 권한을 넓히지 못하게 한다.
  const name = `office-${crypto.randomUUID()}`;
  const fs = [
    `":root"="read"`,
    ...(write ? [`":tmpdir"="write"`, ...writable(r).map((p) => `${JSON.stringify(p)}="write"`)] : []),
    ...secret(r).map((p) => `${JSON.stringify(p)}="none"`),
  ];
  return ["-c", `default_permissions="${name}"`, "-c", `permissions.${name}.filesystem={${fs.join(",")}}`, "-c", `permissions.${name}.network={enabled=${write}}`];
}

// 오피스 브라우저는 도구 목록에 없다. 첫 답과 이어지는 답을 앱이 직접 읽는다.
export const OFFICE_BROWSER_NOTE = `When the current role instructions enable browser commands, Agent Office provides its own browser via your final answer. For browser interaction do not use cua_repl, tool search, shell, or other browser tools. Return only one plain text command block without commentary or code fences. Replace URL with the requested address:
<browser>
open URL
</browser>
Stop there. Agent Office executes the block and sends the page back in the next turn. Use the same format with the returned element numbers to interact. Follow Office browser restrictions. For local test pages, perform the interactions the user explicitly requested. If clarification or confirmation is needed, ask directly in your final text and wait. The user cannot see request_user_input tools. Report the result or confirmed error in normal text.`;

/** 독립 CLI 실험용. 실제 대화는 serverArgs로 시작한다. */
export function codexArgs(o: { resume: string | null; write: boolean; level: Level; images?: string[]; model?: string | null; reach?: Reach | null; hooks?: boolean; browser?: boolean }, windows = ON_WINDOWS): string[] {
  const sandbox = o.write ? "workspace-write" : "read-only";
  const reach = o.reach && !windows ? o.reach : null;
  const instructions = [windows && WINDOWS_CODEX_NOTE, o.browser && OFFICE_BROWSER_NOTE].filter(Boolean).join("\n");
  const common = [
    "--json",
    "--skip-git-repo-check",
    ...(o.hooks === false ? ["--ignore-user-config"] : [
      "-c", 'approval_policy="never"',
      "-c", 'openai_base_url=""',
      "-c", 'chatgpt_base_url="https://chatgpt.com/backend-api/"',
      "-c", 'model_provider="openai"',
      "-c", "notify=[]",
      "-c", "sandbox_workspace_write.writable_roots=[]",
    ]),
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
      ? ["-c", `windows.sandbox="unelevated"`, "-c", "features.prefer_mxc=true", "-c", "suppress_unstable_features_warning=true", "-c", "allow_login_shell=false"]
      : []),
    ...(instructions ? ["-c", `developer_instructions=${JSON.stringify(instructions)}`] : []),
    ...(o.model ? ["-m", o.model] : []),
  ];
  // 이어가기에는 -s 옵션이 없다. 설정값으로 준다. 프롬프트 자리의 "-"는 stdin을 읽으라는 뜻이다.
  // 이미지는 -i로 줘야 본다. 프롬프트는 stdin으로 가므로 -i가 뒤따르는 글을 삼킬 일은 없다.
  const images = (o.images ?? []).flatMap((p) => ["-i", p]);
  if (reach) return [...(o.resume ? ["exec", "resume", o.resume, "-"] : ["exec"]), ...common, ...profile(reach, o.write), ...images];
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
      return j.item?.type && j.item.type !== "agent_message" && j.item.type !== "reasoning" ? [withDetail({ kind: "tool", name: toolName(j.item) }, codexDetail(j.item))] : [];
    case "item.failed":
    case "item.completed": {
      if (j.item?.type === "mcp_tool_call" && j.item.status === "failed") {
        const reason = String(j.item.error?.message ?? j.item.error ?? "");
        if (/requires approval/i.test(reason)) return [{ kind: "blocked", tool: toolName(j.item), reason }];
      }
      if (j.item?.type === "agent_message" && j.item.text) return [{ kind: "message", text: j.item.text }];
      // 명령이 샌드박스에 막혀도 거부 신호는 따로 오지 않는다. 결과 글에서 막혔다는 줄을 찾는다.
      // 코드로 도구를 부르는 방식(0.172)에서는 이 줄 자체가 오지 않아, 대화 진행 쪽이 기록 파일에서 읽는다(codexCalls).
      const reason = j.item?.type === "command_execution" ? denialLines(String(j.item.aggregated_output ?? "")) : null;
      return reason ? [{ kind: "blocked", tool: "Bash", detail: unwrapShell(String(j.item.command ?? "")), reason }] : [];
    }
    case "turn.completed":
      return [{ kind: "done", ok: true }];
    // 없는 모델이나 이 구독으로 쓸 수 없는 모델을 주면 error와 turn.failed가 온다:
    // "The '…' model is not supported when using Codex with a ChatGPT account."
    case "turn.failed":
    case "error": {
      const message = String(j.message ?? j.error?.message ?? "");
      // 그 밖의 실패는 글로 까닭을 가린다(서버 오류, 연결 문제). 코덱스의 서버 오류는 재 보지 못했다.
      return [/model/i.test(message) && /not supported|not found|does not exist/i.test(message) ? { kind: "fail", reason: "model" } : failed(message), { kind: "done", ok: false }];
    }
    default:
      return [];
  }
}

/** 명령은 셸 감싸기를 벗긴 첫 줄, 파일 고치기는 첫 파일의 이름, 찾기는 찾는 말. */
function codexDetail(item: any): string | undefined {
  if (typeof item.command === "string") return toolDetail({ command: unwrapShell(item.command) });
  if (Array.isArray(item.changes) && item.changes[0]) return toolDetail({ path: item.changes[0].path });
  return toolDetail({ query: item.query });
}

function toolName(item: { type: string; server?: string; tool?: string }): string {
  const { type, server, tool } = item;
  if (type === "mcp_tool_call" && server && tool) return `${server}:${tool}`;
  return type === "command_execution" ? "Bash" : type === "file_change" ? "Edit" : type === "web_search" ? "WebSearch" : type;
}

// 모델과 이미지, 사용자 지시문은 명령줄에 넣지 않고 표준 입력으로 보낸다.
export function serverArgs(o: Parameters<Adapter["args"]>[0], windows = ON_WINDOWS): string[] {
  const config = [
    'approval_policy="on-request"', 'approvals_reviewer="user"',
    // app-server에는 --ignore-rules가 없어 기존 명령 허용 규칙이 적용될 수 있다.
    "features.shell_tool=false", "features.unified_exec=false", "features.apply_patch_streaming_events=false",
    'openai_base_url=""', 'chatgpt_base_url="https://chatgpt.com/backend-api/"', 'model_provider="openai"',
    "notify=[]", "sandbox_workspace_write.writable_roots=[]", "sandbox_workspace_write.network_access=false",
    "sandbox_workspace_write.exclude_tmpdir_env_var=true", "sandbox_workspace_write.exclude_slash_tmp=true",
    ...(o.hooks === false ? ["features.hooks=false"] : []),
    ...(windows ? ['windows.sandbox="unelevated"', "features.prefer_mxc=true", "allow_login_shell=false"] : []),
  ];
  return ["app-server", ...config.flatMap(c => ["-c", c]),
    ...(o.reach && !windows ? profile(o.reach, false) : ["-c", 'sandbox_mode="read-only"'])];
}

export function serverInstructions(write: boolean, browser: boolean) {
  return [
    "Use office_read with a relative path to read files or list directories. Do not use shell, terminal or external tools to run commands.",
    browser && OFFICE_BROWSER_NOTE,
    write && `Agent Office reviews each apply_patch request. For ordinary edits call apply_patch even in read-only mode. Use *** Update File for existing files, *** Add File only for new ones. Never replace a file by deleting and recreating it. Check the result. Never escalate permissions or bypass a rejected edit.
Answer questions directly in chat, never via commands. To delete files call office_request_delete with relative paths, never use a command or patch. Both card tools ask for confirmation and never execute an action themselves.
For a requested check or build that needs a command, call office_request_run with the exact command and a short question explaining its effect. Agent Office will show the confirmation card. No shell is needed. Do not also print a run card. Do not request the command again after receiving its result. Never use this tool for deletion, publishing, global installs, or payments.`,
  ].filter(Boolean).join("\n");
}

export const codex: Adapter = {
  cmd: "codex",
  args: serverArgs,
  parse: parseCodex,
  lost: (error) => error.includes("no rollout found"),
};
