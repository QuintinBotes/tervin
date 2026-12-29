/**
 * Finding and filtering inside one finished command's output (#970).
 *
 * A view and nothing else: it reads the stored output, or the screen's rows where the card draws
 * those, and writes to neither. The live grid is not filtered, since a terminal's rows are
 * contiguous and hiding one is not something xterm.js can do.
 */

import { blockOutput, type BlockSummary } from "../lib/api";
import { t } from "../lib/strings";
import { historyCards, linesAbove, paneHistory, settles } from "./history";
import type { CardRow } from "./wellc";

/**
 * The most lines read for one command, its last ones: 25 of the host's pages, each read through
 * the store from the first byte. What was left out is said.
 */
export const FILTER_LINES = 50_000;

/** The most lines drawn at once: they are drawn again at each key, and a page of the store is 2,000. */
export const DRAWN_LINES = 1_000;

/** How long a person's pattern may run before it is ended. Starting the thread is inside it. */
export const PATTERN_MS = 2_000;

export interface LoadedOutput {
  rows: CardRow[];
  /** Lines of the output before `rows` that were not read. */
  above: number;
}

const plain = (text: string): CardRow =>
  text === "" ? [] : [{ text, fg: null, bg: null, bold: false, dim: false, italic: false, underline: false, strike: false }];

export const textOf = (row: CardRow): string => row.map((run) => run.text).join("");

/** One command's lines as its card draws them, read back to the first or to the bound. */
export async function loadOutput(paneId: string, block: BlockSummary): Promise<LoadedOutput> {
  const first = historyCards(paneId).find((c) => c.block?.id === block.id);
  const history = paneHistory(paneId);
  if (!first || !history) {
    // An agent's command has no rows of the pane's: its card holds one line of an excerpt.
    const text = await blockOutput(block.id);
    return { rows: text === "" ? [] : text.replace(/\n$/, "").split("\n").map(plain), above: 0 };
  }
  const pages = [first.lines];
  let above = linesAbove(first);
  let start = first.stored?.kind === "pages" ? first.stored.start : 0;
  if (first.stored === null && settles(first)) {
    // The card has not read its last page: read here and not into the card, which this is a view
    // of. A page that will not read is the caller's to say, since the screen's rows are not all.
    const last = await history.readRows(block.id, null);
    if (!last.paneOnly) {
      pages[0] = last.rows;
      ({ start, above } = last);
    }
  }
  let count = pages[0]!.length;
  while (start > 0 && count < FILTER_LINES) {
    const page = await history.readRows(block.id, start).catch(() => null);
    // A page that will not read leaves the lines above it unread, which `above` still counts.
    if (!page) break;
    pages.unshift(page.rows);
    count += page.rows.length;
    ({ start, above } = page);
  }
  // A page is whole, so the last one read can pass the bound.
  const over = Math.max(0, count - FILTER_LINES);
  return { rows: pages.flat().slice(over), above: above + over };
}

/** The lines a pattern matches, by index. */
export const matching = (lines: readonly string[], pattern: RegExp): number[] =>
  lines.flatMap((line, i) => (pattern.test(line) ? [i] : []));

/** Every index in `[0, total)` that is not in `matches`, which is in order. */
export function inverted(matches: readonly number[], total: number): number[] {
  const out: number[] = [];
  let m = 0;
  for (let i = 0; i < total; i++) {
    if (matches[m] === i) m++;
    else out.push(i);
  }
  return out;
}

/** The matches and `context` lines either side of each, in order and once each. */
export function withContext(matches: readonly number[], context: number, total: number): number[] {
  const out: number[] = [];
  let next = 0;
  for (const m of matches) {
    for (let i = Math.max(next, m - context); i <= Math.min(total - 1, m + context); i++) out.push(i);
    next = Math.max(next, m + context + 1);
  }
  return out;
}

/** The run of at most {@link DRAWN_LINES} lines that holds `at`, with room on both sides. */
export function windowAround(at: number, total: number): { from: number; to: number } {
  const from = Math.max(0, Math.min(at - DRAWN_LINES / 2, total - DRAWN_LINES));
  return { from, to: Math.min(total, from + DRAWN_LINES) };
}

/** `stopped`: the pattern ran past {@link PATTERN_MS}. `superseded`: another was asked for. */
export type PatternAnswer = number[] | "stopped" | "superseded";

/** One command's lines in a thread of their own, for patterns a person wrote. */
export function patternRunner(lines: readonly string[]) {
  let worker: Worker | null = null;
  /** The question the thread is on, or null. Its own answer and no other's settles it. */
  let asked: { settle: (answer: PatternAnswer) => void } | null = null;
  const stop = (answer: PatternAnswer) => {
    if (!asked) return;
    // The thread goes with its question: one inside a match reads no message.
    worker?.terminate();
    worker = null;
    asked.settle(answer);
  };
  return {
    run(pattern: RegExp): Promise<PatternAnswer> {
      stop("superseded");
      if (!worker) {
        worker = new Worker(new URL("./filterworker.ts", import.meta.url), { type: "module" });
        worker.postMessage({ lines });
      }
      const thread = worker;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => stop("stopped"), PATTERN_MS);
        const mine = {
          settle: (answer: PatternAnswer) => {
            clearTimeout(timer);
            asked = null;
            resolve(answer);
          },
        };
        asked = mine;
        // An answer can already be on its way when its question is replaced.
        thread.onmessage = ({ data }: MessageEvent<number[]>) => {
          if (asked === mine) mine.settle(data);
        };
        thread.onerror = (e) => {
          if (asked !== mine) return;
          clearTimeout(timer);
          asked = null;
          thread.terminate();
          worker = null;
          reject(new Error(e.message || t("terminal.filterDidNotStart")));
        };
        thread.postMessage({ source: pattern.source, flags: pattern.flags });
      });
    },
    dispose() {
      stop("superseded");
      worker?.terminate();
      worker = null;
    },
  };
}
