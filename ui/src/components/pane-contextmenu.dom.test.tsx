/**
 * @vitest-environment jsdom
 *
 * A pane's own menu offers what its chords do to the layout (spec 051, US5 AS4).
 *
 * Right-click a pane and the menu had Copy, Paste, Select all, Search, Rename and Clear,
 * and nothing that splits, zooms, moves or closes the pane under the pointer. Each of those
 * is a row now, labelled as the keymap labels it and drawn with the chord in force, and the
 * row acts on the pane it was opened on, as the header's split button does.
 *
 * The whole application is mounted with a real xterm per pane and the PTY boundary stubbed
 * as `app.panemove.dom.test.tsx` stubs it. The quick terminal is mounted the way
 * `quick.html` mounts it, with no workspace around it: it has no tab to split into.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "../app.harness";
import * as api from "../lib/api";
import { keymapFor } from "../lib/keymap";
import type { PaneNode } from "../lib/panes";
import { useWorkspace } from "../lib/store";
import { paneGrid, paneObservability } from "./TerminalPane";

/** Agent teams as splits, as a fresh profile answers it (#1027). */
const agent_teams: api.CtlStatus["agent_teams"] = {
  enabled: false,
  level: { level: "partial", note: "No real team has been seen here." },
};

let spawned = 0;

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  resetWorkspace();
  spawned = 0;
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "environment").mockImplementation(
    async () => ({ home: "/Users/someone" }) as api.ShellEnvironment,
  );
  vi.spyOn(api, "ptySpawn").mockImplementation(async () => {
    spawned += 1;
    return {
      pane_id: `backend_${spawned}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

afterEach(cleanup);

/** Each layout row, the action behind it, and the chord a hand presses for it. */
const ROWS: [string, string, string, Parameters<typeof pressKey>[2]][] = [
  ["Split right", "pane.split.right", "d", { meta: true }],
  ["Split down", "pane.split.down", "d", { meta: true, shift: true }],
  ["Zoom pane", "pane.zoom", "Enter", { meta: true, shift: true }],
  ["Detach pane to new tab", "pane.detach", "t", { meta: true, alt: true }],
  ["Close pane", "pane.close", "w", { meta: true }],
];

function focusedPane(): string {
  const s = useWorkspace.getState();
  return s.tabs.find((t) => t.id === s.activeTabId)!.activePaneId!;
}

/** `a | b`, each with its shell up, and the keyboard in `b`. */
async function twoPanes() {
  const view = await mountApp();
  const a = focusedPane();
  await waitFor(() => expect(paneObservability(a)).toEqual({ kind: "observed" }));
  pressKey(document.body, "d", { meta: true });
  const b = focusedPane();
  await waitFor(() => expect(paneObservability(b)).toEqual({ kind: "observed" }));
  return { view, a, b };
}

function menuOn(container: HTMLElement, paneId: string): HTMLElement {
  const surface = container.querySelector(`[data-pane="${paneId}"] .terminal-surface`);
  if (!surface) throw new Error(`pane ${paneId} has no surface to right-click`);
  fireEvent.contextMenu(surface, { clientX: 20, clientY: 20 });
  const menu = document.querySelector<HTMLElement>('[role="menu"]');
  if (!menu) throw new Error("no menu opened");
  return menu;
}

/**
 * The workspace's layout with the panes named by role, so two runs that made different
 * pane ids can be compared: `a` and `b` as made, and anything else as "new".
 */
function layout(a: string, b: string) {
  const s = useWorkspace.getState();
  const name = (id: string | null) => (id === a ? "a" : id === b ? "b" : id ? "new" : null);
  const shape = (node: PaneNode): string =>
    node.type === "leaf"
      ? name(node.paneId)!
      : `(${node.children.map(shape).join(node.direction === "row" ? " | " : " / ")})`;
  return s.tabs.map((t) => ({
    shape: t.root ? shape(t.root) : null,
    focused: name(t.activePaneId),
    zoomed: name(t.zoomedPaneId),
    selected: t.id === s.activeTabId,
  }));
}

describe("the pane's menu", () => {
  const readScreen = { name: "Let an agent read or watch this screen once" };

  it("the_menu_attaches_the_screen_from_the_right_clicked_pane_for_one_read", async () => {
    const { view, a } = await twoPanes();
    vi.spyOn(api, "ctlStatus").mockResolvedValue({ enabled: true, listening: true, socket: "/x", mode: "spawned", agent_teams });
    const attach = vi.spyOn(api, "ctlAttachScreen").mockResolvedValue(undefined);
    const { cols, rows } = paneGrid(a)!;

    const menu = within(menuOn(view.container, a));
    expect(menu.queryByRole("menuitem", readScreen)).toBeNull();
    const row = await menu.findByRole("menuitem", readScreen);
    expect(attach).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(row);
    });

    expect(attach).toHaveBeenCalledExactlyOnceWith("backend_1", {
      lines: expect.any(Array),
      cols,
      rows,
      alternate: false,
    });
    expect(useWorkspace.getState().notices).toContainEqual(
      expect.stringMatching(/five minutes.*once.*tervin ctl read-screen.*wait-text/),
    );
  });

  it("a_screen_given_to_an_agent_can_be_taken_back_from_the_same_menu", async () => {
    const { view, b } = await twoPanes();
    const back = { name: "Take this screen back" };
    vi.spyOn(api, "ctlStatus").mockResolvedValue({ enabled: true, listening: true, socket: "/x", mode: "spawned", agent_teams });
    vi.spyOn(api, "ctlAttachScreen").mockResolvedValue(undefined);
    const take = vi.spyOn(api, "ctlTakeScreenBack").mockResolvedValue(true);

    let menu = within(menuOn(view.container, b));
    expect(menu.queryByRole("menuitem", back)).toBeNull();
    const row = await menu.findByRole("menuitem", readScreen);
    await act(async () => {
      fireEvent.click(row);
    });
    menu = within(menuOn(view.container, b));
    await act(async () => {
      fireEvent.click(menu.getByRole("menuitem", back));
    });

    expect(take).toHaveBeenCalledExactlyOnceWith("backend_2");
    expect(within(menuOn(view.container, b)).queryByRole("menuitem", back)).toBeNull();
  });

  // The menu leaves the keyboard with the terminal, so Escape is pressed there and the shell must
  // not have it too.
  it("escape_closes_the_menu_and_does_not_reach_the_shell", async () => {
    const { view, a } = await twoPanes();
    menuOn(view.container, a);
    const shell = view.container.querySelector(`[data-pane="${a}"] .xterm-helper-textarea`)!;
    const reached = vi.fn();
    shell.addEventListener("keydown", reached);
    await act(async () => {
      fireEvent.keyDown(shell, { key: "Escape" });
    });
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(reached).not.toHaveBeenCalled();
  });

  it("a_second_right_click_hides_screen_reading_when_external_control_is_off", async () => {
    const { view, a } = await twoPanes();
    const status = vi
      .spyOn(api, "ctlStatus")
      .mockResolvedValueOnce({ enabled: true, listening: true, socket: "/x", mode: "spawned", agent_teams })
      .mockResolvedValue({ enabled: false, listening: false, socket: null, mode: "spawned", agent_teams });
    await within(menuOn(view.container, a)).findByRole("menuitem", readScreen);

    const menu = within(menuOn(view.container, a));
    expect(menu.queryByRole("menuitem", readScreen)).toBeNull();
    await act(async () => {});

    expect(status).toHaveBeenCalledTimes(2);
    expect(menu.queryByRole("menuitem", readScreen)).toBeNull();
  });

  it("a_menu_opened_at_the_bottom_edge_keeps_its_last_row_on_screen", async () => {
    const { view, a } = await twoPanes();
    vi.spyOn(api, "ctlStatus").mockResolvedValue({ enabled: true, listening: true, socket: "/x", mode: "spawned", agent_teams });
    const surface = view.container.querySelector(`[data-pane="${a}"] .terminal-surface`)!;
    fireEvent.contextMenu(surface, { clientX: 20, clientY: window.innerHeight - 4 });
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;
    await within(menu).findByRole("menuitem", readScreen);
    const rows = within(menu).getAllByRole("menuitem").length;
    // Each row is a 32px control, and the menu carries 8px of padding.
    expect(parseFloat(menu.style.top) + rows * 32 + 8).toBeLessThanOrEqual(window.innerHeight);
  });

  it("the_menu_shows_why_the_host_refused_the_screen", async () => {
    const { view, a } = await twoPanes();
    const message = "This pane is reading a password.";
    vi.spyOn(api, "ctlStatus").mockResolvedValue({ enabled: true, listening: true, socket: "/x", mode: "spawned", agent_teams });
    vi.spyOn(api, "ctlAttachScreen").mockRejectedValue({ message });

    const row = await within(menuOn(view.container, a)).findByRole("menuitem", readScreen);
    await act(async () => {
      fireEvent.click(row);
    });

    expect(useWorkspace.getState().notices).toContain(message);
  });

  it("the_pane_menu_offers_split_zoom_move_and_close_each_with_its_chord", async () => {
    const { view, a } = await twoPanes();
    const keymap = keymapFor({});

    const menu = menuOn(view.container, a);

    for (const [label, id] of ROWS) {
      const row = within(menu).getByRole("menuitem", { name: label });
      // The chord in force, from the keymap, so a rebind moves what the menu draws.
      expect(row.querySelector('[data-testid="pane-menu-chord"]')?.textContent, label).toBe(
        keymap.keysFor(id),
      );
    }
  });

  it("the_menu_draws_the_chord_a_person_bound", async () => {
    useWorkspace.setState({ keybindings: { "pane.zoom": "mod+shift+z" } });
    const { view, a } = await twoPanes();

    const row = within(menuOn(view.container, a)).getByRole("menuitem", { name: "Zoom pane" });

    expect(row.querySelector('[data-testid="pane-menu-chord"]')?.textContent).toBe(
      keymapFor({ "pane.zoom": "mod+shift+z" }).keysFor("pane.zoom"),
    );
  });

  it.each(ROWS)("each_pane_menu_row_runs_what_its_chord_runs: %s", async (label, _id, key, mods) => {
    // The chord, pressed with the keyboard in `b`.
    let run = await twoPanes();
    pressKey(document.body, key, mods);
    const byChord = layout(run.a, run.b);
    await act(async () => {});
    cleanup();
    resetWorkspace();

    // The row, from `b`'s menu while the keyboard is in `a`: it acts on the pane it was
    // opened on, so the two have to arrive at the same layout.
    run = await twoPanes();
    await act(async () => useWorkspace.getState().setActivePane(run.a));
    fireEvent.click(within(menuOn(run.view.container, run.b)).getByRole("menuitem", { name: label }));
    const byRow = layout(run.a, run.b);

    expect(byRow).toEqual(byChord);
    // And something happened, so two runs that both did nothing cannot pass.
    expect(byChord).not.toEqual([{ shape: "(a | b)", focused: "b", zoomed: null, selected: true }]);
    expect(document.querySelector('[role="menu"]')).toBeNull();
  });

  it("the_pane_menu_moves_the_pane_it_was_opened_on_into_each_other_tab", async () => {
    // US5 AS4's "Move to tab N": one row per other tab, named as the strip names it, doing
    // what dropping the pane on that tab does (spec 051, US6). No row for its own tab.
    const { view, a, b } = await twoPanes();
    pressKey(document.body, "t", { meta: true });
    const logs = useWorkspace.getState().activeTabId!;
    act(() => useWorkspace.getState().renameTab(logs, "logs"));
    const c = focusedPane();
    await waitFor(() => expect(paneObservability(c)).toEqual({ kind: "observed" }));
    const home = useWorkspace.getState().tabs[0]!.id;
    await act(async () => useWorkspace.getState().setActiveTab(home));
    await act(async () => useWorkspace.getState().setActivePane(b));

    const menu = menuOn(view.container, a);
    const rows = within(menu)
      .getAllByRole("menuitem")
      .map((row) => row.textContent ?? "")
      .filter((text) => text.startsWith("Move pane to tab"));
    expect(rows).toEqual(["Move pane to tab: logs"]);
    fireEvent.click(within(menu).getByRole("menuitem", { name: "Move pane to tab: logs" }));

    expect(layout(a, b)).toEqual([
      { shape: "b", focused: "b", zoomed: null, selected: false },
      { shape: "(new | a)", focused: "a", zoomed: null, selected: true },
    ]);
  });
});

describe("the quick terminal's pane menu", () => {
  it("the_quick_terminals_pane_menu_offers_none_of_them", async () => {
    // It has no tab: a split, a zoom or a move would have nowhere to happen, and a row
    // that did nothing would be a silent disabled control. Its own rows are still there.
    const { QuickTerminal } = await import("../quick");
    const view = render(<QuickTerminal />);
    await waitFor(() => expect(spawned).toBe(1));
    const surface = view.container.querySelector(".terminal-surface")!;

    fireEvent.contextMenu(surface, { clientX: 20, clientY: 20 });
    const menu = document.querySelector<HTMLElement>('[role="menu"]')!;

    expect(within(menu).getByRole("menuitem", { name: "Paste" })).toBeTruthy();
    for (const [label] of ROWS) {
      expect(within(menu).queryByRole("menuitem", { name: label }), label).toBeNull();
    }
  });
});
