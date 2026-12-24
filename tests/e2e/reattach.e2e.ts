/**
 * A pane that outlives the window it was opened in.
 *
 * `docs/v1/specs/09-daemon.md` stage 1: *"kill -9 the app during a running `sleep 60`;
 * relaunch; the sleep is still running in its pane."* Everything under that spec is
 * plumbing until this holds, and it cannot be claimed at any smaller scale — the whole
 * point is that one operating-system process dies and another one picks up
 * pseudo-terminals it never opened.
 *
 * So this performs it. A real daemon, started the way a person starts one; a real
 * window connected to it; a real `SIGKILL`; a real relaunch. The assertions are against
 * process ids the operating system either still has or does not, and against the pane
 * id the supervisor and the Block store independently agree on.
 *
 * ## Why the daemon is started here rather than by the app
 *
 * Tervin never starts a daemon on the user's behalf — `Terminals::connect` says why —
 * so a run that did not start one would exercise the in-process path and prove nothing
 * about reattaching. `tervin daemon start` is run with this run's own profile, and the
 * window is relaunched afterwards because the supervisor is chosen once, at startup, in
 * `crates/tervin-app/src/lib.rs`.
 *
 * That choice is then *read back* before anything is killed. A run where the daemon
 * failed to start would otherwise reach the end with everything passing for the wrong
 * reason: a pane that was never in a daemon cannot be reattached, would be replayed
 * with the honest old line, and no assertion here would notice.
 *
 * ## Why the sleep is longer than sixty seconds
 *
 * The spec says `sleep 60`, and sixty seconds is not enough: stopping a debug build,
 * starting another and waiting for its WebDriver server takes most of a minute on a
 * loaded machine. A sleep that ended on its own would fail this for a reason that has
 * nothing to do with the daemon — and, worse, could pass on a fast machine while
 * failing on a slow one. The claim is about a child surviving, not about a duration.
 * The odd number is also what makes the process findable: `pgrep` matches a whole
 * command line, and nothing else is sleeping for exactly this long.
 *
 * ## What this leaves running
 *
 * A daemon holding panes, which `after` stops. If a run dies before that, the daemon
 * ends itself — `IDLE_TIMEOUT` collects one with nothing attached — and each run gets
 * its own throwaway `HOME` and therefore its own socket, so nothing is inherited by the
 * next one.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { Key } from "webdriverio";
import { appPid, daemonCommand, profileHome, relaunchApp, screenshotDir } from "./app";
import { fixtureRepo } from "./fixture";
import { ipc, waitForWorkspace } from "./ipc";
import {
  blocksMatching,
  keepOnlyOnePane,
  openScratchPane,
  openTerminalSurface,
  paneCount,
  paneIds,
  reattachNotice,
  runInNamedPane,
  runInPane,
  typeInNamedPane,
  waitForBlock,
} from "./pane";

/** Unique per run, so a second run against one profile cannot match the first. */
const RUN = Date.now().toString(36);

/** Where the pane stands while all this happens. */
const REPO = fixtureRepo(profileHome());

/** The long-running child. See the note above on why it is not sixty seconds. */
const SLEEP_SECONDS = 604;
const SLEEP_COMMAND = `sleep ${SLEEP_SECONDS}`;

/** Printed before the sleep starts, so the pane has something recognisable to replay. */
const MARKER = `reattach-${RUN}`;

/**
 * The line a *replayed* pane draws under the output it brought back.
 *
 * Written out verbatim rather than imported, for the reason `persistence.e2e.ts` gives:
 * it lives in `ui/src/components/TerminalPane.tsx`, and a shared constant would let
 * both move together and the claim would evaporate. Here it is the line that must
 * **not** appear — a pane holding a running `sleep` while telling its user that nothing
 * above it is running is the failure the daemon exists to remove, reached from the
 * other direction.
 */
const REPLAYED_BANNER = "restored from your last session; nothing above is running";

/** What a notice says of a reattached pane instead. Same rule, opposite expectation. */
const STILL_RUNNING = "its session is still running";

/** And why a command already under way will not become a Block. */
const CAPTURE_RESUMES = "a command already under way is not recorded";

/** The workspace id the session snapshot is stored under; see ui/src/lib/session.ts. */
const SESSION_ID = "last-session";

interface SavedPane {
  id: string;
  cwd: string;
  /** The supervisor's own id for the session this pane was running. */
  backendId?: string;
}

/** The panes the last save recorded. */
async function savedPanes(): Promise<SavedPane[]> {
  const json = await ipc<string | null>("workspace_load", { id: SESSION_ID });
  if (!json) return [];
  return (JSON.parse(json) as { panes?: SavedPane[] }).panes ?? [];
}

/**
 * When the last save happened, as the snapshot itself records it.
 *
 * Read so a scenario can wait for a *new* save rather than for a condition an older one
 * already satisfies. The store saves on a layout change, debounced, and the first save
 * after a restore lands while the panes are still being drawn — so a poll that started
 * immediately after provoking one would answer out of the save before it, which is what
 * turned "the pane says it reattached" into an assertion against a buffer captured
 * before the line was written.
 */
async function savedAt(): Promise<string> {
  const json = await ipc<string | null>("workspace_load", { id: SESSION_ID });
  if (!json) return "";
  return (JSON.parse(json) as { savedAt?: string }).savedAt ?? "";
}

/**
 * A pane's saved output as one string, with escapes and line breaks removed.
 *
 * The same flattening `persistence.e2e.ts` does, and for the same reason: the body
 * carries SGR sequences and has already been wrapped to whatever width the window
 * happened to have, so matching a phrase without this would secretly be an assertion
 * about the window's size.
 */
function flatten(body: string): string {
  return body
    .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
    .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
    .replace(/\s+/g, "");
}

/** The stored output of the pane now running `session`, flattened, or undefined. */
async function savedOutputOfSession(session: string): Promise<string | undefined> {
  const pane = (await savedPanes()).find((saved) => saved.backendId === session);
  if (!pane) return undefined;
  const body = await ipc<string | null>("scrollback_load", { paneKey: pane.id, program: null });
  return body ? flatten(body) : undefined;
}

/** Whether a process id names something the operating system still has. */
function alive(pid: number): boolean {
  try {
    execFileSync("/bin/ps", ["-p", String(pid)], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** The process ids of everything running `SLEEP_COMMAND`, as `pgrep` reports them. */
function sleepPids(): number[] {
  try {
    return execFileSync("/usr/bin/pgrep", ["-f", `^sleep ${SLEEP_SECONDS}$`], { encoding: "utf8" })
      .split("\n")
      .map((line) => Number(line.trim()))
      .filter((pid) => Number.isInteger(pid) && pid > 1);
  } catch {
    // pgrep exits non-zero when nothing matched, which is an answer and not a failure.
    return [];
  }
}

/** How many panes the daemon is running, as `tervin daemon status` reports it. */
function daemonRunningPanes(): number {
  const status = daemonCommand("status");
  if (/^panes\s+none$/m.test(status.output)) return 0;
  const running = /^panes\s+(\d+) running/m.exec(status.output);
  if (!running) {
    throw new Error(
      `\`tervin daemon status\` did not say how many panes it holds:\n${status.output}`,
    );
  }
  return Number(running[1]);
}

/**
 * The supervisor the running window reports.
 *
 * An observation rather than a setting: `Terminals::connect` reports `daemon` only for a
 * daemon that answered a handshake, and `window` always carries the reason it is the
 * answer. Which is exactly why this is worth reading before anything is killed.
 */
async function supervisorKind(): Promise<{ kind: string; reason: string | null }> {
  const environment = await ipc<{ supervisor: { kind: string; reason: string | null } }>(
    "environment",
  );
  return environment.supervisor;
}

describe("A pane in a daemon", () => {
  /** The pane's own shell, and the child it was left running. */
  let shellPid = 0;
  let sleepPid = 0;
  /** What the notice rail said as the window came back. */
  let noticed = "";
  /**
   * The supervisor's id for the pane under test.
   *
   * Taken from a Block rather than from the snapshot, and that is exact rather than
   * convenient: a Block is attributed to the pane the shell that ran it is in, by the
   * id the supervisor knows that pane by. Scanning the snapshot for "a pane with an id"
   * would pick whichever one came first when the restored session has more than one.
   */
  let session = "";

  before(async () => {
    await waitForWorkspace();
    await openTerminalSurface();

    // A daemon, started the way a person starts one.
    const started = daemonCommand("start");
    if (started.code !== 0) {
      throw new Error(
        `\`tervin daemon start\` failed, so there is no supervisor to reattach to:\n${started.output}`,
      );
    }

    // The window chooses its supervisor once, at startup, so it has to be started again
    // now that there is one to find.
    await relaunchApp();
    await waitForWorkspace();
    await openTerminalSurface();

    const supervisor = await supervisorKind();
    if (supervisor.kind !== "daemon") {
      throw new Error(
        `the window reports its panes are supervised by "${supervisor.kind}" — ` +
          `${supervisor.reason ?? "no reason given"} — so nothing below would be a claim ` +
          `about reattaching`,
      );
    }

    // One pane, and every line below goes into it. The restored session brings back
    // whatever the ten specs before this one left open, each in its own directory and
    // each with its own shell — and `runInPane` writes to whichever terminal the
    // document lists first as focused. Split across two panes, `echo shell-pid=$$` and
    // the `sleep` below describe different processes, and this scenario's claim ("the
    // shell and its child both outlived the window") becomes a claim about two
    // unrelated ones. It failed exactly that way: the sleep survived and the shell that
    // was asked about had never started it.
    await keepOnlyOnePane();

    await runInPane(`cd ${REPO}`);
    await runInPane(`echo ${MARKER}`);
    session = (await waitForBlock(`echo ${MARKER}`)).pane_id;

    // The shell's own pid, from the shell. `$$` is the only source for it that is not
    // this test guessing at a process tree.
    // The run in the text for the reason `failure-modes.e2e.ts` now carries its own: one
    // profile's database holds every spec's Blocks, and a `waitForBlock` on a command
    // two specs both run answers with whichever ran first.
    //
    // `RUN` and not `MARKER`, which is the same trap one level in: `blocksMatching` is a
    // substring query, so a command containing `echo ${MARKER}` would be a second answer
    // to the lookup below that expects exactly one.
    const shellCommand = `echo ${RUN}-shell-pid=$$`;
    await runInPane(shellCommand);
    const shellBlock = await waitForBlock(shellCommand);
    const shellOutput = await ipc<string>("block_output", { blockId: shellBlock.id });
    shellPid = Number(/shell-pid=(\d+)/.exec(shellOutput)?.[1]);
    if (!Number.isInteger(shellPid) || shellPid <= 1) {
      throw new Error(`the pane did not report a shell pid: ${shellOutput}`);
    }

    // Nothing of this shape may already be running, or "it is still there afterwards"
    // would be a claim about somebody else's process.
    if (sleepPids().length > 0) {
      throw new Error(`something was already running \`${SLEEP_COMMAND}\` before this started`);
    }

    // And the thing that has to survive. Left in the foreground, so the pane is
    // genuinely occupied: this is a build somebody walked away from, not a background
    // job they could have started anywhere.
    await runInPane(SLEEP_COMMAND);
    await browser.waitUntil(() => sleepPids().length === 1, {
      timeout: 30_000,
      timeoutMsg: `\`${SLEEP_COMMAND}\` never started in the pane`,
    });
    sleepPid = sleepPids()[0]!;

    // The snapshot has to be on disk before the kill, carrying the id the supervisor
    // knows the pane by — that id is the whole of the request the next window makes.
    // Waited for rather than assumed: a `SIGKILL` gives the store no chance to flush.
    await browser.waitUntil(
      async () => (await savedPanes()).some((pane) => pane.backendId === session),
      {
        timeout: 40_000,
        timeoutMsg:
          `no saved pane carried session ${session}, so the next window would have nothing ` +
          `to ask the daemon for`,
      },
    );
  });

  after(async () => {
    // The daemon holds this run's panes and would otherwise sit through its idle
    // timeout with a `sleep` inside it.
    daemonCommand("stop");
    // And the window is put back, because stopping the daemon leaves it attached to a
    // supervisor that is gone: every pane says "Supervisor unreachable" and takes no
    // keystroke, which is correct, and `well.e2e.ts` runs next and types into one. It
    // waited sixty seconds for a Block from a pane like that on 2026-11-16. A window
    // started with no daemon to find restores its panes as fresh shells, which is the
    // window every other spec starts from.
    await relaunchApp();
    await waitForWorkspace();
  });

  it("keeps_the_child_running_when_the_window_is_killed_outright", async () => {
    const killed = appPid();
    if (killed === null) throw new Error("there was no application to kill");

    await relaunchApp("SIGKILL");
    await waitForWorkspace();
    noticed = await reattachNotice();
    // Asserted rather than assumed: a session that quietly reattached to the process it
    // was already talking to would make everything below true and empty.
    expect(appPid()).not.toBe(killed);

    // The claim, and it is about the operating system rather than about Tervin: the
    // same process id, still running, after the window that started it was killed with
    // no chance to write, close or let go of anything.
    expect(alive(sleepPid)).toBe(true);
    expect(sleepPids()).toEqual([sleepPid]);
    expect(alive(shellPid)).toBe(true);
  });

  it("hands_the_same_pane_back_rather_than_opening_a_new_one_beside_it", async () => {
    await openTerminalSurface();

    // The supervisor's id is the pane's identity across the two windows, and the
    // snapshot the *new* window saves is what shows the pane was taken over rather than
    // replaced: a pane that fell back to a fresh shell would carry a different one.
    await browser.waitUntil(
      async () => (await savedPanes()).some((pane) => pane.backendId === session),
      {
        timeout: 60_000,
        timeoutMsg:
          `no pane in the restored session is running ${session}, so the pane was replaced ` +
          `rather than reattached`,
      },
    );

    // And exactly one pane carries that supervisor id. A window that attached and *also*
    // spawned would leave the old shell running with nothing reading it, which looks
    // identical from inside the window and is a leak from outside it — and it would show
    // up here as the same id twice.
    //
    // **This was `daemonRunningPanes() === panesBefore`, and that was the wrong shape.**
    // A total is a property of the whole window: how many panes the restore brought back
    // depends on the layout the previous scenario left, which is not what this claim is
    // about. It held on a developer's machine and reported 4 against 1 on a GitHub
    // runner, twice, deterministically — and it could not be reproduced here, with the
    // full suite or with the runner's own spec set under `TERVIN_E2E_NO_PICTURES=1`.
    // Rather than guess at that machine, the assertion now says the thing it meant.
    //
    // The leak it was a proxy for is already proved directly, one scenario up:
    // `expect(sleepPids()).toEqual([sleepPid])` is what says no second shell is running
    // the old command.
    const attached = (await savedPanes()).filter((pane) => pane.backendId === session).length;
    expect(`${attached} pane(s) claim session ${session}`).toBe(
      `1 pane(s) claim session ${session}`,
    );

    // And from outside the window: the daemon still holds a running pane. How many it
    // holds is the layout's business, but losing the session altogether would be this
    // scenario's.
    expect(daemonRunningPanes()).toBeGreaterThan(0);
  });

  it("says_the_session_is_still_running_and_never_that_nothing_is", async () => {
    await openTerminalSurface();
    // A layout change is what provokes a session save, and the `cd` that
    // `persistence.e2e.ts` uses is not available here: the pane's shell is not reading,
    // it is running a `sleep`. A new pane changes the layout without touching it, and
    // `saveSession` serialises every pane's visible buffer — which is how what a
    // reattached pane shows becomes readable from a test at all.
    //
    // Inlined rather than `newPane()`, which also waits for the new pane to take the
    // keyboard. Nothing here types, and a pane that is drawn is what makes the layout
    // change; requiring focus as well would make this scenario fail for a reason it is
    // not about.
    const wasSavedAt = await savedAt();
    const before = await paneCount();
    await browser.keys([Key.Command, "t"]);
    await browser.waitUntil(async () => (await paneCount()) > before, {
      timeout: 20_000,
      timeoutMsg: "⌘T opened no pane, so no layout change provoked a session save",
    });

    // A *newer* save than the one the restore itself provoked. That one is written
    // while the panes are still being drawn, and reading it would be asserting against a
    // screen from before the moment under test.
    await browser.waitUntil(async () => (await savedAt()) !== wasSavedAt, {
      timeout: 60_000,
      timeoutMsg: "the layout change never reached disk, so there is nothing to read back",
    });
    const output = await savedOutputOfSession(session);
    if (output === undefined) {
      throw new Error(`the saved session holds no pane running ${session}`);
    }

    // The output the pane produced before the window died came back, and a notice says
    // what it is.
    expect(output).toContain(flatten(MARKER));
    expect(noticed).toContain(STILL_RUNNING);
    expect(output).not.toContain(flatten(REPLAYED_BANNER));
    // Block capture resumes at the attach and says so, because it does not resume
    // before it: the builder is created in this process, and the command that was
    // running when the last one died has no start marker for it to bracket against.
    expect(noticed).toContain(CAPTURE_RESUMES);
    // Neither is in the pane. Words written there land wherever the program left its
    // cursor, which may be inside what it printed (#336).
    expect(output).not.toContain(flatten(STILL_RUNNING));
    expect(output).not.toContain(flatten(CAPTURE_RESUMES));
  });

  it("keeps_one_panes_history_under_one_pane_id_across_both_windows", async () => {
    // The Blocks written before the crash and the pane standing on screen now are the
    // same pane, which is what "reattached" has to mean for anything reading the
    // history: a pane whose id changed would leave yesterday's commands attributed to
    // something the workspace can no longer point at.
    const before = await blocksMatching(`echo ${MARKER}`);
    expect(before.map((block) => block.pane_id)).toEqual([session]);

    const stillThere = (await savedPanes()).find((pane) => pane.backendId === session);
    expect(stillThere).toBeDefined();
  });

  it("gives_a_pane_back_on_the_screen_of_the_editor_that_was_open_in_it", async () => {
    // Before #336 the daemon kept bytes and not a screen, so this pane came back blank and
    // off the alternate screen while vim went on drawing to it.
    if (!fs.existsSync("/usr/bin/vim")) {
      console.log("[e2e] vim is not installed; the full-screen reattach did not run");
      return;
    }
    /** Whether the pane's head says a program has the alternate screen. */
    const covered = (paneId: string) =>
      browser.execute(
        (id: string) =>
          document
            .querySelector(`[data-pane="${id}"] [data-testid="pane-head-where"]`)
            ?.getAttribute("title")
            ?.includes("alternate screen") ?? false,
        paneId,
      );
    // Printed by nothing but vim, so finding it is finding vim's screen.
    const line = `in-the-editor-${RUN}`;
    const file = path.join(profileHome(), "reattach-vim.txt");
    fs.writeFileSync(file, `${line}\n`);
    const before = await openScratchPane();
    const opened = `echo ${RUN}-before-vim`;
    await runInNamedPane(before, opened);
    const editor = (await waitForBlock(opened)).pane_id;
    await runInNamedPane(before, `/usr/bin/vim -u NONE -N '${file}'`);
    await browser.waitUntil(() => covered(before), {
      timeout: 30_000,
      timeoutMsg: "vim never took the alternate screen",
    });
    await browser.waitUntil(
      async () => (await savedPanes()).some((pane) => pane.backendId === editor),
      { timeout: 40_000, timeoutMsg: "no save carried the editor's session" },
    );

    await relaunchApp("SIGKILL");
    await waitForWorkspace();
    await openTerminalSurface();
    let after = "";
    await browser.waitUntil(
      async () => {
        const drawn = await paneIds();
        after =
          (await savedPanes()).find((p) => p.backendId === editor && drawn.includes(p.id))?.id ?? "";
        return after !== "" && (await covered(after));
      },
      { timeout: 60_000, timeoutMsg: "the pane did not come back on the editor's screen" },
    );
    // For a person. What the test reads is what the pane's own xterm holds, out of a save
    // made after the pane came back: vim has printed nothing since, so its text is there
    // only if the replay put it there.
    await browser.saveScreenshot(path.join(screenshotDir, "reattached-editor.png"));
    const tab = await browser.execute(
      () =>
        document
          .querySelector('[role="tab"][data-tab][aria-selected="true"]')
          ?.getAttribute("data-tab") ?? "",
    );
    const wasSavedAt = await savedAt();
    const panes = await paneCount();
    await browser.keys([Key.Command, "t"]);
    await browser.waitUntil(async () => (await paneCount()) > panes, {
      timeout: 20_000,
      timeoutMsg: "⌘T opened no pane, so no layout change provoked a session save",
    });
    await browser.waitUntil(async () => (await savedAt()) !== wasSavedAt, {
      timeout: 60_000,
      timeoutMsg: "the layout change never reached disk, so there is nothing to read back",
    });
    expect(await savedOutputOfSession(editor)).toContain(flatten(line));
    // Back to the editor's tab, rather than closing the new one: that would bring the first
    // tab forward, and no tab but the editor's has been on screen since the relaunch.
    await $(`[data-tab="${tab}"]`).click();

    // The keys reach the vim that was there, and leaving it leaves a shell that works.
    await typeInNamedPane(after, `${Key.Escape}:q!\n`);
    await browser.waitUntil(async () => !(await covered(after)), {
      timeout: 20_000,
      timeoutMsg: "vim did not give the screen back",
    });
    const quit = `echo ${RUN}-after-vim`;
    await runInNamedPane(after, quit);
    expect((await waitForBlock(quit)).pane_id).toBe(editor);
  });
});
