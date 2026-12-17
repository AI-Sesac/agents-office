// 로컬 번들과 정식 배포가 같은 도우미를 포함하도록 한 곳에서 준비한다.
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { run } from "@tauri-apps/cli";

export function helperFor(args, host = process.platform) {
  if (!["build", "bundle"].includes(args[0])) return;
  const options = args.slice(1, args.includes("--") ? args.indexOf("--") : undefined);
  if (options.some(a => ["--no-bundle", "--help", "-h"].includes(a))) return;
  const i = options.findIndex(a => a === "-t" || a === "--target");
  const target = i >= 0 ? options[i + 1] : options.find(a => a.startsWith("--target="))?.split("=")[1];
  if (target ? target.endsWith("-apple-darwin") : host === "darwin") return "mac";
  if (target ? target.includes("-windows-") : host === "win32") return "windows";
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const platform = helperFor(args);
  if (platform) {
    execFileSync(process.execPath, [fileURLToPath(new URL("ocu.mjs", import.meta.url)), platform], { stdio: "inherit" });
    args.splice(1, 0, "--config", "src-tauri/target/ocu/" + platform + ".json");
  }
  await run(args, "npm run tauri");
}
