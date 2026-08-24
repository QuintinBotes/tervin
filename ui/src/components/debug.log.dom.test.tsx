/**
 * @vitest-environment jsdom
 *
 * What the Debug surface has in it, and what its filter says it took out.
 *
 * The lines are not put into the store by hand. Both producers are driven through the
 * subscriptions the app actually registers — `thread://event`, which `App` subscribes at
 * startup, and `pane://exited`, which `TerminalPane` subscribes with the backend pane id
 * it was given — so what is exercised here is `App`'s wiring, `TerminalPane`'s wiring,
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
 * cannot prove the browser's own numbers say it is. `docs/MANUAL-TEST.md` §6c carries the
 * half that needs a screen.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { MAX_LOG_LINES } from "../lib/logfeed";
import { useWorkspace } from "../lib/store";
import { TEXT_FILTER_WAIT_MS } from "./DebugSurface";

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
 * three of these fields — `ts`, `summary` and `payload.type` — and a fixture missing one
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

function counts(): string {
  return document.querySelector('[data-testid="debug-counts"]')?.textContent ?? "";
}

/**
 * One filter word on the bar, or null when it is not being offered.
 *
 * Found by the word a reader sees rather than by a test id, because the claim these
 * tests make about the controls is that the settings are *words on screen*: a lookup
 * that could still find a control whose label had been replaced by an icon would not be
 * measuring the thing spec 21.2 asks for.
 */
function word(label: string): HTMLButtonElement | null {
  const bar = document.querySelector('[data-testid="debug-filters"]');
  const found = [...(bar?.querySelectorAll("button") ?? [])].find((b) => b.textContent === label);
  return (found as HTMLButtonElement | undefined) ?? null;
}

/** Press one filter word, the way a pointer does. */
async function press(label: string): Promise<void> {
  const button = word(label);
  expect(button, `no filter word reading “${label}” is on the bar`).not.toBeNull();
  await act(async () => {
    fireEvent.click(button!);
  });
}

/** The text in the match field. */
function field(): HTMLInputElement {
  return document.querySelector<HTMLInputElement>('input[aria-label="Match text"]')!;
}

/**
 * A pane with a session behind it, which is what `pane://exited` is matched against.
 *
 * The guard in `TerminalPane` compares the event's id to the one `pty_spawn` answered
 * with, so an exit delivered before that answer lands is correctly ignored — waiting on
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
  it("shows_an_agent_event_and_a_pane_exit_side_by_side_which_is_the_point_of_the_feed", async () => {
    await mountApp();
    await aPaneWithASession();

    await emit("thread://event", event({ payload: { type: "thread.failed" }, summary: "exit 101" }));
    await emit("pane://exited", { paneId: "backend-1", exitCode: 1 });

    act(() => useWorkspace.getState().setSurface("debug"));

    // Two facts that live in two different places in the product — an event on a
    // Thread's timeline, and a grey line inside one xterm buffer — read here in one
    // list, which is the whole reason this surface exists.
    expect(well()).toContain("thread.failed: exit 101");
    expect(well()).toContain("process exited with status 1");
    expect(counts()).toBe("2 lines");
  });

  it("offers_only_the_sources_that_have_produced_a_line", async () => {
    await mountApp();
    await emit("thread://event", event());
    act(() => useWorkspace.getState().setSurface("debug"));

    // One source has spoken, so there is nothing to choose between and the control is
    // absent rather than offering a filter that selects everything.
    expect(word("Agent events"), "a source filter was drawn over one source").toBeNull();

    await aPaneWithASession();
    await emit("pane://exited", { paneId: "backend-1", exitCode: 0 });

    expect(word("Agent events")).not.toBeNull();
    expect(word("Shell lifecycle")).not.toBeNull();
    // And the source nothing has fed is not offered. `adapter` has no call site yet —
    // `ThreadInfo.diagnostics` is re-sent on every poll and turning it into lines that
    // arrive once needs a record of what has been noted — so offering it would be the
    // app claiming to read something it is not.
    expect(
      word("Adapter diagnostics"),
      "a source with no producer behind it was offered as a filter",
    ).toBeNull();
  });

  it("says_how_many_lines_the_filter_hid_rather_than_dropping_them_silently", async () => {
    await mountApp();
    await emit("thread://event", event({ id: "e1", payload: { type: "thread.failed" } }));
    await emit("thread://event", event({ id: "e2", payload: { type: "command.started" } }));
    await emit("thread://event", event({ id: "e3", payload: { type: "command.finished" } }));

    act(() => useWorkspace.getState().setSurface("debug"));
    expect(counts()).toBe("3 lines");

    await press("error");

    // The two halves of one pass: what is on screen, and what is not. A filter that
    // showed one row and said nothing about the other two would be the app doing
    // something and not saying so.
    expect(counts()).toBe("1 line · 2 hidden by filter");
    expect(well()).toContain("thread.failed");
    expect(well()).not.toContain("command.started");
    // The word that did it says so where it stands, rather than the count being the only
    // trace of a setting the reader has to remember making.
    expect(word("error")!.getAttribute("aria-pressed")).toBe("true");
    expect(word("warning")!.getAttribute("aria-pressed")).toBe("false");

    // And pressing it again is the way back: an exact match with no way to clear it is a
    // filter you can only leave by leaving the surface.
    await press("error");
    expect(counts()).toBe("3 lines");
    expect(word("error")!.getAttribute("aria-pressed")).toBe("false");
  });

  it("matches_one_severity_exactly_rather_than_everything_at_least_that_bad", async () => {
    await mountApp();
    await emit("thread://event", event({ id: "e1", payload: { type: "thread.failed" } }));
    await emit("thread://event", event({ id: "e2", payload: { type: "runtime.unclassified" } }));

    act(() => useWorkspace.getState().setSurface("debug"));
    await press("warning");

    // The word on the control is literally true. A control reading `warning` that also
    // showed errors would be the surface against silent behaviour behaving silently.
    expect(well()).toContain("runtime.unclassified");
    expect(well()).not.toContain("thread.failed");
    expect(counts()).toBe("1 line · 1 hidden by filter");
  });

  it("says_what_it_matches_on_when_a_filter_matches_nothing_at_all", async () => {
    await mountApp();
    await emit("thread://event", event());
    act(() => useWorkspace.getState().setSurface("debug"));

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
    act(() => useWorkspace.getState().setSurface("debug"));

    // The clock is run by hand rather than waited on: the claim is that the list has
    // *not* moved yet, and a negative assertion against a real 140ms would be a claim
    // about how loaded the machine is.
    vi.useFakeTimers();

    // Two keystrokes, each landing before the wait from the one before it elapses. The
    // list must not have refiltered at either of them — a wait that did not restart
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

  it("draws_no_filter_bar_over_a_feed_with_nothing_in_it_yet", async () => {
    await mountApp();
    act(() => useWorkspace.getState().setSurface("debug"));

    // Every setting of every control here shows the same nothing, which is the rule the
    // source control follows one level down applied to the bar as a whole.
    expect(document.querySelector('[data-testid="debug-filters"]')).toBeNull();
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

    act(() => useWorkspace.getState().setSurface("debug"));
    await press("Shell lifecycle");
    expect(counts()).toBe("1 line · 1 hidden by filter");

    // Past the bound, with the other source. The ring is memory rather than the record,
    // so the pane's line ages out — and with it the second source, which takes the
    // control that set this filter off the bar.
    await act(async () => {
      const deliver = handlers.get("thread://event")![0]!;
      for (let i = 0; i < MAX_LOG_LINES; i++) deliver(event({ id: `bulk-${i}` }));
    });

    expect(word("Shell lifecycle"), "the control outlived the source behind it").toBeNull();
    // The setting went with the control. A filter still holding on `pty` here would hide
    // every line in the feed, with nothing on screen able to turn it off.
    expect(counts()).toBe(`${MAX_LOG_LINES} lines`);
  });

  it("holds_the_readers_place_when_a_line_arrives_and_when_the_filter_changes", async () => {
    await mountApp();
    for (const type of ["thread.failed", "command.started", "command.finished"]) {
      await emit("thread://event", event({ id: type, payload: { type } }));
    }
    act(() => useWorkspace.getState().setSurface("debug"));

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
    // And the arrival is not lost to hold that place: it is counted, in the well, beside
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
    // lines is a constant. Everything the well decided from that number went quiet at
    // exactly that point: a reader pinned to the bottom stopped being taken to the newest
    // line, and a reader holding their place stopped being told anything had arrived —
    // no strip, no way back, on the long sessions this surface exists for.
    await mountApp();
    act(() => useWorkspace.getState().setSurface("debug"));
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

describe("the tab strip the Debug surface shares with the panes", () => {
  /** The strip's `+`, which is labelled by what the appearance setting makes it do. */
  function plus(): HTMLButtonElement {
    const found = [...document.querySelectorAll("button")].find(
      (b) => b.getAttribute("aria-label") === "New tab" || b.getAttribute("aria-label") === "New pane",
    );
    return found as HTMLButtonElement;
  }

  it("lands_on_the_panes_when_a_tab_is_added_from_debug_rather_than_behind_them", async () => {
    // The strip is drawn here so the log can be a tab in it, and the same strip draws the
    // `+`. The terminal canvas is `display: none` on every other surface, so a tab created
    // from Debug used to start a real shell on a region the user cannot see: the surface
    // did not move, and `trailing.selected` keeps Log marked as the selected entry, so no
    // tab appeared active either. `onSelectTab` already moves the surface for activation;
    // this is the same argument for creation.
    await mountApp();
    const before = useWorkspace.getState().tabs.length;
    act(() => useWorkspace.getState().setSurface("debug"));

    await act(async () => {
      plus().dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const s = useWorkspace.getState();
    expect(s.tabs.length, "no tab was created").toBe(before + 1);
    expect(s.surface, "the tab was created behind a surface it cannot be seen on").toBe(
      "terminal",
    );
  });

  it("lands_on_the_panes_when_a_pane_is_added_from_debug_rather_than_behind_them", async () => {
    // The worse half of the same defect. Under this setting `+` splits the active tab and
    // creates no tab at all, so from Debug nothing whatever changed on screen — a control
    // that starts a shell process and reads as doing nothing.
    await mountApp();
    act(() => {
      const store = useWorkspace.getState();
      store.setAppearance({ newButtonAction: "pane" });
      store.setSurface("debug");
    });
    const before = Object.keys(useWorkspace.getState().panes).length;

    await act(async () => {
      plus().dispatchEvent(new MouseEvent("click", { bubbles: true }));
    });

    const s = useWorkspace.getState();
    expect(Object.keys(s.panes).length, "no pane was created").toBe(before + 1);
    expect(s.surface, "a shell was started on a surface that does not draw it").toBe("terminal");
  });
});

describe("the count in the bar beside Debug", () => {
  it("counts_errors_that_arrived_while_debug_was_not_on_screen_and_clears_on_arrival", async () => {
    const { findByRole, queryByRole } = await mountApp();

    await emit("thread://event", event({ payload: { type: "thread.failed" }, summary: "exit 101" }));
    // Named with what it counts rather than drawn as a bare number, so the count is
    // heard as what it counts and not as a digit beside a word.
    await findByRole("button", { name: /Debug, 1 error logged since you last opened Debug/ });

    // A warning is not an error. `runtime.unclassified` is a gap in Tervin's reading of
    // a runtime rather than a failure of the user's work, and a badge lit by those would
    // be lit for the life of the window.
    await emit("thread://event", event({ id: "e2", payload: { type: "runtime.unclassified" } }));
    await findByRole("button", { name: /Debug, 1 error logged since you last opened Debug/ });

    act(() => useWorkspace.getState().setSurface("debug"));
    expect(useWorkspace.getState().unseenLogErrors).toBe(0);
    expect(
      queryByRole("button", { name: /Debug, /}),
      "the badge survived arriving at the surface it points to",
    ).toBeNull();

    // And an error that arrives while Debug is in front is not counted at all: it is
    // already on screen, and a badge on the surface you are looking at reports something
    // you can see.
    await emit("thread://event", event({ id: "e3", payload: { type: "thread.failed" } }));
    expect(useWorkspace.getState().unseenLogErrors).toBe(0);
  });
});
