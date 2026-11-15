/**
 * @vitest-environment jsdom
 *
 * The two claims spec 20.4 makes about the chrome/palette split, asserted rather than
 * described, with the first one **replaced** rather than relaxed.
 *
 * Paper Chrome had one idea: *the terminal well is always the darkest surface on screen;
 * chrome is furniture around it.* Before the split that idea was false in the code:
 * `SurfaceTokens.terminalBg` was documented "usually equal to `panel`", the default theme
 * set it to the very same value as the chrome panel, and four themes shipped a *light*
 * well. The first test here was what made it true.
 *
 * It is no longer the rule, and this file is where that was decided rather than where it
 * quietly stopped being enforced. **The design has two wells**: an ordinary one and a
 * darker one that takes over when a program claims the alternate screen. Tervin painted
 * the alt-screen value all the time, so it was already at the bottom of its range with
 * nowhere darker to go, and a full-screen `vim` arrived on exactly the rectangle the
 * shell had been on. A rule that makes the ordinary well the floor is a rule that forbids
 * the second well, and the second well is the design.
 *
 * So the ordering claim moved down one surface rather than being deleted:
 *
 * 1. **The alt-screen well is the darkest colour any chrome writes**, strictly, with
 *    no exceptions, where the old rule needed two names allowed to tie with the well.
 *    Measured through `relativeLuminance` off the properties `applyChrome` actually set
 *    on an element, so it keeps holding when a token moves and fails when a new one is
 *    added below the floor. What is *given up* is asserted too, because a rule that is
 *    merely absent is a rule somebody re-adds: the ordinary well may now sit above
 *    `panel`, and `the_ordinary_well_is_free_to_sit_above_the_chrome_around_it` says which
 *    surfaces it is above under which chrome so that a change to either is a decision.
 * 2. No palette carries a background at all. Not a light one, not a defaulted one, not
 *    an optional one: the field is gone, and a palette that grew one back would be a
 *    palette able to break claim 1 from the other side.
 *
 * **Two things changed when Glow arrived, and both are here rather than in a note.**
 *
 * The first is that a chrome's tokens are no longer all hex. Glow's panel is glass, its
 * scrim and its glows are `rgba(...)`, and its gradient, elevations and radii are not
 * colours at all. The scan used to require every written property to match a six-digit
 * hex, which was true by construction and is now false by design, so it does the work the
 * old assertion stood in for instead: a hex is measured as it is, an `rgba(...)` is
 * composited over that chrome's own background and measured, and every non-colour is
 * named in `NOT_A_COLOUR`. A property in neither set fails, which is the property the old
 * regex actually bought and the only one worth keeping.
 *
 * The second is `a_gradient_a_glow_or_a_blur_appears_only_under_a_live_state_selector`,
 * which is decision 1 of the v3 specification made checkable: *gradient and glow encode
 * state and focus only; an idle, unselected, not-running element carries neither.* That
 * is a rule about stylesheets rather than about tokens, so it is asserted over the
 * stylesheets as text.
 *
 * The third exit criterion, that switching chrome moves nothing but custom properties,
 * needs a mounted workspace and lives in `app.chromeswitch.dom.test.tsx`.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { REDESIGN_SHEETS } from "./redrawn";
import {
  CHROMES,
  CHROME_REQUIRED,
  DEFAULT_CHROME_ID,
  GLOW_CHROME_ID,
  GRAPHITE_CHROME_ID,
  PALETTES,
  PAPER_CHROME_ID,
  allPalettes,
  applyChrome,
  registerCustomPalettes,
  wellIsDark,
} from "./themes";
import { composite, relativeLuminance } from "./contrast";
import { GRADIENT_AT_REST_SELECTORS, LIVE_STATE_SELECTORS, withoutNegations } from "./live";

/** Every custom property `applyChrome` wrote, as name to value. */
function written(chromeId: string): Map<string, string> {
  const root = document.createElement("div");
  applyChrome(CHROMES.find((c) => c.id === chromeId)!, root);
  const out = new Map<string, string>();
  for (let i = 0; i < root.style.length; i++) {
    const name = root.style.item(i);
    if (name.startsWith("--")) out.set(name, root.style.getPropertyValue(name));
  }
  return out;
}

/**
 * The properties `applyChrome` writes that are not colours, each with what it is.
 *
 * Written out rather than detected, because "this value is not a colour" is a fact about
 * what the token is *for* and a pattern would only be a guess with a regular expression
 * in front of it. The consequence is the point: a token that is neither hex, nor
 * `rgba(...)`, nor on this list fails the ordering test naming itself, so a new
 * unmeasurable token cannot arrive by being unrecognised.
 */
const NOT_A_COLOUR = new Map<string, string>([
  ["--tervin-glass-blur", "a filter function: blur and saturate, or none"],
  ["--tervin-gradient", "a gradient under Glow and a flat accent under the others"],
  ["--tervin-glow-cyan", "a box-shadow"],
  ["--tervin-glow-violet", "a box-shadow"],
  ["--tervin-glow-amber", "a box-shadow"],
  // An opacity, because the mark's glow is a blurred copy of the mark's own shape rather
  // than a shadow cast by its box. `0` is how the flat chromes say they do not glow, and
  // it is the same answer the three box-shadows above give in the form a `<g>` can take.
  ["--tervin-mark-glow", "an opacity on the mark's blurred copy of itself"],
  ["--tervin-mark-glow-hover", "the same opacity while the pointer is on the mark"],
  ["--tervin-elevation-1", "a box-shadow"],
  ["--tervin-elevation-2", "a box-shadow"],
  ["--tervin-elevation-3", "a box-shadow"],
  ["--tervin-diff-add", "a color-mix over whatever surface the row sits on"],
  ["--tervin-diff-del", "a color-mix over whatever surface the row sits on"],
  ["--tervin-radius-panel", "a length"],
  ["--tervin-radius-card", "a length"],
  ["--tervin-radius-chip", "a length"],
  ["--tervin-radius-modal", "a length"],
  ["--tervin-radius-button", "a length"],
]);

const HEX = /^#[0-9a-fA-F]{6}$/;

/**
 * Every property that is a colour, resolved to the opaque colour a screen would show.
 *
 * A hex is itself. An `rgba(...)` is composited over that chrome's own `bg`, which is the
 * one backdrop a test can name: the glass is drawn over the page, the scrim is drawn over
 * whatever the dialog covers, and the page is the honest worst case for both. What the
 * blur behind the glass does to the sample is not modelled and cannot be.
 */
function colours(chromeId: string): Array<[string, string]> {
  const properties = written(chromeId);
  const bg = properties.get("--tervin-bg")!;
  const out: Array<[string, string]> = [];
  for (const [name, value] of properties) {
    if (NOT_A_COLOUR.has(name)) continue;
    if (HEX.test(value)) {
      out.push([name, value]);
      continue;
    }
    if (/^rgba?\(/.test(value)) {
      out.push([name, composite(value, bg)]);
      continue;
    }
    throw new Error(
      `${chromeId} writes ${name} as ${value}, which is neither a hex colour nor an ` +
        `rgba() this can composite, and is not named in NOT_A_COLOUR. Nothing can hold ` +
        `it to the floor, so say which of the two it is.`,
    );
  }
  return out;
}

describe("the two wells against the chrome around them", () => {
  for (const chrome of CHROMES) {
    it(`the_alt_screen_well_is_the_darkest_colour_${chrome.id}_writes`, () => {
      const properties = written(chrome.id);
      const floor = properties.get("--tervin-well-alt");
      expect(floor, "applyChrome must write the alt-screen well").toBeTruthy();

      const measured = colours(chrome.id);
      // Not a token count, which would drift with the superset: the claim is that the
      // scan reached the colours at all, so that an exception swallowed somewhere above
      // cannot leave two empty lists agreeing with each other.
      expect(measured.length, `${chrome.id} exposes no colours to measure`).toBeGreaterThan(20);

      // Every property is either measured or named as not a colour, and the two sets do
      // not overlap. This is what the old hex-only regex was really buying.
      const seen = new Set(measured.map(([name]) => name));
      const unclassified = [...properties.keys()].filter(
        (name) => !seen.has(name) && !NOT_A_COLOUR.has(name),
      );
      expect(unclassified, `${chrome.id} writes a property nothing classified`).toEqual([]);

      const floorLuminance = relativeLuminance(floor!);
      for (const [name, value] of measured) {
        if (name === "--tervin-well-alt") continue;
        expect(
          relativeLuminance(value),
          `${name} resolves to ${value}, which is not above the alt-screen well at ` +
            `${floor}. A full-screen program going darker than the shell it came from ` +
            `is the whole of what the second well says, and it can only say it while ` +
            `nothing else the chrome writes is down there with it.`,
        ).toBeGreaterThan(floorLuminance);
      }
    });
  }

  it("the_ordinary_well_is_free_to_sit_above_the_chrome_around_it", () => {
    // The rule this file gave up, written as what it was traded for rather than left as
    // an absence. Under Graphite four distinct colours are below the well, arriving under
    // six property names because the near-black ramp is shared, where the old rule said
    // none could be. Under Paper the well is still the floor of the chrome, because
    // Paper's well has not migrated to the design's white. Under Glow the page is below
    // its well by design, and so is the scrim drawn over the page and the ink a primary
    // button's label punches through the accent as. All of them are stated, so that any
    // one moving is a decision somebody makes here.
    //
    // `--tervin-role-ink` is the fourth and the newest. It is the design's `#0A0B0F`, a
    // shade under Glow's `#0D0E14` well, and being darker than the well is not a defect
    // for it: it is never drawn on the well. It is the glyph inside a filled role tile,
    // standing on cyan, green, violet, blue or grey, and `contrast.test.ts`'s role-tile
    // family measures it against all five. `well.test.ts` exempts it from the same two
    // rules, with the argument written out there.
    const below = (chromeId: string) => {
      const well = relativeLuminance(written(chromeId).get("--tervin-well")!);
      return colours(chromeId)
        .filter(([name, value]) => name !== "--tervin-well" && relativeLuminance(value) < well)
        .map(([name]) => name)
        .sort();
    };

    expect(
      below(GLOW_CHROME_ID),
      `Which of Glow's colours are darker than its well changed. Glow is drawn on a page ` +
        `below its own well, which is the near-black the design puts under glass.`,
    ).toEqual([
      "--tervin-accent-ink",
      "--tervin-bg",
      "--tervin-role-ink",
      "--tervin-scrim",
      "--tervin-well-alt",
    ]);

    expect(
      below(GRAPHITE_CHROME_ID),
      `Which of Graphite's colours are darker than its well changed. The well is the ` +
        `redesign's #0F0E13 and sits above the page, the panel and the sunk surface ` +
        `painted from it: it is identified by being a bounded surface with its own ink, ` +
        `not by being the darkest thing on screen.`,
    ).toEqual([
      "--tervin-bg",
      "--tervin-glass",
      "--tervin-hover",
      "--tervin-panel",
      "--tervin-raised",
      "--tervin-role-ink",
      "--tervin-scrim",
      "--tervin-well-alt",
      "--tervin-well-line",
    ]);

    // Paper's, and it is still one name: the floor a program drops to.
    //
    // **`--tervin-role-ink` is in Glow's list and Graphite's and not this one**, which
    // looks inconsistent and is not. The ink is `#0A0B0F` under all three; what moves is
    // the well. Paper's is `#0A0A0C` — the darkest ordinary well any chrome writes — so
    // the same ink that sits a shade *under* Glow's `#0D0E14` sits a shade *over* this
    // one. Nothing about the role tile changes: the glyph is on a role's colour under
    // every chrome and is measured there. Its scrim is the same
    // near-black ink as the dark chromes' and is *not* here, which is the compositing
    // rule doing its job rather than an inconsistency: a translucent value is resolved
    // over the chrome's own page, and 42% of near-black over an off-white page is a light
    // colour. That is what the wash actually looks like there. Nothing else the light
    // chrome writes goes under a near-black well, which is what makes the six pinned
    // well-interior colours legible on it under all three chromes at once.
    expect(below(PAPER_CHROME_ID)).toEqual(["--tervin-well-alt"]);
  });

  it("both_wells_are_dark_under_every_chrome_including_the_light_one", () => {
    // What a program asking about its background is told, and the one place the chrome's
    // own light/dark is the *wrong* answer: Paper is a light chrome with a near-black
    // well, so a TUI told "light" would draw dark text into a black rectangle.
    //
    // Both wells, because `wellIsDark` takes no argument saying which: the program asking
    // is usually the one about to claim the grid, so the well it is answered about and
    // the well it will draw on are not the same rectangle. That is only sound while every
    // well is dark, which is asserted here rather than assumed there.
    for (const chrome of CHROMES) {
      expect(wellIsDark(chrome)).toBe(true);
      const properties = written(chrome.id);
      for (const name of ["--tervin-well", "--tervin-well-alt"]) {
        expect(relativeLuminance(properties.get(name)!), `${name} under ${chrome.name}`)
          .toBeLessThan(0.5);
      }
    }
    expect(CHROMES.find((c) => c.id === PAPER_CHROME_ID)!.appearance).toBe("light");
  });

  it("exactly_three_chromes_ship_and_glow_is_the_default_and_one_is_light", () => {
    // The v3 specification's decision 1, and the fifteen palettes below are deliberately
    // not an exception to it. A fourth chrome is a product decision and would land here
    // first. The order is the order Settings offers them in, so the default is first.
    expect(CHROMES.map((c) => c.id)).toEqual([
      GLOW_CHROME_ID,
      GRAPHITE_CHROME_ID,
      PAPER_CHROME_ID,
    ]);
    expect(DEFAULT_CHROME_ID).toBe(GLOW_CHROME_ID);
    expect(CHROMES.map((c) => c.appearance)).toEqual(["dark", "dark", "light"]);
  });

  it("every_token_a_chrome_declares_reaches_a_custom_property_or_is_named_as_not", () => {
    // Two tokens are deliberately not custom properties, and they are named here rather
    // than left as a gap somebody would later "fix" by writing them: `selection` and
    // `selectionInactive` are composited by xterm.js over the cell underneath, so they are
    // translucent, and no stylesheet reads either. One custom property has no token of
    // its own for the reverse reason: `--tervin-hover` is the raised surface, so it tracks
    // `panel2` rather than being a fourth near-identical value somebody has to keep in
    // step.
    const notWritten = new Set(["selection", "selectionInactive"]);
    const withoutAToken = 1;

    for (const chrome of CHROMES) {
      const properties = written(chrome.id);
      const declared = CHROME_REQUIRED.filter((k) => !notWritten.has(k));
      expect(properties.size).toBe(declared.length + withoutAToken);
      expect(properties.get("--tervin-hover")).toBe(properties.get("--tervin-raised"));
      expect(chrome.tokens.selection).toMatch(/^rgba\(/);
      expect(chrome.tokens.selectionInactive).toMatch(/^rgba\(/);
    }
  });
});

/**
 * Decision 1 of the v3 specification, over the stylesheets rather than over the tokens.
 *
 * *Gradient and glow encode state and focus only. An idle, unselected, not-running
 * element carries neither.* A token cannot hold that rule, because the token is the same
 * string wherever it is read; only the selector that reads it says whether the element is
 * live. So the scan is over CSS text: every declaration that paints with the gradient,
 * casts one of the three glows, or blurs its backdrop has to sit under a selector that
 * says the element is doing something.
 *
 * **Blur is the one exception and it is enumerated.** Glass is the material a panel is
 * made of rather than a state it is in, so `backdrop-filter` is allowed on the surfaces
 * the design says are glass and on nothing else. The design's own sentence is the reason
 * the list is short: blur over the flat background is invisible, so glass reads on
 * overlays, the palette, modals, the dock and anything drawn over the terminal well, and
 * a board column that faked depth behind it would be drawing a material that is not
 * there.
 *
 * **`glow.css` paints all four shapes and every one of them is under a selector that
 * allows it**, so the list this scan returns is empty for the reason the rule is about
 * rather than because there was nothing to read: the gradient on a primary button, a
 * chosen chip and the criteria bar; the three glows on the pill's live states, a stat
 * badge and the graph's node; the bloom as a `drop-shadow` on an SVG circle; the blur on
 * the panel, the card, the modal, the toast, the kebab and the select's list. The positive
 * control below is still not optional, because an empty answer is what a broken scan gives
 * too: it runs the same code over a sheet written to fail. The scan found the file without
 * being told, because it walks the directory rather than naming one.
 */
describe("where a gradient, a glow and a blur are allowed to appear", () => {
  /**
   * The design directory, found from the working directory.
   *
   * The same two candidates `accessibility.dom.test.tsx` tries, and for the same reason:
   * jsdom rewrites `import.meta.url`, and vitest's root is `ui/` while the command is
   * normally run from the repository root.
   */
  function designDir(): string {
    for (const candidate of ["ui/src/design", "src/design"]) {
      const path = resolve(process.cwd(), candidate);
      if (existsSync(path)) return path;
    }
    throw new Error(`ui/src/design was not found from ${process.cwd()}`);
  }

  const DESIGN = designDir();

  /** Every stylesheet under `ui/src/design`, comments blanked, as selector and body. */
  function rulesOf(css: string): Array<{ selector: string; body: string }> {
    const blanked = css.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "));
    return [...blanked.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({
      selector: m[1]!.trim().replace(/\s+/g, " "),
      body: m[2]!,
    }));
  }

  /**
   * Every stylesheet under `ui/src/design`, at any depth.
   *
   * Recursive, and it was not until `glow.css` landed. The docblock above has said since
   * this scan was written that it "picks that file up the moment it exists because it
   * walks the directory rather than naming a file", and a flat `readdirSync` does not
   * walk into `design/glow/`, which is where every rule this scan exists to check now
   * lives. A scan that reads none of the files it is about reports a clean result, which
   * is the failure the positive control below was written to rule out and could not have,
   * because the control runs over a fixture rather than over the corpus.
   */
  function sheetsUnder(dir: string, prefix = ""): Array<{ name: string; text: string }> {
    const out: Array<{ name: string; text: string }> = [];
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      const label = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) out.push(...sheetsUnder(path, label));
      else if (entry.name.endsWith(".css")) out.push({ name: label, text: readFileSync(path, "utf8") });
    }
    return out;
  }

  /**
   * **Every stylesheet the app ships, not only the design system's.**
   *
   * This read `sheetsUnder(DESIGN)` and so enforced the rule over `ui/src/design/` alone,
   * while four sheets sat outside it — `components/launch.css`, `surfaces/board/board.css`,
   * `surfaces/history/history.css` and `surfaces/terminal/terminal.css`. A surface could
   * cast an ambient glow from its own sheet and nothing here would have read the file.
   *
   * It is the same defect `CLAUDE.md` names about the surface list, one level down: the
   * claim is about the product and the scan was about a directory, and the two came apart
   * silently the first time somebody put a stylesheet somewhere reasonable.
   * `design/motion.test.ts` already walked `ui/src` for exactly this reason and its own
   * comment says so; the two scans read the same corpus now.
   */
  // Less the two sheets spec 048 added for Tailwind, which `redrawn.ts` names and says
  // who holds: this scan reads selectors written for `base.css`'s live states, and
  // `tailwind-usage.test.ts` holds the same rule over the new code by class.
  const SHEETS = sheetsUnder(join(DESIGN, "..")).filter((s) => !REDESIGN_SHEETS.includes(s.name));

  /**
   * The selectors a gradient, a glow or a blur may appear under.
   *
   * `design/live.ts` owns both halves and says why they are two arrays rather than one.
   * This rule is about paint, so it reads the union: the eight states, plus the three
   * elements that carry the gradient at rest because it is what they are rather than
   * something they are doing. `motion.test.ts` reads only the eight, because a loop may
   * sit on a state and may not sit on an identity.
   *
   * The counts are asserted below rather than only written here, because a sentence about
   * the length of an imported array is a sentence that goes stale silently: the second list
   * was two entries when this comment was written and gained the criteria bar's fill.
   */
  const LIVE = [...LIVE_STATE_SELECTORS, ...GRADIENT_AT_REST_SELECTORS];

  /**
   * The surfaces the design says are made of glass, and which may therefore blur.
   *
   * Every name here has a rule that blurs, which is the whole point of an allowlist: a
   * name with no rule behind it is permission granted in advance, and the two that had
   * none, `.glow-palette` and `.glow-dock`, were removed rather than left waiting. Phase
   * 2b rebuilds the shell and brings both back with the rules that need them, and adding a
   * name here at that moment is one line in the commit that draws it.
   */
  const GLASS = [
    ".glow-panel",
    ".glow-card",
    // The Board's stat chip, which the mockup draws on the same fill and with the same
    // `backdrop-filter` as the task card at line 118. It is here for the card's reason
    // rather than for a new one: it is not a modifier a caller opts into, because every
    // state of it in the component sheet carries the blur.
    ".glow-stat",
    ".glow-modal",
    ".glow-toast",
    ".glow-kebab",
    ".glow-select-list",
  ];

  /**
   * Every declaration in one stylesheet that must justify itself, as a sentence.
   *
   * Four shapes, and each is the shape the rule is written about: the gradient painted
   * as a background or a border, a glow cast as a box-shadow, a glow cast as a
   * `drop-shadow` filter, and a backdrop blurred. A glow read into any other property is
   * not a glow, and a gradient read into `mask-image` is not colour, so neither is caught
   * here and neither should be.
   *
   * **The `drop-shadow` arm arrived with the orchestration graph and it closes a real
   * hole.** A `box-shadow` cannot bloom an SVG circle, because the shadow follows the
   * element's box rather than its shape, so the one glow in this product that had to be
   * drawn as a filter was the one glow this scan could not see. It is matched on the
   * function rather than on a token, because a `drop-shadow` takes a colour and not a
   * `box-shadow` value, so the three glow tokens can never appear inside one and a
   * token-shaped pattern would have gone on matching nothing.
   */
  function offences(sheet: { name: string; text: string }): string[] {
    const found: string[] = [];
    for (const rule of rulesOf(sheet.text)) {
      // `withoutNegations` first: `:not(.is-selected)` says the element is *not* selected,
      // and reading it as a live state licensed the gradient on exactly the elements the
      // rule is about. `design/live.ts` owns the stripper, so `motion.test.ts` asks the
      // same question the same way.
      const selector = withoutNegations(rule.selector);
      const allowedHere = LIVE.some((state) => selector.includes(state));
      const glassHere = GLASS.some((surface) => selector.includes(surface));

      for (const [, property] of rule.body.matchAll(
        /(background|background-image|border|border-image|border-color)\s*:[^;]*var\(--tervin-gradient\)/g,
      )) {
        if (!allowedHere) found.push(`${sheet.name} ${rule.selector} { ${property}: gradient }`);
      }
      for (const [, glow] of rule.body.matchAll(
        /box-shadow\s*:[^;]*var\((--tervin-glow-[a-z]+)\)/g,
      )) {
        if (!allowedHere) found.push(`${sheet.name} ${rule.selector} { box-shadow: ${glow} }`);
      }
      // `filter` and not `backdrop-filter`, which the arm below owns: the negative
      // lookbehind is what keeps a blurred backdrop from being reported twice under two
      // different rules with two different arguments.
      if (/(?<!backdrop-)filter\s*:[^;]*drop-shadow\(/.test(rule.body) && !allowedHere) {
        found.push(`${sheet.name} ${rule.selector} { filter: drop-shadow }`);
      }
      if (/backdrop-filter\s*:/.test(rule.body) && !allowedHere && !glassHere) {
        found.push(`${sheet.name} ${rule.selector} { backdrop-filter }`);
      }
    }
    return found;
  }

  it("a_gradient_a_glow_or_a_blur_appears_only_under_a_live_state_selector", () => {
    // **The corpus, by name.** `length > 1` was the only guard here and it passed for as
    // long as this scan read `ui/src/design/` alone — two sheets in, four surfaces'
    // sheets out, and a clean result either way. Naming them is what makes the *scope* of
    // the rule a claim rather than a side effect of where the walker was pointed: a new
    // stylesheet fails here until somebody adds it deliberately, and narrowing the walker
    // back to `design/` fails here too.
    expect([...SHEETS.map((s) => s.name)].sort()).toEqual([
      "components/launch.css",
      "design/base.css",
      "design/fonts.css",
      "design/glow/glow.css",
      "design/legacy.css",
      "surfaces/board/board.css",
      "surfaces/history/history.css",
      "surfaces/terminal/terminal.css",
    ]);
    expect(
      SHEETS.flatMap(offences),
      `A stylesheet paints a gradient, casts a glow or blurs a backdrop on an element ` +
        `that is not saying anything. Decision 1 of the v3 specification is that ` +
        `gradient and glow encode state and focus only: an idle, unselected, ` +
        `not-running element carries neither, and glass is honest about where it shows.`,
    ).toEqual([]);
  });

  it("reads_the_two_lists_at_the_lengths_design_live_ts_actually_declares", () => {
    // The docblock above says "eight states" and "three elements", and a sentence about
    // the length of an imported array goes stale in silence: the second list was two
    // entries when that paragraph was written and gained the criteria bar's fill. So the
    // numbers are read back, and a name added to either list fails here until the prose
    // that describes it is corrected.
    expect(LIVE_STATE_SELECTORS).toHaveLength(8);
    expect(GRADIENT_AT_REST_SELECTORS).toHaveLength(3);
    expect(LIVE).toHaveLength(11);
  });

  it("every_surface_named_as_glass_has_a_rule_in_the_sheets_that_blurs", () => {
    // The allowlist above is permission, and permission granted before a rule exists is
    // permission nobody is holding to anything: `.glow-palette` and `.glow-dock` sat in it
    // for a whole task with no rule anywhere in the tree, so the scan was pre-authorising
    // two surfaces it could not see. Phase 2b writes both, and this is what asks for the
    // name to arrive in the same commit as the rule that needs it.
    const blurring = SHEETS.flatMap((sheet) =>
      rulesOf(sheet.text)
        .filter((rule) => /backdrop-filter\s*:/.test(rule.body))
        .map((rule) => rule.selector),
    );
    expect(
      GLASS.filter((surface) => !blurring.some((selector) => selector.includes(surface))),
      `A surface is named as glass and no rule blurs it. Glass is a material rather than ` +
        `a state, so a name here exempts that surface from the live-state rule above; a ` +
        `name with nothing behind it exempts a surface nobody has drawn yet.`,
    ).toEqual([]);
  });

  it("the_same_scan_fails_on_a_stylesheet_written_to_break_the_rule", () => {
    // The positive control, and it is what makes the green above worth reading: an empty
    // list of offences is also what a scan that has stopped reading anything returns, and
    // the corpus cannot tell the two apart. One rule per shape the scan looks for, plus
    // three that are allowed so the control cannot pass by rejecting everything: a blur on
    // a named glass surface, a gradient under a live state, and a bloom under one.
    //
    // **The last rule is the negation case.** `:not(.is-selected)` names a live state and
    // says the element is not in it, and the scan read that as permission until
    // `withoutNegations` was put in front of the question, which made the rule about
    // *unselected* chips the one licensed to paint the chosen chip's gradient.
    const broken = {
      name: "control.css",
      text: `
        .x { background: var(--tervin-gradient); }
        .y { border: 1.5px solid var(--tervin-gradient); }
        .z { box-shadow: var(--tervin-glow-cyan); }
        .w { filter: drop-shadow(0 0 10px color-mix(in srgb, var(--tervin-amber) 67%, transparent)); }
        .board-column { backdrop-filter: var(--tervin-glass-blur); }
        .glow-modal { backdrop-filter: var(--tervin-glass-blur); }
        .tab.is-selected { background: var(--tervin-gradient); }
        .node.is-running { filter: drop-shadow(0 0 10px var(--x)); }
        .chip:not(.is-selected) { background: var(--tervin-gradient); }
      `,
    };
    expect(offences(broken).sort()).toEqual([
      "control.css .board-column { backdrop-filter }",
      "control.css .chip:not(.is-selected) { background: gradient }",
      "control.css .w { filter: drop-shadow }",
      "control.css .x { background: gradient }",
      "control.css .y { border: gradient }",
      "control.css .z { box-shadow: --tervin-glow-cyan }",
    ]);
  });
});

describe("what a palette is allowed to own", () => {
  /**
   * Anything that could be a background, however it is spelled.
   *
   * Written as a pattern rather than as the one field that was deleted, because the
   * failure this guards against is somebody adding it back under a name that reads as
   * harmless — `bg`, `backdrop`, `terminalBg`, `well`. The rule is not "do not use the
   * old name", it is that the background is not the palette's to hold.
   */
  const BACKGROUNDISH = /bg|background|well|backdrop|canvas|surface/i;

  it("no_shipped_palette_carries_a_background_field_of_any_kind", () => {
    for (const palette of PALETTES) {
      const offending = Object.keys(palette).filter((k) => BACKGROUNDISH.test(k));
      expect(
        offending,
        `${palette.id} carries ${offending.join(", ")}. The well is chrome-owned by ` +
          `decree: a palette that can name a background can put a light rectangle in ` +
          `the middle of the workspace, which is the thing spec 20.4 exists to stop.`,
      ).toEqual([]);
      // The sixteen slots are a separate object and are *not* subject to this: `black`
      // is a background a program paints with, and every terminal ever shipped has one.
      expect(Object.keys(palette.ansi)).toContain("black");
    }
  });

  it("a_palette_a_user_registers_cannot_smuggle_one_in_either", () => {
    // The registry drops anything that is not a palette field, so a hand-edited file
    // with a `terminalBg` in it is loaded *without* it rather than refused — and the
    // background it names never reaches anything that paints.
    const { registered, migrated } = registerCustomPalettes([
      {
        id: "smuggler",
        name: "Smuggler",
        note: "Carries a background it is not allowed to have.",
        drawnFor: "dark",
        foreground: "#E5E8E5",
        cursor: "#68AEA5",
        surface: { terminalBg: "#FFFFFF", terminalFg: "#E5E8E5", cursor: "#68AEA5" },
        ansi: Object.fromEntries(
          Object.entries(PALETTES[0]!.ansi).map(([k, v]) => [k, v]),
        ),
      },
    ]);

    expect(registered).toHaveLength(1);
    const stored = registered[0]! as unknown as Record<string, unknown>;
    expect(Object.keys(stored).filter((k) => BACKGROUNDISH.test(k))).toEqual([]);
    // And it was said out loud rather than dropped quietly — the whole reason
    // `migrated` exists beside `rejected`.
    expect(migrated).toHaveLength(1);
    expect(migrated[0]).toContain("chrome colours were");

    registerCustomPalettes([]);
    expect(allPalettes()).toHaveLength(PALETTES.length);
  });
});
