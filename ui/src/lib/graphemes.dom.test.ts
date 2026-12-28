/**
 * @vitest-environment jsdom
 *
 * The cells each character takes (#338, #1013), on a real xterm buffer: the columns Ghostty's
 * library gives the same text, which is what the process holding the pane keeps its screen in,
 * and DEC mode 2027 followed out of the output.
 */

import { beforeAll, describe, expect, it } from "vitest";
import { Terminal } from "@xterm/xterm";
import { installBrowserGaps } from "../app.harness";
import CORPUS from "./__fixtures__/terminal-widths.txt?raw";
import { attachGraphemes, byCluster } from "./graphemes";

const ON = "\x1b[?2027h";
const OFF = "\x1b[?2027l";
const RESET = "\x1bc";
const FAMILY = "👩‍👩‍👧";

beforeAll(installBrowserGaps);

function opened() {
  const term = new Terminal({ cols: 80, rows: 4, allowProposedApi: true });
  const mode = attachGraphemes(term);
  const write = (text: string) => new Promise<void>((done) => term.write(text, done));
  return { term, mode, write };
}

/** The kind, the text, and the library's columns for it with the mode off and on. */
const corpus = CORPUS.split("\n")
  .filter((line) => line && !line.startsWith("#"))
  .map((line) => {
    const [kind, points, off, on] = line.split(";") as [string, string, string, string];
    const cps = points.split(" ").map((cp) => parseInt(cp, 16));
    return { line, kind, cps, text: String.fromCodePoint(...cps), off: Number(off), on: Number(on) };
  });

/** Every line whose text, or the text after it, lands elsewhere than the library puts it. */
async function disagreements(on: boolean, library: (row: (typeof corpus)[number]) => number) {
  const { term, write } = opened();
  const wrong: string[] = [];
  await write(on ? ON : OFF);
  for (const row of corpus) {
    await write(`\x1b[2K\rx${row.text}|`);
    const line = term.buffer.active.getLine(term.buffer.active.baseY)!;
    const bar = 1 + library(row);
    if (term.buffer.active.cursorX !== bar + 1 || line.getCell(bar)?.getChars() !== "|") wrong.push(row.line);
  }
  return wrong;
}

describe("the window and the process that holds the pane", () => {
  it("measure_the_corpus_alike_by_cluster_but_for_a_wide_emoji_asked_to_be_text", async () => {
    // xterm cannot take back a cell it has already given, and the library does.
    expect(await disagreements(true, (row) => row.on)).toEqual(["vs15;231A FE0E;2;1"]);
  });

  it("measure_the_corpus_alike_by_character_but_for_the_halves_of_a_flag", async () => {
    const halves = (cps: number[]) => cps.filter((cp) => cp >= 0x1f1e6 && cp <= 0x1f1ff).length;
    expect(await disagreements(false, (row) => row.off - halves(row.cps))).toEqual([]);
  });
});

describe("mode 2027", () => {
  it("keeps_a_joined_emoji_in_one_character_so_a_selection_copies_it_whole", async () => {
    const { term, write } = opened();
    term.open(document.createElement("div"));
    await write(`${ON}🇿🇦|${FAMILY}|`);
    term.select(3, 0, 3);
    expect(term.getSelection()).toBe(`${FAMILY}|`);
  });

  it("is_followed_from_the_byte_it_is_written_at_and_among_other_modes", async () => {
    const { term, write } = opened();
    await write(`${FAMILY}\r\n\x1b[?2027;2004h${FAMILY}`);
    expect(term.buffer.active.cursorX).toBe(2);
    expect(term.modes.bracketedPasteMode).toBe(true);
    await write(`${OFF}\r${FAMILY}`);
    expect(term.buffer.active.cursorX).toBe(6);
  });

  it("goes_back_on_a_reset_to_how_the_session_opened_and_not_to_what_a_program_asked", async () => {
    const { term, mode, write } = opened();
    mode.begin(true);
    await write(`${ON}${OFF}${RESET}`);
    expect(byCluster(term)).toBe(true);
    // A program's own request, in a session that said nothing first.
    mode.begin(false);
    await write(ON);
    expect(byCluster(term)).toBe(true);
    await write(RESET);
    expect(byCluster(term)).toBe(false);
    // A replay that said nothing, and a program after it.
    mode.begin(true);
    mode.live();
    await write(`${ON}${RESET}`);
    expect(byCluster(term)).toBe(false);
  });

  it("is_put_back_to_what_it_was_when_a_program_saved_it", async () => {
    const { term, write } = opened();
    await write(`\x1b[?2027s${ON}\x1b[?2027r`);
    expect(byCluster(term)).toBe(false);
    await write(`${ON}\x1b[?2027s${OFF}\x1b[?2027r`);
    expect(byCluster(term)).toBe(true);
  });

  it("is_answered_when_a_program_asks_and_another_mode_is_left_to_xterm", async () => {
    const { term, write } = opened();
    const said: string[] = [];
    term.onData((data) => said.push(data));
    await write(`\x1b[?2027$p${ON}\x1b[?2027$p\x1b[?2004$p`);
    expect(said).toEqual(["\x1b[?2027;2$y", "\x1b[?2027;1$y", "\x1b[?2004;2$y"]);
  });
});
