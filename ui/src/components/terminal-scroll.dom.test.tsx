/**
 * @vitest-environment jsdom
 *
 * What happens to the viewport while output arrives, and how to get back to the bottom.
 *
 * Most of this behaviour is xterm's, and that is the reason the file exists rather than a
 * reason not to write it. Holding position while a build streams and returning to the
 * bottom when you type are both things xterm does — so Tervin ships them by not breaking
 * them, and "we did not break it" is a claim only a test can make. What is Tervin's own
 * is the strip: how far behind you are, and a control that closes the distance.
 *
 * Everything here is real except the Tauri boundary. A real `Terminal`, opened; bytes
 * arriving through the `onOutput` callback `ptySpawn` is handed, which is how PTY output
 * reaches a pane; real `keydown` events on xterm's own helper textarea, which is where a
 * keystroke lands in a browser. Nothing reads a private field of the terminal: the
 * distance is read out of the strip, which is what a user reads.
 *
 * The scroll gesture is Shift-PageUp rather than a wheel event, and that is jsdom's
 * limit rather than a choice: xterm scrolls a wheel by writing `scrollTop` on its
 * viewport element, and jsdom performs no layout, so nothing there scrolls.
 *
 * **The two gestures do not share a route, and that is the point of the last test
 * here.** Shift-PageUp reaches `BufferService.scrollLines(disp)` with no suppression and
 * `onScroll` fires. A wheel or trackpad reaches `Viewport.handleWheel`, which writes
 * `scrollTop`; the DOM `scroll` event that follows reaches `Viewport._handleScroll`,
 * which asks for the move with `suppressScrollEvent: true`, and `scrollLines` then fires
 * nothing (`@xterm/xterm@5.5.0`, `BufferService.ts:147`). So the pane listens to the
 * viewport element's `scroll` event as well, and the last test asserts that listener is
 * attached to the element xterm actually created.
 *
 * That is a wiring claim, not a gesture claim, and the difference is written down rather
 * than glossed: the suppressed path cannot be driven here. jsdom reports `offsetParent`
 * as null, so xterm's own `_handleScroll` returns before it asks for anything, and
 * `Viewport._currentRowHeight` is 0 because nothing is measured — both were checked
 * against a real `Terminal` in this environment rather than assumed. What a trackpad
 * does in a real window is on the manual checklist.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { Terminal } from "@xterm/xterm";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { TerminalPane, paneObservability, serialisePane } from "./TerminalPane";

const PANE = "pane_scroll";

/** The grid xterm is built with, and what a page of scrolling is measured against. */
const ROWS = 24;

/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null = null;

beforeAll(() => {
  // jsdom gaps rather than product behaviour, exactly as in `terminal-select.dom.test.tsx`.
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
  // No GPU and no 2D canvas here. Pinning the renderer keeps this about the buffer.
  window.localStorage.setItem("tervin.renderer.force", "dom");

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = onOutput;
    return {
      pane_id: "backend_scroll",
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

/** Numbered lines, so the buffer's contents say where in the stream they came from. */
function lines(from: number, count: number): string {
  let out = "";
  for (let i = 0; i < count; i++) out += `line ${from + i}\r\n`;
  return out;
}

/** Mount the pane and wait for its session, which is what output depends on. */
async function openPane() {
  const view = render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
  return view;
}

/** Print into the pane the way a PTY does, and wait for the parser to catch up. */
async function output(text: string, lastLine: string) {
  feed!(new TextEncoder().encode(text));
  await waitFor(() => expect(serialisePane(PANE)).toContain(lastLine));
}

/** xterm's helper textarea: where a keystroke lands in a browser, and here. */
function keyboard(container: HTMLElement): HTMLTextAreaElement {
  const textarea = container.querySelector("textarea");
  if (!textarea) throw new Error("xterm did not create its helper textarea");
  return textarea as HTMLTextAreaElement;
}

/** Scroll up a page, as Shift-PageUp does: `rows - 1` lines per press. */
function pageUp(container: HTMLElement, times = 1) {
  for (let i = 0; i < times; i++) {
    fireEvent.keyDown(keyboard(container), { key: "PageUp", keyCode: 33, shiftKey: true });
  }
}

/** What the pane last sent to its shell, decoded — `""` when it has sent nothing. */
function typedToShell(): string {
  const calls = vi.mocked(api.ptyWrite).mock.calls;
  const last = calls[calls.length - 1];
  return last ? new TextDecoder().decode(last[1]) : "";
}

/** The distance the strip is reporting, or null when there is no strip. */
function behind(container: HTMLElement): number | null {
  const strip = container.querySelector('[data-testid="scroll-behind"]');
  if (!strip) return null;
  const match = /^(\d+) lines? below$/.exec(strip.textContent ?? "");
  if (!match) throw new Error(`the strip says something unreadable: ${strip.textContent}`);
  return Number(match[1]);
}

describe("A pane that has been scrolled up", () => {
  it("holds_its_position_while_output_keeps_arriving", async () => {
    const { container } = await openPane();
    await output(lines(1, 200), "line 200");

    pageUp(container, 2);
    const distance = await waitFor(() => {
      const value = behind(container);
      expect(value).toBeGreaterThan(0);
      return value!;
    });
    // Two pages of a 24-row grid. Asserted rather than assumed, because the whole test
    // rests on the viewport having actually moved.
    expect(distance).toBe(2 * (ROWS - 1));

    await output(lines(201, 500), "line 700");

    // The screen did not move: every one of those 500 lines went to the end of the
    // buffer and none of them dragged the view along. Read as a distance rather than as
    // `viewportY` on purpose — `baseY` grew by exactly 500 with no trimming at 10,000
    // lines of scrollback, so a distance that grew by exactly 500 is a viewport that
    // stood still, and it is also the number the user is shown.
    await waitFor(() => expect(behind(container)).toBe(distance + 500));

    // And the output really did arrive; a pane that had stopped writing would pass the
    // assertion above by standing still in both halves.
    expect(serialisePane(PANE)).toContain("line 700");
  });

  it("says_how_far_behind_it_is_and_offers_nothing_at_the_live_end", async () => {
    const { container, queryByRole } = await openPane();
    await output(lines(1, 200), "line 200");

    // The state a pane spends nearly all its life in: nothing to jump to, so no strip
    // and no control. A permanent affordance here would be chrome over the last row of
    // every terminal in the workspace.
    expect(behind(container)).toBeNull();
    expect(queryByRole("button", { name: /Jump to bottom/ })).toBeNull();

    pageUp(container);

    await waitFor(() => expect(behind(container)).toBe(ROWS - 1));
    // The distance is in the control's own name, so it is answered where it is reached
    // rather than announced on every frame of a streaming log.
    expect(queryByRole("button", { name: "Jump to bottom, 23 lines below" })).not.toBeNull();
  });

  it("offers_nothing_once_a_full_screen_program_takes_the_screen", async () => {
    const { container, queryByRole } = await openPane();
    await output(lines(1, 200), "line 200");

    pageUp(container, 2);
    await waitFor(() => expect(behind(container)).toBeGreaterThan(0));

    // `vim` starting: the alternate screen, entered with the sequence a program sends
    // rather than announced to the pane. It scrolls nothing, so the events that keep
    // this strip true never fire — and a strip left behind here would offer to jump to
    // the bottom of a buffer that is not on screen, over an editor drawing its own.
    feed!(new TextEncoder().encode("\x1b[?1049h"));

    await waitFor(() => expect(behind(container)).toBeNull());
    expect(queryByRole("button", { name: /Jump to bottom/ })).toBeNull();
  });

  it("listens_to_the_viewport_element_as_well_as_to_the_buffer", async () => {
    // The one way the wheel fix can be a silent no-op. `.xterm-viewport` is created
    // inside `term.open()`, so a `querySelector` that ran a moment too early would find
    // nothing, `addEventListener` would never be reached, and wheel and trackpad scrolls
    // would go on being invisible with nothing on screen to say so.
    //
    // Counted rather than matched, because every listener involved is called `scroll` and
    // there is nothing about a function to tell them apart. A bare `Terminal` opened the
    // same way is the control: whatever xterm registers on its own viewport it registers
    // in a pane too, so the difference between the two counts is what the pane added —
    // one, and only if the element was there to add it to. Calibrating against xterm
    // rather than against a literal keeps this from failing the next time xterm changes
    // how many of its own it wants.
    const original = Element.prototype.addEventListener;
    let scrollListeners = 0;
    const spy = vi
      .spyOn(Element.prototype, "addEventListener")
      .mockImplementation(function (this: Element, ...args: Parameters<typeof original>) {
        if (args[0] === "scroll" && this.classList?.contains("xterm-viewport")) {
          scrollListeners += 1;
        }
        return original.apply(this, args);
      });

    const bare = document.createElement("div");
    document.body.appendChild(bare);
    const control = new Terminal({ rows: ROWS, cols: 80 });
    control.open(bare);
    const xtermsOwn = scrollListeners;
    control.dispose();
    bare.remove();

    scrollListeners = 0;
    await openPane();
    spy.mockRestore();

    expect(xtermsOwn, "xterm stopped listening to its own viewport").toBeGreaterThan(0);
    expect(scrollListeners).toBe(xtermsOwn + 1);
  });

  it("returns_to_the_bottom_when_the_button_is_pressed", async () => {
    const { container, getByRole } = await openPane();
    await output(lines(1, 200), "line 200");

    pageUp(container, 3);
    await waitFor(() => expect(behind(container)).toBeGreaterThan(0));

    fireEvent.click(getByRole("button", { name: /Jump to bottom/ }));

    // At the end, and the strip is gone with the distance it was reporting.
    await waitFor(() => expect(behind(container)).toBeNull());
    // The keyboard came back with it. A button inside the terminal surface keeps focus
    // after a click, so without the restore the next keystroke would go to the button.
    expect(document.activeElement).toBe(keyboard(container));
  });
});

describe("Typing while scrolled up", () => {
  it("returns_to_the_bottom_by_default", async () => {
    const { container } = await openPane();
    await output(lines(1, 200), "line 200");

    pageUp(container, 2);
    await waitFor(() => expect(behind(container)).toBeGreaterThan(0));

    // One character, as typed at a prompt. This is xterm's `scrollOnUserInput`, and the
    // claim being pinned is that Tervin ships it on: the setting defaults to true and
    // the terminal is built with it.
    fireEvent.keyDown(keyboard(container), { key: "a", keyCode: 65 });

    await waitFor(() => expect(behind(container)).toBeNull());
    expect(typedToShell()).toBe("a");
  });

  it("leaves_the_viewport_alone_when_the_setting_is_off", async () => {
    useWorkspace.setState({
      appearance: { ...DEFAULT_APPEARANCE, scrollOnInput: false },
    });
    const { container } = await openPane();
    await output(lines(1, 200), "line 200");

    pageUp(container, 2);
    const distance = await waitFor(() => {
      const value = behind(container);
      expect(value).toBeGreaterThan(0);
      return value!;
    });

    fireEvent.keyDown(keyboard(container), { key: "a", keyCode: 65 });
    // The keystroke went to the shell either way. This setting is about the viewport,
    // and a version of it that swallowed the key would pass every assertion below.
    expect(typedToShell()).toBe("a");

    // One more line, and the assertion is on where the count lands rather than on it
    // failing to move. The strip is redrawn a frame after the buffer changes, so
    // "unchanged" is also what a stale read looks like a millisecond after a jump that
    // did happen — this waits for a number that only a held viewport can produce, and a
    // pane that had gone to the bottom would show no strip at all.
    await output(lines(201, 1), "line 201");
    await waitFor(() => expect(behind(container)).toBe(distance + 1));
  });
});
