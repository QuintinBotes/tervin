/**
 * @vitest-environment jsdom
 *
 * The four layout modes, reached the way a person reaches them: by name, in the palette.
 *
 * `lib/layoutmodes.test.ts` asserts what a mode *is* — a surface and an inspector state,
 * and no other field in the store. This file asserts that the arrangement arrives on
 * screen: the nav marks the surface the mode names and zone 4 is drawn or is not. Both
 * halves are read out of the rendered workspace rather than out of the store, because
 * "each restores its surface and inspector state" is a claim about what the window looks
 * like afterwards, and a store field is one indirection short of that.
 *
 * The fourth mode Paper Chrome names used to be deliberately absent, and the second test
 * said so as a claim rather than as a comment. Spec 21.3 built the diagnostics dock that
 * was the missing half, so Debug Bench is a row now and that test counts four.
 */

import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor, type RenderResult } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { fromWorkspace, type LaunchConfiguration } from "../lib/layouts";
import { leaf, listPanes, splitPane } from "../lib/panes";
import { LAYOUT_MODES, useWorkspace, type Surface } from "../lib/store";
import { paneObservability } from "./TerminalPane";

/**
 * What the nav calls each surface.
 *
 * Written out rather than derived from the mode's own label, which is the point of the
 * assertion: a mode names a surface, and the bar has to end up marking that surface
 * rather than the one whose name happens to resemble the mode's.
 */
const NAV_LABEL: Record<Surface, string> = {
  terminal: "Terminal",
  board: "Board",
  agents: "Agents",
  review: "Review",
  history: "History",
  graph: "Graph",
  // Hidden until it is built, so no mode can name it; here because the record is total.
  usage: "Usage",
  diagnostics: "Diagnostics",
  settings: "Settings",
};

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

/** Open the palette and type, the way somebody looking for a mode by name does. */
function search(view: RenderResult, query: string): void {
  act(() => useWorkspace.getState().setPalette(true));
  fireEvent.change(view.getByTestId("palette-input"), { target: { value: query } });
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

/** Whether zone 4 is on screen at all — not whether the store would like it to be. */
function inspectorDrawn(): boolean {
  return document.querySelector('[data-testid="context-inspector"]') !== null;
}

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that nothing collapses; width is 15.8's question, not this one.
  setWindowWidth(1400);
});

beforeEach(resetWorkspace);

// `App` listens on `window` with capture, so an instance left mounted would keep
// answering after its test finished.
afterEach(cleanup);

describe("layout modes in the palette", () => {
  it("each_mode_is_reachable_by_typing_its_name_and_arrives_arranged", async () => {
    for (const mode of LAYOUT_MODES) {
      resetWorkspace();
      const view = await mountApp();

      // Every mode is entered from the arrangement it is not: a mode that only ever
      // agreed with the state already on screen would pass while doing nothing.
      act(() => {
        useWorkspace.getState().setSurface(mode.surface === "review" ? "terminal" : "review");
        useWorkspace.setState({ inspectorOpen: mode.inspector !== true });
      });

      search(view, mode.label);
      const rows = paletteRows(view);
      expect({ mode: mode.id, first: rows[0]?.label }).toEqual({
        mode: mode.id,
        first: mode.label,
      });
      // The row says what it will do before it is pressed. Without this the three read
      // as three destinations, which is what the Surface rows above them already are.
      expect(rows[0]!.category).toBe("Layout");
      expect(rows[0]!.hint).toBe(mode.hint);

      fireEvent.click(view.getAllByTestId("palette-result")[0]!);

      expect(useWorkspace.getState().paletteOpen).toBe(false);
      expect({
        mode: mode.id,
        surface: markedSurface(),
        inspector: inspectorDrawn(),
      }).toEqual({
        mode: mode.id,
        surface: NAV_LABEL[mode.surface],
        // Drawn only where the mode asks for it. Null means the surface has no zone 4 to
        // arrange, and Agents does not draw one whatever the remembered preference says —
        // which is why the starting state above deliberately has it open.
        inspector: mode.inspector === true,
      });

      cleanup();
    }
  });

  it("the_palette_offers_four_layout_modes_and_not_a_fifth", async () => {
    // Debug Bench is Terminal with a log tab and a diagnostics dock (spec 21.2-21.3).
    // Until both existed a row for it could only put the plain Terminal surface on screen
    // under a name promising a bench — fake parity, which is the failure this spec was
    // removing rather than one it got to add. Both exist, on the Diagnostics surface
    // (Debug until spec 048 renamed it), so the
    // row is here and the count moved with it.
    const view = await mountApp();

    search(view, "layout");

    // Sorted, because the order is the ranker's — it promotes the shorter label on a tie
    // — and this is a claim about which rows exist, not about which of them is first.
    // Modes only: "Save this tab as a layout" (spec 051, US7) answers the same word and is
    // an Arrangement, a saved set of tabs rather than a mode of the window.
    const rows = paletteRows(view)
      .filter((row) => row.category === "Layout")
      .map((row) => `${row.category}: ${row.label}`);
    expect(rows.sort()).toEqual(
      [
        "Layout: Terminal First",
        "Layout: Mission Control",
        "Layout: Review Desk",
        "Layout: Debug Bench",
      ].sort(),
    );
  });

  it("going_to_a_surface_is_not_the_same_request_as_the_layout_built_on_it", async () => {
    // Why both categories exist. "Go to Review" is a destination and leaves zone 4 however
    // the user left it; Review Desk is the arrangement and opens it. Collapsing the two
    // would mean every visit to Review re-opened a column somebody had closed.
    const view = await mountApp();

    search(view, "Go to Review");
    fireEvent.click(view.getAllByTestId("palette-result")[0]!);
    expect(markedSurface()).toBe("Review");
    expect(inspectorDrawn()).toBe(false);

    search(view, "Review Desk");
    fireEvent.click(view.getAllByTestId("palette-result")[0]!);
    expect(markedSurface()).toBe("Review");
    expect(inspectorDrawn()).toBe(true);
  });
});

/**
 * Layouts that belong to a project (spec 051, US7), from the palette: the mounted app, with
 * the PTY boundary stubbed as `app.panemove.dom.test.tsx` stubs it.
 */
describe("layouts that belong to a project", () => {
  beforeEach(() => {
    vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
    vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
    vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
    vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
    let spawned = 0;
    vi.spyOn(api, "ptySpawn").mockImplementation(
      async () =>
        ({
          pane_id: `backend_${++spawned}`,
          shell: "zsh",
          integration_installed: true,
          integration_note: null,
        }) as Awaited<ReturnType<typeof api.ptySpawn>>,
    );
  });

  /** `edit | build`, saved under `root` as the store would save it. */
  function savedLayout(id: string, name: string, root: string): LaunchConfiguration {
    return fromWorkspace(
      {
        activeTabId: "t",
        tabs: [
          {
            id: "t",
            title: name,
            titlePinned: false,
            root: splitPane(leaf("edit"), "edit", "row", "build"),
            activePaneId: "edit",
          },
        ],
        panes: {
          edit: { id: "edit", title: "edit", cwd: `${root}/edit`, threadId: null },
          build: { id: "build", title: "build", cwd: `${root}/build`, threadId: null },
        },
      },
      { id, name, savedAt: "2026-11-16T09:00:00.000Z", projectRoot: root },
    );
  }

  /** The window's project, as `environment` reports it; the rest of it as it was, or empty. */
  function inProject(root: string) {
    act(() =>
      useWorkspace.setState((s) => ({
        environment: {
          ...(s.environment ?? ({ aliases: {} } as unknown as NonNullable<typeof s.environment>)),
          project_root: root,
        },
      })),
    );
  }

  it("this_projects_layouts_are_listed_first_under_its_name", async () => {
    const view = await mountApp();
    inProject("/code/shop-api");
    act(() =>
      useWorkspace.setState({
        layouts: {
          configurations: [
            savedLayout("layout:web", "Web dev", "/code/shop-web"),
            savedLayout("layout:api", "API dev", "/code/shop-api"),
          ],
          unreadable: [],
        },
      }),
    );

    search(view, "dev");
    // The opening rows; a search also offers each as "Replace this tab with …".
    const rows = paletteRows(view).filter(
      (row) => row.category === "Arrangement" && !row.label.startsWith("Replace"),
    );

    expect(rows.map((row) => [row.label, row.hint])).toEqual([
      ["API dev", "shop-api · 2 panes"],
      ["Web dev", "shop-web · 2 panes"],
    ]);
  });

  it("save_this_tab_as_a_layout_is_a_palette_row", async () => {
    // The tab in front and nothing else, under the project the window is in.
    const view = await mountApp();
    inProject("/code/shop-api");
    const save = vi.spyOn(api, "workspaceSave").mockResolvedValue(undefined);
    const first = useWorkspace.getState().tabs[0]!;
    act(() => {
      const s = useWorkspace.getState();
      const second = s.addTab();
      s.addPane({ id: "logs", title: "logs", cwd: "/code/shop-api/logs", threadId: null, exited: false, exitCode: null, bell: false }, second);
    });
    const keep = useWorkspace.getState().activeTabId;
    expect(keep).not.toBe(first.id);

    search(view, "Save this tab as a layout");
    fireEvent.click(view.getAllByTestId("palette-result")[0]!);
    expect(view.getByTestId("palette-ask")).toBeTruthy();
    const input = view.getByTestId("palette-input");
    fireEvent.change(input, { target: { value: "Logs" } });
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(save).toHaveBeenCalled());
    const [, name, json] = save.mock.calls[0]!;
    const doc = JSON.parse(json) as LaunchConfiguration;
    expect(name).toBe("Logs");
    expect(doc.projectRoot).toBe("/code/shop-api");
    expect(doc.tabs).toHaveLength(1);
    expect(doc.panes.map((p) => p.id)).toEqual(["logs"]);
  });

  it("replace_this_tab_asks_first_and_names_what_would_end", async () => {
    // Q4: a layout opens beside the tabs, and "Replace this tab" is a second row that asks
    // before anything ends, naming the shells that would.
    const view = await mountApp();
    inProject("/code/shop-api");
    const old = useWorkspace.getState().tabs[0]!;
    const shell = old.activePaneId!;
    await waitFor(() => expect(paneObservability(shell)).toEqual({ kind: "observed" }));
    act(() => useWorkspace.getState().renamePane(shell, "deploy watch"));
    act(() =>
      useWorkspace.setState({
        layouts: { configurations: [savedLayout("layout:api", "API dev", "/code/shop-api")], unreadable: [] },
      }),
    );

    search(view, "Replace this tab with API dev");
    fireEvent.click(view.getAllByTestId("palette-result")[0]!);

    // Asked, and nothing has changed yet.
    const dialog = view.getByRole("dialog", { name: "Confirm closing a tab" });
    expect(dialog.textContent).toContain("Replace");
    expect(dialog.textContent).toContain("API dev");
    expect(dialog.textContent).toContain("deploy watch");
    expect(useWorkspace.getState().tabs.map((t) => t.id)).toEqual([old.id]);
    expect(api.ptyClose).not.toHaveBeenCalled();

    // Cancel leaves it all where it was.
    fireEvent.click(view.getByRole("button", { name: "Cancel" }));
    expect(useWorkspace.getState().tabs.map((t) => t.id)).toEqual([old.id]);

    search(view, "Replace this tab with API dev");
    fireEvent.click(view.getAllByTestId("palette-result")[0]!);
    fireEvent.click(view.getByTestId("close-confirm"));

    const after = useWorkspace.getState();
    expect(after.tabs.some((t) => t.id === old.id)).toBe(false);
    expect(after.tabs).toHaveLength(1);
    const opened = after.tabs[0]!;
    expect(after.activeTabId).toBe(opened.id);
    expect(listPanes(opened.root!).map((id) => after.panes[id]!.cwd)).toEqual([
      "/code/shop-api/edit",
      "/code/shop-api/build",
    ]);
    expect(after.panes[shell]).toBeUndefined();
  });
});
