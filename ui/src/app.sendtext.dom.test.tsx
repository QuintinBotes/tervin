/**
 * @vitest-environment jsdom
 *
 * Bind-to-bytes: a user-authored binding whose chord sends text to the focused pane.
 *
 * The claims here are about the wire. What crosses `ptyWrite` is exactly the bytes the
 * binding's author spelled — escapes expanded by `parseSendText`, the one reading the
 * composer and the dispatch share — and nothing more: no carriage return is appended,
 * ever, so a binding that submits is one whose author wrote the `\r` themselves. The
 * boundary asserted is the one call the product makes to the backend, which is where
 * every picker's byte claims are made in this suite; the PTY process itself is absent
 * here as in every jsdom lane, and the desktop lane under `tests/e2e` is where a real
 * shell sits behind that call.
 *
 * The other half of the claims is refusal: a chord that could not be carried out says
 * so instead of consuming a keystroke in silence, and a performable binding hands the
 * keystroke to the program instead of saying anything.
 */

import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor, within, type RenderResult } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import * as api from "./lib/api";
import { useWorkspace } from "./lib/store";
import { paneObservability } from "./components/TerminalPane";
import { PARAMETERIZED_ACTIONS, formatChord, type CustomBinding } from "./lib/keymap";
import { mergeLikeTheHost } from "./settingsrows.harness";

/** The id the stubbed `ptySpawn` hands back, which is what `ptyWrite` must name. */
const BACKEND_PANE = "backend-pane-1";

/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null = null;

/** Every listener the pane registered, by event name. */
let listeners: Map<string, (payload: unknown) => void>;

/** Settings written, by key, most recent last — the composer round trip reads these. */
let saved: [string, string][];

beforeAll(() => {
  installBrowserGaps();
  // jsdom implements neither, and Settings scrolls its sections into view.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  setWindowWidth(1400);
});

beforeEach(() => {
  resetWorkspace();
  feed = null;
  listeners = new Map();
  saved = [];

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  mergeLikeTheHost();
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
  });
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    listeners.set(event, handler as (payload: unknown) => void);
    return Promise.resolve(() => {});
  });
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = onOutput;
    return {
      pane_id: BACKEND_PANE,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Where a real keystroke in a Tervin pane lands: xterm's own hidden textarea. */
function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal context to test");
  return input;
}

/** The workspace's only pane, by the id the UI made — which is what the store keys on. */
function activePaneId(): string {
  const paneId = Object.keys(useWorkspace.getState().panes)[0];
  if (!paneId) throw new Error("the workspace opened no pane");
  return paneId;
}

/** Every write that crossed the boundary, decoded — and the raw calls beside it. */
function writes(): { target: string; bytes: Uint8Array; text: string }[] {
  const write = api.ptyWrite as unknown as ReturnType<typeof vi.fn>;
  return write.mock.calls.map((call) => ({
    target: call[0] as string,
    bytes: call[1] as Uint8Array,
    text: new TextDecoder().decode(call[1] as Uint8Array),
  }));
}

/** Mount the workspace and wait until its pane is attached to a session. */
async function openWorkspace(): Promise<RenderResult> {
  const view = await mountApp();
  await waitFor(() => expect(feed).not.toBeNull());
  await waitFor(() => expect(paneObservability(activePaneId())).toEqual({ kind: "observed" }));
  return view;
}

/**
 * A stored send-text row, exactly as `loadCustomKeybindings` admits one — the state a
 * binding authored in an earlier session starts this one in.
 */
function sendBinding(arg: string, extra: Partial<CustomBinding> = {}): CustomBinding {
  return {
    id: "c-send",
    action: "terminal.sendText",
    arg,
    keys: "mod+alt+y",
    when: "global",
    ...extra,
  };
}

describe("a chord bound to bytes", () => {
  it("writes_exactly_the_authored_bytes_to_the_focused_pane_and_appends_no_return", async () => {
    const { container } = await openWorkspace();
    act(() => {
      useWorkspace.setState({ customKeybindings: [sendBinding("echo hi")] });
    });

    const { reachedTarget } = pressKey(paneInput(container), "y", { meta: true, alt: true });

    // Consumed: the chord is a binding, so the keystroke itself never reaches the shell —
    // what reaches it is the authored text, once, aimed at the session this pane holds.
    expect(reachedTarget).toBe(false);
    expect(writes()).toEqual([
      { target: BACKEND_PANE, bytes: expect.anything(), text: "echo hi" },
    ]);
    // The whole claim, byte by byte: nothing prepended, nothing appended, no `\r`
    // the author never wrote.
    expect([...writes()[0]!.bytes]).toEqual([...new TextEncoder().encode("echo hi")]);
  });

  it("a_return_lands_only_where_the_author_wrote_one", async () => {
    const { container } = await openWorkspace();
    act(() => {
      // `echo hi\r`, escapes visible, as the argument is stored.
      useWorkspace.setState({ customKeybindings: [sendBinding("echo hi\\r")] });
    });

    pressKey(paneInput(container), "y", { meta: true, alt: true });

    expect(writes().map((w) => w.text)).toEqual(["echo hi\r"]);
    // Exactly one, at the end, because that is where it was written — not doubled by
    // anything that "helpfully" submits.
    expect(writes()[0]!.bytes[writes()[0]!.bytes.length - 1]).toBe(0x0d);
    expect(writes()[0]!.text.match(/\r/g)).toHaveLength(1);
  });

  it("escapes_cross_the_wire_as_the_bytes_they_name", async () => {
    const { container } = await openWorkspace();
    act(() => {
      // ESC [ A — cursor up, the kind of sequence bind-to-bytes exists for — and a
      // é, which proves the wire is UTF-8 of the code point the argument named.
      useWorkspace.setState({ customKeybindings: [sendBinding("\\x1b[A\\u00e9")] });
    });

    pressKey(paneInput(container), "y", { meta: true, alt: true });

    expect(writes().map((w) => [...w.bytes])).toEqual([[0x1b, 0x5b, 0x41, 0xc3, 0xa9]]);
  });

  it("a_send_binding_authored_in_settings_round_trips_to_the_wire", async () => {
    // The spec's exit, in one pipe: Settings → stored → keymap → dispatch → bytes,
    // with nothing seeded — the binding exists only because it was composed here.
    const view = await openWorkspace();
    act(() => {
      useWorkspace.getState().setSurface("settings");
    });
    // `findBy`, because Settings is fetched when it is opened: the frame straight after
    // the switch is the `Suspense` boundary's empty fallback.
    // The suite's 30-second deadline also allows that first fetch to finish under load.
    await view.findByTestId("settings-surface", {}, { timeout: 30_000 });
    // Two presses: the keybinding editor is none of the design's eight sections, so it is
    // a group under Advanced, which is where what does not fit under those eight lives.
    fireEvent.click(view.getByTestId("settings-nav-keys"));

    // The picker is the stock `Select` since spec 048's phase 7, so the action is chosen
    // the way a reader chooses it: the field opens a listbox and a row is pressed. The
    // name is looked up in the table the composer builds its list from.
    fireEvent.click(
      within(view.getByTestId("keybinding-custom-action")).getByRole("combobox", {
        expanded: false,
      }),
    );
    const row = await view.findByRole("option", {
      name: PARAMETERIZED_ACTIONS.find((a) => a.id === "terminal.sendText")!.name,
    });
    // Base UI commits a row on a click that follows a pointer press on the same row.
    fireEvent.pointerDown(row);
    fireEvent.click(row);
    fireEvent.change(view.getByTestId("keybinding-custom-arg"), {
      target: { value: "date\\r" },
    });
    fireEvent.click(view.getByTestId("keybinding-custom-record"));
    pressKey(document.body, "y", { meta: true, alt: true });
    expect(view.getByTestId("keybinding-custom-keys").textContent).toBe(
      formatChord("mod+alt+y"),
    );
    fireEvent.click(view.getByTestId("keybinding-custom-add"));

    // Stored as typed: the escapes stay visible in the row, and the reading into
    // bytes happens at dispatch, never at rest.
    await act(async () => {});
    const stored = saved.filter(([key]) => key === "keybindings.custom").at(-1)?.[1];
    const rows = JSON.parse(stored ?? "[]") as { action: string; arg: string }[];
    expect(rows).toEqual([
      expect.objectContaining({ action: "terminal.sendText", arg: "date\\r" }),
    ]);

    act(() => useWorkspace.getState().setSurface("terminal"));
    pressKey(paneInput(view.container), "y", { meta: true, alt: true });

    expect(writes()).toEqual([
      { target: BACKEND_PANE, bytes: expect.anything(), text: "date\r" },
    ]);
  });

  it("a_pane_with_no_reachable_shell_is_said_in_words_rather_than_written_to", async () => {
    // The session never arrives, which is the state a failed spawn leaves a pane in.
    (api.ptySpawn as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("no backend"),
    );
    const { container } = await mountApp();
    act(() => {
      useWorkspace.setState({ customKeybindings: [sendBinding("echo hi")] });
    });

    const { reachedTarget } = pressKey(paneInput(container), "y", { meta: true, alt: true });

    // Consumed — the chord is bound — and explained, because a consumed keystroke
    // that visibly did nothing is the silent disabled control DESIGN.md rejects.
    expect(reachedTarget).toBe(false);
    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(useWorkspace.getState().notices.join(" ")).toContain(
      "no shell this window can reach",
    );
  });

  it("a_performable_send_binding_lets_the_key_through_when_nothing_could_be_sent", async () => {
    (api.ptySpawn as unknown as ReturnType<typeof vi.fn>).mockRejectedValue(
      new Error("no backend"),
    );
    const { container } = await mountApp();
    act(() => {
      useWorkspace.setState({
        customKeybindings: [sendBinding("echo hi", { performable: true })],
      });
    });

    // Startup in this harness leaves notices of its own (the rejected backend, the
    // pinned renderer); the claim is about what the press adds, which is nothing.
    const before = [...useWorkspace.getState().notices];
    const { reachedTarget } = pressKey(paneInput(container), "y", { meta: true, alt: true });

    // The author chose fall-through, so the keystroke visibly reaches the program and
    // no sentence claims nothing happened — the user just watched the key land.
    expect(reachedTarget).toBe(true);
    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(useWorkspace.getState().notices).toEqual(before);
  });
});
