import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { helperFor } from "./tauri.mjs";

test("직접 빌드와 크로스 빌드에 대상 OS의 컴퓨터 사용 도우미를 넣는다", () => {
  assert.equal(helperFor(["build", "--bundles", "nsis"], "win32"), "windows");
  assert.equal(helperFor(["build", "--bundles", "app"], "darwin"), "mac");
  assert.equal(helperFor(["build", "--target", "x86_64-pc-windows-msvc"], "darwin"), "windows");
  assert.equal(helperFor(["bundle", "--target=universal-apple-darwin"], "darwin"), "mac");
  assert.equal(helperFor(["build", "-t", "x86_64-unknown-linux-gnu"], "darwin"), undefined);
  for (const args of [["dev"], ["build", "--help"], ["build", "--no-bundle"]]) {
    assert.equal(helperFor(args, "win32"), undefined);
  }
});

test("해시가 다른 압축 파일은 도우미를 꺼내기 전에 거절한다", t => {
  const dir = mkdtempSync(join(tmpdir(), "office-ocu-"));
  t.after(() => rmSync(dir, {recursive: true}));
  const script = fileURLToPath(new URL("ocu.mjs", import.meta.url));
  for (const [platform, name] of [
    ["mac", "Open-Computer-Use-1.1.7-macOS-universal.app.zip"],
    ["windows", "open-computer-use-cli-1.1.7-windows-amd64.zip"],
  ]) {
    writeFileSync(join(dir, name), "invalid archive");
    const result = spawnSync(process.execPath, [script, platform, dir], {encoding: "utf8"});
    assert.equal(result.status, 1);
    assert.ok(result.stderr.includes(name + " SHA256"));
  }
});
