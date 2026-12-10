/**
 * @vitest-environment jsdom
 *
 * What a pane says when its connection ends, and what Reconnect actually does.
 *
 * The honesty-critical half of connection profiles. Tervin cannot resume an SSH
 * session: when `ssh` exits, the shell on the far side and everything running in it
 * are gone, and nothing Tervin speaks can bring them back. So the states a pane may
 * report are *Disconnected*, carrying the exit status it was given, and *Connecting*,
 * which is a fact about Tervin's own spawn rather than about a connection. A state
 * called "Reconnecting" would be claiming a capability that does not exist.
 *
 * Driven through the real component with a real xterm `Terminal`. The exit arrives on
 * the `pane://exited` subscription the pane registers, carrying the *backend's* pane
 * id — which is the id the component matches on, and the reason a listener keyed on
 * the store's id would silently never fire. Only the Tauri boundary is stubbed.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type Pane } from "../lib/store";
import { TerminalPane, paneObservability, reconnectPane } from "./TerminalPane";

const PANE = "pane_remote";

/** Event handlers the pane subscribed to, by event name. */
let listeners: Map<string, (payload: unknown) => void>;
/** Every spawn request the pane made, in order. */
let spawns: api.SpawnRequest[];
/** Held open when a test wants to watch the pane while a spawn is in flight. */
let holdSpawn: (() => void) | null = null;

beforeAll(() => {
  // jsdom gaps, not product behaviour: all three exist in the WebView Tervin ships.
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

/** A pane opened from the Connections panel against an SSH host. */
function remotePane(over: Partial<Pane> = {}): Pane {
  return {
    id: PANE,
    title: "Production (eu-west)",
    cwd: "/fixture",
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
    program: "ssh",
    args: ["-t", "prod"],
    env: [],
    remote: true,
    ...over,
  };
}

beforeEach(() => {
  listeners = new Map();
  spawns = [];
  holdSpawn = null;
  // jsdom has no GPU and no 2D canvas; pinning the renderer keeps this about the
  // connection state rather than about which addon threw first.
  window.localStorage.setItem("tervin.renderer.force", "dom");

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    listeners.set(event, handler as (payload: unknown) => void);
    return Promise.resolve(() => {});
  });
  vi.spyOn(api, "ptySpawn").mockImplementation(async (request) => {
    spawns.push(request);
    if (holdSpawn) {
      // The window a real spawn has and a resolved promise does not: the IPC round
      // trip. "Connecting" only exists inside it.
      await new Promise<void>((resolve) => {
        holdSpawn = resolve;
      });
    }
    return {
      pane_id: `backend_${spawns.length}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });

  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    panes: { [PANE]: remotePane() },
  });
});

afterEach(() => {
  cleanup();
  window.localStorage.clear();
});

async function openPane() {
  const view = render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
  // The backend id is set in the spawn's `.then`, and the exit listener matches on it;
  // firing an exit before then would be answered by a pane that had not connected.
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
  return view;
}

/** The exit event the host emits when a pane's process ends. */
async function endSession(exitCode: number | null, backendPaneId = "backend_1") {
  const handler = listeners.get("pane://exited");
  if (!handler) throw new Error("the pane did not subscribe to pane://exited");
  await act(async () => {
    handler({ paneId: backendPaneId, exitCode });
  });
}

describe("A remote pane whose session ends", () => {
  it("says_it_is_disconnected_and_carries_the_status_it_was_given", async () => {
    const { container } = await openPane();

    await endSession(255);

    expect(container.textContent).toContain("Disconnected");
    // The status is the evidence. "The connection dropped" without it is a summary of
    // something the user cannot check; 255 is what ssh actually said.
    expect(container.textContent).toContain("status 255");
    // And what will run, before it runs — the same rule the Connections panel follows.
    expect(container.textContent).toContain("ssh -t prod");
    expect(useWorkspace.getState().panes[PANE]?.exited).toBe(true);
  });

  it("offers_a_reconnect_that_says_it_starts_a_new_shell_rather_than_restoring_the_old_one", async () => {
    const { container, getByRole } = await openPane();

    await endSession(255);

    const text = container.textContent ?? "";
    expect(text).toContain("new shell");
    expect(text).toContain("The connection to the previous one has ended");
    // Nobody saw what became of the shell on the host (#488).
    expect(text).not.toContain("running in it");
    // The claims that would be false. The previous shell is gone, and every one of
    // these words would tell the user it is not.
    expect(text).not.toContain("resumed");
    expect(text).not.toContain("reconnected");
    expect(text).not.toContain("session restored");
    expect(getByRole("button", { name: "Reconnect" })).toBeTruthy();
  });

  it("runs_the_same_command_again_when_reconnect_is_pressed", async () => {
    const { getByRole } = await openPane();
    await endSession(255);
    expect(spawns).toHaveLength(1);

    fireEvent.click(getByRole("button", { name: "Reconnect" }));

    await waitFor(() => expect(spawns).toHaveLength(2));
    // Exactly the command the pane was opened with — not a shell, which is what a
    // reconnect built from `makePane` would have produced.
    expect(spawns[1]?.program).toBe("ssh");
    expect(spawns[1]?.args).toEqual(["-t", "prod"]);
    expect(spawns[1]?.cwd).toBe("/fixture");
  });

  it("offers_reconnect_where_the_program_could_not_be_started_at_all", async () => {
    // #486: a pane is remote before its first spawn answers, and this one never does.
    vi.mocked(api.ptySpawn).mockRejectedValueOnce(new Error("no such file"));
    const { findByRole } = render(<TerminalPane paneId={PANE} active onFocus={() => {}} />);
    fireEvent.click(await findByRole("button", { name: "Reconnect" }));
    await waitFor(() => expect(spawns).toHaveLength(1));
    expect(spawns[0]).toMatchObject({ program: "ssh", args: ["-t", "prod"] });
  });

  it("stops_saying_disconnected_once_a_session_is_running_again", async () => {
    const { container, getByRole } = await openPane();
    await endSession(255);

    fireEvent.click(getByRole("button", { name: "Reconnect" }));

    await waitFor(() => expect(container.textContent).not.toContain("Disconnected"));
    const pane = useWorkspace.getState().panes[PANE];
    expect(pane?.exited).toBe(false);
    expect(pane?.exitCode).toBeNull();
    expect(pane?.connecting).toBe(false);
  });

  it("reports_connecting_while_tervins_own_spawn_is_in_flight", async () => {
    const { container, getByRole, queryByRole } = await openPane();
    await endSession(255);

    // Hold the second spawn open. This is Tervin's own request being unanswered —
    // not a claim about the host, which Tervin knows nothing about from here.
    holdSpawn = () => {};
    fireEvent.click(getByRole("button", { name: "Reconnect" }));

    await waitFor(() => expect(container.textContent).toContain("Connecting"));
    expect(container.textContent).not.toContain("Disconnected");
    // Nothing to press: the action is already running.
    expect(queryByRole("button", { name: "Reconnect" })).toBeNull();

    await act(async () => {
      holdSpawn?.();
      await Promise.resolve();
    });
    await waitFor(() => expect(container.textContent).not.toContain("Connecting"));
  });

  it("writes_a_line_into_the_terminal_marking_where_the_old_session_stopped", async () => {
    // The banner is chrome; the scrollback is where the user is looking. Without this
    // line the new session's first prompt appears directly under the old session's
    // output with nothing saying they are different sessions.
    const { getByRole } = await openPane();
    await endSession(255);

    fireEvent.click(getByRole("button", { name: "Reconnect" }));

    await waitFor(() =>
      expect(document.body.textContent).toContain("starting a new session"),
    );
    expect(document.body.textContent).toContain("is not resumed");
    expect(document.body.textContent).toContain("the connection above has ended");
  });
});

describe("Reconnect refuses where there is nothing to reconnect", () => {
  it("will_not_open_a_second_shell_in_a_pane_that_is_still_running", async () => {
    await openPane();

    // Directly, because there is no button in this state — and the guard has to hold
    // for every caller, not only the one the interface offers.
    expect(reconnectPane(PANE)).toBe(false);
    expect(spawns).toHaveLength(1);
  });

  it("answers_false_for_a_pane_that_has_no_terminal_at_all", async () => {
    await openPane();
    expect(reconnectPane("pane_that_does_not_exist")).toBe(false);
  });

  it("shows_no_connection_strip_for_a_local_shell_that_exits", async () => {
    // A local shell that exits has already printed its own last line and is closed
    // with ⌘W. A "Disconnected" strip there would name something that did not happen.
    useWorkspace.setState({
      panes: { [PANE]: remotePane({ remote: false, program: undefined, args: undefined }) },
    });
    const { container } = await openPane();

    await endSession(0);

    expect(container.textContent).not.toContain("Disconnected");
    expect(useWorkspace.getState().panes[PANE]?.exited).toBe(true);
  });
});

/**
 * #435: a pane an agent was seen in comes back with no program (spec 055, T040), so a session a
 * supervisor hands back has none to run again. What it was opened with is in `heldCommand`.
 */
describe("Reconnect on a remote pane that was handed back", () => {
  const handedBack = (over: Partial<Pane> = {}) => {
    useWorkspace.setState({
      panes: {
        [PANE]: remotePane({ program: undefined, args: undefined, attachId: "held", ...over }),
      },
    });
    vi.spyOn(api, "ptyAttach").mockResolvedValue({
      pane_id: "backend_1",
      alive: true,
    } as Awaited<ReturnType<typeof api.ptyAttach>>);
  };
  const heldCommand = { program: "ssh", args: ["-t", "prod"] };

  it("shows_the_command_that_reached_the_host_and_runs_it", async () => {
    handedBack({ heldCommand });
    const { container, getByRole } = await openPane();
    expect(spawns).toEqual([]);

    await endSession(255);
    expect(container.textContent).toContain("ssh -t prod exited with status 255");

    fireEvent.click(getByRole("button", { name: "Reconnect" }));
    await waitFor(() => expect(spawns).toHaveLength(1));
    expect(spawns[0]).toMatchObject({ program: "ssh", args: ["-t", "prod"] });
    // Still on the host, and still not what a restore would run (T040).
    await waitFor(() => expect(useWorkspace.getState().panes[PANE]?.exited).toBe(false));
    expect(useWorkspace.getState().panes[PANE]?.remote).toBe(true);
    expect(useWorkspace.getState().panes[PANE]?.program).toBeUndefined();
  });

  it.each([
    ["is_gone", undefined],
    ["reaches_no_host", { program: "/bin/zsh", args: ["-l"] }],
  ])("says_it_cannot_and_opens_nothing_where_the_command_%s", async (_name, held) => {
    handedBack({ heldCommand: held });
    const { container, queryByRole } = await openPane();
    await endSession(255);

    expect(container.textContent).toContain("Disconnected");
    expect(container.textContent).toContain("no longer has the command that reached the host");
    expect(queryByRole("button", { name: "Reconnect" })).toBeNull();
    expect(reconnectPane(PANE)).toBe(false);
    expect(spawns).toEqual([]);
  });

  it.each([
    ["shows_what_new_session_would_run", heldCommand, "New session runs ssh -t prod"],
    ["offers_no_new_session_without_it", undefined, "no longer has the command that reached"],
  ])("after_losing_its_supervisor_it_%s", async (_name, held, says) => {
    handedBack({ heldCommand: held });
    const { container, getByRole, queryByRole } = await openPane();
    act(() => useWorkspace.getState().markPaneSupervisorLost(PANE, "It went away."));

    expect(container.textContent).toContain(says);
    expect(getByRole("button", { name: "Reattach" })).toBeTruthy();
    const start = queryByRole("button", { name: "New session" });
    if (!held) {
      expect(start).toBeNull();
      expect(reconnectPane(PANE)).toBe(false);
      expect(spawns).toEqual([]);
      return;
    }
    fireEvent.click(start!);
    await waitFor(() => expect(spawns).toHaveLength(1));
    expect(spawns[0]).toMatchObject({ program: "ssh", args: ["-t", "prod"] });
  });

  it("offers_no_new_session_where_the_saved_program_is_on_this_machine", async () => {
    // #485: the snapshot is a file, and `/bin/zsh` in it is a shell here whatever it says.
    handedBack({ program: "/bin/zsh", args: ["-l"] });
    const { container, getByRole, queryByRole } = await openPane();
    act(() => useWorkspace.getState().markPaneSupervisorLost(PANE, "It went away."));

    expect(container.textContent).toContain("no longer has the command that reached");
    expect(getByRole("button", { name: "Reattach" })).toBeTruthy();
    expect(queryByRole("button", { name: "New session" })).toBeNull();
    expect(reconnectPane(PANE)).toBe(false);
    expect(spawns).toEqual([]);
  });

  it("starts_a_local_shell_as_before_in_a_pane_that_reached_no_host", async () => {
    // A press may run only what the strip says, and a local pane's says "a fresh shell".
    handedBack({ remote: false, heldCommand: { program: "claude", args: ["go"] } });
    const { getByRole } = await openPane();
    act(() => useWorkspace.getState().markPaneSupervisorLost(PANE, "It went away."));
    fireEvent.click(getByRole("button", { name: "New session" }));
    await waitFor(() => expect(spawns).toHaveLength(1));
    expect(spawns[0]?.program ?? null).toBeNull();
  });
});
