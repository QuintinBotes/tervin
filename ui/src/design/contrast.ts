/**
 * Contrast measurement for chromes and palettes.
 *
 * WCAG 2.1 relative luminance and contrast ratio, implemented from the definitions
 * in the standard rather than approximated. Three reasons this lives in the tree at
 * all rather than in a designer's notes:
 *
 * 1. A palette's `note` is a claim about legibility. `tervin-contrast` used to say it
 *    "meets WCAG AAA for body text", and until this module existed nothing in the
 *    repository could check that. A claim nobody can check is the shape of claim the
 *    honesty rule exists to stop.
 * 2. A user-authored palette is the most likely place legibility breaks, and the
 *    interface has to be able to say by how much.
 * 3. Since spec 20.4 the background a palette is drawn on belongs to the chrome, so
 *    every palette has two measurements rather than one and neither is the palette
 *    author's to decide. Four of the fifteen shipped palettes were drawn for a light
 *    page and read low on the well; that is a fact this module produces on demand
 *    instead of a footnote somebody has to remember.
 *
 * Everything here returns a *measurement*, never a verdict. `paletteContrast` hands
 * back named pairs with their ratios; `wcagLevel` names the band a ratio falls in.
 * Nothing returns a boolean, because "fails contrast" is a decision about a specific
 * use of a colour — 14px body text and a 24px heading have different thresholds —
 * and the caller is the one that knows which it is drawing.
 */

import type { ChromeTheme, TerminalPalette } from "./themes";

/** `#RGB` or `#RRGGBB`. Anything else is not a colour this module can measure. */
const HEX = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** Whether a string is a hex colour `parseHex` can read. */
export function isHexColor(value: string): boolean {
  return HEX.test(value);
}

/**
 * Split a hex colour into three 0–255 channels.
 *
 * Throws on anything it cannot read rather than substituting black. A silent black
 * would report a wrong ratio with full confidence, which is worse than no ratio:
 * the caller would show a number that has nothing to do with what is on screen.
 */
function parseHex(value: string): [number, number, number] {
  if (!HEX.test(value)) {
    throw new TypeError(`Not a hex colour: ${JSON.stringify(value)}`);
  }
  const body = value.slice(1);
  // `#abc` is `#aabbcc`: each digit is repeated, not padded with zero.
  const wide = body.length === 3 ? body.replace(/./g, (c) => c + c) : body;
  return [
    parseInt(wide.slice(0, 2), 16),
    parseInt(wide.slice(2, 4), 16),
    parseInt(wide.slice(4, 6), 16),
  ];
}

/**
 * One sRGB channel linearised, per the WCAG 2.1 definition of relative luminance.
 *
 * The 0.03928 knee and the 2.4 exponent are the standard's numbers, not tuning
 * constants — sRGB's own transfer function uses 0.04045, and WCAG 2.x specifies
 * 0.03928. The two differ by less than one 8-bit step and the standard is what
 * published ratios are computed against, so the standard's value is what is here.
 */
function linearise(channel255: number): number {
  const c = channel255 / 255;
  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/**
 * Relative luminance: 0 for black, 1 for white.
 *
 * The three weights are the standard's, derived from the sRGB primaries — green
 * carries most of perceived brightness and blue almost none.
 */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = parseHex(hex);
  return 0.2126 * linearise(r) + 0.7152 * linearise(g) + 0.0722 * linearise(b);
}

/** `rgba(r, g, b, a)` or `rgb(r, g, b)`, with whitespace anywhere a browser allows it. */
const RGBA =
  /^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([\d.]+)\s*)?\)$/;

/**
 * A translucent colour resolved against the colour behind it, as an opaque hex.
 *
 * Every ratio in this module needs two opaque colours, and the Glow chrome's panel is
 * not one: it is `rgba(23,25,34,0.82)` over the app background, with a blur behind it.
 * Nothing could measure it, so before this existed the honest options were to leave the
 * darkest chrome's most-drawn surface unmeasured or to pretend it was the opaque colour
 * underneath the alpha, which is a different colour and reads about a tenth of a point
 * lighter.
 *
 * Alpha-blended per channel, source-over, which is what a compositor does: each channel
 * is `a * source + (1 - a) * backdrop`, rounded to the 8-bit value a screen can show.
 * The blur is not modelled and cannot be, since what a blur samples is whatever the
 * window happens to be over, so this is the colour the glass would be over a flat backdrop,
 * which is the one case a test can pin.
 *
 * A hex passes straight through, because a fully opaque colour composited over anything
 * is itself. That is what lets a caller composite every chrome's token without first
 * asking which chrome it is holding.
 */
export function composite(colour: string, over: string): string {
  const backdrop = parseHex(over);
  if (HEX.test(colour)) {
    const [r, g, b] = parseHex(colour);
    return hex([r, g, b]);
  }
  const parts = RGBA.exec(colour.trim());
  if (!parts) {
    throw new TypeError(`Not a colour this module can composite: ${JSON.stringify(colour)}`);
  }
  // A bare `rgb()` is opaque, which is the same rule CSS itself applies.
  const alpha = parts[4] === undefined ? 1 : Number(parts[4]);
  const source = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
  return hex(source.map((c, i) => Math.round(alpha * c + (1 - alpha) * backdrop[i]!)));
}

/** Three 0-255 channels as `#RRGGBB`, in the case the chrome file is written in. */
function hex(channels: number[]): string {
  return `#${channels.map((c) => c.toString(16).padStart(2, "0")).join("")}`.toUpperCase();
}

/**
 * WCAG 2.1 contrast ratio between two colours, from 1 (identical) to 21
 * (black against white).
 *
 * Order-independent: the lighter colour is always the numerator, so a caller does
 * not have to know which of the two is the background.
 *
 * The 0.05 is the standard's flare allowance for ambient light reflecting off the
 * screen. It is what keeps the ratio finite for black on black.
 */
export function contrastRatio(a: string, b: string): number {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  const lighter = Math.max(la, lb);
  const darker = Math.min(la, lb);
  return (lighter + 0.05) / (darker + 0.05);
}

/**
 * The thresholds from WCAG 2.1 success criteria 1.4.3 and 1.4.6.
 *
 * Named so a reader can see which criterion a number came from. "Large" is 18pt, or
 * 14pt bold — which almost nothing in Tervin is, since the design system floors body
 * text at 12px and headings are not much larger.
 */
export const WCAG = {
  /** 1.4.3 Contrast (Minimum), body text. */
  aa: 4.5,
  /** 1.4.3 Contrast (Minimum), large text. */
  aaLarge: 3,
  /** 1.4.6 Contrast (Enhanced), body text. */
  aaa: 7,
} as const;

/**
 * The two sizes WCAG 2.1 calls "large scale", in CSS pixels.
 *
 * 1.4.3 is written in points against a 96dpi reference, where 1pt is 4/3 of a CSS
 * pixel: 18pt is 24px exactly, and 14pt is 18.666…px. The bold threshold is the lower
 * of the two and only applies at a weight the standard describes as bold, which the
 * CSS-side definition puts at 700.
 */
const LARGE_SCALE_PX = 24;
const LARGE_SCALE_BOLD_PX = 14 * (4 / 3);
const BOLD = 700;

/**
 * The ratio a piece of text has to reach at the size it is actually drawn.
 *
 * The module docblock says a caller is the one that knows which size it is drawing,
 * because "14px body text and a 24px heading have different thresholds". That sentence
 * was true and unusable: nothing here turned a size into a threshold, so a caller who
 * knew the size still had nothing to compare against. This is the missing half.
 *
 * It returns AA rather than AAA because AA is the level 1.4.3 makes a floor and 1.4.6
 * makes an enhancement — a measurement that reported everything below 7:1 as a problem
 * would fire on every chrome's secondary text, which is the always-on warning
 * `docs/DESIGN.md` refuses.
 *
 * Worth knowing before reading a table of results: **no rung on Tervin's type scale is
 * large scale.** The top of it is the 22px surface title, `--text-surface`, with the 17px
 * section, `--text-section`, under it. 22 is under the 24 the standard sets for large text,
 * and the bold allowance at 18.67 does not apply, because it wants a weight the CSS side
 * defines as 700 and the title is drawn at 600. So every text colour in the chrome is
 * held to 4.5:1 whatever rung it lands on, and `contrast.test.ts` derives that from
 * `base.css` rather than taking it on faith here. This paragraph named an 18px section as
 * the top for four specs, which was the scale before the Glow pass moved four rungs.
 */
export function requiredRatio(px: number, weight: number = 400): number {
  const large = px >= LARGE_SCALE_PX || (weight >= BOLD && px >= LARGE_SCALE_BOLD_PX);
  return large ? WCAG.aaLarge : WCAG.aa;
}

/** The band a measured ratio falls in. A name, deliberately not a pass/fail. */
export type WcagLevel = "AAA" | "AA" | "AA large" | "below AA large";

/** Name the band a ratio falls in, for a caller that has to print it. */
export function wcagLevel(ratio: number): WcagLevel {
  if (ratio >= WCAG.aaa) return "AAA";
  if (ratio >= WCAG.aa) return "AA";
  if (ratio >= WCAG.aaLarge) return "AA large";
  return "below AA large";
}

/** One measured foreground-on-background pair from a theme. */
export interface ContrastPair {
  /** What the pair is, in the words the interface uses for those tokens. */
  name: string;
  foreground: string;
  background: string;
  /** WCAG 2.1 contrast ratio, 1–21. */
  ratio: number;
}

/** The ANSI slots measured against the well, in palette order. */
const ANSI_ORDER = [
  "black",
  "red",
  "green",
  "yellow",
  "blue",
  "magenta",
  "cyan",
  "white",
  "brightBlack",
  "brightRed",
  "brightGreen",
  "brightYellow",
  "brightBlue",
  "brightMagenta",
  "brightCyan",
  "brightWhite",
] as const;

function pair(name: string, foreground: string, background: string): ContrastPair {
  return { name, foreground, background, ratio: contrastRatio(foreground, background) };
}

/**
 * The chrome's own text, measured. Two pairs, and no palette is involved in either.
 *
 * This is the half of the old `themeContrast` that survived the split intact, and it
 * moved rather than being deleted: `ink` is primary text and `muted` is secondary
 * information, and whether the workspace can be read is now a property of the chrome
 * alone. There are exactly three chromes, so there are exactly six numbers here and
 * `contrast.test.ts` pins all six.
 *
 * Deliberately not exhaustive. `line` on `panel` is a divider, not text, and measuring
 * it against a text threshold would produce a number that means nothing.
 */
export function chromeContrast(c: ChromeTheme): ContrastPair[] {
  return [
    pair("ink on panel", c.tokens.ink, c.tokens.panel),
    pair("muted on panel", c.tokens.muted, c.tokens.panel),
  ];
}

/**
 * Every pair in a palette whose legibility matters, measured against one chrome's well.
 *
 * **Two arguments, and that is the change.** Before the split a palette carried its own
 * background and there was one number per slot; now a palette is drawn on `#0F0E13`
 * under Graphite and `#0A0A0C` under Paper, so every slot has two measurements and the
 * weaker one is the one that decides whether a user can read their output. Graphite's
 * well is the lighter of the two, so for a light-on-dark palette Graphite is the harder
 * case — but that is an observation about today's two values rather than a rule, which is
 * why nothing here assumes it, and the observation has already reversed once. This
 * paragraph named `#141514` and `#0E0F0E` and said Paper was always the harder side,
 * which was true until the redesign lifted Graphite's ordinary well off the floor so a
 * second, darker well had somewhere to be. The two hexes were the fused themes', two
 * specs dead by then; the sentence about them was wrong the moment the lift landed.
 *
 * `ansi.black` is included even though it is close to invisible against either well —
 * that is true of every terminal ever shipped, and hiding the measurement would be the
 * dishonest half.
 */
export function paletteContrast(p: TerminalPalette, c: ChromeTheme): ContrastPair[] {
  const { text, background, palette } = contrastGroups(p, c);
  return [text, background, ...palette];
}

/**
 * The measurements, split the three ways a reader judges them.
 *
 * Not a presentation detail. A single ranked list makes every palette look broken: run
 * it over the fifteen that ship and each one reports pairs under AA, because a terminal
 * palette's dim and bright slots sit under 4.5:1 against the background in every palette
 * anyone has ever shipped — Solarized, Nord and the rest included. A warning that fires
 * on all fifteen is one nobody reads by the sixteenth.
 *
 * So the groups carry different expectations, and the interface states them separately:
 *
 * - `text` is the palette's own foreground, which is what the well is *read* through.
 *   AA is the plain expectation and anything under it is a legibility bug in the
 *   palette rather than a quiet slot.
 * - `palette` is the fifteen slots a *program* picks. Under AA is ordinary; under AA
 *   large is where `ls` output stops being readable.
 * - `background` is `ansi black`, which is a fill and not a text colour: `setab 0`
 *   paints a block with it. It measures near 1:1 against any dark well, so ranking it
 *   with the rest would put a warning on almost every palette in existence. Kept and
 *   reported rather than dropped — what matters about it is whether it is *identical*
 *   to the well, which would make a filled block invisible.
 */
export function contrastGroups(
  p: TerminalPalette,
  c: ChromeTheme,
): {
  text: ContrastPair;
  palette: ContrastPair[];
  background: ContrastPair;
} {
  const well = c.tokens.well;
  const slot = (name: (typeof ANSI_ORDER)[number]) =>
    pair(`ansi ${name} on the well`, p.ansi[name], well);

  return {
    text: pair("foreground on the well", p.foreground, well),
    background: slot("black"),
    palette: ANSI_ORDER.filter((name) => name !== "black").map(slot),
  };
}

/**
 * The worst pair a palette has under one chrome, which is the one a warning should name.
 *
 * The foreground and the fifteen slots are ranked together on purpose: a palette whose
 * foreground is fine but whose `ansi.blue` disappears is still a palette somebody cannot
 * read `ls` output in.
 *
 * `background` is the one measurement left out, for the reason `contrastGroups` states
 * about it: `ansi black` is a fill, it lands between 1.0 and 1.3 against either well in
 * every palette that has ever shipped, and it is therefore the minimum of *every*
 * palette's pairs. Ranking it here made this function a constant dressed as a
 * measurement — the picker printed `weakest 1.1:1` for `tervin-contrast`, whose weakest
 * readable slot is nearly 6:1, and `weakest 1.5:1` for `sandstone`, which genuinely
 * cannot be read on the well. A number used to compare palettes has to move with the
 * thing it claims to compare, and this one moved the wrong way.
 */
export function weakestPair(p: TerminalPalette, c: ChromeTheme): ContrastPair {
  const { text, palette } = contrastGroups(p, c);
  const ranked = [text, ...palette];
  return ranked.reduce((worst, x) => (x.ratio < worst.ratio ? x : worst), ranked[0]!);
}
