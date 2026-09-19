/**
 * @vitest-environment jsdom
 *
 * The role tile: the glyph the design actually draws beside a name.
 *
 * `RoleIcon` is a stroked glyph on the page and it is what this product drew everywhere.
 * `Tervin.dc.html:176` draws a **filled** 24px tile at a 7px corner with the glyph punched
 * out of the role's own colour, and draws the same tile twice more — on the Block header at
 * `:221` and on the mention row at `:247` — which is why it is one component rather than
 * three call-site styles.
 *
 * **The claim worth holding is that the glyph is a hole and not a mark.** The fill is
 * `currentColor`, which is the role's colour arriving as `.glow-role-*`, and the glyph is
 * painted in the colour showing through. Get that backwards and the tile is a coloured
 * square with a coloured glyph in it, which renders as a plain coloured square: the failure
 * is invisible in a screenshot at 24px and obvious to nobody until somebody asks which role
 * a card is.
 */

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { ROLE_ICONS, RoleIcon, RoleTile, type Role } from "./icons";

afterEach(cleanup);

/** The same two candidate roots the other Glow stylesheet readers try. */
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

const ROLES = Object.keys(ROLE_ICONS) as Role[];

describe("the Glow role tile", () => {
  for (const role of ROLES) {
    it(`carries_${role}s_own_colour_class_on_the_tile_rather_than_on_the_glyph`, () => {
      // The colour class is on the tile because the tile is what is filled. On the glyph it
      // would colour the hole, which is the same square with nothing legible in it.
      const { container } = render(<RoleTile role={role} />);
      const tile = container.querySelector(`.glow-role-tile.glow-role-${role}`)!;
      expect(tile, `${role} did not reach a tile`).toBeTruthy();
      expect(tile.querySelector("svg")!.getAttribute("class")).toBeNull();
    });
  }

  it("covers_every_role_the_icon_table_declares_so_a_sixth_cannot_arrive_untested", () => {
    // `Role` is `keyof typeof ROLE_ICONS`, so the loop above is the table rather than a
    // copy of it; this is the assertion that says the table is not empty and that the five
    // the design names are the five here.
    expect([...ROLES].sort()).toEqual(["coder", "custom", "planner", "reviewer", "tester"]);
  });

  it("draws_the_designs_own_glyph_rather_than_a_second_copy_of_it", () => {
    // The tile and the bare icon are the same path from the same table. Two paths for one
    // role is how the Block header and the Threads card come to disagree about what a
    // Tester looks like.
    const tile = render(<RoleTile role="tester" />);
    const bare = render(<RoleIcon role="tester" />);
    expect(tile.container.querySelector("path")!.getAttribute("d")).toBe(
      bare.container.querySelector("path")!.getAttribute("d"),
    );
  });

  it("draws_the_glyph_at_the_designs_14_and_its_heavier_stroke_rather_than_the_bare_icons", () => {
    // 14 inside a 24 box is the design's own pair, and the stroke goes 1.6 → 2 with it.
    // Not a normalisation away from `RoleIcon`: at 14px inside a filled square the lighter
    // stroke closes up into the fill, which is why the design writes the heavier one only
    // here.
    const { container } = render(<RoleTile role="coder" />);
    const svg = container.querySelector("svg")!;
    expect(svg.getAttribute("width")).toBe("14");
    expect(svg.getAttribute("height")).toBe("14");
    expect(svg.getAttribute("stroke-width")).toBe("2");
    // The viewBox stays the 24-unit box the path was copied out of, which is what lets the
    // path be taken from the design file without being rescaled by hand.
    expect(svg.getAttribute("viewBox")).toBe("0 0 24 24");
  });

  it("announces_nothing_because_a_tile_is_never_a_label", () => {
    // The same rule every icon in this file is held to: an accessible name belongs to the
    // control, and a role tile beside a Thread's name is the picture beside the word.
    const { container } = render(<RoleTile role="planner" />);
    expect(container.querySelector("svg")!.getAttribute("aria-hidden")).toBe("true");
    expect(container.querySelector(".glow-role-tile")!.textContent).toBe("");
  });

  it("fills_with_the_role_and_punches_the_glyph_out_of_it", () => {
    // jsdom resolves no `var()` and composites nothing, so the mechanism is read off the
    // stylesheet: the fill is `currentColor` and the glyph is a token *other* than
    // `currentColor` on a selector that outranks `.glow-role-*` on the same element. Both
    // halves, because either one alone draws a plain coloured square.
    expect(rule(".glow-role-tile")).toContain("background: currentColor");
    expect(rule(".glow-role-tile > svg")).toContain("color: var(--tervin-role-ink)");
  });

  it("takes_the_well_for_the_hole_because_the_role_colours_do_not_vary_by_chrome", () => {
    // **The one decision here that is not the design's own number.** The design's glyph is
    // `#0A0B0F`, which is `--tervin-accent-ink` exactly under Glow — but `accent-ink` is
    // the ink for *the accent*, and each chrome answers it for its own: white under
    // Graphite, near-white under Paper. The five role colours are the same five literals
    // under all three chromes, no chrome overrides one, so the ink that reads on them does
    // not vary either, and the well is the only token in the set that is near-black
    // everywhere. `.block-card-avatar` in `base.css` is the same tile drawn inside a
    // terminal row and reached the same answer.
    //
    // Asserted as a refusal rather than only as a value, because `accent-ink` is the
    // plausible edit: it is the design's literal, it is the right *name*, and it is about
    // 1.7:1 on a chrome-invariant cyan in two of the three chromes.
    const glyph = rule(".glow-role-tile > svg");
    expect(glyph).not.toContain("--tervin-accent-ink");
  });

  it("shares_the_24px_box_with_the_rails_icon_slot_rather_than_writing_24_twice", () => {
    // Neither 24 nor the 7px corner reads a rung, and both are enumerated in
    // `design/components.test.ts` with the argument: this is a square a glyph sits in
    // rather than a control, and a corner token names a surface. One rule with two wearers
    // is what stops the second from being 22 the next time somebody eyeballs it, and it is
    // the arrangement the kebab's trigger and the modal's close already have.
    // The tile is named first in the group so that a lookup for `.glow-role-tile` alone
    // still lands on its own rule below rather than on this one's second line.
    const box = rule(".glow-role-tile,\n.glow-rail-icon");
    expect(box).toContain("width: 24px");
    expect(box).toContain("height: 24px");
    expect(rule(".glow-role-tile")).toContain("border-radius: 7px");
  });
});
