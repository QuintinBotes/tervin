/**
 * @vitest-environment jsdom
 *
 * The StatChip, as the design prompt's 6.3 specifies the Board's stats strip.
 *
 * *Chips 96px tall, 240px minimum, flex-wrap. Each: a 40px circular badge tinted to the
 * chip's colour that glows only while its count is live, a 24px/600 tabular number, a 12px
 * muted label, and a 60 by 24 sparkline at the right edge.*
 *
 * **The clause that carries a decision is "glows only while its count is live".** Three
 * glow tokens exist because the design blooms three states, and all three are things
 * happening now. A green count is a record of something finished; a grey one counts nothing
 * in particular. Neither can be live, and that is said in the type rather than left as a
 * tone with no rule to reach, which is what the last test here asserts by reading the
 * stylesheet: there are three live badge rules and no more.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { StatChip } from "./StatChip";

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
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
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

/**
 * A stand-in for whatever glyph a caller passes, so these tests assert the slot rather
 * than one surface's choice of icon. `icons.tsx` draws every real one the same way: a
 * stroked `<svg>` in `currentColor`.
 */
function Glyph() {
  return <svg viewBox="0 0 24 24" width={18} height={18} aria-hidden="true" />;
}

/** The design's own twelve-point sample, so the sparkline is a real one. */
const SERIES = [0.4, 0.62, 0.35, 0.7, 0.5, 0.78, 0.44, 0.66, 0.52, 0.82, 0.6, 0.74];

describe("the Glow stat chip", () => {
  it("draws_the_count_the_label_and_the_tone_it_was_given", () => {
    const { container } = render(
      <StatChip tone="cyan" value="12" label="Agents active" series={SERIES} icon={<Glyph />} />,
    );
    expect(container.querySelector(".glow-stat")!.className).toContain("is-cyan");
    expect(container.querySelector(".glow-stat-value")!.textContent).toBe("12");
    expect(container.querySelector(".glow-stat-label")!.textContent).toBe("Agents active");
  });

  it("puts_the_glyph_in_the_disc_and_the_figure_beside_it_over_its_label", () => {
    // **This test used to assert the opposite and the reason it did no longer holds.** It
    // read `keeps_the_count_inside_the_badge_so_the_disc_is_a_colour_on_a_number`, on the
    // argument that a glyph in the disc would be decoration on a figure that already said
    // everything. What that missed is arithmetic: the figure is 24px and the disc is 40, so
    // a three-digit count is about 43px wide and clipped its own leading digit. The mockup
    // stacks the figure over the label beside the disc at line 120, and `CLAUDE.md` admits a
    // tinted stat-chip badge by name in the same sentence that rejects decoration.
    const { container } = render(
      <StatChip tone="green" value="100" label="Specs approved" icon={<Glyph />} />,
    );
    const badge = container.querySelector(".glow-stat-badge")!;
    expect(badge.querySelector("svg")).not.toBeNull();
    expect(badge.querySelector(".glow-stat-value")).toBeNull();
    // And it is not announced, because the label is the same fact in words.
    expect(badge.getAttribute("aria-hidden")).toBe("true");
    const figures = container.querySelector(".glow-stat-figures")!;
    expect(figures.querySelector(".glow-stat-value")!.textContent).toBe("100");
    expect(figures.querySelector(".glow-stat-label")!.textContent).toBe("Specs approved");
  });

  it("glows_only_while_the_count_is_live", () => {
    const still = render(<StatChip tone="amber" value="3" label="Blocked" icon={<Glyph />} />);
    expect(still.container.querySelector(".glow-stat-badge")!.hasAttribute("data-live")).toBe(
      false,
    );
    cleanup();

    const live = render(<StatChip tone="amber" value="3" label="Blocked" live icon={<Glyph />} />);
    expect(live.container.querySelector(".glow-stat-badge")!.hasAttribute("data-live")).toBe(true);
  });

  it("draws_the_sparkline_where_a_series_was_reported_and_the_words_where_none_was", () => {
    // Two different facts about the world: a runtime that reported nothing and a runtime
    // that reported zeroes. A flat line for both would be the interface claiming a
    // measurement nobody took.
    const drawn = render(<StatChip tone="cyan" value="12" label="Agents active" series={SERIES} icon={<Glyph />} />);
    const svg = drawn.container.querySelector('svg[data-slot="sparkline"]')!;
    expect(svg.getAttribute("viewBox")).toBe("0 0 60 24");
    cleanup();

    const absent = render(<StatChip tone="cyan" value="12" label="Agents active" series={null} icon={<Glyph />} />);
    // The chip's own glyph is an `<svg>` too, so the question is about the slot rather
    // than about the document: no sparkline was drawn there.
    expect(absent.container.querySelector('svg[data-slot="sparkline"]')).toBeNull();
    expect(absent.container.querySelector('[data-slot="sparkline-absent"]')!.textContent).toBe(
      "no tokens reported",
    );
  });

  it("draws_no_sparkline_slot_at_all_where_the_caller_offered_no_series", () => {
    // `null` is "this runtime reported nothing", which is worth saying. An absent prop is
    // "this chip does not have a history", which is worth nothing at all, and the two must
    // not draw the same thing.
    const { container } = render(<StatChip tone="neutral" value="4m 12s" label="Cycle time" icon={<Glyph />} />);
    expect(container.querySelector(".glow-stat-spark")).toBeNull();
    expect(container.querySelector('[data-slot="sparkline-absent"]')).toBeNull();
  });

  it("draws_the_chip_the_badge_and_the_figure_at_the_designs_numbers", () => {
    // 96 tall and 240 at the least, neither of them a control height and neither close to
    // the scale's range; the badge reads `--glow-badge-h`, which is named once because a
    // 40px disc is not a rung; and the figure is 24/600 tabular so a count going from 9 to
    // 10 does not move the label under it.
    const chip = rule(".glow-stat");
    expect(chip).toContain("height: 96px");
    expect(chip).toContain("min-width: 240px");
    const badge = rule(".glow-stat-badge");
    expect(badge).toContain("width: var(--glow-badge-h)");
    expect(badge).toContain("height: var(--glow-badge-h)");
    expect(badge).toContain("border-radius: 50%");
    const value = rule(".glow-stat-value");
    expect(value).toContain("font-size: 24px");
    expect(value).toContain("font-weight: 600");
    expect(value).toContain("font-variant-numeric: tabular-nums");
    // The interface face and the mockup's own tracking, which is the pair `.surface-title`
    // takes: no `font-family` at all on line 120, and -0.02em on both of the two largest
    // sizes a surface draws.
    expect(value).not.toContain("font-family");
    expect(value).toContain("letter-spacing: -0.02em");
    expect(rule(".glow-stat-label")).toContain("font-size: var(--text-secondary)");
    // The rest of line 118, which this chip did not have: the panel's corner rather than
    // the card's, 14 over 16 of padding, the first elevation rung and the glass blur.
    expect(chip).toContain("border-radius: var(--radius-panel)");
    expect(chip).toContain("padding: var(--dc-5) var(--sp-7)");
    expect(chip).toContain("box-shadow: var(--tervin-elevation-1)");
    expect(chip).toContain("backdrop-filter: var(--tervin-glass-blur)");
  });

  it("has_a_glow_rule_for_exactly_the_three_tones_that_have_a_glow_token", () => {
    // The type refuses `live` on the other two, and this is the other half of that claim:
    // the stylesheet has three live-badge rules, so a fourth tone added with a glow would
    // have to invent a token, and a `live` that reached a tone with no rule would be a
    // component saying something is happening with nothing on screen to show for it.
    const live = [...glowCss().matchAll(/\.glow-stat\.is-([a-z]+) \.glow-stat-badge\[data-live\]/g)];
    expect(live.map((match) => match[1])).toEqual(["cyan", "amber", "violet"]);
    expect(rule(".glow-stat.is-cyan .glow-stat-badge[data-live]")).toContain(
      "var(--tervin-glow-cyan)",
    );
  });
});
