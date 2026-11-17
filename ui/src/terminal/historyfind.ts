/**
 * Find across a pane's finished commands and its grid, in one bar (spec 049, US3).
 *
 * Since the release, a finished command's rows are a card's and not the grid's, so the grid's
 * `SearchAddon` alone would find nothing a command already printed. The cards' text is in
 * memory; this matches it and steps through the matches oldest to newest, then the grid.
 *
 * shortcut: the grid is one stop. `SearchAddon` cycles inside it without saying when it
 * wrapped, so stepping forward from the grid goes back to the oldest card rather than through
 * each grid match. The grid holds the running command and the prompt; upgrade when it is
 * common to search a long-running command's live output alongside finished ones.
 */

import { bodyOf, type HistoryCard } from "./history";

export interface FindOptions {
  regex?: boolean;
  caseSensitive?: boolean;
  wholeWord?: boolean;
}

/** One line of one card that matched: `line` indexes the lines the card draws. */
export interface CardMatch {
  key: string;
  line: number;
}

export type FindStop = ({ kind: "card" } & CardMatch) | { kind: "grid" };

/** The query as a pattern, or null while a regular expression is half typed. */
export function patternOf(query: string, options: FindOptions): RegExp | null {
  const source = options.regex ? query : query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  try {
    // `\b` is close to, and not the same as, `SearchAddon`'s own list of word separators.
    return new RegExp(options.wholeWord ? `\\b(?:${source})\\b` : source, options.caseSensitive ? "" : "i");
  } catch {
    return null;
  }
}

const textOf = (row: { text: string }[]) => row.map((r) => r.text).join("");

/** Every line of every card that matches, oldest card first. */
export function cardMatches(cards: readonly HistoryCard[], query: string, options: FindOptions): CardMatch[] {
  const pattern = query ? patternOf(query, options) : null;
  if (!pattern) return [];
  const out: CardMatch[] = [];
  for (const card of cards) {
    bodyOf(card).forEach((row, line) => {
      if (pattern.test(textOf(row))) out.push({ key: card.key, line });
    });
  }
  return out;
}

/** How many commands matched: the number the bar says. */
export const commandsMatched = (matches: readonly CardMatch[]) => new Set(matches.map((m) => m.key)).size;

/**
 * Where a new query lands: the grid when it has a match, since that is what is on screen,
 * and otherwise the newest card that has one. Typing does not jump to the oldest command.
 */
export function firstStop(matches: readonly CardMatch[], gridHasMatch: boolean): FindStop | null {
  if (gridHasMatch) return { kind: "grid" };
  const newest = matches[matches.length - 1];
  return newest ? { kind: "card", ...newest } : null;
}

/** The stop after `from`: the cards oldest to newest, then the grid, then round again. */
export function nextStop(
  matches: readonly CardMatch[],
  from: FindStop | null,
  forward: boolean,
  gridHasMatch: boolean,
): FindStop | null {
  const order: FindStop[] = [...matches.map((m) => ({ kind: "card" as const, ...m })), ...(gridHasMatch ? [{ kind: "grid" as const }] : [])];
  if (order.length === 0) return null;
  const at = from
    ? order.findIndex((s) => (s.kind === "grid" ? from.kind === "grid" : from.kind === "card" && s.key === from.key && s.line === from.line))
    : -1;
  if (at < 0) return order[forward ? 0 : order.length - 1]!;
  return order[(at + (forward ? 1 : -1) + order.length) % order.length]!;
}
