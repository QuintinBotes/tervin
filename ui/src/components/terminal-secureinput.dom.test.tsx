/**
 * @vitest-environment jsdom
 *
 * What the window does while a pane is reading input it does not echo.
 *
 * Spec 18.4 calls this "a real defect being closed, not a feature", and the defect has a
 * demonstrable shape: **broadcast**. Type a `sudo` password into a pane under broadcast
 * and every keystroke is duplicated into the other members — where echo is on, so the
 * password is drawn on those screens, captured into those panes' Blocks, and serialised
 * into their saved scrollback. The pane you typed it into is the only one not echoing.
 *
 * So the claims here are the window's half of the gate: the fan-out stops while any pane
 * the broadcast covers is holding one, the rail says why rather than leaving three shells
 * silently not receiving anything, the pane wears a mark for as long as it holds, and a
 * paste into such a pane is not kept in the list the paste picker offers back.
 *
 * Everything below the IPC boundary is real, in the register of
 * `terminal-broadcast.dom.test.tsx`: three real xterm `Terminal`s, real helper textareas,
 * real `keydown` events, the product's own `onData` path, the real store and the real
 * paste ring. `pty_write` is watched rather than replaced, because it *is* the assertion.
 *
 * What this deliberately does not claim: that a `sudo` prompt produces the event. That
 * is the pty master's line discipline and is asserted against real programs in
 * `crates/terminal-core/tests/secure_input.rs`, over both transports. Here the event is
 * delivered exactly as the host emits it, and nothing else about it is assumed.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import {
  BROADCAST_SECURE_INPUT_NOTICE,
  DEFAULT_APPEARANCE,
  useWorkspace,
  type Pane,
} from "../lib/store";
import { clear as clearPasteboard, entries as pasteboardEntries } from "../lib/pasteboard";
import { leaf, splitPane, type PaneNode } from "../lib/panes";
import { SECURE_INPUT_LABEL, TerminalPane, paneObservability } from "./TerminalPane";

const TAB = "tab_secure";
const A = "pane_a";
const B = "pane_b";
const C = "pane_c";

/** The PTY output callback each pane handed `ptySpawn`, by pane id. */
const feeds = new Map<string, (bytes: Uint8Array) => void>();

/**
 * Every handler subscribed to each event, in mount order.
 *
 * A list rather than one handler per name, unlike the single-pane fixtures: three panes
 * each subscribe to `pane://secure-input` and each filters on its own backend id, so a
 * map that kept the last one would deliver every event to pane C.
 */
let listeners: Map<string, Array<(payload: unknown) => void>>;

/** A password, in the shape somebody would paste one. */
const PASSWORD = "correct-horse-battery-staple";

beforeAll(() => {
  // jsdom gaps rather than product behaviour, exactly as in `terminal-broadcast.dom.test.tsx`.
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

/** A pane record in the shape the store holds one, with its own directory. */
function pane(id: string): Pane {
  return {
    id,
    title: "Shell",
    cwd: `/fixture/${id}`,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
}

beforeEach(() => {
  // No GPU and no 2D canvas here. Pinning the renderer keeps this about the input path.
  window.localStorage.setItem("tervin.renderer.force", "dom");
  listeners = new Map();
  feeds.clear();
  clearPasteboard();

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "scrollbackLoad").mockResolvedValue(null);
  // Read by `supervisorChanged` when a pane loses its supervisor. `refreshEnvironment`
  // handles its own failure — a read that could not be made leaves the previous answer
  // standing — so a refusal here is a supported path rather than a hole in the fixture.
  vi.spyOn(api, "environment").mockRejectedValue(new Error("no host in this fixture"));
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const held = listeners.get(event) ?? [];
    held.push(handler as (payload: unknown) => void);
    listeners.set(event, held);
    return Promise.resolve(() => {});
  });
  vi.spyOn(api, "ptySpawn").mockImplementation(async (request, onOutput) => {
    const asked = request.cwd?.split("/").pop() ?? "unknown";
    feeds.set(asked, onOutput);
    return {
      pane_id: `backend_${asked}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });

  const root: PaneNode = splitPane(splitPane(leaf(A), A, "row", B), B, "row", C);
  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    panes: { [A]: pane(A), [B]: pane(B), [C]: pane(C) },
    tabs: [
      {
        id: TAB,
        title: "Shell",
        titlePinned: false,
        root,
        activePaneId: A,
        zoomedPaneId: null,
      },
    ],
    activeTabId: TAB,
    broadcast: null,
    notices: [],
    dismissedNotices: [],
  });
});

afterEach(() => {
  // The records go before the unmount, for the reason `terminal-broadcast.dom.test.tsx`
  // gives: a pane still in the store when it unmounts keeps its terminal for a mount
  // that is about to adopt it, and that terminal would be carried into the next test.
  useWorkspace.setState({ panes: {}, tabs: [], broadcast: null });
  cleanup();
  clearPasteboard();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

/** Mount the tab's panes, focus on the first, and wait for all three shells. */
async function openPanes() {
  const view = render(
    <>
      {[A, B, C].map((id) => (
        <TerminalPane key={id} paneId={id} active={id === A} onFocus={() => {}} />
      ))}
    </>,
  );
  for (const id of [A, B, C]) {
    await waitFor(() => expect(paneObservability(id)).toEqual({ kind: "observed" }));
  }
  await waitFor(() => expect(feeds.size).toBe(3));
  await waitFor(() => expect(listeners.get("pane://secure-input")?.length).toBe(3));
  return view;
}

/**
 * Deliver the host's `pane://secure-input` to every pane, as the host emits it.
 *
 * Broadcast to all three handlers on purpose: that is what a Tauri event does, and each
 * pane's own filter on the backend id is part of what is under test — an event delivered
 * only to the pane it is about would never catch a listener that stopped filtering.
 */
async function secureInput(paneId: string, active: boolean) {
  const handlers = listeners.get("pane://secure-input") ?? [];
  if (handlers.length === 0) throw new Error("no pane subscribed to pane://secure-input");
  await act(async () => {
    for (const handler of handlers) {
      handler({ paneId: `backend_${paneId}`, active } satisfies api.PaneSecureInput);
    }
  });
}

/** The surface each pane was drawn into, in mount order. */
function surfaces(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(".terminal-surface")];
}

/** What a pane's secure-input mark says, or null when it is not wearing one. */
function mark(surface: HTMLElement): string | null {
  return surface.querySelector('[data-testid="secure-input-strip"]')?.textContent ?? null;
}

/** xterm's helper textarea: where a keystroke lands in a browser, and here. */
function keyboard(surface: HTMLElement): HTMLTextAreaElement {
  const textarea = surface.querySelector("textarea");
  if (!textarea) throw new Error("xterm did not create its helper textarea");
  return textarea as HTMLTextAreaElement;
}

/** Every `pty_write` since the last {@link forget}, as `[backend id, text]`. */
function writes(): [string, string][] {
  return vi
    .mocked(api.ptyWrite)
    .mock.calls.map(([id, bytes]) => [id, new TextDecoder().decode(bytes)]);
}

/** Start counting writes again, so an assertion is about one keystroke. */
function forget(): void {
  vi.mocked(api.ptyWrite).mockClear();
}

/**
 * Dispatch a real paste event carrying `text`.
 *
 * `ClipboardEvent` is not constructible in jsdom, so the payload is attached to a real
 * `Event` of the right type — the same fixture `terminal-paste.dom.test.tsx` uses, and
 * for the same reason: what is under test is the decision the listener makes, which does
 * not depend on the event's class.
 */
function paste(target: HTMLTextAreaElement, text: string) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
  fireEvent(target, event);
}

/** Type one character into a pane, the way a keystroke arrives in a browser. */
function type(surface: HTMLElement, key: string, keyCode: number): void {
  fireEvent.keyDown(keyboard(surface), { key, keyCode });
}

/** Switch broadcast on or off through the action the chord and the palette both call. */
async function toggleBroadcast(): Promise<void> {
  await act(async () => {
    useWorkspace.getState().toggleBroadcast();
  });
}

/** The rail's sentence about a held broadcast, or undefined when it is not saying one. */
function held(): string | undefined {
  return useWorkspace.getState().notices.find((n) => n === BROADCAST_SECURE_INPUT_NOTICE());
}

describe("Secure input", () => {
  it("broadcast_sends_nothing_while_any_target_pane_holds_secure_input", async () => {
    const { container } = await openPanes();
    await toggleBroadcast();

    // The control first, in the same test: without it, "no write reached B" would be
    // true of a broadcast that was never working.
    forget();
    type(surfaces(container)[0]!, "l", 76);
    await waitFor(() => expect(writes()).toHaveLength(3));

    // Pane B, which has focus nowhere near it, reaches a password prompt.
    await secureInput(B, true);

    forget();
    type(surfaces(container)[0]!, "s", 83);
    // The pane being typed in still receives its own keystroke — that is the shell in
    // front of you, and refusing it would make the keyboard stop working. What must not
    // happen is the copy into the panes that are echoing.
    await waitFor(() => expect(writes()).toEqual([["backend_pane_a", "s"]]));
    expect(writes().map(([id]) => id)).not.toContain("backend_pane_b");
    expect(writes().map(([id]) => id)).not.toContain("backend_pane_c");
  });

  it("the_source_pane_holding_the_prompt_fans_nothing_out_either", async () => {
    const { container } = await openPanes();
    await toggleBroadcast();

    // The direction the leak actually runs in: the password is typed *into* the pane
    // that is not echoing, and every other member echoes and captures it.
    await secureInput(A, true);

    forget();
    type(surfaces(container)[0]!, "p", 80);
    await waitFor(() => expect(writes()).toEqual([["backend_pane_a", "p"]]));
  });

  it("the_rail_says_why_the_broadcast_stopped_and_takes_it_back_when_it_resumes", async () => {
    const { container } = await openPanes();
    await toggleBroadcast();
    expect(held()).toBeUndefined();

    await secureInput(B, true);
    type(surfaces(container)[0]!, "s", 83);

    // Three shells silently not receiving what you type is exactly the kind of thing a
    // terminal must not do without saying so.
    await waitFor(() => expect(held()).toBe(BROADCAST_SECURE_INPUT_NOTICE()));
    expect(held()).toContain("does not echo");

    await secureInput(B, false);
    forget();
    type(surfaces(container)[0]!, "t", 84);

    // And it resumes, both in what is delivered and in what the rail claims. A gate that
    // never re-opened would be a broadcast that silently stopped working for the session.
    await waitFor(() => expect(writes()).toHaveLength(3));
    expect(writes().sort()).toEqual([
      ["backend_pane_a", "t"],
      ["backend_pane_b", "t"],
      ["backend_pane_c", "t"],
    ]);
    expect(held()).toBeUndefined();
  });

  it("the_pane_holding_the_prompt_says_so_and_the_others_do_not", async () => {
    const { container } = await openPanes();
    expect(surfaces(container).map(mark)).toEqual([null, null, null]);

    await secureInput(B, true);

    // Only the pane it is about, which is the whole reason the signal is the pty's own
    // termios rather than macOS's process-global secure-event-input flag.
    await waitFor(() =>
      expect(surfaces(container).map(mark)).toEqual([null, SECURE_INPUT_LABEL(), null]),
    );
    expect(SECURE_INPUT_LABEL()).toContain("does not echo");

    await secureInput(B, false);
    await waitFor(() => expect(surfaces(container).map(mark)).toEqual([null, null, null]));
  });

  it("a_paste_into_a_pane_holding_the_prompt_is_not_kept_in_the_paste_ring", async () => {
    const { container } = await openPanes();

    // The control, again in the same test: an ordinary paste is kept, which is what the
    // paste picker is for and what makes the refusal below a refusal.
    paste(keyboard(surfaces(container)[1]!), "echo hello");
    await waitFor(() => expect(pasteboardEntries()).toEqual(["echo hello"]));

    await secureInput(B, true);

    paste(keyboard(surfaces(container)[1]!), PASSWORD);

    // The ring is in memory and cleared only by quitting, and the picker shows it on a
    // chord. A password pasted at a prompt would sit in it for the rest of the session.
    await waitFor(() => expect(pasteboardEntries()).toEqual(["echo hello"]));
    expect(pasteboardEntries()).not.toContain(PASSWORD);
  });

  it("a_paste_into_a_pane_that_is_not_holding_one_is_still_kept", async () => {
    const { container } = await openPanes();

    // Pane B is at a prompt; pane C is not, and its paste is nobody else's business.
    await secureInput(B, true);

    paste(keyboard(surfaces(container)[2]!), "echo elsewhere");

    await waitFor(() => expect(pasteboardEntries()).toEqual(["echo elsewhere"]));
  });

  it("a_pane_whose_supervisor_goes_stops_claiming_a_prompt_it_can_no_longer_see", async () => {
    const { container } = await openPanes();
    await secureInput(B, true);
    await waitFor(() =>
      expect(mark(surfaces(container)[1]!)).toBe(SECURE_INPUT_LABEL()),
    );

    const handlers = listeners.get("pane://supervisor-lost") ?? [];
    expect(handlers.length).toBe(3);
    await act(async () => {
      for (const handler of handlers) {
        handler({
          pane_id: `backend_${B}`,
          reason: "the daemon closed the connection",
        } satisfies api.SupervisorLost);
      }
    });

    // The pane may still be at the prompt. This window cannot see, and a mark left
    // standing would be a reading that stopped arriving drawn as a current one — the
    // banner about the lost supervisor is the sentence that is still true.
    await waitFor(() => expect(surfaces(container).map(mark)).toEqual([null, null, null]));
    expect(useWorkspace.getState().panes[B]?.secureInput).toBeUndefined();
  });

  it("a_pane_that_exits_while_holding_a_prompt_stops_claiming_one", async () => {
    const { container } = await openPanes();
    await toggleBroadcast();
    await secureInput(B, true);
    await waitFor(() => expect(mark(surfaces(container)[1]!)).toBe(SECURE_INPUT_LABEL()));
    // The rail's sentence is raised from the write path, so it exists exactly while the
    // refusal does — which means a keystroke is what puts it there.
    type(surfaces(container)[0]!, "s", 83);
    await waitFor(() => expect(held()).toBe(BROADCAST_SECURE_INPUT_NOTICE()));

    // An SSH pane sitting at `password:` whose connection drops: the pty ends with ECHO
    // still clear, so the last thing this window was told about it is `active: true`.
    // The host clears its own record on the exit and sends no `active: false` for it —
    // there is no pane left for one to be about — so the window has to drop its copy
    // here or nothing ever will.
    const handlers = listeners.get("pane://exited") ?? [];
    expect(handlers.length).toBe(3);
    await act(async () => {
      for (const handler of handlers) {
        handler({ paneId: `backend_${B}`, exitCode: 255 });
      }
    });

    // The pane record survives the exit — it draws "[process exited]" and an offer to
    // reconnect — which is exactly why a claim left on it would never clear: the amber
    // border and its strip would go on describing a process that does not exist, the
    // broadcast would stay held with a notice nothing could lift, and the session write
    // would go on skipping that pane for the rest of the run.
    await waitFor(() => expect(surfaces(container).map(mark)).toEqual([null, null, null]));
    expect(useWorkspace.getState().panes[B]?.exited).toBe(true);
    expect(Object.hasOwn(useWorkspace.getState().panes[B] ?? {}, "secureInput")).toBe(false);

    // And the broadcast is a broadcast again: the keys are delivered and the rail takes
    // its sentence back. A flag left set here is the failure that has no way out — the
    // pane is dead, so no further `pane://secure-input` is ever coming for it.
    forget();
    type(surfaces(container)[0]!, "t", 84);
    // Two rather than three: the dead pane has no session left to write to, which is a
    // different fact from the one under test and is why it is spelled out here.
    await waitFor(() =>
      expect(writes().sort()).toEqual([
        ["backend_pane_a", "t"],
        ["backend_pane_c", "t"],
      ]),
    );
    expect(held()).toBeUndefined();
  });

  it("a_pane_that_stops_being_named_by_the_event_stops_claiming_it", async () => {
    const { container } = await openPanes();
    await secureInput(B, true);
    await waitFor(() => expect(useWorkspace.getState().panes[B]?.secureInput).toBe(true));

    // The field is dropped rather than set to false, so a session snapshot cannot carry
    // a claim about a prompt inside a process that will not exist after a restart.
    await secureInput(B, false);
    await waitFor(() =>
      expect(Object.hasOwn(useWorkspace.getState().panes[B] ?? {}, "secureInput")).toBe(false),
    );
    expect(surfaces(container).map(mark)).toEqual([null, null, null]);
  });
});
