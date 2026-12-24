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
 * and reads what ended up on the screen. Only the Tauri boundary is stubbed.
 *
 * What it deliberately does not claim: that the boundary arrives after the replayed
 * bytes on a real connection. That is a property of the Tauri channel — it numbers its
 * messages and delivers them in order — and it is asserted where it can be, in
 * `crates/terminal-core/tests/daemon_client.rs`, against a real socket. Here the stub
 * delivers them in that order and the assertion is that the pane puts the line under
 * the output rather than over it.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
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
  | { kind: "live"; missing: string | null; program?: string }
  | { kind: "finished" }
  | { kind: "refused"; reason: string };

let outcome: Outcome;
/** Every attach the pane asked for, in order. */
let attaches: Array<{ paneId: string; cwd: string | null; size: { cols: number; rows: number } }>;
/** Every spawn the pane asked for, in order. */
let spawns: api.SpawnRequest[];
/** Every scrollback the pane asked the database for, in order. */
let scrollbackLoads: string[];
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

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockImplementation(async (paneId, cols, rows) => {
    resizes.push({ paneId, cols, rows });
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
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
    if (outcome.kind === "finished") return { pane_id: paneId, alive: false };
    const replayed = `${REPLAYED_BY_DAEMON}\r\n${outcome.program ?? ""}`;
    onOutput(new TextEncoder().encode(replayed));
    onReplayed({
      kind: "replayed",
      pane_id: paneId,
      bytes: replayed.length,
      missing: outcome.missing,
      alternate_screen: outcome.program !== undefined,
    });
    return { pane_id: paneId, alive: true };
  });

  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    panes: { [PANE]: restoredPane() },
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/** Everything on the pane's screen, once `phrase` has reached it. */
async function screenOnce(phrase: string): Promise<string> {
  render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(document.body.textContent).toContain(phrase), { timeout: 5_000 });
  return document.body.textContent ?? "";
}

describe("A pane that took its session back", () => {
  it("says_the_session_above_is_still_running_and_never_that_nothing_is", async () => {
    const screen = await screenOnce("reattached");

    // The two claims that make a reattach worth having, and the one that would undo
    // both. A user who reads "nothing above is running" over a live build will kill
    // the pane; that sentence belongs to the other case and to nothing else.
    expect(screen).toContain("still running");
    expect(screen).not.toContain("nothing above is running");

    // And the line sits under the output it is about. Above it, it would be describing
    // the prompt rather than the history.
    expect(screen.indexOf(REPLAYED_BY_DAEMON)).toBeGreaterThanOrEqual(0);
    expect(screen.indexOf(REPLAYED_BY_DAEMON)).toBeLessThan(screen.indexOf("reattached"));
  });

  it("says_block_capture_starts_here_rather_than_letting_a_running_command_go_unrecorded", async () => {
    // The half that is easy to leave out. Blocks are assembled in this process from a
    // builder created at the attach, so a command that was already running has no start
    // marker to bracket against and will never be recorded — which is exactly the
    // command someone reattaches in order to watch.
    const screen = await screenOnce("reattached");

    expect(screen).toContain("Blocks resume from here");
    expect(screen).toContain("no start marker");
  });

  it("shows_the_supervisors_own_account_of_what_it_could_not_replay", async () => {
    // The daemon is the only thing that observed the loss, so its sentence is shown as
    // it was written rather than summarised into "some output is missing" — which would
    // leave a reader unable to tell a bounded buffer from a defect.
    outcome = {
      kind: "live",
      missing: "4096 earlier bytes are past the 256 KiB the daemon keeps for each pane",
    };

    const screen = await screenOnce("reattached");

    expect(screen).toContain("4096 earlier bytes are past");
  });

  it("says_it_in_a_notice_when_a_program_has_the_screen_and_draws_nothing_over_it", async () => {
    outcome = {
      kind: "live",
      missing: "pictures drawn in this pane were not kept",
      program: "\x1b[?1049h\x1b[Heditor row one\x1b[2;1Heditor row two\x1b[1;1H",
    };
    useWorkspace.setState({ notices: [], dismissedNotices: [] });

    const screen = await screenOnce("editor row two");

    const said = () => JSON.stringify(useWorkspace.getState().notices);
    await waitFor(() => expect(said()).toContain("full-screen program still running"));
    const notice = said();
    expect(notice).toContain("pictures drawn in this pane were not kept");
    expect(notice).toContain("Blocks resume");
    // The program's rows are the screen. A line written here would sit in the middle of
    // them until the program happened to repaint.
    expect(screen).toContain("editor row one");
    expect(document.body.textContent).not.toContain("Blocks resume");
  });

  it("does_not_replay_the_databases_copy_on_top_of_the_supervisors", async () => {
    await screenOnce("reattached");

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
    await screenOnce("reattached");

    expect(attaches).toMatchObject([{ paneId: BACKEND, cwd: "/fixture" }]);
  });

  it("tells_the_supervisor_the_size_this_window_is_drawing_the_pane_at", async () => {
    // The winsize is the one thing a reattach cannot inherit. The supervisor has been
    // holding this pane at whatever the *previous* window set, so the attach says what
    // this one draws at: a screen laid out for another size would put the cursor on the
    // wrong row. And it is said again once the attach has answered, because a window
    // dragged in between would otherwise leave the shell at the size it had.
    //
    // Nothing else covers that. `term.onResize` is the only other caller of `ptyResize`,
    // and it is gated on a backend id the attach has not produced yet: at mount the fit
    // runs first and fires into a pane with no session, then the attach resolves and the
    // element never changes size again.
    await screenOnce("reattached");

    await waitFor(() => expect(resizes).toHaveLength(1));
    // The supervisor's id for the pane, not the workspace's, for the reason the attach
    // above uses it: the other one names a rectangle in this window.
    expect(resizes[0]?.paneId).toBe(BACKEND);
    // And the size the renderer actually settled on, rather than a remembered one — it
    // is what the bytes coming back will be drawn into.
    const term = document.querySelector(".xterm");
    expect(term).not.toBeNull();
    expect(resizes[0]?.cols).toBeGreaterThan(0);
    expect(resizes[0]?.rows).toBeGreaterThan(0);
    expect(attaches[0]?.size).toEqual({ cols: resizes[0]?.cols, rows: resizes[0]?.rows });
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
    expect(screen).not.toContain("reattached");
    expect(screen).not.toContain("Blocks resume from here");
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
    expect(screen).not.toContain("reattached");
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
