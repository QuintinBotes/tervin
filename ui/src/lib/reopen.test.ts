/**
 * What a close keeps for Reopen (#563), as plain values: the output, never a password prompt's,
 * and nothing that could start or reattach a process.
 */

import { describe, expect, it } from "vitest";
import { closedPane, closedTab, remembered, treeWithPane, REOPEN_WINDOW_MS } from "./reopen";
import { leaf, listPanes, splitPane } from "./panes";

const root = splitPane(leaf("a"), "a", "row", "b");
const state = {
  tabs: [{ id: "t1", title: "Shell", titlePinned: false, root, activePaneId: "a" }],
  activeTabId: "t1",
  panes: {
    a: { id: "a", title: "ssh", cwd: "/a", program: "ssh", args: ["prod"], remote: true, backendId: "x", threadId: null },
    b: { id: "b", title: "Shell", cwd: "/b", threadId: null, secureInput: true },
  },
};
const serialise = (id: string) => `screen of ${id}`;

describe("closedTab", () => {
  it("keeps_the_output_and_the_directory_and_drops_what_would_run", () => {
    const entry = closedTab(state, "t1", serialise, 1000)!;
    expect(entry.snapshot.panes).toEqual([
      { id: "a", title: "ssh", cwd: "/a" },
      { id: "b", title: "Shell", cwd: "/b" },
    ]);
    // `b` sat at a password prompt, so its screen is not kept.
    expect(entry.output).toEqual({ a: "screen of a" });
  });
});

describe("closedPane", () => {
  it("goes_back_where_it_was_while_the_tab_is_unchanged_and_beside_focus_once_it_is_not", () => {
    const entry = closedPane(state, "b", serialise, 1000)!;
    expect(entry.snapshot.tabs).toHaveLength(1);
    expect(entry.pane).toMatchObject({ tabId: "t1", paneId: "b" });

    const same = treeWithPane(entry.pane!, { root: leaf("a"), activePaneId: "a" }, "b2");
    expect(listPanes(same!)).toEqual(["a", "b2"]);

    const changed = treeWithPane(
      entry.pane!,
      { root: splitPane(leaf("a"), "a", "column", "c"), activePaneId: "c" },
      "b2",
    );
    expect(listPanes(changed!)).toEqual(["a", "c", "b2"]);
    expect(treeWithPane(entry.pane!, undefined, "b2")).toBeNull();
  });
});

describe("remembered", () => {
  it("drops_a_close_older_than_the_window", () => {
    const entry = closedTab(state, "t1", serialise, 0)!;
    expect(remembered([entry], null, REOPEN_WINDOW_MS - 1)).toHaveLength(1);
    expect(remembered([entry], null, REOPEN_WINDOW_MS)).toEqual([]);
  });
});
