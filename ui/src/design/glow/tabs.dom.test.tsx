/**
 * @vitest-environment jsdom
 *
 * The Tabs, as `Components.dc.html`'s *Changes · Graph · Conflicts · Blame* strip.
 *
 * **The underline is one element that slides, where the design draws one per tab that
 * fades.** That is the brief's own change and it is the right one for what a tab strip
 * says: a bar travelling from *Changes* to *Graph* says one replaced the other, where two
 * bars crossfading says the first stopped and the second started. What it costs is a
 * measurement, since no CSS knows how wide a word is, so the assertions here are about the
 * structure that measurement needs rather than about the pixels it produces: jsdom lays
 * nothing out and every `offsetWidth` in it is zero.
 *
 * The one structural claim that is load-bearing is the *order*: the bar is the last child
 * of the strip, because the rule that paints it is
 * `.glow-tab[aria-selected="true"] ~ .glow-tabs-underline` and a sibling combinator only
 * looks forwards. Move the bar first and the gradient silently stops being drawn, with
 * nothing in the component to show for it.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Tabs, type TabItem } from "./Tabs";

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

const ITEMS: TabItem[] = [
  { id: "changes", label: "Changes" },
  { id: "graph", label: "Graph" },
  { id: "conflicts", label: "Conflicts", badge: 4 },
  { id: "blame", label: "Blame" },
];

describe("the Glow tabs", () => {
  it("is_a_tablist_with_one_tab_per_item_in_order", () => {
    const { container } = render(<Tabs items={ITEMS} value="changes" onChange={() => {}} />);
    expect(container.querySelector('[role="tablist"]')).toBeTruthy();
    expect([...container.querySelectorAll('[role="tab"]')].map((el) => el.textContent)).toEqual([
      "Changes",
      "Graph",
      "Conflicts4",
      "Blame",
    ]);
  });

  it("marks_exactly_one_tab_selected_and_says_so_with_the_attribute_the_rule_reads", () => {
    const { container } = render(<Tabs items={ITEMS} value="graph" onChange={() => {}} />);
    const selected = [...container.querySelectorAll('[role="tab"]')].filter(
      (el) => el.getAttribute("aria-selected") === "true",
    );
    expect(selected).toHaveLength(1);
    expect(selected[0]!.textContent).toBe("Graph");
  });

  it("puts_the_underline_last_so_the_rule_that_paints_it_can_reach_it", () => {
    // The gradient is allowed only under a live-state selector, and the one that fits is
    // `[aria-selected="true"]` on the tab. A sibling combinator only looks forwards, so the
    // bar being last is what makes the rule work at all; moved first, the gradient silently
    // stops being drawn and nothing in the component changes.
    const { container } = render(<Tabs items={ITEMS} value="changes" onChange={() => {}} />);
    const strip = container.querySelector(".glow-tabs")!;
    expect(strip.lastElementChild!.className).toContain("glow-tabs-underline");
    expect(rule('.glow-tab[aria-selected="true"] ~ .glow-tabs-underline')).toContain(
      "background: var(--tervin-gradient)",
    );
  });

  it("draws_a_badge_only_where_the_caller_gave_it_a_count", () => {
    const { container } = render(<Tabs items={ITEMS} value="changes" onChange={() => {}} />);
    const badges = [...container.querySelectorAll(".glow-tab-badge")];
    expect(badges.map((el) => el.textContent)).toEqual(["4"]);
    // Neutral rather than the rail's amber: a rail badge means *there is something here for
    // you*, and "4 conflicts" on a tab means the tab has four things in it.
    expect(rule(".glow-tab-badge")).toContain("color: var(--tervin-muted)");
  });

  it("reports_the_tab_that_was_pressed", () => {
    const onChange = vi.fn();
    const { container } = render(<Tabs items={ITEMS} value="changes" onChange={onChange} />);
    fireEvent.click([...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')][2]!);
    expect(onChange).toHaveBeenCalledWith("conflicts");
  });

  it("is_one_tab_stop_with_the_arrows_moving_inside_it", () => {
    // The tablist pattern: Tab reaches the chosen tab and the arrows move within, which is
    // what a screen reader user expects and what a row of buttons gets wrong in both
    // directions.
    const { container } = render(<Tabs items={ITEMS} value="graph" onChange={() => {}} />);
    expect(
      [...container.querySelectorAll('[role="tab"]')].map((el) => el.getAttribute("tabindex")),
    ).toEqual(["-1", "0", "-1", "-1"]);
  });

  it("moves_between_tabs_with_the_arrows_and_wraps_at_both_ends", () => {
    // A right arrow on the last tab going nowhere is the one behaviour a reader reports as
    // the control being broken.
    const onChange = vi.fn();
    const { container } = render(<Tabs items={ITEMS} value="blame" onChange={onChange} />);
    const list = container.querySelector('[role="tablist"]')!;

    fireEvent.keyDown(list, { key: "ArrowRight" });
    expect(onChange).toHaveBeenLastCalledWith("changes");

    cleanup();
    const second = render(<Tabs items={ITEMS} value="changes" onChange={onChange} />);
    fireEvent.keyDown(second.container.querySelector('[role="tablist"]')!, { key: "ArrowLeft" });
    expect(onChange).toHaveBeenLastCalledWith("blame");
  });

  it("takes_the_keyboard_with_the_selection_when_an_arrow_moves_it", () => {
    // Under roving tabindex the tab that was current becomes `tabIndex -1` the moment the
    // selection moves, so a strip that changed the selection and left focus behind would
    // park the keyboard on an element that is no longer a stop. Asserted through a
    // controlled re-render, which is how a caller actually drives this.
    let value = "changes";
    const onChange = vi.fn((id: string) => {
      value = id;
    });
    const { container, rerender } = render(
      <Tabs items={ITEMS} value={value} onChange={onChange} />,
    );
    const at = (id: string) => container.querySelector<HTMLElement>(`[data-tab="${id}"]`)!;
    at("changes").focus();

    fireEvent.keyDown(container.querySelector('[role="tablist"]')!, { key: "ArrowRight" });
    expect(onChange).toHaveBeenCalledWith("graph");
    rerender(<Tabs items={ITEMS} value={value} onChange={onChange} />);

    expect(document.activeElement).toBe(at("graph"));
    expect(at("graph").getAttribute("tabindex")).toBe("0");
    expect(at("changes").getAttribute("tabindex")).toBe("-1");
  });

  it("draws_the_strip_at_the_designs_rung_padding_and_underline_geometry", () => {
    // jsdom lays nothing out, so the four numbers the design pins are read off the
    // stylesheet: a 32px tab with 16px of padding, a 2px bar 4px below it, and the slide
    // timed at `--motion-underline`, which is the rung the table names for exactly this.
    const tab = rule(".glow-tab");
    expect(tab).toContain("height: var(--h-32)");
    expect(tab).toContain("padding: 0 var(--sp-7)");
    const bar = rule(".glow-tabs-underline");
    expect(bar).toContain("height: 2px");
    expect(bar).toContain("bottom: -4px");
    expect(bar).toContain("transition: transform var(--motion-underline)");
  });

  it("writes_the_underlines_box_from_the_selected_tab_rather_than_from_a_fixed_width", () => {
    // jsdom returns zero for every `offsetWidth`, so what can be checked is that the
    // component wrote a box at all and that it came from a measurement: a strip of
    // equal-width tabs is not what the design draws, and a bar sized in `1fr` would look
    // right on four labels of the same length and wrong on *Changes* beside *Blame*.
    const { container } = render(<Tabs items={ITEMS} value="graph" onChange={() => {}} />);
    const bar = container.querySelector<HTMLElement>(".glow-tabs-underline")!;
    expect(bar.style.width).toBe("0px");
    expect(bar.style.transform).toBe("translateX(0px)");
  });
});
