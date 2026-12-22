import { tr } from "./i18n/lang";
/**
 * 가리키기. 말과 방에는 짧은 아이디가 있고, 글에 그 아이디를 적으면 어느 방에서든 그 말이나 그 방의 대화를 가리킬 수 있다.
 * 아이디는 고유 id의 앞 여덟 글자다. 글에는 `#말:1a2b3c4d`, `#방:9f8e7d6c` 모양으로 적는다.
 */
import type { Backend } from "./backend";
import { fileName } from "./attach";
import { ko } from "./i18n/ko";
import { speaker } from "./reply";
import type { Ai } from "./roles";
import type { Message, Room } from "./rooms";

export type Ref = { kind: "msg" | "room"; key: string; token: string };
const REF = /#(말|방|message|room):([0-9a-f]{8})(?![0-9a-f])/g;

export const msgRef = (id: string) => `#${tr().refs.message}:${id.slice(0, 8)}`;
export const roomRef = (id: string) => `#${tr().refs.room}:${id.slice(0, 8)}`;

/** 글을 보통 글과 가리키기로 나눈다. 화면에서 가리키기를 누를 수 있게 그릴 때 쓴다. */
export function splitRefs(text: string): (string | Ref)[] {
  const parts: (string | Ref)[] = [];
  let at = 0;
  for (const m of text.matchAll(REF)) {
    if (m.index > at) parts.push(text.slice(at, m.index));
    parts.push({ kind: m[1] === ko.refs.message || m[1] === "message" ? "msg" : "room", key: m[2], token: m[0] });
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push(text.slice(at));
  return parts;
}

/** 글에 적힌 가리키기. 같은 것은 한 번만. */
export function parseRefs(text: string): Ref[] {
  const seen = new Set<string>();
  return splitRefs(text).filter((part): part is Ref => {
    if (typeof part === "string") return false;
    const key = `${part.kind}:${part.key}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

const SAID_MAX = 2000;
const ROOM_MAX = 12000;
const cut = (s: string, max: number) => (s.length > max ? `${s.slice(0, max)}…` : s);
// 끊긴 답은 AI에게도 끊겼다고 알린다. 끝까지 한 말로 읽지 않게 한다.
const said = (m: Message) => cut(m.body.trim() || m.attachments.map(fileName).join(", "), SAID_MAX) + (m.cut ? " (여기서 답이 끊겼다)" : "");
const who = (m: Message) => (m.author === "ai" ? speaker(m, ko) : "사용자");

/** 대화를 글로 옮긴 것. 길 수 있어 최근 것부터 정해진 길이까지만 적는다. */
export function transcript(all: Message[]): string {
  // 앱의 알림은 대화가 아니다.
  const messages = all.filter((m) => m.author !== "app");
  const lines: string[] = [];
  let size = 0;
  for (const m of [...messages].reverse()) {
    const line = `${who(m)}: ${said(m)}`;
    if (size + line.length > ROOM_MAX && lines.length > 0) break;
    lines.unshift(line);
    size += line.length;
  }
  return lines.join("\n\n");
}

/**
 * AI에게 건넬 덧붙임. 사용자가 글에서 가리킨 말과 방의 대화를 찾아 적는다. 가리킨 것이 없거나 찾지 못하면 빈 글.
 * 방의 대화는 길 수 있어 최근 것부터 정해진 길이까지만 적는다.
 */
export async function refNotes(body: string, backend: Backend): Promise<string> {
  const refs = parseRefs(body);
  if (refs.length === 0) return "";
  const rooms = await backend.listRooms();
  const topic = (id: string) => rooms.find((r) => r.id === id)?.topic ?? "";
  const notes: string[] = [];
  for (const ref of refs) {
    if (ref.kind === "msg") {
      const m = await backend.findMessage(ref.key);
      if (m) notes.push(`${ref.token}: 방 "${topic(m.roomId)}"에서 ${who(m)}이(가) 한 말\n${said(m).split("\n").map((l) => `> ${l}`).join("\n")}`);
    } else {
      const room: Room | undefined = rooms.find((r) => r.id.startsWith(ref.key));
      if (!room) continue;
      notes.push(`${ref.token}: 방 "${room.topic}"의 대화 (그 방의 폴더: ${room.folder})\n${transcript(await backend.listMessages(room.id)) || "(아직 대화가 없다)"}`);
    }
  }
  return notes.length ? `[사용자가 글에서 가리킨 것]\n\n${notes.join("\n\n---\n\n")}` : "";
}

/** 글에서 가리킨 말과 대화를 만든 AI들. 다른 회사로 건네기 전의 확인에 쓴다. */
export async function refAis(body: string, backend: Backend): Promise<Ai[]> {
  const refs = parseRefs(body);
  if (refs.length === 0) return [];
  const rooms = await backend.listRooms();
  const said: Message[] = [];
  for (const ref of refs) {
    if (ref.kind === "msg") said.push(...[await backend.findMessage(ref.key)].filter((m) => m !== null));
    else {
      const room = rooms.find((r) => r.id.startsWith(ref.key));
      if (room) said.push(...await backend.listMessages(room.id));
    }
  }
  return [...new Set(said.flatMap((m) => m.author === "ai" && m.ai ? [m.ai] : []))];
}
