/**
 * @vitest-environment jsdom
 *
 * Inline suggestions from this project's history (#567).
 *
 * Real except the Tauri boundary, as in `terminal-clickmove.dom.test.tsx`. The claims are
 * what reaches the PTY and when: nothing while a suggestion is only drawn, the rest of the
 * command on the accept key, and the history asked for by this project's name alone.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import type { ShellEnvironment } from "../lib/api";
import { TerminalPane, currentLine, paneObservability } from "./TerminalPane";
import { fromItsShell } from "../signedmarks.harness";

const PANE = "pane_suggest";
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
      pane_id: "backend_suggest",
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
  vi.spyOn(api, "commandHistory").mockImplementation(async (_query, project) =>
    project === "proj"
      ? [
          { command: "git status", uses: 3, age_hours: 1, failed_last_time: false },
          { command: "git stash pop", uses: 1, age_hours: 2, failed_last_time: false },
        ]
      : [{ command: "git stranger-project", uses: 9, age_hours: 0, failed_last_time: false }],
  );
  useWorkspace.setState({
    environment: { project_root: "/work/proj" } as ShellEnvironment,
    appearance: { ...DEFAULT_APPEARANCE, inlineSuggestions: true },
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

function ghost(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[data-inline-suggestion]");
}

function press(key: string, init: KeyboardEventInit = {}) {
  const textarea = document.querySelector("textarea")!;
  // `keyCode` as well, because xterm encodes an arrow from it rather than from `key`.
  fireEvent.keyDown(textarea, { key, keyCode: key === "ArrowRight" ? 39 : 0, ...init });
}

/** At a marked prompt with `typed` echoed, and the history read once already. */
async function typedAtPrompt(typed: string) {
  await openPane();
  output(PROMPT + PROMPT_END);
  await waitFor(() => expect(currentLine(PANE)).toBe(""));
  await waitFor(() => expect(api.commandHistory).toHaveBeenCalled());
  output(typed);
  await waitFor(() => expect(currentLine(PANE)).toBe(typed));
}

describe("Inline suggestions from history", () => {
  it("draws_the_rest_dim_and_types_nothing_until_the_accept_key", async () => {
    await typedAtPrompt("git st");
    await waitFor(() => expect(ghost()?.textContent).toBe("atus"));
    // Only this project's history was asked for, by its name.
    for (const call of (api.commandHistory as unknown as ReturnType<typeof vi.fn>).mock.calls) {
      expect(call[1]).toBe("proj");
    }
    expect(sent()).toBe("");

    press("ArrowRight");

    expect(sent()).toBe("atus");
    expect(ghost()).toBeNull();
  });

  it("leaves_the_key_to_the_shell_when_nothing_is_drawn", async () => {
    await typedAtPrompt("cargo");
    clearSent();
    press("ArrowRight");
    // xterm's own encoding of the arrow, which is what the shell always got.
    expect(sent()).toBe("\x1b[C");
    expect(ghost()).toBeNull();
  });

  it("is_off_by_default", async () => {
    useWorkspace.setState({ appearance: DEFAULT_APPEARANCE });
    await openPane();
    output(PROMPT + PROMPT_END + "git st");
    await waitFor(() => expect(currentLine(PANE)).toBe("git st"));
    expect(api.commandHistory).not.toHaveBeenCalled();
    expect(ghost()).toBeNull();
    press("ArrowRight");
    expect(sent()).toBe("\x1b[C");
  });

  it("draws_nothing_over_text_the_shell_put_after_the_cursor", async () => {
    // The shell's own autosuggestion, or the tail of a line being edited in the middle.
    await typedAtPrompt("git st");
    await waitFor(() => expect(ghost()).not.toBeNull());
    output("ash\x1b[3D");
    await waitFor(() => expect(currentLine(PANE)).toBe("git st"));
    await waitFor(() => expect(ghost()).toBeNull());
  });

  it("draws_nothing_once_the_command_is_running", async () => {
    await typedAtPrompt("git st");
    await waitFor(() => expect(ghost()).not.toBeNull());
    output(COMMAND_START);
    await waitFor(() => expect(ghost()).toBeNull());
  });

  it("suggests_nothing_outside_a_project", async () => {
    useWorkspace.setState({ environment: null });
    await openPane();
    output(PROMPT + PROMPT_END + "git st");
    await waitFor(() => expect(currentLine(PANE)).toBe("git st"));
    expect(api.commandHistory).not.toHaveBeenCalled();
    expect(ghost()).toBeNull();
  });
});
