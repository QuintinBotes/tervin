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

    const { held, gone } = useWorkspace.getState().threads;
    expect(held!.info).toBe(info);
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
