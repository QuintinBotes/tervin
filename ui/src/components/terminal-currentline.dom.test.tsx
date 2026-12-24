/**
 * @vitest-environment jsdom
 *
 * What is typed at the prompt, read off a real terminal buffer.
 *
 * The claim is narrow and it is the whole reason this reads the screen rather than
 * counting keystrokes: `currentLine` returns what the shell has drawn on the prompt's
 * row, whether or not Tervin ever saw a character of it arrive. `recalls_a_line...`
 * below is the test that a keystroke buffer could not pass — it rewrites the row the
 * way `Up` does, sends no input at all, and asks the same question.
 *
 * Everything here is real except the Tauri boundary. A real `Terminal`, opened; bytes
 * arriving through the `onOutput` callback `ptySpawn` is handed, which is how PTY output
 * reaches a pane; and the prompt marker as the shell's own bytes — `\x1b]133;B\x07`, the
 * sequence `tervin.zsh` appends to `PS1` — rather than as an announcement, because that
 * is the whole point of where the column now comes from. The echo is fed rather than
 * typed because that is what actually puts characters on a terminal's screen: the
 * keystroke goes to the shell, and the shell writes it back.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { TerminalPane, currentLine, paneObservability, writeToPane } from "./TerminalPane";
import { fromItsShell } from "../signedmarks.harness";

const PANE = "pane_currentline";
const BACKEND_PANE = "backend_currentline";

/**
 * OSC 133;B, exactly as `tervin.zsh` writes it into `PS1`.
 *
 * Bytes and not an event: this is the marker the pane's own parser handler sees, and its
 * position inside a chunk is what decides which column gets recorded.
 */
const PROMPT_END = "\x1b]133;B\x07";

/** A two-cell prompt, so a non-zero start column is what gets asserted. */
const PROMPT = "$ ";

/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null = null;

/** Every listener the pane registered, by event name. */
let listeners: Map<string, (payload: unknown) => void>;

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
  listeners = new Map();
  // No GPU and no 2D canvas here. Pinning the renderer keeps this about the buffer.
  window.localStorage.setItem("tervin.renderer.force", "dom");

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    listeners.set(event, handler as (payload: unknown) => void);
    return Promise.resolve(() => {});
  });
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = fromItsShell(onOutput);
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

/** Mount the pane and wait for its session, which is what `backendPaneId` depends on. */
async function openPane() {
  render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
}

/** PTY output, exactly as the backend delivers it: raw bytes, never JSON. */
function output(text: string) {
  feed!(new TextEncoder().encode(text));
}

/** This pane's shell finishing a prompt: the prompt text, then its own OSC 133;B. */
function drawPrompt() {
  output(PROMPT + PROMPT_END);
}

/**
 * Draw a prompt and register its position, then settle.
 *
 * The wait is on `currentLine` becoming a string rather than on the write resolving:
 * both xterm's write queue and the marker registration inside it are asynchronous, and
 * an assertion made before the marker exists would be asserting the null case.
 */
async function atAPrompt() {
  await openPane();
  drawPrompt();
  await waitFor(() => expect(currentLine(PANE)).toBe(""));
}

describe("Reading the current command line", () => {
  it("returns_what_the_shell_echoed_after_the_prompt", async () => {
    await atAPrompt();

    // The real loop: the keystrokes go to the shell through Tervin's own input path,
    // and the characters reach the screen because the shell echoed them back.
    writeToPane(PANE, "git commit -");
    output("git commit -");

    await waitFor(() => expect(currentLine(PANE)).toBe("git commit -"));
  });

  it("recalls_a_line_the_pane_never_saw_a_keystroke_of", async () => {
    await atAPrompt();
    writeToPane(PANE, "git commit -");
    output("git commit -");
    await waitFor(() => expect(currentLine(PANE)).toBe("git commit -"));

    // `Up` in a real shell arrives as three bytes and leaves by rewriting the row:
    // carriage return, redraw, erase to end of line. Tervin sees none of the recalled
    // text as input — which is the entire case a keystroke buffer gets wrong, and it
    // gets it wrong permanently, because every later edit compounds on the drift.
    (api.ptyWrite as unknown as ReturnType<typeof vi.fn>).mockClear();
    output(`\r${PROMPT}ls -la\x1b[K`);

    await waitFor(() => expect(currentLine(PANE)).toBe("ls -la"));
    expect(api.ptyWrite).not.toHaveBeenCalled();
  });

  it("keeps_a_trailing_space_because_it_changes_the_question", async () => {
    await atAPrompt();
    output("git ");

    // `git ` completes subcommands and `git` completes command names, so a reader that
    // dropped the space would silently ask the second question and answer it as the
    // first. The slice ends at the cursor, which is what keeps the space in.
    await waitFor(() => expect(currentLine(PANE)).toBe("git "));
  });

  it("answers_nothing_until_the_shell_reports_a_prompt", async () => {
    await openPane();
    // A shell that draws a prompt and never sends OSC 133;B — a pane opened on `ssh`,
    // or on a shell whose hook was declined — stays in exactly this state for its whole
    // life. Null says so; `""` would claim an empty prompt.
    output(PROMPT);
    await waitFor(() => expect(currentLine(PANE)).toBeNull());
  });

  it("answers_nothing_while_a_full_screen_program_is_running", async () => {
    await atAPrompt();
    output("git commit -");
    await waitFor(() => expect(currentLine(PANE)).toBe("git commit -"));

    // The alternate screen, switched into from the prompt's own row — which is the
    // case that matters, because the row number still resolves. It resolves into a
    // different buffer: the prompt's line 0 is now whatever the full-screen program
    // has drawn on its own line 0, and reading it would report vim's first row as
    // something the user typed.
    output("\x1b[?1049h");
    await waitFor(() => expect(currentLine(PANE)).toBeNull());

    // And back, so the null above is the alternate screen rather than the position
    // having been lost on the way in.
    output("\x1b[?1049l");
    await waitFor(() => expect(currentLine(PANE)).toBe("git commit -"));
  });

  it("answers_nothing_once_the_cursor_has_left_the_prompts_row", async () => {
    await atAPrompt();
    // A command continued with `\`, which is the case this deliberately does not cover.
    // The fragment under the cursor is not the command line, so it is not offered as one.
    output("echo one \\\r\n");

    await waitFor(() => expect(currentLine(PANE)).toBeNull());
  });

  it("follows_the_prompt_to_its_new_row_when_the_next_one_is_drawn", async () => {
    await atAPrompt();
    output("git commit -");
    await waitFor(() => expect(currentLine(PANE)).toBe("git commit -"));

    // The command was submitted and the next prompt is two rows down. A position that
    // stayed on the first prompt's row would return the finished command forever.
    output(`\r\noutput\r\n${PROMPT}${PROMPT_END}`);
    await waitFor(() => expect(currentLine(PANE)).toBe(""));

    output("ls");
    await waitFor(() => expect(currentLine(PANE)).toBe("ls"));
  });

  it("starts_the_line_at_the_marker_when_type_ahead_arrives_in_the_same_chunk", async () => {
    await openPane();

    // The case that made the position come out of the parser rather than out of an
    // event. Run `sleep 5`, type while it runs, and when the prompt returns zsh writes
    // `PS1` — marker and all — and ZLE immediately redraws the buffered keystrokes. The
    // pump coalesces on a 6 ms window, so both land in one chunk and one write. A column
    // read after the write queue drained was read after the echo, and `currentLine`
    // answered `""` for a prompt that visibly said `git commit -`.
    output(`${PROMPT}${PROMPT_END}git commit -`);

    await waitFor(() => expect(currentLine(PANE)).toBe("git commit -"));
  });

  it("reads_only_the_last_prompt_when_several_arrive_in_one_chunk", async () => {
    await openPane();

    // Two commands' worth of output in one write, which is what a fast pipeline
    // produces. The marker that counts is the last one: the earlier prompt's line has
    // been submitted, and a position taken from it would name a row the user has
    // finished with.
    output(
      `${PROMPT}${PROMPT_END}ls\r\na b\r\n${PROMPT}${PROMPT_END}git st`,
    );

    await waitFor(() => expect(currentLine(PANE)).toBe("git st"));
  });
});
