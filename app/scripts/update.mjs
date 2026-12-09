import { execFileSync } from "node:child_process";
import { createHash, createPublicKey, verify as verifyEd25519 } from "node:crypto";
import { createReadStream, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const APP = fileURLToPath(new URL("../", import.meta.url));
const OUT = join(APP, "src-tauri/target/release-files");
const ASSETS = new Map([
  ["mac", "Agent-Office-mac.app.tar.gz"],
  ["windows", "Agent-Office-windows-setup.exe"],
]);
const PLATFORMS = {
  "darwin-aarch64": "mac",
  "darwin-x86_64": "mac",
  "windows-x86_64": "windows",
};
const RELEASES = "https://github.com/cheng80/agent-office-releases/releases/download";
const TRUSTED = "trusted comment: ";
const ED25519_SPKI = Buffer.from("302a300506032b6570032100", "hex");
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });
const run = (cmd, args, options) => execFileSync(cmd, args, {
  cwd: APP, stdio: ["ignore", "pipe", "pipe"], ...options,
});
const current = () => run(process.execPath, ["scripts/version.mjs"]).toString().trim();
const publicKey = () => JSON.parse(readFileSync(join(APP, "src-tauri/tauri.conf.json"), "utf8")).plugins.updater.pubkey;
const readSignature = (file) => readFileSync(`${file}.sig`, "utf8");

function decode64(value) {
  const bytes = Buffer.from(value, "base64");
  if (bytes.toString("base64") !== value) throw new Error("base64 형식이 잘못됐다");
  return bytes;
}

function signatureLines(signature) {
  return utf8.decode(decode64(signature)).split(/\r?\n/);
}

export async function verify(file, sigBase64, pubkeyBase64) {
  try {
    const [, rawSig, comment, rawGlobal] = signatureLines(sigBase64);
    const [, rawKey] = utf8.decode(decode64(pubkeyBase64)).split(/\r?\n/);
    const envelope = decode64(rawSig);
    const publicEnvelope = decode64(rawKey);
    const global = decode64(rawGlobal);
    if (envelope.length !== 74 || envelope.subarray(0, 2).toString() !== "ED" ||
        publicEnvelope.length !== 42 || publicEnvelope.subarray(0, 2).toString() !== "Ed" ||
        !envelope.subarray(2, 10).equals(publicEnvelope.subarray(2, 10)) ||
        global.length !== 64 || !comment.startsWith(TRUSTED)) return false;

    const key = createPublicKey({
      key: Buffer.concat([ED25519_SPKI, publicEnvelope.subarray(10)]),
      format: "der", type: "spki",
    });
    const signature = envelope.subarray(10);
    const trusted = Buffer.from(comment.slice(TRUSTED.length));
    if (!verifyEd25519(null, Buffer.concat([signature, trusted]), key, global)) return false;

    const hash = createHash("blake2b512");
    for await (const chunk of createReadStream(file)) hash.update(chunk);
    return verifyEd25519(null, hash.digest(), key, signature);
  } catch {
    return false;
  }
}

export function manifestOf(version, notes, sigs) {
  const platforms = Object.fromEntries(Object.entries(PLATFORMS).map(([platform, os]) => [
    platform, { signature: sigs[os], url: `${RELEASES}/v${version}/${ASSETS.get(os)}` },
  ]));
  return { version, notes, pub_date: new Date().toISOString(), platforms };
}

async function sign(os) {
  if (!ASSETS.has(os)) throw new Error("sign mac 또는 sign windows");
  const file = join(OUT, ASSETS.get(os));
  const key = process.env.TAURI_SIGNING_PRIVATE_KEY_PATH || join(homedir(), ".tauri/agent-office-updater.key");
  const version = current();
  const pubkey = publicKey();
  let password = process.env.TAURI_SIGNING_PRIVATE_KEY_PASSWORD;
  if (password === undefined) {
    try {
      password = run("security", ["find-generic-password", "-s", "agent-office-updater", "-w"])
        .toString().replace(/\r?\n$/, "");
    } catch {
      throw new Error("키체인에서 업데이터 서명 비밀번호를 읽지 못했다");
    }
  }
  try {
    const env = { ...process.env, TAURI_SIGNING_PRIVATE_KEY_PASSWORD: password };
    delete env.TAURI_SIGNING_PRIVATE_KEY;
    run("npx", ["--logs-max=0", "--loglevel=silent", "--no-install", "tauri", "signer", "sign", "-f", key, "--app-version", version, file], {
      stdio: ["ignore", "ignore", "pipe"],
      env,
    });
  } catch (error) {
    const stderr = error.stderr?.toString() ?? "";
    if (stderr.includes("incorrect updater private key password")) {
      throw new Error("업데이터 서명 비밀번호가 틀렸다");
    }
    if (stderr.includes("failed to read private key file")) {
      throw new Error("업데이터 서명 키 파일을 읽지 못했다");
    }
    throw new Error(`${ASSETS.get(os)} 서명에 실패했다`);
  }
  if (!await verify(file, readSignature(file), pubkey)) throw new Error(`${ASSETS.get(os)} 서명이 올바르지 않다`);
}

async function manifest() {
  const version = current();
  const pubkey = publicKey();
  const sigs = {};
  for (const [os, asset] of ASSETS) {
    const file = join(OUT, asset);
    const signature = readSignature(file);
    if (!await verify(file, signature, pubkey)) throw new Error(`${asset} 서명이 올바르지 않다`);
    const signedVersion = signatureLines(signature)[2].slice(TRUSTED.length).split("\t")
      .find((field) => field.startsWith("version:"))?.slice("version:".length);
    if (signedVersion !== version) throw new Error(`${asset} 서명의 판이 v${version}과 다르다`);
    sigs[os] = signature;
  }

  const plist = run("tar", ["-xzOf", join(OUT, ASSETS.get("mac")), "Agent Office.app/Contents/Info.plist"]);
  const bundleVersion = run("plutil", ["-extract", "CFBundleShortVersionString", "raw", "-"], { input: plist, stdio: "pipe" });
  if (bundleVersion.toString().trim() !== version) throw new Error(`맥 묶음의 판이 v${version}과 다르다`);

  const notes = readFileSync(join(APP, `../docs/릴리스/v${version}.md`), "utf8");
  writeFileSync(join(OUT, "latest.json"), JSON.stringify(manifestOf(version, notes, sigs), null, 2) + "\n");
}

async function check(url, version = current()) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`latest.json을 받지 못했다 (HTTP ${response.status})`);
  const data = await response.json();
  if (data?.version !== version) throw new Error(`latest.json의 판이 v${version}과 다르다`);
  for (const platform of Object.keys(PLATFORMS)) {
    const entry = data.platforms?.[platform];
    if (![entry?.url, entry?.signature].every((value) => typeof value === "string" && value.trim())) {
      throw new Error(`latest.json에 ${platform}의 주소 또는 서명이 없다`);
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [command, arg, version] = process.argv.slice(2);
  try {
    if (command === "sign") await sign(arg);
    else if (command === "manifest") await manifest();
    else if (command === "check" && arg) await check(arg, version);
    else throw new Error("sign <mac|windows>, manifest 또는 check <URL> [판]");
  } catch (error) {
    console.error(`실패: ${error.message}`);
    process.exitCode = 1;
  }
}
