/**
 * Weight, spacing and contrast (#977), written once for the grid and once for the finished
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

/** The cards' CSS for them; their contrast is `terminal/cardcontrast`. */
export function cardLook(a: Look): CSSProperties {
  return {
    "--terminal-weight": a.fontWeight,
    // xterm adds whole screen pixels, and CSS counts its own.
    "--terminal-spacing": `${a.letterSpacing / (window.devicePixelRatio || 1)}px`,
    "--terminal-bold": a.fontWeightBold,
  } as CSSProperties;
}
