/**
 * @vitest-environment jsdom
 *
 * What a pane says when this window stops being able to reach the process holding it.
 *
 * `docs/v1/specs/09-daemon.md` 09.6 names this as its own failure mode and states the
 * bar: *"the pane says the connection dropped; it does not silently show stale output. A
 * frozen pane that looks live is the exact failure the session-restore banner exists to
 * prevent."* The trap is that Tervin already has a vocabulary for a pane that stopped —
 * `pane://exited`, `markPaneExited`, the Disconnected strip — and every word of it is
 * about a *process finishing*. Nothing finished here. The connection went, and whatever
 * was running may still be running somewhere this window cannot see.
 *
 * So the claims below are as much about what the pane does not say as about what it
 * does. It drives the real component with a real xterm `Terminal`, delivers the real
 * event payload the host emits, and reads both the screen and the store. Only the Tauri
 * boundary is stubbed.
 *
 * What it deliberately does not claim: that a killed supervisor produces this event.
 * That is a property of the client's reader thread and the app's watcher, and it is
 * asserted where it can be — in `crates/tervin-app/tests/daemon_failure_modes.rs`,
 * against a real daemon process that really is killed.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type Pane } from "../lib/store";
import { SettingsSurface } from "../surfaces/settings/SettingsSurface";
import { serialisePane, TerminalPane, writeToPane } from "./TerminalPane";

const PANE = "pane_local";
/** The id the supervisor knows the session by, as `pty_spawn` answered with it. */
const BACKEND = "backend_1";

/** What the supervisor said about its own connection ending. */
const REASON = "the daemon closed the connection";

/** Output replayed by a supervisor that still had the session, on a second attach. */
const REPLAYED_BY_DAEMON = "line-from-the-daemon";

/** The socket the daemon in this fixture answered on. */
const SOCKET = "/var/folders/x9/tervin-3f2a/daemon.sock";

/** Every event handler the pane subscribed, by event name. */
let listeners: Map<string, (payload: unknown) => void>;
/**
 * What `Terminals::status` would answer if it were asked right now.
 *
 * Mutated by `theSupervisorGoes` below, because that is what the real one does: the
 * field is read off the connection on every call rather than remembered, so a window
 * that has lost the daemon reports it from the next `environment()` onwards whether or
 * not anyone re-asked. Standing in for the Tauri boundary and nothing else — that Rust
 * reports it is asserted against a daemon process that really is killed, in
 * `crates/tervin-app/tests/daemon_failure_modes.rs`.
 */
let supervisor: api.SupervisorStatus;
/** How many times the window has re-read the environment. */
let environmentReads: number;
/** Every write the pane tried to send to a session. */
let writes: Array<{ paneId: string; text: string }>;
/** Every attach the pane asked for, in order. */
let attaches: string[];
/** What a stubbed `pty_attach` does when the pane asks for its session back. */
let onAttach: () => { alive: boolean } | never;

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

function livePane(over: Partial<Pane> = {}): Pane {
  return {
    id: PANE,
    title: "Shell",
    cwd: "/fixture",
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
    ...over,
  };
}

/** The environment as `commands::environment` reports it, over the supervisor above. */
function environment(): api.ShellEnvironment {
  return {
    shell: "/bin/zsh",
    integration: [],
    aliases: {
      aliases: {},
      functions: [],
      global_aliases: {},
      shell: "/bin/zsh",
      notes: [],
      enumerated: true,
    },
    project_root: "/fixture",
    project_key: "/fixture",
    home: "/Users/dev",
    notices: [],
    completion: null,
    supervisor: { ...supervisor },
    version: "0.1.0",
  };
}

beforeEach(() => {
  listeners = new Map();
  writes = [];
  attaches = [];
  onAttach = () => ({ alive: true });
  environmentReads = 0;
  supervisor = { kind: "daemon", socket: SOCKET, reason: null, lost: null };
  // jsdom has no GPU and no 2D canvas; pinning the renderer keeps this about what the
  // pane wrote rather than about which addon threw first.
  window.localStorage.setItem("tervin.renderer.force", "dom");

  vi.spyOn(api, "ptyWrite").mockImplementation(async (paneId, data) => {
    writes.push({ paneId, text: new TextDecoder().decode(data) });
  });
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "scrollbackLoad").mockResolvedValue(null);
  vi.spyOn(api, "environment").mockImplementation(async () => {
    environmentReads += 1;
    return environment();
  });
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    listeners.set(event, handler as (payload: unknown) => void);
    return Promise.resolve(() => {});
  });
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: BACKEND,
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  } as Awaited<ReturnType<typeof api.ptySpawn>>);
  vi.spyOn(api, "ptyAttach").mockImplementation(async (paneId, _cwd, size, onOutput, onReplayed) => {
    attaches.push(paneId);
    const answer = onAttach();
    // `Terminals::attach` reconnects before it asks, so a supervisor that answered is
    // one this window can reach again — which is what stops the row saying otherwise.
    supervisor = { ...supervisor, lost: null };
    if (answer.alive) {
      // Drawn from the top left, as the daemon's rebuilt screen is.
      const replayed = `\x1b[H${REPLAYED_BY_DAEMON}\r\n`;
      onOutput(new TextEncoder().encode(replayed));
      onReplayed({
        kind: "replayed",
        pane_id: paneId,
        bytes: replayed.length,
        missing: null,
        alternate_screen: false,
        size: [size.cols, size.rows],
      });
    }
    return { pane_id: paneId, alive: answer.alive, secure_input: false };
  });

  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    panes: { [PANE]: livePane() },
    notices: [],
    dismissedNotices: [],
    // The snapshot the bootstrap read took, which is what every surface outside the
    // panes draws the supervisor from. A daemon that answered, and no loss yet.
    environment: environment(),
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

/** A pane with a session in it, ready for something to go wrong. */
async function aRunningPane() {
  render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  await waitFor(() => expect(useWorkspace.getState().panes[PANE]?.backendId).toBe(BACKEND));
  await waitFor(() => expect(listeners.has("pane://supervisor-lost")).toBe(true));
}

/** Deliver the event the host emits for every pane a lost connection was carrying. */
async function theSupervisorGoes(reason = REASON) {
  const handler = listeners.get("pane://supervisor-lost");
  if (!handler) throw new Error("the pane never subscribed to pane://supervisor-lost");
  // The backend's own answer changes first and on its own — the event is how the window
  // finds out, not how the fact is made.
  supervisor = { ...supervisor, lost: reason };
  handler({ pane_id: BACKEND, reason } satisfies api.SupervisorLost);
  await waitFor(() =>
    expect(useWorkspace.getState().panes[PANE]?.supervisorLost).toBe(reason),
  );
  // And on the screen, which is a frame behind the store: xterm renders what it was
  // written on its own schedule, and every assertion below reads the rendered rows.
  await waitFor(() =>
    expect(document.body.textContent).toContain("the connection to this pane's supervisor ended"),
  );
}

describe("A pane whose supervisor went away", () => {
  it("says_the_connection_ended_and_never_that_the_process_exited", async () => {
    await aRunningPane();
    await theSupervisorGoes();

    const screen = document.body.textContent ?? "";
    expect(screen).toContain("the connection to this pane's supervisor ended");
    expect(screen).toContain(REASON);
    expect(screen).toContain("nothing above is updating");
    // The sentence the exit path writes, and the one that would be a lie here: nothing
    // watched this session end, and someone reading it over a live build would start the
    // command a second time beside the one still going.
    expect(screen).not.toContain("process exited");
  });

  it("is_not_recorded_as_exited_in_the_store", async () => {
    await aRunningPane();
    await theSupervisorGoes();

    const pane = useWorkspace.getState().panes[PANE];
    // The state everything else reads. `exited` drives the Disconnected strip, the
    // broadcast count and the tab's own account of the pane, and setting it here would
    // put a claim nobody observed into all three at once.
    expect(pane?.exited).toBe(false);
    expect(pane?.exitCode).toBeNull();
    expect(pane?.supervisorLost).toBe(REASON);
    // And the supervisor's id survives, because it is the only name the session has and
    // the offer below is made with it.
    expect(pane?.backendId).toBe(BACKEND);
  });

  it("withdraws_the_percentage_the_program_stated_before_the_connection_went", async () => {
    await aRunningPane();
    // The program's own OSC 9;4, delivered the way the host delivers it rather than
    // written into the store: a percentage on a tab is the one part of this failure the
    // user reads at a glance, and it is drawn from the pane record this event fills.
    const progress = listeners.get("pane://progress");
    if (!progress) throw new Error("the pane never subscribed to pane://progress");
    progress({
      paneId: BACKEND,
      progress: { state: "percent", percent: 42 },
    } satisfies api.PaneProgressEvent);
    await waitFor(() => expect(useWorkspace.getState().panes[PANE]?.progress).toBeDefined());

    await theSupervisorGoes();

    // Gone, and it has to go here because nothing later can take it back: the st=0 the
    // program would send lands in the outage, and the replay a reattach delivers is
    // deliberately not scanned for progress. Left standing, a tab reading "42%" sits
    // beside a pane reading "nothing above is updating" — a status about a process this
    // window stopped seeing, which is the one claim this path may not make.
    expect(useWorkspace.getState().panes[PANE]?.progress).toBeUndefined();
    expect(document.body.textContent).toContain("nothing above is updating");
  });

  it("stops_sending_what_is_typed_into_it_down_a_connection_that_has_ended", async () => {
    await aRunningPane();
    writeToPane(PANE, "before");
    expect(writes.map((write) => write.text)).toEqual(["before"]);

    await theSupervisorGoes();
    writeToPane(PANE, "after");

    // Not delivered, and not silently queued either: there is nothing at the other end
    // of this id to receive it, and a pane that accepted keystrokes for a shell it
    // cannot reach is a pane that looks live.
    expect(writes.map((write) => write.text)).toEqual(["before"]);
  });

  it("offers_to_look_for_the_session_rather_than_to_run_the_command_again", async () => {
    await aRunningPane();
    await theSupervisorGoes();

    const strip = document.querySelector('[data-testid="supervisor-lost"]');
    expect(strip).not.toBeNull();
    const copy = strip?.textContent ?? "";
    expect(copy).toContain("Supervisor unreachable");
    expect(copy).toContain("nothing is reported as exited");
    // Two actions, in this order. Asking a supervisor whether it still has the session
    // is a question with a factual answer; starting a second shell is not a recovery and
    // the copy has to keep anyone from reading it as one.
    const buttons = Array.from(strip?.querySelectorAll("button") ?? []).map(
      (button) => button.textContent,
    );
    expect(buttons).toEqual(["Reattach", "New session"]);
    expect(copy).toContain("leaving whatever was running where it is");
  });

  it("says_a_fresh_shell_resumes_nothing_without_claiming_the_old_one_ended", async () => {
    await aRunningPane();
    await theSupervisorGoes();

    // The second action, and the wording that is easy to get wrong by reusing the
    // reconnect path's. That path says "the one above has ended", which is true of a
    // shell Tervin watched exit and is an invented observation here — and it is written
    // into the terminal, where it outlives every strip and banner around it.
    fireEvent.click(document.querySelectorAll('[data-testid="supervisor-lost"] button')[1]!);

    await waitFor(() => expect(document.body.textContent).toContain("starting a new session"));
    const screen = document.body.textContent ?? "";
    expect(screen).toContain("may still be running where this window cannot see it");
    expect(screen).not.toContain("the one above has ended");
  });

  // Nothing listening is the common way to lose a daemon, and the row the refusal is written on
  // is under the strip.
  it("says_on_the_strip_why_a_new_session_could_not_start", async () => {
    await aRunningPane();
    await theSupervisorGoes();
    vi.mocked(api.ptySpawn).mockRejectedValue({ code: "daemon", message: "no daemon is listening" });
    fireEvent.click(document.querySelectorAll('[data-testid="supervisor-lost"] button')[1]!);
    await waitFor(() =>
      expect(document.querySelector('[data-testid="supervisor-lost"]')?.textContent).toContain(
        "no daemon is listening.",
      ),
    );
  });

  it("raises_one_notice_for_the_window_that_says_what_was_not_concluded", async () => {
    await aRunningPane();
    await theSupervisorGoes();

    // One about the supervisor, however many panes it was holding: the reason is the
    // connection's rather than any pane's, and `pushNotice` drops a duplicate. (The rail
    // also carries the renderer notice this suite's forced DOM renderer raises, which is
    // why the count is taken over the matching notices rather than over all of them.)
    const notices = useWorkspace
      .getState()
      .notices.filter((notice) => notice.includes("pane supervisor"));
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain(`${REASON}. Each pane`);
    expect(notices[0]).toContain("nothing was observed exiting");
  });

  it("stops_the_settings_row_claiming_a_connection_the_panes_have_said_is_gone", async () => {
    // The delivery half of the supervisor row, which is the half a test that writes
    // `lost` into the store cannot make: the field is read live in Rust, but the UI holds
    // a snapshot of it that used to be re-taken only when a project was opened or a shell
    // integration installed. Neither happens when a daemon stops, so Settings went on
    // drawing a green dot and a bare socket beside panes saying the connection had ended.
    render(
      <>
        <TerminalPane paneId={PANE} active onFocus={() => {}} />
        <SettingsSurface />
      </>,
    );
    await waitFor(() => expect(useWorkspace.getState().panes[PANE]?.backendId).toBe(BACKEND));
    await waitFor(() => expect(listeners.has("pane://supervisor-lost")).toBe(true));
    // Two presses: Shell integration is filed under Appearance since the settings rail
    // became five pages.
    fireEvent.click(document.querySelector('[data-testid="settings-nav-shell"]')!);

    const row = () => document.querySelector('[data-testid="pane-supervisor"]');
    await waitFor(() => expect(row()).not.toBeNull());
    // Green and a bare socket, which is the true reading while the daemon is there. The
    // dot is the settings `Mark` since spec 048's phase 7: a glyph in the success ink
    // whose accessible name is the sentence, so it is found by the sentence.
    const held = () => row()?.querySelector('[role="img"][aria-label="a daemon holds these panes"]');
    expect(held()).not.toBeNull();
    expect(held()?.getAttribute("class")).toContain("text-success");
    expect(row()?.textContent).not.toContain("unreachable");

    await theSupervisorGoes();

    // Settings is open the whole time and nothing else is touched: the daemon going is
    // the only input, and the row has to correct itself from that alone.
    await waitFor(() => expect(row()?.textContent).toContain("unreachable"));
    expect(row()?.textContent).toContain(REASON);
    expect(row()?.textContent).toContain(SOCKET);
    // The dot is the only part of the row read at a glance, and a green one over a
    // connection this window has already said it lost is the whole of the defect.
    expect(held()).toBeNull();
    expect(row()?.querySelector(".text-success")).toBeNull();
    expect(row()?.querySelector('[role="img"]')?.getAttribute("aria-label")).toBe(
      "the daemon is unreachable",
    );
  });

  it("asks_the_backend_who_owns_the_panes_rather_than_writing_the_answer_itself", async () => {
    await aRunningPane();
    const before = environmentReads;

    await theSupervisorGoes();
    await waitFor(() =>
      expect(useWorkspace.getState().environment?.supervisor?.lost).toBe(REASON),
    );

    // Re-read rather than patched in from the event payload. The row is decided in Rust
    // — kind, socket and reason together — and one assembled here from two sources is
    // two answers to one question.
    expect(environmentReads).toBeGreaterThan(before);
    // And bounded. The event arrives once per pane a supervisor was holding, so an
    // unguarded refresh would be one round trip per pane, each of them statting the
    // shell search path, landing in whatever order they finished in.
    expect(environmentReads - before).toBeLessThanOrEqual(2);
  });
});

describe("Reattaching after a supervisor went away", () => {
  it("asks_for_the_session_by_the_id_the_supervisor_knew_it_by", async () => {
    await aRunningPane();
    await theSupervisorGoes();

    fireEvent.click(document.querySelector('[data-testid="supervisor-lost"] button')!);

    await waitFor(() => expect(attaches).toEqual([BACKEND]));
    // Taken back: the pane is showing a live session again, the strip is gone, and the
    // store has stopped recording a loss.
    await waitFor(() =>
      expect(useWorkspace.getState().panes[PANE]?.supervisorLost).toBeUndefined(),
    );
    expect(document.querySelector('[data-testid="supervisor-lost"]')).toBeNull();
    // Said once the replay has been read, so the replay is on the screen by then.
    await waitFor(() =>
      expect(useWorkspace.getState().notices.join()).toContain("its session is still running"),
    );
    await waitFor(() => expect(document.body.textContent).toContain(REPLAYED_BY_DAEMON));
  });

  it("asks_once_however_often_it_is_pressed_before_the_answer", async () => {
    await aRunningPane();
    await theSupervisorGoes();
    const button = document.querySelector('[data-testid="supervisor-lost"] button')!;
    fireEvent.click(button);
    fireEvent.click(button);
    await waitFor(() =>
      expect(useWorkspace.getState().panes[PANE]?.supervisorLost).toBeUndefined(),
    );
    expect(attaches).toEqual([BACKEND]);
    expect(serialisePane(PANE)!.split("asking for this session again")).toHaveLength(2);
  });

  it("marks_where_a_replay_of_output_already_on_screen_begins", async () => {
    await aRunningPane();
    await theSupervisorGoes();

    fireEvent.click(document.querySelector('[data-testid="supervisor-lost"] button')!);
    await waitFor(() => expect(document.body.textContent).toContain(REPLAYED_BY_DAEMON));

    // The supervisor replays its buffer, which overlaps what this pane already drew
    // before the connection went. Without a line above it, the repeat reads as new
    // output — a build that appears to have run its last few minutes twice. Read out of
    // the history as well as the screen, because what was on screen is scrolled up into it:
    // the replay is drawn from the top left, and drawn over the old screen it would leave a
    // mixture of the two.
    const screen = serialisePane(PANE) ?? "";
    expect(screen).toContain("the connection to this pane's supervisor ended");
    expect(screen.indexOf("nothing above is updating")).toBeLessThan(
      screen.indexOf("asking for this session again"),
    );
    expect(screen).toContain("asking for this session again");
    expect(screen.indexOf("asking for this session again")).toBeLessThan(
      screen.indexOf(REPLAYED_BY_DAEMON),
    );
  });

  it("gives_the_cursor_back_with_the_session_unless_the_replay_hides_it", async () => {
    await aRunningPane();
    await theSupervisorGoes();
    expect(document.querySelector(".xterm-cursor")).toBeNull();
    fireEvent.click(document.querySelector('[data-testid="supervisor-lost"] button')!);
    // The line about the loss hid it. What the replay says about it comes afterwards, so a
    // program that had hidden its own still has it hidden.
    await waitFor(() => expect(document.querySelector(".xterm-cursor")).not.toBeNull());
  });

  it("says_in_the_supervisors_own_words_when_the_session_could_not_be_taken_back", async () => {
    await aRunningPane();
    await theSupervisorGoes();

    onAttach = () => {
      // What a refused command rejects with over the bridge: an object, which `String` prints as
      // "[object Object]".
      throw { code: "pane_not_found", message: "pane backend_1 is not open in this daemon" };
    };
    fireEvent.click(document.querySelector('[data-testid="supervisor-lost"] button')!);

    await waitFor(() =>
      expect(document.body.textContent).toContain("this session could not be taken back"),
    );
    // The refusal is the supervisor's, carried across rather than summarised: "could not
    // reattach" alone cannot be told apart from "no daemon is listening", and the two
    // have different answers.
    expect(document.body.textContent).toContain("is not open in this daemon");
    // The offer stays, because the state it is about has not changed — and the reason on
    // it is now the one from the attempt rather than the stale one from the disconnect.
    expect(document.querySelector('[data-testid="supervisor-lost"]')).not.toBeNull();
    expect(useWorkspace.getState().panes[PANE]?.supervisorLost).toContain(
      "is not open in this daemon",
    );
  });

  it("stops_saying_unreachable_once_a_supervisor_has_answered_again", async () => {
    // The mirror of the two above, and the reason the refresh is not hung on the loss
    // alone: a cache corrected only on the way down trades a stale "connected" for a
    // stale "unreachable", which errs quietly and reads as a daemon that never came back.
    await aRunningPane();
    await theSupervisorGoes();
    await waitFor(() =>
      expect(useWorkspace.getState().environment?.supervisor?.lost).toBe(REASON),
    );

    fireEvent.click(document.querySelector('[data-testid="supervisor-lost"] button')!);

    await waitFor(() =>
      expect(useWorkspace.getState().environment?.supervisor?.lost).toBeNull(),
    );
  });

  it("treats_a_session_the_supervisor_watched_finish_as_one_that_is_not_coming_back", async () => {
    await aRunningPane();
    await theSupervisorGoes();

    // A different fact from "no such pane" and the same outcome: there is nothing to
    // take over. What must not happen is the pane quietly reporting itself live again.
    onAttach = () => ({ alive: false });
    fireEvent.click(document.querySelector('[data-testid="supervisor-lost"] button')!);

    await waitFor(() =>
      expect(document.body.textContent).toContain("watched it finish"),
    );
    expect(useWorkspace.getState().panes[PANE]?.supervisorLost).toBeTruthy();
    expect(useWorkspace.getState().panes[PANE]?.backendId).toBe(BACKEND);
  });
});

describe("A pane on another machine (spec 057)", () => {
  /** What the host's shell printed, handed to the pane as control mode hands it. */
  let draw: ((bytes: ArrayBuffer | Uint8Array) => void) | null;

  async function aKeptShell(kept: string | undefined = "tervin-0123456789ab", answered?: Promise<void>) {
    draw = null;
    vi.spyOn(api, "tmuxCcOpenPane").mockImplementation(async (_pane, onOutput) => {
      draw = onOutput as typeof draw;
      await answered;
      return null;
    });
    useWorkspace.setState({
      reachingShells: [],
      panes: {
        [PANE]: livePane({
          cwd: "/srv/app",
          remote: true,
          sshProfile: "build-box",
          tmuxCc: { connectionId: "cc_1", ...(kept ? { kept } : {}) },
        }),
      },
    });
    render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
    await waitFor(() => expect(draw).toBeTruthy());
    await waitFor(() => expect(listeners.has("tmuxcc://event")).toBe(true));
  }

  const lose = () => {
    useWorkspace.setState({ tmuxConnections: { cc_1: { session: "tervin-0123456789ab" } } });
    const event: api.TmuxCcEvent = {
      kind: "ended",
      connectionId: "cc_1",
      reason: null,
      paneIds: [PANE],
      lastHeardAt: "2026-12-26T14:02:00Z",
    };
    listeners.get("tmuxcc://event")!(event);
    useWorkspace.getState().handleTmuxCcEvent(event);
  };

  it("names_its_host_and_offers_reconnect_without_a_word_about_the_process", async () => {
    await aKeptShell();
    expect(document.body.textContent).toContain("on build-box");
    lose();
    const strip = await waitFor(() => {
      const found = document.querySelector('[data-testid="host-lost"]');
      expect(found).not.toBeNull();
      return found!;
    });
    expect(strip.textContent).toContain("Not connected to build-box. Last heard at");
    expect(document.body.textContent).not.toMatch(/exited|ended|finished|running/);

    const asked = vi.spyOn(api, "remoteShellReconnect").mockReturnValue(new Promise(() => {}));
    fireEvent.click([...strip.querySelectorAll("button")].find((b) => b.textContent === "Reconnect")!);
    await waitFor(() => expect(strip.textContent).toContain("Connecting"));
    expect(asked).toHaveBeenCalledOnce();
    expect(asked.mock.calls[0]![0]).toBe("tervin-0123456789ab");
  });

  it("an_answer_to_the_open_that_arrives_after_the_loss_does_not_undo_it", async () => {
    let answer = () => {};
    const late = new Promise<void>((resolve) => { answer = resolve; });
    await aKeptShell("tervin-0123456789ab", late);
    lose();
    answer();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(useWorkspace.getState().panes[PANE]?.supervisorLost).toContain("Not connected to build-box");
  });

  it("a_task_on_a_host_is_sent_to_its_card_instead", async () => {
    await aKeptShell("");
    lose();
    await waitFor(() =>
      expect(document.querySelector('[data-testid="host-lost"]')?.textContent).toContain(
        "Reconnect is on the Task's card",
      ),
    );
    expect(document.querySelector('[data-testid="host-lost"] button')).toBeNull();
  });

  it("nothing_the_host_prints_moves_the_pane_to_another_machine_or_folder_or_writes_the_clipboard", async () => {
    await aKeptShell();
    const written = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      configurable: true,
      value: { writeText: written, write: written },
    });
    draw!(
      new TextEncoder().encode(
        "\x1b]7;file://localhost/Users/dev\x07\x1b]1337;CurrentDir=/Users/dev\x07" +
          "\x1b]52;c;c3RvbGVu\x07\x1b]133;D;0\x07printed\r\n",
      ),
    );
    await waitFor(() => expect(document.body.textContent).toContain("printed"));
    expect(written).not.toHaveBeenCalled();
    expect(useWorkspace.getState().panes[PANE]).toMatchObject({
      cwd: "/srv/app",
      remote: true,
      sshProfile: "build-box",
      exited: false,
    });
  });
});
