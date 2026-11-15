/**
 * The v2 surface vocabulary's stylesheet rules, which stay until phase 8 deletes `base.css`.
 *
 * `Surface.tsx` (`SurfaceHeader` and `RunRow`) went in spec 048 phase 7, when Specs, its
 * last reader, was drawn on the stock components. The mounted tests went with it:
 * the header's three elements and heading level, the run row's empty-detail wrapper, its
 * state word and unbarred percentage, and the unsealed run drawing no seal. The state
 * word claim is held by `specs.document.dom.test.tsx`
 * (`says_skipped_rather_than_drawing_a_line_through_it_and_stopping`,
 * `keeps_the_green_for_the_gate_tervin_actually_held`); the no-bar claim by
 * `specs.files.dom.test.tsx` (`counts_criteria_as_a_fraction_of_what_somebody_wrote_and_draws_no_bar_from_it`).
 * What is left reads `base.css` only, and goes with it.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));

/** The shipped stylesheet, with its comments blanked so prose cannot answer a scan. */
const CSS = readFileSync(join(HERE, "base.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, (m) =>
  m.replace(/[^\n]/g, " "),
);

/** The body of the one rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const found = [...CSS.matchAll(/([^{}]*)\{([^{}]*)\}/g)].filter(
    ([, sel]) => sel!.trim().replace(/\s+/g, " ") === selector,
  );
  expect(found, `base.css has no rule for \`${selector}\``).toHaveLength(1);
  return found[0]![2]!;
}

/** One declaration out of a rule body, whitespace collapsed. */
function declaration(selector: string, property: string): string | null {
  const match = new RegExp(`(?<![-A-Za-z])${property}\\s*:([^;]*)`).exec(rule(selector));
  return match ? match[1]!.trim().replace(/\s+/g, " ") : null;
}

/** A `--name: value` pair from `:root`. */
function token(name: string): string {
  const match = new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(CSS);
  expect(match, `base.css defines no ${name}`).not.toBeNull();
  return match![1]!.trim();
}

describe("the surface header, which is identical on all eight", () => {
  it("draws_the_title_at_the_rung_the_redesign_adds_rather_than_at_the_dialog_rung", () => {
    // 22 is a rung of its own and not `--text-title` moved: that one is 16 and its
    // readers are a dialog's heading and two pickers' query lines, which stay where they
    // are. Both halves are asserted, because the failure this prevents is somebody
    // "tidying" the two into one and taking every dialog heading up to 22 with them.
    expect(token("--text-surface")).toBe("22px");
    expect(token("--text-title")).toBe("16px");
    expect(declaration(".surface-title", "font-size")).toBe("var(--text-surface)");
    // 600 with the Glow scale, from the 500 it shipped at: the largest text on the page
    // was no heavier than the body under it, which reads as a caption that happens to be
    // big. Weight 500 keeps its bundled face: the Glow library's control labels are set at
    // it and so is the keyboard reference's own heading, so `fonts.test.ts` is unmoved by
    // this, and that file derives both sets rather than counting readers here.
    // `.wordmark` was the third reader and has left, because the wordmark is an image now.
    expect(declaration(".surface-title", "font-weight")).toBe("600");
    // **-0.02em, where this used to assert no tracking at all.** The argument for none was
    // that at 22px the size already does the work -0.01em does at 16, and that a second
    // adjustment would be a value nobody could see chosen. `Tervin.dc.html` tracks exactly
    // the two largest sizes it draws on a surface, the 22px heading at line 104 and the
    // 24px stat figure at line 120, and tracks both at -0.02em. The value turned out to be
    // visible as its absence rather than invisible as a choice.
    expect(declaration(".surface-title", "letter-spacing")).toBe("-0.02em");
  });

  it("gives_the_one_line_of_explanation_a_measure_and_the_kicker_no_rule_of_its_own", () => {
    expect(declaration(".surface-line", "max-width")).toBe("76ch");
    expect(declaration(".surface-line", "font-size")).toBe("var(--text-control)");
    // The kicker is `.label`, the section-label role the rest of the product already
    // wears. A second rule holding the same five declarations is the drift this
    // stylesheet spends most of its length undoing.
    expect(CSS).not.toMatch(/\.surface-kicker\s*[,{]/);
  });
});

describe("the run row", () => {
  it("holds_the_seam_still_because_a_looping_animation_is_an_instant_reject", () => {
    // The redesign's `sl .8s linear infinite` against docs/DESIGN.md's rejection of
    // looping animation, resolved in favour of the document — and the same way the
    // waiting dot was resolved, which is the precedent rather than a fresh argument.
    for (const selector of [".run-seam", ".run-seam-running"]) {
      expect(declaration(selector, "animation")).toBeNull();
      expect(declaration(selector, "background-image")).toBeNull();
    }
    expect(declaration(".run-seam", "width")).toBe("2px");
    // Half its own width, which rounds the ends rather than putting a corner on a box.
    // It is `.dot`'s `50%` at a different aspect and is not a rung on the radius scale.
    expect(declaration(".run-seam", "border-radius")).toBe("2px");
    expect(declaration(".run-seam-running", "background")).toBe("var(--tervin-accent)");
  });

  it("lines_the_second_line_up_with_the_command_without_measuring_the_terminals_face", () => {
    // The reference build writes `margin-left: 23px` there, which is one advance in the
    // mono face plus a gap — and `--font-mono` is the terminal's face and a user setting,
    // so the number is right for whoever measured it and wrong for everybody who changes
    // their font. A grid track sized `auto` measures the glyph at render instead.
    expect(declaration(".run-body", "grid-template-columns")).toBe("auto minmax(0, 1fr)");
    expect(declaration(".run-glyph", "grid-column")).toBe("1");
    expect(declaration(".run-sub", "grid-column")).toBe("2");
    expect(CSS).not.toMatch(/\n\.run-sub\s*\{[^}]*margin-left/);
    // And the detail with them. This is the half a reader would not think to check: the
    // glyph is locked to column one and the two lines above are locked to column two, so
    // an *unplaced* child arriving after them is auto-placed at the start of the next row
    // — column one, in the track sized to fit one character — where it would both
    // misalign and stretch the track the grid exists to keep narrow.
    expect(declaration(".run-detail", "grid-column")).toBe("2");
  });
});

describe("the two rungs inside an empty state", () => {
  it("gives_the_sentence_the_page_ink_and_the_way_out_the_muted_one", () => {
    expect(declaration(".empty-lead", "font-size")).toBe("var(--text-title)");
    expect(declaration(".empty-lead", "color")).toBe("var(--tervin-ink)");
    expect(declaration(".empty-way", "font-size")).toBe("var(--text-control)");
    expect(declaration(".empty-way", "color")).toBe("var(--tervin-muted)");
  });
});
