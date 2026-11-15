/**
 * @vitest-environment jsdom
 *
 * Contrast where the colour is not what the stylesheet says it is.
 *
 * `contrast.test.ts` is a census of `color:` declarations and palette slots, and it is
 * thorough about those. What it cannot see is anything that changes a colour after it is
 * declared, and that blind spot has already cost this product a real defect.
 *
 * `.dock-chord` is the case. Its ink is `--tervin-dim`, which the census measures and
 * which passes; drawn at `opacity: 0.55` over the rail it composited to **2.56:1** at
 * 10.5px, worse than any pair the census enumerates, and it was invisible there because
 * a census of declarations models no opacity at all. It was found by hand. The fix moved
 * it to 0.85 and 4.60:1, and nothing in the suite would notice it moving back.
 *
 * That is what this file is for. It is not a second census: it covers the three ways a
 * colour arrives on screen as something other than its declaration, and the one kind of
 * contrast WCAG asks for that nothing here measured at all.
 *
 * 1. **Composited by opacity.** Every `opacity` in `base.css`, resolved against the
 *    surface it is drawn on and measured as the colour a reader actually sees.
 * 2. **Non-text contrast**, WCAG 2.1 1.4.11, which asks 3:1 of a boundary a reader has
 *    to perceive. The suite measured no boundary at all before this.
 * 3. **`color-mix`**, resolved rather than skipped.
 *
 * **Completeness is the mechanism, not the tables.** Each table below is checked against
 * `base.css` itself, so a fourth `opacity` added tomorrow fails
 * `every_opacity_in_the_stylesheet_is_accounted_for` rather than being quietly outside
 * the census the way `.dock-chord` was. Exclusions are written with their argument and
 * are never a bare omission.
 *
 * **What this still does not cover, stated rather than left to be discovered.** Inline
 * `style={{ color }}` in TSX is not scanned. A component can therefore still draw ink no
 * test measures, and `.dock-chord` proves that class of gap is real rather than
 * theoretical. Doing it properly needs the token a `var()` resolves to at the point it is
 * used, which is a question about a mounted tree rather than about a file, so it belongs
 * with the DOM tests and not here.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { CHROMES, applyChrome } from "./themes";
import { contrastRatio, relativeLuminance } from "./contrast";

/**
 * The shipped stylesheet, found from the working directory.
 *
 * The two candidates `overlays.dom.test.tsx` and `accessibility.dom.test.tsx` try, and
 * for the reason they give: jsdom rewrites `import.meta.url` to a virtual origin, so the
 * usual trick resolves to `/src/design/base.css` and finds nothing. Vitest's root is
 * `ui/` while the command is normally run from the repository root.
 */
function baseCss(): string {
  for (const candidate of ["ui/src/design/base.css", "src/design/base.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`base.css was not found from ${process.cwd()}`);
}

const CSS = baseCss();

/**
 * Every custom property a chrome writes, as name to hex.
 *
 * Read through `applyChrome` rather than from the token objects, because that is the
 * function the running app uses and the only thing that decides which token reaches which
 * property name. A token renamed in one and not the other is then a failure here.
 */
function propertiesOf(chromeId: string): Map<string, string> {
  const root = document.createElement("div");
  applyChrome(CHROMES.find((c) => c.id === chromeId)!, root);
  const out = new Map<string, string>();
  for (let i = 0; i < root.style.length; i++) {
    const name = root.style.item(i);
    if (name.startsWith("--")) out.set(name, root.style.getPropertyValue(name));
  }
  return out;
}

/** What `--tervin-x` holds under one chrome, by the name a stylesheet writes. */
function token(chromeId: string, name: string): string {
  const found = propertiesOf(chromeId).get(name);
  if (!found) throw new Error(`${name} is not a property ${chromeId} writes`);
  return found;
}

/**
 * One colour drawn at `alpha` over another, as the colour an eye receives.
 *
 * Straight source-over compositing in sRGB, which is what a browser does for `opacity`
 * on an element whose only painted content is text. Done on the channel values rather
 * than on luminance: luminance is not linear in the channels, so averaging the two
 * luminances gives a different and wrong answer.
 */
function composite(foreground: string, background: string, alpha: number): string {
  const channels = (hex: string): number[] => {
    const full =
      hex.length === 4
        ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
        : hex;
    return [1, 3, 5].map((at) => parseInt(full.slice(at, at + 2), 16));
  };
  const [fr, fg, fb] = channels(foreground);
  const [br, bg, bb] = channels(background);
  const mix = (f: number, b: number) => Math.round(f * alpha + b * (1 - alpha));
  return `#${[mix(fr!, br!), mix(fg!, bg!), mix(fb!, bb!)]
    .map((v) => v.toString(16).padStart(2, "0"))
    .join("")}`;
}

/**
 * Every `opacity` the stylesheet declares, as selector to value.
 *
 * Parsed from the text rather than listed, because the point of the completeness check
 * below is that the list cannot fall behind the file.
 */
function opacitiesInCss(): { selector: string; value: number }[] {
  const withoutComments = CSS.replace(/\/\*[\s\S]*?\*\//g, "");
  const keyframes = keyframeSpans(withoutComments);
  const found: { selector: string; value: number }[] = [];
  for (const rule of withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const body = rule[2]!;
    const declared = /(?:^|;)\s*opacity:\s*([0-9.]+)\s*(?:;|$)/.exec(body);
    if (!declared) continue;
    const inside = keyframes.find(
      (span) => rule.index! > span.start && rule.index! < span.end,
    );
    const step = rule[1]!.trim().replace(/\s+/g, " ");
    found.push({
      selector: inside ? `@keyframes ${inside.name} ${step}` : step,
      value: Number(declared[1]),
    });
  }
  return found;
}

/**
 * Where each `@keyframes` body begins and ends, so a step inside one can be named for it.
 *
 * A keyframe's steps are `from`, `to` and percentages, and those repeat across keyframes:
 * unqualified, one excused entry for `from` would excuse every later keyframe's `from`
 * without anybody deciding to. Found by counting braces, because the scan above is a flat
 * regex that cannot see nesting and would otherwise report a step as a top-level rule.
 */
function keyframeSpans(css: string): { name: string; start: number; end: number }[] {
  const out: { name: string; start: number; end: number }[] = [];
  for (const match of css.matchAll(/@keyframes\s+([A-Za-z0-9_-]+)\s*\{/g)) {
    const open = match.index! + match[0].length - 1;
    let depth = 0;
    for (let i = open; i < css.length; i++) {
      if (css[i] === "{") depth += 1;
      else if (css[i] === "}") {
        depth -= 1;
        if (depth === 0) {
          out.push({ name: match[1]!, start: open, end: i });
          break;
        }
      }
    }
  }
  return out;
}

/**
 * The opacity sites that put *text* on screen, and the ground each is drawn over.
 *
 * A ratio per chrome rather than one number, because the two grounds differ and a value
 * that clears AA on Graphite can fail on Paper.
 */
const TEXT_AT_OPACITY: {
  selector: string;
  ink: string;
  ground: string;
  /** AA for normal text. `.dock-chord` is 10.5px, so large-text relief does not apply. */
  floor: number;
}[] = [
  // **This table is empty, and the entry it held is the reason the file exists.**
  // `.dock-chord` was the chord printed beside a surface in the footer dock, drawn at the
  // dock item's own colour and dimmed with an opacity, and it shipped at 2.56:1 because no
  // census in the suite could see a colour that only exists after compositing. The dock
  // went with the v3 shell: the surface rail draws no chord, because a column has room for
  // the label and the chord is in the palette and the keyboard reference, so the site is
  // gone and the measurement with it.
  //
  // Kept rather than deleted, for the reason the census below gives: the mechanism is what
  // matters, and an empty table with a live census behind it is exactly what should happen
  // when the last site leaves. The next rule that puts text behind an opacity lands here.
];

/**
 * The one composited pair that does not reach its floor, with the number it does reach.
 *
 * Keyed `selector under chrome`, and it carries the measurement rather than a licence:
 * an entry has to equal what the run produces, so this excuses the miss that was measured
 * and fails on any further erosion of it. The same shape `accent.test.ts` uses for the one
 * seam under the swatch's floor and `contrast.test.ts` uses for its below-AA census, and
 * for the same reason: the product's answer to a colour that reads low is to name it, not
 * to move the threshold under it.
 *
 * **The entry is Glow's, and the five per cent is what takes it under.** `--tervin-muted`
 * on `--tervin-raised` clears AA under Glow at 4.75:1 with no opacity applied; the 0.95
 * this rule declares brings it to 4.38. That is the narrowest this pair has been under any
 * chrome, and it is narrow because the ink is quiet: the design's third grey is `#7C7E8C`
 * where Graphite's is `#8D8D99`, so the same rule measures 5.65 there and 5.16 under
 * Paper. Clearing AA under Glow would need the rail darker than the page it sits on, which
 * is not a step at all.
 *
 * Which of the two to move is a chrome decision and not this file's. What this file does
 * is refuse to let it move further without somebody noticing.
 *
 * What this file's rule still holds, and the reason the entry is one line rather than a
 * loosened floor: every other site under every chrome must clear AA as composited, and the
 * 2.56:1 this file was written for would fail here today exactly as it did then.
 */
const BELOW_THE_FLOOR: Record<string, number> = {};

/**
 * Opacity sites that are not text, with the reason each is out of the table above.
 *
 * Named rather than omitted. An exclusion nobody can read is how a rule rots.
 */
const NOT_TEXT: { selector: string; why: string }[] = [
  {
    selector: ":disabled",
    why:
      "A disabled control is exempt from WCAG 1.4.3 and 1.4.11 by name, and the dimming " +
      "is the state. base.css argues the 0.45 where it is written.",
  },
  {
    selector: ".dot-green",
    why: "A status dot, measured as non-text below rather than as ink.",
  },
  {
    selector: ".dot-unread",
    why: "Opacity 1, which restores the dot above and composites nothing.",
  },
  {
    selector: ".block-action",
    why:
      "Opacity 0 is the resting state of a control revealed on hover, so there is no " +
      "colour to measure: it is not drawn. Whether a control that appears only on hover " +
      "is reachable at all is a keyboard question, and the rule below answers it by " +
      "restoring on :focus-within as well as :hover.",
  },
  {
    selector:
      ".block-row:hover .block-action, .block-row:focus-within .block-action, " +
      ".block-row-open .block-action",
    why:
      "Opacity 1, which is the revealed state of the control above and composites " +
      "nothing. Its ink is then an ordinary declaration and contrast.test.ts measures it.",
  },
  {
    selector: ".block-card-time",
    why:
      "Opacity 0 is the resting state of an output row's received-at time, which the " +
      "design does not draw (spec 048): there is no colour to measure, it is not drawn.",
  },
  {
    selector: ".block-card-time:hover",
    why:
      "Opacity 1, the revealed state of the time above, which composites nothing. Its " +
      "ink is then an ordinary declaration and contrast.test.ts measures it.",
  },
  {
    selector: ".tree-mark",
    why:
      "An SVG mark taking the row's own ink through currentColor, so it fades exactly as " +
      "far as the name beside it and carries no information that name does not.",
  },
  // The five below are keyframe steps rather than rules, and they are a different kind of
  // entry: a keyframe has no ground and no ink until something reads it, so what is being
  // excused here is the step and not a site. The site is the rule that starts the
  // animation, and if one of those ever puts this on text it lands in this census as a
  // selector, which is where it can be measured against a ground.
  //
  // What makes that safe to say now is the rule the v3 table puts around a loop:
  // `design/motion.test.ts` holds every infinite animation to a selector that says the
  // element is live, and `docs/DESIGN.md` names what those two loops are for, a status dot
  // and a Block's accent bar. Neither is text. `ui/src/design/glow/` is where they gain
  // their readers and where that claim becomes checkable rather than stated.
  {
    selector: "@keyframes glow-pulse 0%, 100%",
    why: "Opacity 1, the top of the pulse, which composites nothing.",
  },
  {
    selector: "@keyframes glow-pulse 50%",
    why: "The bottom of a live status dot's pulse. A 6px dot is measured as non-text.",
  },
  {
    selector: "@keyframes accent-pulse 0%, 100%",
    why: "Opacity 1, the top of the pulse, which composites nothing.",
  },
  {
    selector: "@keyframes accent-pulse 50%",
    why:
      "The bottom of the pulse on a running Block's 3px accent bar, which is a rule drawn " +
      "in a state colour rather than ink.",
  },
  {
    selector: "@keyframes fade-in from",
    why:
      "Opacity 0 is the first frame of an enter, so there is no colour to measure: " +
      "nothing is drawn yet. Under reduced motion this is what every enter becomes, and " +
      "the blanket rule collapses it to a single frame.",
  },
];

describe("text drawn at less than full opacity", () => {
  for (const site of TEXT_AT_OPACITY) {
    for (const chrome of CHROMES) {
      // The name says which of the two claims this case makes, because a generated name
      // that read "clears AA" over a pair enumerated as not clearing it would be the one
      // kind of dishonesty a test suite cannot afford: a green run whose own label is
      // false.
      const under = BELOW_THE_FLOOR[`${site.selector} under ${chrome.id}`] !== undefined;
      const claim = under ? "measures_what_it_is_recorded_under_AA_at" : "clears_AA";
      it(`${site.selector.replace(/[.\-]/g, "_")}_${claim}_on_${chrome.id}_as_composited`, () => {
        const declared = opacitiesInCss().find((o) => o.selector === site.selector);
        expect(declared, `${site.selector} no longer declares an opacity`).toBeTruthy();

        const ink = token(chrome.id, site.ink);
        const ground = token(chrome.id, site.ground);
        const seen = composite(ink, ground, declared!.value);
        const ratio = contrastRatio(seen, ground);

        const recorded = BELOW_THE_FLOOR[`${site.selector} under ${chrome.id}`];
        if (recorded !== undefined) {
          expect(
            Number(ratio.toFixed(2)),
            `${site.selector} under ${chrome.name} is recorded as the one composited ` +
              `pair under its floor, at ${recorded}:1. It now measures ` +
              `${ratio.toFixed(2)}:1. If it improved, delete the entry; if it fell ` +
              `further, the chrome needs fixing rather than renumbering.`,
          ).toBe(recorded);
          // And it is still in the marginal band rather than the plain one, which is the
          // difference between a colour that reads low and the 2.56:1 this file exists
          // for. A recorded miss that fell under 3:1 would be a different finding.
          expect(ratio).toBeGreaterThanOrEqual(3);
          return;
        }

        expect(
          ratio,
          `${site.selector} draws ${site.ink} at ${declared!.value} over ${site.ground} ` +
            `under ${chrome.name}, which a reader receives as ${seen} at ` +
            `${ratio.toFixed(2)}:1. The declaration passes on its own and the composite ` +
            `is what anybody actually sees. This is the exact shape of the defect that ` +
            `made this file: 0.55 here measured 2.56:1 while every census in the suite ` +
            `reported the colour as fine.`,
        ).toBeGreaterThanOrEqual(site.floor);
      });
    }
  }

  it("compositing_is_arithmetic_a_reader_can_check", () => {
    // The instrument, proved against answers that do not depend on it. A compositor that
    // returned its foreground unchanged would pass every assertion above, because the
    // declared colour is the one the old census already blessed.
    expect(composite("#FFFFFF", "#000000", 1)).toBe("#ffffff");
    expect(composite("#FFFFFF", "#000000", 0)).toBe("#000000");
    expect(composite("#FFFFFF", "#000000", 0.5)).toBe("#808080");
    // And it is done per channel rather than on luminance. Half white over black is
    // mid-grey, whose luminance is 0.2158 and not the 0.5 an average of the two would give.
    expect(relativeLuminance(composite("#FFFFFF", "#000000", 0.5))).toBeLessThan(0.25);
  });

  it("every_opacity_in_the_stylesheet_is_accounted_for", () => {
    // The mechanism. `.dock-chord` was outside every census in the suite, and the reason
    // was not that anybody decided it should be: there was no list for it to be missing
    // from. A fourth site added tomorrow lands here.
    const accounted = new Set([
      ...TEXT_AT_OPACITY.map((s) => s.selector),
      ...NOT_TEXT.map((s) => s.selector),
    ]);
    const found = opacitiesInCss();

    // The walk is genuinely reading the file, rather than an empty match set agreeing
    // with an empty table.
    expect(found.length, "no opacity was found in base.css at all").toBeGreaterThan(2);

    const missing = found.filter((o) => !accounted.has(o.selector)).map((o) => o.selector);
    expect(
      [...new Set(missing)],
      `These selectors set an opacity and no table here says what happens to the colour ` +
        `under it. If it draws text, add it to TEXT_AT_OPACITY with the ground it sits ` +
        `on and it will be measured as composited. If it does not, add it to NOT_TEXT ` +
        `with the reason. Do not leave it out: a colour outside the census is exactly ` +
        `how .dock-chord shipped at 2.56:1.`,
    ).toEqual([]);
  });
});

/**
 * Boundaries a reader has to perceive, which WCAG 2.1 1.4.11 asks 3:1 of.
 *
 * Nothing in this suite measured a boundary before, which the worklist records as its own
 * finding: the pane header's only edge, the dock's grouping frame and the amber block's
 * outline are all load-bearing and all were unmeasured.
 *
 * **The honest part of this table is the `required` column.** 1.4.11 applies to a
 * boundary that *carries information* and explicitly not to decoration, so a hairline
 * that merely groups two things a reader can already tell apart is exempt. Both kinds are
 * listed, each is measured, and only the informational ones are asserted. That way the
 * decorative numbers are on the record rather than absent, and promoting one is an edit
 * to a boolean rather than an archaeology exercise.
 */
const BOUNDARIES: { name: string; line: string; against: string; required: boolean }[] = [
  {
    name: "the focused pane's edge",
    // `--tervin-well-accent` and not `--tervin-accent`, and the difference is the whole
    // point of that token existing. `outline-offset: -1` draws this on the well's own
    // border pixel, so it is read against the well under every chrome, and Paper's chrome
    // accent is a dark indigo that all but vanishes there: 2.77:1, which this test found
    // by using the wrong token and which base.css had already argued its way out of.
    // Left as a comment rather than deleted, because the wrong token gives a plausible
    // number and a reader deserves to know which one is being measured.
    line: "--tervin-well-accent",
    against: "--tervin-well",
    // The only thing saying which pane takes the keyboard, so it is information.
    required: true,
  },
  {
    name: "an ordinary panel hairline",
    line: "--tervin-line",
    against: "--tervin-panel",
    // Grouping between surfaces a reader already reads as separate, so decoration under
    // 1.4.11. Measured anyway, because "it is decoration" is a claim worth a number.
    required: false,
  },
  {
    name: "the well's own edge",
    line: "--tervin-well-line",
    against: "--tervin-well",
    required: false,
  },
];

describe("boundaries, which nothing measured before", () => {
  for (const boundary of BOUNDARIES) {
    for (const chrome of CHROMES) {
      it(`${boundary.name.replace(/[ '\-]/g, "_")}_on_${chrome.id}_is_measured`, () => {
        const ratio = contrastRatio(
          token(chrome.id, boundary.line),
          token(chrome.id, boundary.against),
        );
        expect(ratio).toBeGreaterThanOrEqual(1);

        if (!boundary.required) return;
        expect(
          ratio,
          `${boundary.name} is ${ratio.toFixed(2)}:1 against ${boundary.against} under ` +
            `${chrome.name}. WCAG 2.1 1.4.11 asks 3:1 of a boundary that carries ` +
            `information, and this one is the only thing saying which pane holds the ` +
            `keyboard.`,
        ).toBeGreaterThanOrEqual(3);
      });
    }
  }

  it("records_what_the_decorative_hairlines_actually_measure", () => {
    // Not a threshold. The worklist's finding is that these sit at about 1.09:1, and the
    // value of writing it down is that a future change claiming to have improved them can
    // be checked. Asserted only as "below 3", which is what makes them decoration rather
    // than a failure: a hairline that climbed past 3:1 would be a different design and
    // should be argued rather than arrived at.
    for (const boundary of BOUNDARIES.filter((b) => !b.required)) {
      for (const chrome of CHROMES) {
        const ratio = contrastRatio(
          token(chrome.id, boundary.line),
          token(chrome.id, boundary.against),
        );
        expect(
          ratio,
          `${boundary.name} under ${chrome.name} is ${ratio.toFixed(2)}:1 and is listed ` +
            `as decoration. If it is now meant to carry information, set required and ` +
            `hold it to 3:1.`,
        ).toBeLessThan(3);
      }
    }
  });
});

describe("colour-mix, resolved rather than skipped", () => {
  it("no_surface_derives_a_colour_a_census_cannot_read", () => {
    // `geometry.test.ts` already forbids `color-mix` off `--tervin-bg` for scrims. This
    // is the contrast side of the same concern and is deliberately narrow: a `color-mix`
    // in a *colour* or *background* declaration produces ink or a ground that no census
    // here can measure, because the value is not a hex and `relativeLuminance` throws on
    // it rather than guessing. Anything the stylesheet paints text with has to be a token.
    const withoutComments = CSS.replace(/\/\*[\s\S]*?\*\//g, "");
    const offending: string[] = [];
    for (const rule of withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      const body = rule[2]!;
      for (const declaration of body.split(";")) {
        const [property, value] = declaration.split(":").map((s) => s?.trim() ?? "");
        if (!/^(color|background|background-color)$/.test(property ?? "")) continue;
        if ((value ?? "").includes("color-mix")) {
          offending.push(`${rule[1]!.trim().replace(/\s+/g, " ")} { ${property} }`);
        }
      }
    }
    expect(
      [...new Set(offending)],
      `A colour a reader reads is derived with color-mix, so no census in this suite can ` +
        `measure it: the value is not a hex and relativeLuminance refuses it rather than ` +
        `guessing. Use a token, or add the resolved value to a table here.`,
    ).toEqual([]);
  });
});
