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
import { cardMatches, type CardMatch, forgetTexts, lineText, loadTexts, patternOf, searchedInPart } from "../terminal/historyfind";
import { useWorkspace } from "../lib/store";
import { cardsAreCovered, paneTerminal, searchablePanes, standAt } from "./TerminalPane";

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
  /** Panes there are to search. */
  open: number;
  /** Panes read so far. */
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

/**
 * How often a pane is read again because a command ended while it was being read. Once is
 * enough unless commands that fill the pane follow each other without a pause.
 */
const READS = 3;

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
  let answer: TerminalAnswer = { hits: [], open: open.length, panes: 0, secret: 0, inPart: 0 };
  if (!pattern) return answer;
  onAnswer(answer);

  let since = performance.now();
  const pause = async () => {
    if (performance.now() - since < SLICE_MS) return;
    await breath();
    since = performance.now();
  };

  for (const paneId of open) {
    if (stopped()) break;
    // A pane can come to a password during any pause, so this is asked after each of them.
    const over = () => stopped() || secret(paneId);
    const newest = () => historyCards(paneId).at(-1)?.key;
    let found: TerminalHit[] = [];
    let ended = true;
    // A command that ends in a pause moves its lines into a card, which would give each twice.
    for (let read = 0; ended && read < READS && !over(); read++) {
      const before = newest();
      const inGrid = await gridHits(paneId, pattern, perPane, pause, over);
      const cards = () => cardHits(paneId, query, options.caseSensitive, perPane - inGrid.length, pause, over);
      let inCards = await cards();
      // The first lines of a long command are read from the store only where a match in them
      // would be among the newest.
      if (inCards.passedOver && !over()) {
        if (await loadOnce(paneId)) inCards = await cards();
        since = performance.now();
      }
      found = [...inGrid, ...inCards.hits];
      ended = newest() !== before;
    }
    if (secret(paneId)) {
      answer = { ...answer, secret: answer.secret + 1 };
    } else {
      answer = {
        ...answer,
        hits: [...answer.hits, ...found],
        // A pane that Stop ended part way is not one that was searched.
        panes: answer.panes + (stopped() ? 0 : 1),
        inPart: answer.inPart + historyCards(paneId).filter(searchedInPart).length,
      };
    }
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
  over: () => boolean,
): Promise<TerminalHit[]> {
  const hits: TerminalHit[] = [];
  let term = paneTerminal(paneId);
  let row = (term?.buffer.active.length ?? 0) - 1;
  let looked = 0;
  while (term && row >= 0 && hits.length < limit) {
    const line = lineAt(term, row);
    if (line.text && pattern.test(line.text)) hits.push({ paneId, text: line.text, at: { kind: "grid", line: line.row } });
    row = line.row - 1;
    // The alternate screen is one screen of rows, read in one go: xterm marks no line of it.
    if (++looked % ROWS_PER_LOOK !== 0 || row < 0 || term.buffer.active.type !== "normal") continue;
    // Output can arrive in the pause and move every row, so the place is held by a marker,
    // which xterm moves with its line. One that has gone was trimmed, and all above it too.
    const buffer = term.buffer.active;
    const mark = term.registerMarker(row - (buffer.baseY + buffer.cursorY));
    await pause();
    term = paneTerminal(paneId);
    // Nor is a row of this buffer one of a full-screen program that has started since.
    row = over() || !mark || mark.isDisposed || term?.buffer.active.type !== "normal" ? -1 : mark.line;
    mark?.dispose();
  }
  return hits;
}

/**
 * The matching lines of one pane's finished commands, the newest command and line first, and
 * whether a command with lines not at hand was passed over on the way to them.
 */
async function cardHits(
  paneId: string,
  query: string,
  caseSensitive: boolean,
  limit: number,
  pause: () => Promise<void>,
  over: () => boolean,
): Promise<{ hits: TerminalHit[]; passedOver: boolean }> {
  const hits: TerminalHit[] = [];
  let passedOver = false;
  // The array is replaced and never changed, so a command that ends in a pause is not seen.
  for (const card of [...historyCards(paneId)].reverse()) {
    if (hits.length >= limit || over()) break;
    for (const { key, line } of cardMatches([card], query, { caseSensitive }).reverse()) {
      if (hits.length >= limit) break;
      hits.push({ paneId, text: lineText(card, line).trimEnd(), at: { kind: "card", key, line } });
    }
    passedOver ||= hits.length < limit && searchedInPart(card);
    await pause();
  }
  return { hits, passedOver };
}

/** The line that row is part of: its text, and the row it begins on. */
function lineAt(term: Terminal, row: number): { row: number; text: string } {
  const buffer = term.buffer.active;
  while (row > 0 && buffer.getLine(row)?.isWrapped) row--;
  // `false` rather than xterm's trim: a row that wrapped is full, so the spaces at its end
  // are text a program wrote. The join is trimmed once, at the end.
  let text = buffer.getLine(row)?.translateToString(false) ?? "";
  // Bounded by the length: a full buffer answers for the row past its end with its first one.
  for (let next = row + 1; next < buffer.length && buffer.getLine(next)?.isWrapped; next++) {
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

/** What opening a line came to. `covered` is a card behind a program that fills the pane. */
export type Revealed = "shown" | "covered" | "gone" | "closed";

/** Show a line that was found, by its text: output may have moved it since. */
export function revealTerminalHit({ paneId, text, at }: TerminalHit): Revealed {
  const term = paneTerminal(paneId);
  if (!term) return "closed";
  if (at.kind === "grid") {
    // Rows only move up, as output trims the ones above them.
    for (let row = Math.min(at.line, term.buffer.active.length - 1); row >= 0; row--) {
      const line = lineAt(term, row);
      if (line.text === text) {
        term.scrollToLine(line.row);
        return "shown";
      }
      row = line.row;
    }
  }
  const line = lineInCards(paneId, text, at);
  if (!line) return "gone";
  standAt(paneId, "", { kind: "card", ...line }, false);
  return cardsAreCovered(paneId) ? "covered" : "shown";
}

/**
 * Where a line is among a pane's finished commands: where it was, or the newest line that
 * says exactly the same. A command that ends moves its lines from the grid into a card, and
 * its record, when it arrives, takes the prompt's rows out of the count.
 */
function lineInCards(paneId: string, text: string, at: TerminalHit["at"]): CardMatch | null {
  const cards = historyCards(paneId);
  const own = at.kind === "card" ? cards.find((card) => card.key === at.key) : undefined;
  if (own && at.kind === "card") {
    const held = lineText(own, at.line).trimEnd();
    // Empty is a line read from the store and let go since. Its count is the record's, which
    // does not move, so the card is asked to read up to it.
    if (held === text || (held === "" && own.block)) return { key: at.key, line: at.line };
  }
  const same = (among: typeof cards) =>
    cardMatches(among, text, { caseSensitive: true })
      .filter((m) => lineText(among.find((c) => c.key === m.key)!, m.line).trimEnd() === text)
      .at(-1);
  return (own && same([own])) ?? same(cards) ?? null;
}
