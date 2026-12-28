/**
 * @vitest-environment jsdom
 *
 * Typing once and having it arrive in three shells, and the mark that says so.
 *
 * This is the one feature in the terminal where a keystroke is multiplied rather than
 * absorbed, and there is no gate anywhere under it: Tervin Rules classify a command a
 * *shell* reports, and a keystroke is not a command yet. So the claims worth making are
 * the two halves of `08-input-parity.md` 08.2 — that the bytes really do reach every
 * member, and that every member says so, "not only in the one with focus". The second is
 * asserted on the panes *without* focus, because that is where the feature is dangerous:
 * a pane you are not looking at, taking what you type at another prompt.
 *
 * Everything below the IPC boundary is real. Three real `Terminal`s, three real xterm
 * helper textareas, real `keydown` events on them, and the product's own `onData` path
 * turning those into bytes. Only `pty_spawn` and `pty_write` are stood in for, because
 * there is no Rust here — and `pty_write` is the assertion, so it is watched rather than
 * replaced by something that does the same job differently.
 *
 * The panes are mounted directly rather than through `PaneTree`, which only decides where
 * they are drawn. What is under test is the fan-out and the mark, and both belong to
 * `TerminalPane` and the store.
 *
 * Each pane is spawned with a distinct `cwd`, and the stand-in returns a backend id
 * derived from it. That is what makes "the same bytes reached all three shells" an
 * assertion about *which* shells rather than about a count.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type Pane } from "../lib/store";
import { leaf, splitPane, type PaneNode } from "../lib/panes";
import { broadcastChoices, takeBroadcastChoice } from "../lib/broadcasttabs";
import { t } from "../lib/strings";
import { CommandPalette } from "./CommandPalette";
import { TerminalPane, paneObservability, serialisePane } from "./TerminalPane";

const TAB = "tab_broadcast";
const A = "pane_a";
const B = "pane_b";
const C = "pane_c";
/** Opened after the mode is switched on, so it must not join it. */
const D = "pane_d";

/**
 * The PTY output callback each pane handed `ptySpawn`, by pane id.
 *
 * The only way bytes reach a terminal in the product, and the only way a program's own
 * escape sequences can be put in front of one here: `CSI ? 2004 h` to turn bracketed
 * paste on in one shell and not another, and `CSI 6 n` to make a terminal answer without
 * anybody having touched the keyboard.
 */
const feeds = new Map<string, (bytes: Uint8Array) => void>();

/** A paste that runs two commands in any shell that receives it unframed. */
const TWO_LINES = "echo one\necho two\n";

/** What a program writes to ask for bracketed paste, and something to wait for after it. */
const ENABLE_BRACKETED = "\x1b[?2004hBRACKETED-ON";

beforeAll(() => {
  // jsdom gaps rather than product behaviour, exactly as in `terminal-scroll.dom.test.tsx`.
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

/** A pane record in the shape the store holds one, with its own directory. */
function pane(id: string): Pane {
  return {
    id,
    title: "Shell",
    cwd: `/fixture/${id}`,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
}

beforeEach(() => {
  // No GPU and no 2D canvas here. Pinning the renderer keeps this about the input path.
  window.localStorage.setItem("tervin.renderer.force", "dom");

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  feeds.clear();
  vi.spyOn(api, "ptySpawn").mockImplementation(async (request, onOutput) => {
    // The shell each pane got, named after the pane that asked for it. Distinct ids are
    // the whole point: "three writes happened" is a much weaker claim than "the same
    // bytes went to backend_pane_a, backend_pane_b and backend_pane_c".
    const asked = request.cwd?.split("/").pop() ?? "unknown";
    feeds.set(asked, onOutput);
    return {
      pane_id: `backend_${asked}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });

  const root: PaneNode = splitPane(splitPane(leaf(A), A, "row", B), B, "row", C);
  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    panes: { [A]: pane(A), [B]: pane(B), [C]: pane(C) },
    tabs: [
      {
        id: TAB,
        title: "Shell",
        titlePinned: false,
        root,
        activePaneId: A,
        zoomedPaneId: null,
      },
    ],
    activeTabId: TAB,
    broadcast: null,
    notices: [],
  });
});

afterEach(() => {
  // The records go before the unmount, which is the order a real close happens in and
  // the difference between a teardown and a move. `splitFocusedPane` marks every pane in
  // the tab as moving — deliberately, and generously — and `TerminalPane` reads that mark
  // together with the pane's record: a pane still in the store when it unmounts keeps its
  // terminal for the mount that is about to adopt it. Unmounting with the records intact
  // therefore carried a live terminal into the next test, which then adopted it instead of
  // asking for a shell, and nothing in this file could put program output into that pane.
  useWorkspace.setState({ panes: {}, tabs: [], broadcast: null });
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
});

/** Mount the tab's panes, focus on the first, and wait for all three shells. */
async function openPanes(ids: string[] = [A, B, C]) {
  const view = render(
    <>
      {ids.map((id) => (
        <TerminalPane key={id} paneId={id} active={id === A} onFocus={() => {}} />
      ))}
    </>,
  );
  for (const id of ids) {
    await waitFor(() => expect(paneObservability(id)).toEqual({ kind: "observed" }));
  }
  // And every shell has actually been asked for. `paneObservability` answers as soon as
  // the pane has nothing to report, which is true a frame before the spawn resolves —
  // enough for the assertions below, which all `waitFor`, and not enough for a test that
  // wants to write program output *into* a pane.
  await waitFor(() => expect(feeds.size).toBe(ids.length));
  return view;
}

/** The surface each pane was drawn into, in mount order. */
function surfaces(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(".terminal-surface")];
}

/** xterm's helper textarea: where a keystroke lands in a browser, and here. */
function keyboard(surface: HTMLElement): HTMLTextAreaElement {
  const textarea = surface.querySelector("textarea");
  if (!textarea) throw new Error("xterm did not create its helper textarea");
  return textarea as HTMLTextAreaElement;
}

/** What a member pane's mark says, or null when it is not wearing one. */
function mark(surface: HTMLElement): string | null {
  return surface.querySelector('[data-testid="broadcast-strip"]')?.textContent ?? null;
}

/** Every `pty_write` since the last {@link forget}, as `[backend id, text]`. */
function writes(): [string, string][] {
  return vi
    .mocked(api.ptyWrite)
    .mock.calls.map(([id, bytes]) => [id, new TextDecoder().decode(bytes)]);
}

/** Start counting writes again, so an assertion is about one keystroke. */
function forget(): void {
  vi.mocked(api.ptyWrite).mockClear();
}

/** Type one character into a pane, the way a keystroke arrives in a browser. */
function type(surface: HTMLElement, key: string, keyCode: number): void {
  fireEvent.keyDown(keyboard(surface), { key, keyCode });
}

/**
 * The rail's sentence about broadcast, or undefined when it is not saying one.
 *
 * Picked out by its subject rather than by position: the rail carries whatever else the
 * run has raised — the pinned renderer above, among others — and an assertion on
 * `notices[0]` would be about the order things happened in.
 */
function disclosure(): string | undefined {
  return useWorkspace.getState().notices.find((n) => n.startsWith("Broadcast is on"));
}

/** Switch the mode on or off through the action the chord and the palette both call. */
async function toggle(): Promise<void> {
  await act(async () => {
    useWorkspace.getState().toggleBroadcast();
  });
}

describe("Broadcast input", () => {
  it("sends_one_keystroke_to_every_pane_in_the_tab", async () => {
    const { container } = await openPanes();
    await toggle();
    forget();

    type(surfaces(container)[0]!, "l", 76);

    // The same byte, in all three shells. Sorted because the order the fan-out happens
    // in is not a promise the feature makes; which shells received it is.
    await waitFor(() => expect(writes()).toHaveLength(3));
    expect(writes().sort()).toEqual([
      ["backend_pane_a", "l"],
      ["backend_pane_b", "l"],
      ["backend_pane_c", "l"],
    ]);
  });

  it("marks_every_pane_it_writes_to_including_the_ones_without_focus", async () => {
    const { container } = await openPanes();

    // Before: nothing is marked, because nothing is being broadcast to. A permanent
    // strip would make the mark meaningless the moment it mattered.
    expect(surfaces(container).map(mark)).toEqual([null, null, null]);

    await toggle();

    // The exit criterion of the slice, and it is asserted on the second and third panes
    // as much as on the first: the pane taking what you type at another prompt is the
    // one that has to say so.
    await waitFor(() =>
      expect(surfaces(container).map(mark)).toEqual([
        "Broadcast · 3 panes",
        "Broadcast · 3 panes",
        "Broadcast · 3 panes",
      ]),
    );
  });

  it("stops_at_one_write_per_keystroke_when_it_is_switched_off", async () => {
    const { container } = await openPanes();
    await toggle();
    forget();
    type(surfaces(container)[0]!, "l", 76);
    await waitFor(() => expect(writes()).toHaveLength(3));

    await toggle();
    forget();
    type(surfaces(container)[0]!, "s", 83);

    // One write, to the pane it was typed in. Asserted as the whole list rather than as
    // "did not reach B" — a fan-out that had merely become asynchronous would pass the
    // narrower claim for a frame and fail this one.
    await waitFor(() => expect(writes()).toEqual([["backend_pane_a", "s"]]));
    expect(surfaces(container).map(mark)).toEqual([null, null, null]);
  });

  it("counts_a_member_whose_shell_has_exited_as_one_that_did_not_receive_it", async () => {
    const { container } = await openPanes();
    await toggle();

    // The third shell ends. Through the store action the exit event uses, so this is the
    // state a real `pane://exited` leaves behind rather than a hand-made one.
    await act(async () => {
      useWorkspace.getState().markPaneExited(C, 0);
    });

    await waitFor(() =>
      expect(mark(surfaces(container)[0]!)).toBe(
        "Broadcast · 2 of 3 panes; one shell has exited",
      ),
    );
    // And the same sentence in the pane that is still live but not focused: the count is
    // a fact about the set, not about the pane reading it.
    expect(mark(surfaces(container)[1]!)).toBe(
      "Broadcast · 2 of 3 panes; one shell has exited",
    );

    forget();
    type(surfaces(container)[0]!, "l", 76);

    // Nothing was written to the dead shell. The mark and the fan-out agree, which is the
    // claim: a strip saying three over two live shells would be the exact dishonesty this
    // indicator exists to prevent.
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes().sort()).toEqual([
      ["backend_pane_a", "l"],
      ["backend_pane_b", "l"],
    ]);
  });
});

describe("The set it was switched on over", () => {
  it("does_not_take_in_a_pane_opened_after_the_mode_was_switched_on", async () => {
    const { container, rerender } = await openPanes();
    await toggle();

    // A fourth pane, split off the focused one exactly as ⌘D does it.
    await act(async () => {
      useWorkspace.getState().splitFocusedPane("row", pane(D));
    });
    rerender(
      <>
        {[A, B, C, D].map((id) => (
          <TerminalPane key={id} paneId={id} active={id === A} onFocus={() => {}} />
        ))}
      </>,
    );
    await waitFor(() => expect(paneObservability(D)).toEqual({ kind: "observed" }));

    // No mark on it, and the count did not move: the set is what was confirmed, and a
    // pane that joined one nobody re-confirmed is the surprise this rule exists to stop.
    expect(mark(surfaces(container)[3]!)).toBeNull();
    expect(mark(surfaces(container)[0]!)).toBe("Broadcast · 3 panes");

    forget();
    type(surfaces(container)[0]!, "l", 76);

    await waitFor(() => expect(writes()).toHaveLength(3));
    expect(writes().map(([id]) => id)).not.toContain("backend_pane_d");

    // The other direction, which is the one a user finds by accident: typing in the pane
    // that is not a member sends nothing to the ones that are. Membership is a fact about
    // where the keystroke came from as well as where it goes.
    forget();
    type(surfaces(container)[3]!, "x", 88);
    await waitFor(() => expect(writes()).toEqual([["backend_pane_d", "x"]]));

    // And it stays out when the set next changes. The set shrinks by filtering what it
    // already names; recomputing it from the tab would enrol every pane opened since, at
    // the moment an unrelated one closed — a broadcast that grows without being switched
    // on again, which is the failure the rule exists to prevent.
    await act(async () => {
      useWorkspace.getState().removePane(C);
    });
    rerender(
      <>
        {[A, B, D].map((id) => (
          <TerminalPane key={id} paneId={id} active={id === A} onFocus={() => {}} />
        ))}
      </>,
    );

    await waitFor(() => expect(mark(surfaces(container)[0]!)).toBe("Broadcast · 2 panes"));
    expect(mark(surfaces(container)[2]!)).toBeNull();
    forget();
    type(surfaces(container)[0]!, "s", 83);
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes().sort()).toEqual([
      ["backend_pane_a", "s"],
      ["backend_pane_b", "s"],
    ]);
  });

  it("loses_a_pane_that_closes_and_ends_when_one_is_left", async () => {
    const { container, rerender } = await openPanes();
    await toggle();

    await act(async () => {
      useWorkspace.getState().removePane(C);
    });
    rerender(
      <>
        {[A, B].map((id) => (
          <TerminalPane key={id} paneId={id} active={id === A} onFocus={() => {}} />
        ))}
      </>,
    );

    // Two left, and the mark says two rather than keeping the number it was switched on
    // with. Nothing is written to the pane that closed: its terminal is gone with it.
    await waitFor(() => expect(mark(surfaces(container)[0]!)).toBe("Broadcast · 2 panes"));
    forget();
    type(surfaces(container)[0]!, "l", 76);
    await waitFor(() => expect(writes()).toHaveLength(2));

    await act(async () => {
      useWorkspace.getState().removePane(B);
    });
    rerender(<TerminalPane paneId={A} active onFocus={() => {}} />);

    // One pane is not a broadcast. The mode ends rather than leaving a mark over a pane
    // that is now just a pane, and the sentence on the rail goes with it.
    await waitFor(() => expect(useWorkspace.getState().broadcast).toBeNull());
    expect(mark(surfaces(container)[0]!)).toBeNull();
    expect(disclosure()).toBeUndefined();
  });
});

describe("What is said when it is switched on", () => {
  it("discloses_that_nothing_gates_it_and_takes_the_sentence_back_when_it_ends", async () => {
    await openPanes();
    await toggle();

    // The three things the interface cannot show: that the keystrokes leave the pane,
    // that nothing approves them on the way, and what a confirmed paste then does.
    const notice = disclosure();
    expect(notice).toContain("every pane it covers");
    expect(notice).toContain("Nothing gates it");
    expect(notice).toContain("paste you confirm once is sent to all of them");

    await toggle();
    // A warning about something that has stopped being true teaches people to stop
    // reading the rail.
    expect(disclosure()).toBeUndefined();
  });

  it("declines_a_tab_with_one_pane_and_says_why_rather_than_doing_nothing", async () => {
    useWorkspace.setState({
      panes: { [A]: pane(A) },
      tabs: [
        {
          id: TAB,
          title: "Shell",
          titlePinned: false,
          root: leaf(A),
          activePaneId: A,
          zoomedPaneId: null,
        },
      ],
    });
    await openPanes([A]);

    await toggle();

    expect(useWorkspace.getState().broadcast).toBeNull();
    expect(useWorkspace.getState().notices.join(" ")).toContain("needs a second pane");
  });
});

/**
 * Two things `onData` carries that are not "what you type in this tab", and one that is
 * but arrives in the wrong shape.
 *
 * The rail's sentence has always promised keystrokes and pastes. `onData` delivers those
 * *and* the answers xterm writes back on a program's behalf, and it delivers a paste
 * already framed for the pane it was made in — so the fan-out had to learn the
 * difference. Everything below drives the real thing: real `Terminal`s, program bytes
 * through the callback `ptySpawn` is handed, and a real paste event.
 */
describe("What a broadcast is allowed to carry", () => {
  /**
   * Dispatch a real paste event carrying `text`.
   *
   * `ClipboardEvent` is not constructible in jsdom, so the payload is attached to a real
   * `Event` of the right type — the same shim `terminal-paste.dom.test.tsx` uses, and for
   * the same reason: what is under test is listener order and the decision, neither of
   * which depends on the event's class.
   */
  function paste(target: HTMLTextAreaElement, text: string) {
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", { value: { getData: () => text } });
    fireEvent(target, event);
  }

  /** Turn bracketed paste on in one pane's program, and wait until xterm has read it. */
  async function enableBracketedPaste(paneId: string) {
    feeds.get(paneId)!(new TextEncoder().encode(ENABLE_BRACKETED));
    await waitFor(() => expect(serialisePane(paneId)).toContain("BRACKETED-ON"));
  }

  it("confirms_a_paste_a_member_shell_would_run_line_by_line", async () => {
    const { container, queryByRole } = await openPanes();
    // Only the pane with focus. This is the zsh-beside-`docker exec` case exactly: the
    // shell you are looking at frames the paste, and the ones you are not do not.
    await enableBracketedPaste(A);
    await toggle();
    forget();

    paste(keyboard(surfaces(container)[0]!), TWO_LINES);

    // The focused pane's own answer would have exempted this. It is the members that
    // decide, because they are where the lines would run.
    expect(queryByRole("dialog", { name: "Confirm paste" })).not.toBeNull();
    expect(writes()).toEqual([]);
  });

  it("frames_a_broadcast_paste_for_each_pane_rather_than_for_the_one_it_was_made_in", async () => {
    const { container } = await openPanes();
    // The middle pane asked for bracketed paste; the other two never did. One line, so
    // nothing needs confirming either way — this is about the shape of the bytes.
    await enableBracketedPaste(B);
    await toggle();
    forget();

    paste(keyboard(surfaces(container)[0]!), "echo one");

    await waitFor(() => expect(writes()).toHaveLength(3));
    const byPane = Object.fromEntries(writes());
    // Each shell got what it would have got had the paste been made into it by hand:
    // markers where they were asked for, and nothing but the text where they were not.
    // Fanning out the source pane's bytes put a literal `[200~` at prompts that had
    // never heard of it — or, the other way round, sent raw newlines to a shell that had.
    expect(byPane.backend_pane_a).toBe("echo one");
    expect(byPane.backend_pane_b).toBe("\x1b[200~echo one\x1b[201~");
    expect(byPane.backend_pane_c).toBe("echo one");
  });

  it("does_not_send_one_panes_answer_to_a_program_into_the_other_panes", async () => {
    const { container } = await openPanes();
    await toggle();
    forget();
    // No keyboard event anywhere in this test. A program in pane A asks the terminal
    // where the cursor is — a TUI's startup handshake, readline measuring the prompt
    // column, or `printf '\e[6n'` — and xterm answers on the program's behalf.
    feeds.get(A)!(new TextEncoder().encode("\x1b[6n"));

    await waitFor(() => expect(writes()).toHaveLength(1));
    const [id, reply] = writes()[0]!;
    // The answer goes back to the shell that asked, and nowhere else. Fanned out, it
    // arrived at the other prompts as literal `^[[1;1R` typed by nobody, and a
    // half-written command there gained `[1;1R` before its Return.
    expect(id).toBe("backend_pane_a");
    expect(reply).toMatch(/^\x1b\[\d+;\d+R$/);

    // And typing still fans out, which is what says the filter is about the source of the
    // bytes rather than about the broadcast having quietly stopped working.
    forget();
    type(surfaces(container)[0]!, "l", 76);
    await waitFor(() => expect(writes()).toHaveLength(3));
  });
});

/**
 * Broadcast leaves agents out unless you add them (spec 051, US9; Q5's default).
 *
 * A broadcast `y` and Return answers an agent's own in-terminal permission prompt in every
 * member showing one, and a full-screen program reads keys as commands. So a pane bound to
 * a Thread, or on the alternate screen, is left out when the mode is switched on, named in
 * the sentence, and joins only from its own row.
 *
 * Built by T036 after review round 2 (`specs/051-pane-layouts/review-round2.md`, GO): one
 * exclusion-aware `toggleBroadcast()` for the chord and the palette, so these switch on
 * through either. Written by T035 and committed skipped; run unskipped against the tree
 * before T036 on 2026-11-16, eight of these nine failed (every pane joined from the chord
 * and from the palette row, one eligible pane still switched it on, and `addToBroadcast`
 * did not exist). `a_member_that_starts_an_agent_later_stays_a_member` passed, because
 * membership was already fixed at switch-on: it is a guard, not a test that could fail
 * first.
 */
describe("Broadcast leaves agents and full-screen programs out (T036)", () => {
  function addToBroadcast(paneId: string): void {
    useWorkspace.getState().addToBroadcast(paneId);
  }

  async function switchOn(): Promise<void> {
    const { runAction } = await import("../App");
    await act(async () => {
      runAction("input.broadcast", null);
    });
  }

  function bindToThread(paneId: string): void {
    useWorkspace.setState((s) => ({
      panes: { ...s.panes, [paneId]: { ...s.panes[paneId]!, threadId: "thr_agent" } },
    }));
  }

  /** Put the keyboard's pane in the tab on `paneId`, as a click on it does. */
  function focus(paneId: string): void {
    act(() => useWorkspace.getState().setActivePane(paneId));
  }

  /** The palette, opened over the panes, and the row labelled `label` pressed. */
  function pressPaletteRow(label: string): void {
    act(() => useWorkspace.getState().setPalette(true));
    const palette = render(<CommandPalette onNewPane={() => {}} />);
    fireEvent.change(palette.getByTestId("palette-input"), { target: { value: label } });
    const row = palette
      .getAllByTestId("palette-result")
      .find((r) => r.querySelectorAll("span")[1]?.textContent === label);
    if (!row) throw new Error(`the palette offers no row labelled “${label}”`);
    // A row that names panes out of sight is never cut short: the names are what is agreed to.
    if (label.startsWith("Broadcast also to")) {
      expect(row.querySelectorAll<HTMLElement>("span")[1]!.style.whiteSpace).toBe("normal");
      expect(row.className).toContain("h-auto");
    }
    fireEvent.click(row);
    palette.unmount();
  }

  /** Every notice on the rail, as one string, for a claim about what was said. */
  function said(): string {
    return useWorkspace.getState().notices.join("\n");
  }

  it("the_palette_row_leaves_out_what_the_chord_leaves_out", async () => {
    // Run B, (c)1: the palette called `toggleBroadcast` itself, so exclusions decided on the
    // chord's route alone let the agent's pane in from here.
    const { container } = await openPanes();
    bindToThread(C);

    pressPaletteRow(t("palette.broadcast.start"));

    expect(useWorkspace.getState().broadcast?.paneIds.sort()).toEqual([A, B].sort());
    // The writes, not only the set: a `y` typed in a member reaches the members and not the
    // agent's prompt.
    forget();
    type(surfaces(container)[0]!, "y", 89);
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes().map(([id]) => id).sort()).toEqual(["backend_pane_a", "backend_pane_b"]);
    // And typing in the agent's pane goes nowhere else.
    forget();
    type(surfaces(container)[2]!, "n", 78);
    await waitFor(() => expect(writes()).toEqual([["backend_pane_c", "n"]]));
  });

  it("leaving_panes_out_that_leaves_fewer_than_two_does_not_switch_it_on_and_says_why", async () => {
    // A tab of one shell and one agent: the agent is left out and one pane is not a broadcast.
    useWorkspace.setState({
      panes: { [A]: pane(A), [C]: { ...pane(C), title: "claude" } },
      tabs: [
        {
          id: TAB,
          title: "Shell",
          titlePinned: false,
          root: splitPane(leaf(A), A, "row", C),
          activePaneId: A,
          zoomedPaneId: null,
        },
      ],
    });
    const first = await openPanes([A, C]);
    bindToThread(C);

    await switchOn();

    expect(useWorkspace.getState().broadcast).toBeNull();
    expect(said()).toContain("needs at least two panes it does not leave out");
    expect(said()).toContain("1 pane running an agent was left out: “claude”");
    expect(disclosure()).toBeUndefined();
    first.unmount();

    // Two agents and one shell: the same answer, naming both.
    useWorkspace.setState({
      panes: {
        [A]: { ...pane(A), title: "claude" },
        [B]: { ...pane(B), title: "codex" },
        [C]: pane(C),
      },
      tabs: [
        {
          id: TAB,
          title: "Shell",
          titlePinned: false,
          root: splitPane(splitPane(leaf(A), A, "row", B), B, "row", C),
          activePaneId: C,
          zoomedPaneId: null,
        },
      ],
      notices: [],
    });
    feeds.clear();
    await openPanes();
    bindToThread(A);
    bindToThread(B);

    await switchOn();

    expect(useWorkspace.getState().broadcast).toBeNull();
    expect(said()).toContain("2 panes running an agent were left out: “claude”, “codex”");
  });

  it("the_focused_pane_left_out_is_told_that_its_typing_reaches_only_it", async () => {
    // `broadcastTargets` fans out only from a member, so the pane you are typing in can be
    // the one pane a broadcast does not cover.
    const { container } = await openPanes();
    bindToThread(A);

    await switchOn();

    expect(useWorkspace.getState().broadcast?.paneIds.sort()).toEqual([B, C].sort());
    expect(said()).toContain("What you type in this pane reaches only it.");
    forget();
    type(surfaces(container)[0]!, "y", 89);
    await waitFor(() => expect(writes()).toEqual([["backend_pane_a", "y"]]));
  });

  it("adding_a_member_again_changes_nothing", async () => {
    await openPanes();
    bindToThread(C);
    await switchOn();

    act(() => addToBroadcast(A));
    expect(useWorkspace.getState().broadcast?.paneIds.sort()).toEqual([A, B].sort());

    act(() => addToBroadcast(C));
    act(() => addToBroadcast(C));
    expect(useWorkspace.getState().broadcast?.paneIds.sort()).toEqual([A, B, C].sort());
  });

  /** A second tab holding D alone, or D and E, beside the one with A, B and C. */
  function otherTab(ids: string[]): void {
    const root = ids.slice(1).reduce<PaneNode>((tree, id) => splitPane(tree, ids[0]!, "row", id), leaf(ids[0]!));
    useWorkspace.setState((s) => ({
      panes: { ...s.panes, ...Object.fromEntries(ids.map((id) => [id, { ...pane(id), title: id }])) },
      tabs: [
        ...s.tabs,
        { id: "tab_other", title: "Other", titlePinned: true, root, activePaneId: ids[0]!, zoomedPaneId: null },
      ],
    }));
  }

  it("a_pane_in_another_tab_joins_from_a_row_that_names_it_and_is_typed_into", async () => {
    otherTab([D]);
    const { container } = await openPanes([A, B, C, D]);

    // While it is off, the store adds nothing to anything.
    act(() => addToBroadcast(A));
    expect(useWorkspace.getState().broadcast).toBeNull();

    pressPaletteRow(`Broadcast also to “${D}” in tab 2, “Other”`);

    // The pane in focus and the one named, and not the panes beside the first.
    expect(useWorkspace.getState().broadcast?.paneIds).toEqual([A, D]);
    expect(disclosure()).toBeDefined();
    expect(said()).toContain(`“${D}” was added to the broadcast`);
    await waitFor(() => expect(mark(surfaces(container)[3]!)).toBe("Broadcast · 2 panes in 2 tabs"));
    expect(mark(surfaces(container)[0]!)).toBe("Broadcast · 2 panes in 2 tabs");
    forget();
    type(surfaces(container)[0]!, "y", 89);
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes().map(([id]) => id).sort()).toEqual([`backend_${A}`, `backend_${D}`]);

    // A password asked for there holds it here, as it does inside one tab.
    act(() =>
      useWorkspace.setState((s) => ({ panes: { ...s.panes, [D]: { ...s.panes[D]!, secureInput: true } } })),
    );
    forget();
    type(surfaces(container)[0]!, "y", 89);
    await waitFor(() => expect(writes()).toEqual([[`backend_${A}`, "y"]]));
  });

  it("a_tab_is_added_by_a_row_that_names_its_panes_and_leaves_an_agent_out", async () => {
    const E = "pane_e";
    const F = "pane_f";
    otherTab([D, E, F]);
    await openPanes();
    bindToThread(F);
    await switchOn();

    const row = broadcastChoices(useWorkspace.getState())[0]!;
    expect(row.label).toBe(`Broadcast also to tab 2, “Other”: “${D}” (pane 1), “${E}” (pane 3)`);
    // Numbered as the panes stand: F was split off D last, so it is the second.
    // The agent has no row of its own from another tab.
    expect(broadcastChoices(useWorkspace.getState()).some((choice) => choice.paneIds.includes(F))).toBe(false);

    // One starts an agent between the naming and the press: it stays out.
    bindToThread(E);
    act(() => takeBroadcastChoice(useWorkspace, row));
    expect(useWorkspace.getState().broadcast?.paneIds).toEqual([A, B, C, D]);
  });

  it("an_agents_pane_cannot_start_one_with_another_tab", async () => {
    otherTab([D]);
    await openPanes();
    const row = broadcastChoices(useWorkspace.getState())[0]!;
    bindToThread(A);
    expect(broadcastChoices(useWorkspace.getState())).toEqual([]);
    act(() => takeBroadcastChoice(useWorkspace, row));
    expect(useWorkspace.getState().broadcast).toBeNull();
  });

  it("a_pane_running_an_agent_is_left_out_and_named", async () => {
    const { container } = await openPanes();
    bindToThread(C);

    await switchOn();

    expect(useWorkspace.getState().broadcast?.paneIds.sort()).toEqual([A, B].sort());
    expect(useWorkspace.getState().notices.some((n) => n.includes("1 pane running an agent was left out"))).toBe(true);
    forget();
    type(surfaces(container)[0]!, "y", 89);
    await waitFor(() => expect(writes()).toHaveLength(2));
    expect(writes().map(([id]) => id).sort()).toEqual(["backend_pane_a", "backend_pane_b"]);
  });

  it("a_pane_on_the_alternate_screen_is_left_out_and_named", async () => {
    await openPanes();
    act(() => feeds.get(C)!(new TextEncoder().encode("\x1b[?1049hFULL-SCREEN")));
    await waitFor(() => expect(serialisePane(C)).toContain("FULL-SCREEN"));

    await switchOn();

    expect(useWorkspace.getState().broadcast?.paneIds.sort()).toEqual([A, B].sort());
    expect(
      useWorkspace.getState().notices.some((n) => n.includes("1 pane on the alternate screen was left out")),
    ).toBe(true);
  });

  it("a_left_out_pane_joins_only_from_its_row", async () => {
    const { container } = await openPanes();
    bindToThread(C);
    await switchOn();
    // Switching it off and on again is not a way in: the same rule leaves it out again.
    await switchOn();
    await switchOn();
    expect(useWorkspace.getState().broadcast?.paneIds).not.toContain(C);

    // The row is offered on a left-out pane of the broadcast's tab, and on nothing else.
    focus(C);
    pressPaletteRow(t("palette.broadcast.add"));

    expect(useWorkspace.getState().broadcast?.paneIds.sort()).toEqual([A, B, C].sort());
    await waitFor(() => expect(mark(surfaces(container)[2]!)).toBe("Broadcast · 3 panes"));
    forget();
    type(surfaces(container)[0]!, "y", 89);
    await waitFor(() => expect(writes()).toHaveLength(3));
  });

  it("a_member_that_starts_an_agent_later_stays_a_member", async () => {
    // Membership is fixed when the mode is switched on and only shrinks (`Broadcast`); an
    // agent starting in a member afterwards does not take it out. Q5 may change this.
    const { container } = await openPanes();
    await switchOn();
    bindToThread(C);

    expect(useWorkspace.getState().broadcast?.paneIds.sort()).toEqual([A, B, C].sort());
    forget();
    type(surfaces(container)[0]!, "y", 89);
    await waitFor(() => expect(writes()).toHaveLength(3));
  });
});
