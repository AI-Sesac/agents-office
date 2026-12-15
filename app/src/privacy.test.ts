/// <reference types="node" />
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import privacy from "./privacy.md?raw";

it("설정과 문서의 개인정보 안내 본문이 같다", () => {
  const doc = readFileSync(new URL("../../docs/개인정보_및_보안안내.md", import.meta.url), "utf8");
  expect(doc.replace(/\r\n/g, "\n")).toBe("# 개인정보 처리 방침 및 보안 안내\n\n" + privacy.replace(/\r\n/g, "\n"));
});

it("개인정보 안내에 핵심 절이 있고 가운뎃점과 줄표가 없다", () => {
  expect(privacy).not.toMatch(/[·—]/);
  for (const title of ["개인정보 처리 방침", "보안상 유의 사항", "사용자의 책임"]) {
    expect(privacy.split(/\r?\n/)).toContain("## " + title);
  }
});
