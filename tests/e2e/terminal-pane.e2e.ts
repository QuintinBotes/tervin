/**
 * A pane is a terminal, and it is *your* terminal.
 *
 * Nothing else matters if this is wrong, and there are two claims in it a machine can
 * settle. Both are about bytes rather than about pixels, so both are asserted from the
 * Block the shell produced: the command text a Block carries is the shell's own report
 * of the line it was handed, and the output is what it printed. A screen scrape would
 * say only what xterm drew, which here is a canvas.
 *
 * The rest — glyphs, `vim` redrawing on resize, a divider that can be grabbed — is
 * unchecked: nobody has run it by hand.
 *
 * Local only: every command runs in the throwaway profile's fixture repository.
 */
import fs from "node:fs";
import { PARENT_AGENT_SESSION, appPid, processDescription } from "./app";
import { ipc, waitForWorkspace } from "./ipc";
import {
  blockOutput,
  openScratchPane,
  openTerminalSurface,
  runInNamedPane,
  runInPane,
  waitForBlock,
  waitForBlockMatching,
} from "./pane";

/** Unique per run, so a re-run inside one profile cannot match the previous one. */
const RUN = `${Date.now().toString(36)}`;

describe("A terminal pane", () => {
  before(async () => {
    await waitForWorkspace();
    await openTerminalSurface();
  });

  it("is a clean shell rather than a continuation of the session Tervin was launched in", async () => {
    // The premise, asserted first and against the running process rather than against
    // the harness's intent: if the application does not actually hold the marker, the
    // check below passes by accident and proves nothing. `ps -E` reports the
    // environment of a process this user owns, which is the app the pane belongs to.
    const pid = appPid();
    expect(pid).not.toBeNull();
    expect(processDescription(pid!)).toContain(
      `CLAUDE_CODE_CHILD_SESSION=${PARENT_AGENT_SESSION}`,
    );

    const command = `echo "session:[$CLAUDE_CODE_CHILD_SESSION]"`;
    await runInPane(command);
    const block = await waitForBlock(command);

    // The shell's own answer. `claude` started in a pane that inherited this decides
    // it is a child session and stops saving transcripts, which is how the bug was
    // found — so an empty value here is the whole claim.
    const output = await blockOutput(block.id);
    expect(output).toContain("session:[]");
    expect(output).not.toContain(PARENT_AGENT_SESSION);
  });

  it("runs the whole of what you type into it, including the first character", async () => {
    const command = `echo first-character-${RUN}`;

    // Typed the moment the pane takes the keyboard, which is the gesture the manual
    // pass describes: a shell's line editor calls `tcsetattr` with `TCSAFLUSH` when it
    // starts reading, and anything already queued is destroyed rather than delivered
    // late. The visible symptom is `cho …` for `echo …` — a Block for a command that
    // does not exist.
    //
    // `openScratchPane` rather than `newPane`, and what that gives up is worth stating.
    // `newPane` waits for ⌘T alone to move the keyboard, and in this window it does not
    // reliably do so once any overlay has been opened — `settings-font.e2e.ts` runs
    // immediately before this spec and opens Settings. `tests/e2e/pane.ts` records that
    // as an open application question and this scenario is not the place to answer it,
    // so the pane is asked for the keyboard by name and by click. **This scenario no
    // longer says anything about where ⌘T puts the keyboard.** What it still says, and
    // what it is for, is that the first character of what is typed next survives.
    const fresh = await openScratchPane();
    await runInNamedPane(fresh, command);

    // Matched on the marker rather than on the whole line, so a shortened command
    // fails on the comparison — naming what did run — instead of timing out.
    const block = await waitForBlockMatching(`first-character-${RUN}`);
    expect(block.command).toBe(command);
    expect(block.exit_code).toBe(0);

    // And it ran in the pane that was just opened, not in the one that had focus
    // before ⌘T. Blocks carry the id of the PTY that produced them, so this is the
    // backend's account of which shell it was.
    //
    // Compared through realpath because the shell reports the directory it resolved
    // and the profile lives under macOS's /var, which is a symlink to /private/var.
    //
    // Inside the project rather than at its root since spec 051: a new tab opens in the
    // directory the focused shell reported (US1, Q2's default), and the spec before this one
    // can leave that shell in `docs/`. Which directory exactly is
    // `a_new_pane_starts_its_shell_in_the_directory_the_focused_shell_is_in_by_every_route`'s.
    const environment = await ipc<{ project_root: string }>("environment");
    const root = fs.realpathSync(environment.project_root);
    const cwd = fs.realpathSync(block.cwd);
    expect(cwd === root || cwd.startsWith(`${root}/`) ? root : cwd).toBe(root);
    const earlier = await waitForBlock(`echo "session:[$CLAUDE_CODE_CHILD_SESSION]"`);
    expect(block.pane_id).not.toBe(earlier.pane_id);
  });
});
