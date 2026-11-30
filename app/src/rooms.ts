import type { Ai, Levels, Models, Roles } from "./roles";

export type Room = {
  id: string;
  topic: string;
  folder: string;
  createdAt: string;
  ais: Ai[];
  roles: Roles;
  /** 역할마다의 추론 수준. */
  levels: Levels;
  /** 역할마다 사용자가 직접 고른 모델. 없으면 앱의 추천을 쓴다. */
  models?: Models;
  /** 마지막 말. 방 목록의 둘째 줄. */
  last?: string | null;
  /** 방의 방식. team은 역할을 나눈 팀(기본), solo는 AI 하나와 1:1. */
  mode?: "team" | "solo";
};

export type Message = {
  id: string;
  roomId: string;
  seq: number;
  author: "user" | "ai";
  ai: Ai | null;
  role: keyof Roles | null;
  body: string;
  createdAt: string;
  /** 붙인 파일. 방의 폴더에서 본 경로. */
  attachments: string[];
  /** 답글이면 가리킨 말의 id. */
  replyTo?: string | null;
};

/** 주제의 앞뒤 공백을 떼고 줄바꿈과 겹친 공백을 한 칸으로 줄인다. */
export function cleanTopic(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** 주제로 폴더 이름을 만든다. 폴더 이름에 쓸 수 없는 글자는 빼고, 남는 것이 없으면 "방". */
export function folderName(topic: string): string {
  const name = cleanTopic(topic.replace(/[/\\:\u0000-\u001f]/g, " ")).replace(/^\.+/, "").trim();
  return name || "방";
}

/** 화면에 보일 폴더 경로. 홈 폴더는 ~로 줄인다. 방이 어디에 생기는지 사용자가 알 수 있게 경로를 그대로 보인다. */
export function showPath(path: string): string {
  return path.replace(/[\\/]+$/, "").replace(/^\/Users\/[^/]+(?=\/|$)/, "~").replace(/^[A-Za-z]:\\Users\\[^\\]+(?=\\|$)/, "~");
}

/** 경로의 마지막 이름. */
export function leaf(path: string): string {
  return path.replace(/[\\/]+$/, "").split(/[\\/]/).pop() ?? "";
}

/** 다른 방과 겹치지 않는 폴더 경로. 같은 이름이 있으면 뒤에 2, 3…을 붙인다. */
export function uniqueFolder(base: string, topic: string, taken: string[]): string {
  const used = new Set(taken.map((p) => p.normalize("NFC")));
  // 윈도우 경로면 `\\`로 잇는다.
  const sep = base.includes("\\") && !base.includes("/") ? "\\" : "/";
  const root = `${base.replace(/[\\/]+$/, "")}${sep}${folderName(topic)}`;
  let path = root;
  for (let n = 2; used.has(path.normalize("NFC")); n++) path = `${root} ${n}`;
  return path;
}
