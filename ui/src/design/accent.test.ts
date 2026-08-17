/**
 * The accent discipline: where teal may appear, and where a state colour may not.
 *
 * Spec 20.8 states it as a closed list. Teal is the only non-semantic colour in the
 * product and it appears as a 2px nav underline, a 2px left border on a selected row, a
 * 1px button outline, a prompt glyph, a fill on a control no taller than 30px, and the
 * seam in the mark. Green, amber and red are states and never emphasis. No second
 * accent, no glows, no tinted section backgrounds.
 *
 * A closed list is only closed if something closes it. The failure this exists to stop
 * is not one bad rule — it is the twentieth good one: every accent that arrives is
 * correct at the call site that adds it, and the interface is teal by the time anybody
 * stands far enough back to notice. So the tests below enumerate rather than sample.
 * Every declaration in `base.css` that names the accent is in a list here with the role
 * it plays, and adding one takes this file red until the role is written down.
 *
 * **The exit criterion this file owns is a grep**: the accent in a `background`
 * position must find only controls at or below 30px. A grep is something somebody has
 * to remember to run, so it is an assertion instead, and it is resolved rather than
 * read — each fill site names the rule whose box bounds it, and that rule's height is
 * followed through the `--h-*` rungs to a number.
 *
 * **The one deliberate reading of the rule.** "No taller than 30px" measures a control.
 * A vertical drag handle is 5px wide and as tall as the column it divides, so measuring
 * it by height measures the wrong axis: it is a line whose long axis happens to be
 * vertical, and a line is measured across. What the rule is protecting against is the
 * accent becoming a *field* of colour, so the check is on the smaller dimension, which
 * for every horizontal control in the product is its height.
 *
 * **What this cannot say.** Nothing renders. jsdom is not involved and nothing here is
 * a measurement of painted pixels — these are claims about which declaration exists and
 * what the stylesheet gives it. Whether the result *looks* like the reference build is
 * a screenshot's claim; see the note in `docs/MANUAL-TEST.md` §10g, which records that
 * spec 20.8's screenshot half was not performed, and why it could not be.
 *
 * Node rather than jsdom, for the reason `components.test.ts` gives at the same import:
 * under the jsdom transform `new URL("./", import.meta.url)` misresolves and this file
 * cannot find the stylesheet it exists to read.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DESIGN = new URL("./", import.meta.url).pathname;
const SRC = join(DESIGN, "..");
const BASE_CSS = readFileSync(join(DESIGN, "base.css"), "utf8");

/** Every shipped source file under `ui/src`, tests excluded. */
function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(entry.name) && !entry.name.includes(".test.")) out.push(path);
  }
  return out;
}

const SOURCES = walk(SRC).map((path) => ({
  name: path.slice(SRC.length + 1),
  text: readFileSync(path, "utf8"),
}));

/** `file:line` for an index into a file's text, so a failure names where to look. */
function at(name: string, text: string, index: number): string {
  return `${name}:${text.slice(0, index).split("\n").length}`;
}

/**
 * The stylesheet with its comments blanked, preserving offsets and line numbers.
 *
 * Blanked rather than stripped for the reason `motion.test.ts` and `components.test.ts`
 * both give: the prose in this sheet names the declarations it is explaining the
 * absence of — `.block-row`'s note says what its left border is *not*, and the zone
 * rules argue about a `background` that is deliberately not written — so a scan that
 * read comments would fail the file against its own documentation.
 */
const CSS = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));

/** Every top-level rule in the sheet, as selector → body. */
function rules(): Array<{ selector: string; body: string }> {
  const out: Array<{ selector: string; body: string }> = [];
  for (const [, selector, body] of CSS.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    out.push({ selector: selector!.trim().replace(/\s+/g, " "), body: body! });
  }
  return out;
}

/** The body of the one rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const found = rules().filter((r) => r.selector === selector);
  expect(found, `base.css has no rule for \`${selector}\``).toHaveLength(1);
  return found[0]!.body;
}

/** The value of `property` inside a rule body, whitespace collapsed. */
function declaration(body: string, property: string): string | null {
  const match = new RegExp(`(?<![-A-Za-z])${property}\\s*:([^;]*)`).exec(body);
  return match ? match[1]!.trim().replace(/\s+/g, " ") : null;
}

/** A `--name: value` pair from `:root`, which is where every rung is defined. */
function token(name: string): string {
  const match = new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(CSS);
  expect(match, `base.css defines no ${name}`).not.toBeNull();
  return match![1]!.trim();
}

/** A length in px, following one `var()` indirection to a rung if it is written as one. */
function pixels(value: string): number {
  const named = /^var\((--[\w-]+)\)$/.exec(value);
  const literal = named ? token(named[1]!) : value;
  const px = /^(\d+(?:\.\d+)?)px$/.exec(literal);
  expect(px, `\`${value}\` does not resolve to a length in px`).not.toBeNull();
  return Number(px![1]);
}

/** Whether a rule body declares `--tervin-accent` (or its hover) in `property`. */
function accentIn(body: string, property: string): boolean {
  const value = declaration(body, property);
  return value !== null && /var\(--tervin-accent(-hi)?\)/.test(value);
}

/** Every rule in the sheet that names the accent anywhere in its body. */
function accentRules(): string[] {
  return rules()
    .filter((r) => /var\(--tervin-accent(-hi)?\)/.test(r.body))
    .map((r) => r.selector);
}

/* --------------------------------------------------------- the closed list */

describe("the accent, enumerated", () => {
  /**
   * Every rule that names teal, and the entry in the discipline it is.
   *
   * Two roles are on the list without being in spec 20.8's own sentence, and both are
   * additions made in the open rather than oversights. **Focus** is the first word of
   * `ChromeTokens.acc`'s own docstring — "Focus, primary action, and the brand seam" —
   * and a focus ring that is not the accent is a focus ring in a second accent, which
   * the same rule forbids. **Teal as text** is spec 20.9's exception for the
   * changed-file link, argued at `.file-link` in the stylesheet and pinned by
   * `components.test.ts`; it is repeated here because a reader checking the discipline
   * looks at this list and would otherwise conclude the link is a violation.
   */
  const ENUMERATED: Record<string, string> = {
    // The 1px outline, on the two controls that take one: an input with the caret in
    // it, and a shell button whose surface is open. `.btn`'s own border is 1px, so the
    // second is a change of colour on an edge that was already there.
    "input:focus, textarea:focus, select:focus": "1px control outline",
    // Focus, at 2px. Spec 20.12 owns the ring; this list owns its colour.
    ":focus-visible": "focus ring",
    // The fill, and the border under it so the filled button is the same box as the
    // outlined one rather than a pixel wider.
    ".btn-primary": "fill on a control at or below 30px",
    ".btn-primary:hover:not(:disabled)": "fill on a control at or below 30px",
    // The 2px nav underline. `.nav-item` reserves the 2px in `transparent` so
    // selecting a surface moves no text.
    '.nav-item[aria-selected="true"]': "2px nav underline",
    // The same navigation stacked, where the mark moves to the leading edge. It is on
    // the discipline's *row* entry rather than its nav entry on purpose: what makes an
    // underline legible under one item of five in a bar is what makes it nine rules in
    // a rail of nine, so the vertical case takes the mark the product already gives a
    // selected row read down a column.
    '.nav-col > .nav-item[aria-selected="true"]': "2px left border on a selected row",
    // The 2px left border on a selected row, same reservation.
    '.list-row[aria-selected="true"]': "2px left border on a selected row",
    // A marker, not a chip: 6px, or 7 with `.dot-7`.
    ".dot-teal": "fill on a control at or below 30px",
    // The 17px switch track, and the 5px divider under the pointer.
    '.toggle[aria-checked="true"]': "fill on a control at or below 30px",
    '.handle-col:hover, .handle-row:hover, .handle-col[data-dragging="true"], .handle-row[data-dragging="true"]':
      "fill on a control at or below 30px",
    // A 1px chip outline with the label in the same colour.
    ".chip-teal": "1px control outline",
    // Teal as text: the anchor default, the utility, and the one component.
    a: "teal as text",
    "a:hover": "teal as text",
    ".tone-teal": "teal as text",
    ".file-link": "teal as text",
    ".file-link:hover": "teal as text",
  };

  it("names_every_stylesheet_rule_that_reaches_for_teal", () => {
    expect(
      accentRules().sort(),
      `A rule names the accent and is not in the list above. The list is the ` +
        `discipline: teal is a 2px nav underline, a 2px left border on a selected row, ` +
        `a 1px outline, a prompt glyph, a fill on a control at or below 30px, and the ` +
        `seam. Add the rule with the role it plays, or find the role it already has.`,
    ).toEqual(Object.keys(ENUMERATED).sort());
  });

  it("keeps_the_seam_a_line_in_the_mark_rather_than_a_field_anywhere_else", () => {
    // `fill=` rather than `background`: the mark is an SVG and paints through the
    // presentation attribute, so the fill scan below cannot see it.
    const painted = SOURCES.flatMap((s) =>
      [...s.text.matchAll(/fill="var\(--tervin-accent\)"/g)].map((m) => at(s.name, s.text, m.index)),
    );
    expect(painted.map((p) => p.split(":")[0])).toEqual(["components/Mark.tsx"]);

    // And it is a line. The mark is drawn in a 128-unit viewBox and the teal path is a
    // 6-unit vertical bar between the two halves — under 5% of the mark's width, which
    // is what makes "seam" the right word for it and what stops the last entry on the
    // discipline's list from being read as permission to fill something with teal.
    const mark = SOURCES.find((s) => s.name === "components/Mark.tsx")!.text;
    expect(mark).toMatch(/viewBox="0 0 128 128"/);
    const seam = /<path d="M\d+ \d+h(\d+)v\d+h-\d+z" fill="var\(--tervin-accent\)"/.exec(mark);
    expect(seam, "the mark's teal path is no longer a plain vertical bar").not.toBeNull();
    expect(Number(seam![1])).toBeLessThanOrEqual(128 * 0.05);
  });
});

/* ------------------------------------------------------------- the fills */

describe("the accent as a fill", () => {
  /**
   * Each fill, and the rule whose box bounds it.
   *
   * A modifier declares no geometry, so the size has to come from the class it is worn
   * with. `.btn-primary` is measured against `.btn-lg` rather than `.btn` because the
   * taller of the two is the one the limit has to hold for, and 30 is both `.btn-lg`'s
   * height and the discipline's own number — which is not a coincidence: spec 20.9 set
   * the dialog rung at the point this rule stops.
   */
  const FILL_SITES = [
    { selector: ".btn-primary", box: ".btn-lg", axis: "height" },
    { selector: ".btn-primary:hover:not(:disabled)", box: ".btn-lg", axis: "height" },
    { selector: ".dot-teal", box: ".dot-7", axis: "height" },
    { selector: '.toggle[aria-checked="true"]', box: ".toggle", axis: "height" },
    // The short axis, for the reason the docblock gives: this one is a line.
    {
      selector:
        '.handle-col:hover, .handle-row:hover, .handle-col[data-dragging="true"], .handle-row[data-dragging="true"]',
      box: ".handle-col",
      axis: "width",
    },
  ];

  it("fills_only_the_five_controls_the_discipline_names", () => {
    const filled = rules()
      .filter((r) => accentIn(r.body, "background") || accentIn(r.body, "background-color"))
      .map((r) => r.selector);
    expect(filled.sort()).toEqual(FILL_SITES.map((s) => s.selector).sort());
  });

  it("keeps_every_accent_fill_inside_thirty_pixels_across", () => {
    const measured = FILL_SITES.map((site) => {
      const value = declaration(rule(site.box), site.axis);
      expect(value, `\`${site.box}\` declares no ${site.axis}`).not.toBeNull();
      return { selector: site.selector, across: pixels(value!) };
    });
    for (const { selector, across } of measured) {
      expect(
        { selector, over30: across > 30 },
        `The accent fills \`${selector}\`, which is ${across}px across. Teal at any ` +
          `size above a control is emphasis, and the discipline has no entry for ` +
          `emphasis — a tinted section background is on spec 20.8's list of what the ` +
          `product may not do.`,
      ).toEqual({ selector, over30: false });
    }
    // Non-vacuity: a table of five sites that all resolved to zero would pass the loop
    // above, and every one of these is a real declaration in the sheet.
    expect(measured.map((m) => m.across)).toEqual([30, 30, 7, 17, 5]);
  });

  it("writes_no_accent_fill_at_a_call_site", () => {
    // The stylesheet's list is closed only if a component cannot add to it from the
    // outside, and an inline `background` is exactly how one would.
    const inline = SOURCES.flatMap((s) =>
      [...s.text.matchAll(/background(?:Color)?["']?\s*[:=]\s*[^,;\n]*--tervin-accent/g)].map((m) =>
        at(s.name, s.text, m.index),
      ),
    );
    expect(
      inline,
      `A component paints an accent fill inline. The five controls the discipline ` +
        `allows are all in base.css, where the set can be read at once.`,
    ).toEqual([]);
  });

  it("holds_the_products_one_gradient_to_a_hard_division_of_two_colours", () => {
    const found = SOURCES.flatMap((s) =>
      [...s.text.matchAll(/(linear|radial|conic)-gradient\(([^`]*?)\)/g)].map((m) => ({
        where: at(s.name, s.text, m.index),
        stops: m[2]!,
      })),
    );
    // One, and it is the chrome swatch: both halves of a chrome at once, which is the
    // only way to show the chrome you are *not* in. Spec 20.8 forbids gradients except
    // the seam, and the seam here is a solid path rather than a blend — so the product
    // has no blended colour at all, and this is a hard division at a single stop.
    expect(found.map((f) => f.where.split(":")[0])).toEqual(["components/SettingsPanel.tsx"]);
    const positions = [...found[0]!.stops.matchAll(/(\d+)%/g)].map((m) => Number(m[1]));
    expect(
      positions,
      `The swatch's two stops no longer meet at one position, which makes it a blend ` +
        `rather than a division and puts a gradient in the interface.`,
    ).toEqual([55, 55, 100]);
  });
});

/* ------------------------------------------------ states, and only states */

describe("green, amber and red", () => {
  it("appear_only_where_they_report_a_state_and_never_as_emphasis", () => {
    const stateRules = rules()
      .filter((r) => /var\(--tervin-(green|amber|red)\)/.test(r.body))
      .map((r) => r.selector);
    // A dot, a chip's outline, a tone utility, the outlined danger button, and the
    // waiting chip — which is amber by construction because it exists only while
    // something is waiting. No fill, no tinted panel, no coloured heading.
    expect(
      stateRules.sort(),
      `A rule reaches for a state colour outside the five that report a state. Green, ` +
        `amber and red are the only colours in this product that mean something, and a ` +
        `red used for emphasis is a red that stops meaning "failed".`,
    ).toEqual([
      ".btn-danger",
      ".chip-amber",
      ".chip-green",
      ".chip-red",
      ".chip-waiting",
      ".dot-amber",
      ".dot-green",
      ".dot-red",
      ".tone-amber",
      ".tone-green",
      ".tone-red",
    ]);
  });

  it("fill_nothing_larger_than_a_status_dot", () => {
    const filled = rules()
      .filter((r) => {
        const value = declaration(r.body, "background") ?? declaration(r.body, "background-color");
        return value !== null && /var\(--tervin-(green|amber|red)\)/.test(value);
      })
      .map((r) => r.selector);
    expect(filled.sort()).toEqual([".dot-amber", ".dot-green", ".dot-red"]);
    // 6px, or 7 where `.dot-7` widens it. The amber *block* — a pending approval — is
    // filled from `--tervin-amber-bg`, a tint token of its own, precisely so that the
    // state colour itself never becomes a field.
    expect(pixels(declaration(rule(".dot"), "height")!)).toBe(6);
    expect(pixels(declaration(rule(".dot-7"), "height")!)).toBe(7);
  });
});

/* ------------------------------------------------ a fill is never an edge */

describe("the fill tokens and the line tokens", () => {
  /** The tokens that name a surface. None of them is an edge. */
  const FILLS = [
    "--tervin-bg",
    "--tervin-panel",
    "--tervin-raised",
    "--tervin-overlay",
    "--tervin-hover",
    "--tervin-block-hover",
    "--tervin-well",
    "--tervin-well-raised",
  ];

  it("draws_no_border_in_a_token_that_names_a_surface", () => {
    const offenders: string[] = [];

    for (const r of rules()) {
      for (const [, property, value] of r.body.matchAll(/([-a-z]*border[-a-z]*)\s*:([^;]*)/g)) {
        const named = FILLS.filter((t) => value!.includes(`var(${t})`));
        // The scrollbar thumb's 3px `--tervin-bg` border is the one real use of a fill
        // in a border position: it is not a line, it is padding that insets the thumb
        // inside its track, and it is the page's colour exactly so that it does not
        // draw. A border that is meant to be invisible is the opposite of the defect
        // this looks for.
        if (r.selector === "::-webkit-scrollbar-thumb") continue;
        for (const t of named) offenders.push(`base.css ${r.selector} { ${property}: ${t} }`);
      }
    }

    for (const s of SOURCES) {
      for (const m of s.text.matchAll(/border[A-Za-z]*:\s*["'`][^"'`]*--tervin-([\w-]+)\)/g)) {
        if (FILLS.includes(`--tervin-${m[1]}`)) offenders.push(at(s.name, s.text, m.index));
      }
    }

    expect(
      offenders,
      `An edge is drawn in a fill token. Under Graphite that reads as a slightly dark ` +
        `line and survives review; under Paper the token is a level or two off the page ` +
        `and the border is simply absent. \`--tervin-line\` separates regions and ` +
        `\`--tervin-hairline\` separates rows inside one.`,
    ).toEqual([]);
  });
});

/* ------------------------------------------------------------- the widths */

describe("the widths the discipline names", () => {
  it("reserves_two_pixels_for_the_nav_underline_and_the_selected_row_before_either_is_teal", () => {
    // The 2px is declared `transparent` on the resting rule and only recoloured on the
    // selected one. Anything else moves the label sideways when a surface is chosen,
    // which is a layout change caused by a selection.
    expect(declaration(rule(".nav-item"), "border-bottom")).toBe("2px solid transparent");
    expect(declaration(rule(".list-row"), "border-left")).toBe("2px solid transparent");
    expect(declaration(rule('.nav-item[aria-selected="true"]'), "border-bottom-color")).toBe(
      "var(--tervin-accent)",
    );
    expect(declaration(rule('.list-row[aria-selected="true"]'), "border-left-color")).toBe(
      "var(--tervin-accent)",
    );
  });

  it("outlines_a_control_at_one_pixel_and_rings_a_focused_one_at_two", () => {
    expect(declaration(rule(".btn"), "border")).toBe("1px solid var(--tervin-line)");
    expect(declaration(rule(".chip-teal"), "border-color")).toBe("var(--tervin-accent)");
    expect(declaration(rule(":focus-visible"), "outline")).toBe("2px solid var(--tervin-accent)");
  });
});
