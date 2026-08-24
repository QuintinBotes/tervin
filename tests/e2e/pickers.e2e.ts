/**
 * The three pickers fill the pane, and none of them runs anything.
 *
 * `docs/TESTING.md` §4.5: *"In all three: **Enter fills the pane and does not run.**
 * Verify by pressing Enter and confirming nothing executed until you pressed Return
 * again."* It is the rule the directory picker, the history picker and the saved
 * commands all state in their own footers, and it matters most for the last of them —
 * a saved command is often the destructive kind, and seeing the filled-in line before
 * sending it is the whole safeguard.
 *
 * ## How "it filled the pane" is asserted
 *
 * Not by reading the screen. Each scenario presses Return in the terminal afterwards
 * and watches what the shell then runs: a Block appears carrying exactly the line the
 * picker put there. That is stronger than a screen scrape — it is the shell's own
 * report of what it received — and it makes the negative half unambiguous, because
 * the Block cannot exist before the second Return.
 *
 * `ui/src/components/surfaces.dom.test.tsx` already asserts that the three footers say
 * this. What was untested was whether it is true, and these three commands were among
 * the ten that spec 01 found defined and never registered — so a scenario that called
 * the backend directly would go green on a build where the picker does nothing.
 *
 * Local only: every command runs in the throwaway profile's fixture repository.
 */
import path from "node:path";
import { Key } from "webdriverio";
import { profileHome } from "./app";
import { fixtureRepo } from "./fixture";
import { waitForWorkspace } from "./ipc";
import {
  blocksMatching,
  openTerminalSurface,
  runInPane,
  submitPane,
  waitForBlock,
} from "./pane";

/** Unique per run, so a re-run inside one profile cannot match the previous one. */
const RUN = Date.now().toString(36);

const REPO = fixtureRepo(profileHome());
/** A directory the pickers can only know about because a pane was in it. */
const VISITED = path.join(REPO, "docs");

/** Wait for a picker's query box to be gone. */
async function waitForClosed(testid: string, why: string) {
  await $(`[data-testid="${testid}"]`).waitForExist({ reverse: true, timeoutMsg: why });
}

/** Open a picker by its shortcut and wait for its query box. */
async function openPicker(keys: string[], testid: string) {
  await browser.keys([Key.Command, ...keys]);
  const input = $(`[data-testid="${testid}"]`);
  await input.waitForDisplayed({ timeoutMsg: `the ${testid} picker did not open` });
  return input;
}

/**
 * Type `query`, wait until the highlighted row is the one wanted, and take it.
 *
 * The highlighted row is asserted before Return is pressed, because Return takes
 * whichever row is highlighted — a scenario that pressed it into a list it had not
 * looked at would be asserting about whatever sorted first that day. Read from
 * `aria-selected` rather than from position, since that is the same fact the interface
 * itself is publishing to a screen reader.
 */
async function takeHighlightedResult(
  query: string,
  input: ReturnType<typeof $>,
  resultId: string,
  expected: string,
) {
  await input.setValue(query);
  const selected = `[data-testid="${resultId}"][aria-selected="true"]`;
  await browser.waitUntil(
    async () => {
      const rows = await $$(selected).map((row) => row.getText());
      return rows.length === 1 && rows[0]!.includes(expected);
    },
    {
      timeout: 15_000,
      timeoutMsg: `"${query}" did not highlight a row containing ${expected}`,
    },
  );
  await browser.keys([Key.Enter]);
}

describe("A picker", () => {
  before(async () => {
    await waitForWorkspace();
    await openTerminalSurface();

    // The pickers are fed by what has actually been run: a directory is offered
    // because a pane was in it, and a command because it was run. Both are seeded
    // here through the terminal rather than written into the database, so the
    // scenario also fails if the recording side breaks.
    //
    // The seeding `cd` is relative while the picker fills in an absolute path, and
    // that is deliberate: they are different command text, so "the picker did not run
    // anything" cannot be satisfied by the Block this hook just made.
    await runInPane(`cd ${REPO}`);
    await waitForBlock(`cd ${REPO}`);
    await runInPane("cd docs");
    await waitForBlock("cd docs");
    await runInPane(`echo history-${RUN}`);
    await waitForBlock(`echo history-${RUN}`);
    // Back where it started, so the pane a later spec inherits is in the project root.
    await runInPane(`cd ${REPO}`);
  });

  it("puts a directory in the pane as a cd that has not been run", async () => {
    const input = await openPicker(["j"], "directory-jump-input");
    await takeHighlightedResult("docs", input, "directory-jump-result", VISITED);
    await waitForClosed("directory-jump-input", "the directory picker stayed open after Return");

    // Nothing ran. Waited on rather than sampled once: a `cd` that Return had
    // executed would arrive as a Block a moment later, and a single immediate check
    // would pass before it did.
    const command = `cd ${VISITED}`;
    await browser.pause(2_000);
    expect(await blocksMatching(command)).toEqual([]);

    // And the line really is sitting on the prompt: Return in the *terminal* runs it.
    await submitPane();
    const block = await waitForBlock(command);
    expect(block.command).toBe(command);
  });

  it("puts a command from history in the pane without running it again", async () => {
    const command = `echo history-${RUN}`;
    expect((await blocksMatching(command)).length).toBe(1);

    const input = await openPicker(["r"], "command-history-input");
    await takeHighlightedResult(command, input, "command-history-result", command);
    await waitForClosed("command-history-input", "the history picker stayed open after Return");

    // Still run once, not twice — the count is what makes "it did not run" checkable
    // for a command that has run before, which is the whole point of this picker.
    await browser.pause(2_000);
    expect((await blocksMatching(command)).length).toBe(1);

    await submitPane();
    await browser.waitUntil(async () => (await blocksMatching(command)).length === 2, {
      timeout: 30_000,
      timeoutMsg: "Return in the pane did not run the command the picker filled in",
    });
  });

  it("fills a saved command's holes in and still leaves it to be sent", async () => {
    const name = `greeting-${RUN}`;
    const value = `saved-${RUN}`;

    await browser.keys([Key.Command, Key.Shift, "s"]);
    await $('[data-testid="saved-commands-input"]').waitForDisplayed({
      timeoutMsg: "⌘⇧S did not open the saved commands",
    });
    await $('[data-testid="saved-commands-new"]').click();
    await $('[data-testid="saved-command-name"]').setValue(name);
    await $('[data-testid="saved-command-template"]').setValue("echo {{word}}");
    await $('[data-testid="saved-command-save"]').click();

    const input = $('[data-testid="saved-commands-input"]');
    await input.waitForDisplayed({ timeoutMsg: "saving a command did not return to the list" });
    await takeHighlightedResult(name, input, "saved-commands-result", name);

    // A command with a hole asks for it first. The preview above the button is the
    // line that will be typed, which is the safeguard this picker exists for.
    const hole = $('[data-testid="saved-command-value-word"]');
    await hole.waitForDisplayed({ timeoutMsg: "the saved command never asked for its parameter" });
    await hole.setValue(value);
    await $('[data-testid="saved-command-fill"]').click();

    const command = `echo ${value}`;
    await browser.pause(2_000);
    expect(await blocksMatching(command)).toEqual([]);

    await submitPane();
    const block = await waitForBlock(command);
    expect(block.command).toBe(command);
    expect(block.exit_code).toBe(0);
  });

  after(async () => {
    // A scenario that failed part-way through leaves an overlay holding the keyboard,
    // and the spec after this one would then fail for a reason that has nothing to do
    // with it. Closed through each picker's own Close button, which works whether or
    // not the query box still has focus.
    for (const picker of ["directory-jump", "command-history", "saved-commands"]) {
      const close = $(`[data-testid="${picker}-close"]`);
      if (await close.isExisting()) {
        await close.click();
        await waitForClosed(`${picker}-input`, `${picker} would not close`);
      }
    }
  });
});
