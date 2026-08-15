/**
 * @vitest-environment jsdom
 *
 * A step run against a mounted pane.
 *
 * `lib/steprunner.test.ts` covers the sequencing over a fixture pane, and says why: a
 * denial and a pane that closes mid-run are states a real terminal is hard to hold still
 * in. What that file cannot check is the wiring, and the wiring has exactly one way to
 * be wrong that nothing else would notice — **there are two pane ids**. The store keys
 * panes by the id the UI made before a shell existed; `pty_write` and `block://finished`
 * both name the id `pty_spawn` returned. A run that submitted into one and listened for
 * the other would type its first step into the pane, wait for a Block that never matched,
 * and time out ten minutes later with the command sitting finished on screen.
 *
 * So this mounts a real `TerminalPane`, runs a sequence through `livePorts(stepPaneAccess)`
 * — the product's own wiring, not a rebuild of it — and asserts on the id the bytes went
 * to and the id the run listened for. Everything is real except the Tauri boundary.
 *
 * The second thing only a mounted pane can answer is whether a step of several lines may
 * be submitted at all. That turns on `term.modes.bracketedPasteMode`, which is xterm's own
 * reading of the `CSI ? 2004 h` a program wrote — so the mode is turned on here the only
 * way it is ever turned on, by feeding those bytes through the PTY callback.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { livePorts, startStepRun } from "../lib/steprunner";
import { TerminalPane, paneObservability, serialisePane, stepPaneAccess } from "./TerminalPane";

/** The id the store keys this pane by: made in the UI, before any shell existed. */
const PANE = "pane_steprun";
/** The id `pty_spawn` answered with. Every backend event names this one. */
const BACKEND_PANE = "backend_steprun";

/** Every `pty_write`, as the pane id it was sent to and the text it carried. */
let written: { paneId: string; text: string }[];
/** Every listener anything registered, in order, by event name. */
let listeners: { event: string; handler: (payload: unknown) => void }[];
/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null;

/** What a program writes to turn bracketed paste on, plus something to wait for. */
const ENABLE_BRACKETED = "\x1b[?2004hBRACKETED-ON";

/** Warp's own two-line `command:`, which `block-engine` keeps as a single step. */
const TWO_LINES = "git push -d origin spike\ngit branch -d spike";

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
  written = [];
  listeners = [];
  feed = null;
  // No GPU and no 2D canvas here. Pinning the renderer keeps this about the ids.
  window.localStorage.setItem("tervin.renderer.force", "dom");

  vi.spyOn(api, "ptyWrite").mockImplementation(async (paneId, data) => {
    written.push({ paneId, text: new TextDecoder().decode(data) });
  });
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockReturnValue(undefined);
  vi.spyOn(api, "rulesEvaluate").mockResolvedValue({
    decision: { decision: "allow", reason: "No rule matched." },
    expansion: null,
  });
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const entry = { event, handler: handler as (payload: unknown) => void };
    listeners.push(entry);
    return Promise.resolve(() => {
      listeners = listeners.filter((l) => l !== entry);
    });
  });
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = onOutput;
    return {
      pane_id: BACKEND_PANE,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });

  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    stepRun: null,
    notices: [],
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
  vi.restoreAllMocks();
});

/** Mount the pane and wait for the session every id below comes from. */
async function openPane() {
  render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
}

/** A finished Block, delivered on the event and in the shape the host sends. */
function finishBlock(command: string, paneId: string) {
  const block: api.BlockSummary = {
    id: `block_${command}`,
    pane_id: paneId,
    thread_id: null,
    command,
    cwd: "/fixture",
    host: "local",
    project: null,
    started_at: "2026-08-12T09:30:00.000Z",
    duration_ms: 12,
    exit_code: 0,
    status: "succeeded",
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
  };
  for (const entry of [...listeners]) {
    if (entry.event === "block://finished") entry.handler(block);
  }
}

/** Let everything already queued run, the way `lib/steprunner.test.ts` does. */
async function settle(): Promise<void> {
  for (let i = 0; i < 16; i++) await Promise.resolve();
}

describe("a step run against a mounted pane", () => {
  it("submits_each_step_to_the_session_the_pane_actually_has", async () => {
    await openPane();

    const handle = startStepRun(
      {
        name: "Release",
        paneId: PANE,
        cwd: "/fixture",
        steps: [
          { name: null, command: "cargo fmt" },
          { name: null, command: "cargo test" },
        ],
      },
      livePorts(stepPaneAccess),
    );
    await settle();

    // The backend's id, not the store's. `pty_write` addressed to `pane_steprun` reaches
    // no shell at all, and would fail silently.
    expect(written).toEqual([{ paneId: BACKEND_PANE, text: "cargo fmt\r" }]);

    finishBlock("cargo fmt", BACKEND_PANE);
    await settle();
    expect(written.map((w) => w.text)).toEqual(["cargo fmt\r", "cargo test\r"]);

    finishBlock("cargo test", BACKEND_PANE);
    expect(await handle.outcome).toEqual({ kind: "completed" });
  });

  it("a_block_finishing_in_another_pane_does_not_advance_this_run", async () => {
    await openPane();

    const handle = startStepRun(
      {
        name: "Release",
        paneId: PANE,
        cwd: "/fixture",
        steps: [
          { name: null, command: "cargo fmt" },
          { name: null, command: "cargo test" },
        ],
      },
      livePorts(stepPaneAccess),
    );
    await settle();

    // The same command, finishing in a different pane — a second tab running the same
    // build. A run filtering on the command alone would advance on this, and a run
    // filtering on the store's pane id would never advance at all.
    finishBlock("cargo fmt", "backend_some_other_pane");
    await settle();
    expect(written.map((w) => w.text)).toEqual(["cargo fmt\r"]);

    finishBlock("cargo fmt", BACKEND_PANE);
    await settle();
    expect(written.map((w) => w.text)).toEqual(["cargo fmt\r", "cargo test\r"]);

    handle.cancel();
    expect(await handle.outcome).toEqual({ kind: "cancelled", at: 1 });
  });

  it("a_multi_line_step_is_framed_only_when_the_program_asked_for_framing", async () => {
    await openPane();

    // The mode is off: nothing has written `CSI ? 2004 h`, which is the state a pane is
    // in until a program says otherwise. A two-line step written here would be two
    // Returns, so the sequence is refused with nothing submitted.
    const refused = startStepRun(
      { name: "Delete branch", paneId: PANE, cwd: "/fixture", steps: [{ name: null, command: TWO_LINES }] },
      livePorts(stepPaneAccess),
    );
    expect((await refused.outcome).kind).toBe("refused");
    expect(written).toEqual([]);

    // Now the program turns it on, through the PTY callback — the only route these bytes
    // ever take. The trailing text is what says xterm's parser has consumed the sequence
    // in front of it; its write queue is asynchronous.
    feed!(new TextEncoder().encode(ENABLE_BRACKETED));
    await waitFor(() => expect(serialisePane(PANE)).toContain("BRACKETED-ON"));

    const handle = startStepRun(
      { name: "Delete branch", paneId: PANE, cwd: "/fixture", steps: [{ name: null, command: TWO_LINES }] },
      livePorts(stepPaneAccess),
    );
    await settle();

    // One write, to the backend's id, with both lines inside one pair of markers.
    expect(written).toEqual([
      { paneId: BACKEND_PANE, text: `\x1b[200~${TWO_LINES}\x1b[201~\r` },
    ]);

    finishBlock(TWO_LINES, BACKEND_PANE);
    expect(await handle.outcome).toEqual({ kind: "completed" });
  });
});
