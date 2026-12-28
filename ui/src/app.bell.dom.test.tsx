/**
 * @vitest-environment jsdom
 *
 * What a program's bell does to the workspace.
 *
 * The bell arrives as one byte in the middle of ordinary output, and every claim below
 * is made by putting that byte through the same path the PTY uses — the pane's own
 * output callback, into a real `Terminal`, which parses it and fires `onBell`. Nothing
 * stands in for xterm and nothing calls the bell handler directly; if xterm stopped
 * raising the event, or the pane stopped listening, these fail.
 * `crates/terminal-core/tests/pty_roundtrip.rs` covers the half below this one: that a
 * real shell's `printf '\a'` reaches the frontend with the byte intact.
 *
 * Two things here are genuinely absent from jsdom rather than mocked away. `pty_spawn`
 * has no Rust behind it, so it answers in the shape the backend defines — the same
 * arrangement `app.blocknav.dom.test.tsx` uses and for the same reason. Web Audio does
 * not exist in jsdom at all, so the audible-bell test installs a recorder in its place
 * and asserts on what was asked of it; the thing under test there is the *decision* to
 * play, which is Tervin's, not the oscillator, which is the platform's.
 *
 * What is not covered here, and unchecked by hand: what the pulse looks like, and
 * whether the tone is audible. jsdom composites nothing and makes no sound.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import {
  installBrowserGaps,
  mountApp,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import { useWorkspace, type Pane } from "./lib/store";

/** BEL. One byte, in the middle of a line of output, exactly as a program sends it. */
const BEL = "\x07";

/** Each spawned pane's output callback, keyed by the directory it was spawned in. */
let outputs: Map<string, (bytes: Uint8Array) => void>;
let spawnCount = 0;

/**
 * Stand in for `pty_spawn`, keyed by the pane's directory.
 *
 * The directory is what tells two panes apart here: pane ids are generated inside the
 * app and the backend's are generated in Rust, so neither is knowable from the test,
 * while `cwd` is passed in by whoever created the pane. That makes "ring the pane that
 * is not focused" an instruction the test can actually give.
 */
function backend(): void {
  outputs = new Map();
  spawnCount = 0;

  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));

  vi.spyOn(api, "ptySpawn").mockImplementation(async (request, onOutput) => {
    const key = request.cwd ?? "";
    outputs.set(key, onOutput);
    spawnCount += 1;
    return {
      pane_id: `backend-${key}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });
}

/**
 * Let the browser catch up.
 *
 * The pane starts its shell from a pair of frame callbacks and xterm re-schedules its
 * write buffer while it has work left, so this drains the timer queue rather than
 * waiting a duration. A ceiling, not an expectation.
 *
 * `until` makes `ticks` a deadline instead of a duration: the wait ends on the turn the
 * condition first holds. A caller whose evidence expires needs that — see [`ring`].
 */
async function settle(ticks = 6, until?: () => boolean): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) {
      await new Promise((resolve) => setTimeout(resolve, 1));
      if (until?.()) return;
    }
  });
}

/** Wait until `count` panes have spawned, or fail saying how far it got. */
async function panesReady(count: number): Promise<void> {
  // Sixty turns is a deadline: the pane spawns from frame callbacks and a loaded
  // machine can be slow to run them.
  for (let i = 0; i < 60 && spawnCount < count; i++) await settle(1);
  if (spawnCount < count) {
    throw new Error(`only ${spawnCount} of ${count} panes called pty_spawn`);
  }
  // One more round for the `.then` that records the backend's pane id.
  await settle();
}

/** Output from a pane's shell, byte for byte as the PTY delivers it. */
async function output(cwd: string, text: string, until?: () => boolean): Promise<void> {
  const write = outputs.get(cwd);
  if (!write) throw new Error(`no pane spawned in ${cwd}`);
  await act(async () => {
    write(new TextEncoder().encode(text));
  });
  // Sixty turns rather than six, and it costs nothing when the bell is seen: `until`
  // returns the moment the mark is on screen, so the extra budget is only ever spent by
  // a machine that needed it or by the one test where nothing is meant to appear.
  await settle(until ? 60 : 6, until);
}

/**
 * Either mark a bell can leave: the ringing pane's border, or its tab's marker.
 *
 * Read from the document rather than from the store, because these are what the
 * assertions read. A signal taken from the store could be true a render before the DOM
 * agreed, and the wait would end one flush too early.
 */
function bellShowing(): boolean {
  return (
    document.querySelector(
      '.terminal-surface[data-bell], [role="tab"] [data-tab-activity][data-tone="amber"]',
    ) !== null
  );
}

/**
 * A program ringing, inside a line of ordinary output.
 *
 * The wait ends when the bell is *visible* rather than after a fixed number of turns,
 * and that is about the border mark rather than about speed. `TerminalPane` removes it
 * `BELL_PULSE_MS` — 180 — after `onBell` fires, so any fixed budget is a budget the
 * pulse can expire inside: six turns of `setTimeout(1)` cost a few milliseconds on an
 * idle machine and can cost more than 180 of them on one running the rest of this suite
 * in parallel, at which point the caller asserts on a mark that has already been taken
 * off and reads it as a bell that never rang. Ending on the signal bounds that gap at
 * one turn however loaded the machine is, and it lengthens the deadline for the write to
 * be parsed at the same time, which is the same race from the other side.
 *
 * Nothing appearing is an answer rather than a failure: the visual bell can be switched
 * off, and `leaves_the_border_and_the_tab_unmarked` rings with it off and asserts that
 * neither mark is ever raised. That case spends the whole budget and then says so.
 */
async function ring(cwd: string): Promise<void> {
  await output(cwd, `waiting for input${BEL}\r\n`, bellShowing);
}

/** The directory `App`'s own `makePane` gives a fresh pane when nothing is known. */
const FIRST_PANE = ".";
/** A second pane, opened somewhere else so its output callback is identifiable. */
const SECOND_PANE = "/split";

/** Split the focused pane and hand the new one back. */
async function splitOff(cwd: string): Promise<string> {
  const pane: Pane = {
    id: `pane-${cwd}`,
    title: "Shell",
    cwd,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
  await act(async () => useWorkspace.getState().splitFocusedPane("row", pane));
  await panesReady(2);
  return pane.id;
}

/** Every pane surface currently marked by the bell. */
function markedSurfaces(container: HTMLElement): Element[] {
  return [...container.querySelectorAll(".terminal-surface[data-bell]")];
}

/**
 * The tab whose strip entry is showing the attention marker, if any.
 *
 * The marker is a bracketed glyph rather than a coloured dot since the v3 design pass —
 * colour as the only statement of a state is on the instant-reject list, and a 5px dot
 * was exactly that. So the query is the amber tone on the marker's own slot, and the
 * shape is asserted where the vocabulary is, in `app.zones.dom.test.tsx`.
 */
function markedTabs(container: HTMLElement): Element[] {
  return [...container.querySelectorAll('[role="tab"] [data-tab-activity][data-tone="amber"]')];
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
});

// `App` listens on `window` with capture, so a surviving instance would answer the
// next test's events as well as its own.
afterEach(cleanup);

describe("a bell in the pane being watched", () => {
  it("marks_the_pane_border_and_leaves_the_tab_alone", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    expect(markedSurfaces(container)).toHaveLength(0);

    await ring(FIRST_PANE);

    expect(markedSurfaces(container)).toHaveLength(1);
    // Nothing on the tab: the pane that rang is the one on screen, and a marker on the
    // tab already open says nothing the border has not already said.
    expect(markedTabs(container)).toHaveLength(0);
    expect(Object.values(useWorkspace.getState().panes).map((p) => p.bell)).toEqual([
      false,
    ]);
  });

  it("takes_the_border_mark_off_again_rather_than_leaving_it_lit", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await ring(FIRST_PANE);
    expect(markedSurfaces(container)).toHaveLength(1);

    // Real time rather than fake timers: xterm drives its own write buffer from timers,
    // and taking those over turns a terminal into something that no longer parses.
    // 320ms is the pulse plus most of it again — a deadline, not the duration under
    // test, and a mark that never cleared fails here whatever the machine's speed.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 320));
    });

    expect(markedSurfaces(container)).toHaveLength(0);
  });
});

describe("a bell in a pane that is not the focused one", () => {
  it("marks_its_tab_until_the_tab_is_selected", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await splitOff(SECOND_PANE);

    // Splitting focuses the new pane; focus goes back to the first, so the pane about
    // to ring is one nobody is typing into.
    const first = Object.values(useWorkspace.getState().panes).find(
      (p) => p.cwd === FIRST_PANE,
    )!;
    await act(async () => useWorkspace.getState().setActivePane(first.id));

    await ring(SECOND_PANE);

    expect(markedTabs(container)).toHaveLength(1);
    expect(markedTabs(container)[0]!.getAttribute("title")).toBe(
      "A pane in this tab rang the bell or sent a notification",
    );
    // Marked on the pane that rang, and only that one.
    const belled = Object.values(useWorkspace.getState().panes).filter((p) => p.bell);
    expect(belled.map((p) => p.cwd)).toEqual([SECOND_PANE]);

    // Selecting the tab is the acknowledgement, including when it is the tab already
    // open — which is the only way to answer a marker raised by a split sibling.
    const tabId = useWorkspace.getState().activeTabId!;
    await act(async () => useWorkspace.getState().setActiveTab(tabId));

    expect(markedTabs(container)).toHaveLength(0);
    expect(Object.values(useWorkspace.getState().panes).some((p) => p.bell)).toBe(false);
  });

  it("is_answered_by_moving_into_the_pane_itself", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    const second = await splitOff(SECOND_PANE);

    const first = Object.values(useWorkspace.getState().panes).find(
      (p) => p.cwd === FIRST_PANE,
    )!;
    await act(async () => useWorkspace.getState().setActivePane(first.id));
    await ring(SECOND_PANE);
    expect(markedTabs(container)).toHaveLength(1);

    await act(async () => useWorkspace.getState().setActivePane(second));

    expect(markedTabs(container)).toHaveLength(0);
  });
});

describe("a bell rung while another surface is on screen", () => {
  it("marks_the_tab_even_though_the_pane_is_the_focused_one", async () => {
    // The pane that rings here is the tab's active pane, which is normally the one case
    // that needs no tab marker: its own border pulses instead. That reasoning stopped
    // holding when the terminal surface became something that stays mounted behind
    // History, Plan, Agents and Review — hidden rather than unmounted, so a command
    // survives being looked away from — because the pulse is then drawn inside a
    // `display: none` subtree. With the tab marker suppressed on top of that, a program
    // that rang while the user was reading History left no trace anywhere at all.
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    await act(async () => useWorkspace.getState().setSurface("history"));
    await ring(FIRST_PANE);

    expect(markedTabs(container)).toHaveLength(1);
    expect(Object.values(useWorkspace.getState().panes).some((p) => p.bell)).toBe(true);
  });

  it("is_answered_by_coming_back_to_the_panes", async () => {
    // The only answer available: the tab it is on was the selected one the whole time,
    // so selecting it cannot be what clears it.
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await act(async () => useWorkspace.getState().setSurface("history"));
    await ring(FIRST_PANE);
    expect(markedTabs(container)).toHaveLength(1);

    await act(async () => useWorkspace.getState().setSurface("terminal"));

    expect(markedTabs(container)).toHaveLength(0);
  });
});

describe("the visual bell switched off", () => {
  it("leaves_the_border_and_the_tab_unmarked", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await splitOff(SECOND_PANE);
    const first = Object.values(useWorkspace.getState().panes).find(
      (p) => p.cwd === FIRST_PANE,
    )!;
    await act(async () => useWorkspace.getState().setActivePane(first.id));

    await act(async () => useWorkspace.getState().setAppearance({ visualBell: false }));
    await ring(SECOND_PANE);

    // Both halves of the setting, because both are visual: the setting would be a
    // half-truth if the tab still lit.
    expect(markedSurfaces(container)).toHaveLength(0);
    expect(markedTabs(container)).toHaveLength(0);
    expect(Object.values(useWorkspace.getState().panes).some((p) => p.bell)).toBe(false);
  });
});

describe("the audible bell", () => {
  it("stays_silent_until_it_is_switched_on", async () => {
    // jsdom implements no Web Audio, so this is a stand-in rather than a replacement.
    // It records the two things that decide whether a sound happens at all: that a
    // context was opened, and that an oscillator was started.
    const started: number[] = [];
    class RecordingContext {
      currentTime = 0;
      state = "running";
      destination = {};
      resume(): void {}
      createGain() {
        return {
          gain: {
            setValueAtTime: () => {},
            linearRampToValueAtTime: () => {},
            exponentialRampToValueAtTime: () => {},
          },
          connect: (node: unknown) => node,
        };
      }
      createOscillator() {
        return {
          type: "sine",
          frequency: { value: 0 },
          connect: (node: unknown) => node,
          start: (at: number) => started.push(at),
          stop: () => {},
        };
      }
    }
    vi.stubGlobal("AudioContext", RecordingContext);

    backend();
    const { container } = await mountApp();
    await panesReady(1);

    // Default settings. The bell is seen, not heard.
    await ring(FIRST_PANE);
    expect(started).toEqual([]);

    await act(async () => useWorkspace.getState().setAppearance({ audibleBell: true }));
    await ring(FIRST_PANE);

    // One tone per bell, not one per byte of the line it arrived in.
    expect(started).toHaveLength(1);

    await ring(FIRST_PANE);
    expect(started).toHaveLength(2);

    // #1011: a muted tab makes no sound of Tervin's own either, and the bell is still seen.
    const s = useWorkspace.getState();
    await act(async () => s.setTabsMuted([s.tabs[0]!.id], true));
    await ring(FIRST_PANE);
    expect(started).toHaveLength(2);
    expect(markedSurfaces(container)).toHaveLength(1);

    vi.unstubAllGlobals();
  });
});
