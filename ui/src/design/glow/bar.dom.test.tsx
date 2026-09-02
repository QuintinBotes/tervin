/**
 * @vitest-environment jsdom
 *
 * The Bar, in the four states `Components.dc.html` draws it in.
 *
 * 0 of 5, 3 of 5, 5 of 5, and "no criteria written". The fourth is the one this component
 * exists to get right, and it is the one the design file itself draws as a track with a
 * label reading "no criteria", where the product's own rule says something stronger.
 *
 * **A progress bar whose denominator is not the criteria you wrote is on `CLAUDE.md`'s
 * list of instant rejects**, and `docs/INDICATION.md` argues the general case: a task's
 * progress is a count with no total, `TaskProgress` carries no `total` field, and no bar
 * can be drawn from it. This bar is the one exception in the product, and it earns it by
 * having a denominator a person typed. With nothing typed there is no denominator, so
 * there is no bar: the component renders nothing at all rather than an empty track, which
 * would be a picture of a measurement that does not exist.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { Bar } from "./Bar";

afterEach(cleanup);

describe("the Glow bar", () => {
  it("renders_nothing_at_all_when_no_criteria_were_written", () => {
    const { container } = render(<Bar met={0} written={0} />);
    expect(container.innerHTML).toBe("");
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
