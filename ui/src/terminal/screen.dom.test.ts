/**
 * @vitest-environment jsdom
 *
 * What a person attaches when they let an agent read a pane's screen (spec 040 T028).
 *
 * The agent is to see what the person sees, so each case is a real xterm fed real bytes and
 * read back through `captureScreen`: a wide character comes out once, a row xterm wrapped is
 * one line again, the alternate screen is what a full-screen program drew, and the scrollback
 * above the screen is never in it.
 */

import { beforeAll, expect, it } from "vitest";
import { Terminal } from "@xterm/xterm";
import { captureScreen } from "./screen";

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

function terminal(cols = 10, rows = 4): Terminal {
  const term = new Terminal({ cols, rows, scrollback: 100, allowProposedApi: true });
  const host = document.createElement("div");
  document.body.appendChild(host);
  term.open(host);
  return term;
}

function write(term: Terminal, text: string): Promise<void> {
  return new Promise((done) => term.write(text, () => done()));
}

it("a_wide_character_is_read_once_and_a_wrapped_row_is_one_line", async () => {
  const term = terminal();
  // Twelve cells of text on a ten-cell row: xterm wraps the last two onto the next row.
  await write(term, "漢字 abcdefgh\r\nnext");
  const screen = captureScreen(term);
  expect(screen.lines).toEqual(["漢字 abcdefgh", "next"]);
  expect(screen).toMatchObject({ cols: 10, rows: 4, alternate: false });
});

it("a_wide_character_that_did_not_fit_at_the_edge_leaves_no_space_in_the_line", async () => {
  const term = terminal();
  // Nine cells, then a wide character with one cell left: xterm moves it to the next row.
  await write(term, "abcdefghi漢x");
  expect(captureScreen(term).lines).toEqual(["abcdefghi漢x"]);
});

it("the_alternate_screen_is_what_a_full_screen_program_drew", async () => {
  const term = terminal();
  await write(term, "$ vim\r\n");
  await write(term, "\x1b[?1049h\x1b[H~ editing");
  const screen = captureScreen(term);
  expect(screen.alternate).toBe(true);
  expect(screen.lines).toEqual(["~ editing"]);
});

it("the_scrollback_above_the_screen_is_never_in_it", async () => {
  const term = terminal();
  await write(term, "one\r\ntwo\r\nthree\r\nfour\r\nfive\r\nsix");
  // Scrolled up, the person is reading history; the screen is still the live one.
  term.scrollToTop();
  expect(captureScreen(term).lines).toEqual(["three", "four", "five", "six"]);
});

it("blank_cells_a_program_left_before_a_wrap_are_kept", async () => {
  const term = terminal();
  // The cursor moved to column 10 and erased text: both leave blank cells the person sees.
  await write(term, "abc\x1b[10G漢x");
  await write(term, "\r\nabcdefghijklm\x1b[3;7H\x1b[K");
  expect(captureScreen(term).lines).toEqual(["abc      漢x", "abcdef    klm"]);
});
