/**
 * Find across a pane's finished commands and its grid, in one bar (spec 049, US3).
 *
 * Since the release, a finished command's rows are a card's and not the grid's, so the grid's
 * `SearchAddon` alone would find nothing a command already printed. This matches the cards' lines,
 * and the stored text of the lines a long command has not loaded, and steps through the matches
 * oldest to newest, then the grid.
 *
 * shortcut: the grid is one stop. `SearchAddon` cycles inside it without saying when it
 * wrapped, so stepping forward from the grid goes back to the oldest card rather than through
 * each grid match. The grid holds the running command and the prompt; upgrade when it is
 * common to search a long-running command's live output alongside finished ones.
 */

import { blockOutput } from "../lib/api";
import { LINE_COUNT_BYTES, bodyOf, linesAbove, paneHistory, historyCards, type HistoryCard } from "./history";

export interface FindOptions {
  regex?: boolean;
  caseSensitive?: boolean;
  wholeWord?: boolean;
}

/** One line of one card that matched: `line` counts from the output's own first line. */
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

/**
 * How far above a command's last line a find reads, in lines: what the grid held by default when
 * it was all there was to search. Stepping to a match opens the card down from it, so this also
 * bounds what one press can draw.
 */
export const FIND_LINES = 10_000;

/** The stored text of long commands, by Block id, while a find bar is open. */
let texts = new Map<string, string[]>();

/** What a terminal shows of a line that returned its carriage: what was written last. */
const shown = (line: string) => line.replace(/\r+$/, "").replace(/^.*\r/, "");

/** The first line of a card's output a find reaches, counted from the output's own first. */
function reach(card: HistoryCard): number {
  const above = linesAbove(card);
  if (above === 0 || !card.block || !texts.has(card.block.id)) return above;
  return Math.max(0, Math.min(above, above + card.lines.length - FIND_LINES));
}

/** Whether a card has output a find did not look at. */
export const searchedInPart = (card: HistoryCard): boolean => card.trimmed || reach(card) > 0;

/**
 * Read the text of the commands whose first lines are not loaded, for {@link cardMatches} to
 * search. True when there is something new to search.
 */
export async function loadTexts(paneId: string): Promise<boolean> {
  const into = texts;
  const missing = historyCards(paneId).flatMap((card) =>
    card.block && card.stored?.kind === "pages" && linesAbove(card) > 0 && card.block.output_total <= LINE_COUNT_BYTES && !into.has(card.block.id)
      ? [card.block.id]
      : [],
  );
  for (const id of missing) {
    // A Block that will not read stays searched in part, which is what the bar says.
    const text = await blockOutput(id).catch(() => null);
    if (texts !== into) return false;
    if (text !== null) into.set(id, text.split("\n"));
  }
  return missing.length > 0;
}

/** The find bar closed: its texts go. */
export function forgetTexts(): void {
  texts = new Map();
}

/** Read a card's pages up to `line`, so the match on it can be drawn. */
export async function reveal(paneId: string, { key, line }: CardMatch): Promise<void> {
  for (;;) {
    const card = historyCards(paneId).find((c) => c.key === key);
    if (!card || card.stored?.kind !== "pages" || linesAbove(card) <= line) return;
    await paneHistory(paneId)?.readPage(key);
  }
}

/** Every line of every card that matches, oldest card first. */
export function cardMatches(cards: readonly HistoryCard[], query: string, options: FindOptions): CardMatch[] {
  const pattern = query ? patternOf(query, options) : null;
  if (!pattern) return [];
  const out: CardMatch[] = [];
  for (const card of cards) {
    const above = linesAbove(card);
    const text = card.block ? texts.get(card.block.id) : undefined;
    for (let line = reach(card); line < above; line++) {
      if (pattern.test(shown(text?.[line] ?? ""))) out.push({ key: card.key, line });
    }
    bodyOf(card).forEach((row, i) => {
      if (pattern.test(textOf(row))) out.push({ key: card.key, line: above + i });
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
