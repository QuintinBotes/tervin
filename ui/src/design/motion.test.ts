/**
 * Spec 20.11's rule, read back out of everything that can declare motion.
 *
 * The rule is one sentence — *120ms, for colour, border and opacity only, and never
 * for layout* — and it is the kind of rule that decays a declaration at a time. Each
 * addition looks reasonable beside the one before it, and nothing in a review diff
 * says "this is the sixth easing curve" or "this one moves a control's position".
 *
 * So this file is a census rather than a spot check. It resolves the stylesheet's
 * `var()` chains, takes apart every `transition` and `animation` shorthand it finds,
 * and asserts three things about the set: every transitioned property is paint,
 * nothing names a layout property, and no time anywhere exceeds 180ms. The keyframes
 * are walked into for the layout half as well — `@keyframes slide { to { left: 200px } }`
 * declares no `transition` and would cross a shorthand-only audit untouched. Then it
 * does the same scan over the components, because a `style={{ transition: … }}` in a
 * JSX attribute is the one place a stylesheet audit cannot see and is exactly where
 * the next one would be written.
 *
 * The layout half is not hypothetical. `.toggle::after` transitioned `left` from 2px
 * to 15px — the switch's knob sliding across its track — and it was the only layout
 * transition the product had. 20.11 removed it; the named test below is what stops it
 * coming back with the animation everyone expects a switch to have.
 *
 * Three things this cannot say, all of them the same shape. Nothing here renders:
 * jsdom performs no layout, resolves no `var()`, and runs no clock, so "the hover
 * settles in 120ms on screen" is a screenshot's job and spec 22 owns it. Whether the
 * reduced-motion override actually reaches these declarations is
 * `components/accessibility.dom.test.tsx`, which walks the mounted document's real
 * cascade — this file deliberately makes no claim about `!important` ordering, so the
 * two do not both half-own it. And a transition Tervin does not declare is not
 * Tervin's: a program drawing its own animation inside the terminal is output, and
 * xterm's own stylesheet is checked for `!important` motion in that file rather than
 * held to this product's duration.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DESIGN = new URL("./", import.meta.url).pathname;
const SRC = join(DESIGN, "..");

/**
 * Comments blanked rather than removed, so every offset and line number below still
 * points at the real file. Prose about motion is dense in this stylesheet — the rule
 * itself is written above the tokens, and it names `left` and `transition` while
 * explaining why neither is there — so a scan that read comments would fail on its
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

const SHEETS = stylesheets(SRC).map((path) => ({
  name: path.slice(SRC.length + 1),
  text: blankComments(readFileSync(path, "utf8"), false),
}));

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
 * A style rule, with the at-rules it sits under folded into its name.
 *
 * A brace walk rather than a regex: `@media` and `@keyframes` both nest, and the
 * failure message has to say *which* rule so that "a transition names a layout
 * property" is a place to go rather than a fact about the file.
 */
type Rule = { where: string; body: string };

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
 * exhaustion: the token file aliases at most a rung or two deep, `--radius-well` to
 * `--radius-card` to the chrome's own corner, and an unresolved name left in place fails
 * the assertions below loudly instead of hanging here.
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

/** One rule's declarations, each carrying the rule it came from. */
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
          value: decl.slice(colon + 1).trim(),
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
 * What motion is allowed to move: colour, border colour and opacity, and nothing
 * else. An allowlist rather than a list of forbidden properties, because the failure
 * this guards against is a property nobody thought to forbid — `box-shadow` and
 * `filter` are paint too, and neither is on the list, so adding one is a decision
 * somebody makes here rather than a declaration that slips through.
 */
const MAY_MOVE = new Set([
  "background",
  "background-color",
  "border-color",
  "color",
  "opacity",
  "outline-color",
]);

/**
 * Properties whose animation moves something on screen.
 *
 * `transform`, `translate`, `scale` and `rotate` are on the list even though they are
 * composited and trigger no reflow. The rule is about what the user sees — a control
 * that is briefly between two positions — and a transform moves it exactly as far as
 * `left` does. `all` is here because it names every property including these.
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
  "transform",
  "translate",
  "scale",
  "rotate",
]);

/** The ceiling. 120ms is the duration; 180ms is what nothing may exceed. */
const CEILING_MS = 180;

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
    // untouched. Only the layout list applies — the paint allowlist does not, because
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
      `A transition names a layout property. The inspector appears and disappears ` +
        `rather than sliding, a pane drag follows the pointer with no easing, and a ` +
        `toggle's knob arrives in one frame — animate the colour instead, or drop the ` +
        `transition and let the state change be instant.`,
    ).toEqual([]);
  });

  it("every_transition_animates_colour_border_or_opacity_and_nothing_else", () => {
    const unexpected: string[] = [];
    for (const declaration of TRANSITIONS) {
      for (const property of transitionedProperties(declaration.value)) {
        if (!MAY_MOVE.has(property)) unexpected.push(`${declaration.where} { ${property} }`);
      }
    }
    expect(
      unexpected,
      `A transition animates something outside colour, border and opacity. If the ` +
        `property is paint and the motion is right, add it to MAY_MOVE with the reason; ` +
        `the list is short so that widening it is a decision rather than an accident.`,
    ).toEqual([]);
  });

  it("nothing_in_the_product_is_timed_longer_than_the_ceiling", () => {
    const slow: string[] = [];
    for (const declaration of DECLARATIONS) {
      if (!/^(transition|animation)(-duration|-delay)?$/.test(declaration.property)) continue;
      for (const token of resolve(declaration.value).replace(/[(),]/g, " ").split(/\s+/)) {
        const ms = milliseconds(token);
        if (ms !== null && ms > CEILING_MS) {
          slow.push(`${declaration.where} { ${declaration.property}: ${token} }`);
        }
      }
    }
    expect(
      slow,
      `Motion in this product is 120ms and nothing exceeds ${CEILING_MS}ms. A duration ` +
        `above the ceiling is long enough to be watched rather than felt, and a delay ` +
        `above it is a control that looks unresponsive before it responds.`,
    ).toEqual([]);
  });

  it("the_scale_carries_one_duration_and_the_deleted_rungs_stay_deleted", () => {
    expect(ROOT.get("--motion-fast")).toBe("120ms");

    // 20.11 deleted these. They were 180ms and 220ms, they timed nothing, and 220
    // fails the ceiling outright — so a redefinition is a scale growing back rather
    // than a token being reused, and the assertion above would not notice it.
    expect([...ROOT.keys()].filter((name) => name.startsWith("--motion-"))).toEqual([
      "--motion-fast",
    ]);
  });

  it("the_toggle_knob_arrives_without_animating_its_position", () => {
    const toggle = rules(BASE.name, BASE.text).filter((r) => /\.toggle(\[|::|$| )/.test(r.where));
    // Four rules: the track, the checked track, the knob, the checked knob. If the
    // control is restyled into fewer, this count is what asks for the test to be
    // re-read rather than letting it pass over a `.toggle` that no longer exists.
    expect(toggle.map((r) => r.where.replace(/^\S+ /, ""))).toEqual([
      ".toggle",
      '.toggle[aria-checked="true"]',
      ".toggle::after",
      '.toggle[aria-checked="true"]::after',
    ]);

    const knob = toggle.filter((r) => r.where.includes("::after"));
    for (const rule of knob) {
      expect(rule.body, `${rule.where} animates the knob`).not.toMatch(/transition/);
    }

    // And the state change is still felt. Deleting the knob's slide and the track's
    // colour together would satisfy every assertion above and leave a switch that
    // changes with no feedback at all, which is the other way to fail this slice.
    expect(toggle[0]!.body).toMatch(/transition:\s*background var\(--motion-fast\)/);
    expect(toggle[1]!.body).toMatch(/background:\s*var\(--tervin-accent\)/);
  });

  it("the_scrim_fades_and_the_card_it_covers_is_legible_from_the_first_frame", () => {
    const scrim = ALL_RULES.find((r) => r.where.endsWith(".overlay-scrim"))!;
    expect(scrim.body).toMatch(/animation:\s*overlay-scrim-in var\(--motion-fast\)/);

    // Every dialog in the product is a child of the scrim, so this is the assertion
    // that matters and it is easy to lose: fading `opacity` here would be a shorter
    // rule that looks equivalent and would hold the card's own text at partial
    // contrast for 120ms — motion applied to something somebody is trying to read.
    const step = KEYFRAME_STEPS.find((r) => r.where.includes("overlay-scrim-in"))!;
    expect(declarations(step).map((d) => d.property)).toEqual(["background-color"]);
    expect(step.body).toContain("rgba(4, 4, 6, 0)");

    // `from` alone: the end of the fade is the element's own computed value, so the
    // 0.42 is written once. A `to` here would be a second copy of the scrim's colour
    // that nothing compares against the first.
    expect(
      KEYFRAME_STEPS.filter((r) => r.where.includes("overlay-scrim-in")).map((r) =>
        r.where.split(" ").pop(),
      ),
    ).toEqual(["from"]);
  });

  it("reads_enough_of_the_stylesheet_that_a_broken_parse_cannot_pass_silently", () => {
    // Every assertion above is a filter over a set, and an empty set passes all of
    // them. The counts are the ones the product has today: seven transitions before
    // 20.11 and six after, since the knob's was the one deleted — and seven again now
    // that `.terminal-surface` times the switch between the two wells. That one is also
    // the only duration in the sheet that is not `--motion-fast`: 160ms is the redesign's
    // own figure for it and the reason is written at the rule.
    expect(SHEETS.length).toBeGreaterThanOrEqual(2);
    expect(ROOT.size).toBeGreaterThan(40);
    expect(TRANSITIONS.length).toBe(7);
    expect(DECLARATIONS.length).toBeGreaterThan(200);

    // Two animations, and the walk reaches inside both. `@keyframes` nests, so a brace
    // walk that treated it as a style rule would collect one body of gibberish here
    // and check nothing — which is the failure the layout test above would not notice,
    // since it reports what it found rather than what it looked at.
    expect(
      ALL_RULES.filter((r) => r.where.includes("@keyframes")).map((r) =>
        r.where.replace(/^\S+ /, ""),
      ),
    ).toEqual([
      "@keyframes overlay-scrim-in from",
      "@keyframes bell-pulse from",
      "@keyframes bell-pulse to",
    ]);

    // The parser resolves and takes apart a real declaration, rather than being
    // trusted because the file it read happened to contain nothing wrong.
    expect(transitionedProperties("background var(--motion-fast) var(--ease), left 1s")).toEqual([
      "background",
      "left",
    ]);
    expect(milliseconds("0.2s")).toBe(200);
  });
});

// ------------------------------------------------------------------- the call sites

/**
 * A style object key that declares motion. React accepts both spellings — the
 * camelCase property and the hyphenated one in a `cssText`-style string — so both are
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
    // motion at length — `TerminalPane.tsx` alone explains three times why something
    // does not animate. A blanking bug goes wrong in the quiet direction, blanking
    // the code as well and leaving both assertions above true of nothing, so the file
    // carrying the most such prose is checked to still have its code.
    const pane = SOURCES.find((s) => s.name === "components/TerminalPane.tsx")!;
    expect(pane.text).toContain("BELL_PULSE_MS");
    expect(pane.text).not.toContain("nothing that pulses");

    // Both comment forms, asserted on input written for it rather than on the corpus.
    // No `//` comment in the product happens to contain a motion declaration today,
    // so the corpus cannot tell a working line-comment blank from a broken one — and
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
