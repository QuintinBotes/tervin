/**
 * The terminal's colours where the palette in use brings a background of its own (#1025).
 *
 * A Ghostty theme gives a background, a text and a cursor colour, and a pane draws far more than
 * those: cards, quiet text, hairlines, a diff, the marks for done and failed. `paletteGround`
 * works out the rest and is written on the pane itself, so nothing outside a pane changes. A
 * palette without a background gets null here and stays on `theme.css`'s `--terminal` tokens.
 */

import { WCAG, composite, contrastRatio } from "./contrast";
import type { TerminalPalette, TerminalSurface } from "./themes";
import { t } from "../lib/strings";

const WHITE = "rgb(255, 255, 255)";
const BLACK = "rgb(0, 0, 0)";

const mixed = (colour: string, share: number, over: string) => {
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(composite(colour, over).slice(at, at + 2), 16));
  return composite(`rgba(${r}, ${g}, ${b}, ${share})`, over);
};

/** Whether white reads better than black on it, which is what a program means by a dark terminal. */
export function groundIsDark(background: string): boolean {
  return contrastRatio(composite(WHITE, background), background) > contrastRatio(composite(BLACK, background), background);
}

/** `ink` as it is where it can be read on every one of `grounds`, and moved until it can otherwise. */
export function readable(ink: string, grounds: readonly string[], least: number): string {
  const end = groundIsDark(grounds[0]!) ? WHITE : BLACK;
  for (let share = 0; share < 1; share += 0.05) {
    const moved = share === 0 ? ink : mixed(end, share, ink);
    if (grounds.every((ground) => contrastRatio(moved, ground) >= least)) return moved;
  }
  return composite(end, grounds[0]!);
}

/** The theme's inks a pane draws straight on its own ground, in words, marks and hairlines. */
const INKS = ["--success", "--destructive", "--primary", "--path", "--attention-text"] as const;

/** The CSS properties a pane is drawn with under a palette that brings a background, or null. */
export function paletteGround(p: TerminalPalette): Record<string, string> | null {
  if (!p.background) return null;
  const ground = composite(p.background, p.background);
  const root = getComputedStyle(document.documentElement);
  const end = composite(groundIsDark(ground) ? WHITE : BLACK, ground);
  // A step toward the text, as Tervin's own card is. None on a middle grey, which has no room for it.
  const step = mixed(end, 0.04, ground);
  const card = contrastRatio(end, step) >= WCAG.aa ? step : ground;
  const on = [ground, card];
  const ink = readable(p.foreground, on, WCAG.aa);
  const out: Record<string, string> = {
    "--terminal": ground,
    "--terminal-foreground": ink,
    "--terminal-muted": readable(mixed(ground, 0.3, ink), on, WCAG.aa),
    "--terminal-border": mixed(ink, 0.16, ground),
    "--terminal-card": card,
    // A block is a shape and not a letter, so 3:1 finds it.
    "--terminal-cursor": contrastRatio(p.cursor, ground) >= WCAG.aaLarge ? p.cursor : ink,
  };
  for (const name of INKS) {
    const value = root.getPropertyValue(name).trim();
    // Empty where no stylesheet is loaded, and then there is nothing to move.
    if (value) out[name] = readable(composite(value, ground), on, WCAG.aa);
  }
  if (out["--primary"]) out["--primary-foreground"] = readable(ground, [out["--primary"]], WCAG.aa);
  if (out["--success"]) out["--add"] = mixed(out["--success"], 0.12, ground);
  if (out["--destructive"]) out["--del"] = mixed(out["--destructive"], 0.12, ground);
  return out;
}

/** What a palette is measured and previewed on: its own background, or the terminal's. */
export function surfaceFor(p: Pick<TerminalPalette, "background">, terminal: TerminalSurface): TerminalSurface {
  return p.background ? { name: groundIsDark(p.background) ? t("ground.dark") : t("ground.light"), background: p.background } : terminal;
}

/**
 * One terminal colour as it is on the pane `at` is in, for code that hands it to a canvas. The
 * inline read first, on the pane and on the root, because it costs nothing.
 */
export function terminalToken(name: string, at?: Element | null): string {
  const root = document.documentElement;
  return (
    at?.closest<HTMLElement>(".terminal-surface")?.style.getPropertyValue(name).trim() ||
    root.style.getPropertyValue(name).trim() ||
    getComputedStyle(root).getPropertyValue(name).trim()
  );
}
