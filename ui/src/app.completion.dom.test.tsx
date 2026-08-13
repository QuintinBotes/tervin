/**
 * @vitest-environment jsdom
 *
 * Completing a command from the pane it is being typed in.
 *
 * The whole path, mounted: the real `App` with its real keymap and its real window key
 * handler, a real `Terminal` with a real prompt drawn on it by bytes arriving through the
 * callback `ptySpawn` is handed, `currentLine` reading that row off the buffer, and the
 * menu inserting through the same `pty_write` a keystroke uses. Only the Tauri boundary is
 * stood in for, and `shellComplete` is stood in with what a real zsh returned on this
 * machine — `cargo test -p shell-integration -- completion` is where the claim that a
 * shell answers this way is made, and it makes it against a real shell on a real pty.
 *
 * The second claim here is a negative one and it is the point of the slice: **Tab is not
 * this**. The reason is written beside three separate bindings in `keymap.ts` and once
 * more in `README.md` — zsh and fish completion is better than anything Tervin would
 * write for arbitrary commands — and a suite that only proved the menu works would be
 * blind to the way a completion feature does damage.
 *
 * What is not claimed here: that a shell answers these lines this way. That is
 * `crates/shell-integration/tests/shell_completion.rs`, against a real zsh on a real pty,
 * and the constant below is what it saw. Nor that any of this lays out — jsdom lays
 * nothing out, so `docs/MANUAL-TEST.md` §1e carries the half a real window has to answer.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, waitFor, type RenderResult } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import * as api from "./lib/api";
import { overlayOpen, useWorkspace } from "./lib/store";
import { currentLine, paneObservability } from "./components/TerminalPane";

/** The id the backend gives the pane, which is what `pane://` events name. */
const BACKEND_PANE = "backend_completion";

/** A two-cell prompt, so the recorded start column is not zero. */
const PROMPT = "$ ";

/**
 * OSC 133;B, exactly as `tervin.zsh` writes it into `PS1`.
 *
 * The pane finds the prompt column with an OSC handler inside xterm's parser, so this is
 * fed as bytes rather than announced: the marker's position in the stream is what decides
 * the column, and an announcement has no position.
 */
const PROMPT_END = "\x1b]133;B\x07";

/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null = null;

/** Every listener anything in the app registered, by event name. */
let listeners: Map<string, (payload: unknown) => void>;

/**
 * What zsh 5.9 actually answered for `git commit -` on the machine this was written on,
 * trimmed to four rows.
 *
 * Real values with compsys's real descriptions, because the shape is what the menu is
 * being asserted about: `--amend` does not extend the typed `-` by a whole word, and two
 * spellings of the same flag arrive as separate candidates.
 */
const GIT_COMMIT_FLAGS: api.ShellCompletions = {
  candidates: [
    { value: "--all", description: "stage all modified and deleted paths" },
    { value: "--amend", description: "amend the tip of the current branch" },
    { value: "--no-verify", description: "bypass pre-commit and commit-msg hooks" },
    { value: "--untracked-files", description: "show untracked files" },
  ],
  support: { level: "supported" },
  // A shell answered, so no program was run to produce this. The menu's footer says so.
  help_program: null,
};

beforeAll(() => {
  installBrowserGaps();
  // jsdom implements neither, and the menu scrolls its selected row into view.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  setWindowWidth(1400);
});

beforeEach(() => {
  resetWorkspace();
  feed = null;
  listeners = new Map();

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    listeners.set(event, handler as (payload: unknown) => void);
    return Promise.resolve(() => {});
  });
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = onOutput;
    return {
      pane_id: BACKEND_PANE,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });
  vi.spyOn(api, "shellComplete").mockResolvedValue(GIT_COMMIT_FLAGS);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Where a real keystroke in a Tervin pane lands: xterm's own hidden textarea. */
function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal context to test");
  return input;
}

/** PTY output, exactly as the backend delivers it: raw bytes, never JSON. */
async function output(text: string) {
  await act(async () => {
    feed!(new TextEncoder().encode(text));
  });
}

/** The workspace's only pane, by the id the UI made — which is what the store keys on. */
function activePaneId(): string {
  const paneId = Object.keys(useWorkspace.getState().panes)[0];
  if (!paneId) throw new Error("the workspace opened no pane");
  return paneId;
}

/**
 * This pane's shell finishing a prompt: the prompt text, then its own OSC 133;B.
 *
 * Settled on `currentLine` answering rather than on the write returning: xterm's writes
 * are queued, and pressing the chord before the bytes have been applied would assert the
 * null case rather than the one under test.
 */
async function drawPrompt() {
  await output(PROMPT + PROMPT_END);
  await waitFor(() => expect(currentLine(activePaneId())).not.toBeNull());
}

/** The rows the menu is offering, as `value` and `description` pairs. */
function candidates(container: HTMLElement): { value: string; description: string }[] {
  return [...container.querySelectorAll('[data-testid="completion-candidate"]')].map((row) => {
    const spans = [...row.querySelectorAll("span")];
    return {
      value: spans[0]?.textContent ?? "",
      description: spans[1]?.textContent ?? "",
    };
  });
}

/** The index of the highlighted row, read the way a screen reader reads it. */
function selectedIndex(container: HTMLElement): number {
  return [...container.querySelectorAll('[data-testid="completion-candidate"]')].findIndex(
    (row) => row.getAttribute("aria-selected") === "true",
  );
}

/** What `writeToPane` sent, decoded back from the bytes it wrote. */
function written(): string[] {
  const write = api.ptyWrite as unknown as ReturnType<typeof vi.fn>;
  return write.mock.calls.map((call) => new TextDecoder().decode(call[1] as Uint8Array));
}

/**
 * Mount the workspace and wait until its pane is attached to a session.
 *
 * The wait is on observability rather than on `feed` arriving: `ptySpawn` being *called*
 * is what sets `feed`, and `feed` is the only route PTY bytes have into the pane. Output
 * fed before it exists reaches no terminal at all, so the prompt marker in it is never
 * parsed and the position is never recorded.
 */
async function openWorkspace(): Promise<RenderResult> {
  const view = await mountApp();
  await waitFor(() => expect(feed).not.toBeNull());
  await waitFor(() => expect(paneObservability(activePaneId())).toEqual({ kind: "observed" }));
  return view;
}

/**
 * Mount the workspace with `git commit -` typed at a prompt the shell has reported.
 *
 * Fed rather than typed, because that is what puts characters on a terminal's screen:
 * the keystroke goes to the shell and the shell echoes it back.
 */
async function atACommitPrompt(): Promise<RenderResult> {
  const view = await openWorkspace();
  await drawPrompt();
  await output("git commit -");
  await waitFor(() => expect(currentLine(activePaneId())).toBe("git commit -"));
  return view;
}

describe("the completion menu", () => {
  it("opens_on_its_chord_and_offers_what_the_shell_answered", async () => {
    const { container } = await atACommitPrompt();

    const { reachedTarget } = pressKey(paneInput(container), "e", { meta: true });

    expect(reachedTarget).toBe(false);
    await waitFor(() =>
      expect(container.querySelector('[data-testid="completion-menu"]')).toBeTruthy(),
    );
    // The line the answer is about, read off the screen and shown back so the menu is
    // visibly answering the question that was asked.
    expect(container.querySelector('[data-testid="completion-line"]')?.textContent).toBe(
      "git commit -",
    );
    // Asked about the line and the pane's directory, which is half the question.
    expect(api.shellComplete).toHaveBeenCalledWith("git commit -", expect.anything());

    await waitFor(() => expect(candidates(container)).toHaveLength(4));
    // Values *and* descriptions: at `COLUMNS=1` compsys drops the second entirely, and
    // this is the assertion that a menu built on that would fail.
    expect(candidates(container)[1]).toEqual({
      value: "--amend",
      description: "amend the tip of the current branch",
    });
  });

  it("moves_the_selection_with_the_arrow_keys", async () => {
    const { container } = await atACommitPrompt();
    pressKey(paneInput(container), "e", { meta: true });
    await waitFor(() => expect(candidates(container)).toHaveLength(4));

    const panel = container.querySelector('[data-testid="completion-menu"]')!;
    expect(selectedIndex(container)).toBe(0);

    pressKey(panel, "ArrowDown");
    pressKey(panel, "ArrowDown");
    expect(selectedIndex(container)).toBe(2);

    pressKey(panel, "ArrowUp");
    expect(selectedIndex(container)).toBe(1);

    // It stops rather than wrapping: an off-by-one at the top of a list is invisible,
    // and wrapping to the last row would insert something entirely different.
    pressKey(panel, "ArrowUp");
    pressKey(panel, "ArrowUp");
    expect(selectedIndex(container)).toBe(0);
  });

  it("types_only_the_missing_characters_and_sends_no_newline", async () => {
    const { container } = await atACommitPrompt();
    pressKey(paneInput(container), "e", { meta: true });
    await waitFor(() => expect(candidates(container)).toHaveLength(4));
    const panel = container.querySelector('[data-testid="completion-menu"]')!;
    // Nothing has been typed into the pane yet — the echo above went the other way.
    expect(written()).toEqual([]);

    pressKey(panel, "ArrowDown");
    pressKey(panel, "Enter");

    // `--amend` against a typed `-`: the tail, not the whole flag. Sending the flag
    // whole would leave `git commit ---amend` on the line.
    expect(written()).toEqual(["-amend"]);
    // The newline is the user's to send. This is a picker, not a way to run a command
    // somebody has not finished reading.
    expect(written().join("")).not.toMatch(/[\r\n]/);
    // And it closes, handing the keyboard back to the pane.
    await waitFor(() => expect(useWorkspace.getState().completionMenu).toBeNull());
  });

  it("takes_the_keyboard_from_the_pane_while_it_is_up", async () => {
    // Not a polish question. The menu answers Return, and a pane still holding focus
    // underneath would run the half-typed `git commit -` instead of completing it.
    const { container } = await atACommitPrompt();
    expect(overlayOpen(useWorkspace.getState())).toBe(false);

    pressKey(paneInput(container), "e", { meta: true });

    expect(overlayOpen(useWorkspace.getState())).toBe(true);
    await waitFor(() => expect(candidates(container)).toHaveLength(4));

    // Escape is the way out, and it resolves as Close overlay rather than reaching the
    // shell — which is only true because `completionMenu` is in `overlayOpen`.
    expect(pressKey(document.body, "Escape").reachedTarget).toBe(false);
    expect(useWorkspace.getState().completionMenu).toBeNull();
    expect(overlayOpen(useWorkspace.getState())).toBe(false);
  });

  it("says_why_it_has_nothing_when_the_pane_has_no_readable_command_line", async () => {
    // A shell that never sends OSC 133;B — bash whenever the user's rc files set `PS1`
    // after Tervin's hook appended its marker — leaves this pane in this state for its
    // whole life. The chord is still handled, and the menu names the cause: silence here
    // would be a shortcut that does nothing in exactly the panes where the reason is
    // worth hearing.
    const { container } = await openWorkspace();
    await output(`${PROMPT}git commit -`);

    const { reachedTarget } = pressKey(paneInput(container), "e", { meta: true });

    expect(reachedTarget).toBe(false);
    const empty = container.querySelector('[data-testid="completion-empty"]');
    expect(empty?.textContent).toContain("cannot read this pane's command line");
    // And no shell was driven on the strength of a line Tervin does not have.
    expect(api.shellComplete).not.toHaveBeenCalled();
  });

  it("does_not_ask_the_shell_about_a_prompt_with_nothing_on_it", async () => {
    const { container } = await openWorkspace();
    await drawPrompt();

    pressKey(paneInput(container), "e", { meta: true });

    const empty = container.querySelector('[data-testid="completion-empty"]');
    expect(empty?.textContent).toContain("Nothing is typed at the prompt");
    // zsh answers an empty line with every command on `PATH`, which is thousands of rows
    // and half a second spent making them, for a question nobody asked.
    expect(api.shellComplete).not.toHaveBeenCalled();
  });
});

describe("the key this feature was deliberately not given", () => {
  it("tab_in_a_focused_pane_is_still_the_shells", async () => {
    // The decision `keymap.ts` records three times over. zsh and fish completion is
    // better than anything Tervin would write for arbitrary commands, so Tab has to keep
    // reaching the shell — including in the one state where a completion menu would
    // most plausibly have claimed it.
    const { container } = await atACommitPrompt();

    expect(pressKey(paneInput(container), "Tab")).toEqual({ reachedTarget: true });

    expect(useWorkspace.getState().completionMenu).toBeNull();
    expect(api.shellComplete).not.toHaveBeenCalled();
    expect(container.querySelector('[data-testid="completion-menu"]')).toBeNull();
  });

  it("tab_is_still_the_shells_while_the_menu_is_open", async () => {
    // The other half: an overlay holding the keyboard must not turn Tab into a Tervin
    // key either. With the menu up the context is `overlay`, where nothing is bound to
    // Tab, so the keystroke reaches the panel and Tervin does nothing with it.
    const { container } = await atACommitPrompt();
    pressKey(paneInput(container), "e", { meta: true });
    await waitFor(() => expect(candidates(container)).toHaveLength(4));
    const panel = container.querySelector('[data-testid="completion-menu"]')!;

    expect(pressKey(panel, "Tab")).toEqual({ reachedTarget: true });
    expect(written()).toEqual([]);
  });
});
