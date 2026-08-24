/**
 * @vitest-environment jsdom
 *
 * The two diff renderings, and the fact that choosing one is remembered.
 *
 * `ReviewPanel` unmounts every time the user leaves the Review surface, so the choice
 * between unified and side-by-side used to survive exactly as long as the visit that
 * made it. These assert the whole round trip: the choice reaches the settings database,
 * a store that has never seen it comes back with it, and a stored value that is not one
 * of the two things Tervin writes is treated as no preference at all rather than being
 * coerced into one.
 *
 * The hunk below is not invented. It is `git diff` on this repository's own
 * `ui/src/components/TerminalPane.tsx`, transcribed with git's own line numbers intact,
 * because a hand-made hunk is exactly where an off-by-one in the side-by-side pairing
 * would hide. The parse that produces it lives in `git-service` and is tested there
 * against real temporary repositories; what is stubbed here is `git_diff`, the IPC call,
 * which has no backend in this lane.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, type RenderResult } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { ReviewPanel } from "./ReviewPanel";

/**
 * One real hunk, from `git diff -- ui/src/components/TerminalPane.tsx`:
 *
 *   @@ -3339,7 +3339,9 @@ function ContextMenu({
 *
 * Three context lines, one removal, three additions, three context lines. The counts
 * are uneven on purpose — that is what makes the positional pairing assertable, and a
 * one-for-one hunk would pass whether or not the pairing worked.
 */
function hunk(): api.Hunk {
  const line = (
    kind: api.DiffLineKind,
    content: string,
    old_lineno: number | null,
    new_lineno: number | null,
  ): api.DiffLine => ({ kind, content, old_lineno, new_lineno });

  return {
    old_start: 3339,
    old_lines: 7,
    new_start: 3339,
    new_lines: 9,
    section: "function ContextMenu({",
    lines: [
      line("context", "    items.push({", 3339, 3339),
      line("context", '      label: "Send selection to agent",', 3340, 3340),
      line("context", "      run: () => {", 3341, 3341),
      line("removed", '        s.setInspectorTab("thread");', 3342, null),
      line(
        "added",
        "        // The composer is on the Agents surface, so staging without switching would",
        null,
        3342,
      ),
      line("added", "        // attach the selection somewhere the user cannot see it.", null, 3343),
      line("added", '        s.setSurface("agents");', null, 3344),
      line(
        "context",
        '        s.stageAttachment({ kind: "selection", text: state.selection });',
        3343,
        3345,
      ),
      line("context", "      },", 3344, 3346),
      line("context", "    });", 3345, 3347),
    ],
  };
}

function fileDiff(): api.FileDiff {
  return {
    path: "ui/src/components/TerminalPane.tsx",
    old_path: null,
    kind: "modified",
    binary: false,
    hunks: [hunk()],
    added_lines: 3,
    removed_lines: 1,
    raw_header: [
      "diff --git a/ui/src/components/TerminalPane.tsx b/ui/src/components/TerminalPane.tsx",
      "index ea6e814..cb2761b 100644",
    ],
  };
}

/** Settings written, by key, most recent last. */
let saved: [string, string][];
/** What the settings database answers with. Empty is a fresh profile. */
let stored: Record<string, string>;

/** The most recent value written under a settings key, or undefined if nothing was. */
function written(key: string): string | undefined {
  return saved.filter(([k]) => k === key).at(-1)?.[1];
}

beforeEach(() => {
  saved = [];
  stored = {};
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
    stored[key] = value;
  });
  vi.spyOn(api, "settingsGet").mockImplementation(async (key) => stored[key] ?? null);
  vi.spyOn(api, "colorSchemeSet").mockResolvedValue(0);
  vi.spyOn(api, "gitDiff").mockResolvedValue([fileDiff()]);
  // Review asks who changed the file it is showing. Nothing here is a claim about
  // attribution — `review.attribution.dom.test.tsx` makes those — but an unstubbed call
  // would reject against no host and put a notice in the store the silence test counts.
  vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
  // And which trees it could be pointed at. Empty is the ordinary case — no Thread has a
  // worktree here — and it is stubbed for the same reason as above rather than left to
  // reject and leave a notice behind.
  vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
  freshStore();
});

afterEach(cleanup);

/**
 * A store that has never been told anything, which is what the app has before
 * `loadAppearance` runs. Notices go with it: a sentence left behind by one test would
 * be counted by the next one, and the corrupt-value claim is a claim about silence.
 */
function freshStore(): void {
  useWorkspace.setState({ diffSideBySide: false, notices: [], dismissedNotices: [] });
}

/** Mount Review and wait for the diff to arrive. */
async function reviewPanel(): Promise<RenderResult> {
  const view = render(<ReviewPanel />);
  await waitFor(() => expect(view.queryByText(/@@/)).toBeTruthy());
  return view;
}

/** The four columns of every unified row: old number, new number, sign, content. */
function unifiedRows(view: RenderResult) {
  return Array.from(view.getByTestId("diff-unified").children).map((row) => ({
    oldNo: row.children[0]?.textContent ?? "",
    newNo: row.children[1]?.textContent ?? "",
    sign: row.children[2]?.textContent ?? "",
    content: row.children[3]?.textContent ?? "",
  }));
}

/** One side-by-side cell: its line number, and the content beside it. */
function cell(el: Element | undefined) {
  const lineNo = el?.firstElementChild?.textContent ?? "";
  const whole = el?.textContent ?? "";
  return { lineNo, content: whole.slice(lineNo.length) };
}

/**
 * Every side-by-side row as a left/right pair.
 *
 * Zipped from the two columns rather than read off one `diff-pair` element. The
 * rendering is column-major now — a flex row of two independently scrolling halves,
 * because a scroller per *cell* drew a macOS scrollbar inside every overflowing line —
 * so the pairing is by index, which is also what keeps the two halves opposite each
 * other on screen. The claim asserted is unchanged: row *n* of the left is the removal
 * that row *n* of the right replaces.
 */
function pairedRows(view: RenderResult) {
  const left = [...view.getByTestId("diff-left").children];
  const right = [...view.getByTestId("diff-right").children];
  // A mismatch would silently shorten every assertion below rather than failing here.
  expect(left.length).toBe(right.length);
  return left.map((el, i) => ({ left: cell(el), right: cell(right[i]) }));
}

describe("choosing a diff rendering", () => {
  it("a_diff_is_unified_until_the_reader_asks_for_side_by_side", async () => {
    const view = await reviewPanel();

    expect(view.queryByTestId("diff-unified")).toBeTruthy();
    expect(view.queryByTestId("diff-side-by-side")).toBeNull();
    // The button names the rendering it switches to. A button labelled with the state
    // already on screen reads as a destination rather than an action.
    expect(view.getByText("Side by side")).toBeTruthy();
    // Nothing is written by looking. A fresh profile that had been rewritten with its
    // own default here would be indistinguishable from one the user had answered.
    expect(saved).toEqual([]);
  });

  it("choosing_side_by_side_is_written_down_and_not_only_drawn", async () => {
    const view = await reviewPanel();

    await act(async () => {
      fireEvent.click(view.getByText("Side by side"));
    });

    expect(view.queryByTestId("diff-side-by-side")).toBeTruthy();
    expect(view.queryByTestId("diff-unified")).toBeNull();
    expect(view.getByText("Unified")).toBeTruthy();
    // The claim the persistence rests on: the value reached the settings database, in
    // the two spellings the loader below recognises.
    expect(written("diffSideBySide")).toBe("true");
  });

  it("switching_back_to_unified_is_written_down_too", async () => {
    const view = await reviewPanel();

    await act(async () => {
      fireEvent.click(view.getByText("Side by side"));
    });
    await act(async () => {
      fireEvent.click(view.getByText("Unified"));
    });

    // A stored "true" that is never cleared would make the choice one-way: the reader
    // could ask for side-by-side once and never get the default back after a restart.
    expect(written("diffSideBySide")).toBe("false");
    expect(view.queryByTestId("diff-unified")).toBeTruthy();
  });
});

describe("the choice at the next startup", () => {
  it("side_by_side_comes_back_on_a_store_that_has_never_seen_the_panel", async () => {
    const first = await reviewPanel();
    await act(async () => {
      fireEvent.click(first.getByText("Side by side"));
    });
    cleanup();

    // A relaunch, as far as this lane can stage one: the store is back to what the
    // module defines, and the only thing carried across is the settings row. Whether
    // that row survives the process ending is a claim about SQLite, which has no
    // backend here — `tests/e2e` is where a real relaunch happens.
    freshStore();
    expect(useWorkspace.getState().diffSideBySide).toBe(false);
    await act(async () => {
      await useWorkspace.getState().loadAppearance();
    });

    const second = await reviewPanel();
    expect(second.queryByTestId("diff-side-by-side")).toBeTruthy();
    expect(second.getByText("Unified")).toBeTruthy();
  });

  it("a_stored_value_that_is_neither_true_nor_false_leaves_the_diff_unified_and_says_nothing", async () => {
    // A row edited by hand, or written by a build that stored something else under
    // this key. `Boolean("1")` is true and so is `Boolean("no")`, which is how a
    // coerced read turns a corrupt row into a preference nobody expressed.
    stored.diffSideBySide = "1";

    await act(async () => {
      await useWorkspace.getState().loadAppearance();
    });

    const view = await reviewPanel();
    expect(useWorkspace.getState().diffSideBySide).toBe(false);
    expect(view.queryByTestId("diff-unified")).toBeTruthy();
    expect(view.queryByTestId("diff-side-by-side")).toBeNull();
    // Silent on purpose. Startup is not on the Review surface, so a notice about a
    // diff setting would arrive with nothing the reader could do about it, and the
    // toggle is one click away from correcting it.
    expect(useWorkspace.getState().notices).toEqual([]);
  });
});

describe("the two renderings of one hunk", () => {
  it("both_renderings_resolve_the_same_hunk_to_the_same_lines", async () => {
    const view = await reviewPanel();
    const unified = unifiedRows(view);

    // Every line git produced, once, in order, with the numbers git gave it.
    expect(unified).toHaveLength(10);
    expect(unified[3]).toEqual({
      oldNo: "3342",
      newNo: "",
      sign: "−",
      content: '        s.setInspectorTab("thread");',
    });
    expect(unified[6]).toEqual({
      oldNo: "",
      newNo: "3344",
      sign: "+",
      content: '        s.setSurface("agents");',
    });

    await act(async () => {
      fireEvent.click(view.getByText("Side by side"));
    });
    const paired = pairedRows(view);

    // Same lines, same numbers, arranged differently: three context rows, then the
    // removal opposite the *first* addition rather than opposite a blank, then the two
    // additions that have nothing to replace, then the trailing context.
    expect(paired).toHaveLength(9);
    expect(paired[3]!.left).toEqual({
      lineNo: "3342",
      content: '        s.setInspectorTab("thread");',
    });
    expect(paired[3]!.right).toEqual({
      lineNo: "3342",
      content:
        "        // The composer is on the Agents surface, so staging without switching would",
    });
    expect(paired[5]!.left).toEqual({ lineNo: "", content: "" });
    expect(paired[5]!.right).toEqual({
      lineNo: "3344",
      content: '        s.setSurface("agents");',
    });

    // And nothing was lost on the way across. Every line the unified view showed is
    // still on screen, which is the property a link from a timeline event to an exact
    // hunk depends on.
    const fromPairs = new Set(
      paired.flatMap((row) => [row.left.content, row.right.content]).filter((c) => c !== ""),
    );
    for (const row of unified) expect(fromPairs.has(row.content)).toBe(true);
  });
});
