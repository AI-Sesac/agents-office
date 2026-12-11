/// <reference types="node" />
import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { expect, it } from "vitest";

const allowed: Record<string, readonly string[]> = {
  // 파일 시스템 이름과 언어 선택에 쓰는 언어의 자체 이름.
  "screens/chat/Chat.tsx": ["/첨부", "첨부/", "붙여넣기.png"],
  "screens/settings/Settings.tsx": ["한국어"],
};
// ROLE_NAME, AI_NAME, STATUS_NAME, 모델·한도·도움말 데이터와 같은 I2b 값은
// 이 파일들에서 읽은 글 리터럴만 검사하므로 그대로 통과한다. 주석도 AST 값이 아니다.

it("화면과 훅에서 쓰는 한글 리터럴은 사전에서 읽는다", () => {
  const base = new URL("../", import.meta.url);
  const files = globSync(["**/*.tsx", "hooks/**/*.ts"], {
    cwd: fileURLToPath(base), exclude: ["**/*.test.*", "**/*.spec.*"],
  });
  const violations: string[] = [];
  for (const name of files) {
    const source = ts.createSourceFile(name, readFileSync(new URL(name, base), "utf8"), ts.ScriptTarget.Latest, true);
    function visit(node: ts.Node) {
      if (ts.isStringLiteralLike(node) || ts.isJsxText(node) || ts.isTemplateLiteralToken(node)) {
        const text = node.text.trim();
        if (/\p{Script=Hangul}/u.test(text) && !allowed[name.replaceAll("\\", "/")]?.includes(text)) {
          const { line } = source.getLineAndCharacterOfPosition(node.getStart(source));
          violations.push(`${name}:${line + 1} ${text}`);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  expect(violations).toEqual([]);
});
