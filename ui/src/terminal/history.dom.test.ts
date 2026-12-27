/**
 * @vitest-environment jsdom
 *
 * Spec 049, US1 and US4: finished commands leave the grid as cards, and no row leaves the grid
 * without a card holding it. Real `Terminal`s parse real OSC 133 bytes: the recorded zsh
 * session (`fixtures/zsh-session.bin`) where a real shell's shape matters, and the hand-built
 * streams in `fixtures/osc133.ts` for the shapes it does not have.
 */

import { existsSync, readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { Terminal } from "@xterm/xterm";
import type { BlockSummary } from "../lib/api";
import { attachHistory, clearGrid, historyCards, listenForMarks, type HistoryCard, type PaneHistory } from "./history";
import { command, numbered, OSC, prompt, session } from "./fixtures/osc133";
import type { CardRow } from "./wellc";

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

const text = (row: CardRow) => row.map((r) => r.text).join("");
const lines = (card: HistoryCard | undefined) => (card?.lines ?? []).map(text);

function write(term: Terminal, data: Uint8Array | string): Promise<void> {
  return new Promise((resolve) => term.write(data, resolve));
}

/** Rows `[0, to)` as logical lines, from xterm's own string form. */
function bufferText(term: Terminal, to: number): string[] {
  const buffer = term.buffer.active;
  const out: string[] = [];
  for (let y = 0; y < to; y++) {
    const line = buffer.getLine(y);
    if (!line) break;
    const continues = y + 1 < to && buffer.getLine(y + 1)?.isWrapped === true;
    const s = line.translateToString(!continues);
    if (line.isWrapped && out.length > 0) out[out.length - 1] += s;
    else out.push(s);
  }
  return out;
}

let panes = 0;

/** A pane's history over a real terminal, with every clear checked against the cards. */
function pane(scrollback = 1000) {
  const term = new Terminal({ cols: 80, rows: 24, scrollback, allowProposedApi: true });
  const id = `pane-${panes++}`;
  const clears: { dropped: string[]; carded: string[] }[] = [];
  let seen = 0;
  const history: PaneHistory = attachHistory(id, term, () => {
    // At the clear: every row it is about to drop, against what the cards published since.
    const all = historyCards(id);
    clears.push({
      dropped: bufferText(term, term.buffer.active.baseY + term.buffer.active.cursorY),
      carded: all.slice(seen).flatMap((c) => [...c.prompt, ...c.lines].map(text)),
    });
    seen = all.length;
    term.clear();
  });
  listenForMarks(term, history);
  return { term, history, clears, cards: () => historyCards(id) };
}

const grid = (term: Terminal) => bufferText(term, term.buffer.active.baseY + term.buffer.active.cursorY + 1);

function record(id: string, cmd: string, extra: Partial<BlockSummary> = {}): BlockSummary {
  return {
    id,
    pane_id: "p",
    thread_id: null,
    command: cmd,
    cwd: "/",
    host: "local",
    project: null,
    started_at: "2026-11-15T10:00:00Z",
    duration_ms: null,
    exit_code: null,
    status: "running",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 0,
    output_truncated: false,
    git_branch: null,
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "",
    ...extra,
  };
}

describe("spec 049: a finished command is a card", () => {
  it("a_finished_command_becomes_a_card_above_the_grid", async () => {
    const { term, cards } = pane();
    await write(term, session([{ cmd: "seq 30", out: numbered(30) }]));
    expect(cards()).toHaveLength(1);
    expect(lines(cards()[0])).toEqual(numbered(30));
    expect(cards()[0]?.prompt.map(text)).toEqual(["% seq 30"]);
    // The grid holds the new prompt and nothing above it.
    expect(term.buffer.active.baseY).toBe(0);
    expect(grid(term)).toEqual(["% "]);
  });

  it("no_row_leaves_the_grid_without_a_card_holding_it", async () => {
    // The real shell's bytes, ten commands and vim among them.
    const real = pane();
    await write(real.term, SESSION);
    expect(real.clears.length).toBe(10);
    for (const c of real.clears) expect(c.carded).toEqual(c.dropped);

    // And a replay big enough to take the sliced read, which must keep the same order.
    const big = pane(20_000);
    let replay = "";
    for (let i = 1; i <= 3_000; i++) replay += `\x1b[3${i % 8}mreplayed\x1b[0m row ${i}\r\n`;
    big.history.suspend();
    await write(big.term, replay);
    big.history.resume("replay");
    await write(big.term, session([{ cmd: "true", out: [] }]));
    expect(big.clears.length).toBe(2);
    for (const c of big.clears) expect(c.carded).toEqual(c.dropped);
    expect(big.clears[0]?.dropped.length).toBe(3_000);
  });

  it("rows_no_block_owns_become_one_card_naming_their_source", async () => {
    const before = pane();
    await write(before.term, "Last login: Sun Nov 15 on ttys001\r\n" + session([{ cmd: "true", out: [] }]));
    expect(before.cards()[0]?.source).toBe("before");
    expect(lines(before.cards()[0])).toEqual(["Last login: Sun Nov 15 on ttys001"]);

    const restored = pane();
    restored.history.markSource("restore");
    await write(restored.term, "old output 1\r\nold output 2\r\n" + prompt());
    expect(restored.cards().map((c) => c.source)).toEqual(["restore"]);
    expect(lines(restored.cards()[0])).toEqual(["old output 1", "old output 2"]);

    // A replay's own marks have no events coming, so they make one card and not many.
    const replayed = pane();
    replayed.history.suspend();
    await write(replayed.term, session([{ cmd: "ls", out: ["a", "b"] }]));
    replayed.history.resume("replay");
    await write(replayed.term, command("pwd", ["/"]) + prompt());
    expect(replayed.cards().map((c) => c.source)).toEqual(["replay", null]);
    // The prompt `pwd` was typed at is the replay's own last row, so the replay holds it.
    expect(lines(replayed.cards()[0])).toEqual(["% ls", "a", "b", "% pwd"]);
    expect(lines(replayed.cards()[1])).toEqual(["/"]);
  });

  it("a_pane_without_prompt_marks_releases_nothing", async () => {
    const { term, cards, clears } = pane();
    await write(term, "$ seq 3\r\n1\r\n2\r\n3\r\n$ ");
    expect(cards()).toHaveLength(0);
    expect(clears).toHaveLength(0);
    expect(grid(term)).toEqual(["$ seq 3", "1", "2", "3", "$ "]);
  });

  it("a_running_command_is_drawn_by_form_a_and_is_not_dom", async () => {
    const { term, cards } = pane();
    await write(term, prompt() + command("npm run dev", ["ready in 412 ms"], null));
    expect(cards()).toHaveLength(0);
    expect(grid(term)).toEqual(["% npm run dev", "ready in 412 ms", ""]);
  });

  it("a_prompt_mark_with_a_command_open_releases_that_command", async () => {
    // No `D`: the shell drew its next prompt over a command it never closed.
    const { term, cards } = pane();
    await write(term, prompt() + command("sleep 1", ["partial"], null) + prompt());
    expect(cards()).toHaveLength(1);
    expect(cards()[0]?.ordinal).toBe(0);
    expect(lines(cards()[0])).toEqual(["partial"]);
  });

  it("two_prompt_marks_with_nothing_between_draw_no_card", async () => {
    const { term, cards } = pane();
    await write(term, prompt() + "\r\n" + prompt() + "\r\n" + prompt());
    expect(cards()).toHaveLength(0);
    // The empty prompts are kept by the next command's card as its prompt rows.
    await write(term, command("true", []) + prompt());
    expect(cards()).toHaveLength(1);
    expect(cards()[0]?.prompt.map(text)).toEqual(["% ", "% ", "% true"]);
  });

  it("a_record_that_arrives_after_the_release_is_drawn_on_its_card_and_one_before_it_too", async () => {
    const { term, history, cards } = pane();
    history.bind(0, record("b0", "seq 2"));
    await write(term, session([{ cmd: "seq 2", out: numbered(2) }, { cmd: "seq 3", out: numbered(3) }]));
    expect(cards()[0]?.block?.command).toBe("seq 2");
    expect(cards()[1]?.block).toBeNull();
    history.bind(1, record("b1", "seq 3"));
    history.finish(record("b1", "seq 3", { status: "succeeded", exit_code: 0, duration_ms: 12 }));
    expect(cards()[1]?.block?.exit_code).toBe(0);
    expect(cards()[1]?.key).toBe("o1");
  });

  it("a_release_never_runs_on_the_alternate_screen", async () => {
    const { term, cards } = pane();
    await write(term, prompt() + command("vim", [], null) + "\x1b[?1049h" + prompt());
    expect(cards()).toHaveLength(0);
    await write(term, "\x1b[?1049l\x1b]133;D;0\x07" + prompt());
    expect(cards()).toHaveLength(1);
  });
});

describe("spec 049: every transition keeps the history true", () => {
  it("clear_scrolls_the_cards_out_of_view_and_keeps_them", async () => {
    const { term, cards } = pane();
    const id = `pane-${panes - 1}`;
    await write(term, session([{ cmd: "seq 2", out: numbered(2) }]));
    // `clear` as zsh runs it: home, erase the screen and the scrollback.
    await write(term, command("clear", ["\x1b[H\x1b[2J\x1b[3J"]) + prompt());
    // `clear` erased its own echo, so its card's prompt row is blank: its header takes the
    // command from the record.
    expect(cards().map((c) => c.prompt.map(text).join(""))).toEqual(["% seq 2", ""]);
    // Nothing was deleted; the column is told where the clear fell.
    const { clearedAfter } = await import("./history");
    expect(clearedAfter(id)).toBe(cards()[0]!.key);
  });

  it("command_k_removes_the_panes_cards_and_history_keeps_the_blocks", async () => {
    const { term, history, cards } = pane();
    history.bind(0, record("b0", "seq 2"));
    await write(term, session([{ cmd: "seq 2", out: numbered(2) }]));
    expect(cards()).toHaveLength(1);
    history.removeCards();
    expect(cards()).toEqual([]);
    // The pane's cards are a view; the Block is the store's, and nothing here writes to it.
    // `clearPane` (⌘K) calls this and `term.clear()`, and no IPC call deletes a Block.
  });

  it("a_resize_rewraps_cards_without_reading_anything", async () => {
    const { term, cards } = pane();
    await write(term, session([{ cmd: "printf long", out: ["y".repeat(200)] }]));
    const before = cards();
    term.resize(40, 24);
    await write(term, "");
    // The same cards, the same object: a card is logical lines, and CSS wraps them.
    expect(cards()).toBe(before);
    expect(lines(cards()[0])).toEqual(["y".repeat(200)]);
  });

  it("a_height_only_resize_mid_release_still_cards_every_row_the_clear_drops", async () => {
    // A full buffer, so a shorter grid holds fewer rows and xterm trims its top: every row left
    // moves up, and the width never changes. The sliced read must take its rows from where they
    // are after the move, so the clear drops only rows a card holds.
    const { term, clears } = pane(3_000);
    let out = "";
    for (let i = 1; i <= 4_000; i++) out += `row ${i}\r\n`;
    const done = write(term, out + prompt());
    // The parse reaches the mark in one turn and the read takes a slice a turn after it.
    for (let turn = 0; turn < 100 && term.buffer.active.baseY === 0; turn++) {
      await new Promise((r) => setTimeout(r, 0));
    }
    term.resize(80, 12);
    await done;
    expect(clears).toHaveLength(1);
    expect(clears[0]?.carded).toEqual(clears[0]?.dropped);
    expect(clears[0]?.carded.at(-1)).toBe("row 4000");
  });

  it("a_width_resize_mid_release_still_cards_every_row_the_clear_drops", async () => {
    // Lines that wrap, so a narrower grid reflows them onto more rows and every row below moves.
    const { term, clears } = pane(3_000);
    let out = "";
    for (let i = 1; i <= 1_500; i++) out += `${"w".repeat(100)} ${i}\r\n`;
    const done = write(term, out + prompt());
    for (let turn = 0; turn < 100 && term.buffer.active.baseY === 0; turn++) {
      await new Promise((r) => setTimeout(r, 0));
    }
    term.resize(40, 24);
    await done;
    expect(clears).toHaveLength(1);
    expect(clears[0]?.carded).toEqual(clears[0]?.dropped);
    expect(clears[0]?.carded.at(-1)).toBe(`${"w".repeat(100)} 1500`);
  });

  it("a_block_longer_than_the_scrollback_says_its_head_was_trimmed", async () => {
    // A scrollback of 20 rows and 100 lines of output: the grid has already let the prompt
    // row go when the next prompt releases the command. The card holds what is left and says
    // so; the whole output is the store's (spec 049 T013, under review).
    const { term, cards } = pane(20);
    await write(term, session([{ cmd: "seq 100", out: numbered(100) }]));
    expect(cards()[0]?.trimmed).toBe(true);
    expect(lines(cards()[0]).at(-1)).toBe("100");
  });

  it("rows_a_command_left_below_the_cursor_are_on_its_card", async () => {
    // `docker compose` ends like this: the rows are drawn, then the cursor goes back up.
    const { term, cards } = pane();
    await write(term, `${prompt()}up\r\n${OSC("C")}one\r\nTWO\r\n\x1b[2A${OSC("D;0")}${prompt()}`);
    expect(cards()).toHaveLength(1);
    expect(lines(cards()[0])).toEqual(["one", "TWO"]);

    // The same past one slice, which reads the rows over several turns.
    const big = pane(5_000);
    await write(big.term, `${prompt()}up\r\n${OSC("C")}${numbered(900).join("\r\n")}\r\n\x1b[3A${OSC("D;0")}${prompt()}`);
    expect(lines(big.cards()[0])).toEqual(numbered(900));
  });

  it("rows_that_were_below_the_cursor_before_a_command_are_not_called_its_output", async () => {
    // The first command homes the cursor over its own rows, where `clear` drops nothing.
    const { term, cards } = pane();
    await write(term, `${prompt()}home\r\n${OSC("C")}one\r\ntwo\r\nthree\r\nfour\x1b[H${OSC("D;0")}${prompt()}`);
    await write(term, `true\x1b[K\r\n${OSC("C")}${OSC("D;0")}${prompt()}`);
    const [, second, rest] = cards();
    expect(second?.ordinal).toBe(1);
    expect(lines(second)).toEqual([]);
    expect(rest?.source).toBe("unpaired");
    expect(lines(rest)).toEqual(["one", "two", "three", "four"]);
  });

  it("a_restored_pane_draws_its_history_once", async () => {
    const { cardsAsAnsi } = await import("./historyansi");
    const first = pane();
    first.history.bind(0, record("b0", "seq 3"));
    await write(first.term, "\x1b[31mred\x1b[0m before\r\n" + session([{ cmd: "seq 3", out: numbered(3) }]));
    const saved = cardsAsAnsi(first.cards(), 2000);

    // What `restoreScrollback` writes into a new pane, then the new shell's first prompt.
    const second = pane();
    second.history.markSource("restore");
    await write(second.term, saved + prompt());
    expect(second.cards()).toHaveLength(1);
    expect(second.cards()[0]?.source).toBe("restore");
    expect(lines(second.cards()[0])).toEqual(["red before", "$ seq 3", "1", "2", "3"]);
    // Its colour came back with it, and the grid holds the prompt alone: drawn once.
    expect(second.cards()[0]?.lines[0]?.[0]?.fg).toBe(first.cards()[0]?.lines[0]?.[0]?.fg);
    expect(grid(second.term)).toEqual(["% "]);
  });
});

describe("the rows a clear leaves behind in xterm (#927)", () => {
  /** Every line xterm still holds, the ones past the end of the buffer included. */
  const held = (term: Terminal) =>
    (
      term as unknown as { _core: { buffer: { lines: { _array: unknown[] } } } }
    )._core.buffer.lines._array.filter(Boolean).length;

  it("a_finished_commands_rows_are_let_go_of_and_a_running_ones_are_all_kept", async () => {
    const term = new Terminal({ cols: 80, rows: 24, scrollback: 1000, allowProposedApi: true });
    const id = `pane-${panes++}`;
    listenForMarks(term, attachHistory(id, term));
    await write(term, prompt() + command("seq 3000", numbered(3000), null));
    expect(held(term)).toBe(1024);
    expect(term.buffer.active.length).toBe(1024);
    await write(term, "\x1b]133;D;0\x07" + prompt());
    expect(historyCards(id)).toHaveLength(1);
    expect(held(term)).toBe(24);
    // And the scrollback is still the size it was set to, for the next command.
    expect(term.options.scrollback).toBe(1000);
    await write(term, command("seq 3000", numbered(3000), null));
    expect(term.buffer.active.length).toBe(1024);
    expect(term.buffer.active.getLine(1022)?.translateToString(true)).toBe(numbered(3000).at(-1));
  });

  it("nothing_a_plain_clear_leaves_is_different_after_it", async () => {
    const after = async (clear: (term: Terminal) => void) => {
      const term = new Terminal({ cols: 80, rows: 24, scrollback: 50, allowProposedApi: true });
      // A scroll region below a kept first row, as a program with a status line sets.
      await write(term, numbered(200).join("\r\n") + "\x1b[2;20r\x1b[24;1Hat the prompt");
      clear(term);
      const marker = term.registerMarker(0)!;
      const left = { cursor: [term.buffer.active.cursorX, term.buffer.active.cursorY], view: term.buffer.active.viewportY };
      await write(term, "\x1b[20;1H" + ["a", "b", "c"].join("\r\n"));
      const rows = bufferText(term, term.buffer.active.length);
      return { ...left, rows, marked: marker.line, scrollback: term.options.scrollback };
    };
    expect(await after(clearGrid)).toEqual(await after((term) => term.clear()));
  });

  it("clearing_a_full_screen_programs_grid_does_not_touch_the_scrollback_under_it", async () => {
    const term = new Terminal({ cols: 80, rows: 24, scrollback: 50, allowProposedApi: true });
    await write(term, numbered(200).join("\r\n") + "\x1b[?1049h\x1b[5;1Hin vim");
    clearGrid(term);
    await write(term, "\x1b[?1049l");
    expect(term.buffer.active.length).toBe(74);
    expect(term.buffer.active.getLine(73)?.translateToString(true)).toBe(numbered(200).at(-1));
  });
});
