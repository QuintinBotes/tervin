/**
 * A Thread that will not come back, kept as a row rather than lost.
 *
 * Finding #12: *"I did a pnpm app restart locally and previous uncompleted threads did
 * not survive the restart."* Spec 37.4 asks for the fact to be established before
 * anything is built, and it is: a Thread holds a live agent process launched as a child
 * of the window, so a window that goes takes it with it. The daemon covers
 * pseudo-terminals and does not cover this — `docs/HANDOFF.md` records exactly that trap
 * — so there is no re-attach to write, and writing one would be claiming a capability
 * Tervin does not have.
 *
 * What was wrong was the silence. The snapshot recorded no Threads at all, so a restart
 * did not lose them *visibly*; it lost them without a trace, which is the failure
 * `pane://supervisor-lost` already avoids for panes. These assert the record: which
 * Threads are kept, which are not, and what survives a round trip through JSON.
 */
import { describe, expect, it } from "vitest";
import { buildSnapshot, parseSnapshot, type SnapshotSource } from "./session";
import { leaf } from "./panes";

const AT = "2026-08-24T09:00:00.000Z";

function source(threads: SnapshotSource["threads"]): SnapshotSource {
  return {
    tabs: [
      {
        id: "tab_1",
        title: "Shell",
        titlePinned: false,
        root: leaf("pane_1"),
        activePaneId: "pane_1",
      },
    ],
    activeTabId: "tab_1",
    panes: { pane_1: { id: "pane_1", title: "Shell", cwd: "/repo", threadId: null } },
    threads,
  };
}

function thread(id: string, state: string, extra: Record<string, string> = {}) {
  return {
    id,
    title: `work on ${id}`,
    runtimeId: "claude",
    profileId: "p_claude",
    state,
    cwd: "/repo",
    ...extra,
  };
}

describe("the Threads a snapshot remembers", () => {
  it("keeps one that had not finished", () => {
    const snap = buildSnapshot(source({ t1: thread("t1", "editing") }), AT);
    expect(snap.threads).toEqual([
      {
        id: "t1",
        title: "work on t1",
        runtimeId: "claude",
        profileId: "p_claude",
        cwd: "/repo",
        state: "editing",
      },
    ]);
  });

  it("keeps one that was waiting on a person", () => {
    // The worst one to lose: something was asked and the answer went with the window.
    const snap = buildSnapshot(source({ t1: thread("t1", "waiting_for_permission") }), AT);
    expect(snap.threads?.map((t) => t.state)).toEqual(["waiting_for_permission"]);
  });

  it("forgets one that had already finished", () => {
    // A Thread that completed said so before the quit and is not interrupted by it.
    // Recording those would put a row on the Deck for every agent the session ever ran.
    const snap = buildSnapshot(
      source({ done: thread("done", "completed"), gone: thread("gone", "failed") }),
      AT,
    );
    expect(snap.threads).toBeUndefined();
  });

  it("writes no field at all when nothing was running", () => {
    // Absent rather than an empty array, so a snapshot of a session that ran no agents
    // is the same shape it has always been.
    expect(buildSnapshot(source({}), AT).threads).toBeUndefined();
    expect(buildSnapshot(source(undefined), AT).threads).toBeUndefined();
  });

  it("survives a round trip through the file it is written to", () => {
    const snap = buildSnapshot(
      source({ t1: thread("t1", "running"), t2: thread("t2", "awaiting_input") }),
      AT,
    );
    const back = parseSnapshot(JSON.stringify(snap));
    expect(back?.threads?.map((t) => [t.id, t.state])).toEqual([
      ["t1", "running"],
      ["t2", "awaiting_input"],
    ]);
  });

  it("restores a file written before it recorded Threads", () => {
    // The reading `titlePinned` and `backendId` were added under, and the reason
    // `SESSION_VERSION` does not move: a file that never knew about Threads recorded no
    // interrupted ones, and that is the correct reading of it rather than a guess.
    const old = JSON.stringify({
      version: 1,
      savedAt: AT,
      tabs: [{ title: "Shell", tree: "pane_1", activePaneId: "pane_1" }],
      panes: [{ id: "pane_1", title: "Shell", cwd: "/repo" }],
      activeTabIndex: 0,
    });
    const back = parseSnapshot(old);
    expect(back).not.toBeNull();
    expect(back?.threads).toBeUndefined();
  });

  it("drops a half-written entry rather than drawing a row with holes in it", () => {
    // This comes off disk and reaches the Deck. An id is the one field a row cannot be
    // written without; the rest have a floor so a truncated file costs a detail and not
    // the row.
    const back = parseSnapshot(
      JSON.stringify({
        version: 1,
        savedAt: AT,
        tabs: [{ title: "Shell", tree: "pane_1", activePaneId: "pane_1" }],
        panes: [{ id: "pane_1", title: "Shell", cwd: "/repo" }],
        activeTabIndex: 0,
        threads: [
          { state: "editing" },
          null,
          "not an object",
          { id: "t2" },
          { id: "t3", title: "kept", runtimeId: "codex", profileId: "p", cwd: "/x", state: "running" },
        ],
      }),
    );
    expect(back?.threads?.map((t) => t.id)).toEqual(["t2", "t3"]);
    // The one with only an id still gets a readable row.
    expect(back?.threads?.[0]).toEqual({
      id: "t2",
      title: "Thread",
      runtimeId: "",
      profileId: "",
      cwd: "",
      state: "idle",
    });
  });
});
