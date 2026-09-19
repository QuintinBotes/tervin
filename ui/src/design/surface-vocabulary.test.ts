/**
 * @vitest-environment jsdom
 *
 * The two components of the v2 surface vocabulary that Specs still reads.
 *
 * This file covered six. Phase 2c re-composed seven surfaces out of `design/glow/`, and
 * `FilterChip`, `DataTable`, `DataRow`, `Cell` and `NoticeStrip` lost their last readers
 * with the components that drew them; 2c's retirement task deleted all five with their
 * stylesheet rules, and the claims went to the Glow primitives that replaced them.
 * `chip.dom.test.tsx` holds a filter chip saying which way it is pressed,
 * `table.dom.test.tsx` holds a real `<table>` with a row that is operable only where the
 * caller gave it something to do, and `docs/COMPONENTS.md` records the rest.
 *
 * Two halves, and they answer different questions. The stylesheet half is
 * `components.test.ts`'s: every number in `docs/COMPONENTS.md` read back out of
 * `base.css`, so the document and the product cannot drift apart. The mounted half is the
 * one this vocabulary needs and the older components did not, because a run row carries
 * two rules about *behaviour* rather than about pixels, and a rule about behaviour is not
 * visible in a declaration:
 *
 * - a run's state is a word and not only the colour of its seam,
 * - a percentage a program stated is text and never a filled track.
 *
 * Each of those is a thing somebody could remove without changing a single value in the
 * stylesheet, which is why they are asserted against rendered markup.
 *
 * **The seam's motion is asserted as an absence**, which is the one claim here that would
 * otherwise be a comment. The redesign specifies a stripe scrolling forever beside a
 * running run; this product de-animated its waiting dot rather than draw one, and the
 * seam follows it. The v3 motion table allows a loop, so the general ban `motion.test.ts`
 * used to hold is gone: what it holds now is that a loop runs between 1s and 2s and only
 * under a live-state selector. `.run-seam-running` is neither of those things, so a
 * scrolling stripe still cannot arrive by that route, and a `.run-seam` given a
 * non-looping animation would pass there and is refused here.
 */

import { createElement as h } from "react";
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { RunRow, SurfaceHeader } from "../surfaces/specs/Surface";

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

afterEach(cleanup);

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

  it("draws_three_elements_and_names_the_surface_in_the_document_outline", () => {
    const { container } = render(
      h(SurfaceHeader, {
        kicker: "ledger",
        title: "Everything that ran",
        line: "One command or one agent turn, each row sealing the one before it.",
      }),
    );
    const heading = container.querySelector("h2.surface-title");
    expect(heading?.textContent).toBe("Everything that ran");
    expect(container.querySelector(".label")?.textContent).toBe("ledger");
    expect(container.querySelector(".surface-line")?.textContent).toContain("sealing the one");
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

  it("wraps_the_detail_only_when_there_is_one_so_an_empty_row_takes_no_gap", () => {
    const bare = render(
      h(RunRow, {
        command: "ls",
        actor: "You",
        gate: "can be stopped",
        state: "exit 0",
      }),
    );
    expect(bare.container.querySelector(".run-detail")).toBeNull();
    cleanup();

    const detailed = render(
      h(RunRow, {
        command: "cargo test --workspace",
        actor: "You",
        gate: "can be stopped",
        state: "failed",
        children: h("p", null, "Runs the crate's tests. Nothing here writes outside target/."),
      }),
    );
    const detail = detailed.container.querySelector(".run-detail");
    expect(detail?.textContent).toContain("Nothing here writes outside");
    // Inside the grid, not beside it: a detail placed outside `.run-body` would start at
    // the seam rather than at the command.
    expect(detail?.parentElement?.className).toBe("run-body");
  });

  it("says_the_state_in_a_word_and_the_percentage_as_a_number", () => {
    const { container } = render(
      h(RunRow, {
        command: "cargo test --workspace",
        actor: "Claude Code",
        gate: "can be stopped",
        state: "running",
        stateTone: "teal",
        percent: "68%",
        running: true,
      }),
    );

    expect(container.querySelector(".run-word")?.textContent).toBe("running");
    expect(container.textContent).toContain("68%");
    expect(container.textContent).toContain("can be stopped");
    expect(container.textContent).toContain("Claude Code");
    // No track behind the number, by any of the three routes something could draw one.
    expect(container.querySelector("progress")).toBeNull();
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    expect(container.innerHTML).not.toMatch(/width:\s*68%/);
    // And the seam is reinforcement rather than the only copy of the state.
    expect(container.querySelector(".run-seam-running")?.getAttribute("aria-hidden")).toBe("true");
  });

  it("draws_no_seal_for_a_run_that_has_not_been_sealed", () => {
    // An open run has no seal, and an empty one drawn anyway would be a claim about the
    // record. The absence is the honest rendering.
    const { container } = render(
      h(RunRow, {
        command: "pnpm exec vitest run",
        actor: "You",
        gate: "not known",
        state: "running",
      }),
    );
    expect(container.textContent).not.toContain("seal");
  });
});

describe("the two rungs inside an empty state", () => {
  it("gives_the_sentence_the_page_ink_and_the_way_out_the_muted_one", () => {
    expect(declaration(".empty-lead", "font-size")).toBe("var(--text-title)");
    expect(declaration(".empty-lead", "color")).toBe("var(--tervin-ink)");
    expect(declaration(".empty-way", "font-size")).toBe("var(--text-control)");
    expect(declaration(".empty-way", "color")).toBe("var(--tervin-muted)");
  });

  it("stays_two_rungs_rather_than_becoming_a_component_that_hides_sixty_sentences", () => {
    // `components/empty.dom.test.tsx` enumerates every empty state in the product by
    // scanning the sources for `<div className="empty">` and matching the prose inside it
    // against a recorded fragment. A component taking the sentence as a prop would leave
    // one site where there are sixty and nothing would fail to say so. So the empty state
    // is two class names and the sentences stay literal at their call sites.
    expect(existsSync(resolve(HERE, "..", "surfaces", "specs", "Surface.tsx"))).toBe(true);
    const surface = readFileSync(
      resolve(HERE, "..", "surfaces", "specs", "Surface.tsx"),
      "utf8",
    );
    expect(surface).not.toMatch(/className="empty/);
  });
});
