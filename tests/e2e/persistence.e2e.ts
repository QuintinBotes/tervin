/**
 * What survives quitting Tervin, and what a restored pane says about itself.
 *
 * Quit and relaunch, and the Blocks are still there: that is the one thing that proves
 * persistence rather than in-memory state. The layout, the directories and the recent
 * output come back too, with each restored pane saying *"restored from your last
 * session; nothing above is running"* — because a restored screen is otherwise
 * indistinguishable from a live one, and someone will believe a command is running.
 *
 * None of that can be claimed without actually restarting the application, so this
 * spec does: it stops the process the run is driving, starts another against the same
 * profile, and points the same WebDriver session at it. That is why it runs last —
 * see `specsInOrder` in wdio.conf.ts.
 *
 * There are restarts of three kinds here, and they are different claims. The first describe is
 * a window that owns its own pseudo-terminals: nothing it was running survives, every
 * restored pane says so, and that is the whole of what Tervin could promise before
 * `09-daemon.md`. The middle one is spec 055's: a pane an agent was seen in comes back and runs
 * nothing, and a `SIGKILL` loses at most half a minute. The last is a window whose panes are in a daemon, where one pane
 * comes back running and another cannot — the mixed restore 09.4 requires be told
 * apart. Neither may borrow the other's line, which is why both are here
 * rather than in separate files: the same sentence has to be present in one and absent
 * in the other, in the same run, against the same build.
 *
 * ## What the restart is, and what it is not
 *
 * The app is stopped with `SIGTERM`. A Tauri app installs no handler for it, so the
 * webview never receives `pagehide` and the store's own last-moment flush never runs;
 * there is no route to a real ⌘Q either, since the WebDriver plugin dispatches
 * JavaScript key events that never reach the native menu. So what is covered is the
 * *saved* session being restored, and deliberately not the flush-on-close path — which
 * is why the scenario proves the save reached disk before stopping anything rather
 * than assuming it did. Quitting from the menu stays in the manual pass.
 *
 * ## Why a `cd` is what makes the save happen
 *
 * The store writes a snapshot when the layout changes, debounced, and otherwise only every
 * thirty seconds — a write for each chunk of a build log would be a database write per frame.
 * A pane's directory is part of that layout, so `cd` is both the gesture §4.3 describes
 * and the thing that makes a pane's visible history reach disk at once.
 *
 * ## Why a keybinding override is asserted here and nowhere else
 *
 * `ui/src/lib/store.ts` writes a user's binding overrides into the same `kv` table, and
 * reads them back at startup. Both halves are unit-tested, and neither test can say the
 * thing that matters: that a chord a user chose is on the keyboard of the *next*
 * process. That claim needs a restart, and this is the only spec that performs one — so
 * the override is written and read back here, before anything is stopped, and pressed
 * afterwards.
 *
 * Local only: the profile, the fixture repository and the database are all inside the
 * throwaway HOME wdio.conf.ts creates.
 */
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { Key } from "webdriverio";
import { appPid, daemonCommand, profileHome, relaunchApp } from "./app";
import { fixtureRepo } from "./fixture";
import { ipc, waitForWorkspace } from "./ipc";
import {
  blocksMatching,
  focusedPane,
  keepOnlyOnePane,
  openTerminalSurface,
  paneCount,
  reattachNotice,
  runInNamedPane,
  runInPane,
  waitForBlock,
} from "./pane";

/** Unique per run, so a second run against one profile cannot match the first. */
const RUN = Date.now().toString(36);
const MARKER = `persisted-${RUN}`;
const COMMAND = `echo ${MARKER}`;

/** Where the pane is left standing, and where it has to come back. */
const REPO = fixtureRepo(profileHome());
const SUBDIRECTORY = path.join(REPO, "src");

/**
 * The line a restored pane draws under the output it brought back.
 *
 * Written out verbatim rather than imported, and that is the point: it lives in
 * `ui/src/components/TerminalPane.tsx`, and deleting it there has to turn this spec
 * red. A shared constant would let both move together and the claim would evaporate.
 */
const RESTORE_BANNER = "restored from your last session; nothing above is running";

/** The workspace id the session snapshot is stored under; see ui/src/lib/session.ts. */
const SESSION_ID = "last-session";

/** The settings key binding overrides are stored under; see ui/src/lib/store.ts. */
const KEYBINDINGS_KEY = "keybindings";

/**
 * The action moved before the restart, and the chord it is moved to.
 *
 * ⌘⇧J is bound to nothing in `DEFAULT_BINDINGS`, so on a build where the stored override
 * never reached the new process this chord has no route to the palette at all and the
 * scenario fails rather than passing on the default binding. It was ⌘⇧K until spec 048
 * phase 2 gave that chord to `terminal.clear` in a pane, so ⌘K could open the palette
 * everywhere: pressed in a pane, ⌘⇧K cleared the terminal and the scenario went red for a
 * chord taken rather than an override lost.
 */
const REBOUND_ACTION = "palette.open";
const REBOUND_CHORD = "mod+shift+j";

interface SavedPane {
  id: string;
  cwd: string;
  /**
   * The supervisor's own id for the session this pane was running, when there was one.
   *
   * Absent from a snapshot written by a window that owned its own pseudo-terminals, and
   * that absence is exactly right rather than missing data: there is nothing to ask a
   * supervisor for. See `SavedPane` in ui/src/lib/session.ts.
   */
  backendId?: string;
  /** The agent session seen in the pane, when one was (spec 055). */
  program?: string;
  agentSession?: { runtimeId: string; sessionId: string };
  /** The command a restore kept and did not run (#434). */
  heldCommand?: { program: string; args: string[] };
}

/** The panes the last save recorded. */
async function savedPanes(): Promise<SavedPane[]> {
  const json = await ipc<string | null>("workspace_load", { id: SESSION_ID });
  if (!json) return [];
  return (JSON.parse(json) as { panes?: SavedPane[] }).panes ?? [];
}

/**
 * A pane's saved output as one string, with escapes and line breaks removed.
 *
 * The body is what `SerializeAddon` produced from the live buffer, so it carries SGR
 * sequences, and xterm has already wrapped it to the pane's width — narrow enough in a
 * split window to break a sentence in the middle of a word. Both are removed before
 * matching, so an assertion about a phrase being on screen is not secretly an
 * assertion about how wide the window happened to be.
 */
function flatten(body: string): string {
  return (
    body
      // OSC, terminated by BEL or ST, and then CSI. Between them that is everything
      // the serializer puts around the text.
      .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, "")
      .replace(/\x1b\[[0-9;?]*[ -/]*[@-~]/g, "")
      .replace(/\s+/g, "")
  );
}

/** Paths compare through realpath: the profile is under /var, a symlink to /private/var. */
function samePath(a: string, b: string): boolean {
  try {
    return fs.realpathSync(a) === fs.realpathSync(b);
  } catch {
    return false;
  }
}

/**
 * The saved output of a pane recorded in `directory`, if it mentions `phrase`.
 *
 * Both halves have to come from the *same* saved pane, and that is not pedantry: a `cd`
 * is what triggers a save, so a scenario that moves a pane twice can otherwise match
 * the phrase against the earlier save and stop the application before the later one
 * lands — leaving a restore that puts the pane somewhere the scenario did not expect.
 */
async function savedPaneIn(directory: string, phrase: string): Promise<string | undefined> {
  for (const pane of await savedPanes()) {
    if (!samePath(pane.cwd, directory)) continue;
    const body = await ipc<string | null>("scrollback_load", {
      paneKey: pane.id,
      program: null,
    });
    if (!body) continue;
    const flat = flatten(body);
    if (flat.includes(flatten(phrase))) return flat;
  }
  return undefined;
}

/**
 * Move the focused pane to `directory`, and wait for the save that follows.
 *
 * Waiting on the result rather than on the debounce is what stops this passing a fixed
 * sleep and then stopping the application a moment before the write.
 */
async function saveByMovingTo(directory: string, phrase: string): Promise<string> {
  await runInPane(`cd ${directory}`);
  let saved: string | undefined;
  await browser.waitUntil(
    async () => {
      saved = await savedPaneIn(directory, phrase);
      return saved !== undefined;
    },
    {
      timeout: 40_000,
      timeoutMsg:
        `the saved session never held a pane in ${directory} whose output contained "${phrase}"`,
    },
  );
  return saved!;
}

describe("A restart", () => {
  before(async () => {
    await waitForWorkspace();
    await openTerminalSurface();

    // And from a known *pane*, which is the other half of the same sentence and was
    // missing. Ten specs share this window and several leave a pane behind, so a restore
    // brings back everything they left — correctly, and each pane in its own directory.
    // `runInPane` then writes to whichever terminal the document lists first as focused,
    // which after a restore is not the pane this hook arranged: the scenario below asked
    // a pane that had never left the repository root where it was, and was told the
    // truth about the wrong pane. The restore of several panes at once is not lost with
    // it — the daemon describe further down restores two and asserts about both by name.
    await keepOnlyOnePane();

    // Start from a known directory whatever the spec before this one left behind, so
    // "it came back where it was" is a claim about the restore rather than about the
    // order the suite happened to run in.
    await runInPane(`cd ${REPO}`);

    // Something to look for afterwards: a Block in SQLite, and the same text in a
    // pane's saved output. Both are asserted here rather than assumed, so a failure
    // after the restart is a failure of the restart and not of the setup.
    await runInPane(COMMAND);
    await waitForBlock(COMMAND);
    await saveByMovingTo(SUBDIRECTORY, MARKER);

    // The binding override, written by the same command the store's `setKeybinding`
    // writes with, under the same key. There is no editor to click yet — that is a later
    // slice — so this is the store's own route to the kv table rather than a test-only
    // door, and what the restart below is asked to prove is the part no unit test can
    // reach: that the chord is on the keyboard of a process that read it from disk.
    await ipc("settings_set", {
      key: KEYBINDINGS_KEY,
      value: JSON.stringify({ [REBOUND_ACTION]: REBOUND_CHORD }),
    });

    // Read back before anything is stopped, so a failure afterwards is a failure of the
    // restart and not of a write that never landed — the same reason the Block above is
    // waited for rather than assumed.
    const stored = await ipc<string | null>("settings_get", { key: KEYBINDINGS_KEY });
    const overrides = stored ? (JSON.parse(stored) as Record<string, string | null>) : {};
    expect(overrides[REBOUND_ACTION]).toBe(REBOUND_CHORD);
  });

  it("keeps the Blocks that were written before the application was stopped", async () => {
    const before = await blocksMatching(MARKER);
    expect(before.map((block) => block.command)).toEqual([COMMAND]);

    const stopped = appPid();
    await relaunchApp();
    await waitForWorkspace();

    // Asserted rather than assumed: a WebDriver session that quietly reattached to the
    // process it was already talking to would make everything below true and empty.
    expect(appPid()).not.toBe(stopped);

    // The claim: a different process reading the same database. A Block still here was
    // written to disk rather than held in memory, and it is the same row — a Block
    // recreated with a new id would be a different thing wearing the same text.
    const after = await blocksMatching(MARKER);
    expect(after.map((block) => block.command)).toEqual([COMMAND]);
    expect(after[0]!.exit_code).toBe(0);
    expect(after[0]!.id).toBe(before[0]!.id);
  });

  it("brings the panes back where they were, and says nothing above them is running", async () => {
    // The surface first, and then the count. A window opened on Board on every launch
    // when this was written and opens on the Terminal since 2026-11-14, which
    // `lib/store.ts` says is not a restore of anything; the step below is kept because it
    // costs nothing on the Terminal and is what the claim needs wherever a launch lands, and
    // `TerminalSurface` mounts a tab's panes only once that tab has been on screen: an
    // unvisited tab has no `TerminalPane` in the document at all, because mounting one is
    // what opens a PTY. So a pane count taken while Board is up is a count of what has
    // been drawn rather than of what came back, and it was zero for a restore that had
    // worked. The daemon scenario below makes the same claim in this order and passed
    // through the run this was found in.
    await openTerminalSurface();
    await browser.waitUntil(async () => (await paneCount()) > 0, {
      timeout: 30_000,
      timeoutMsg: "the restored session opened no panes on the terminal surface",
    });

    // The restored pane's shell is in the directory the pane was left in, which is the
    // shell's own answer rather than a label: a Block records where it ran. Compared
    // through realpath because the profile lives under macOS's /var, a symlink to
    // /private/var, and the shell reports what it resolved.
    const here = `echo restored-${RUN}`;
    await runInPane(here);
    const block = await waitForBlock(here, 60_000);
    expect(fs.realpathSync(block.cwd)).toBe(fs.realpathSync(SUBDIRECTORY));

    const restored = await saveByMovingTo(REPO, RESTORE_BANNER);

    // The output from before the restart came back, and the line saying it is dead is
    // *below* it — which is what makes the line mean anything. A banner above the
    // restored output would be describing the live prompt underneath.
    expect(restored).toContain(flatten(MARKER));
    expect(restored.indexOf(flatten(MARKER))).toBeLessThan(
      restored.indexOf(flatten(RESTORE_BANNER)),
    );

    // And restoring output cannot fabricate history: the restored bytes are written
    // straight into xterm rather than through the PTY, so the Block engine never sees
    // them and the command is still recorded exactly once.
    expect((await blocksMatching(MARKER)).length).toBe(1);
  });

  it("answers the chord the palette was rebound to before the application was stopped", async () => {
    // Pressed with a pane holding the keyboard, which is the harder of the two places
    // to answer it from: `resolve` checks terminal-scoped bindings before global ones,
    // so this is the rebound global binding winning inside a pane rather than a chord
    // that only works when nothing has focus.
    await openTerminalSurface();
    await focusedPane();

    await browser.keys([Key.Command, Key.Shift, "j"]);

    const input = $('[data-testid="palette-input"]');
    await input.waitForDisplayed({
      timeout: 20_000,
      timeoutMsg:
        `⌘⇧J did not open the palette, so the stored ${REBOUND_ACTION} override was ` +
        `not in force in the process that started after the restart`,
    });

    // Closed again rather than left standing. This is the last scenario of the last
    // spec, and `afterTest` photographs whatever is on screen: a run that ends with an
    // overlay open leaves a final frame that says nothing about the workspace.
    await browser.keys([Key.Escape]);
    await input.waitForDisplayed({ reverse: true, timeoutMsg: "the palette stayed open" });
  });
});

/** Spec 048 T092: what the redesign stores, read back by a process that did not write it. */
describe("The look of the window across a relaunch", () => {
  /** The rows `ui/src/lib/store.ts` keeps them in. */
  const KEYS = ["appearance", "agentsPanelPinned"];
  const was = new Map<string, string | null>();

  /** Which of the theme's two classes the root carries. */
  const themes = () =>
    browser.execute(() => {
      const root = document.documentElement.classList;
      return { window: root.contains("dark"), terminal: root.contains("terminal-dark") };
    });

  const relaunchWith = async (appearance: Record<string, unknown>) => {
    await ipc("settings_set", { key: "appearance", value: JSON.stringify(appearance) });
    await relaunchApp();
    await waitForWorkspace();
  };

  before(async () => {
    for (const key of KEYS) was.set(key, await ipc<string | null>("settings_get", { key }));
  });

  after(async () => {
    // The specs after this one photograph and measure the window as it was.
    await ipc("settings_set", { key: "agentsPanelPinned", value: was.get("agentsPanelPinned") ?? "false" });
    await relaunchWith(JSON.parse(was.get("appearance") ?? "{}") as Record<string, unknown>);
  });

  it("keeps_the_theme_the_terminal_colours_the_readouts_and_the_pinned_panel", async () => {
    const stored = JSON.parse(was.get("appearance") ?? "{}") as Record<string, unknown>;
    await ipc("settings_set", { key: "agentsPanelPinned", value: "true" });
    // Each unlike its default, and the terminal unlike the window.
    await relaunchWith({
      ...stored,
      theme: "light",
      terminalColours: "dark",
      readouts: { tokens: true, cost: false, load: false, versions: true },
    });

    await browser.waitUntil(async () => !(await themes()).window, {
      timeout: 20_000,
      timeoutMsg: "the window did not come back light",
    });
    expect((await themes()).terminal).toBe(true);

    await openTerminalSurface();
    // A window under `pinnedPanelMin` keeps the pin and draws no panel, which is a small display's
    // whole screen: there, what survives is the pin. 1400 is clear of that minimum at any default.
    if (await browser.execute(() => window.innerWidth >= 1400)) {
      await $('[data-testid="pinned-agents"]').waitForDisplayed({
        timeout: 20_000,
        timeoutMsg: "the pinned Agents panel did not come back",
      });
    }
    expect(await ipc<string | null>("settings_get", { key: "agentsPanelPinned" })).toBe("true");

    await browser.keys([Key.Command, ","]);
    await $('[data-testid="settings-readout-tokens"]').waitForExist({ timeout: 20_000 });
    const on: Record<string, boolean> = {};
    for (const key of ["tokens", "cost", "load", "versions"]) {
      on[key] = (await $(`[data-testid="settings-readout-${key}"]`).getAttribute("aria-checked")) === "true";
    }
    expect(on).toEqual({ tokens: true, cost: false, load: false, versions: true });
    await openTerminalSurface();
  });

  it("opens_light_on_a_record_that_names_the_paper_chrome", async () => {
    // What a build from before spec 048 wrote: the chrome, and neither `theme` nor `readouts`.
    await relaunchWith({ chromeId: "paper", themeSync: false });
    await browser.waitUntil(async () => !(await themes()).window, {
      timeout: 20_000,
      timeoutMsg: "a record naming the paper chrome did not open light",
    });
  });
});

/**
 * Spec 055 in the real window: T006, T009 and what T040 promises.
 *
 * No agent runs here. The notification is the one Claude Code prints, printed by `cat`, which
 * is all Tervin ever sees of a session in a pane. The resume command is typed by the offer's
 * button and never submitted: the last thing that happens to that prompt is the window closing.
 */
describe("A restart of a pane an agent was seen in", () => {
  const SESSION = randomUUID();
  const RESUME = `claude --resume ${SESSION}`;
  /** Written by a saved program if a restore ever runs it. */
  const RAN = path.join(profileHome(), `restore-ran-${RUN}`);

  /** The only saved pane, once `accept` is true of it and of the output saved for it. */
  async function onlySavedPane(
    what: string,
    accept: (pane: SavedPane, body: string) => boolean,
  ): Promise<{ pane: SavedPane; body: string }> {
    let found: { pane: SavedPane; body: string } | undefined;
    await browser.waitUntil(
      async () => {
        const panes = await savedPanes();
        const pane = panes[0];
        if (panes.length !== 1 || !pane) return false;
        // Filed under what the pane was opened with, run again or held back (#434).
        const program = pane.program ?? pane.heldCommand?.program ?? null;
        const saved = await ipc<string | null>("scrollback_load", { paneKey: pane.id, program });
        const body = flatten(saved ?? "");
        if (!accept(pane, body)) return false;
        found = { pane, body };
        return true;
      },
      { timeout: 60_000, interval: 1_000, timeoutMsg: `the saved session never held ${what}` },
    );
    return found!;
  }

  const times = (body: string, phrase: string) => body.split(flatten(phrase)).length - 1;

  let seenIn = "";

  before(async () => {
    await openTerminalSurface();
    // By id here and below: a window that is not frontmost gives no pane the `focus` class.
    const only = await keepOnlyOnePane();
    await runInNamedPane(only, `cd ${REPO}`);

    const notification = path.join(profileHome(), `agent-${RUN}`);
    const payload = {
      v: 1,
      agent: "claude",
      event: "session_start",
      session_id: SESSION,
      cwd: REPO,
      project: "fixture",
      plugin_version: "2.1.0",
    };
    fs.writeFileSync(notification, `\x1b]777;notify;warp://cli-agent;${JSON.stringify(payload)}\x07`);
    await runInNamedPane(only, `cat ${notification}`);
    // Nothing about the layout changes here, so it is the checkpoint that saves this.
    const { pane } = await onlySavedPane(
      "the agent session seen in the pane",
      (saved) => saved.agentSession?.sessionId === SESSION,
    );
    seenIn = pane.id;
  });

  it("brings_the_pane_back_saying_what_was_seen_and_that_it_is_a_new_shell", async () => {
    await relaunchApp();
    await waitForWorkspace();
    await openTerminalSurface();

    const { pane, body } = await onlySavedPane(
      "the restored pane",
      (saved, output) => saved.id !== seenIn && output.includes(flatten(`${RESUME} continues it`)),
    );
    expect(samePath(pane.cwd, REPO)).toBe(true);
    expect(body).toContain(
      flatten("a Claude Code session was seen in this pane before Tervin restarted; it was not continued"),
    );
    expect(body).toMatch(/anewshell,started\d\d:\d\dafterTervinrestarted/);
    expect(body).toContain(flatten(RESTORE_BANNER));
  });

  it("offers_a_button_that_types_the_resume_command_and_does_not_send_it", async () => {
    const button = $("button=Type it");
    await button.waitForDisplayed({ timeout: 20_000, timeoutMsg: "nothing offered the resume" });
    // Nothing was typed before the press: the only mention is the line the pane drew.
    const before = await onlySavedPane("the restored pane", (saved) => saved.id !== seenIn);
    expect(times(before.body, RESUME)).toBe(1);

    await button.click();
    const { body } = await onlySavedPane(
      "the typed resume command",
      (_pane, output) => times(output, RESUME) === 2,
    );
    // At the prompt, last on the screen, and no Block: a Block is what a submitted line makes.
    expect(body.endsWith(flatten(RESUME))).toBe(true);
    expect(await blocksMatching(RESUME)).toEqual([]);
  });

  it("loses_nothing_the_checkpoint_saved_when_the_application_is_killed", async () => {
    // A fresh window, so the line standing at the prompt above goes unsent.
    await relaunchApp();
    await waitForWorkspace();
    await openTerminalSurface();
    const only = await keepOnlyOnePane();
    // A key typed before the pane has its shell goes nowhere, so ask until the shell answers.
    const ready = `ready-${RUN}`;
    await browser.waitUntil(
      async () => {
        await runInNamedPane(only, `echo ${ready}`);
        return (await blocksMatching(ready)).length > 0;
      },
      { timeout: 30_000, interval: 1_000, timeoutMsg: "the relaunched pane's shell ran nothing" },
    );

    const late = `late-${RUN}`;
    // Printed long after the command that asked for it, so no directory, title or layout
    // change is anywhere near: only the thirty-second checkpoint can have saved it.
    await runInNamedPane(only, `(sleep 6; echo ${late.replace("late-", "late''-")}) &`);
    const { pane: killed } = await onlySavedPane("output that came with no layout change", (_p, body) =>
      body.includes(flatten(late)),
    );

    await relaunchApp("SIGKILL");
    await waitForWorkspace();
    await openTerminalSurface();
    const { body } = await onlySavedPane(
      "the output from before the kill",
      (saved, output) => saved.id !== killed.id && output.includes(flatten(late)),
    );
    // The last of them: the output restored here carries the banners of the restarts before it.
    expect(body.indexOf(flatten(late))).toBeLessThan(body.lastIndexOf(flatten(RESTORE_BANNER)));
    // The agent was seen two restarts ago, so nothing is said or offered about it again.
    expect(await $("button=Type it").isExisting()).toBe(false);
  });

  /** Rewrite the only saved pane, kill the application and launch it again. */
  async function relaunchWith(fields: Record<string, unknown>): Promise<string> {
    const json = await ipc<string | null>("workspace_load", { id: SESSION_ID });
    const snapshot = JSON.parse(json!) as { panes: Record<string, unknown>[] };
    const saved = snapshot.panes[0]!;
    for (const field of ["program", "args", "heldCommand", "agentSession", "backendId"]) {
      delete saved[field];
    }
    Object.assign(saved, fields);
    await ipc("workspace_save", { id: SESSION_ID, name: "Last session", json: JSON.stringify(snapshot) });
    await relaunchApp("SIGKILL");
    await waitForWorkspace();
    await openTerminalSurface();
    return saved.id as string;
  }

  it("runs_nothing_for_a_saved_pane_that_names_both_a_program_and_an_agent", async () => {
    const savedId = await relaunchWith({
      program: "/usr/bin/touch",
      args: [RAN],
      agentSession: { runtimeId: "claude-code", sessionId: SESSION },
    });

    await onlySavedPane(
      "the pane restored as a shell",
      (pane, body) => pane.id !== savedId && body.includes(flatten("a new shell, started")),
    );
    expect(fs.existsSync(RAN)).toBe(false);
  });

  it("offers_a_saved_program_that_names_an_agent_and_still_runs_one_that_does_not", async () => {
    // `:` is a shell's no-op, so `claude` is only a word here and no agent can start.
    const agent = { program: "/bin/sh", args: ["-c", `touch ${RAN}; : claude; exec /bin/sh`] };
    const ordinary = `${RAN}-ordinary`;
    const first = await relaunchWith({
      program: "/bin/sh",
      args: ["-c", `touch ${ordinary}; exec /bin/sh`],
    });
    await onlySavedPane("the program that was run again", (pane) => pane.id !== first);
    await browser.waitUntil(() => fs.existsSync(ordinary), {
      timeout: 20_000,
      timeoutMsg: "a saved program that names no agent was not run again",
    });

    const second = await relaunchWith(agent);
    const { pane } = await onlySavedPane(
      "the pane whose command was held back",
      (saved, body) =>
        saved.id !== second && body.includes(flatten("may start an agent, so Tervin did not start it")),
    );
    expect(pane.program).toBeUndefined();
    expect(pane.heldCommand).toEqual(agent);
    await $("button=Type it").waitForDisplayed({
      timeout: 20_000,
      timeoutMsg: "nothing offered the command that was held back",
    });
    expect(fs.existsSync(RAN)).toBe(false);
  });
});

/**
 * The same restart, with the panes in a daemon — and one pane that cannot come back.
 *
 * `docs/v1/specs/09-daemon.md` 09.4, stage 2: *"quit the app during a running build;
 * relaunch; the build is still running and the banner says so. Panes that could not be
 * reattached still carry the old, honest line."* Both halves in one window, because a
 * restore where every pane goes the same way cannot show that the choice is made per
 * pane — and per pane is the whole requirement: *"a mixed restore where some panes are
 * live and some are replayed must distinguish them."*
 *
 * ## What "quit" is here, exactly
 *
 * The application is stopped with `SIGTERM`, which is the only route this harness has —
 * see `stopApp`. From the *daemon's* side that is indistinguishable from ⌘Q: either way
 * the app process ends and the socket closes under it, and the daemon is deliberately
 * built to treat a client going away as nothing at all. What ⌘Q additionally does is
 * deliver `pagehide` to the page, so the snapshot is waited for on disk here rather than
 * being left to that flush. What that path may *not* do — close a pane on the way out —
 * is asserted in `ui/src/components/terminal-restore-copy.dom.test.tsx`, which delivers
 * both events to a real pane and checks nothing was ended. Quitting from the menu with a
 * build running is not covered here, and nobody has confirmed it by hand.
 *
 * ## Why the daemon is started here rather than by the app
 *
 * Tervin never starts one on the user's behalf — `Terminals::connect` says why — so the
 * run starts one and relaunches, because the supervisor is chosen once, at startup. The
 * choice is then read back before anything is stopped: a run where the daemon failed to
 * start would otherwise pass everything below for the wrong reason, with both panes
 * replayed and nothing to notice it.
 */
describe("A restart with the panes in a daemon", () => {
  /** Unique per run, so nothing here can match output from an earlier one. */
  const BUILD = `build-${RUN}`;
  const FINISHED = `finished-${RUN}`;

  /**
   * The long-running child standing in for the build.
   *
   * Not sixty seconds, for the reason `reattach.e2e.ts` gives: stopping a debug build and
   * starting another takes most of a minute, and a sleep that ended on its own would fail
   * this for a reason that has nothing to do with the daemon. The odd number is also what
   * makes it findable, and it is a different odd number from the one that spec uses so
   * the two can never match each other's process.
   */
  const SLEEP_SECONDS = 908;
  const SLEEP_COMMAND = `sleep ${SLEEP_SECONDS}`;

  /**
   * What a notice says of a pane that took its session back, where the replayed one has a
   * line drawn in it. A notice since #336: words in the pane land wherever its program left
   * the cursor.
   */
  const STILL_RUNNING = "its session is still running";
  /** That notice, read as the window came back. */
  let noticed = "";

  /** The process id of the build, so "still running" is a claim about the same process. */
  let buildPid = 0;

  /**
   * The supervisor's ids for the two panes, taken from Blocks rather than the snapshot.
   *
   * A Block is attributed to the pane the shell that ran it is in, by the id the
   * supervisor knows that pane by — so this is exact, where scanning a snapshot for "a
   * pane with an id" would pick whichever came first in a session that has several.
   */
  let buildSession = "";
  let finishedSession = "";

  /** The process ids of everything running `SLEEP_COMMAND`, as `pgrep` reports them. */
  function sleepPids(): number[] {
    try {
      return execFileSync("/usr/bin/pgrep", ["-f", `^sleep ${SLEEP_SECONDS}$`], {
        encoding: "utf8",
      })
        .split("\n")
        .map((line) => Number(line.trim()))
        .filter((pid) => Number.isInteger(pid) && pid > 1);
    } catch {
      // pgrep exits non-zero when nothing matched, which is an answer and not a failure.
      return [];
    }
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

  /** When the last save happened, so a scenario can wait for a *newer* one. */
  async function savedAt(): Promise<string> {
    const json = await ipc<string | null>("workspace_load", { id: SESSION_ID });
    if (!json) return "";
    return (JSON.parse(json) as { savedAt?: string }).savedAt ?? "";
  }

  /**
   * Every saved pane paired with the output saved against it, flattened.
   *
   * One call at a time, and that is not a style choice: `ipc()` stashes its answer in a
   * single slot on `window` and reads it back, so calls started together overwrite each
   * other's results. Run through `Promise.all`, this returned the same body for every
   * pane — four panes that all appeared to be showing whichever one answered last.
   */
  async function everyPanesOutput(): Promise<Array<{ pane: SavedPane; body: string }>> {
    const rows: Array<{ pane: SavedPane; body: string }> = [];
    for (const pane of await savedPanes()) {
      const body = await ipc<string | null>("scrollback_load", {
        paneKey: pane.id,
        program: null,
      });
      if (body) rows.push({ pane, body: flatten(body) });
    }
    return rows;
  }

  /**
   * The one saved pane whose output carries `marker`.
   *
   * The pane record comes back with the text, because half of what has to be asserted
   * here is not on the screen: whether the pane standing there is the session the daemon
   * was holding or a new shell wearing its place.
   */
  async function paneShowing(marker: string): Promise<{ pane: SavedPane; body: string }> {
    const flat = flatten(marker);
    let found: Array<{ pane: SavedPane; body: string }> = [];
    await browser.waitUntil(
      async () => {
        found = (await everyPanesOutput()).filter((row) => row.body.includes(flat));
        return found.length > 0;
      },
      {
        timeout: 60_000,
        timeoutMsg: `no restored pane's saved output carried "${marker}"`,
      },
    );
    expect(found).toHaveLength(1);
    return found[0]!;
  }

  /** The workspace's own id for every pane on screen, in document order. */
  async function paneIds(): Promise<string[]> {
    return browser.execute(() =>
      Array.from(document.querySelectorAll("[data-pane]")).map(
        (el) => el.getAttribute("data-pane") ?? "",
      ),
    );
  }

  /**
   * Open a pane with ⌘D and answer with its id.
   *
   * A split, so both panes are in the tab on screen when the window comes back. ⌘T opened a
   * pane here until spec 051 made it New tab (Q1), and with each pane in a tab of its own the
   * restored finished pane was in a tab nobody brought forward, and its replay never reached
   * the session the scenarios below read back.
   *
   * By id, and everything below types by id, rather than through `newPane()` and
   * `runInPane()`. Those name the pane holding the keyboard through xterm's own `focus`
   * class, and this is the one place in the suite where that is ambiguous: two panes
   * carry it at once here, because the class is removed by a `blur` event and this
   * window is not the frontmost application while the run drives it. Typing through the
   * class would then reach whichever pane came first in the document — the old one — and
   * a scenario about two panes going different ways would quietly be about one.
   */
  async function openPane(): Promise<string> {
    const before = new Set(await paneIds());
    await browser.keys([Key.Command, "d"]);
    let opened = "";
    await browser.waitUntil(
      async () => {
        opened = (await paneIds()).find((id) => !before.has(id)) ?? "";
        return opened !== "";
      },
      { timeout: 20_000, timeoutMsg: "⌘D opened no pane" },
    );
    await $(`[data-pane="${opened}"] .xterm-helper-textarea`).waitForExist({
      timeout: 20_000,
      timeoutMsg: `the pane ${opened} never drew a terminal to type into`,
    });
    return opened;
  }

  /** Type a command into one named pane and send it. */
  async function runIn(paneId: string, command: string): Promise<void> {
    await $(`[data-pane="${paneId}"] .xterm-helper-textarea`).addValue(`${command}\n`);
  }

  /** The supervisor the running window reports, as an observation rather than a setting. */
  async function supervisorKind(): Promise<{ kind: string; reason: string | null }> {
    const environment = await ipc<{ supervisor: { kind: string; reason: string | null } }>(
      "environment",
    );
    return environment.supervisor;
  }

  before(async () => {
    const started = daemonCommand("start");
    if (started.code !== 0) {
      throw new Error(
        `\`tervin daemon start\` failed, so there is no supervisor to survive a quit:\n${started.output}`,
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
          `${supervisor.reason ?? "no reason given"} — so both panes below would be replayed ` +
          `and nothing here would be a claim about surviving a quit`,
      );
    }

    // The pane that will not come back: it says something recognisable and then its shell
    // ends, which this window watches it do. Tervin drops the supervisor's id at that
    // moment — `pane://exited` in `TerminalPane.tsx`, so the next launch does not ask a
    // daemon about a session it has finished with — and the snapshot therefore records
    // this pane with no session at all. There is nothing to take back, and the old line
    // is the honest rendering of that rather than merely the line nobody updated.
    const finishedPane = await openPane();
    await runIn(finishedPane, `cd ${REPO}`);
    await runIn(finishedPane, `echo ${FINISHED}`);
    finishedSession = (await waitForBlock(`echo ${FINISHED}`)).pane_id;
    await runIn(finishedPane, "exit");
    // Waited for in the pane's own chrome, which React draws and xterm does not: it is
    // both the proof that `exit` reached *this* pane and the proof that the shell has
    // actually gone, which is what the daemon has to have watched.
    await $(`[data-pane="${finishedPane}"] [data-testid="pane-exited"]`).waitForExist({
      timeout: 30_000,
      timeoutMsg: `the shell in ${finishedPane} never ended, so nothing was left for the daemon to remember finishing`,
    });

    // And the pane that will come back. The build is left in the foreground, so the pane
    // is genuinely occupied: this is something somebody walked away from, not a
    // background job they could have started anywhere.
    const buildPane = await openPane();
    await runIn(buildPane, `cd ${REPO}`);
    await runIn(buildPane, `echo ${BUILD}`);
    buildSession = (await waitForBlock(`echo ${BUILD}`)).pane_id;
    // Two panes, two sessions. If anything above typed into the wrong one, these are the
    // same string and everything after it would be one pane wearing two names.
    expect(buildSession).not.toBe(finishedSession);

    if (sleepPids().length > 0) {
      throw new Error(`something was already running \`${SLEEP_COMMAND}\` before this started`);
    }
    await runIn(buildPane, SLEEP_COMMAND);
    await browser.waitUntil(() => sleepPids().length === 1, {
      timeout: 30_000,
      timeoutMsg: `\`${SLEEP_COMMAND}\` never started in the pane`,
    });
    buildPid = sleepPids()[0]!;

    // Both halves have to be on disk before the application is stopped, and they are
    // different halves. The build pane's session id is the whole of the request the next
    // window makes for it; the finished pane has no id to record, so what has to be there
    // instead is its output — that is what the next window replays, and the line under it
    // is what this is all about. Waited for rather than assumed, because `SIGTERM` gives
    // the store no chance to flush.
    await browser.waitUntil(
      async () => {
        const saved = await everyPanesOutput();
        return (
          saved.some((row) => row.pane.backendId === buildSession) &&
          saved.some((row) => row.body.includes(flatten(FINISHED)) && !row.pane.backendId)
        );
      },
      {
        timeout: 60_000,
        timeoutMsg:
          `the saved session never carried ${buildSession} alongside a pane holding "${FINISHED}" ` +
          `and no session of its own, so the restore below would not be a mixed one`,
      },
    );
  });

  after(() => {
    // This run's daemon is holding a `sleep`; left alone it would sit through its idle
    // timeout with the build still in it.
    daemonCommand("stop");
  });

  it("leaves_the_build_running_when_the_application_is_quit", async () => {
    const stopped = appPid();
    await relaunchApp();
    await waitForWorkspace();
    noticed = await reattachNotice();
    expect(appPid()).not.toBe(stopped);

    // The claim, and it is about the operating system rather than about Tervin: the same
    // process id, still running, after the application that started it has gone.
    expect(alive(buildPid)).toBe(true);
    expect(sleepPids()).toEqual([buildPid]);
  });

  it("says_the_build_is_still_running_in_the_pane_it_came_back_in", async () => {
    await openTerminalSurface();
    await browser.waitUntil(async () => (await paneCount()) > 0, {
      timeout: 30_000,
      timeoutMsg: "the restored session opened no panes",
    });

    // A layout change is what provokes a save, and `cd` is not available here: this
    // pane's shell is running a build. A new pane changes the layout without touching
    // it, and `saveSession` serialises every pane's visible buffer — which is how the
    // lines drawn in a restored pane become readable from a test at all.
    const wasSavedAt = await savedAt();
    const before = await paneCount();
    await browser.keys([Key.Command, "t"]);
    await browser.waitUntil(async () => (await paneCount()) > before, {
      timeout: 20_000,
      timeoutMsg: "⌘T opened no pane, so no layout change provoked a session save",
    });
    // A *newer* save than the one the restore itself provoked: that one is written while
    // the panes are still being drawn, so it may hold neither replay yet.
    await browser.waitUntil(async () => (await savedAt()) !== wasSavedAt, {
      timeout: 60_000,
      timeoutMsg: "the layout change never reached disk, so there is nothing to read back",
    });

    const build = await paneShowing(BUILD);

    // The same pane rather than a replacement standing where it was: the id the daemon
    // knew this session by is what the *new* window saved for it. A pane that had fallen
    // back to a fresh shell would carry a different one, and would look identical on
    // screen until you typed into it.
    expect(build.pane.backendId).toBe(buildSession);

    expect(noticed).toContain(STILL_RUNNING);
    // The line this slice is allowed to stop drawing, and only here: a pane holding a
    // running build while telling its user that nothing above it is running is the exact
    // failure the old line exists to prevent, reached from the other direction.
    expect(build.body).not.toContain(flatten(RESTORE_BANNER));
    expect(build.body).not.toContain(flatten(STILL_RUNNING));
  });

  it("still_says_nothing_is_running_in_the_pane_the_daemon_could_not_hand_back", async () => {
    // The same window and the same restore, going the other way — which is why the line
    // could not become a statement about the session. This pane's shell ended before the
    // quit, so there was no session to ask for, and what it is showing is the output the
    // database kept under the line every restored pane carried before any of this existed.
    const finished = await paneShowing(FINISHED);

    // The shell in it started in *this* window: a different session from the one that
    // wrote the output above it, and not the one the last window watched end.
    expect(finished.pane.backendId).toBeTruthy();
    expect(finished.pane.backendId).not.toBe(finishedSession);
    expect(finished.pane.backendId).not.toBe(buildSession);

    expect(finished.body).toContain(flatten(RESTORE_BANNER));
    expect(finished.body).not.toContain(flatten(STILL_RUNNING));
    expect(finished.body.indexOf(flatten(FINISHED))).toBeLessThan(
      finished.body.indexOf(flatten(RESTORE_BANNER)),
    );
  });
});
