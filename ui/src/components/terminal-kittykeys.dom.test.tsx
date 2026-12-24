/**
 * @vitest-environment jsdom
 *
 * The kitty keyboard protocol through a mounted pane (#331): real xterm, real keydowns on
 * its helper textarea, the product's own `onData` path, and `pty_write` watched. The
 * encoding itself is pinned in `lib/kittykeyboard.dom.test.ts`; this is the wiring, and
 * the promise that a program which never asks sees exactly the bytes it saw before.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { leaf } from "../lib/panes";
import { TerminalPane, paneObservability, serialisePane } from "./TerminalPane";

const P = "pane_kitty";
let feed: ((bytes: Uint8Array) => void) | null = null;

beforeAll(() => {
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
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    });
  }
});

beforeEach(() => {
  window.localStorage.setItem("tervin.renderer.force", "dom");
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = onOutput;
    return {
      pane_id: "backend_kitty",
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    panes: {
      [P]: { id: P, title: "Shell", cwd: "/fixture", threadId: null, exited: false, exitCode: null, bell: false },
    },
    tabs: [{ id: "tab", title: "Shell", titlePinned: false, root: leaf(P), activePaneId: P, zoomedPaneId: null }],
    activeTabId: "tab",
    broadcast: null,
    notices: [],
  });
});

afterEach(() => {
  useWorkspace.setState({ panes: {}, tabs: [], broadcast: null });
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
  feed = null;
});

async function open(): Promise<HTMLTextAreaElement> {
  const view = render(<TerminalPane paneId={P} active onFocus={() => {}} />);
  await waitFor(() => expect(paneObservability(P)).toEqual({ kind: "observed" }));
  await waitFor(() => expect(feed).not.toBeNull());
  return view.container.querySelector("textarea")!;
}

/** What the program wrote, once xterm has read it. */
async function program(bytes: string, marker: string): Promise<void> {
  feed!(new TextEncoder().encode(bytes + marker));
  await waitFor(() => expect(serialisePane(P)).toContain(marker));
}

function written(): string[] {
  return vi.mocked(api.ptyWrite).mock.calls.map(([, b]) => new TextDecoder().decode(b));
}

/** Keys whose legacy bytes the protocol changes once a program asks for flag 1. */
function press(textarea: HTMLTextAreaElement): void {
  fireEvent.keyDown(textarea, { key: "i", code: "KeyI", keyCode: 73, ctrlKey: true });
  fireEvent.keyDown(textarea, { key: "Escape", code: "Escape", keyCode: 27 });
  fireEvent.keyDown(textarea, { key: "Enter", code: "Enter", keyCode: 13, shiftKey: true });
  fireEvent.keyDown(textarea, { key: "Enter", code: "Enter", keyCode: 13 });
}

describe("the kitty keyboard protocol in a pane", () => {
  it("sends legacy bytes to a program that never asked", async () => {
    const textarea = await open();
    vi.mocked(api.ptyWrite).mockClear();
    press(textarea);
    expect(written()).toEqual(["\t", "\x1b", "\x1b\r", "\r"]);
  });

  it("encodes keys once a program pushes flags, and goes back when it pops them", async () => {
    const textarea = await open();
    await program("\x1b[>1u", "PUSHED");
    vi.mocked(api.ptyWrite).mockClear();
    press(textarea);
    expect(written()).toEqual(["\x1b[105;5u", "\x1b[27u", "\x1b[13;2u", "\r"]);

    await program("\x1b[<u", "POPPED");
    vi.mocked(api.ptyWrite).mockClear();
    press(textarea);
    expect(written()).toEqual(["\t", "\x1b", "\x1b\r", "\r"]);
  });

  it("answers a program's query", async () => {
    await open();
    vi.mocked(api.ptyWrite).mockClear();
    await program("\x1b[>3u\x1b[?u", "ASKED");
    await waitFor(() => expect(written()).toEqual(["\x1b[?3u"]));
  });
});
