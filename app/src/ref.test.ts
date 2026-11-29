import { describe, expect, it } from "vitest";
import { memoryBackend } from "./backend";
import { msgRef, parseRefs, refNotes, roomRef, splitRefs } from "./ref";
import { recommendLevels, recommendRoles } from "./roles";
import type { Room } from "./rooms";

const room = (id: string, topic: string): Room => ({ id, topic, folder: `/b/${topic}`, createdAt: "t", ais: ["claude"], roles: recommendRoles(["claude"]), levels: recommendLevels(), last: null });
const A = "aaaaaaaa-0000-4000-8000-000000000000";
const B = "bbbbbbbb-0000-4000-8000-000000000000";
const M = "12345678-0000-4000-8000-000000000000";

describe("가리키기", () => {
  it("아이디는 고유 id의 앞 여덟 글자다", () => {
    expect(msgRef(M)).toBe("#말:12345678");
    expect(roomRef(A)).toBe("#방:aaaaaaaa");
  });

  it("글에서 가리키기를 찾는다. 모양이 다르면 보통 글이다", () => {
    expect(splitRefs("이거 #말:12345678처럼 #방:aaaaaaaa 참고")).toEqual([
      "이거 ",
      { kind: "msg", key: "12345678", token: "#말:12345678" },
      "처럼 ",
      { kind: "room", key: "aaaaaaaa", token: "#방:aaaaaaaa" },
      " 참고",
    ]);
    expect(parseRefs("#말:12345678 #말:12345678 #말:123 #방:aaaaaaaa9 #방:XYZ")).toEqual([{ kind: "msg", key: "12345678", token: "#말:12345678" }]);
  });

  it("가리킨 말과 방의 대화를 찾아 AI에게 건넬 글로 적는다", async () => {
    const backend = memoryBackend();
    await backend.createRoom(room(A, "메뉴"));
    await backend.createRoom(room(B, "간판"));
    await backend.addMessage({ id: "u1", roomId: A, author: "user", ai: null, role: null, body: "메뉴 정해 줘", createdAt: "t", attachments: [] });
    await backend.addMessage({ id: M, roomId: A, author: "ai", ai: "claude", role: "lead", body: "커피\n차", createdAt: "t", attachments: [] });
    expect(await refNotes("그냥 말", backend)).toBe("");
    expect(await refNotes("#말:ffffffff #방:ffffffff", backend)).toBe("");
    expect(await refNotes("#말:12345678 이대로 간판에 넣어 줘", backend)).toBe('[사용자가 글에서 가리킨 것]\n\n#말:12345678: 방 "메뉴"에서 클로드 (팀장)이(가) 한 말\n> 커피\n> 차');
    expect(await refNotes("#방:aaaaaaaa 이어서 하자", backend)).toBe(
      '[사용자가 글에서 가리킨 것]\n\n#방:aaaaaaaa: 방 "메뉴"의 대화 (그 방의 폴더: /b/메뉴)\n사용자: 메뉴 정해 줘\n\n클로드 (팀장): 커피\n차',
    );
    expect(await refNotes("#방:bbbbbbbb", backend)).toContain("(아직 대화가 없다)");
  });

  it("긴 방은 최근 것부터 정해진 길이까지만 적는다", async () => {
    const backend = memoryBackend();
    await backend.createRoom(room(A, "긴 방"));
    for (let i = 1; i <= 20; i++) await backend.addMessage({ id: `m${i}`, roomId: A, author: "user", ai: null, role: null, body: `${i}번 ` + "가".repeat(1500), createdAt: "t", attachments: [] });
    const notes = await refNotes("#방:aaaaaaaa", backend);
    expect(notes.length).toBeLessThan(13000);
    expect(notes).toContain("사용자: 20번 ");
    expect(notes).not.toContain("사용자: 1번 ");
  });
});
