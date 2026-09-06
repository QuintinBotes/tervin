/**
 * @vitest-environment jsdom
 *
 * The TopBar, which is three slots and a band, and nothing else.
 *
 * There is deliberately not much to assert here, and the small surface is the design: every
 * one of the things the design draws in this bar (the search pill, the git chip, the token
 * sparkline, the daemon dot, the bell, the account) needs a store, a keymap lookup or a git
 * poll. A bar that reached for those would make the one piece of chrome every surface sits
 * under impossible to render without the whole workspace behind it. Phase 2b fills the
 * slots.
 *
 * What is worth asserting is that the three slots stay three, in order, and that the band
 * is the grid whose tracks decide what gives way first.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { TopBar } from "./TopBar";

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

describe("the Glow top bar", () => {
  it("is_a_banner_landmark_rather_than_a_header_that_happens_to_be_at_the_top", () => {
    // `<header>` carries the role implicitly only when it is not inside another landmark,
    // and this one is drawn at the root of the window, so the role is written rather than
    // assumed.
    const { container } = render(<TopBar left={null} centre={null} right={null} />);
    const bar = container.querySelector("header.glow-topbar")!;
    expect(bar.getAttribute("role")).toBe("banner");
  });

  it("draws_the_three_slots_in_order_and_puts_what_it_was_given_in_each", () => {
    const { container } = render(
      <TopBar
        left={<span data-slot="mark">Tervin</span>}
        centre={<span data-slot="search">Search commands</span>}
        right={<span data-slot="account">Q</span>}
      />,
    );
    expect(container.querySelector(".glow-topbar-left")!.textContent).toBe("Tervin");
    expect(container.querySelector(".glow-topbar-centre")!.textContent).toBe("Search commands");
    expect(container.querySelector(".glow-topbar-right")!.textContent).toBe("Q");
    expect(
      [...container.querySelector(".glow-topbar")!.children].map((el) => el.className),
    ).toEqual(["glow-topbar-left", "glow-topbar-centre", "glow-topbar-right"]);
  });

  it("draws_the_slots_even_when_they_are_empty_so_the_centre_does_not_move", () => {
    // A bar that omitted an empty cluster would put the search pill somewhere else on a
    // window with no git repository open, which is the drift the fixed three-slot shape
    // exists to prevent.
    const { container } = render(<TopBar left={null} centre={null} right={null} />);
    expect(container.querySelectorAll(".glow-topbar > *")).toHaveLength(3);
  });

  it("draws_the_band_at_the_top_rung_and_centres_the_middle_in_the_track_the_clusters_leave", () => {
    // 56 is `--h-56`, which `base.css` describes as the command bar's own rung and which
    // nothing else in the product was tall enough to read.
    //
    // The centring is `justify-content: center` inside the middle slot rather than
    // `margin: 0 auto` on it. The two are the same picture and not the same layout: an auto
    // margin on a grid item makes the item shrink-to-fit, which drew the pill at its
    // 172px min-content at every width including 1800. The middle slot fills its own track
    // and the pill is centred inside it, which is centred between the two clusters. Not
    // centred on the *window*: the clusters are different widths, and a track between them
    // has its own middle. The row this replaced claimed the window and did not deliver it
    // either, since three competing auto margins split the slack three ways.
    expect(rule(".glow-topbar")).toContain("height: var(--h-56)");
    expect(rule(".glow-topbar-centre")).toContain("justify-content: center");
    expect(rule(".glow-topbar-centre")).not.toContain("margin: 0 auto");
    expect(rule(".glow-topbar")).not.toContain("justify-content");
  });
});
