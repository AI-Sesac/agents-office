import { tr } from "./i18n/lang";
import { ko, type Dict } from "./i18n/ko";
import { MODES, type Mode } from "./recommend";
import type { McpAi, McpServer } from "./backend";

export function settingsKey(e: Pick<KeyboardEvent, "code" | "key" | "metaKey" | "ctrlKey" | "altKey" | "shiftKey">, windows: boolean): boolean {
  if (e.altKey || e.shiftKey || (windows ? !e.ctrlKey || e.metaKey : !e.metaKey || e.ctrlKey)) return false;
  return e.code === "Comma" || e.key === ",";
}

export function parseRoomMode(saved: string | null | undefined): "team" | "solo" {
  return saved === "solo" ? "solo" : "team";
}

export function groupAllows(rows: readonly { roomId: string; topic: string; program: string }[]) {
  const groups = new Map<string, { roomId: string; topic: string; programs: string[] }>();
  for (const { roomId, topic, program } of rows) {
    const group = groups.get(roomId);
    if (group) group.programs.push(program);
    else groups.set(roomId, { roomId, topic, programs: [program] });
  }
  return [...groups.values()];
}

export const ROOM_MODE_KEY = "office.newroom.mode";
export const ROOM_PICK_KEY = "office.newroom.pick";

/** 새 방의 추천 방식. 고르지 않았거나 모르는 값이면 자동 추천이다. */
export const parseRoomPick = (saved: string | null | undefined): Mode => MODES.find((m) => m === saved) ?? "auto";

export const SETTINGS_TABS = ko.settings.tabs;

export const allowLabel = (key: string) => key.startsWith("site:") ? tr().settings.site(key.slice(5)) : key;

export const HOOK_AIS = ko.settings.ai;
export type HookAi = keyof typeof HOOK_AIS;
export type HooksPending = { pending: number; names: string[] };

/** 이름 옆 괄호에 붙일 글. 코덱스에 승인 전 훅이 있을 때만 있다. */
export function hookDetail(ai: HookAi, pending?: HooksPending | null): string {
  if (ai !== "codex" || !pending?.pending) return "";
  const { names } = pending;
  const plugins = names.length > 2 ? tr().settings.morePlugins(names[0], names.length - 1) : names.join(", ");
  return tr().settings.hookApproval(plugins);
}

export function hookLabel(ai: HookAi, pending?: HooksPending | null): string {
  const detail = hookDetail(ai, pending);
  const name = tr().settings.ai[ai];
  return detail ? `${name} (${detail})` : name;
}

export const MCP_AIS = ko.settings.ai;

export function mcpProblem(server: Pick<McpServer, "on" | "state">): boolean {
  return server.on && (server.state === "needs_auth" || server.state === "failed");
}

type McpFix = { kind: "note"; text: string } | { kind: "open"; url: string } | { kind: "login" };

export function mcpFix(ai: McpAi, server: Pick<McpServer, "source" | "state">): McpFix | null {
  if (server.state === "failed") return { kind: "note", text: tr().settings.mcpFailed };
  if (server.state !== "needs_auth") return null;
  if (ai === "codex") return { kind: "login" };
  if (server.source === "connector") return { kind: "open", url: "https://claude.ai/settings/connectors" };
  return { kind: "note", text: tr().settings.mcpClaudeLogin };
}

export function mcpAlert(view: { hooks: boolean | null; servers: Pick<McpServer, "on" | "state">[] | null; failed: boolean }): boolean {
  return view.hooks === true && (view.failed || !!view.servers?.some(mcpProblem));
}

export function alertLabel(hooks: boolean, mcp: boolean, t: Dict["settings"] = tr().settings): string {
  return [hooks && t.hooksAlert, mcp && t.mcpAlert].filter(Boolean).join(", ");
}

export function mcpSourceLabel(server: Pick<McpServer, "name" | "source" | "plugin" | "state">): string {
  const state = server.state === "needs_auth" ? tr().settings.mcpNeedsAuth : server.state === "failed" ? tr().settings.mcpConnectFailed : "";
  const plugin = server.source === "plugin" && !server.name.startsWith("plugin:") ? server.plugin : null;
  return [plugin, state].filter(Boolean).join(", ");
}

export function claudeToolPrefix(name: string): string {
  return "mcp__" + name.replace(/[^A-Za-z0-9_-]/g, "_");
}
