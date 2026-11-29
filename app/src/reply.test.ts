import { describe, expect, it } from "vitest";
import { snippet, speaker, withReply } from "./reply";
import type { Message } from "./rooms";

const msg = (m: Partial<Message>): Message => ({ id: "m", roomId: "r", seq: 1, author: "user", ai: null, role: null, body: "", createdAt: "t", attachments: [], ...m });

describe("답글", () => {
  it("말한 이를 이름으로 보인다", () => {
    expect(speaker(msg({}))).toBe("나");
    expect(speaker(msg({ author: "ai", ai: "codex", role: "build" }))).toBe("코덱스 (만들기)");
  });

  it("가리킨 말은 한 줄로 줄이고, 길면 자른다", () => {
    expect(snippet(msg({ body: "## 제목\n\n**굵게** 하고 `코드`\n둘째 줄" }))).toBe("제목 굵게 하고 코드 둘째 줄");
    expect(snippet(msg({ body: "가".repeat(100) }))).toBe("가".repeat(80) + "…");
    expect(snippet(msg({ body: "", attachments: ["첨부/표.xlsx", "사진.png"] }))).toBe("표.xlsx, 사진.png");
  });

  it("AI에게는 가리킨 말을 인용으로 앞에 적어 건넨다", () => {
    expect(withReply("이거 다시 해 줘")).toBe("이거 다시 해 줘");
    const to = msg({ author: "ai", ai: "claude", role: "lead", body: "첫째 줄\n둘째 줄" });
    expect(withReply("이거 다시 해 줘", to)).toBe("[사용자가 앞의 말 하나를 가리켜 답한다. 가리킨 말: 클로드 (팀장)]\n> 첫째 줄\n> 둘째 줄\n\n이거 다시 해 줘");
    expect(withReply("왜?", msg({ body: "내가 한 말" }))).toContain("가리킨 말: 사용자]\n> 내가 한 말\n\n왜?");
    expect(withReply("x", msg({ body: "나".repeat(2000) })).length).toBeLessThan(1600);
  });
});
