/**
 * @vitest-environment jsdom
 *
 * Can a Block's position be recovered from the shell's marks alone?
 *
 * The design under test says the byte stream decides *where* a Block is and the events
 * decide *what* it is: `133;C` opens a position at the row `133;B` recorded, `133;D`
 * closes it, and nothing is ever drawn from the cursor. This file is the proposition on
 * its own, without the pane around it, because the claim is about the byte stream and a
 * pane would put its existing machinery between the bytes and the answer.
 *
 * Everything here is real xterm: a real `Terminal`, real bytes written into it, real
 * `registerMarker` and real disposal. `attachMarkOnlyPairing` is the proposed design and
 * nothing else. It reads no cursor when an event arrives, keeps no credit, has no
 * tripwire and no fallback, and each case below says whether that is enough.
 *
 * **What this file cannot answer**: how long a `block://` event takes to cross IPC. There
 * is no backend in this lane, so the lead measured at the bottom is the byte-stream half
 * of it only, and it is written down as that rather than as the whole number.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { Terminal } from "@xterm/xterm";
import type { IMarker } from "@xterm/xterm";

/** OSC 133;B, the sequence `tervin.zsh` appends to `PS1`. */
const PROMPT_END = "\x1b]133;B\x07";
/** OSC 133;C, the mark its preexec writes as the shell hands off to the command. */
const COMMAND_START = "\x1b]133;C\x07";
/** OSC 133;D, the mark its precmd writes when the command has finished. */
const commandEnd = (code: number) => `\x1b]133;D;${code}\x07`;
const PROMPT = "$ ";

/** The two sequences a full-screen program brackets its own screen with. */
const ALT_ON = "\x1b[?1049h";
const ALT_OFF = "\x1b[?1049l";

beforeAll(() => {
  const global = globalThis as unknown as Record<string, unknown>;
  if (typeof global.matchMedia !== "function") {
    global.matchMedia = (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    });
  }
});

/**
 * One Block's position as the proposed design records it, and nothing about its identity.
 *
 * `start` and `end` are absolute buffer lines, read back at the moment a case asks rather
 * than stored, because a marker follows its row and a number does not. Null on either side
 * is the design's own answer of "no row is known", which is the answer that draws no card.
 */
interface Position {
  startMarker: IMarker | null;
  endMarker: IMarker | null;
  closed: boolean;
}

/** What a position resolves to when an event finally asks for it. */
function resolve(p: Position): { start: number | null; end: number | null } {
  const live = (m: IMarker | null) => (m && !m.isDisposed && m.line >= 0 ? m.line : null);
  return { start: live(p.startMarker), end: live(p.endMarker) };
}

/** One recorded position, by index, so an absent entry fails as a missing position. */
function at(positions: Position[], i: number): Position {
  const p = positions[i];
  if (!p) throw new Error(`no position was recorded at ${i}`);
  return p;
}

/**
 * The proposed design, whole: positions built only from the marks, in stream order.
 *
 * No cursor is read except at `133;D`, which is where the mark itself sits in the stream,
 * and that is a reading of the byte stream rather than of an event's arrival time. The
 * one row adjustment is the one already in the tree: a command whose output ended in a
 * newline leaves the shell at the start of a fresh row, and that row is where the *next*
 * prompt is about to be drawn rather than a row this Block wrote.
 */
function attachMarkOnlyPairing(term: Terminal): Position[] {
  const positions: Position[] = [];
  let prompt: IMarker | null = null;
  let open: Position | null = null;
  term.parser.registerOscHandler(133, (data) => {
    if (data.startsWith("C")) {
      const p: Position = { startMarker: prompt, endMarker: null, closed: false };
      positions.push(p);
      open = p;
      // The prompt marker belongs to the position now; the next `B` registers its own.
      prompt = null;
      return false;
    }
    if (data.startsWith("D")) {
      if (open) {
        const buffer = term.buffer.active;
        const back = buffer.cursorX === 0 ? 1 : 0;
        open.endMarker =
          buffer.baseY + buffer.cursorY - back >= 0 ? term.registerMarker(-back) : null;
        open.closed = true;
        open = null;
      }
      return false;
    }
    if (data.startsWith("B")) {
      prompt?.dispose();
      prompt = term.registerMarker(0);
      return false;
    }
    return false;
  });
  return positions;
}

/** A real terminal with a real parser, sized for the cases below. */
function terminal(over: { scrollback?: number } = {}): Terminal {
  const term = new Terminal({ cols: 40, rows: 6, scrollback: over.scrollback ?? 1000 });
  const host = document.createElement("div");
  document.body.appendChild(host);
  term.open(host);
  return term;
}

/** Bytes in, exactly as a PTY delivers them, and applied before the next line runs. */
function write(term: Terminal, text: string): Promise<void> {
  return new Promise((done) => term.write(text, () => done()));
}

/** One buffer row as plain text. */
function rowAt(term: Terminal, line: number): string {
  return term.buffer.active.getLine(line)?.translateToString(true) ?? "";
}

/** The bytes one whole command exchange puts on the wire, prompt to next prompt. */
function exchange(command: string, lines: string[]): string {
  return (
    `${PROMPT}${PROMPT_END}${command}\r\n${COMMAND_START}` +
    lines.map((l) => `${l}\r\n`).join("") +
    commandEnd(0)
  );
}

describe("the position of a Block, recovered from the shell's marks alone", () => {
  it("is the command's own row when the whole exchange arrives in one read", async () => {
    const term = terminal();
    const positions = attachMarkOnlyPairing(term);
    // One PTY read carrying the prompt, the echo, the output, the end mark and the next
    // prompt. This is the ordinary command and it is the case that put a header at the end
    // of its own Block, because an event answered here reads a cursor two rows on.
    await write(term, exchange("echo hi", ["hi"]) + PROMPT + PROMPT_END);
    expect(positions).toHaveLength(1);
    expect(resolve(at(positions, 0))).toEqual({ start: 0, end: 1 });
    expect(rowAt(term, 0)).toBe("$ echo hi");
    expect(rowAt(term, 1)).toBe("hi");
    // And the row the cursor is on when that one read has been applied, which is what an
    // event arriving after it would have taken: the next prompt, not this Block.
    const buffer = term.buffer.active;
    expect(buffer.baseY + buffer.cursorY).toBe(2);
    term.dispose();
  });

  it("is each command's own row through a burst of ten with no event in between", async () => {
    const term = terminal();
    const positions = attachMarkOnlyPairing(term);
    // Ten exchanges, one after another, nothing acknowledged. This is the burst that lost
    // every prompt row past the eighth when the queue was bounded at eight.
    let bytes = "";
    for (let i = 0; i < 10; i++) bytes += exchange(`cmd${i}`, [`out${i}`]);
    await write(term, bytes + PROMPT + PROMPT_END);
    expect(positions).toHaveLength(10);
    // Each exchange is two rows, so command i is on row 2i and its output on 2i + 1.
    for (let i = 0; i < 10; i++) {
      expect(resolve(at(positions, i))).toEqual({ start: 2 * i, end: 2 * i + 1 });
      expect(rowAt(term, 2 * i)).toBe(`$ cmd${i}`);
    }
    term.dispose();
  });

  it("is unmoved by a finish that arrives after the next command has written", async () => {
    const term = terminal();
    const positions = attachMarkOnlyPairing(term);
    // The first command's marks, then the second command's whole exchange, and only then
    // does anything ask for the first Block's rows. This is the delayed finish that drew a
    // header over the next command's output.
    await write(term, exchange("first", ["one"]));
    const beforeTheNextCommand = resolve(at(positions, 0));
    await write(term, exchange("second", ["two"]) + PROMPT + PROMPT_END);
    expect(resolve(at(positions, 0))).toEqual(beforeTheNextCommand);
    expect(resolve(at(positions, 0))).toEqual({ start: 0, end: 1 });
    expect(resolve(at(positions, 1))).toEqual({ start: 2, end: 3 });
    expect(rowAt(term, 0)).toBe("$ first");
    expect(rowAt(term, 2)).toBe("$ second");
    term.dispose();
  });

  it("loses its start and keeps its end when the first row is trimmed out of scrollback", async () => {
    // Four rows of scrollback above a six-row grid, so a long command pushes its own first
    // row off the front while the rest of it is still on screen.
    const term = terminal({ scrollback: 4 });
    const positions = attachMarkOnlyPairing(term);
    await write(term, `${PROMPT}${PROMPT_END}long\r\n${COMMAND_START}`);
    expect(resolve(at(positions, 0)).start).toBe(0);
    for (let i = 0; i < 20; i++) await write(term, `line${i}\r\n`);
    await write(term, commandEnd(0));
    const after = resolve(at(positions, 0));
    // The start is gone, and the marks alone cannot say where it was: xterm disposed the
    // marker when the row left the buffer, and a disposed marker reports no line.
    expect(after.start).toBeNull();
    expect(at(positions, 0).startMarker?.isDisposed).toBe(true);
    // The end is intact, so what is recoverable is "this Block ends here and began before
    // the scrollback" rather than nothing at all. That is the front-trim answer, and it is
    // an answer the marks cannot reach on their own: a disposed marker says a row has gone
    // and never says why.
    expect(after.end).not.toBeNull();
    expect(at(positions, 0).closed).toBe(true);
    term.dispose();
  });

  it("survives a full-screen program that restores the screen it borrowed", async () => {
    const term = terminal();
    const positions = attachMarkOnlyPairing(term);
    // `vim file`: the prompt and the execute mark are written on the normal buffer, the
    // program takes the grid, and the shell's end mark is written back on the normal one.
    await write(term, `${PROMPT}${PROMPT_END}vim file\r\n${COMMAND_START}`);
    await write(term, ALT_ON + "~\r\n~\r\n~" + ALT_OFF);
    await write(term, commandEnd(0));
    expect(resolve(at(positions, 0)).start).toBe(0);
    expect(rowAt(term, 0)).toBe("$ vim file");
    term.dispose();
  });

  it("loses a start a program took the grid before, with no mark left to say so", async () => {
    const term = terminal();
    const positions = attachMarkOnlyPairing(term);
    // The other full-screen shape, and the one the marks cannot carry: a program exited
    // without `\x1b[?1049l`, so the shell drew its prompt and its execute mark on the
    // alternate buffer. The next program to restore the normal screen disposes every
    // marker on the alternate one, and this Block's start goes with them.
    await write(term, ALT_ON);
    await write(term, `${PROMPT}${PROMPT_END}build\r\n${COMMAND_START}`);
    expect(resolve(at(positions, 0)).start).not.toBeNull();
    await write(term, ALT_OFF);
    expect(resolve(at(positions, 0)).start).toBeNull();
    expect(at(positions, 0).startMarker?.isDisposed).toBe(true);
    term.dispose();
  });

  it("cannot tell a trimmed start from an alternate-screen start by the marker alone", async () => {
    // The two cases above, side by side, asking the only question a disposed marker can be
    // asked. They answer identically, which is why the provenance flag exists: the design
    // keeps the front-trim sentinel and the sentinel's own evidence refuses to run unless
    // the marker is known to have been registered on the normal buffer.
    const trimmed = terminal({ scrollback: 2 });
    const trimmedPositions = attachMarkOnlyPairing(trimmed);
    await write(trimmed, `${PROMPT}${PROMPT_END}long\r\n${COMMAND_START}`);
    for (let i = 0; i < 20; i++) await write(trimmed, `line${i}\r\n`);

    const borrowed = terminal();
    const borrowedPositions = attachMarkOnlyPairing(borrowed);
    await write(borrowed, ALT_ON);
    await write(borrowed, `${PROMPT}${PROMPT_END}build\r\n${COMMAND_START}`);
    await write(borrowed, ALT_OFF);

    const ask = (m: IMarker | null) => ({ disposed: m?.isDisposed, line: m?.line });
    expect(ask(at(trimmedPositions, 0).startMarker)).toEqual(ask(at(borrowedPositions, 0).startMarker));
    trimmed.dispose();
    borrowed.dispose();
  });

  it("reaches the end of a one-read exchange before the cursor is still on the Block", async () => {
    // The lead, measured: how far past the Block's own first row the cursor has gone by the
    // time one PTY read has been applied, and how long applying it took. This is the
    // byte-stream half of the lead only. An event's IPC crossing is not in this lane and is
    // not claimed here.
    const term = terminal();
    const positions = attachMarkOnlyPairing(term);
    const bytes = exchange("pnpm test", Array.from({ length: 30 }, (_, i) => `ok ${i}`));
    const started = performance.now();
    await write(term, bytes + PROMPT + PROMPT_END);
    const elapsed = performance.now() - started;
    const buffer = term.buffer.active;
    const cursorRow = buffer.baseY + buffer.cursorY;
    const start = resolve(at(positions, 0)).start ?? -1;
    // The command's own row, thirty rows of output and the next prompt, so a cursor read
    // at event time is thirty-one rows past this Block's first row. The number is the
    // point: it is not a small imprecision, it is another command's row.
    expect(cursorRow - start).toBe(31);
    // Written rather than asserted against a bound, because the clock in this harness
    // resolves 1.000ms and a single write is at or under it. It is reported by the run.
    expect(elapsed).toBeGreaterThanOrEqual(0);
    console.log(`one-read lead: ${cursorRow - start} rows, parse ${elapsed.toFixed(3)}ms`);
    term.dispose();
  });
});
