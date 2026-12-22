/**
 * A pane's cards written back as terminal output, for the session a relaunch restores.
 *
 * Since spec 049 a finished command is no longer in the grid's buffer, so `SerializeAddon`
 * alone would save only the last prompt. The cards go first, as the text and colours they
 * were read with, and the restored pane releases all of it as one card at its first prompt
 * (spec Q2's default). Hex colours become truecolour SGR; the well's own ink on
 * its own ground the other way round is inverse, and is written as that.
 */

import type { HistoryCard } from "./history";
import type { CardRow, CellRun } from "./wellc";

const HEX = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i;

function colour(css: string | null, base: 38 | 48): string | null {
  const m = css ? HEX.exec(css) : null;
  if (!m) return null;
  return `${base};2;${parseInt(m[1]!, 16)};${parseInt(m[2]!, 16)};${parseInt(m[3]!, 16)}`;
}

function run(r: CellRun): string {
  const sgr = [
    colour(r.fg, 38),
    colour(r.bg, 48),
    r.bold && "1",
    r.dim && "2",
    r.italic && "3",
    r.underline && "4",
    r.strike && "9",
    r.fg === "var(--terminal-card)" && r.bg === "var(--terminal-foreground)" && "7",
  ].filter(Boolean);
  return sgr.length === 0 ? r.text : `\x1b[${sgr.join(";")}m${r.text}\x1b[0m`;
}

const row = (r: CardRow) => r.map(run).join("");

/** The newest `limit` lines of the cards, oldest first, each ending in CRLF. */
export function cardsAsAnsi(cards: readonly HistoryCard[], limit: number): string {
  const out: string[] = [];
  for (const card of cards) {
    if (card.block) out.push(`\x1b[2m$\x1b[0m ${card.block.command}`);
    for (const r of card.block ? card.lines : [...card.prompt, ...card.lines]) out.push(row(r));
  }
  const kept = out.slice(Math.max(0, out.length - limit));
  return kept.length === 0 ? "" : kept.join("\r\n") + "\r\n";
}
