import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { manifestOf, verify } from "./update.mjs";

const APP = fileURLToPath(new URL("../", import.meta.url));
const version = JSON.parse(readFileSync(join(APP, "package.json"), "utf8")).version;
const password = "-test only password";
const releaseUrl = `https://github.com/cheng80/agent-office-releases/releases/download/v${version}`;
const mac = "Agent-Office-mac.app.tar.gz";
const windows = "Agent-Office-windows-setup.exe";
let dir, file, key, pubkey, otherPubkey, signature;

function signer(...args) {
  const env = { ...process.env, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password };
  delete env.TAURI_SIGNING_PRIVATE_KEY;
  delete env.TAURI_SIGNING_PRIVATE_KEY_PATH;
  execFileSync("npx", ["--logs-max=0", "--loglevel=silent", "--no-install", "tauri", "signer", ...args], { cwd: APP, stdio: "pipe", env });
}

function sign(file, signedVersion) {
  signer("sign", "-f", key, "--app-version", signedVersion, file);
  return readFileSync(`${file}.sig`, "utf8");
}

before(() => {
  dir = mkdtempSync(join(tmpdir(), "agent-office-update-"));
  key = join(dir, "test.key");
  const otherKey = join(dir, "other.key");
  signer("generate", "-w", key, "--ci", `-p=${password}`);
  signer("generate", "-w", otherKey, "--ci", `-p=${password}`);
  pubkey = readFileSync(`${key}.pub`, "utf8");
  otherPubkey = readFileSync(`${otherKey}.pub`, "utf8");
  file = join(dir, "payload");
  writeFileSync(file, "payload");
  signature = sign(file, version);
});

after(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test("Tauri 서명과 trusted comment의 판을 확인한다", async () => {
  assert.equal(await verify(file, signature, pubkey), true);
  const comment = Buffer.from(signature, "base64").toString("utf8").split("\n")[2];
  assert.ok(comment.startsWith("trusted comment: "));
  assert.ok(comment.split("\t").includes(`version:${version}`));
});

test("한 바이트 바뀐 파일의 서명을 거절한다", async () => {
  const changed = join(dir, "changed");
  writeFileSync(changed, "Payload");
  assert.equal(await verify(changed, signature, pubkey), false);
});

test("다른 공개 키의 서명을 거절한다", async () => {
  assert.equal(await verify(file, signature, otherPubkey), false);
});

test("trusted comment의 판만 바꾼 서명을 거절한다", async () => {
  const decoded = Buffer.from(signature, "base64").toString("utf8");
  const changed = Buffer.from(decoded.replace(`\tversion:${version}`, "\tversion:99.0.0")).toString("base64");
  assert.notEqual(changed, signature);
  assert.equal(await verify(file, changed, pubkey), false);
});

test("목록의 플랫폼, 고정 주소, 서명, RFC 3339 날짜를 확인한다", () => {
  const data = manifestOf(version, "변경 사항", { mac: signature, windows: "windows-signature" });
  assert.equal(data.version, version);
  assert.equal(data.notes, "변경 사항");
  assert.deepEqual(data.platforms, {
    "darwin-aarch64": { signature, url: `${releaseUrl}/${mac}` },
    "darwin-x86_64": { signature, url: `${releaseUrl}/${mac}` },
    "windows-x86_64": { signature: "windows-signature", url: `${releaseUrl}/${windows}` },
  });
  assert.match(data.pub_date, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
  assert.equal(new Date(data.pub_date).toISOString(), data.pub_date);
});

test("manifest는 서명 판 불일치 시 목록을 보존하고 검사가 맞으면 목록을 쓴다", () => {
  const app = join(dir, "app");
  const out = join(app, "src-tauri/target/release-files");
  const docs = join(dir, "docs/릴리스");
  const contents = join(dir, "Agent Office.app/Contents");
  for (const path of [out, docs, contents, join(app, "scripts")]) mkdirSync(path, { recursive: true });
  for (const path of ["package.json", "package-lock.json", "src-tauri/Cargo.toml", "src-tauri/Cargo.lock", "scripts/version.mjs", "scripts/update.mjs"]) {
    copyFileSync(join(APP, path), join(app, path));
  }
  writeFileSync(join(app, "src-tauri/tauri.conf.json"), JSON.stringify({ plugins: { updater: { pubkey } } }));
  symlinkSync(join(APP, "node_modules"), join(app, "node_modules"), "junction");
  writeFileSync(join(docs, `v${version}.md`), "변경 사항");

  const archive = join(out, mac);
  const exe = join(out, windows);
  const json = join(out, "latest.json");
  const buildArchive = (bundleVersion) => {
    writeFileSync(join(contents, "Info.plist"), `<?xml version="1.0"?><plist version="1.0"><dict><key>CFBundleShortVersionString</key><string>${bundleVersion}</string></dict></plist>`);
    execFileSync("tar", ["-czf", archive, "-C", dir, "Agent Office.app"]);
  };
  const update = (args, signingPassword = password) => spawnSync(process.execPath, ["scripts/update.mjs", ...args], {
    cwd: app,
    encoding: "utf8",
    env: { ...process.env, TAURI_SIGNING_PRIVATE_KEY_PATH: key, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: signingPassword },
  });
  buildArchive("99.0.0");
  sign(archive, version);
  writeFileSync(exe, "설치 파일");
  sign(exe, "99.0.0");
  writeFileSync(json, "기존 목록");

  const badSignatureVersion = update(["manifest"]);
  assert.equal(badSignatureVersion.status, 1);
  assert.match(badSignatureVersion.stderr, /서명의 판이/);
  assert.equal(readFileSync(json, "utf8"), "기존 목록");

  // plutil은 맥 배포 도구다.
  if (process.platform !== "darwin") return;
  const wrongPassword = "-wrong test password";
  const rejected = update(["sign", "windows"], wrongPassword);
  assert.equal(rejected.status, 1);
  assert.match(rejected.stderr, /서명 비밀번호가 틀렸다/);
  assert.ok(!(rejected.stdout + rejected.stderr).includes(wrongPassword));
  const signed = update(["sign", "windows"]);
  assert.equal(signed.status, 0, signed.stderr);
  const winSig = readFileSync(`${exe}.sig`, "utf8");
  const badBundleVersion = update(["manifest"]);
  assert.equal(badBundleVersion.status, 1);
  assert.match(badBundleVersion.stderr, /맥 묶음의 판이/);
  assert.equal(readFileSync(json, "utf8"), "기존 목록");

  buildArchive(version);
  const macSig = sign(archive, version);
  const result = update(["manifest"]);
  assert.equal(result.status, 0, result.stderr);
  const data = JSON.parse(readFileSync(json, "utf8"));
  assert.deepEqual(data, { ...manifestOf(version, "변경 사항", { mac: macSig, windows: winSig }), pub_date: data.pub_date });

  const url = `data:application/json,${encodeURIComponent(JSON.stringify(data))}`;
  const checked = update(["check", url, version]);
  assert.equal(checked.status, 0, checked.stderr);
  const wrongVersion = update(["check", url, "99.0.0"]);
  assert.equal(wrongVersion.status, 1);
  assert.match(wrongVersion.stderr, /latest.json의 판이/);

  delete data.platforms["darwin-x86_64"].signature;
  const missingSignature = update(["check", `data:application/json,${encodeURIComponent(JSON.stringify(data))}`]);
  assert.equal(missingSignature.status, 1);
  assert.match(missingSignature.stderr, /darwin-x86_64의 주소 또는 서명이 없다/);
});
