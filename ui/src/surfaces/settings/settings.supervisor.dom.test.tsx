/**
 * @vitest-environment jsdom
 *
 * The row that says who owns the pseudo-terminals, and what closing the window costs.
 *
 * 09.7. The app talks to a daemon when one is listening and runs the PTYs itself when
 * one is not, and the difference decides whether a running build survives this window.
 * That makes it a standing fact about the session rather than a setting, so it is drawn
 * beside the shell-integration rows: no control, one statement.
 *
 * What is asserted here is mostly the fallback. A label alone — "in-process", "this
 * window" — is the failure mode: it cannot distinguish a Tervin that never looked for a
 * daemon from one that found a daemon it could not speak to, and the second of those is
 * the version-skew case `09-daemon.md` requires be refused *and explained*. So the reason
 * the backend wrote has to reach the screen intact, and this drives the component to
 * prove it does rather than checking the string exists in a fixture.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { SettingsSurface } from "./SettingsSurface";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

/** The environment as `commands::environment` reports it, with only the supervisor set. */
function environment(supervisor: api.SupervisorStatus): api.ShellEnvironment {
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
    project_root: "/Users/dev/Projects/tervin",
    project_key: "/Users/dev/Projects/tervin",
    home: "/Users/dev",
    notices: [],
    completion: null,
    supervisor,
    version: "0.1.0",
  };
}

beforeEach(() => {
  // An environment left behind by another test would decide what this one draws.
  useWorkspace.setState({ environment: undefined, notices: [], dismissedNotices: [] });
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "keptTerminals").mockResolvedValue([]);
});

afterEach(cleanup);

/** Open Settings on the shell section, where the supervisor row lives. */
async function shellSection() {
  const view = render(<SettingsSurface />);
  fireEvent.click(view.getByTestId("settings-nav-shell"));
  // The section reads stored settings on mount; without flushing, every assertion below
  // would be made against the state before the database answered.
  await act(async () => {});
  return view;
}

describe("the pane supervisor in Settings", () => {
  it("names_the_socket_of_the_daemon_that_answered", async () => {
    useWorkspace.setState({
      environment: environment({
        kind: "daemon",
        socket: "/var/folders/x9/tervin-3f2a/daemon.sock",
        reason: null,
        lost: null,
      }),
    });

    const row = (await shellSection()).getByTestId("pane-supervisor");

    expect(row.textContent).toContain("Daemon");
    // The socket, because it is the only thing that identifies *which* daemon — and it
    // is what `tervin daemon status` prints, so the two can be compared by eye.
    expect(row.textContent).toContain("/var/folders/x9/tervin-3f2a/daemon.sock");
    // Nothing to press. Starting and stopping a daemon happens at a prompt, and a
    // disabled control here would be the silent dead end DESIGN.md rejects.
    expect(row.querySelector("button")).toBeNull();
  });

  it("gives_the_reason_this_window_owns_the_panes_rather_than_a_bare_label", async () => {
    // The ordinary fallback: nothing was listening. The sentence is the backend's, and
    // the half that matters is the last clause — what it costs, not what failed.
    const reason =
      "No daemon is listening on /var/folders/x9/tervin-3f2a/daemon.sock " +
      "(No such file or directory (os error 2)); panes end when this window does.";
    useWorkspace.setState({
      environment: environment({ kind: "window", socket: null, reason, lost: null }),
    });

    const row = (await shellSection()).getByTestId("pane-supervisor");

    expect(row.textContent).toContain("This window");
    expect(row.textContent).toContain(reason);
    // And the label is not the whole of it. A row that said only "This window" would be
    // the same row for a Tervin that never looked and for one that was refused.
    expect((row.textContent ?? "").replace("This window", "").trim().length).toBeGreaterThan(
      0,
    );
  });

  it("carries_a_refusal_the_app_could_not_act_on_word_for_word", async () => {
    // Version skew, which `09-daemon.md` says must be refused and explained rather than
    // guessed at. The daemon's own sentence names both versions and says what stopping it
    // would cost; a summary here would drop exactly the part the user has to decide on,
    // so the assertion is that it arrives whole.
    const reason =
      "The daemon on /var/folders/x9/tervin-3f2a/daemon.sock could not be used: " +
      "this daemon speaks protocol 1 and this build speaks 2; the running daemon is not " +
      "stopped automatically, because the panes it owns end with it — run `tervin daemon " +
      "stop` when you are ready to lose them. Panes end when this window does.";
    useWorkspace.setState({
      environment: environment({ kind: "window", socket: null, reason, lost: null }),
    });

    const row = (await shellSection()).getByTestId("pane-supervisor");

    expect(row.textContent).toContain(reason);
    expect(row.textContent).toContain("tervin daemon stop");
  });

  it("says_nothing_at_all_before_the_backend_has_answered", async () => {
    // No environment yet. Drawing "This window" here would be a claim made from the
    // absence of an answer — and it is the claim that would be wrong for exactly the
    // user who started a daemon.
    const view = await shellSection();

    expect(view.queryByTestId("pane-supervisor")).toBeNull();
  });

  it("states_both_what_a_daemon_survives_and_what_it_does_not", async () => {
    // Said where the capability is named, and both halves or neither: a daemon keeps
    // panes running past a crashed window, and a daemon that stops while Tervin is
    // open still leaves nothing claiming those panes ended. The line that has to survive
    // every rewrite of this hint is the last one, because it is the claim Tervin is not
    // making: nothing observed those sessions end.
    //
    // The hint was five sentences and is three. What went is description a pane or the CLI
    // makes for itself at the moment it means something — how a restore replays, the
    // offer a pane draws when its supervisor goes, and `tervin daemon status`. What is
    // asserted here is what a reader cannot find out any other way, so the assertions
    // moved onto the shorter wording rather than being dropped with it.
    useWorkspace.setState({
      environment: environment({ kind: "window", socket: null, reason: "No daemon.", lost: null }),
    });

    const copy = (await shellSection()).container.textContent ?? "";

    // What a daemon survives.
    expect(copy).toContain("keeps panes running past a crashed window");
    // And when Tervin starts it, and when it does not (#992).
    expect(copy).toContain("It starts with Tervin and never at login");
    // The restore is per pane, decided on that pane's own evidence — never one claim
    // about all of them.
    expect(copy).toContain("each pane says on its own evidence");
    // The claim Tervin is not making.
    expect(copy).toContain("never reported as exited");
    expect(copy).toContain("nothing observed it exit");
    // And the shortfall each of these replaced must be gone rather than left standing
    // beside its own correction: a hint that says both that panes come back and that
    // they do not is worse than either sentence alone.
    expect(copy).not.toContain("does not yet reattach");
    expect(copy).not.toContain("frozen rather than closed");
  });

  it("stops_naming_only_the_socket_once_that_connection_has_ended", async () => {
    // The row's third state, and the one it would be dishonest to round off. The kind is
    // still `daemon` — a daemon owns those panes and this window does not — so a row that
    // went on showing the socket alone would be claiming a connection that has ended,
    // beside panes that are saying the opposite.
    useWorkspace.setState({
      environment: environment({
        kind: "daemon",
        socket: "/var/folders/x9/tervin-3f2a/daemon.sock",
        reason: null,
        lost: "the daemon closed the connection",
      }),
    });

    const row = (await shellSection()).getByTestId("pane-supervisor");

    expect(row.textContent).toContain("/var/folders/x9/tervin-3f2a/daemon.sock");
    expect(row.textContent).toContain("unreachable");
    expect(row.textContent).toContain("the daemon closed the connection");
    // Not green. The dot is the only part of this row read at a glance, and a green one
    // over a lost connection is the whole of what this state must not look like.
    expect(row.querySelector(".text-success")).toBeNull();
  });
});

describe("the terminals that keep running", () => {
  const build: api.KeptTerminal = {
    pane_id: "pane_1",
    program: "make",
    cwd: "/Users/dev/Projects/tervin",
    tab: 2,
    showable: true,
  };

  it("lists_what_the_background_process_holds_and_stops_one_at_the_second_press", async () => {
    const list = vi
      .spyOn(api, "keptTerminals")
      .mockResolvedValueOnce([build, { ...build, pane_id: "pane_2", program: "zsh", tab: null, showable: false }]);
    const end = vi.spyOn(api, "keptTerminalEnd").mockResolvedValue(undefined);
    const view = await shellSection();

    const rows = view.getAllByTestId("kept-terminal");
    expect(rows.map((row) => row.textContent)).toEqual([
      "maketab 2 · /Users/dev/Projects/tervin · pane_1Stop",
      expect.stringContaining("Another version of Tervin holds this one"),
    ]);

    fireEvent.click(view.getByRole("button", { name: "Stop make, tab 2" }));
    expect(end).not.toHaveBeenCalled();
    list.mockResolvedValueOnce([]);
    fireEvent.click(view.getByText("Stop it and what runs in it"));
    await act(async () => {});
    expect(end).toHaveBeenCalledExactlyOnceWith("pane_1");
    expect(view.queryAllByTestId("kept-terminal")).toEqual([]);
  });

  it("a_kept_terminal_in_a_space_is_said_to_be_there", async () => {
    vi.spyOn(api, "keptTerminals").mockResolvedValue([{ ...build, tab: 5, at: "tab 1, pane 1, in the space “api”" }]);
    const row = (await shellSection()).getByTestId("kept-terminal");
    expect(row.textContent).toContain("tab 1, pane 1, in the space “api”");
    expect(row.textContent).not.toContain("tab 5");
  });

  it("an_unread_list_is_said_and_is_not_an_empty_one", async () => {
    vi.spyOn(api, "keptTerminals").mockRejectedValue("it did not answer");
    const copy = (await shellSection()).container.textContent;
    expect(copy).toContain("it did not answer");
    expect(copy).not.toContain("No terminal is being kept");
  });

  it("keeping_terminals_is_on_by_default_and_is_not_offered_where_no_pane_would_come_back", async () => {
    const { appearance } = useWorkspace.getState();
    expect(appearance.keepTerminals).toBe(true);
    const view = await shellSection();
    const row = view.getByRole("switch", { name: "Keep terminals running when Tervin quits" });
    expect(row.getAttribute("aria-checked")).toBe("true");
    act(() => useWorkspace.setState({ appearance: { ...appearance, restoreSession: false } }));
    expect(row.getAttribute("aria-checked")).toBe("false");
    expect(view.container.textContent).toContain("Reopen last session is off");
    act(() => useWorkspace.setState({ appearance }));
  });
});

/** Open Settings on the appearance section, where the session control lives. */
async function appearanceSection() {
  const view = render(<SettingsSurface />);
  await act(async () => {});
  return view;
}

describe("what Reopen last session promises, given who owns the panes", () => {
  // 09.4 is the slice that changes what session restore may claim, and this is the only
  // place the product describes a restore before one happens. It is drawn in a different
  // section from the supervisor row above and reads the same observation, which is the
  // point: one fact, two surfaces, and neither allowed to say more than it.

  it("promises_nothing_survives_the_window_when_the_window_owns_the_panes", async () => {
    useWorkspace.setState({
      environment: environment({
        kind: "window",
        socket: null,
        reason: "No daemon is listening; panes end when this window does.",
        lost: null,
      }),
    });

    const copy = (await appearanceSection()).container.textContent ?? "";

    expect(copy).toContain("The processes do not; they exited with the app");
    expect(copy).not.toContain("comes back running");
  });

  it("promises_a_pane_the_daemon_still_holds_comes_back_running_and_no_more_than_that", async () => {
    useWorkspace.setState({
      environment: environment({
        kind: "daemon",
        socket: "/var/folders/x9/tervin-3f2a/daemon.sock",
        reason: null,
        lost: null,
      }),
    });

    const copy = (await appearanceSection()).container.textContent ?? "";

    expect(copy).toContain("comes back running");
    // Both halves, in the one sentence. A hint that named only the good case would be a
    // promise about a restore where half the panes get the other one.
    expect(copy).toContain("nothing above is running");
    expect(copy).toContain("Each pane says which of the two it is");
    expect(copy).not.toContain("The processes do not");
  });

  it("promises_the_weaker_thing_while_nobody_has_said_who_owns_the_panes", async () => {
    // No environment yet, which is every launch until the backend answers. The claim
    // that would be wrong to make from an absent answer is the stronger one.
    const copy = (await appearanceSection()).container.textContent ?? "";

    expect(copy).toContain("The processes do not; they exited with the app");
    expect(copy).not.toContain("comes back running");
  });
});
