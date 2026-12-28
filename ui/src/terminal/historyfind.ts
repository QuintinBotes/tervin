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

import { LINE_COUNT_BYTES, awaitsPage, bodyOf, linesAbove, paneHistory, historyCards, type HistoryCard } from "./history";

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

/** A line of a card a find reaches, with what it says. */
export interface FoundLine extends CardMatch {
  text: string;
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

/** The text above what long commands have loaded, from line `from`, by Block id, while a find bar is open. */
let texts = new Map<string, { from: number; lines: string[] }>();

/** The first line of a card's output a find reaches, counted from the output's own first. */
const reach = (card: HistoryCard): number =>
  Math.min(linesAbove(card), (card.block && texts.get(card.block.id)?.from) ?? Infinity);

/** Whether a card has output a find did not look at. */
export const searchedInPart = (card: HistoryCard): boolean => card.trimmed || reach(card) > 0;

/**
 * Read the text of the commands whose first lines are not loaded, for {@link cardMatches} to
 * search. True when there is something new to search. Read a page at a time and drawn as a card
 * draws it, because the text alone does not say what a carriage return wrote over.
 */
export async function loadTexts(paneId: string): Promise<boolean> {
  const into = texts;
  const history = paneHistory(paneId);
  let fresh = false;
  for (const { key } of historyCards(paneId)) {
    const now = () => historyCards(paneId).find((c) => c.key === key);
    if (now() && awaitsPage(now()!)) {
      await history?.readPage(key);
      fresh = true;
    }
    if (texts !== into) return false;
    const card = now();
    if (!history || !card?.block || card.stored?.kind !== "pages" || into.has(card.block.id)) continue;
    let { start, above: from } = card.stored;
    if (from === 0 || card.block.output_total > LINE_COUNT_BYTES) continue;
    const least = from + card.lines.length - FIND_LINES;
    let lines: string[] = [];
    while (from > 0 && from > least) {
      // A page that will not read leaves the command searched in part, which the bar says.
      const page = await history.readText(card.block.id, start).catch(() => null);
      if (texts !== into) return false;
      if (!page) break;
      lines = [...page.lines, ...lines];
      ({ start, above: from } = page);
    }
    into.set(card.block.id, { from, lines });
    fresh = true;
  }
  return fresh;
}

/** The find bar closed: its texts go. */
export function forgetTexts(): void {
  texts = new Map();
}

/** Read a card's pages up to `line`, so the match on it can be drawn. */
export async function reveal(paneId: string, { key, line }: CardMatch): Promise<void> {
  for (;;) {
    const card = historyCards(paneId).find((c) => c.key === key);
    // Found in the screen's rows, which the first page is about to take the place of.
    const waits = card !== undefined && awaitsPage(card);
    if (!card || (!waits && (card.stored?.kind !== "pages" || linesAbove(card) <= line))) return;
    await paneHistory(paneId)?.readPage(key);
  }
}

/**
 * Every line of every card that matches, oldest card first. On this thread, so not for a regular
 * expression somebody wrote: that one is `patternfind.ts`'s.
 */
export function cardMatches(cards: readonly HistoryCard[], query: string, options: Omit<FindOptions, "regex">): CardMatch[] {
  const pattern = query ? patternOf(query, options) : null;
  if (!pattern) return [];
  return cardLines(cards)
    .filter(({ text }) => pattern.test(text))
    .map(({ key, line }) => ({ key, line }));
}

/** Every line of every card a find reaches, oldest card first. */
export function cardLines(cards: readonly HistoryCard[]): FoundLine[] {
  const out: FoundLine[] = [];
  for (const card of cards) {
    const above = linesAbove(card);
    const text = card.block ? texts.get(card.block.id) : undefined;
    for (let line = reach(card); line < above; line++) {
      out.push({ key: card.key, line, text: text?.lines[line - text.from] ?? "" });
    }
    bodyOf(card).forEach((row, i) => {
      out.push({ key: card.key, line: above + i, text: textOf(row) });
    });
  }
  return out;
}

/** The text of a line {@link cardMatches} found. */
export function lineText(card: HistoryCard, line: number): string {
  const above = linesAbove(card);
  if (line >= above) return textOf(bodyOf(card)[line - above] ?? []);
  const text = card.block ? texts.get(card.block.id) : undefined;
  return text?.lines[line - text.from] ?? "";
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
