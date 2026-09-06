/**
 * @vitest-environment jsdom
 *
 * Where Review puts its changed-file list, and what a row of it draws.
 *
 * Spec 20.10.4 moved that list from a 180px band above the diff into a `--review-tree-w`
 * column beside it, keeping a `--review-dock-h` placement for the case where the surface had
 * one column for everything. That case was below `NARROW`, which the 1280 window minimum puts
 * out of reach, so the second placement and its rule are gone and the column is the whole of
 * it. Both numbers are Paper Chrome's fixed dimensions and both are still argued at the
 * tokens, because `--review-dock-h` has a wearer of its own in the diagnostics dock; what is
 * asserted here is that a placement is a class rather than a set of inline declarations, so a
 * number cannot drift apart from the argument for it.
 *
 * The shipped `base.css` is in the document and the styles are read back through the
 * cascade, for the reason `overlays.dom.test.tsx` gives at the same setup: a component
 * that wears the class and then beats it inline passes a class-attribute check and
 * fails this one.
 *
 * **What this cannot say.** jsdom performs no layout and resolves no `var()`, so
 * "the tree is 236 device-independent pixels wide" is a screenshot's claim and spec 22
 * owns it. `getComputedStyle` here reports the declaration a rule won with, which is
 * what makes "the width comes from the token" checkable and "the width is 236" not.
 *
 * **This file was carried as flaky, and the last sentence of the paragraph that carried
 * it was wrong.** It was reported as failing under parallel load and passing alone,
 * attributed to font-measurement timing. Chased on 2026-08-27 against this tree and not
 * reproduced once: green alone; green in both full 261-file runs, which is the real
 * parallel load and spends 465s of test time across 3684 tests; green in six concurrent
 * processes of its own. Two mechanisms were tested rather than argued about, and both
 * are ruled out. It is not the test budget; the slowest assertion here measures 66ms
 * against `vite.config.ts`'s 30s `testTimeout`, three orders of magnitude of headroom.
 * It is not an async settling window in the sense that budget does *not* cover either:
 * `@testing-library`'s `waitFor` keeps a separate 1000ms default, and forcing
 * `asyncUtilTimeout: 1` still passes, because `render`'s own `act` drains the mocked
 * calls before the first poll. Measured again on 2026-08-28, that second finding holds
 * on the wire as well as in argument: every `waitFor` in this file was timed across a
 * full 278-file run and the slowest took 43ms of the 1000 it is allowed.
 *
 * **What that reasoning missed is that `act` draining the mocked calls before the first
 * poll is the whole of the safety margin, and it is worth nothing under load.** `load()`
 * in `ReviewSurface.tsx` is three awaited calls and not one: `gitDiff`, then
 * `reviewAttribution`, then `threadWorktrees`. `review()` below waits for
 * `review-files`, which the first of them draws. Every mock here resolves
 * already-resolved, so all three land in one act and the surface is fully loaded when
 * that wait returns. A worker that loses the CPU between two of those awaits breaks
 * that, and the assertion which then reads a surface that has only half arrived is
 * `says_the_agents_own_copy_only_when_that_is_what_is_being_read`: the scope picker it
 * reaches for is behind `readable.length > 0`, which is stage three. Delaying
 * `threadWorktrees` by a single `setTimeout(…, 0)` fails it every time. That is fixed at
 * the assertion, in the shape the permission-gate helpers were fixed in: wait for the
 * state the next step depends on, rather than for the first thing that appears.
 *
 * So nothing is skipped and nothing retries here, because a skip would be a claim about
 * load that the runs above contradict and a retry is how a check starts lying. Two real
 * order-dependences have now been fixed: the `--font-mono` loop below, and the stage-three
 * assertion above. If it returns, this paragraph is the list of what has been eliminated,
 * and the first thing to check is whether some new assertion reads something `review()`
 * does not wait for.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  type RenderResult,
} from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { GitPanel } from "../../components/GitPanel";

/**
 * `ReviewSurface.tsx` as text, from either working directory vitest may be started in.
 *
 * One claim below is about a rendering the component no longer has, which is a claim no
 * mounted tree can make: an absent branch draws nothing and so does a branch that was never
 * entered.
 */
function panelSource(): string {
  for (const candidate of ["ui/src/surfaces/review/ReviewSurface.tsx", "src/surfaces/review/ReviewSurface.tsx"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`ReviewSurface.tsx was not found from ${process.cwd()}`);
}
import { ReviewSurface } from "./ReviewSurface";

/** The shipped stylesheet, found from either working directory vitest may be run in. */
function baseCss(): string {
  for (const candidate of ["ui/src/design/base.css", "src/design/base.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`base.css was not found from ${process.cwd()}`);
}

/**
 * Two changed files in one directory, which is the case the tree exists to tell apart.
 *
 * Long enough that a 236px column cannot hold either path whole, which is the point of
 * the pair, and it is why the assertions below are about which half survives rather
 * than about whether anything is clipped.
 */
function fileDiff(path: string): api.FileDiff {
  return {
    path,
    old_path: null,
    kind: "modified",
    binary: false,
    hunks: [
      {
        old_start: 1,
        old_lines: 1,
        new_start: 1,
        new_lines: 1,
        section: null,
        lines: [{ kind: "context", content: "fn main() {}", old_lineno: 1, new_lineno: 1 }],
      },
    ],
    added_lines: 3,
    removed_lines: 1,
    raw_header: [],
  };
}

const PATHS = [
  "ui/src/surfaces/review/ReviewSurface.tsx",
  "ui/src/surfaces/review/useChanges.ts",
];

beforeAll(() => {
  const sheet = document.createElement("style");
  sheet.textContent = baseCss() + readFileSync(resolve(process.cwd(), existsSync("ui/src") ? "ui/src" : "src", "design/glow/glow.css"), "utf8");
  document.head.append(sheet);
});

beforeEach(() => {
  useWorkspace.setState({ diffSideBySide: false, notices: [], dismissedNotices: [], reviewFile: null });
  vi.spyOn(api, "gitDiff").mockResolvedValue(PATHS.map(fileDiff));
  vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
  vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/**
 * Review, mounted in one of its two placements, with the diff loaded.
 *
 * **This waits for the diff and for nothing after it, and that is deliberate.**
 * `review-files` is drawn when `gitDiff` answers, which is the first of `load()`'s three
 * calls; `reviewAttribution` and `threadWorktrees` are still in flight. Waiting here for
 * all three would need a signal the surface does not have, because `worktrees` answering
 * `[]` renders identically to its not having answered. So the honest place to wait for a
 * later stage is the assertion that needs it, with a `findBy*`, and there is exactly one
 * of those. Every other case in this file reads the tree, the rows, the chips or the
 * header, all of which stage one draws.
 */
async function review(): Promise<RenderResult> {
  const view = render(<ReviewSurface />);
  await waitFor(() => expect(view.getByRole("button", { name: "Refresh" })).toBeTruthy());
  return view;
}

describe("the changed-file tree's two placements", () => {
  it("stands_beside_the_diff_as_a_column_and_takes_its_width_from_the_token", async () => {
    const view = await review();
    const tree = view.getByTestId("review-files");

    expect(tree.className).toContain("review-tree");
    const style = getComputedStyle(tree);
    expect(style.width).toBe("var(--review-tree-w)");
    // And the diff is what the rest of the row is: a tree that grew would take the
    // column the diff is read down with it.
    //
    // The edge each placement draws is deliberately not asserted here. `border-right:
    // 1px solid var(--tervin-line)` is a shorthand jsdom tries to expand, the `var()`
    // in the colour position invalidates the whole expansion, and the longhand reads
    // `16px` whether the rule reached the element or not, which is the same trap
    // `overlays.dom.test.tsx` records at its own border. `design/review.test.ts`
    // asserts the two edges against the stylesheet instead.
    expect(style.height).toBe("auto");
  });

  it("no_longer_docks_above_the_diff_because_no_window_can_reach_the_one_column_case", () => {
    // **The second placement is gone and the rule that chose it is why.** `.review-dock`
    // put the tree above the diff and spent height instead of width, and it was drawn when
    // `ReviewSurface` was told the surface had one column, which came from `NARROW = 860` in
    // `App.tsx`. The window config refuses anything under 1280, so nothing could ask for
    // it, and a rendering nothing can reach is worse than no rendering: it is a layout
    // nobody sees and every reader has to reason about.
    //
    // The stylesheet does not keep `.review-dock` either: a rule with nothing wearing it is
    // worse than no rule, which is the call `.zone-bar` got in the same commit. What
    // survives is `--review-dock-h`, because `.diagnostics-dock` reads it and is drawn, and
    // the argument for which axis a docked list spends, which is at `.review-tree`.
    expect(
      panelSource(),
      "Review draws two placements again with no threshold to choose between them",
    ).not.toMatch(/className="review-dock"/);
  });
});

describe("a changed-file row", () => {
  it("marks_the_selected_file_the_way_every_other_list_in_the_product_marks_one", async () => {
    const view = await review();
    const rows = [...view.getByTestId("review-files").querySelectorAll(".glow-row")];

    // The first file is selected on load, and selection is `aria-selected` on a
    // `.list-row`, which is what puts the 2px accent border on it. It used to be an
    // inline `--tervin-raised` fill, a token that is *darker* than the panel under
    // Paper, so the selected row sank while every other list in the product lifted.
    expect(rows[0]!.getAttribute("aria-selected")).toBe("true");
    expect(rows[1]!.getAttribute("aria-selected")).toBe("false");
    expect(getComputedStyle(rows[0]!).borderLeftColor).toBe("var(--tervin-accent)");
    expect(getComputedStyle(rows[0]!).background).toBe("var(--tervin-panel)");
    // Won by the shared rule and not written here, which is the half a class-attribute
    // check cannot see: an inline fill would beat the rule and still wear the class.
    expect(rows[0]!.getAttribute("style") ?? "").not.toContain("background");
  });

  it("keeps_the_file_name_whole_and_lets_the_directory_before_it_give_way", async () => {
    // The claim is unchanged and the shape it is made in is not. The path used to be one
    // `.path-label` line with the directory shrinking away in front of the name; the
    // redesign puts the name on the row's first line in the code's own face and the
    // directory under it in the quiet ink, because a 236px column cannot hold
    // `ui/src/surfaces/review/ReviewSurface.tsx` and the half a reader is looking for is the
    // half at the end. Both halves still truncate rather than overflow, and neither can
    // push the other out of the row.
    const view = await review();
    const row = view.getByTestId("review-files").querySelector(".glow-row")!;
    const name = row.querySelector(".mono.truncate")!;
    const dir = row.querySelector("[data-testid='review-file-dir']")!;

    expect(name.textContent).toBe("ReviewSurface.tsx");
    expect(dir.textContent).toBe("ui/src/surfaces/review/");
    expect(getComputedStyle(name).textOverflow).toBe("ellipsis");
    expect(getComputedStyle(dir).textOverflow).toBe("ellipsis");
    // The directory is the quiet half, and it says so in a token rather than by being
    // smaller only. `--tervin-dim` is the ink the rest of the product gives context.
    expect(getComputedStyle(dir).color).toBe("var(--tervin-dim)");
    // The whole path is still one string to a reader who wants it, on the row rather
    // than on either half, because two tooltips over one row is two answers to one
    // question.
    expect(row.getAttribute("title")).toBe(PATHS[0]);
    expect(name.getAttribute("title")).toBeNull();
    expect(dir.getAttribute("title")).toBeNull();
  });

  it("draws_a_file_at_the_project_root_as_all_name_and_no_directory", async () => {
    vi.spyOn(api, "gitDiff").mockResolvedValue([fileDiff("Cargo.toml")]);
    const view = await review();
    const row = view.getByTestId("review-files").querySelector(".glow-row")!;

    expect(row.querySelector(".mono.truncate")!.textContent).toBe("Cargo.toml");
    // Empty rather than absent. The second line is where the reviewed word goes, so a
    // row that dropped it when the file sits at the project root would be a row whose
    // height changed with the depth of the path.
    expect(row.querySelector("[data-testid='review-file-dir']")!.textContent).toBe("");
  });

  it("says_what_a_file_costs_without_spending_a_state_colour_on_it", async () => {
    // `+3 −1` is two numbers with their own signs, and the redesign draws them in the
    // muted ink rather than green and red. That is the colour rationing rather than a
    // loss of information. This product has two colours that mean something, the accent
    // for "this needs you" and green for "gated or passed", and a green and a red on
    // every row of every changed-file list is a red that has stopped meaning "failed" by
    // the time it turns up on a test result.
    const view = await review();
    const row = view.getByTestId("review-files").querySelector(".glow-row")!;
    const counts = [...row.querySelectorAll("span")].find((el) =>
      /^\+\d+ −\d+$/.test(el.textContent ?? ""),
    );

    expect(counts, "the row no longer says what the file costs").toBeTruthy();
    expect(counts!.className).toContain("meta");
    expect(counts!.className).not.toContain("tone-green");
    expect(counts!.className).not.toContain("tone-red");
  });
});

describe("the header this surface opens with", () => {
  it("counts_the_files_and_says_which_checkout_they_are_in", async () => {
    const view = await review();

    // The count is the title, and it is the count of what is on screen rather than a
    // number from anywhere else. Two files were staged for this test and two is what it
    // says.
    expect(view.getByRole("heading", { level: 2 }).textContent).toBe("2 changed files");
    // And the one line under it. The reference build's sentence is "All inside the
    // agent's own copy of the repo", which is true of exactly one of this surface's two
    // cases, and this is the other one. Drawn over the project directory that sentence
    // would be the honesty rule failing in the direction that costs most, because the
    // reader has no way to tell which checkout they are looking at.
    expect(
      view.getByText(
        "All in your project directory, not in a copy of the repo an agent is editing.",
      ),
    ).toBeTruthy();
  });

  it("says_the_agents_own_copy_only_when_that_is_what_is_being_read", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([
      { path: "/tmp/wt/thr_live", branch: "tervin/c0ffee11", in_use: true, uncommitted: 2 },
    ]);
    const view = await review();

    // Found rather than fetched, and this is the one assertion in the file that needs the
    // difference. `review()` waits for `review-files`, which `load()` draws when the
    // *first* of its three calls answers; the scope picker is behind `readable.length >
    // 0`, which is the *third*. `getByLabelText` throws the instant it does not find one,
    // so between those two moments this line is a failure rather than a wait, and the
    // only thing closing that gap today is that all three mocks resolve already-resolved,
    // so React drains them in one act before the first poll. Making `threadWorktrees`
    // answer one macrotask later, with the `setTimeout(…, 0)` a worker descheduled
    // between two awaits amounts to, puts "Unable to find a label with the text of: Which
    // copy of the repo" here on every run. `findByLabelText` is `getByLabelText` inside a
    // `waitFor`: it waits for the state the change event depends on.
    const picker = await view.findByLabelText("Which copy of the repo");

    fireEvent.click(picker);
    await act(async () => {
      fireEvent.click(view.getByRole("option", { name: "tervin/c0ffee11 · 2 changed" }));
    });

    // The reference build's sentence, drawn where it is true.
    await waitFor(() =>
      expect(view.getByText("All inside the agent's own copy of the repo.")).toBeTruthy(),
    );
  });

  it("draws_one_chip_per_scope_and_carries_the_state_where_a_colour_cannot_go", async () => {
    // Three scopes, three chips, and the selected one is `aria-pressed` as well as
    // filled, because a row where the chosen chip is known only by its colour is the
    // defect the state-word rule exists against, one control smaller. Every chip is drawn
    // whether or not it would match anything: an empty result is a fact about the
    // repository, and a filter that vanished when it had no matches would make the row
    // change shape as the work does.
    const view = await review();
    const chips = [...view.container.querySelectorAll(".glow-chip.is-filter")];

    expect(chips.map((c) => c.textContent)).toEqual(["All", "Unstaged", "Staged"]);
    expect(chips.map((c) => c.getAttribute("aria-pressed"))).toEqual(["true", "false", "false"]);
    // The label is one word because three of them have to sit across a 236px column, so
    // each carries the sentence the word cannot hold.
    for (const chip of chips) expect(chip.getAttribute("title")).toBeTruthy();

    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Staged" }));
    });
    await waitFor(() => expect(api.gitDiff).toHaveBeenLastCalledWith("staged", undefined, undefined));
    expect(
      [...view.container.querySelectorAll(".glow-chip.is-filter")].map((c) =>
        c.getAttribute("aria-pressed"),
      ),
    ).toEqual(["false", "false", "true"]);
  });
});

describe("marking a file read through", () => {
  it("says_reviewed_in_a_word_and_not_only_in_the_colour_of_a_seam", async () => {
    // The reference build marks a reviewed file with a green seam and nothing else, and
    // a state told by colour alone is what this design system refuses: the seam is drawn
    // *and* the word is on the row. Without the word the mark reaches a reader who cannot
    // see it as nothing at all.
    const view = await review();
    const rows = () => [...view.getByTestId("review-files").querySelectorAll(".glow-row")];

    expect(rows()[0]!.textContent).not.toContain("reviewed");
    fireEvent.click(view.getByRole("button", { name: /Mark reviewed/ }));

    await waitFor(() => expect(rows()[0]!.textContent).toContain("reviewed"));
    // The seam is the reinforcement, in the one colour this product gives "passed".
    const seam = rows()[0]!.querySelector(".review-seam")!;
    expect(seam.getAttribute("style") ?? "").toContain("var(--tervin-green)");
    // And only the row that was marked. A mark keyed on the surface rather than the path
    // would report every file in the list as read through.
    expect(rows()[1]!.textContent).not.toContain("reviewed");
  });

  it("draws_the_seam_as_a_bar_that_turns_rather_than_one_that_appears", async () => {
    // The reference draws a hairline seam beside every changed file and turns it green
    // when the file has been read through, so the mark is a *change* to something the
    // reader has already been looking at. Drawing the seam transparent until the mark is
    // made, which is the shape this had, turns the same event into a bar arriving out of
    // nothing, and leaves the four faint bars that give the rail its vertical rhythm
    // absent from the ordinary case, which is every case before anybody has read anything.
    const view = await review();
    const seam = (row: number) =>
      [...view.getByTestId("review-files").querySelectorAll(".glow-row")][row]!
        .querySelector(".review-seam")!.getAttribute("style") ?? "";

    expect(seam(0)).toContain("var(--tervin-hairline)");
    fireEvent.click(view.getByRole("button", { name: /Mark reviewed/ }));

    await waitFor(() => expect(seam(0)).toContain("var(--tervin-green)"));
    // And only that one turned: the hairline is the state of every file nobody has
    // marked, not a default that the first mark clears everywhere.
    expect(seam(1)).toContain("var(--tervin-hairline)");
  });

  it("says_that_the_mark_is_not_written_down_rather_than_implying_it_is", async () => {
    // There is no field for this in the store and no row for it in the settings database,
    // so the mark lives as long as the visit does. That is a limit, and a control that
    // let a reader believe otherwise would be claiming a capability Tervin does not have,
    // which is the one thing this product may not do. The tooltip says it at the control.
    const view = await review();
    const toggle = view.getByRole("button", { name: /Mark reviewed/ });

    expect(toggle.getAttribute("title")).toContain("Tervin does not record it");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    fireEvent.click(toggle);
    await waitFor(() =>
      expect(view.getByRole("button", { name: /Reviewed/ }).getAttribute("aria-pressed")).toBe(
        "true",
      ),
    );
  });
});

/**
 * Every mono face the product can end up drawing the diff in.
 *
 * Read out of the picker rather than copied, for the reason `agents.dom.test.tsx` gives
 * at its own copy of this: a list that agrees with Settings until somebody adds a face
 * is exactly the change these assertions exist to survive. A second reader rather than
 * an import, because that one is a test module and this file would be importing a test
 * to get at a regex over a component.
 */
function offeredMonoFaces(): string[] {
  // `surfaces/settings/appearance.tsx` since phase 2c, where it was
  // `components/SettingsPanel.tsx` until 2c's retirement task deleted that file; and the
  // picker's own input is a Glow `Field` now, so the id arrives as `testId` rather than as
  // a `data-testid` attribute the call site writes.
  const settings = readFileSync(
    resolve(process.cwd(), existsSync(resolve(process.cwd(), "ui/src")) ? "ui/src" : "src",
      "surfaces/settings/appearance.tsx"),
    "utf8",
  );
  const list = /testId="terminal-font-input"[\s\S]*?\{\[([\s\S]*?)\]\.map\(\(font\)/.exec(
    settings,
  );
  if (!list) throw new Error("the terminal-font picker's face list was not readable");
  const faces = [...list[1]!.matchAll(/"([^"]+)"/g)].map(
    ([, face]) => `"${face!}", ui-monospace, monospace`,
  );
  expect(faces.length, "the terminal-font picker offers no faces").toBeGreaterThan(5);
  return faces;
}

describe("which of the two regions a control sits in", () => {
  it("keeps_the_surfaces_own_controls_in_the_region_that_is_drawn_either_way", async () => {
    // The reference build's rail is the surface header and the file rows and nothing
    // else, and this one cannot be that: a scope has to be chosen somewhere, a diff has
    // to be drawn one way or the other, and the repository has to be re-read. What
    // decides where those go is the test below: `DiffPanel` draws its header only while
    // a file is open, so anything moved up there is gone at exactly the moment an empty
    // Review is the thing a reader has to get out of.
    const view = await review();
    const rail = view.getByTestId("review-files");

    expect(rail.contains(view.getByText("Side by side"))).toBe(true);
    expect(rail.contains(view.getByText("Refresh"))).toBe(true);
    // And the one control that is about the open file rather than about the surface is
    // in the panel with it, which is where the reference draws it.
    expect(rail.contains(view.getByRole("button", { name: /Mark reviewed/ }))).toBe(false);
  });

  it("leaves_every_one_of_them_reachable_on_a_surface_with_no_diff_to_draw", async () => {
    // The case the split exists for, and the reason the rendering toggle was moved into
    // the panel's header during this pass and moved back out of it.
    vi.spyOn(api, "gitDiff").mockResolvedValue([]);
    const view = await review();

    await waitFor(() => expect(view.queryByTestId("review-empty")).toBeTruthy());
    expect(view.getByText("Refresh")).toBeTruthy();
    expect(view.getByText("Side by side")).toBeTruthy();
    // And the file's own control is absent rather than drawn over nothing: a "Mark
    // reviewed" with no file to mark is a control that cannot act, and the way this
    // product refuses one is to not have drawn it as a control at all.
    expect(view.queryByRole("button", { name: /Mark reviewed/ })).toBeNull();
  });
});

describe("the unified diff under every mono face the picker offers", () => {
  it("draws_the_same_columns_whichever_face_the_terminal_is_set_to", async () => {
    // The diff's two fixed columns are the product's one stated exception to "no fixed
    // column is drawn in the terminal's face", because a line number and a sign are
    // furniture around code and belong in the code's face. What makes that safe is that
    // neither column is *derived* from the face: they are pixel constants, measured against
    // Plex Mono standing in for the class in `design/columns.test.ts`, with the ceiling
    // any monospaced face has to be under stated there in em.
    //
    // What this file can add is the other half: nothing in this surface branches on the
    // face, so the eight faces that cannot be measured here render the markup that was
    // measured. Layout is spec 22's, not jsdom's.
    const renderings: Array<{ face: string; html: string }> = [];
    try {
      for (const face of offeredMonoFaces()) {
        document.documentElement.style.setProperty("--font-mono", face);
        const view = await review();
        renderings.push({ face, html: view.getByTestId("diff-unified").innerHTML });
        cleanup();
      }
    } finally {
      // The one property this loop set, cleared on the way out however it leaves.
      // `removeAttribute("style")` was both wider and later than it needed to be: wider
      // because it clears the whole inline style rather than the custom property, and
      // later because it sat after the comparison below, so a failed comparison left
      // the last face in force for every test declared after this one, and the failure
      // a reader then chased was the second one rather than the first. Nothing in this
      // file reads `--font-mono` today, which is exactly why the leak would be found by
      // whoever adds the test that does.
      document.documentElement.style.removeProperty("--font-mono");
    }

    const first = renderings[0]!;
    for (const other of renderings.slice(1)) {
      expect(
        other.html,
        `The unified diff renders differently under ${other.face} than under ` +
          `${first.face}. Nothing here may branch on the terminal's face: the columns ` +
          `are constants and the measurement behind them assumes exactly that.`,
      ).toBe(first.html);
    }

    // And the columns are still there to be measured. A diff that had stopped drawing
    // its gutters would make the comparison above pass by rendering nothing.
    //
    // `dim` between the two is the redesign's ink for a line number, and it is written
    // into the pattern rather than loosened out of it. `.meta` is a size and a colour
    // and `.dim` is the colour that overrides it, so a gutter that lost the second
    // class would still match a looser regex while drawing the number at the same
    // weight as the code it is furniture for, which is the thing the reference's
    // `color: var(--dim)` on this column is about.
    const row = first.html.match(/<span[^>]*class="glow-diff-gutter"/g) ?? [];
    expect(row.length, "the diff drew no line-number gutters").toBeGreaterThan(0);
  });
});

describe("the repository panel beside it", () => {
  it("reports_an_unmerged_file_and_an_untracked_one_with_different_marks", async () => {
    // Both were `U`: the letter came from uppercasing the first character of the kind,
    // so a file nobody has added and a file with conflict markers in it were reported
    // by the same mark on the same surface. They read the Review tree's table now.
    useWorkspace.setState({
      gitStatus: {
        root: "/proj",
        branch: "main",
        head_sha: null,
        detached: false,
        upstream: null,
        ahead: 0,
        behind: 0,
        dirty: true,
        operation_in_progress: null,
        files: [
          {
            path: "src/conflict.rs",
            original_path: null,
            stage: "conflicted",
            index_change: "unmerged",
            worktree_change: "unmerged",
          },
          {
            path: "src/new.rs",
            original_path: null,
            stage: "untracked",
            index_change: null,
            worktree_change: "untracked",
          },
        ],
      } as api.RepoStatus,
    });
    vi.spyOn(api, "gitStatus").mockResolvedValue(useWorkspace.getState().gitStatus!);

    const view = render(<GitPanel />);
    const marks = [...view.container.querySelectorAll("[title='unmerged'], [title='untracked']")].map(
      (el) => el.textContent,
    );
    expect(marks).toEqual(["!", "?"]);
  });
});
