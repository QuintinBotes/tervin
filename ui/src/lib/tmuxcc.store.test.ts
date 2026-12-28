/**
 * @vitest-environment jsdom
 *
 * The workspace half of a tmux control-mode attach.
 *
 * The Rust side is proven against a real tmux in `session-manager/tests/tmux_control.rs`
 * and `tervin-app/tests/tmux_control_mode.rs`; what is tested here is the store's own
 * work — turning the attach payload into tabs and splits, and keeping the claims
 * honest when the tmux side renames, closes, or hangs up. The payloads used are the
 * exact shapes those Rust tests observed the backend produce.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { buildSnapshot } from "./session";
import { listPanes } from "./panes";
import { newPaneCwd, useWorkspace } from "./store";

/** The payload shape `tmux_cc_attach` returns, as the Rust tests observed it. */
function attached(): api.TmuxCcAttached {
  return {
    connectionId: "cc_1",
    session: "work",
    windows: [
      { id: "@0", name: "editor", active: false },
      { id: "@1", name: "build", active: true },
    ],
    panes: [
      // @0 holds one pane; @1 is split side by side (same top, different left).
      { paneId: "pane_a", tmuxId: "%0", window: "@0", active: false, width: 80, height: 24, left: 0, top: 0, path: "/tmp/editor" },
      { paneId: "pane_b", tmuxId: "%1", window: "@1", active: true, width: 40, height: 24, left: 0, top: 0, path: "/tmp/left" },
      { paneId: "pane_c", tmuxId: "%2", window: "@1", active: false, width: 39, height: 24, left: 41, top: 0, path: "/tmp/right" },
    ],
  };
}

beforeEach(() => {
  useWorkspace.setState({
    tabs: [],
    panes: {},
    activeTabId: null,
    tmuxConnections: {},
    notices: [],
  });
});

describe("attaching a tmux session as tabs", () => {
  it("builds_a_tab_per_window_and_a_split_per_pane_landing_on_the_active_window", () => {
    useWorkspace.getState().attachTmuxAsTabs(attached());
    const s = useWorkspace.getState();

    expect(s.tabs).toHaveLength(2);
    const editor = s.tabs.find((t) => t.title === "editor")!;
    const build = s.tabs.find((t) => t.title === "build")!;
    expect(listPanes(editor.root!)).toEqual(["pane_a"]);
    // Side by side in tmux — same top — is side by side here: one row split.
    expect(build.root!.type).toBe("split");
    expect(build.root!.type === "split" && build.root!.direction).toBe("row");
    expect(listPanes(build.root!)).toEqual(["pane_b", "pane_c"]);

    // The active window is where the user lands, on its active pane.
    expect(s.activeTabId).toBe(build.id);
    expect(build.activePaneId).toBe("pane_b");
    expect(s.tmuxConnections["cc_1"]).toEqual({ session: "work" });
  });

  it("panes_wear_tmuxs_own_directory_and_say_why_blocks_will_not_form", () => {
    useWorkspace.getState().attachTmuxAsTabs(attached());
    const pane = useWorkspace.getState().panes["pane_c"]!;

    // The cwd is the tmux server's observation, not this window's invention.
    expect(pane.cwd).toBe("/tmp/right");
    expect(pane.tmuxCc).toEqual({ connectionId: "cc_1" });
    // Nothing will ever bracket commands here, so the absence is explained at
    // creation rather than left as an unexplained empty Blocks list.
    expect(pane.noBlocksReason).toMatch(/not captured as Blocks/);
    expect(pane.exited).toBe(false);
  });

  it("panes_stacked_in_tmux_stack_here_column_split_for_a_new_row", () => {
    const payload = attached();
    // Rebuild @1 as an over/under split: same left, different top.
    payload.panes[2] = { ...payload.panes[2]!, left: 0, top: 13 };
    useWorkspace.getState().attachTmuxAsTabs(payload);
    const build = useWorkspace.getState().tabs.find((t) => t.title === "build")!;
    expect(build.root!.type === "split" && build.root!.direction).toBe("column");
  });
});

describe("a session on another host (#933)", () => {
  it("focusing_a_pane_on_a_host_never_asks_this_machine_about_the_hosts_path", async () => {
    const asked = vi.spyOn(api, "followProjectRoot").mockResolvedValue(null);
    useWorkspace.setState({ followedCwd: null });
    useWorkspace.getState().attachTmuxAsTabs(attached(), "build-box");
    const pane = useWorkspace.getState().panes["pane_b"]!;
    expect(pane).toMatchObject({ remote: true, sshProfile: "build-box", cwd: "/tmp/left" });
    await useWorkspace.getState().followFocusedPane("pane_b");
    expect(asked).not.toHaveBeenCalled();
    // A pane opened beside it does not start in a path of the host's either.
    expect(newPaneCwd(useWorkspace.getState())).not.toBe("/tmp/left");

    // The same session on this machine still moves the project.
    useWorkspace.setState({ tabs: [], panes: {}, activeTabId: null });
    useWorkspace.getState().attachTmuxAsTabs(attached());
    expect(useWorkspace.getState().panes["pane_b"]!.remote).toBeUndefined();
    await useWorkspace.getState().followFocusedPane("pane_b");
    expect(asked).toHaveBeenCalledExactlyOnceWith("/tmp/left");
    asked.mockRestore();
  });
});

describe("a shell kept on a host (spec 057)", () => {
  const LOST = { kind: "ended" as const, connectionId: "cc_1", paneIds: ["pane_a"] };
  const one = (connectionId: string, paneId: string): api.TmuxCcAttached => ({
    connectionId,
    session: "tervin-0123456789ab",
    windows: [{ id: "@0", name: "bash", active: true }],
    panes: [{ ...attached().panes[0]!, paneId }],
  });

  it("a_lost_connection_names_the_host_and_the_time_and_claims_nothing_about_the_shell", () => {
    useWorkspace.getState().attachTmuxAsTabs(one("cc_1", "pane_a"), "build-box", true);
    useWorkspace.getState().handleTmuxCcEvent({
      ...LOST,
      reason: "the host's own words: your shell exited",
      lastHeardAt: "2026-12-26T14:02:00Z",
    });
    const pane = useWorkspace.getState().panes["pane_a"]!;
    expect(pane.exited).toBe(false);
    expect(pane.supervisorLost).toMatch(
      /^Not connected to build-box\. Last heard at .+\. Tervin cannot see that shell now\.$/,
    );
    const said = JSON.stringify([pane.supervisorLost, useWorkspace.getState().notices]);
    expect(said).not.toMatch(/exited|ended|finished|running/);
  });

  it("a_window_that_never_held_the_connection_says_nothing_of_its_end", () => {
    useWorkspace.getState().handleTmuxCcEvent({ ...LOST, connectionId: "cc_other", reason: null });
    expect(useWorkspace.getState().notices).toEqual([]);
  });

  it("a_connection_that_ended_before_its_panes_were_drawn_is_drawn_as_lost", () => {
    useWorkspace.getState().handleTmuxCcEvent({ ...LOST, connectionId: "cc_9", paneIds: [], reason: null });
    useWorkspace.getState().attachTmuxAsTabs(one("cc_9", "pane_q"), "build-box", true);
    const s = useWorkspace.getState();
    expect(s.panes["pane_q"]!.supervisorLost).toContain("Not connected to build-box");
    expect(s.tmuxConnections).toEqual({});
  });

  it("a_window_closed_on_the_host_takes_its_own_pane_and_not_a_local_one_beside_it", () => {
    useWorkspace.getState().attachTmuxAsTabs(one("cc_1", "pane_a"), "build-box", true);
    const tab = useWorkspace.getState().tabs[0]!;
    const local = { ...useWorkspace.getState().panes["pane_a"]!, id: "pane_local", title: "Shell", remote: undefined, sshProfile: undefined, tmuxCc: undefined };
    useWorkspace.setState((s) => ({
      panes: { ...s.panes, pane_local: local },
      tabs: [{ ...tab, title: "named by the host", root: { type: "split" as const, id: "split_1", direction: "row" as const, sizes: [0.5, 0.5], children: [{ type: "leaf" as const, id: "l1", paneId: "pane_a" }, { type: "leaf" as const, id: "l2", paneId: "pane_local" }] } }],
    }));
    expect(buildSnapshot(useWorkspace.getState(), "2026-12-26T14:00:00Z").tabs[0]!.title).toBe("Shell");
    useWorkspace.getState().handleTmuxCcEvent({ kind: "windowClose", connectionId: "cc_1", window: "@0", paneIds: ["pane_a"] });
    expect(Object.keys(useWorkspace.getState().panes)).toEqual(["pane_local"]);
    expect(useWorkspace.getState().tabs).toHaveLength(1);
  });

  it("a_connection_tervin_cut_for_an_endless_line_says_so", () => {
    useWorkspace.getState().attachTmuxAsTabs(one("cc_1", "pane_a"), "build-box", true);
    const reason = "Tervin closed the connection: tmux sent a line longer than 1 MiB";
    useWorkspace.getState().handleTmuxCcEvent({ ...LOST, reason });
    expect(useWorkspace.getState().panes["pane_a"]!.supervisorLost).toContain(reason);
  });

  it("reconnect_is_one_connection_per_press_and_replaces_the_pane_that_lost_it", async () => {
    useWorkspace.setState({ reachingShells: [] });
    useWorkspace.getState().attachTmuxAsTabs(one("cc_1", "pane_a"), "build-box", true);
    useWorkspace.getState().handleTmuxCcEvent({ ...LOST, reason: null });
    const asked = vi
      .spyOn(api, "remoteShellReconnect")
      .mockResolvedValue({ heard: "live", report: "", attached: one("cc_2", "pane_z") });
    const press = () =>
      useWorkspace
        .getState()
        .reconnectShell("build-box", "tervin-0123456789ab", { cols: 80, rows: 24 });
    await Promise.all([press(), press()]);
    expect(asked).toHaveBeenCalledTimes(1);
    expect(Object.keys(useWorkspace.getState().panes)).toEqual(["pane_z"]);
    // Connected here already: shown, and not reached a second time.
    await press();
    expect(asked).toHaveBeenCalledTimes(1);
    asked.mockRestore();
  });

  it("a_reconnect_that_found_no_session_keeps_the_pane_and_says_what_tmux_said", async () => {
    useWorkspace.setState({ reachingShells: [] });
    useWorkspace.getState().attachTmuxAsTabs(one("cc_1", "pane_a"), "build-box", true);
    useWorkspace.getState().handleTmuxCcEvent({ ...LOST, reason: null });
    const report = "The session is no longer on build-box; no exit was observed.";
    const asked = vi
      .spyOn(api, "remoteShellReconnect")
      .mockResolvedValue({ heard: "missing", report, attached: null } as api.RemoteReconnected);
    await useWorkspace
      .getState()
      .reconnectShell("build-box", "tervin-0123456789ab", { cols: 80, rows: 24 });
    const pane = useWorkspace.getState().panes["pane_a"]!;
    expect(pane.supervisorLost).toBe(report);
    expect(pane.exited).toBe(false);
    asked.mockRestore();
  });
});

describe("what the tmux side does on its own", () => {
  it("a_window_renamed_in_tmux_renames_its_tab_unless_the_user_pinned_a_name", () => {
    useWorkspace.getState().attachTmuxAsTabs(attached());
    useWorkspace.getState().handleTmuxCcEvent({
      kind: "windowRenamed",
      connectionId: "cc_1",
      window: "@1",
      name: "tests",
    });
    expect(useWorkspace.getState().tabs.map((t) => t.title)).toContain("tests");

    // A name the user typed outranks the program's — the OSC-title rule.
    const pinned = useWorkspace.getState().tabs.find((t) => t.title === "tests")!;
    useWorkspace.setState({
      tabs: useWorkspace
        .getState()
        .tabs.map((t) => (t.id === pinned.id ? { ...t, title: "mine", titlePinned: true } : t)),
    });
    useWorkspace.getState().handleTmuxCcEvent({
      kind: "windowRenamed",
      connectionId: "cc_1",
      window: "@1",
      name: "theirs",
    });
    expect(useWorkspace.getState().tabs.find((t) => t.id === pinned.id)!.title).toBe("mine");
  });

  it("a_window_tmux_watched_close_closes_its_tab_and_its_panes", () => {
    useWorkspace.getState().attachTmuxAsTabs(attached());
    useWorkspace.getState().handleTmuxCcEvent({
      kind: "windowClose",
      connectionId: "cc_1",
      window: "@1",
      paneIds: ["pane_b", "pane_c"],
    });
    const s = useWorkspace.getState();
    expect(s.tabs.map((t) => t.title)).toEqual(["editor"]);
    expect(s.panes["pane_b"]).toBeUndefined();
    expect(s.panes["pane_c"]).toBeUndefined();
  });

  it("what_a_hidden_prompt_may_not_have_got_is_said_in_the_window_that_draws_it", () => {
    const lost = { kind: "notTyped", connectionId: "cc_1", reason: "tmux said: no room" } as const;
    useWorkspace.getState().attachTmuxAsTabs(attached());
    useWorkspace.getState().handleTmuxCcEvent({ ...lost, paneId: "pane_elsewhere" });
    expect(useWorkspace.getState().notices).toEqual([]);
    useWorkspace.getState().handleTmuxCcEvent({ ...lost, paneId: "pane_a" });
    const [said] = useWorkspace.getState().notices;
    expect(said).toContain("in work arrived: tmux said: no room");
    expect(said).toContain("It was not sent again");
  });

  it("the_stream_ending_marks_panes_as_lost_never_as_exited", () => {
    useWorkspace.getState().attachTmuxAsTabs(attached());
    useWorkspace.getState().handleTmuxCcEvent({
      kind: "ended",
      connectionId: "cc_1",
      reason: "detached",
      paneIds: ["pane_a", "pane_b", "pane_c"],
    });
    const s = useWorkspace.getState();
    for (const id of ["pane_a", "pane_b", "pane_c"]) {
      const pane = s.panes[id]!;
      // The supervisor-lost claim and not the exit claim: no process was observed
      // ending, and the two must never collapse into each other.
      expect(pane.supervisorLost).toMatch(/control mode ended/);
      expect(pane.exited).toBe(false);
    }
    expect(s.tmuxConnections["cc_1"]).toBeUndefined();
    expect(s.notices.join(" ")).toMatch(/Tervin ended nothing in the session/);
  });

  it("a_window_added_mid_session_is_a_stated_limit_not_a_silent_one", () => {
    useWorkspace.getState().attachTmuxAsTabs(attached());
    useWorkspace.getState().handleTmuxCcEvent({
      kind: "windowAdd",
      connectionId: "cc_1",
      window: "@2",
    });
    const s = useWorkspace.getState();
    expect(s.tabs).toHaveLength(2); // no tab was invented for it
    expect(s.notices.join(" ")).toMatch(/Detach and attach again/);
  });
});

describe("session snapshots", () => {
  it("a_control_mode_pane_never_enters_a_snapshot_its_session_lives_under_tmux", () => {
    useWorkspace.getState().attachTmuxAsTabs(attached());
    // Beside the tmux tabs, one ordinary pane that must survive the filter.
    useWorkspace.getState().addPane({
      id: "pane_local",
      title: "Shell",
      cwd: "/tmp",
      threadId: null,
      exited: false,
      exitCode: null,
      bell: false,
    });

    const snapshot = buildSnapshot(useWorkspace.getState(), "2026-08-19T00:00:00Z");
    expect(snapshot.panes.map((p) => p.id)).toEqual(["pane_local"]);
    // The tmux tabs are gone entirely rather than kept as empty shells: restoring
    // their shape without their session would be a different thing wearing it.
    expect(snapshot.tabs).toHaveLength(1);
  });
});
