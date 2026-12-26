/**
 * @vitest-environment jsdom
 *
 * What a restored pane says about itself, and the two answers it must never confuse.
 *
 * A pane comes back from a saved session in one of two states, and they are opposite
 * claims about the same screen. Either a supervisor still had the session — the output
 * above is real, the shell below it is the one that wrote it, and a build started
 * yesterday is still going — or it did not, and everything above the prompt is a
 * recording of processes that ended when the last window did. `docs/v1/specs/09-daemon.md`
 * is explicit that the second line may not be weakened ahead of the capability, which
 * means the first has to be a *different* line rather than a softer version of it.
 *
 * So this drives the real component, with a real xterm `Terminal`, through both routes
 * and reads what ended up on the screen and in the window's notices. Only the Tauri
 * boundary is stubbed. What a reattached pane says is a notice and never a line on its
 * screen, because that screen is a running program's.
 *
 * What it deliberately does not claim: that the boundary arrives after the replayed
 * bytes on a real connection. That is a property of the Tauri channel — it numbers its
 * messages and delivers them in order — and it is asserted where it can be, in
 * `crates/terminal-core/tests/daemon_client.rs`, against a real socket. The answer and the
 * events are ordered against neither, so the tests below send them in more than one order.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import { FitAddon } from "@xterm/addon-fit";
import { Terminal } from "@xterm/xterm";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type Pane } from "../lib/store";
import { TerminalPane } from "./TerminalPane";

const PANE = "pane_restored";
/** The id the supervisor knows the session by, as a saved snapshot recorded it. */
const BACKEND = "pane_from_the_last_window";

/** Output the daemon replayed: distinctive, so its position on screen is checkable. */
const REPLAYED_BY_DAEMON = "line-from-the-daemon";
/** Output loaded from the database instead, when there was nothing to attach to. */
const REPLAYED_FROM_DISK = "line-from-the-database";

/** What the stubbed supervisor answers an attach with. */
type Outcome =
  | {
      kind: "live";
      missing: string | null;
      program?: string;
      /** The whole replay, in place of the one line. */
      replay?: string;
      secureInput?: boolean;
      size?: [number, number];
      /** Run once everything has been sent, before the answer is given. */
      beforeAnswer?: () => void | Promise<void>;
    }
  | { kind: "finished" }
  | { kind: "refused"; reason: string };

let outcome: Outcome;
/** Every attach the pane asked for, in order. */
let attaches: Array<{ paneId: string; cwd: string | null; size: { cols: number; rows: number } }>;
/** Every spawn the pane asked for, in order. */
let spawns: api.SpawnRequest[];
/** Every scrollback the pane asked the database for, in order. */
let scrollbackLoads: string[];
/** What the pane was sent, in order, and whether it was marked as reading a password then. */
let writes: Array<{ text: string; secure: boolean }>;
/** The terminal the pane drew into. */
let term: Terminal;
/** Send this pane more output, as the supervisor does after the boundary. */
let live: (text: string) => void;
let listeners: Map<string, (payload: unknown) => void>;
/** Every resize the pane sent a supervisor, in order. */
let resizes: Array<{ paneId: string; cols: number; rows: number }>;

beforeAll(() => {
  // jsdom gaps, not product behaviour: both exist in the WebView Tervin ships.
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

/** A pane as `restoreSession` builds one: a saved key, and a session id to ask about. */
function restoredPane(over: Partial<Pane> = {}): Pane {
  return {
    id: PANE,
    title: "Shell",
    cwd: "/fixture",
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
    restoreKey: "pane_from_the_snapshot",
    attachId: BACKEND,
    ...over,
  };
}

beforeEach(() => {
  outcome = { kind: "live", missing: null };
  attaches = [];
  spawns = [];
  scrollbackLoads = [];
  resizes = [];
  // jsdom has no GPU and no 2D canvas; pinning the renderer keeps this about what the
  // pane wrote rather than about which addon threw first.
  window.localStorage.setItem("tervin.renderer.force", "dom");

  writes = [];
  listeners = new Map();
  const open = Terminal.prototype.open;
  vi.spyOn(Terminal.prototype, "open").mockImplementation(function (this: Terminal, host) {
    term = this;
    open.call(this, host);
  });
  vi.spyOn(api, "ptyWrite").mockImplementation(async (_paneId, data) => {
    writes.push({
      text: new TextDecoder().decode(data),
      secure: Boolean(useWorkspace.getState().panes[PANE]?.secureInput),
    });
  });
  vi.spyOn(api, "ptyResize").mockImplementation(async (paneId, cols, rows) => {
    resizes.push({ paneId, cols, rows });
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    listeners.set(event, handler as (payload: unknown) => void);
    return Promise.resolve(() => {});
  });
  vi.spyOn(api, "scrollbackLoad").mockImplementation(async (paneKey) => {
    scrollbackLoads.push(paneKey);
    return `${REPLAYED_FROM_DISK}\r\n`;
  });
  vi.spyOn(api, "ptySpawn").mockImplementation(async (request) => {
    spawns.push(request);
    return {
      pane_id: `backend_${spawns.length}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
  vi.spyOn(api, "ptyAttach").mockImplementation(async (paneId, cwd, size, onOutput, onReplayed) => {
    attaches.push({ paneId, cwd, size });
    if (outcome.kind === "refused") throw new Error(outcome.reason);
    // A pane the supervisor watched finish is replayed nothing: there is no live
    // stream for a boundary to separate a replay from.
    if (outcome.kind === "finished") {
      return { pane_id: paneId, alive: false, secure_input: false };
    }
    live = (text) => onOutput(new TextEncoder().encode(text));
    const replayed = outcome.replay ?? `${REPLAYED_BY_DAEMON}\r\n${outcome.program ?? ""}`;
    live(replayed);
    onReplayed({
      kind: "replayed",
      pane_id: paneId,
      bytes: replayed.length,
      missing: outcome.missing,
      alternate_screen: outcome.program !== undefined,
      size: outcome.size ?? [size.cols, size.rows],
    });
    await outcome.beforeAnswer?.();
    return { pane_id: paneId, alive: true, secure_input: outcome.secureInput ?? false };
  });

  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    panes: { [PANE]: restoredPane() },
    notices: [],
    dismissedNotices: [],
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

/** Everything on the pane's screen, once `phrase` has reached it. */
async function screenOnce(phrase: string): Promise<string> {
  render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(document.body.textContent).toContain(phrase), { timeout: 5_000 });
  return document.body.textContent ?? "";
}

/** Everything the window has said outside its panes. */
const said = () => useWorkspace.getState().notices.join("\n");

/** What the window says of the pane, once its session is back and the replay has been read. */
async function noticeOnce(): Promise<string> {
  render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(said()).toContain("A pane was reattached"), { timeout: 5_000 });
  return said();
}

/** Wait until xterm has read everything it has been given. */
const parsed = () => new Promise<void>((done) => term.write("", done));

/** The rows on the pane's screen that have anything on them. */
function rows(): string[] {
  const buffer = term.buffer.active;
  return Array.from({ length: term.rows }, (_, y) =>
    buffer.getLine(buffer.baseY + y)!.translateToString(true),
  ).filter(Boolean);
}

describe("A pane that took its session back", () => {
  it("says_the_session_above_is_still_running_and_never_that_nothing_is", async () => {
    const notice = await noticeOnce();

    // The two claims that make a reattach worth having, and the one that would undo
    // both. A user who reads "nothing above is running" over a live build will kill
    // the pane; that sentence belongs to the other case and to nothing else.
    expect(notice).toContain("its session is still running");
    expect(notice).not.toContain("nothing above is running");
    expect(document.body.textContent).not.toContain("nothing above is running");
    await waitFor(() => expect(document.body.textContent).toContain(REPLAYED_BY_DAEMON));
  });

  it("says_block_capture_starts_here_rather_than_letting_a_running_command_go_unrecorded", async () => {
    // The half that is easy to leave out. Blocks are assembled in this process from a
    // builder created at the attach, so a command that was already running has no start
    // marker to bracket against and will never be recorded — which is exactly the
    // command someone reattaches in order to watch.
    const notice = await noticeOnce();

    expect(notice).toContain("Blocks resume at its shell's next prompt");
    expect(notice).toContain("a command already under way is not recorded");
  });

  it("shows_the_supervisors_own_account_of_what_it_could_not_replay", async () => {
    // The daemon is the only thing that observed the loss, so its sentence is shown as
    // it was written rather than summarised into "some output is missing" — which would
    // leave a reader unable to tell a bounded buffer from a defect.
    outcome = {
      kind: "live",
      missing: "4096 earlier bytes are past the 256 KiB the daemon keeps for each pane",
    };

    expect(await noticeOnce()).toContain("4096 earlier bytes are past");
  });

  it("says_which_screen_it_came_back_on_and_not_that_a_program_is_drawing_it", async () => {
    // A program can end without leaving the alternate screen, and the daemon would see no
    // difference. So the notice says what it saw.
    outcome = {
      kind: "live",
      missing: null,
      program: "\x1b[?1049h\x1b[Heditor row one\x1b[2;1Heditor row two\x1b[1;1H",
    };

    const notice = await noticeOnce();
    expect(notice).toContain("reattached on the alternate screen");
    expect(notice).not.toContain("program");
    expect(rows()).toEqual(["editor row one", "editor row two"]);
  });

  it("puts_no_words_of_its_own_on_the_screen_that_came_back_nor_moves_its_cursor", async () => {
    outcome = {
      kind: "live",
      missing: "older lines were dropped",
      replay: "one\r\ntwo\r\nthree\r\nfour\x1b[31m\x1b[1;2H",
    };
    await noticeOnce();
    expect(rows()).toEqual(["one", "two", "three", "four"]);

    live("X");
    await parsed();
    expect(rows()).toEqual(["oXe", "two", "three", "four"]);
    // Still in the program's own colour, too.
    expect(term.buffer.active.getLine(0)!.getCell(1)!.getFgColor()).toBe(1);
  });

  it("puts_nothing_between_the_halves_of_a_sequence_the_attach_cut", async () => {
    outcome = { kind: "live", missing: null, replay: "plain \x1b[3" };
    await noticeOnce();
    live("1mred");
    await parsed();
    expect(rows()).toEqual(["plain red"]);
    expect(term.buffer.active.getLine(0)!.getCell(6)!.getFgColor()).toBe(1);
  });

  it("answers_no_question_the_replay_asked_and_loses_nothing_typed_meanwhile", async () => {
    // A cursor report, a device attribute request and the focus report xterm sends when a
    // program turns those on. Each was asked, and answered, before this window existed.
    outcome = {
      kind: "live",
      missing: null,
      replay: `\x1b[?1004h\x1b[6n\x1b[c${"output\r\n".repeat(2000)}\x1b[6n`,
      // Typed before there is a session to type to.
      beforeAnswer: () => term.input("a"),
    };
    render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
    // And once there is one, with the replay still being read.
    await waitFor(() => expect(writes.map((write) => write.text)).toEqual(["a"]));
    term.input("b");
    await waitFor(() => expect(said()).toContain("A pane was reattached"));
    await parsed();
    expect(writes.map((write) => write.text)).toEqual(["a", "b"]);

    // What the program asks now is asked of this window.
    live("\x1b[2;3H\x1b[6n");
    await parsed();
    expect(writes.map((write) => write.text)).toEqual(["a", "b", "\x1b[2;3R"]);
  });

  it("says_it_records_nothing_when_told_so_before_the_attach_is_answered", async () => {
    // The daemon says it straight after the boundary (#161), on another channel than the answer.
    outcome = {
      kind: "live",
      missing: null,
      beforeAnswer: () =>
        listeners.get("pane://integration")!({ paneId: BACKEND, state: "secret_printed" }),
    };
    expect(await noticeOnce()).toContain("Tervin records nothing more here");
    expect(useWorkspace.getState().panes[PANE]?.noBlocksReason).toContain("printed the secret");
  });

  it("is_marked_as_reading_a_password_before_anything_typed_reaches_it", async () => {
    outcome = {
      kind: "live",
      missing: null,
      secureInput: true,
      beforeAnswer: () => term.input("secret"),
    };
    await noticeOnce();
    expect(writes).toEqual([{ text: "secret", secure: true }]);
  });

  it("believes_what_was_said_about_the_password_after_the_answer_was_written", async () => {
    // The answer and the event travel separately, and the event can get here first.
    outcome = {
      kind: "live",
      missing: null,
      secureInput: true,
      beforeAnswer: () =>
        listeners.get("pane://secure-input")!({ paneId: BACKEND, active: false }),
    };
    await noticeOnce();
    expect(useWorkspace.getState().panes[PANE]?.secureInput).toBeUndefined();
  });

  it("is_shown_as_ended_if_its_session_ended_while_it_was_coming_back", async () => {
    outcome = {
      kind: "live",
      missing: null,
      beforeAnswer: () => listeners.get("pane://exited")!({ paneId: BACKEND, exitCode: 3 }),
    };
    render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
    await waitFor(() => expect(useWorkspace.getState().panes[PANE]?.exited).toBe(true));
    expect(useWorkspace.getState().panes[PANE]?.exitCode).toBe(3);
    await waitFor(() => expect(rows().at(-1)).toContain("process exited with status 3"));
    expect(rows()[0]).toBe(REPLAYED_BY_DAEMON);
    expect(said()).not.toContain("reattached");
  });

  it("is_shown_as_lost_if_the_connection_ended_while_it_was_coming_back", async () => {
    outcome = {
      kind: "live",
      missing: null,
      beforeAnswer: () =>
        listeners.get("pane://supervisor-lost")!({ pane_id: BACKEND, reason: "gone" }),
    };
    render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
    await waitFor(() => expect(useWorkspace.getState().panes[PANE]?.supervisorLost).toBe("gone"));
    expect(useWorkspace.getState().panes[PANE]?.exited).toBe(false);
    term.input("x");
    expect(writes).toEqual([]);
  });

  it("does_not_replay_the_databases_copy_on_top_of_the_supervisors", async () => {
    await noticeOnce();

    // Two overlapping renderings of the same session, one of them under a line saying
    // nothing above it is running. The supervisor's copy is the one that ends where it
    // says it ends, so it is the only one drawn.
    expect(scrollbackLoads).toEqual([]);
    expect(document.body.textContent).not.toContain(REPLAYED_FROM_DISK);
    // And no second shell was started underneath the one already running.
    expect(spawns).toEqual([]);
  });

  it("asks_for_the_pane_by_the_id_the_supervisor_knows_it_by", async () => {
    // The workspace's own pane id names a rectangle and is regenerated every launch.
    // Asking with it would be asking a daemon about a pane it has never heard of.
    await noticeOnce();

    expect(attaches).toMatchObject([{ paneId: BACKEND, cwd: "/fixture" }]);
  });

  it("tells_the_supervisor_the_size_this_window_is_drawing_the_pane_at", async () => {
    // The winsize is the one thing a reattach cannot inherit. The supervisor has been
    // holding this pane at whatever the *previous* window set, so the attach says what
    // this one draws at: a screen laid out for another size would put the cursor on the
    // wrong row.
    await noticeOnce();
    expect(attaches[0]?.size).toEqual({ cols: term.cols, rows: term.rows });
    expect(term.cols).toBeGreaterThan(0);
    expect(resizes).toEqual([]);
  });

  it("asks_for_its_own_size_again_when_the_replay_was_laid_out_for_another", async () => {
    outcome = { kind: "live", missing: null, size: [100, 30] };
    await noticeOnce();
    expect(resizes).toEqual([{ paneId: BACKEND, cols: term.cols, rows: term.rows }]);
  });

  it("keeps_its_grid_until_the_screen_laid_out_for_it_is_in", async () => {
    // Dragged while the replay is on its way: the replay is for the size that was asked
    // for, and the program hears of the new one once it can redraw for it.
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(700);
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(300);
    let grid = { cols: 80, rows: 24 };
    vi.spyOn(FitAddon.prototype, "fit").mockImplementation(() => term.resize(grid.cols, grid.rows));
    const during: number[] = [];
    outcome = {
      kind: "live",
      missing: null,
      beforeAnswer: () => {
        grid = { cols: 60, rows: 20 };
        // What a theme or a font change does, which fits every pane.
        act(() => useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, fontSize: 15 } }));
        during.push(term.cols);
      },
    };
    await noticeOnce();
    expect(during).toEqual([80]);
    expect(term.cols).toBe(60);
    expect(resizes).toEqual([{ paneId: BACKEND, cols: 60, rows: 20 }]);
  });
});

describe("A pane with nothing to take back", () => {
  it("is_replayed_from_the_database_and_told_that_nothing_above_it_is_running", async () => {
    outcome = {
      kind: "refused",
      reason: "pane pane_from_the_last_window is not open in this daemon",
    };

    const screen = await screenOnce("nothing above is running");

    expect(screen).toContain(REPLAYED_FROM_DISK);
    // None of the reattach wording, because none of it is true here.
    expect(said()).not.toContain("reattached");
    // A fresh shell, which is what the restored pane is showing a prompt for.
    expect(spawns).toHaveLength(1);
  });

  it("treats_a_session_the_supervisor_watched_finish_the_same_as_one_it_never_had", async () => {
    // The daemon remembers this pane and remembers it ending. That is a different fact
    // from "no such pane", and it must not produce a different screen: either way there
    // is no live session here, and a pane that claimed one would be the exact failure
    // the restore line exists to prevent.
    outcome = { kind: "finished" };

    const screen = await screenOnce("nothing above is running");

    expect(screen).toContain(REPLAYED_FROM_DISK);
    expect(said()).not.toContain("reattached");
    expect(spawns).toHaveLength(1);
  });

  it("never_asks_when_the_snapshot_recorded_no_supervisor_id", async () => {
    // A session saved before any of this existed, or by a window that owned its own
    // pseudo-terminals. There is nothing to ask about, and asking would be a round trip
    // per pane on every launch to be told so.
    useWorkspace.setState({ panes: { [PANE]: restoredPane({ attachId: undefined }) } });

    await screenOnce("nothing above is running");

    expect(attaches).toEqual([]);
    expect(spawns).toHaveLength(1);
  });
});
