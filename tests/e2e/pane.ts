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
import { Key } from "webdriverio";
import { ipc } from "./ipc";

/** The fields of `BlockSummary` these scenarios read; see crates/block-engine. */
export interface BlockRow {
  id: string;
  pane_id: string;
  command: string;
  cwd: string;
  exit_code: number | null;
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

/** Wait until a pane has the keyboard, and answer with its input target. */
export async function focusedPane() {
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
