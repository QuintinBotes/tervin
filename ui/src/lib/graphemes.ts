/**
 * Grapheme clustering in the terminal grid (#338).
 *
 * Unicode 11 widths measure a flag, a skin-toned hand or a ZWJ family as two to eight cells,
 * so the cursor drifts and the rest of the line is misaligned. xterm.js's own
 * `@xterm/addon-unicode-graphemes` measures a cluster as one character, as Ghostty does, and
 * keeps the whole cluster in one cell, so a selection copies it whole. Its README calls it
 * experimental, so it is behind a switch that defaults off.
 *
 * Only output written after the switch is measured the new way: rows already drawn keep the
 * cells they were given.
 */

import type { Terminal } from "@xterm/xterm";
import { UnicodeGraphemesAddon } from "@xterm/addon-unicode-graphemes";

/** The version the addon registers that clusters; it also registers plain "15". */
const GRAPHEMES = "15-graphemes";

/** Measure `term`'s new output by grapheme cluster, or by Unicode 11 widths again. */
export function setGraphemes(term: Terminal, on: boolean): void {
  if (on && !term.unicode.versions.includes(GRAPHEMES)) term.loadAddon(new UnicodeGraphemesAddon());
  term.unicode.activeVersion = on ? GRAPHEMES : "11";
}
