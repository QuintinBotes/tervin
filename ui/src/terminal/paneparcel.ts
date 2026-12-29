/**
 * What a pane has drawn, as something another window can draw again (#980).
 *
 * `packPane` reads a terminal whose output is held (`crates/tervin-app/src/pane_move.rs`), so
 * nothing moves while it reads; `unpackPane` puts the same screen, scrollback, prompt, cards and
 * running command into a terminal that has read nothing. The bytes after it are the program's
 * next ones, so everything they could depend on has to be here: which screen is up, the modes,
 * the scroll region, where the cursor is.
 *
 * The screen is written by `SerializeAddon` and what that leaves out is added here, from xterm's
 * private fields. `every_mode_a_program_set_is_set_in_the_window_it_arrives_in` in
 * `paneparcel.dom.test.ts` fails if one of those is renamed.
 *
 * shortcut: a line-drawing character set shifted in, custom tab stops, a cursor saved with DECSC
 * and images already on the screen do not travel; add them when a program is found to hold one
 * across a move.
 */

import type { SerializeAddon } from "@xterm/addon-serialize";
import type { IMarker, Terminal } from "@xterm/xterm";
import type { BlockStatus } from "../lib/api";
import type { GraphemeMode, Widths } from "../lib/graphemes";
import { cardsOn, closeCard, openCard, type BlockRole } from "./blockcards";
import type { PackedField } from "./commandfield";
import type { PackedHistory, PaneHistory } from "./history";

/** The part of a pane's handles that is about what it has drawn. */
export interface DrawnPane {
  term: Terminal;
  serialize: SerializeAddon;
  history: PaneHistory;
  kitty: { replay(screen: "normal" | "alternate"): string };
  graphemes: Pick<GraphemeMode, "now" | "set">;
  marks: { marker: IMarker; command: string }[];
  prompt: { marker: IMarker; col: number; entered?: boolean; far?: boolean } | null;
  blockOpenedOnPrompt: { marker: IMarker; col: number } | null;
  startPairing: { marked: number; evented: number };
  ends: { marked: number; ordinalOf: Map<string, number> };
  markedCommandOpen: boolean;
  /** What its shell's aliases are, which the shell will not say again (#1008). */
  aliases?: ReadonlyMap<string, string>;
  /** The command being written at its foot (#1032). */
  field?: { pack(): PackedField; unpack(field: PackedField): void };
  noBlocksReason: string | null;
  unplacedBlocksReason: string | null;
}

export interface PackedPane {
  cols: number;
  rows: number;
  /** How it measures text, which its rows were laid out by and the program goes on writing for. */
  widths: Widths;
  /** Lines of the normal buffer, scrollback and screen, which every line below counts from. */
  length: number;
  history: PackedHistory;
  marks: { line: number; command: string }[];
  prompt: { line: number; col: number; entered?: boolean; far?: boolean } | null;
  promptSpent: boolean;
  /** Blocks drawn over the grid: the running one, and one that ended with no prompt since. */
  grid: {
    id: string;
    line: number;
    rows: number;
    command: string;
    agent: boolean;
    role: BlockRole | null;
    status: BlockStatus;
    durationMs: number | null;
    exitCode: number | null;
  }[];
  marked: number;
  ends: number;
  ordinals: [string, number][];
  open: boolean;
  /** The cursor stands after a full line, and the next character goes on the one below. */
  wraps: boolean;
  aliases?: [string, string][];
  field?: PackedField;
  /** What the last character was, as `lib/graphemes` packs it: the next may join it. */
  joining: number;
  noBlocks: string | null;
  unplacedBlocks: string | null;
}

/** A pane's screen as terminal output, in the two parts a marker has to be placed between. */
export interface PackedScreen {
  normal: Uint8Array;
  rest: Uint8Array;
}

interface Core {
  _inputHandler: { _parser: { precedingJoinState: number } };
  coreMouseService: { activeEncoding: string };
  coreService: {
    isCursorHidden: boolean;
    decPrivateModes: { cursorStyle?: string; cursorBlink?: boolean };
  };
  buffer: { scrollTop: number; scrollBottom: number; x: number };
}

const coreOf = (term: Terminal): Core => (term as unknown as { _core: Core })._core;

/** The modes `SerializeAddon` 0.14.0 does not write. */
function modesLeftOut(term: Terminal): string {
  const { coreMouseService, coreService, buffer } = coreOf(term);
  const { cursorStyle, cursorBlink } = coreService.decPrivateModes;
  const active = term.buffer.active;
  let out = "";
  if (coreMouseService.activeEncoding === "SGR") out += "\x1b[?1006h";
  if (coreMouseService.activeEncoding === "SGR_PIXELS") out += "\x1b[?1016h";
  if (cursorStyle) {
    const shape = { block: 2, underline: 4, bar: 6 }[cursorStyle] ?? 2;
    out += `\x1b[${cursorBlink ? shape - 1 : shape} q`;
  }
  if (coreService.isCursorHidden) out += "\x1b[?25l";
  const region = buffer.scrollTop !== 0 || buffer.scrollBottom !== term.rows - 1;
  if (region) out += `\x1b[${buffer.scrollTop + 1};${buffer.scrollBottom + 1}r`;
  // Both of these send the cursor home, so it is put back; origin mode counts from the region.
  if (region || term.modes.originMode) {
    const top = term.modes.originMode ? buffer.scrollTop : 0;
    out += `\x1b[${active.cursorY - top + 1};${active.cursorX + 1}H`;
  }
  // Last, because nothing after it is drawn until the program ends it.
  if (term.modes.synchronizedOutputMode) out += "\x1b[?2026h";
  return out;
}

export function packPane(pane: DrawnPane): { state: PackedPane; screen: PackedScreen } {
  const { term, history } = pane;
  const all = pane.serialize.serialize();
  const normal = pane.serialize.serialize({ excludeAltBuffer: true, excludeModes: true });
  const covered = term.buffer.active.type === "alternate";
  const rest = all.slice(normal.length) + (covered ? pane.kitty.replay("alternate") : "") + modesLeftOut(term);
  const live = (m: IMarker) => !m.isDisposed && m.line >= 0;
  const encode = (text: string) => new TextEncoder().encode(text);
  const { prompt } = pane;
  return {
    screen: { normal: encode(normal + pane.kitty.replay("normal")), rest: encode(rest) },
    state: {
      cols: term.cols,
      rows: term.rows,
      widths: pane.graphemes.now(),
      length: term.buffer.normal.length,
      history: history.pack(),
      marks: pane.marks.filter((m) => live(m.marker)).map((m) => ({ line: m.marker.line, command: m.command })),
      prompt:
        prompt && live(prompt.marker)
          ? { line: prompt.marker.line, col: prompt.col, entered: prompt.entered, far: prompt.far }
          : null,
      promptSpent: prompt !== null && pane.blockOpenedOnPrompt === prompt,
      grid: cardsOn(term).map((c) => ({
        id: c.blockId,
        line: c.startLine,
        rows: c.rows,
        command: c.command,
        agent: c.agent,
        role: c.role,
        status: c.status,
        durationMs: c.durationMs,
        exitCode: c.exitCode,
      })),
      marked: pane.startPairing.marked,
      ends: pane.ends.marked,
      ordinals: [...pane.ends.ordinalOf],
      open: pane.markedCommandOpen,
      wraps: term.buffer.active.cursorX === term.cols,
      aliases: [...(pane.aliases ?? [])],
      field: pane.field?.pack(),
      joining: coreOf(term)._inputHandler._parser.precedingJoinState,
      noBlocks: pane.noBlocksReason,
      unplacedBlocks: pane.unplacedBlocksReason,
    },
  };
}

/** Draw a packed pane in a terminal nothing was written to. Resolves once xterm has read it all. */
export async function unpackPane(pane: DrawnPane, state: PackedPane, screen: PackedScreen): Promise<void> {
  const { term } = pane;
  const write = (bytes: Uint8Array) => new Promise<void>((resolve) => term.write(bytes, resolve));
  // At the size it was read at: a line drawn at another width wraps on other rows.
  term.resize(state.cols, state.rows);
  pane.graphemes.set(state.widths);
  await write(screen.normal);

  // Between the parts, because a marker goes on the buffer that is up.
  const buffer = term.buffer.normal;
  const moved = state.length - buffer.length;
  const at = (line: number): IMarker | null => {
    const y = line - moved;
    return y < 0 ? null : (term.registerMarker(y - buffer.baseY - buffer.cursorY) ?? null);
  };
  pane.history.unpack(state.history, at);
  for (const { line, command } of state.marks) {
    const marker = at(line);
    if (!marker) continue;
    pane.marks.push({ marker, command });
    marker.onDispose(() => {
      const i = pane.marks.findIndex((m) => m.marker === marker);
      if (i >= 0) pane.marks.splice(i, 1);
    });
  }
  const promptAt = state.prompt && at(state.prompt.line);
  if (state.prompt && promptAt) {
    const { col, entered, far } = state.prompt;
    const prompt = { marker: promptAt, col, entered, far };
    pane.prompt = prompt;
    promptAt.onDispose(() => {
      if (pane.prompt === prompt) pane.prompt = null;
    });
    if (state.promptSpent) pane.blockOpenedOnPrompt = prompt;
  }
  for (const card of state.grid) {
    const start = at(card.line);
    if (!start) continue;
    const { command, agent, role } = card;
    // A card on the program's own screen is not one: its row is on the buffer below it.
    openCard(term, card.id, start, { command, agent, role, onNormalBuffer: true });
    if (card.status !== "running") {
      closeCard(card.id, card.status, card.durationMs, at(card.line + card.rows - 1), card.exitCode);
    }
  }
  // Level, whatever was still owed: an event this window did not hear is for no mark it will read.
  pane.startPairing.marked = pane.startPairing.evented = state.marked;
  pane.ends.marked = state.ends;
  for (const [id, ordinal] of state.ordinals) pane.ends.ordinalOf.set(id, ordinal);
  pane.markedCommandOpen = state.open;
  pane.aliases = new Map(state.aliases);
  if (state.field) pane.field?.unpack(state.field);
  pane.noBlocksReason = state.noBlocks;
  pane.unplacedBlocksReason = state.unplacedBlocks;
  await write(screen.rest);
  // Past the last column, where the next character wraps: no sequence puts a cursor there.
  if (state.wraps) coreOf(term).buffer.x = term.cols;
  // Every escape sequence above ended the character it stood after.
  coreOf(term)._inputHandler._parser.precedingJoinState = state.joining;
}
