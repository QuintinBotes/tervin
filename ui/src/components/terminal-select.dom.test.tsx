/**
 * @vitest-environment jsdom
 *
 * Selection expansion, against a real terminal buffer.
 *
 * `expandSelection` is pure and `links.test.ts` covers what it returns for a string. The
 * claim this file makes is the other half, and it is the half that was missing for two
 * specs: that the function is wired to a gesture, that the gesture resolves the cell the
 * pointer is actually over, and that what comes back is the pane's selection — read
 * through `selectionInPane`, which is the product's own reader, not a peek at internals.
 *
 * Everything here is real except the Tauri boundary and the geometry. A real `Terminal`,
 * opened; bytes arriving through the `onOutput` callback `ptySpawn` is handed, which is
 * how PTY output reaches a pane; real DOM mouse events. jsdom performs no layout, so
 * every element measures zero and there is no cell under any coordinate — the screen
 * element's rect is the one thing supplied, and it is supplied as the grid xterm was
 * built with (80 × 24) rather than as a shape chosen to make an assertion pass.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { TerminalPane, paneObservability, selectionInPane, serialisePane } from "./TerminalPane";

const PANE = "pane_select";

/** A rustc-shaped line: a location, whitespace, and a plain word. */
const LINE = "see src/main.rs:42:8 here";

/** Cell size in CSS pixels — a plausible 13px monospace grid, and only the ratio matters. */
const CELL_WIDTH = 8;
const CELL_HEIGHT = 18;

/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null = null;

beforeAll(() => {
  // jsdom gaps rather than product behaviour, exactly as in `terminal-paste.dom.test.tsx`.
  Element.prototype.scrollIntoView = () => {};
  const global = globalThis as unknown as Record<string, unknown>;
  if (typeof global.ResizeObserver !== "function") {
    global.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (typeof global.matchMedia !== "function") {
    global.matchMedia = (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    });
  }
});

beforeEach(() => {
  feed = null;
  // No GPU and no 2D canvas here. Pinning the renderer keeps this about selection.
  window.localStorage.setItem("tervin.renderer.force", "dom");

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = onOutput;
    return {
      pane_id: "backend_select",
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });

  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    panes: {
      [PANE]: {
        id: PANE,
        title: "Shell",
        cwd: "/fixture",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
      },
    },
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/**
 * Mount the pane, print `LINE` into it through the PTY callback, and give its grid a size.
 *
 * The wait is on the text being in the buffer rather than on the write returning: xterm's
 * write queue is asynchronous, and a click at a cell whose line has not been parsed yet
 * would be a click on a blank row.
 */
async function openPaneShowing(text: string, onFocus: () => void = () => {}) {
  const view = render(<TerminalPane paneId={PANE} active onFocus={onFocus} />);
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));

  feed!(new TextEncoder().encode(text));
  await waitFor(() => expect(serialisePane(PANE)).toContain(text));

  const screen = view.container.querySelector(".xterm-screen");
  if (!screen) throw new Error("xterm did not create its screen element");
  // 80 × 24 is what the terminal was constructed with — `safeFit` declines in a
  // zero-sized jsdom host, so the grid never changed — and the pane derives a cell by
  // dividing this box by that grid.
  const rect = {
    left: 0,
    top: 0,
    width: 80 * CELL_WIDTH,
    height: 24 * CELL_HEIGHT,
    right: 80 * CELL_WIDTH,
    bottom: 24 * CELL_HEIGHT,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  };
  screen.getBoundingClientRect = () => rect as DOMRect;

  return view;
}

/** The centre of a cell, in client coordinates. The row is a screen row, not a buffer row. */
function cellCentre(column: number, screenRow = 0) {
  return {
    clientX: (column + 0.5) * CELL_WIDTH,
    clientY: (screenRow + 0.5) * CELL_HEIGHT,
  };
}

/** Option-click a cell, the way a trackpad does. */
function optionClick(container: HTMLElement, column: number, screenRow = 0) {
  const screen = container.querySelector(".xterm-screen")!;
  fireEvent.mouseDown(screen, {
    altKey: true,
    button: 0,
    ...cellCentre(column, screenRow),
  });
}

describe("Option-clicking in a pane", () => {
  it("selects_the_whole_location_from_a_click_inside_the_path", async () => {
    const { container } = await openPaneShowing(LINE);

    // Inside `main`, which is four characters into a sixteen-character location.
    optionClick(container, LINE.indexOf("main"));

    // Not `main`, not `src/main.rs`, not `42`. One location, which is the entire point.
    expect(selectionInPane(PANE)).toBe("src/main.rs:42:8");
  });

  it("selects_the_kind_rather_than_the_run_of_characters_around_it", async () => {
    // The discriminating case. `.` and `:` and `/` are not word separators — a path has
    // to select as one token — so on the line above a word cut and the kind happen to
    // agree. Here they cannot: the word runs to the sentence's full stop and the URL
    // stops before it, so a selection ending in `.` is a word cut wearing a kind's name.
    const { container } = await openPaneShowing("open https://example.com/a. now");

    optionClick(container, "open https://example.com/a. now".indexOf("example"));

    expect(selectionInPane(PANE)).toBe("https://example.com/a");
  });

  it("selects_the_word_under_the_pointer_when_it_is_not_a_recognised_kind", async () => {
    const { container } = await openPaneShowing(LINE);

    optionClick(container, LINE.indexOf("here") + 1);

    expect(selectionInPane(PANE)).toBe("here");
  });

  it("selects_the_whole_line_from_a_click_in_the_space_beyond_the_text", async () => {
    const { container } = await openPaneShowing(LINE);

    // Column 60 of 80: past the end of a 25-character line, on the same row.
    optionClick(container, 60);

    expect(selectionInPane(PANE)).toBe(LINE);
  });

  it("reads_the_row_from_the_buffer_and_not_from_the_screen_once_output_has_scrolled", async () => {
    // Thirty-one lines into a twenty-four row grid: the top seven have gone into
    // scrollback, so the last screen row is buffer row 30. A pane that mapped the
    // pointer to a screen row would land seven rows early, on an `x`, and be wrong by
    // exactly as much as the session has scrolled — which is nothing on the first screen
    // and everything after it.
    const { container } = await openPaneShowing("x\r\n".repeat(30) + LINE);

    optionClick(container, LINE.indexOf("main"), 23);

    expect(selectionInPane(PANE)).toBe("src/main.rs:42:8");
  });

  it("leaves_a_click_without_the_modifier_to_the_terminal", async () => {
    const { container } = await openPaneShowing(LINE);

    const screen = container.querySelector(".xterm-screen")!;
    fireEvent.mouseDown(screen, {
      altKey: false,
      button: 0,
      ...cellCentre(LINE.indexOf("main")),
    });

    // The expansion is the modifier's, not every click's — an ordinary click that
    // silently selected a path would make dragging out a selection impossible.
    expect(selectionInPane(PANE)).toBe("");
  });

  it("keeps_the_keyboard_in_the_terminal_after_expanding", async () => {
    const { container } = await openPaneShowing(LINE);

    // Focus is given up first, because the pane takes it at mount and an assertion made
    // over that would hold whether or not the click restored anything. jsdom does not
    // move focus on a mousedown by itself, so what focuses the textarea below can only
    // be the handler.
    (document.activeElement as HTMLElement | null)?.blur();

    optionClick(container, LINE.indexOf("main"));

    // xterm's own mousedown handler is stopped before it runs, and focusing the helper
    // textarea is one of the two things it would have done. Without this, the click
    // moves focus to the document body and the next keystroke goes nowhere.
    expect(document.activeElement).toBe(container.querySelector("textarea"));
  });

  it("makes_the_pane_it_was_clicked_in_the_active_one", async () => {
    // The other half of the same gesture, and the half that was missing. The handler
    // stops propagation during capture so xterm never starts a selection of its own —
    // but React 19 delegates `mousedown` at the root container in the *bubble* phase,
    // so the surface's own `onMouseDown={onFocus}` was stopped along with it. The
    // keyboard moved to this pane's textarea and `activePaneId` stayed where it was:
    // typing went to the pane under the pointer while ⌘W closed a different one.
    const onFocus = vi.fn();
    const { container } = await openPaneShowing(LINE, onFocus);

    // An ordinary click first, so the assertion below is about the modifier rather
    // than about whether the wiring exists at all.
    const screen = container.querySelector(".xterm-screen")!;
    fireEvent.mouseDown(screen, { altKey: false, button: 0, ...cellCentre(0) });
    expect(onFocus).toHaveBeenCalledTimes(1);

    optionClick(container, LINE.indexOf("main"));

    expect(onFocus).toHaveBeenCalledTimes(2);
    // And it is still the gesture it was: activation must not have cost the selection.
    expect(selectionInPane(PANE)).toBe("src/main.rs:42:8");
  });
});

describe("The context menu on a recognised kind", () => {
  it("offers_the_expansion_by_name_so_the_chord_is_not_the_only_route", async () => {
    const { container, getByRole, queryByRole } = await openPaneShowing(LINE);

    fireEvent.contextMenu(
      container.querySelector(".terminal-surface")!,
      cellCentre(LINE.indexOf("main")),
    );

    // Named by kind, so someone who has never heard of Option-click can still get there.
    fireEvent.click(getByRole("menuitem", { name: "Select path" }));

    expect(selectionInPane(PANE)).toBe("src/main.rs:42:8");
    expect(queryByRole("menu")).toBeNull();
  });

  it("offers_nothing_to_select_where_there_is_no_recognised_kind", async () => {
    const { container, queryByRole } = await openPaneShowing(LINE);

    fireEvent.contextMenu(
      container.querySelector(".terminal-surface")!,
      cellCentre(LINE.indexOf("here")),
    );

    // A "Select word" item would name what double-click already does. The absence is the
    // decision: the menu carries the rung that has no gesture of its own, and nothing else.
    expect(queryByRole("menuitem", { name: /^Select (path|URL|word|line)$/ })).toBeNull();
    expect(queryByRole("menuitem", { name: "Select all" })).not.toBeNull();
  });
});

/**
 * The one item in this menu that leaves the terminal.
 *
 * It used to reach the Agents surface through `setInspectorTab("thread")` — a name
 * from the rail-and-inspector model, resolved to a surface a thousand lines away in
 * the store. The call now says where it is going, and this is what stops that from
 * being a rename: the claim is that a selection made in the pane arrives in the
 * composer *and* that the composer is on screen when it does.
 */
describe("sending a selection from a pane to an agent", () => {
  it("stages_what_was_selected_and_shows_the_surface_the_composer_is_on", async () => {
    // The terminal surface, which is where the gesture is performed from and the only
    // starting point that can tell navigation apart from doing nothing.
    useWorkspace.setState({ surface: "terminal", stagedAttachments: [] });
    const { container, getByRole } = await openPaneShowing(LINE);

    // A selection the terminal actually holds, made with the pane's own gesture. The
    // menu reads `getSelection()` off the live terminal, so a string written into the
    // store instead would leave that read untested.
    optionClick(container, LINE.indexOf("main"));
    expect(selectionInPane(PANE)).toBe("src/main.rs:42:8");

    fireEvent.contextMenu(
      container.querySelector(".terminal-surface")!,
      cellCentre(LINE.indexOf("main")),
    );
    fireEvent.click(getByRole("menuitem", { name: "Send selection to agent" }));

    // Both halves, because either alone is a silent failure: staging without switching
    // puts the attachment on a surface nobody is looking at, and switching without
    // staging drops the selection on the way.
    expect(useWorkspace.getState().surface).toBe("agents");
    expect(useWorkspace.getState().stagedAttachments).toEqual([
      { kind: "selection", text: "src/main.rs:42:8" },
    ]);
  });

  it("offers_nothing_to_send_when_the_pane_has_no_selection", async () => {
    // The absence is the decision. An enabled item that stages an empty string would
    // switch surface and attach nothing, which reads as the feature being broken.
    const { container, queryByRole } = await openPaneShowing(LINE);

    fireEvent.contextMenu(container.querySelector(".terminal-surface")!, cellCentre(0));

    expect(queryByRole("menuitem", { name: "Send selection to agent" })).toBeNull();
  });
});

/**
 * The one item in this menu that is ever drawn dim.
 *
 * "Silent disabled controls" is an instant reject in `docs/DESIGN.md`, and Copy was
 * one: right-clicking does not clear a selection, so a reader with nothing selected got
 * a dim row and no account of what would make it live. Recorded as §5 of
 * `docs/INDICATION.md`.
 *
 * The reason is drawn *in the row* rather than left to a `title`, and that is the part
 * worth asserting: a browser does not show a tooltip over a disabled control at all —
 * hit-testing skips it — so the one reader who needs the sentence is the one reader a
 * `title` cannot reach.
 */
describe("the Copy item in the pane menu", () => {
  it("says_why_it_is_dim_rather_than_being_a_silent_disabled_control", async () => {
    const { container, getByRole } = await openPaneShowing(LINE);

    fireEvent.contextMenu(container.querySelector(".terminal-surface")!, cellCentre(0));

    const copy = getByRole("menuitem", { name: /^Copy/ }) as HTMLButtonElement;
    expect(copy.disabled).toBe(true);
    // In the row's own text, so it survives a pointer that never hovers and a reader
    // who never waits for a tooltip.
    expect(copy.textContent).toContain("nothing selected");
  });

  it("carries_no_note_once_there_is_something_to_copy", async () => {
    const { container, getByRole } = await openPaneShowing(LINE);

    optionClick(container, LINE.indexOf("main"));
    expect(selectionInPane(PANE)).toBe("src/main.rs:42:8");

    fireEvent.contextMenu(
      container.querySelector(".terminal-surface")!,
      cellCentre(LINE.indexOf("main")),
    );

    const copy = getByRole("menuitem", { name: /^Copy/ }) as HTMLButtonElement;
    expect(copy.disabled).toBe(false);
    // The other half. A row that always carries an explanation is a row nobody reads,
    // which is how a real one gets missed.
    //
    // Read from the note element rather than off the row's whole text, which now also
    // holds the chord. Asserting the text exactly said "no note" and "no chord" in one
    // breath, and the second was never the claim.
    expect(copy.querySelector('[data-testid="pane-menu-note"]')).toBeNull();
    expect(copy.textContent).not.toContain("nothing selected");
  });
});
