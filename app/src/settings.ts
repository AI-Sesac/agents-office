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
