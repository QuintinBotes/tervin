/**
 * The Deck's history, read back from the only place a Thread survives a window.
 *
 * Reported while testing plan mode: *"I do not see the history in the agents tab"*, next
 * to a database holding ten Threads and 2,520 events. The Deck is built from this store's
 * in-memory map, which a window fills as Threads start — so a relaunched window drew **"No
 * agent Threads yet"**, which is not merely unhelpful. It is false about the one thing the
 * surface exists to list.
 *
 * This replaces the session-snapshot route added for spec 37.4. That recorded the
 * unfinished Threads at quit time; the database knows the same thing and more — the
 * Threads that *finished*, and the ones from before this session — and it knows them
 * whether or not a snapshot was ever written. Two writers of `threads` at launch would
 * race, and the one that knows less would sometimes win.
 */
import { storedPage } from "../storedpage.harness";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { useWorkspace } from "./store";

function stored(id: string, state: string, extra: Partial<api.StoredThread> = {}) {
  return {
    id,
    agent: { runtime_id: "claude-code", display_name: "Claude Code" },
    state,
    task_title: `work on ${id}`,
    cwd: "/repo",
    created_at: "2026-08-24T10:00:00Z",
    updated_at: "2026-08-24T10:30:00Z",
    has_plan: false,
    ...extra,
  } as api.StoredThread;
}

beforeEach(() => {
  useWorkspace.setState({ threads: {}, threadsLoaded: "pending" });
  vi.restoreAllMocks();
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("the Threads a relaunched window knows about", () => {
  it("puts the ones this project has already run on the Deck", async () => {
    vi.spyOn(api, "threadsRecent").mockResolvedValue([
      stored("t1", "completed"),
      stored("t2", "failed"),
    ]);

    await useWorkspace.getState().loadRecentThreads();

    const threads = useWorkspace.getState().threads;
    expect(Object.keys(threads).sort()).toEqual(["t1", "t2"]);
    expect(threads.t1!.title).toBe("work on t1");
    expect(useWorkspace.getState().threadsLoaded).toBe("loaded");
  });

  it("marks one whose stored state was not terminal as cut off", async () => {
    // Nothing loaded from disk is running: a Thread holds an agent process that is a
    // child of the window. A row whose *stored* state was mid-flight is therefore one
    // that was interrupted rather than one that finished — derived here, because the
    // database knows it whether or not a snapshot was written at quit time.
    vi.spyOn(api, "threadsRecent").mockResolvedValue([
      stored("cut", "waiting_for_permission", { cwd: "/repo/crates" }),
      stored("done", "completed"),
    ]);

    await useWorkspace.getState().loadRecentThreads();

    const threads = useWorkspace.getState().threads;
    expect(threads.cut!.interruptedByRestart).toEqual({
      wasDoing: "waiting_for_permission",
      cwd: "/repo/crates",
    });
    // And a Thread that really finished is not dressed up as one that was cut off.
    expect(threads.done!.interruptedByRestart).toBeUndefined();
  });

  it("offers_resume_only_for_a_row_whose_launch_and_session_the_host_recorded", async () => {
    vi.spyOn(api, "threadsRecent").mockResolvedValue([
      stored("ready", "completed", { launch: { profile_id: "claude" }, resume_id: "sess-1" }),
      stored("nosession", "executing", { launch: { profile_id: "claude" }, resume_id: null }),
      stored("older", "executing", { resume_id: "sess-2" }),
    ]);
    const resume = vi.spyOn(api, "threadResume");

    await useWorkspace.getState().loadRecentThreads();

    const threads = useWorkspace.getState().threads;
    expect(threads.ready!.resumable).toEqual({ can: true });
    expect(threads.nosession!.resumable).toEqual({
      can: false,
      why: "Claude Code reported no session id for this Thread, so there is nothing to resume.",
    });
    expect(threads.older!.resumable).toMatchObject({ can: false });
    expect((threads.older!.resumable as { why: string }).why).toContain(
      "no record of how this Thread was launched",
    );
    // Loading them resumes nothing: only a press does.
    expect(resume).not.toHaveBeenCalled();
  });

  it("never claims a loaded row is running", async () => {
    // The composer and every count read `info`. A stored row has no session behind it,
    // and inventing one would make a dead Thread look ready for a prompt.
    vi.spyOn(api, "threadsRecent").mockResolvedValue([stored("t1", "executing")]);
    await useWorkspace.getState().loadRecentThreads();
    expect(useWorkspace.getState().threads.t1!.info).toBeNull();
    expect(useWorkspace.getState().threads.t1!.events).toEqual([]);
  });

  it("a_row_whose_session_the_host_still_holds_after_a_webview_reload_carries_that_session", async () => {
    // #300. A reload loses the window and not the host: a Thread between turns is still in
    // the registry, and reading it as a record left End Thread and Kill off with nothing
    // else in the window able to end it.
    const info = {
      thread_id: "held",
      profile_id: "p_codex",
      runtime_id: "codex",
      running: false,
      accepts_input: true,
      turn_active: false,
      capabilities: {},
      permissions: { mode: "codex sandbox" },
    } as unknown as api.ThreadInfo;
    vi.spyOn(api, "threadsRecent").mockResolvedValue([
      stored("held", "awaiting_input"),
      stored("gone", "awaiting_input"),
    ]);
    vi.spyOn(api, "threadInfo").mockImplementation(async (id) => (id === "held" ? info : null));

    await useWorkspace.getState().loadRecentThreads();

    await vi.waitFor(() => expect(useWorkspace.getState().threads.held!.info).toBe(info));
    const { held, gone } = useWorkspace.getState().threads;
    // The state this host last wrote, not the placeholder a record is given.
    expect(held!.state).toBe("awaiting_input");
    expect(held!.interruptedByRestart).toBeUndefined();
    // Its events are still read when it is opened.
    expect(held!.storedOnly).toBe(true);
    expect(gone!.info).toBeNull();
    expect(gone!.interruptedByRestart).toEqual({ wasDoing: "awaiting_input", cwd: "/repo" });
  });

  it("lets a live Thread outrank its own stored row", async () => {
    // The row is what was last written to disk; the view is what is happening now. A
    // load that landed after a Thread started would otherwise replace a running Thread
    // with a snapshot of it.
    useWorkspace.setState({
      threads: {
        t1: {
          id: "t1",
          profileId: "p",
          runtimeId: "claude-code",
          title: "live",
          state: "executing",
          events: [{ id: "e" }],
          capabilities: null,
          permissions: null,
          info: { running: true },
        } as never,
      },
    });
    vi.spyOn(api, "threadsRecent").mockResolvedValue([stored("t1", "completed")]);

    await useWorkspace.getState().loadRecentThreads();

    const live = useWorkspace.getState().threads.t1!;
    expect(live.title).toBe("live");
    expect(live.state).toBe("executing");
    expect(live.events).toHaveLength(1);
  });

  it("says a read failed rather than saying there are none", async () => {
    // "None" and "could not read" are different answers and only the first is news.
    vi.spyOn(api, "threadsRecent").mockRejectedValue(new Error("database is locked"));

    await useWorkspace.getState().loadRecentThreads();

    expect(useWorkspace.getState().threadsLoaded).toBe("failed");
    expect(useWorkspace.getState().threads).toEqual({});
  });

  it("reports an empty project as empty rather than as unread", async () => {
    vi.spyOn(api, "threadsRecent").mockResolvedValue([]);
    await useWorkspace.getState().loadRecentThreads();
    expect(useWorkspace.getState().threadsLoaded).toBe("loaded");
  });

  it("carries_whether_a_stored_thread_ever_proposed_a_plan", async () => {
    // The Deck offers a route to the Plan surface on the strength of this, and a stored
    // row's events are not loaded — so the question is answered by the event store
    // rather than guessed at, and a Thread with no plan gets no route.
    vi.spyOn(api, "threadsRecent").mockResolvedValue([
      stored("planned", "completed", { has_plan: true }),
      stored("plain", "completed"),
    ]);

    await useWorkspace.getState().loadRecentThreads();

    expect(useWorkspace.getState().threads.planned!.hasPlan).toBe(true);
    expect(useWorkspace.getState().threads.plain!.hasPlan).toBe(false);
  });
});

describe("opening a Thread asks the registry when the row has no answer", () => {
  const info = { thread_id: "t1", running: false, accepts_input: true } as unknown as api.ThreadInfo;

  it("a_row_built_by_a_link_before_the_history_read_still_learns_its_session_is_held", async () => {
    // #300. A link or a search opens a row before `loadRecentThreads` has merged it, and
    // the merge never overwrites a row that exists; the open itself has to ask.
    vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([]));
    vi.spyOn(api, "threadInfo").mockResolvedValue(info);
    await useWorkspace.getState().openStoredThread("t1");
    await vi.waitFor(() => expect(useWorkspace.getState().threads.t1!.info).toBe(info));
  });

  it("an_answer_written_while_the_events_were_on_their_way_is_not_undone_by_them", async () => {
    // #315. A stop's `null` landing during the read must not be replaced by the positive
    // answer the row had before it.
    let deliver!: (page: api.ThreadPage) => void;
    vi.spyOn(api, "threadEvents").mockReturnValue(new Promise((done) => (deliver = done)));
    vi.spyOn(api, "threadInfo").mockResolvedValue(null);
    useWorkspace.setState({
      threads: {
        t1: { id: "t1", profileId: "", runtimeId: "codex", title: "t", state: "idle", events: [],
          capabilities: null, permissions: null, paneId: null, info, storedOnly: true },
      },
    });
    const opening = useWorkspace.getState().openStoredThread("t1");
    useWorkspace.setState((s) => ({ threads: { ...s.threads, t1: { ...s.threads.t1!, info: null } } }));
    deliver(storedPage([]));
    await opening;
    expect(useWorkspace.getState().threads.t1!.info).toBeNull();
  });

  it("a_recorded_thread_opens_on_its_newest_events_in_its_latest_state", async () => {
    // Spec 037 T112, #357. The read holds the newest events and the opening ones, so the state
    // is the record's own last, with its title and its pane from its first events.
    // The title is what was typed, and not the output attached before it (#1001).
    const events = [
      { id: "e1", payload: { type: "thread.started" }, links: [{ pane_id: "p9" }], agent: { runtime_id: "codex" } },
      { id: "e2", payload: { type: "user.prompted", text: "🦀 printed\n\nFix the parser", attached: 11 }, links: [] },
      { id: "e3", payload: { type: "thread.state", state: "working" }, links: [] },
      { id: "e6001", payload: { type: "thread.failed" }, links: [] },
    ] as unknown as api.TervinEvent[];
    vi.spyOn(api, "threadEvents").mockResolvedValue(
      storedPage(events, { omitted: 998, before: "e3", unreadable: 2 }),
    );
    vi.spyOn(api, "threadInfo").mockResolvedValue(null);
    await useWorkspace.getState().openStoredThread("t1");
    expect(useWorkspace.getState().threads.t1!).toMatchObject({
      state: "failed",
      title: "Fix the parser",
      paneId: "p9",
      eventsCut: false,
      eventsOmitted: 998,
      eventsBefore: "e3",
      eventsUnreadable: 2,
    });
  });

  it("a_live_event_the_read_left_out_for_its_age_does_not_come_back_at_the_end", async () => {
    const ev = (id: string) => ({ id, thread_id: "t1", payload: { type: "agent.message" }, links: [] }) as unknown as api.TervinEvent;
    vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([ev("e2")], { omitted: 1, before: "e2" }));
    vi.spyOn(api, "threadInfo").mockResolvedValue(null);
    useWorkspace.setState({
      threads: {
        t1: { id: "t1", profileId: "", runtimeId: "codex", title: "t", state: "executing", events: [ev("e1"), ev("e2"), ev("e3")],
          capabilities: null, permissions: null, paneId: null, info: null, storedOnly: true },
      },
    });
    await useWorkspace.getState().openStoredThread("t1");
    expect(useWorkspace.getState().threads.t1!.events.map((e) => e.id)).toEqual(["e2", "e3"]);
  });

  /** Read `page` into a row that has `heard` these live, and say what the row then holds. */
  async function readBeside(heard: api.TervinEvent[], page: api.ThreadPage) {
    vi.spyOn(api, "threadEvents").mockResolvedValue(page);
    vi.spyOn(api, "threadInfo").mockResolvedValue(null);
    useWorkspace.setState({
      threads: {
        t1: { id: "t1", profileId: "", runtimeId: "codex", title: "t", state: "executing", events: heard,
          capabilities: null, permissions: null, paneId: null, info: null, storedOnly: true },
      },
    });
    await useWorkspace.getState().openStoredThread("t1");
    return useWorkspace.getState().threads.t1!.events.map((e) => e.id);
  }
  const at = (n: number, type = "agent.message", extra: Partial<api.TervinEvent> = {}) =>
    ({ id: `e${n}`, thread_id: "t1", ts: `2026-12-22T09:00:0${n}Z`, payload: { type }, links: [], ...extra }) as unknown as api.TervinEvent;

  it("a_live_event_older_than_everything_read_does_not_come_back_as_the_newest", async () => {
    expect(await readBeside([at(1)], storedPage([at(2), at(3)], { omitted: 1, before: "e2" }))).toEqual(["e2", "e3"]);
    // One newer than everything read has not been stored yet, and is the newest.
    expect(await readBeside([at(4)], storedPage([at(2), at(3)]))).toEqual(["e2", "e3", "e4"]);
  });

  it("a_heartbeat_the_read_folded_away_does_not_come_back_after_what_ended_it", async () => {
    const [h1, h2, h3] = [1, 2, 3].map((n) => at(n, "reasoning.progress"));
    expect(await readBeside([h2!, h3!, at(4)], storedPage([h1!, h3!, at(4)]))).toEqual(["e1", "e3", "e4"]);
  });

  it("a_live_event_that_could_not_be_stored_goes_back_where_it_was_heard", async () => {
    const lost = at(2, "agent.message", { unstored: true });
    expect(await readBeside([at(1), lost, at(3)], storedPage([at(1), at(3)]))).toEqual(["e1", "e2", "e3"]);
  });

  it("another_observation_keeps_what_is_said_to_be_missing", () => {
    useWorkspace.setState({
      threads: {
        t1: { id: "t1", profileId: "", runtimeId: "scf", title: "t", state: "executing", events: [at(1)],
          capabilities: null, permissions: null, paneId: null, info: null,
          eventsOmitted: 998, eventsBefore: "e1", eventsUnreadable: 2, eventsCut: false },
      },
    });
    useWorkspace.getState().observeThread({
      id: "t1", agent: { runtime_id: "scf", display_name: "SCF", tier: "observed" }, state: "completed",
      task_title: "t", project: null, cwd: null, pane_id: null, resume_id: null,
    } as unknown as api.ObservedThread);
    expect(useWorkspace.getState().threads.t1!).toMatchObject({
      state: "completed", eventsOmitted: 998, eventsBefore: "e1", eventsUnreadable: 2, eventsCut: false,
    });
  });

  it("a_failed_read_beside_live_events_says_so_and_the_next_open_asks_again", async () => {
    const live = { id: "e1", thread_id: "t1", payload: { type: "agent.message" }, links: [] } as unknown as api.TervinEvent;
    const read = vi.spyOn(api, "threadEvents").mockRejectedValue(new Error("the database is locked"));
    vi.spyOn(api, "threadInfo").mockResolvedValue(null);
    useWorkspace.setState({
      notices: [],
      threads: {
        t1: { id: "t1", profileId: "", runtimeId: "codex", title: "t", state: "executing", events: [live],
          capabilities: null, permissions: null, paneId: null, info: null, storedOnly: true },
      },
    });
    await useWorkspace.getState().openStoredThread("t1");
    expect(useWorkspace.getState().notices.join(" ")).toContain("the database is locked");
    await useWorkspace.getState().openStoredThread("t1");
    expect(read).toHaveBeenCalledTimes(2);
  });
});

describe("opening a running Thread that has recorded no state yet (#426)", () => {
  it("keeps_the_state_the_row_has", async () => {
    const started = { id: "e1", payload: { type: "thread.started" }, links: [], agent: { runtime_id: "codex" } };
    vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([started] as unknown as api.TervinEvent[]));
    vi.spyOn(api, "threadInfo").mockResolvedValue(null);
    useWorkspace.setState({
      threads: {
        t1: { id: "t1", profileId: "", runtimeId: "codex", title: "t", state: "executing", events: [],
          capabilities: null, permissions: null, paneId: null, info: null, storedOnly: true },
      },
    });
    await useWorkspace.getState().openStoredThread("t1");
    expect(useWorkspace.getState().threads.t1!.state).toBe("executing");
  });
});

describe("opening a row a restart cut off (#413)", () => {
  it("keeps_its_deck_state_when_the_registry_does_not_hold_the_session", async () => {
    // Its last stored state says `executing`, and nothing is executing.
    const working = { id: "e1", payload: { type: "thread.state", state: "executing" }, links: [] };
    vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([working] as unknown as api.TervinEvent[]));
    vi.spyOn(api, "threadInfo").mockResolvedValue(null);
    useWorkspace.setState({
      threads: {
        t1: { id: "t1", profileId: "", runtimeId: "codex", title: "t", state: "idle", events: [],
          capabilities: null, permissions: null, paneId: null, info: null, storedOnly: true,
          interruptedByRestart: { wasDoing: "executing", cwd: "/repo" } },
      },
    });
    await useWorkspace.getState().openStoredThread("t1");
    await vi.waitFor(() => expect(api.threadInfo).toHaveBeenCalled());
    const t1 = useWorkspace.getState().threads.t1!;
    expect(t1.state).toBe("idle");
    expect(t1.interruptedByRestart).toEqual({ wasDoing: "executing", cwd: "/repo" });
  });

  it("takes_its_stored_state_back_when_the_registry_holds_the_session", async () => {
    vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([]));
    vi.spyOn(api, "threadInfo").mockResolvedValue({ thread_id: "t1", running: true } as unknown as api.ThreadInfo);
    useWorkspace.setState({
      threads: {
        t1: { id: "t1", profileId: "", runtimeId: "codex", title: "t", state: "idle", events: [],
          capabilities: null, permissions: null, paneId: null, info: null, storedOnly: true,
          interruptedByRestart: { wasDoing: "executing", cwd: "/repo" } },
      },
    });
    await useWorkspace.getState().openStoredThread("t1");
    await vi.waitFor(() => expect(useWorkspace.getState().threads.t1!.state).toBe("executing"));
    expect(useWorkspace.getState().threads.t1!.interruptedByRestart).toBeUndefined();
  });
});

describe("a worktree a stop kept (#360)", () => {
  it("is_still_on_the_row_after_its_history_is_read", async () => {
    vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([]));
    vi.spyOn(api, "threadInfo").mockResolvedValue(null);
    useWorkspace.setState({
      threads: {
        t1: { id: "t1", profileId: "", runtimeId: "codex", title: "t", state: "completed", events: [],
          capabilities: null, permissions: null, paneId: null, info: null, storedOnly: true,
          keptWorktree: "/wt/t1" },
      },
    });
    await useWorkspace.getState().openStoredThread("t1");
    expect(useWorkspace.getState().threads.t1!.keptWorktree).toBe("/wt/t1");
  });
});

describe("opening a row read back from history (#393)", () => {
  it("keeps_the_fields_the_disk_read_does_not_carry", async () => {
    // Rebuilt from the read alone, the row lost its Role and `storedOnly`, and with the last
    // stored row gone Clear history went too.
    vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([]));
    vi.spyOn(api, "threadInfo").mockResolvedValue(null);
    useWorkspace.setState({
      threads: {
        t1: { id: "t1", profileId: "", runtimeId: "codex", title: "t", state: "completed", events: [],
          capabilities: null, permissions: null, paneId: null, info: null, storedOnly: true,
          hasPlan: true, role: { id: "r1", name: "Reviewer", glyph: null, colour: "teal" } },
      },
    });
    await useWorkspace.getState().openStoredThread("t1");
    const t1 = useWorkspace.getState().threads.t1!;
    expect(t1.storedOnly).toBe(true);
    expect(t1.hasPlan).toBe(true);
    expect(t1.role?.id).toBe("r1");
  });
});

describe("a live event the history read already installed (#394)", () => {
  it("is_not_drawn_a_second_time", async () => {
    // A handoff receipt is persisted, then broadcast: a read in between installs it first.
    const receipt = { id: "e1", thread_id: "t1", payload: { type: "handoff.received" }, links: [] };
    vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([receipt] as unknown as api.TervinEvent[]));
    vi.spyOn(api, "threadInfo").mockResolvedValue(null);
    useWorkspace.setState({
      threads: {
        t1: { id: "t1", profileId: "", runtimeId: "codex", title: "t", state: "completed", events: [],
          capabilities: null, permissions: null, paneId: null, info: null, storedOnly: true },
      },
    });
    await useWorkspace.getState().openStoredThread("t1");
    useWorkspace.getState().appendThreadEvent(receipt as unknown as api.TervinEvent);
    expect(useWorkspace.getState().threads.t1!.events.map((e) => e.id)).toEqual(["e1"]);
  });
});

describe("opening a read-back row that holds only live events (#395)", () => {
  it("reads_its_history_once_and_keeps_the_live_events_after_it", async () => {
    const ev = (id: string) => ({ id, thread_id: "t1", payload: { type: "agent.message" }, links: [] }) as unknown as api.TervinEvent;
    const read = vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([ev("e1"), ev("e2")]));
    vi.spyOn(api, "threadInfo").mockResolvedValue(null);
    useWorkspace.setState({
      activeThreadId: null,
      threads: {
        t1: { id: "t1", profileId: "", runtimeId: "codex", title: "t", state: "executing", events: [ev("e2"), ev("e3")],
          capabilities: null, permissions: null, paneId: null, info: null, storedOnly: true },
      },
    });
    await useWorkspace.getState().openStoredThread("t1");
    await useWorkspace.getState().openStoredThread("t1");
    const t1 = useWorkspace.getState().threads.t1!;
    expect(t1.events.map((e) => e.id)).toEqual(["e1", "e2", "e3"]);
    expect(t1.state).toBe("executing");
    expect(useWorkspace.getState().activeThreadId).toBe("t1");
    expect(read).toHaveBeenCalledTimes(1);
  });
});

describe("an event that arrives while a stored Thread's record is read (#425)", () => {
  const ev = (id: string, payload: object = { type: "agent.message" }) =>
    ({ id, thread_id: "t1", payload, links: [] }) as unknown as api.TervinEvent;
  /** Open `t1`, let `meanwhile` happen while its read is out, then answer with `record`. */
  async function openDuring(meanwhile: () => void, record: api.TervinEvent[]) {
    let answer!: (page: api.ThreadPage) => void;
    vi.spyOn(api, "threadEvents").mockReturnValue(new Promise((done) => (answer = done)));
    vi.spyOn(api, "threadInfo").mockResolvedValue(null);
    const opening = useWorkspace.getState().openStoredThread("t1");
    meanwhile();
    answer(storedPage(record));
    await opening;
    return useWorkspace.getState().threads.t1!;
  }
  const row = () =>
    useWorkspace.setState({
      threads: {
        t1: { id: "t1", profileId: "", runtimeId: "codex", title: "t", state: "executing", events: [],
          capabilities: null, permissions: null, paneId: null, info: null, storedOnly: true },
      },
    });
  const live = (event: api.TervinEvent) => useWorkspace.getState().appendThreadEvent(event);

  it("stays_on_the_timeline_after_the_record_and_once", async () => {
    row();
    const t1 = await openDuring(() => {
      live(ev("e2"));
      live(ev("e3"));
    }, [ev("e1"), ev("e2")]);
    expect(t1.events.map((e) => e.id)).toEqual(["e1", "e2", "e3"]);
  });

  it("is_there_when_the_window_had_no_row_to_hear_it_on", async () => {
    // Opened from a search before the history landed: what it says meanwhile is held.
    useWorkspace.setState({ threads: {}, heldThreadEvents: {} });
    const t1 = await openDuring(() => live(ev("e2")), [ev("e1")]);
    expect(t1.events.map((e) => e.id)).toEqual(["e1", "e2"]);
    useWorkspace.setState({ heldThreadEvents: {} });
  });

  it("is_the_state_the_thread_is_drawn_in_when_it_is_the_newest_to_carry_one", async () => {
    row();
    const t1 = await openDuring(
      () => live(ev("e2", { type: "thread.completed" })),
      [ev("e1", { type: "thread.state", state: "executing" })],
    );
    expect(t1.state).toBe("completed");
  });
});

describe("a Thread heard from and never announced (#356)", () => {
  const heard = (thread_id: string) =>
    useWorkspace.getState().appendThreadEvent({
      id: `e-${thread_id}`, seq: 1, thread_id, ts: "2026-12-10T10:00:00Z", payload: { type: "user.prompted", text: "hi" },
    } as unknown as api.TervinEvent);

  beforeEach(() => {
    vi.useFakeTimers();
    useWorkspace.setState({ threads: {}, heldThreadEvents: {}, activeThreadId: null });
    vi.spyOn(api, "threadInfo").mockResolvedValue(null);
  });
  afterEach(() => {
    vi.useRealTimers();
    useWorkspace.setState({ threads: {}, heldThreadEvents: {} });
  });

  it("is_read_from_the_history_with_what_was_heard_of_it", async () => {
    vi.spyOn(api, "threadsRecent").mockResolvedValue([stored("late", "starting")]);
    heard("late");
    useWorkspace.getState().setThreadState("late", "executing");
    await vi.advanceTimersByTimeAsync(1000);

    const s = useWorkspace.getState();
    expect(s.threads.late).toMatchObject({ title: "work on late", state: "executing", storedOnly: true });
    expect(s.threads.late!.interruptedByRestart).toBeUndefined();
    expect(s.threads.late!.events.map((e) => e.id)).toEqual(["e-late"]);
    expect(s.heldThreadEvents).toEqual({});
    expect(s.activeThreadId).toBeNull();
  });

  it("is_left_to_this_windows_own_start_until_that_is_answered", async () => {
    const recent = vi.spyOn(api, "threadsRecent").mockResolvedValue([]);
    const starting = vi.spyOn(api, "threadStartsUnanswered").mockReturnValue(1);
    heard("own");
    await vi.advanceTimersByTimeAsync(5000);
    expect(recent).not.toHaveBeenCalled();
    starting.mockReturnValue(0);
    await vi.advanceTimersByTimeAsync(1000);
    expect(recent).toHaveBeenCalledTimes(1);
  });

  it("is_asked_about_once_where_the_history_has_no_row_for_it", async () => {
    const recent = vi.spyOn(api, "threadsRecent").mockResolvedValue([]);
    for (let i = 0; i < 3; i++) {
      heard("forgotten");
      await vi.advanceTimersByTimeAsync(2000);
    }
    expect(recent).toHaveBeenCalledTimes(1);
  });
});

describe("the registry's answers, in the order they were asked", () => {
  const info = { thread_id: "t1", running: true, accepts_input: true } as unknown as api.ThreadInfo;
  const row = () => ({ id: "t1", profileId: "", runtimeId: "codex", title: "t", state: "idle" as const,
    events: [], capabilities: null, permissions: null, paneId: null, info: null });

  it("an_answer_asked_before_a_newer_one_already_written_is_dropped", async () => {
    // #315. A history read's positive answer landing after a verdict's or a stop's `null`
    // would put End Thread and Kill back on a session that is gone.
    useWorkspace.setState({ threads: { t1: row() } });
    let late!: (answer: api.ThreadInfo | null) => void;
    vi.spyOn(api, "threadInfo")
      .mockReturnValueOnce(new Promise((done) => (late = done)))
      .mockResolvedValueOnce(null);
    const first = useWorkspace.getState().refreshThreadInfo("t1");
    await useWorkspace.getState().refreshThreadInfo("t1");
    late(info);
    await first;
    expect(useWorkspace.getState().threads.t1!.info).toBeNull();
  });

  it("a_row_read_back_as_cut_off_whose_session_is_held_takes_back_the_claim", async () => {
    // A reload of the webview alone cut nothing off.
    useWorkspace.setState({
      threads: { t1: { ...row(), interruptedByRestart: { wasDoing: "executing", cwd: "/repo" } } },
    });
    vi.spyOn(api, "threadInfo").mockResolvedValue(info);
    await useWorkspace.getState().refreshThreadInfo("t1");
    const t1 = useWorkspace.getState().threads.t1!;
    expect(t1.interruptedByRestart).toBeUndefined();
    expect(t1.state).toBe("executing");
  });

  it("choosing_a_row_with_no_answer_asks_the_registry", async () => {
    // Graph's Open and a node click select a row without opening it.
    useWorkspace.setState({ threads: { t1: row() } });
    vi.spyOn(api, "threadInfo").mockResolvedValue(info);
    useWorkspace.getState().setActiveThread("t1");
    await vi.waitFor(() => expect(useWorkspace.getState().threads.t1!.info).toBe(info));
  });
});

describe("a live state on a row read back as cut off", () => {
  it("a_real_state_change_is_not_undone_by_a_later_answer_that_the_session_is_held", async () => {
    // A session pumping states was not cut off; its `idle` is a fact, not the placeholder.
    useWorkspace.setState({
      threads: {
        t2: { id: "t2", profileId: "", runtimeId: "muse", title: "t", state: "idle", events: [],
          capabilities: null, permissions: null, paneId: null, info: null,
          interruptedByRestart: { wasDoing: "understanding", cwd: "/repo" } },
      },
    });
    let answer!: (info: api.ThreadInfo | null) => void;
    vi.spyOn(api, "threadInfo").mockReturnValue(new Promise((done) => (answer = done)));
    useWorkspace.getState().setThreadState("t2", "idle");
    const asked = useWorkspace.getState().refreshThreadInfo("t2");
    answer({ thread_id: "t2", profile_id: "p_muse", running: true } as unknown as api.ThreadInfo);
    await asked;
    const t2 = useWorkspace.getState().threads.t2!;
    expect(t2.state).toBe("idle");
    expect(t2.interruptedByRestart).toBeUndefined();
    expect(t2.profileId).toBe("p_muse");
  });
});
