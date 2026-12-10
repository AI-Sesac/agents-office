import { claudeToolPrefix } from "../settings";
import type { Level } from "../roles";
import type { Adapter } from "./adapter";
import { denialLines, failed, toolDetail, withDetail, type AiEvent } from "./events";
import { secret, writable, type Reach } from "./reach";

/**
 * 구독 로그인만 쓰게 한다: 사용자 설정이나 방 폴더의 설정에 API 키, 키를 만드는 명령, 다른 서버 주소가 있으면
 * `auth status`는 로그인됨인데 대화는 그쪽으로 가서 실패한다(다른 맥에서 실제로 있었다, 2026-11-30). 빈 값으로 덮어 끈다.
 */
const BASE_SETTINGS = {
  apiKeyHelper: "",
  env: { CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: "1", ANTHROPIC_API_KEY: "", ANTHROPIC_AUTH_TOKEN: "", ANTHROPIC_BASE_URL: "", CLAUDE_CODE_USE_BEDROCK: "", CLAUDE_CODE_USE_VERTEX: "", CLAUDE_CODE_USE_FOUNDRY: "" },
};

/**
 * 고치는 쪽에 범위(reach)를 받으면 클로드의 샌드박스 안에서 셸을 연다. 샌드박스 밖으로 도는 명령은 허용하지 않는다.
 * 없으면 셸은 물어볼 곳이 없어 모두 거부된다(파일 도구만 쓴다). (CLI_FLAGS.md 15번)
 */
export function claudeSettings(reach: Reach | null | undefined, write: boolean, hooks = true, deniedMcp?: string[]): string {
  const base = {
    ...BASE_SETTINGS,
    ...(deniedMcp ? { deniedMcpServers: deniedMcp.map((serverName) => ({ serverName })) } : {}),
    ...(!hooks ? { disableAllHooks: true } : {}),
    ...(!write ? { permissions: { deny: ["Write", "Edit", "NotebookEdit", "Bash"] } } : {}),
  };
  if (!reach || !write) return JSON.stringify(base);
  return JSON.stringify({
    ...base,
    sandbox: {
      enabled: true,
      autoAllowBashIfSandboxed: true,
      allowUnsandboxedCommands: false,
      network: { allowedDomains: ["*"], allowAllUnixSockets: true, allowLocalBinding: true },
      filesystem: { allowWrite: writable(reach), denyRead: secret(reach) },
    },
  });
}

/** claude에 넘기는 옵션. 권한과 추론 수준를 항상 명시한다. (docs/기술명세.md 4장, 실측은 docs/CLI_FLAGS.md) */
export function claudeArgs(o: { resume: string | null; write: boolean; level: Level; model?: string | null; reach?: Reach | null; hooks?: boolean; folder?: string; mcp?: { allow: string[]; deny: string[] } }): string[] {
  const mcp = o.hooks !== false && o.mcp?.allow.length ? o.mcp : undefined;
  const allowed = [...(o.write ? [] : ["WebFetch", "WebSearch"]), ...(mcp?.allow.map(claudeToolPrefix) ?? [])];
  return [
    "-p",
    "--output-format", "stream-json",
    "--verbose",
    "--include-partial-messages",
    "--setting-sources", "user",
    ...(o.folder ? ["--add-dir", o.folder] : []),
    ...(!mcp ? ["--strict-mcp-config"] : []),
    "--settings", claudeSettings(o.reach, o.write, o.hooks, mcp?.deny),
    // 물어볼 사람이 없다. 승인이 필요한 일은 멈추지 않고 바로 거부된다.
    "--permission-prompts", "none",
    // manual: 읽기만. acceptEdits: 방의 폴더 안 파일 고치기까지.
    "--permission-mode", o.write ? "acceptEdits" : "manual",
    ...(allowed.length ? ["--allowedTools", allowed.join(",")] : []),
    // 별칭(sonnet, opus 등)을 주면 CLI가 최신 모델 이름으로 푼다.
    ...(o.model ? ["--model", o.model] : []),
    "--effort", o.level,
    ...(o.resume ? ["--resume", o.resume] : []),
  ];
}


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
      if (j.subtype === "hook_started") return [{ kind: "hook" }];
      if (j.subtype === "hook_response") return [
        { kind: "hook", ended: true },
        ...(j.outcome === "error" || j.outcome === "cancelled" || (typeof j.exit_code === "number" && j.exit_code !== 0)
          ? [{ kind: "fail", reason: "hook" } as const] : []),
      ];
      if (j.subtype === "init" && typeof j.session_id === "string") return [{ kind: "session", id: j.session_id }];
      // 서버 오류나 연결 문제면 CLI가 스스로 다시 시도한다(기본 열 번, 사이를 늘려 가며). 그동안 이 줄이 온다. error_status가 없으면 서버에 닿지 못한 것이다.
      if (j.subtype === "api_retry") return [{ kind: "retry", attempt: Number(j.attempt) || 1, max: Number(j.max_retries) || 0, network: j.error_status == null, ...(typeof j.error_status === "number" ? { code: j.error_status } : {}) }];
      if (j.subtype === "permission_denied") {
        // message 끝의 "What required approval: …"가 무엇이 막혔는지(경로, 명령)를 담는다. 없으면 까닭을 쓴다.
        const what = /What required approval:\s*([^\n]+)/.exec(String(j.message ?? ""))?.[1];
        const reason = String(what ?? j.decision_reason ?? j.message ?? "permission denied").split("\n")[0].slice(0, 300);
        return [{ kind: "tool", name: String(j.tool_name), denied: true }, { kind: "blocked", tool: String(j.tool_name), reason, ...(j.tool_use_id ? { ref: String(j.tool_use_id) } : {}) }];
      }
      return [];
    case "stream_event": {
      const d = j.event?.delta;
      if (j.event?.type === "message_start") return [{ kind: "alive" }];
      return j.event?.type === "content_block_delta" && d?.type === "text_delta" && d.text ? [{ kind: "text", delta: d.text }] : [];
    }
    case "assistant": {
      // 로그인이 안 됐을 때는 안내문이 말처럼 온다. 말로 치지 않는다.
      // 서버 오류와 연결 문제는 둘 다 "server_error"로 온다. 글로 가린다: "API Error: 529 Overloaded…"와 "API Error: Connection refused … (ECONNREFUSED)".
      if (j.error === "server_error") {
        const text = (j.message?.content ?? []).map((c: any) => c?.text ?? "").join(" ");
        const f = failed(text);
        return [f.reason === "other" ? { kind: "fail", reason: "server" } : f];
      }
      if (j.error) return [{ kind: "fail", reason: j.error === "authentication_failed" ? "auth" : j.error === "model_not_found" ? "model" : "other" }];
      const out: AiEvent[] = [];
      // 요청 한 번의 입력 전체(캐시 포함)가 지금 대화의 크기다. 끝 줄의 modelUsage는 대화 전체를 더한 값이라 쓰지 않는다. (CLI_FLAGS.md 17번)
      const u = j.message?.usage;
      if (u) out.push({ kind: "usage", used: (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) });
      for (const c of j.message?.content ?? []) {
        if (c.type === "text" && c.text) out.push({ kind: "message", text: c.text });
        if (c.type === "tool_use") out.push(withDetail({ kind: "tool", name: String(c.name), ...(c.id ? { ref: String(c.id) } : {}) }, toolDetail(c.input)));
      }
      return out;
    }
    case "user": {
      // 도구의 결과. 샌드박스 안의 명령이 막히면 거부 신호 없이 결과 글로만 온다(Operation not permitted 등).
      const out: AiEvent[] = [];
      for (const c of j.message?.content ?? []) {
        if (c.type !== "tool_result") continue;
        const text = typeof c.content === "string" ? c.content : Array.isArray(c.content) ? c.content.map((x: any) => x?.text ?? "").join("\n") : "";
        const reason = denialLines(text);
        if (reason) out.push({ kind: "blocked", reason, ...(c.tool_use_id ? { ref: String(c.tool_use_id) } : {}) });
      }
      return out;
    }
    case "rate_limit_event":
      // 걸렸을 때의 모양은 아직 보지 못했다. 허용이 아니면 한도로 본다.
      return String(j.rate_limit_info?.status ?? "allowed").startsWith("allowed") ? [] : [{ kind: "limit" }];
    case "result": {
      // 대화창 크기는 끝 줄에만 온다. 쓴 모델이 여럿이면 가장 큰 것.
      const windows = Object.values(j.modelUsage ?? {}).map((m: any) => Number(m?.contextWindow)).filter((n) => n > 0);
      const done: AiEvent = { kind: "done", ok: j.is_error !== true, text: typeof j.result === "string" ? j.result : undefined };
      return windows.length ? [{ kind: "usage", window: Math.max(...windows) }, done] : [done];
    }
    default:
      return [];
  }
}

/** `claude auth status`의 출력(JSON)에서 로그인 여부를 읽는다. */
export function claudeLoggedIn(output: string): boolean {
  const lines = output.split("\n");
  for (let start = 0; start < lines.length; start++) {
    if (!lines[start].trimStart().startsWith("{")) continue;
    for (let end = start; end < lines.length; end++) {
      if (!lines[end].trimEnd().endsWith("}")) continue;
      try {
        const status = JSON.parse(lines.slice(start, end + 1).join("\n"));
        if (typeof status.loggedIn === "boolean") return status.loggedIn;
        start = end;
        break;
      } catch {
        // 닫는 괄호가 중첩된 객체 안에 있을 수 있다.
      }
    }
  }
  return false;
}

export const claude: Adapter = {
  cmd: "claude",
  args: claudeArgs,
  parse: parseClaude,
  lost: (error) => error.includes("No conversation found"),
};
