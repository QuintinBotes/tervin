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
import { leaf, serialise, splitPane } from "../lib/panes";
import { buildSnapshot, SESSION_VERSION } from "../lib/session";
import { DEFAULT_APPEARANCE, useWorkspace, type Pane } from "../lib/store";
import { checkpointSerialiser, TerminalPane } from "./TerminalPane";
import { fromItsShell } from "../signedmarks.harness";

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
const REATTACHED = "A pane was reattached; its session is still running.";
const CAPTURE_RESUMES = "Blocks resume at its shell's next prompt";

/** Every session a pane asked a supervisor about, in order. */
let attaches: string[];
/** Every session a pane closed. */
let closed: string[];
/** The directory each spawn was asked for, which is how a spawn is attributed to a pane. */
let spawnedIn: Array<string | null>;
/** The output channel of each spawn, by the directory it was asked for: the new shell's voice. */
let shellOutput: Map<string, (bytes: Uint8Array) => void>;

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
  shellOutput = new Map();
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
  vi.spyOn(api, "ptySpawn").mockImplementation(async (config, onOutput) => {
    spawnedIn.push(config.cwd ?? null);
    shellOutput.set(config.cwd ?? "", fromItsShell(onOutput));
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
  vi.spyOn(api, "ptyAttach").mockImplementation(async (paneId, _cwd, size, onOutput, onReplayed) => {
    attaches.push(paneId);
    if (paneId !== LIVE_SESSION) return { pane_id: paneId, alive: false, secure_input: false };
    const replayed = `${DAEMON_REPLAY}\r\n`;
    onOutput(new TextEncoder().encode(replayed));
    onReplayed({
      kind: "replayed",
      pane_id: paneId,
      bytes: replayed.length,
      missing: null,
      alternate_screen: false,
      size: [size.cols, size.rows],
    });
    return { pane_id: paneId, alive: true, secure_input: false };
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

/** Everything the window has said about its panes rather than on one of them. */
function notices(): string {
  return useWorkspace.getState().notices.join("\n");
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

    await waitFor(() => expect(notices()).toContain(REATTACHED));
    await waitFor(() => expect(screenOf(gone)).toContain(REPLAYED));

    // Neither line may appear on the other pane. These are opposite claims about whether
    // a process is running, and a window that said either of them about both panes would
    // be wrong about one of them every time.
    expect(screenOf(live)).not.toContain(REPLAYED);
    // Said once, for the one pane it is true of, and on neither screen: the live one is its
    // program's, and the other is not reattached to anything.
    expect(notices().split(REATTACHED)).toHaveLength(2);
    expect(screenOf(live)).not.toContain("reattached");
    expect(screenOf(gone)).not.toContain("reattached");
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
    await waitFor(() => expect(notices().split(CAPTURE_RESUMES)).toHaveLength(2));
    expect(screenOf(live)).not.toContain(CAPTURE_RESUMES);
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

/**
 * Spec 055: what a pane that got a new shell says, and how its old output reads.
 *
 * The clock is not faked: a faked `Date` stops jsdom's animation frames, and a pane that
 * never lays itself out never starts. The time on the line is checked against the real clock
 * instead, as the minute the test began or the minute it was read in, written out with the
 * same 24-hour format History uses rather than imported from it. The sentences are written
 * out for the reason given at the top.
 */
describe("A pane restored with a new shell after a restart", () => {
  const SESSION = "0f3c9a2e-5b1d-4e7a-9c11-2b6f8d0e4a77";
  /**
   * Ids of this block's own. The last test above leaves `pane_gone` marked as moving, and a
   * moving pane keeps its terminal, so mounting that id again would reuse it and start nothing.
   */
  const FRESH = "pane_fresh";
  const HELD = "pane_held";
  let began: Date;

  const clock = (at: Date) =>
    at.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false });
  /** Either sentence a pane started in this test could truthfully carry. */
  const atEitherMinute = (sentence: (time: string) => string) =>
    [clock(began), clock(new Date())].map(sentence);
  const NEW_SHELL = (time: string) => `a new shell, started ${time} after Tervin restarted`;
  const NEW_PROCESS = (time: string) =>
    `started again at ${time} after Tervin restarted, as a new process`;
  /** Whether the screen carries one of the sentences. */
  const carries = (screen: string, sentence: (time: string) => string) =>
    atEitherMinute(sentence).some((line) => screen.includes(line));

  beforeEach(() => {
    began = new Date();
    vi.spyOn(api, "scrollbackLoad").mockImplementation(async (key) =>
      key === `old_${FRESH}` ? SAVED_GONE : null,
    );
    useWorkspace.setState({
      panes: {
        [FRESH]: restoredPane(FRESH, { attachId: GONE_SESSION }),
        [HELD]: restoredPane(HELD, { attachId: LIVE_SESSION }),
      },
    });
  });

  /** Mount one pane in its own element and hand back the element. */
  async function mount(id: string) {
    const host = document.createElement("div");
    document.body.append(host);
    render(<TerminalPane paneId={id} active={false} onFocus={() => {}} />, { container: host });
    await waitFor(() => expect(attaches.length + spawnedIn.length).toBeGreaterThan(0));
    return host;
  }

  /** Every drawn run of cells whose text contains `word`, with the classes xterm gave it. */
  function runsHolding(host: HTMLElement, word: string): HTMLElement[] {
    return [...host.querySelectorAll<HTMLElement>(".xterm-rows span")].filter((span) =>
      (span.textContent ?? "").includes(word),
    );
  }

  it("says_it_is_a_new_shell_with_the_time_it_started_under_the_unchanged_line", async () => {
    const gone = await mount(FRESH);
    await waitFor(() => expect(carries(screenOf(gone), NEW_SHELL)).toBe(true));
    // Below the old line, which is kept word for word.
    const at = Math.max(...atEitherMinute(NEW_SHELL).map((line) => screenOf(gone).indexOf(line)));
    expect(screenOf(gone).indexOf(REPLAYED)).toBeLessThan(at);
  });

  it("says_it_is_a_new_shell_even_when_nothing_was_saved_for_it", async () => {
    vi.spyOn(api, "scrollbackLoad").mockResolvedValue(null);
    const gone = await mount(FRESH);
    await waitFor(() => expect(carries(screenOf(gone), NEW_SHELL)).toBe(true));
    // Nothing is above it, so nothing above it is described.
    expect(screenOf(gone)).not.toContain(REPLAYED);
  });

  it("says_a_program_was_started_again_rather_than_calling_it_a_shell", async () => {
    useWorkspace.setState({
      panes: { [FRESH]: restoredPane(FRESH, { program: "ssh", args: ["build-box"] }) },
    });
    const gone = await mount(FRESH);
    await waitFor(() => expect(carries(screenOf(gone), NEW_PROCESS)).toBe(true));
    expect(screenOf(gone)).not.toContain("a new shell");
  });

  it.each([
    ["shell", undefined],
    ["program", "/opt/gone/tool"],
  ])("claims_no_start_for_a_%s_that_did_not_start", async (_what, program) => {
    vi.mocked(api.ptySpawn).mockRejectedValue(new Error("No such file or directory"));
    useWorkspace.setState({ panes: { [FRESH]: restoredPane(FRESH, { program }) } });
    const gone = document.createElement("div");
    document.body.append(gone);
    render(<TerminalPane paneId={FRESH} active={false} onFocus={() => {}} />, { container: gone });
    await waitFor(() => expect(screenOf(gone)).toContain("Could not start a shell"));
    expect(carries(screenOf(gone), NEW_SHELL) || carries(screenOf(gone), NEW_PROCESS)).toBe(false);
  });

  it("says_it_is_a_new_shell_above_output_that_beats_the_spawns_own_answer", async () => {
    vi.mocked(api.ptySpawn).mockImplementation(async (_config, onOutput) => {
      onOutput(new TextEncoder().encode("EARLYPROMPT $ "));
      return new Promise(() => {});
    });
    const gone = document.createElement("div");
    document.body.append(gone);
    render(<TerminalPane paneId={FRESH} active={false} onFocus={() => {}} />, { container: gone });
    await waitFor(() => expect(screenOf(gone)).toContain("EARLYPROMPT"));
    const at = Math.max(...atEitherMinute(NEW_SHELL).map((line) => screenOf(gone).indexOf(line)));
    expect(at).toBeGreaterThan(-1);
    expect(at).toBeLessThan(screenOf(gone).indexOf("EARLYPROMPT"));
  });

  it("draws_no_new_shell_line_on_a_pane_a_supervisor_handed_back", async () => {
    const held = await mount(HELD);
    const fresh = await mount(FRESH);
    await waitFor(() => expect(carries(screenOf(fresh), NEW_SHELL)).toBe(true));
    await waitFor(() => expect(notices()).toContain(REATTACHED));
    expect(screenOf(held)).not.toContain("a new shell");
  });

  it("draws_restored_output_faint_even_where_it_reset_its_own_colours", async () => {
    // Red, then a full reset, then bold and its own end: each would end a dim that was
    // only written once in front of the output.
    vi.spyOn(api, "scrollbackLoad").mockResolvedValue(
      "\x1b[31mREDWORD\x1b[0m PLAINWORD \x1b[1mBOLDWORD\x1b[22m AFTERWORD\r\n",
    );
    const gone = await mount(FRESH);
    await waitFor(() => expect(carries(screenOf(gone), NEW_SHELL)).toBe(true));
    for (const word of ["REDWORD", "PLAINWORD", "BOLDWORD", "AFTERWORD"]) {
      const runs = runsHolding(gone, word);
      expect(runs.length, word).toBeGreaterThan(0);
      for (const run of runs) expect(run.classList.contains("xterm-dim"), word).toBe(true);
    }
    // The colour is kept under the dim: the red word is still drawn in palette colour 1.
    expect(runsHolding(gone, "REDWORD").some((run) => run.classList.contains("xterm-fg-1"))).toBe(true);

    // And the new shell's own output is not faint.
    await waitFor(() => expect(shellOutput.has(`/fixture/${FRESH}`)).toBe(true));
    act(() => shellOutput.get(`/fixture/${FRESH}`)!(new TextEncoder().encode("FRESHPROMPT $ ")));
    await waitFor(() => expect(screenOf(gone)).toContain("FRESHPROMPT"));
    for (const run of runsHolding(gone, "FRESHPROMPT")) {
      expect(run.classList.contains("xterm-dim")).toBe(false);
    }
  });

  it("names_the_claude_code_session_seen_in_the_pane_and_the_command_that_continues_it", async () => {
    useWorkspace.setState({
      panes: {
        [FRESH]: restoredPane(FRESH, {
          restoredAgent: { runtimeId: "claude-code", sessionId: SESSION },
        }),
      },
    });
    const gone = await mount(FRESH);
    await waitFor(() => expect(carries(screenOf(gone), NEW_SHELL)).toBe(true));
    expect(screenOf(gone)).toContain(
      "a Claude Code session was seen in this pane before Tervin restarted; it was not continued",
    );
    expect(screenOf(gone)).toContain(`claude --resume ${SESSION} continues it`);
    // Named, never typed: nothing reaches the new shell's input.
    expect(api.ptyWrite).not.toHaveBeenCalled();
  });

  it("names_another_agents_session_without_a_command_nobody_has_observed", async () => {
    useWorkspace.setState({
      panes: {
        [FRESH]: restoredPane(FRESH, { restoredAgent: { runtimeId: "codex", sessionId: SESSION } }),
      },
    });
    const gone = await mount(FRESH);
    await waitFor(() => expect(carries(screenOf(gone), NEW_SHELL)).toBe(true));
    expect(screenOf(gone)).toContain(
      `a codex session (${SESSION}) was seen in this pane before Tervin restarted; it was not continued`,
    );
    expect(screenOf(gone)).not.toContain("--resume");
  });

  it("says_nothing_about_an_agent_in_a_pane_a_supervisor_handed_back", async () => {
    // The agent may still be running there, so "was not continued" would be invented.
    useWorkspace.setState({
      panes: {
        [HELD]: restoredPane(HELD, {
          attachId: LIVE_SESSION,
          restoredAgent: { runtimeId: "claude-code", sessionId: SESSION },
        }),
      },
    });
    const live = await mount(HELD);
    await waitFor(() => expect(notices()).toContain(REATTACHED));
    expect(screenOf(live)).not.toContain("was not continued");
  });

  it("does_not_run_again_the_program_a_pane_an_agent_was_seen_in_was_opened_with", async () => {
    // Spec 055, T040 (IPC review round 3, I9): a profile that runs `claude --resume <id>` with
    // a prompt, run again on a restore, starts a turn before anyone types. The snapshot goes
    // through `restoreSession` with the fields the window's pane factory copies, then the pane
    // mounts, asks the supervisor, is refused, and starts what it starts.
    const saved = JSON.stringify({
      version: SESSION_VERSION,
      savedAt: "2026-11-17T00:00:00.000Z",
      tabs: [{ title: "agent", tree: serialise(leaf("saved-agent")), activePaneId: "saved-agent" }],
      panes: [
        {
          id: "saved-agent",
          title: "claude",
          cwd: "/fixture/agent",
          program: "claude",
          args: ["--resume", SESSION, "carry on"],
          backendId: GONE_SESSION,
          agentSession: { runtimeId: "claude-code", sessionId: SESSION },
        },
      ],
      activeTabIndex: 0,
    });
    vi.spyOn(api, "workspaceLoad").mockResolvedValue(saved);
    useWorkspace.setState({ panes: {}, tabs: [], activeTabId: null, bootstrapped: false });
    const restored = await useWorkspace.getState().restoreSession((p) => ({
      ...restoredPane(`restored_${p.id}`, { cwd: p.cwd, title: p.title }),
      program: p.program,
      args: p.args,
    }));
    expect(restored).toBe(true);
    const id = Object.keys(useWorkspace.getState().panes)[0]!;

    const host = await mount(id);
    // Live handback is still asked for first.
    await waitFor(() => expect(attaches).toContain(GONE_SESSION));
    await waitFor(() => expect(api.ptySpawn).toHaveBeenCalled());
    const [config] = vi.mocked(api.ptySpawn).mock.calls[0]!;
    expect(config.program ?? null).toBeNull();
    expect(config.args ?? []).toEqual([]);
    // And it says what it is: a shell, not the program started again.
    await waitFor(() => expect(carries(screenOf(host), NEW_SHELL)).toBe(true));
    expect(screenOf(host)).toContain(`claude --resume ${SESSION} continues it`);
  });
});

/**
 * #334: a Claude Code session seen in a pane is offered back after a restart, never resumed
 * on its own. A resume starts a process and can spend tokens, so the offer types the CLI's
 * own resume command at the new shell's prompt only when pressed, with no Return.
 */
describe("A Claude Code session offered back after a restart", () => {
  const SESSION = "0f3c9a2e-5b1d-4e7a-9c11-2b6f8d0e4a77";
  const RESUME = `claude --resume ${SESSION}`;
  const OFFERED = "pane_offered";
  const KEPT = "pane_kept";
  const resumeOffer = () =>
    useWorkspace.getState().toasts.find((toast) => toast.text.includes(RESUME));
  const typed = () =>
    vi.mocked(api.ptyWrite).mock.calls.map(([, bytes]) => new TextDecoder().decode(bytes as Uint8Array));

  beforeEach(() => {
    vi.spyOn(api, "scrollbackLoad").mockResolvedValue(null);
    useWorkspace.setState({ toasts: [] });
  });

  async function mount(id: string) {
    const host = document.createElement("div");
    document.body.append(host);
    render(<TerminalPane paneId={id} active={false} onFocus={() => {}} />, { container: host });
    await waitFor(() => expect(attaches.length + spawnedIn.length).toBeGreaterThan(0));
    return host;
  }

  it("offers_the_resume_command_at_the_new_shells_prompt_and_types_it_only_when_pressed", async () => {
    useWorkspace.setState({
      panes: {
        [OFFERED]: restoredPane(OFFERED, {
          title: "api",
          attachId: GONE_SESSION,
          restoredAgent: { runtimeId: "claude-code", sessionId: SESSION },
        }),
      },
    });
    await mount(OFFERED);
    await waitFor(() => expect(shellOutput.has(`/fixture/${OFFERED}`)).toBe(true));
    act(() => shellOutput.get(`/fixture/${OFFERED}`)!(new TextEncoder().encode("$ \x1b]133;B\x07")));

    await waitFor(() => expect(resumeOffer()).toBeDefined());
    expect(resumeOffer()!.text).toContain("api");
    // Drawn as it will be typed, last in the sentence, as a stored command is (#416).
    expect(resumeOffer()!.parts).toContainEqual({ untrusted: RESUME, ltr: true });
    expect(resumeOffer()!.text).toMatch(new RegExp(`The command: ${RESUME}$`));
    // Offered, and nothing typed until the press.
    expect(typed()).toEqual([]);

    resumeOffer()!.action!.onSelect();
    expect(typed()).toEqual([RESUME]);

    // Spent with the offer, so a later stored command is not called a Claude Code session (#409).
    expect(useWorkspace.getState().panes[OFFERED]!.restoredAgent).toBeUndefined();
    act(() => useWorkspace.getState().setPendingCommand(OFFERED, "make serve"));
    act(() => shellOutput.get(`/fixture/${OFFERED}`)!(new TextEncoder().encode("$ \x1b]133;B\x07")));
    await waitFor(() =>
      expect(useWorkspace.getState().toasts.some((x) => x.text.includes("make serve"))).toBe(true),
    );
    const later = useWorkspace.getState().toasts.find((x) => x.text.includes("make serve"))!;
    expect(later.text).not.toContain("Claude Code");
  });

  it("offers_the_session_codex_had_open_in_its_own_words_and_types_it_only_when_pressed", async () => {
    const command = `codex resume ${SESSION}`;
    const offer = () => useWorkspace.getState().toasts.find((toast) => toast.text.includes(command));
    useWorkspace.setState({
      panes: {
        [OFFERED]: restoredPane(OFFERED, {
          title: "api",
          attachId: GONE_SESSION,
          restoredAgent: { runtimeId: "codex", sessionId: SESSION, open: true },
        }),
      },
    });
    const host = await mount(OFFERED);
    await waitFor(() => expect(screenOf(host)).toContain(`${command} continues it`));
    expect(screenOf(host)).toContain("a Codex session was seen in this pane before Tervin restarted");
    await waitFor(() => expect(shellOutput.has(`/fixture/${OFFERED}`)).toBe(true));
    act(() => shellOutput.get(`/fixture/${OFFERED}`)!(new TextEncoder().encode("$ \x1b]133;B\x07")));

    await waitFor(() => expect(offer()).toBeDefined());
    expect(offer()!.text).toContain("Codex had a session open in “api”");
    expect(offer()!.text).not.toContain("Claude");
    expect(offer()!.parts).toContainEqual({ untrusted: command, ltr: true });
    expect(typed()).toEqual([]);

    offer()!.action!.onSelect();
    expect(typed()).toEqual([command]);
  });

  it("offers_nothing_for_a_pane_a_supervisor_handed_back", async () => {
    // The agent may still be running there; typing its resume into it would be input to it.
    useWorkspace.setState({
      panes: {
        [KEPT]: restoredPane(KEPT, {
          attachId: LIVE_SESSION,
          restoredAgent: { runtimeId: "claude-code", sessionId: SESSION },
        }),
      },
    });
    await mount(KEPT);
    await waitFor(() => expect(notices()).toContain(REATTACHED));
    await new Promise((r) => setTimeout(r, 30));
    expect(useWorkspace.getState().panes[KEPT]?.pendingCommand).toBeUndefined();
    expect(resumeOffer()).toBeUndefined();
  });

  it("offers_no_command_for_an_agent_whose_resume_nobody_has_observed", async () => {
    useWorkspace.setState({
      panes: {
        [OFFERED]: restoredPane(OFFERED, {
          attachId: GONE_SESSION,
          restoredAgent: { runtimeId: "codex", sessionId: SESSION },
        }),
      },
    });
    await mount(OFFERED);
    await waitFor(() => expect(shellOutput.has(`/fixture/${OFFERED}`)).toBe(true));
    expect(useWorkspace.getState().panes[OFFERED]?.pendingCommand).toBeUndefined();
  });
});

/**
 * #409: an ssh pane an agent was seen in comes back as a shell on this machine (T040), so it
 * stops saying it is remote once that shell has started, and not before.
 */
describe("A remote pane that came back as a local shell", () => {
  const SESSION = "0f3c9a2e-5b1d-4e7a-9c11-2b6f8d0e4a77";
  const REMOTE = "pane_remote";
  const pane = () => useWorkspace.getState().panes[REMOTE]!;

  async function restoreRemote(over: Partial<Pane>) {
    useWorkspace.setState({
      toasts: [],
      panes: { [REMOTE]: restoredPane(REMOTE, { remote: true, ...over }) },
    });
    const host = document.createElement("div");
    document.body.append(host);
    render(<TerminalPane paneId={REMOTE} active={false} onFocus={() => {}} />, { container: host });
    await waitFor(() => expect(pane().backendId).toBeDefined());
    return host;
  }

  it("is_not_remote_once_the_local_shell_started", async () => {
    await restoreRemote({ restoredAgent: { runtimeId: "codex", sessionId: SESSION } });
    expect(pane().remote).toBeUndefined();
  });

  it("is_not_remote_once_a_program_on_this_machine_started", async () => {
    await restoreRemote({ program: "/bin/zsh", args: ["-l"] });
    expect(pane().remote).toBeUndefined();
  });

  it("is_still_remote_when_its_ssh_command_was_started_again", async () => {
    await restoreRemote({ program: "ssh", args: ["build-box"] });
    expect(pane().remote).toBe(true);
  });

  it("is_still_remote_when_a_supervisor_handed_the_session_back", async () => {
    await restoreRemote({
      attachId: LIVE_SESSION,
      restoredAgent: { runtimeId: "claude-code", sessionId: SESSION },
    });
    expect(pane().remote).toBe(true);
    // Spent either way: nothing later in this pane is about that session.
    await waitFor(() => expect(pane().restoredAgent).toBeUndefined());
  });

  it("names_the_session_and_offers_no_command_because_the_session_is_on_the_other_machine", async () => {
    const host = await restoreRemote({
      restoredAgent: { runtimeId: "claude-code", sessionId: SESSION },
    });
    await waitFor(() => expect(screenOf(host)).toContain(SESSION));
    expect(screenOf(host)).not.toContain("--resume");
    expect(pane().pendingCommand).toBeUndefined();
  });
});

/**
 * #434: a saved program that can start an agent is not run again by a restore. The snapshot goes
 * through the real `restoreSession`, with the fields the window's pane factory copies, and the
 * panes it makes are mounted.
 */
describe("A saved program that can start an agent", () => {
  const typed = () =>
    vi.mocked(api.ptyWrite).mock.calls.map(([, bytes]) => new TextDecoder().decode(bytes as Uint8Array));
  const offers = () => useWorkspace.getState().toasts.filter((toast) => !toast.leaving);

  beforeEach(() => {
    vi.spyOn(api, "scrollbackLoad").mockResolvedValue(null);
    vi.spyOn(api, "agentsOverview").mockResolvedValue({
      profiles: [],
      agent_programs: ["claude", "codex"],
    } as unknown as api.AgentsOverview);
    useWorkspace.setState({ toasts: [] });
  });

  /** Restore one pane saved as `saved`, mount it, and wait for what it starts. */
  async function restoreOne(saved: Record<string, unknown>) {
    const id = "saved-one";
    vi.spyOn(api, "workspaceLoad").mockResolvedValue(
      JSON.stringify({
        version: SESSION_VERSION,
        savedAt: "2026-12-10T00:00:00.000Z",
        tabs: [{ title: "one", tree: serialise(leaf(id)), activePaneId: id }],
        panes: [{ id, title: "one", cwd: "/fixture/one", ...saved }],
        activeTabIndex: 0,
      }),
    );
    useWorkspace.setState({ panes: {}, tabs: [], activeTabId: null, bootstrapped: false });
    await useWorkspace.getState().restoreSession((p) => ({
      ...restoredPane(`restored_${p.id}_${Math.random()}`, { cwd: p.cwd, title: p.title }),
      program: p.program,
      args: p.args,
      remote: p.remote,
    }));
    const pane = Object.values(useWorkspace.getState().panes)[0]!;
    const host = document.createElement("div");
    document.body.append(host);
    render(<TerminalPane paneId={pane.id} active={false} onFocus={() => {}} />, { container: host });
    await waitFor(() => expect(api.ptySpawn).toHaveBeenCalled());
    const [config] = vi.mocked(api.ptySpawn).mock.calls[0]!;
    return { id: pane.id, host, config };
  }

  const prompt = () =>
    act(() => shellOutput.get("/fixture/one")!(new TextEncoder().encode("$ \x1b]133;B\x07")));

  it("is_offered_at_a_new_shells_prompt_instead_of_run", async () => {
    const { config, host, id } = await restoreOne({ program: "claude", args: ["--resume", "s1", "carry on"] });
    expect(config.program ?? null).toBeNull();
    expect(config.args ?? []).toEqual([]);
    await waitFor(() => expect(screenOf(host)).toContain("so Tervin did not start it"));
    // Its own saved output still comes back: the row is under the program that wrote it.
    expect(api.scrollbackLoad).toHaveBeenCalledWith("saved-one", "claude");

    prompt();
    await waitFor(() => expect(offers()).toHaveLength(1));
    // Quoted as the argument it was: "carry on" is one word to the CLI.
    expect(offers()[0]!.parts).toContainEqual({ untrusted: "claude --resume s1 'carry on'", ltr: true });
    expect(offers()[0]!.stays).toBe(true);
    expect(typed()).toEqual([]);

    offers()[0]!.action!.onSelect();
    expect(typed()).toEqual(["claude --resume s1 'carry on'"]);
    // Kept for the next restart, as a program that is run again is.
    expect(useWorkspace.getState().panes[id]!.heldCommand).toEqual({
      program: "claude",
      args: ["--resume", "s1", "carry on"],
    });
  });

  it("is_not_offered_where_no_one_line_is_the_same_words_in_every_shell", async () => {
    const { config, host } = await restoreOne({ program: "claude", args: ["-p", "don't deploy"] });
    expect(config.program ?? null).toBeNull();
    await waitFor(() => expect(screenOf(host)).toContain("so Tervin did not start it"));
    prompt();
    await new Promise((r) => setTimeout(r, 20));
    expect(offers()).toEqual([]);
  });

  it("is_held_again_at_the_next_restart", async () => {
    const { config } = await restoreOne({ heldCommand: { program: "claude", args: ["go"] } });
    expect(config.program ?? null).toBeNull();
    prompt();
    await waitFor(() => expect(offers()).toHaveLength(1));
  });

  it("does_not_hold_back_ssh_or_an_ordinary_profile", async () => {
    const { config } = await restoreOne({ program: "ssh", args: ["-t", "build-box"], remote: true });
    expect(config).toMatchObject({ program: "ssh", args: ["-t", "build-box"] });
    prompt();
    await new Promise((r) => setTimeout(r, 20));
    expect(offers()).toEqual([]);
  });

  it.each([
    ["could not answer", () => vi.mocked(api.agentsOverview).mockRejectedValue(new Error("gone"))],
    ...[null, [], [null], [""]].map((agent_programs): [string, () => unknown] => [
      `answers_${JSON.stringify(agent_programs)}`,
      () => vi.mocked(api.agentsOverview).mockResolvedValue({ profiles: [], agent_programs } as unknown as api.AgentsOverview),
    ]),
  ])("is_anything_while_the_host_%s", async (_what, arrange) => {
    arrange();
    const { config } = await restoreOne({ program: "/opt/bin/mystery", args: ["x"] });
    expect(config.program ?? null).toBeNull();
    prompt();
    await waitFor(() => expect(offers()).toHaveLength(1));
  });

  it("runs_again_at_a_launch_where_the_host_answers_after_one_where_it_could_not", async () => {
    vi.mocked(api.agentsOverview).mockRejectedValueOnce(new Error("gone"));
    const first = await restoreOne({ program: "ssh", args: ["-t", "build-box"], remote: true });
    expect(first.config.program ?? null).toBeNull();
    // The shell it holds in goes elsewhere; the program is saved where it was to start (#489).
    useWorkspace.setState((s) => ({
      panes: { ...s.panes, [first.id]: { ...s.panes[first.id]!, cwd: "/elsewhere" } },
    }));
    const [saved] = buildSnapshot(useWorkspace.getState(), "2026-12-16T00:00:00.000Z").panes;
    expect(saved!.cwd).toBe("/fixture/one");

    // Its shell's output is not the connection's, so it is not filed as what ssh wrote.
    vi.spyOn(api, "workspaceSave").mockResolvedValue(undefined);
    vi.spyOn(api, "scrollbackRetain").mockResolvedValue(0);
    const filed = vi.spyOn(api, "scrollbackSave").mockResolvedValue(undefined);
    useWorkspace.setState({ bootstrapped: true });
    await useWorkspace.getState().saveSession(() => "$ ls\r\n");
    expect(filed.mock.calls.map((call) => call[2])).toEqual([null]);
    cleanup();
    vi.mocked(api.ptySpawn).mockClear();

    const { id: _id, title: _title, ...asSaved } = saved!;
    const { config, id } = await restoreOne(asSaved);
    expect(config).toMatchObject({ program: "ssh", args: ["-t", "build-box"] });
    expect(useWorkspace.getState().panes[id]!.remote).toBe(true);
  });

  it("is_held_again_where_the_shell_it_was_held_in_is_handed_back", async () => {
    const id = "saved-one";
    vi.spyOn(api, "workspaceLoad").mockResolvedValue(
      JSON.stringify({
        version: SESSION_VERSION,
        savedAt: "2026-12-16T00:00:00.000Z",
        tabs: [{ title: "one", tree: serialise(leaf(id)), activePaneId: id }],
        panes: [
          {
            id,
            title: "one",
            cwd: "/fixture/one",
            heldCommand: { program: "ssh", args: ["-t", "build-box"], unasked: true },
            backendId: LIVE_SESSION,
          },
        ],
        activeTabIndex: 0,
      }),
    );
    useWorkspace.setState({ panes: {}, tabs: [], activeTabId: null, bootstrapped: false });
    await useWorkspace.getState().restoreSession((p) => ({
      ...restoredPane(`restored_${p.id}`, { cwd: p.cwd, title: p.title }),
      program: p.program,
      args: p.args,
      remote: p.remote,
    }));
    const paneId = Object.keys(useWorkspace.getState().panes)[0]!;
    render(<TerminalPane paneId={paneId} active={false} onFocus={() => {}} />);
    await waitFor(() => expect(useWorkspace.getState().panes[paneId]!.backendId).toBe(LIVE_SESSION));
    // That shell is the pane's, not the command's, so the command is still to be asked about.
    const pane = useWorkspace.getState().panes[paneId]!;
    expect(api.ptySpawn).not.toHaveBeenCalled();
    expect(pane.program).toBeUndefined();
    expect(pane.remote).toBeUndefined();
    expect(pane.heldCommand).toEqual({ program: "ssh", args: ["-t", "build-box"], unasked: true });
    expect(buildSnapshot(useWorkspace.getState(), "t").panes[0]!.cwd).toBe("/fixture/one");
  });

  it("is_held_for_good_once_an_agent_is_seen_in_a_pane_held_because_the_host_could_not_say", async () => {
    vi.mocked(api.agentsOverview).mockRejectedValueOnce(new Error("gone"));
    const first = await restoreOne({ program: "/opt/bin/mystery", args: ["x"] });
    cleanup();
    useWorkspace.setState((s) => ({
      threads: { ...s.threads, th1: { runtimeId: "claude-code" } as never },
      panes: { ...s.panes, [first.id]: { ...s.panes[first.id]!, threadId: "th1" } },
    }));
    const [saved] = buildSnapshot(useWorkspace.getState(), "2026-12-16T00:00:00.000Z").panes;
    expect(saved!.heldCommand).toEqual({ program: "/opt/bin/mystery", args: ["x"] });
  });

  it("is_named_by_the_resume_and_not_twice_where_the_session_was_seen", async () => {
    await restoreOne({
      heldCommand: { program: "claude", args: ["an old prompt"] },
      agentSession: { runtimeId: "claude-code", sessionId: "s9" },
    });
    prompt();
    await waitFor(() => expect(offers()).toHaveLength(1));
    expect(offers()[0]!.text).toContain("claude --resume s9");
    expect(offers()[0]!.text).not.toContain("an old prompt");
  });

  it("is_not_offered_for_a_pane_an_agent_was_only_typed_into", async () => {
    // T040 strips this pane's program too, which is its shell and starts no agent.
    await restoreOne({
      heldCommand: { program: "/bin/zsh", args: [] },
      agentSession: { runtimeId: "codex", sessionId: "s9" },
    });
    prompt();
    await new Promise((r) => setTimeout(r, 20));
    expect(offers()).toEqual([]);
  });
});

/**
 * Spec 055, US2: output is saved while it flows, not only when the layout changes.
 *
 * The real pane and the real store's `saveSession`; `scrollback_save` is the boundary.
 * What is not held here is the timer in `App.tsx` that calls this every 30 seconds.
 */
describe("The checkpoint", () => {
  /** Ids of this block's own, for the reason the block above gives. */
  const QUIET = "pane_quiet";
  const BUSY = "pane_busy";
  let saved: Array<{ key: string; body: string }>;

  beforeEach(() => {
    saved = [];
    vi.spyOn(api, "scrollbackLoad").mockResolvedValue(null);
    vi.spyOn(api, "workspaceSave").mockResolvedValue(undefined);
    vi.spyOn(api, "scrollbackRetain").mockResolvedValue(0);
    vi.spyOn(api, "scrollbackSave").mockImplementation(async (key, _pane, _program, _cwd, body) => {
      saved.push({ key, body });
    });
    useWorkspace.setState({
      bootstrapped: true,
      tabs: [
        {
          id: "t1",
          title: "work",
          titlePinned: false,
          root: splitPane(leaf(QUIET), QUIET, "row", BUSY),
          activePaneId: BUSY,
          zoomedPaneId: null,
        },
      ],
      activeTabId: "t1",
      panes: { [QUIET]: restoredPane(QUIET), [BUSY]: restoredPane(BUSY) },
    });
    // Whatever an earlier test left marked is not this test's output.
    settle();
  });

  /** As a checkpoint whose every save worked leaves the marks. */
  function settle() {
    const checkpoint = checkpointSerialiser();
    for (const id of [QUIET, BUSY]) checkpoint?.saved(id);
  }

  /** One checkpoint, as the timer in `App.tsx` runs it. */
  async function checkpoint() {
    const due = checkpointSerialiser();
    if (due) await useWorkspace.getState().saveSession(due.serialise, due.saved);
  }

  async function twoShells() {
    const a = document.createElement("div");
    const b = document.createElement("div");
    document.body.append(a, b);
    render(<TerminalPane paneId={QUIET} active={false} onFocus={() => {}} />, { container: a });
    render(<TerminalPane paneId={BUSY} active={false} onFocus={() => {}} />, { container: b });
    await waitFor(() => expect(shellOutput.size).toBe(2));
    settle();
    return { gone: b };
  }

  it("saves_output_written_since_the_last_checkpoint_without_a_layout_change", async () => {
    const { gone } = await twoShells();
    act(() => shellOutput.get(`/fixture/${BUSY}`)!(new TextEncoder().encode("BUILD STEP 41\r\n")));
    await waitFor(() => expect(screenOf(gone)).toContain("BUILD STEP 41"));

    expect(checkpointSerialiser()).not.toBeNull();
    await checkpoint();

    expect(saved.map((row) => row.key)).toEqual([BUSY]);
    expect(saved[0]!.body).toContain("BUILD STEP 41");
  });

  it("does_not_rewrite_a_pane_that_wrote_nothing_since_the_last_checkpoint", async () => {
    const { gone } = await twoShells();
    act(() => shellOutput.get(`/fixture/${BUSY}`)!(new TextEncoder().encode("once\r\n")));
    await waitFor(() => expect(screenOf(gone)).toContain("once"));
    await checkpoint();
    saved = [];

    // Nothing printed since: there is nothing to save, and no call that would save it.
    expect(checkpointSerialiser()).toBeNull();
  });

  it("saves_nothing_for_a_pane_at_a_password_prompt", async () => {
    const { gone } = await twoShells();
    useWorkspace.setState((s) => ({ panes: { ...s.panes, [BUSY]: { ...s.panes[BUSY]!, secureInput: true } } }));
    act(() => shellOutput.get(`/fixture/${BUSY}`)!(new TextEncoder().encode("Password: \r\n")));
    await waitFor(() => expect(screenOf(gone)).toContain("Password:"));

    await checkpoint();
    expect(saved).toEqual([]);
  });

  it("tries_a_pane_again_at_the_next_checkpoint_when_its_save_failed", async () => {
    // #436: the pane goes idle after the failure, so nothing but the mark can ask again.
    const { gone } = await twoShells();
    act(() => shellOutput.get(`/fixture/${BUSY}`)!(new TextEncoder().encode("BUILD STEP 41\r\n")));
    await waitFor(() => expect(screenOf(gone)).toContain("BUILD STEP 41"));

    vi.mocked(api.scrollbackSave).mockRejectedValueOnce(new Error("the disk is full"));
    await checkpoint();
    expect(saved).toEqual([]);
    // Nor when it was the layout's save that failed, before the pane's was tried.
    vi.mocked(api.workspaceSave).mockRejectedValueOnce(new Error("the disk is full"));
    await checkpoint();
    expect(saved).toEqual([]);

    await checkpoint();
    expect(saved.map((row) => row.key)).toEqual([BUSY]);
    expect(checkpointSerialiser()).toBeNull();
  });

  it("saves_at_the_next_checkpoint_what_was_written_while_this_one_was_saving", async () => {
    const { gone } = await twoShells();
    const says = async (text: string) => {
      act(() => shellOutput.get(`/fixture/${BUSY}`)!(new TextEncoder().encode(`${text}\r\n`)));
      await waitFor(() => expect(screenOf(gone)).toContain(text));
    };
    await says("BUILD STEP 41");
    vi.mocked(api.scrollbackSave).mockImplementationOnce(async (key, _pane, _program, _cwd, body) => {
      saved.push({ key, body });
      await says("BUILD STEP 42");
    });
    await checkpoint();
    expect(saved[0]!.body).not.toContain("BUILD STEP 42");

    await checkpoint();
    expect(saved).toHaveLength(2);
    expect(saved[1]!.body).toContain("BUILD STEP 42");
  });

  it("asks_for_nothing_on_behalf_of_a_pane_that_was_closed_before_its_output_was_saved", async () => {
    const { gone } = await twoShells();
    act(() => shellOutput.get(`/fixture/${BUSY}`)!(new TextEncoder().encode("last words\r\n")));
    await waitFor(() => expect(screenOf(gone)).toContain("last words"));
    cleanup();
    expect(checkpointSerialiser()).toBeNull();
  });
});
