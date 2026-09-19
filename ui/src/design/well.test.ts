/**
 * @vitest-environment jsdom
 *
 * What the well is made of, and what the chrome is not allowed to do to it.
 *
 * `chrome.test.ts` measures the token set: nothing any chrome writes is darker than
 * the well. `app.well.dom.test.tsx` measures the mounted workspace: nothing painted
 * behind the well is as dark as it. This file measures the half neither can reach — the
 * stylesheet — and the claim spec 20.5 adds to 20.4's:
 *
 * > The well does not move with the chrome. Only its background does, by one step, and
 * > everything drawn *inside* it is the same colour under Paper as under Graphite.
 *
 * That is the brief's own reason for pinning six well-content values: a screenshot of
 * output is the same artefact under any chrome. Tervin's own bars sit on that same
 * dark rectangle — the sticky command header, the broadcast and secure-input marks, the
 * scrollback and jump-to-bottom strips, and the two that speak for a stopped session —
 * so they are part of the artefact and not of the furniture around it.
 *
 * Read out of `base.css` as text rather than through a rendered stylesheet because
 * `vitest.config.ts` leaves `css` off, so jsdom applies none: a class-borne background is
 * invisible to a DOM test. Reading the file is what `tokens.test.ts` and
 * `token-values.test.ts` already do, and it is where the evidence is — the rule is
 * written in a source file and the value it names is written in a source file.
 *
 * None of the three composites anything, and since spec 23.7.3 one thing does.
 * `tests/e2e/appearance.e2e.ts`'s `the_well_is_the_darkest_surface_the_window_paints`
 * decodes a screenshot of the real window and takes the most common colour of the well,
 * the top bar, the status rail, the page gutter and an open overlay card, then ranks them
 * by the luminance `contrast.ts` computes. Tokens, declarations, mounted elements and
 * pixels now all say it; this file is the one that says which *rule* is responsible, which
 * is what a person fixing it needs.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CHROMES, applyChrome } from "./themes";
import { WCAG, contrastRatio, isHexColor, relativeLuminance } from "./contrast";

// Not the `new URL("./", import.meta.url)` its two sibling files use, and that is not a
// preference: Vite rewrites that expression into a resolved asset URL under the browser
// transform this file gets for `applyChrome`'s DOM, so it resolves to `/src/design` and
// the read fails. `import.meta.url` on its own is left alone.
const BASE_CSS = readFileSync(join(dirname(fileURLToPath(import.meta.url)), "base.css"), "utf8");

/**
 * Every custom property `applyChrome` writes for one chrome, as name → value.
 *
 * The same read `chrome.test.ts` makes, and deliberately the same shape: the authority
 * on what a property holds is what the function actually set, not a second table here
 * that could agree with the tokens while disagreeing with the code.
 */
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
 * Every rule in `base.css` whose selector names a surface inside the well.
 *
 * The body of a CSS rule contains no braces, so this finds rules nested in an `@media`
 * or a `@keyframes` block as readily as top-level ones — which matters, because the
 * bell's fade lives in both.
 *
 * `.pane-head` is in the list and is not a `.well-strip`, which is the one entry worth a
 * line. Every other bar on that edge is Tervin interrupting and is painted on
 * `--tervin-well-raised`, so `.well-strip` catches it; the pane header has no fill at all
 * because it *is* the top edge of the well rather than something laid over it. Matching
 * on the class it wears would therefore have missed the one rule on the well that draws
 * only ink and a hairline — which is precisely the shape of rule this file exists to
 * check, since ink is what goes invisible when it comes out of the chrome.
 *
 * `.block-card` is the fourth prefix and it joined with phase 2d's Block card. It is not a
 * `.well-strip` either, and for a reason that is nearly the pane header's inverted: a card
 * is not laid *over* the grid, it is the grid's own rows tinted, with a header drawn on the
 * row the shell wrote its prompt on. Every colour in it is therefore read against the well
 * and against the card, and both assertions below apply to it unchanged.
 */
function wellRules(): Array<{ selector: string; body: string }> {
  const withoutComments = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
  const rules = /([^{}]*)\{([^{}]*)\}/g;
  const out: Array<{ selector: string; body: string }> = [];
  for (const [, selector, body] of withoutComments.matchAll(rules)) {
    const name = selector!.trim();
    if (/\.well-strip|\.terminal-surface|\.pane-head|\.block-card/.test(name)) {
      out.push({ selector: name, body: body! });
    }
  }
  return out;
}

/** Every `var(--name)` a rule body reads. */
function tokensIn(body: string): string[] {
  return [...body.matchAll(/var\(\s*(--[A-Za-z0-9_-]+)/g)].map((m) => m[1]!);
}

/**
 * The three names that are grounds rather than things drawn on a ground.
 *
 * `--tervin-well` is the well itself. `--tervin-well-alt` is the other well, the one a
 * pane drops to when a program claims the grid — darker than the well by decree, which is
 * the opposite of the rule below and the reason it has to be named here rather than
 * caught by it. `--tervin-well-line` is the well's boundary with the chrome and is equal
 * to the well under Paper on purpose: against light chrome a dark slab needs no rim, and a
 * lighter one reads as a bevel. Every other colour drawn on either well has to lift off
 * it.
 */
const AT_WELL_DEPTH = new Set(["--tervin-well", "--tervin-well-alt", "--tervin-well-line"]);

/**
 * The one token here that is drawn on the well's rules but not on the well.
 *
 * `--tervin-role-ink` is the glyph inside a filled role tile on a Block card's header. The
 * tile is filled with the *role's* colour and the glyph stands on that, so neither rule
 * below is asking the right question about it:
 *
 * - *Never out of the chrome* exists because Paper inverts — its ink is near-black and its
 *   panels near-white, so a chrome colour on the well is invisible text or a light slab.
 *   This token does not invert. It sits in `ROLE_COLOURS` beside the five role colours and
 *   is the same `#0A0B0F` under all three chromes, for the reason argued there: a role is
 *   the role's and not the chrome's.
 * - *Lighter than the well* exists because a bar as dark as the well is a bar nobody can
 *   see. This is not on the well; it is on cyan, green, violet, blue or grey, and
 *   `contrast.test.ts`'s role-tile family measures it against all five. The narrowest is
 *   the reviewer's violet at 4.65, over the 4.5 a label would need and well over the 3
 *   a graphic does.
 *
 * **The five role colours are not here and do not need to be**, which is worth saying
 * because it looks like an omission: `.block-card-avatar` takes its fill from
 * `currentColor`, inherited off the `.glow-role-*` class, so no role colour is ever named
 * in a rule this walk reads. That is also why this exemption is the first of its kind —
 * the ink is the only half of the pair that has to be written down.
 */
const DRAWN_ON_A_ROLE = new Set(["--tervin-role-ink"]);

describe("what the stylesheet draws on the well", () => {
  it("finds_the_rules_it_measures_so_a_renamed_class_cannot_pass_silently", () => {
    const rules = wellRules();
    // Six `.well-strip` rules and four `.terminal-surface` ones at the time of
    // writing. The floor is what stops a selector rename from turning every assertion
    // below into a walk over an empty list.
    //
    // It said seven, and the seventh is gone: spec 20.6 destroyed the uncommitted
    // `.well-strip` block in base.css with a `git checkout` and rebuilt it from the
    // call sites in `TerminalPane` and from this file. Every bar those call sites draw
    // is covered — background, secondary line, control, control hover, and the two
    // state dots — and the assertions below hold, so what was lost is a rule nothing
    // in the product currently needs. It is recorded rather than quietly renumbered
    // because "the count went down" is the only trace a reader would otherwise have.
    expect(rules.length).toBeGreaterThanOrEqual(8);
    expect(rules.some((r) => r.selector.includes(".well-strip"))).toBe(true);
    // The pane header, named separately because it is the one rule here that is not a
    // `.well-strip` and would therefore vanish from this walk without anything failing.
    expect(rules.some((r) => r.selector === ".pane-head")).toBe(true);
  });

  it("colours_every_surface_on_the_well_out_of_the_well_and_never_out_of_the_chrome", () => {
    const chromeColours: string[] = [];
    for (const rule of wellRules()) {
      for (const name of tokensIn(rule.body)) {
        if (name.startsWith("--tervin-well")) continue;
        if (DRAWN_ON_A_ROLE.has(name)) continue;
        // Spacing, type, radius and the user's mono face carry no colour, so they are
        // the same instruction under any chrome.
        if (!name.startsWith("--tervin-") || name === "--tervin-font-mono") continue;
        chromeColours.push(`${rule.selector} reads ${name}`);
      }
    }
    expect(
      chromeColours,
      `A rule drawing on the well reads a chrome colour. Under Paper the chrome's ink is ` +
        `near-black and its panels are near-white, so one of those on the well is either ` +
        `invisible text or a light slab in the middle of the dark rectangle.`,
    ).toEqual([]);
  });

  it("draws_nothing_on_the_well_that_is_not_lighter_than_the_well", () => {
    const names = new Set(wellRules().flatMap((rule) => tokensIn(rule.body)));
    for (const chrome of CHROMES) {
      const properties = written(chrome.id);
      const well = relativeLuminance(properties.get("--tervin-well")!);
      for (const name of names) {
        const value = properties.get(name);
        // A non-colour token — `--sp-3`, `--text-meta` — is not in the chrome's set at
        // all, and neither is anything `base.css` defines for itself.
        if (!value || !isHexColor(value)) continue;
        if (AT_WELL_DEPTH.has(name) || DRAWN_ON_A_ROLE.has(name)) continue;
        expect(
          relativeLuminance(value),
          `${name} is ${value} under ${chrome.name}, which does not lift off the well at ` +
            `${properties.get("--tervin-well")}. A bar inside the well that is as dark as ` +
            `the well is a bar nobody can see.`,
        ).toBeGreaterThan(well);
      }
    }
  });
});

describe("what a chrome may change about the well", () => {
  it("moves_the_wells_background_by_one_step_and_nothing_else_about_it", () => {
    // **Every pair rather than the first two.** This destructured `CHROMES` into two and
    // compared them, which was the whole set while there were two chromes and became a
    // silent gap the moment there were three: a Glow that moved `--tervin-well-ink` would
    // have been compared against nothing, because Paper was never the `second`. What the
    // claim is about is the *set* of properties any chrome moves, so the comparison is
    // over every pair and the union of what they disagree on.
    const written_ = CHROMES.map((c) => ({ id: c.id, properties: written(c.id) }));
    const names = [...written_[0]!.properties.keys()].filter((n) =>
      n.startsWith("--tervin-well"),
    );
    expect(names.length, "no well properties were read at all").toBeGreaterThan(5);

    const moves = new Set<string>();
    for (const a of written_) {
      for (const b of written_) {
        if (a.id === b.id) continue;
        for (const name of names) {
          if (a.properties.get(name) !== b.properties.get(name)) moves.add(name);
        }
      }
    }

    // The two that are allowed to move, and they are the two that describe the well's
    // own boundary with the chrome rather than its contents.
    expect(
      [...moves].sort(),
      `Which of the well's properties the chrome moves changed. Only the well's own ` +
        `background and its outline against the chrome may differ between the chromes; ` +
        `everything else drawn in the well is the same colour under all of them, which ` +
        `is what makes a screenshot of a pane one artefact rather than three.`,
    ).toEqual(["--tervin-well", "--tervin-well-line"]);

    // And they really do move, in every pair, so the assertion above is not passing on a
    // chrome set where nothing differs at all. Three distinct wells, three distinct ids.
    const wells = written_.map((c) => c.properties.get("--tervin-well"));
    expect(new Set(wells).size).toBe(CHROMES.length);
  });

  it("keeps_every_word_on_the_well_readable_on_all_three_of_the_surfaces_it_can_land_on", () => {
    // Ordering says a bar lifts off the well. It does not say the text on the bar can be
    // read, and the two come apart the moment somebody picks a darker grey for one of
    // them. Every pinned interior colour is measured against every surface it is drawn
    // on, under every chrome, because the interior is one set of values serving two wells.
    //
    // Three grounds since phase 2d, and the third is the Block card: a card is a *third*
    // surface a well word lands on, between the well and a bar drawn on it, and the header
    // on it carries the command and the state word. Without it the card could be given any
    // value between the two and nothing would measure the text on it.
    for (const chrome of CHROMES) {
      const properties = written(chrome.id);
      const grounds = [
        properties.get("--tervin-well")!,
        properties.get("--tervin-well-card")!,
        properties.get("--tervin-well-raised")!,
      ];
      for (const ground of grounds) {
        for (const [name, floor] of [
          // Text, at AAA: the well's bars carry 11.5px mono, which is well under the
          // 18pt WCAG calls large, so the enhanced criterion is the one that applies.
          ["--tervin-well-ink", WCAG.aaa],
          ["--tervin-well-ink-2", WCAG.aaa],
          // Marks rather than words — a 6px dot, a 1px hairline, the vi cursor's
          // outline — so 1.4.11's non-text threshold, which is the `aaLarge` number.
          // The Block card's four state dots are this tier too: the word beside each of
          // them is `--tervin-well-ink` above, which is why a dot is a mark here rather
          // than the statement.
          ["--tervin-well-accent", WCAG.aaLarge],
          ["--tervin-well-amber", WCAG.aaLarge],
          ["--tervin-well-green", WCAG.aaLarge],
          ["--tervin-well-red", WCAG.aaLarge],
          // A path is drawn *as text*, in place of what the program printed, so it takes
          // the enhanced criterion rather than the mark one.
          ["--tervin-well-path", WCAG.aaa],
        ] as const) {
          const ratio = contrastRatio(properties.get(name)!, ground);
          expect(
            Number(ratio.toFixed(2)),
            `${name} measures ${ratio.toFixed(2)}:1 on ${ground} under ${chrome.name}, ` +
              `under the ${floor}:1 this role needs.`,
          ).toBeGreaterThanOrEqual(floor);
        }
      }
    }
  });

  it("keeps_the_well_dark_under_the_light_chrome_too", () => {
    // The interior is pinned to one set of values, so it is only legible if *both*
    // wells stay dark. This is the assumption that pinning rests on, asserted rather
    // than assumed: a chrome shipping a light well would not break the ordering in
    // `chrome.test.ts` — it would break every colour drawn on it.
    for (const chrome of CHROMES) {
      const properties = written(chrome.id);
      expect(
        relativeLuminance(properties.get("--tervin-well")!),
        `${chrome.name}'s well is light, so the six pinned well-content colours are ` +
          `light-on-light. The well is dark under every chrome by decree.`,
      ).toBeLessThan(relativeLuminance(properties.get("--tervin-well-ink")!) / 10);
    }
  });
});
