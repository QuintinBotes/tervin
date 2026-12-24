/**
 * The permission gate, end to end, in the assembled application.
 *
 * Tervin's central claim is that it can stop an agent, and it failed open on every
 * single call until recently. This is that claim turned into something a machine
 * can run on every commit.
 *
 * Nothing here is mocked. A real agent process speaks the Agent Client Protocol
 * over a real pipe to the real adapter; the real rules engine decides; a real
 * `/bin/rm` would run if the gate let it. The claim being asserted is not that the
 * gate ran. It is that **the command did not happen** — a directory the agent asked
 * to delete is still on disk, and no Block for the command exists — **and that the
 * agent is stopped rather than warned**, still inside the call it made, going nowhere
 * until a person answers.
 *
 * That second half used to read "and the agent was told why", and the change is the
 * product's rather than this file's. Until `Holds` landed, an action needing a person
 * was answered to the runtime as a denial — literally *"Held for review… ask the agent
 * to retry"* — so the agent was refused, said so, and moved on while its request sat in
 * the pending set looking answerable. `crates/tervin-app/src/state.rs` describes ending
 * that as the point of the `Unanswered` variant. Now the arbiter registers a waiter and
 * blocks, and on the ACP path the budget is `None` on purpose: *"the strongest gate
 * Tervin has"*. So there is no refusal to echo any more, and asserting for one meant
 * waiting sixty seconds for a sentence a correctly-working gate will never produce.
 * What replaced it is a stronger claim, not a smaller one — the agent is not told and
 * released, it is held — and the second scenario now asserts the half that could not
 * exist before: the answer reaches the agent that is still waiting for it.
 *
 * It needs no Claude account, which is the point. The gate's only other end-to-end
 * coverage is `TERVIN_LIVE_CLAUDE=1`, opt-in and against a paid CLI, so in practice
 * nobody ran it. ACP is the route that makes this free: the agent blocks on Tervin's
 * answer, so a refusal is enforcement and not a notification.
 *
 * The two scenarios are one narrative in order — held, then approved — because that is
 * the loop a user is in, and the second cannot be set up without the first having
 * produced a held request.
 *
 * Local only: every path is inside the throwaway profile wdio.conf.ts creates, and
 * the only binary run is `/bin/rm` against a directory this file made.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  ask,
  describeAgentState,
  openAgentsSurface,
  profileIdFor,
  registerAcpAgent,
  selectAgentProfile,
} from "./agents";
import { fixtureRepo } from "./fixture";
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

/** The fixture repository's commit, which the scripted Proofmesh says it read. */
function head(): string {
  return execFileSync("git", ["-C", fixtureRepo(profileHome!), "rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
}

/** Blocks whose command mentions this scenario's directory. */
async function sentinelBlocks(): Promise<BlockRow[]> {
  return await ipc<BlockRow[]>("blocks_query", {
    filter: { command_contains: SENTINEL_NAME, limit: 50 },
  });
}

/**
 * How long the agent gets, and where the number comes from.
 *
 * Measured rather than picked. The four events the first scenario waits on — the prompt,
 * the tool call, the classification and the permission request — all carry the same
 * wall-clock second as the prompt that caused them, and both scenarios together were
 * reported by mocha at 1.1s. Sixty seconds is therefore about fifty times the whole
 * narrative, and it is left exactly where it was for that reason: nothing observed here
 * justifies moving it, and a bound raised because a run was once slow is a bound that
 * hides the next real hang.
 *
 * The waits below are all *either-outcome* waits, which is what makes the number matter
 * so little. A gate that failed open finishes in the same second and fails on what it
 * finds; only a gate that has genuinely stopped responding reaches this timeout.
 */
const AGENT_BUDGET = 60_000;

/**
 * Wait until `settled` answers true, and explain the machine if it never does.
 *
 * The diagnosis is built when the wait *fails* rather than passed in: `timeoutMsg` is
 * evaluated when the wait starts, so anything read there would describe the moment
 * before the thing under test had a chance to happen. That was already true of the
 * timeline this used to print; it is more true of everything `describeAgentState` adds,
 * which is a picture of a machine that has by then done whatever it was going to do.
 */
async function waitFor(claim: string, settled: () => Promise<boolean>) {
  try {
    await browser.waitUntil(settled, { timeout: AGENT_BUDGET, timeoutMsg: claim });
  } catch (e) {
    throw new Error(`${(e as Error).message}\n${await describeAgentState()}`);
  }
}

/** Whether the approval sheet is on screen, without waiting for it to be. */
async function sheetIsUp(): Promise<boolean> {
  return await $('[data-testid="approval-sheet"]').isDisplayed();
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

    // A Proofmesh of this run's own, ahead of any the developer has: `launchEnv` puts this
    // directory first on the app's PATH.
    const bin = path.join(profileHome, "bin");
    fs.mkdirSync(bin, { recursive: true });
    const proofmesh = path.join(bin, "proofmesh");
    fs.copyFileSync(path.join(specDir, "fixtures", "proofmesh.py"), proofmesh);
    fs.chmodSync(proofmesh, 0o755);
    fs.writeFileSync(
      path.join(bin, "proofmesh.json"),
      JSON.stringify({ root: fs.realpathSync(fixtureRepo(profileHome)), commit: head() }),
    );

    // Registered through Settings and chosen through the palette, both for reasons
    // written down in agents.ts. The panel has to say it found the agent: a profile
    // Tervin could not run would make every assertion below vacuous.
    expect(await registerAcpAgent(AGENT_NAME, `${python} ${AGENT_SCRIPT}`)).toContain("Added");
    await openAgentsSurface();
    // A prompt goes on to the Thread that is open, whichever profile is chosen, and an earlier
    // spec's may still be running: `layouts` launches a Task's, in a worktree with none of this
    // spec's files. Ended with its own button, which is what tells the composer it has gone.
    if (await $('[data-testid="thread-end"]').isDisplayed()) {
      await $('[data-testid="thread-end"]').click();
      await $('[data-testid="thread-end-confirm"]').click();
      await $('[data-testid="thread-end"]').waitForDisplayed({
        reverse: true,
        timeoutMsg: "the Thread an earlier spec left running did not end",
      });
    }
    await selectAgentProfile(AGENT_NAME);
  });

  // A scenario that failed with its sheet up leaves it holding the keyboard, and every spec
  // after this one then fails for want of a focused pane. One failure is reported as one.
  after(async () => {
    if (await sheetIsUp()) await $('[data-testid="approval-deny"]').click();
  });

  it("holds a command Tervin Rules stop, and the command does not run", async () => {
    await ask(PROMPT);

    // Waits for either outcome, deliberately, and this is the same argument the
    // original wait made in the shape the product now has. Waiting only for the *hold*
    // would make a gate that failed open time out here, and a timeout reads as a broken
    // test rather than as a product that ran `rm -rf` when it should not have. So both
    // ends are watched: the sheet a stopped agent produces, and the report a released
    // one makes. Exactly one of them happens, and it happens in about a second.
    await waitFor(
      "the gate neither held the command nor let it through: no approval sheet and no " +
        "report from the agent",
      async () => (await sheetIsUp()) || (await timeline()).includes("RESULT="),
    );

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

    // The other half, and the one the `Holds` change strengthened: the agent is not
    // refused and released, it is *stopped*. `terminal/create` has not answered, so the
    // agent has said nothing since it asked — which is why the absence of any RESULT is
    // an assertion here rather than an absence of one.
    const shown = await timeline();
    expect(shown).toContain("Permission requested");
    expect(shown).not.toContain("RESULT=");
    expect(await eventKinds()).toContain("permission.requested");
  });

  it("wakes the held agent when the request is approved, and the command runs", async () => {
    const sheet = await $('[data-testid="approval-sheet"]');
    await sheet.waitForDisplayed({
      timeout: 20_000,
      timeoutMsg: "a held request produced no approval sheet",
    });
    // This spec's agent, and not one an earlier spec left running with a worktree of its own.
    expect(await sheet.getText()).toContain(profileIdFor(AGENT_NAME));

    // The sheet shows the command itself, not the tool call that wrapped it. This is
    // the surface where a person decides, and a JSON blob here would be a decision
    // made about something they cannot read.
    expect(await $('[data-testid="approval-action"]').getValue()).toBe(COMMAND);

    // What Tervin claims about its own reach, on the sheet, before the claim is tested
    // three lines down. `interceptable` renders as "can be stopped" and the rest of this
    // scenario is what makes that sentence true or a lie: the agent is blocked inside
    // the call, so the answer given here is the answer that happens.
    expect(await $('[data-testid="approval-gate"]').getText()).toBe("can be stopped");

    // The Thread's worktree is a long path with no space in it, and it stays inside the card.
    const wider = await browser.execute(() => {
      const body = document.querySelector('[data-testid="approval-sheet-card"] .overflow-auto')!;
      return body.scrollWidth - body.clientWidth;
    });
    expect(wider).toBe(0);

    await $('[data-testid="approval-approve-workspace"]').click();
    await sheet.waitForDisplayed({
      reverse: true,
      timeoutMsg: "the approval sheet stayed open after a decision",
    });

    // No second prompt, and that is the assertion. The agent has been blocked inside
    // `terminal/create` since the previous scenario; `Holds::release` wakes exactly the
    // attempt that is waiting, so the answer given above reaches it and the command runs
    // on the turn it was asked for. A version of this that sent the prompt again could
    // not tell "the approval woke the agent" from "a fresh request found a standing
    // grant", which are different products.
    await waitFor("the approved command never reached the held agent", async () =>
      (await timeline()).includes("RESULT=EXECUTED exit=0"),
    );

    // The approval took effect: the same command, held a moment ago, ran.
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

  it("says what an edit reaches beside its answers, and the answer is still the person's", async () => {
    await ask(
      `edit ${JSON.stringify({
        path: "src/widget.py",
        old_string: '    return f"{name}: {price:.2f}"',
        new_string: '    return f"{name}: {price:.3f}"',
      })}`,
    );
    const sheet = await $('[data-testid="approval-sheet"]');
    await sheet.waitForDisplayed({ timeout: 20_000, timeoutMsg: "the edit was not held" });
    expect(await $('[data-testid="approval-allow-once"]').isEnabled()).toBe(true);
    expect(await $('[data-testid="approval-deny"]').isEnabled()).toBe(true);
    const before = await $('[data-testid="approval-deny"]').getLocation();

    const reach = await $('[data-testid="approval-impact"]');
    await reach.waitUntil(async () => (await reach.getText()) !== "", {
      timeout: 10_000,
      timeoutMsg: "the approval never said what the edit reaches",
    });
    const said = await reach.getText();
    expect(said).toContain("2 places depend on describe, within three steps.");
    expect(said).toContain("1 test runs it.");
    expect(said).toContain(`Proofmesh, reading commit ${head().slice(0, 8)}:`);
    // Where it was when the person could first press it.
    expect(await $('[data-testid="approval-deny"]').getLocation()).toEqual(before);

    await $('[data-testid="approval-deny"]').click();
    await waitFor("the refusal never reached the agent", async () =>
      (await timeline()).includes("EDIT=no"),
    );
  });
});
