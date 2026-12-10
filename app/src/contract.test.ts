/// <reference types="node" />
import { globSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { expect, it } from "vitest";

it("뷰와 저장소, 백엔드의 계약을 유지한다", () => {
  const root = fileURLToPath(new URL(".", import.meta.url));
  const files = globSync("**/*.{ts,tsx}", { cwd: root, exclude: ["**/*.test.{ts,tsx}", "**/*.spec.{ts,tsx}"] });
  const printer = ts.createPrinter({ removeComments: true });
  const ids = new Set<string>();
  const idExpressions = new Set<string>();
  const dataAttributes = new Set<string>();
  const classNames = new Set<string>();
  const classNameExpressions = new Set<string>();
  const storageKeys = new Set<string>();
  const commands = new Set<string>();
  const events = new Set<string>();

  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(new URL(file, import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
    function visit(node: ts.Node) {
      // JSX 속성 경계와 중첩된 표현식은 TypeScript 파서가 처리한다.
      if (ts.isJsxAttribute(node)) {
        const name = node.name.getText(source);
        const value = node.initializer;
        if (/^data-/.test(name)) dataAttributes.add(name);
        if (ts.isIdentifier(node.name) && value && (name === "id" || name === "className")) {
          if (ts.isStringLiteral(value)) {
            if (name === "id") ids.add(value.text);
            else for (const word of value.text.split(/\s+/).filter(Boolean)) classNames.add(word);
          } else if (ts.isJsxExpression(value) && value.expression) {
            const expression = printer.printNode(ts.EmitHint.Expression, value.expression, source);
            (name === "id" ? idExpressions : classNameExpressions).add(expression);
          }
        }
      }
      if (ts.isStringLiteralLike(node) && /^office\.[\w-]+(?:\.[\w-]+)*$/.test(node.text)) {
        storageKeys.add(node.text);
      }
      if (file === "backend.ts" && ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
        const [argument] = node.arguments;
        if (argument && ts.isStringLiteralLike(argument)) {
          if (node.expression.text === "invoke") commands.add(argument.text);
          if (node.expression.text === "listen") events.add(argument.text);
        }
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }

  expect(ids.size).toBeGreaterThanOrEqual(188);
  // 동적 id는 22곳에서 쓰이고 중복을 빼면 15개다.
  expect(idExpressions.size).toBeGreaterThanOrEqual(15);
  expect(dataAttributes.size).toBeGreaterThanOrEqual(59);
  expect(classNames.size).toBeGreaterThanOrEqual(80);
  expect(classNameExpressions.size).toBeGreaterThanOrEqual(20);
  expect(storageKeys.size).toBe(10);
  expect(commands.size).toBeGreaterThanOrEqual(76);
  expect(events.size).toBeGreaterThanOrEqual(3);
  expect({
    ids: [...ids].sort(),
    idExpressions: [...idExpressions].sort(),
    dataAttributes: [...dataAttributes].sort(),
    classNames: [...classNames].sort(),
    classNameExpressions: [...classNameExpressions].sort(),
    storageKeys: [...storageKeys].sort(),
    commands: [...commands].sort(),
    events: [...events].sort(),
  }).toMatchSnapshot();
});
