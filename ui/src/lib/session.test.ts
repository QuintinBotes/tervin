/**
 * Session snapshots.
 *
 * A saved session is read from disk on every launch, which makes it the kind of input
 * that has to survive being wrong: truncated by a crash, written by an older build, or
 * describing panes that are no longer in it. Getting that wrong does not fail loudly —
 * it produces an empty tab, or a layout missing half its panes, on startup.
 */

import { describe, expect, it } from "vitest";
import { leaf, listPanes, paneCount, serialise, splitPane } from "./panes";
import {
  buildSnapshot,
  parseSnapshot,
  planRestore,
  restoreClaim,
  resumeCommand,
  heldCommandLine,
  startsAgent,
  SESSION_VERSION,
  isWindowSessionId,
  sessionIdFor,
  type SavedPane,
  type SnapshotSource,
} from "./session";

const WHEN = "2026-08-02T12:00:00.000Z";

function pane(id: string, over: Partial<SnapshotSource["panes"][string]> = {}) {
  return {
    id,
    title: id,
    cwd: `/proj/${id}`,
    threadId: null,
    ...over,
  };
}

/** A workspace with two tabs: one split in two, one single pane. */
function twoTabs(): SnapshotSource {
  // p1, split horizontally so p2 sits beside it.
  const b = splitPane(leaf("p1"), "p1", "row", "p2");
  return {
    activeTabId: "t2",
    tabs: [
      { id: "t1", title: "work", titlePinned: false, root: b, activePaneId: "p2" },
      { id: "t2", title: "logs", titlePinned: false, root: leaf("p3"), activePaneId: "p3" },
    ],
    panes: {
      p1: pane("p1"),
      p2: pane("p2", { program: "ssh", args: ["build-box"], remote: true }),
      p3: pane("p3"),
    },
  };
}

let counter = 0;
const fresh = () => `new-${++counter}`;

describe("buildSnapshot", () => {
  it("records the layout, each pane's directory, and how it was started", () => {
    const snap = buildSnapshot(twoTabs(), WHEN);

    expect(snap.version).toBe(SESSION_VERSION);
    expect(snap.tabs.map((t) => t.title)).toEqual(["work", "logs"]);
    expect(snap.panes.map((p) => p.id).sort()).toEqual(["p1", "p2", "p3"]);
    // Enough to start the same thing again, not a copy of the whole pane.
    expect(snap.panes.find((p) => p.id === "p2")).toEqual({
      id: "p2",
      title: "p2",
      cwd: "/proj/p2",
      program: "ssh",
      args: ["build-box"],
      remote: true,
    });
    // A plain shell carries no program, so the snapshot stays readable.
    expect(snap.panes.find((p) => p.id === "p1")).toEqual({
      id: "p1",
      title: "p1",
      cwd: "/proj/p1",
    });
    // The second tab was active.
    expect(snap.activeTabIndex).toBe(1);
  });

  it("leaves out a tmux control-mode pane", () => {
    // Its connection dies with this process while the session lives on under tmux, so the
    // honest restore is the Connections row it can be attached from, not a local shell
    // wearing its title.
    const state = twoTabs();
    state.panes.p2 = pane("p2", { tmuxCc: { connectionId: "c1" } });

    const snap = buildSnapshot(state, WHEN);
    expect(snap.panes.map((p) => p.id)).not.toContain("p2");
    // Its tab survives, holding the pane that is restorable.
    const work = snap.tabs.find((t) => t.title === "work")!;
    expect(listPanes(JSON.parse(work.tree))).toEqual(["p1"]);
  });

  it("the_tab_in_front_is_counted_without_a_tab_that_is_left_out", () => {
    const state = twoTabs();
    state.tabs.unshift({ id: "t0", title: "tmux", titlePinned: false, root: leaf("p0"), activePaneId: "p0" });
    state.panes.p0 = pane("p0", { tmuxCc: { connectionId: "c1" } });
    state.activeTabId = "t1";
    expect(buildSnapshot(state, WHEN).activeTabIndex).toBe(0);
  });

  it("keeps a pane an agent was seen in, and names the session it saw", () => {
    // Spec 055, G2. `threadId` is written only by `observeThread`, for a pane somebody
    // typed `claude` into themselves, and nothing clears it when the agent exits. Leaving
    // such a pane out lost its tab position, its directory and its output after every
    // relaunch, and with a daemon holding it the window never asked for it back.
    const state = twoTabs();
    state.panes.p2 = pane("p2", { threadId: "thr_1" });
    state.threads = { thr_1: { runtimeId: "claude-code", resumeId: "0f3c9a2e-5b1d-4e7a-9c11-2b6f8d0e4a77" } };

    const snap = buildSnapshot(state, WHEN);
    const p2 = snap.panes.find((p) => p.id === "p2")!;
    expect(p2.agentSession).toEqual({
      runtimeId: "claude-code",
      sessionId: "0f3c9a2e-5b1d-4e7a-9c11-2b6f8d0e4a77",
    });
    const work = snap.tabs.find((t) => t.title === "work")!;
    expect(listPanes(JSON.parse(work.tree))).toEqual(["p1", "p2"]);

    // What it saw survives the file, and reaches the pane that takes its place.
    const plan = planRestore(parseSnapshot(JSON.stringify(snap))!, fresh);
    expect(plan.panes.find((p) => p.restoreKey === "p2")!.agentSession).toEqual(p2.agentSession);
    // The pane comes back as what it was opened as. Nothing in the snapshot binds the new
    // shell to the old Thread, so its Blocks are the person's.
    expect(plan.panes.find((p) => p.restoreKey === "p2")).not.toHaveProperty("threadId");
  });

  it("names no session it could not have written into a terminal safely", () => {
    // The session id and the agent's name arrive in an OSC payload from a program in the
    // pane, and the restored pane writes them into its terminal. Anything that is not a
    // short run of letters, digits, dot, underscore and hyphen is left out, on the way to
    // disk and on the way back.
    for (const [runtimeId, resumeId] of [
      ["claude-code", "\u001b]52;c;cm0gLXJmIH4=\u0007"],
      ["claude-code", "id with spaces"],
      ["claude-code", "x".repeat(129)],
      // A flag, not an id: it would be typed after `claude --resume`.
      ["claude-code", "--dangerously-skip-permissions"],
      ["\u001b[2Jclaude", "0f3c9a2e"],
      ["claude-code", null],
    ] as const) {
      const state = twoTabs();
      state.panes.p2 = pane("p2", { threadId: "thr_1" });
      state.threads = { thr_1: { runtimeId, resumeId } };
      const p2 = buildSnapshot(state, WHEN).panes.find((p) => p.id === "p2")!;
      expect(p2).not.toHaveProperty("agentSession");
    }

    const written = {
      version: 1,
      tabs: [{ tree: serialise(leaf("p1")) }],
      panes: [{ id: "p1", agentSession: { runtimeId: "claude-code", sessionId: "a;b" } }],
    };
    expect(parseSnapshot(JSON.stringify(written))!.panes[0]).not.toHaveProperty("agentSession");
  });

  it("names_the_session_codex_has_open_until_the_host_says_it_is_not_known", () => {
    const id = "01a2c348-1977-7d83-9e15-43e4abe913f6";
    const state = twoTabs();
    // Claude Code ran in this pane before, and Codex is in front of it now.
    state.panes.p2 = pane("p2", { threadId: "thr_1", program: "codex", codexSession: id });
    state.threads = { thr_1: { runtimeId: "claude-code", resumeId: "0f3c9a2e" } };
    const read = parseSnapshot(JSON.stringify(buildSnapshot(state, WHEN)))!;
    const saved = read.panes.find((p) => p.id === "p2")!;
    expect(saved.agentSession).toEqual({ runtimeId: "codex", sessionId: id, open: true });
    expect(saved).not.toHaveProperty("program");
    expect(resumeCommand(saved.agentSession!)).toBe(`codex resume ${id}`);

    // A layout has no restart to come back from.
    const layout = buildSnapshot({ ...state, threads: undefined }, WHEN);
    expect(layout.panes.find((p) => p.id === "p2")).not.toHaveProperty("agentSession");

    // After `/new` two are open, and neither is named.
    state.panes.p2 = pane("p2", { threadId: null });
    expect(buildSnapshot(state, WHEN).panes.find((p) => p.id === "p2")).not.toHaveProperty("agentSession");
  });

  it("writes_no_codex_command_for_a_session_that_was_not_seen_open_or_is_no_uuid", () => {
    const id = "01a2c348-1977-7d83-9e15-43e4abe913f6";
    expect(resumeCommand({ runtimeId: "codex", sessionId: id })).toBeNull();
    // The file on disk is input: each passes as a short token.
    for (const sessionId of ["last", "a.b", `${id}0`, id.replaceAll("-", "")]) {
      expect(resumeCommand({ runtimeId: "codex", sessionId, open: true })).toBeNull();
    }
    expect(resumeCommand({ runtimeId: "gemini", sessionId: id, open: true })).toBeNull();
  });

  it("saves no program for a pane an agent was seen in, whether or not its session can be named", () => {
    // T040: that program can be `claude --resume <id> "<prompt>"`, and a restore would run it.
    // Forgetting the Thread, or an id the snapshot refuses, leaves nothing to name and the
    // same program.
    const seen: NonNullable<SnapshotSource["threads"]>[] = [
      { thr_1: { runtimeId: "claude-code", resumeId: "0f3c9a2e" } },
      { thr_1: { runtimeId: "claude-code", resumeId: "id with spaces" } },
      {},
    ];
    for (const threads of seen) {
      const state = twoTabs();
      state.panes.p2 = pane("p2", { threadId: "thr_1", program: "claude", args: ["--resume", "s1", "go"] });
      state.threads = threads;
      const p2 = buildSnapshot(state, WHEN).panes.find((p) => p.id === "p2")!;
      expect(p2).not.toHaveProperty("program");
      expect(p2).not.toHaveProperty("args");
    }
  });

  it("keeps the command of a pane an agent was seen in where no restore runs it", () => {
    const state = twoTabs();
    state.panes.p2 = pane("p2", { threadId: "thr_1", program: "ssh", args: ["box"], remote: true });
    state.threads = {};
    const read = parseSnapshot(JSON.stringify(buildSnapshot(state, WHEN)))!;
    expect(read.panes.find((p) => p.id === "p2")).toMatchObject({
      heldCommand: { program: "ssh", args: ["box"] },
      remote: true,
    });
    const p2 = planRestore(read, fresh).panes.find((p) => p.restoreKey === "p2")!;
    expect(p2).not.toHaveProperty("program");
    expect(p2.heldCommand).toEqual({ program: "ssh", args: ["box"] });
  });

  it("never stores or takes back an ssh profile, which a banner names as Tervin's word", () => {
    const state = twoTabs();
    // As the window's pane carries it: the snapshot's own type has no such field.
    state.panes.p2 = Object.assign(pane("p2", { program: "ssh", args: ["box"], remote: true }), { sshProfile: "box" });
    const saved = buildSnapshot(state, WHEN);
    expect(JSON.stringify(saved)).not.toContain("sshProfile");
    const planted = saved.panes.map((p) => ({ ...p, sshProfile: "Production" }));
    const read = parseSnapshot(JSON.stringify({ ...saved, panes: planted }))!;
    expect(planRestore(read, fresh).panes.some((p) => "sshProfile" in p)).toBe(false);
  });

  it("drops a held command that names nothing to run", () => {
    for (const heldCommand of [null, "claude", { program: "" }, { program: 1 }, { args: ["x"] }]) {
      const read = parseSnapshot(
        JSON.stringify({ version: SESSION_VERSION, tabs: [{ tree: "{}" }], panes: [{ id: "p", heldCommand }] }),
      )!;
      expect(read.panes[0]).not.toHaveProperty("heldCommand");
    }
  });

  it("drops a tab whose every pane is unrestorable rather than saving it empty", () => {
    const state = twoTabs();
    state.panes.p3 = pane("p3", { tmuxCc: { connectionId: "c1" } });

    const snap = buildSnapshot(state, WHEN);
    expect(snap.tabs.map((t) => t.title)).toEqual(["work"]);
    // The active index pointed at the tab that is gone, so it has to be brought back
    // into range or restore would select nothing.
    expect(snap.activeTabIndex).toBe(0);
  });

  it("keeps_the_tab_in_front_when_a_tmux_tab_before_it_is_left_out", () => {
    const state = twoTabs();
    const tmux = { ...state.tabs[0]!, id: "tmux", root: leaf("px"), activePaneId: "px" };
    state.panes.px = pane("px", { tmuxCc: { connectionId: "c1" } });
    state.tabs.unshift(tmux);
    for (const [at, tab] of state.tabs.slice(1).entries()) {
      expect(buildSnapshot({ ...state, activeTabId: tab.id }, WHEN).activeTabIndex).toBe(at);
    }
  });

  it("never references a pane it does not carry", () => {
    // The invariant that matters: a tree naming a pane with no entry restores as a gap.
    const state = twoTabs();
    state.panes.p1 = pane("p1", { tmuxCc: { connectionId: "c1" } });

    const snap = buildSnapshot(state, WHEN);
    const known = new Set(snap.panes.map((p) => p.id));
    for (const tab of snap.tabs) {
      for (const id of listPanes(JSON.parse(tab.tree))) {
        expect(known.has(id)).toBe(true);
      }
    }
  });

  it("falls back to a real pane when the active one is not restorable", () => {
    const state = twoTabs();
    // p2 was active in that tab.
    state.panes.p2 = pane("p2", { tmuxCc: { connectionId: "c1" } });
    const snap = buildSnapshot(state, WHEN);
    expect(snap.tabs.find((t) => t.title === "work")!.activePaneId).toBe("p1");
  });

  it("survives a tab that has no pane tree yet", () => {
    // The state between creating a tab and opening its first pane.
    const state = twoTabs();
    state.tabs.push({
      id: "t3",
      title: "new",
      titlePinned: false,
      root: null,
      activePaneId: null,
    });
    expect(() => buildSnapshot(state, WHEN)).not.toThrow();
    expect(buildSnapshot(state, WHEN).tabs).toHaveLength(2);
  });
});

describe("parseSnapshot", () => {
  const round = (state: SnapshotSource) => JSON.stringify(buildSnapshot(state, WHEN));

  it("round-trips what buildSnapshot wrote", () => {
    const parsed = parseSnapshot(round(twoTabs()))!;
    expect(parsed.tabs).toHaveLength(2);
    expect(parsed.panes).toHaveLength(3);
    expect(parsed.activeTabIndex).toBe(1);
  });

  it("carries a pane's terminal profile and its environment across the restart", () => {
    // The half of a profile that cannot be resolved again from the profile itself: a
    // pane opened with `EDITOR=nvim` that came back without it would be a different
    // terminal wearing the same name, and the difference would only show up the next
    // time something opened an editor. The id travels beside it so the restored pane
    // can say what it is, not only what it runs.
    const state = twoTabs();
    state.panes.p1 = pane("p1", {
      program: "/bin/bash",
      args: ["-l"],
      env: [["EDITOR", "nvim"]],
      profileId: "work",
    });

    const restored = parseSnapshot(round(state))!.panes.find((p) => p.id === "p1")!;
    expect(restored.program).toBe("/bin/bash");
    expect(restored.env).toEqual([["EDITOR", "nvim"]]);
    expect(restored.profileId).toBe("work");

    // A pane that came from no profile carries neither field, so a snapshot of plain
    // shells stays the size and shape it was.
    const plain = parseSnapshot(round(state))!.panes.find((p) => p.id === "p3")!;
    expect(plain.env).toBeUndefined();
    expect(plain.profileId).toBeUndefined();
  });

  it("reads a pane saved with ssh as remote, and no other program", () => {
    // #486: a pane from a terminal profile that runs ssh was saved with no mark.
    for (const [program, remote] of [["ssh", true], ["/usr/bin/ssh", true], ["mosh", true], ["sshd", undefined], [7, undefined]]) {
      const read = parseSnapshot(
        JSON.stringify({ version: SESSION_VERSION, tabs: [{ tree: "{}" }], panes: [{ id: "p", program }] }),
      )!;
      expect(read.panes[0]!.remote).toBe(remote);
    }
  });

  it("drops an environment entry that is not a pair of strings", () => {
    // These go straight onto a child process's environment. A half-formed entry from a
    // truncated file or an older build must not reach `pty_spawn` as an `undefined`.
    const snapshot = {
      version: 1,
      tabs: [{ tree: serialise(leaf("p1")) }],
      panes: [
        {
          id: "p1",
          env: [["GOOD", "yes"], ["MISSING_VALUE"], "not a pair", ["N", 7], null],
          profileId: 42,
        },
      ],
    };
    const parsed = parseSnapshot(JSON.stringify(snapshot))!;
    expect(parsed.panes[0]!.env).toEqual([["GOOD", "yes"]]);
    // And an id that is not a string is not an id.
    expect(parsed.panes[0]!.profileId).toBeUndefined();
  });

  it("returns null for anything unusable rather than throwing", () => {
    // Each of these is a real way the file ends up wrong: never written, emptied,
    // truncated by a crash, or holding something else entirely.
    for (const input of [
      null,
      undefined,
      "",
      "not json",
      '{"version":1}',
      '{"version":1,"tabs":[],"panes":[]}',
      "[]",
      "null",
      '{"tabs":[{"tree":"{}"}],"panes":[{"id":"p1"}]}', // no version
    ]) {
      expect(parseSnapshot(input as string | null)).toBeNull();
    }
  });

  it("refuses a snapshot from a newer build", () => {
    // A future version may describe the layout differently. Refusing to guess beats
    // restoring something that was written to mean something else.
    const future = JSON.stringify({
      ...buildSnapshot(twoTabs(), WHEN),
      version: SESSION_VERSION + 1,
    });
    expect(parseSnapshot(future)).toBeNull();
  });

  it("keeps the layout when a single field is missing", () => {
    // Losing four panes over one absent string would be the worse outcome.
    const snapshot = {
      version: 1,
      tabs: [{ tree: serialise(leaf("p1")) }],
      panes: [{ id: "p1" }],
    };
    const parsed = parseSnapshot(JSON.stringify(snapshot))!;
    expect(parsed.panes[0]!).toEqual({ id: "p1", title: "Shell", cwd: "" });
    expect(parsed.tabs[0]!.title).toBe("Shell");
    expect(parsed.tabs[0]!.activePaneId).toBeNull();
  });

  it("skips entries that are the wrong shape, keeping the rest", () => {
    const snapshot = {
      version: 1,
      tabs: [
        { title: "good", tree: serialise(leaf("p1")), activePaneId: "p1" },
        { title: "no tree" },
        "not an object",
      ],
      panes: [{ id: "p1", title: "one", cwd: "/a" }, { title: "no id" }, 42],
    };
    const parsed = parseSnapshot(JSON.stringify(snapshot))!;
    expect(parsed.tabs).toHaveLength(1);
    expect(parsed.panes).toHaveLength(1);
  });

  it("reads a snapshot written before tabs could be renamed as unpinned", () => {
    // `SESSION_VERSION` deliberately did not move when `titlePinned` was added: a file
    // that never recorded a pin is not a file that means something else, and refusing it
    // would cost someone their whole layout over one absent boolean. Anything that is
    // not the literal `true` the writer emits reads as no pin, which is the recoverable
    // answer — a tab that follows its pane can be renamed again in one gesture, while a
    // tab wrongly pinned looks broken.
    const older = {
      version: 1,
      tabs: [{ title: "work", tree: serialise(leaf("p1")), activePaneId: "p1" }],
      panes: [{ id: "p1" }],
    };
    expect(parseSnapshot(JSON.stringify(older))!.tabs[0]!.titlePinned).toBeUndefined();

    for (const wrong of ["true", 1, {}, null]) {
      const bent = {
        ...older,
        tabs: [{ ...older.tabs[0]!, titlePinned: wrong }],
      };
      const parsed = parseSnapshot(JSON.stringify(bent))!;
      expect(parsed.tabs).toHaveLength(1);
      expect(parsed.tabs[0]!.titlePinned).toBeUndefined();
    }
  });

  it("carries a pinned title through save, load and restore", () => {
    // The whole point of the pin: a name someone typed has to still be there, and still
    // be immune to the next OSC 0, after quitting and relaunching.
    const state = twoTabs();
    state.tabs[0]!.title = "deploy";
    state.tabs[0]!.titlePinned = true;

    const written = JSON.stringify(buildSnapshot(state, WHEN));
    // Absent rather than false on the unpinned tab, so a workspace nobody has renamed
    // adds nothing to the file.
    expect(JSON.parse(written).tabs[1]!.titlePinned).toBeUndefined();

    const parsed = parseSnapshot(written)!;
    expect(parsed.tabs[0]!).toMatchObject({ title: "deploy", titlePinned: true });

    const plan = planRestore(parsed, fresh);
    expect(plan.tabs[0]!).toMatchObject({ title: "deploy", titlePinned: true });
    expect(plan.tabs[1]!.titlePinned).toBe(false);
  });

  it("a_zoom_is_saved_and_comes_back_on_the_same_pane", () => {
    // Spec 051, Q8's default: a zoom is part of an arrangement, so a relaunch keeps it,
    // on the pane that stands in for the one that was zoomed.
    const state = twoTabs();
    state.tabs[0]!.zoomedPaneId = "p2";

    const written = JSON.stringify(buildSnapshot(state, WHEN));
    // Written only when set, so a workspace nobody zoomed adds nothing to the file.
    expect(JSON.parse(written).tabs[1]!.zoomedPaneId).toBeUndefined();

    const plan = planRestore(parseSnapshot(written)!, fresh);
    const p2 = plan.panes.find((p) => p.restoreKey === "p2")!;
    expect(plan.tabs[0]!.zoomedPaneId).toBe(p2.newId);
    expect(plan.tabs[1]!.zoomedPaneId).toBeNull();

    // A zoom on a pane that is not coming back is not a zoom: a tmux control-mode pane
    // is left out of the snapshot, so its zoom is too.
    const agent = twoTabs();
    agent.panes.p2 = pane("p2", { tmuxCc: { connectionId: "c1" } });
    agent.tabs[0]!.zoomedPaneId = "p2";
    expect(JSON.parse(JSON.stringify(buildSnapshot(agent, WHEN))).tabs[0]!.zoomedPaneId)
      .toBeUndefined();
  });

  it("brings an out-of-range active index back into range", () => {
    const snapshot = {
      version: 1,
      activeTabIndex: 99,
      tabs: [{ title: "only", tree: serialise(leaf("p1")) }],
      panes: [{ id: "p1" }],
    };
    expect(parseSnapshot(JSON.stringify(snapshot))!.activeTabIndex).toBe(0);
  });
});

describe("planRestore", () => {
  const snapshotOf = (state: SnapshotSource) => parseSnapshot(JSON.stringify(buildSnapshot(state, WHEN)))!;

  it("recreates the shape with new pane ids, keyed back to the saved ones", () => {
    const plan = planRestore(snapshotOf(twoTabs()), fresh);

    expect(plan.tabs.map((t) => t.title)).toEqual(["work", "logs"]);
    expect(paneCount(plan.tabs[0]!.root)).toBe(2);
    expect(plan.panes).toHaveLength(3);

    // Processes cannot be revived, so every pane is new — but each remembers which
    // saved pane it replaces, which is how its stored output is found.
    for (const p of plan.panes) {
      expect(p.newId).not.toBe(p.restoreKey);
      expect(p.restoreKey).toMatch(/^p\d$/);
    }
    // The tree refers to the new ids, not the saved ones.
    expect(listPanes(plan.tabs[0]!.root).every((id) => id.startsWith("new-"))).toBe(true);
  });

  it("carries the program forward, so an SSH pane restores as SSH", () => {
    const plan = planRestore(snapshotOf(twoTabs()), fresh);
    const remote = plan.panes.find((p) => p.restoreKey === "p2")!;
    expect(remote.program).toBe("ssh");
    expect(remote.args).toEqual(["build-box"]);
    expect(remote.remote).toBe(true);
  });

  it("carries the supervisor's own pane id forward, which is the only thing a reattach can ask for", () => {
    // A pane's id here names a rectangle and is regenerated on every launch, which is
    // why `restoreKey` exists at all. The supervisor's id is the other one: it names a
    // pseudo-terminal in the process that owns it, and a daemon asked about anything
    // else has never heard of it. Losing it between the file and the plan means every
    // restored pane starts a fresh shell however many of them are still running.
    const state = twoTabs();
    state.panes.p1 = pane("p1", { backendId: "pane_owned_by_the_daemon" });

    const plan = planRestore(snapshotOf(state), fresh);
    expect(plan.panes.find((p) => p.restoreKey === "p1")!.backendId).toBe(
      "pane_owned_by_the_daemon",
    );
    // And a pane that was never given one carries none, so nothing is asked about it.
    expect(plan.panes.find((p) => p.restoreKey === "p3")!.backendId).toBeUndefined();
  });

  it("saves_the_session_of_a_pane_whose_tab_nobody_has_opened_since_the_launch", () => {
    // It holds only the question, and a snapshot without it would lose a shell that runs (#992).
    const state = twoTabs();
    state.panes.p1 = pane("p1", { attachId: "pane_not_asked_for_yet" });
    const plan = planRestore(snapshotOf(state), fresh);
    expect(plan.panes.find((p) => p.restoreKey === "p1")!.backendId).toBe("pane_not_asked_for_yet");
  });

  it("reads a file written before supervisor ids existed as having nothing to reattach to", () => {
    // `SESSION_VERSION` deliberately did not move for `backendId`, on the same reading
    // `titlePinned` was added under. The absence of the field is not a gap to guess at:
    // it says this snapshot recorded no session id, which is exactly right for a file
    // written by a build that could not have had one.
    const older = parseSnapshot(
      JSON.stringify({
        version: 1,
        tabs: [{ title: "t", tree: serialise(leaf("p1")), activePaneId: "p1" }],
        panes: [{ id: "p1", title: "Shell", cwd: "/a" }],
      }),
    )!;

    const plan = planRestore(older, fresh);
    expect(plan.tabs).toHaveLength(1);
    expect(plan.panes[0]!.backendId).toBeUndefined();
  });

  it("drops a leaf whose pane entry is missing and collapses the tree around it", () => {
    // The layout and the pane list are stored separately, so they can disagree — a
    // partial write, or an edited file.
    const snapshot = snapshotOf(twoTabs());
    snapshot.panes = snapshot.panes.filter((p) => p.id !== "p1");

    const plan = planRestore(snapshot, fresh);
    const work = plan.tabs.find((t) => t.title === "work")!;
    // One pane left, and no split wrapping a single child.
    expect(paneCount(work.root)).toBe(1);
    expect(work.root.type).toBe("leaf");
  });

  it("leaves out a tab with nothing left in it", () => {
    const snapshot = snapshotOf(twoTabs());
    snapshot.panes = snapshot.panes.filter((p) => p.id === "p3");

    const plan = planRestore(snapshot, fresh);
    // An empty tab is a puzzle, not a restored session.
    expect(plan.tabs.map((t) => t.title)).toEqual(["logs"]);
    expect(plan.activeTabIndex).toBe(0);
  });

  it("creates one pane per saved pane even if a tree names it twice", () => {
    // A malformed tree must not produce two panes sharing an id, which would make
    // focus and close operations act on the wrong one.
    const snapshot = parseSnapshot(
      JSON.stringify({
        version: 1,
        // A tree naming the same pane in both leaves.
        tabs: [{ title: "t", tree: serialise(splitPane(leaf("p1"), "p1", "row", "p1")) }],
        panes: [{ id: "p1", cwd: "/a" }],
      }),
    )!;

    const plan = planRestore(snapshot, fresh);
    const ids = listPanes(plan.tabs[0]!.root);
    expect(new Set(ids).size).toBe(ids.length);
    expect(plan.panes).toHaveLength(1);
  });

  it("does not create a pane no tab references", () => {
    const snapshot = snapshotOf(twoTabs());
    snapshot.panes.push({ id: "orphan", title: "orphan", cwd: "/x" } as SavedPane);

    const plan = planRestore(snapshot, fresh);
    expect(plan.panes.map((p) => p.restoreKey)).not.toContain("orphan");
  });

  it("restores which tab and pane were focused", () => {
    const plan = planRestore(snapshotOf(twoTabs()), fresh);
    expect(plan.activeTabIndex).toBe(1);
    const work = plan.tabs[0]!;
    const wasActive = plan.panes.find((p) => p.restoreKey === "p2")!;
    expect(work.activePaneId).toBe(wasActive.newId);
  });

  it("picks a real pane when the focused one is gone", () => {
    const snapshot = snapshotOf(twoTabs());
    snapshot.panes = snapshot.panes.filter((p) => p.id !== "p2");
    const plan = planRestore(snapshot, fresh);
    const work = plan.tabs.find((t) => t.title === "work")!;
    expect(work.activePaneId).toBe(listPanes(work.root)[0]);
  });
});

describe("what Settings may promise about reopening the last session", () => {
  // The one sentence in the product that describes a restore *before* one happens, which
  // is the one place a claim can run ahead of the evidence. 09-daemon.md: the banner may
  // not be strengthened until stage 2 is observed, and a mixed restore must distinguish
  // its panes — so this sentence is chosen from what a supervisor was observed to be, and
  // even then says only the shape of the answer.

  it("says the processes end with the window when the window owns them", () => {
    const said = restoreClaim("window");
    expect(said).toContain("The processes do not; they exited with the app");
    expect(said).toContain("each pane starts a fresh shell below its old output, and says so");
    // Nothing about coming back running, in the case where nothing does.
    expect(said).not.toContain("comes back running");
  });

  it("says a daemon-held pane comes back running and one it cannot hand back does not", () => {
    const said = restoreClaim("daemon");
    expect(said).toContain("comes back running");
    expect(said).toContain("the session above it is live");
    expect(said).toContain("nothing above is running");
    // The half that keeps it honest: it promises no count and no proportion, because how
    // a restore goes is settled pane by pane at the next launch.
    expect(said).toContain("Each pane says which of the two it is");
    expect(said).not.toContain("every pane");
    // And it does not carry the flat claim it replaced, which would now be false for
    // half the window.
    expect(said).not.toContain("The processes do not");
  });

  it("falls back to the weaker claim while nobody has said who owns the panes", () => {
    // The environment is fetched after the first paint, so `null` is a real state this
    // renders in. The two mistakes do not cost the same: promising a build will survive
    // a quit and losing it is worse than failing to mention that it might.
    expect(restoreClaim(null)).toBe(restoreClaim("window"));
  });

  it("says the same thing about stored output whoever owns the panes", () => {
    // A retention promise is about the database and has nothing to do with supervisors;
    // if it ever appears in one wording and not the other, one of them is a surface
    // where the deletion is not disclosed.
    for (const owner of ["window", "daemon", null] as const) {
      expect(restoreClaim(owner)).toContain("Switching this off deletes it and says whether that worked");
      expect(restoreClaim(owner)).toContain("saved unencrypted, every 30 seconds");
    }
  });
});

describe("planRestore of a command held because the host could not say (#489)", () => {
  const held = { program: "ssh", args: ["-t", "box"], unasked: true as const };
  const plan = (pane: Partial<SavedPane>, answer: boolean | null) =>
    planRestore(
      {
        version: SESSION_VERSION,
        savedAt: "",
        tabs: [{ title: "t", titlePinned: false, tree: serialise(leaf("p")), activePaneId: "p" }],
        panes: [{ id: "p", title: "t", cwd: "/work", ...pane }],
        activeTabIndex: 0,
      },
      (p) => `new_${p.id}`,
      () => answer,
    ).panes[0]!;

  it("runs it as the remote pane it was, where the host now says it starts no agent", () => {
    const pane = plan({ heldCommand: held }, false);
    expect(pane).toMatchObject({ program: "ssh", args: ["-t", "box"], remote: true });
    expect(pane.heldCommand).toBeUndefined();
  });

  it("keeps it held, still to be asked, while the host cannot say", () => {
    expect(plan({ heldCommand: held }, null).heldCommand).toEqual(held);
  });
});

describe("startsAgent", () => {
  const names = ["claude", "codex", "gemini", "cursor-agent", "Review Assistant"];
  const starts = (program: string, ...args: string[]) => startsAgent({ program, args }, names);

  it.each([
    ["claude"],
    ["/opt/homebrew/bin/claude", "--resume", "s1", "go"],
    ["Claude"],
    ["claude-work"],
    ["/opt/tools/Review Assistant", "go"],
    ["env", "X=1", "claude"],
    ["/usr/bin/env", "-Sclaude", "-p", "status"],
    ["env", "-vSclaude -p status"],
    // `env -S` reads `\_`, `\t` and the like as a space and `\c` as the end (#484).
    ["/usr/bin/env", "-Sclaude\\_-p\\_status"],
    ["env", "-S", "\\tclaude\\t-p"],
    ["env", "-Sclaude\\cignored"],
    ["sh", "-c", "exec env 2>/dev/null -S 'claude\\_-p'"],
    // The shell's own escapes first, then env's.
    ["/bin/sh", "-c", "exec /usr/bin/env -S \\claude\\\\_-p\\\\_status"],
    ["npx", "-y", "@openai/codex@latest", "exec", "x"],
    ["npx", "@google/gemini-cli"],
    ["sudo", "-u", "me", "timeout", "5", "codex"],
    ["/bin/zsh", "-lc", "cd ~/work && claude 'go'"],
    ["zsh", "-c", 'x="cl""aude"; $x'],
    ["bash", "-c", "(claude;true)"],
    ["tmux", "new-session", "-s", "x", "claude"],
    ["docker", "run", "-it", "img", "claude"],
    ["ssh", "box", "claude", "-p", "go"],
    ["ssh", "-t", "-p", "22", "box", "cd x && codex"],
    ["ssh", "-o", "RemoteCommand=claude -p status", "box"],
    ["/usr/bin/ssh", "-oRemoteCommand=claude", "box"],
    ["ssh", "-to", "RemoteCommand claude", "box"],
  ])("is true of %s %s %s %s %s %s", (...command) => {
    expect(starts(...(command as [string, ...string[]]))).toBe(true);
  });

  it.each([
    ["/bin/zsh"],
    ["/bin/zsh", "-l"],
    ["ssh", "-t", "build-box"],
    // What Tervin's own Connections panel runs, for a host and a user named after an agent.
    ["ssh", "-t", "-o", "SendEnv=LC_TERVIN", "claude"],
    ["ssh", "-p", "22", "-l", "codex", "claude-box"],
    ["ssh", "codex@box"],
    ["ssh", "-i", "/Users/me/.ssh/claude", "box"],
    ["vim", "/Users/me/.claude/settings.json"],
    ["tail", "-f", "claudette.log"],
    ["tmux", "new-session", "-A", "-s", "work"],
    // Only what an escape spells counts, not that the words `env -S` are there.
    ["/usr/bin/env", "/usr/bin/printf", "%s\\n", "env", "-S"],
    // No `env` to read the escape, so `\n` parts nothing.
    ["/usr/bin/printf", "claude\\n"],
  ])("is false of %s %s %s %s %s %s", (...command) => {
    expect(starts(...(command as [string, ...string[]]))).toBe(false);
  });
});

describe("startsAgent of an agent the person calls ssh", () => {
  it("holds it, and still reads only the words ssh runs for an agent called anything else", () => {
    const ssh = { program: "/opt/agents/ssh", args: [] };
    expect(startsAgent(ssh, ["ssh"])).toBe(true);
    expect(startsAgent({ ...ssh, program: "/opt/claude/ssh" }, ["claude"])).toBe(false);
  });
});

describe("heldCommandLine", () => {
  it("is_a_command_and_not_a_string_where_the_program_needs_quoting", () => {
    // PowerShell prints a quoted word in command position rather than running it.
    expect(heldCommandLine({ program: "/opt/tools/Review Assistant", args: ["go on"] })).toBe(
      "env '/opt/tools/Review Assistant' 'go on'",
    );
    expect(heldCommandLine({ program: "claude", args: [] })).toBe("claude");
  });
});

describe("each window's own saved session (#330)", () => {
  it("keeps_main_on_the_id_saved_before_there_were_windows", () => {
    expect(sessionIdFor("main")).toBe("last-session");
    expect(isWindowSessionId(sessionIdFor("main"))).toBe(false);
  });

  it("gives_a_later_window_its_own_id_the_host_can_read_back", () => {
    // `window::saved_window` in the host reads this spelling.
    expect(sessionIdFor("main-2")).toBe("last-session@main-2");
    expect(isWindowSessionId(sessionIdFor("main-2"))).toBe(true);
    expect(isWindowSessionId("layout:abc")).toBe(false);
  });
});
