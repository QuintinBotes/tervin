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
    expect(s.notices.join(" ")).toMatch(/keeps running under tmux/);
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
