import { describe, expect, it, vi } from "vitest";
import { memoryBackend } from "./backend";
import { asksLength, beforeSave, savedLength, withLength } from "./length";
import type { FileStamp } from "./team";

describe("글자 수를 정한 요청", () => {
  it.each([
    "문자로 쓰게 같은 파일에 공백 포함 100자 이내로 줄여 줘.", "1,000자로 써 줘", "100자 제한이야", "80글자 안으로", "글자 수를 맞춰 줘", "백 자 이내로",
    "답장을 쓰고 몇 자인지 알려 줘", "몇 글자야?", "답장을 조금 줄여 줘", "더 짧게 해 줘", "분량을 단축해 줘",
    "Keep it under 100 characters", "a 100-character limit", "Shorten the reply", "make it shorter", "What is the character limit?", "How many characters is it?",
  ])("잡는다: %s", (text) => expect(asksLength(text)).toBe(true));

  it.each([
    "제3자에게 보낼 안내문을 써 줘", "제 3자로 바꿔 줘", "글자 수정해 줘", "비밀번호는 4자리로", "비밀번호는 몇 자리야?", "연필 몇 자루가 필요해?", "연필 3자루를 적어 줘", "아이가 2자녀인 집",
    "회의 내용을 짧게 정리해 줘", "짧게 답해 줘", "당일에 보낼 짧은 문자를 써 줘", "비용을 줄여 줘", "환불이랑 취소 빼고 정리해 줘",
    "Describe the main character", "Write a short note", "Keep it under 100 words",
  ])("잡지 않는다: %s", (text) => expect(asksLength(text)).toBe(false));
});

describe("저장한 글 세기", () => {
  const count = async (before: FileStamp[] | null, after: FileStamp[] | null) => {
    const backend = memoryBackend();
    const textLength = vi.spyOn(backend, "textLength").mockResolvedValue(75);
    return { length: await savedLength(backend, "r", before, after), asked: textLength.mock.calls };
  };
  const memo: FileStamp = ["메모.txt", 1, 1];

  it("새로 생기거나 바뀐 글 파일 하나만 방 id와 경로로 센다", async () => {
    expect(await count([memo], [memo, ["답장.txt", 1, 1]])).toEqual({ length: 75, asked: [["r", "답장.txt"]] });
    expect(await count([memo, ["글/안내.MD", 1, 1]], [memo, ["글/안내.MD", 1, 2]])).toEqual({ length: 75, asked: [["r", "글/안내.MD"]] });
    expect(await count([memo, ["옛글.txt", 1, 1]], [memo, ["답장.txt", 1, 1]])).toEqual({ length: 75, asked: [["r", "답장.txt"]] });
  });
  it("여럿이 바뀌었거나 폴더를 읽지 못하면 짐작하지 않는다", async () => {
    const unknown = { length: null, asked: [] };
    expect(await count([memo], [memo, ["초대장.txt", 1, 1], ["문자.txt", 1, 1]])).toEqual(unknown);
    expect(await count([memo], [["메모.txt", 2, 2], ["답장.txt", 1, 1]])).toEqual(unknown);
    expect(await count([], [["index.html", 1, 1], ["README.md", 1, 1]])).toEqual(unknown);
    expect(await count(null, [memo])).toEqual(unknown);
    expect(await count([memo], null)).toEqual(unknown);
  });
  it("글을 저장하지 않았으면 셀 것이 없다", async () => {
    expect(await count([memo], [memo])).toEqual({ length: undefined, asked: [] });
    expect(await count([memo], [memo, ["app.ts", 1, 1]])).toEqual({ length: undefined, asked: [] });
    expect(await count([memo], [])).toEqual({ length: undefined, asked: [] });
  });
  it("세지 못하면 null이다", async () => {
    const backend = memoryBackend();
    expect(await savedLength(backend, "r", [], [memo])).toBeNull();
    backend.textLength = () => Promise.reject(new Error("no_room"));
    expect(await savedLength(backend, "r", [], [memo])).toBeNull();
  });
});

describe("답에 실제 길이 더하기", () => {
  const request = "공백 포함 100자 이내로 줄여 줘.";

  it("틀린 글자 수가 있으면 답의 앞에서 정정하고 원문임을 밝히며, AI의 글은 한 글자도 바꾸지 않는다", () => {
    const wrong = '답장을 67자로 줄였습니다. 고객의 말 "10개"와 100자 제한은 그대로입니다.';
    expect(withLength(wrong, 75, request)).toBe(`글자 수 정정: 저장한 글 전체는 75자입니다 (공백 포함, 앞뒤 공백 제외).\n\nAI가 쓴 원문:\n\n${wrong}`);
    expect(withLength(wrong, null, request)).toBe(`저장한 글의 글자 수: 확인하지 못했습니다.\n\nAI가 쓴 원문:\n\n${wrong}`);
  });
  it.each(["답장을 줄였습니다.", "75자로 줄였습니다.", "100자 이내로 줄였습니다.", "100자입니다.", "제3자에게 알리지 않았고 번호는 4자리입니다."])("어긋난 값이 없어 보여도 실제 값을 먼저 적는다: %s", (answer) => {
    expect(withLength(answer, 75, request)).toBe(`저장한 글 전체: 75자 (공백 포함, 앞뒤 공백 제외)\n\n${answer}`);
    expect(withLength(answer, 75, request, false)).toBe(answer);
  });
  it("제한을 넘긴 길이도 그대로 알리고, 확인하지 못했으면 수치를 만들지 않는다", () => {
    expect(withLength("100자 이내로 줄였습니다.", 107, request)).toBe("저장한 글 전체: 107자 (공백 포함, 앞뒤 공백 제외)\n\n100자 이내로 줄였습니다.");
    expect(withLength("줄였습니다.", null, request)).toBe("저장한 글의 글자 수: 확인하지 못했습니다.\n\n줄였습니다.");
    expect(withLength("67자입니다.", undefined, request)).toBe("67자입니다.");
    expect(withLength("", 75, request)).toBe("저장한 글 전체: 75자 (공백 포함, 앞뒤 공백 제외)");
  });
  it("넘기면서 미리 적은 글자 수는 저장 전임을 첫 줄에 밝히고, AI의 글은 그대로 둔다", () => {
    const early = "[추천 답장]\n확인을 위해 주문번호와 파손 사진을 보내 주세요.\n\n총 62자이며, 줄이겠습니다.";
    expect(beforeSave(early, undefined, request)).toBe(`아직 저장 전입니다. 아래 글자 수는 저장한 글을 센 값이 아닙니다.\n\n${early}`);
    for (const plain of ["만들기에게 맡기겠습니다.", "100자 이내로 줄이는 일을 만들기에게 맡기겠습니다.", ""]) expect(beforeSave(plain, undefined, request)).toBe(plain);
    // 앞의 작업에서 앱이 센 값은 미리 적은 것이 아니다.
    expect(beforeSave("75자로 줄였고 하나 더 맡기겠습니다.", 75, request)).toBe("75자로 줄였고 하나 더 맡기겠습니다.");
  });
  it("영어로도 정정한다", () => {
    vi.stubGlobal("navigator", { languages: ["en-US"] });
    try {
      expect(withLength("It is now 67 characters.", 75, "Keep it under 100 characters")).toMatch(/^Length correction: the full saved text is 75 characters .*\n\nOriginal AI answer:\n\nIt is now 67 characters\.$/);
      expect(withLength("Kept under 100 characters.", 75, "Keep it under 100 characters")).toMatch(/^Full saved text: 75 characters \(including spaces, excluding leading and trailing whitespace\)\n\nKept/);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
