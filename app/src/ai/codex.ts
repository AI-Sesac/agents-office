import type { Level } from "../roles";
import type { Adapter } from "./adapter";
import type { AiEvent } from "./events";


/**
 * codex에 넘기는 옵션. (실측은 docs/CLI_FLAGS.md 14번)
 * - 사용자의 설정과 규칙을 끈다. 기기마다 기본 권한과 추론 단계가 다르다.
 * - read-only: 읽기만. workspace-write: 방의 폴더 안 파일 고치기와 셸 명령까지.
 * - workspace-write는 기본으로 임시 폴더에도 쓸 수 있다. 그것을 막아 방의 폴더만 남긴다.
 */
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
    ...(windows ? ["-c", `windows.sandbox="unelevated"`] : []),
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
