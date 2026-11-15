/**
 * Review's two fixed dimensions, and the placements that spend them.
 *
 * Paper Chrome's fixed-dimension list names a review tree of 236 and a review dock of
 * 172 without saying which axis either belongs to, and the reference build spends them
 * on different ones. The reading taken, and the argument for it, is written at
 * `--review-tree-w` in `base.css`; this file is what stops the numbers and the argument
 * from drifting apart — a placement that stopped reading its token, a second copy of
 * either number at a call site, or a dock height that no longer holds the rows it is
 * described as holding.
 *
 * The edges are asserted here rather than in `surfaces/review/review.layout.dom.test.tsx`
 * for the reason that file records at the same assertion: `border-right: 1px solid
 * var(--tervin-line)` is a shorthand jsdom expands, the `var()` in the colour position
 * invalidates the expansion, and the longhand then reads `16px` whether the rule
 * reached the element or not. A stylesheet read cannot be fooled that way.
 *
 * Node rather than jsdom, for the reason `components.test.ts` gives at the same import.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DESIGN = new URL("./", import.meta.url).pathname;
const SRC = join(DESIGN, "..");
const BASE_CSS = readFileSync(join(DESIGN, "base.css"), "utf8");

/** The stylesheet with its comments blanked, preserving offsets and line numbers. */
const CSS = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));

/** Every shipped source file under `ui/src`, tests excluded. */
function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(entry.name) && !entry.name.includes(".test.")) out.push(path);
  }
  return out;
}

const SOURCES = walk(SRC).map((path) => ({
  name: path.slice(SRC.length + 1),
  text: readFileSync(path, "utf8"),
}));

/** The body of the one rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const found = [...CSS.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(
    ([, s]) => s!.trim() === selector,
  );
  expect(found, `base.css has no rule for \`${selector}\``).toHaveLength(1);
  return found[0]![2]!;
}

/** One declaration out of a rule body, or null when the rule does not set it. */
function declaration(body: string, property: string): string | null {
  const found = new RegExp(`(?:^|;)\\s*${property}\\s*:([^;]*)`).exec(body);
  return found ? found[1]!.trim() : null;
}

/** A `--name: 12px;` from the token block, in pixels. */
function token(name: string): number {
  const found = new RegExp(`${name}:\\s*([\\d.]+)px;`).exec(CSS);
  expect(found, `base.css declares no ${name}`).not.toBeNull();
  return Number(found![1]);
}

describe("the two numbers Paper Chrome pins for Review", () => {
  it("holds_the_tree_at_a_width_and_the_dock_at_a_height", () => {
    expect(token("--review-tree-w")).toBe(236);
    expect(token("--review-dock-h")).toBe(172);

    // Each placement reads its own token and neither reads the other's. A tree that also
    // reserved a height would be a dock standing up, which is the shape this pair of
    // assertions exists to refuse.
    expect(declaration(rule(".review-tree"), "width")).toBe("var(--review-tree-w)");
    expect(declaration(rule(".review-tree"), "height")).toBeNull();

    // **`.review-dock` was the other half of that pair and it is gone.** It was the same
    // list docked above the diff, drawn when the Review surface had collapsed to one
    // column, which happened below `NARROW` in `App.tsx`. The v3 window minimum is 1280 by
    // 760, so 860 cannot be reached and nothing could ask for the placement; a rule with no
    // wearer is worse than no rule, which is the call `.zone-bar` got in the same commit.
    // The absence is asserted rather than left as a deletion, because a rule that came back
    // without a width to choose it is the thing this file would otherwise be blessing.
    expect(
      /\n\.review-dock\s*\{/.test(CSS),
      "`.review-dock` is back and no width the window permits can reach it",
    ).toBe(false);

    // The *token* outlives the rule, and its one wearer is what makes that honest: see the
    // next case. A number kept for nothing would be the other half of the same defect.
    expect(declaration(rule(".diagnostics-dock"), "height")).toBe("var(--review-dock-h)");
  });

  it("gives_the_diagnostics_dock_the_same_height_out_of_the_same_token", () => {
    // Spec 21.3's rule, and the reason it is stated as a rule: two layout modes must not
    // each invent a dock geometry. A second number here, even one that happened to be 172,
    // is two decisions where there is one, and the second is the one nobody updates. The
    // literal is refused separately by the scan below.
    //
    // It is the token's only wearer now that Review's dock has gone, which changes what
    // this case is for rather than whether it holds: it was "the two agree" and it is "the
    // one that is left still reads the shared number rather than inlining it".
    expect(declaration(rule(".diagnostics-dock"), "height")).toBe("var(--review-dock-h)");
    expect(declaration(rule(".diagnostics-dock"), "width")).toBeNull();

    // And no rule of its own, unlike Review's. It sits under the Debug surface's well,
    // which already draws its own hairline all the way round; a second edge a pixel
    // below it is the defect `TabStrip` records at the other side of the same well.
    expect(declaration(rule(".diagnostics-dock"), "border-top")).toBeNull();
    expect(declaration(rule(".diagnostics-dock"), "border-bottom")).toBeNull();
  });

  it("divides_a_column_from_the_diff_on_its_right_and_on_no_other_side", () => {
    // `--tervin-line`: this is a rule between two regions of the surface, not the hairline
    // between two rows of one list. The edge faces the diff and nothing else does, which is
    // what says the tree is beside the diff rather than a band it is wedged under.
    //
    // The docked placement made the same claim on its own bottom edge and is deleted with
    // the width that chose it; the argument survives at `.review-tree` in `base.css`.
    expect(declaration(rule(".review-tree"), "border-right")).toBe(
      "1px solid var(--tervin-line)",
    );
    expect(declaration(rule(".review-tree"), "border-bottom")).toBeNull();
    expect(declaration(rule(".review-tree"), "border-left")).toBeNull();
    expect(declaration(rule(".review-tree"), "border-top")).toBeNull();
  });

  it("gives_the_dock_four_rows_of_the_list_it_holds_and_part_of_a_fifth", () => {
    // The height is described at the token as four `.list-row`s and part of a fifth,
    // and the part of the fifth is the claim: a band that ends exactly on a row edge
    // reads as a list that ends there. Every term is read out of the rules that declare
    // it, so moving the row's padding or the meta rung fails here rather than quietly
    // changing what the number means.
    const listRow = rule(".list-row");
    const padding = declaration(listRow, "padding")!;
    const vertical = /var\(--(sp-\d)\)/.exec(padding)![1]!;
    const inset = token(`--${vertical}`);
    const hairline = Number(/(\d+)px/.exec(declaration(listRow, "border-bottom")!)![1]);
    const lineHeight = Number(
      /^body \{[^}]*?line-height:\s*([\d.]+)/ms.exec(CSS.slice(CSS.indexOf("\nbody {")))![1],
    );
    const row = inset * 2 + hairline + token("--text-meta") * lineHeight;

    const dock = token("--review-dock-h");
    expect(
      Math.floor(dock / row),
      `A \`.list-row\` is ${row.toFixed(2)}px — ${inset} above and below, a ${hairline}px ` +
        `hairline, and a line box at the meta rung — and the dock is ${dock}px, which is ` +
        `${(dock / row).toFixed(2)} of them. The token's own note says four and part of a ` +
        `fifth; change one or the other.`,
    ).toBe(4);
    expect(dock % row, "the dock ends exactly on a row edge, so the list looks finished").toBeGreaterThan(0);
  });

  it("writes_neither_number_at_a_call_site", () => {
    // 236 and 172 are the numbers; 180 is the `maxHeight` the band used to carry, which
    // was never argued anywhere and is the shape this replaced. A literal here is a
    // second copy of a decision, and the second copy is the one nobody updates.
    const literals = SOURCES.flatMap(({ name, text }) =>
      [...text.matchAll(/\b(?:width|height|maxHeight|minHeight|maxWidth|flex)\b[^;\n]*?\b(236|172)\b/g)].map(
        (m) => `${name}:${text.slice(0, m.index).split("\n").length}`,
      ),
    );
    expect(
      literals,
      `A component writes one of Review's two fixed dimensions as a number. Both are ` +
        `tokens, and the argument for which axis each is spent on is at --review-tree-w.`,
    ).toEqual([]);
  });
});

describe("the three lists of paths this slice owns", () => {
  it("starts every one of them on the edge its panel header starts on", () => {
    // `.panel-header` insets its label by the panel padding, and a list under it that
    // insets by anything else reads as indented. The Review tree and the repository
    // panel are straightforward — the same token at the call site — and the explorer is
    // the one with arithmetic in it, for `.block-line`'s reason: a `.tree-row` reserves
    // 2px on its left for the selection marker, a border sits outside the padding box,
    // so the subtraction *is* the alignment.
    //
    // The *step* is a separate decision from the *start*, and only the start is this
    // test's claim. Spec 38.3 moved the step from `--sp-6` to `--sp-4` when it took the
    // rule out from under every row: the indent became the only thing carrying the
    // hierarchy, and it has to survive a column dragged to its 220px floor, where six
    // levels at 13px a step spend 78px on nothing. It is asserted here because this is
    // where the expression is read, not because it is the same claim.
    //
    // Both panels are drawn on the new system now, so the inset is read from their own
    // classes: the header is `px-4` (16px), the explorer's row inset is that less the 2px
    // edge a tree row reserves, and each level in is one step of ten.
    const explorer = SOURCES.find((s) => s.name === "components/FileExplorer.tsx")!.text;
    const inset = /const ROW_INSET = (\d+);/.exec(explorer);
    expect(inset, "the explorer's row inset was not readable").not.toBeNull();
    expect(
      Number(inset![1]),
      `The explorer's rows no longer start where the \`Files\` label above them does. ` +
        `The row inset is the 16px panel padding less the 2px the marker border adds ` +
        `outside it.`,
    ).toBe(16 - 2);
    expect(explorer).toMatch(/const INDENT_STEP = 10;/);
    expect(explorer).toMatch(/paddingLeft: ROW_INSET \+ depth \* INDENT_STEP/);
    expect(explorer).toMatch(/flex h-10 flex-none items-center gap-2\.5 border-b px-4/);

    // And the repository panel, whose bands are written at the call site: the branch
    // line, each group header, each path row, and the footer. All at the panel inset.
    const git = SOURCES.find((s) => s.name === "components/GitPanel.tsx")!.text;
    const insets = [...git.matchAll(/className="[^"]*\bpx-4\b[^"]*"/g)];
    expect(insets.length, "the repository panel's bands were not readable").toBe(4);
  });
});

describe("the path label", () => {
  it("lets_the_directory_give_way_long_before_the_name_does", () => {
    // Shrink is distributed in proportion to factor times basis, so a directory with a
    // factor three orders of magnitude larger absorbs effectively all of it and the
    // name only starts to give once the directory has gone. Both halves shrink: a
    // `flex-shrink: 0` name is the version that overflows its column instead of
    // ellipsizing, which is the same defect drawn a different way.
    const dir = /flex:\s*0\s+(\d+)\s/.exec(rule(".path-label > .path-dir"))![1]!;
    const name = /flex:\s*0\s+(\d+)\s/.exec(rule(".path-label > .path-name"))![1]!;
    expect(Number(dir)).toBeGreaterThan(Number(name) * 100);
    expect(Number(name)).toBeGreaterThan(0);

    // The directory is the quiet half. The name inherits, so a row's ink is decided by
    // the row and the label only says which part of it is context.
    expect(declaration(rule(".path-label > .path-dir"), "color")).toBe("var(--tervin-dim)");
    expect(declaration(rule(".path-label > .path-name"), "color")).toBeNull();
  });

  it("is_worn_by_every_list_of_paths_that_has_a_column_narrower_than_its_paths", () => {
    // The two surfaces spec 20.10.4 owns, and the diagnostics dock spec 21.3 added to
    // them: a dock row is a path, a message and a source in one band, so the path is in
    // a column narrower than the paths in it for the same reason Review's tree is. The
    // inspector's changed-file footer is deliberately not one of them: its rows are
    // `.file-link`, they clip at the end, and the note at `--review-tree-w` says why the
    // narrower column is the one that had to stop doing that.
    //
    // Two rather than five. `components/DebugSurface.tsx` and `components/ReviewPanel.tsx`
    // wore it too, and 2c's retirement task deleted both. Review left in spec 048 phase 5:
    // its narrow column lists change sets rather than paths, and the file rows are as wide
    // as the change set and wrap a long path rather than clip it.
    const worn = SOURCES.filter(({ text }) => /<PathLabel\b/.test(text)).map((s) => s.name);
    expect(worn.sort()).toEqual([
      "components/GitPanel.tsx",
      "surfaces/diagnostics/DebugSurface.tsx",
    ]);
  });
});
