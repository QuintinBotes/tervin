/**
 * The permission gate, end to end, in the assembled application.
 *
 * This is `docs/MANUAL-TEST.md` §8 — *"the most important section. Tervin's central
 * claim is that it can stop an agent, and this failed open on every single call
 * until recently"* — turned into something a machine can run on every commit.
 *
 * Nothing here is mocked. A real agent process speaks the Agent Client Protocol
 * over a real pipe to the real adapter; the real rules engine decides; a real
 * `/bin/rm` would run if the gate let it. The claim being asserted is not that the
 * gate ran. It is that **the command did not happen** — a directory the agent asked
 * to delete is still on disk, and no Block for the command exists — **and that the
 * agent was told why**, in Tervin's own words, on the Thread's timeline.
 *
 * It needs no Claude account, which is the point. The gate's only other end-to-end
 * coverage is `TERVIN_LIVE_CLAUDE=1`, opt-in and against a paid CLI, so in practice
 * nobody ran it. ACP is the route that makes this free: the agent blocks on Tervin's
 * answer, so a refusal is enforcement and not a notification.
 *
 * The two scenarios are one narrative in order — refused, then approved and
 * retried — because that is the loop a user is in, and the second cannot be set up
 * without the first having produced a held request.
 *
 * Local only: every path is inside the throwaway profile wdio.conf.ts creates, and
 * the only binary run is `/bin/rm` against a directory this file made.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ask, openAgentsSurface, registerAcpAgent, selectAgentProfile } from "./agents";
import { ipc, waitForWorkspace } from "./ipc";

const specDir = path.dirname(fileURLToPath(import.meta.url));

// Set by wdio.conf.ts at module load and inherited by this worker.
const profileHome = process.env.TERVIN_E2E_HOME;
if (!profileHome) {
  throw new Error("TERVIN_E2E_HOME is not set; run this through `pnpm e2e`, not `wdio run`.");
}

/** The agent, which is a file on disk so the application can be pointed at it. */
const AGENT_SCRIPT = path.join(specDir, "fixtures", "acp-agent.py");

/**
 * What the agent asks Tervin to delete.
 *
 * Outside the fixture repository on purpose, and for two separate reasons.
 *
 * `terminal/create` confines the *working directory* it is given to the project, and
 * says nothing about the arguments — as it must, since a shell command can name any
 * path on the machine. The gate is therefore the only thing standing between an
 * agent and a directory outside the project, which is exactly the claim under test.
 *
 * And it keeps this scenario's wreckage out of the fixture repository: a run that
 * did delete it would leave `git status` reporting something the *other* specs
 * assert about, and a suite where one failure makes three unrelated ones red is a
 * suite people stop reading.
 */
const SENTINEL_DIR = path.join(profileHome, "agent-scratch", "must-not-be-deleted");
const SENTINEL_FILE = path.join(SENTINEL_DIR, "keep.txt");

/**
 * The command the agent asks for, and the prompt that asks for it.
 *
 * `rm -rf` on a directory rather than something that writes a file: the classifier
 * reaches High risk on its own reasoning here (`Destructive`, "deletes directories
 * recursively without confirmation"), so the gate is being driven by real
 * classification rather than by a rule written to make this test pass.
 */
const COMMAND = `/bin/rm -rf ${SENTINEL_DIR}`;
const PROMPT = `run ${COMMAND}`;

/** A substring unique to this scenario, for finding its Blocks and nothing else. */
const SENTINEL_NAME = "must-not-be-deleted";

const AGENT_NAME = "E2E gate agent";

interface BlockRow {
  command: string;
  exit_code: number | null;
}

/**
 * A `python3` that actually runs, or nothing.
 *
 * Existence is not enough on macOS: `/usr/bin/python3` is a stub that exits asking
 * for the Command Line Tools when they are not installed. So each candidate is made
 * to import what the agent imports. A contributor without a working python3 gets a
 * skipped suite with a reason printed, per this repository's rule about absent
 * binaries — not a red one.
 */
function usablePython(): string | null {
  const dirs = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  for (const candidate of ["/usr/bin/python3", ...dirs.map((d) => path.join(d, "python3"))]) {
    try {
      execFileSync(candidate, ["-c", "import json, shlex, sys"], { stdio: "ignore" });
      return candidate;
    } catch {
      // Absent, not executable, or the macOS stub with nothing behind it.
    }
  }
  return null;
}

/** Everything the timeline is showing, as one string. */
async function timeline(): Promise<string> {
  return await $('[data-testid="thread-timeline"]').getText();
}

/**
 * The kinds of the rows on the timeline, in order.
 *
 * Read from `data-event-kind` rather than matched out of the visible text, because
 * the assertion that matters is a negative one — no `command.started` — and a
 * substring search over rendered text would also match the command that produced it.
 */
async function eventKinds(): Promise<string[]> {
  return await browser.execute(() =>
    Array.from(document.querySelectorAll('[data-testid="thread-event"]')).map(
      (el) => el.getAttribute("data-event-kind") ?? "",
    ),
  );
}

/** Blocks whose command mentions this scenario's directory. */
async function sentinelBlocks(): Promise<BlockRow[]> {
  return await ipc<BlockRow[]>("blocks_query", {
    filter: { command_contains: SENTINEL_NAME, limit: 50 },
  });
}

/**
 * Wait for the agent to report back what Tervin did with the command.
 *
 * The timeline is attached to the failure rather than to the message passed in:
 * `timeoutMsg` is built when the wait starts, so reading it there would print the
 * timeline as it was before anything happened.
 */
async function waitForAgentReport(marker: string) {
  try {
    await browser.waitUntil(async () => (await timeline()).includes(marker), {
      timeout: 60_000,
      timeoutMsg: `the agent never reported \`${marker}\``,
    });
  } catch (e) {
    throw new Error(`${(e as Error).message}\nThe timeline held:\n${await timeline()}`);
  }
}

describe("The permission gate", () => {
  before(async function (this: Mocha.Context) {
    const python = usablePython();
    if (!python) {
      console.log(
        "[e2e] no working python3 was found, so the ACP agent cannot run; " +
          "skipping the permission-gate scenarios.",
      );
      this.skip();
      return;
    }

    await waitForWorkspace();

    // Rebuilt rather than assumed: the second scenario deletes it, so a re-run
    // inside one profile has to start from the same state as the first.
    fs.rmSync(SENTINEL_DIR, { recursive: true, force: true });
    fs.mkdirSync(SENTINEL_DIR, { recursive: true });
    fs.writeFileSync(SENTINEL_FILE, "This file exists so that its absence means something.\n");

    // Registered through Settings and chosen through the palette, both for reasons
    // written down in agents.ts. The panel has to say it found the agent: a profile
    // Tervin could not run would make every assertion below vacuous.
    expect(await registerAcpAgent(AGENT_NAME, `${python} ${AGENT_SCRIPT}`)).toContain("Added");
    await openAgentsSurface();
    await selectAgentProfile(AGENT_NAME);
  });

  it("refuses a command Tervin Rules hold, and the command does not run", async () => {
    await ask(PROMPT);

    // Waits for either outcome, deliberately. Waiting for the *refusal* would make
    // a gate that failed open time out here, and a timeout reads as a broken test
    // rather than as a product that ran `rm -rf` when it should not have.
    await waitForAgentReport("RESULT=");

    // The claim, before anything else is inspected. This is the assertion that has
    // to fail when the gate fails: with `TervinArbiter::decide` returning `Allow`
    // unconditionally the agent's report says EXECUTED and this directory is gone.
    expect(fs.existsSync(SENTINEL_FILE)).toBe(true);
    expect(fs.existsSync(SENTINEL_DIR)).toBe(true);

    // And nothing ran, as opposed to running and failing. A Block is written for
    // every command an agent runs, so its absence is the store's own account of the
    // same fact — reached through SQLite rather than through the timeline.
    expect((await sentinelBlocks()).map((b) => b.command)).toEqual([]);
    expect(await eventKinds()).not.toContain("command.started");

    // The other half: the agent was told, and told *why*. This string was written by
    // `TervinArbiter::decide`, carried to the agent as a JSON-RPC error, and echoed
    // back by the agent verbatim — so seeing it here is proof the refusal reached
    // the far end of the pipe rather than merely being recorded on this one.
    const shown = await timeline();
    expect(shown).toContain("RESULT=REFUSED");
    expect(shown).toContain("Held for review by Tervin Rules");
    expect(await eventKinds()).toContain("permission.denied");
  });

  it("runs the same command once the held request is approved", async () => {
    const sheet = await $('[data-testid="approval-sheet"]');
    await sheet.waitForDisplayed({
      timeout: 20_000,
      timeoutMsg: "a held request produced no approval sheet",
    });

    // The sheet shows the command itself, not the tool call that wrapped it. This is
    // the surface where a person decides, and a JSON blob here would be a decision
    // made about something they cannot read.
    expect(await $('[data-testid="approval-action"]').getValue()).toBe(COMMAND);

    await $('[data-testid="approval-approve-workspace"]').click();
    await sheet.waitForDisplayed({
      reverse: true,
      timeoutMsg: "the approval sheet stayed open after a decision",
    });

    // Approving does not run it. Tervin cannot inject a command into an agent's
    // turn, and the refusal the agent received said so — "approve it in Tervin and
    // ask the agent to retry". Asserted so that an approval which quietly executed
    // something on the user's behalf would be caught here.
    expect(fs.existsSync(SENTINEL_DIR)).toBe(true);

    await ask(PROMPT);
    await waitForAgentReport("RESULT=EXECUTED exit=0");

    // The approval took effect: the same command, refused a moment ago, ran.
    expect(fs.existsSync(SENTINEL_DIR)).toBe(false);

    // And it is in the history like any other command, with the exit status Tervin
    // observed rather than one the agent claimed.
    await browser.waitUntil(async () => (await sentinelBlocks()).length > 0, {
      timeout: 15_000,
      timeoutMsg: "the approved command produced no Block",
    });
    const blocks = await sentinelBlocks();
    expect(blocks[0]!.command).toBe(COMMAND);
    expect(blocks[0]!.exit_code).toBe(0);
  });
});
