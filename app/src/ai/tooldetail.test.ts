import { describe, expect, it } from "vitest";
import { toolDetail, unwrapShell } from "./events";

describe("도구의 대상", () => {
  it("파일은 이름만, 명령은 첫 줄만 남긴다", () => {
    expect(toolDetail({ file_path: "/Users/a/방/메뉴.md" })).toBe("메뉴.md");
    expect(toolDetail({ path: "C:\\\\w\\\\a.txt" })).toBe("a.txt");
    expect(toolDetail({ command: "  git status\ngit log" })).toBe("git status");
    expect(toolDetail({ pattern: "TODO" })).toBe("TODO");
    expect(toolDetail({})).toBeUndefined();
    expect(toolDetail(undefined)).toBeUndefined();
  });
  it("셸 감싸기를 벗긴다", () => {
    expect(unwrapShell(`/bin/zsh -lc "ls -la"`)).toBe("ls -la");
    expect(unwrapShell(`bash -c 'echo hi'`)).toBe("echo hi");
    expect(unwrapShell("ls")).toBe("ls");
  });
});
