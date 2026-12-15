import { describe, expect, it, vi } from "vitest";
import type { Backend, Run } from "./backend";
import { checkCliVersion, desktopCli, listsUpdate, pendingCliUpdates, updateCli } from "./cliUpdate";
import { loadCatalog } from "./models";
import { checkAll } from "./status";

function fixture(help = "Commands:\n  update  Install a new release") {
  let version = "1.9.0";
  const runCli = vi.fn(async (run: Run, line: (text: string) => void) => {
    if (run.args[0] === "--help") line(help);
    if (run.args[0] === "--version") line(`codex-cli ${version}`);
    if (run.args[0] === "update") version = "2.0.0";
  });
  const which = vi.fn(async (_cmd: string, resolve?: boolean): Promise<string> => resolve ? "/opt/codex/codex" : "/usr/local/bin/codex");
  const backend = { which, runCli, latestCliVersion: async () => "2.0.0" } as unknown as Backend;
  const commands = () => runCli.mock.calls.map(([run]) => run.args[0]);
  return { backend, which, commands };
}

describe("AI CLI updates", () => {
  it.each(["Commands:", "Available Commands:", "Available subcommands:"])("recognizes %s", (heading) => {
    expect(listsUpdate(`${heading}\n  update|upgrade [options]  Update the CLI\n\nOptions:\n  --no-update`)).toBe(true);
  });

  it("rejects options, examples, and other command names", () => {
    expect(listsUpdate("Commands:\n  update-status   Print status\nOptions:\n  update  A value")).toBe(false);
    expect(listsUpdate("Examples:\n  update  Start a chat")).toBe(false);
  });

  it.each([
    "/Applications/ChatGPT.app/Contents/Resources/codex-cli/bin/codex",
    "/Users/me/Library/Application Support/Claude/claude-code/2.0/claude",
    "C:\\Users\\me\\AppData\\Roaming\\Claude\\claude-code\\2.0\\claude.exe",
    "C:\\Program Files\\WindowsApps\\OpenAI.Codex_2\\app\\resources\\codex.exe",
  ])("protects %s", (path) => expect(desktopCli(path)).toBe(true));

  it("only runs update on request and rereads the installed version", async () => {
    const { backend, commands } = fixture();
    const offer = await checkCliVersion(backend, "codex");
    expect(offer).toMatchObject({ phase: "available", current: "1.9.0", latest: "2.0.0" });
    expect(commands()).not.toContain("update");
    expect(await updateCli(backend, "codex", offer, () => false)).toMatchObject({
      result: "updated", version: { phase: "current", current: "2.0.0" },
    });
    expect(commands().slice(-2)).toEqual(["update", "--version"]);
  });

  it("blocks a bundled target even if PATH contains a standalone-looking link", async () => {
    const { backend, which, commands } = fixture();
    which.mockImplementation(async (_, resolve) => resolve ? "/Applications/ChatGPT.app/Contents/Resources/bin/codex" : "/usr/local/bin/codex");
    expect(await checkCliVersion(backend, "codex")).toMatchObject({ phase: "manual" });
    expect(commands()).toEqual(["--version"]);
  });

  it("recognizes a WindowsApps CLI even when canonicalization is denied", async () => {
    const { backend, which, commands } = fixture();
    which.mockImplementation(async (_, resolve) => {
      if (resolve) throw new Error("access denied");
      return "C:\\Program Files\\WindowsApps\\OpenAI.Codex_2\\app\\resources\\codex.exe";
    });
    expect(await checkCliVersion(backend, "codex")).toMatchObject({ phase: "manual" });
    expect(which).not.toHaveBeenCalledWith("codex", true);
    expect(commands()).toEqual(["--version"]);
  });

  it("cancels a timed-out update and prevents overlap only for that AI", async () => {
    const { backend } = fixture();
    const offer = await checkCliVersion(backend, "codex");
    const run = backend.runCli;
    let finish = () => {};
    const runWithTimeout = vi.fn(async (request: Run, output: (line: string) => void) => {
      if (request.args[0] === "update" && request.cmd.endsWith("/codex")) {
        return new Promise<void>((resolve) => { finish = resolve; });
      }
      if (request.cmd === "agy" && request.args[0] === "models") output("gemini-4-hydrogen\tHydrogen");
      if (request.cmd === "claude" && request.args.join(" ") === "auth status") output('{"loggedIn":true}');
      return run(request, output);
    });
    backend.runCli = runWithTimeout;
    backend.cancel = vi.fn(async () => true);
    vi.useFakeTimers();
    try {
      const updating = updateCli(backend, "codex", offer, () => false);
      await vi.advanceTimersByTimeAsync(121000);
      expect(await updating).toMatchObject({ result: "timedOut" });
      expect(backend.cancel).toHaveBeenCalledWith(expect.stringMatching(/^cli-update-/));
      expect(await updateCli(backend, "codex", offer, () => false)).toMatchObject({ result: "failed" });

      const pending = pendingCliUpdates(backend);
      expect([...pending.keys()]).toEqual(["codex"]);
      runWithTimeout.mockClear();
      const statuses = await checkAll(backend, undefined, { codex: "login" });
      expect(statuses).toEqual({ claude: "ok", codex: "login", gemini: "ok" });
      const previous = [{ id: "gpt-6-sol", name: "Sol" }];
      const catalog = await loadCatalog(backend, { codex: previous });
      expect(catalog.codex).toBe(previous);
      expect(catalog.gemini[0]?.id).toBe("gemini-4-hydrogen");
      expect(runWithTimeout.mock.calls.map(([request]) => request.cmd)).not.toContain("codex");

      backend.which = async (cmd) => `/opt/${cmd}`;
      const other = await checkCliVersion(backend, "claude");
      expect(await updateCli(backend, "claude", other, () => false)).toMatchObject({ result: "updated" });
      const ended = pending.get("codex");
      finish();
      await ended;
      expect(pending.size).toBe(0);
      runWithTimeout.mockClear();
      await checkAll(backend);
      expect(runWithTimeout.mock.calls.some(([request]) => request.cmd === "codex")).toBe(true);
    } finally {
      finish();
      vi.useRealTimers();
    }
  });

  it("does not invoke update on an unsupported CLI, changed path, or busy AI", async () => {
    const old = fixture("Commands:\n  exec  Run a prompt");
    expect(await checkCliVersion(old.backend, "codex")).toMatchObject({ phase: "manual" });
    const { backend, which, commands } = fixture();
    const offer = await checkCliVersion(backend, "codex");
    which.mockResolvedValue("/opt/new/codex");
    expect(await updateCli(backend, "codex", offer, () => false)).toMatchObject({
      result: "changed", version: { phase: "failed" },
    });
    which.mockImplementation(async (_, resolve) => resolve ? "/opt/codex/codex" : "/usr/local/bin/codex");
    const busy = vi.fn().mockReturnValueOnce(false).mockReturnValueOnce(true);
    expect(await updateCli(backend, "codex", offer, busy)).toMatchObject({ result: "busy" });
    expect(old.commands()).not.toContain("update");
    expect(commands()).not.toContain("update");
  });
});
