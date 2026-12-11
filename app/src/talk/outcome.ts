import type { AiEvent } from "../ai/events";
import type { Problem } from "./types";

type FailEvent = Extract<AiEvent, { kind: "fail" }>;
type Failure = { fail: FailEvent["reason"] | null; code: number | null };
type DoneEvent = Extract<AiEvent, { kind: "done" }>;
type McpProblem = Extract<Problem, "mcp" | "mcpTimeout">;

export function nextFail(prev: Failure, e: FailEvent): Failure {
  const { fail } = prev;
  if (fail !== "verify" && ((e.reason !== "other" && e.reason !== "hook") || !fail || (e.reason === "hook" && fail === "other"))) {
    return { fail: e.reason, code: e.code ?? null };
  }
  return prev;
}

export function turnOk(lost: boolean, result: DoneEvent | null, error: string | null, fail: Failure["fail"], replyText: () => string): boolean {
  const answeredDespiteHook = fail === "hook" && !!(replyText() || result?.text) && (!error || error.startsWith("exit:"));
  return !lost && result?.ok === true && ((!error && !fail) || answeredDespiteHook);
}

export function mcpProblemOf(error: string | null): McpProblem | null {
  return error === "codex_mcp_timeout" ? "mcpTimeout" : error?.startsWith("codex_mcp_") ? "mcp" : null;
}

export function problemOf({ fail, limit, mcpProblem }: { fail: Failure["fail"]; limit: boolean; mcpProblem: McpProblem | null }): Problem {
  return fail === "auth" || fail === "verify" ? fail : limit ? "limit" : fail === "server" || fail === "network" || fail === "model" || fail === "hook" ? fail : mcpProblem ?? "failed";
}
