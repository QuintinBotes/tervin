/**
 * Keyboard hint mode (#565): every link, path and hash on screen gets a label, and typing
 * the label copies it, or opens it with Shift. WezTerm's quick select and Kitty's hints.
 *
 * What counts as a target is `findLinks`'s answer, the same one the pointer's underline and
 * context menu use, so a span is a hint exactly when it is a link. Opening goes through
 * `activateLink`, so a hint opens a path the way a click does.
 */

import { findLinks, type LinkMatch } from "./links";

export interface HintTarget {
  label: string;
  /** Buffer row, counted from the top of the scrollback; not read where `drawn` is set. */
  row: number;
  /** The link as a finished command's card draws it, or absent for one in the grid. */
  drawn?: HTMLElement;
  match: LinkMatch;
}

const LETTERS = "asdfghjklqwertyuiopzxcvbnm";

/**
 * `count` labels, home row first: one letter each while they fit, two letters each once
 * they do not, so no label is the start of another.
 */
export function hintLabels(count: number): string[] {
  if (count <= LETTERS.length) return [...LETTERS.slice(0, count)];
  const labels: string[] = [];
  for (const first of LETTERS) {
    for (const second of LETTERS) {
      if (labels.length === count) return labels;
      labels.push(first + second);
    }
  }
  // shortcut: past 676 targets on one screen the rest go unlabelled; a screen that full is unlikely.
  return labels;
}

/**
 * The targets on the given rows, top to bottom and left to right, each with its label. A line of
 * a card gives the elements it drew its links as, in order, which are `findLinks`'s own.
 */
export function hintTargets(rows: { row: number; text: string; links?: HTMLElement[] }[]): HintTarget[] {
  const found = rows.flatMap(({ row, text, links }) =>
    findLinks(text).map((match, i) => ({ row, match, ...(links && { drawn: links[i] }) })));
  const labels = hintLabels(found.length);
  return found.slice(0, labels.length).map((target, i) => ({ ...target, label: labels[i]! }));
}

/** What the letters typed so far pick out: one target, a label still being typed, or none. */
export function resolveHint(
  targets: HintTarget[],
  typed: string,
): { kind: "target"; target: HintTarget } | { kind: "partial" } | { kind: "none" } {
  const exact = targets.find((t) => t.label === typed);
  if (exact) return { kind: "target", target: exact };
  return targets.some((t) => t.label.startsWith(typed)) ? { kind: "partial" } : { kind: "none" };
}
