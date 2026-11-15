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
import { attachHistory, historyCards, listenForMarks, type HistoryCard, type PaneHistory } from "./history";
import { command, numbered, prompt, session } from "./fixtures/osc133";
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
