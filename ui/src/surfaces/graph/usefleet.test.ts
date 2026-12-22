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

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { formatElapsed } from "../../lib/time";
import { event, sealedRun, task, thread } from "./fleet.fixture";
import { useFleet } from "./useFleet";
import { render } from "@testing-library/react";
import { createElement } from "react";
import { Dock } from "../terminal/Dock";

beforeEach(() => {
  useWorkspace.setState({ surface: "terminal", threads: {}, activeThreadId: null });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the orchestration graph, in the phase that has no handoffs to draw", () => {
  // `reports_no_edges_between_two_threads_that_merely_share_a_project` stood here and was
  // replaced by `two_threads_under_one_task_are_not_joined` in `fleet.test.ts` (spec 010
  // T028), which holds it for a shared Task in every view. The sentence it also read is the
  // inspector's Handoffs row since T031: `handoffs_reads_none_recorded_where_no_receipt_exists`.

  // `draws_a_failed_thread_still_rather_than_borrowing_a_live_state_for_its_colour` stood
  // here and moved to `fleet.test.ts` as `a_failed_thread_is_drawn_failed_and_not_idle`
  // (spec 010 T015): a failed Thread has a state of its own now.

  it("reports_activity_from_the_threads_rather_than_from_the_playheads_mode", () => {
    // The two are separate answers and the dock draws both: `live` is where the playhead
    // is, `activity` is whether the fleet is doing anything. They were one boolean, and a
    // pill reading "Live" over an empty dock pulsed on it.
    expect(renderHook(useFleet).result.current.activity).toBe(false);
    cleanup();

    useWorkspace.setState({ threads: { thr_one: thread({ state: "completed" }) } });
    // Finished, so no longer in flight. This is the reading an "any Threads at all" test
    // would have got wrong.
    expect(renderHook(useFleet).result.current.activity).toBe(false);
    cleanup();

    useWorkspace.setState({ threads: { thr_one: thread({ state: "waiting_for_permission" }) } });
    // In flight: the wait belongs to a person, and `Pill` counts waiting-on-you among the
    // three states that mean something is happening now.
    expect(renderHook(useFleet).result.current.activity).toBe(true);
  });

  it("draws_no_role_on_a_node_whose_thread_carries_none_and_never_reads_one_off_a_runtime_id", () => {
    // **The claim this replaces, and why it was wrong.** It required every node to be
    // `custom`, on the argument that nothing reported a Role so one stand-in was as honest
    // as another. Half of that was right and is kept: a Role is never inferred from a
    // runtime id, because the colour would then be drawing a fact nobody established.
    //
    // The other half was not. `custom` is not the absence of a Role — it is one of the five
    // somebody picks — so every node was painted the custom hue and read out as
    // `custom: <title>`. R5 is the rule it broke: where no Role is known, nothing is drawn.
    // The `role_*` commands landed 2026-09-19 and a Thread can carry one now, which is what
    // makes the absence meaningful rather than universal.
    useWorkspace.setState({ threads: { thr_one: thread({ runtimeId: "codex" }) } });
    const node = renderHook(useFleet).result.current.nodes[0]!;
    expect(node.role).toBeUndefined();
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
            // A tool call is not a request for permission (T042), and the request is.
            event("tool.requested", "2026-01-01T00:00:08Z"),
            event("permission.requested", "2026-01-01T00:00:10Z"),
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

  it("a_tool_call_alone_puts_no_approval_on_the_track", () => {
    // Spec 010 T042. Every tool call was drawn as a request for permission, which is a gate
    // that never happened on a track a reader uses to find the ones that did.
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          events: [
            event("thread.started", "2026-01-01T00:00:00Z"),
            event("tool.requested", "2026-01-01T00:00:10Z"),
            event("tool.completed", "2026-01-01T00:00:12Z"),
            event("thread.completed", "2026-01-01T00:00:20Z"),
          ],
        }),
      },
    });
    expect(renderHook(useFleet).result.current.events.map((e) => e.kind)).toEqual(["start", "completion"]);
  });

  it("a_permission_request_is_the_approval_dot", () => {
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          events: [
            event("thread.started", "2026-01-01T00:00:00Z"),
            event("permission.requested", "2026-01-01T00:00:10Z"),
            event("permission.granted", "2026-01-01T00:00:11Z"),
            event("thread.completed", "2026-01-01T00:00:20Z"),
          ],
        }),
      },
    });
    expect(renderHook(useFleet).result.current.events.map((e) => [e.kind, e.t])).toEqual([
      ["start", 0],
      ["approval", 0.5],
      ["completion", 1],
    ]);
  });

  it("a_handoff_dot_is_drawn_only_from_a_receipt_the_host_wrote", () => {
    // Spec 010 T045. The host's receipt is the record; a prompt that reads like a packet is a
    // prompt, which the track already marks as one.
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          events: [
            event("thread.started", "2026-01-01T00:00:00Z"),
            event("handoff.received", "2026-01-01T00:00:05Z"),
            event("agent.message", "2026-01-01T00:00:08Z"),
            event("thread.completed", "2026-01-01T00:00:10Z"),
          ],
        }),
      },
    });
    expect(renderHook(useFleet).result.current.events.map((e) => e.kind)).toEqual(["start", "handoff", "completion"]);
  });

  it("a_run_shorter_than_a_second_draws_one_tick_and_a_three_second_run_draws_four", () => {
    // Six labels over 700ms were six copies of "0s". A tick is a whole second on the track's
    // own clock, so a run has one per second up to six, each naming a distinct moment.
    const ticks = (end: string) => {
      useWorkspace.setState({
        threads: {
          thr_one: thread({
            events: [event("thread.started", "2026-01-01T00:00:00.000Z"), event("thread.completed", end)],
          }),
        },
      });
      const { result, unmount } = renderHook(useFleet);
      unmount();
      return result.current.ticks;
    };
    expect(ticks("2026-01-01T00:00:00.700Z")).toEqual(["0s"]);
    expect(ticks("2026-01-01T00:00:03.000Z")).toEqual(["0s", "1s", "2s", "3s"]);
    expect(ticks("2026-01-01T00:01:00.000Z")).toHaveLength(6);
  });

  it("spans_every_recorded_event_and_draws_dots_only_for_the_milestones", () => {
    // Review round 1, finding 6. The bounds came from the five milestone kinds alone, so a
    // read five minutes after the only milestone sat past the end of a track that stood
    // for no time at all, and no scrub could put the playhead before it. The code map's
    // overlay reads the same playhead, and its events are mostly reads and patches.
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          events: [
            event("thread.started", "2026-01-01T10:00:00Z"),
            event("file.read", "2026-01-01T10:05:00Z"),
          ],
        }),
      },
    });
    const { result } = renderHook(useFleet);
    // One dot: a read is not a milestone and inventing one for it would be a mark
    // standing for nothing.
    expect(result.current.events.map((e) => [e.kind, e.t])).toEqual([["start", 0]]);
    expect(result.current.ticks.at(-1)).toBe(formatElapsed(5 * 60_000));

    act(() => result.current.onScrub(0.5));
    expect(result.current.stampTitle).toBe(new Date(Date.parse("2026-01-01T10:02:30Z")).toLocaleTimeString());
    act(() => result.current.onScrub(1));
    expect(result.current.stampTitle).toBe(new Date(Date.parse("2026-01-01T10:05:00Z")).toLocaleTimeString());
  });

  it("labels_a_track_that_stands_for_no_elapsed_time_once_rather_than_six_times", () => {
    useWorkspace.setState({
      threads: { thr_one: thread({ events: [event("thread.started", "2026-01-01T00:00:00Z")] }) },
    });
    expect(renderHook(useFleet).result.current.ticks).toEqual(["0s"]);
  });

  it("says_nothing_about_the_moment_under_a_playhead_over_a_track_with_no_events", () => {
    useWorkspace.setState({ threads: { thr_one: thread() } });
    const { result } = renderHook(useFleet);
    expect(result.current.stampTitle).toBe("");
    expect(result.current.readout).toBe("");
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
    // A playhead parked in the past over a graph that kept moving would be two views of two
    // different moments side by side, so a scrub is what takes it off the present.
    expect(result.current.live).toBe(false);

    act(() => result.current.onLive());
    expect(result.current.live).toBe(true);
  });

  it("a_scrub_past_995_thousandths_is_live_again", () => {
    // Spec 010 T043 (D:610). A scrub dragged to the right edge is the reader asking for the
    // present, and leaving it Scrubbed there would hold a graph a few pixels short of now.
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          events: [event("thread.started", "2026-01-01T00:00:00Z"), event("thread.completed", "2026-01-01T00:01:00Z")],
        }),
      },
    });
    const { result } = renderHook(useFleet);
    act(() => result.current.onScrub(0.5));
    expect(result.current.live).toBe(false);
    act(() => result.current.onScrub(0.995));
    expect(result.current.live).toBe(false);
    act(() => result.current.onScrub(0.996));
    expect(result.current.live).toBe(true);
  });

  it("playback_covers_six_thousandths_of_the_track_a_second_at_1x", () => {
    // The claim Play makes, at the design's rate (D:593): the glyph swapped to Pause and the
    // track once stood still, a control saying the playhead was running while it was not.
    vi.useFakeTimers();
    try {
      useWorkspace.setState({
        threads: {
          thr_one: thread({
            events: [
              event("thread.started", "2026-01-01T00:00:00Z"),
              event("thread.completed", "2026-01-01T00:10:00Z"),
            ],
          }),
        },
      });
      const { result } = renderHook(useFleet);

      // From the end, because that is where a live playhead rests, and pressing Play there
      // starts again rather than doing nothing.
      expect(result.current.position).toBe(1);
      act(() => result.current.onPlayPause());
      expect(result.current.playing).toBe(true);
      expect(result.current.position).toBe(0);

      act(() => void vi.advanceTimersByTime(1000));
      expect(result.current.position).toBeCloseTo(0.006, 5);
      // A playhead the reader put somewhere is not the present, which is the same fact a
      // scrub reports.
      expect(result.current.live).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it("playback_reaching_the_end_is_live", () => {
    // It stops at the end rather than wrapping, the control goes back to Play, and the
    // playhead is on the present, which is where the end of a replay is (D:593).
    vi.useFakeTimers();
    try {
      useWorkspace.setState({
        threads: {
          thr_one: thread({
            events: [
              event("thread.started", "2026-01-01T00:00:00Z"),
              event("thread.completed", "2026-01-01T00:10:00Z"),
            ],
          }),
        },
      });
      const { result } = renderHook(useFleet);
      act(() => result.current.onPlayPause());
      act(() => void vi.advanceTimersByTime(100_000));
      expect([result.current.playing, result.current.live]).toEqual([true, false]);
      act(() => void vi.advanceTimersByTime(80_000));
      expect(result.current.position).toBe(1);
      expect(result.current.playing).toBe(false);
      expect(result.current.live).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("stops_the_playhead_where_pause_was_pressed_and_leaves_it_there", () => {
    vi.useFakeTimers();
    try {
      useWorkspace.setState({
        threads: {
          thr_one: thread({
            events: [
              event("thread.started", "2026-01-01T00:00:00Z"),
              event("thread.completed", "2026-01-01T00:10:00Z"),
            ],
          }),
        },
      });
      const { result } = renderHook(useFleet);

      act(() => result.current.onPlayPause());
      act(() => void vi.advanceTimersByTime(2000));
      const stopped = result.current.position;
      expect(stopped).toBeGreaterThan(0);

      act(() => result.current.onPlayPause());
      expect(result.current.playing).toBe(false);
      act(() => void vi.advanceTimersByTime(5000));
      // The timer exists only while it is playing, so a paused dock has none at all.
      expect(result.current.position).toBe(stopped);
    } finally {
      vi.useRealTimers();
    }
  });

  it("covers_the_trace_faster_at_a_higher_speed_because_the_number_is_a_multiplier", () => {
    vi.useFakeTimers();
    try {
      useWorkspace.setState({
        threads: {
          thr_one: thread({
            events: [
              event("thread.started", "2026-01-01T00:00:00Z"),
              event("thread.completed", "2026-01-01T00:10:00Z"),
            ],
          }),
        },
      });
      const { result } = renderHook(useFleet);

      act(() => result.current.onSpeed(4));
      act(() => result.current.onPlayPause());
      act(() => void vi.advanceTimersByTime(1000));
      expect(result.current.position).toBeCloseTo(0.024, 5);
    } finally {
      vi.useRealTimers();
    }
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

describe("what the graph reads besides the Threads", () => {
  it("a_stored_thread_on_the_graph_gets_its_recorded_events_through_the_existing_command", async () => {
    // Spec 010 T046. A row read back from the database has no events until it is opened, so
    // a relaunched window drew it as a node with an empty track. The graph loads them through
    // `thread_events`, once per Thread, without making it the active one; the preview, which
    // draws no track, loads none.
    useWorkspace.setState({
      activeThreadId: null,
      threads: { thr_old: thread({ id: "thr_old", state: "completed", events: [], storedOnly: true }) },
    });
    const loaded = [event("thread.started", "2026-01-01T00:00:00Z"), event("thread.completed", "2026-01-01T00:01:00Z")];
    const read = vi.spyOn(api, "threadEvents").mockResolvedValue(loaded);

    const preview = renderHook(() => useFleet("threads"));
    preview.unmount();
    expect(read).not.toHaveBeenCalled();

    const { result, rerender } = renderHook(useFleet);
    await waitFor(() => expect(result.current.events.map((e) => e.kind)).toEqual(["start", "completion"]));
    rerender();
    rerender();
    expect(read).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledWith("thr_old", 5000);
    expect(useWorkspace.getState().activeThreadId).toBeNull();
    // Still a record and not a Thread this window runs.
    expect(useWorkspace.getState().threads.thr_old!.storedOnly).toBe(true);
  });

  it("a_stored_thread_holding_only_live_events_still_gets_its_history_read", async () => {
    // #395. A held session read back after a reload hears its newest events live; counting
    // any event as history loaded drew a Thread that began at its completion.
    const live = event("thread.completed", "2026-01-01T00:01:00Z");
    useWorkspace.setState({
      threads: { thr_old: thread({ id: "thr_old", state: "completed", events: [live], storedOnly: true }) },
    });
    const started = event("thread.started", "2026-01-01T00:00:00Z");
    const read = vi.spyOn(api, "threadEvents").mockResolvedValue([started]);

    const { result } = renderHook(useFleet);
    await waitFor(() => expect(result.current.events.map((e) => e.kind)).toEqual(["start", "completion"]));
    expect(read).toHaveBeenCalledTimes(1);
    expect(useWorkspace.getState().threads.thr_old!.events).toEqual([started, live]);
  });

  it("a_thread_whose_events_hit_the_5000_cap_says_its_later_events_were_not_loaded", async () => {
    // `thread_events` returns the first 5,000 in insertion order, so the beginning is there and
    // the end may not be: the mark is at the track's right edge, naming the Thread.
    //
    // A stated limit: `thread_events` returns events and not the rows it read, so a capped
    // answer in which one stored row could not be decoded is one short of the limit and draws
    // no mark. Carrying the row count to the window changes an IPC payload, which is review.
    useWorkspace.setState({
      threads: {
        thr_old: thread({ id: "thr_old", title: "the long one", state: "completed", events: [], storedOnly: true }),
        thr_short: thread({ id: "thr_short", title: "the short one", state: "completed", events: [], storedOnly: true }),
      },
    });
    vi.spyOn(api, "threadEvents").mockImplementation(async (id) =>
      Array.from({ length: id === "thr_old" ? 5000 : 4999 }, (_, i) =>
        event("agent.message", new Date(Date.parse("2026-01-01T00:00:00Z") + i * 1000).toISOString()),
      ),
    );
    const { result } = renderHook(useFleet);
    await waitFor(() => expect(useWorkspace.getState().threads.thr_short!.events).toHaveLength(4999));
    expect(result.current.ends).toEqual([
      "the long one: the first 5,000 events were loaded; any after them are not on this track",
    ]);
  });

  it("a_task_box_is_read_through_the_existing_commands_and_a_failed_read_draws_none", async () => {
    // Spec 010 T016. The board's Tasks and the sealed Runs are what a Task box is drawn from,
    // read through commands the window already calls; a read that fails is no box, never an
    // error over the picture.
    useWorkspace.setState({ threads: { thr_one: thread() } });
    vi.spyOn(api, "taskList").mockResolvedValue([{ task: task(), criteria: [] }]);
    const runs = vi
      .spyOn(api, "runList")
      .mockResolvedValue([sealedRun({ thread_id: "thr_one", task_id: "task_one" })]);
    const { result } = renderHook(useFleet);
    await waitFor(() => expect(result.current.clusters).toEqual([{ id: "task_one", label: "T-14" }]));
    expect(result.current.nodes[0]!.cluster).toBe("task_one");
    expect(runs).toHaveBeenCalledTimes(1);
    cleanup();

    vi.spyOn(api, "taskList").mockRejectedValue(new Error("board.db is locked"));
    const failed = renderHook(useFleet);
    await waitFor(() => expect(runs).toHaveBeenCalledTimes(2));
    expect(failed.result.current.clusters).toEqual([]);
    expect(failed.result.current.nodes).toHaveLength(1);
  });
});

it("the_lanes_of_an_arena_are_agents_in_one_task_box_with_no_edge_between_them", async () => {
  // Spec 031: nothing links two lanes, so an edge would claim a handoff nobody made.
  const ids = ["thr_a", "thr_b", "thr_c"];
  useWorkspace.setState({ threads: Object.fromEntries(ids.map((id) => [id, thread({ id })])) });
  vi.spyOn(api, "taskList").mockResolvedValue([{ task: task(), criteria: [] }]);
  vi.spyOn(api, "runList").mockResolvedValue(ids.map((id) => sealedRun({ thread_id: id, task_id: "task_one" })));
  const { result } = renderHook(useFleet);
  await waitFor(() => expect(result.current.clusters).toEqual([{ id: "task_one", label: "T-14" }]));
  expect(result.current.nodes.map((node) => node.cluster)).toEqual(["task_one", "task_one", "task_one"]);
  expect(result.current.edges).toEqual([]);
});

describe("the stall clock (spec 010 T033)", () => {
  it("the_stall_clock_does_not_exist_while_nothing_is_in_flight_or_no_graph_is_on_screen", () => {
    // A stall is measured to the present, so something has to read the present again; and it
    // runs only while a Thread is in flight and a graph is on screen, so nothing ticks behind a
    // picture of finished work or behind the Terminal's closed preview.
    vi.useFakeTimers();
    try {
      useWorkspace.setState({ threads: { thr_one: thread({ state: "completed" }) } });
      const finished = renderHook(useFleet);
      expect(vi.getTimerCount()).toBe(0);
      finished.unmount();

      useWorkspace.setState({ threads: { thr_one: thread({ state: "executing" }) } });
      const working = renderHook(useFleet);
      expect(vi.getTimerCount()).toBe(1);
      working.unmount();
      expect(vi.getTimerCount()).toBe(0);

      // The Terminal's preview, mounted but not on screen, derives nothing and runs no clock.
      const hidden = render(createElement(Dock, { visible: false }));
      expect(vi.getTimerCount()).toBe(0);
      hidden.unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the readout (spec 010 T044)", () => {
  it("the_readout_is_live_so_far_or_a_position_of_the_span", () => {
    useWorkspace.setState({
      threads: {
        thr_one: thread({
          state: "completed",
          events: [event("thread.started", "2026-01-01T00:00:00Z"), event("thread.completed", "2026-01-01T00:12:48Z")],
        }),
      },
    });
    const { result } = renderHook(useFleet);
    expect(result.current.readout).toBe("live, 12m 48s so far");
    // The wall clock is the readout's title, which a reader can still get at.
    expect(result.current.stampTitle).toBe(new Date(Date.parse("2026-01-01T00:12:48Z")).toLocaleTimeString());
    act(() => result.current.onScrub(0.25));
    expect(result.current.readout).toBe("3m 12s of 12m 48s");
    expect(result.current.stampTitle).toBe(new Date(Date.parse("2026-01-01T00:03:12Z")).toLocaleTimeString());
  });

  it("a_track_whose_first_event_is_not_a_start_says_when_it_was_recorded_from", () => {
    useWorkspace.setState({
      threads: {
        thr_one: thread({ events: [event("file.read", "2026-01-01T00:05:00Z"), event("thread.completed", "2026-01-01T00:06:00Z")] }),
        thr_two: thread({ id: "thr_two", events: [event("thread.started", "2026-01-01T00:00:00Z")] }),
      },
    });
    expect(renderHook(useFleet).result.current.gap).toBe(
      `Recorded from ${new Date(Date.parse("2026-01-01T00:05:00Z")).toLocaleTimeString()}; earlier events were not kept by this window`,
    );
    cleanup();
    useWorkspace.setState({ threads: { thr_two: thread({ id: "thr_two", events: [event("thread.started", "2026-01-01T00:00:00Z")] }) } });
    expect(renderHook(useFleet).result.current.gap).toBeNull();
  });
});
