/**
 * @vitest-environment jsdom
 *
 * A click on the line at a marked prompt moves the shell's cursor there (#573).
 *
 * Real except the Tauri boundary, the way `terminal-currentline.dom.test.tsx` is: a real
 * `Terminal`, PTY output through the `onOutput` callback, and the prompt mark as the
 * shell's own `133;B` bytes. What is asserted is what reaches the PTY, because the claim is
 * about keys the shell receives: one arrow per character, and nothing at all where the
 * line is not a prompt's.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { TerminalPane, currentLine, paneObservability } from "./TerminalPane";
import { fromItsShell } from "../signedmarks.harness";

const PANE = "pane_clickmove";
const PROMPT = "$ ";
const PROMPT_END = "\x1b]133;B\x07";
const COMMAND_START = "\x1b]133;C\x07";
const CELL_WIDTH = 8;
const CELL_HEIGHT = 18;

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
  window.localStorage.setItem("tervin.renderer.force", "dom");
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = fromItsShell(onOutput);
    return {
      pane_id: "backend_clickmove",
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

function output(text: string) {
  feed!(new TextEncoder().encode(text));
}

/** Mount the pane and give its screen a measured 80 × 24 grid of cells. */
async function openPane() {
  const view = render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
  const screen = view.container.querySelector(".xterm-screen")!;
  const rect = { left: 0, top: 0, width: 80 * CELL_WIDTH, height: 24 * CELL_HEIGHT };
  screen.getBoundingClientRect = () =>
    ({ ...rect, right: rect.width, bottom: rect.height, x: 0, y: 0, toJSON: () => ({}) }) as DOMRect;
  return screen;
}

/** A plain click on a cell of the first screen row: pressed and released where it landed. */
function click(screen: Element, column: number) {
  const at = { button: 0, clientX: (column + 0.5) * CELL_WIDTH, clientY: 0.5 * CELL_HEIGHT };
  fireEvent.mouseDown(screen, at);
  fireEvent.mouseUp(screen, at);
}

/** The bytes the pane sent its PTY, joined. */
function sent(): string {
  const decoder = new TextDecoder();
  return (api.ptyWrite as unknown as ReturnType<typeof vi.fn>).mock.calls
    .map((call) => decoder.decode(call[1] as Uint8Array))
    .join("");
}

function clearSent() {
  (api.ptyWrite as unknown as ReturnType<typeof vi.fn>).mockClear();
}

describe("Clicking on the line at a prompt", () => {
  it("sends_one_left_arrow_per_character_back_to_the_click", async () => {
    const screen = await openPane();
    output(PROMPT + PROMPT_END + "git status");
    await waitFor(() => expect(currentLine(PANE)).toBe("git status"));
    clearSent();

    // On the `s` of `status`: six characters back from the end of the line.
    click(screen, PROMPT.length + "git ".length);

    expect(sent()).toBe("\x1b[D".repeat(6));
  });

  it("sends_right_arrows_and_stops_at_the_end_of_the_typed_text", async () => {
    const screen = await openPane();
    output(PROMPT + PROMPT_END + "git status" + "\x1b[6D");
    await waitFor(() => expect(currentLine(PANE)).toBe("git "));
    clearSent();

    // Far past the end of the line: the cursor goes to the end and no further.
    click(screen, 60);

    expect(sent()).toBe("\x1b[C".repeat(6));
  });

  it("counts_a_wide_character_as_one_key", async () => {
    const screen = await openPane();
    output(PROMPT + PROMPT_END + "echo 日本");
    await waitFor(() => expect(currentLine(PANE)).toBe("echo 日本"));
    clearSent();

    // On the `日`, which is two cells: two characters back, not four.
    click(screen, PROMPT.length + "echo ".length);

    expect(sent()).toBe("\x1b[D".repeat(2));
  });

  it("sends_nothing_once_the_command_is_running", async () => {
    const screen = await openPane();
    // The shell handed the line to a command and the command printed on the same row: the
    // keys would go to the program, not to a line editor.
    output(PROMPT + PROMPT_END + "cat" + COMMAND_START);
    await waitFor(() => expect(currentLine(PANE)).toBe("cat"));
    clearSent();

    click(screen, PROMPT.length);

    expect(sent()).toBe("");
  });

  it("sends_nothing_where_the_shell_never_marked_a_prompt", async () => {
    const screen = await openPane();
    output(PROMPT + "git status");
    await waitFor(() => expect(currentLine(PANE)).toBeNull());
    clearSent();

    click(screen, PROMPT.length);

    expect(sent()).toBe("");
  });

  it("leaves_a_drag_to_the_selection", async () => {
    const screen = await openPane();
    output(PROMPT + PROMPT_END + "git status");
    await waitFor(() => expect(currentLine(PANE)).toBe("git status"));
    clearSent();

    fireEvent.mouseDown(screen, { button: 0, clientX: 2.5 * CELL_WIDTH, clientY: 9 });
    fireEvent.mouseUp(screen, { button: 0, clientX: 7.5 * CELL_WIDTH, clientY: 9 });

    expect(sent()).toBe("");
  });
});
