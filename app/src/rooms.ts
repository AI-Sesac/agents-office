import type { Choice } from "./recommend";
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
  /** 역할마다의 모델. */
  models?: Models;
  /** 추천 방식과 직접 지정한 항목. 없으면 추천을 고르기 전부터 있던 방이라 저장된 배정을 그대로 쓴다. */
  choice?: Choice | null;
  /** 마지막 말. 방 목록의 둘째 줄. */
  last?: string | null;
  kind?: "normal" | "sample";
  /** 방의 방식. team은 역할을 나눈 팀(기본), solo는 AI 하나와 1:1. */
  mode?: "team" | "solo";
};

export type Message = {
  id: string;
  roomId: string;
  seq: number;
  /** app은 앱이 남기는 알림 한 줄이다(예: 지침 파일의 바로가기를 만들었다). AI에게 건네는 대화에는 넣지 않는다. */
  author: "user" | "ai" | "app";
  ai: Ai | null;
  role: keyof Roles | null;
  body: string;
  createdAt: string;
  /** 붙인 파일. 방의 폴더에서 본 경로. */
  attachments: string[];
  /** 답글이면 가리킨 말의 id. */
  replyTo?: string | null;
  /** AI의 말이면 답하는 데 걸린 초. */
  took?: number | null;
  /** AI의 말이면 그 턴에 막힌 도구와 명령, 거부 문구의 원문. 화면에서는 접어 둔다. */
  blocked?: string | null;
  /** AI의 말이면 답이 끝나기 전에 끊겼는지(서버 오류, 연결 문제 등). 끊기기 전까지 나온 글만 남긴 것이다. */
  cut?: boolean | null;
};

/** 주제의 앞뒤 공백을 떼고 줄바꿈과 겹친 공백을 한 칸으로 줄인다. */
export function cleanTopic(s: string): string {
  return s.replace(/\s+/g, " ").trim();
}

/** 폴더 이름을 다듬는다. 폴더 이름에 쓸 수 없는 글자는 빼고, 남는 것이 없으면 "room". */
export function folderName(topic: string): string {
  const name = cleanTopic(topic.replace(/[/\\:\u0000-\u001f]/g, " ")).replace(/^\.+/, "").trim();
  return name || "room";
}

/** 한글(자모 포함)이 들어 있는지. 방의 폴더 경로에는 한글을 쓰지 않는다(대표님 결정, 2026-11-30). */
export function hasHangul(s: string): boolean {
  return /[\u1100-\u11FF\u3130-\u318F\uA960-\uA97F\uAC00-\uD7AF\uD7B0-\uD7FF]/.test(s.normalize("NFC"));
}

/** 새 방의 기본 폴더 이름. 주제에 한글이 없으면 주제를 쓰고, 있으면 "room". */
export function defaultFolderName(topic: string): string {
  const name = folderName(topic);
  return hasHangul(name) ? "room" : name;
}

/** 화면에 보일 폴더 경로. 홈 폴더는 ~로 줄이되 공용 폴더(Public, Shared)는 그대로 보인다. 방이 어디에 생기는지 사용자가 알 수 있게 경로를 그대로 보인다. */
export function showPath(path: string): string {
  return path
    .replace(/[\\/]+$/, "")
    .replace(/^\/Users\/(?!Shared(?:\/|$))[^/]+(?=\/|$)/, "~")
    .replace(/^[A-Za-z]:\\Users\\(?![Pp][Uu][Bb][Ll][Ii][Cc](?:\\|$))[^\\]+(?=\\|$)/, "~");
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
