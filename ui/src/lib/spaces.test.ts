/** The rules `settle` keeps in every write, and what a saved place is worth when read back (#930). */

import { beforeEach, describe, expect, it } from "vitest";
import { leaf } from "./panes";
import { parseSnapshot, SESSION_VERSION } from "./session";
import { placedAgain, settle, type Aside, type Placed } from "./spaces";
import { useWorkspace, type Tab } from "./store";

const tab = (id: string, over: Partial<Tab> = {}): Tab => ({
  id,
  title: id,
  titlePinned: false,
  root: leaf(`p-${id}`),
  activePaneId: `p-${id}`,
  zoomedPaneId: null,
  ...over,
});
const float = (over: string): Aside => ({ kind: "float", over, box: { x: 0, y: 0, w: 0.5, h: 0.5 } });
const dock: Aside = { kind: "dock", side: "left", size: 0.3 };
const SPACES = [
  { id: "x", name: "X" },
  { id: "y", name: "Y" },
];
const state = (tabs: Tab[], activeTabId: string, over: Partial<Placed> = {}): Placed => ({
  tabs,
  activeTabId,
  spaces: [],
  fronts: {},
  ...over,
});
const ids = (s: Placed) => s.tabs.map((one) => one.id);

describe("settle", () => {
  it("gives_back_the_very_same_state_where_there_is_no_space_and_nothing_docked_or_floating", () => {
    const before = state([tab("a")], "a");
    const next = state([tab("a"), tab("b")], "b");
    expect(settle(before, next)).toBe(next);
  });

  it("keeps_each_spaces_tabs_together_pins_first_and_puts_a_new_tab_in_the_space_on_screen", () => {
    const before = state([tab("a", { space: "x" }), tab("b", { space: "y" })], "a", { spaces: SPACES });
    const next = { ...before, tabs: [...before.tabs, tab("n"), tab("p", { space: "x", pinned: true })], activeTabId: "n" };
    const now = settle(before, next);
    expect(ids(now)).toEqual(["p", "a", "n", "b"]);
    expect(now.tabs[2]!.space).toBe("x");
  });

  it("a_floating_pane_goes_with_its_tab_and_becomes_a_tab_when_that_closes", () => {
    const before = state([tab("a", { space: "x" }), tab("f", { space: "x", aside: float("a") }), tab("b", { space: "y" })], "a", {
      spaces: SPACES,
    });
    const moved = settle(before, { ...before, tabs: before.tabs.map((one) => (one.id === "a" ? { ...one, space: "y" } : one)) });
    expect(moved.tabs.find((one) => one.id === "f")!.space).toBe("y");
    const closed = settle(before, { ...before, tabs: before.tabs.slice(1), activeTabId: "f" });
    expect(closed.tabs[0]!.aside).toBeUndefined();
  });

  it("a_dock_with_no_tab_left_beside_it_becomes_one", () => {
    const alone = tab("d");
    const before = state([tab("a"), { ...alone, aside: dock }], "a");
    const now = settle(before, { ...before, tabs: before.tabs.slice(1), activeTabId: "d" });
    expect(now.tabs).toEqual([alone]);
  });

  it("a_second_dock_at_a_side_opens_as_a_tab_so_neither_is_drawn_over_the_other", () => {
    const before = state([tab("a"), tab("d", { aside: dock })], "a");
    const now = settle(before, { ...before, tabs: [...before.tabs, tab("b"), tab("e", { aside: dock })] });
    expect(now.tabs.filter((one) => one.aside).map((one) => one.id)).toEqual(["d"]);
    expect(now.tabs).toHaveLength(4);
  });

  it("a_window_tmux_opens_stands_in_the_space_of_the_tab_of_its_session_the_person_is_in", () => {
    const tmuxCc = { connectionId: "c", window: "@1" };
    const before = state([tab("a", { space: "x", tmuxCc }), tab("b", { space: "y", tmuxCc })], "b", { spaces: SPACES });
    const now = settle(before, { ...before, tabs: [...before.tabs, tab("n", { tmuxCc })] });
    expect(now.tabs.find((one) => one.id === "n")!.space).toBe("y");
  });

  it("closing_the_tab_in_front_stays_in_its_space", () => {
    const before = state([tab("a", { space: "x" }), tab("b", { space: "y" }), tab("c", { space: "y" })], "c", {
      spaces: SPACES,
      fronts: { y: "c" },
    });
    // What `closeTab` writes: the first tab there is.
    const now = settle(before, { ...before, tabs: before.tabs.slice(0, 2), activeTabId: "a" });
    expect(now.activeTabId).toBe("b");
  });
});

describe("a place read from disk", () => {
  beforeEach(() => useWorkspace.setState({ tabs: [], panes: {}, activeTabId: null, spaces: [], fronts: {} }));
  const file = (tabs: object[], more: object = {}) =>
    parseSnapshot(
      JSON.stringify({
        version: SESSION_VERSION,
        savedAt: "2026-12-27T00:00:00Z",
        tabs: tabs.map((one, i) => ({ title: `t${i}`, tree: JSON.stringify(leaf(`p${i}`)), activePaneId: `p${i}`, ...one })),
        panes: tabs.map((_, i) => ({ id: `p${i}`, title: "Shell", cwd: "/" })),
        activeTabIndex: 0,
        ...more,
      }),
    );

  it("a_place_that_is_not_one_is_dropped_and_its_tab_kept", () => {
    const read = file(
      [
        { space: 7, front: "yes" },
        { aside: { kind: "float", over: "gone", box: { x: "0", y: 0, w: 1, h: 1 } } },
        { aside: { kind: "dock", side: "top", size: 0.3 } },
        { aside: { kind: "dock", side: "left", size: 0.99 }, space: "nowhere" },
      ],
      { spaces: [{ id: "x" }, null, { id: "x", name: "X" }, { id: "x", name: "Twice" }] },
    )!;
    expect(read.tabs).toHaveLength(4);
    expect(read.tabs.map((one) => one.aside)).toEqual([undefined, undefined, undefined, { ...dock, size: 0.7 }]);
    expect(read.spaces).toEqual([{ id: "x", name: "X" }]);
    const tabs = ["a", "b", "c", "d"].map((id) => tab(id));
    expect(placedAgain(read.tabs, tabs, read.spaces).tabs.map((one) => one.space)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
  });

  it("a_file_from_before_has_no_place_and_no_space", () => {
    const read = file([{}, {}])!;
    expect(read).not.toHaveProperty("spaces");
    for (const one of read.tabs) for (const key of ["space", "aside", "id", "spaceFront"]) expect(one).not.toHaveProperty(key);
  });
});
