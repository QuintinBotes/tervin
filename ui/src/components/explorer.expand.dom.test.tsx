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
  it("never_lists_this_machines_folder_for_a_pane_on_another_host", async () => {
    const pane = { id: "pane_1", title: "build-box", cwd: "/srv/app", threadId: null, exited: false, exitCode: null, bell: false };
    useWorkspace.setState({ panes: { pane_1: { ...pane, remote: true } } });
    render(<FileExplorer />);
    await screen.findByText("src");
    expect(readsOf("/srv/app")).toBe(0);
    useWorkspace.setState({ panes: {} });
  });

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
    expect(row("src").style.paddingLeft).toBe("14px");
    expect(row("main.rs").style.paddingLeft).toBe("24px");
  });

  it("collapsing_a_directory_takes_its_whole_subtree_off_screen", async () => {
    render(<FileExplorer />);
    await screen.findByText("src");

    fireEvent.click(screen.getByText("src"));
    await screen.findByText("agent");
    fireEvent.click(screen.getByText("agent"));
    const grandchild = await screen.findByText("profile.rs");
    expect(grandchild).toBeTruthy();
    expect(row("profile.rs").style.paddingLeft).toBe("34px");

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

  it("refresh_re_reads_every_open_directory_and_keeps_them_open", async () => {
    // This asserted the opposite and the opposite was the bug, reported from the running
    // app as "refresh does not work". Refresh used to clear the children, collapse
    // everything and list the root: so an agent writes `src/new.ts`, you press Refresh to
    // see it, and the button closes `src` and shows you the root. The file you pressed it
    // for is now behind a folder you have to open again, and from the outside the control
    // did nothing except lose your place.
    //
    // The old note said it "drops the cache rather than redrawing it". There is no cache
    // to drop: `load` always calls `fs_list_dir`. What refresh decides is only *which*
    // directories get asked about, and the answer is every one that is open.
    render(<FileExplorer />);
    await screen.findByText("src");

    fireEvent.click(screen.getByText("src"));
    await screen.findByText("main.rs");

    fireEvent.click(screen.getByRole("button", { name: "Refresh" }));

    await screen.findByText("src");
    expect(screen.getByText("main.rs"), "refresh collapsed the tree").toBeTruthy();
    expect(row("src").getAttribute("aria-expanded")).toBe("true");
    // Both were asked again, which is the half that makes this a refresh rather than a
    // control that leaves the tree alone: the root, and the open directory inside it.
    expect(readsOf(null)).toBe(2);
    expect(readsOf("/repo/src")).toBe(2);
  });
});

describe("keeping up with files written while you were not looking", () => {
  it("shows_a_file_an_agent_added_inside_an_open_folder_after_a_refresh", async () => {
    // The report, end to end: an agent writes into a folder you have open, you press
    // Refresh, and the file is there. Before this the button collapsed the tree and
    // listed the root, so the one file you pressed it for was behind a folder you then
    // had to open again.
    render(<FileExplorer />);
    await screen.findByText("src");
    fireEvent.click(screen.getByText("src"));
    await screen.findByText("main.rs");

    // The agent writes, which the panel has no way of knowing about.
    TREE["/repo/src"] = [...TREE["/repo/src"]!, entry("/repo/src/written.rs")];
    try {
      fireEvent.click(screen.getByRole("button", { name: "Refresh" }));
      expect(await screen.findByText("written.rs")).toBeTruthy();
      // And the folder it is in is still open, which is the half that was broken.
      expect(row("src").getAttribute("aria-expanded")).toBe("true");
    } finally {
      TREE["/repo/src"] = TREE["/repo/src"]!.filter((e) => e.name !== "written.rs");
    }
  });

  it("re_reads_the_tree_when_the_window_comes_back", async () => {
    // The other half of the same report: the panel did not update at all while an agent
    // was writing. There is still no directory watcher, deliberately, because a tree that
    // moves while you read it is worse than one a moment stale. Focus costs neither:
    // nobody is reading it at the moment the window regains it.
    render(<FileExplorer />);
    await screen.findByText("src");
    const before = listDir.mock.calls.length;

    window.dispatchEvent(new Event("focus"));

    await screen.findByText("src");
    expect(listDir.mock.calls.length).toBeGreaterThan(before);
  });
});

describe("finding a file on disk", () => {
  it("reveals_a_path_in_finder_without_opening_it", async () => {
    // The request, and the distinction that makes it worth a second control: this asks
    // the host to *show* the file, and must not hand it to whatever application owns the
    // extension. Both are asserted, because a reveal that also opened would look right.
    const reveal = vi
      .spyOn(api, "revealPath")
      .mockResolvedValue({ kind: "opened", path: "/repo/README.md" });
    const open = vi.spyOn(api, "openPath");
    render(<FileExplorer />);
    await screen.findByText("README.md");

    const row = screen.getByText("README.md").closest('[role="treeitem"]')!;
    fireEvent.contextMenu(row);
    fireEvent.click(screen.getByTestId("explorer-menu-reveal"));

    expect(reveal).toHaveBeenCalledWith("/repo/README.md", false);
    expect(open, "revealing also handed the file to another application").not.toHaveBeenCalled();
  });

  it("does_not_open_the_file_as_well_when_the_reveal_control_is_pressed", async () => {
    // The row's own click opens a file in the panel. Reveal now lives on a menu the
    // right button opens, and the claim is the same one the inline control needed: the
    // two acts must not collapse into one press. It holds for a different reason,
    // `contextmenu` raising no `click` at all, and the reason is worth re-asserting
    // rather than assuming, because the menu's own button sits inside the panel and a
    // press on it is a real click somewhere.
    vi.spyOn(api, "revealPath").mockResolvedValue({ kind: "opened", path: "/repo/README.md" });
    useWorkspace.setState({ markdownFile: null });
    render(<FileExplorer />);
    await screen.findByText("README.md");

    const row = screen.getByText("README.md").closest('[role="treeitem"]')!;
    fireEvent.contextMenu(row);
    fireEvent.click(screen.getByTestId("explorer-menu-reveal"));

    expect(useWorkspace.getState().markdownFile).toBeNull();
  });

  it("asks_again_rather_than_revealing_a_path_outside_the_project_on_the_first_press", async () => {
    // The host owns that decision and carries its own sentence back, for the reason the
    // rest of this panel gives: the project root is known there and not here. A second
    // press is the answer, and it is confirmed for that exact path.
    const reveal = vi
      .spyOn(api, "revealPath")
      .mockResolvedValueOnce({
        kind: "needs_confirmation",
        path: "/etc/hosts",
        reason: "/etc/hosts is outside the open project.",
      })
      .mockResolvedValueOnce({ kind: "opened", path: "/etc/hosts" });
    render(<FileExplorer />);
    await screen.findByText("README.md");

    const row = screen.getByText("README.md").closest('[role="treeitem"]')!;
    // Summoned twice, because the menu closes on the press. That is the point of the
    // second press being a second summoning: `pendingReveal` is keyed to the path, so
    // the answer survives the menu that asked for it going away.
    fireEvent.contextMenu(row);
    fireEvent.click(screen.getByTestId("explorer-menu-reveal"));
    await vi.waitFor(() =>
      expect(useWorkspace.getState().notices.join(" ")).toContain("outside the open project"),
    );
    expect(reveal).toHaveBeenLastCalledWith("/repo/README.md", false);

    fireEvent.contextMenu(row);
    fireEvent.click(screen.getByTestId("explorer-menu-reveal"));
    await vi.waitFor(() => expect(reveal).toHaveBeenLastCalledWith("/repo/README.md", true));
  });
});
