import type { Message, Room } from "./rooms";

/** 뒤쪽 창구. 화면과 로직은 이것만 쓴다. 시험과 브라우저에서는 가짜로 바꿔 끼운다. */
export type Backend = {
  listRooms(): Promise<Room[]>;
  createRoom(room: Room): Promise<void>;
  setTopic(id: string, topic: string): Promise<void>;
  listMessages(roomId: string): Promise<Message[]>;
  /** 방의 끝에 붙이고 순번을 돌려준다. */
  addMessage(message: Omit<Message, "seq">): Promise<number>;
  /** 방의 폴더를 만드는 자리. */
  baseFolder(): Promise<string>;
  which(cmd: string): Promise<string | null>;
  /** 폴더 고르는 창. 취소하면 null. */
  pickFolder(): Promise<string | null>;
};

export async function tauriBackend(): Promise<Backend> {
  const { invoke } = await import("@tauri-apps/api/core");
  const { open } = await import("@tauri-apps/plugin-dialog");
  return {
    listRooms: () => invoke("room_list"),
    createRoom: (room) => invoke("room_create", { room }),
    setTopic: (id, topic) => invoke("room_set_topic", { id, topic }),
    listMessages: (roomId) => invoke("message_list", { roomId }),
    addMessage: (message) => invoke("message_add", { message }),
    baseFolder: () => invoke("base_folder"),
    which: (cmd) => invoke("which", { cmd }),
    pickFolder: async () => {
      const p = await open({ directory: true, canCreateDirectories: true });
      return typeof p === "string" ? p : null;
    },
  };
}

export function memoryBackend(): Backend {
  const rooms: Room[] = [];
  const messages: Message[] = [];
  return {
    listRooms: async () => rooms.map((r) => ({ ...r, last: messages.filter((m) => m.roomId === r.id).at(-1)?.body ?? null })),
    createRoom: async (room) => {
      if (!room.topic.trim()) throw new Error("empty_topic");
      rooms.unshift({ ...room, topic: room.topic.trim() });
    },
    setTopic: async (id, topic) => {
      const room = rooms.find((r) => r.id === id);
      if (!room) throw new Error("no_room");
      if (!topic.trim()) throw new Error("empty_topic");
      room.topic = topic.trim();
    },
    listMessages: async (roomId) => messages.filter((m) => m.roomId === roomId),
    addMessage: async (message) => {
      const seq = messages.filter((m) => m.roomId === message.roomId).length + 1;
      messages.push({ ...message, seq });
      return seq;
    },
    baseFolder: async () => "/문서/택권 비서실",
    which: async (cmd) => `/usr/local/bin/${cmd}`,
    pickFolder: async () => null,
  };
}

export const inTauri = () => typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
