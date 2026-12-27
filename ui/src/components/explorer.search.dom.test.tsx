/**
 * @vitest-environment jsdom
 *
 * The explorer's search field: what it asks, and what it says about what it asked.
 *
 * The claim worth testing here is not "typing filters the list". It is that **the panel
 * never reports an absence it did not establish**. A file tree is lazy, so the obvious
 * implementation, filtering the rows that happen to be loaded, answers "nothing here" for
 * a file that is plainly in the repository, and answers it confidently. That is the
 * honesty rule failing at the exact keystroke somebody asked for help, and it is what
 * these tests exist to prevent regressing into.
 *
 * So: the query goes to the file index and not to the tree, the count of what was
 * searched is drawn beside every empty answer, a capped walk says so whether or not
 * anything matched, and a file the host refused to read is named rather than dropped.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

const LISTING: api.DirEntry[] = [entry("/repo/src", true), entry("/repo/README.md")];

const status = (over: Partial<api.IndexStatus> = {}): api.IndexStatus => ({
  root: "/repo",
  files: 24318,
  directories: 1200,
  truncated: false,
  duration_ms: 412,
  ...over,
});

const hit = (path: string, positions: number[] = []): api.Completion => ({
  path,
  is_dir: false,
  score: 1,
  positions,
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  writeToPane.mockReset();
  vi.spyOn(api, "fsListDir").mockResolvedValue(LISTING);
  vi.spyOn(api, "pathIndexStatus").mockResolvedValue(status());
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE },
    openFiles: [],
    markdownFile: null,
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
    environment: { project_root: "/repo", home: "/home/dev" } as never,
  });
});

function type(text: string): void {
  fireEvent.change(screen.getByTestId("explorer-search-terminal"), { target: { value: text } });
}

describe("the file explorer's search", () => {
  it("asks_the_index_rather_than_filtering_the_rows_that_happen_to_be_loaded", async () => {
    // The whole design in one assertion. `main.rs` is inside `src`, which is collapsed,
    // so the tree has never read it and a filter over the loaded rows could not find it.
    // The index has, and the index is what gets asked.
    const complete = vi.spyOn(api, "pathComplete").mockResolvedValue([hit("src/main.rs")]);
    render(<FileExplorer />);
    await screen.findByText("README.md");
    expect(screen.queryByText("main.rs")).toBeNull();

    type("main");

    await waitFor(() => expect(complete).toHaveBeenCalled());
    expect(complete).toHaveBeenCalledWith("main", "any", null, expect.any(Number));
    await screen.findByText("src/main.rs");
  });

  it("acts_on_a_result_by_its_whole_path_and_marks_the_letters_that_matched", async () => {
    // What the index answers is relative to its own root, which is above this pane's folder.
    useWorkspace.setState({ environment: { project_root: "/repo/ui", home: "/home/dev" } as never });
    const complete = vi.spyOn(api, "pathComplete").mockResolvedValue([hit("ui/main.rs", [3, 4])]);
    const trash = vi.spyOn(api, "fsTrash").mockResolvedValue(undefined);
    render(<FileExplorer />);
    type("ma");
    await waitFor(() => expect(complete).toHaveBeenCalledWith("ma", "any", "ui", expect.any(Number)));
    const row = await waitFor(() => {
      const found = screen.getAllByRole("option").find((r) => r.textContent?.includes("main.rs"));
      expect(found).toBeTruthy();
      return found!;
    });
    fireEvent.contextMenu(row);
    fireEvent.click(screen.getByTestId("explorer-menu-trash"));
    fireEvent.click(screen.getByTestId("explorer-change-go"));
    await waitFor(() => expect(trash).toHaveBeenCalledWith("/repo/ui/main.rs"));
  });

  it("an_empty_answer_says_how_many_files_it_looked_through", async () => {
    // "No matches" is a claim this panel is not entitled to make: the walk caps entries,
    // depth and wall-clock time, so a file it never reached is routine. The count is the
    // difference between an absence that was established and one that was assumed.
    vi.spyOn(api, "pathComplete").mockResolvedValue([]);
    render(<FileExplorer />);
    await screen.findByText("README.md");

    type("nothingmatchesthis");

    await screen.findByText("No path matches, in 24,318 files indexed.");
  });

  it("a_capped_walk_is_named_even_when_the_list_looks_full", async () => {
    // The trap this guards: forty results look like a complete answer, and a truncated
    // index cannot give one. Drawn on a match, not only on an empty answer.
    vi.spyOn(api, "pathIndexStatus").mockResolvedValue(status({ truncated: true }));
    vi.spyOn(api, "pathComplete").mockResolvedValue([hit("/repo/src/main.rs")]);
    render(<FileExplorer />);
    await screen.findByText("README.md");

    type("main");

    await screen.findByTestId("explorer-search-truncated");
    expect(screen.getByTestId("explorer-search-truncated").textContent).toContain(
      "did not reach every file",
    );
  });

  it("the_tree_comes_back_with_its_expansion_when_the_query_is_cleared", async () => {
    // Search replaces the tree rather than rebuilding it, so clearing the box must not
    // cost somebody the folders they had opened. `expanded` is never touched by search.
    vi.spyOn(api, "pathComplete").mockResolvedValue([hit("/repo/src/main.rs")]);
    render(<FileExplorer />);
    await screen.findByText("README.md");

    type("main");
    await screen.findByText("src/main.rs");
    expect(screen.queryByText("README.md")).toBeNull();

    fireEvent.click(screen.getByTestId("explorer-search-clear-terminal"));

    await screen.findByText("README.md");
    expect(screen.queryByTestId("explorer-search-results")).toBeNull();
  });

  it("escape_clears_the_field_and_does_not_reach_the_pane", async () => {
    // This is an inline control and not an overlay, so `overlayOpen()` does not cover it.
    // Without the stop the key carries on to the focused pane, where Escape is a real
    // keystroke `vim` and every readline binding depend on: clearing a search box and
    // leaving insert mode must not be one press.
    vi.spyOn(api, "pathComplete").mockResolvedValue([hit("/repo/src/main.rs")]);
    render(<FileExplorer />);
    await screen.findByText("README.md");

    type("main");
    await screen.findByText("src/main.rs");

    const field = screen.getByTestId("explorer-search-terminal") as HTMLInputElement;
    const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
    field.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    await waitFor(() => expect(field.value).toBe(""));
  });

  it("searches_the_text_of_the_open_files_and_says_how_many_it_read", async () => {
    // The second section. Bounded to the files already open on purpose: searching the
    // project's *text* needs a content index or a ripgrep subprocess, and is not
    // something to grow into a file tree by accident.
    vi.spyOn(api, "pathComplete").mockResolvedValue([]);
    vi.spyOn(api, "fsReadText").mockResolvedValue({
      path: "/repo/README.md",
      bytes: 40,
      text: "one\ntwo needle here\nthree",
      readonly: null,
    } as never);
    useWorkspace.setState({ openFiles: ["/repo/README.md"] });
    render(<FileExplorer />);
    await screen.findByText("README.md");

    type("needle");

    await screen.findByTestId("explorer-search-file");
    // The line number an editor would call it: 1-based.
    expect(screen.getByTestId("explorer-search-line").textContent).toContain("2");
    expect(screen.getByTestId("explorer-search-line").textContent).toContain("two needle here");
  });

  it("names_an_open_file_it_could_not_read_rather_than_dropping_it", async () => {
    // A content search that silently skipped the one file the answer was in would be
    // claiming a scope it did not have. The host returns the reason as a sentence and it
    // is shown as given.
    vi.spyOn(api, "pathComplete").mockResolvedValue([]);
    vi.spyOn(api, "fsReadText").mockRejectedValue("big.log is 2.1 GB, over the 8 MB cap.");
    useWorkspace.setState({ openFiles: ["/repo/big.log"] });
    render(<FileExplorer />);
    await screen.findByText("README.md");

    type("needle");

    await screen.findByTestId("explorer-search-refused");
    expect(screen.getByTestId("explorer-search-refused").textContent).toContain("big.log");
    expect(screen.getByTestId("explorer-search-refused").textContent).toContain("over the 8 MB cap");
  });

  it("says_there_is_nothing_to_search_when_no_file_is_open", async () => {
    // Distinct from "no text matched". An empty open set and a searched-and-empty one
    // are different answers, and only one of them is about the query.
    vi.spyOn(api, "pathComplete").mockResolvedValue([]);
    render(<FileExplorer />);
    await screen.findByText("README.md");

    type("needle");

    await screen.findByText("No files are open, so there is no text to search. Opening a file adds it here.");
  });
});
