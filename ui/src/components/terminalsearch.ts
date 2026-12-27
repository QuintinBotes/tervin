/**
 * Searching what every open terminal is holding (#983).
 *
 * The one source of Search everywhere that cannot come from the host: a pane's text lives in
 * its xterm instance and in the cards beside it, and neither enters React state nor crosses
 * IPC. So the scan runs here, over the panes themselves, and only the few lines it found
 * leave this module, to be drawn.
 *
 * A pane is two places since spec 049. The grid holds the running command and the prompt; a
 * finished command's rows are in a card. Both are read, newest first, because what somebody
 * looks for in a terminal is usually what they have just seen.
 *
 * **Not `SearchAddon`, on purpose.** It is a per-pane cursor: `findNext` scrolls the pane onto
 * the match and selects it. Run across every pane it would move panes nobody is looking at.
 * Nothing here writes to a terminal until a result is opened.
 *
 * **`buffer.active`**, so a pane running a full-screen program gives what that program is
 * drawing. That is on screen, where the rows underneath it are covered up.
 *
 * **A pane reading input it does not echo is left out**, and counted. A program that draws its
 * own mask can have part of a password on that screen, which is why the session file leaves
 * the same pane out.
 *
 * **Plain text only.** A regular expression goes to JavaScript's engine, on the thread that
 * draws the window, and some patterns take it seconds a line; run on every pane at each pause
 * in typing, that is a window that hangs. ⌘F has the pattern, one pane at a time.
 */

import type { Terminal } from "@xterm/xterm";
import { historyCards } from "../terminal/history";
import { cardMatches, forgetTexts, lineText, loadTexts, patternOf, searchedInPart } from "../terminal/historyfind";
import { useWorkspace } from "../lib/store";
import { paneTerminal, searchablePanes, standAt } from "./TerminalPane";

/** One line of one pane that matched, and where it was. */
export interface TerminalHit {
  paneId: string;
  /** The line as it reads on screen, joined back across any rows it wrapped onto. */
  text: string;
  /** A row of the grid, or a line of a finished command's card counted from its output's first. */
  at: { kind: "grid"; line: number } | { kind: "card"; key: string; line: number };
}

/** What a search across the panes read, and what it did not. */
export interface TerminalAnswer {
  hits: TerminalHit[];
  panes: number;
  /** Panes left out because they are reading input they do not echo. */
  secret: number;
  /** Finished commands with output this did not reach. */
  inPart: number;
}

/**
 * How long a scan holds the thread before it lets a keystroke in. Half a frame at 60 Hz, so
 * the frame it lands in is still drawn on time.
 */
const SLICE_MS = 8;

/** Rows between two looks at the clock. Each is a string xterm builds, in microseconds. */
const ROWS_PER_LOOK = 64;

const breath = () => new Promise<void>((resolve) => setTimeout(resolve));

/**
 * Search every pane, newest line first, at most `perPane` lines of each.
 *
 * `onAnswer` is called at the start, and with everything so far after each pane. `stopped` is asked
 * after every pause, and a search that was stopped returns what it has.
 */
export async function searchTerminals(
  query: string,
  options: { caseSensitive: boolean; perPane: number; stopped: () => boolean },
  onAnswer: (answer: TerminalAnswer) => void,
): Promise<TerminalAnswer> {
  const { perPane, stopped } = options;
  const pattern = patternOf(query, { caseSensitive: options.caseSensitive });
  const open = searchablePanes();
  const secret = (id: string) => Boolean(useWorkspace.getState().panes[id]?.secureInput);
  const readable = open.filter((id) => !secret(id));
  let answer: TerminalAnswer = { hits: [], panes: readable.length, secret: open.length - readable.length, inPart: 0 };
  if (!pattern) return answer;
  onAnswer(answer);

  let since = performance.now();
  const pause = async () => {
    if (performance.now() - since < SLICE_MS) return;
    await breath();
    since = performance.now();
  };

  for (const paneId of readable) {
    if (stopped()) break;
    // It may have come to a password since the search began.
    if (secret(paneId)) {
      answer = { ...answer, panes: answer.panes - 1, secret: answer.secret + 1 };
      continue;
    }
    const found = await gridHits(paneId, pattern, perPane, pause, stopped);
    const cards = () => cardHits(paneId, query, options, perPane - found.length, pause);
    let inCards = await cards();
    // The first lines of a long command are read from the store only where the lines at hand
    // did not already fill this pane's share.
    if (found.length + inCards.length < perPane && historyCards(paneId).some(searchedInPart) && !stopped()) {
      if (await loadOnce(paneId)) inCards = await cards();
      since = performance.now();
    }
    answer = {
      ...answer,
      hits: [...answer.hits, ...found, ...inCards],
      inPart: answer.inPart + historyCards(paneId).filter(searchedInPart).length,
    };
    if (!stopped()) onAnswer(answer);
  }
  return answer;
}

/** The matching lines of one pane's grid, from the bottom up. */
async function gridHits(
  paneId: string,
  pattern: RegExp,
  limit: number,
  pause: () => Promise<void>,
  stopped: () => boolean,
): Promise<TerminalHit[]> {
  const hits: TerminalHit[] = [];
  let term = paneTerminal(paneId);
  let row = (term?.buffer.active.length ?? 0) - 1;
  let looked = 0;
  while (term && row >= 0 && hits.length < limit) {
    const line = lineAt(term, row);
    if (line.text && pattern.test(line.text)) hits.push({ paneId, text: line.text, at: { kind: "grid", line: line.row } });
    row = line.row - 1;
    if (++looked % ROWS_PER_LOOK !== 0 || row < 0) continue;
    // Output can arrive in the pause and move every row, so the place is held by a marker,
    // which xterm moves with its line. One that has gone was trimmed, and all above it too.
    const buffer = term.buffer.active;
    const mark = term.registerMarker(row - (buffer.baseY + buffer.cursorY));
    await pause();
    if (stopped()) break;
    term = paneTerminal(paneId);
    row = !mark || mark.isDisposed ? -1 : mark.line;
    mark?.dispose();
  }
  return hits;
}

/** The matching lines of one pane's finished commands, the newest command and line first. */
async function cardHits(
  paneId: string,
  query: string,
  options: { caseSensitive: boolean; stopped: () => boolean },
  limit: number,
  pause: () => Promise<void>,
): Promise<TerminalHit[]> {
  const hits: TerminalHit[] = [];
  // The array is replaced and never changed, so a command that ends in a pause is not seen.
  for (const card of [...historyCards(paneId)].reverse()) {
    if (hits.length >= limit || options.stopped()) break;
    for (const { key, line } of cardMatches([card], query, options).reverse()) {
      if (hits.length >= limit) break;
      hits.push({ paneId, text: lineText(card, line).trimEnd(), at: { kind: "card", key, line } });
    }
    await pause();
  }
  return hits;
}

/** The line that row is part of: its text, and the row it begins on. */
function lineAt(term: Terminal, row: number): { row: number; text: string } {
  const buffer = term.buffer.active;
  while (row > 0 && buffer.getLine(row)?.isWrapped) row--;
  // `false` rather than xterm's trim: a row that wrapped is full, so the spaces at its end
  // are text a program wrote. The join is trimmed once, at the end.
  let text = buffer.getLine(row)?.translateToString(false) ?? "";
  for (let next = row + 1; buffer.getLine(next)?.isWrapped; next++) {
    text += buffer.getLine(next)!.translateToString(false);
  }
  return { row, text: text.trimEnd() };
}

/** Loads that are running, so that typing on does not read the same pages again. */
const loads = new Map<string, Promise<boolean>>();

function loadOnce(paneId: string): Promise<boolean> {
  const running = loads.get(paneId) ?? loadTexts(paneId).finally(() => loads.delete(paneId));
  loads.set(paneId, running);
  return running;
}

/** Let go of the text read for a search, unless the find bar is using it. Ends a read that is running. */
export function forgetTerminalTexts(): void {
  if (!useWorkspace.getState().searchOpen) forgetTexts();
}

/**
 * Show a line that was found: `false` when its pane has closed, `null` when the pane is there
 * and no longer holds the line.
 */
export function revealTerminalHit({ paneId, text, at }: TerminalHit): boolean | null {
  const term = paneTerminal(paneId);
  if (!term) return false;
  if (at.kind === "grid") {
    // Rows only move up, as output trims the ones above them.
    for (let row = Math.min(at.line, term.buffer.active.length - 1); row >= 0; row--) {
      const line = lineAt(term, row);
      if (line.text === text) {
        term.scrollToLine(line.row);
        return true;
      }
      row = line.row;
    }
  } else if (historyCards(paneId).some((card) => card.key === at.key)) {
    standAt(paneId, "", at, false);
    return true;
  }
  // Its command has ended since, which is what moves a line from the grid into a card.
  const moved = cardMatches(historyCards(paneId), text, { caseSensitive: true }).at(-1);
  if (!moved) return null;
  standAt(paneId, "", { kind: "card", ...moved }, false);
  return true;
}
