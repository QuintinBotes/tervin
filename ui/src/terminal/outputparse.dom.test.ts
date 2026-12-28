/**
 * @vitest-environment jsdom
 *
 * Spike 049, the second unknown: do a Block's stored bytes, parsed by an xterm `Terminal` that
 * is never opened, draw what the grid drew?
 *
 * The grid is a real `Terminal` fed the whole of a real zsh session (`fixtures/zsh-session.bin`,
 * recorded by `spike/capture-zsh.py`). A Block's stored bytes are what `block-engine` captures,
 * the bytes from `133;C` to `133;D`, sliced out of the same stream. Both sides are read with the
 * same `wellc.ts` reader, so a difference is a difference in what the parser drew.
 */

import { existsSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Terminal } from "@xterm/xterm";
import { attachGraphemes } from "../lib/graphemes";
import { parseOutput } from "./outputparse";
import { logicalLines, type CardRow } from "./wellc";

const SESSION = new Uint8Array(
  readFileSync(
    ["ui/src/terminal/fixtures/zsh-session.bin", "src/terminal/fixtures/zsh-session.bin"].find((p) =>
      existsSync(p),
    ) ?? "zsh-session.bin",
  ),
);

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

interface Captured {
  command: string;
  stored: Uint8Array;
  grid: CardRow[];
}

const encoder = new TextEncoder();
function indexOf(hay: Uint8Array, needle: Uint8Array, from: number): number {
  outer: for (let i = from; i <= hay.length - needle.length; i++) {
    for (let j = 0; j < needle.length; j++) if (hay[i + j] !== needle[j]) continue outer;
    return i;
  }
  return -1;
}

/**
 * Every Block in the session: its stored bytes as the builder captures them, and its output
 * rows as the grid drew them, read before anything else could scroll them away.
 */
async function blocks(): Promise<Captured[]> {
  const grid = new Terminal({ cols: 80, rows: 24, scrollback: 1000, allowProposedApi: true });
  attachGraphemes(grid);
  const out: Captured[] = [];
  let start: number | null = null;
  const line = () => grid.buffer.active.baseY + grid.buffer.active.cursorY;
  grid.parser.registerOscHandler(133, (data) => {
    if (data.startsWith("C")) start = line();
    if (data.startsWith("A") && start !== null && grid.buffer.active.type === "normal") {
      out.push({ command: "", stored: new Uint8Array(), grid: logicalLines(grid, start, line()) });
      start = null;
    }
    return false;
  });
  await new Promise<void>((resolve) => grid.write(SESSION, resolve));

  const C = encoder.encode("\x1b]133;C\x07");
  const D = encoder.encode("\x1b]133;D");
  const CMD = encoder.encode("\x1b]7373;cmd=");
  let from = 0;
  for (const block of out) {
    const cmd = indexOf(SESSION, CMD, from);
    const c = indexOf(SESSION, C, cmd) + C.length;
    const d = indexOf(SESSION, D, c);
    const b64 = new TextDecoder().decode(SESSION.subarray(cmd + CMD.length, indexOf(SESSION, encoder.encode(";"), cmd + CMD.length)));
    block.command = new TextDecoder().decode(Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0)));
    block.stored = SESSION.subarray(c, d);
    from = d;
  }
  return out;
}

const text = (rows: CardRow[]) => rows.map((row) => row.map((run) => run.text).join(""));

async function block(prefix: string): Promise<Captured> {
  const found = (await blocks()).find((b) => b.command.startsWith(prefix));
  if (!found) throw new Error(`no Block ran ${prefix}`);
  return found;
}

describe("spike 049: stored bytes through an unopened terminal", () => {
  it("stored_bytes_draw_the_colours_the_grid_drew", async () => {
    const all = await blocks();
    expect(all.map((b) => b.command)).toHaveLength(10);
    expect(text((await block("seq 45")).grid)).toEqual(Array.from({ length: 45 }, (_, i) => `${i + 1}`));
    for (const b of all.filter((b) => !b.command.startsWith("vim"))) {
      expect(await parseOutput(b.stored, 80), b.command).toEqual(b.grid);
    }
    const ls = await block("ls -G");
    const colours = (await parseOutput(ls.stored, 80)).flat().map((run) => run.fg);
    expect(colours).toContain("#75507b");
    const styled = await block("printf '\\e[31mred");
    const runs = (await parseOutput(styled.stored, 80)).flat();
    expect(runs.map((r) => [r.text, r.fg, r.bg, r.bold])).toEqual([
      ["red ", "#cc0000", null, false],
      ["orange-bold ", "#ff8700", null, true],
      ["truecolor", "#0ac85a", null, true],
      [" ", null, null, false],
      ["inverse", "var(--terminal-card)", "var(--terminal-foreground)", false],
    ]);
  });

  it("a_carriage_return_progress_line_draws_its_last_state", async () => {
    const b = await block("for i in");
    expect(text(await parseOutput(b.stored, 80))).toEqual(["progress 5/5"]);
  });

  it("a_carriage_return_over_a_wrapped_line_depends_on_the_width_it_is_parsed_at", async () => {
    // The stored bytes do not record the width they were drawn at. At 10 columns each
    // `\r` returns to the start of the second row of a wrapped line, not the first.
    const b = await block("for i in");
    expect(text(await parseOutput(b.stored, 10))).not.toEqual(["progress 5/5"]);
  });

  it("a_wrapped_line_is_one_logical_line", async () => {
    const b = await block("printf 'x%.0s'");
    expect(text(await parseOutput(b.stored, 80))).toEqual(["x".repeat(300)]);
  });

  it("a_wide_character_is_one_glyph_and_keeps_its_line", async () => {
    const b = await block("echo '漢字");
    expect(text(await parseOutput(b.stored, 80))).toEqual(["漢字テスト wide 字"]);
  });

  it("a_joined_emoji_takes_the_cells_its_pane_gives_it", async () => {
    // Column three is after it in one pane and halfway along it in the other.
    const bytes = new TextEncoder().encode("👩‍💻\x1b[3Gx");
    expect(text(await parseOutput(bytes, 20, undefined, true))).toEqual(["👩‍💻x"]);
    expect(text(await parseOutput(bytes, 20))).not.toEqual(["👩‍💻x"]);
  });

  it("invalid_utf8_is_dropped_in_the_card_as_the_grid_drops_it", async () => {
    // Not U+FFFD, which is what the spec's edge case expected: xterm 6.0.0's decoder drops
    // the two bytes, and the card draws exactly what the grid drew.
    const b = await block("printf 'bad");
    const drawn = text(await parseOutput(b.stored, 80));
    expect(drawn).toEqual(text(b.grid));
    expect(drawn).toEqual(["bad  end"]);
  });

  it("a_page_that_starts_inside_a_colour_needs_the_sgr_prefix", async () => {
    const b = await block("printf '\\e[32mgreen");
    const second = b.stored.subarray(indexOf(b.stored, encoder.encode("still"), 0));
    const bare = (await parseOutput(second, 80)).flat();
    expect(bare[0]?.fg).toBeNull();
    const prefixed = new Uint8Array([...encoder.encode("\x1b[32m"), ...second]);
    expect((await parseOutput(prefixed, 80)).flat()[0]?.fg).toBe("#4e9a06");
  });

  it("the_offscreen_parser_never_opens_a_renderer", async () => {
    const contexts: string[] = [];
    const spy = vi
      .spyOn(HTMLCanvasElement.prototype, "getContext")
      .mockImplementation(function (this: HTMLCanvasElement, kind: string) {
        contexts.push(kind);
        return null;
      } as never);
    const storage = JSON.stringify({ ...localStorage });
    const b = await block("ls -G");
    const before = document.querySelectorAll("canvas, .xterm").length;
    await parseOutput(b.stored, 80);
    expect(contexts.filter((k) => k.startsWith("webgl"))).toEqual([]);
    expect(document.querySelectorAll("canvas, .xterm").length).toBe(before);
    expect(JSON.stringify({ ...localStorage })).toBe(storage);
    spy.mockRestore();
  });
});
