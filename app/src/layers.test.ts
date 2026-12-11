/// <reference types="node" />
import { globSync, readFileSync } from "node:fs";
import { dirname, join, normalize } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { beforeAll, expect, it } from "vitest";

function moduleReferences(source: ts.SourceFile) {
  const references: { specifier: string; typeOnly: boolean }[] = [];
  function visit(node: ts.Node) {
    let specifier: ts.Node | undefined;
    let typeOnly = false;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) specifier = node.moduleSpecifier;
    if (ts.isImportDeclaration(node)) {
      const clause = node.importClause;
      const bindings = clause?.namedBindings;
      typeOnly = clause?.isTypeOnly === true || (
        !clause?.name && !!bindings && ts.isNamedImports(bindings)
        && bindings.elements.length > 0 && bindings.elements.every((element) => element.isTypeOnly)
      );
    }
    if (ts.isExportDeclaration(node)) typeOnly = node.isTypeOnly;
    if (ts.isExternalModuleReference(node)) {
      specifier = node.expression;
      typeOnly = ts.isImportEqualsDeclaration(node.parent) && node.parent.isTypeOnly;
    }
    if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      specifier = node.argument.literal;
      typeOnly = true;
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      [specifier] = node.arguments;
    }
    if (specifier && ts.isStringLiteralLike(specifier)) references.push({ specifier: specifier.text, typeOnly });
    ts.forEachChild(node, visit);
  }
  visit(source);
  return references;
}

const violations = { tauri: [] as string[], logic: [] as string[], officeOutbound: [] as string[], officeInbound: [] as string[], components: [] as string[] };
const screenViolations: string[] = [];
const hookViolations: string[] = [];
const shellViolations: string[] = [];
let edges = 0;

beforeAll(() => {
  const root = fileURLToPath(new URL(".", import.meta.url));
  const files = globSync("**/*.{ts,tsx}", { cwd: root, exclude: ["**/*.test.{ts,tsx}", "**/*.spec.{ts,tsx}"] })
    .map((file) => file.replaceAll("\\", "/"));
  const sources = new Set(files);
  for (const file of files) {
    const source = ts.createSourceFile(file, readFileSync(new URL(file, import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
    for (const { specifier, typeOnly } of moduleReferences(source)) {
      edges++;
      const edge = `${file} → ${specifier}`;
      const relative = /^\.{1,2}(?:\/|$)/.test(specifier);
      const target = relative ? normalize(join(dirname(file), specifier)).replaceAll("\\", "/") : specifier;
      const module = target.replace(/\.[cm]?[jt]sx?$/, "");
      const inOffice = file.startsWith("office/");
      const inHooks = file.startsWith("hooks/");
      const inShell = file.startsWith("screens/shell/");
      const targetsShell = relative && /^screens\/shell(\/|$)/.test(module);
      const targetsOffice = relative && (module === "office" || module.startsWith("office/"));
      if (specifier.startsWith("@tauri-apps/") && file !== "backend.ts") violations.tauri.push(edge);
      const targetsView = relative && (target.endsWith(".tsx")
        || (!sources.has(`${module}.ts`) && sources.has(`${module}.tsx`))
        || (!sources.has(target) && sources.has(`${module}/index.tsx`) && !sources.has(`${module}/index.ts`)));
      if (file.endsWith(".ts") && ((/^react(?:\/|$)/.test(specifier) && !inHooks) || targetsView)) violations.logic.push(edge);
      if (inHooks && relative && (
        ["App", "Tour", "Terminals"].includes(module) || /^(screens|components)(\/|$)/.test(module)
      )) {
        hookViolations.push(edge);
      }
      if (inOffice && relative && !targetsOffice && !["icons", "roles", "rooms"].includes(module)
        && !(file === "office/Office.tsx" && module === "hooks/useT")
        && !(file === "office/layout.ts" && module === "i18n/lang")) {
        violations.officeOutbound.push(edge);
      }
      if (!inOffice && targetsOffice && !["office/Office", "office/layout"].includes(module)) {
        violations.officeInbound.push(edge);
      }
      if (file.startsWith("components/") && relative && (
        ["App", "Tour", "Terminals"].includes(module)
        || (module === "backend" && !typeOnly) || (/^(screens|hooks)(\/|$)/.test(module) && module !== "hooks/useT")
      )) {
        violations.components.push(edge);
      }
      if (file.startsWith("screens/") && relative) {
        const screen = file.split("/")[1];
        const targetScreen = module.startsWith("screens/") ? module.split("/")[1] : undefined;
        if (module === "App" || (!inShell && targetScreen && targetScreen !== screen
          && !(screen === "newroom" && targetScreen === "team"))) {
          screenViolations.push(edge);
        }
      }
      if (targetsShell && !inShell && /^(screens|components|hooks)\//.test(file)) {
        shellViolations.push(edge);
      }
    }
  }
});

it("앱 소스의 계층 의존 방향을 지킨다", () => {
  expect(edges).toBeGreaterThan(50);
  expect(violations).toEqual({ tauri: [], logic: [], officeOutbound: [], officeInbound: [], components: [] });
});

it("화면은 App이나 다른 화면을 가져오지 않는다 (껍데기와 새 방의 팀 구성 제외)", () => {
  expect(screenViolations).toEqual([]);
});

it("훅은 App이나 화면, 공통 UI를 가져오지 않는다", () => {
  expect(hookViolations).toEqual([]);
});

it("화면, 공통 UI, 훅은 껍데기를 가져오지 않는다", () => {
  expect(shellViolations).toEqual([]);
});
