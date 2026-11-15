/**
 * @vitest-environment jsdom
 *
 * The five palette sources that needed no new IPC: surfaces, tabs, saved arrangements,
 * background tasks, and every bound key that had no row of its own.
 *
 * Each of them is state the workspace already holds, so what these tests are about is
 * not whether the data arrives — it is already here — but whether the row a person meets
 * says the same thing as the surface behind it. Three claims are of that shape and they
 * are the ones worth the file:
 *
 * **The palette and the switcher cannot disagree about what a surface is.** The first
 * test derives its expectation from the exported `SURFACES` rather than from a literal,
 * because a literal is exactly what was wrong: the palette held four surfaces to the
 * switcher's five, and History — bound to ⌘5, dispatched by `runAction`, drawn in the
 * nav — could not be found in the one surface whose job is finding things.
 *
 * **A tab is offered under the name the strip shows it under.** Read out of the strip
 * rather than written down here, so the claim is agreement between two lists rather than
 * agreement between a list and this file.
 *
 * **A chord is searchable in the spelling that can be typed.** A user reads ⌘W off a row
 * and has no way to type it back into the box; `mod+w` is what Settings writes and what
 * they can. Both find the row, and the row does what the chord does — through the same
 * `runAction` the window handler calls, so the palette cannot close a pane differently.
 *
 * And two about what a row may not be, which is a control that changes nothing when it
 * is pressed. An action the window does not dispatch is offered with the reason instead
 * of a chord, and pressing it says the whole reason — `agent.approve` is the subject
 * because its old defect is still worth guarding: it switched surface under an approval
 * sheet and approved nothing. An action with nothing to act on says that too, which is
 * where Interrupt with no Thread selected went from a silent chord to a sentence.
 *
 * Rows are read span by span, the way `palette.layouts.dom.test.tsx` reads them, so a
 * claim about the category is about the column that says it.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor, type RenderResult } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import { runAction, SURFACES } from "../App";
import * as api from "../lib/api";
import { fromWorkspace } from "../lib/layouts";
import { leaf } from "../lib/panes";
import { ACTION_STATUS, DEFAULT_BINDINGS, formatChord, keymapFor } from "../lib/keymap";
import { useWorkspace, type Pane } from "../lib/store";
import { SINGLE_WINDOW } from "./CommandPalette";

/** A pane record with nothing in it but the fields every pane has. */
function paneRecord(id: string, over: Partial<Pane> = {}): Pane {
  return {
    id,
    title: "Shell",
    cwd: "/proj",
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
    ...over,
  };
}

/**
 * A palette row as it is drawn: category, label, and a hint only where the entry has one.
 *
 * Read span by span rather than out of the row's text, so a claim about the category is
 * about the column that says it rather than about a substring that could have come from
 * anywhere in the row.
 */
function paletteRows(
  view: RenderResult,
): { category: string; label: string; hint: string | null }[] {
  return view.queryAllByTestId("palette-result").map((row) => {
    const spans = [...row.querySelectorAll("span")];
    if (spans.length < 2 || spans.length > 3) {
      throw new Error(`a palette row has ${spans.length} spans; this reader assumes 2 or 3`);
    }
    return {
      category: spans[0]!.textContent ?? "",
      label: spans[1]!.textContent ?? "",
      hint: spans.length === 3 ? (spans[2]!.textContent ?? "") : null,
    };
  });
}

/** Open the palette and type, the way somebody looking for something by name does. */
function search(view: RenderResult, query: string): void {
  act(() => useWorkspace.getState().setPalette(true));
  fireEvent.change(view.getByTestId("palette-input"), { target: { value: query } });
}

/** The one row with this label, or a failure naming what was on screen instead. */
function rowLabelled(
  view: RenderResult,
  label: string,
): { category: string; label: string; hint: string | null } {
  const rows = paletteRows(view);
  const found = rows.filter((row) => row.label === label);
  if (found.length !== 1) {
    throw new Error(
      `${found.length} rows labelled “${label}”; the palette drew ` +
        rows.map((r) => `${r.category}: ${r.label}`).join(" | "),
    );
  }
  return found[0]!;
}

/**
 * The surface the shell says is on screen, by its name alone.
 *
 * The sidebar, which is the one navigation since spec 048: the landmark named "Places".
 * Exactly one thing inside it carries `aria-current`. For the four primary places that is
 * the place's own button. For a place under More, whose row is in a menu that is closed
 * here, it is the More button, named "More, on History" so the mark is never on nothing.
 *
 * The accessible name rather than the text, because the sidebar draws its labels only
 * when it is not a rail and the name is there either way, and because a row with a count
 * is named "Review, 2 changed files" and the place's own name is what is being asked for.
 */
function markedSurface(): string {
  const marked = document.querySelectorAll<HTMLElement>(
    '[role="navigation"][aria-label="Places"] [aria-current]',
  );
  if (marked.length !== 1) throw new Error(`${marked.length} places are marked current, not one`);
  const name = marked[0]!.getAttribute("aria-label") ?? marked[0]!.textContent ?? "";
  const underMore = /^More, on (.+)$/.exec(name);
  return underMore ? underMore[1]! : name.split(",")[0]!.trim();
}

/** What the tab strip calls the tab that is not selected. */
function unselectedTabTitle(): string {
  const tabs = [...document.querySelectorAll<HTMLElement>('[data-testid="pane-tab-strip"] [role="tab"]')].filter(
    (tab) => tab.getAttribute("aria-selected") !== "true",
  );
  if (tabs.length !== 1) throw new Error(`${tabs.length} unselected tabs in the strip, not one`);
  return tabs[0]!.querySelector("span.truncate")?.textContent ?? "";
}

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that nothing collapses; width is 15.8's question, not this one's.
  setWindowWidth(1400);
});

beforeEach(() => {
  resetWorkspace();
  // Not in `resetWorkspace`: a list read by one test would be drawn by the next one,
  // and the count of reads is what one of these tests is about.
  useWorkspace.setState({ layouts: null });

  // The palette asks the file index on every keystroke, and the workspace table once
  // when it opens. Both are the Tauri boundary; answering them keeps the rows under
  // test the only rows on screen.
  vi.spyOn(api, "pathComplete").mockResolvedValue([]);
  vi.spyOn(api, "workspaceList").mockResolvedValue([]);
  vi.spyOn(api, "workspaceLoad").mockResolvedValue(null);
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend_pane",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockReturnValue(undefined);
  vi.spyOn(api, "on").mockResolvedValue(() => {});
});

// `App` listens on `window` with capture, so an instance left mounted would keep
// answering after its test finished.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the palette sources that read state the workspace already holds", () => {
  it("every_surface_in_the_nav_is_reachable_from_the_palette", async () => {
    // Derived from `SURFACES`, deliberately. A literal here would pass against the
    // literal the palette used to hold, which is the defect: five surfaces in the nav,
    // four in the palette, and no way to tell from either list which one was missing.
    //
    // Every surface but the hidden one. Usage is not built and is hidden until it is, so
    // it is in neither the sidebar nor the palette, and the two still cannot disagree:
    // the last assertion holds the palette's half of that.
    const view = await mountApp();
    const keymap = keymapFor({}, []);

    for (const surface of SURFACES.filter((s) => !s.hidden)) {
      search(view, `Go to ${surface.label}`);
      expect(paletteRows(view)[0]).toEqual({
        category: "Surface",
        label: `Go to ${surface.label}`,
        // The chord that reaches it, since spec 048: the surface's own, or ⌘, for
        // Settings, whose own action has no default chord. This was `null` for every
        // row while the same chords were listed a second time under Keyboard.
        hint:
          keymap.keysFor(`surface.${surface.id}`) ??
          (surface.id === "settings" ? formatChord("mod+,") : null),
      });

      fireEvent.click(view.getAllByTestId("palette-result")[0]!);

      // Read off the bar rather than out of the store: "reachable" is a claim about
      // where the workspace ends up, and a store field is one indirection short of it.
      expect(markedSurface()).toBe(surface.label);
      expect(useWorkspace.getState().paletteOpen).toBe(false);
    }

    const hidden = SURFACES.filter((s) => s.hidden);
    expect(hidden.map((s) => s.id)).toEqual(["usage"]);
    for (const surface of hidden) {
      search(view, `Go to ${surface.label}`);
      expect(paletteRows(view).map((row) => row.label)).not.toContain(`Go to ${surface.label}`);
      search(view, surface.label);
      expect(paletteRows(view).filter((row) => row.category === "Surface")).toEqual([]);
    }
  });

  it("a_second_tab_is_found_by_the_name_the_strip_shows_it_under", async () => {
    const view = await mountApp();
    // A tab whose own name is "Shell" and whose pane has renamed itself. The strip
    // follows the pane; a palette that read `tab.title` would offer "Shell" for a tab
    // the user is looking at under another name — two lists naming one tab differently.
    act(() => {
      useWorkspace.setState((s) => ({
        tabs: [
          ...s.tabs,
          {
            id: "t2",
            title: "Shell",
            titlePinned: false,
            root: leaf("p2"),
            activePaneId: "p2",
            zoomedPaneId: null,
          },
        ],
        panes: { ...s.panes, p2: paneRecord("p2", { oscTitle: "vim src/main.rs" }) },
      }));
    });

    const onTheStrip = unselectedTabTitle();
    expect(onTheStrip).toBe("vim src/main.rs");

    search(view, "vim");
    expect(rowLabelled(view, onTheStrip)).toEqual({
      category: "Tab",
      label: onTheStrip,
      hint: "1 pane",
    });

    // The tab in front is not offered *as a switch*: it is where the user is standing,
    // and a row that moved to it could change nothing. The two rows it does get are the
    // renames, which are the opposite case — what is in front is the only thing they can
    // act on, and until they existed one was a double-click nothing named and the other
    // was a store setter with no interface at all.
    //
    // "tab" is typed, where this used to read the untyped list: with nothing typed each
    // group shows its first ten rows, and Tab rows are built after the surfaces in the
    // same group. The category is part of what a query matches, so "tab" finds all three.
    // Sorted, because a typed list is in ranking order and the claim is which rows exist.
    search(view, "tab");
    const tabRows = paletteRows(view).filter((row) => row.category === "Tab");
    expect(tabRows.map((row) => row.label).sort()).toEqual(
      [onTheStrip, "Rename tab", "Rename pane"].sort(),
    );

    // Somewhere else first, because the strip lives on the terminal surface: a tab
    // activated from Review would be a selection nobody can see.
    act(() => useWorkspace.getState().setSurface("review"));
    search(view, "vim");
    fireEvent.click(view.getAllByTestId("palette-result")[0]!);

    expect(useWorkspace.getState().activeTabId).toBe("t2");
    expect(markedSurface()).toBe("Terminal");
  });

  it("the_tab_in_front_can_be_renamed_from_the_palette_and_the_prompt_is_true", async () => {
    // The second door onto a rename that had exactly one, and it was a double-click
    // nothing named. This is the door a search finds — which is the point: the palette
    // is where somebody who does not know a feature exists goes looking for it.
    const view = await mountApp();

    search(view, "rename tab");
    const row = rowLabelled(view, "Rename tab");
    expect(row.category).toBe("Tab");
    // Named by what it is called now, because the strip may be behind another surface.
    expect(row.hint).toBe("Shell");

    fireEvent.click(view.getAllByTestId("palette-result")[0]!);

    // The palette stays open with the question in it: there is nowhere else to type a
    // name, and a second overlay would take the keyboard from the one that has it.
    expect(useWorkspace.getState().paletteOpen).toBe(true);
    const asking = view.getByTestId("palette-ask");
    // The prompt names the *other* route out of a pin rather than offering one here,
    // and that is the honest form: `answerAsk` refuses an empty answer, so a prompt
    // promising that Return with an empty box unpins the tab would be describing a
    // keystroke that does nothing.
    expect(asking.textContent).toContain("rename the tab in the strip");
    fireEvent.keyDown(view.getByTestId("palette-input"), { key: "Enter" });
    expect(useWorkspace.getState().tabs[0]!.titlePinned).toBe(false);

    const input = view.getByTestId("palette-input");
    fireEvent.change(input, { target: { value: "deploy" } });
    fireEvent.keyDown(input, { key: "Enter" });

    // Through `renameTab`, which is what the strip's own field calls: the name is taken
    // and pinned, so no program in the tab may change it back.
    await waitFor(() => expect(useWorkspace.getState().tabs[0]!.title).toBe("deploy"));
    expect(useWorkspace.getState().tabs[0]!.titlePinned).toBe(true);
    expect(useWorkspace.getState().paletteOpen).toBe(false);
    // And on the surface the strip is on, so the rename lands somewhere it can be read.
    expect(markedSurface()).toBe("Terminal");
  });

  it("a_saved_layout_is_listed_once_and_restored_without_a_query_per_keystroke", async () => {
    const view = await mountApp();
    // Built through the real model from the workspace on screen, rather than as
    // hand-written JSON: what the palette lists is what `refreshLayouts` could parse.
    const config = fromWorkspace(useWorkspace.getState(), {
      id: "layout:api",
      name: "API service",
      savedAt: "2026-08-15T09:30:00.000Z",
    });
    expect(config.panes).toHaveLength(1);

    vi.mocked(api.workspaceList).mockResolvedValue([
      [config.id, config.name],
      // The saved session lives in the same table and is not an arrangement.
      ["last-session", "Last session"],
    ]);
    vi.mocked(api.workspaceLoad).mockImplementation(async (id) =>
      id === config.id ? JSON.stringify(config) : null,
    );
    // Cleared after the mount: `restoreSession` reads the saved session out of the same
    // table on the way up, and the count under test is the palette's.
    vi.mocked(api.workspaceList).mockClear();
    vi.mocked(api.workspaceLoad).mockClear();

    // Five keystrokes, which is what a person typing a name does. `workspace_list` is a
    // SQLite read and one `workspace_load` per row behind it, so a fetch on `[query]`
    // would be that whole walk per character for a list that changes when somebody
    // saves an arrangement.
    search(view, "A");
    for (const query of ["AP", "API", "API ", "API s"]) {
      fireEvent.change(view.getByTestId("palette-input"), { target: { value: query } });
    }
    await waitFor(() => expect(paletteRows(view).some((r) => r.label === "API service")).toBe(true));
    expect(api.workspaceList).toHaveBeenCalledTimes(1);
    // One read per arrangement and none for the saved session, which is a row in the
    // same table and is not one of these.
    expect(vi.mocked(api.workspaceLoad).mock.calls).toEqual([[config.id]]);

    expect(rowLabelled(view, "API service")).toEqual({
      category: "Arrangement",
      label: "API service",
      hint: "1 pane",
    });

    search(view, "API service");
    expect(paletteRows(view)[0]!.label).toBe("API service");
    fireEvent.click(view.getAllByTestId("palette-result")[0]!);

    // Beside what was already open, which is what `openLayout` does and why the panel's
    // button says Launch rather than Restore.
    expect(useWorkspace.getState().tabs).toHaveLength(2);
    expect(api.workspaceList).toHaveBeenCalledTimes(1);
  });

  it("a_running_task_is_found_and_its_row_opens_the_deck", async () => {
    const view = await mountApp();
    act(() => {
      useWorkspace.setState({
        tasks: [
          {
            id: "tsk_1",
            kind: "project_index",
            title: "Index /Users/dev/proj",
            state: "running",
            started_at: new Date().toISOString(),
          },
        ],
      });
    });

    search(view, "Index /Users/dev/proj");
    expect(rowLabelled(view, "Index /Users/dev/proj")).toEqual({
      category: "Task",
      label: "Index /Users/dev/proj",
      // The host's own word for the state, not a rephrasing of it.
      hint: "running",
    });

    fireEvent.click(view.getAllByTestId("palette-result")[0]!);

    // The Deck, because that is the whole of what a task row can offer: `Tasks` has
    // `start`, `succeeded` and `failed` and no cancel, so a row that offered to stop one
    // would be offering something the host cannot do. Read as the row the Deck drew.
    expect(markedSurface()).toBe("Agents");
    await waitFor(() =>
      expect(
        document.querySelector('[data-testid="deck-task"] [data-testid="deck-task-title"]')
          ?.textContent,
      ).toBe("Index /Users/dev/proj"),
    );
  });

  it("a_bound_action_with_no_palette_row_of_its_own_is_found_by_its_chord_in_both_spellings", async () => {
    // ⌘W had no row at all: Close pane was reachable only by pressing the key you were
    // trying to look up.
    const view = await mountApp();
    act(() =>
      useWorkspace.getState().splitFocusedPane("row", paneRecord("second", { title: "second" })),
    );
    expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(2);

    // The spelling that can be typed, which is the one Settings → Keyboard writes.
    search(view, "mod+w");
    expect(rowLabelled(view, "Close pane")).toEqual({
      category: "Keyboard",
      label: "Close pane",
      hint: "⌘W",
    });

    // And the spelling that is on the screen, which is the one a user has just read.
    // ⇧⌘W contains it, so Close tab is here too — this is a claim about the row being
    // findable, and which of the two leads is the ranker's business.
    search(view, "⌘W");
    expect(rowLabelled(view, "Close pane").category).toBe("Keyboard");

    search(view, "mod+w");
    // Activation runs the selected row, which is the first one until the pointer or the
    // arrow keys move it — so the assertion is about the row that is about to run.
    expect(paletteRows(view)[0]!.label).toBe("Close pane");
    const closing = useWorkspace.getState().tabs[0]!.activePaneId;
    fireEvent.click(view.getAllByTestId("palette-result")[0]!);

    // Through `runAction`, so the row closes a pane the way ⌘W closes one rather than
    // the way a second dispatcher would.
    expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(1);
    expect(useWorkspace.getState().panes[closing!]).toBeUndefined();
  });

  it("the_explorer_row_shows_the_column_rather_than_flipping_a_setting_nobody_can_see", async () => {
    // That the row exists follows from the binding existing — the keyboard rows are
    // enumerated from `DEFAULT_BINDINGS` — so the half worth pressing is what it does
    // from the wrong surface. The column is drawn inside the terminal surface, and the
    // row dispatches through `runAction`, which switches there first: activated from
    // Agents, a dispatcher that only wrote `explorerVisible` would leave the screen
    // exactly as it was.
    const view = await mountApp();
    act(() => useWorkspace.getState().setSurface("agents"));
    expect(useWorkspace.getState().appearance.explorerVisible).toBe(false);

    search(view, "Toggle file explorer");
    const row = rowLabelled(view, "Toggle file explorer");
    expect(row.category).toBe("Keyboard");
    expect(row.hint).toBe(formatChord("mod+shift+e"));

    const at = paletteRows(view).findIndex((r) => r.label === "Toggle file explorer");
    fireEvent.click(view.getAllByTestId("palette-result")[at]!);

    expect(useWorkspace.getState().appearance.explorerVisible).toBe(true);
    expect(useWorkspace.getState().surface).toBe("terminal");
    expect(document.querySelector('[data-testid="explorer-column"]')).toBeTruthy();
  });

  it("a_keyboard_row_with_nothing_to_act_on_says_so_rather_than_doing_nothing", async () => {
    // ⌘. is answered whether or not a Thread is selected — declining would send it to
    // whatever is running in the pane — so with none selected it changed nothing and
    // said nothing. A chord can get away with that for a moment; a row somebody found
    // by name, read, and pressed cannot.
    const interrupt = vi.spyOn(api, "threadInterrupt").mockResolvedValue(undefined);
    const view = await mountApp();
    expect(useWorkspace.getState().activeThreadId).toBeNull();

    search(view, "Interrupt the current turn");
    expect(paletteRows(view)[0]!.label).toBe("Interrupt the current turn");
    fireEvent.click(view.getAllByTestId("palette-result")[0]!);

    await waitFor(() =>
      expect(
        [...document.querySelectorAll('[data-testid="notice"]')].map((n) => n.textContent ?? ""),
      ).toContainEqual(expect.stringContaining("no turn to interrupt")),
    );
    expect(interrupt).not.toHaveBeenCalled();
  });

  it("a_keyboard_row_that_only_acts_on_a_pane_says_so_when_there_is_no_pane", async () => {
    // The other half of the claim above, and the half the palette could not make on its
    // own. Six actions are *handled* with nothing to act on — declining would send the
    // chord to whatever is running in the pane — so `runAction` returns true, and the
    // palette's own decline branch, which only fires on a false, never ran. Each of these
    // rows closed the palette and changed nothing, silently.
    //
    // Driven in a workspace with no pane at all, which is a state the palette already
    // designs for: its empty state says "there is no focused pane to put it in", and
    // `removePane` drops a tab whose last pane closed.
    const view = await mountApp();
    act(() => {
      const s = useWorkspace.getState();
      for (const id of Object.keys(s.panes)) s.removePane(id);
    });
    expect(useWorkspace.getState().tabs).toEqual([]);
    expect(useWorkspace.getState().panes).toEqual({});

    // Read out of the bindings rather than written here, so a label that is reworded
    // does not leave this test searching for a row that no longer exists.
    const labelOf = (id: string) => {
      const binding = DEFAULT_BINDINGS.find((b) => b.id === id);
      if (!binding) throw new Error(`${id} is no longer bound; rewrite this test`);
      return binding.label;
    };

    for (const id of [
      "pane.close",
      "tab.close",
      "terminal.clear",
      "terminal.selectAll",
      "block.prev",
      "block.next",
    ]) {
      // Handled, which is what makes the row silent rather than declined — and the
      // reason this cannot be fixed in the palette by reading the bool differently.
      expect(runAction(id, null)).toBe(true);

      act(() => useWorkspace.setState({ notices: [] }));
      search(view, labelOf(id));
      const rows = paletteRows(view);
      const at = rows.findIndex((row) => row.label === labelOf(id));
      if (at < 0) throw new Error(`no row labelled “${labelOf(id)}”; the palette drew ${rows.map((r) => r.label).join(" | ")}`);
      fireEvent.click(view.getAllByTestId("palette-result")[at]!);

      // Something was said, and it names the pane or the tab that is missing rather
      // than being a generic failure. The palette is closed either way, so the rail is
      // the only place an answer can appear.
      const notices = useWorkspace.getState().notices;
      expect(notices, `“${labelOf(id)}” closed the palette and said nothing`).toHaveLength(1);
      expect(notices[0]).toMatch(/^No (pane|tab) is /);
      expect(useWorkspace.getState().paletteOpen).toBe(false);
    }
  });

  it("an_action_the_window_does_not_dispatch_is_offered_with_its_reason_and_does_not_fire", async () => {
    const status = ACTION_STATUS["agent.approve"];
    if (status?.where !== "none") throw new Error("agent.approve is dispatched now; rewrite this");

    const view = await mountApp();
    act(() => useWorkspace.getState().setSurface("review"));

    search(view, "Approve pending request");
    const row = rowLabelled(view, "Approve pending request");
    expect(row.category).toBe("Keyboard");
    // The opening claim rather than the chord — a row promising ⇧⌘A would be an
    // instruction to press a key that approves nothing. Shortened to the column it sits
    // in, and taken from `ACTION_STATUS` rather than repeated here, so a reason that is
    // rewritten stays one sentence in one place.
    expect(row.hint).toBe(status.reason.slice(0, status.reason.indexOf(". ") + 1));
    expect(row.hint).not.toBe(status.reason);

    fireEvent.click(view.getAllByTestId("palette-result")[0]!);

    // The whole reason, on screen, where the shortened hint stopped.
    await waitFor(() =>
      expect(
        [...document.querySelectorAll('[data-testid="notice"]')].map((n) => n.textContent ?? ""),
      ).toContainEqual(expect.stringContaining(status.reason)),
    );
    // And nothing fired. Surface first, because that is exactly what the chord used to
    // do: switch the workspace under an approval sheet and approve nothing.
    expect(markedSurface()).toBe("Review");
    expect(useWorkspace.getState().pendingApprovals).toEqual([]);
    expect(useWorkspace.getState().deferredApprovalId).toBeNull();
  });
});

describe("a route the product refuses", () => {
  it("is_a_row_that_says_why_rather_than_a_search_that_comes_back_empty", async () => {
    // Every other refused row in the palette is an action that exists with no
    // dispatcher. This one is a request the product answers *no* to: three terminals
    // people arrive from put a pane in a window of its own, so "detach" is typed here by
    // somebody who expects it to be there. Before this row the query found Detach pane
    // to new tab — a different thing, offered with no word about the difference.
    const view = await mountApp();

    search(view, "own window");
    const row = rowLabelled(view, SINGLE_WINDOW.label);
    expect(row.category).toBe(SINGLE_WINDOW.category);
    // The right-hand column carries the refusal where a runnable row carries its chord,
    // and it is the clause rather than a chord: a chord printed here would be an
    // instruction to press a key that detaches nothing.
    expect(row.hint).toBe(SINGLE_WINDOW.reason);

    const at = paletteRows(view).findIndex((r) => r.label === SINGLE_WINDOW.label);
    fireEvent.click(view.getAllByTestId("palette-result")[at]!);

    // The whole answer, on screen, where the column stopped — including what to do
    // instead, which is what separates a refusal from a dead end.
    await waitFor(() =>
      expect(
        [...document.querySelectorAll('[data-testid="notice"]')].map((n) => n.textContent ?? ""),
      ).toContainEqual(expect.stringContaining(SINGLE_WINDOW.sentence)),
    );
    // And nothing happened to the panes. The claim is not "the row is harmless" — it is
    // that a row naming something Tervin will not do does not quietly do the nearest
    // thing it can.
    expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(1);
    expect(useWorkspace.getState().tabs).toHaveLength(1);
  });

  it("marks_a_reason_as_a_reason_rather_than_drawing_it_like_a_chord", async () => {
    // A palette row separates the rows that are here to be pressed from the rows that
    // are here to be read, which is a distinction the eye has to make before the press
    // rather than after it. The words carry it either way — this is reinforcement, and
    // the test above is the one that proves the words are there.
    //
    // The reason was drawn in the accent until spec 048. It is drawn in the foreground
    // now, against a row whose other metadata is muted: the accent is kept for what is
    // live or selected, and a refusal is neither. The distinction is the same one.
    const view = await mountApp();

    search(view, "own window");
    const refused = view.getAllByTestId("palette-result")[
      paletteRows(view).findIndex((r) => r.label === SINGLE_WINDOW.label)
    ]!;
    const reason = [...refused.querySelectorAll("span")].at(-1)!;
    expect(reason.textContent).toBe(SINGLE_WINDOW.reason);
    expect(reason.style.color).toBe("var(--foreground)");

    // The control: a row that does dispatch draws its chord with no colour of its own,
    // so it takes the row's muted one. Without this the assertion above would pass on a
    // palette that had simply painted every third column in the foreground.
    search(view, "New pane");
    const ordinary = view.getAllByTestId("palette-result")[
      paletteRows(view).findIndex((r) => r.label === "New pane")
    ]!;
    const hint = [...ordinary.querySelectorAll("span")].at(-1)!;
    expect(hint.textContent).toBe(formatChord("mod+t"));
    // The muted colour is the row's, which is where the old `meta` class's role went.
    expect(ordinary.className).toContain("text-muted-foreground");
    expect(hint.style.color).toBe("");
  });
});
