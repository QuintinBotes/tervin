/**
 * @vitest-environment jsdom
 *
 * Paste history, from the paste that fills it to the pane it puts text back into.
 *
 * `lib/pasteboard.test.ts` makes the claims about the ring — the cap, the de-duplication,
 * and the one that has to be static, that the module can reach nothing. This file makes
 * the ones that need the application: that a real paste event into a real pane is what
 * fills the list, that Enter types the entry rather than running it, and that the setting
 * empties it and stops it refilling.
 *
 * `App` is mounted rather than the overlay on its own, because two of those go through
 * machinery that lives outside the component. The chord is resolved by the window key
 * handler in capture, ahead of xterm; the paste is caught by a listener the *pane*
 * installs on its host element, which is the placement `terminal-paste.dom.test.tsx`
 * exists to defend. A test that dispatched into a component in isolation would be
 * measuring neither.
 *
 * Everything is real except the Tauri boundary: a real `Terminal` opened by a real pane, a
 * real paste event, the real keymap, and `api.ptyWrite` — the call that would carry bytes
 * to a shell — spied on so what the pane sent can be read back exactly.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { clear, entries } from "../lib/pasteboard";
import { useWorkspace } from "../lib/store";
import { paneObservability, selectAllInPane, serialisePane } from "./TerminalPane";

/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null = null;

/** A single line, so the paste is one xterm sends on without asking about it. */
const PASTED = "kubectl logs -f deploy/api --since=15m";

/** Two lines, which is the shape the paste gate holds back. */
const RISKY = "echo one\necho two\n";

/** What the system clipboard answers with, for the menu's Paste. */
const FROM_CLIPBOARD = "terraform plan -out=tfplan";

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that no surface collapses; the layout claims are made elsewhere.
  setWindowWidth(1400);
  // jsdom implements no clipboard at all. `writeText` is the call copy-on-select and the
  // context menu already make, so this is the environment's gap rather than a stand-in
  // for product behaviour.
  Object.defineProperty(window.navigator, "clipboard", {
    value: {
      writeText: () => Promise.resolve(),
      readText: () => Promise.resolve(FROM_CLIPBOARD),
    },
    configurable: true,
  });
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  feed = null;
  resetWorkspace();
  // The ring is module state and outlives `cleanup()`, which is exactly what makes it
  // survive a closed overlay — and would otherwise let one test's entries decide the
  // next test's list.
  clear();

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = onOutput;
    return {
      pane_id: "backend_paste_history",
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

// `App` registers its keydown listener on `window` with capture, so an instance left
// mounted would answer the next test's keys.
afterEach(cleanup);

/** The pane `App` opened, its terminal mounted and its session answered. */
async function openWorkspace(): Promise<{ paneId: string; container: HTMLElement }> {
  const { container } = await mountApp();
  const paneId = useWorkspace.getState().tabs[0]?.activePaneId;
  if (!paneId) throw new Error("the workspace opened with no pane to test");
  // Not "the spawn was called": until the backend id lands in the pane's `.then`,
  // `term.onData` drops everything, and an assertion about what was sent would pass
  // against a pane that could not have sent it.
  await waitFor(() => expect(paneObservability(paneId)).toEqual({ kind: "observed" }));
  return { paneId, container };
}

/** The textarea xterm puts keyboard focus in; every paste in a pane lands on it. */
function paneInput(container: HTMLElement): HTMLTextAreaElement {
  const input = container.querySelector<HTMLTextAreaElement>(
    ".terminal-surface .xterm-helper-textarea",
  );
  if (!input) throw new Error("no pane rendered, so there is nothing to paste into");
  return input;
}

/**
 * Dispatch a real paste event carrying `text`.
 *
 * `ClipboardEvent` is not constructible in jsdom, so the payload is attached to a real
 * `Event` of the right type. What is under test is which listener sees it and what that
 * listener records, neither of which depends on the event's class.
 */
function paste(target: HTMLTextAreaElement, text: string) {
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
  fireEvent(target, event);
}

/** Open the picker the way a user does, and hand back its filter box. */
function openPicker(container: HTMLElement): HTMLInputElement {
  // Pressed in the pane, which is where a terminal user's hands are. The binding is
  // global, so it resolves through the fallback the pane does not shadow.
  const { reachedTarget } = pressKey(paneInput(container), "h", { meta: true, shift: true });
  expect(
    reachedTarget,
    "the chord reached the terminal instead of opening the picker",
  ).toBe(false);
  const input = document.querySelector<HTMLInputElement>('[data-testid="paste-history-input"]');
  if (!input) throw new Error("the paste-history picker did not open");
  return input;
}

/**
 * An entry in the pane's context menu, by the label a user reads.
 *
 * The label rather than the whole of the row's text: Copy, Paste and Select all each
 * draw their key beside the label now, so `textContent` is "Copy" plus the key. It is
 * `aria-hidden`, following the dock's own, so the accessible name is still the label
 * alone and that is what this looks the row up by.
 */
function menuItem(container: HTMLElement, label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll<HTMLButtonElement>('[role="menuitem"]')].find(
    (item) => (item.querySelector(".grow")?.textContent ?? item.textContent) === label,
  );
  if (!found) throw new Error(`the context menu has no ${label} item`);
  return found;
}

/** The pane's paste confirmation, or null when nothing is being asked. */
function pasteDialog(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>('[role="dialog"][aria-label="Confirm paste"]');
}

/** A button in that dialog, by the word on it. */
function pasteDialogButton(container: HTMLElement, label: string): HTMLButtonElement {
  const dialog = pasteDialog(container);
  if (!dialog) throw new Error("the pane is not asking about a paste");
  const found = [...dialog.querySelectorAll("button")].find((b) => b.textContent === label);
  if (!found) throw new Error(`the paste dialog has no ${label} button`);
  return found;
}

/** Every row the picker is drawing, as text. The picker portals out of the app's container. */
function rows(_container?: HTMLElement): string[] {
  return [...document.querySelectorAll('[data-testid="paste-history-result"]')].map(
    (row) => row.textContent ?? "",
  );
}

/** Everything the pane has sent to the shell since the last reset, decoded. */
function sentToShell(): string {
  return vi
    .mocked(api.ptyWrite)
    .mock.calls.map(([, bytes]) => new TextDecoder().decode(bytes))
    .join("");
}

describe("what the picker holds", () => {
  it("offers_back_what_was_pasted_into_a_pane", async () => {
    const { container } = await openWorkspace();

    paste(paneInput(container), PASTED);
    const input = openPicker(container);

    expect(rows(container)).toHaveLength(1);
    expect(rows(container)[0]).toContain(PASTED);
    // The size, which is what says the row is a preview of something rather than the
    // whole of it.
    expect(rows(container)[0]).toContain(`${PASTED.length} characters`);
    expect(input.value).toBe("");
  });

  it("keeps_a_paste_the_gate_held_back_because_it_is_still_what_was_copied", async () => {
    const { container } = await openWorkspace();

    // Two lines with no bracketed paste: the confirmation dialog is up and nothing has
    // reached the shell. The list is about what Tervin saw on the clipboard, which is a
    // different question from what the shell was allowed to receive.
    paste(paneInput(container), RISKY);
    expect(sentToShell()).not.toContain("echo one");

    openPicker(container);
    expect(rows(container)[0]).toContain("echo one");
    expect(rows(container)[0]).toContain("2 lines");
  });

  it("records_a_copy_made_by_selecting_in_a_pane", async () => {
    useWorkspace.setState({
      appearance: { ...useWorkspace.getState().appearance, copyOnSelect: true },
    });
    const { paneId, container } = await openWorkspace();

    await act(async () => {
      feed!(new TextEncoder().encode("cargo test --workspace\r\n"));
    });
    await waitFor(() => expect(serialisePane(paneId)).toContain("cargo test"));
    act(() => {
      selectAllInPane(paneId);
    });

    openPicker(container);
    expect(rows(container)[0]).toContain("cargo test --workspace");
  });

  it("records_a_paste_made_through_the_context_menu", async () => {
    const { container } = await openWorkspace();

    // The one route that raises no `paste` event: the menu reads the clipboard itself and
    // writes the bytes. Left out, the list would quietly miss whatever went through here.
    fireEvent.contextMenu(container.querySelector(".terminal-surface")!);
    fireEvent.click(menuItem(container, "Paste"));
    await waitFor(() => expect(sentToShell()).toContain(FROM_CLIPBOARD));

    openPicker(container);
    expect(rows(container)[0]).toContain(FROM_CLIPBOARD);
  });

  it("records_a_copy_made_through_the_context_menu", async () => {
    const { paneId, container } = await openWorkspace();

    await act(async () => {
      feed!(new TextEncoder().encode("git bisect start\r\n"));
    });
    await waitFor(() => expect(serialisePane(paneId)).toContain("git bisect"));
    act(() => {
      selectAllInPane(paneId);
    });
    // Copy-on-select is off by default, so the only thing that can record here is the
    // menu item itself.
    expect(useWorkspace.getState().appearance.copyOnSelect).toBe(false);
    expect(entries()).toEqual([]);

    fireEvent.contextMenu(container.querySelector(".terminal-surface")!);
    fireEvent.click(menuItem(container, "Copy"));

    openPicker(container);
    expect(rows(container)[0]).toContain("git bisect start");
  });

  it("filters_to_the_entry_being_looked_for", async () => {
    const { container } = await openWorkspace();

    paste(paneInput(container), PASTED);
    paste(paneInput(container), "git rebase --onto main");
    const input = openPicker(container);
    expect(rows(container)).toHaveLength(2);

    fireEvent.change(input, { target: { value: "kubectl" } });

    expect(rows(container)).toHaveLength(1);
    expect(rows(container)[0]).toContain(PASTED);
  });
});

describe("what the picker does with an entry", () => {
  it("types_the_entry_into_the_pane_and_does_not_run_it", async () => {
    const { container } = await openWorkspace();

    paste(paneInput(container), PASTED);
    // The paste itself reached the shell through xterm; what this test is about is the
    // *second* delivery, so the record starts here.
    vi.mocked(api.ptyWrite).mockClear();

    const input = openPicker(container);
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(api.ptyWrite).toHaveBeenCalledTimes(1));
    // Exactly the text, and nothing after it. A trailing `\r` here would be Tervin
    // running a command somebody asked to look at first — the rule the three other
    // pickers state in their own footers.
    expect(sentToShell()).toBe(PASTED);
    expect(sentToShell().endsWith("\r")).toBe(false);
    expect(useWorkspace.getState().pasteHistoryOpen).toBe(false);
  });

  it("frames_a_multi_line_entry_the_way_the_pane_asked_for_rather_than_sending_bare_newlines", async () => {
    // The row says "2 lines" and the footer says Enter does not run it. Handed to the PTY
    // as bytes — which is what recall used to do — those two lines arrive at a shell with
    // no `ESC[200~` in front of them, and a shell runs each line as it lands. Recall goes
    // through the pane's own paste now, so xterm frames it exactly as ⌘V would.
    const { paneId, container } = await openWorkspace();
    await act(async () => {
      feed!(new TextEncoder().encode("\x1b[?2004hBRACKETED-ON"));
    });
    await waitFor(() => expect(serialisePane(paneId)).toContain("BRACKETED-ON"));

    paste(paneInput(container), RISKY);
    vi.mocked(api.ptyWrite).mockClear();

    const input = openPicker(container);
    fireEvent.keyDown(input, { key: "Enter" });

    await waitFor(() => expect(sentToShell()).toContain("echo one"));
    expect(sentToShell()).toBe("\x1b[200~echo one\recho two\x1b[201~");
    // The claim, stated as the failure: a bare newline is what a shell submits on.
    expect(sentToShell()).not.toContain("\n");
  });

  it("asks_before_recalling_an_entry_a_shell_would_run_line_by_line", async () => {
    // The other half. No bracketed paste in this pane, so there is no framing to be had
    // and the only honest answer is the question ⌘V would have asked.
    const { container } = await openWorkspace();

    paste(paneInput(container), RISKY);
    fireEvent.click(pasteDialogButton(container, "Cancel"));
    vi.mocked(api.ptyWrite).mockClear();

    const input = openPicker(container);
    fireEvent.keyDown(input, { key: "Enter" });

    // Nothing reached the shell, and the pane is asking. A picker that wrote first and
    // asked afterwards would be the observation-dressed-as-a-gate the honesty rule names.
    expect(sentToShell()).toBe("");
    expect(
      pasteDialog(container),
      "the entry went to the shell without the question the same paste would have raised",
    ).not.toBeNull();

    // And answering yes sends it framed by nothing, which is what the dialog said would
    // happen — the confirmation changes the answer, not the route.
    fireEvent.click(pasteDialogButton(container, "Paste"));
    await waitFor(() => expect(sentToShell()).toContain("echo one"));
    expect(sentToShell()).toBe("echo one\recho two");
  });

  it("closes_on_escape_rather_than_letting_the_key_reach_the_shell", async () => {
    const { container } = await openWorkspace();

    paste(paneInput(container), PASTED);
    const input = openPicker(container);

    // Answered by `overlay.close` on `window` in capture, which is why the overlay's own
    // filter box has no Escape branch: one there could never run.
    const { reachedTarget } = pressKey(input, "Escape");

    expect(reachedTarget).toBe(false);
    expect(useWorkspace.getState().pasteHistoryOpen).toBe(false);
    expect(document.querySelector('[data-testid="paste-history-input"]')).toBeNull();
  });

  it("forgets_everything_when_clear_is_pressed_without_waiting_for_quit", async () => {
    const { container } = await openWorkspace();

    paste(paneInput(container), PASTED);
    openPicker(container);
    fireEvent.click(document.querySelector('[data-testid="paste-history-clear"]')!);

    expect(rows(container)).toEqual([]);
    // The ring, not just the drawing of it: an overlay that emptied its own copy would
    // put every entry back the next time it opened.
    expect(entries()).toEqual([]);
    // And the control is gone with the list it acted on, rather than sitting there
    // greyed out beside an empty picker.
    expect(document.querySelector('[data-testid="paste-history-clear"]')).toBeNull();
  });
});

describe("the setting", () => {
  it("empties_the_list_the_moment_it_is_switched_off", async () => {
    const { container } = await openWorkspace();
    paste(paneInput(container), PASTED);

    act(() => {
      useWorkspace.getState().setAppearance({ pasteHistory: false });
    });

    // Gone from the ring itself, which is the claim: "cleared when you switch it off"
    // must not mean "hidden until quit".
    expect(entries()).toEqual([]);
    openPicker(container);
    expect(rows(container)).toEqual([]);
    // And the picker says which kind of empty it is, rather than drawing a blank list
    // that reads as a broken feature.
    expect(document.querySelector('[data-testid="paste-history-empty"]')?.textContent).toContain(
      "switched off",
    );
  });

  it("takes_the_rows_off_a_picker_that_is_already_open", async () => {
    const { container } = await openWorkspace();
    paste(paneInput(container), PASTED);
    openPicker(container);
    expect(rows(container)).toHaveLength(1);

    // ⌘, opens Settings over this picker, so the switch really can be thrown while the
    // list is on screen. Rows still drawn would offer text that no longer exists — and
    // Enter would paste it, which is the switch not having done what it said.
    act(() => {
      useWorkspace.getState().setAppearance({ pasteHistory: false });
    });

    expect(rows(container)).toEqual([]);
    expect(document.querySelector('[data-testid="paste-history-empty"]')?.textContent).toContain(
      "switched off",
    );
  });

  it("records_nothing_while_it_is_off", async () => {
    useWorkspace.setState({
      appearance: { ...useWorkspace.getState().appearance, pasteHistory: false },
    });
    const { container } = await openWorkspace();

    paste(paneInput(container), PASTED);
    // Switched back on afterwards, so what is asserted is the absence of a recording
    // rather than the absence of a list: an entry made while it was off would appear
    // here the moment the list was allowed to be read.
    act(() => {
      useWorkspace.getState().setAppearance({ pasteHistory: true });
    });

    expect(entries()).toEqual([]);
    openPicker(container);
    expect(rows(container)).toEqual([]);
    expect(document.querySelector('[data-testid="paste-history-empty"]')?.textContent).toContain(
      "Tervin cannot read the system clipboard",
    );
  });
});
