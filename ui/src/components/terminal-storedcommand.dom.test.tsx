/**
 * @vitest-environment jsdom
 *
 * A command a launch configuration saved with a pane, arriving at that pane.
 *
 * It is **offered, never typed on its own** (#317). It used to be typed, without Return, on
 * the first OSC 133;B, and a mark in the byte stream is no proof the shell wrote it: a motd
 * catted from `.zshrc` before `ssh-add` asks for a passphrase can carry one. So the mark
 * only says when to offer it, and the person, who can see what is asking, types it. Taken
 * up, it goes in as the exact bytes of the command line and nothing else: no carriage
 * return, no newline.
 *
 * Everything here is real except the Tauri boundary: a real `Terminal`, bytes arriving
 * through the `onOutput` callback `ptySpawn` is handed, and the prompt as the shell's own
 * `\x1b]133;B\x07`.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { PROMPT_WAIT_MS, TerminalPane, currentLine, paneAtPrompt, paneObservability, reconnectPane } from "./TerminalPane";
import { fromItsShell } from "../signedmarks.harness";

const PANE = "pane_stored";
const BACKEND_PANE = "backend_stored";

/** OSC 133;B, exactly as `tervin.zsh` writes it into `PS1`. */
const PROMPT_END = "\x1b]133;B\x07";
const PROMPT = "$ ";

let feed: ((bytes: Uint8Array) => void) | null = null;
/** The same channel without the host's word that the marks are the shell's own. */
let feedUnsigned: ((bytes: Uint8Array) => void) | null = null;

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
    feed = fromItsShell(onOutput);
    feedUnsigned = onOutput;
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
    toasts: [],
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

/** The offer the pane raised, or undefined. */
function offer() {
  return useWorkspace.getState().toasts.find((toast) => toast.text.includes("npm run dev"));
}

describe("a command stored with a launch configuration", () => {
  it("is_offered_at_a_prompt_mark_and_typed_only_when_taken_up_never_submitted", async () => {
    paneWith("npm run dev");
    await openPane();

    output(PROMPT + PROMPT_END);

    await waitFor(() => expect(offer()).toBeDefined());
    expect(offer()!.text).toContain("serve");
    // Marked as the file's, so the toast draws it as it will be typed (#416).
    expect(offer()!.parts).toContainEqual({ untrusted: "npm run dev", ltr: true });
    expect(offer()!.parts!.map((p) => (typeof p === "string" ? p : p.untrusted)).join("")).toBe(offer()!.text);
    // The mark arranged an offer and typed nothing.
    expect(written()).toEqual([]);

    offer()!.action!.onSelect();
    expect(written()).toEqual(["npm run dev"]);
    // The whole claim in one assertion: not one byte of it ends the line.
    expect(written()[0]).not.toMatch(/[\r\n]/);
    // Spent: the pane no longer carries it, so nothing can offer it a second time.
    expect(useWorkspace.getState().panes[PANE]?.pendingCommand).toBeUndefined();
  });

  it("is_offered_until_it_is_answered_however_long_that_takes", async () => {
    // #429: a command with few spaces was given the five-second floor, and went unread.
    paneWith("npm run dev");
    await openPane();
    output(PROMPT + PROMPT_END);
    await waitFor(() => expect(offer()).toBeDefined());
    expect(offer()!.stays).toBe(true);

    // Typing it is not known to have reached the shell, so only Dismiss takes the toast away.
    offer()!.action!.onSelect();
    expect(written()).toEqual(["npm run dev"]);
    expect(offer()!.leaving).toBe(false);
  });

  it("a_key_whose_echo_has_not_come_back_is_enough_to_call_the_prompt_taken", async () => {
    // A reviewed line submitted now would join what was typed (#982). The shell here echoes nothing.
    paneWith(undefined);
    await openPane();
    output(PROMPT + PROMPT_END);
    await waitFor(() => expect(paneAtPrompt(PANE)).toBe(true));
    const input = document.querySelector<HTMLTextAreaElement>(".xterm-helper-textarea")!;
    fireEvent.keyDown(input, { key: "r", keyCode: 82 });
    await waitFor(() => expect(written()).toEqual(["r"]));
    expect(paneAtPrompt(PANE)).toBe(false);
  });

  it("is_withdrawn_when_its_pane_is_closed", async () => {
    paneWith("npm run dev");
    await openPane();
    output(PROMPT + PROMPT_END);
    await waitFor(() => expect(offer()).toBeDefined());

    cleanup();
    expect(offer()?.leaving ?? true).toBe(true);
  });

  it("is_withdrawn_when_the_shell_it_was_offered_to_ends", async () => {
    // Or Type it puts it into whatever is started in the pane next.
    const heard = new Map<string, (payload: unknown) => void>();
    vi.spyOn(api, "on").mockImplementation((event, handler) => {
      heard.set(event, handler as (payload: unknown) => void);
      return Promise.resolve(() => {});
    });
    paneWith("npm run dev");
    await openPane();
    output(PROMPT + PROMPT_END);
    await waitFor(() => expect(offer()).toBeDefined());

    const pressed = offer()!.action!.onSelect;
    act(() => heard.get("pane://exited")!({ paneId: BACKEND_PANE, exitCode: 0 }));
    expect(offer()?.leaving ?? true).toBe(true);
    // Its button is drawn until the toast has faded.
    pressed();
    expect(written()).toEqual([]);
  });

  it("is_withdrawn_when_a_new_session_replaces_a_shell_this_window_lost", async () => {
    paneWith("npm run dev");
    await openPane();
    output(PROMPT + PROMPT_END);
    await waitFor(() => expect(offer()).toBeDefined());

    act(() => {
      useWorkspace.getState().markPaneSupervisorLost(PANE, "It went away.");
      reconnectPane(PANE);
    });
    expect(offer()?.leaving ?? true).toBe(true);
  });

  it("a_prompt_mark_the_shell_did_not_write_offers_nothing_and_opens_no_prompt", async () => {
    // #317's input: a motd catted by `.zshrc` carries the mark, and `ssh-add` asks for a
    // passphrase next. The host did not list the mark as signed, so the window reads no
    // prompt here (#161).
    paneWith("npm run dev");
    await openPane();

    feedUnsigned!(new TextEncoder().encode("Welcome\r\n\x1b]133;B\x07Enter passphrase for key: "));
    await new Promise((r) => setTimeout(r, 30));
    expect(offer()).toBeUndefined();
    expect(currentLine(PANE)).toBeNull();
    expect(written()).toEqual([]);

    // The shell's own prompt still does what it always did, so the silence above is the
    // refusal and not a pane that reads no marks at all.
    output(PROMPT + PROMPT_END);
    await waitFor(() => expect(offer()).toBeDefined());
  });

  it("waits_for_the_prompt_rather_than_offering_while_the_shell_starts", async () => {
    paneWith("npm run dev");
    await openPane();

    output("Loading nvm…\r\n");
    await new Promise((r) => setTimeout(r, 30));

    expect(written()).toEqual([]);
    expect(offer()).toBeUndefined();
    expect(useWorkspace.getState().panes[PANE]?.pendingCommand).toBe("npm run dev");
  });

  it("is_offered_once_however_many_prompts_the_shell_draws", async () => {
    paneWith("npm run dev");
    await openPane();

    output(PROMPT + PROMPT_END);
    await waitFor(() => expect(offer()).toBeDefined());
    output(`\r\noutput\r\n${PROMPT}${PROMPT_END}`);
    await new Promise((r) => setTimeout(r, 30));

    expect(useWorkspace.getState().toasts.filter((t) => t.text.includes("npm run dev"))).toHaveLength(1);
    expect(written()).toEqual([]);
  });

  it("writes_nothing_into_a_pane_that_was_not_opened_from_a_configuration", async () => {
    paneWith(undefined);
    await openPane();

    output(PROMPT + PROMPT_END);
    await waitFor(() => expect(currentLine(PANE)).toBe(""));
    expect(written()).toEqual([]);
    expect(useWorkspace.getState().toasts).toEqual([]);
  });

  it("is_offered_anyway_when_no_prompt_ever_arrives", async () => {
    // A pane whose shell loads no hook draws a prompt Tervin cannot see. The person can.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    paneWith("npm run dev");
    await openPane();
    output(PROMPT);

    await vi.advanceTimersByTimeAsync(PROMPT_WAIT_MS + 100);

    expect(written()).toEqual([]);
    expect(offer()).toBeDefined();
    expect(useWorkspace.getState().panes[PANE]?.pendingCommand).toBeUndefined();
  });
});
