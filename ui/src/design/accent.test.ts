/**
 * The accent discipline: where teal may appear, and where a state colour may not.
 *
 * Spec 20.8 states it as a closed list. Teal is the only non-semantic colour in the
 * product and it appears as a 2px nav underline, a 2px left border on a selected row, a
 * 1px button outline, a prompt glyph, a fill on a control no taller than 44px, and one
 * element of the mark. Green, amber and red are states and never emphasis. No second
 * accent, no glows, no tinted section backgrounds.
 *
 * The mark's own entry has been three things and is worth reading as one: the seam spec
 * 20.8 wrote it for, the caret that replaced the seam, and the far stop of the gradient
 * the v3 mark is filled with. What survives every rewrite is the claim, which is that the
 * accent in the mark is the product's identity and not a licence to fill anything.
 *
 * A closed list is only closed if something closes it. The failure this exists to stop
 * is not one bad rule — it is the twentieth good one: every accent that arrives is
 * correct at the call site that adds it, and the interface is teal by the time anybody
 * stands far enough back to notice. So the tests below enumerate rather than sample.
 * Every declaration in `base.css` that names the accent is in a list here with the role
 * it plays, and adding one takes this file red until the role is written down.
 *
 * **The exit criterion this file owns is a grep**: the accent in a `background`
 * position must find only controls at or below 44px. A grep is something somebody has
 * to remember to run, so it is an assertion instead, and it is resolved rather than
 * read — each fill site names the rule whose box bounds it, and that rule's height is
 * followed through the `--h-*` rungs to a number. The bound was 30 for as long as 30 was
 * the top of the button set; the Glow scale's rungs are 20 / 28 / 32 / 36 / 44 / 56, and
 * `keeps_every_accent_fill_inside_the_pill_rung` argues 44 where it is written.
 *
 * **The one deliberate reading of the rule.** "No taller than 44px" measures a control.
 * A vertical drag handle is 5px wide and as tall as the column it divides, so measuring
 * it by height measures the wrong axis: it is a line whose long axis happens to be
 * vertical, and a line is measured across. What the rule is protecting against is the
 * accent becoming a *field* of colour, so the check is on the smaller dimension, which
 * for every horizontal control in the product is its height.
 *
 * **What this cannot say.** Nothing renders. jsdom is not involved and nothing here is
 * a measurement of painted pixels — these are claims about which declaration exists and
 * what the stylesheet gives it. Whether the result *looks* like the reference build is
 * a screenshot's claim, and spec 20.8's screenshot half was never performed.
 *
 * Node rather than jsdom, for the reason `components.test.ts` gives at the same import:
 * under the jsdom transform `new URL("./", import.meta.url)` misresolves and this file
 * cannot find the stylesheet it exists to read.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { contrastRatio } from "./contrast";
import { CHROMES, type ChromeTokens } from "./themes";

/**
 * The widest a control may be across and still take an accent fill.
 *
 * 44 is the rung the design gives its primary action, the one control a person is meant to
 * aim at, which is exactly what an accent fill is for. Above it there is only 56, the
 * command bar, and an accent-filled bar is a tinted region rather than a control: that is
 * what spec 20.8's list forbids and what this number holds. It was 30 for as long as 30 was
 * the top of the old button set, when "no fill above a control" and "no fill above 30" were
 * one sentence; the Glow scale's rungs are 20 / 28 / 32 / 36 / 44 / 56.
 *
 * Written once, at module scope, because it had been written eleven times: nine role labels,
 * two paragraphs and a failure message all said 30 while the assertion measured against 44,
 * so the file published two numbers and only one of them was enforced.
 */
const FILL_CEILING_PX = 44;

/** The role an accent fill plays, in the discipline's own words and with that one number. */
const FILL_ROLE = `fill on a control at or below ${FILL_CEILING_PX}px`;

const DESIGN = new URL("./", import.meta.url).pathname;
const SRC = join(DESIGN, "..");
const BASE_CSS = readFileSync(join(DESIGN, "base.css"), "utf8");
const GLOW_CSS = readFileSync(join(DESIGN, "glow", "glow.css"), "utf8");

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

/**
 * Every spelling of the accent a rule can reach for.
 *
 * Three, not two. `--tervin-accent-fill-hover` joined when a filled control's hover
 * stopped sharing a token with a link's: accent text lifts and an accent fill under a
 * light label darkens, so one value could not do both. It belongs here because the
 * discipline this file enforces is about the *colour*, and a third spelling of it that
 * the scan did not know would take a rule out of the census while leaving it in the
 * list below, which is the one failure mode a list-and-scan pair has.
 *
 * `--tervin-accent-ink` is deliberately absent: it is the hole in the accent rather
 * than the accent, and a rule drawing it is not a rule reaching for the colour.
 */
const ACCENT = /var\(--tervin-accent(-hi|-fill-hover)?\)/;

/** Whether a rule body declares the accent in `property`. */
function accentIn(body: string, property: string): boolean {
  const value = declaration(body, property);
  return value !== null && ACCENT.test(value);
}

/** Every rule in the sheet that names the accent anywhere in its body. */
function accentRules(): string[] {
  return rules()
    .filter((r) => ACCENT.test(r.body))
    .map((r) => r.selector);
}

/**
 * The chrome swatch's gradient, read back as bands rather than as a string.
 *
 * The stops are template literals — `${c.tokens.line} 54% 57%` — so the source text
 * carries both the token each band is drawn with and the span it covers. Parsing them
 * apart is what lets the two tests below make claims a substring match cannot: that
 * every band ends where the next begins, and that the tokens either side of a seam are
 * separable colours under each chrome. A stop this does not recognise fails loudly
 * rather than dropping out of the list, because a band silently missing from the parse
 * is a seam silently exempt from both checks.
 */
function swatchBands(stops: string): Array<{ token: keyof ChromeTokens; from: number; to: number }> {
  const [angle, ...bands] = stops.split(",").map((s) => s.trim());
  expect(angle, `the swatch's gradient no longer starts with an angle`).toBe("135deg");
  return bands.map((band) => {
    const parsed = /^\$\{c\.tokens\.(\w+)\}\s+(\d+)%?\s+(\d+)%$/.exec(band);
    expect(
      parsed,
      `\`${band}\` is not \`\${c.tokens.<name>} <from> <to>\`. The swatch's stops are read ` +
        `back here to check them; one written another way is one nothing checks.`,
    ).not.toBeNull();
    return {
      token: parsed![1]! as keyof ChromeTokens,
      from: Number(parsed![2]),
      to: Number(parsed![3]),
    };
  });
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
    // The same ring on the file editor, and it is a second entry rather than a wider
    // selector because it is drawn on a different element for a reason the sheet
    // explains: CodeMirror puts `outline: none` on the element that takes the keyboard
    // and a grey dotted outline on the box around it, so the rule above never reaches
    // either. Same colour, same width, and the offset goes inward because the editor
    // fills the panel it is in.
    ".cm-editor.cm-focused": "focus ring",
    // The fill, and the border under it so the filled button is the same box as the
    // outlined one rather than a pixel wider.
    ".btn-primary": FILL_ROLE,
    ".btn-primary:hover:not(:disabled)": FILL_ROLE,
    // The 2px nav underline. `.nav-item` reserves the 2px in `transparent` so
    // selecting a surface moves no text.
    '.nav-item[aria-selected="true"]': "2px nav underline",
    // The same navigation stacked: Settings' section rail, drawn as a filled pill.
    //
    // Two entries' worth of accent on one rule, and the fill is the one that shows. The
    // 2px leading edge is still declared and still reserved on every item — it is what
    // the row marks itself with if the fill is ever taken away — but under the fill it is
    // invisible, so the role this rule plays on screen is the fill. Named for the fill
    // and measured as one below.
    //
    // The redesign draws it this way and both settings screenshots show it. What it is
    // *not* is a tint over a region: 36px, under the 44 where the discipline stops, and the
    // row is a control you press rather than a section of a page.
    '.nav-col > .nav-item[aria-selected="true"]': FILL_ROLE,
    // The 2px left border on a selected row, same reservation.
    '.list-row[aria-selected="true"]': "2px left border on a selected row",
    // The file tree's row, which is a list of things you pick one of and takes the same
    // mark for the same reason. It differs from `.list-row` in density and in having no
    // rule between rows; the selection treatment is the one thing it does not change.
    '.tree-row[aria-selected="true"]': "2px left border on a selected row",
    // A Block row whose detail is in the inspector. The third reading of the same entry,
    // and the reason it is a third rule rather than a wider selector is the marker
    // underneath it: `.block-row`'s leading edge is already spoken for by hover and by
    // the open body, both in `--tervin-line`, and the accent is what tells the chosen
    // row apart from the one the pointer happens to be resting on. It is keyed on a
    // class rather than `[aria-selected="true"]` like the two above because the row
    // carries `aria-current` instead — see the reason at the attribute in `BlocksPanel`.
    ".block-row.block-row-selected": "2px left border on a selected row",
    // **`.lockup` was here and has left, which is a deletion rather than an omission.** It
    // carried `color: var(--tervin-accent)` because the wordmark beside the mark was the
    // word `tervin` set in the accent, and this list called that the discipline's "teal as
    // text" entry: a logotype is the one place the accent is an identity rather than a
    // state. The wordmark is the design's own image now and the mark takes its colour from
    // its own gradient stops, so the rule coloured nothing that renders. The identity
    // reading survives in the mark, where the accent is the far stop of the blend, and
    // `ends_the_marks_gradient_on_the_accent_and_lets_it_paint_nothing_else_anywhere` is
    // where it is held.
    //
    // A marker, not a chip: 6px, or 7 with `.dot-7`.
    ".dot-teal": FILL_ROLE,
    // The 17px switch track, and the 5px divider under the pointer.
    '.toggle[aria-checked="true"]': FILL_ROLE,
    '.handle-col:hover, .handle-row:hover, .handle-col[data-dragging="true"], .handle-row[data-dragging="true"]':
      FILL_ROLE,
    // A 1px chip outline with the label in the same colour.
    ".chip-teal": "1px control outline",
    // History's Commands | Prompts switch: 26px, the same recipe one rung down. It is a
    // separate entry rather than a wider selector because it is a different claim — a
    // chip says which narrowing is on, and this says which of two complete lists is on
    // screen — and because it must not be read as permission for a *region* to take the
    // fill. The bound is the control, and this is a control.
    '.segmented-item[aria-selected="true"]': FILL_ROLE,
    // The seam beside a run that is running: 2px wide, which is the discipline's own last
    // entry rather than a fill that happens to be narrow. It does not animate — see
    // `.run-seam` in base.css for the argument, and `design/surface-vocabulary.test.ts`
    // for the assertion that it stays still.
    ".run-seam-running": "the seam",
    // The prompt glyph, which is the discipline's fourth entry and its oldest: `❯` has
    // been drawn in the accent since before there was a system to write it down in.
    ".run-glyph": "prompt glyph",
    // The frame around the terminal: the accent at full strength on a 1px border, and
    // the same accent at 22% on a 1px `inset` box-shadow in the gutter under it. Two
    // edges, so two readings of the "1px outline" entry rather than a new role — and the
    // second one is `inset` precisely so it stays an edge: a shadow cast outward would be
    // a raised surface, which is the elevation `docs/DESIGN.md` allows exactly one of and
    // spends on an overlay.
    //
    // It is the one rule on this list that is not a control, and that is the whole
    // argument for it. Everything else here is something you press, pick or focus; this
    // is the boundary the terminal lives inside, and `docs/DESIGN.md`'s radius section
    // gives it a corner of its own on the same grounds — being noticed as a shape is its
    // job. What keeps that from being a licence for tinted regions is the fill scan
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
        `a 1px outline, a prompt glyph, a ${FILL_ROLE}, and the ` +
        `seam. Add the rule with the role it plays, or find the role it already has.`,
    ).toEqual(Object.keys(ENUMERATED).sort());
  });

  it("ends_the_marks_gradient_on_the_accent_and_lets_it_paint_nothing_else_anywhere", () => {
    // The scan is over SVG paint attributes rather than `background`, because the mark is
    // an SVG and the stylesheet-side fill census below cannot see it. Three spellings and
    // not one: the mark stopped painting a flat accent rectangle when it became the
    // two-bar T, so a scan that still looked only for `fill=` would find nothing at all
    // and report that as a clean result for the rest of the product too.
    const painted = SOURCES.flatMap((s) =>
      [...s.text.matchAll(/(?:fill|stroke|stopColor)="var\(--tervin-accent\)"/g)].map((m) =>
        at(s.name, s.text, m.index),
      ),
    );
    expect(painted.map((p) => p.split(":")[0])).toEqual(["components/Mark.tsx"]);

    // **The shape this bounds has changed twice and the claim has not.** The first mark
    // was two tapered halves around a 6-unit seam and this asserted the seam was a line;
    // the second was a prompt chevron with a block caret after it and the assertion became
    // a bound on the caret's area. The third was the design's italic T and the fourth is
    // the same two bars upright on a tile, both filled edge to edge with a blend, so there
    // is no small element to bound any more, and a bound on area would fail a mark that
    // is drawn exactly right.
    //
    // What is defended is what was always being defended: that the accent's appearance in
    // the mark is the *identity* the discipline's last entry names, and never a licence to
    // fill something else with the accent. So the mark's own paint is pinned instead: two
    // stops, both chrome tokens, in the order the design's gradient runs. The scan
    // above is what says nothing else in the product paints with the accent at all.
    const mark = SOURCES.find((s) => s.name === "components/Mark.tsx")!.text;
    expect(mark, "the mark is no longer drawn in the asset's own 512-unit box").toMatch(
      /viewBox="0 0 512 512"/,
    );
    const stops = [...mark.matchAll(/<stop offset="(\d)" stopColor="var\((--[\w-]+)\)" \/>/g)].map(
      (m) => [m[1], m[2]],
    );
    expect(
      stops,
      `The mark's fill is a two-stop <linearGradient> of chrome tokens: cyan, which is the ` +
        `running colour and has no name of its own, and the accent. It cannot be ` +
        `\`--tervin-gradient\`, because an SVG fill takes a paint server rather than a CSS ` +
        `gradient string, and it may not be a hex, because then the mark would stop ` +
        `taking the chrome.`,
    ).toEqual([
      ["0", "--tervin-role-coder"],
      ["1", "--tervin-accent"],
    ]);
    // **Two literals, and they are the tile's.** The logo of 2026-11-15 is the T on its
    // own near-black tile, and the tile is the same under every chrome by the design's
    // own drawing: its light lockup sets the dark tile on a white page. So the ground the
    // bars sit on is the logo's and not the chrome's, and it is written once as a fill
    // and a hairline. The bars still take the chrome, which is what the stops above pin,
    // and a third literal here is one chrome's mark becoming every chrome's.
    expect(
      [...mark.matchAll(/#[0-9A-Fa-f]{3,8}\b/g)].map(([hex]) => hex),
      "the mark writes a colour literal that is not its tile's fill or its tile's edge",
    ).toEqual(["#060911", "#1c2740"]);

    // And the glow, which is the other half of what the mark reads from the chrome. The
    // group is in the SVG under every chrome, because a component never asks which one is
    // on, and its opacity is the chrome's answer to whether it glows at all.
    expect(mark, "the mark's blurred copy is no longer the class the sheet draws").toMatch(
      /className="tervin-mark-glow"/,
    );
    expect(declaration(rule(".tervin-mark-glow"), "opacity")).toBe("var(--tervin-mark-glow)");
    // The hover is read off the mark's *parent* rather than off the mark: at 16 or 20
    // pixels the glyph is a target a pointer crosses by accident, and what a reader is
    // pointing at is the control it sits in. Written without naming that control, so a
    // second surface drawing the mark lights it too.
    expect(declaration(rule(":hover > .tervin-mark .tervin-mark-glow"), "opacity")).toBe(
      "var(--tervin-mark-glow-hover)",
    );
  });
});

/* ------------------------------------------------------------- the fills */

describe("the accent as a fill", () => {
  /**
   * Each fill, and the rule whose box bounds it.
   *
   * A modifier declares no geometry, so the size has to come from the class it is worn
   * with. `.btn-primary` is measured against `.btn-lg` rather than `.btn` because the
   * taller of the two is the one the limit has to hold for.
   */
  const FILL_SITES = [
    { selector: ".btn-primary", box: ".btn-lg", axis: "height" },
    { selector: ".btn-primary:hover:not(:disabled)", box: ".btn-lg", axis: "height" },
    // 32px, the inline-button rung, and the box is `.segmented-item` for the reason above
    // it: the modifier declares the fill and the base rule declares the geometry the fill
    // has to fit inside.
    {
      selector: '.segmented-item[aria-selected="true"]',
      box: ".segmented-item",
      axis: "height",
    },
    // 36px, and the box is `.nav-col > .nav-item` rather than `.nav-item`, which is the
    // whole reason the stacked rule declares a height of its own instead of inheriting
    // the default. A modifier declares no geometry, so a fill's bound has to be read
    // off the rule that draws the box — and here the box the fill lands in is the
    // stacked one, four pixels taller than the bar's.
    {
      selector: '.nav-col > .nav-item[aria-selected="true"]',
      box: ".nav-col > .nav-item",
      axis: "height",
    },
    // The short axis, like the drag handle two entries down: a seam is a line.
    { selector: ".run-seam-running", box: ".run-seam", axis: "width" },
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

  it("fills_only_the_controls_the_discipline_names", () => {
    const filled = rules()
      .filter((r) => accentIn(r.body, "background") || accentIn(r.body, "background-color"))
      .map((r) => r.selector);
    expect(filled.sort()).toEqual(FILL_SITES.map((s) => s.selector).sort());
  });

  it("keeps_every_accent_fill_inside_the_pill_rung", () => {
    // `FILL_CEILING_PX` and not a second copy of it: the bound is argued where that
    // constant is declared, and the role labels above read the same number, so the file
    // cannot publish one bound and enforce another the way it did while this said 44 and
    // every label said 30.
    const CEILING = FILL_CEILING_PX;
    const measured = FILL_SITES.map((site) => {
      const value = declaration(rule(site.box), site.axis);
      expect(value, `\`${site.box}\` declares no ${site.axis}`).not.toBeNull();
      return { selector: site.selector, across: pixels(value!) };
    });
    for (const { selector, across } of measured) {
      expect(
        { selector, overCeiling: across > CEILING },
        `The accent fills \`${selector}\`, which is ${across}px across. Teal at any ` +
          `size above a control is emphasis, and the discipline has no entry for ` +
          `emphasis — a tinted section background is on spec 20.8's list of what the ` +
          `product may not do.`,
      ).toEqual({ selector, overCeiling: false });
    }
    // Non-vacuity: a table of eight sites that all resolved to zero would pass the loop
    // above, and every one of these is a real declaration in the sheet. The 2 is the seam
    // beside a running run: the narrowest fill in the product, which is the shape a seam is
    // supposed to have. The 28 that used to sit third was the filter chip's, and it left
    // with the rest of the v2 surface vocabulary in 2c's retirement task; the Glow filter
    // chip carries the same recipe in `glow.css`, which this table does not read.
    //
    // **Nothing sits on the bound any more, and that is the one thing this list has lost.**
    // Three of them used to be exactly 30, which was a bound being tested by the
    // product rather than only by this file. The tallest filled control is 36 now, eight
    // under the ceiling, so the number below is argued rather than exercised. It is worth
    // writing down because the next control to reach 44 is the one that finds out whether
    // the argument holds.
    expect(measured.map((m) => m.across)).toEqual([36, 36, 32, 36, 2, 7, 17, 5]);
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

  it("holds_the_swatchs_gradient_to_hard_divisions_of_flat_colour_and_names_the_other_one", () => {
    const found = SOURCES.flatMap((s) =>
      [...s.text.matchAll(/(linear|radial|conic)-gradient\(([^`]*?)\)/g)].map((m) => ({
        where: at(s.name, s.text, m.index),
        stops: m[2]!,
      })),
    );
    // **Two now, and the second one is a chrome token rather than a call site.**
    //
    // The first is the chrome swatch: both halves of a chrome at once, which is the only
    // way to show the chrome you are *not* in. Spec 20.8 forbade gradients except this
    // seam, and the seam is a solid path rather than a blend, so what the swatch draws is
    // three flat bands with hard divisions between them and the assertions below hold it
    // to that.
    //
    // The second is `ChromeTokens.gradient` under Glow, and the rule it lives under is a
    // different one. The v3 specification's decision 1 replaced "no gradients" with
    // *gradient and glow encode state and focus only*, which is a claim about where a
    // value may be read rather than about whether it may exist. So a gradient in
    // `themes.ts` is a token like any other and is checked by
    // `a_gradient_a_glow_or_a_blur_appears_only_under_a_live_state_selector` in
    // `chrome.test.ts`, which is the test that enumerates the selectors allowed to paint
    // with it. The flat chromes fill the same field with their accent, which is why no
    // component ever asks which chrome it is in to find out whether it may blend.
    //
    // Both are named here rather than the scan being narrowed to one directory, because
    // the value of this assertion is that a *third* gradient has to be argued for. It was
    // three for the length of phase 2c, which had both copies of the swatch on disk;
    // `components/SettingsPanel.tsx` drew the third and 2c's retirement task deleted it,
    // so what is left is the chrome token and the picker Settings draws now.
    expect(found.map((f) => f.where.split(":")[0]).sort()).toEqual([
      "design/themes.ts",
      "surfaces/settings/appearance.tsx",
    ]);
    const swatch = found.find((f) =>
      f.where.startsWith("surfaces/settings/appearance.tsx"),
    )!;
    const bands = swatchBands(swatch.stops);
    // Furniture, the chrome's own rule, then the well. The middle band is 3% because a
    // `135deg` run across the 26px square is about 37px and 3% of that is 1.1px — see
    // the comment at the call site for why a rule had to be there at all.
    expect(bands).toEqual([
      { token: "bg", from: 0, to: 54 },
      { token: "line", from: 54, to: 57 },
      { token: "well", from: 57, to: 100 },
    ]);
    // The claim the two-stop version made, held over every pair: each band ends exactly
    // where the next begins. One position apart is a blend, and a blend is the thing
    // spec 20.8 does not allow anywhere in the product.
    for (let i = 1; i < bands.length; i++) {
      expect(
        bands[i]!.from,
        `The swatch's \`${bands[i - 1]!.token}\` and \`${bands[i]!.token}\` stops no longer ` +
          `meet at one position, which makes that seam a blend rather than a division ` +
          `and puts a gradient in the interface.`,
      ).toBe(bands[i - 1]!.to);
    }
  });

  it("keeps_every_seam_in_the_swatch_visible_under_every_chrome", () => {
    // Read off `CHROMES` rather than off a screenshot, because the defect this replaces
    // was invisible to every test in the repository and visible to anyone who opened
    // Settings: the chip was `bg` against `well` alone, and under Graphite that is
    // `#141514` against `#0E0F0E` — a seam of 1.05:1, one flat dark square where the
    // control's whole job is to show furniture *around* a well.
    //
    // The floor is the chrome's own answer to "how much separation is a division a
    // reader can see": `bg` against `line`, the rule it draws between its own regions
    // everywhere else. Not a threshold invented here — a threshold the product already
    // ships and the user already reads. Under Graphite it is 1.20:1 and under Paper
    // 1.26:1, and the seam that was there before clears neither.
    //
    // **The first seam is the floor**, so that one pass is arithmetic rather than a
    // measurement, and reading this test's green as two measurements would overstate it.
    // What it holds is every *other* seam to the reference the first one sets, and what
    // it holds all of them to is a colour distance. A distance is not a rendering: a
    // 1.1px band on a 135° diagonal inside a 26px chip is a different perceptual case
    // from a full-width rule between two panels, and nothing in this repository draws
    // the control to find out. Nobody has looked, so the claim here is about the values
    // and not about the chip.
    //
    // **One seam is under the floor, and it is enumerated rather than excused by moving
    // the floor.** The redesign lifted Graphite's ordinary well off `#050506` so that the
    // alt-screen well has somewhere darker to be, and the lifted well is nearer the rule
    // than the page is — so the chip's second seam went from 1.3845:1 to 1.2901:1 while
    // the floor stayed at 1.3599:1. It used to clear by 0.02 and then missed by 0.07,
    // which was the honest size of it: this seam was never comfortable.
    //
    // The violet pass took the well two levels darker again, from `#101014` to `#0F0E13`,
    // and the seam recovered to 1.3063:1 — still under the floor, by 0.05 instead of
    // 0.07. It is a partial recovery and is recorded as one rather than deleted, because
    // the entry has to carry its measured value for any further erosion to fail here. The
    // cost of the same two levels is at the other seam: `bg` against `well`, the two
    // fields the rule divides, fell from 1.0542:1 to 1.0411:1. Neither number changes
    // which side of the defect the chip is on — the flat square this test replaced
    // measured 1.05:1.
    //
    // **A second seam joined it with Glow, and it is the same seam under a chrome whose
    // page sits below its well.** Glow's `bg` is `#0A0B0F` and its `well` is `#0D0E14`,
    // so the rule between them divides two near-identical near-blacks. It is here for the
    // same reason as Graphite's: the entry carries its measured value, so any further
    // erosion fails rather than being renumbered. The chip is the one control in the
    // product that draws a whole chrome's worth of surfaces in 26 pixels, and it is the
    // first place a chrome with a very short value range shows that it has one.
    //
    // **Glow's number moved when `line` took the mockup's single border, and the miss got
    // smaller rather than larger.** `#232530` was +3/+4/+11 off `rgba(255,255,255,0.09)`
    // over the page, so the rule was bluer and lighter than anything the design draws;
    // `#202125` is that border resolved. Both halves of this comparison moved with it,
    // because the floor *is* `bg` against `line`: the floor fell 1.2914 to 1.2229 and the
    // seam 1.2649 to 1.1978, so the gap went from 0.027 to 0.025. That is the one shape
    // of renumbering this entry allows: the reference colour itself changed, and the
    // seam did not erode against it.
    const BELOW_THE_RULE: Record<string, number> = {
      "glow line/well": 1.1978,
      "graphite line/well": 1.3063,
    };

    const source = SOURCES.find((s) => s.name === "surfaces/settings/appearance.tsx")!;
    const gradient = /linear-gradient\(([^`]*?)\)/.exec(source.text)![1]!;
    const tokens = swatchBands(gradient).map((b) => b.token);
    const excused = new Set<string>();
    for (const chrome of CHROMES) {
      const floor = contrastRatio(chrome.tokens.bg, chrome.tokens.line);
      for (let i = 1; i < tokens.length; i++) {
        const before = chrome.tokens[tokens[i - 1]!];
        const after = chrome.tokens[tokens[i]!];
        expect(
          after.toLowerCase(),
          `Under ${chrome.name} the swatch draws \`${tokens[i - 1]}\` and \`${tokens[i]}\` ` +
            `at the same value, so that seam is not there and the chip is one flat field.`,
        ).not.toBe(before.toLowerCase());

        const seam = `${chrome.id} ${tokens[i - 1]}/${tokens[i]}`;
        const measured = Number(contrastRatio(before, after).toFixed(4));
        const stated = BELOW_THE_RULE[seam];
        if (stated !== undefined) {
          excused.add(seam);
          expect(
            measured,
            `${seam} is listed as the one seam under the floor, at ${stated}:1. It now ` +
              `measures ${measured}:1 — if it improved, delete the entry; if it fell ` +
              `further, the chip needs fixing rather than renumbering.`,
          ).toBe(stated);
          continue;
        }
        expect(
          measured,
          `Under ${chrome.name} the swatch's \`${tokens[i - 1]}\`/\`${tokens[i]}\` seam is ` +
            `weaker than the rule that chrome draws between its own regions, so the ` +
            `division is one the reader cannot resolve and the chip reads as broken.`,
        ).toBeGreaterThanOrEqual(Number(floor.toFixed(4)));
      }
    }
    // And the list holds nothing that is no longer a seam, which is how an exception
    // outlives the thing it excused.
    expect([...excused].sort()).toEqual(Object.keys(BELOW_THE_RULE).sort());
  });
});

/* ------------------------------------------------ states, and only states */

/* ------------------------------------------- the Glow library, enumerated apart */

/**
 * Every rule in `glow.css` that reaches for the gradient, the accent or a state colour.
 *
 * **A second census rather than an addition to the one above, and the split is the point.**
 * `ENUMERATED` is bound to `base.css`: the fill sites it measures resolve their bounds
 * through `--h-*` rungs declared in that sheet, and the roles it names ("2px nav
 * underline", and `FILL_ROLE`'s fill at or below 44px) are Paper Chrome's vocabulary.
 * The Glow library is a different vocabulary answering a different rule. Its colours are
 * enumerated for the same reason and by the same mechanism: the failure this file exists
 * to stop is not one bad rule, it is the twentieth good one, and a set nothing closes is
 * open.
 *
 * The rule the Glow half is held to is `design/chrome.test.ts`'s, not spec 20.8's: gradient
 * and glow encode state and focus only. That is asserted over selectors there and is a
 * different question from this one, which is *how many places reach for these colours at
 * all*. Both are worth having, and neither can be derived from the other.
 */
describe("the Glow components' accent and state colours, enumerated", () => {
  /** Every top-level rule in `glow.css`, comments blanked so its prose is not scanned. */
  function glowRules(): Array<{ selector: string; body: string }> {
    const css = GLOW_CSS.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
    return [...css.matchAll(/([^{}]*)\{([^{}]*)\}/g)].map(([, selector, body]) => ({
      selector: selector!.trim().replace(/\s+/g, " "),
      body: body!,
    }));
  }

  /**
   * The rule, and the role it plays, for every Glow rule that names a colour with meaning.
   *
   * Five colours are in scope: the gradient, the violet accent, the three glows, green,
   * amber and red, plus `--tervin-role-coder`, which is here for a reason rather than as
   * a sixth role of its own. Cyan is the design's *running* colour and no chrome token carries that
   * hue alone, so three state rules read it through the Coder role's name; the role's own
   * `color` rule is listed beside them so the scan reaches all four at once.
   *
   * The other four role colours are deliberately out of scope. Each is an identity per
   * agent role rather than a state, each is read by exactly one rule that does nothing but
   * set `color`, and folding them in would lengthen the list while saying nothing about the
   * discipline. `--tervin-muted` is out for the opposite reason: three pills read it
   * (paused, held and draft), and so does most of the secondary text in the product, so a
   * scan wide enough to catch the pills would drown this list. What keeps those three
   * honest is the word beside the dot.
   */
  const GLOW_ENUMERATED: Record<string, string> = {
    // The card's three state edges. Cyan and amber at 38% on the border with a hairline
    // ring of the same colour at 12% outside it, which are the design's own figures; the
    // violet ring is the selection and the focus ring together, softened to 40% because at
    // full strength a ring around a 300px card reads as a fill.
    ".glow-card.is-running": "state edge and ring, running",
    ".glow-card.is-waiting": "state edge and ring, waiting on you",
    ".glow-card.is-selected, .glow-card:focus-visible": "selection ring and focus ring",
    // The pill's ten inks, which are one declaration each: a local property the pill's
    // fill, border and text are all mixed from. They are the state-as-a-word rule's
    // colours, and the word is always beside them.
    ".glow-pill.is-running": "state ink, running",
    ".glow-pill.is-approved": "state ink, a spec that is approved",
    ".glow-pill.is-waiting": "state ink, waiting on you",
    ".glow-pill.is-clarifying": "state ink, a spec with open questions",
    ".glow-pill.is-done": "state ink, done",
    ".glow-pill.is-failed": "state ink, failed",
    ".glow-pill.is-executing": "state ink, a spec that is running",
    // `paused`, `held` and `draft` are the other three and are deliberately absent: all
    // three are `--tervin-muted`, which is the product's secondary-text grey and is read
    // by well over a hundred rules that say nothing about state. Widening the scan to
    // catch three pills would put every one of those in this list and the discipline
    // would be unreadable. What keeps them honest is the word beside the dot, which
    // `design/glow/pill.dom.test.tsx` asserts for all ten.
    ".glow-role-coder": "role identity, Coder",
    // The three glows, on the three states that are the statement rather than a record of
    // one. Keyed on `[data-live]` as well as the state, because `.is-executing` is not one
    // of `design/live.ts`'s eight and a glow keyed on it alone would be invisible to the
    // scan that holds the rule.
    ".glow-pill.is-running[data-live]": "glow, running",
    ".glow-pill.is-waiting[data-live]": "glow, waiting on you",
    ".glow-pill.is-executing[data-live]": "glow, a spec that is running",
    // A chip that is chosen: the gradient as the fill and the label as the hole it leaves,
    // which is the recipe the primary button uses one entry down.
    ".glow-chip.is-filter.is-selected": "gradient fill on a chosen control",
    // A stat chip's count, tinted, and the glow it carries only while the count is live.
    ".glow-chip-badge": "state tint on a count",
    ".glow-chip-badge[data-live]": "glow, a count that is still moving",
    // The primary action, and it is the design's one at-rest gradient besides the mark and
    // the criteria bar. `design/live.ts` argues it: a primary button is filled with the
    // accent because that is what a primary button is.
    ".glow-button.is-primary": "gradient fill and glow on the one action",
    // The same control with the state's red where the gradient was and no glow on it, for
    // a press that stops something already under way. The design's composer draws it by
    // swapping its Send in place, which is what separates this from the kebab's destructive
    // row below: a menu row stays a word in red because a list with one shouting member is
    // a list you misread.
    ".glow-button.is-danger": "state fill on a control that stops something running",
    // A disabled control's reason, in amber because it is a condition that has not been met
    // rather than a failure. Every component with a reason shares this one rule.
    ".glow-reason": "state ink on a disabled control's reason",
    // The chosen segment, the same fill recipe as the chip.
    ".glow-segmented-option.is-selected": "gradient fill on a chosen control",
    // A segment whose need is unmet: the reason on its own face, in the same amber.
    ".glow-segmented-option.is-unmet": "state ink on an unmet condition",
    // The switch that is on: the gradient as the track, and the violet glow on the thumb.
    ".glow-toggle.is-selected": "gradient fill on a control that is on",
    ".glow-toggle.is-selected::after": "glow on a control that is on",
    // A field whose variable is not set: a red edge at 40% and the sentence under it in
    // red. Two rules because one is the edge and one is the fact.
    ".glow-field.is-unset": "state edge, a variable that is not set",
    ".glow-field-note.is-resolved": "state ink, a variable that resolved",
    ".glow-field-note.is-unset": "state ink, a variable that is not set",
    // A destructive menu row. The one place in this library red is a label rather than a
    // condition, and it is the design's own treatment for Delete.
    ".glow-kebab-row.is-danger": "state ink on a destructive action",
    // The criteria meter's fill: the third at-rest gradient, argued in `design/live.ts`.
    // A proportion drawn as the product's own accent run, and it never moves. The
    // timeline's elapsed portion wears this same class, which is what keeps that list at
    // three names rather than one per element with the same claim to make.
    ".glow-bar-fill": "gradient fill on a proportion",

    // ---------------------------------------------------------- the composites

    // The select. The field's edge takes the accent at 50% while its list is open and the
    // list's own edge at 35%, which is the design's pair; the chosen row is a 14% tint
    // rather than a fill, because a filled row in a scrolling list reads as a button
    // somebody has to press again. The reason on an unavailable row is red because a
    // missing binary is a fact about this machine rather than a condition to wait out.
    ".glow-select-field.is-open": "accent edge on the control being answered",
    ".glow-select-list": "accent edge on a floating list",
    '.glow-select-row[aria-selected="true"]': "accent tint on the chosen row",
    ".glow-select-note.is-unavailable": "state ink, a runtime that is not on PATH",
    // The toast's four tones, one local property each, and no fill. The edge and the dot
    // take the tone; a coloured strip across the bottom of the window is the thing this
    // component must not become. There is deliberately no grey: paused and held are states
    // of work and never of a sentence.
    ".glow-toast.is-info": "tone, something started",
    ".glow-toast.is-good": "tone, something finished",
    ".glow-toast.is-warn": "tone, something needs a person",
    ".glow-toast.is-bad": "tone, something failed",
    // The modal. The accent on its edge and on its glyph tile is what says this surface has
    // taken the whole window; the subtitle chip is outlined in the running colour, which is
    // the design's own treatment for the name of the task a dialog is about.
    ".glow-modal": "accent edge on the surface that has taken the window",
    ".glow-modal-mark": "accent edge and ink on the dialog's own glyph",
    ".glow-modal-subtitle": "identity chip for the task the dialog is about",
    // A row waiting on you, at 4% rather than the pill's 7.8%: a pill is 20px of a card and
    // this is the full width of a panel, where the same alpha reads as a highlight somebody
    // applied. The word is still in the row, in the pill at its right.
    ".glow-row.is-waiting": "state tint on a row waiting on you",
    '.glow-row[aria-selected="true"]': "selection edge on the file the reader chose",
    // The tab strip's underline, which is the gradient and is read only from the selected
    // tab's own sibling selector. `[aria-selected="true"]` is one of `design/live.ts`'s
    // eight, so this is allowed by the rule rather than by an exception.
    '.glow-tab[aria-selected="true"] ~ .glow-tabs-underline': "gradient on the selection mark",
    // The rail. The current surface takes the accent at 7% as a fill and the gradient as a
    // 2px left border, both keyed on `aria-current` so there is one fact rather than two.
    // Its badge is amber because it counts what is waiting on you.
    ".glow-rail-item[aria-current]": "accent tint on the current surface",
    ".glow-rail-item[aria-current] .glow-rail-bar": "gradient on the current surface's mark",
    ".glow-rail-badge": "state ink and edge on a count of what is waiting",
    // The stat chip's five tones, as one local property each, and the three that can glow.
    // Green and neutral have no glow rule and cannot: a green count is a record of something
    // finished and a grey one counts nothing in particular, so neither is ever live.
    ".glow-stat.is-cyan": "state ink on a count of what is running",
    ".glow-stat.is-green": "state ink on a count of what is done",
    ".glow-stat.is-amber": "state ink on a count of what is blocked",
    ".glow-stat.is-violet": "state ink on a count the accent owns",
    ".glow-stat.is-cyan .glow-stat-badge[data-live]": "glow, a running count still moving",
    ".glow-stat.is-amber .glow-stat-badge[data-live]": "glow, a blocked count still moving",
    ".glow-stat.is-violet .glow-stat-badge[data-live]": "glow, an accent count still moving",
    // The graph. An edge is the accent at 40% when it is resolved and the running colour
    // while the handoff is in flight; the arrowheads are coloured here rather than on the
    // edge because a marker does not inherit paint from the element that points at it.
    ".glow-graph-edge": "accent stroke on a resolved handoff",
    ".glow-graph-edge[data-live]": "state stroke on a handoff in flight",
    ".glow-graph-arrow": "accent fill on a resolved handoff's arrowhead",
    ".glow-graph-arrow.is-live": "state fill on a live handoff's arrowhead",
    ".glow-graph-node.is-running .glow-graph-node-body": "state ring, a Thread that is running",
    ".glow-graph-node.is-waiting .glow-graph-node-body": "state ring, a Thread waiting on you",
    // The timeline's five event kinds, one local property each, and the same five colours
    // the design gives them: start cyan, handoff violet, approval amber, completion green,
    // failure red. Each dot carries its kind in an accessible name as well, because there
    // is no word beside it on the track.
    ".glow-timeline-dot.is-start": "event ink, a Thread started",
    ".glow-timeline-dot.is-handoff": "event ink, a handoff",
    ".glow-timeline-dot.is-approval": "event ink, an approval requested",
    ".glow-timeline-dot.is-completion": "event ink, a Thread completed",
    ".glow-timeline-dot.is-failure": "event ink, a Thread failed",
    // The charts. A line is drawn in the running colour, which is what a series of observed
    // numbers takes throughout this design; a bar row's tone is the caller's, from the same
    // five.
    ".glow-chart-stroke": "series ink on an observed line",
    ".glow-chart-area": "series ink under an observed line",
    ".glow-chart-bar-fill.is-cyan": "series ink on a counted row",
    ".glow-chart-bar-fill.is-green": "series ink on a counted row",
    ".glow-chart-bar-fill.is-amber": "series ink on a counted row",
    ".glow-chart-bar-fill.is-red": "series ink on a counted row",
    ".glow-chart-bar-fill.is-violet": "series ink on a counted row",
    // The diff. The row tints are the chrome's own diff pair, which is why they do not
    // appear here; what does is the ink on the line itself, green for an addition and red
    // for a removal, in both the unified and the two-column layouts.
    ".glow-diff-row.is-add .glow-diff-line": "state ink on an added line",
    ".glow-diff-row.is-del .glow-diff-line": "state ink on a removed line",
    ".glow-diff-side.is-add .glow-diff-line": "state ink on an added line, two columns",
    ".glow-diff-side.is-del .glow-diff-line": "state ink on a removed line, two columns",
  };

  it("names_every_glow_rule_that_reaches_for_the_gradient_the_accent_or_a_state_colour", () => {
    const meaningful =
      /var\(--tervin-(gradient|accent|accent-hi|accent-fill-hover|green|amber|red|glow-[a-z]+|role-coder)\)/;
    const found = glowRules()
      .filter((rule) => meaningful.test(rule.body))
      .map((rule) => rule.selector);

    expect(
      found.sort(),
      `A rule in glow.css names the gradient, the accent or a state colour and is not in ` +
        `the list above. The list is the discipline: every one of these colours means ` +
        `something, and a rule that reaches for one without a role is how a state colour ` +
        `becomes emphasis. Add the rule with the role it plays, or find the role it has.`,
    ).toEqual(Object.keys(GLOW_ENUMERATED).sort());
  });

  it("reads_cyan_through_the_coder_role_because_no_chrome_token_carries_it_alone", () => {
    // The one indirection in the library worth asserting rather than describing. The
    // design's running colour and its Coder role colour are the same `#22D3EE` under every
    // chrome, and `applyChrome` writes it once, under the role's name. So a rule that wants
    // the running colour reads the role token, and if cyan ever gains a name of its own
    // these are the rules that change.
    const cyan = glowRules()
      .filter((rule) => rule.body.includes("var(--tervin-role-coder)"))
      .map((rule) => rule.selector);
    expect(cyan.sort()).toEqual([
      ".glow-card.is-running",
      // The line chart's stroke and the area under it, plus a bar row a caller tones cyan.
      // A series of observed numbers is drawn in the running colour throughout this design,
      // which is the same claim the card's edge makes one line up: this is happening now.
      ".glow-chart-area",
      ".glow-chart-bar-fill.is-cyan",
      ".glow-chart-stroke",
      // The graph's live handoff, its arrowhead, and the ring on a Thread that is running.
      ".glow-graph-arrow.is-live",
      ".glow-graph-edge[data-live]",
      ".glow-graph-node.is-running .glow-graph-node-body",
      // The dialog's subtitle chip, which names the task the dialog is about.
      ".glow-modal-subtitle",
      ".glow-pill.is-approved",
      ".glow-pill.is-running",
      ".glow-role-coder",
      // A stat chip counting what is running, a timeline dot marking a Thread starting, and
      // a toast reporting that something began.
      ".glow-stat.is-cyan",
      ".glow-timeline-dot.is-start",
      ".glow-toast.is-info",
    ]);

    for (const chrome of CHROMES) {
      expect(
        chrome.tokens.roleCoder,
        `${chrome.id} no longer writes the design's cyan as the Coder role colour, so ` +
          `three state rules in glow.css are drawing a colour that is not the running one.`,
      ).toBe("#22D3EE");
    }
  });

  it("writes_no_colour_literal_of_its_own_in_any_of_those_rules", () => {
    // The whole library's colour rule, checked here as well as in
    // `design/components.test.ts` because this is the file a reader comes to with the
    // question "where may this colour appear". A hex in glow.css would be a colour no
    // chrome can reach, which is a rule with no role and no owner.
    //
    // Comments blanked first, for the reason every scan in this directory gives: the prose
    // in that sheet quotes the design file's own `#22D3EE14` while explaining why the rule
    // beside it is a `color-mix` instead, and a scan that read comments would fail the
    // file against its own documentation.
    const css = GLOW_CSS.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
    const literals = [...css.matchAll(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g)].map((m) => m[0]);
    expect(literals, `glow.css writes a colour literal.`).toEqual([]);
  });
});

describe("green, amber and red", () => {
  it("appear_only_where_they_report_a_state_and_never_as_emphasis", () => {
    const stateRules = rules()
      .filter((r) => /var\(--tervin-(green|amber|red)\)/.test(r.body))
      .map((r) => r.selector);
    // A dot, a chip's outline, a tone utility, and the outlined danger button. No fill,
    // no tinted panel, no coloured heading.
    //
    // `.chip-waiting` used to be the fifth and has left, which is a promotion rather
    // than a removal: it draws Paper Chrome's amber *block* now — `--tervin-amber-bg`,
    // `--tervin-amber-line`, `--tervin-amber-ink` — and this scan looks for the three
    // bare state colours. The block is the sanctioned way to tint a surface in a state
    // colour and the reason it is sanctioned is that it carries its own ink; a rule
    // reaching for `--tervin-amber` as a fill is what this list still refuses, and
    // `contrast.test.ts` is where the pill's own numbers are.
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
