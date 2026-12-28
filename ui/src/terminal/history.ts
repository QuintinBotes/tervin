/**
 * Finished Blocks leave the grid and become cards (spec 049). At each `133;A` on the normal
 * buffer, every row above the cursor line is read into a card and only then is the grid
 * cleared, from inside the parser's own OSC 133 handler, so the bytes after the mark land on
 * the cleared grid exactly where the shell put them (`spike.md`, unknown 1).
 *
 * No React here. The pane's terminal calls the four marks in (`promptStart`, `commandStart`,
 * `bind`, `finish`) from the handler and the pairing it already has, and the column reads
 * the cards through `subscribeHistory`, which changes once per release or record and never
 * per frame.
 *
 * **The order is the whole design: a card holds the rows, then the grid drops them.** A
 * release reads `[0, cursor line)` into cards and clears in the same turn, or, for a buffer
 * too large to read in one, pauses the parser (an OSC handler may return a promise) and reads
 * it in slices before it clears. Nothing about it is cheaper by clearing first.
 *
 * A card's body is the rows read at the release, the snapshot, until the Block's record says it
 * finished. Then the last page of its stored bytes is parsed (`outputparse.ts`) and takes the
 * snapshot's place, and the pages above it are read as the reader scrolls to them. The snapshot
 * stays wherever the store would draw less than the screen did: see `settles`.
 */

import type { IMarker, Terminal } from "@xterm/xterm";
import { blockOutputPage, type BlockSummary } from "../lib/api";
import { byCluster } from "../lib/graphemes";
import { parseOutput } from "./outputparse";
import { fullRow, logicalLines, markFullRow, type CardRow } from "./wellc";

/** Where rows no Block owns came from, which is what their card says about them. */
export type UnattributedSource = "replay" | "restore" | "before" | "unpaired";

export interface HistoryCard {
  /** Stable across the record arriving: `o<ordinal>` for a command, `u<n>` otherwise. */
  key: string;
  /** Which command of this pane, as the pane's pairing counts them, or null. */
  ordinal: number | null;
  /** The Block record, once its `block://started` has met its mark; null until then. */
  block: BlockSummary | null;
  /** For rows no Block owns, where they came from. Null on a command's card. */
  source: UnattributedSource | null;
  /**
   * The prompt and the echoed command line, as the screen drew them. Held, so no row is
   * lost, and drawn only when no record arrived: the header takes the command from the
   * record, because zsh hard-breaks a long echo (`spike.md`, finding 4).
   */
  prompt: CardRow[];
  /** The output, as logical lines. */
  lines: CardRow[];
  /** The grid had trimmed this Block's first rows before the release. */
  trimmed: boolean;
  /** Where `lines` came from, once the store has been asked. Null: the screen, and it has not. */
  stored: StoredBody | null;
}

export type StoredBody =
  /** Drawn from the store: `lines` begins at byte `start`, with `above` lines over it. */
  | { kind: "pages"; start: number; above: number; last: { lines: CardRow[]; start: number; above: number } }
  /** The store has it, and only the pane it ran in could draw it, so the screen's rows stay. */
  | { kind: "screen" }
  /** A read failed, so the rows the card had stay, with `above` lines over them it cannot show. */
  | { kind: "failed"; detail: string; above: number };

/**
 * The most cards one pane holds before the oldest go to History.
 *
 * Spike 049 scrolled 2,000 folded cards at under 1 ms of main-thread rendering a frame in
 * headless Chromium (`spike.md`, unknown 3). Not yet re-taken in WKWebView (T034), so this is
 * the measured population and not a budget.
 */
export const MAX_PANE_CARDS = 2_000;

/**
 * Rows read per slice of a release too large to read in one turn.
 *
 * Spike 049 read 10,000 styled rows in 446 to 1,024 ms with the parser blocked throughout.
 * 500 rows is a twentieth of that, about 25 to 50 ms a slice on the same measurement, so a
 * reattach replay holds the parser for a few frames at a time rather than for a second.
 */
export const SLICE_ROWS = 500;

/**
 * The most output a card reads without being asked to, in bytes.
 *
 * Finding a page's first line and colour reads everything above it, and that happens here at
 * the end of every command. 8 MiB is an eighth of what a Block may spill; past it the fold
 * names the size and the read waits for a press.
 */
export const LINE_COUNT_BYTES = 8 * 1024 * 1024;

/** Whether this card's output is too large to read, and so to count, before it is opened. */
export const uncounted = (card: HistoryCard): boolean =>
  card.stored === null && settles(card) && card.block!.output_total > LINE_COUNT_BYTES;

/**
 * Whether the store can draw this card's output as well as the screen did.
 *
 * Not before the record says how the command ended, since the write comes first and then the
 * event. Not when it was cut at the capture ceiling: the screen has the last lines and the
 * store does not.
 */
export const settles = (card: HistoryCard): boolean =>
  card.block !== null && card.block.status !== "running" && card.block.output_total > 0 && !card.block.output_truncated;

/** Whether this card's last page is on its way, or about to be asked for. */
export const awaitsPage = (card: HistoryCard): boolean => card.stored === null && settles(card) && !uncounted(card);

/** Records that arrived before their command was released, keyed by ordinal. */
const MAX_PENDING_RECORDS = 500;

interface Open {
  ordinal: number;
  /** The row the prompt began on, or null when the `C` had no prompt before it. */
  from: IMarker | null;
  /** The row output began on: the cursor's at `133;C`. */
  out: IMarker | null;
  /** The row after its last: the cursor's at `133;D`, or where the next command began without one. */
  end: IMarker | null;
  /** Rows were already written below the cursor at `133;C`, so rows below it at `D` may not be its own. */
  below: boolean;
}

interface Segment {
  ordinal: number | null;
  from: number;
  out: number;
  to: number;
  trimmed: boolean;
}

/** A line of the normal buffer, `gone` where its row was trimmed away, or null where none was marked. */
type PackedLine = number | "gone" | null;

/** A pane's finished commands and what it needs to go on with the one running, as plain data (#980). */
export interface PackedHistory {
  cards: { card: HistoryCard; full: [number[], number[]] }[];
  records: [number, BlockSummary][];
  open: { ordinal: number; from: PackedLine; out: PackedLine; end: PackedLine; below: boolean }[];
  pendingPrompt: PackedLine;
  source: UnattributedSource | null;
  released: number;
  unattributed: number;
  clearedAfter: string | null;
  evicted: number;
}

export interface PaneHistory {
  /** Everything a pane's history holds, for the window the pane is moving to. */
  pack(): PackedHistory;
  /** Go on from another window's. `at` marks a line of the screen it was packed with. */
  unpack(packed: PackedHistory, at: (line: number) => IMarker | null): void;
  /** `133;A`. Returns the handler's answer: false, or a promise of it while a slice reads. */
  promptStart(): false | Promise<false>;
  /** `133;C`, with the ordinal the pane's pairing gives this command. */
  commandStart(ordinal: number): void;
  /** `133;D`. The Block ends here, so rows after it and before the prompt are not its own. */
  commandEnd(): void;
  /** A `block://started` met its mark. */
  bind(ordinal: number, block: BlockSummary): void;
  /** A `block://finished` arrived. */
  finish(block: BlockSummary): void;
  /** A supervisor is about to replay: its marks have no events coming, so none is recorded. */
  suspend(): void;
  /** The replay has been parsed. The rows it left become one card, named `source`, at the next release. */
  resume(source: UnattributedSource | null): void;
  /** The next release's rows no Block owns came from `source` (a restored session). */
  markSource(source: UnattributedSource): void;
  /** A command's start mark has been read and its end has not. */
  running(): boolean;
  /** ⌘K, after the grid is cleared: the cards leave the pane, with any release still reading. The Blocks stay in History. */
  removeCards(): void;
  /** Read the page above the ones a card has, or its last page if it has none. */
  readPage(key: string): Promise<void>;
  /** The page that ends at byte `before`, or the last, as a card would draw it, and kept nowhere. */
  readRows(id: string, before: number | null): Promise<{ start: number; above: number; rows: CardRow[]; paneOnly: boolean }>;
  /** The text of the page that ends at byte `before`, as a card would draw it, and kept nowhere. */
  readText(id: string, before: number): Promise<{ start: number; above: number; lines: string[] }>;
  /** Let go of every page of a card but its last. */
  releasePages(key: string): void;
  cards(): readonly HistoryCard[];
  dispose(): void;
}

const EMPTY: readonly HistoryCard[] = [];
type Entry = PaneHistory & {
  snapshot: readonly HistoryCard[];
  /**
   * The newest card when the shell last cleared the screen (`clear`, `ESC[2J`), or null. The
   * column scrolls everything up to it out of view and keeps it (spec Q4's default); ⌘K is
   * what removes cards.
   */
  clearedAfter: string | null;
  evicted: number;
  /** Records bound to a command that has not been released: the one running, usually. */
  pending: readonly BlockSummary[];
};
const byPane = new Map<string, Entry>();
const listeners = new Set<() => void>();
const notify = () => {
  for (const l of listeners) l();
};

export function subscribeHistory(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The cards a pane is holding, oldest first; the same array until one changes. */
export function historyCards(paneId: string): readonly HistoryCard[] {
  return byPane.get(paneId)?.snapshot ?? EMPTY;
}

/** The history behind a pane, for the column's own controls. */
export function paneHistory(paneId: string): PaneHistory | undefined {
  return byPane.get(paneId);
}

/** Lines of a card's output above the ones it holds. */
export const linesAbove = (card: HistoryCard): number => (card.stored && card.stored.kind !== "screen" ? card.stored.above : 0);

/**
 * The lines a card draws: its output, or, for a command no record reached, the screen's own
 * prompt rows as well, since they are all that says what ran.
 */
export const bodyOf = (card: HistoryCard): CardRow[] =>
  card.block || card.source ? card.lines : [...card.prompt, ...card.lines];

/**
 * The find bar's current match in a card, per pane: the card opens its fold to show it. `line`
 * counts from the output's own first line, so it holds while pages are read above it.
 */
const finds = new Map<string, { key: string; line: number }>();

export function currentFind(paneId: string): { key: string; line: number } | null {
  return finds.get(paneId) ?? null;
}

export function setCurrentFind(paneId: string, match: { key: string; line: number } | null): void {
  const was = finds.get(paneId);
  if (!match && !was) return;
  if (match && was && was.key === match.key && was.line === match.line) return;
  if (match) finds.set(paneId, match);
  else finds.delete(paneId);
  notify();
}

/** Records of this pane's commands that are not cards yet, which is the running one. */
export function pendingBlocks(paneId: string): readonly BlockSummary[] {
  return byPane.get(paneId)?.pending ?? NO_BLOCKS;
}

/**
 * Whether a command is running in the pane: its `133;C` has been read and no end, or its record
 * says so. The mark comes first, since the record is an event of its own that arrives after it.
 */
export function commandRunning(paneId: string): boolean {
  return (byPane.get(paneId)?.running() ?? false) || pendingBlocks(paneId).some((b) => b.status === "running");
}

const NO_BLOCKS: readonly BlockSummary[] = [];

/**
 * Every agent Block this window has heard of, by id: the ones `block://` events carried with a
 * `thread:` pane id, and the ones `blocksQuery({ thread_id })` returned for a bound Thread.
 */
const agents = new Map<string, BlockSummary>();
let agentSnapshot: readonly BlockSummary[] = NO_BLOCKS;

/**
 * The most agent Blocks held. `AgentBlocks` keeps each to 64 KiB of output in the store and
 * this keeps only the summary, so the bound is on count: 2,000 is the card ceiling's.
 */
const MAX_AGENT_BLOCKS = 2_000;

export function noteAgentBlocks(blocks: readonly BlockSummary[]): void {
  let changed = false;
  for (const b of blocks) {
    if (!b.pane_id.startsWith("thread:")) continue;
    agents.delete(b.id);
    agents.set(b.id, b);
    changed = true;
  }
  if (!changed) return;
  for (const oldest of agents.keys()) {
    if (agents.size <= MAX_AGENT_BLOCKS) break;
    agents.delete(oldest);
  }
  agentSnapshot = [...agents.values()];
  notify();
}

/** A bookmark was set or removed: every card holding that Block says so. */
export function noteBookmark(blockId: string, bookmarked: boolean): void {
  const put = (b: BlockSummary) => (b.id === blockId ? { ...b, bookmarked } : b);
  for (const entry of byPane.values()) {
    if (entry.snapshot.some((c) => c.block?.id === blockId)) {
      entry.snapshot = entry.snapshot.map((c) => (c.block?.id === blockId ? { ...c, block: put(c.block) } : c));
    }
  }
  const agent = agents.get(blockId);
  if (agent) {
    agents.set(blockId, put(agent));
    agentSnapshot = [...agents.values()];
  }
  notify();
}

export function agentBlocks(): readonly BlockSummary[] {
  return agentSnapshot;
}

/** The card a shell's `clear` left above the fold of the column, or null. */
export function clearedAfter(paneId: string): string | null {
  return byPane.get(paneId)?.clearedAfter ?? null;
}

/** How many of this pane's oldest cards went to History at the ceiling. */
export function evictedCards(paneId: string): number {
  return byPane.get(paneId)?.evicted ?? 0;
}

let held = false;

/**
 * Hold every pane's release, so a finished command stays as form A's decorations over the
 * grid. Nothing in the product sets it. `components/terminal-blockcards.dom.test.tsx` does: its
 * claims are about the start and end pairing (which command each mark belongs to), read off
 * the rows a finished card kept in the grid before spec 049, and the pairing is unchanged and
 * is what `bind` matches a card to its record by. The release itself is held by
 * `history.dom.test.ts` and by that file's own `pairs_each_released_card_with_its_own_record`.
 */
export function holdReleases(hold: boolean): void {
  held = hold;
}

/**
 * `term.clear()`, and the rows it cleared let go of as well.
 *
 * `clear` shortens xterm's ring of lines and leaves the old ones in the array behind it, which
 * after 10,000 lines of output is about 25 MiB nobody can reach (#927). Giving the ring another
 * capacity is what makes xterm build that array again from the lines it still has. On the ring
 * and not through the `scrollback` option, which goes through a resize: that drops the scroll
 * region a program set and has every listener draw, twice for each command.
 */
export function clearGrid(term: Terminal): void {
  term.clear();
  const core = (term as unknown as { _core?: { buffer?: { lines?: { length: number; maxLength: number } } } })._core;
  const lines = core?.buffer?.lines;
  if (!lines) return;
  const capacity = lines.maxLength;
  lines.maxLength = lines.length;
  lines.maxLength = capacity;
}

const lineOf = (m: IMarker | null) => (m && !m.isDisposed && m.line >= 0 ? m.line : null);

/**
 * Start releasing this pane's finished commands into cards.
 *
 * `clear` is what drops the rows once the cards hold them. The pane passes its own, which
 * disposes form A's decorations first, as `clearPane` orders it.
 */
export function attachHistory(paneId: string, term: Terminal, clear: () => void = () => clearGrid(term)): PaneHistory {
  let open: Open[] = [];
  let pendingPrompt: IMarker | null = null;
  let suspended = false;
  let source: UnattributedSource | null = null;
  let released = 0;
  let unattributed = 0;
  let reading: Promise<false> | null = null;
  /** Moved by ⌘K and by disposal. A sliced read that sees it move has been overtaken. */
  let generation = 0;
  const records = new Map<number, BlockSummary>();

  const syncPending = () => {
    const entry = byPane.get(paneId);
    if (!entry) return;
    entry.pending = records.size === 0 ? NO_BLOCKS : [...records.values()];
    notify();
  };

  const cursorLine = () => term.buffer.active.baseY + term.buffer.active.cursorY;

  /**
   * Past the last row the clear would drop. That is the cursor's row, unless a program that
   * redraws in place left the cursor above rows it wrote (`docker compose` does): xterm's
   * `clear` keeps only the cursor's row, so those rows need a card too. With the cursor on the
   * buffer's first row `clear` drops nothing.
   */
  const contentEnd = () => {
    const buffer = term.buffer.active;
    const line = cursorLine();
    if (line === 0) return 0;
    for (let y = buffer.baseY + term.rows - 1; y > line; y--) {
      if (buffer.getLine(y)?.translateToString(true)) return y + 1;
    }
    return line;
  };

  const publish = (next: readonly HistoryCard[]) => {
    const entry = byPane.get(paneId);
    if (!entry) return;
    let cards = next;
    if (cards.length > MAX_PANE_CARDS) {
      entry.evicted += cards.length - MAX_PANE_CARDS;
      cards = cards.slice(cards.length - MAX_PANE_CARDS);
    }
    entry.snapshot = cards;
    notify();
    for (const card of cards) {
      if (awaitsPage(card)) void readPage(card.key);
    }
  };

  /** Page reads under way, by card, Block and the byte asked from: one of each at a time. */
  const reads = new Map<string, Promise<void>>();

  const change = (key: string, next: (card: HistoryCard) => HistoryCard) => {
    const entry = byPane.get(paneId);
    const at = entry?.snapshot.findIndex((c) => c.key === key) ?? -1;
    // ⌘K, the card ceiling or a closed pane took the card while its page was read; and a pane
    // that took a closed one's id numbers its cards the same way.
    if (entry !== history || at < 0) return;
    const changed = entry.snapshot.slice();
    changed[at] = next(changed[at]!);
    if (changed[at] !== entry.snapshot[at]) publish(changed);
  };

  const readPage = (key: string): Promise<void> => {
    const card = byPane.get(paneId)?.snapshot.find((c) => c.key === key);
    const from = card?.stored;
    if (!card || !settles(card) || (from && from.kind !== "pages") || from?.start === 0) return Promise.resolve();
    const id = card.block!.id;
    const ask = `${key} ${id} ${from?.start ?? "end"}`;
    const running = reads.get(ask);
    if (running) return running;
    // The answer is for the card as it was asked about: folded since, or given another record,
    // it has other lines under this page or none.
    const put = (next: (card: HistoryCard) => HistoryCard) => () =>
      change(key, (c) => (c.block?.id === id && c.stored === from ? next(c) : c));
    const read = (async () => {
      try {
        const page = await blockOutputPage(id, from?.start ?? null);
        if (page.paneOnly) return put((c) => ({ ...c, stored: { kind: "screen" } }));
        const rows = await parseOutput(page.bytes, term.cols, term.options.theme, byCluster(term));
        const { start, linesAbove: above } = page;
        if (!from) {
          const last = { lines: rows, start, above };
          return put((c) => ({ ...c, lines: rows, trimmed: false, stored: { kind: "pages", start, above, last } }));
        }
        return put((c) => ({ ...c, lines: [...rows, ...c.lines], stored: { ...from, start, above } }));
      } catch (e) {
        const detail = e instanceof Error ? e.message : String((e as { message?: string })?.message ?? e);
        return put((c) => ({ ...c, stored: { kind: "failed", detail, above: linesAbove(c) } }));
      }
    })().then((apply) => {
      reads.delete(ask);
      apply();
    });
    reads.set(ask, read);
    return read;
  };

  const forget = () => {
    for (const b of open) {
      b.from?.dispose();
      b.out?.dispose();
      b.end?.dispose();
    }
    open = [];
    pendingPrompt?.dispose();
    pendingPrompt = null;
  };

  /** Split `[0, to)` among the open commands; rows none owns are their own segment. */
  const segments = (to: number): Segment[] => {
    const out: Segment[] = [];
    let y = 0;
    const take = (ordinal: number | null, from: number, start: number, end: number, trimmed: boolean) => {
      if (end > from || ordinal !== null) out.push({ ordinal, from, out: start, to: end, trimmed });
      y = Math.max(y, end);
    };
    for (const b of open) {
      // A prompt row the scrollback trimmed starts the command at the first row still held.
      const trimmed = b.from !== null && lineOf(b.from) === null;
      const from = Math.min(Math.max(trimmed ? y : (lineOf(b.from) ?? lineOf(b.out) ?? y), y), to);
      if (from > y) take(null, y, y, from, false);
      const end = Math.min(Math.max(lineOf(b.end) ?? to, from), to);
      const start = Math.min(Math.max(lineOf(b.out) ?? from, from), end);
      take(b.ordinal, from, start, end, trimmed);
    }
    if (to > y) take(null, y, y, to, false);
    return out;
  };

  const toCards = (segs: Segment[], read: (from: number, to: number) => CardRow[]): HistoryCard[] =>
    segs.flatMap((s) => {
      if (s.ordinal === null) {
        const lines = read(s.from, s.to);
        // The blank rows a prompt leaves above itself are nobody's output.
        if (s.from > 0 && lines.every((row) => row.every((r) => r.text.trim() === ""))) return [];
        // Rows after a command are its shell's, whatever was replayed or restored above it.
        const named = s.from > 0 ? "unpaired" : (source ?? (released === 0 ? "before" : "unpaired"));
        return {
          key: `u${unattributed++}`,
          ordinal: null,
          block: null,
          source: named,
          prompt: [],
          lines,
          trimmed: false,
          stored: null,
        };
      }
      const block = records.get(s.ordinal) ?? null;
      records.delete(s.ordinal);
      return {
        key: `o${s.ordinal}`,
        ordinal: s.ordinal,
        block,
        source: null,
        prompt: read(s.from, s.out),
        lines: read(s.out, s.to),
        trimmed: s.trimmed,
        stored: null,
      };
    });

  /** `overtaken`: ⌘K cleared the grid and the cards while the rows were read, so neither is touched again. */
  const finishRelease = (cards: HistoryCard[], overtaken = false) => {
    forget();
    source = null;
    released += 1;
    const entry = byPane.get(paneId);
    if (!overtaken && cards.length > 0 && entry) publish([...entry.snapshot, ...cards]);
    syncPending();
    if (!overtaken) clear();
    pendingPrompt = term.registerMarker(0) ?? null;
  };

  const release = (to: number): false | Promise<false> => {
    if (to <= SLICE_ROWS) {
      finishRelease(toCards(segments(to), (from, end) => logicalLines(term, from, end)));
      return false;
    }
    // Too many rows for one turn: the parser waits on this promise, so no output moves the
    // buffer while it is read. A resize can: a reflow, or a shorter grid trimming the top of a
    // full buffer, which changes no width. xterm moves a marker with its row, so one on the
    // cursor line says whether the rows read are still where they were read; if not, the read
    // restarts. ⌘K is not output either: it clears the grid at once, and `getLine` past the
    // new end still answers with the rows that were there, so the read stops and publishes
    // none of them.
    const started = generation;
    reading = (async () => {
      for (;;) {
        const at = cursorLine();
        const to = contentEnd();
        const anchor = term.registerMarker(0);
        const moved = () => anchor !== undefined && (anchor.isDisposed || anchor.line !== at);
        const segs = segments(to);
        const read = new Map<string, CardRow[]>();
        for (const s of segs) {
          for (const [a, b] of [[s.from, s.out], [s.out, s.to]] as const) {
            const lines: CardRow[] = [];
            for (let y = a; y < b && !moved() && generation === started; ) {
              let next = Math.min(b, y + SLICE_ROWS);
              // A chunk ends where a logical line begins, so the chunks concatenate exactly.
              while (next < b && term.buffer.active.getLine(next)?.isWrapped) next += 1;
              lines.push(...logicalLines(term, y, next));
              y = next;
              await new Promise((r) => setTimeout(r, 0));
            }
            read.set(`${a}:${b}`, lines);
          }
        }
        const stale = moved();
        anchor?.dispose();
        if (generation !== started) {
          reading = null;
          // The records of the commands ⌘K removed go with them; a closed pane has nothing to end.
          if (byPane.get(paneId) === history) finishRelease(toCards(segs, () => []), true);
          return false as const;
        }
        if (stale) continue;
        finishRelease(toCards(segs, (from, end) => read.get(`${from}:${end}`) ?? []));
        reading = null;
        return false as const;
      }
    })();
    return reading;
  };

  // The shell clearing the screen. Erase-in-display 2 and 3 on the normal buffer is what
  // `clear` and Ctrl-L write; the cards it leaves above are scrolled away, not deleted.
  const clearSub = term.parser.registerCsiHandler({ final: "J" }, (params) => {
    const mode = params[0];
    if (term.buffer.active.type !== "normal" || (mode !== 2 && mode !== 3)) return false;
    const entry = byPane.get(paneId);
    const newest = entry?.snapshot[entry.snapshot.length - 1]?.key ?? null;
    if (entry && newest && entry.clearedAfter !== newest) {
      entry.clearedAfter = newest;
      notify();
    }
    return false;
  });

  const history: Entry = {
    snapshot: EMPTY,
    clearedAfter: null,
    evicted: 0,
    pending: NO_BLOCKS,
    promptStart() {
      if (held || suspended || reading || term.buffer.active.type !== "normal") return false;
      const line = cursorLine();
      // Rows above the first prompt of this run belong to no command: a banner, a restored
      // session, a replay. Prompt rows with no command after them (Return at an empty
      // prompt) are not released on their own; the next command takes them as its prompt.
      const prompted = lineOf(pendingPrompt);
      const unowned = open.length === 0 ? (prompted ?? line) : 0;
      if (open.length === 0 && unowned === 0) {
        pendingPrompt ??= term.registerMarker(0) ?? null;
        return false;
      }
      return release(contentEnd());
    },
    commandStart(ordinal) {
      if (suspended || term.buffer.active.type !== "normal") return;
      const out = term.registerMarker(0) ?? null;
      // A `C` with a command still open ends that one here, as the builder's `start_command`
      // does. A release leaves nothing open, so a prompt cannot sit between the two.
      for (const b of open) b.end ??= term.registerMarker(0) ?? null;
      open.push({ ordinal, from: pendingPrompt, out, end: null, below: contentEnd() > cursorLine() });
      pendingPrompt = null;
    },
    commandEnd() {
      // A last line with no newline leaves the cursor on its own row, which is the command's.
      const past = term.buffer.active.cursorX > 0 ? 1 : 0;
      const written = contentEnd() - cursorLine();
      for (const b of open) b.end ??= term.registerMarker(b.below ? past : Math.max(past, written)) ?? null;
    },
    running() {
      return open.some((b) => b.end === null);
    },
    bind(ordinal, block) {
      const entry = byPane.get(paneId);
      const at = entry?.snapshot.findIndex((c) => c.ordinal === ordinal) ?? -1;
      if (entry && at >= 0) {
        const next = entry.snapshot.slice();
        next[at] = { ...next[at]!, block };
        publish(next);
        return;
      }
      records.set(ordinal, block);
      for (const oldest of records.keys()) {
        if (records.size <= MAX_PENDING_RECORDS) break;
        records.delete(oldest);
      }
      syncPending();
    },
    finish(block) {
      const entry = byPane.get(paneId);
      const at = entry?.snapshot.findIndex((c) => c.block?.id === block.id) ?? -1;
      if (entry && at >= 0) {
        const next = entry.snapshot.slice();
        next[at] = { ...next[at]!, block };
        publish(next);
        return;
      }
      for (const [ordinal, held] of records) if (held.id === block.id) records.set(ordinal, block);
      syncPending();
    },
    suspend() {
      suspended = true;
    },
    resume(next) {
      if (!suspended) return;
      suspended = false;
      // What was open belonged to the marks before the replay, or to the replay's own.
      forget();
      records.clear();
      syncPending();
      if (next) source = next;
    },
    markSource(next) {
      source = next;
    },
    pack() {
      const packed = (m: IMarker | null): PackedLine => (m ? (lineOf(m) ?? "gone") : null);
      const rows = (lines: CardRow[]) => lines.flatMap((row, i) => (fullRow(row) ? [i] : []));
      return {
        // The last page of each and not the ones scrolled back to: those are in the store.
        cards: history.snapshot.map((c) => {
          const card =
            c.stored?.kind === "pages"
              ? { ...c, lines: c.stored.last.lines, stored: { ...c.stored, ...c.stored.last, lines: undefined, last: undefined } }
              : c;
          return { card: card as HistoryCard, full: [rows(card.prompt), rows(card.lines)] };
        }),
        records: [...records],
        open: open.map((b) => ({ ...b, from: packed(b.from), out: packed(b.out), end: packed(b.end) })),
        pendingPrompt: packed(pendingPrompt),
        source,
        released,
        unattributed,
        clearedAfter: history.clearedAfter,
        evicted: history.evicted,
      };
    },
    unpack(packed, at) {
      const marked = (line: PackedLine): IMarker | null => {
        if (line === null) return null;
        const marker = at(line === "gone" ? 0 : line);
        // Held and disposed, which is how `segments` knows the row was trimmed.
        if (line === "gone") marker?.dispose();
        return marker;
      };
      forget();
      records.clear();
      for (const [ordinal, block] of packed.records) records.set(ordinal, block);
      open = packed.open.map((b) => ({ ...b, from: marked(b.from), out: marked(b.out), end: marked(b.end) }));
      pendingPrompt = marked(packed.pendingPrompt);
      ({ source, released, unattributed } = packed);
      history.clearedAfter = packed.clearedAfter;
      history.evicted = packed.evicted;
      publish(
        packed.cards.map(({ card, full }) => {
          for (const i of full[0]) markFullRow(card.prompt[i]!);
          for (const i of full[1]) markFullRow(card.lines[i]!);
          if (card.stored?.kind !== "pages") return card;
          const { start, above } = card.stored;
          return { ...card, stored: { kind: "pages", start, above, last: { lines: card.lines, start, above } } };
        }),
      );
      syncPending();
    },
    removeCards() {
      generation += 1;
      const entry = byPane.get(paneId);
      if (!entry || entry.snapshot.length === 0) return;
      entry.clearedAfter = null;
      publish(EMPTY);
    },
    readPage,
    async readRows(id, before) {
      const { start, linesAbove: above, bytes, paneOnly } = await blockOutputPage(id, before);
      return { start, above, paneOnly, rows: await parseOutput(bytes, term.cols, term.options.theme, byCluster(term)) };
    },
    async readText(id, before) {
      const { start, above, rows } = await history.readRows(id, before);
      return { start, above, lines: rows.map((row) => row.map((r) => r.text).join("")) };
    },
    releasePages(key) {
      const stored = byPane.get(paneId)?.snapshot.find((c) => c.key === key)?.stored;
      if (stored?.kind !== "pages" || stored.start === stored.last.start) return;
      const { lines, start, above } = stored.last;
      change(key, (c) => ({ ...c, lines, stored: { kind: "pages", start, above, last: stored.last } }));
    },
    cards() {
      return byPane.get(paneId)?.snapshot ?? EMPTY;
    },
    dispose() {
      generation += 1;
      clearSub.dispose();
      forget();
      byPane.delete(paneId);
      notify();
    },
  };
  byPane.set(paneId, history);
  return history;
}

/**
 * Drive a history from a terminal's own marks, counting `C`s for ordinals.
 *
 * For the tests and the spike's harness page, which have no pane around the terminal. The
 * pane calls the same methods from its own OSC 133 handler, with the ordinal its
 * pairing already keeps, which is this same count until a supervisor's replay realigns it.
 */
export function listenForMarks(term: Terminal, history: PaneHistory): { dispose(): void } {
  let ordinal = 0;
  return term.parser.registerOscHandler(133, (data) => {
    if (data.startsWith("C")) history.commandStart(ordinal++);
    else if (data.startsWith("D")) history.commandEnd();
    else if (data.startsWith("A")) return history.promptStart();
    return false;
  });
}
