/**
 * @vitest-environment jsdom
 *
 * Vi-mode scrollback, driven through the whole application.
 *
 * `lib/scrollback.test.ts` makes the claims about the motions, against a buffer that is
 * a list of strings. This file makes the ones that need a terminal and a workspace: that
 * a chord turns the mode on, that a cursor is drawn on the buffer, that `/` reaches the
 * search addon, that `y` reaches the clipboard, and — the assertion that matters most —
 * that a bare `j` gets back to the shell the moment the mode is off.
 *
 * That last one is `ARCHITECTURE.md:225-228`, and it is why this mounts `App` rather
 * than the pane on its own. The mode's keys are answered by a listener on `window` in
 * capture, ahead of the keymap and ahead of xterm; a test that installed its own copy of
 * those three lines would be measuring the copy. So the real handler runs, and the
 * keystrokes go where a real one goes — onto `.xterm-helper-textarea`, the element xterm
 * reads the terminal's input from.
 *
 * Everything is real except the Tauri boundary. A real `Terminal`, opened by a real
 * pane; bytes arriving through the `onOutput` callback `ptySpawn` is handed, which is how
 * PTY output reaches a pane; a real `SearchAddon` searching a real buffer; real `keydown`
 * events. What is asserted about the cursor is read back through `scrollbackCursor`, the
 * same function the pane's own strip is built from.
 *
 * `keyCode` is supplied on every press, and it is not decoration: xterm's
 * `evaluateKeyboardEvent` reads it, and a synthetic event without one produces no data
 * for the shell — so the one assertion this file exists for would pass on a build that
 * had broken the thing it is about.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { clear as clearPasteboard, entries as pasteboardEntries } from "../lib/pasteboard";
import { useWorkspace } from "../lib/store";
import {
  paneObservability,
  paneUsesAltScreen,
  scrollbackCursor,
  serialisePane,
} from "./TerminalPane";

/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null = null;

/** What was written to the clipboard, in order. */
let copied: string[] = [];

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that no surface collapses; the layout claims are made elsewhere.
  setWindowWidth(1400);
  // jsdom implements no clipboard at all, so this is the whole of it rather than a patch
  // over product behaviour. `writeText` is the call the context menu and copy-on-select
  // already make, and the one `y` is asserted to make here.
  Object.defineProperty(window.navigator, "clipboard", {
    value: { writeText: (text: string) => Promise.resolve(void copied.push(text)) },
    configurable: true,
  });
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  feed = null;
  copied = [];
  // Module state, like the terminal map: an entry left by the previous test would make
  // "the yank was recorded" true before the yank.
  clearPasteboard();
  resetWorkspace();

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = onOutput;
    return {
      pane_id: "backend_vi",
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

// `App` registers its keydown listener on `window` with capture, so an instance left
// mounted would answer the next test's keys.
afterEach(cleanup);

/** Numbered lines, so a row's contents say where in the stream it came from. */
function lines(from: number, count: number): string {
  let out = "";
  for (let i = 0; i < count; i++) out += `line ${from + i}\r\n`;
  return out;
}

/**
 * Forty ordinary lines, one that a search can find, then ten more.
 *
 * The searchable line is written forty-first, so it is absolute row 40 — rows are
 * numbered from the oldest line still in scrollback, nothing here is wide enough to wrap
 * at 80 columns, and 51 lines is nowhere near the 10,000 the default keeps.
 */
const OUTPUT = lines(1, 40) + "error: undefined ref\r\n" + lines(42, 10);

/** The row the fixture's one searchable line is on. */
const ERROR_ROW = 40;

/** The pane `App` opened, its terminal mounted and its session answered. */
async function openWorkspace(): Promise<{ paneId: string; input: HTMLTextAreaElement }> {
  const { container } = await mountApp();
  const paneId = useWorkspace.getState().tabs[0]?.activePaneId;
  if (!paneId) throw new Error("the workspace opened with no pane to test");
  await waitFor(() => expect(paneObservability(paneId)).toEqual({ kind: "observed" }));

  await act(async () => {
    feed!(new TextEncoder().encode(OUTPUT));
  });
  await waitFor(() => expect(serialisePane(paneId)).toContain("line 51"));

  const input = container.querySelector<HTMLTextAreaElement>(
    ".terminal-surface .xterm-helper-textarea",
  );
  if (!input) throw new Error("no pane rendered, so there is no terminal to test");
  return { paneId, input };
}

/**
 * A keystroke where a real one lands.
 *
 * `keyCode` is derived rather than passed at every site, because the value only matters
 * to xterm and only for the keys that are supposed to reach it — and a press written
 * without one silently stops being a keystroke the shell can receive.
 */
function press(
  target: Element,
  key: string,
  mods: { meta?: boolean; shift?: boolean; alt?: boolean; ctrl?: boolean } = {},
): void {
  fireEvent.keyDown(target, {
    key,
    code: /^[a-zA-Z]$/.test(key) ? `Key${key.toUpperCase()}` : key,
    keyCode: key.length === 1 ? key.toUpperCase().charCodeAt(0) : 0,
    metaKey: mods.meta ?? false,
    shiftKey: mods.shift ?? false,
    altKey: mods.alt ?? false,
    ctrlKey: mods.ctrl ?? false,
  });
}

/** The chord that turns the mode on and off. */
function viChord(target: Element): void {
  fireEvent.keyDown(target, {
    key: " ",
    code: "Space",
    keyCode: 32,
    metaKey: true,
    shiftKey: true,
  });
}

/** The pane's strip, or null when the mode is off. */
function strip(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-testid="scrollback-strip"]');
}

/** What the strip is saying. */
function label(): string {
  const found = document.querySelector('[data-testid="scrollback-label"]');
  if (!found) throw new Error("the mode is not on, so it is saying nothing");
  return found.textContent ?? "";
}

/** The cell xterm is drawing under the vi cursor, or null. */
function cursorCell(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[data-tervin="scrollback-cursor"]');
}

/** What the pane last sent to its shell, decoded — `""` when it has sent nothing. */
function typedToShell(): string {
  const calls = vi.mocked(api.ptyWrite).mock.calls;
  const last = calls[calls.length - 1];
  return last ? new TextDecoder().decode(last[1]) : "";
}

describe("turning the mode on", () => {
  it("the_chord_puts_a_cursor_on_the_buffer_and_the_pane_says_it_is_in_the_mode", async () => {
    const { paneId, input } = await openWorkspace();
    expect(strip()).toBeNull();
    expect(scrollbackCursor(paneId)).toBeNull();

    viChord(input);

    // The mode starts where the terminal's own cursor is, so it opens where you were
    // typing rather than somewhere you have to navigate back from.
    const start = scrollbackCursor(paneId);
    expect(start).not.toBeNull();
    expect(label()).toMatch(/^Scrollback vi-mode · line \d+ of \d+$/);
    // And it is drawn. A mode with no mark on the buffer is a keyboard that has quietly
    // stopped meaning what it did.
    await waitFor(() => expect(cursorCell()).not.toBeNull());
  });

  it("the_strip_says_how_finished_commands_are_reached_because_the_mode_walks_only_the_grid", async () => {
    const { input } = await openWorkspace();
    viChord(input);
    expect(strip()!.textContent).toContain("⌘↑ ⌘↓ finished commands");
  });

  it("the_chord_pressed_again_leaves_the_mode_it_started", async () => {
    const { paneId, input } = await openWorkspace();
    viChord(input);
    expect(scrollbackCursor(paneId)).not.toBeNull();

    viChord(input);

    expect(scrollbackCursor(paneId)).toBeNull();
    expect(strip()).toBeNull();
  });
});

describe("moving through the buffer", () => {
  it("j_and_k_move_a_row_and_gg_and_G_reach_the_two_ends", async () => {
    const { paneId, input } = await openWorkspace();
    viChord(input);
    const start = scrollbackCursor(paneId)!.row;

    press(input, "k");
    expect(scrollbackCursor(paneId)!.row).toBe(start - 1);
    press(input, "k");
    expect(scrollbackCursor(paneId)!.row).toBe(start - 2);
    press(input, "j");
    expect(scrollbackCursor(paneId)!.row).toBe(start - 1);

    // The oldest line still in scrollback, which is row 0 whatever the session has been
    // doing: xterm trims from the front and renumbers.
    press(input, "g");
    press(input, "g");
    expect(scrollbackCursor(paneId)).toEqual({ row: 0, col: 0 });

    // And back to the last row of the live screen, which is where the mode opened.
    press(input, "G", { shift: true });
    expect(scrollbackCursor(paneId)!.row).toBe(start);
  });

  it("the_line_the_cursor_is_on_is_named_as_the_cursor_moves", async () => {
    const { input } = await openWorkspace();
    viChord(input);
    press(input, "g");
    press(input, "g");
    expect(label()).toBe("Scrollback vi-mode · line 1 of 52");
    press(input, "j");
    expect(label()).toBe("Scrollback vi-mode · line 2 of 52");
  });
});

describe("searching", () => {
  it("a_pattern_typed_at_the_field_puts_the_cursor_on_the_matching_row", async () => {
    const { paneId, input } = await openWorkspace();
    viChord(input);
    press(input, "g");
    press(input, "g");
    expect(scrollbackCursor(paneId)!.row).toBe(0);

    press(input, "/");
    const field = strip()!.querySelector("input");
    expect(field, "the mode did not open a field to type a pattern into").not.toBeNull();

    fireEvent.change(field!, { target: { value: "err" } });
    fireEvent.keyDown(field!, { key: "Enter", keyCode: 13 });

    // The one line in the fixture the pattern matches, found by the search addon and
    // handed back as a position rather than as a scroll. Awaited, not read at once:
    // the addon's module loads on the first search, and this test presses `/` and
    // Enter in the same tick — faster than any fingers — so the first Enter can land
    // before the module has. The product holds the pattern and applies it when the
    // module arrives, and this reads the settled answer.
    await waitFor(() => expect(scrollbackCursor(paneId)).toEqual({ row: ERROR_ROW, col: 0 }));
    // The field has closed and the terminal has the keyboard again, so the motions are
    // answerable without a click.
    expect(strip()!.querySelector("input")).toBeNull();
    press(input, "j");
    expect(scrollbackCursor(paneId)!.row).toBe(ERROR_ROW + 1);
  });

  it("a_pattern_that_matches_nothing_says_so_and_keeps_the_field_open", async () => {
    const { paneId, input } = await openWorkspace();
    viChord(input);
    const start = scrollbackCursor(paneId)!.row;

    press(input, "/");
    const field = strip()!.querySelector("input")!;
    fireEvent.change(field, { target: { value: "nothing here matches" } });
    fireEvent.keyDown(field, { key: "Enter", keyCode: 13 });

    // Awaited for the same reason the matching test awaits its cursor: run alone,
    // this is the first search of the file and the addon's module is still arriving
    // when Enter lands.
    await waitFor(() => expect(strip()!.textContent).toContain("No match for"));
    // Still open, because the pattern is still the thing being worked on — and the
    // cursor has not been moved to a match that does not exist.
    expect(strip()!.querySelector("input")).not.toBeNull();
    expect(scrollbackCursor(paneId)!.row).toBe(start);
  });

  it("n_and_N_step_between_matches_rather_than_repeating_the_first_one", async () => {
    // The strip's own legend offers `n next`. It could not do it: `showScrollback`
    // clears the terminal's selection on every move the vi state has no span for, and
    // that selection is the only thing `SearchAddon` has to say where it got to — so
    // every `n` started at row 0 again and answered with the first match for ever, and
    // every `N` started at the bottom and answered with the last. Two more matching
    // lines are fed in because a fixture with one cannot tell a search that steps from
    // a search that starts over.
    const { paneId, input } = await openWorkspace();
    await act(async () => {
      feed!(new TextEncoder().encode("error: second\r\nline 53\r\nerror: third\r\n"));
    });
    await waitFor(() => expect(serialisePane(paneId)).toContain("error: third"));

    viChord(input);
    press(input, "g");
    press(input, "g");
    press(input, "/");
    const field = strip()!.querySelector("input")!;
    fireEvent.change(field, { target: { value: "error" } });
    fireEvent.keyDown(field, { key: "Enter", keyCode: 13 });

    const first = scrollbackCursor(paneId)!.row;
    expect(first).toBe(ERROR_ROW);

    press(input, "n");
    const second = scrollbackCursor(paneId)!.row;
    press(input, "n");
    const third = scrollbackCursor(paneId)!.row;

    // Three matches, three rows, in the order they appear in the buffer. Asserted as
    // "moved on" rather than against absolute numbers, because what broke was that they
    // were all the same row and that is what a reader needs to see named.
    expect(second).toBeGreaterThan(first);
    expect(third).toBeGreaterThan(second);

    // And back the way it came. `N` from the third match is the second, not the last
    // match in the buffer, which is what it answered when it had no starting point.
    press(input, "N", { shift: true });
    expect(scrollbackCursor(paneId)!.row).toBe(second);
    press(input, "N", { shift: true });
    expect(scrollbackCursor(paneId)!.row).toBe(first);
  });

  it("escape_at_the_field_puts_it_away_and_leaves_the_mode_on", async () => {
    const { paneId, input } = await openWorkspace();
    viChord(input);
    press(input, "/");
    const field = strip()!.querySelector("input")!;

    fireEvent.keyDown(field, { key: "Escape", keyCode: 27 });

    expect(strip()!.querySelector("input")).toBeNull();
    expect(scrollbackCursor(paneId)).not.toBeNull();
  });
});

describe("copying", () => {
  it("y_copies_exactly_what_v_selected", async () => {
    const { input } = await openWorkspace();
    viChord(input);
    press(input, "g");
    press(input, "g");

    // Row 0 is `line 1`. `v` takes the cell under the cursor and `l` takes one more, so
    // the answer is two characters and not a rounded-up line.
    press(input, "v");
    press(input, "l");
    press(input, "y");

    expect(copied).toEqual(["li"]);
  });

  it("y_with_nothing_selected_copies_the_row_the_cursor_is_on", async () => {
    const { input } = await openWorkspace();
    viChord(input);
    press(input, "g");
    press(input, "g");
    press(input, "j");

    press(input, "y");

    expect(copied).toEqual(["line 2"]);
  });

  it("V_copies_whole_rows_across_a_range", async () => {
    const { input } = await openWorkspace();
    viChord(input);
    press(input, "g");
    press(input, "g");

    press(input, "V", { shift: true });
    press(input, "j");
    press(input, "y");

    expect(copied).toEqual(["line 1\nline 2"]);
  });

  it("a_yank_is_kept_by_the_paste_history_the_picker_offers_back", async () => {
    // A yank is a copy out of a pane, and the picker's empty state offers back "what you
    // copy or paste inside Tervin" without qualifying it by gesture. This route recorded
    // nothing, and `copyOnSelect` is off by default, so ⇧⌘H after `V j y` showed a list
    // with the yank missing and no explanation for it.
    const { input } = await openWorkspace();
    viChord(input);
    press(input, "g");
    press(input, "g");

    press(input, "y");

    expect(copied).toEqual(["line 1"]);
    expect(pasteboardEntries()[0]).toBe("line 1");
  });

  it("a_search_moving_the_selection_about_is_not_recorded_as_something_copied", async () => {
    // The search takes the terminal's selection over — a one-cell anchor to say where to
    // start, then the match — and with copy-on-select on, both would land on the
    // clipboard and in the list. Neither is a selection anybody made.
    const { input } = await openWorkspace();
    await act(async () => {
      useWorkspace.getState().setAppearance({ copyOnSelect: true });
    });
    viChord(input);
    press(input, "g");
    press(input, "g");

    press(input, "/");
    const field = strip()!.querySelector("input")!;
    fireEvent.change(field, { target: { value: "error" } });
    fireEvent.keyDown(field, { key: "Enter", keyCode: 13 });

    expect(copied).toEqual([]);
    expect(pasteboardEntries()).toEqual([]);
  });
});

describe("the keys the mode does and does not keep", () => {
  it("escape_leaves_the_mode_and_a_bare_j_reaches_the_shell_again", async () => {
    const { paneId, input } = await openWorkspace();
    viChord(input);
    await waitFor(() => expect(cursorCell()).not.toBeNull());

    // While the mode is on, `j` is a motion and the shell never sees it.
    press(input, "j");
    expect(typedToShell()).toBe("");
    // Waited for, because a motion registers the cursor again and the element for it
    // arrives on the next render. Asserting "gone" without this would pass on the gap
    // between the two — a green test for a decoration that was about to be redrawn.
    await waitFor(() => expect(cursorCell()).not.toBeNull());

    press(input, "Escape");

    // The mode is gone and so is everything it drew: a decoration left behind would sit
    // on a row of a terminal that is taking input again. Read straight away rather than
    // waited for: disposing a decoration removes its element there and then, so a delay
    // here would be room for a redraw to hide a leak.
    expect(scrollbackCursor(paneId)).toBeNull();
    expect(strip()).toBeNull();
    expect(cursorCell()).toBeNull();

    // `ARCHITECTURE.md:225-228`. The keystroke goes through the same window handler, the
    // same helper textarea and the same `onData` a real one does, and comes out at the
    // PTY as the byte it was.
    press(input, "j");
    expect(typedToShell()).toBe("j");
  });

  it("a_bare_key_the_mode_does_not_use_is_swallowed_rather_than_typed_at_the_prompt", async () => {
    // The safety property. A mode you have forgotten you are in must not let `r`, `m`
    // and Return through to a shell, and every one of these is a character a prompt
    // would have acted on.
    const { input } = await openWorkspace();
    viChord(input);

    for (const key of ["r", "m", "Enter"]) press(input, key);

    expect(typedToShell()).toBe("");
  });

  it("the_workspace_own_chords_still_resolve_while_the_mode_is_on", async () => {
    const { paneId, input } = await openWorkspace();
    viChord(input);
    expect(scrollbackCursor(paneId)).not.toBeNull();

    // A modified chord is never the mode's. ⌘/ opens the keyboard reference, and opening
    // an overlay ends the mode with it — the pane has given up the keyboard, and a
    // window handler still eating bare keys for it would swallow the overlay's own.
    fireEvent.keyDown(input, { key: "/", code: "Slash", keyCode: 191, metaKey: true });

    expect(useWorkspace.getState().referenceOpen).toBe(true);
    expect(scrollbackCursor(paneId)).toBeNull();
  });

  it("a_full_screen_program_taking_the_screen_ends_the_mode", async () => {
    const { paneId, input } = await openWorkspace();
    viChord(input);
    expect(scrollbackCursor(paneId)).not.toBeNull();

    // `vim` starting: the alternate screen, entered by the sequence a program sends. It
    // keeps no scrollback, so there is nothing left for a cursor to be on — and the keys
    // the mode swallows are the ones the editor needs.
    await act(async () => {
      feed!(new TextEncoder().encode("\x1b[?1049h"));
    });

    await waitFor(() => expect(scrollbackCursor(paneId)).toBeNull());
    expect(strip()).toBeNull();
  });

  it("the_mode_is_refused_on_the_alternate_screen_with_a_reason_rather_than_silently", async () => {
    const { paneId, input } = await openWorkspace();
    await act(async () => {
      feed!(new TextEncoder().encode("\x1b[?1049h"));
    });
    // Waited for rather than assumed: `write` is buffered, so the sequence is a byte in
    // a queue until the parser reaches it, and a chord pressed before then would be
    // asking about the normal screen.
    await waitFor(() => expect(paneUsesAltScreen(paneId)).toBe(true));

    viChord(input);

    expect(scrollbackCursor(paneId)).toBeNull();
    // A chord that appeared to do nothing is the silent disabled control `DESIGN.md`
    // rejects by name; the pane says which fact stopped it.
    expect(useWorkspace.getState().notices).toContainEqual(
      expect.stringContaining("alternate screen keeps no scrollback"),
    );
  });
});
