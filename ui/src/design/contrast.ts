/**
 * Contrast measurement for themes.
 *
 * WCAG 2.1 relative luminance and contrast ratio, implemented from the definitions
 * in the standard rather than approximated. Two reasons this lives in the tree at
 * all rather than in a designer's notes:
 *
 * 1. A theme's `note` is a claim about legibility. `tervin-contrast` says it "meets
 *    WCAG AAA for body text", and until this module existed nothing in the repository
 *    could check that. A claim nobody can check is the shape of claim the honesty
 *    rule exists to stop.
 * 2. A user-authored theme is the most likely place legibility breaks, and the
 *    interface has to be able to say by how much.
 *
 * Everything here returns a *measurement*, never a verdict. `themeContrast` hands
 * back named pairs with their ratios; `wcagLevel` names the band a ratio falls in.
 * Nothing returns a boolean, because "fails contrast" is a decision about a specific
 * use of a colour — 14px body text and a 24px heading have different thresholds —
 * and the caller is the one that knows which it is drawing.
 */

import type { Theme } from "./themes";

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

/** The ANSI slots measured against the terminal background, in palette order. */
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

/**
 * Every pair in a theme whose legibility matters, measured.
 *
 * The three chrome pairs come first because they are the ones that decide whether
 * the workspace itself can be read; the sixteen ANSI pairs follow because a palette
 * entry a program picks for its own output is the theme author's promise that the
 * output will be visible.
 *
 * Deliberately not exhaustive. `line` on `panel` is a divider, not text, and
 * measuring it against a text threshold would produce a number that means nothing.
 * `ansi.black` on the terminal background is included even though it is close to
 * invisible in every dark theme — that is true of every terminal ever shipped, and
 * hiding the measurement would be the dishonest half.
 */
export function themeContrast(t: Theme): ContrastPair[] {
  const { chrome, background, palette } = contrastGroups(t);
  return [...chrome, background, ...palette];
}

/**
 * The same measurements, split the three ways a reader judges them.
 *
 * Not a presentation detail. A single ranked list makes every theme look broken: run it
 * over the fifteen that ship and each one reports pairs under AA, because a terminal
 * palette's dim and bright slots sit under 4.5:1 against the background in every
 * palette anyone has ever shipped — Solarized, Nord and the rest included. A warning
 * that fires on all fifteen is one nobody reads by the sixteenth.
 *
 * So the groups carry different expectations, and the interface states them separately:
 *
 * - `chrome` is text Tervin itself draws. AA is the plain expectation here and a pair
 *   under it is a legibility bug in the theme.
 * - `palette` is the fifteen slots a *program* picks. Under AA is ordinary; under AA
 *   large is where `ls` output stops being readable.
 * - `background` is `ansi black`, which is a fill and not a text colour: `setab 0`
 *   paints a block with it. It measures near 1:1 in every dark theme ever shipped, so
 *   ranking it with the rest would put a warning on almost every theme in existence.
 *   Kept and reported rather than dropped — what matters about it is whether it is
 *   *identical* to the terminal background, which would make a filled block invisible.
 */
export function contrastGroups(t: Theme): {
  chrome: ContrastPair[];
  palette: ContrastPair[];
  background: ContrastPair;
} {
  const s = t.surface;
  const pair = (name: string, foreground: string, background: string): ContrastPair => ({
    name,
    foreground,
    background,
    ratio: contrastRatio(foreground, background),
  });
  const slot = (name: (typeof ANSI_ORDER)[number]) =>
    pair(`ansi ${name} on terminal background`, t.ansi[name], s.terminalBg);

  return {
    chrome: [
      pair("ink on panel", s.ink, s.panel),
      pair("ink on terminal background", s.terminalFg, s.terminalBg),
      pair("muted on panel", s.muted, s.panel),
    ],
    background: slot("black"),
    palette: ANSI_ORDER.filter((name) => name !== "black").map(slot),
  };
}

/**
 * The worst pair in a theme, which is the one a legibility warning should name.
 *
 * Chrome and ANSI are ranked together on purpose: a theme whose `muted` is fine but
 * whose `ansi.blue` disappears is still a theme somebody cannot read `ls` output in.
 */
export function weakestPair(t: Theme): ContrastPair {
  const pairs = themeContrast(t);
  return pairs.reduce((worst, p) => (p.ratio < worst.ratio ? p : worst), pairs[0]!);
}
