#!/usr/bin/env node
// 앱의 판을 다룬다. 규칙은 docs/배포.md "판 규칙".
//   node scripts/version.mjs                    지금 판을 보이고, 네 곳의 판이 같은지 본다(다르면 실패)
//   node scripts/version.mjs patch|minor|major  판을 올린다
//   node scripts/version.mjs 1.2.3              그 판으로 맞춘다(지금보다 커야 한다)
//   node scripts/version.mjs check <mac|windows>  배포 빌드 전 검사: 판이 같고, 작업 트리가 깨끗하고, 그 판의 릴리스에 이 파일이 아직 없다
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const APP = join(dirname(fileURLToPath(import.meta.url)), "..");
const REPO = "cheng80/agent-office-releases";
/** 릴리스에 올리는 파일. 이름에 판을 넣지 않는다. */
export const ASSET = { mac: "Agent-Office-mac.dmg", windows: "Agent-Office-windows-setup.exe" };
const FILES = {
  // 맨 위의 판만. scripts의 "version" 명령과 헷갈리지 않게 들여쓰기 두 칸으로 찾는다.
  "package.json": [/(\n  "version":\s*")([^"]+)(")/],
  "package-lock.json": [/("name":\s*"agents-office",\s*"version":\s*")([^"]+)(")/g],
  "src-tauri/Cargo.toml": [/(\[package\][^[]*?\nversion\s*=\s*")([^"]+)(")/],
  "src-tauri/Cargo.lock": [/(name = "agents-office"\nversion = ")([^"]+)(")/],
};
const read = (f) => readFileSync(join(APP, f), "utf8");
const fail = (msg) => { console.error(`실패: ${msg}`); process.exit(1); };
const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;

function versions() {
  return Object.fromEntries(Object.entries(FILES).map(([f, [re]]) => [f, [...read(f).matchAll(new RegExp(re.source, "g"))].map((m) => m[2])]));
}
function current() {
  const all = versions();
  const seen = new Set(Object.values(all).flat());
  if (seen.size !== 1 || Object.values(all).some((v) => v.length === 0)) fail(`판이 서로 다르다: ${JSON.stringify(all)}`);
  const v = [...seen][0];
  if (!SEMVER.test(v)) fail(`판의 모양이 x.y.z가 아니다: ${v}`);
  return v;
}
const cmp = (a, b) => { const x = a.match(SEMVER).slice(1).map(Number), y = b.match(SEMVER).slice(1).map(Number); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; };
function next(v, how) {
  const [maj, min, pat] = v.match(SEMVER).slice(1).map(Number);
  if (how === "patch") return `${maj}.${min}.${pat + 1}`;
  if (how === "minor") return `${maj}.${min + 1}.0`;
  if (how === "major") return `${maj + 1}.0.0`;
  if (!SEMVER.test(how)) fail(`patch, minor, major 또는 x.y.z: ${how}`);
  if (cmp(how, v) <= 0) fail(`새 판 ${how}가 지금 판 ${v}보다 커야 한다`);
  return how;
}

const [cmd, arg] = process.argv.slice(2);
const v = current();
if (!cmd) {
  console.log(v);
} else if (cmd === "check") {
  if (!ASSET[arg]) fail("check mac 또는 check windows");
  const dirty = execFileSync("git", ["status", "--porcelain"], { cwd: APP, encoding: "utf8" }).trim();
  if (dirty) fail(`커밋하지 않은 변경이 있다. 배포판은 커밋 하나와 맞아야 한다:\n${dirty}`);
  let assets = [];
  try {
    assets = JSON.parse(execFileSync("gh", ["release", "view", `v${v}`, "--repo", REPO, "--json", "assets"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })).assets.map((a) => a.name);
  } catch {
    // 그 판의 릴리스가 아직 없다.
  }
  if (assets.includes(ASSET[arg])) fail(`v${v} 릴리스에 ${ASSET[arg]}가 이미 있다. 올린 판은 덮어쓰지 않는다. 판을 올린다: npm run version -- patch`);
  console.log(`OK: v${v}, ${ASSET[arg]}는 아직 올리지 않았다`);
} else {
  const to = next(v, cmd);
  for (const [f, [re]] of Object.entries(FILES)) writeFileSync(join(APP, f), read(f).replace(new RegExp(re.source, re.flags.includes("g") ? "g" : ""), `$1${to}$3`));
  if (current() !== to) fail("판을 바꾸지 못한 파일이 있다");
  console.log(`${v} → ${to}`);
}
