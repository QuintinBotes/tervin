/**
 * Two ways of breaking Tervin from outside, and what it should say about each.
 *
 * `docs/TESTING.md` §4.8 opens with *"worth doing, because this is where most software
 * is careless"* and lists five. Two of them can be caused deterministically from a
 * test: an agent profile pointing at a binary that is not there, and a pane's shell
 * killed from outside. The other three — a directory that is not a git repository, a
 * very large repository, and revoked network access — need a machine set up
 * differently rather than an action taken, and stay in the manual pass with the reason
 * written beside them.
 *
 * The claim in both cases is the same one, and it is a claim about *words*: Tervin
 * says which binary, and Tervin says the process exited. Failing silently and failing
 * loudly are both failures; naming the thing that broke is what separates a product
 * from a stack trace.
 *
 * Local only: the agent binary named here does not exist, and the only process
 * signalled is a shell this spec started and then closes.
 */
import { registerAcpAgent, ask, openAgentsSurface, selectAgentProfile } from "./agents";
import { waitForWorkspace } from "./ipc";
import { Key } from "webdriverio";
import {
  blockOutput,
  openScratchPane,
  openTerminalSurface,
  paneIds,
  runInNamedPane,
  waitForBlock,
} from "./pane";

/** Unique per run, so a re-run inside one profile registers a new profile. */
const RUN = Date.now().toString(36);

/** A path that does not exist, under a directory that does not exist either. */
const MISSING_BINARY = `/nonexistent/tervin-missing-agent-${RUN}`;
const AGENT_NAME = `Missing agent ${RUN}`;

/** Everything the notice rail is saying, as one string. */
async function notices(): Promise<string> {
  const rows = await $$('[data-testid="notice"]').map((row) => row.getText());
  return rows.join("\n");
}

describe("Something that is not there", () => {
  before(async () => {
    await waitForWorkspace();
  });

  it("names the binary an agent profile points at, rather than throwing", async () => {
    // Registering it is allowed: a profile for an agent you have not installed yet is
    // a reasonable thing to have. Saying nothing about it would not be.
    const added = await registerAcpAgent(AGENT_NAME, MISSING_BINARY);
    expect(added).toContain(MISSING_BINARY);
    // *Not* "not found on PATH", and the difference is the honesty rule rather than
    // wording. `MISSING_BINARY` is an explicit path, so nothing was searched: PATH was
    // never consulted and a sentence about it would state a fact Tervin did not
    // establish. `Located::NotInstalled` answers "`{binary}` is not an executable file."
    // for a name containing a slash (crates/tervin-core/src/binaries.rs), and the panel
    // prints discovery's own note rather than a flat claim of its own
    // (`AddAcpAgent`, ui/src/components/SettingsPanel.tsx). That changed in 2011b33,
    // which fixed a released Tervin calling a user's install missing; this line was
    // written before it (1f19ccd) and had been asking for the sentence the fix removed.
    // `ui/src/components/settings.addacp.dom.test.tsx` asserts the *absence* of "not
    // found on PATH" here, so the two suites were requiring opposite things.
    expect(added).toContain("is not an executable file");

    await openAgentsSurface();
    await selectAgentProfile(AGENT_NAME);
    await ask("Say hello.");

    // And again at the point it actually matters. The composer is still there and the
    // window is still usable — the failure is a sentence, not a broken surface.
    await browser.waitUntil(async () => (await notices()).includes(MISSING_BINARY), {
      timeout: 30_000,
      timeoutMsg: `starting a Thread on a missing binary never named ${MISSING_BINARY}`,
    });
    // The same sentence the registration gave, for the same reason, now that the
    // launch path asks `Located` rather than printing a clause of its own. This line
    // read `toContain("was not found on PATH")` and was the last place in the tree
    // still requiring it: the comment above already recorded that this suite and
    // `settings.addacp.dom.test.tsx` were asserting opposite things about the same
    // binary. `MISSING_BINARY` is an explicit path, so PATH was never consulted and a
    // sentence about it states a search that did not happen.
    expect(await notices()).toContain("is not an executable file");
    await expect($('[data-testid="thread-composer"]')).toBeDisplayed();

    // Dismissed so the next spec's screenshots are of the app rather than of this.
    while (await $('[data-testid="notice-dismiss"]').isExisting()) {
      await $('[data-testid="notice-dismiss"]').click();
    }
  });

  it("says a pane's shell has exited when it is killed from outside", async () => {
    await openTerminalSurface();
    // In a pane of its own: this one ends up dead, and closing it is the last step.
    //
    // `openScratchPane` rather than `newPane`, which is the difference `tests/e2e/pane.ts`
    // documents between the two. `newPane` presses ⌘T and waits for the new pane to take
    // the keyboard by itself, which is right for a spec that has touched nothing. This
    // one has: the scenario above opens Settings and the command palette, and no pane
    // will take the keyboard while `overlayOpen()` is true — that is the single guard
    // that keeps Return in an approval sheet from running a command. Waiting for a focus
    // that an overlay is entitled to withhold is waiting for the wrong thing, so the pane
    // is asked for the keyboard by name and by click, which is what a person does anyway.
    const scratch = await openScratchPane();

    // The shell's own answer for its process id, rather than a guess from `ps`: `$$`
    // is expanded by the shell that is about to be killed, so the number cannot name
    // some other zsh belonging to the developer.
    // The run is in the command text, and that is not decoration. `waitForBlock` answers
    // with the newest Block whose command is this string *the moment one exists*, and
    // `reattach.e2e.ts` asks its own pane the same question later in the same run
    // against the same database. Sharing the literal made that lookup return this
    // Block — whose shell this scenario then `kill -9`s — and the reattach claim became
    // "a shell somebody else killed is not running", which is true and about nothing.
    const command = `echo ${RUN}-shell-pid=$$`;
    await runInNamedPane(scratch, command);
    const block = await waitForBlock(command);
    const reported = /shell-pid=(\d+)/.exec(await blockOutput(block.id));
    expect(reported).not.toBeNull();

    // SIGKILL rather than SIGTERM, because the point is the *ungraceful* case: no
    // chance to run an exit trap, no goodbye to the pty, nothing but a closed fd on
    // Tervin's side. That is what a `kill -9` from another terminal looks like.
    process.kill(Number(reported![1]), "SIGKILL");

    const exited = await $('[data-testid="pane-exited"]');
    await exited.waitForDisplayed({
      timeout: 30_000,
      timeoutMsg: "a pane whose shell was killed never said the process had exited",
    });
    expect(await exited.getText()).toContain("Process exited");

    // The pane stays until it is closed, which is what the line says to do — a pane
    // that vanished would take its output with it. By id rather than by count, so this
    // waits on *this* scenario's pane going rather than on the total dropping by one.
    await browser.keys([Key.Command, "w"]);
    await browser.waitUntil(async () => !(await paneIds()).includes(scratch), {
      timeout: 20_000,
      timeoutMsg: "⌘W did not close the pane whose shell had exited",
    });
  });
});
