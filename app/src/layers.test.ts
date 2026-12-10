/// <reference types="node" />
import { globSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { expect, it } from "vitest";

function moduleReferences(source: ts.SourceFile) {
  const references: string[] = [];
  function visit(node: ts.Node) {
    let specifier: ts.Node | undefined;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier;
    if (ts.isExternalModuleReference(node)) specifier = node.expression;
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) specifier = node.argument.literal;
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      [specifier] = node.arguments;
    }
    if (specifier && ts.isStringLiteralLike(specifier)) references.push(specifier.text);
    ts.forEachChild(node, visit);
  }
  visit(source);
  return references;
}

it("앱 소스의 계층 의존 방향을 지킨다", () => {
  const root = fileURLToPath(new URL(".", import.meta.url));
  const files = globSync("**/*.{ts,tsx}", { cwd: root, exclude: ["**/*.test.{ts,tsx}", "**/*.spec.{ts,tsx}"] });
  const sources = new Set(files);
  const violations = { tauri: [] as string[], logic: [] as string[], officeOutbound: [] as string[], officeInbound: [] as string[] };
  let edges = 0;
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(new URL(file, import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
    for (const specifier of moduleReferences(source)) {
      edges++;
      const edge = `${file} → ${specifier}`;
      const relative = /^\.{1,2}(?:\/|$)/.test(specifier);
      const target = relative ? normalize(join(dirname(file), specifier)).replaceAll("\\", "/") : specifier;
      const module = target.replace(/\.[cm]?[jt]sx?$/, "");
      const inOffice = file.startsWith("office/");
      const targetsOffice = relative && (module === "office" || module.startsWith("office/"));
      if (specifier.startsWith("@tauri-apps/") && file !== "backend.ts") violations.tauri.push(edge);
      const targetsView = relative && (target.endsWith(".tsx")
        || (!sources.has(`${module}.ts`) && sources.has(`${module}.tsx`))
        || (!sources.has(target) && sources.has(`${module}/index.tsx`) && !sources.has(`${module}/index.ts`)));
      if (file.endsWith(".ts") && (/^react(?:\/|$)/.test(specifier) || targetsView)) violations.logic.push(edge);
      if (inOffice && relative && !targetsOffice && !["icons", "roles", "rooms"].includes(module)) {
        violations.officeOutbound.push(edge);
      }
      if (!inOffice && targetsOffice && !["office/Office", "office/layout"].includes(module)) {
        violations.officeInbound.push(edge);
      }
    }
  }
  expect(edges).toBeGreaterThan(50);
  expect(violations).toEqual({ tauri: [], logic: [], officeOutbound: [], officeInbound: [] });
});
