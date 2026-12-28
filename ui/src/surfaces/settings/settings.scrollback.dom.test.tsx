/**
 * @vitest-environment jsdom
 *
 * The scrollback control, and the proof a live pane consumes what it sets.
 *
 * `appearance.scrollback` predates its control: every pane has always read it when its
 * terminal is built and again on every appearance change, so the field worked for years
 * of nobody being able to set it. Spec 31.4 adds the row, and these are the two claims
 * that make the row real rather than decorative:
 *
 * - **A change on the slider lands in the record every pane reads, and would survive
 *   the trip to disk.** The second half matters because `setAppearance` persists the
 *   whole record: a value that reached the store but came back mangled through
 *   `appearanceFromStored` would hold until quit and silently revert at launch.
 * - **A live pane consumes the change.** Asserted on behaviour, not on wiring: a marker
 *   is printed into a real terminal, the slider is dragged to the floor, and enough
 *   rows follow to overrun the new bound but not the old one. The marker falling out of
 *   the buffer is something only the lowered bound explains — under the default ten
 *   thousand, twelve hundred rows back is well inside the buffer.
 *
 * Everything is real except the Tauri boundary, as in `terminal-currentline.dom.test.tsx`:
 * a real `Terminal` receiving bytes through the `onOutput` callback `ptySpawn` is
 * handed, the real store, the real `SettingsSurface` next to the real pane.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, appearanceFromStored, useWorkspace } from "../../lib/store";
import { SettingsSurface } from "./SettingsSurface";
import { SCROLLBACK_MAX, SCROLLBACK_MIN } from "./appearance";
import { TerminalPane, paneObservability } from "../../components/TerminalPane";
import { searchTerminals } from "../../components/terminalsearch";
import { mergeLikeTheHost } from "../../settingsrows.harness";

/** The lines the search across panes finds, which reads the whole buffer. */
const find = async (query: string) =>
  (await searchTerminals(query, { caseSensitive: false, perPane: 5, stopped: () => false }, () => {})).hits;

const PANE = "pane_scrollback";
const BACKEND_PANE = "backend_scrollback";

/** A word no shell output would produce by itself, printed as the buffer's oldest row. */
const NEEDLE = "quokka-scrollback";

/**
 * Rows fed after the slider drops: past the floor plus xterm's default 24-row grid
 * (the buffer keeps `scrollback + rows`), with margin, so the marker must fall out —
 * while staying far inside the default 10,000, so under the old bound it would stay.
 */
const OVERRUN = SCROLLBACK_MIN + 200;

/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null = null;

/** Every record `setAppearance` tried to persist, in order. */
let saved: [string, string][];

beforeAll(() => {
  // jsdom gaps rather than product behaviour, exactly as in `terminal-currentline.dom.test.tsx`.
  Element.prototype.scrollIntoView = () => {};
  const global = globalThis as unknown as Record<string, unknown>;
  if (typeof global.ResizeObserver !== "function") {
    global.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (typeof global.matchMedia !== "function") {
    global.matchMedia = (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    });
  }
});

beforeEach(() => {
  feed = null;
  saved = [];
  // No GPU and no 2D canvas here. Pinning the renderer keeps this about the buffer.
  window.localStorage.setItem("tervin.renderer.force", "dom");

  mergeLikeTheHost();
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
  });
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = onOutput;
    return {
      pane_id: BACKEND_PANE,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });

  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    panes: {
      [PANE]: {
        id: PANE,
        title: "Shell",
        cwd: "/fixture",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
      },
    },
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/** PTY output, exactly as the backend delivers it: raw bytes, never JSON. */
function output(text: string) {
  feed!(new TextEncoder().encode(text));
}

describe("the scrollback control", () => {
  it("shows_the_stored_value_and_a_change_round_trips_through_the_record", async () => {
    const view = render(<SettingsSurface />);
    const slider = view.getByTestId("scrollback-lines") as HTMLInputElement;

    // What the record holds is what the control shows, in both places it says it.
    expect(slider.value).toBe(String(DEFAULT_APPEARANCE.scrollback));
    expect(
      view.getByText(`Scrollback · ${DEFAULT_APPEARANCE.scrollback.toLocaleString()} lines`),
    ).toBeTruthy();

    // The floor and ceiling are the input's own attributes, so no position the slider
    // can reach asks a pane for a value the bounds' reasoning rejects.
    expect(Number(slider.min)).toBe(SCROLLBACK_MIN);
    expect(Number(slider.max)).toBe(SCROLLBACK_MAX);

    fireEvent.change(slider, { target: { value: "50000" } });

    expect(useWorkspace.getState().appearance.scrollback).toBe(50_000);
    // The label re-reads the record the control wrote: control → store → control.
    expect(view.getByText(`Scrollback · ${(50_000).toLocaleString()} lines`)).toBeTruthy();

    // And the next launch would read the same number back. "appearance" is the store's
    // own key for the record, private to it; mirrored here rather than imported.
    await act(async () => {});
    const stored = saved.filter(([key]) => key === "appearance").at(-1)?.[1];
    expect(stored).toBeTruthy();
    expect(appearanceFromStored(JSON.parse(stored!)).scrollback).toBe(50_000);
  });

  it("lowering_scrollback_reaches_a_live_pane_whose_oldest_rows_are_let_go", async () => {
    // The real pane and the real panel side by side, joined by nothing but the store —
    // which is the actual wiring, since Settings and a pane never hold each other.
    const view = render(
      <>
        <TerminalPane paneId={PANE} active onFocus={() => {}} />
        <SettingsSurface />
      </>,
    );
    await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));

    // The marker becomes the buffer's oldest row, and is findable before anything moves.
    output(`${NEEDLE}\r\n`);
    await waitFor(async () => expect(await find(NEEDLE)).toHaveLength(1));

    fireEvent.change(view.getByTestId("scrollback-lines"), {
      target: { value: String(SCROLLBACK_MIN) },
    });
    expect(useWorkspace.getState().appearance.scrollback).toBe(SCROLLBACK_MIN);

    // Numbered so a surviving late row can be asked for by name.
    output(
      Array.from({ length: OVERRUN }, (_, i) => `filler-${String(i).padStart(5, "0")}`).join(
        "\r\n",
      ) + "\r\n",
    );

    // Generous because xterm's write queue is asynchronous and seventeen kilobytes of
    // filler parse across several callbacks; the pass is normally immediate.
    await waitFor(
      async () => {
        // The buffer is alive and being read — the youngest filler row answers…
        expect(await find(`filler-${String(OVERRUN - 1).padStart(5, "0")}`)).toHaveLength(1);
        // …and the marker fell off its far end, which only the lowered bound explains.
        expect(await find(NEEDLE)).toHaveLength(0);
      },
      { timeout: 5000 },
    );
  });
});
