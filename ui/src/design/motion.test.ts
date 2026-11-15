/**
 * Spec 4.3's motion table, read back out of everything that can declare motion.
 *
 * The rule used to be one sentence (*120ms, for colour, border and opacity only, and
 * never for layout*) and it is the kind of rule that decays a declaration at a time.
 * Each addition looks reasonable beside the one before it, and nothing in a review diff
 * says "this is the sixth easing curve" or "this one moves a control's position".
 *
 * The v3 design replaced the sentence with a table of nine interactions, and the table is
 * looser in two places and stricter in one. Looser: the ceiling is 400ms rather than
 * 180ms, because a modal that scales in and a graph node that springs are motion somebody
 * is meant to watch; and `transform` may move, because the design expresses every one of
 * those as a transform. Stricter: an *infinite* animation is now allowed at all, and the
 * three conditions on it are the whole of what keeps "no ambient animation" true: a loop
 * runs between 1s and 2s, it runs only on a selector that says the element is doing
 * something, and `prefers-reduced-motion` stops it by name.
 *
 * So this file is a census rather than a spot check. It resolves the stylesheet's `var()`
 * chains, takes apart every `transition` and `animation` shorthand it finds, and asserts
 * over the set: no transitioned property is a box-model property, every transitioned
 * property is paint or a transform, no one-shot duration exceeds the ceiling, and every
 * loop satisfies all three of its conditions. The keyframes are walked into for the
 * layout half as well, because `@keyframes slide { to { left: 200px } }` declares no
 * `transition` and would cross a shorthand-only audit untouched. Then it does the same
 * scan over the components, because a `style={{ transition: … }}` in a JSX attribute is
 * the one place a stylesheet audit cannot see and is exactly where the next one would be
 * written.
 *
 * The layout half is not hypothetical. `.toggle::after` transitioned `left` from 2px to
 * 15px, the switch's knob sliding across its track, and it was the only layout
 * transition the product had. Spec 20.11 removed it; the box-model ban below is what
 * stops it coming back as `left` rather than as the transform the design asks for.
 *
 * **The three loop assertions now run over two real loops**, and each still has a positive
 * control beside it: the same predicate is run over a stylesheet written to fail it, so a
 * green run is evidence the scan works rather than evidence it found nothing to check.
 * They passed over an empty set for as long as `base.css` declared the loop keyframes and
 * nothing read them; `ui/src/design/glow/glow.css` brought the readers, the status pill's
 * dot and the graph's live edge, and this file picked them up without being told because it
 * walks the directory rather than naming a file. `LOOPS` is counted below for that reason:
 * a parse that stopped recognising `infinite` would send all three scans back over an empty
 * set and report the same green.
 *
 * Three things this cannot say, all of them the same shape. Nothing here renders: jsdom
 * performs no layout, resolves no `var()`, and runs no clock, so "the hover settles in
 * 120ms on screen" is a screenshot's job and spec 22 owns it. Whether the reduced-motion
 * override actually reaches these declarations is `components/accessibility.dom.test.tsx`,
 * which walks the mounted document's real cascade. This file deliberately makes no claim
 * about `!important` ordering, so the two do not both half-own it. And a transition Tervin
 * does not declare is not Tervin's: a program drawing its own animation inside the
 * terminal is output, and xterm's own stylesheet is checked for `!important` motion in
 * that file rather than held to this product's duration.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REDESIGN_SHEETS, REDRAWN_FOLDERS } from "./redrawn";
import { LIVE_STATE_SELECTORS, stopsAnimationOn, withoutNegations } from "./live";

const DESIGN = new URL("./", import.meta.url).pathname;
const SRC = join(DESIGN, "..");

/**
 * Comments blanked rather than removed, so every offset and line number below still
 * points at the real file. Prose about motion is dense in this stylesheet: the rule
 * itself is written above the tokens, and it names `left` and `transition` while
 * explaining why neither is there, so a scan that read comments would fail on its
 * own documentation.
 */
function blankComments(text: string, lineComments: boolean): string {
  let out = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  if (lineComments) out = out.replace(/\/\/[^\n]*/g, (m) => " ".repeat(m.length));
  return out;
}

/** Every `.css` file the app ships, so a second stylesheet arrives here on its own. */
function stylesheets(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) stylesheets(path, out);
    else if (entry.name.endsWith(".css")) out.push(path);
  }
  return out;
}

// Less the two sheets spec 048 added for Tailwind (`redrawn.ts`): what follows parses
// `base.css`'s own rules and live states. The redrawn code animates through classes, and
// the last describe in this file reads those.
const SHEETS = stylesheets(SRC)
  .map((path) => ({
    name: path.slice(SRC.length + 1),
    text: blankComments(readFileSync(path, "utf8"), false),
  }))
  .filter((sheet) => !REDESIGN_SHEETS.includes(sheet.name));

const BASE = SHEETS.find((s) => s.name === "design/base.css")!;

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
  text: blankComments(readFileSync(path, "utf8"), true),
}));

/** `file:line` for an index into a file's text, so a failure names where to look. */
function at(name: string, text: string, index: number): string {
  return `${name}:${text.slice(0, index).split("\n").length}`;
}

// ------------------------------------------------------------------ the stylesheet

/**
 * A style rule: its own selector, the at-rules it sits under, and its declarations.
 *
 * A brace walk rather than a regex: `@media` and `@keyframes` both nest, and the
 * failure message has to say *which* rule so that "a transition names a layout
 * property" is a place to go rather than a fact about the file.
 *
 * `selector` and `context` are kept apart from `where` because the loop census asks two
 * different questions of them, whether the selector says the element is live and
 * whether the rule sits inside the reduced-motion block, and both were string surgery
 * on `where` before they had names.
 */
type Rule = { where: string; selector: string; context: string[]; body: string };

function rules(name: string, css: string): Rule[] {
  const out: Rule[] = [];
  const stack: string[] = [];
  let preludeStart = 0;
  for (let i = 0; i < css.length; i++) {
    if (css[i] === "{") {
      const prelude = css.slice(preludeStart, i).trim().replace(/\s+/g, " ");
      // `@media`, `@supports` and `@keyframes` all hold rules rather than
      // declarations, so they are context for what follows rather than a rule.
      if (prelude.startsWith("@")) {
        stack.push(prelude);
        preludeStart = i + 1;
        continue;
      }
      let depth = 1;
      let j = i + 1;
      while (j < css.length && depth > 0) {
        if (css[j] === "{") depth += 1;
        else if (css[j] === "}") depth -= 1;
        j += 1;
      }
      out.push({
        where: `${at(name, css, i)} ${[...stack, prelude].join(" ")}`,
        selector: prelude,
        context: [...stack],
        body: css.slice(i + 1, j - 1),
      });
      i = j - 1;
      preludeStart = j;
    } else if (css[i] === "}") {
      stack.pop();
      preludeStart = i + 1;
    }
  }
  return out;
}

/** The `:root` custom properties, so a declaration reading `var()` can be resolved. */
const ROOT: Map<string, string> = (() => {
  const map = new Map<string, string>();
  for (const rule of rules(BASE.name, BASE.text)) {
    if (!rule.where.endsWith(":root")) continue;
    for (const match of rule.body.matchAll(/(--[A-Za-z0-9_-]+)\s*:([^;]*)/g)) {
      map.set(match[1]!, match[2]!.trim());
    }
  }
  return map;
})();

/**
 * `var(--x)` expanded through the `:root` block. Bounded rather than looped to
 * exhaustion: the token file aliases at most a rung or two deep, `--radius-card` to the
 * chrome's own corner, and an unresolved name left in place fails the assertions below
 * loudly instead of hanging here.
 */
function resolve(value: string): string {
  let out = value;
  for (let pass = 0; pass < 6 && out.includes("var("); pass++) {
    out = out.replace(/var\(\s*(--[A-Za-z0-9_-]+)\s*(?:,([^()]*))?\)/g, (whole, name, fallback) => {
      return ROOT.get(name) ?? (fallback?.trim() || whole);
    });
  }
  return out;
}

/** A CSS time, in milliseconds. `0.01ms` and `0.2s` both have to parse. */
function milliseconds(token: string): number | null {
  const m = /^(-?\d*\.?\d+)(ms|s)$/.exec(token);
  if (!m) return null;
  return m[2] === "s" ? Number(m[1]) * 1000 : Number(m[1]);
}

/** Split on top-level commas: `cubic-bezier(0.2, 0, 0.2, 1)` is one token, not four. */
function segments(value: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === "(") depth += 1;
    else if (value[i] === ")") depth -= 1;
    else if (value[i] === "," && depth === 0) {
      out.push(value.slice(start, i));
      start = i + 1;
    }
  }
  out.push(value.slice(start));
  return out.map((s) => s.trim()).filter(Boolean);
}

/**
 * Everything that is not a property name in a `transition` shorthand: the easing
 * keywords, and the global values. `none` is here because `transition: none` names no
 * property at all, which is the one value that turns motion off rather than on.
 */
const NOT_A_PROPERTY = new Set([
  "linear",
  "ease",
  "ease-in",
  "ease-out",
  "ease-in-out",
  "step-start",
  "step-end",
  "normal",
  "none",
  "allow-discrete",
  "initial",
  "inherit",
  "unset",
  "revert",
]);

/** The property names a `transition` shorthand or `transition-property` animates. */
function transitionedProperties(value: string): string[] {
  const out: string[] = [];
  for (const segment of segments(resolve(value))) {
    // Functions go first: `cubic-bezier(0.2, 0, 0.2, 1)` and `steps(4, end)` contain
    // identifiers and numbers that are neither properties nor durations.
    const bare = segment.replace(/[A-Za-z-]+\([^()]*\)/g, " ");
    for (const token of bare.split(/\s+/).filter(Boolean)) {
      if (milliseconds(token) !== null) continue;
      if (NOT_A_PROPERTY.has(token)) continue;
      out.push(token);
    }
  }
  return out;
}

/**
 * One rule's declarations, each carrying the rule it came from.
 *
 * `!important` is stripped from the value rather than kept, because every scan below
 * asks what a declaration animates and none of them asks how loudly. Keeping it made
 * `animation: none !important`, the reduced-motion stop, parse as an animation named
 * `!important`, which is the shape of mistake this file exists to catch elsewhere.
 */
function declarations(rule: Rule): { where: string; property: string; value: string }[] {
  return rule.body
    .split(";")
    .map((d) => d.trim())
    .filter(Boolean)
    .flatMap((decl) => {
      const colon = decl.indexOf(":");
      if (colon < 0) return [];
      return [
        {
          where: rule.where,
          property: decl.slice(0, colon).trim(),
          value: decl
            .slice(colon + 1)
            .replace(/!\s*important\s*$/, "")
            .trim(),
        },
      ];
    });
}

/** Every rule in every shipped stylesheet. */
const ALL_RULES = SHEETS.flatMap((sheet) => rules(sheet.name, sheet.text));

/** The `from` / `to` / `NN%` steps inside a `@keyframes`, which move things too. */
const KEYFRAME_STEPS = ALL_RULES.filter((rule) => rule.where.includes("@keyframes"));

/** Every declaration in every shipped stylesheet, paired with where it was written. */
const DECLARATIONS = ALL_RULES.flatMap(declarations);

const TRANSITIONS = DECLARATIONS.filter((d) =>
  ["transition", "transition-property"].includes(d.property),
);

/**
 * What motion is allowed to move.
 *
 * An allowlist rather than a list of forbidden properties, because the failure this
 * guards against is a property nobody thought to forbid. Colour, border colour and
 * opacity were the whole of it under Paper Chrome; the v3 table adds four, and each is
 * here because a row of the table asks for it: `box-shadow` is the glow a card gains
 * while it runs, `transform` is how the design moves everything that moves, `filter` is
 * the primary button's hover brightness, and `stroke-dashoffset` is the graph edge's
 * flow. The list is still short so that widening it is a decision somebody makes here.
 */
const MAY_MOVE = new Set([
  "background",
  "background-color",
  "border-color",
  "color",
  "opacity",
  "outline-color",
  "box-shadow",
  "transform",
  "filter",
  "stroke-dashoffset",
]);

/**
 * Properties whose animation reflows the page.
 *
 * `transform`, `translate`, `scale` and `rotate` were on this list until the v3 table
 * and are deliberately off it now. The old rule was about what the user sees, a control
 * briefly between two positions, and it was written when nothing in the product moved
 * at all. The table moves several things and specifies every one of them as a transform,
 * which is the composited spelling: the box model is what may not move, because moving
 * it relays out the page and drags text somebody is reading with it.
 *
 * `all` is here because it names every property including these.
 */
const LAYOUT = new Set([
  "all",
  "left",
  "right",
  "top",
  "bottom",
  "inset",
  "inset-block",
  "inset-inline",
  "width",
  "height",
  "min-width",
  "min-height",
  "max-width",
  "max-height",
  "margin",
  "margin-top",
  "margin-right",
  "margin-bottom",
  "margin-left",
  "padding",
  "padding-top",
  "padding-right",
  "padding-bottom",
  "padding-left",
  "gap",
  "row-gap",
  "column-gap",
  "flex",
  "flex-basis",
  "flex-grow",
  "grid-template-columns",
  "grid-template-rows",
  "font-size",
  "line-height",
  "letter-spacing",
  "border-width",
]);

/**
 * The ceiling, and it is a bound on a one-shot rather than on everything.
 *
 * 400ms is the design's own figure and the longest row in the table is 320. A loop is
 * exempt by construction, because an infinite animation has no total length, and the three
 * conditions below are what stand in for a ceiling there.
 */
const CEILING_MS = 400;

/** A loop's period may not be shorter than this: below a second it reads as a flicker. */
const LOOP_FLOOR_MS = 1000;

/** Nor longer than this: above two seconds it is a slow drift that reads as a fault. */
const LOOP_CEILING_MS = 2000;

/**
 * The selectors a loop may be read from.
 *
 * `design/live.ts` owns the list and argues there why it is two arrays rather than one.
 * This file reads only the eight states and deliberately not the two elements that carry
 * the gradient at rest, which `chrome.test.ts` reads beside them: a loop may sit on a
 * state and may not sit on an identity.
 */
const LIVE = [...LIVE_STATE_SELECTORS];

/** Whether a rule sits inside the block that answers `prefers-reduced-motion: reduce`. */
function underReduce(rule: Rule): boolean {
  return rule.context.some((query) => query.includes("prefers-reduced-motion: reduce"));
}

/** Anything that is a keyword, a count or a time rather than the name of a keyframe. */
const NOT_AN_ANIMATION_NAME = new Set([
  ...NOT_A_PROPERTY,
  "infinite",
  "reverse",
  "alternate",
  "alternate-reverse",
  "forwards",
  "backwards",
  "both",
  "running",
  "paused",
]);

/** One `animation` shorthand segment, taken apart. */
type Animation = { name: string | null; ms: number | null; infinite: boolean };

/**
 * Every animation a rule starts.
 *
 * The shorthand is the spelling the product uses, and the longhands are read as well
 * because `animation-iteration-count: infinite` beside an `animation-name` is the same
 * loop written differently, and a census that only knew the shorthand would report a
 * loop declared that way as no loop at all, which is the quiet direction.
 */
function animations(rule: Rule): Animation[] {
  const declared = declarations(rule);
  const out: Animation[] = [];

  for (const declaration of declared) {
    if (declaration.property !== "animation") continue;
    for (const segment of segments(resolve(declaration.value))) {
      const bare = segment.replace(/[A-Za-z-]+\([^()]*\)/g, " ");
      const animation: Animation = { name: null, ms: null, infinite: false };
      for (const token of bare.split(/\s+/).filter(Boolean)) {
        const time = milliseconds(token);
        if (time !== null) {
          // The first time is the duration and the second is the delay, which is the
          // shorthand's own rule and the only place order matters here.
          if (animation.ms === null) animation.ms = time;
          continue;
        }
        if (token === "infinite") animation.infinite = true;
        else if (!NOT_AN_ANIMATION_NAME.has(token) && !/^[\d.]+$/.test(token)) {
          animation.name ??= token;
        }
      }
      if (animation.name !== null) out.push(animation);
    }
  }

  const longhand = (property: string): string | null => {
    const found = declared.find((d) => d.property === property);
    return found ? resolve(found.value).trim() : null;
  };

  const count = longhand("animation-iteration-count");
  if (count?.split(/\s+/).includes("infinite")) {
    for (const animation of out) animation.infinite = true;
    const name = longhand("animation-name");
    if (out.length === 0 && name !== null && name !== "none") {
      out.push({
        name,
        ms: milliseconds(longhand("animation-duration") ?? ""),
        infinite: true,
      });
    }
  }

  return out;
}

/** One animation, paired with the rule that starts it. */
type Started = { rule: Rule; animation: Animation };

/** Every animation a set of rules starts, outside the block that stops them all. */
function started(all: Rule[]): Started[] {
  return all
    .filter((rule) => !underReduce(rule))
    .flatMap((rule) => animations(rule).map((animation) => ({ rule, animation })));
}

const ANIMATED = started(ALL_RULES);

const LOOPS = ANIMATED.filter(({ animation }) => animation.infinite);

/** The selectors the reduced-motion block sets `animation: none` on. */
function stoppedSelectors(all: Rule[]): Set<string> {
  const out = new Set<string>();
  for (const rule of all) {
    if (!underReduce(rule)) continue;
    const stops = declarations(rule).some(
      (d) => d.property === "animation" && resolve(d.value).trim() === "none",
    );
    if (!stops) continue;
    for (const part of rule.selector.split(",")) out.add(part.trim());
  }
  return out;
}

const STOPPED = stoppedSelectors(ALL_RULES);

/*
 * The three loop predicates, as functions rather than as expressions inside their tests.
 *
 * Each is called twice: once over the product's own stylesheets, where all three answer
 * with an empty list, and once over a fixture written to fail it. That is the only reason
 * the green above is worth reading, and it only works if the two calls run the same code.
 * Written inline in both places, the control would have been a second implementation free
 * to agree with a broken original.
 */

/** A loop whose period is outside the band, or which declares no period at all. */
function loopsOutsideTheBand(loops: Started[]): string[] {
  return loops
    .filter(
      ({ animation }) =>
        animation.ms === null || animation.ms < LOOP_FLOOR_MS || animation.ms > LOOP_CEILING_MS,
    )
    .map(
      ({ rule, animation }) =>
        `${rule.where} { ${animation.name}: ${
          animation.ms === null ? "no period" : `${animation.ms}ms`
        } }`,
    );
}

/**
 * A loop on a selector that does not say the element is doing anything.
 *
 * `withoutNegations` first, because `:not(.is-running)` is the one place a state name means
 * the opposite of itself and `includes` cannot tell the two apart. A state anywhere else in
 * the selector counts, including on an ancestor: the pill's dot pulses under
 * `.glow-pill[data-live] .glow-pill-dot`, and a loop on a child of something live is live.
 */
function loopsOnSomethingIdle(loops: Started[]): string[] {
  return loops
    .filter(({ rule }) => {
      const selector = withoutNegations(rule.selector);
      return !LIVE.some((state) => selector.includes(state));
    })
    .map(({ rule, animation }) => `${rule.where} { ${animation.name} }`);
}

/**
 * A loop with no rule in the reduced-motion block that reaches the element it is on.
 *
 * `stopsAnimationOn` and not `includes`, which is the difference between a claim about text
 * and a claim about the cascade: `.glow-pill[data-live] .glow-pill-dot` contains
 * `[data-live]`, and a rule on `[data-live]` stops the pill rather than the dot inside it.
 * `design/live.ts` argues the matcher where it is written.
 */
function unstoppedLoops(loops: Started[], stopped: Set<string>): string[] {
  return loops
    .filter(({ rule }) => ![...stopped].some((selector) => stopsAnimationOn(rule.selector, selector)))
    .map(({ rule, animation }) => `${rule.where} { ${animation.name} }`);
}

/**
 * Which segments of one animation declaration belong to a loop.
 *
 * Per segment rather than per rule, because `animation: fade-in 200ms, glow-pulse 1.6s
 * infinite` is one declaration with a one-shot in it, and exempting the whole rule from
 * the ceiling on the strength of the loop beside it would let a four-second enter through
 * on a technicality. An `animation-iteration-count` of one value applies to every
 * animation in the list, which is the shorthand's own repetition rule and is why the
 * single-value case is read before the positional one.
 */
function loopingPerSegment(rule: Rule, property: string, parts: string[]): boolean[] {
  const declared = declarations(rule).find((d) => d.property === "animation-iteration-count");
  const counts = declared ? segments(resolve(declared.value)) : [];
  const everyOne = counts.length === 1 && counts[0]!.split(/\s+/).includes("infinite");
  return parts.map((part, index) => {
    if (property === "animation" && /\binfinite\b/.test(part)) return true;
    if (everyOne) return true;
    return counts[index]?.split(/\s+/).includes("infinite") ?? false;
  });
}

describe("what the stylesheet is allowed to animate", () => {
  it("no_transition_in_the_product_names_a_layout_property", () => {
    const moving: string[] = [];
    for (const declaration of TRANSITIONS) {
      for (const property of transitionedProperties(declaration.value)) {
        if (LAYOUT.has(property)) moving.push(`${declaration.where} { ${property} }`);
      }
    }

    // A keyframe is the other way to move something, and it is checked here rather
    // than in its own test because it is the same rule: `@keyframes slide { to { left:
    // 200px } }` names no `transition` and would otherwise cross the whole census
    // untouched. Only the layout list applies, and the paint allowlist does not, because
    // a keyframe legitimately animates properties a transition should not be reaching
    // for at all: `bell-pulse` fades a `box-shadow`, which is the mark on the pane.
    for (const rule of KEYFRAME_STEPS) {
      for (const declaration of declarations(rule)) {
        if (LAYOUT.has(declaration.property)) {
          moving.push(`${declaration.where} { ${declaration.property} }`);
        }
      }
    }

    expect(
      moving,
      `A transition names a box-model property. Animating one relays out the page for ` +
        `the length of the animation and drags text somebody is reading with it, which ` +
        `is the one thing a terminal must never do. The design's own spelling for ` +
        `everything that moves is a transform; use that, or drop the transition and ` +
        `let the state change be instant.`,
    ).toEqual([]);
  });

  it("every_transition_animates_paint_or_a_transform_and_nothing_else", () => {
    const unexpected: string[] = [];
    for (const declaration of TRANSITIONS) {
      for (const property of transitionedProperties(declaration.value)) {
        if (!MAY_MOVE.has(property)) unexpected.push(`${declaration.where} { ${property} }`);
      }
    }
    expect(
      unexpected,
      `A transition animates something outside the table's list. If the property is ` +
        `paint or a transform and the motion is in the table, add it to MAY_MOVE with ` +
        `the reason; the list is short so that widening it is a decision rather than ` +
        `an accident.`,
    ).toEqual([]);
  });

  it("nothing_that_runs_once_is_timed_longer_than_the_ceiling", () => {
    const slow: string[] = [];
    for (const rule of ALL_RULES) {
      for (const declaration of declarations(rule)) {
        if (!/^(transition|animation)(-duration|-delay)?$/.test(declaration.property)) continue;
        const parts = segments(resolve(declaration.value));
        // A loop has no total length, so its period is not a duration this bound is
        // about; `every_infinite_keyframe_runs_between_one_and_two_seconds` owns it. The
        // exemption is per animation and not per rule, because a one-shot listed beside a
        // loop in the same shorthand is still a one-shot. `animation-delay` is never
        // exempt, on a loop or otherwise: a wait before an animation starts is a one-shot
        // pause and reads as one.
        const exempt = /^animation(-duration)?$/.test(declaration.property)
          ? loopingPerSegment(rule, declaration.property, parts)
          : parts.map(() => false);
        parts.forEach((part, index) => {
          if (exempt[index]) return;
          for (const token of part.replace(/[(),]/g, " ").split(/\s+/)) {
            const ms = milliseconds(token);
            if (ms !== null && ms > CEILING_MS) {
              slow.push(`${declaration.where} { ${declaration.property}: ${token} }`);
            }
          }
        });
      }
    }
    expect(
      slow,
      `A one-shot duration is above the ${CEILING_MS}ms ceiling docs/DESIGN.md ` +
        `publishes. Longer than that is watched rather than felt, and a delay above it ` +
        `is a control that looks unresponsive before it responds.`,
    ).toEqual([]);
  });

  it("the_motion_scale_is_the_durations_the_table_names_and_no_others", () => {
    // One rung per row of the table, and the two that share a number keep two names:
    // the tab underline and the rail's active border are both 200ms and both slide,
    // and a single `--motion-200` would say what the number is rather than what it
    // times. Every one of these is under the ceiling, asserted rather than assumed,
    // because a token is the one place a duration can be written that no rule reads
    // yet and so no scan above would reach.
    const scale = [...ROOT.entries()]
      .filter(([name]) => name.startsWith("--motion-"))
      .map(([name, value]) => `${name}: ${value}`)
      .sort();

    expect(scale).toEqual([
      "--motion-fast: 120ms",
      "--motion-modal-in: 180ms",
      "--motion-modal-out: 140ms",
      "--motion-node: 320ms",
      "--motion-pill: 240ms",
      "--motion-toast-in: 240ms",
      "--motion-toast-out: 200ms",
      "--motion-underline: 200ms",
    ]);

    const over = scale.filter((rung) => {
      const ms = milliseconds(rung.split(": ")[1]!);
      return ms === null || ms > CEILING_MS;
    });
    expect(over, `A rung of the motion scale is above the ceiling.`).toEqual([]);
  });

  it("finds_both_of_the_loops_the_shipped_stylesheets_declare", () => {
    // The non-vacuity guard for the three scans below, and it is not hypothetical: all
    // three answered with an empty list for four specs, and a parse that stopped
    // recognising `infinite` would put them back there and report exactly the same green.
    // Two, counted from a run rather than reasoned about: `glow-pulse` on the status pill's
    // dot and `edge-flow` on a graph edge carrying a handoff still in flight. A third
    // keyframe, `accent-pulse`, is declared in `base.css` and read by nothing until phase
    // 2c, which is why the number here is two and not three.
    expect(
      LOOPS.map(({ rule, animation }) => `${rule.selector} { ${animation.name} }`).sort(),
      `The loops the shipped stylesheets declare changed. A loop arriving is a decision ` +
        `docs/DESIGN.md's motion table has to carry; a loop disappearing from this list ` +
        `without leaving the sheets is a parse that has stopped seeing them, and the ` +
        `three scans below would go green over nothing.`,
    ).toEqual([
      ".glow-graph-edge[data-live] { edge-flow }",
      ".glow-pill[data-live] .glow-pill-dot { glow-pulse }",
    ]);
  });

  it("every_infinite_keyframe_runs_between_one_and_two_seconds", () => {
    expect(
      loopsOutsideTheBand(LOOPS),
      `A loop runs outside the ${LOOP_FLOOR_MS}ms to ${LOOP_CEILING_MS}ms band, or ` +
        `declares no period at all. Faster than a second reads as a flicker beside text ` +
        `somebody is reading; slower than two is a drift that reads as a fault rather ` +
        `than as a state.`,
    ).toEqual([]);
  });

  it("a_loop_runs_only_on_something_live", () => {
    expect(
      loopsOnSomethingIdle(LOOPS),
      `A loop is declared on a selector that does not say the element is doing ` +
        `anything. An animation running forever on an idle element is ambient motion, ` +
        `which docs/DESIGN.md refuses and CLAUDE.md lists as an instant reject: put the ` +
        `loop behind ${LIVE.join(", ")}, or carry the state in a word instead.`,
    ).toEqual([]);
  });

  it("every_loop_has_a_reduced_motion_rule_that_stops_it", () => {
    // Two halves, and the first is what makes the second hold over a set that is empty
    // today. A loop must sit under a live-state selector, so a reduced-motion block that
    // stops *every* live-state selector stops every loop that can legally exist, and
    // the pairing then has no hole for a component stylesheet to fall into when it adds
    // the first reader. The second half is the pairing itself, for a loop written under
    // some longer selector that the block would have to name.
    expect(
      LIVE.flatMap((state) => [state, `${state} *`]).filter((form) => !STOPPED.has(form)),
      `The reduced-motion block no longer sets animation: none on every live-state ` +
        `selector in both of its forms. A loop is only ever declared under one of them, so ` +
        `this rule is what stops all of them at once; a selector missing here is a loop ` +
        `that keeps running for somebody who asked for less motion. The descendant form is ` +
        `half of that: the loop is as often on a child of the element carrying the state ` +
        `as on the element itself, and the pill's dot is the case that proved it.`,
    ).toEqual([]);

    expect(
      unstoppedLoops(LOOPS, STOPPED),
      `A loop has no rule in the reduced-motion block that names a selector it sits ` +
        `under. Add one with animation: none.`,
    ).toEqual([]);
  });

  it("the_reduced_motion_block_stops_exactly_the_live_states", () => {
    // The assertion above says every name in `design/live.ts` is stopped, which a rule
    // listing the eight and six more would also satisfy. This is the other direction, and
    // it is what keeps the stylesheet from being a third copy of the list: the selectors
    // `base.css` sets `animation: none` on are the exported array and nothing else. A name
    // here that is not there is a state nothing else in the product knows about.
    //
    // **Each state twice, as itself and as `S *`, and the expected set is derived rather
    // than typed out.** Hand-listing sixteen strings here would be the third copy this
    // assertion exists to prevent. The shape is what `base.css` writes and what
    // `stopsAnimationOn` reads: `S` is the element, `S *` is every descendant of it, and
    // between them they cover everything a loop under that state can sit on.
    const expected = [...LIVE_STATE_SELECTORS].flatMap((state) => [state, `${state} *`]);
    expect([...STOPPED].sort()).toEqual(expected.sort());
  });

  it("the_same_three_scans_fail_on_a_stylesheet_written_to_break_them", () => {
    // The positive control, and it is what makes the three green results above worth
    // reading: two of these branches are taken by no rule the product ships, so without a
    // fixture a scan that had stopped working would look exactly like a sheet that was
    // clean.
    //
    // Eight rules, one per branch each predicate can take, and one of them is correct so
    // the control cannot pass by rejecting everything. The band has three ways to fail and
    // all three are here: below the floor, above the ceiling, and no period at all, which
    // is the one a filter written as `ms < floor || ms > ceiling` would let through as a
    // `null` that compares false both ways.
    //
    // **The last two rules are the two defects this file could not previously see.**
    // `.ghost:not(.is-running)` names a live state and says the element is *not* in it, and
    // `includes` read that as live; `.is-running .inner` is a loop on a child of the live
    // element, which a reduce block naming `.is-running` alone does not reach, and
    // `includes` read that as stopped. Both are in the control because both were true of
    // the shipped sheets on the day they were written.
    //
    // The three assertions call the same functions the three tests above call. Written
    // inline here, this would be a second implementation free to agree with a broken
    // original, which is the failure a positive control exists to rule out.
    const broken = rules(
      "control.css",
      `
        .spinner { animation: edge-flow 800ms linear infinite; }
        .drift.is-running { animation: edge-flow 3s linear infinite; }
        .timeless.is-running { animation: glow-pulse linear infinite; }
        .badge { animation: glow-pulse 1.6s ease-in-out infinite; }
        .card.is-waiting { animation: glow-pulse 1.6s ease-in-out infinite; }
        .bar.is-running { animation: accent-pulse 1.2s ease-in-out infinite; }
        .ghost:not(.is-running) { animation: glow-pulse 1.6s ease-in-out infinite; }
        .is-running .inner { animation: glow-pulse 1.6s ease-in-out infinite; }
        @media (prefers-reduced-motion: reduce) {
          .is-running { animation: none; }
        }
      `,
    );
    const loops = started(broken).filter(({ animation }) => animation.infinite);

    expect(loops.length, "the control stylesheet parsed as no loops at all").toBe(8);

    expect(loopsOutsideTheBand(loops)).toEqual([
      "control.css:2 .spinner { edge-flow: 800ms }",
      "control.css:3 .drift.is-running { edge-flow: 3000ms }",
      "control.css:4 .timeless.is-running { glow-pulse: no period }",
    ]);

    expect(loopsOnSomethingIdle(loops)).toEqual([
      "control.css:2 .spinner { edge-flow }",
      "control.css:5 .badge { glow-pulse }",
      "control.css:8 .ghost:not(.is-running) { glow-pulse }",
    ]);

    expect(unstoppedLoops(loops, stoppedSelectors(broken))).toEqual([
      "control.css:2 .spinner { edge-flow }",
      "control.css:5 .badge { glow-pulse }",
      "control.css:6 .card.is-waiting { glow-pulse }",
      "control.css:8 .ghost:not(.is-running) { glow-pulse }",
      "control.css:9 .is-running .inner { glow-pulse }",
    ]);
  });

  it("a_one_shot_listed_beside_a_loop_is_still_held_to_the_ceiling", () => {
    // The ceiling's exemption is per animation, and this is the shape that made it worth
    // being: one `animation` shorthand with a loop in it and a 900ms enter beside it. A
    // rule-wide exemption reads the `infinite` on the second and lets the first through.
    const rule = rules(
      "control.css",
      `.card.is-running { animation: fade-in 900ms ease-out 1, accent-pulse 1.2s linear infinite; }`,
    )[0]!;
    const parts = segments(rule.body.slice(rule.body.indexOf(":") + 1));

    expect(loopingPerSegment(rule, "animation", parts)).toEqual([false, true]);

    // And the longhand spelling of the same thing, where one iteration count applies to
    // every animation in the list because the shorthand repeats a single value.
    const longhand = rules(
      "control.css",
      `.card.is-running { animation-name: glow-pulse, edge-flow; animation-iteration-count: infinite; }`,
    )[0]!;
    expect(loopingPerSegment(longhand, "animation-duration", ["1.6s", "1.2s"])).toEqual([
      true,
      true,
    ]);
  });

  it("no_keyframe_is_declared_twice_across_the_stylesheets", () => {
    // `base.css` owns the vocabulary and a component stylesheet reads it. Two
    // declarations of one name is the last one winning silently, which is how a loop
    // this file has measured becomes a different loop on screen.
    const declared = SHEETS.flatMap((sheet) =>
      [...sheet.text.matchAll(/@keyframes\s+([A-Za-z0-9_-]+)/g)].map(
        (match) => `${sheet.name} ${match[1]}`,
      ),
    );
    const names = declared.map((entry) => entry.split(" ")[1]!);
    const twice = declared.filter((entry) => {
      const name = entry.split(" ")[1]!;
      return names.filter((other) => other === name).length > 1;
    });
    expect(twice, `A keyframe is declared in two stylesheets.`).toEqual([]);
  });

  it("the_fade_reduced_motion_substitutes_for_an_enter_moves_nothing", () => {
    // Under `prefers-reduced-motion` every enter becomes this one, so it is the single
    // keyframe that must be safe on anything: an opacity change and nothing else. A
    // transform here would move every entering surface for somebody who asked for no
    // movement, and it would do it from one line nobody would think to look at.
    const steps = KEYFRAME_STEPS.filter((rule) => rule.where.includes("@keyframes fade-in"));
    expect(steps.length, "base.css declares no fade-in").toBeGreaterThan(0);
    expect(steps.flatMap((step) => declarations(step).map((d) => d.property))).toEqual(["opacity"]);
  });

  it("the_toggle_says_its_state_changed_without_the_track_and_the_knob_both_going_quiet", () => {
    const toggle = rules(BASE.name, BASE.text).filter((r) => /\.toggle(\[|::|$| )/.test(r.where));
    // Four rules: the track, the checked track, the knob, the checked knob. If the
    // control is restyled into fewer, this count is what asks for the test to be
    // re-read rather than letting it pass over a `.toggle` that no longer exists.
    expect(toggle.map((r) => r.selector)).toEqual([
      ".toggle",
      '.toggle[aria-checked="true"]',
      ".toggle::after",
      '.toggle[aria-checked="true"]::after',
    ]);

    // This used to assert the knob declared no transition at all, under a rule that has
    // been overturned: the table moves the design's switch thumb by transform, and the
    // ban is now on the box model, which `no_transition_in_the_product_names_a_layout_
    // property` holds over this rule as over every other. What is left worth asserting
    // is the half that ban never covered. Deleting the knob's slide *and* the track's
    // colour together satisfied every rule in the file and left a switch that changes
    // with no feedback at all.
    expect(toggle[0]!.body).toMatch(/transition:\s*background var\(--motion-fast\)/);
    expect(toggle[1]!.body).toMatch(/background:\s*var\(--tervin-accent\)/);
  });

  it("the_scrim_fades_and_the_card_it_covers_is_legible_from_the_first_frame", () => {
    const scrim = ALL_RULES.find((r) => r.where.endsWith(".overlay-scrim"))!;
    expect(scrim.body).toMatch(/animation:\s*overlay-scrim-in var\(--motion-fast\)/);

    // Every dialog in the product is a child of the scrim, so this is the assertion
    // that matters and it is easy to lose: fading `opacity` here would be a shorter
    // rule that looks equivalent and would hold the card's own text at partial
    // contrast for 120ms, which is motion applied to something somebody is trying to read.
    const step = KEYFRAME_STEPS.find((r) => r.where.includes("overlay-scrim-in"))!;
    expect(declarations(step).map((d) => d.property)).toEqual(["background-color"]);
    expect(step.body).toContain("rgba(4, 4, 6, 0)");

    // `from` alone: the end of the fade is the element's own computed value, so the
    // 0.42 is written once. A `to` here would be a second copy of the scrim's colour
    // that nothing compares against the first.
    expect(
      KEYFRAME_STEPS.filter((r) => r.where.includes("overlay-scrim-in")).map((r) => r.selector),
    ).toEqual(["from"]);
  });

  it("reads_enough_of_the_stylesheet_that_a_broken_parse_cannot_pass_silently", () => {
    // Every assertion above is a filter over a set, and an empty set passes all of
    // them. The counts are the ones the product has today: seven transitions before
    // 20.11 and six after, since the knob's was the one deleted, and seven again now
    // that `.terminal-surface` times the switch between the two wells. That one is also
    // the only duration in `base.css` that is not `--motion-fast`: 160ms is the redesign's
    // own figure for it and the reason is written at the rule.
    //
    // **Twenty-three now: seven in `base.css` and sixteen in `design/glow/glow.css`**, and
    // the count is deliberately still an equality rather than a floor: a transition arriving
    // is the thing this file exists to notice, and a floor would let the next one through in
    // silence. The Glow primitives brought seven, the card's edge and lift, the pill's
    // colour change at `--motion-pill`, the chip's, the button's six properties, the
    // segment's fill, the switch track's colour and the switch thumb's travel at
    // `--motion-modal-in`. The composites brought nine: the select's edge, its chevron's
    // turn and its row's fill; the tab's ink and the underline's travel at
    // `--motion-underline`; the rail item's ink and fill, its bar's colour and its chevron's
    // turn, all four on the same rung, because the strip and the rail slide together in the
    // design's own table. And the stat badge's glow, which is the one transition in the
    // library that times a `box-shadow` appearing rather than a colour changing.
    //
    // Two stylesheets is now three; `SHEETS.length` stays a floor because that is a count of
    // files rather than of decisions.
    expect(SHEETS.length).toBeGreaterThanOrEqual(3);
    expect(ROOT.size).toBeGreaterThan(40);
    // Twenty-four with phase 2d's, and the twenty-fourth was the Block card's chevron: one
    // path rotated for the collapsed state, timed at `--motion-fast`. Phase 3's Board target
    // added the twenty-fifth, its fill and inset ring sharing the mockup's 160ms transition,
    // pinned in board.dom.test.tsx.
    //
    // **Twenty-four again since 2026-09-20, and the one that went is the chevron's.** R17 in
    // `.superpowers/sdd/2026-09-19-design-fidelity/rulings.md` deleted the Block card's
    // collapse — a decoration cannot take a row's height away, so the fold was a curtain over
    // rows that kept theirs — and the rotation went with the glyph. That is the count moving
    // *down*, which is the direction an equality is here to make visible either way.
    //
    // **Twenty-three since spec 048's phase 4**, which deleted `board.css`: the Board target's
    // 160ms transition is a utility on the column now, held by `tailwind-usage.test.ts`'s
    // ceiling and pinned in board.dom.test.tsx.
    expect(TRANSITIONS.length).toBe(23);
    expect(DECLARATIONS.length).toBeGreaterThan(200);

    // Eleven keyframes, and the walk reaches inside every one. `@keyframes` nests, so a
    // brace walk that treated it as a style rule would collect one body of gibberish
    // here and check nothing, which is the failure the layout test above would not
    // notice, since it reports what it found rather than what it looked at.
    //
    // **The last five are `glow.css`'s and the split between the two files is deliberate.**
    // `base.css` owns the three loops, because a loop's period is a system-wide decision
    // this file holds a band over, and it owns `fade-in`, because every enter in the product
    // collapses to that one under reduced motion. A one-shot enter belongs to the component
    // that enters: a modal scaling in, a toast rising, a graph node springing. Each is
    // declared once, which
    // `no_keyframe_is_declared_twice_across_the_stylesheets` is what keeps true, and each
    // has a `prefers-reduced-motion` rule in its own sheet replacing it with `fade-in`.
    //
    // Each is written with one edge only, `from` for an enter and `to` for an exit, so the
    // settled state is the element's own computed style and no value in a keyframe is a
    // second copy of a declaration above it. That is the same pattern `overlay-scrim-in`
    // established and the reason its own assertion further up asserts the `from` alone.
    //
    // `accent-pulse` is the one keyframe still read by nothing. It is the running Block's
    // 3px accent bar, which is phase 2c's, and it stays declared because the two pulses are
    // specified apart: retiming one must not silently retime the other.
    expect(KEYFRAME_STEPS.map((r) => r.where.replace(/^\S+ /, ""))).toEqual([
      "@keyframes glow-pulse 0%, 100%",
      "@keyframes glow-pulse 50%",
      "@keyframes accent-pulse 0%, 100%",
      "@keyframes accent-pulse 50%",
      "@keyframes edge-flow to",
      "@keyframes fade-in from",
      "@keyframes overlay-scrim-in from",
      "@keyframes bell-pulse from",
      "@keyframes bell-pulse to",
      "@keyframes glow-modal-in from",
      "@keyframes glow-modal-out to",
      "@keyframes glow-toast-in from",
      "@keyframes glow-toast-out to",
      "@keyframes glow-node-in from",
    ]);

    // The one-shot animations the product declares, so the loop census above is read
    // against a sheet whose other animations are known rather than against silence.
    //
    // **Two of the nine Glow entries are `fade-in` itself and five move.** The kebab menu
    // and the select's list simply appear, which is why the Glow primitives needed no
    // `prefers-reduced-motion` block: the reduced form of a fade is the same fade with no
    // time in it, and the blanket rule in `base.css` already produces that. The five below
    // them do move, a modal scaling and a toast rising in each direction and the graph node
    // springing, so `glow.css` carries a block that replaces each of their names with
    // `fade-in`. Rules under that query are excluded from this census by `started()`, which
    // is why the five appear once here rather than twice, and the assertion after this list
    // is what reads them back: the count in this sentence is the length of that array, and
    // a sentence that counts on its own is a sentence that goes stale.
    expect(
      ANIMATED.filter(({ animation }) => !animation.infinite).map(
        ({ rule, animation }) => `${rule.selector} { ${animation.name} }`,
      ),
    ).toEqual([
      ".overlay-scrim { overlay-scrim-in }",
      ".terminal-surface[data-bell] { bell-pulse }",
      ".glow-kebab { fade-in }",
      ".glow-select-list { fade-in }",
      ".glow-modal { glow-modal-in }",
      ".glow-modal.is-leaving { glow-modal-out }",
      ".glow-toast { glow-toast-in }",
      ".glow-toast.is-leaving { glow-toast-out }",
      ".glow-graph-node { glow-node-in }",
    ]);

    // And every one of those six that moves has a reduced-motion rule replacing its name
    // with `fade-in`. Asserted here rather than left to the blanket duration rule, because
    // a duration collapsed to 0.01ms makes a transform *correct by accident*: the moment one
    // of them gains a delay, or a browser honours the query differently, the accident stops
    // holding and nothing would have said so.
    const substituted = ALL_RULES.filter(underReduce).flatMap((rule) =>
      declarations(rule)
        .filter((d) => d.property === "animation-name" && d.value.trim() === "fade-in")
        .flatMap(() => rule.selector.split(",").map((part) => part.trim())),
    );
    expect(substituted).toEqual([
      ".glow-modal",
      ".glow-modal.is-leaving",
      ".glow-toast",
      ".glow-toast.is-leaving",
      ".glow-graph-node",
    ]);

    // The two counts in the paragraph above, read back off the census rather than written
    // out: the prose said "six move" while this array held five, which is the drift a number
    // repeated in prose always produces.
    const glow = ANIMATED.filter(
      ({ rule, animation }) => rule.selector.startsWith(".glow-") && !animation.infinite,
    );
    expect(glow.filter(({ animation }) => animation.name === "fade-in")).toHaveLength(2);
    expect(substituted).toHaveLength(glow.length - 2);

    // The parser resolves and takes apart real declarations, rather than being trusted
    // because the files it read happened to contain nothing wrong.
    expect(transitionedProperties("background var(--motion-fast) var(--ease), left 1s")).toEqual([
      "background",
      "left",
    ]);
    expect(milliseconds("0.2s")).toBe(200);
    expect(
      animations({
        where: "x",
        selector: ".x",
        context: [],
        body: "animation: edge-flow var(--motion-fast) linear infinite;",
      }),
    ).toEqual([{ name: "edge-flow", ms: 120, infinite: true }]);
  });
});

// ------------------------------------------------------------------- the call sites

/**
 * A style object key that declares motion. React accepts both spellings, the
 * camelCase property and the hyphenated one in a `cssText`-style string, so both are
 * matched, and `animation` is included because the Web Animations API is not the only
 * way to start one from a component.
 */
const INLINE_MOTION =
  /\b(transition|transitionProperty|transitionDuration|transitionDelay|transition-property|transition-duration|transition-delay|animation|animationName|animationDuration|animation-name|animation-duration|WebkitTransition|WebkitAnimation)\s*:/g;

describe("what the components are allowed to animate", () => {
  it("no_component_declares_its_own_transition_in_a_style_attribute", () => {
    const declared: string[] = [];
    for (const source of SOURCES) {
      for (const match of source.text.matchAll(INLINE_MOTION)) {
        declared.push(`${at(source.name, source.text, match.index!)} ${match[1]}`);
      }
    }
    // Motion is a stylesheet's decision because it is a system-wide one: a duration in
    // a style attribute is invisible to every assertion above, and the reduced-motion
    // override reaches it only because that override carries `!important`. The
    // stylesheet is also the only place a reviewer can see the sixth easing curve
    // arrive. If a surface genuinely needs one, it gets a class.
    expect(
      declared,
      `A component declares motion inline. Motion belongs in base.css, where the ` +
        `duration is one value and this file can read it.`,
    ).toEqual([]);
  });

  it("no_component_drives_motion_through_the_web_animations_api", () => {
    // `accessibility.dom.test.tsx` makes the runtime half of this claim, over the
    // surfaces it mounts. This is the static half, over every file: `element.animate()`
    // answers to no media query, so an animation started this way keeps running with
    // Reduce motion on and neither the stylesheet nor the override can reach it.
    const animated: string[] = [];
    for (const source of SOURCES) {
      for (const match of source.text.matchAll(/\.animate\s*\(/g)) {
        animated.push(at(source.name, source.text, match.index!));
      }
    }
    expect(animated).toEqual([]);
  });

  it("scans_enough_of_the_interface_that_a_path_mistake_cannot_pass_silently", () => {
    expect(SOURCES.length).toBeGreaterThan(20);

    // The scan is over blanked comments, and the comments in this product discuss
    // motion at length. `TerminalPane.tsx` alone explains three times why something
    // does not animate. A blanking bug goes wrong in the quiet direction, blanking
    // the code as well and leaving both assertions above true of nothing, so the file
    // carrying the most such prose is checked to still have its code.
    const pane = SOURCES.find((s) => s.name === "components/TerminalPane.tsx")!;
    expect(pane.text).toContain("BELL_PULSE_MS");
    expect(pane.text).not.toContain("nothing that pulses");

    // Both comment forms, asserted on input written for it rather than on the corpus.
    // No `//` comment in the product happens to contain a motion declaration today,
    // so the corpus cannot tell a working line-comment blank from a broken one, and
    // the first prose sentence that mentions `transition: left` while explaining why
    // it is gone would then fail this file against itself. Line numbers survive on
    // both paths, because a failure above is only useful if it names a real line.
    const blanked = blankComments(
      ['// transition: left 1s', '/* transition:\n   width 1s */', "  transition: color;"].join(
        "\n",
      ),
      true,
    );
    expect(blanked.split("\n").length).toBe(4);
    expect(blanked).not.toMatch(/left|width/);
    expect(blanked).toContain("transition: color;");
  });
});

/**
 * The same three rules over the redrawn folders, where motion is a class.
 *
 * Spec 048's components animate through Tailwind classes, which no stylesheet scan above
 * can see: `animate-spin` is text in a `.tsx` until the build. So the rules are read off
 * the class strings of the folders `redrawn.ts` names.
 */
const LOOPING_CLASS = /animate-(?:spin|ping|pulse|bounce)\b/;

function classTokens(folderFiles: { name: string; text: string }[]) {
  return folderFiles.flatMap((file) =>
    file.text.split(/[\s"'`]+/).map((token) => ({ file: file.name, token })),
  );
}

const loopsOffSomethingLive = (tokens: { file: string; token: string }[]) =>
  tokens
    .filter(({ token }) => LOOPING_CLASS.test(token))
    .filter(({ token }) => !/(?:^|:)data-\[live\]:/.test(token))
    .map(({ file, token }) => `${file}: ${token}`);

const slowerThanTheCeiling = (tokens: { file: string; token: string }[]) =>
  tokens
    .map(({ file, token }) => ({ file, token, ms: /(?:^|:)duration-(\d+)$/.exec(token)?.[1] }))
    .filter(({ ms }) => ms !== undefined && Number(ms) > CEILING_MS)
    .map(({ file, token }) => `${file}: ${token}`);

describe("what a redrawn component is allowed to animate", () => {
  const REDRAWN = classTokens(
    SOURCES.filter((file) => REDRAWN_FOLDERS.some((folder) => file.name.startsWith(`${folder}/`))),
  );

  it("a_class_starts_a_loop_only_on_something_live", () => {
    expect(
      loopsOffSomethingLive(REDRAWN),
      `A redrawn component loops an animation on something that is not running. The one ` +
        `loop the product may draw is under a live state: write it as ` +
        `\`data-[live]:animate-spin\` and set \`data-live\` only while the thing runs.`,
    ).toEqual([]);
  });

  it("no_class_times_a_one_shot_longer_than_the_ceiling", () => {
    expect(slowerThanTheCeiling(REDRAWN)).toEqual([]);
  });

  it("one_unlayered_rule_stops_every_animating_class_under_reduced_motion", () => {
    // Unlayered matters: a rule inside `@layer` would lose to nothing here, but the
    // utilities are in the last layer and only an unlayered rule beats them outright.
    const theme = readFileSync(join(DESIGN, "theme.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const block = /\n@media \(prefers-reduced-motion: reduce\)\s*\{([\s\S]*?)\n\}/.exec(theme);
    expect(block, "theme.css has no top-level reduced-motion block").not.toBeNull();
    expect(block![1]).toMatch(/\[class\*="animate-"\]\s*\{\s*animation:\s*none;\s*\}/);
    expect(theme).not.toMatch(/@layer[^{;]*\{[^}]*prefers-reduced-motion/);
  });

  it("the_class_scans_fail_on_classes_written_to_break_them", () => {
    const broken = classTokens([
      { name: "x.tsx", text: `<i className="animate-spin hover:animate-pulse duration-700" />` },
    ]);
    expect(loopsOffSomethingLive(broken)).toHaveLength(2);
    expect(slowerThanTheCeiling(broken)).toHaveLength(1);
    const allowed = classTokens([
      { name: "x.tsx", text: `<i className="data-[live]:animate-spin data-open:animate-in duration-200" />` },
    ]);
    expect([...loopsOffSomethingLive(allowed), ...slowerThanTheCeiling(allowed)]).toEqual([]);
  });

  it("reads_the_redrawn_folders_so_an_empty_walk_cannot_pass", () => {
    expect(REDRAWN.some(({ token }) => token.includes("animate-"))).toBe(true);
  });
});
