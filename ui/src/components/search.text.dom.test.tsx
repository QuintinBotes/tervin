/**
 * @vitest-environment jsdom
 *
 * Search everywhere over the text of the project's files (#983): rows as they come, a stop,
 * what a bound cost, and a row that opens its file at its line.
 *
 * The overlay, the store, the file panel and its editor are real. `api.textSearch` is not:
 * the reading is Rust's, and `crates/file-index/src/grep.rs` tests it on real files. Here a
 * test plays the host, so it can hold a search open and look at the box while it runs.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { EditorView } from "@codemirror/view";
import { installBrowserGaps, noTextMatches, resetWorkspace } from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { MarkdownView } from "./MarkdownView";
import { UniversalSearch } from "./UniversalSearch";

/** One search the box started, held open by the test. */
interface Run {
  query: string;
  options: { regex: boolean; caseSensitive: boolean; limit: number };
  found: (found: api.TextFound) => void;
  end: (report: Partial<api.TextReport>) => void;
  fail: (error: unknown) => void;
  stop: ReturnType<typeof vi.fn>;
}

let runs: Run[];
let nothing: api.TextReport;

beforeAll(async () => {
  installBrowserGaps();
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  nothing = await noTextMatches("", { regex: false, caseSensitive: false, limit: 1 }, () => {}).done;
});

beforeEach(() => {
  resetWorkspace();
  runs = [];
  vi.spyOn(api, "searchAll").mockResolvedValue({ hits: [], sources: [] });
  vi.spyOn(api, "textSearch").mockImplementation((query, options, found) => {
    let end!: Run["end"];
    let fail!: Run["fail"];
    const done = new Promise<api.TextReport>((resolve, reject) => {
      end = (report) => resolve({ ...nothing, ...report });
      fail = reject;
    });
    const stop = vi.fn();
    runs.push({ query, options, found, end, fail, stop });
    return { done, stop };
  });
});

afterEach(() => {
  cleanup();
  act(() => resetWorkspace());
  useWorkspace.getState().setMarkdownFile(null);
  vi.restoreAllMocks();
});

const hit = (path: string, line: number, text: string): api.TextHit => ({ path, line, text });

/** Type a query, and hand back the search it started. */
async function ask(query: string): Promise<Run> {
  const before = runs.length;
  fireEvent.change(screen.getByTestId("universal-search-input"), { target: { value: query } });
  await waitFor(() => expect(runs.length).toBe(before + 1));
  return runs[before]!;
}

const group = () => screen.getByTestId("universal-search-group-text");
const rows = () => [...group().querySelectorAll<HTMLElement>("[data-testid='universal-search-result']")];
const count = () => screen.getByTestId("universal-search-count-text").textContent;
const bound = () => screen.getByTestId("universal-search-partial-text").textContent;

describe("searching the text of the project's files", () => {
  it("rows_are_drawn_while_the_search_is_still_running", async () => {
    render(<UniversalSearch />);
    const run = await ask("quokka");
    expect(run.query).toBe("quokka");
    expect(run.options).toEqual({ regex: false, caseSensitive: false, limit: 20 });

    act(() => run.found({ root: "/work/p", files: 12, hits: [hit("src/a.rs", 3, "let quokka;")] }));
    expect(rows().map((r) => r.textContent)).toEqual(["let quokka;src/a.rs:3"]);
    expect(count()).toBe("1 match so far");
    expect(bound()).toBe("12 files read so far.");
    expect(screen.getByText("Searching…")).toBeTruthy();

    act(() => run.found({ root: "/work/p", files: 40, hits: [hit("src/b.rs", 9, "quokka()")] }));
    await act(async () => run.end({ files: 41, matches: 2 }));
    expect(count()).toBe("2 matches");
    expect(rows()).toHaveLength(2);
    expect(bound()).toBe("41 files read. Files git ignores and hidden files, such as .env, are not searched.");
    await waitFor(() => expect(screen.queryByText("Searching…")).toBeNull());
    expect(screen.queryByTestId("universal-search-stop")).toBeNull();
  });

  it("stop_ends_the_search_keeps_its_rows_and_says_it_was_stopped", async () => {
    render(<UniversalSearch />);
    const run = await ask("quokka");
    act(() => run.found({ root: "/work/p", files: 5, hits: [hit("a.rs", 1, "quokka")] }));
    fireEvent.click(screen.getByTestId("universal-search-stop"));
    expect(run.stop).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(screen.getByTestId("universal-search-input"));

    await act(async () => run.end({ files: 6, matches: 1, stopped: "asked" }));
    expect(rows()).toHaveLength(1);
    expect(bound()).toMatch(/^You stopped this search, so the rest was not read\. 6 files read\./);
  });

  it("typing_on_and_closing_the_box_both_stop_the_search_that_was_running", async () => {
    const view = render(<UniversalSearch />);
    const first = await ask("quok");
    const second = await ask("quokka");
    expect(first.stop).toHaveBeenCalled();
    // What the first still had on its way is not drawn under the second.
    act(() => first.found({ root: "/work/p", files: 1, hits: [hit("old.rs", 1, "quok")] }));
    expect(rows()).toHaveLength(0);
    view.unmount();
    expect(second.stop).toHaveBeenCalled();
  });

  it("every_bound_that_was_reached_is_said", async () => {
    render(<UniversalSearch />);
    const run = await ask("quokka");
    await act(async () =>
      run.end({ files: 9, matches: 20, stopped: "matches", too_large: 1, not_text: 2, unreadable: 1, too_deep: 1, long_lines: 3, cut_files: 1 }),
    );
    expect(bound()).toBe(
      "It stopped at 20 matches. Choose only Text in files for up to 500. 9 files read. Left out: 1 file over 4 MB, " +
        "2 files that are not UTF-8 text, 1 file or folder that could not be read, what is inside 1 folder 24 levels down, " +
        "3 lines over 64 KB. 1 file has more matching lines than are shown. " +
        "Files git ignores and hidden files, such as .env, are not searched.",
    );

    fireEvent.click(screen.getByTestId("universal-search-kind-text"));
    await waitFor(() => expect(runs).toHaveLength(2));
    expect(runs[1]!.options.limit).toBe(500);
    await act(async () => runs[1]!.end({ stopped: "time" }));
    expect(bound()).toContain("It ran out of time after 20 seconds");
  });

  it("a_search_that_found_nothing_speaks_only_for_what_it_read", async () => {
    render(<UniversalSearch />);
    const run = await ask("quokka");
    await act(async () => run.end({ files: 9, too_large: 1 }));
    expect(group().textContent).toContain("No line of the files that were read matches “quokka”.");
  });

  it("enter_does_nothing_until_the_rows_are_the_answer_to_the_query", async () => {
    render(<UniversalSearch />);
    const input = screen.getByTestId("universal-search-input");
    const run = await ask("alpha");
    act(() => run.found({ root: "/work/p", files: 1, hits: [hit("alpha.rs", 1, "alpha")] }));
    fireEvent.change(input, { target: { value: "beta" } });
    expect(rows()).toHaveLength(1);
    // Nor is there anything of this query's to stop.
    expect(screen.queryByTestId("universal-search-stop")).toBeNull();
    fireEvent.keyDown(input, { key: "Enter" });
    expect(useWorkspace.getState().markdownFile).toBeNull();

    await waitFor(() => expect(runs).toHaveLength(2));
    await act(async () => runs[1]!.found({ root: "/work/p", files: 1, hits: [hit("beta.rs", 1, "beta")] }));
    fireEvent.keyDown(input, { key: "Enter" });
    expect(useWorkspace.getState().markdownFile).toBe("/work/p/beta.rs");
  });

  it("another_project_is_searched_again", async () => {
    render(<UniversalSearch />);
    await ask("quokka");
    act(() => useWorkspace.setState((s) => ({ environment: { ...s.environment, project_root: "/work/other" } as never })));
    await waitFor(() => expect(runs).toHaveLength(2));
    expect(runs[0]!.stop).toHaveBeenCalled();
  });

  it("only_blocks_with_match_case_says_why_there_is_no_group", async () => {
    render(<UniversalSearch />);
    await ask("quokka");
    fireEvent.click(screen.getByTestId("universal-search-kind-blocks"));
    fireEvent.click(screen.getByTestId("universal-search-mode-caseSensitive"));
    await waitFor(() => expect(screen.queryByTestId("universal-search-group-text")).toBeNull());
    expect(screen.getByTestId("universal-search-modes").textContent).toContain("Blocks");
  });

  it("the_modes_reach_the_search_and_the_stores_that_have_neither_are_not_asked", async () => {
    render(<UniversalSearch />);
    await ask("a(");
    vi.mocked(api.searchAll).mockClear();
    fireEvent.click(screen.getByTestId("universal-search-mode-regex"));
    await waitFor(() => expect(runs).toHaveLength(2));
    expect(runs[1]!.options.regex).toBe(true);
    await act(async () => runs[1]!.fail({ code: "bad_pattern", message: "Not a regular expression: unclosed group." }));
    expect(screen.getByTestId("universal-search-unavailable-text").textContent).toContain("unclosed group");
    expect(count()).toBe("not searched");
    expect(screen.getByTestId("universal-search-modes").textContent).toContain("are not searched while");
    expect(api.searchAll).not.toHaveBeenCalled();
  });

  it("a_filter_a_file_cannot_answer_stands_it_down_and_this_project_does_not", async () => {
    render(<UniversalSearch />);
    await ask("quokka");
    fireEvent.click(screen.getByTestId("universal-search-filter-failed"));
    await waitFor(() => expect(count()).toBe("not searched"));
    expect(screen.getByTestId("universal-search-unavailable-text").textContent).toContain("status is set");
    expect(runs).toHaveLength(1);
  });

  it("the_selected_row_stays_selected_while_rows_arrive_above_it", async () => {
    vi.mocked(api.searchAll).mockResolvedValue({
      hits: [{ kind: "commit", commit: { sha: "a".repeat(40), short_sha: "aaaaaaa", subject: "Name the quokka" } as never }],
      sources: [{ source: "commits", matches: 1, unavailable: null, partial: null }],
    });
    render(<UniversalSearch />);
    const run = await ask("quokka");
    // Nobody has moved to it: it is the first row, and the one Enter takes.
    await screen.findByText("Name the quokka");
    const selected = () => document.querySelector("[data-testid='universal-search-result'][aria-selected='true']")?.textContent;
    expect(selected()).toContain("Name the quokka");
    act(() => run.found({ root: "/work/p", files: 2, hits: [hit("b.rs", 1, "quokka"), hit("c.rs", 1, "quokka")] }));
    expect(rows()).toHaveLength(2);
    expect(selected()).toContain("Name the quokka");
  });
});

describe("opening a line of a file", () => {
  const text = Array.from({ length: 200 }, (_, i) => `row ${i + 1}`).join("\n");
  const file = (not_writable: string | null) =>
    vi.spyOn(api, "fsReadText").mockImplementation(async (path) => ({ path, bytes: text.length, text, not_writable }));
  const line = () => {
    const view = EditorView.findFromDOM(screen.getByTestId("file-editor"))!;
    return view.state.doc.lineAt(view.state.selection.main.head).number;
  };

  it("a_result_opens_its_file_with_the_cursor_on_its_line", async () => {
    file(null);
    render(
      <>
        <UniversalSearch />
        <MarkdownView />
      </>,
    );
    const run = await ask("row");
    act(() => run.found({ root: "/work/p", files: 1, hits: [hit("src/a.rs", 120, "row 120")] }));
    fireEvent.click(rows()[0]!);
    expect(useWorkspace.getState().markdownFile).toBe("/work/p/src/a.rs");
    await waitFor(() => expect(screen.getByTestId("file-editor").getAttribute("data-path")).toBe("/work/p/src/a.rs"));
    expect(line()).toBe(120);

    // The same file at another line, and a line it no longer has.
    act(() => useWorkspace.getState().setMarkdownFile("/work/p/src/a.rs", 7));
    expect(line()).toBe(7);
    act(() => useWorkspace.getState().setMarkdownFile("/work/p/src/a.rs", 9999));
    expect(line()).toBe(200);
  });

  it("a_document_opens_as_its_source_and_a_read_only_one_marks_the_line", async () => {
    file(null);
    const view = render(<MarkdownView />);
    act(() => useWorkspace.getState().setMarkdownFile("/work/p/notes.md", 30));
    await waitFor(() => expect(screen.getByTestId("file-editor")).toBeTruthy());
    expect(line()).toBe(30);
    view.unmount();

    file("read only");
    render(<MarkdownView />);
    act(() => useWorkspace.getState().setMarkdownFile("/work/p/other.md", 30));
    await waitFor(() => expect(screen.getByTestId("file-view")).toBeTruthy());
    expect(document.querySelector("[aria-current='location']")?.textContent).toBe("30row 30");

    // A carriage return alone ends a line here, as it does in the editor and in the search.
    vi.mocked(api.fsReadText).mockImplementation(async (path) => ({ path, bytes: 20, text: "a\rb\nquokka\n", not_writable: "read only" }));
    act(() => useWorkspace.getState().setMarkdownFile("/work/p/old.txt", 3));
    await waitFor(() => expect(document.querySelector("[aria-current='location']")?.textContent).toBe("3quokka"));
  });
});
