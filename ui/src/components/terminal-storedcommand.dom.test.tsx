/**
 * @vitest-environment jsdom
 *
 * A command a launch configuration saved with a pane, arriving at that pane's prompt.
 *
 * The claim has two halves and both matter. It is **typed**, so it goes in as the exact
 * bytes of the command line and nothing else — no carriage return, no newline — and the
 * last decision belongs to whoever is looking at the screen. And it waits for a
 * **prompt**, because bytes written into a PTY before the shell has drawn one land in
 * whatever asks first, and the things that can ask first include `ssh` asking for a
 * passphrase.
 *
 * Everything here is real except the Tauri boundary: a real `Terminal`, bytes arriving
 * through the `onOutput` callback `ptySpawn` is handed, and the prompt as the shell's own
 * `\x1b]133;B\x07` rather than as an announcement — which is the only version of this
 * that could be wrong in the way that matters, since the prompt is what the write is
 * waiting on.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { PROMPT_WAIT_MS, TerminalPane, currentLine, paneObservability } from "./TerminalPane";

const PANE = "pane_stored";
const BACKEND_PANE = "backend_stored";

/** OSC 133;B, exactly as `tervin.zsh` writes it into `PS1`. */
const PROMPT_END = "\x1b]133;B\x07";
const PROMPT = "$ ";

let feed: ((bytes: Uint8Array) => void) | null = null;

beforeAll(() => {
  // jsdom gaps rather than product behaviour, as in `terminal-currentline.dom.test.tsx`.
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
    feed = onOutput;
    return {
      pane_id: BACKEND_PANE,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  window.localStorage.clear();
});

/** A pane opened by a launch configuration, carrying the command it was saved with. */
function paneWith(pendingCommand: string | undefined) {
  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    notices: [],
    panes: {
      [PANE]: {
        id: PANE,
        title: "serve",
        cwd: "/proj/serve",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
        ...(pendingCommand ? { pendingCommand } : {}),
      },
    },
  });
}

async function openPane() {
  render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
}

function output(text: string) {
  feed!(new TextEncoder().encode(text));
}

/** What reached the PTY, decoded back out of the bytes. */
function written(): string[] {
  const write = api.ptyWrite as unknown as ReturnType<typeof vi.fn>;
  return write.mock.calls.map((call) => new TextDecoder().decode(call[1] as Uint8Array));
}

describe("a command stored with a launch configuration", () => {
  it("is_typed_onto_the_first_prompt_and_never_submitted", async () => {
    paneWith("npm run dev");
    await openPane();

    output(PROMPT + PROMPT_END);

    await waitFor(() => expect(written()).toEqual(["npm run dev"]));
    // The whole claim in one assertion: not one byte of it ends the line. A `\r` here
    // would be Tervin running a command line the user has not read.
    expect(written()[0]).not.toMatch(/[\r\n]/);
    // And it is on the prompt, where the cursor is, rather than somewhere off screen.
    output("npm run dev");
    await waitFor(() => expect(currentLine(PANE)).toBe("npm run dev"));
    // Spent: the pane no longer carries it, so nothing can type it a second time.
    expect(useWorkspace.getState().panes[PANE]?.pendingCommand).toBeUndefined();
  });

  it("waits_for_the_prompt_rather_than_going_in_while_the_shell_starts", async () => {
    paneWith("npm run dev");
    await openPane();

    // A login shell sourcing its rc files has a PTY that accepts writes and no prompt.
    // Anything sent now is read by whatever asks first, which is not always the shell.
    output("Loading nvm…\r\n");
    await new Promise((r) => setTimeout(r, 30));

    expect(written()).toEqual([]);
    expect(useWorkspace.getState().panes[PANE]?.pendingCommand).toBe("npm run dev");
  });

  it("is_typed_once_however_many_prompts_the_shell_draws", async () => {
    paneWith("npm run dev");
    await openPane();

    output(PROMPT + PROMPT_END);
    await waitFor(() => expect(written()).toEqual(["npm run dev"]));

    // The prompt handler fires on every command boundary for the life of the pane. A
    // stored command that reappeared after each one would retype itself all day.
    output(`\r\noutput\r\n${PROMPT}${PROMPT_END}`);
    await new Promise((r) => setTimeout(r, 30));
    expect(written()).toEqual(["npm run dev"]);
  });

  it("writes_nothing_into_a_pane_that_was_not_opened_from_a_configuration", async () => {
    paneWith(undefined);
    await openPane();

    output(PROMPT + PROMPT_END);
    await waitFor(() => expect(currentLine(PANE)).toBe(""));
    expect(written()).toEqual([]);
  });

  it("says_the_command_out_loud_when_no_prompt_ever_arrives", async () => {
    // A pane whose shell loads no hook — one opened on `ssh`, or on a shell Tervin was
    // told not to inject — draws a prompt Tervin cannot see. Typing blind into it is the
    // one outcome that could put a stored line somewhere nobody reads, so the command is
    // handed back in words.
    // `shouldAdvanceTime` keeps the clock moving on its own, which is what lets the
    // pane's own asynchronous startup — the spawn round trip and xterm's write queue —
    // finish under a fake clock instead of deadlocking against it.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    paneWith("npm run dev");
    await openPane();
    output(PROMPT);

    await vi.advanceTimersByTimeAsync(PROMPT_WAIT_MS + 100);

    expect(written()).toEqual([]);
    const notices = useWorkspace.getState().notices;
    expect(notices.some((n) => n.includes("npm run dev"))).toBe(true);
    expect(notices.some((n) => n.includes("serve"))).toBe(true);
    // Cleared, so a prompt that turns up minutes later does not type a command whose
    // absence has already been explained.
    expect(useWorkspace.getState().panes[PANE]?.pendingCommand).toBeUndefined();
  });
});
