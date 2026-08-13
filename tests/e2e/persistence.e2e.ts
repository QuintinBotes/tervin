/**
 * What survives quitting Tervin, and what a restored pane says about itself.
 *
 * `docs/TESTING.md` §4.2 ends with *"then quit and relaunch. The Blocks are still
 * there. This is the one that proves persistence rather than in-memory state"*, and
 * §4.3 asks for the layout, the directories and the recent output to come back, with
 * each restored pane saying *"restored from your last session; nothing above is
 * running"* — because a restored screen is otherwise indistinguishable from a live
 * one, and someone will believe a command is still running.
 *
 * None of that can be claimed without actually restarting the application, so this
 * spec does: it stops the process the run is driving, starts another against the same
 * profile, and points the same WebDriver session at it. That is why it runs last —
 * see `specsInOrder` in wdio.conf.ts.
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
 * The store writes a snapshot when the layout changes, debounced, and never on
 * ordinary output — otherwise a build log would be a database write per frame. A
 * pane's directory is part of that layout, so `cd` is both the gesture §4.3 describes
 * and the thing that makes a pane's visible history reach disk.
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
import fs from "node:fs";
import path from "node:path";
import { Key } from "webdriverio";
import { appPid, profileHome, relaunchApp } from "./app";
import { fixtureRepo } from "./fixture";
import { ipc, waitForWorkspace } from "./ipc";
import {
  blocksMatching,
  focusedPane,
  openTerminalSurface,
  paneCount,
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
 * ⌘⇧K is bound to nothing in `DEFAULT_BINDINGS`, and the palette's own ⌘K resolves to
 * `terminal.clear` while a pane has the keyboard — so on a build where the stored
 * override never reached the new process, this chord has no route to the palette at
 * all and the scenario fails rather than passing on the default binding.
 */
const REBOUND_ACTION = "palette.open";
const REBOUND_CHORD = "mod+shift+k";

interface SavedPane {
  id: string;
  cwd: string;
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
    await browser.waitUntil(async () => (await paneCount()) > 0, {
      timeout: 30_000,
      timeoutMsg: "the restored session opened no panes",
    });
    await openTerminalSurface();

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

    await browser.keys([Key.Command, Key.Shift, "k"]);

    const input = $('[data-testid="palette-input"]');
    await input.waitForDisplayed({
      timeout: 20_000,
      timeoutMsg:
        `⌘⇧K did not open the palette, so the stored ${REBOUND_ACTION} override was ` +
        `not in force in the process that started after the restart`,
    });

    // Closed again rather than left standing. This is the last scenario of the last
    // spec, and `afterTest` photographs whatever is on screen: a run that ends with an
    // overlay open leaves a final frame that says nothing about the workspace.
    await browser.keys([Key.Escape]);
    await input.waitForDisplayed({ reverse: true, timeoutMsg: "the palette stayed open" });
  });
});
