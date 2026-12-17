// npm ci 후 실행한다. 배포 대상 세 곳의 일반 의존성을 합쳐 앱에서 오프라인으로 읽는다.
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

process.chdir(fileURLToPath(new URL("..", import.meta.url)));
const json = file => JSON.parse(readFileSync(file, "utf8"));
const entries = new Map();
const texts = [];
function add(name, version, license, url, files) {
  if (!license || !files.length || files.some(text => !text.trim() || text.includes("\ufffd"))) {
    throw new Error(`${name} ${version} 라이선스 확인 필요`);
  }
  const notices = files.map(text => {
    const normalized = text.replace(/\r\n/g, "\n").trim();
    const index = texts.indexOf(normalized);
    return index < 0 ? texts.push(normalized) - 1 : index;
  });
  entries.set(url, { name, version, license, url, notices });
}
function local(dir) {
  return readdirSync(dir, { withFileTypes: true })
    .filter(f => f.isFile() && /^(licen[sc]e|copying|copyright|notice|third.party)($|[._-])/i.test(f.name))
    .map(f => f.name).sort().map(file => readFileSync(join(dir, file), "utf8"));
}

for (const [dir, pkg] of Object.entries(json("package-lock.json").packages)) {
  if (!dir || pkg.dev) continue;
  const { name, version, license } = json(join(dir, "package.json"));
  if (version !== pkg.version) throw new Error(`${dir} 버전 불일치`);
  add(name, version, license, `https://www.npmjs.com/package/${name}/v/${version}`, local(dir));
}

// 원문을 패키지에서 생략한 경우에만 해당 판의 저장소 또는 표준 원문을 읽는다.
const remote = new Map();
async function original(url) {
  if (!remote.has(url)) {
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new Error(`${url} ${res.status}`);
    remote.set(url, await res.text());
  }
  return remote.get(url);
}
async function missing(pkg, dir) {
  if (pkg.name === "selectors" && pkg.license === "MPL-2.0") {
    return [await original("https://www.mozilla.org/media/MPL/2.0/index.815ca599c9df.txt")];
  }
  const files = {
    "dropbox/rust-alloc-no-stdlib": ["LICENSE"],
    "h4llow3En/mac-notification-sys": ["LICENSE-MIT", "LICENSE-Apache"],
    "madsmtm/objc2": ["LICENSE.md"],
    "wravery/webview2-rs": ["LICENSE"],
  };
  const repo = pkg.repository?.replace(/^https:\/\/github.com\//, "");
  if (!Object.hasOwn(files, repo)) return [];
  const sha = json(join(dir, ".cargo_vcs_info.json")).git.sha1;
  return Promise.all(files[repo].map(file => original(`https://raw.githubusercontent.com/${repo}/${sha}/${file}`)));
}

const cargo = (...args) => execFileSync("cargo", [...args, "--locked"], {
  cwd: "src-tauri", encoding: "utf8", maxBuffer: 64 << 20,
});
const crates = new Map();
const needed = new Set();
for (const target of ["aarch64-apple-darwin", "x86_64-apple-darwin", "x86_64-pc-windows-msvc"]) {
  for (const p of JSON.parse(cargo("metadata", "--format-version=1", "--filter-platform", target)).packages) {
    crates.set(`${p.name} v${p.version}`, p);
  }
  for (const line of cargo("tree", "--target", target, "-e", "normal", "--prefix", "none").trim().split("\n").slice(1)) {
    needed.add(line.split(" ").slice(0, 2).join(" "));
  }
}
for (const id of [...needed].sort()) {
  const pkg = crates.get(id);
  if (!pkg) throw new Error(id);
  const { name, version, license, manifest_path } = pkg;
  const dir = dirname(manifest_path);
  // bundled 기능으로 함께 빌드하는 SQLite의 고지는 바인딩의 MIT 고지와 별개다.
  if (name === "libsqlite3-sys") {
    const header = readFileSync(join(dir, "sqlite3/sqlite3.h"), "utf8");
    const sqlite = header.match(/#define SQLITE_VERSION\s+"([\d.]+)"/)[1];
    const notice = header.split("**********")[0].replace(/^\/\*|^\*\* ?/gm, "");
    add("SQLite", sqlite, "Public domain", "https://www.sqlite.org/copyright.html", [notice]);
  }
  const files = local(dir);
  add(name, version, license, `https://crates.io/crates/${name}/${version}`, files.length ? files : await missing(pkg, dir));
}

const ocu = "https://raw.githubusercontent.com/iFurySt/open-computer-use/v1.1.7/";
add("Open Computer Use", "1.1.7", "MIT", "https://github.com/iFurySt/open-computer-use/releases/tag/v1.1.7",
  [await original(ocu + "LICENSE"), await original(ocu + "THIRD_PARTY_NOTICES.md")]);
add("Go runtime", "1.26.1", "BSD-3-Clause", "https://github.com/golang/go/tree/go1.26.1",
  [await original("https://raw.githubusercontent.com/golang/go/go1.26.1/LICENSE")]);

const packages = [...entries.values()].sort((a, b) => a.name.localeCompare(b.name, "en") || a.version.localeCompare(b.version, "en"));
writeFileSync("src/notices.json", JSON.stringify({ packages, texts }, null, 2) + "\n");
console.log(`${packages.length} packages, ${texts.length} notices`);
