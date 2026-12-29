/**
 * Weight, spacing, contrast (#977) and the space around the text (#991), written once for the grid and once for the finished
 * commands above it, so the two halves of a pane are set alike.
 */

import type { ITerminalOptions } from "@xterm/xterm";
import type { CSSProperties } from "react";
import type { Appearance } from "./store";

type Look = Pick<Appearance, "fontWeight" | "fontWeightBold" | "letterSpacing" | "minimumContrast">;

/** What each number may be, as `settings_file.rs` has it. `settingsfile.test.ts` holds them equal. */
export const LOOK_BOUNDS = {
  fontWeight: [100, 900],
  fontWeightBold: [100, 900],
  letterSpacing: [-2, 8],
  minimumContrast: [1, 21],
  // Past 35 percent a picture is no background, and its own limit is lower for most.
  terminalImageStrength: [1, 35],
  interfaceZoom: [0.8, 1.5],
  // At 40 above and below, the smallest quick terminal still has seven of its ten rows (`quick.rs`).
  terminalPaddingX: [0, 40],
  terminalPaddingY: [0, 40],
} as const satisfies Partial<Record<keyof Appearance, readonly [number, number]>>;

/**
 * The record with each of those inside its bounds, or as `fallback` has it where it is no number.
 * A stored row and the settings history reach the record without passing the file's own check,
 * and a spacing narrower than a character leaves a terminal of two columns.
 */
export function withinLook(a: Appearance, fallback: Appearance): Appearance {
  const out = { ...a };
  for (const key of Object.keys(LOOK_BOUNDS) as (keyof typeof LOOK_BOUNDS)[]) {
    const [least, most] = LOOK_BOUNDS[key];
    out[key] = Number.isFinite(a[key]) ? Math.min(most, Math.max(least, a[key])) : fallback[key];
  }
  return out;
}

/** xterm's options for them. */
export function terminalLook(a: Look): ITerminalOptions {
  return {
    fontWeight: a.fontWeight,
    fontWeightBold: a.fontWeightBold,
    letterSpacing: a.letterSpacing,
    minimumContrastRatio: a.minimumContrast,
  };
}

/**
 * The space between a pane's edge and its text (#991), on the box the grid is fitted in. The
 * finished commands and the card frames in `cards.css` place themselves by the two properties.
 *
 * Three more at the left, where a running command's frame is drawn beside column zero, and two
 * more at the foot. `whole` gives a full-screen program all of the pane.
 */
export function terminalSpace(
  { terminalPaddingX: x, terminalPaddingY: y }: Pick<Appearance, "terminalPaddingX" | "terminalPaddingY">,
  whole: boolean,
): CSSProperties {
  return {
    padding: whole ? 0 : `${y}px ${x}px ${y + 2}px ${x + 3}px`,
    "--pane-space-x": `${x}px`,
    "--pane-space-y": `${y}px`,
  } as CSSProperties;
}

/** The cards' CSS for them; their contrast is `terminal/cardcontrast`. */
export function cardLook(a: Look): CSSProperties {
  return {
    "--terminal-weight": a.fontWeight,
    // xterm adds whole screen pixels, and CSS counts its own.
    "--terminal-spacing": `${a.letterSpacing / (window.devicePixelRatio || 1)}px`,
    "--terminal-bold": a.fontWeightBold,
  } as CSSProperties;
}
