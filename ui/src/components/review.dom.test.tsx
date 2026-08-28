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

/**
 * One side-by-side cell: its line number, its sign, and the content beside them.
 *
 * The sign is read here because the side-by-side view now draws one, and it draws one
 * because without it a removed line and a context line differed by a 14% tint and by
 * nothing else — a colour-only distinction, and nothing at all to a screen reader. This
 * helper knew about two of the three columns while the sign lived only in the unified
 * view, and sliced off the number alone; asserted rather than merely skipped, so the
 * column cannot quietly go away again.
 */
function cell(el: Element | undefined) {
  const lineNo = el?.firstElementChild?.textContent ?? "";
  const sign = el?.children[1]?.textContent ?? "";
  const whole = el?.textContent ?? "";
  return { lineNo, sign, content: whole.slice(lineNo.length + sign.length) };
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
    // The signs travel with the lines, which is the half of "same lines" that used to
    // be true of the unified view only: the removal reads `−` on the left and its
    // replacement `+` on the right, and the half of a pair that has nothing opposite it
    // draws the blank the unified view draws for a context line.
    expect(paired).toHaveLength(9);
    expect(paired[3]!.left).toEqual({
      lineNo: "3342",
      sign: "−",
      content: '        s.setInspectorTab("thread");',
    });
    expect(paired[3]!.right).toEqual({
      lineNo: "3342",
      sign: "+",
      content:
        "        // The composer is on the Agents surface, so staging without switching would",
    });
    expect(paired[5]!.left).toEqual({ lineNo: "", sign: " ", content: "" });
    expect(paired[5]!.right).toEqual({
      lineNo: "3344",
      sign: "+",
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

  it("tints_a_changed_line_out_of_the_two_colours_the_palette_rations", async () => {
    // Green for added and the accent for removed, which is the redesign's pair. Red is
    // what removed used to be and losing it is the point: this product has two colours
    // that mean something, and a red on every removed line of every diff is a red that
    // has stopped meaning "failed" by the time it reaches a test result.
    //
    // The tint is never the only copy of the fact. Every row draws its sign in a fixed
    // column beside the numbers, which is what a reader who cannot see the tint has —
    // and it is asserted a describe up, in both renderings.
    const view = await reviewPanel();
    const rows = [...view.getByTestId("diff-unified").children] as HTMLElement[];

    // Row 3 is the removal, row 6 an addition, rows 0–2 the leading context.
    expect(rows[3]!.style.background).toContain("var(--tervin-accent)");
    expect(rows[6]!.style.background).toContain("var(--tervin-green)");
    expect(rows[0]!.style.background).toBe("transparent");
    for (const row of rows) expect(row.style.background).not.toContain("--tervin-red");
  });

  it("wraps_a_long_line_rather_than_asking_the_reader_to_scroll_sideways", async () => {
    // The unified view is `white-space: pre-wrap`, which is the redesign's answer to a
    // defect this surface has now had three shapes of: a scroller per line drew a macOS
    // scrollbar inside every overflowing row on a machine set to *Show scroll bars:
    // Always* — reported as "diffs and reviews are fucked up in the display" — and one
    // scroller around the hunk replaced it with a horizontal axis nobody wanted. A
    // wrapped line has no overflow to scroll.
    //
    // `overflow-wrap: anywhere` is the other half and is not decoration: a minified
    // bundle or a base64 blob has no space to break at, and `pre-wrap` alone leaves one
    // of those painting out of a panel that no longer scrolls sideways.
    const view = await reviewPanel();
    const content = view.getByTestId("diff-unified").children[0]!.children[3] as HTMLElement;

    expect(content.style.whiteSpace).toBe("pre-wrap");
    expect(content.style.overflowWrap).toBe("anywhere");
    expect((view.getByTestId("diff-unified") as HTMLElement).style.overflowX).toBe("");
  });
});

describe("reverting a hunk", () => {
  it("asks_first_and_says_that_nothing_brings_the_lines_back", async () => {
    // Two claims in one flow, and the second is the one that was missing. Reverting
    // discards working-tree lines that were never staged: they are in no git object, so
    // nothing in git and nothing in Tervin restores them. A confirmation that asks the
    // question without saying that is asking about a reversible edit, and DESIGN.md's
    // Copy table gives the wording for exactly this case.
    const apply = vi.spyOn(api, "gitApplyHunks").mockResolvedValue(undefined);
    const view = await reviewPanel();

    fireEvent.click(view.getByTitle(/Reverting edits the working tree/));
    expect(
      view.getByText(/Discard these lines from the working tree\?/).textContent,
    ).toContain("Tervin cannot bring them back.");
    // Nothing has happened yet: the first press arms, and only the second acts.
    expect(apply).not.toHaveBeenCalled();

    // And Cancel is a way out that leaves the tree alone — the arm is not a trap.
    fireEvent.click(view.getByText("Cancel"));
    expect(view.queryByText(/Discard these lines/)).toBeNull();
    expect(apply).not.toHaveBeenCalled();

    fireEvent.click(view.getByTitle(/Reverting edits the working tree/));
    await act(async () => {
      fireEvent.click(view.getByText("Revert"));
    });
    // `reverse` true, `cached` false: the working tree, which is the tree the sentence
    // above is about.
    expect(apply).toHaveBeenCalledWith(
      "ui/src/components/TerminalPane.tsx",
      "working_tree",
      [0],
      true,
      false,
      undefined,
    );
  });
});

describe("where one hunk ends and the next begins", () => {
  it("draws_the_boundary_once_where_it_is_and_not_as_a_band_over_every_hunk", async () => {
    // The reference build's diff body is one uninterrupted listing: the panel header,
    // then code, with no `@@` row and nothing between one hunk and the next. Tervin's
    // has a row there because that row is where a hunk is staged and reverted, and a
    // control that is not drawn is a capability that is not there — so what is asserted
    // is the next-best thing, which is that the row costs as little as a boundary can.
    //
    // It used to cost more than that in two ways at once. The `@@` row carried a
    // recessed `--tervin-bg` fill, so a horizontal band crossed the panel every few
    // lines; and the rule sat under every hunk *including the last*, which drew a
    // closing edge across a panel that had not closed.
    vi.spyOn(api, "gitDiff").mockResolvedValue([
      { ...fileDiff(), hunks: [hunk(), { ...hunk(), old_start: 4001, new_start: 4003 }] },
    ]);
    // Mounted here rather than through `reviewPanel`, whose wait is `queryByText(/@@/)`
    // — a single-element query, which throws the moment there are two ranges on screen,
    // and two is the whole point of this fixture. `diff-unified` is per hunk for the
    // same reason, so the wait counts them.
    const view = render(<ReviewPanel />);
    await waitFor(() => expect(view.queryAllByTestId("diff-unified")).toHaveLength(2));

    const bands = [...view.container.querySelectorAll(".row.meta")].filter((el) =>
      (el.textContent ?? "").startsWith("@@"),
    ) as HTMLElement[];
    expect(bands.length, "the two hunks did not both draw their range").toBe(2);

    // No fill on either: the tinted diff rows are the only colour in this panel, and a
    // band behind the range competes with them for the same reading.
    for (const band of bands) expect(band.style.background).toBe("");

    // And the rule is above the second hunk and not above the first, which is where the
    // boundary is. Nothing draws one below the last.
    expect(bands[0]!.style.borderTop).toBe("");
    expect(bands[1]!.style.borderTop).toContain("var(--tervin-hairline)");
  });
});
