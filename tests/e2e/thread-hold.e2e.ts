/**
 * A Codex Thread that goes on when the window is quit (spec 056 T012 and T013, #911).
 *
 * The app is quit as ⌘Q quits it, because only a real quit lets an agent go: a `SIGTERM` is a crash
 * to Tervin, and a crash ends the agent. The agent is the scripted app-server `agent-runtime`'s
 * tests drive, started through the composer from a profile of this run's own. No real Codex runs.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { ask, chordFor, openAgentsSurface, profileIdFor } from "./agents";
import { profileHome, quitApp, reopenApp, screenshotDir } from "./app";
import { ipc, waitForWorkspace } from "./ipc";

const NAME = "Kept Codex";
const SESSION = "0198c0de-0000-7000-8000-000000000911";
/** Held for a person by the classifier. */
const COMMAND = "rm -rf build/";
const HOME = profileHome();
const LOG = path.join(HOME, "peer.log");

interface Row {
  id: string;
  cwd: string;
  task_title: string;
}

/** The process and when it started, as `ps` says it, or null where there is none. */
function started(pid: number): string | null {
  try {
    const said = execFileSync("/bin/ps", ["-p", String(pid), "-o", "lstart="], { encoding: "utf8" });
    return said.trim() || null;
  } catch {
    return null;
  }
}

/** The scripted agent's own process id, which it logs at each turn. */
function agentPid(): number {
  const at = [...fs.readFileSync(LOG, "utf8").matchAll(/^PID (\d+)$/gm)].pop();
  if (!at) throw new Error("the scripted agent never started a turn");
  return Number(at[1]);
}

async function eventually(what: string, holds: () => boolean | Promise<boolean>): Promise<void> {
  await browser.waitUntil(async () => await holds(), { timeout: 60_000, timeoutMsg: what });
}

interface Overview {
  profiles: { id: string; keep_on_quit?: boolean }[];
  default_profile: string | null;
}

const PROFILE = profileIdFor(NAME);
const kept = async () =>
  (await ipc<Overview>("agents_overview")).profiles.find((p) => p.id === PROFILE)?.keep_on_quit === true;

/** Press the switch in Settings until it stands at `keep`, and wait until Tervin has it so. */
async function setKept(keep: boolean): Promise<void> {
  await browser.keys(chordFor("settings.open"));
  await $('[data-testid="settings-surface"]').waitForDisplayed();
  await $('[data-testid="settings-nav-agents"]').click();
  const toggle = await $(`[role="switch"][aria-label="Keep ${NAME} running when Tervin closes"]`);
  await toggle.waitForExist({ timeout: 60_000, timeoutMsg: "Settings offers no switch for the profile" });
  await toggle.scrollIntoView();
  if ((await toggle.getAttribute("aria-checked")) !== String(keep)) await toggle.click();
  await eventually("Tervin never kept the switch", async () => (await kept()) === keep);
}

/** Start a Thread from the composer and answer with its row once its agent has a turn. */
async function launch(prompt: string): Promise<Row> {
  fs.rmSync(LOG, { force: true });
  await openAgentsSurface();
  await ask(prompt);
  let row: Row | undefined;
  await eventually("the Thread never started its turn", async () => {
    const rows = await ipc<Row[]>("threads_recent");
    row = rows.find((r) => r.task_title.startsWith(prompt));
    return row !== undefined && fs.existsSync(LOG) && /^PID/m.test(fs.readFileSync(LOG, "utf8"));
  });
  return row!;
}

/** Have the agent print `lines`, as its `say-N` file. */
async function say(cwd: string, n: number, lines: object[]): Promise<void> {
  fs.writeFileSync(path.join(cwd, "next"), lines.map((l) => `${JSON.stringify(l)}\n`).join(""));
  fs.renameSync(path.join(cwd, "next"), path.join(cwd, `say-${n}`));
  const deadline = Date.now() + 60_000;
  while (!fs.existsSync(path.join(cwd, `said-${n}`))) {
    if (Date.now() > deadline) throw new Error(`the agent never said ${n}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

const message = (text: string) => ({
  method: "item/completed",
  params: {
    threadId: SESSION,
    turnId: "turn_1",
    item: { id: text, type: "agentMessage", text },
  },
});

const asks = {
  id: 600,
  method: "item/commandExecution/requestApproval",
  params: {
    threadId: SESSION,
    turnId: "turn_1",
    itemId: "c600",
    startedAtMs: 0,
    command: COMMAND,
    kind: "command",
  },
};

const pending = async () =>
  (await ipc<{ action: string }[]>("rules_pending")).filter((r) => r.action === COMMAND).length;

const screen = async () => await $("body").getText();

describe("a Codex Thread and the window it was started in", function () {
  before(async function () {
    const python = "/usr/bin/python3";
    if (!fs.existsSync(python)) this.skip();
    await waitForWorkspace();
    const dir = path.join(HOME, "scripted");
    fs.mkdirSync(dir, { recursive: true });
    const peer = fs.readFileSync(
      path.join("crates", "agent-runtime", "tests", "fixtures", "fake_app_server.py"),
      "utf8",
    );
    fs.writeFileSync(path.join(dir, "peer.py"), peer.replaceAll("thr_1", SESSION));
    fs.writeFileSync(
      path.join(dir, "codex"),
      `#!/bin/sh\nexec ${python} "${path.join(dir, "peer.py")}" "$@"\n`,
    );
    fs.chmodSync(path.join(dir, "codex"), 0o755);
    const { profiles, default_profile } = await ipc<Overview>("agents_overview");
    await ipc("agents_save_profiles", {
      was: { profiles, default_profile },
      profiles: [
        {
          id: PROFILE,
          name: NAME,
          runtime_id: "codex",
          binary: path.join(dir, "codex"),
          args: [],
          env: { PEER_SCENARIO: "script", PEER_LOG: LOG },
          sensitive: false,
        },
      ],
      defaultProfile: PROFILE,
    });
    // The window reads the profiles once, at its start, and starts a Thread with the default one.
    await browser.execute(() => location.reload());
    await waitForWorkspace();
  });

  it("goes on when Tervin quits, and what it asks waits for the window that opens next", async () => {
    // Off until it is turned on.
    expect(await kept()).toBe(false);
    await setKept(true);
    const row = await launch("keep this one going");
    const pid = agentPid();
    const since = started(pid);
    expect(since).not.toBeNull();
    await say(row.cwd, 1, [message("before the quit")]);
    await eventually("the first message never reached the window", async () =>
      (await screen()).includes("before the quit"),
    );

    await quitApp();
    // With no Tervin running: it still is, it works, and nothing answers what it asks.
    expect(started(pid)).toBe(since);
    await say(row.cwd, 2, [message("while closed"), asks]);
    await new Promise((resolve) => setTimeout(resolve, 1_000));
    expect(fs.existsSync(path.join(row.cwd, "side-effect"))).toBe(false);

    await reopenApp();
    await waitForWorkspace();
    await eventually("the request was not asked again", async () => (await pending()) === 1);
    expect(started(pid)).toBe(since);
    expect(fs.existsSync(path.join(row.cwd, "side-effect"))).toBe(false);
    // On screen, with the notice that says the agent went on.
    await eventually("the request is not on screen", async () => (await screen()).includes(COMMAND));
    await browser.saveScreenshot(path.join(screenshotDir, "thread-hold-returned.png"));
    expect(await screen()).toContain("went on while Tervin was closed");

    const page = await ipc<{ events: { summary: string }[] }>("thread_events", {
      threadId: row.id,
      limit: 500,
      mayOmit: [],
      before: null,
    });
    const said = page.events.map((e) => e.summary).filter((s) => /before the quit|while closed/.test(s));
    expect(said).toEqual(["before the quit", "while closed"]);

    await ipc("thread_stop", { threadId: row.id });
    await eventually("the stopped agent is still running", () => started(pid) !== since);
  });

  it("ends with Tervin where the switch is off, and reads as it always has", async () => {
    await setKept(false);
    const row = await launch("let this one go");
    const pid = agentPid();
    const since = started(pid);
    await say(row.cwd, 1, [message("before the second quit")]);
    await quitApp();
    await eventually("the agent outlived a window that was not to keep it", () => started(pid) !== since);
    await reopenApp();
    await waitForWorkspace();
    expect(await ipc<unknown>("thread_info", { threadId: row.id })).toBeNull();
    await openAgentsSurface();
    expect(await screen()).not.toContain("went on while Tervin was closed");
  });
});
