/**
 * @vitest-environment jsdom
 *
 * The explorer's lazy tree, mounted: what a click on a directory actually does.
 *
 * The other explorer test mounts one flat listing, so everything the tree does with
 * more than one level — the per-directory read, the cache that makes reopening
 * instant, and the collapse that has to take a whole subtree with it — ran only in the
 * manual walk. That is the half of "expands and collapses" a green suite could not
 * see, and each of the three fails silently: children keyed under the wrong path draw
 * nothing, a collapse that only drops one level leaves grandchildren behind, and a
 * cache that is not consulted re-reads the directory on every disclosure.
 *
 * `fsListDir` answers per path here rather than returning one listing, because a tree
 * that asked for the wrong directory would pass against a mock that gives the same
 * answer to every question.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { FileExplorer } from "./FileExplorer";

const writeToPane = vi.hoisted(() => vi.fn());
vi.mock("./TerminalPane", () => ({ writeToPane }));

const entry = (path: string, is_dir = false): api.DirEntry => ({
  name: path.slice(path.lastIndexOf("/") + 1),
  path,
  is_dir,
  hidden: false,
  ignored: false,
  symlink: false,
});

/** Three levels, so a collapse has a grandchild to fail to remove. */
const TREE: Record<string, api.DirEntry[]> = {
  __root__: [entry("/repo/src", true), entry("/repo/README.md")],
  "/repo/src": [entry("/repo/src/agent", true), entry("/repo/src/main.rs")],
  "/repo/src/agent": [entry("/repo/src/agent/profile.rs")],
};

type ListDir = (path: string | null) => Promise<api.DirEntry[]>;
let listDir: ReturnType<typeof vi.fn<ListDir>>;

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  writeToPane.mockReset();
  listDir = vi.fn<ListDir>(async (path) => TREE[path ?? "__root__"] ?? []);
  vi.spyOn(api, "fsListDir").mockImplementation(listDir);
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE },
    tabs: [
      {
        id: "tab_1",
        title: "Shell",
        titlePinned: false,
        root: null,
        activePaneId: "pane_1",
        zoomedPaneId: null,
      },
    ],
    activeTabId: "tab_1",
  });
});

/** The row a name is drawn in, which is where depth and disclosure state live. */
function row(name: string): HTMLElement {
  const found = screen.getByText(name).closest('[role="treeitem"]');
  if (!found) throw new Error(`${name} is on screen but not inside a tree row`);
  return found as HTMLElement;
}

/** How many times a directory was read. `null` is the project root's own call. */
function readsOf(path: string | null): number {
  return listDir.mock.calls.filter(([asked]) => asked === path).length;
}

describe("the explorer's lazy tree", () => {
  it("expanding_a_directory_reads_that_directory_and_draws_its_children_indented", async () => {
    render(<FileExplorer />);
    await screen.findByText("src");

    // Closed to begin with, and nothing below it has been asked for: the whole
    // argument for a lazy tree is that opening a project does not walk it.
    expect(row("src").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("main.rs")).toBeNull();
    expect(readsOf("/repo/src")).toBe(0);

    fireEvent.click(screen.getByText("src"));

    // The directory that was clicked, not some other one — the failure a mock with a
    // single answer cannot show.
    await screen.findByText("main.rs");
    expect(readsOf("/repo/src")).toBe(1);
    expect(row("src").getAttribute("aria-expanded")).toBe("true");

    // One level in. The row's own inset is the panel inset less the 2px the selection
    // marker sits in; each level adds one step of `--sp-4`.
    //
    // The step was the panel inset until spec 38.3 took the rule out from under every
    // row: the indent became the only thing carrying the hierarchy, and it has to hold
    // up in a column dragged to its 220px floor, where six levels at 13px a step spend
    // 78px on nothing. Ten is the smallest step at which two adjacent depths still read
    // as different. `ui/src/design/review.test.ts` holds the same expression against
    // the panel header the rows line up under.
    expect(row("src").style.paddingLeft).toContain("0 * var(--sp-4)");
    expect(row("main.rs").style.paddingLeft).toContain("1 * var(--sp-4)");
  });

  it("collapsing_a_directory_takes_its_whole_subtree_off_screen", async () => {
    render(<FileExplorer />);
    await screen.findByText("src");

    fireEvent.click(screen.getByText("src"));
    await screen.findByText("agent");
    fireEvent.click(screen.getByText("agent"));
    const grandchild = await screen.findByText("profile.rs");
    expect(grandchild).toBeTruthy();
    expect(row("profile.rs").style.paddingLeft).toContain("2 * var(--sp-4)");

    // Closing the top directory. A collapse that only stopped drawing one level would
    // leave `profile.rs` on screen under a directory that is no longer open.
    fireEvent.click(screen.getByText("src"));
    expect(row("src").getAttribute("aria-expanded")).toBe("false");
    expect(screen.queryByText("agent")).toBeNull();
    expect(screen.queryByText("profile.rs")).toBeNull();
    // The sibling file is untouched — the collapse is of one subtree, not of the tree.
    expect(screen.getByText("README.md")).toBeTruthy();
  });

  it("reopening_a_directory_uses_the_children_it_already_read", async () => {
    render(<FileExplorer />);
    await screen.findByText("src");

    fireEvent.click(screen.getByText("src"));
    await screen.findByText("main.rs");
    fireEvent.click(screen.getByText("src"));
    expect(screen.queryByText("main.rs")).toBeNull();

    fireEvent.click(screen.getByText("src"));

    // Back immediately and from the cache: a disclosure triangle that costs a round
    // trip every time is the thing the cache exists to prevent, and re-reading also
    // means the tree can change under someone who only closed and reopened a folder.
    expect(screen.getByText("main.rs")).toBeTruthy();
    expect(readsOf("/repo/src")).toBe(1);
  });

  it("refresh_forgets_what_was_open_and_reads_the_root_again", async () => {
    render(<FileExplorer />);
    await screen.findByText("src");

    fireEvent.click(screen.getByText("src"));
    await screen.findByText("main.rs");

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));

    // Refresh is the one control that says the tree may have gone stale, so it drops
    // the cache rather than redrawing it; the children come back only by asking again.
    await screen.findByText("src");
    expect(screen.queryByText("main.rs")).toBeNull();
    expect(row("src").getAttribute("aria-expanded")).toBe("false");
    expect(readsOf(null)).toBe(2);
  });
});
