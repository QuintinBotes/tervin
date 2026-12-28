/**
 * @vitest-environment jsdom
 *
 * Universal search over live scrollback: the one source that cannot come from the host.
 *
 * A pane's buffer lives inside its xterm instance and never enters React state or crosses
 * IPC — that is a load-bearing invariant, not an implementation detail — so searching
 * across panes has to happen in the renderer, over the pane registry itself. Which means
 * this file has to drive real terminals: two of them, in one tab, each holding different
 * output, printed the way a PTY prints it. Nothing about the claims below survives being
 * made against a fake buffer.
 *
 * Four claims, and the second is the design decision worth the most:
 *
 * - **A line in a pane nobody is looking at is found.** That is the whole feature. ⌘F
 *   searches the pane in front of you; this searches all of them, and the row says which
 *   one it came from.
 * - **Searching moves nothing.** `SearchAddon` was deliberately not reused, because
 *   `findNext` is a per-pane cursor: it scrolls the viewport onto the match and paints a
 *   selection over it. Run across every pane that would scroll panes nobody asked about
 *   and leave selections behind in them — a read that edits. Asserted on both panes, one
 *   of them deliberately scrolled up first so there is a position on record to compare
 *   against.
 * - **One noisy pane cannot fill the list.** A pane can be a single command's output and
 *   nothing else, and without a bound per pane its matches are the whole answer.
 * - **A pane that has been closed is skipped rather than thrown over.** The pane is
 *   really closed here: its component unmounts, which disposes its terminal.
 *
 * Everything is real except the Tauri boundary: the real overlay inside the real `App`,
 * two real `Terminal`s, the real store, the real keymap. `api.ptySpawn` hands back the
 * `onOutput` callback so output can be printed into a chosen pane, and `api.searchAll`
 * answers with every host source empty — this file is about the group the host has no
 * part in, and a host row would only change which flat index a keystroke lands on.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  type RenderResult,
} from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  noTextMatches,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace, type Pane } from "../lib/store";
import {
  backendPaneId,
  paneObservability,
  paneTerminal,
  selectionInPane,
  serialisePane,
} from "./TerminalPane";
import { SCROLLBACK_ROWS_PER_PANE } from "./UniversalSearch";
import { revealTerminalHit, searchTerminals } from "./terminalsearch";
import { session } from "../terminal/fixtures/osc133";
import { historyCards, paneHistory } from "../terminal/history";
import { fromItsShell } from "../signedmarks.harness";

/** The word that is looked for, and that nothing a shell prints would produce by itself. */
const NEEDLE = "quokka";

/** Whatever each pane last handed `ptySpawn` to deliver its output through. */
const feeds = new Map<string, (bytes: Uint8Array) => void>();

/** The pane the workspace opens with, and the one split off beside it. */
const SECOND: Pane = {
  id: "pane_build",
  // Different from the first pane's, so a row's hint names one pane rather than a pair
  // of panes that read identically.
  title: "Build",
  cwd: "/work/tervin",
  threadId: null,
  exited: false,
  exitCode: null,
  bell: false,
};

/** Every host source read in full and nothing in any of them. */
function noHostMatches(): api.SearchResults {
  return {
    hits: [],
    sources: [
      { source: "blocks", matches: 0, unavailable: null, partial: null },
      { source: "prompts", matches: 0, unavailable: null, partial: null },
      { source: "files", matches: 0, unavailable: null, partial: null },
      { source: "commits", matches: 0, unavailable: null, partial: null },
      {
        source: "sessions",
        matches: 0,
        unavailable: "Tervin keeps no session records, so there is nothing to search.",
        partial: null,
      },
    ],
  };
}

/**
 * The grid width every pane here has.
 *
 * xterm's own default, and it stays that: `safeFit` declines to resize a host measuring
 * zero, and jsdom performs no layout, so nothing ever remeasures the grid. The same
 * assumption `terminal-scroll.dom.test.tsx` makes about the row count, for the same
 * reason.
 */
const COLUMNS = 80;

/** Numbered lines, so a buffer's contents say where in the stream they came from. */
function lines(from: number, count: number): string {
  let out = "";
  for (let i = 0; i < count; i++) out += `line ${from + i}\r\n`;
  return out;
}

/**
 * Mount the workspace and wait until its pane can actually print.
 *
 * Not "the spawn was called": until the backend id lands there is no feed to write
 * through, and a claim about what a search found would be made against an empty terminal.
 */
async function openWorkspace(): Promise<RenderResult> {
  const view = await mountApp();
  const paneId = useWorkspace.getState().tabs[0]?.activePaneId;
  if (!paneId) throw new Error("the workspace opened with no pane in it");
  await waitFor(() => expect(paneObservability(paneId)).toEqual({ kind: "observed" }));
  return view;
}

/** Split the first pane, and hand back both pane ids once both have a session. */
async function twoPanes(): Promise<[string, string]> {
  const first = useWorkspace.getState().tabs[0]?.activePaneId;
  if (!first) throw new Error("there is no pane to split");
  await act(async () => useWorkspace.getState().splitFocusedPane("row", SECOND));
  await waitFor(() => expect(paneObservability(SECOND.id)).toEqual({ kind: "observed" }));
  return [first, SECOND.id];
}

/** Give the keyboard to a pane, which is what makes the *other* pane the unwatched one. */
async function focus(paneId: string): Promise<void> {
  await act(async () => useWorkspace.getState().setActivePane(paneId));
}

/** Print into one pane the way its PTY does, and wait for the parser to catch up. */
async function print(paneId: string, text: string, lastLine: string): Promise<void> {
  const backend = backendPaneId(paneId);
  if (!backend) throw new Error(`pane ${paneId} has no session, so nothing can print in it`);
  const write = feeds.get(backend);
  if (!write) throw new Error(`pane ${paneId} never handed over an output channel`);
  act(() => write(new TextEncoder().encode(text)));
  await waitFor(() => expect(serialisePane(paneId)).toContain(lastLine));
}

/** Open the overlay the way the chord does, from inside a pane. */
function openSearch(view: RenderResult): void {
  const input = view.container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal to open it from");
  pressKey(input, "f", { meta: true, shift: true });
}

/**
 * Type a query and wait for the answer to it.
 *
 * Waits on the footer rather than on a count, so the wait is not the assertion: while a
 * query is in flight the rows on screen are still the previous one's, and a test that
 * read them then would be reading the answer to a different question.
 */
async function search(view: RenderResult, query: string): Promise<void> {
  fireEvent.change(view.getByTestId("universal-search-input"), { target: { value: query } });
  await waitFor(() => expect(view.queryByText("Searching…")).toBeNull());
  if (view.queryByTestId("universal-search-group-scrollback") === null) {
    throw new Error("the search settled without drawing a Scrollback group at all");
  }
}

/** The lines drawn under the Scrollback heading, read out of that group's own container. */
function foundLines(view: RenderResult): string[] {
  const group = view.getByTestId("universal-search-group-scrollback");
  return [...group.querySelectorAll("[data-testid='universal-search-result']")].map(
    (row) => row.querySelector("span")?.textContent ?? "",
  );
}

/** What each of those rows says about where its line came from. */
function foundIn(view: RenderResult): string[] {
  const group = view.getByTestId("universal-search-group-scrollback");
  return [...group.querySelectorAll("[data-testid='universal-search-result']")].map(
    (row) => row.querySelectorAll("span")[1]?.textContent ?? "",
  );
}

/** What the Scrollback heading says beside its name. */
function countLabel(view: RenderResult): string {
  return view.getByTestId("universal-search-count-scrollback").textContent ?? "";
}

/** One pane's leaf in the tree, which is what scopes a query to that pane. */
function leafOf(view: RenderResult, paneId: string): Element {
  const leaf = view.container.querySelector(`[data-pane="${paneId}"]`);
  if (!leaf) throw new Error(`no pane ${paneId} is on screen`);
  return leaf;
}

/** Scroll one pane up a page at a time, as Shift-PageUp does. */
function pageUp(view: RenderResult, paneId: string, times = 1): void {
  const textarea = leafOf(view, paneId).querySelector("textarea");
  if (!textarea) throw new Error(`pane ${paneId} has no terminal to scroll`);
  for (let i = 0; i < times; i++) {
    fireEvent.keyDown(textarea, { key: "PageUp", keyCode: 33, shiftKey: true });
  }
}

/**
 * How far behind the live end one pane's viewport is, as its own strip reports it.
 *
 * Null when there is no strip, which is the pane sitting at the bottom — the state a
 * viewport that jumped to a match would have left. Read off the strip rather than out of
 * the terminal, because the strip is what a user reads.
 */
function behind(view: RenderResult, paneId: string): number | null {
  const strip = leafOf(view, paneId).querySelector('[data-testid="scroll-behind"]');
  if (!strip) return null;
  const match = /^(\d+) lines? below$/.exec(strip.textContent ?? "");
  if (!match) throw new Error(`the strip says something unreadable: ${strip.textContent}`);
  return Number(match[1]);
}

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that nothing collapses; width is not this file's question.
  setWindowWidth(1400);
  // jsdom implements neither, and xterm calls the first when a pane takes focus.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  resetWorkspace();
  feeds.clear();
  let spawned = 0;
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    // A distinct session per pane, which is what makes a feed addressable: `writeToPane`
    // and this file both go through the id the host handed back.
    const paneId = `backend_${++spawned}`;
    feeds.set(paneId, onOutput);
    return { pane_id: paneId, shell: "zsh", integration_installed: true, integration_note: null };
  });
  vi.spyOn(api, "textSearch").mockImplementation(noTextMatches);
  vi.spyOn(api, "searchAll").mockResolvedValue(noHostMatches());
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockReturnValue(undefined);
  vi.spyOn(api, "on").mockResolvedValue(() => {});
});

// `App` listens on `window` with capture, so an instance left mounted would keep
// answering after its test finished.
//
// The store is emptied *before* the tree comes down, and that ordering is load-bearing
// here in a way it is not in the other files. `lib/panemove.ts` reads a pane still in the
// store when its component unmounts as a pane being moved rather than closed, and
// deliberately keeps its terminal — which is what makes splitting a pane survivable. A
// whole-app `cleanup()` with the store still populated hits that path for every pane, so
// their terminals would stay in the registry and the next test's search would find them.
// Removing the records first is what `removePane` and `closeTab` do for the same reason.
afterEach(() => {
  act(() => resetWorkspace());
  cleanup();
  vi.restoreAllMocks();
});

describe("searching every pane's scrollback at once", () => {
  it("text_only_in_a_second_pane_is_found_from_the_search_overlay", async () => {
    const view = await openWorkspace();
    const [first, second] = await twoPanes();
    // The keyboard is on the first pane, so the pane holding the word is the one nobody
    // is typing into — which is the case ⌘F cannot answer at all.
    await focus(first);
    await print(first, "alpha bravo charlie\r\n", "charlie");
    await print(second, `the ${NEEDLE} is in the other pane\r\n`, NEEDLE);

    openSearch(view);
    await search(view, NEEDLE);

    expect(foundLines(view)).toEqual([`the ${NEEDLE} is in the other pane`]);
    // Named by the tab it is in and the pane's own title, which is what tells one half of
    // a split from the other.
    expect(foundIn(view)).toEqual(["Shell, tervin · Build"]);
    expect(countLabel(view)).toBe("1 match");

    // The group says what it is: not the pane in front of you, all of them. The bound is
    // stated too, so a count of one is not read as a count of everything there is.
    const group = view.getByTestId("universal-search-group-scrollback");
    expect(group.querySelector("[data-slot=search-group-heading]")?.textContent).toBe("Scrollback across panes");
    const bound = view.getByTestId("universal-search-partial-scrollback").textContent ?? "";
    expect(bound).toContain("2 panes searched");
    expect(bound).toContain(`at most ${SCROLLBACK_ROWS_PER_PANE} matching lines`);

    // And finding it did not move the keyboard. Opening the row is what does that.
    expect(useWorkspace.getState().tabs[0]!.activePaneId).toBe(first);
  });

  it("searching_across_panes_does_not_move_any_panes_viewport_or_selection", async () => {
    const view = await openWorkspace();
    const [first, second] = await twoPanes();
    // The word is at the very top of both buffers and three hundred lines below it, so a
    // per-pane cursor looking for it would have to scroll a long way to land on it.
    await print(first, `the ${NEEDLE} is here\r\n${lines(1, 300)}`, "line 300");
    await print(second, `the ${NEEDLE} is here too\r\n${lines(1, 300)}`, "line 300");

    // One pane parked away from the live end, so there is a position on record rather
    // than only the absence of one.
    pageUp(view, first, 2);
    const parked = await waitFor(() => {
      const distance = behind(view, first);
      expect(distance).toBeGreaterThan(0);
      return distance!;
    });
    expect(behind(view, second)).toBeNull();

    openSearch(view);
    await search(view, NEEDLE);

    // It did find them, so the assertions below are about a search that ran.
    expect(foundLines(view)).toEqual([
      `the ${NEEDLE} is here`,
      `the ${NEEDLE} is here too`,
    ]);

    // Neither viewport moved: the parked pane is exactly where it was, and the pane at
    // the live end is still there rather than three hundred lines up on a match.
    expect(behind(view, first)).toBe(parked);
    expect(behind(view, second)).toBeNull();
    // And nothing was selected in either. `SearchAddon.findNext` paints one over the
    // match it lands on, which would leave every pane holding a selection nobody made —
    // and ⌘C in a pane afterwards would copy it.
    expect(selectionInPane(first)).toBe("");
    expect(selectionInPane(second)).toBe("");
  });

  it("matching_case_narrows_a_scan_the_way_find_in_terminal_does", async () => {
    const view = await openWorkspace();
    const [first] = await twoPanes();
    await print(first, "Quokka spotted\r\nthe quokka runs\r\nquokkas plural\r\n", "quokkas plural");

    openSearch(view);
    await search(view, NEEDLE);
    // The newest line first.
    expect(foundLines(view)).toEqual(["quokkas plural", "the quokka runs", "Quokka spotted"]);

    fireEvent.click(view.getByTestId("universal-search-mode-caseSensitive"));
    await waitFor(() => expect(foundLines(view)).toEqual(["quokkas plural", "the quokka runs"]));
  });

  it("a_match_split_across_a_wrapped_line_is_still_found", async () => {
    const view = await openWorkspace();
    const [, second] = await twoPanes();
    // The word straddles the right edge: three of its letters end one row and the rest
    // begin the next. A scan that compared the query against each row on its own would
    // find neither half and report nothing — a gap that says "no match" rather than "not
    // searched", which is the worst of the three things an empty group can mean.
    const head = "x".repeat(COLUMNS - 3);
    const line = `${head}${NEEDLE} and the rest of the line`;
    await print(second, `${line}\r\n`, "the rest of the line");

    openSearch(view);
    await search(view, NEEDLE);

    // One row, not one per row of the grid: the line is put back together before it is
    // compared, so what the list offers is the line as it reads on screen.
    expect(foundLines(view)).toEqual([line]);
    expect(countLabel(view)).toBe("1 match");
  });

  it("one_noisy_pane_cannot_fill_the_result_list", async () => {
    const view = await openWorkspace();
    const [first, second] = await twoPanes();
    // Two hundred lines, every one of them a match: one command's output, which is what a
    // pane very often is.
    let noise = "";
    for (let i = 1; i <= 200; i++) noise += `noise ${i} ${NEEDLE}\r\n`;
    await print(first, noise, `noise 200 ${NEEDLE}`);
    await print(second, `the quiet ${NEEDLE}\r\n`, "quiet");

    openSearch(view);
    await search(view, NEEDLE);

    const found = foundLines(view);
    // The loud pane is held to its share rather than to what it has.
    expect(found.filter((line) => line.startsWith("noise"))).toHaveLength(
      SCROLLBACK_ROWS_PER_PANE,
    );
    // Which is the point of the bound: the one line in the other pane is still in the
    // list, and it is the line somebody searching for it would be looking for.
    expect(found).toContain(`the quiet ${NEEDLE}`);
    expect(found).toHaveLength(SCROLLBACK_ROWS_PER_PANE + 1);
  });

  it("a_finished_commands_output_is_found_in_another_pane_and_opened_at_its_line", async () => {
    const view = await openWorkspace();
    const [first, second] = await twoPanes();
    await focus(first);
    // Its rows left the grid for a card when the next prompt was drawn (spec 049).
    const output = ["first", `the ${NEEDLE} was printed`, ...Array.from({ length: 40 }, (_, i) => `after ${i}`)];
    act(() => fromItsShell(feeds.get(backendPaneId(second)!)!)(new TextEncoder().encode(session([{ cmd: "make", out: output }]))));
    await waitFor(() => expect(historyCards(second)).toHaveLength(1));

    openSearch(view);
    await search(view, NEEDLE);
    expect(foundLines(view)).toEqual([`the ${NEEDLE} was printed`]);
    fireEvent.click(view.getByTestId("universal-search-group-scrollback").querySelector("[data-testid='universal-search-result']")!);

    expect(useWorkspace.getState().tabs[0]!.activePaneId).toBe(second);
    await waitFor(() =>
      expect(leafOf(view, second).querySelector('[data-match="current"]')?.textContent).toBe(`the ${NEEDLE} was printed`),
    );
  });

  it("the_first_lines_of_a_long_command_are_read_from_what_the_store_kept", async () => {
    await openWorkspace();
    const [first] = await twoPanes();
    const kept = [`the ${NEEDLE} comes first`, ...Array.from({ length: 60 }, (_, i) => `after ${i}`)];
    // The host's answer in two pages: the last forty lines, then those above them.
    const bytes = (rows: string[]) => new TextEncoder().encode(rows.map((row) => `${row}\r\n`).join(""));
    const [above, last] = [bytes(kept.slice(0, 21)), bytes(kept.slice(21))];
    vi.spyOn(api, "blockOutputPage").mockImplementation(async (_id, before) =>
      before === null
        ? { start: above.length, linesAbove: 21, bytes: last, paneOnly: false }
        : { start: 0, linesAbove: 0, bytes: above, paneOnly: false },
    );
    // The command before it fills the pane's share by itself, with older lines.
    const older = Array.from({ length: 9 }, (_, i) => `older ${NEEDLE} ${i}`);
    act(() => fromItsShell(feeds.get(backendPaneId(first)!)!)(new TextEncoder().encode(session([{ cmd: "ls", out: older }, { cmd: "make", out: kept }]))));
    await waitFor(() => expect(historyCards(first)).toHaveLength(2));
    const block = { id: "b1", pane_id: first, command: "make", host: "local", status: "succeeded", output_total: above.length + last.length } as api.BlockSummary;
    act(() => paneHistory(first)!.bind(historyCards(first)[1]!.ordinal!, block));
    await waitFor(() => expect(historyCards(first)[1]!.stored).toMatchObject({ kind: "pages", above: 21 }));

    const answer = await searchTerminals(NEEDLE, { caseSensitive: false, perPane: 5, stopped: () => false }, () => {});
    expect(answer.hits.map((hit) => hit.text)).toEqual([
      `the ${NEEDLE} comes first`,
      ...older.slice(-4).reverse(),
    ]);
    expect(answer.inPart).toBe(0);
    await act(async () => void revealTerminalHit(answer.hits[0]!));
    await waitFor(() => expect(document.querySelector('[data-match="current"]')?.textContent).toBe(`the ${NEEDLE} comes first`));
  });

  it("a_line_whose_command_ended_after_the_search_is_opened_in_its_card", async () => {
    await openWorkspace();
    const [first] = await twoPanes();
    const [running, rest] = session([{ cmd: "make", out: [`the ${NEEDLE} was printed`, "more"] }]).split("more");
    const feed = fromItsShell(feeds.get(backendPaneId(first)!)!);
    act(() => feed(new TextEncoder().encode(running!)));
    await waitFor(() => expect(serialisePane(first)).toContain(NEEDLE));
    const { hits } = await searchTerminals(NEEDLE, { caseSensitive: false, perPane: 5, stopped: () => false }, () => {});
    expect(hits[0]!.at.kind).toBe("grid");
    act(() => feed(new TextEncoder().encode(`more${rest}`)));
    await waitFor(() => expect(historyCards(first)).toHaveLength(1));
    act(() => expect(revealTerminalHit(hits[0]!)).toBe("shown"));
    expect(document.querySelector('[data-match="current"]')?.textContent).toBe(`the ${NEEDLE} was printed`);
  });

  it("a_line_far_up_a_long_running_commands_output_is_found", async () => {
    const view = await openWorkspace();
    const [first] = await twoPanes();
    await print(first, `the ${NEEDLE} is far up\r\n${lines(1, 4000)}`, "line 4000");
    openSearch(view);
    await search(view, NEEDLE);
    expect(foundLines(view)).toEqual([`the ${NEEDLE} is far up`]);
  });

  it("a_pane_reading_a_password_is_left_out_and_counted", async () => {
    const view = await openWorkspace();
    const [first, second] = await twoPanes();
    await print(first, `the ${NEEDLE} here\r\n`, "here");
    await print(second, `the ${NEEDLE} beside a password\r\n`, "password");
    act(() => useWorkspace.setState((s) => ({ panes: { ...s.panes, [second]: { ...s.panes[second]!, secureInput: true } } })));
    openSearch(view);
    await search(view, NEEDLE);
    expect(foundLines(view)).toEqual([`the ${NEEDLE} here`]);
    const bound = view.getByTestId("universal-search-partial-scrollback").textContent;
    expect(bound).toContain("1 pane searched");
    expect(bound).toContain("1 pane is reading input it does not show");
  });

  it("a_full_screen_program_is_searched_for_what_it_is_drawing", async () => {
    const view = await openWorkspace();
    const [first] = await twoPanes();
    await print(first, `the ${NEEDLE} underneath\r\n`, "underneath");
    await print(first, `\x1b[?1049h\x1b[Hthe ${NEEDLE} on top`, "on top");
    openSearch(view);
    await search(view, NEEDLE);
    expect(foundLines(view)).toEqual([`the ${NEEDLE} on top`]);
  });

  it("a_scan_gives_way_and_a_stopped_one_returns_what_it_has", async () => {
    await openWorkspace();
    const [first, second] = await twoPanes();
    await print(first, `${lines(1, 500)}the ${NEEDLE} one\r\n`, "one");
    await print(second, `the ${NEEDLE} two\r\n`, "two");
    let halted = false;
    const answers: number[] = [];
    const answer = await searchTerminals(
      NEEDLE,
      { caseSensitive: false, perPane: 5, stopped: () => halted },
      (so_far) => {
        answers.push(so_far.hits.length);
        halted = so_far.hits.length > 0;
      },
    );
    expect(answers).toEqual([0, 1]);
    expect(answer.hits.map((hit) => hit.text)).toEqual([`the ${NEEDLE} one`]);
    expect(answer).toMatchObject({ open: 2, panes: 1 });
  });

  /** Search with a clock that makes every look at it a pause, so that something can happen in one. */
  function searchWithPauses() {
    let now = performance.now();
    vi.spyOn(performance, "now").mockImplementation(() => (now += 10));
    return searchTerminals(NEEDLE, { caseSensitive: false, perPane: 5, stopped: () => false }, () => {});
  }

  it("a_buffer_that_is_one_wrapped_line_from_end_to_end_is_read_once", async () => {
    await openWorkspace();
    const [first] = await twoPanes();
    act(() => useWorkspace.getState().setAppearance({ scrollback: 1000 }));
    // Longer than the pane keeps, so the row the line began on is gone and every row is wrapped.
    await print(first, `${"x".repeat(COLUMNS * 1200)}${NEEDLE}`, NEEDLE);
    expect(paneTerminal(first)!.buffer.active.getLine(0)!.isWrapped).toBe(true);
    const { hits } = await searchTerminals(NEEDLE, { caseSensitive: false, perPane: 5, stopped: () => false }, () => {});
    expect(hits).toHaveLength(1);
    expect(hits[0]!.text.length).toBeLessThan(COLUMNS * 1200);
  });

  it("a_pane_that_comes_to_a_password_during_the_search_gives_no_line", async () => {
    await openWorkspace();
    const [first] = await twoPanes();
    await print(first, `${lines(1, 500)}the ${NEEDLE} above\r\n`, "above");
    const asked = searchWithPauses();
    act(() => useWorkspace.setState((s) => ({ panes: { ...s.panes, [first]: { ...s.panes[first]!, secureInput: true } } })));
    expect(await asked).toMatchObject({ hits: [], open: 2, panes: 1, secret: 1 });
  });

  it("a_command_that_ends_during_the_search_gives_its_lines_once", async () => {
    await openWorkspace();
    const [first] = await twoPanes();
    const out = [...Array.from({ length: 900 }, (_, i) => `row ${i}`), `the ${NEEDLE} once`];
    const [running, rest] = session([{ cmd: "make", out }]).split(`${NEEDLE} once`);
    const feed = fromItsShell(feeds.get(backendPaneId(first)!)!);
    act(() => feed(new TextEncoder().encode(`${running}${NEEDLE} once`)));
    await waitFor(() => expect(serialisePane(first)).toContain(NEEDLE));
    const asked = searchWithPauses();
    act(() => feed(new TextEncoder().encode(rest)));
    const { hits } = await asked;
    // The end did come in the middle, or this would be a search of a pane nothing happened in.
    expect(historyCards(first)).toHaveLength(1);
    expect(hits.map((hit) => [hit.at.kind, hit.text])).toEqual([["card", `the ${NEEDLE} once`]]);
  });

  it("a_line_opens_the_one_that_says_the_same_and_not_one_that_contains_it", async () => {
    await openWorkspace();
    const [first] = await twoPanes();
    const [running, rest] = session([{ cmd: "make", out: [NEEDLE, "more", `another ${NEEDLE} ran`] }]).split("more");
    const feed = fromItsShell(feeds.get(backendPaneId(first)!)!);
    act(() => feed(new TextEncoder().encode(running!)));
    await waitFor(() => expect(serialisePane(first)).toContain(NEEDLE));
    const { hits } = await searchTerminals(NEEDLE, { caseSensitive: false, perPane: 5, stopped: () => false }, () => {});
    act(() => feed(new TextEncoder().encode(`more${rest}`)));
    await waitFor(() => expect(historyCards(first)).toHaveLength(1));
    act(() => void revealTerminalHit(hits[0]!));
    expect(document.querySelector('[data-match="current"]')?.textContent).toBe(NEEDLE);
  });

  it("a_card_line_is_still_the_one_opened_once_its_record_arrives", async () => {
    await openWorkspace();
    const [first] = await twoPanes();
    act(() => fromItsShell(feeds.get(backendPaneId(first)!)!)(new TextEncoder().encode(session([{ cmd: "make", out: ["one", `the ${NEEDLE} two`, "three"] }]))));
    await waitFor(() => expect(historyCards(first)).toHaveLength(1));
    const { hits } = await searchTerminals(NEEDLE, { caseSensitive: false, perPane: 5, stopped: () => false }, () => {});
    // Without a record the prompt's rows are drawn, and counted. The record takes them away.
    expect(hits[0]!.at).toMatchObject({ kind: "card", line: 2 });
    act(() => paneHistory(first)!.bind(historyCards(first)[0]!.ordinal!, { id: "b1", pane_id: first, command: "make", host: "local", status: "succeeded", output_total: 0 } as api.BlockSummary));
    act(() => void revealTerminalHit(hits[0]!));
    expect(document.querySelector('[data-match="current"]')?.textContent).toBe(`the ${NEEDLE} two`);
  });

  it("a_line_in_a_card_behind_a_program_that_fills_the_pane_is_said_to_be_out_of_view", async () => {
    const view = await openWorkspace();
    const [first] = await twoPanes();
    act(() => fromItsShell(feeds.get(backendPaneId(first)!)!)(new TextEncoder().encode(session([{ cmd: "make", out: [`the ${NEEDLE} was printed`] }]))));
    await waitFor(() => expect(historyCards(first)).toHaveLength(1));
    await print(first, "\x1b[?1049h\x1b[Hfull screen", "full screen");
    await waitFor(() => expect(leafOf(view, first).querySelector<HTMLElement>("[data-testid=history-column]")!.hidden).toBe(true));
    const { hits } = await searchTerminals(NEEDLE, { caseSensitive: false, perPane: 5, stopped: () => false }, () => {});
    act(() => expect(revealTerminalHit(hits[0]!)).toBe("covered"));
  });

  it("a_regular_expression_is_not_run_over_the_terminals_and_the_group_says_so", async () => {
    const view = await openWorkspace();
    await twoPanes();
    openSearch(view);
    fireEvent.click(view.getByTestId("universal-search-mode-regex"));
    await search(view, "(a+)+$");
    expect(view.getByTestId("universal-search-unavailable-scrollback").textContent).toContain("plain text only");
  });

  it("a_line_that_moved_is_still_the_one_that_is_opened", async () => {
    const view = await openWorkspace();
    const [first] = await twoPanes();
    act(() => useWorkspace.getState().setAppearance({ scrollback: 1000 }));
    await print(first, `${lines(1, 900)}the ${NEEDLE} moves\r\n${lines(901, 60)}`, "line 960");
    const { hits } = await searchTerminals(NEEDLE, { caseSensitive: false, perPane: 5, stopped: () => false }, () => {});
    // Past what the pane keeps, so every row is now some rows further up than it was.
    await print(first, lines(961, 300), "line 1260");
    openSearch(view);
    await search(view, NEEDLE);
    expect(revealTerminalHit(hits[0]!)).toBe("shown");
    await waitFor(() => expect(behind(view, first)).toBeGreaterThan(300));
    await print(first, lines(1261, 1500), "line 2760");
    expect(revealTerminalHit(hits[0]!)).toBe("gone");
  });

  it("a_disposed_pane_is_skipped_rather_than_throwing", async () => {
    const view = await openWorkspace();
    const [first, second] = await twoPanes();
    await print(first, `the ${NEEDLE} in the first pane\r\n`, "first pane");
    await print(second, `the ${NEEDLE} in the second pane\r\n`, "second pane");

    openSearch(view);
    await search(view, NEEDLE);
    expect(foundLines(view)).toHaveLength(2);

    // Really closed: the pane leaves the tree, its component unmounts, and unmounting is
    // what disposes the terminal underneath it.
    await act(async () => useWorkspace.getState().removePane(second));
    expect(view.container.querySelector(`[data-pane="${second}"]`)).toBeNull();

    // Asked again, over a registry the closed pane has left. A scan that reached into a
    // disposed terminal would throw out of the debounce and leave the previous query's
    // rows on screen; what it must do is answer with the pane that is still open. Typed
    // through a shorter query and back, because the box searches on a change to the
    // query and re-typing the same string is not one.
    await search(view, NEEDLE.slice(0, -2));
    await search(view, NEEDLE);

    expect(foundLines(view)).toEqual([`the ${NEEDLE} in the first pane`]);
    expect(countLabel(view)).toBe("1 match");
    expect(view.getByTestId("universal-search-partial-scrollback").textContent).toContain(
      "1 pane searched",
    );
  });

  it("opening_a_hit_shows_that_pane_scrolled_to_the_line_and_runs_nothing", async () => {
    const view = await openWorkspace();
    const [first, second] = await twoPanes();
    await focus(first);
    // On the first line of the buffer, with three hundred below it — so the pane cannot
    // already be showing it, and scrolling to it means scrolling to the top.
    await print(second, `the ${NEEDLE} is on line one\r\n${lines(1, 300)}`, "line 300");
    expect(behind(view, second)).toBeNull();

    openSearch(view);
    await search(view, NEEDLE);
    vi.mocked(api.ptyWrite).mockClear();

    const row = view
      .getByTestId("universal-search-group-scrollback")
      .querySelector("[data-testid='universal-search-result']");
    await act(async () => {
      fireEvent.click(row!);
    });

    // The pane the line is in has the keyboard, on the surface that shows it, and the box
    // is gone.
    expect(useWorkspace.getState().tabs[0]!.activePaneId).toBe(second);
    expect(useWorkspace.getState().surface).toBe("terminal");
    expect(useWorkspace.getState().universalSearchOpen).toBe(false);

    // And it is scrolled to the line rather than merely scrolled: the line is the first
    // in the buffer, so the viewport is as far up as it goes and another page up cannot
    // move it further. Awaited because the strip is written on the next frame, which is
    // how a pane reports its distance without re-rendering on every row of output.
    const distance = await waitFor(() => {
      const value = behind(view, second);
      expect(value).toBeGreaterThan(0);
      return value!;
    });
    pageUp(view, second, 3);
    expect(behind(view, second)).toBe(distance);

    // Opening a place is not running one. Nothing crossed to any pty.
    expect(vi.mocked(api.ptyWrite).mock.calls).toEqual([]);
  });
});
