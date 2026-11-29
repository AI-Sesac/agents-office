/** AI마다 출력 모양이 다르다. 해석기가 이 한 가지 모양으로 바꿔 넘긴다. (docs/기술명세.md 4.1) */
export type AiEvent =
  | { kind: "session"; id: string }
  | { kind: "text"; delta: string } // 글자 단위 증분
  | { kind: "message"; text: string } // 완성된 말 한 덩어리. 한 턴에 여럿 올 수 있다
  | { kind: "tool"; name: string; denied?: boolean } // 도구를 썼다. denied면 권한이 없어 막혔다
  | { kind: "limit" } // 한도에 걸렸다
  | { kind: "fail"; reason: "auth" | "model" | "other" } // model: 지정한 모델이 없거나 이 구독으로는 쓸 수 없다
  | { kind: "done"; ok: boolean; text?: string };
