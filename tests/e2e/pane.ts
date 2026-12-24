/**
 * Driving a terminal pane, and reading back what the shell made of it.
 *
 * ## Typing goes through the textarea, not through `browser.keys`
 *
 * `browser.keys` is unusable against a terminal in this webview, and silently so.
 * `tauri-plugin-wdio-webdriver` implements a key action by dispatching a synthetic
 * `keydown` **and then** appending the character to the focused element's value and
 * dispatching an `input` event (`src/platform/executor.rs`). xterm answers both — the
 * keydown through its key handler and the input through its textarea path — so every
 * character reaches the shell twice. Measured, not reasoned: `echo probe-one` typed
 * that way arrived as `eecchhoo proobbee-oonnee`, and the Block records it.
 *
 * `elementSendKeys` on xterm's own helper textarea takes the second of those two
 * routes only, which is the one real typing also ends on, so the bytes arrive once.
 * It is the documented WebDriver command for typing into an element rather than
 * something hand-rolled here, and the alternative — accepting doubled input — would
 * make every assertion about what the shell received a fiction.
 *
 * ## Reading goes through the Block, not through the screen
 *
 * What a command was, and what it printed, are read back out of the Block store over
 * real IPC. That is deliberately not a shortcut around the interface: the Block's
 * command text is the *shell's* report of the line it was given, which is the only
 * evidence that says whether the bytes arrived whole. A screen scrape would only say
 * what was drawn, and xterm draws to a canvas here anyway.
 */
import { spawnSync } from "node:child_process";
import { Key } from "webdriverio";
import { appPid } from "./app";
import { ipc } from "./ipc";

/** The fields of `BlockSummary` these scenarios read; see crates/block-engine. */
export interface BlockRow {
  id: string;
  pane_id: string;
  command: string;
  cwd: string;
  exit_code: number | null;
  /**
   * How long the command ran, as the Block engine timed it off the shell's own
   * `133;C` and `133;D` marks. Null while the Block is still open, which is why
   * `renderer-comparison.e2e.ts` treats it as a cross-check rather than a source.
   */
  duration_ms: number | null;
}

/**
 * The focused pane's input target.
 *
 * xterm puts a `focus` class on the terminal element whose textarea holds the caret,
 * so this names the pane the user is typing into rather than the first one in the
 * document — which is a different pane the moment anything is split or opened.
 */
const FOCUSED_TEXTAREA = ".xterm.focus .xterm-helper-textarea";

/**
 * Show the terminal surface, and wait for a pane to be on it.
 *
 * Every spec that types into a pane starts here rather than assuming the surface the
 * previous spec left behind — they share one long-lived application, and only the
 * terminal surface renders panes at all.
 */
export async function openTerminalSurface(): Promise<void> {
  await browser.keys([Key.Command, "1"]);
  await $(".terminal-surface").waitForExist({
    timeout: 20_000,
    timeoutMsg: "⌘1 did not reach the terminal surface",
  });
}

/** How many panes are on screen. */
export async function paneCount(): Promise<number> {
  return (await $$("[data-pane]")).length;
}

/**
 * Open a pane with ⌘T and wait until it is the one holding the keyboard.
 *
 * Both halves are waited for. A pane exists in the document before xterm has taken
 * focus, and typing in that gap goes to the pane that was focused before — which
 * would leave a scenario about a *new* pane quietly asserting against the old one.
 *
 * **Nothing in this suite calls it, and that is a finding rather than an oversight.**
 * Every spec that tried ended up here for the same reason: in a window where any
 * overlay has been opened, ⌘T does not reliably move the keyboard, so the second wait
 * runs out. Which of the two effects loses that race is an application question and no
 * scenario has answered it — see `openScratchPane`, which is what every caller uses
 * instead. This is kept because it is the only place the claim "⌘T gives the new pane
 * the keyboard" is written as something a machine could check, and the day somebody
 * answers that question this is the test that goes with it.
 */
export async function newPane(): Promise<void> {
  const before = await paneCount();
  await browser.keys([Key.Command, "t"]);
  await browser.waitUntil(async () => (await paneCount()) === before + 1, {
    timeout: 20_000,
    timeoutMsg: "⌘T did not open a pane",
  });
  await browser.waitUntil(async () => (await $$(".xterm.focus").length) === 1, {
    timeout: 20_000,
    timeoutMsg: "the new pane never took the keyboard",
  });
}

/**
 * Close panes until one is left, and answer with its id.
 *
 * For a spec whose claim is about *the* pane. One window is shared by every spec in a
 * run, and what is open when a given one starts is the sum of what the ten before it
 * left — so "the pane came back where it was" is only a claim about this scenario's pane
 * if this scenario is the one that put it there. Arranging that is a step, not a
 * shortcut: nothing here decides which pane survives, and the caller puts the surviving
 * one where it wants it afterwards.
 *
 * ⌘W closes whichever pane is active and another becomes active, so pressing it is
 * enough; there is no need to choose. It stops at one, because ⌘W on the last pane in a
 * tab is a different action.
 */
export async function keepOnlyOnePane(): Promise<string> {
  for (let attempt = 0; attempt < MAX_PANES_TO_CLOSE; attempt++) {
    const open = await paneIds();
    if (open.length <= 1) return open[0] ?? "";
    await browser.keys([Key.Command, "w"]);
    await browser.waitUntil(async () => (await paneIds()).length < open.length, {
      timeout: 20_000,
      timeoutMsg: `⌘W did not close a pane; ${open.length} are still open`,
    });
  }
  throw new Error(
    `more than ${MAX_PANES_TO_CLOSE} panes were open, which is more than any spec in this ` +
      `suite creates — something is opening panes that nothing closes`,
  );
}

/**
 * How many panes one call will close before it decides something else is wrong.
 *
 * Twelve, which is comfortably above the most this suite has ever had open at once
 * (four: one long-lived pane and the three a spec can add) and low enough that a
 * runaway loop ends in a sentence rather than in a timeout.
 */
const MAX_PANES_TO_CLOSE = 12;

/**
 * What the window says about the panes it took back, as soon as it says it.
 *
 * In the notice rail and not in the pane: a pane that came back shows its session's own
 * screen and nothing of Tervin's (#336). Call it straight after a relaunch, because a notice
 * takes itself away once it has been up long enough to read.
 */
export async function reattachNotice(): Promise<string> {
  let said: string[] = [];
  await browser.waitUntil(
    async () => {
      said = (await $$('[data-testid="notice"]').map((row) => row.getText())).filter((text) =>
        text.includes("A pane was reattached"),
      );
      return said.length > 0;
    },
    { timeout: 30_000, interval: 250, timeoutMsg: "no notice said that a pane was reattached" },
  );
  return said.join("\n");
}

/** The pane ids on screen, in document order. */
export async function paneIds(): Promise<string[]> {
  return await browser.execute(() =>
    Array.from(document.querySelectorAll("[data-pane]")).map(
      (pane) => pane.getAttribute("data-pane") ?? "",
    ),
  );
}

/**
 * Open a pane of this scenario's own and put the keyboard in it, and answer with its id.
 *
 * Not `newPane` above, and the difference is one wait. `newPane` presses ⌘T and waits for
 * the new pane to take the keyboard on its own, which is right for a spec that has touched
 * nothing; in a spec that has already opened overlays it timed out every time, with the
 * previous pane blurred and the new one never focused. Which of the two effects lost that
 * race is an application question, and a scenario is the wrong place to answer it — so the
 * pane is asked for the keyboard by name and by click, which is what a person does after
 * ⌘T anyway.
 *
 * By name and not "the last one": the line this pane runs would otherwise be typed into
 * whichever pane the click happened to find, and a `printf` in the pane the *next* spec
 * asserts about is how `appearance.e2e.ts` broke `persistence.e2e.ts` the first time round.
 *
 * **The id is not a convenience, and a caller that drops it gets the old pane.** `typeInPane`
 * resolves `.xterm.focus .xterm-helper-textarea`, which is the *first* terminal in the
 * document carrying xterm's focus class — and this window reaches states where two carry it
 * at once. That is the same fact `newPane` above trips over from the other side: its wait for
 * exactly one focused terminal is what times out in a spec that has opened an overlay. So a
 * scratch pane is written to through `runInNamedPane` or `typeInNamedPane`, never through
 * `runInPane`. What the mistake cost, on 2026-08-22: `failure-modes.e2e.ts` opened a scratch
 * pane, asked the *previous* pane for its shell pid, `kill -9`d that, and then closed the
 * scratch one — leaving the whole run a single pane with a dead shell, and four later specs
 * red with "no Block was recorded".
 */
export async function openScratchPane(): Promise<string> {
  const before = await paneIds();
  await browser.keys([Key.Command, "t"]);
  let after = before;
  await browser.waitUntil(
    async () => {
      after = await paneIds();
      return after.length === before.length + 1;
    },
    { timeout: 20_000, timeoutMsg: "⌘T did not open a pane" },
  );

  const opened = after.find((id) => !before.includes(id))!;
  // **This selector takes the first `.xterm-helper-textarea` under the pane, which is the
  // shell's only while a pane holds one terminal.** It holds one today: a Block is drawn as
  // decorations over the live terminal's own rows. The deleted second prototype put a
  // read-only terminal per finished Block ahead of the shell in document order, each with a
  // helper textarea of its own and each `disableStdin`, so this resolved a *card* and a
  // command typed at one went nowhere with the shell simply never running it. Anything that
  // puts a second terminal in a pane again has to resolve the live one through the pane's
  // own handles rather than through this selector.
  const textarea = await $(`[data-pane="${opened}"] .xterm-helper-textarea`);
  await textarea.waitForExist({ timeout: 20_000, timeoutMsg: "the new pane has no terminal" });
  await textarea.click();
  await browser.waitUntil(
    async () => (await $$(`[data-pane="${opened}"] .xterm.focus`).length) === 1,
    { timeout: 20_000, timeoutMsg: "the new pane would not take the keyboard" },
  );
  return opened;
}

/**
 * Type into a named pane, whether or not it is the one holding the keyboard.
 *
 * The selector takes the first `.xterm-helper-textarea` under the pane, which is the shell's
 * while a pane holds one terminal. See `openScratchPane` for what a pane with more than one
 * costs this line, and for what has to replace it if that ever comes back.
 */
export async function typeInNamedPane(paneId: string, text: string): Promise<void> {
  await $(`[data-pane="${paneId}"] .xterm-helper-textarea`).addValue(text);
}

/**
 * Run a command in a named pane and send it, whether or not that pane holds the keyboard.
 *
 * `runInPane` for a spec with one pane; this for a spec that opened its own. See
 * `openScratchPane` for what addressing the wrong one costs.
 */
export async function runInNamedPane(paneId: string, command: string): Promise<void> {
  await typeInNamedPane(paneId, `${command}\n`);
}

/**
 * Make the app's window the one macOS sends the keyboard to, or say which app has it.
 *
 * A page in any other window is sent no `focus` event, so no pane can take the keyboard and
 * every wait for one ends in a timeout that names a pane (#417). Asked of macOS rather than of
 * the app, which grants its page no call that raises a window. macOS may decline, as while
 * somebody is typing in another app, so what decides is what the page then says.
 */
export async function holdTheKeyboard(): Promise<void> {
  const held = () => browser.execute(() => document.hasFocus());
  if (await held()) return;
  const pid = appPid();
  if (pid === null) throw new Error("the application is not running, so no window has the keyboard");
  const inFront = () =>
    jxa("ObjC.unwrap($.NSWorkspace.sharedWorkspace.frontmostApplication.localizedName)");
  const before = inFront();
  try {
    await browser.waitUntil(
      async () => {
        // 3: all of its windows, over whichever app is in front.
        jxa(`$.NSRunningApplication.runningApplicationWithProcessIdentifier(${pid}).activateWithOptions(3)`);
        return await held();
      },
      // Ten seconds: activation takes a fraction of one, and a loaded machine several.
      { timeout: 10_000, interval: 500 },
    );
  } catch (error) {
    throw new Error(
      `the test window does not have the keyboard and could not be brought to the front. ` +
        `In front before: ${before}; now: ${inFront()}. Leave the machine alone while this runs, ` +
        `and unlocked: "loginwindow" is a locked screen.`,
      { cause: error },
    );
  }
  console.log(`[e2e] brought the test window to the front; ${before} was there`);
}

/** One AppKit expression, or what `osascript` said when it could not be read. */
function jxa(expression: string): string {
  const asked = spawnSync(
    "/usr/bin/osascript",
    ["-l", "JavaScript", "-e", `ObjC.import("AppKit"); ${expression}`],
    { encoding: "utf8", timeout: 5_000 },
  );
  return (asked.status === 0 ? asked.stdout : `unknown (${asked.stderr || asked.error})`).trim();
}

/** Wait until a pane has the keyboard, and answer with its input target. */
export async function focusedPane() {
  await holdTheKeyboard();
  const textarea = $(FOCUSED_TEXTAREA);
  await textarea.waitForExist({
    timeout: 20_000,
    timeoutMsg: "no terminal pane had keyboard focus",
  });
  return textarea;
}

/** Type into the focused pane without submitting. */
export async function typeInPane(text: string): Promise<void> {
  await (await focusedPane()).addValue(text);
}

/** Type a command into the focused pane and send it. */
export async function runInPane(command: string): Promise<void> {
  await typeInPane(`${command}\n`);
}

/** Send a bare Return to the focused pane, submitting whatever is on its line. */
export async function submitPane(): Promise<void> {
  await typeInPane("\n");
}

/** Every Block whose command mentions `text`, newest first. */
export async function blocksMatching(text: string): Promise<BlockRow[]> {
  return await ipc<BlockRow[]>("blocks_query", {
    filter: { command_contains: text, limit: 50 },
  });
}

/**
 * Wait for exactly the Block a command should have produced, and answer with it.
 *
 * Matched on the whole command rather than on a fragment: "a Block appeared" is the
 * weak claim, and the one that matters here is that the line the shell ran is the
 * line that was typed — a dropped first character produces a Block too.
 */
export async function waitForBlock(command: string, timeout = 30_000): Promise<BlockRow> {
  let seen: BlockRow[] = [];
  await browser.waitUntil(
    async () => {
      seen = await blocksMatching(command);
      return seen.some((block) => block.command === command);
    },
    {
      timeout,
      timeoutMsg: `no Block was recorded for \`${command}\``,
    },
  );
  return seen.find((block) => block.command === command)!;
}

/**
 * Wait for a Block whose command mentions `fragment`, whatever it turned out to be.
 *
 * The counterpart to `waitForBlock`, for the case where the *difference* between the
 * command typed and the command run is the finding: a caller asserts equality itself
 * and gets "expected `cho echo …` to be `echo …`" instead of a timeout that says only
 * that nothing arrived.
 */
export async function waitForBlockMatching(fragment: string, timeout = 30_000): Promise<BlockRow> {
  let seen: BlockRow[] = [];
  await browser.waitUntil(
    async () => {
      seen = await blocksMatching(fragment);
      return seen.length > 0;
    },
    { timeout, timeoutMsg: `no Block was recorded mentioning \`${fragment}\`` },
  );
  return seen[0]!;
}

/** A Block's output, with escape sequences already removed by the backend. */
export async function blockOutput(id: string): Promise<string> {
  return await ipc<string>("block_output", { blockId: id });
}
