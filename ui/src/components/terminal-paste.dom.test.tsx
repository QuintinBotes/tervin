/**
 * @vitest-environment jsdom
 *
 * Paste safety, in the half that decides it.
 *
 * The decision is made here, not in Rust. `terminal-core` sees `CSI ? 2004 h` go past
 * and reports it — `pty_roundtrip.rs` proves the scanner still catches one that arrives
 * hundreds of reads into a session — but nothing above that crate reads the report for
 * this purpose. What `pasteNeedsConfirmation` is asked about is
 * `term.modes.bracketedPasteMode`, which is xterm's own answer, so the only place the
 * gate can be shown to hold or not hold is a real `Terminal` with a real paste event
 * dispatched at it. Reading the Rust half as the gate would be reading the wrong half.
 *
 * A real `Terminal`, mounted, and bytes arriving the way the PTY delivers them: through
 * the `onOutput` callback `ptySpawn` is handed. Only the Tauri boundary is stubbed,
 * because there is no Tauri here.
 *
 * The ordering assertion below is the reason this file exists. xterm registers its own
 * `paste` listener on the textarea during `open()`, and that listener sends the text to
 * the shell immediately — so a warning raised from a *later* listener on the same
 * element is a report of something that has already happened. "Paste 2 lines?" is only a
 * question if nothing has been pasted yet.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { TerminalPane, paneObservability, serialisePane } from "./TerminalPane";

const PANE = "pane_paste";

/** A paste that would run two commands, which is the case the warning exists for. */
const TWO_LINES = "echo one\necho two\n";

/** The bytes a program writes to turn bracketed paste on, plus something to wait for. */
const ENABLE_BRACKETED = "\x1b[?2004hBRACKETED-ON";

/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null = null;

beforeAll(() => {
  // jsdom gaps, not product behaviour. Every one of these exists in the WebView Tervin
  // ships, so guarding the component against their absence would be defensive code for
  // a condition that cannot occur.
  Element.prototype.scrollIntoView = () => {};
  // Through `globalThis` rather than `window`, because TypeScript is told by
  // `lib.dom` that both of these exist and will not narrow a check against them.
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
  // jsdom has no GPU and no 2D canvas. Pinning the renderer keeps the test about paste
  // rather than about which addon threw first.
  window.localStorage.setItem("tervin.renderer.force", "dom");

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = onOutput;
    return {
      pane_id: "backend_paste",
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

/** Mount the pane and wait until its shell has started, as the component sees it. */
async function openPane() {
  const view = render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  // Not "the spawn was called": the backend id is set in the spawn's `.then`, and until
  // it is, `term.onData` drops everything on the floor. Asserting that a paste did not
  // reach the shell would then pass against a pane that could not have sent it anyway.
  // `paneObservability` is the product's own answer to "has a shell started here".
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
  return view;
}

/** The textarea xterm puts keyboard focus in; every paste in a pane lands on it. */
function pasteTarget(container: HTMLElement): HTMLTextAreaElement {
  const textarea = container.querySelector("textarea");
  if (!textarea) throw new Error("xterm did not create its helper textarea");
  return textarea as HTMLTextAreaElement;
}

/**
 * Dispatch a real paste event carrying `text`.
 *
 * `ClipboardEvent` is not constructible in jsdom, so the payload is attached to a real
 * `Event` of the right type. What is under test is listener order and the decision, both
 * of which are the DOM's own, and neither depends on the event's class.
 */
function paste(target: HTMLTextAreaElement, text: string) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", {
    value: { getData: () => text },
  });
  // Dispatched through `fireEvent` so React has flushed by the time it returns; the
  // event itself is the one built above, and reaches every listener the real one would.
  fireEvent(target, event);
}

/** Everything the pane has sent to the shell, decoded. */
function sentToShell(): string {
  return vi
    .mocked(api.ptyWrite)
    .mock.calls.map(([, bytes]) => new TextDecoder().decode(bytes))
    .join("");
}

describe("Pasting into a pane", () => {
  it("holds_a_two_line_paste_out_of_the_shell_until_the_question_is_answered", async () => {
    const { container, queryByRole } = await openPane();

    paste(pasteTarget(container), TWO_LINES);

    // The dialog is the visible half and the easy assertion.
    expect(queryByRole("dialog", { name: "Confirm paste" })).not.toBeNull();
    // This is the claim. A warning shown after the text has gone is not a gate, and
    // the honesty rule is explicit that an observation must not be dressed as one.
    expect(sentToShell()).not.toContain("echo one");
    expect(api.ptyWrite).not.toHaveBeenCalled();
  });

  it("sends_a_held_paste_only_once_the_person_answers_yes", async () => {
    const { container, queryByRole, getByRole } = await openPane();

    paste(pasteTarget(container), TWO_LINES);
    fireEvent.click(getByRole("button", { name: "Paste" }));

    await waitFor(() => expect(sentToShell()).toContain("echo one"));
    expect(sentToShell()).toContain("echo two");
    expect(queryByRole("dialog", { name: "Confirm paste" })).toBeNull();
  });

  it("drops_a_held_paste_entirely_when_the_person_answers_no", async () => {
    const { container, queryByRole, getByRole } = await openPane();

    paste(pasteTarget(container), TWO_LINES);
    fireEvent.click(getByRole("button", { name: "Cancel" }));

    expect(queryByRole("dialog", { name: "Confirm paste" })).toBeNull();
    expect(sentToShell()).not.toContain("echo one");
  });

  it("stops_asking_once_the_program_turns_bracketed_paste_on_mid_session", async () => {
    const { container, queryByRole } = await openPane();

    // Through the PTY callback, which is the only way these bytes ever arrive. The
    // trailing text is what says the parser has consumed the sequence in front of it:
    // xterm's write queue is asynchronous, so "the mode is set" is not observable the
    // instant the bytes are handed over.
    feed!(new TextEncoder().encode(ENABLE_BRACKETED));
    await waitFor(() => expect(serialisePane(PANE)).toContain("BRACKETED-ON"));

    paste(pasteTarget(container), TWO_LINES);

    // Nothing to warn about: the shell now receives the whole paste as one unit
    // rather than running each line as it arrives.
    expect(queryByRole("dialog", { name: "Confirm paste" })).toBeNull();
    // And it did go, framed by the markers that make it safe.
    await waitFor(() => expect(sentToShell()).toContain("echo one"));
    expect(sentToShell()).toContain("\x1b[200~");
    expect(sentToShell()).toContain("\x1b[201~");
  });
});
