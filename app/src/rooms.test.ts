import { describe, expect, it } from "vitest";
import { cleanTopic, defaultFolderName, folderName, hasHangul, leaf, showPath, uniqueFolder } from "./rooms";
import { fileName } from "./attach";
import { memoryBackend } from "./backend";
import { recommendLevels, recommendRoles } from "./roles";

describe("주제와 폴더", () => {
  it("주제의 공백과 줄바꿈을 정리한다", () => {
    expect(cleanTopic("  가게\n 홈페이지  ")).toBe("가게 홈페이지");
  });
  it("폴더 이름에 쓸 수 없는 글자를 뺀다", () => {
    expect(folderName("가게/홈페이지: 2차")).toBe("가게 홈페이지 2차");
    expect(folderName("..숨김")).toBe("숨김");
    expect(folderName(" / ")).toBe("room");
  });
  it("같은 폴더가 있으면 번호를 붙인다", () => {
    expect(uniqueFolder("/b", "여행", [])).toBe("/b/여행");
    expect(uniqueFolder("/b/", "여행", ["/b/여행", "/b/여행 2"])).toBe("/b/여행 3");
    // 맥의 파일 이름은 풀어쓴 한글(NFD)로 올 수 있다.
    expect(uniqueFolder("/b", "여행", ["/b/여행".normalize("NFD")])).toBe("/b/여행 2");
  });
  it("폴더 경로는 홈 폴더를 ~로 줄여 보인다", () => {
    expect(showPath("/Users/me/Documents/agent_office/가게 홈페이지")).toBe("~/Documents/agent_office/가게 홈페이지");
    expect(showPath("/Users/me/")).toBe("~");
    expect(showPath("/Users/Shared/agent_office/room")).toBe("/Users/Shared/agent_office/room");
    expect(showPath("/Volumes/외장/작업")).toBe("/Volumes/외장/작업");
    expect(showPath("")).toBe("");
  });
  it("경로의 마지막 이름만 뽑는다", () => {
    expect(leaf("/Users/x/문서/가게 홈페이지/")).toBe("가게 홈페이지");
  });
});

describe("가짜 뒤쪽", () => {
  const room = (id: string, topic: string) => ({ id, topic, folder: `/b/${topic}`, createdAt: id, ais: ["claude" as const], roles: recommendRoles(["claude"]), levels: recommendLevels() });
  it("방을 만들고 주제를 고치면 목록에 남는다", async () => {
    const b = memoryBackend();
    await b.createRoom(room("1", "첫 방"));
    await b.createRoom(room("2", "둘째 방"));
    await b.setTopic("1", "고친 방");
    expect((await b.listRooms()).map((r) => r.topic)).toEqual(["둘째 방", "고친 방"]);
  });
  it("말은 방마다 따로 쌓이고 순번이 붙는다", async () => {
    const b = memoryBackend();
    await b.createRoom(room("1", "첫 방"));
    await b.createRoom(room("2", "둘째 방"));
    const say = (roomId: string, body: string) => b.addMessage({ id: body, roomId, author: "user", ai: null, role: null, body, createdAt: "t", attachments: [] });
    expect(await say("1", "가")).toBe(1);
    expect(await say("2", "나")).toBe(1);
    expect(await say("1", "다")).toBe(2);
    expect((await b.listMessages("1")).map((m) => m.body)).toEqual(["가", "다"]);
    expect((await b.listRooms()).find((r) => r.id === "1")?.last).toBe("다");
  });
  it("최근에 말한 방이 목록의 위로 온다", async () => {
    const b = memoryBackend();
    await b.createRoom(room("2026-01-01", "첫 방"));
    await b.createRoom(room("2026-01-02", "둘째 방"));
    expect((await b.listRooms()).map((r) => r.topic)).toEqual(["둘째 방", "첫 방"]);
    await b.addMessage({ id: "m", roomId: "2026-01-01", author: "user", ai: null, role: null, body: "안녕", createdAt: "2026-01-03", attachments: [] });
    expect((await b.listRooms()).map((r) => r.topic)).toEqual(["첫 방", "둘째 방"]);
  });
  it("방을 지우면 그 방의 말과 이어가던 대화가 함께 지워진다", async () => {
    const b = memoryBackend();
    await b.createRoom(room("1", "첫 방"));
    await b.createRoom(room("2", "둘째 방"));
    await b.addMessage({ id: "m", roomId: "1", author: "user", ai: null, role: null, body: "안녕", createdAt: "t", attachments: [] });
    await b.setSession("1", "claude", "lead", "sid");
    await b.deleteRoom("1");
    expect((await b.listRooms()).map((r) => r.topic)).toEqual(["둘째 방"]);
    expect(await b.listMessages("1")).toEqual([]);
    expect(await b.getSession("1", "claude", "lead")).toBeNull();
    await expect(b.deleteRoom("1")).rejects.toThrow();
  });
  it("빈 주제는 받지 않는다", async () => {
    const b = memoryBackend();
    await expect(b.createRoom(room("1", "  "))).rejects.toThrow();
  });
});

describe("윈도우 경로", () => {
  it("홈 폴더를 ~로 줄이고, 공용 폴더는 그대로 보이며, 새 방 폴더를 \\로 잇는다", () => {
    expect(showPath("C:\\Users\\me\\Documents\\agent_office\\가게")).toBe("~\\Documents\\agent_office\\가게");
    expect(showPath("C:\\Users\\Public\\Documents\\agent_office\\room")).toBe("C:\\Users\\Public\\Documents\\agent_office\\room");
    expect(leaf("C:\\Users\\me\\Documents\\agent_office\\가게\\")).toBe("가게");
    expect(uniqueFolder("C:\\Users\\me\\Documents\\agent_office", "가게", [])).toBe("C:\\Users\\me\\Documents\\agent_office\\가게");
    expect(fileName("C:\\a\\b\\사진.png")).toBe("사진.png");
  });
});

describe("폴더 경로의 한글", () => {
  it("한글과 자모를 찾는다", () => {
    expect(hasHangul("~/Documents/agent_office/shop")).toBe(false);
    expect(hasHangul("~/Documents/agent_office/가게")).toBe(true);
    expect(hasHangul("ㄱ")).toBe(true);
    // 맥 파일 이름처럼 풀어 쓴 한글(NFD)도 찾는다.
    expect(hasHangul("가게".normalize("NFD"))).toBe(true);
    expect(hasHangul("C:\\Users\\me\\Documents\\agent_office\\café")).toBe(false);
  });
  it("기본 폴더 이름은 주제를 따르되 한글이면 room", () => {
    expect(defaultFolderName("Shop Homepage")).toBe("Shop Homepage");
    expect(defaultFolderName("가게 홈페이지")).toBe("room");
    expect(defaultFolderName("")).toBe("room");
  });
});
