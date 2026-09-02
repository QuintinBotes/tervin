/**
 * @vitest-environment jsdom
 *
 * The Bar, in the four states `Components.dc.html` draws it in.
 *
 * 0 of 5, 3 of 5, 5 of 5, and "no criteria written". The fourth is the one this component
 * exists to get right, and it is the one the design file itself draws as a track with a
 * label reading "no criteria", where the product's own rule says something stronger: the
 * absence is said in words and no track is drawn at all.
 *
 * **A progress bar whose denominator is not the criteria you wrote is on `CLAUDE.md`'s
 * list of instant rejects**, and `docs/INDICATION.md` argues the general case: a task's
 * progress is a count with no total, `TaskProgress` carries no `total` field, and no bar
 * can be drawn from it. This bar is the one exception in the product, and it earns it by
 * having a denominator a person typed. With nothing typed there is no denominator, so
 * there is no bar: the component draws no track at all, and says *no acceptance criteria
 * written* in its place. Not nothing, which is what this paragraph used to claim and what
 * the first test below has always disproved: a card with no meter and a card whose meter
 * has not loaded look identical, and an empty track at 0% is a picture of a measurement
 * that does not exist. The sentence is the honest third answer.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Bar } from "./Bar";

afterEach(cleanup);

/**
 * The Glow stylesheet, as text.
 *
 * The same two candidate roots `design/chrome.test.ts` and
 * `components/accessibility.dom.test.tsx` try, and for the same reason: jsdom rewrites
 * `import.meta.url`, and vitest's root is `ui/` while the command is normally run from the
 * repository root. Written out here rather than imported from a design test, because
 * importing a vitest file registers its suites inside this one.
 */
function glowCss(): string {
  for (const candidate of ["ui/src/design/glow/glow.css", "src/design/glow/glow.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`glow.css was not found from ${process.cwd()}`);
}

describe("the Glow bar", () => {
  it("says_no_acceptance_criteria_were_written_and_draws_no_track", () => {
    // Three claims and each is a different way the fourth state goes wrong. The words,
    // because a card with no meter and a card whose meter has not loaded look identical
    // without them. No track, because an empty one at 0% is a picture of a measurement
    // that does not exist. And no `title`, because there is nothing a tooltip could add to
    // a sentence already on screen, and a tooltip on plain text is a target nobody finds.
    const { container } = render(<Bar met={0} written={0} />);
    expect(container.querySelector(".glow-bar")).toBeNull();
    expect(container.querySelector('[role="progressbar"]')).toBeNull();

    const absent = container.querySelector(".glow-bar-absent")!;
    expect(absent.textContent).toBe("no acceptance criteria written");
    expect(absent.getAttribute("title")).toBeNull();
  });

  it("says_it_in_the_same_muted_mono_the_percentage_above_a_real_meter_is_set_in", () => {
    // The stylesheet's claim, read as text because jsdom resolves no `var()`. The two
    // occupy the same slot in a card and a reader's eye lands in the same place for both,
    // so a different face or rung would read as a different kind of statement rather than
    // as the absence of the one they expected.
    const rule = /\.glow-bar-absent\s*\{([^}]*)\}/.exec(glowCss())![1]!;
    expect(rule).toContain("font-family: var(--font-meta)");
    expect(rule).toContain("font-size: var(--text-meta)");
    expect(rule).toContain("color: var(--tervin-muted)");
  });

  it("draws_an_empty_track_at_zero_of_five_because_that_is_a_measurement", () => {
    // Nought met and five written is a fact about the work; nought written is the absence
    // of one. The two look almost the same on screen and are the whole distinction this
    // component makes, so both are asserted rather than only the interesting one.
    const { container } = render(<Bar met={0} written={5} />);
    expect(container.querySelector(".glow-bar")).toBeTruthy();
    expect(container.querySelector<HTMLElement>(".glow-bar-fill")!.style.width).toBe("0%");
    expect(container.querySelector(".glow-bar-label")!.textContent).toBe("0%");
  });

  it("fills_the_track_to_the_proportion_met_and_prints_it_as_a_percentage", () => {
    const { container } = render(<Bar met={3} written={5} />);
    expect(container.querySelector<HTMLElement>(".glow-bar-fill")!.style.width).toBe("60%");
    expect(container.querySelector(".glow-bar-label")!.textContent).toBe("60%");
  });

  it("fills_the_whole_track_when_every_criterion_is_met", () => {
    const { container } = render(<Bar met={5} written={5} />);
    expect(container.querySelector<HTMLElement>(".glow-bar-fill")!.style.width).toBe("100%");
    expect(container.querySelector(".glow-bar-label")!.textContent).toBe("100%");
  });

  it("says_the_count_in_words_so_the_percentage_is_never_the_only_statement", () => {
    // A percentage is a derived number and the two it came from are the ones somebody
    // acts on. The title carries them because the bar is 6px tall and has nowhere to write
    // them; a screen reader gets the same sentence through the progressbar's own name.
    const { container } = render(<Bar met={3} written={5} />);
    const bar = container.querySelector(".glow-bar")!;
    expect(bar.getAttribute("title")).toBe("3 of 5 acceptance criteria met");
    expect(bar.getAttribute("aria-label")).toBe("3 of 5 acceptance criteria met");
  });

  it("reports_itself_as_a_progressbar_with_the_denominator_a_person_wrote", () => {
    // `aria-valuemax` is the criteria count and not 100, which is the whole claim: the
    // scale is the one in the spec rather than an invented one.
    const { container } = render(<Bar met={3} written={5} />);
    const bar = container.querySelector(".glow-bar")!;
    expect(bar.getAttribute("role")).toBe("progressbar");
    expect(bar.getAttribute("aria-valuenow")).toBe("3");
    expect(bar.getAttribute("aria-valuemin")).toBe("0");
    expect(bar.getAttribute("aria-valuemax")).toBe("5");
  });

  it("rounds_a_percentage_rather_than_printing_a_number_nobody_can_read", () => {
    // 1 of 3 is 33.333…; the design's label column is 11.5px mono and a percentage with a
    // fraction in it is noise at that size. Rounding is a display decision and the ARIA
    // values above stay exact, so nothing that is read aloud is rounded.
    const { container } = render(<Bar met={1} written={3} />);
    expect(container.querySelector(".glow-bar-label")!.textContent).toBe("33%");
    expect(container.querySelector(".glow-bar")!.getAttribute("aria-valuenow")).toBe("1");
  });
});
