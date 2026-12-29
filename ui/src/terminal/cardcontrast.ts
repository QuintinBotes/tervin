/**
 * The smallest contrast a person asked for (#977), on the finished commands' cards.
 *
 * In the grid it is xterm's own `minimumContrastRatio`. A card draws the program's colours as
 * CSS, so the same rule is applied here, by the same steps as xterm's `ensureContrastRatio`: a
 * line looks the same before and after its command ends.
 */

import { contrastRatio, isHexColor, relativeLuminance } from "../design/contrast";
import { terminalToken } from "../design/ground";
import type { CellRun } from "./wellc";

/** `fg` moved toward black or white by tenths until it reads at `ratio` on `bg`. */
export function ensureContrast(fg: string, bg: string, ratio: number): string {
  if (contrastRatio(fg, bg) >= ratio) return fg;
  const toward = (end: 0 | 255) => {
    let c = channels(fg);
    let colour = fg;
    while (contrastRatio(colour, bg) < ratio && c.some((v) => v !== end)) {
      c = c.map((v) => (end ? v + Math.ceil((255 - v) * 0.1) : v - Math.ceil(v * 0.1)));
      colour = `#${c.map((v) => v.toString(16).padStart(2, "0")).join("")}`;
    }
    return colour;
  };
  // Away from the background first, so the colour keeps its side; the other way only where
  // that end is too near.
  const darker = relativeLuminance(fg) < relativeLuminance(bg);
  const first = toward(darker ? 0 : 255);
  if (contrastRatio(first, bg) >= ratio) return first;
  const second = toward(darker ? 255 : 0);
  return contrastRatio(first, bg) > contrastRatio(second, bg) ? first : second;
}

function channels(hex: string): number[] {
  const body = hex.length === 4 ? hex.slice(1).replace(/./g, "$&$&") : hex.slice(1);
  return [0, 2, 4].map((at) => parseInt(body.slice(at, at + 2), 16));
}

/** The colour a run in `at`'s pane is drawn in at `ratio`, or undefined at 1, where nothing is changed. */
export function cardInk(asked: number, at?: Element | null): ((run: CellRun) => string | null) | undefined {
  // To a tenth, as xterm rounds it.
  const ratio = Math.round(asked * 10) / 10;
  if (ratio <= 1) return undefined;
  // `wellc` names the terminal's own colours as variables where a cell is inverse.
  const read = (colour: string) =>
    colour.startsWith("var(") ? terminalToken(colour.slice(4, -1), at) : colour;
  const seen = new Map<string, string | null>();
  return (run) => {
    const key = `${run.fg}|${run.bg}|${run.dim}`;
    const known = seen.get(key);
    if (known !== undefined) return known;
    const fg = read(run.fg ?? "var(--terminal-foreground)");
    const bg = read(run.bg ?? "var(--terminal-card)");
    // Half for faint text, as xterm has it: it is meant to recede.
    const ink =
      isHexColor(fg) && isHexColor(bg) && contrastRatio(fg, bg) < ratio / (run.dim ? 2 : 1)
        ? ensureContrast(fg, bg, ratio / (run.dim ? 2 : 1))
        : run.fg;
    seen.set(key, ink);
    return ink;
  };
}
