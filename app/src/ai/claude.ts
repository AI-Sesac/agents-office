import type { Level } from "../roles";
import type { Adapter } from "./adapter";
import type { AiEvent } from "./events";

/** claude에 넘기는 옵션. 권한과 생각 깊이를 항상 명시한다. (docs/기술명세.md 4장, 실측은 docs/CLI_FLAGS.md) */
export function claudeArgs(o: { resume: string | null; write: boolean; level: Level; noModel?: boolean }): string[] {
  return [
    "-p",
    "--output-format", "stream-json",
    "--verbose",
    "--include-partial-messages",
    // 사용자가 깔아 둔 훅, 플러그인, 지침을 끈다. 앱이 정한 대로만 움직이게 한다.
    "--safe-mode",
    // 물어볼 사람이 없다. 승인이 필요한 일은 멈추지 않고 바로 거부된다.
    "--permission-prompts", "none",
    // manual: 읽기만. acceptEdits: 방의 폴더 안 파일 고치기까지.
    "--permission-mode", o.write ? "acceptEdits" : "manual",
    ...(o.noModel ? [] : ["--model", MODEL[o.level]]),
    "--effort", EFFORT[o.level],
    ...(o.resume ? ["--resume", o.resume] : []),
  ];
}

// 모델은 앱이 정한다. CLI의 기본값에 맡기면 CLI가 올라가면서 훨씬 비싼 모델로 바뀔 수 있다.
// 가장 비싼 모델(fable)은 쓰지 않는다. 사용자가 직접 고르지 않는 한 추천하지 않는다(docs/기획서.md 6.3.1).
// 별칭을 쓴다. 정확한 모델 이름은 CLI가 최신 것으로 풀어 준다.
const MODEL: Record<Level, string> = { fast: "sonnet", normal: "opus", deep: "opus" };
const EFFORT: Record<Level, string> = { fast: "low", normal: "medium", deep: "high" };

/** stdout 한 줄을 사건으로 바꾼다. 모르는 줄은 버린다. */
export function parseClaude(line: string): AiEvent[] {
  let j: any;
  try {
    j = JSON.parse(line);
  } catch {
    return [];
  }
  // 하위 에이전트가 한 말은 이 대화의 말이 아니다.
  if (j?.parent_tool_use_id) return [];
  switch (j?.type) {
    case "system":
      if (j.subtype === "init" && typeof j.session_id === "string") return [{ kind: "session", id: j.session_id }];
      if (j.subtype === "permission_denied") return [{ kind: "tool", name: String(j.tool_name), denied: true }];
      return [];
    case "stream_event": {
      const d = j.event?.delta;
      return j.event?.type === "content_block_delta" && d?.type === "text_delta" && d.text ? [{ kind: "text", delta: d.text }] : [];
    }
    case "assistant": {
      // 로그인이 안 됐을 때는 안내문이 말처럼 온다. 말로 치지 않는다.
      if (j.error) return [{ kind: "fail", reason: j.error === "authentication_failed" ? "auth" : j.error === "model_not_found" ? "model" : "other" }];
      const out: AiEvent[] = [];
      for (const c of j.message?.content ?? []) {
        if (c.type === "text" && c.text) out.push({ kind: "message", text: c.text });
        if (c.type === "tool_use") out.push({ kind: "tool", name: String(c.name) });
      }
      return out;
    }
    case "rate_limit_event":
      // 걸렸을 때의 모양은 아직 보지 못했다. 허용이 아니면 한도로 본다.
      return String(j.rate_limit_info?.status ?? "allowed").startsWith("allowed") ? [] : [{ kind: "limit" }];
    case "result":
      return [{ kind: "done", ok: j.is_error !== true, text: typeof j.result === "string" ? j.result : undefined }];
    default:
      return [];
  }
}

/** `claude auth status`의 출력(JSON)에서 로그인 여부를 읽는다. */
export function claudeLoggedIn(output: string): boolean {
  try {
    return JSON.parse(output).loggedIn === true;
  } catch {
    return false;
  }
}

export const claude: Adapter = {
  cmd: "claude",
  args: claudeArgs,
  parse: parseClaude,
  lost: (error) => error.includes("No conversation found"),
};
