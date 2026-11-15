/**
 * @vitest-environment jsdom
 *
 * Spike 049, the first unknown: can a finished Block leave xterm at the prompt mark, with
 * `term.clear()` run inside the parser's own OSC 133 handler, without losing a row?
 *
 * The bytes are a real zsh 5.9 session with Tervin's own `tervin.zsh` sourced, a two-line
 * prompt, PROMPT_SP on, and `vim` run once (`spike/capture-zsh.py` records them). Each
 * terminal here is a real `Terminal` parsing those bytes; a second terminal fed the same bytes
 * with no release is the control the released grid is read against.
 */

import { existsSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { Terminal } from "@xterm/xterm";
import { attachHistory, historyCards, listenForMarks, subscribeHistory } from "./history";
import type { CardRow } from "./wellc";

/** The spike's shape of a release, over the shipped history: the n-th `C` and its rows. */
interface ReleasedCard {
  block: number | null;
  lines: CardRow[];
}

function attachRelease(term: Terminal, onRelease: (cards: ReleasedCard[]) => void, clear: () => void): void {
  const id = `spike-${Math.random()}`;
  const history = attachHistory(id, term, clear);
  let seen = 0;
  subscribeHistory(() => {
    const all = historyCards(id);
    if (all.length <= seen) return;
    onRelease(all.slice(seen).map((c) => ({ block: c.ordinal, lines: [...c.prompt, ...c.lines] })));
    seen = all.length;
  });
  listenForMarks(term, history);
}

// Both candidates because vitest's root is `ui/` and the command is usually run from the root.
const SESSION = new Uint8Array(
  readFileSync(
    ["ui/src/terminal/fixtures/zsh-session.bin", "src/terminal/fixtures/zsh-session.bin"].find((p) =>
      existsSync(p),
    ) ?? "zsh-session.bin",
  ),
);
const PROMPT_START = "\x1b]133;A\x07";
const ALT_ON = "\x1b[?1049h";

beforeAll(() => {
  const global = globalThis as unknown as Record<string, unknown>;
  if (typeof global.matchMedia !== "function") {
    global.matchMedia = () => ({
      matches: false,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
    });
  }
});

function terminal(scrollback = 1000): Terminal {
  return new Terminal({ cols: 80, rows: 24, scrollback, allowProposedApi: true });
}

function write(term: Terminal, data: Uint8Array | string): Promise<void> {
  return new Promise((resolve) => term.write(data, resolve));
}

/** Where the n-th occurrence of `needle` ends in the session's bytes. */
function after(needle: string, n: number): number {
  const bytes = new TextEncoder().encode(needle);
  let from = 0;
  for (let seen = 0; ; seen++) {
    const at = indexOf(SESSION, bytes, from);
    if (at < 0) throw new Error(`fewer than ${n + 1} of ${JSON.stringify(needle)}`);
    if (seen === n) return at + bytes.length;
    from = at + 1;
  }
}

function indexOf(hay: Uint8Array, needle: Uint8Array, from: number): number {
  outer: for (let i = from; i <= hay.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

const textOfRow = (row: CardRow) => row.map((run) => run.text).join("");

/** Rows `[0, to)` as logical lines of text, read straight from xterm's own string form. */
function bufferText(term: Terminal, to: number): string[] {
  const buffer = term.buffer.active;
  const out: string[] = [];
  for (let y = 0; y < to; y++) {
    const line = buffer.getLine(y);
    if (!line) break;
    const continues = y + 1 < to && buffer.getLine(y + 1)?.isWrapped === true;
    const text = line.translateToString(!continues);
    if (line.isWrapped && out.length > 0) out[out.length - 1] += text;
    else out.push(text);
  }
  return out;
}

const cursorLine = (term: Terminal) => term.buffer.active.baseY + term.buffer.active.cursorY;

function released(term: Terminal) {
  const cards: ReleasedCard[] = [];
  const clears: { expected: string[]; carded: string[] }[] = [];
  let seen = 0;
  attachRelease(
    term,
    (batch) => cards.push(...batch),
    () => {
      // Read at the moment of the clear: every row the clear is about to drop, against
      // every line the cards published since the last clear hold.
      clears.push({
        expected: bufferText(term, cursorLine(term)),
        carded: cards.slice(seen).flatMap((c) => c.lines.map(textOfRow)),
      });
      seen = cards.length;
      term.clear();
    },
  );
  return { cards, clears };
}

describe("spike 049: the release at the prompt mark", () => {
  it("a_release_at_the_prompt_mark_keeps_the_prompt_line_and_nothing_above_it", async () => {
    const term = terminal();
    released(term);
    // Through `seq 45` and up to the end of the prompt that follows it.
    await write(term, SESSION.subarray(0, after("\x1b]133;B\x07", 1)));
    expect(term.buffer.active.baseY).toBe(0);
    expect(bufferText(term, cursorLine(term) + 1)).toEqual([expect.stringMatching(/^spike spike049-/), "% "]);
  });

  it("a_two_line_prompt_keeps_its_first_line", async () => {
    const term = terminal();
    released(term);
    await write(term, SESSION.subarray(0, after("\x1b]133;B\x07", 4)));
    expect(term.buffer.active.getLine(0)?.translateToString(true)).toMatch(/^spike spike049-/);
    expect(term.buffer.active.getLine(1)?.translateToString(true)).toBe("% ");
  });

  it("output_after_a_release_lands_where_the_shell_put_it", async () => {
    const term = terminal();
    released(term);
    const control = terminal();
    const prompts: number[] = [];
    control.parser.registerOscHandler(133, (data) => {
      if (data.startsWith("A")) prompts.push(cursorLine(control));
      return false;
    });
    await write(term, SESSION);
    await write(control, SESSION);
    const last = prompts[prompts.length - 1] ?? 0;
    const rows = cursorLine(control) - last + 1;
    const tail: string[] = [];
    for (let y = 0; y < rows; y++) tail.push(control.buffer.active.getLine(last + y)?.translateToString() ?? "");
    const grid: string[] = [];
    for (let y = 0; y < rows; y++) grid.push(term.buffer.active.getLine(y)?.translateToString() ?? "");
    expect(grid).toEqual(tail);
    expect(term.buffer.active.cursorX).toBe(control.buffer.active.cursorX);
    expect(cursorLine(term)).toBe(rows - 1);
  });

  it("a_release_never_runs_on_the_alternate_screen", async () => {
    const term = terminal();
    const { cards } = released(term);
    const inVim = after(ALT_ON, 0);
    await write(term, SESSION.subarray(0, inVim));
    const before = cards.length;
    const normalRows = term.buffer.normal.length;
    await write(term, PROMPT_START);
    expect(term.buffer.active.type).toBe("alternate");
    expect(cards.length).toBe(before);
    expect(term.buffer.normal.length).toBe(normalRows);
    // And when vim has gone, the next prompt releases its Block like any other.
    await write(term, SESSION.subarray(inVim));
    const vim = cards.find((c) => c.lines.some((l) => textOfRow(l).includes("vim -u NONE -N")));
    expect(vim?.block).not.toBeNull();
  });

  it("every_row_above_the_cursor_is_in_a_card_before_the_clear", async () => {
    const term = terminal();
    const { cards, clears } = released(term);
    await write(term, SESSION);
    // One release per finished command: ten commands, the last of them vim.
    expect(clears.length).toBe(10);
    for (const clear of clears) expect(clear.carded).toEqual(clear.expected);
    // Every command's echo is in exactly one Block card, and its output with it.
    const seq = cards.find((c) => c.lines.some((l) => textOfRow(l).endsWith("seq 45")));
    expect(seq?.lines.map(textOfRow)).toContain("45");
    expect(cards.every((c) => c.block !== null)).toBe(true);
  });

  it("rows_no_block_owns_become_their_own_card_and_the_replay_is_whole", async () => {
    // Form C's loss: a reattach replays thousands of rows, and the next release took them.
    const term = terminal(20_000);
    const { cards } = released(term);
    let replay = "";
    for (let i = 1; i <= 10_000; i++) replay += `replayed row ${i}\r\n`;
    await write(term, replay);
    await write(term, SESSION.subarray(after(PROMPT_START, 1) - PROMPT_START.length));
    const unattributed = cards.filter((c) => c.block === null);
    expect(unattributed).toHaveLength(1);
    const lines = unattributed[0]?.lines.map(textOfRow) ?? [];
    expect(lines.filter((l) => l.startsWith("replayed row ")).length).toBe(10_000);
    expect(lines[0]).toBe("replayed row 1");
  });
});
