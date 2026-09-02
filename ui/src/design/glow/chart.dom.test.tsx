/**
 * @vitest-environment jsdom
 *
 * The Chart, in the three states `Components.dc.html` draws: *Line chart*, *Bar chart* and
 * *Empty series*.
 *
 * **The empty state is the one that carries a rule.** A flat line at zero and "nothing has
 * been reported" are two different facts about the world, and a picture that draws them the
 * same way is the interface claiming a measurement nobody took. The design's own sentence is
 * drawn instead, in a box the size of the chart it will be replaced by, so a surface does
 * not reflow the moment the first point arrives.
 *
 * **This is not the bar `docs/INDICATION.md` refuses.** §8 is about a picture of progress
 * over work in flight: somebody else's percentage in Tervin's voice, or a proportion with a
 * denominator nobody typed. Sixteen approvals against seven send-backs is a record of what
 * happened. Nothing here carries `role="progressbar"` or `aria-valuenow`, which is what that
 * scan looks for, and the count is written as text beside every bar so the length is never
 * the only statement.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Chart, type ChartBar } from "./Chart";
import { path } from "./sparkline-path";

afterEach(cleanup);

/**
 * The Glow stylesheet, as text.
 *
 * The same two candidate roots `design/chrome.test.ts` tries, and for the same reason:
 * jsdom rewrites `import.meta.url`, and vitest's root is `ui/` while the command is
 * normally run from the repository root. Written out here rather than imported from a
 * design test, because importing a vitest file registers its suites inside this one.
 */
function glowCss(): string {
  for (const candidate of ["ui/src/design/glow/glow.css", "src/design/glow/glow.css"]) {
    const path_ = resolve(process.cwd(), candidate);
    if (existsSync(path_)) return readFileSync(path_, "utf8");
  }
  throw new Error(`glow.css was not found from ${process.cwd()}`);
}

/** One rule's declarations, by exact selector. */
function rule(selector: string): string {
  const found = new RegExp(
    `(?:^|\\n)${selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*\\{([^}]*)\\}`,
  ).exec(glowCss());
  if (!found) throw new Error(`glow.css has no rule for \`${selector}\``);
  return found[1]!.replace(/\s+/g, " ").trim();
}

/** The design file's own twelve-point sample. */
const SP = [0.4, 0.62, 0.35, 0.7, 0.5, 0.78, 0.44, 0.66, 0.52, 0.82, 0.6, 0.74];

/** The design's own three review outcomes. */
const BARS: ChartBar[] = [
  { label: "Approved", count: "16", proportion: 0.64, tone: "green" },
  { label: "Sent back", count: "7", proportion: 0.28, tone: "amber" },
  { label: "Rejected", count: "2", proportion: 0.08, tone: "red" },
];

describe("the Glow chart", () => {
  it("says_what_is_being_counted_and_over_what_on_the_chart_itself", () => {
    // A chart whose unit lives in a caption elsewhere is one that gets screenshotted without
    // it and then argued about.
    const { container } = render(
      <Chart kind="line" unit="Cost per day, USD" range="last 12 days" series={SP} />,
    );
    const head = container.querySelector(".glow-chart-head")!;
    expect(head.textContent).toBe("Cost per day, USDlast 12 days");
    expect(container.querySelector(".glow-chart-range")!.textContent).toBe("last 12 days");
  });

  it("draws_the_line_through_the_design_files_own_arithmetic", () => {
    // One function draws every series in this product, at 88 by 26 in a card and at 300 by
    // 100 here, so a chart and the sparkline of the same numbers cannot disagree about their
    // shape.
    const { container } = render(
      <Chart kind="line" unit="Cost per day, USD" range="last 12 days" series={SP} />,
    );
    const svg = container.querySelector("svg.glow-chart-line")!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 300 100");
    expect(container.querySelector(".glow-chart-stroke")!.getAttribute("d")).toBe(
      path(SP, 300, 100),
    );
    // The area first, so the stroke sits over its own fill rather than under it.
    const paths = [...svg.querySelectorAll("path")].map((el) => el.getAttribute("class"));
    expect(paths).toEqual(["glow-chart-area", "glow-chart-stroke"]);
  });

  it("draws_three_unlabelled_grid_rules_to_make_a_slope_readable", () => {
    // Quarters, and unlabelled on purpose: they are there so a rise can be judged, and four
    // numbers on a 100px strip would be four numbers nobody can read. The unit and the range
    // in the header are what say what the picture is about.
    const { container } = render(
      <Chart kind="line" unit="Cost per day, USD" range="last 12 days" series={SP} />,
    );
    expect(
      [...container.querySelectorAll(".glow-chart-grid")].map((el) => el.getAttribute("y1")),
    ).toEqual(["25", "50", "75"]);
  });

  it("names_the_picture_by_what_it_is_of_rather_than_reading_out_its_coordinates", () => {
    const { container } = render(
      <Chart kind="line" unit="Cost per day, USD" range="last 12 days" series={SP} />,
    );
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("role")).toBe("img");
    expect(svg.getAttribute("aria-label")).toBe("Cost per day, USD, last 12 days");
  });

  it("says_no_data_yet_where_a_series_has_not_started", () => {
    const { container } = render(
      <Chart kind="line" unit="Tokens per run" range="last 20 runs" series={null} />,
    );
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector(".glow-chart-absent")!.textContent).toBe(
      "No data yet. This series starts once a runtime reports it.",
    );
    // And the unit and range stay: a chart that has not started is still a chart of
    // something, and hiding what it will be leaves an anonymous box.
    expect(container.querySelector(".glow-chart-head")!.textContent).toBe(
      "Tokens per runlast 20 runs",
    );
  });

  it("says_it_for_a_one_point_series_as_well_because_one_reading_draws_nothing", () => {
    // `sparkline-path.ts` divides by `n - 1`, so a single point produces `M NaN NaN`: a path
    // that draws nothing while looking like it drew something. The words are the honest
    // answer to both cases.
    const { container } = render(
      <Chart kind="line" unit="Tokens per run" range="last 20 runs" series={[0.5]} />,
    );
    expect(container.querySelector("svg")).toBeNull();
    expect(container.querySelector(".glow-chart-absent")).toBeTruthy();
  });

  it("keeps_the_absent_box_the_size_of_the_chart_that_will_replace_it", () => {
    // A one-line sentence where a chart will be is a surface that reflows the moment the
    // first point arrives, which moves everything under it while somebody is reading.
    expect(rule(".glow-chart-absent")).toContain("height: 120px");
  });

  it("draws_a_bar_row_per_outcome_with_its_count_as_text_beside_it", () => {
    // A length is a comparison and a number is a fact, and a reader acting on one of these
    // needs the fact. The bar is what makes three rows comparable at a glance.
    const { container } = render(
      <Chart kind="bar" unit="Review outcomes" range="last 30 days" bars={BARS} />,
    );
    expect([...container.querySelectorAll(".glow-chart-row")].map((el) => el.textContent)).toEqual([
      "Approved16",
      "Sent back7",
      "Rejected2",
    ]);
    expect(
      [...container.querySelectorAll<HTMLElement>(".glow-chart-bar-fill")].map(
        (el) => el.style.width,
      ),
    ).toEqual(["64%", "28%", "8%"]);
  });

  it("takes_each_bars_colour_from_a_class_rather_than_from_a_value", () => {
    const { container } = render(
      <Chart kind="bar" unit="Review outcomes" range="last 30 days" bars={BARS} />,
    );
    expect(
      [...container.querySelectorAll(".glow-chart-bar-fill")].map((el) => el.className),
    ).toEqual([
      "glow-chart-bar-fill is-green",
      "glow-chart-bar-fill is-amber",
      "glow-chart-bar-fill is-red",
    ]);
    expect(rule(".glow-chart-bar-fill.is-green")).toContain("--bar-ink: var(--tervin-green)");
  });

  it("says_no_data_yet_for_a_bar_chart_with_no_rows", () => {
    const { container } = render(
      <Chart kind="bar" unit="Review outcomes" range="last 30 days" bars={[]} />,
    );
    expect(container.querySelector(".glow-chart-bar")).toBeNull();
    expect(container.querySelector(".glow-chart-absent")).toBeTruthy();
  });

  it("is_not_the_progress_bar_indication_md_refuses_and_carries_none_of_its_marks", () => {
    // §8's scan looks for `role="progressbar"`, `<progress>`, `<meter>` and `aria-valuenow`,
    // because those are how a picture of remaining work is built. Every value here was
    // reported by something and the axis is the range of what was reported, so none of them
    // is here and the file is not in that scan's exemption.
    const { container } = render(
      <Chart kind="bar" unit="Review outcomes" range="last 30 days" bars={BARS} />,
    );
    expect(container.querySelector('[role="progressbar"]')).toBeNull();
    expect(container.querySelector("[aria-valuenow]")).toBeNull();
    expect(container.querySelector("progress, meter")).toBeNull();
  });
});
