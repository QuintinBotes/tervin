/**
 * @vitest-environment jsdom
 *
 * The dock's rules: what is on the graph, what is not, and what the track stands for.
 *
 * The claim this file exists for is an absence. **Phase 2 reports no edges**, because an
 * edge is a handoff a runtime told Tervin about and nothing in the event vocabulary
 * carries one yet. A graph that joined two Threads because they share a project would be
 * Tervin claiming a handoff happened in the one view a person opens to find out what did.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { useFleet } from "./useFleet";

function event(type: string, ts: string): api.TervinEvent {
  return { id: `${type}-${ts}`, ts, summary: type, payload: { type } } as unknown as api.TervinEvent;
}

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_one",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "fix the flaky auth test",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  };
}

beforeEach(() => {
  useWorkspace.setState({ surface: "terminal", threads: {}, activeThreadId: null });
});
afterEach(cleanup);

describe("the orchestration graph, in the phase that has no handoffs to draw", () => {
  it("reports_no_edges_between_two_threads_that_merely_share_a_project", () => {
    useWorkspace.setState({
      threads: {
        thr_one: thread(),
        thr_two: thread({ id: "thr_two", title: "update the changelog" }),
      },
    });
    const { result } = renderHook(useFleet);
    expect(result.current.nodes).toHaveLength(2);
    expect(result.current.edges).toEqual([]);
    // Said out loud rather than left as blank space between the circles: a graph with
    // nothing between its nodes reads as one still loading.
    expect(result.current.noEdges).toBe("No handoffs recorded");
  });

  it("draws_a_failed_thread_still_rather_than_borrowing_a_live_state_for_its_colour", () => {
    useWorkspace.setState({ threads: { thr_one: thread({ state: "failed" }) } });
    // The layout has four states and none of them is failure. `running` would be a
    // picture claiming a stopped agent is still going.
    expect(renderHook(useFleet).result.current.nodes[0]!.state).toBe("idle");
  });

  it("gives_every_node_the_role_nothing_has_reported_rather_than_one_read_off_a_runtime_id", () => {
    useWorkspace.setState({ threads: { thr_one: thread({ runtimeId: "codex" }) } });
    const node = renderHook(useFleet).result.current.nodes[0]!;
    expect(node.role).toBe("custom");
    // The tag is the runtime's, which is a fact, and it is what the circle carries.
    expect(node.tag).toBe("COD");
  });
});

describe("the timeline the graph is replayed against", () => {
  it("puts_only_the_five_kinds_it_has_a_word_for_on_the_track", () => {
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          events: [
            event("thread.started", "2026-01-01T00:00:00Z"),
            // Neither of these is a milestone this track has a word for, and inventing
            // one for them would be a mark standing for nothing.
            event("agent.message", "2026-01-01T00:00:05Z"),
            event("cost.updated", "2026-01-01T00:00:06Z"),
            event("tool.requested", "2026-01-01T00:00:10Z"),
            event("thread.completed", "2026-01-01T00:00:20Z"),
          ],
        }),
      },
    });
    const { result } = renderHook(useFleet);
    expect(result.current.events.map((e) => e.kind)).toEqual([
      "start",
      "approval",
      "completion",
    ]);
    // Positions from the events' own bounds rather than from a clock, so a session that
    // ended an hour ago is still readable across the whole track.
    expect(result.current.events.map((e) => e.t)).toEqual([0, 0.5, 1]);
  });

  it("labels_a_track_that_stands_for_no_elapsed_time_once_rather_than_six_times", () => {
    useWorkspace.setState({
      threads: { thr_one: thread({ events: [event("thread.started", "2026-01-01T00:00:00Z")] }) },
    });
    expect(renderHook(useFleet).result.current.ticks).toEqual(["0s"]);
  });

  it("says_nothing_about_the_moment_under_a_playhead_over_a_track_with_no_events", () => {
    useWorkspace.setState({ threads: { thr_one: thread() } });
    expect(renderHook(useFleet).result.current.stamp).toBe("");
  });

  it("takes_the_playhead_off_the_present_when_it_is_scrubbed_and_not_before", () => {
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          events: [
            event("thread.started", "2026-01-01T00:00:00Z"),
            event("thread.completed", "2026-01-01T00:01:00Z"),
          ],
        }),
      },
    });
    const { result } = renderHook(useFleet);
    expect(result.current.live).toBe(true);

    act(() => result.current.onScrub(0.25));
    // One boolean behind two controls: a playhead parked in the past over a graph that
    // kept moving is two views of two different moments side by side.
    expect(result.current.live).toBe(false);
    expect(result.current.autoFollow).toBe(false);

    act(() => result.current.onLive());
    expect(result.current.live).toBe(true);
  });

  it("leaves_a_thread_that_had_not_started_off_a_scrubbed_graph", () => {
    useWorkspace.setState({
      threads: {
        thr_early: thread({
          id: "thr_early",
          events: [
            event("thread.started", "2026-01-01T00:00:00Z"),
            event("thread.completed", "2026-01-01T00:10:00Z"),
          ],
        }),
        thr_late: thread({
          id: "thr_late",
          events: [event("thread.started", "2026-01-01T00:09:00Z")],
        }),
      },
    });
    const { result } = renderHook(useFleet);
    expect(result.current.nodes).toHaveLength(2);

    // A tenth of the way in, which is before the second Thread said anything.
    act(() => result.current.onScrub(0.1));
    expect(result.current.nodes.map((node) => node.id)).toEqual(["thr_early"]);
  });
});
