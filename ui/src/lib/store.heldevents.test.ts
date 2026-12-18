/**
 * A Thread's first events, which used to arrive before the window knew the Thread existed.
 *
 * The race is structural rather than occasional, and it is on the host's side of the
 * wire. `thread_start` spawns the task that emits `thread://event` immediately after
 * `runtime.launch()` returns — before its own response has been serialised — so the
 * opening events of a Thread are already crossing to the webview while the call that
 * registers the Thread is still returning. `appendThreadEvent` answered an event for an
 * unknown Thread with `{}`, and `upsertThread` then wrote `events: []` over anything that
 * had landed: two ways to lose the same rows, neither of which said anything.
 *
 * **Every case here drives the out-of-order sequence explicitly**, because the ordinary
 * one proves nothing about the thing that was broken — a suite that only ever registered
 * a Thread before feeding it events was green throughout the life of the defect. The
 * events go in *first*, through the same two handlers `App.tsx` subscribes, and the
 * registration follows through the same `upsertThread` call `ThreadPanel.send` makes
 * after its `await`. What is copied from those two files is the wiring and not the
 * behaviour: a test that appended straight into the store would be asserting against a
 * sequence the product never performs.
 *
 * What this file cannot claim is the host's half — that the emit really does precede the
 * response. That is `thread_start`'s own ordering, it is what the task filing this bug
 * read out of `commands.rs`, and no test in `ui/` can observe it. What is asserted here
 * is the window's contract either way round: what arrives early is delivered, and what
 * cannot be held is reported.
 */

import { beforeEach, describe, expect, it } from "vitest";
import type * as api from "./api";
import {
  MAX_HELD_EVENTS_PER_THREAD,
  MAX_HELD_THREADS,
  useWorkspace,
  type ThreadView,
} from "./store";

const THREAD = "thr_first";

/** One event on the wire, in the shape `thread://event` delivers. */
function event(threadId: string | null, type: string, id = `${type}-1`): api.TervinEvent {
  return {
    id,
    thread_id: threadId,
    ts: "2026-08-28T09:00:00Z",
    agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "structured" },
    project: "/repo",
    cwd: "/repo",
    summary: type,
    raw: null,
    links: [],
    payload: { type },
  };
}

/**
 * The `thread://event` handler, as `App.tsx` builds it.
 *
 * The log feed's line is left out on purpose: it is not subject to the check under test —
 * `App.tsx` says so where it calls it — and including it would put a second consumer of
 * the same event between the race and the assertion.
 */
function deliver(e: api.TervinEvent): void {
  useWorkspace.getState().appendThreadEvent(e);
}

/** The `thread://state` handler, as `App.tsx` builds it. */
function announce(threadId: string, state: api.ThreadState): void {
  useWorkspace.getState().setThreadState(threadId, state);
}

/**
 * The registration half of `ThreadPanel.send`, run at the point its `await` resolves.
 *
 * `events: []` is not a simplification: it is what every caller of `upsertThread` passes,
 * because a window being told a Thread exists has no timeline to hand over — and it is
 * the half of the defect that overwrote what had already landed.
 */
function register(threadId: string, title = "run the tests"): void {
  useWorkspace.getState().upsertThread({
    id: threadId,
    profileId: "claude",
    runtimeId: "claude-code",
    title,
    state: "starting",
    events: [],
    capabilities: null,
    permissions: null,
    info: null,
  });
}

/** The `thread://observed` handler's payload, for an agent someone started in a pane. */
function observation(threadId: string): api.ObservedThread {
  return {
    id: threadId,
    agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "structured" },
    state: "executing",
    task_title: "an agent in a pane",
    project: "/repo",
    cwd: "/repo",
    pane_id: null,
    resume_id: null,
  };
}

function thread(threadId = THREAD): ThreadView | undefined {
  return useWorkspace.getState().threads[threadId];
}

function kinds(threadId = THREAD): string[] {
  return (thread(threadId)?.events ?? []).map((e) => e.payload.type);
}

beforeEach(() => {
  useWorkspace.setState({
    threads: {},
    heldThreadEvents: {},
    activeThreadId: null,
    notices: [],
    queuedPrompts: {},
  });
});

describe("events that arrive before the window has been told the Thread exists", () => {
  it("puts them on the timeline the registration creates", () => {
    deliver(event(THREAD, "thread.started"));
    deliver(event(THREAD, "user.prompted"));
    deliver(event(THREAD, "command.proposed"));

    // Nothing is drawn while they wait: a held event is not an event the window has, and
    // a Deck listing a Thread out of that buffer would be reporting an unclaimed record.
    expect(thread()).toBeUndefined();

    register(THREAD);

    expect(kinds()).toEqual(["thread.started", "user.prompted", "command.proposed"]);
  });

  it("keeps them in front of the ones that arrive after it", () => {
    deliver(event(THREAD, "thread.started"));
    register(THREAD);
    deliver(event(THREAD, "permission.requested"));

    // The order is the claim, not the count. Held events are by definition the earliest
    // ones, so a delivery that appended them would draw a Thread that asked permission
    // before it started.
    expect(kinds()).toEqual(["thread.started", "permission.requested"]);
  });

  it("stops holding them once they have been delivered", () => {
    deliver(event(THREAD, "thread.started"));
    register(THREAD);

    expect(useWorkspace.getState().heldThreadEvents).toEqual({});
  });

  it("holds nothing for an event carrying no Thread at all", () => {
    deliver(event(null, "runtime.unclassified"));

    expect(useWorkspace.getState().heldThreadEvents).toEqual({});
  });

  it("delivers them to an agent observed in a pane as well", () => {
    // The host emits `thread://observed` before this Thread's events, so this bucket
    // should never exist. The case is here because "should not" is a weaker claim than
    // "cannot", and this path used to be the one that lost them silently if it did.
    deliver(event(THREAD, "tool.requested"));

    useWorkspace.getState().observeThread(observation(THREAD));

    expect(kinds()).toEqual(["tool.requested"]);
  });
});

describe("an event both held and already on the row (#414)", () => {
  it("is_kept_once_when_the_registration_lands", () => {
    // Held while no row existed, then installed again by an open's history read.
    const started = event(THREAD, "thread.started");
    deliver(started);
    useWorkspace.setState({
      threads: {
        [THREAD]: { id: THREAD, profileId: "", runtimeId: "claude-code", title: "t", state: "idle",
          events: [started], capabilities: null, permissions: null, info: null, storedOnly: true },
      },
    });

    register(THREAD);

    expect(kinds()).toEqual(["thread.started"]);
  });
});

describe("the state announced before the window has been told the Thread exists", () => {
  it("is the state the Thread is registered with, not the one the response carried", () => {
    // The whole turn inside the race window, which is what the pre-`Holds` contract made
    // ordinary: the agent failed before `thread_start`'s response reached the webview.
    deliver(event(THREAD, "thread.started"));
    announce(THREAD, "failed");

    register(THREAD);

    // `register` writes `starting`, because that is what the response says. Believing it
    // over what the running agent announced is how the Deck came to show a session that
    // had already ended as working, in a directory nothing was running in.
    expect(thread()?.state).toBe("failed");
  });

  it("does not invent a Thread out of a state on its own", () => {
    announce(THREAD, "failed");

    expect(thread()).toBeUndefined();
  });
});

describe("what will not fit", () => {
  it("keeps the first events rather than the last, and says how many it lost", () => {
    for (let i = 0; i < MAX_HELD_EVENTS_PER_THREAD + 3; i += 1) {
      deliver(event(THREAD, i === 0 ? "thread.started" : "tool.requested", `e${i}`));
    }

    register(THREAD, "run the tests");

    const events = thread()?.events ?? [];
    expect(events).toHaveLength(MAX_HELD_EVENTS_PER_THREAD);
    // The first, not the last. The events this buffer exists to save are a Thread's
    // opening ones, so evicting the oldest to make room would discard exactly what the
    // race takes.
    expect(events[0]?.id).toBe("e0");
    expect(events[0]?.payload.type).toBe("thread.started");

    const notices = useWorkspace.getState().notices;
    expect(notices).toHaveLength(1);
    // The number and the Thread, because a report that said only "some events" would be
    // the same silence one sentence longer.
    expect(notices[0]).toContain("3 events");
    expect(notices[0]).toContain("run the tests");
  });

  it("says nothing when everything fitted", () => {
    deliver(event(THREAD, "thread.started"));
    register(THREAD);

    expect(useWorkspace.getState().notices).toEqual([]);
  });

  it("discards the oldest Thread past the bound, and says so on the rail", () => {
    for (let i = 0; i <= MAX_HELD_THREADS; i += 1) {
      deliver(event(`thr_${i}`, "thread.started", `e${i}`));
    }

    // The oldest went, and it went whole: there is no Thread here to report it against,
    // which is why this loss is said as it happens rather than at a delivery.
    const notices = useWorkspace.getState().notices;
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain(String(MAX_HELD_THREADS));

    register("thr_0");
    expect(kinds("thr_0")).toEqual([]);

    // And every bucket that survived is still deliverable, which is the half an eviction
    // that took the wrong entry would break.
    register("thr_1");
    expect(kinds("thr_1")).toEqual(["thread.started"]);
    register(`thr_${MAX_HELD_THREADS}`);
    expect(kinds(`thr_${MAX_HELD_THREADS}`)).toEqual(["thread.started"]);
  });

  it("says it once however many Threads it has had to discard", () => {
    for (let i = 0; i < MAX_HELD_THREADS * 3; i += 1) {
      deliver(event(`thr_${i}`, "thread.started", `e${i}`));
    }

    // The sentence names the bound and no count, so the rail's de-duplication collapses a
    // run of evictions into the one row that is true of all of them. A row per eviction
    // would bury whatever the reader was already being told.
    expect(useWorkspace.getState().notices).toHaveLength(1);
    expect(Object.keys(useWorkspace.getState().heldThreadEvents)).toHaveLength(
      MAX_HELD_THREADS,
    );
  });
});
