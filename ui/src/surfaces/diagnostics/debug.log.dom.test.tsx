/**
 * @vitest-environment jsdom
 *
 * What the Debug surface has in it, and what its filter says it took out.
 *
 * The lines are not put into the store by hand. Both producers are driven through the
 * subscriptions the app actually registers, `thread://event`, which `App` subscribes at
 * startup, and `pane://exited`, which `TerminalPane` subscribes with the backend pane id
 * it was given, so what is exercised here is `App`'s wiring, `TerminalPane`'s wiring,
 * `logfeed`'s classification and the surface's rendering, in the order a real event
 * travels through them. A test that called `noteLogLine` directly would have proved the
 * renderer works and left the two call sites unmeasured, which is where the bug would be.
 *
 * What is stubbed is the transport and nothing above it: `api.on` records the handler
 * instead of asking a Tauri backend that is absent in this lane, and `ptySpawn` answers
 * with a pane id so the exit handler has one to match against. Both are the boundary
 * `app.harness.tsx` describes; the desktop lane under `tests/e2e` is where the events
 * come from a real process.
 *
 * Two things here are not read off the app and are said so where they are used. The
 * clock is run by hand in the one test whose claim is that something has *not* happened
 * yet, because a negative assertion against a real 140ms is a claim about how loaded the
 * machine is. And the scroll geometry is written onto the container in the one test about
 * holding a reader's place: jsdom performs no layout, so all three of the numbers
 * `atLiveEnd` reads are zero there and a reading taken from the element would be vacuous.
 * That test therefore proves the surface does not move a view it was told is held; it
 * cannot prove the browser's own numbers say it is, and nobody has looked at a
 * screen to find out.
 *
 * The redesign splits a line into an event name and a message, so the assertions below
 * read those two cells rather than one string. That is the same claim in the shape the
 * surface now has: `thread.failed: exit 101` is still both halves on one row, and the
 * name is still the kind the runtime sent rather than a word this file chose for it.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, getByLabelText, waitFor } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../../app.harness";
import * as api from "../../lib/api";
import { MAX_LOG_LINES } from "../../lib/logfeed";
import { useWorkspace } from "../../lib/store";
// Loaded here, before any test starts its clock: the app fetches this surface when it is
// opened, and on a busy machine that first fetch outlasts the wait for it.
import "./DebugSurface";
import { TEXT_FILTER_WAIT_MS } from "./useDebug";

/** Every handler the app registered, by the event it registered for. */
let handlers: Map<string, ((payload: unknown) => void)[]>;

/** Deliver one event to everything listening for it, the way the backend would. */
async function emit(event: string, payload: unknown): Promise<void> {
  await act(async () => {
    for (const handler of handlers.get(event) ?? []) handler(payload);
  });
}

/**
 * One event in the shape `events.rs` serialises.
 *
 * Written out rather than partially cast, because the classification under test reads
 * three of these fields, `ts`, `summary` and `payload.type`; a fixture missing one
 * would be measuring a shape the backend does not send.
 */
function event(over: Partial<api.TervinEvent> = {}): api.TervinEvent {
  return {
    id: "evt_1",
    thread_id: "thr_1",
    ts: "2026-08-17T09:41:02Z",
    agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "full" },
    project: "/proj",
    cwd: "/proj",
    summary: "cargo test --workspace",
    raw: null,
    links: [],
    payload: { type: "command.started" },
    ...over,
  };
}

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that nothing in the shell collapses; width is somebody else's claim.
  setWindowWidth(1400);
});

beforeEach(() => {
  resetWorkspace();
  handlers = new Map();
  vi.spyOn(api, "on").mockImplementation(async (name: string, handler: unknown) => {
    const list = handlers.get(name) ?? [];
    list.push(handler as (payload: unknown) => void);
    handlers.set(name, list);
    return () => {};
  });
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend-1",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  // One test runs the clock itself. Put it back here rather than there, so a failure
  // inside it cannot leave every later file in this worker on a stopped clock.
  vi.useRealTimers();
});

/** The rendered log, as one string. */
function well(): string {
  return document.querySelector('[data-testid="debug-lines"]')?.textContent ?? "";
}

/** The event names in the fixed column, in the order the feed draws them. */
function names(): string[] {
  return [
    ...document.querySelectorAll('[data-testid="debug-lines"] [data-testid="debug-event"]'),
  ].map((cell) => cell.textContent ?? "");
}

/** The messages beside them, in the same order. */
function messages(): string[] {
  return [
    ...document.querySelectorAll('[data-testid="debug-lines"] [data-testid="debug-message"]'),
  ].map((cell) => cell.textContent ?? "");
}

function counts(): string {
  return document.querySelector('[data-testid="debug-counts"]')?.textContent ?? "";
}

/**
 * One filter chip, or null when it is not being offered.
 *
 * Found by the word a reader sees rather than by a test id, because the claim these
 * tests make about the controls is that the settings are *words on screen*: a lookup
 * that could still find a control whose label had been replaced by an icon would not be
 * measuring the thing the design asks for.
 */
function word(label: string): HTMLButtonElement | null {
  const bar = document.querySelector('[data-testid="debug-filters"]');
  const found = [...(bar?.querySelectorAll("button") ?? [])].find((b) => b.firstChild?.textContent === label);
  return (found as HTMLButtonElement | undefined) ?? null;
}

/** Press one filter chip, the way a pointer does. */
async function press(label: string): Promise<void> {
  const button = word(label);
  expect(button, `no filter chip reading “${label}” is on the row`).not.toBeNull();
  await act(async () => {
    fireEvent.click(button!);
  });
}

/** The text in the match field. */
function field(): HTMLInputElement {
  return getByLabelText(document.body, "Match text") as HTMLInputElement;
}

/**
 * A pane with a session behind it, which is what `pane://exited` is matched against.
 *
 * The guard in `TerminalPane` compares the event's id to the one `pty_spawn` answered
 * with, so an exit delivered before that answer lands is correctly ignored; waiting on
 * the store's copy of it is waiting for the pane to actually have a session.
 */
async function aPaneWithASession(): Promise<void> {
  await waitFor(() =>
    expect(
      Object.values(useWorkspace.getState().panes).map((p) => p.backendId),
    ).toContain("backend-1"),
  );
}

describe("the log the Debug surface draws", () => {
  it("composes_counted_filters_and_the_log_from_stock_controls_and_a_real_table", async () => {
    await mountApp();
    await emit("thread://event", event({ payload: { type: "thread.failed" } }));
    act(() => useWorkspace.getState().setSurface("diagnostics"));
    // Debug is fetched when it is opened, so the frame straight after the switch is the
    // `Suspense` boundary's empty fallback. Every other test in this file already waits
    // here, on an event or a filter; this one asserts on the first draw and has to say so.
    await waitFor(() => expect(document.querySelector('[data-testid="debug-surface"]')).not.toBeNull());
    const surface = document.querySelector('[data-testid="debug-surface"]')!;
    expect(word("All")!.getAttribute("data-slot")).toBe("filter-chip");
    expect(word("All")!.querySelector('[data-slot="badge"]')!.textContent).toBe("1");
    expect(word("error")!.querySelector('[data-slot="badge"]')!.textContent).toBe("1");
    expect(word("warning")!.querySelector('[data-slot="badge"]')!.textContent).toBe("0");
    expect(field().getAttribute("data-slot")).toBe("input");
    expect(surface.querySelectorAll('[data-testid="debug-lines"] table')).toHaveLength(1);
    expect(surface.querySelectorAll('[data-testid="debug-lines"] th[scope="col"]')).toHaveLength(5);
    expect(surface.querySelectorAll('[data-testid="debug-lines"] tbody tr')).toHaveLength(1);
    // The stock Select keeps an input of its own for a form, hidden from everyone.
    expect(surface.querySelector('.btn, select, input:not([data-slot="input"], [aria-hidden="true"])')).toBeNull();
  });

  it("shows_an_agent_event_and_a_pane_exit_side_by_side_which_is_the_point_of_the_feed", async () => {
    await mountApp();
    await aPaneWithASession();

    await emit("thread://event", event({ payload: { type: "thread.failed" }, summary: "exit 101" }));
    await emit("pane://exited", { paneId: "backend-1", exitCode: 1 });

    act(() => useWorkspace.getState().setSurface("diagnostics"));

    // Two facts that live in two different places in the product, an event on a
    // Thread's timeline, and a grey line inside one xterm buffer, are read here in one
    // list, which is the whole reason this surface exists.
    //
    // The agent event is named by the kind the runtime sent; the pane exit is named by
    // its source, because the subject `lineFromPaneExit` writes is the window's own pane
    // id and a UUID clipped into a 146px column is not a name. The id is still on screen,
    // at the head of the sentence where the whole of it can be read.
    expect(names()).toEqual(["thread.failed", "pty"]);
    expect(messages()[0]).toBe("exit 101");
    expect(messages()[1]).toContain("process exited with status 1");
    expect(messages()[1], "the pane the exit was about is not on the row").toMatch(/^pane \S+: /);
    expect(counts()).toBe("2 lines");
  });

  it("names_the_event_in_the_kind_the_runtime_sent_rather_than_a_word_of_its_own", async () => {
    // The column is the vocabulary `events.rs` defines, uppercased by CSS and not by
    // this app: what is in the DOM is the kind, so a runtime that adds one appears here
    // under its own name instead of under whatever this file would have mapped it to.
    // `runtime.unclassified` is the case that matters, at twenty characters the longest
    // the runtime can send, and the row this surface exists for.
    await mountApp();
    await emit("thread://event", event({ payload: { type: "runtime.unclassified" } }));
    act(() => useWorkspace.getState().setSurface("diagnostics"));

    expect(names()).toEqual(["runtime.unclassified"]);
    // The string is the kind, as sent. A row whose name had been re-cased in TypeScript
    // would be a kind nobody can grep the Rust for.
    const cell = document.querySelector<HTMLElement>('[data-testid="debug-event"]')!;
    expect(cell.textContent).toBe("runtime.unclassified");
    // And the whole line is on the row, because the column clips: an event name ending
    // in an ellipsis with nowhere to read the rest is a name the surface did not give.
    const row = document.querySelector('[data-testid="debug-lines"] tbody tr')!;
    expect(row.querySelector("[title]")!.getAttribute("title")).toContain("runtime.unclassified");
  });

  it("says_on_the_row_that_an_event_it_could_not_read_was_kept_rather_than_guessed_at", async () => {
    // The philosophy row. `runtime.unclassified` is an event Tervin recorded and could
    // not classify, and `LogLine.raw` is the pointer to the body it kept; a feed that
    // showed the summary and said nothing about the body reads exactly like a runtime
    // that threw it away. The mark is deliberately not a control: opening a payload is
    // the Bridge's, and the title says so rather than offering a press that does nothing.
    await mountApp();
    await emit(
      "thread://event",
      event({
        payload: { type: "runtime.unclassified" },
        summary: "assistant delta",
        raw: { kind: "stream-json", pointer: "evt_1#raw", byte_len: 412, redacted: false },
      }),
    );
    act(() => useWorkspace.getState().setSurface("diagnostics"));

    expect(well()).toContain("raw kept");
    const mark = [...document.querySelectorAll('[data-testid="debug-lines"] span')].find(
      (s) => s.textContent === "raw kept",
    )!;
    expect(mark.tagName, "the kept-payload mark became a control that opens nothing").toBe("SPAN");
    expect(mark.getAttribute("title")).toContain("nothing on this surface opens one");

    // And a line whose source stashed nothing does not wear the mark: a feed where every
    // row said "raw kept" would be saying nothing at all.
    await emit("thread://event", event({ id: "e2", payload: { type: "command.started" } }));
    expect(
      [...document.querySelectorAll('[data-testid="debug-lines"] span')].filter(
        (s) => s.textContent === "raw kept",
      ),
    ).toHaveLength(1);
  });

  it("shows_a_programs_own_percentage_as_a_number_with_no_track_behind_it", async () => {
    // The second philosophy row, and the hardest case for the no-bar rule: OSC 9;4
    // carries a denominator, so a filled track is drawable, and it would turn the
    // program's claim into Tervin's picture of it. The number comes from the store field
    // `TerminalPane` writes from `pane://progress`, so this is the app's own reading and
    // not a fixture in the feed.
    await mountApp();
    await aPaneWithASession();
    act(() => {
      const store = useWorkspace.getState();
      const paneId = Object.keys(store.panes)[0]!;
      store.setPaneProgress(paneId, { state: "percent", percent: 68 });
      store.setSurface("diagnostics");
    });

    const strip = document.querySelector('[data-testid="debug-progress"]')!;
    expect(strip.textContent).toContain("68%");
    expect(strip.textContent).toContain("osc.progress");
    expect(strip.textContent).toContain("draws no bar");
    // Nothing in the strip has a width standing for a fraction of anything: a bar is a
    // box whose size is the number, and that is the one drawing this product refuses.
    for (const node of strip.querySelectorAll<HTMLElement>("*")) {
      expect(node.style.width, "a track was drawn behind a stated percentage").toBe("");
    }
    // The claim attributes itself to the program in the tooltip as well as in the strip's
    // own sentence, so the number is never read as Tervin's own measurement.
    expect(strip.querySelector('[title*="by its own count"]')).not.toBeNull();

    // A state that carries no number says the word and still draws nothing determinate.
    act(() => {
      const store = useWorkspace.getState();
      const paneId = Object.keys(store.panes)[0]!;
      store.setPaneProgress(paneId, { state: "indeterminate" });
    });
    expect(document.querySelector('[data-testid="debug-progress"]')!.textContent).toContain(
      "working",
    );

    // And the claim goes when the program withdraws it: a percentage that outlives the
    // process that stated it is a claim about nothing.
    act(() => {
      const store = useWorkspace.getState();
      const paneId = Object.keys(store.panes)[0]!;
      store.setPaneProgress(paneId, null);
    });
    expect(document.querySelector('[data-testid="debug-progress"]')).toBeNull();
  });

  it("offers_only_the_sources_that_have_produced_a_line", async () => {
    await mountApp();
    await emit("thread://event", event());
    act(() => useWorkspace.getState().setSurface("diagnostics"));

    // One source has spoken, so there is nothing to choose between and the chip is
    // absent rather than offering a filter that selects everything.
    expect(word("Thread"), "a source chip was drawn over one source").toBeNull();

    await aPaneWithASession();
    await emit("pane://exited", { paneId: "backend-1", exitCode: 0 });

    expect(word("Thread")).not.toBeNull();
    expect(word("pty")).not.toBeNull();
    // And the source nothing has fed is not offered. `adapter` has no call site yet :
    // `ThreadInfo.diagnostics` is re-sent on every poll and turning it into lines that
    // arrive once needs a record of what has been noted, so offering it would be the
    // app claiming to read something it is not.
    expect(
      word("adapter"),
      "a source with no producer behind it was offered as a filter",
    ).toBeNull();
  });

  it("labels_a_source_chip_with_the_word_the_rows_it_selects_are_marked_with", async () => {
    // The chips read "Agent events", "Adapter diagnostics" and "Shell lifecycle", prose
    // labels, on the argument that a chip is the one copy of its meaning visible without
    // a pointer. The half that argument missed is that a filter has to name itself in the
    // vocabulary of the list it filters: two of the three sources carry no event kind, so
    // the fixed column on their rows draws the source's own id, and a chip reading "Shell
    // lifecycle" over rows marked `PTY` never said which word it had matched.
    //
    // Asserted as the pair rather than as two strings, because that is the claim: the
    // chip and the rows it selects say the same word. The prose is still on screen as the
    // chip's `title`, which is where the second copy belongs.
    await mountApp();
    await aPaneWithASession();
    await emit("pane://exited", { paneId: "backend-1", exitCode: 0 });
    await emit("thread://event", event());
    act(() => useWorkspace.getState().setSurface("diagnostics"));

    const chip = word("pty");
    expect(chip, "the source chip no longer reads as the source").not.toBeNull();
    // The description is the Chip's own title, on the button a reader can focus, rather
    // than on a wrapper no focus ever reaches.
    expect(chip!.closest("button")!.title).toContain("Only panes starting and stopping");

    await press("pty");
    expect(names(), "the rows a `pty` chip selects are not marked `pty`").toEqual(["pty"]);
  });

  it("says_how_many_lines_the_filter_hid_rather_than_dropping_them_silently", async () => {
    await mountApp();
    await emit("thread://event", event({ id: "e1", payload: { type: "thread.failed" } }));
    await emit("thread://event", event({ id: "e2", payload: { type: "command.started" } }));
    await emit("thread://event", event({ id: "e3", payload: { type: "command.finished" } }));

    act(() => useWorkspace.getState().setSurface("diagnostics"));
    expect(counts()).toBe("3 lines");

    await press("error");

    // The two halves of one pass: what is on screen, and what is not. A filter that
    // showed one row and said nothing about the other two would be the app doing
    // something and not saying so.
    expect(counts()).toBe("1 line · 2 hidden by filter");
    expect(names()).toEqual(["thread.failed"]);
    // The chip that did it says so where it stands, rather than the count being the only
    // trace of a setting the reader has to remember making.
    expect(word("error")!.getAttribute("aria-pressed")).toBe("true");
    expect(word("warning")!.getAttribute("aria-pressed")).toBe("false");
    // And `All` is the chip that is no longer true: a row of chips where the unfiltered
    // setting still read as chosen would be the surface hiding lines and saying nothing.
    expect(word("All")!.getAttribute("aria-pressed")).toBe("false");

    // Pressing it again is one way back: an exact match with no way to clear it is a
    // filter you can only leave by leaving the surface.
    await press("error");
    expect(counts()).toBe("3 lines");
    expect(word("error")!.getAttribute("aria-pressed")).toBe("false");
    expect(word("All")!.getAttribute("aria-pressed")).toBe("true");
  });

  it("clears_every_filter_at_once_including_the_one_in_a_field_nobody_remembers_typing", async () => {
    // `All` is a setting rather than a label. The match field is the half of a filter a
    // reader forgets: a severity chip is on screen wearing its own pressed state, and a
    // word typed a minute ago is three pixels of text in a strip. So `All` clears the
    // field with the chips, and is pressed only when nothing at all is being excluded.
    await mountApp();
    await emit("thread://event", event({ id: "e1", payload: { type: "thread.failed" } }));
    await emit("thread://event", event({ id: "e2", payload: { type: "command.started" } }));
    act(() => useWorkspace.getState().setSurface("diagnostics"));

    await press("warning");
    await act(async () => {
      fireEvent.change(field(), { target: { value: "command" } });
    });
    await waitFor(() => expect(counts()).toBe("0 lines · 2 hidden by filter"));
    expect(word("All")!.getAttribute("aria-pressed")).toBe("false");

    await press("All");

    expect(field().value, "a filter the chips do not show survived “All”").toBe("");
    await waitFor(() => expect(counts()).toBe("2 lines"));
    expect(word("warning")!.getAttribute("aria-pressed")).toBe("false");
    expect(word("All")!.getAttribute("aria-pressed")).toBe("true");
  });

  it("matches_one_severity_exactly_rather_than_everything_at_least_that_bad", async () => {
    await mountApp();
    await emit("thread://event", event({ id: "e1", payload: { type: "thread.failed" } }));
    await emit("thread://event", event({ id: "e2", payload: { type: "runtime.unclassified" } }));

    act(() => useWorkspace.getState().setSurface("diagnostics"));
    await press("warning");

    // The word on the chip is literally true. A control reading `warning` that also
    // showed errors would be the surface against silent behaviour behaving silently.
    expect(names()).toEqual(["runtime.unclassified"]);
    expect(counts()).toBe("1 line · 1 hidden by filter");
  });

  it("draws_a_severity_as_a_word_and_never_only_as_the_colour_of_the_event_name", async () => {
    // Glow gives every severity its word, including the informational default.
    await mountApp();
    await emit("thread://event", event({ id: "e1", payload: { type: "thread.failed" } }));
    await emit("thread://event", event({ id: "e2", payload: { type: "runtime.unclassified" } }));
    await emit("thread://event", event({ id: "e3", payload: { type: "command.started" } }));
    act(() => useWorkspace.getState().setSurface("diagnostics"));

    const rows = [...document.querySelectorAll('[data-testid="debug-lines"] tbody tr')];
    const said = rows.map(
      (row) => row.querySelector('[data-testid="debug-severity"]')?.textContent ?? null,
    );
    expect(said).toEqual(["error", "warning", "info"]);

    // Recorded severities carry words, including info, and never acquire live motion.
    const pills = rows.map((row) => row.querySelector('[data-testid="debug-severity"]')!);
    expect(pills.map((pill) => pill.getAttribute("data-state"))).toEqual([
      "failed", "clarifying", "draft",
    ]);
    expect(pills.every((pill) => !pill.hasAttribute("data-live"))).toBe(true);
  });

  it("says_what_it_matches_on_when_a_filter_matches_nothing_at_all", async () => {
    await mountApp();
    await emit("thread://event", event());
    act(() => useWorkspace.getState().setSurface("diagnostics"));

    await act(async () => {
      fireEvent.change(field(), { target: { value: "nothing here matches this" } });
    });

    // A different fact from an empty feed, and it owes a different sentence: there are
    // lines, and this filter matched none of them.
    await waitFor(() => expect(well()).toContain("No line matches this filter."));
    expect(counts()).toBe("0 lines · 1 hidden by filter");
  });

  it("waits_for_a_pause_in_the_typing_before_it_refilters_the_list", async () => {
    await mountApp();
    await emit("thread://event", event());
    act(() => useWorkspace.getState().setSurface("diagnostics"));

    // The clock is run by hand rather than waited on: the claim is that the list has
    // *not* moved yet, and a negative assertion against a real 140ms would be a claim
    // about how loaded the machine is.
    vi.useFakeTimers();

    // Two keystrokes, each landing before the wait from the one before it elapses. The
    // list must not have refiltered at either of them; a wait that did not restart
    // would have fired somewhere in the middle of this.
    for (const value of ["z", "zz"]) {
      await act(async () => {
        fireEvent.change(field(), { target: { value } });
        vi.advanceTimersByTime(TEXT_FILTER_WAIT_MS - 1);
      });
      expect(field().value, "the field held a keystroke back").toBe(value);
      expect(counts(), "the list refiltered before the typing had stopped").toBe("1 line");
    }

    await act(async () => {
      vi.advanceTimersByTime(TEXT_FILTER_WAIT_MS);
    });
    expect(counts()).toBe("0 lines · 1 hidden by filter");
  });

  it("draws_no_filter_chips_over_a_feed_with_nothing_in_it_yet", async () => {
    await mountApp();
    act(() => useWorkspace.getState().setSurface("diagnostics"));

    // Every setting of every chip here shows the same nothing, which is the rule the
    // source chips follow one level down applied to the row as a whole. The match strip
    // goes with them: a count reading `0 lines` under a sentence saying there are none
    // is the same fact drawn twice.
    expect(document.querySelector('[data-testid="debug-filters"]')).toBeNull();
    expect(document.querySelector('[data-testid="debug-counts"]')).toBeNull();
    expect(well()).toContain("No log lines yet.");

    await emit("thread://event", event());
    expect(document.querySelector('[data-testid="debug-filters"]')).not.toBeNull();
    expect(counts()).toBe("1 line");
  });

  it("drops_a_source_filter_when_that_sources_last_line_ages_out_of_the_ring", async () => {
    await mountApp();
    await aPaneWithASession();
    await emit("pane://exited", { paneId: "backend-1", exitCode: 0 });
    await emit("thread://event", event());

    act(() => useWorkspace.getState().setSurface("diagnostics"));
    await press("pty");
    expect(counts()).toBe("1 line · 1 hidden by filter");

    // Past the bound, with the other source. The ring is memory rather than the record,
    // so the pane's line ages out, and with it the second source, which takes the chip
    // that set this filter off the row.
    await act(async () => {
      const deliver = handlers.get("thread://event")![0]!;
      for (let i = 0; i < MAX_LOG_LINES; i++) deliver(event({ id: `bulk-${i}` }));
    });

    expect(word("pty"), "the chip outlived the source behind it").toBeNull();
    // The setting went with the chip. A filter still holding on `pty` here would hide
    // every line in the feed, with nothing on screen able to turn it off.
    expect(counts()).toBe(`${MAX_LOG_LINES} lines`);
  });

  it("holds_the_readers_place_when_a_line_arrives_and_when_the_filter_changes", async () => {
    await mountApp();
    for (const type of ["thread.failed", "command.started", "command.finished"]) {
      await emit("thread://event", event({ id: type, payload: { type } }));
    }
    act(() => useWorkspace.getState().setSurface("diagnostics"));

    const box = document.querySelector<HTMLDivElement>('[data-testid="debug-lines"]')!;
    // jsdom lays nothing out, so the geometry the pinned reading is taken from is
    // written here. Left at its own numbers all three are zero, `atLiveEnd` answers yes
    // to a container with no height, and both assertions below would pass against a
    // surface that yanks the reader to the bottom.
    Object.defineProperty(box, "scrollHeight", { value: 4000, configurable: true });
    Object.defineProperty(box, "clientHeight", { value: 300, configurable: true });
    box.scrollTop = 1200;
    await act(async () => {
      fireEvent.scroll(box);
    });

    await emit("thread://event", event({ id: "e4", payload: { type: "command.started" } }));
    expect(box.scrollTop, "an arriving line moved the view the reader was holding").toBe(1200);
    // And the arrival is not lost to hold that place: it is counted, in the frame, beside
    // the way back down.
    expect(document.querySelector('[data-testid="debug-behind"]')?.textContent).toBe(
      "1 line below",
    );

    await press("error");
    expect(counts()).toBe("1 line · 3 hidden by filter");
    // Filtering is the other way to move a list under somebody. The rows below the
    // viewport changed completely and the viewport did not move.
    expect(box.scrollTop, "a filter change moved the view the reader was holding").toBe(1200);
  });

  it("keeps_counting_and_keeps_following_after_the_ring_stops_growing", async () => {
    // `appendLogLine` evicts as it appends, so from `MAX_LOG_LINES` on, the number of
    // lines is a constant. Everything the feed decided from that number went quiet at
    // exactly that point: a reader pinned to the bottom stopped being taken to the newest
    // line, and a reader holding their place stopped being told anything had arrived :
    // no strip, no way back, on the long sessions this surface exists for.
    await mountApp();
    act(() => useWorkspace.getState().setSurface("diagnostics"));
    await act(async () => {
      const deliver = handlers.get("thread://event")![0]!;
      for (let i = 0; i < MAX_LOG_LINES; i++) deliver(event({ id: `fill-${i}` }));
    });
    expect(counts()).toBe(`${MAX_LOG_LINES} lines`);
    expect(useWorkspace.getState().logLines.length).toBe(MAX_LOG_LINES);

    const box = document.querySelector<HTMLDivElement>('[data-testid="debug-lines"]')!;
    // As above: jsdom lays nothing out, so the geometry a pinned reading is taken from is
    // written here rather than read off an element that reports zero for all three.
    Object.defineProperty(box, "scrollHeight", { value: 9000, configurable: true });
    Object.defineProperty(box, "clientHeight", { value: 300, configurable: true });

    // Held above the end, past saturation.
    box.scrollTop = 1200;
    await act(async () => {
      fireEvent.scroll(box);
    });
    await emit("thread://event", event({ id: "after-1" }));
    await emit("thread://event", event({ id: "after-2" }));

    expect(useWorkspace.getState().logLines.length, "the ring grew").toBe(MAX_LOG_LINES);
    expect(box.scrollTop, "an arrival moved a view the reader was holding").toBe(1200);
    expect(document.querySelector('[data-testid="debug-behind"]')?.textContent).toBe(
      "2 lines below",
    );

    // And the way back works, which is what the count is offering.
    await act(async () => {
      document
        .querySelector('[aria-label^="Jump to bottom"]')!
        .dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });
    expect(document.querySelector('[data-testid="debug-behind"]')).toBeNull();

    // Pinned again: the next arrival is followed rather than counted, which is the half
    // that silently stopped happening.
    await emit("thread://event", event({ id: "after-3" }));
    expect(box.scrollTop, "the view did not follow the newest line").toBe(9000);
    expect(document.querySelector('[data-testid="debug-behind"]')).toBeNull();
  });
});

describe("the header the Debug surface opens with", () => {
  it("says_the_bound_on_the_feed_in_one_sentence_rather_than_leaving_it_to_be_discovered", async () => {
    // The redesign's surface header: a kicker, a title, and exactly one line. The number
    // in that line is `MAX_LOG_LINES` and not a literal, because it is the one fact a
    // reader needs to trust what is *missing*; past it the oldest line is gone from this
    // list and still on disk, and a sentence naming a different bound from the ring's
    // would be the surface guessing at its own model.
    await mountApp();
    act(() => useWorkspace.getState().setSurface("diagnostics"));

    // Since spec 048 phase 6 the page is "Diagnostics" and the feed is a section of it, so
    // its heading is a section heading and the kicker over it is gone.
    expect(document.querySelector('[data-testid="debug-surface"] h1')?.textContent).toBe("Diagnostics");
    const head = document.querySelector('[data-testid="debug-header"]')!;
    expect(head.querySelector("h2")?.textContent).toBe("Live event feed");

    const line = head.querySelector("p")!.textContent!;
    expect(line).toContain(MAX_LOG_LINES.toLocaleString());
    expect(line).toContain("the events are on disk");
    // One sentence. Two is the tell that the surface is not clear, and the header is
    // where that rule is easiest to break without anybody noticing.
    expect(line.split(". ").length, "the surface header grew a second sentence").toBe(1);
  });
});

describe("the tab strip the Debug surface used to share with the panes", () => {
  /**
   * The strip's `+`, which is labelled by what the appearance setting makes it do.
   *
   * Scoped to a region rather than to the document, because the Terminal surface is
   * hidden and never unmounted; its `+` is in the DOM from every surface, and a search
   * of the whole document would find it and prove nothing about where it is drawn.
   */
  function plus(within: string): HTMLButtonElement | undefined {
    const region = document.querySelector(within);
    return [...(region?.querySelectorAll("button") ?? [])].find(
      (b) =>
        b.getAttribute("aria-label") === "New tab" || b.getAttribute("aria-label") === "New pane",
    ) as HTMLButtonElement | undefined;
  }

  it("draws_no_tab_strip_here_at_all_which_is_how_the_defect_below_stopped_being_possible", async () => {
    // The defect this replaces: the strip was drawn on Debug so the log could be a tab in
    // it, and the same strip draws the `+`. The terminal canvas is `display: none` on
    // every other surface, so `+` pressed from Debug started a real shell on a region the
    // user cannot see; under one appearance setting a tab appeared behind the surface,
    // and under the other nothing whatever changed on screen. Both were answered by
    // moving the surface with the creation, and the redesign answers them by taking the
    // control off a surface that has no panes on it. Tabs belong to the panes.
    await mountApp();
    const before = {
      tabs: useWorkspace.getState().tabs.length,
      panes: Object.keys(useWorkspace.getState().panes).length,
    };
    act(() => useWorkspace.getState().setSurface("diagnostics"));

    expect(document.querySelector('[data-testid="tabstrip-trailing"]')).toBeNull();
    expect(
      plus('[data-testid="debug-surface"]'),
      "a control that starts a shell is on a surface that draws none",
    ).toBeUndefined();

    // And nothing was started by drawing the surface, which is the fact the two tests
    // this replaces were ultimately about.
    const s = useWorkspace.getState();
    expect({ tabs: s.tabs.length, panes: Object.keys(s.panes).length }).toEqual(before);
  });

  it("is_still_reachable_from_the_terminal_surface_where_the_panes_actually_are", async () => {
    // The other half: taking the strip off Debug must not take it out of the product.
    // `+` is on Terminal, where the region it draws into is on screen.
    await mountApp();
    act(() => useWorkspace.getState().setSurface("terminal"));
    const before = useWorkspace.getState().tabs.length;

    const control = plus('[data-testid="surface-area"]');
    expect(control).toBeDefined();
    await act(async () => {
      control!.dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const s = useWorkspace.getState();
    expect(s.tabs.length, "no tab was created").toBe(before + 1);
    expect(s.surface).toBe("terminal");
  });
});

describe("the problem row's count of errors nobody has looked at", () => {
  it("counts_errors_that_arrived_while_debug_was_not_on_screen_and_clears_on_arrival", async () => {
    const { findByTestId, queryByTestId } = await mountApp();
    // The sidebar's problem row since spec 048. The rail's badge beside Debug said this
    // until the surface went under More, where a badge would be out of sight.
    const says = "1 problem1 error logged since you last opened Diagnostics";

    await emit("thread://event", event({ payload: { type: "thread.failed" }, summary: "exit 101" }));
    // Said in words rather than drawn as a bare number, so the count is read as what it
    // counts and not as a digit beside a glyph.
    expect((await findByTestId("problem-row")).textContent).toBe(says);

    // A warning is not an error. `runtime.unclassified` is a gap in Tervin's reading of
    // a runtime rather than a failure of the user's work, and a badge lit by those would
    // be lit for the life of the window.
    await emit("thread://event", event({ id: "e2", payload: { type: "runtime.unclassified" } }));
    expect((await findByTestId("problem-row")).textContent).toBe(says);

    act(() => useWorkspace.getState().setSurface("diagnostics"));
    expect(useWorkspace.getState().unseenLogErrors).toBe(0);
    expect(
      queryByTestId("problem-row"),
      "the row survived arriving at the surface it points to",
    ).toBeNull();

    // And an error that arrives while Debug is in front is not counted at all: it is
    // already on screen, and a badge on the surface you are looking at reports something
    // you can see.
    await emit("thread://event", event({ id: "e3", payload: { type: "thread.failed" } }));
    expect(useWorkspace.getState().unseenLogErrors).toBe(0);
  });
});
