import type { Level } from "../roles";
import type { Adapter } from "./adapter";
import { denialLines, failed, toolDetail, withDetail, type AiEvent } from "./events";
import type { Reach } from "./reach";

// 모든 역할의 .cache 읽기 규칙은 링크 여부를 확인한 뒤 실행 직전에 더한다(agy.rs).
/** 읽기만 하게 하는 거부 규칙. `--mode plan`은 답 대신 계획 문서를 써 버려서 쓰지 않는다. */
const READ_ONLY = JSON.stringify({ permissions: { deny: ["write_file(*)", "command(*)"] } });
/**
 * 고치는 쪽에 범위(reach)를 받으면 agy의 샌드박스(`--sandbox`) 안에서 셸을 연다. 머리 없이 돌면 셸은 물어볼 곳이 없어 거부되므로
 * 허용 규칙을 준다. 이 샌드박스는 네트워크와 로컬 소켓을 막고, 여는 설정이 없다(1.5.21). 그런 명령은 실행 카드로 구한다. (CLI_FLAGS.md 15번)
 */
const SANDBOXED_SHELL = JSON.stringify({ permissions: { allow: ["command(*)"] } });

/**
 * agy(Antigravity CLI)에 넘기는 옵션. 프롬프트는 stdin으로 준다(-p를 쓰면 stdin을 읽지 않는다). (실측은 docs/CLI_FLAGS.md)
 * accept-edits: 방의 폴더 안 파일 고치기. 폴더 밖 쓰기는 거부된다.
 */
export function agyArgs(o: { resume: string | null; write: boolean; level: Level; model?: string | null; reach?: Reach | null }): string[] {
  return [
    "--output-format", "stream-json",
    "--mode", "accept-edits",
    ...(!o.write ? ["--settings", READ_ONLY] : o.reach ? ["--sandbox", "--settings", SANDBOXED_SHELL] : []),
    // 제미나이의 모델 이름에는 추론 수준이 붙어 있다(gemini-…-high). 이름과 --effort가 어긋나면 거절하므로 이름에 붙은 것을 따른다.
    ...(o.model ? ["--model", o.model] : []),
    "--effort", /-(low|medium|high|xhigh|max)$/.exec(o.model ?? "")?.[1] ?? o.level,
    ...(o.resume ? ["--conversation", o.resume] : []),
  ];
}

/** agy는 파일 이름을 `[이름](file:///경로)`로 바꿔 쓴다. 화면에는 경로를 보이지 않는다. */
export const stripFileLinks = (s: string) => s.replace(/\[([^\]]+)\]\(file:\/\/[^)]*\)/g, "$1");

export const geminiNeedsVerification = (text: string) => /eligibility check failed|not eligible for antigravity/i.test(text);

export function parseAgy(line: string): AiEvent[] {
  let j: any;
  try {
    j = JSON.parse(line);
  } catch {
    return geminiNeedsVerification(line) ? [{ kind: "fail", reason: "verify" }] : [];
  }
  if (j?.event === "init") return typeof j.conversation_id === "string" ? [{ kind: "session", id: j.conversation_id }] : [];
  if (j?.event === "step_update") {
    const s = j.step_update ?? {};
    // 걸음마다 그 요청의 입력이 온다. 끝 줄의 result.usage는 대화 전체를 더한 값이라 쓰지 않는다. 대화창 크기는 알려 주지 않는다. (CLI_FLAGS.md 17번)
    const u = s.usage;
    const usage: AiEvent[] = u ? [{ kind: "usage", used: (u.input_tokens ?? 0) + (u.cache_read_tokens ?? 0) }] : [];
    if (s.step_type === "agent_response" && s.text_delta) return [...usage, { kind: "text", delta: s.text_delta }];
    if (usage.length) return usage;
    if (s.step_type === "tool" && s.state === "ACTIVE") return [withDetail({ kind: "tool", name: toolName(String(s.tool_name)) }, toolDetail(s.tool_info?.parameters))];
    if (s.step_type === "tool" && s.state === "ERROR") {
      const message = String(s.tool_info?.error?.message ?? "");
      const name = toolName(String(s.tool_name));
      const reason = /permission/i.test(message) ? message.split("\n")[0].slice(0, 300) : denialLines(message);
      if (reason) return [{ kind: "tool", name, denied: true }, { kind: "blocked", tool: name, reason, ...withTarget(toolDetail(s.tool_info?.parameters)) }];
    }
    return [];
  }
  if (j?.event === "result") {
    const r = j.result ?? {};
    const text = stripFileLinks(String(r.response ?? "")).trim();
    // 종료 코드와 status만으로는 성공을 알 수 없다. 권한이 거부되면 SUCCESS인데 답이 비어 온다.
    const error = String(r.error ?? "");
    if (geminiNeedsVerification(error)) return [{ kind: "fail", reason: "verify" }, { kind: "done", ok: false }];
    if (/invalid model selection/i.test(error)) return [{ kind: "fail", reason: "model" }, { kind: "done", ok: false }];
    if (!text && !error && Array.isArray(r.denied_actions) && r.denied_actions.length) {
      const read = r.denied_actions.some((item: { action?: string }) => item?.action === "read_file");
      return [{ kind: "fail", reason: read ? "readDenied" : "denied" }, { kind: "done", ok: false }];
    }
    if (r.status !== "SUCCESS" || !text) return [r.error ? failed(error) : { kind: "fail", reason: "other" }, { kind: "done", ok: false }];
    return [{ kind: "message", text }, { kind: "done", ok: true, text }];
  }
  return [];
}

const withTarget = (detail: string | undefined) => (detail ? { detail } : {});

const toolName = (name: string) => (name === "run_command" ? "Bash" : name === "write_file" || name === "replace_file_content" ? "Edit" : name === "read_file" || name === "list_dir" ? "Read" : name);

export const agy: Adapter = {
  cmd: "agy",
  args: agyArgs,
  parse: parseAgy,
  // 없는 대화 id를 줘도 오류 없이 새 대화로 답한다. 대화 진행 쪽에서 받은 id가 다른지로 가린다.
  lost: () => false,
};
