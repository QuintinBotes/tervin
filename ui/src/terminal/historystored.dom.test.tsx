/**
 * @vitest-environment jsdom
 *
 * Spec 049: a card drawn from its Block's stored bytes. Real `Terminal`s release real OSC 133
 * bytes and parse the pages; the column and the card are the ones the pane draws. The host is
 * the one thing stubbed, at `window.__TAURI_INTERNALS__`, and it cuts pages the way
 * `Store::read_output_page` does, whose own rules `block-engine` tests.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import { Terminal } from "@xterm/xterm";
import type { BlockSummary } from "../lib/api";
import { attachHistory, bodyOf, historyCards, listenForMarks, setCurrentFind } from "./history";
import { HistoryColumn } from "./HistoryColumn";
import { cardMatches, forgetTexts, loadTexts, reveal, searchedInPart } from "./historyfind";
import { STYLED, command, numbered, prompt, session } from "./fixtures/osc133";

const internals = window as unknown as Record<string, unknown>;
const encoder = new TextEncoder();

/** What the store holds, by Block id, and the calls it was asked. */
let stored: Map<string, string>;
let asked: { cmd: string; args: Record<string, unknown> }[];
/** Lines a page holds here; the host's own is 2,000. */
let pageLines = 2_000;
let gate: Promise<void> | null = null;

function page(text: string, before: number | null): ArrayBuffer {
  const bytes = encoder.encode(text);
  const end = Math.min(before ?? bytes.length, bytes.length);
  const starts = [0];
  for (let i = 0; i < end - 1; i++) if (bytes[i] === 10) starts.push(i + 1);
  // The host judges the whole output; `block-engine` holds what makes it say this.
  const paneOnly = /\x1b\[\d*[AHJ]/.test(text);
  const start = paneOnly ? end : starts[Math.max(0, starts.length - pageLines)]!;
  const wire = new Uint8Array(24 + end - start);
  const head = new DataView(wire.buffer);
  head.setBigUint64(16, BigInt(paneOnly ? 1 : 0), true);
  head.setBigUint64(0, BigInt(start), true);
  head.setBigUint64(8, BigInt(Math.max(0, starts.indexOf(start))), true);
  wire.set(bytes.subarray(start, end), 24);
  return wire.buffer;
}

beforeAll(() => {
  const global = globalThis as unknown as Record<string, unknown>;
  if (typeof global.matchMedia !== "function") {
    global.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
  }
});

beforeEach(() => {
  stored = new Map();
  asked = [];
  pageLines = 2_000;
  gate = null;
  internals.__TAURI_INTERNALS__ = {
    transformCallback: () => 0,
    invoke: async (cmd: string, args: Record<string, unknown> = {}) => {
      if (cmd.startsWith("plugin:event|")) return 0;
      asked.push({ cmd, args });
      await gate;
      const text = stored.get(args.blockId as string);
      if (text === undefined) throw { message: `block ${String(args.blockId)} not found`, code: "error" };
      if (cmd === "block_output_page") return page(text, args.before as number | null);
      throw new Error(`unstubbed command: ${cmd}`);
    },
  };
});

afterEach(() => {
  cleanup();
  forgetTexts();
  vi.unstubAllGlobals();
  delete internals.__TAURI_INTERNALS__;
});

const text = (row: { text: string }[]) => row.map((r) => r.text).join("");
const pagesAsked = () => asked.filter((c) => c.cmd === "block_output_page").map((c) => c.args.before);

function record(id: string, command: string, extra: Partial<BlockSummary> = {}): BlockSummary {
  return {
    id,
    pane_id: "p",
    thread_id: null,
    command,
    cwd: "/",
    host: "local",
    project: null,
    started_at: "2026-12-22T10:00:00Z",
    duration_ms: 5,
    exit_code: 0,
    status: "succeeded",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: encoder.encode(stored.get(id) ?? "x").length,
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

/** Hold every answer from now until the returned function is called. */
function hold(): () => void {
  let open = () => {};
  gate = new Promise<void>((r) => (open = r));
  return () => {
    gate = null;
    open();
  };
}

let n = 0;

/** One command released in a drawn column, with the store holding what it printed. */
async function ran(cmd: string, out: string[], over: { scrollback?: number; holds?: string; record?: Partial<BlockSummary> } = {}) {
  const pane = `stored-${n++}`;
  const id = `b-${pane}`;
  stored.set(id, over.holds ?? out.map((l) => `${l}\r\n`).join(""));
  const term = new Terminal({ cols: 80, rows: 24, scrollback: over.scrollback ?? 10_000, allowProposedApi: true });
  const history = attachHistory(pane, term);
  listenForMarks(term, history);
  // The scroller the column is in the window: jsdom reads the stylesheet's `overflow` nowhere.
  render(<HistoryColumn paneId={pane} columnRef={(el) => {
    if (el) el.style.overflowY = "auto";
  }} onEscape={() => {}} />);
  await act(() => new Promise<void>((resolve) => term.write(session([{ cmd, out }]), resolve)));
  const settle = () => act(() => history.bind(0, record(id, cmd, over.record)));
  return { pane, history, settle, card: () => historyCards(pane)[0]!, lines: () => bodyOf(historyCards(pane)[0]!).map(text) };
}

const drawn = () => [...document.querySelectorAll("[data-line]")].map((l) => l.textContent);
const press = (name: string | RegExp) => act(async () => screen.getByRole("button", { name }).click());

/** `IntersectionObserver` as the window has it, driven by hand: jsdom lays nothing out. */
function observers() {
  const live = new Set<{ el: Element; margin: string; tell: (seen: boolean) => void }>();
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      mine: { el: Element; margin: string; tell: (seen: boolean) => void }[] = [];
      constructor(
        private callback: (entries: { isIntersecting: boolean }[]) => void,
        private options: { rootMargin: string },
      ) {}
      observe(el: Element) {
        const watch = { el, margin: this.options.rootMargin, tell: (seen: boolean) => this.callback([{ isIntersecting: seen }]) };
        this.mine.push(watch);
        live.add(watch);
      }
      disconnect() {
        for (const watch of this.mine) live.delete(watch);
      }
    },
  );
  return {
    crossing: (tag: string, seen: boolean) =>
      act(async () => {
        for (const watch of [...live]) if (watch.el.tagName === tag) watch.tell(seen);
      }),
  };
}

describe("spec 049: a card drawn from the store", () => {
  it("the_stored_rendering_replaces_the_snapshot_in_place", async () => {
    // bash leaves a last line with no newline in the grid, beside its next prompt, so the
    // screen's rows are one short and the store's are not.
    const { card, lines, settle } = await ran("printf", ["a", "b"], { holds: "a\r\nb\r\nno newline" });
    expect(lines()).toEqual(["% printf", "a", "b"]);
    const { key } = card();
    settle();
    await waitFor(() => expect(lines()).toEqual(["a", "b", "no newline"]));
    expect(card().key).toBe(key);
    expect(drawn()).toEqual(["a", "b", "no newline"]);
    expect(pagesAsked()).toEqual([null]);
  });

  it("a_running_command_is_not_asked_for", async () => {
    // The Block is written as it finishes, so before that the store has nothing of it.
    const { history, card } = await ran("ls", ["a"]);
    act(() => history.bind(0, record("b", "ls", { status: "running", exit_code: null })));
    expect(card().block?.command).toBe("ls");
    expect(asked).toEqual([]);
  });

  it("a_cards_text_equals_block_output_line_for_line", async () => {
    const out = Object.values(STYLED).filter((l) => l !== STYLED.progress);
    const { lines, card, settle } = await ran("styled", out);
    settle();
    await waitFor(() => expect(card().stored?.kind).toBe("pages"));
    // What `block_output` returns: the same bytes with the escape sequences off.
    expect(lines()).toEqual(["red bold green", "orange", "truecolor", "inverse", STYLED.wide, STYLED.long]);
    // And the colours, which it does not carry.
    expect(card().lines[0]![0]!.fg).toBe("#cc0000");
  });

  it("a_block_longer_than_the_scrollback_is_whole_in_its_card", async () => {
    const { lines, card, settle } = await ran("seq 100", numbered(100), { scrollback: 20 });
    expect(card().trimmed).toBe(true);
    settle();
    await waitFor(() => expect(lines()).toEqual(numbered(100)));
    expect(card().trimmed).toBe(false);
    expect(document.body.textContent).not.toContain("had left the scrollback");
  });

  it("output_that_redraws_itself_keeps_the_rows_the_screen_drew", async () => {
    // A cursor-up lands by the pane's height and the row the command began on, and the store
    // has neither.
    const { lines, card, settle } = await ran("npm i", ["one", "two\x1b[1A\x1b[2K", "three"]);
    const seen = card().lines.map(text);
    settle();
    await waitFor(() => expect(card().stored).toEqual({ kind: "screen" }));
    expect(lines()).toEqual(seen);
  });

  it("a_block_cut_at_the_capture_limit_keeps_the_screens_last_lines", async () => {
    const { lines, settle } = await ran("yes", ["the last line"], { holds: "the first line", record: { output_truncated: true } });
    settle();
    await act(() => new Promise((r) => setTimeout(r, 0)));
    // The store's end is where the capture stopped, not where the command did.
    expect(asked).toEqual([]);
    expect(lines()).toEqual(["the last line"]);
    expect(document.body.textContent).toContain("output truncated at the capture limit");
  });

  it("output_that_cannot_be_read_says_so_and_keeps_the_screens_rows", async () => {
    const { pane, lines, settle } = await ran("seq 2", numbered(2));
    stored.delete(`b-${pane}`);
    settle();
    await waitFor(() => expect(document.body.textContent).toContain(`what the screen held: block b-${pane} not found`));
    expect(lines()).toEqual(numbered(2));
    expect(pagesAsked()).toHaveLength(1);
  });

  it("command_k_while_a_page_is_read_brings_nothing_back", async () => {
    let open = () => {};
    gate = new Promise<void>((r) => (open = r));
    const { pane, history, settle } = await ran("seq 2", numbered(2));
    settle();
    act(() => history.removeCards());
    await act(async () => {
      open();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(historyCards(pane)).toEqual([]);
  });

  it("what_is_printed_between_a_commands_end_and_the_next_prompt_stays", async () => {
    // A job notice or a shell hook: the Block ended at `D`, so the store never has these rows.
    const pane = `stored-${n++}`;
    stored.set("b-out", "out\r\n");
    const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true });
    const history = attachHistory(pane, term);
    listenForMarks(term, history);
    await act(() => new Promise<void>((r) => term.write(`${prompt()}${command("make &", ["out"])}job done\r\n${prompt()}`, r)));
    act(() => history.bind(0, record("b-out", "make &")));
    await waitFor(() => expect(historyCards(pane)[0]!.stored?.kind).toBe("pages"));
    expect(historyCards(pane).map((c) => [c.source, c.lines.map(text)])).toEqual([
      [null, ["out"]],
      ["unpaired", ["job done"]],
    ]);
  });

  it("a_full_screen_block_carries_its_skipped_bytes_sentence", async () => {
    const note = "A full-screen program used this terminal. 1.2 KB of screen redraws were not captured as Block output.";
    const { settle } = await ran("vim", [], { holds: "", record: { note, output_total: 0 } });
    settle();
    expect(screen.getByRole("article").textContent).toContain(note);
  });
});

describe("spec 049: long output, a page at a time", () => {
  it("an_opened_spill_draws_pages_as_they_are_scrolled_to", async () => {
    const { crossing } = observers();
    pageLines = 40;
    const { lines, settle } = await ran("seq 100", numbered(100));
    settle();
    await waitFor(() => expect(lines()).toHaveLength(40));
    // The fold counts the lines that are not loaded with the ones that are.
    expect(document.body.textContent).toContain("Showing the last 10 of 100 lines");
    await press("Show 90 more lines");
    expect(drawn()).toEqual(numbered(100).slice(60));
    await crossing("BUTTON", true);
    await waitFor(() => expect(drawn()).toEqual(numbered(100).slice(20)));
    // The control is there for a keyboard, and says how many are left.
    await press("Show earlier lines, 20 above");
    await waitFor(() => expect(drawn()).toEqual(numbered(100)));
    expect(screen.queryByRole("button", { name: /earlier/ })).toBeNull();
    expect(pagesAsked()).toHaveLength(3);
  });

  it("a_card_far_out_of_view_keeps_only_its_folded_rows", async () => {
    const { crossing } = observers();
    pageLines = 40;
    const { lines, settle } = await ran("seq 100", numbered(100));
    settle();
    await waitFor(() => expect(lines()).toHaveLength(40));
    await press("Show 90 more lines");
    await press(/earlier/);
    await waitFor(() => expect(lines()).toHaveLength(80));
    // Hidden with the whole column, by a command that took its rows: the card stays open.
    const feed = screen.getByRole("feed");
    await crossing("ARTICLE", false);
    expect(drawn()).toHaveLength(80);
    Object.defineProperty(feed, "clientHeight", { value: 400, configurable: true });
    await crossing("ARTICLE", false);
    expect(drawn()).toEqual(numbered(100).slice(90));
    // And what was read for it is let go of, but for the page a card always holds.
    expect(lines()).toHaveLength(40);
    await press("Show 90 more lines");
    expect(drawn()).toEqual(numbered(100).slice(60));
  });

  it("a_spill_past_the_count_ceiling_names_its_size_not_a_line_count", async () => {
    const { settle } = await ran("cat big.log", numbered(60), { record: { output_total: 13_002_342 } });
    settle();
    expect(document.body.textContent).toContain("Showing the last 10 lines");
    expect(document.body.textContent).not.toContain("of 60 lines");
    // Naming the size read nothing.
    expect(asked).toEqual([]);
    await press("Show the full output (12.4 MB)");
    await waitFor(() => expect(drawn()).toEqual(numbered(60)));
    expect(screen.getByRole("button", { name: "Show fewer lines" }).getAttribute("aria-expanded")).toBe("true");
    expect(pagesAsked()).toEqual([null]);
  });

  it("a_page_that_answers_after_the_fold_let_go_of_the_one_below_it_leaves_no_gap", async () => {
    pageLines = 40;
    const { pane, history, card, lines, settle } = await ran("seq 120", numbered(120));
    settle();
    await waitFor(() => expect(lines()).toHaveLength(40));
    const { key } = card();
    await act(() => history.readPage(key));
    expect(lines()).toHaveLength(80);
    const late = hold();
    const reading = history.readPage(key);
    act(() => history.releasePages(key));
    await act(async () => {
      late();
      await reading;
    });
    expect(historyCards(pane)[0]!.stored).toMatchObject({ above: 80 });
    expect(lines()).toEqual(numbered(120).slice(80));
    // And the lines let go of can be asked for again.
    await act(() => history.readPage(key));
    expect(lines()).toEqual(numbered(120).slice(40));
  });

  it("a_page_asked_for_by_a_closed_pane_is_not_drawn_in_the_one_that_took_its_id", async () => {
    const late = hold();
    const first = await ran("old", ["OLD"]);
    first.settle();
    act(() => first.history.dispose());
    const term = new Terminal({ cols: 80, rows: 24, allowProposedApi: true });
    const history = attachHistory(first.pane, term);
    listenForMarks(term, history);
    await act(() => new Promise<void>((r) => term.write(session([{ cmd: "new", out: ["NEW"] }]), r)));
    act(() => history.bind(0, record("b-new", "new", { status: "running" })));
    await act(async () => {
      late();
      await new Promise((r) => setTimeout(r, 20));
    });
    expect(historyCards(first.pane)[0]!.lines.map(text)).toEqual(["NEW"]);
    expect(historyCards(first.pane)[0]!.stored).toBeNull();
  });
});

describe("spec 049: find in lines that are not loaded", () => {
  it("find_reaches_a_card_whose_rows_are_not_loaded_through_the_store", async () => {
    pageLines = 40;
    const out = numbered(200).map((l) => (l === "5" || l === "190" ? `needle ${l}` : l));
    const { pane, lines, settle } = await ran("npm test", out);
    settle();
    await waitFor(() => expect(lines()).toHaveLength(40));
    // Before the text is read the find has one match, and says it did not look at everything.
    expect(cardMatches(historyCards(pane), "needle", {}).map((m) => m.line)).toEqual([189]);
    expect(historyCards(pane).filter(searchedInPart)).toHaveLength(1);
    expect(await loadTexts(pane)).toBe(true);
    const matches = cardMatches(historyCards(pane), "needle", {});
    expect(matches.map((m) => m.line)).toEqual([4, 189]);
    expect(historyCards(pane).filter(searchedInPart)).toEqual([]);
    // Stepping to the first one reads the pages down to it, and the card opens on it.
    await act(async () => {
      setCurrentFind(pane, matches[0]!);
      await reveal(pane, matches[0]!);
    });
    expect(document.querySelector('[data-match="current"]')?.textContent).toBe("needle 5");
    // The same match by the same number, now that its line is loaded.
    expect(cardMatches(historyCards(pane), "needle", {}).map((m) => m.line)).toEqual([4, 189]);
  });

  it("output_too_long_to_search_is_said_to_be_searched_in_part", async () => {
    pageLines = 40;
    const { pane, settle } = await ran("cat big.log", numbered(100), { record: { output_total: 13_002_342 } });
    settle();
    // Not read yet, and every line the screen had is searched.
    expect(historyCards(pane).filter(searchedInPart)).toEqual([]);
    await press(/full output/);
    await waitFor(() => expect(drawn()).toHaveLength(40));
    const before = asked.length;
    expect(await loadTexts(pane)).toBe(false);
    expect(historyCards(pane).filter(searchedInPart)).toHaveLength(1);
    expect(asked).toHaveLength(before);
  });

  it("a_line_not_loaded_is_searched_as_the_terminal_draws_it", async () => {
    pageLines = 40;
    const { pane, lines, settle } = await ran("make", ["abcde\rX", ...numbered(60)]);
    settle();
    await waitFor(() => expect(lines()).toHaveLength(40));
    await loadTexts(pane);
    // A return moves the cursor and erases nothing.
    expect(cardMatches(historyCards(pane), "Xbcde", {}).map((m) => m.line)).toEqual([0]);
    expect(cardMatches(historyCards(pane), "abcde", {})).toEqual([]);
  });

  it("a_match_found_before_the_first_page_arrived_is_still_drawn_after_it", async () => {
    pageLines = 40;
    const { pane, settle } = await ran("npm test", ["needle", ...numbered(60)]);
    const late = hold();
    settle();
    const [match] = cardMatches(historyCards(pane), "needle", {});
    expect(match).toMatchObject({ line: 0 });
    act(() => setCurrentFind(pane, match!));
    const [shown, texts] = [reveal(pane, match!), loadTexts(pane)];
    await act(async () => {
      late();
      await shown;
    });
    expect(document.querySelector('[data-match="current"]')?.textContent).toBe("needle");
    // The bar counts again, over what the store has rather than what the screen had.
    expect(await texts).toBe(true);
  });
});
