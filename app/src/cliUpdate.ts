import type { Backend } from "./backend";
import { AI_CMD, type Ai } from "./roles";

const STARTUP_KEY = "office.cli-update.startup";
export const savedCliStartup = () => localStorage.getItem(STARTUP_KEY) !== "off";
export const saveCliStartup = (on: boolean) => {
  if (on) localStorage.removeItem(STARTUP_KEY);
  else localStorage.setItem(STARTUP_KEY, "off");
};

type Phase = "checking" | "missing" | "current" | "newer" | "available" | "manual" | "failed";
export type CliVersion = { phase: Phase; current?: string; latest?: string; path?: string; resolved?: string };
export type UpdateResult = "updated" | "unchanged" | "failed" | "busy" | "changed" | "accountBusy" | "timedOut";

const activeUpdates = new WeakMap<Backend, Map<Ai, Promise<void>>>();
const noUpdates: ReadonlyMap<Ai, Promise<void>> = new Map();
export const pendingCliUpdates = (backend: Backend): ReadonlyMap<Ai, Promise<void>> =>
  activeUpdates.get(backend) ?? noUpdates;
const VERSION = /\bv?(\d+\.\d+\.\d+(?:-[\da-zA-Z.-]+)?)(?:\+[\da-zA-Z.-]+)?\b/;

function newer(latest: string, current: string): boolean {
  const parts = (version: string) => version.split("-")[0].split(".").map(Number);
  const before = parts(current);
  const delta = parts(latest).map((part, i) => part - before[i]).find(Boolean);
  return delta !== undefined ? delta > 0 : current.includes("-") && !latest.includes("-");
}

export function listsUpdate(help: string): boolean {
  let commands = false;
  for (const line of help.split(/\r?\n/)) {
    if (/^\s*(?:available\s+)?(?:sub)?commands:\s*$/i.test(line)) commands = true;
    else if (/^\S|^\s*[\w ]+:\s*$/.test(line)) commands = false;
    else if (commands && /^[ \t]+update(?:\|[\w-]+)*(?:[ \t]+|$)/.test(line)) return true;
  }
  return false;
}

export function desktopCli(path: string): boolean {
  return /(?:^|\/)(?:[^/]+\.app|windowsapps|anthropicclaude)(?:\/|$)|\/claude\/claude-code\//i.test(path.replaceAll("\\", "/"));
}

async function cli(backend: Backend, cmd: string, arg: "--version" | "--help" | "update", ai?: Ai): Promise<string> {
  const runId = `${arg === "update" ? "cli-update" : "status-cli"}-${crypto.randomUUID()}`;
  let text = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;
  const run = backend.runCli({ runId, cmd, args: [arg], prompt: "", streamStderr: arg !== "update" }, (line) => {
    if (arg !== "update" && text.length < 65536) text += line + "\n";
  });
  if (ai) {
    const running = activeUpdates.get(backend) ?? new Map();
    activeUpdates.set(backend, running);
    const clear = () => { running.delete(ai); };
    running.set(ai, run.then(clear, clear));
  }
  try {
    await Promise.race([run, new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        void backend.cancel(runId).catch(() => {});
        timer = setTimeout(() => reject(new Error("cli timeout")), 1000);
      }, arg === "update" ? 120000 : 10000);
    })]);
    if (timedOut) throw new Error("cli timeout");
    return text;
  } finally {
    clearTimeout(timer);
  }
}

async function readVersion(backend: Backend, cmd: string): Promise<string> {
  const version = (await cli(backend, cmd, "--version")).match(VERSION)?.[1];
  if (!version) throw new Error("invalid CLI version");
  return version;
}

async function inspect(backend: Backend, ai: Ai, readLatest: () => Promise<string | null>): Promise<CliVersion> {
  let current: string | undefined;
  let latest: string | undefined;
  let bundled = false;
  try {
    const cmd = AI_CMD[ai];
    const path = await backend.which(cmd);
    if (!path) return { phase: "missing" };
    bundled = desktopCli(path);
    const release = await readLatest().catch(() => undefined);
    if (release === null) return { phase: "missing" };
    latest = release;
    current = await readVersion(backend, path);
    if (bundled) return { phase: "manual", current, latest };
    if (!latest) return { phase: "failed", current };
    if (!/^\d+\.\d+\.\d+$/.test(latest)) throw new Error("invalid release version");
    if (!newer(latest, current)) return { phase: current === latest ? "current" : "newer", current, latest };
    const resolved = await backend.which(cmd, true);
    if (!resolved) return { phase: "failed", current, latest };
    const supported = /^(?:\/|[a-z]:[\\/]|\\\\)/i.test(path) && !desktopCli(resolved) && listsUpdate(await cli(backend, path, "--help"));
    return { phase: supported ? "available" : "manual", current, latest, path, resolved };
  } catch {
    return { phase: bundled ? "manual" : "failed", current, latest };
  }
}

export async function checkCliVersion(backend: Backend, ai: Ai): Promise<CliVersion> {
  if (activeUpdates.get(backend)?.has(ai)) return { phase: "failed" };
  return inspect(backend, ai, () => backend.latestCliVersion(ai));
}

export async function updateCli(backend: Backend, ai: Ai, offer: CliVersion, isBusy: () => boolean): Promise<{ version: CliVersion; result?: UpdateResult; ran?: boolean }> {
  if (isBusy()) return { version: offer, result: "busy" };
  if (activeUpdates.get(backend)?.has(ai)) return { version: offer, result: "failed" };
  const before = await inspect(backend, ai, async () => offer.latest ?? "");
  if (before.phase === "failed" || before.phase === "missing") {
    return { version: { ...offer, phase: "failed" }, result: "changed" };
  }
  if (before.phase !== "available" || !before.path) return { version: before };
  if (before.current !== offer.current || before.path !== offer.path || before.resolved !== offer.resolved) {
    return { version: { ...before, phase: "failed" }, result: "changed" };
  }
  const cmd = AI_CMD[ai];
  try {
    if (await backend.which(cmd) !== before.path || await backend.which(cmd, true) !== before.resolved) {
      return { version: { ...before, phase: "failed" }, result: "changed" };
    }
  } catch {
    return { version: { ...before, phase: "failed" }, result: "changed" };
  }
  if (isBusy()) return { version: before, result: "busy" };
  if (activeUpdates.get(backend)?.has(ai)) return { version: before, result: "failed" };
  const ok = await cli(backend, before.path, "update", ai).then(() => true, () => false);
  if (activeUpdates.get(backend)?.has(ai)) return { version: before, result: "timedOut", ran: true };
  const version = await inspect(backend, ai, async () => offer.latest ?? "");
  if (!version.current) return { version: { phase: "failed" }, result: "changed", ran: true };
  const result = !ok || !before.current ? "failed"
    : version.current === before.current ? "unchanged"
    : newer(version.current, before.current) ? "updated" : "failed";
  return { version, result, ran: true };
}
