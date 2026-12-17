// 릴리스에는 고정된 공식 배포본만 포함한다. macOS는 내부 서명이 보존된 원본 zip을 쓴다.
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const mac = process.argv[2] === "mac";
if (!mac && process.argv[2] !== "windows") throw new Error("ocu.mjs mac | windows");
const dir = fileURLToPath(new URL("../src-tauri/target/ocu/", import.meta.url));
mkdirSync(dir, { recursive: true });
const name = mac ? "Open-Computer-Use-1.1.7-macOS-universal.app.zip" : "open-computer-use-cli-1.1.7-windows-amd64.zip";
const hash = mac ? "2a1fb4b2741dec27922f7df4b72aa84c14d8c0173fcd84497177e2d842288cbb" : "859ff90351a7b3b63f4d999121311f8bc1022ece61fdd989ad3a7514865a3cf0";
const input = join(process.argv[3] ?? dir, name);
if (!existsSync(input) && !process.argv[3]) {
  execFileSync("curl", ["--fail", "--silent", "--show-error", "--location", "--proto", "=https",
    "--max-time", "180", "--remove-on-error", "-o", input, "https://github.com/iFurySt/open-computer-use/releases/download/v1.1.7/" + name]);
}
const sha = data => createHash("sha256").update(data).digest("hex");
const zip = readFileSync(input);
if (sha(zip) !== hash) throw new Error(name + " SHA256");
const file = mac ? "mac.zip" : "open-computer-use.exe";
const tar = process.platform === "win32" ? join(process.env.SystemRoot, "System32", "tar.exe") : "/usr/bin/tar";
const payload = mac ? zip : execFileSync(tar, ["-xOf", input, file], { maxBuffer: 10_000_000 });
if (!mac && sha(payload) !== "76a8a23371dd23c3c572233e1c7594c7e543d02aa219090afa3e9322eebaf3f9") throw new Error(file + " SHA256");
writeFileSync(join(dir, file), payload);
writeFileSync(join(dir, process.argv[2] + ".json"), JSON.stringify({bundle: {resources: {["target/ocu/" + file]: "ocu/" + file}}}));
