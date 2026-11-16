/**
 * @vitest-environment jsdom
 *
 * The Rail, in the three states `Components.dc.html` draws: *Rail, inactive and active* and
 * *Rail, expanded with a badge*.
 *
 * **The label leaving the tree is the assertion worth reading.** A `<span>` hidden by width
 * is still in the accessibility tree and still announced, so a collapsed rail built that way
 * reads every surface name twice: once from the button's own label and once from text
 * nobody can see. The button keeps its `aria-label` in both widths, which is what makes the
 * collapsed form answerable at all, and the visible text is only there when there is room
 * for it.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Rail, type RailItem } from "./Rail";
import { IconAgents, IconBoard, IconOverview } from "./icons";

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

const ITEMS: RailItem[] = [
  { id: "overview", label: "Overview", icon: <IconOverview /> },
  { id: "board", label: "Board", icon: <IconBoard /> },
  { id: "agents", label: "Agents", icon: <IconAgents />, badge: 2 },
];

describe("the Glow rail", () => {
  it("is_a_navigation_landmark_with_one_item_per_surface", () => {
    const { container } = render(
      <Rail items={ITEMS} value="board" onChange={() => {}} expanded={false} onToggle={() => {}} />,
    );
    expect(container.querySelector("nav")!.getAttribute("aria-label")).toBe("Surfaces");
    expect(container.querySelectorAll(".glow-rail-item")).toHaveLength(3);
  });

  it("says_which_surface_is_current_with_the_attribute_the_fill_and_the_bar_both_read", () => {
    // One fact and not two: the ink, the 7% fill and the gradient bar are all keyed on
    // `aria-current`, so a rail that looks current and does not say so is not a state this
    // component can reach.
    const { container } = render(
      <Rail items={ITEMS} value="board" onChange={() => {}} expanded={false} onToggle={() => {}} />,
    );
    const current = [...container.querySelectorAll(".glow-rail-item")].filter((el) =>
      el.hasAttribute("aria-current"),
    );
    expect(current).toHaveLength(1);
    // `page` and not `true`: it is the value `aria-current` is specified with for
    // navigation, and it is announced as "current page" rather than as "true".
    expect(current[0]!.getAttribute("aria-current")).toBe("page");
    expect(current[0]!.getAttribute("aria-label")).toBe("Board");
    expect(rule(".glow-rail-item[aria-current] .glow-rail-bar")).toContain(
      "background: var(--tervin-gradient)",
    );
  });

  it("draws_no_label_text_at_all_while_it_is_collapsed", () => {
    // Not hidden by width: a span at zero width is still announced, so a collapsed rail
    // built that way reads every surface name twice.
    const { container } = render(
      <Rail items={ITEMS} value="board" onChange={() => {}} expanded={false} onToggle={() => {}} />,
    );
    expect(container.querySelector(".glow-rail-items")!.textContent).toBe("");
    // And the name is still there for a screen reader, which is what makes the collapsed
    // form answerable at all.
    expect(
      [...container.querySelectorAll(".glow-rail-item")].map((el) => el.getAttribute("aria-label")),
    ).toEqual(["Overview", "Board", "Agents"]);
  });

  it("draws_the_labels_and_the_badge_once_there_is_room_for_them", () => {
    const { container } = render(
      <Rail items={ITEMS} value="board" onChange={() => {}} expanded onToggle={() => {}} />,
    );
    expect(container.querySelector(".glow-rail")!.className).toContain("is-expanded");
    expect(container.querySelector(".glow-rail-items")!.textContent).toBe("OverviewBoardAgents2");
    const badges = [...container.querySelectorAll(".glow-rail-badge")];
    expect(badges.map((el) => el.textContent)).toEqual(["2"]);
  });

  it("draws_the_badge_in_amber_because_it_counts_what_is_waiting_on_you", () => {
    // A different claim from a tab's badge, which counts what is inside the surface. Amber
    // is what tells the two apart at a glance, and it is outlined rather than filled because
    // a filled disc in a narrow column reads as a notification bubble.
    const badge = rule(".glow-rail-badge");
    expect(badge).toContain("color: var(--tervin-amber)");
    expect(badge).toContain("border: 1px solid color-mix(in srgb, var(--tervin-amber) 40%");
  });

  it("reports_the_surface_that_was_pressed", () => {
    const onChange = vi.fn();
    const { container } = render(
      <Rail items={ITEMS} value="board" onChange={onChange} expanded onToggle={() => {}} />,
    );
    fireEvent.click([...container.querySelectorAll<HTMLButtonElement>(".glow-rail-item")][2]!);
    expect(onChange).toHaveBeenCalledWith("agents");
  });

  it("offers_the_chevron_as_what_it_will_do_rather_than_as_what_the_rail_is", () => {
    // "Collapse the rail" is an offer; "Expanded" would be a statement, and a control
    // labelled with its own state is one a reader has to guess the effect of.
    const onToggle = vi.fn();
    const { container, rerender } = render(
      <Rail items={ITEMS} value="board" onChange={() => {}} expanded onToggle={onToggle} />,
    );
    const toggle = container.querySelector<HTMLButtonElement>(".glow-rail-toggle")!;
    expect(toggle.getAttribute("aria-label")).toBe("Collapse the rail");
    expect(toggle.getAttribute("aria-expanded")).toBe("true");
    fireEvent.click(toggle);
    expect(onToggle).toHaveBeenCalledTimes(1);

    rerender(
      <Rail items={ITEMS} value="board" onChange={() => {}} expanded={false} onToggle={onToggle} />,
    );
    expect(container.querySelector(".glow-rail-toggle")!.getAttribute("aria-label")).toBe(
      "Expand the rail",
    );
  });

  it("turns_one_chevron_rather_than_swapping_it_for_a_second_glyph", () => {
    const { container, rerender } = render(
      <Rail items={ITEMS} value="board" onChange={() => {}} expanded={false} onToggle={() => {}} />,
    );
    // `getAttribute` and not `.className`: on an SVG element that property is an
    // `SVGAnimatedString` rather than a string, so `toContain` on it passes over an object
    // with no members and reports nothing either way.
    expect(
      container.querySelector(".glow-rail-toggle-chevron")!.getAttribute("class"),
    ).not.toContain("is-expanded");
    rerender(
      <Rail items={ITEMS} value="board" onChange={() => {}} expanded onToggle={() => {}} />,
    );
    expect(container.querySelector(".glow-rail-toggle-chevron")!.getAttribute("class")).toContain(
      "is-expanded",
    );
    // The icon set has one chevron, drawn pointing down for the select's disclosure. Here it
    // is turned a quarter to point at the edge the rail will move to, and the class turns it
    // the other way; two glyphs would be two things to keep pointing correctly.
    expect(rule(".glow-rail-toggle-chevron")).toContain("transform: rotate(-90deg)");
    expect(rule(".glow-rail-toggle-chevron.is-expanded")).toContain("transform: rotate(90deg)");
  });

  it("draws_the_two_widths_the_item_height_and_the_bar_the_design_pins", () => {
    // 64 and 220 with nothing between, because anything in between is a rail that has to
    // decide what to truncate; 48 is `--glow-row-h`, the same rung the table row takes; and
    // the bar is 2px inset 9px top and bottom, which is the design's own inset.
    expect(rule(".glow-rail")).toContain("width: 64px");
    expect(rule(".glow-rail.is-expanded")).toContain("width: 220px");
    expect(rule(".glow-rail-item")).toContain("height: var(--glow-row-h)");
    const bar = rule(".glow-rail-bar");
    expect(bar).toContain("width: 2px");
    expect(bar).toContain("top: 9px");
    expect(bar).toContain("transition: background var(--motion-underline)");
  });

  describe("with items folded behind More", () => {
    const FOLDED: RailItem[] = [
      { id: "ledger", label: "Ledger", icon: <IconOverview /> },
      { id: "debug", label: "Debug", icon: <IconOverview />, badge: 3, name: "Debug, 3 new errors" },
    ];
    const labels = (container: HTMLElement) =>
      [...container.querySelectorAll(".glow-rail-items button")].map((el) =>
        el.getAttribute("aria-label"),
      );
    const mount = (value: string, open: boolean, expanded = false, onToggle = () => {}) =>
      render(
        <Rail
          items={ITEMS}
          more={{ items: FOLDED, open, onToggle }}
          value={value}
          onChange={() => {}}
          expanded={expanded}
          onToggle={() => {}}
        />,
      );

    it("draws_the_folded_items_in_place_under_a_disclosure_that_says_whether_it_is_open", () => {
      const onToggle = vi.fn();
      const { container } = mount("board", true, false, onToggle);
      const more = container.querySelector<HTMLButtonElement>(".glow-rail-more")!;
      expect(more.getAttribute("aria-expanded")).toBe("true");
      // In the rail's own column after the control, not in an overlay: the region it
      // names is a child of the same item list.
      const region = container.querySelector(`#${more.getAttribute("aria-controls")}`)!;
      expect(region.parentElement).toBe(container.querySelector(".glow-rail-items"));
      expect(labels(container)).toEqual([
        "Overview", "Board", "Agents", "More surfaces", "Ledger", "Debug, 3 new errors",
      ]);
      fireEvent.click(more);
      expect(onToggle).toHaveBeenCalledTimes(1);
    });

    it("hides_the_folded_items_while_closed_and_says_what_their_badges_were_counting", () => {
      const { container } = mount("board", false, true);
      const more = container.querySelector(".glow-rail-more")!;
      expect(more.getAttribute("aria-expanded")).toBe("false");
      // The hidden item's own sentence, because a bare 3 beside the word More counts
      // nothing a listener can name.
      expect(more.getAttribute("aria-label")).toBe("More surfaces, Debug, 3 new errors");
      expect(more.querySelector(".glow-rail-badge")!.textContent).toBe("3");
      expect(labels(container)).toEqual(["Overview", "Board", "Agents", "More surfaces, Debug, 3 new errors"]);
    });

    it("keeps_the_current_item_drawn_while_closed_so_one_item_is_always_marked", () => {
      const { container } = mount("debug", false, true);
      const current = container.querySelectorAll("[aria-current]");
      expect(current).toHaveLength(1);
      expect(current[0]!.getAttribute("aria-label")).toBe("Debug, 3 new errors");
      // Its badge is on the item itself now, so More has nothing hidden to answer for:
      // the same three counted twice in one column would read as six.
      const more = container.querySelector(".glow-rail-more")!;
      expect(more.getAttribute("aria-label")).toBe("More surfaces");
      expect(more.querySelector(".glow-rail-badge")).toBeNull();
    });

    it("carries_no_badge_once_open_because_every_item_says_its_own", () => {
      const { container } = mount("board", true, true);
      const more = container.querySelector(".glow-rail-more")!;
      expect(more.getAttribute("aria-label")).toBe("More surfaces");
      expect(more.querySelector(".glow-rail-badge")).toBeNull();
      expect(rule(".glow-rail-more-chevron.is-open")).toContain("transform: rotate(180deg)");
    });
  });
});
