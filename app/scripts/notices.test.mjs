import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = file => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const { packages, texts } = JSON.parse(read("src/notices.json"));

test("오픈소스 항목마다 출처와 원문이 있고 같은 출처를 반복하지 않는다", () => {
  assert.equal(new Set(packages.map(p => p.url)).size, packages.length);
  for (const p of packages) {
    assert.ok(p.name && p.version && p.license && p.notices.length, p.name);
    assert.equal(new URL(p.url).protocol, "https:");
    for (const id of p.notices) assert.ok(texts[id]?.trim(), p.name);
  }
  for (const name of ["react", "tauri", "SQLite", "webview2-com", "mac-notification-sys", "Open Computer Use", "Go runtime"]) {
    assert.ok(packages.some(p => p.name === name), name);
  }
});

test("오픈소스 목록의 버전이 npm과 Cargo 잠금 파일에 맞는다", () => {
  const expected = new Set();
  for (const [dir, p] of Object.entries(JSON.parse(read("package-lock.json")).packages)) {
    if (dir && !p.dev) expected.add(dir.split("node_modules/").at(-1) + "@" + p.version);
  }
  const cargo = read("src-tauri/Cargo.lock").replaceAll("\r\n", "\n");
  const actual = new Set();
  for (const p of packages) {
    if (p.url.startsWith("https://www.npmjs.com/")) actual.add(p.name + "@" + p.version);
    if (p.url.startsWith("https://crates.io/")) {
      assert.ok(cargo.includes(`name = "${p.name}"\nversion = "${p.version}"`), p.name + " 버전 변경. npm run notices");
    }
  }
  assert.deepEqual(actual, expected, "npm run notices로 목록을 갱신하세요.");
});
