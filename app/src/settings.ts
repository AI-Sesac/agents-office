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

export const SETTINGS_TABS = { theme: "테마", size: "글자 크기", update: "업데이트", newroom: "새 방", allow: "권한", notify: "알림", control: "제어", privacy: "개인정보" } as const;

export const allowLabel = (key: string) => key.startsWith("site:") ? `사이트: ${key.slice(5)}` : key;

export const HOOK_AIS = { claude: "클로드", codex: "코덱스" } as const;
export type HookAi = keyof typeof HOOK_AIS;
export type HooksPending = { pending: number; names: string[] };

/** 이름 옆 괄호에 붙일 글. 코덱스에 승인 전 훅이 있을 때만 있다. */
export function hookDetail(ai: HookAi, pending?: HooksPending | null): string {
  if (ai !== "codex" || !pending?.pending) return "";
  const { names } = pending;
  const plugins = names.length > 2 ? `${names[0]} 외 ${names.length - 1}개` : names.join(", ");
  return `${plugins ? plugins + ", " : ""}승인 필요`;
}

export function hookLabel(ai: HookAi, pending?: HooksPending | null): string {
  const detail = hookDetail(ai, pending);
  return detail ? `${HOOK_AIS[ai]} (${detail})` : HOOK_AIS[ai];
}

export const MCP_AIS = { claude: "클로드", codex: "코덱스" } as const;

export function mcpProblem(server: Pick<McpServer, "on" | "state">): boolean {
  return server.on && (server.state === "needs_auth" || server.state === "failed");
}

type McpFix = { kind: "note"; text: string } | { kind: "open"; url: string } | { kind: "login" };

export function mcpFix(ai: McpAi, server: Pick<McpServer, "source" | "state">): McpFix | null {
  if (server.state === "failed") return { kind: "note", text: "서버를 실행하지 못했습니다. 쓰지 않으면 끕니다." };
  if (server.state !== "needs_auth") return null;
  if (ai === "codex") return { kind: "login" };
  if (server.source === "connector") return { kind: "open", url: "https://claude.ai/settings/connectors" };
  return { kind: "note", text: "터미널에서 claude를 열고 /mcp에서 로그인합니다." };
}

export function mcpAlert(view: { hooks: boolean | null; servers: Pick<McpServer, "on" | "state">[] | null; failed: boolean }): boolean {
  return view.hooks === true && (view.failed || !!view.servers?.some(mcpProblem));
}

export function alertLabel(hooks: boolean, mcp: boolean): string {
  return [hooks && "코덱스 훅 승인 필요", mcp && "MCP 서버 확인 필요"].filter(Boolean).join(", ");
}

export function mcpSourceLabel(server: Pick<McpServer, "name" | "source" | "plugin" | "state">): string {
  const state = server.state === "needs_auth" ? "로그인 필요" : server.state === "failed" ? "연결 실패" : "";
  const plugin = server.source === "plugin" && !server.name.startsWith("plugin:") ? server.plugin : null;
  return [plugin, state].filter(Boolean).join(", ");
}

export function claudeToolPrefix(name: string): string {
  return "mcp__" + name.replace(/[^A-Za-z0-9_-]/g, "_");
}
