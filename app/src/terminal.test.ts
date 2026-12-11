import { describe, expect, it } from "vitest";
import { keyBytes, parseKeys, plain, tail } from "./terminal";
import { visible } from "./team";

describe("터미널 키", () => {
  it("답에서 터미널 번호와 키를 읽고, 번호나 키가 없는 것은 버린다", () => {
    expect(parseKeys('리로드합니다.<keys to="1">r</keys> <keys to=\'2\'>\nls{enter}\n</keys><keys>q</keys><keys to="3"></keys>')).toEqual([
      { to: 1, keys: "r" },
      { to: 2, keys: "ls{enter}" },
    ]);
  });

  it.each([
    ["ping-42\n", "ping-42\n"],
    ["ping-42\n \t", "ping-42\n"],
    ["ls\r\n", "ls\r\n"],
    [" \nls{enter}\n", "ls{enter}"],
    ["r", "r"],
  ])("태그 안의 %j를 키 %j로 읽는다", (input, keys) => {
    expect(parseKeys(`<keys to="2">${input}</keys>`)).toEqual([{ to: 2, keys }]);
  });

  it("같은 줄에서 시작한 키의 마지막 줄바꿈을 터미널 Enter로 보낸다", () => {
    expect(keyBytes(parseKeys('<keys to="2">ping-42\n</keys>')[0].keys)).toBe("ping-42\r");
  });

  it("이름 붙은 키와 줄바꿈을 터미널 글로 바꾼다", () => {
    expect(keyBytes("ls -la{enter}")).toBe("ls -la\r");
    expect(keyBytes("{ctrl-c}")).toBe("\x03");
    expect(keyBytes("{esc}{up}{tab}")).toBe("\x1b\x1b[A\t");
    expect(keyBytes("a\nb")).toBe("a\rb");
    expect(keyBytes("{모름}{nope}")).toBe("{모름}{nope}");
  });

  it("키 표기는 화면에 보이지 않는다. 쓰는 중인 것도 뺀다", () => {
    expect(visible('바꿨어요.\n<keys to="1">r</keys>')).toBe("바꿨어요.");
    expect(visible("바꿨어요.\n<ke")).toBe("바꿨어요.");
  });
});

describe("터미널 출력", () => {
  it("색과 커서 제어를 빼고, 덮어쓴 줄은 마지막 것만 남긴다", () => {
    expect(plain("\x1b[32m✓\x1b[0m Built\r\n50%\r100%\r\n\x1b]0;title\x07done")).toBe("✓ Built\n100%\ndone");
  });

  it("마지막 몇 줄만 남긴다", () => {
    expect(tail(Array.from({ length: 50 }, (_, i) => `줄 ${i}`).join("\n"), 3)).toBe("줄 47\n줄 48\n줄 49");
  });
});
