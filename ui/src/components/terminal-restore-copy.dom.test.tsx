/**
 * @vitest-environment jsdom
 *
 * Which line a restored pane draws under the output it brought back, and what has to be
 * true of a window on the way out for there to be a session left to draw it about.
 *
 * `docs/v1/specs/09-daemon.md` 09.4 is the slice that changes what session restore may
 * claim, and it states the constraint twice over: *"Update the restore banner only after
 * stage 2 is observed working, and only for panes actually reattached — a mixed restore
 * where some panes are live and some are replayed must distinguish them."*
 *
 * So the claims here are about a *pair* of panes coming up together, from one snapshot,
 * against one supervisor that answers differently about each. That is the case a single
 * banner would get wrong for half the screen, and it is why the choice is made per pane
 * from what a supervisor said rather than once per window from what is configured.
 *
 * The real component, a real xterm `Terminal`, the real store. Only the Tauri boundary is
 * stubbed — `pty_attach` answers the way the daemon answers, which is the thing being
 * reacted to.
 *
 * What this cannot claim is that a daemon really keeps a pane through a quit. That is a
 * fact about two operating-system processes, and it is asserted where it can be: in
 * `crates/tervin-app/tests/supervisor_choice.rs` against a real daemon, and end to end in
 * `tests/e2e/persistence.e2e.ts`, which stops the application and starts another one.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { beginPaneMove } from "../lib/panemove";
import { DEFAULT_APPEARANCE, useWorkspace, type Pane } from "../lib/store";
import { TerminalPane } from "./TerminalPane";

/** The pane whose session the daemon still has. */
const LIVE = "pane_live";
/** The pane whose session the daemon watched finish. */
const GONE = "pane_gone";

/** The ids the supervisor knew each session by, as the last snapshot recorded them. */
const LIVE_SESSION = "backend_live";
const GONE_SESSION = "backend_gone";

/** What the daemon replays into the pane it still holds. */
const DAEMON_REPLAY = "step 41 of 60: linking";

/** What the database holds for each pane, from the save before the quit. */
const SAVED_LIVE = "step 3 of 60: compiling";
const SAVED_GONE = "the last thing the finished pane said";

/** The id a fresh shell comes back with, for the pane that had nothing to take back. */
const NEW_SESSION = "backend_new";

/**
 * The two lines, written out rather than imported.
 *
 * The same rule `tests/e2e/persistence.e2e.ts` states: a shared constant would let the
 * copy and the test move together, and the claim — that these two sentences are different
 * and never substituted for one another — would evaporate.
 */
const REPLAYED = "restored from your last session; nothing above is running";
const REATTACHED = "reattached; the session that wrote the output above is still running";
const CAPTURE_RESUMES = "Blocks resume from here";

/** Every session a pane asked a supervisor about, in order. */
let attaches: string[];
/** Every session a pane closed. */
let closed: string[];
/** The directory each spawn was asked for, which is how a spawn is attributed to a pane. */
let spawnedIn: Array<string | null>;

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

/** A pane as `restoreSession` builds one: a key to old output, and a session to ask about. */
function restoredPane(id: string, over: Partial<Pane> = {}): Pane {
  return {
    id,
    title: "Shell",
    cwd: `/fixture/${id}`,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
    restoreKey: `old_${id}`,
    ...over,
  };
}

beforeEach(() => {
  attaches = [];
  closed = [];
  spawnedIn = [];
  // jsdom has no GPU and no 2D canvas; pinning the renderer keeps this about what the
  // pane wrote rather than about which addon threw first.
  window.localStorage.setItem("tervin.renderer.force", "dom");

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "ptyClose").mockImplementation(async (paneId) => {
    closed.push(paneId);
  });
  vi.spyOn(api, "scrollbackLoad").mockImplementation(async (key) =>
    key === `old_${LIVE}` ? SAVED_LIVE : key === `old_${GONE}` ? SAVED_GONE : null,
  );
  vi.spyOn(api, "ptySpawn").mockImplementation(async (config) => {
    spawnedIn.push(config.cwd ?? null);
    return {
      pane_id: NEW_SESSION,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });

  // The supervisor's own answers. A session it still holds is replayed and then declared
  // live; one it watched finish is answered `alive: false` with nothing replayed, which
  // is what `daemon/server.rs` sends for a pane it remembers ending.
  vi.spyOn(api, "ptyAttach").mockImplementation(async (paneId, _cwd, onOutput, onReplayed) => {
    attaches.push(paneId);
    if (paneId !== LIVE_SESSION) return { pane_id: paneId, alive: false };
    const replayed = `${DAEMON_REPLAY}\r\n`;
    onOutput(new TextEncoder().encode(replayed));
    onReplayed({ kind: "replayed", pane_id: paneId, bytes: replayed.length, missing: null });
    return { pane_id: paneId, alive: true };
  });

  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    panes: {
      [LIVE]: restoredPane(LIVE, { attachId: LIVE_SESSION }),
      [GONE]: restoredPane(GONE, { attachId: GONE_SESSION }),
    },
    notices: [],
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/** The text on one pane's screen, read from the element that pane was drawn into. */
function screenOf(container: HTMLElement): string {
  return container.textContent ?? "";
}

/** Bring both panes up together, each in its own element, and hand back both screens. */
async function aMixedRestore() {
  const live = document.createElement("div");
  const gone = document.createElement("div");
  document.body.append(live, gone);
  render(<TerminalPane paneId={LIVE} active={false} onFocus={() => {}} />, { container: live });
  render(<TerminalPane paneId={GONE} active={false} onFocus={() => {}} />, { container: gone });

  await waitFor(() => expect(attaches).toHaveLength(2));
  await waitFor(() => expect(screenOf(live)).toContain(DAEMON_REPLAY));
  await waitFor(() => expect(screenOf(gone)).toContain(SAVED_GONE));
  return { live, gone };
}

describe("A restore where one pane came back live and one did not", () => {
  it("tells_each_pane_apart_rather_than_making_one_claim_about_the_window", async () => {
    const { live, gone } = await aMixedRestore();

    await waitFor(() => expect(screenOf(live)).toContain(REATTACHED));
    await waitFor(() => expect(screenOf(gone)).toContain(REPLAYED));

    // Neither line may appear on the other pane. These are opposite claims about whether
    // a process is running, and a window that said either of them about both panes would
    // be wrong about one of them every time.
    expect(screenOf(live)).not.toContain(REPLAYED);
    expect(screenOf(gone)).not.toContain(REATTACHED);
  });

  it("keeps_the_old_line_word_for_word_for_a_pane_that_could_not_be_taken_back", async () => {
    const { gone } = await aMixedRestore();

    // 09-daemon.md: *"Panes that could not be reattached still carry the old, honest
    // line."* Not a variant of it, not a softened version now that some panes do come
    // back — the same sentence this pane has carried since before a daemon existed.
    await waitFor(() => expect(screenOf(gone)).toContain(REPLAYED));
    // And it is drawn under the output it describes, which is what makes it mean
    // anything: above, it would be describing the fresh shell's prompt.
    expect(screenOf(gone).indexOf(SAVED_GONE)).toBeLessThan(screenOf(gone).indexOf(REPLAYED));
  });

  it("shows_the_supervisors_own_output_in_the_pane_it_handed_back_and_not_the_saved_copy", async () => {
    const { live } = await aMixedRestore();

    // The bytes the session actually wrote, ending where the daemon says they end. The
    // database's copy is from the save before the quit and is a prefix of it; writing
    // both would print an overlapping second version of the same build log.
    expect(screenOf(live)).toContain(DAEMON_REPLAY);
    expect(screenOf(live)).not.toContain(SAVED_LIVE);
  });

  it("says_which_commands_will_not_become_blocks_only_where_that_is_true", async () => {
    const { live, gone } = await aMixedRestore();

    // A reattached pane's shell has been running since before this process existed, so a
    // command already under way has no start marker for the new builder to bracket
    // against. A pane that just started a fresh shell is at a prompt and loses nothing,
    // and telling it the same thing would be a shortfall invented for it.
    await waitFor(() => expect(screenOf(live)).toContain(CAPTURE_RESUMES));
    expect(screenOf(gone)).not.toContain(CAPTURE_RESUMES);
  });

  it("starts_a_shell_only_in_the_pane_that_had_nothing_to_take_back", async () => {
    const { live: _live, gone: _gone } = await aMixedRestore();

    // The half a screen cannot show. A window that attached *and* spawned would leave
    // the old shell running with nothing reading it — a leak that looks identical from
    // the inside — so the spawn is attributed by the directory it was asked for.
    await waitFor(() => expect(spawnedIn).toEqual([`/fixture/${GONE}`]));
    expect(useWorkspace.getState().panes[LIVE]?.backendId).toBe(LIVE_SESSION);
    expect(useWorkspace.getState().panes[GONE]?.backendId).toBe(NEW_SESSION);
  });

  it("asks_a_supervisor_about_a_pane_the_snapshot_recorded_no_session_for_at_all", async () => {
    // A snapshot written by a window that owned its own panes carries no session id, and
    // there is nothing to ask about. The pane must not invent a question — and must land
    // on the replayed line, because a fresh shell is what it is going to get.
    useWorkspace.setState({
      panes: { [GONE]: restoredPane(GONE) },
    });
    const host = document.createElement("div");
    document.body.append(host);
    render(<TerminalPane paneId={GONE} active={false} onFocus={() => {}} />, { container: host });

    await waitFor(() => expect(screenOf(host)).toContain(REPLAYED));
    expect(attaches).toEqual([]);
    expect(spawnedIn).toEqual([`/fixture/${GONE}`]);
  });
});

describe("A window on its way out", () => {
  it("closes_no_session_when_the_window_itself_goes_away", async () => {
    const { live } = await aMixedRestore();
    await waitFor(() => expect(useWorkspace.getState().panes[LIVE]?.backendId).toBe(LIVE_SESSION));

    // The two events a closing window delivers to the page. `App` listens for both, to
    // flush the session snapshot — and that is *all* either may do: a build survives a
    // quit only if nothing on the way out asks the supervisor to end it.
    act(() => {
      window.dispatchEvent(new Event("pagehide"));
      window.dispatchEvent(new Event("beforeunload"));
    });

    expect(closed).toEqual([]);
    expect(useWorkspace.getState().panes[LIVE]?.backendId).toBe(LIVE_SESSION);
    // Still drawing what it was drawing. A pane torn down by a quit would be showing
    // nothing, which is the other way this could fail silently.
    expect(screenOf(live)).toContain(DAEMON_REPLAY);
  });

  it("closes_the_session_when_the_pane_itself_is_closed", async () => {
    // The pairing that makes the claim above a claim rather than a stub that never
    // reaches the call. A pane that is really gone ends its session; the window going
    // away is not that, and this is where the difference is asserted.
    const host = document.createElement("div");
    document.body.append(host);
    const view = render(<TerminalPane paneId={GONE} active={false} onFocus={() => {}} />, {
      container: host,
    });
    await waitFor(() => expect(useWorkspace.getState().panes[GONE]?.backendId).toBe(NEW_SESSION));

    // `removePane` deletes the record before React unmounts the component, which is the
    // second of the two signals the teardown reads.
    useWorkspace.setState({ panes: {} });
    view.unmount();

    await waitFor(() => expect(closed).toEqual([NEW_SESSION]));
  });

  it("closes_no_session_when_a_pane_is_only_moving_between_tabs", async () => {
    const host = document.createElement("div");
    document.body.append(host);
    const view = render(<TerminalPane paneId={GONE} active={false} onFocus={() => {}} />, {
      container: host,
    });
    await waitFor(() => expect(useWorkspace.getState().panes[GONE]?.backendId).toBe(NEW_SESSION));

    // A reshape unmounts the component and mounts another one elsewhere, with the pane's
    // record still in the workspace. Both signals are needed, and this is the one that
    // says the pane is not going away.
    beginPaneMove(GONE);
    view.unmount();

    expect(closed).toEqual([]);
  });
});
