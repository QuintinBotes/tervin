/**
 * What the agent graph is derived from, as a pure function of what crosses IPC (spec 010).
 *
 * `deriveFleet` is the whole of the graph's knowledge: the Threads the window holds, the
 * board's Tasks, the stored Roles and the sealed Runs. Every claim here is about what that
 * function may and may not conclude from them, and the rule every one of them carries is the
 * spec's: nothing is joined unless a record names both ends.
 */

import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { formatDuration, formatElapsed } from "../../lib/time";
import type { ThreadView } from "../../lib/store";
import { deriveFleet, inspectorRows, type FleetInput } from "./fleet";
import { event, sealedRun, spec, syntheticFleet, task, thread } from "./fleet.fixture";

const NONE: FleetInput = {
  threads: [],
  tasks: [],
  specs: [],
  runs: [],
  view: "threads",
  costs: {},
  now: Date.parse("2026-01-01T00:00:00Z"),
  cut: null,
};

/** A tool call as both adapters write it: `tool.requested`, and `tool.completed` when it ends. */
function requested(id: string, summary: string, ts = "2026-01-01T00:00:01Z", parent: string | null = null) {
  return event("tool.requested", ts, {
    tool_use_id: id,
    tool_name: "Bash",
    input_summary: summary,
    parent_tool_use_id: parent,
  });
}

/** Claude Code's report of a subagent at work, naming the `Task` call that started it. */
function progress(callId: string, ts = "2026-01-01T00:00:02Z") {
  return event("subagent.progress", ts, {
    tool_use_id: callId,
    subagent_type: "Explore",
    description: "Reading the parser",
    tool_uses: 1,
    total_tokens: 100,
    elapsed_ms: 1000,
  });
}
function completed(id: string, isError: boolean, durationMs: number | null, ts = "2026-01-01T00:00:14Z") {
  return event("tool.completed", ts, {
    tool_use_id: id,
    tool_name: "Bash",
    is_error: isError,
    output_summary: "",
    duration_ms: durationMs,
  });
}

describe("what the inspector says (spec 010 T029)", () => {
  const rowsOf = (threads: FleetInput["threads"], id: string, runs: FleetInput["runs"] = []) => {
    const fleet = deriveFleet({ ...NONE, view: "trace", threads, runs });
    const node = fleet.nodes.find((n) => n.id === id)!;
    const owner = threads.find((t) => t.id === node.thread)!;
    return inspectorRows(owner, node, [], runs);
  };
  const value = (rows: ReturnType<typeof inspectorRows>, label: string) => rows.find((row) => row.label === label);

  it("every_inspector_row_the_runtime_did_not_report_says_so_in_the_muted_ink", () => {
    const threads = [thread({ state: "completed", events: [requested("t1", "cargo test"), completed("t1", false, 10)] })];
    for (const id of ["thr_one", "thr_one:tool:t1"]) {
      const rows = rowsOf(threads, id);
      for (const row of rows) {
        // An absence is a sentence and it is muted; a value is neither.
        expect(row.value, `${id} ${row.label}`).not.toBe("");
        if (/not reported|No |pending/.test(row.value)) expect(row.absent, `${id} ${row.label}`).toBe(true);
      }
    }
    expect(value(rowsOf(threads, "thr_one:tool:t1"), "Exit code")).toEqual({
      label: "Exit code",
      value: "not reported by this runtime",
      absent: true,
    });
    expect(value(rowsOf(threads, "thr_one:tool:t1"), "Command")?.value).toBe("cargo test");
  });

  it("finish_reason_is_still_running_then_the_failure_then_not_reported", () => {
    expect(value(rowsOf([thread({ state: "executing" })], "thr_one"), "Finish reason")?.value).toBe("still running");
    const failed = thread({
      state: "failed",
      events: [event("thread.failed", undefined, { reason: "the API refused the key" })],
    });
    expect(value(rowsOf([failed], "thr_one"), "Finish reason")).toEqual({
      label: "Finish reason",
      value: "the API refused the key",
    });
    // No event carries a finish reason for a Thread that ended any other way.
    expect(value(rowsOf([thread({ state: "completed" })], "thr_one"), "Finish reason")).toEqual({
      label: "Finish reason",
      value: "not reported by this runtime",
      absent: true,
    });
  });

  it("the_ledger_row_is_the_hash_of_the_run_with_that_thread_id_or_pending", () => {
    const runs = [sealedRun({ thread_id: "thr_one", hash: "9f2c4e1a" }), sealedRun({ id: "run_two", thread_id: "thr_other", hash: "dead" })];
    expect(value(rowsOf([thread()], "thr_one", runs), "Ledger")).toEqual({ label: "Ledger", value: "9f2c4e1a" });
    expect(value(rowsOf([thread({ id: "thr_two" })], "thr_two", runs), "Ledger")).toEqual({
      label: "Ledger",
      value: "pending",
      absent: true,
    });
  });
});

describe("the Trace view's tool calls (spec 010 T024)", () => {
  const trace = (threads: FleetInput["threads"]) => deriveFleet({ ...NONE, view: "trace", threads });
  const tools = (fleet: ReturnType<typeof deriveFleet>) => fleet.nodes.filter((node) => node.kind === "tool");

  it("a_tool_call_is_a_node_named_by_the_first_word_of_what_it_ran", () => {
    const fleet = trace([
      thread({ events: [event("thread.started"), requested("t1", "cargo test --workspace"), completed("t1", false, 12_400)] }),
    ]);
    expect(tools(fleet).map((node) => [node.tag, node.thread])).toEqual([["cargo", "thr_one"]]);
  });

  it("a_tool_call_says_succeeded_or_failed_and_how_long_and_never_an_exit_code", () => {
    const fleet = trace([
      thread({
        events: [
          requested("t1", "cargo test"),
          completed("t1", false, 12_400),
          requested("t2", "git push", "2026-01-01T00:00:20Z"),
          completed("t2", true, 300, "2026-01-01T00:00:21Z"),
        ],
      }),
    ]);
    const captions = tools(fleet).map((node) => node.caption);
    // In the house's own duration format, which is whole seconds past ten.
    expect(captions).toEqual([`succeeded, ${formatDuration(12_400)}`, "failed, 0.3s"]);
    // No event joins an exit status to a tool call, so nothing here may look like one.
    expect(captions.join(" ")).not.toMatch(/exit|status|code/i);
    expect(tools(fleet).map((node) => node.state)).toEqual(["done", "failed"]);
  });

  it("a_tool_call_with_no_completion_is_still_open", () => {
    const fleet = trace([thread({ events: [requested("t1", "pnpm build")] })]);
    expect(tools(fleet)[0]!.caption).toBe("still open");
    // Open on a Thread that is still working, so it is running; on one that has stopped it
    // is only open, because nothing says it is still going.
    expect(tools(fleet)[0]!.state).toBe("running");
    const stopped = trace([thread({ state: "failed", events: [requested("t1", "pnpm build")] })]);
    expect(tools(stopped)[0]!.state).toBe("idle");
  });

  it("the_agent_is_joined_to_a_tool_by_the_event_that_named_that_tool", () => {
    const fleet = trace([
      thread({ events: [requested("t1", "cargo test")] }),
      // Its completion recorded on another Thread names the same id and closes nothing here.
      thread({ id: "thr_two", events: [completed("t1", false, 10)] }),
    ]);
    expect(fleet.edges).toEqual([{ from: "thr_one", to: tools(fleet)[0]!.id, label: "ran", kind: "calls" }]);
    expect(tools(fleet)[0]!.caption).toBe("still open");
    // The Threads view is one circle per Thread and draws no tool.
    expect(deriveFleet({ ...NONE, view: "threads", threads: [thread({ events: [requested("t1", "x")] })] }).nodes).toHaveLength(1);
  });

  it("a_subagent_is_joined_to_the_task_call_its_own_event_names", () => {
    const fleet = trace([
      thread({
        events: [
          requested("task1", "Explore the parser"),
          progress("task1"),
          progress("task1", "2026-01-01T00:00:03Z"),
          // A progress naming a call this Thread never made: the subagent is drawn, and
          // joined to nothing, because no event here names the other end.
          progress("ghost", "2026-01-01T00:00:04Z"),
        ],
      }),
    ]);
    const subagents = fleet.nodes.filter((node) => node.id.includes(":subagent:"));
    expect(subagents.map((node) => [node.caption, node.thread])).toEqual([
      ["Explore", "thr_one"],
      ["Explore", "thr_one"],
    ]);
    expect(fleet.edges.filter((edge) => edge.kind === "spawn")).toEqual([
      { from: "thr_one:tool:task1", to: "thr_one:subagent:task1", label: "started", kind: "spawn" },
    ]);
  });

  it("a_tool_a_subagent_ran_hangs_off_the_subagent", () => {
    const fleet = trace([
      thread({
        events: [
          requested("task1", "Explore the parser"),
          progress("task1"),
          requested("t2", "rg parse", "2026-01-01T00:00:05Z", "task1"),
        ],
      }),
    ]);
    const into = fleet.edges.filter((edge) => edge.to === "thr_one:tool:t2");
    expect(into).toEqual([{ from: "thr_one:subagent:task1", to: "thr_one:tool:t2", label: "ran", kind: "calls" }]);
  });

  it("a_runtime_that_reports_no_subagents_gets_no_spawn_edge_and_no_sentence_about_one", () => {
    // Nothing tests the runtime id: Codex reports none, and the edge follows the event.
    const fleet = trace([
      thread({ runtimeId: "codex", events: [requested("t1", "cargo test", undefined, "task1")] }),
    ]);
    expect(fleet.edges.filter((edge) => edge.kind === "spawn")).toEqual([]);
    expect(fleet.nodes.some((node) => node.id.includes(":subagent:"))).toBe(false);
    expect(JSON.stringify(fleet)).not.toMatch(/subagent/i);
    // A parent that names no subagent on the graph leaves the tool on its agent.
    expect(fleet.edges).toEqual([{ from: "thr_one", to: "thr_one:tool:t1", label: "ran", kind: "calls" }]);
  });

  it("an_edge_is_drawn_only_from_an_event_that_named_both_ends", () => {
    // T028, the guard on T024 to T026. Two Threads under one Task, tools, a failed call and
    // an open one, and no `subagent.*`, `permission.*` or handoff source: only `calls`, and
    // every one of them traceable to the request on the edge's own Thread that named its tool.
    const threads = [
      thread({ events: [event("thread.started"), requested("a", "cargo test"), completed("a", true, 10)] }),
      thread({ id: "thr_two", events: [event("thread.started"), requested("b", "pnpm build")] }),
    ];
    const runs = [
      sealedRun({ thread_id: "thr_one", task_id: "task_one" }),
      sealedRun({ id: "run_two", thread_id: "thr_two", task_id: "task_one" }),
    ];
    const fleet = deriveFleet({ ...NONE, view: "trace", threads, tasks: [task()], runs });
    expect(fleet.edges.length).toBeGreaterThan(0);
    for (const edge of fleet.edges) {
      expect(edge.kind).toBe("calls");
      const owner = threads.find((t) => t.id === edge.from)!;
      const named = owner.events.some(
        (e) => e.payload.type === "tool.requested" && edge.to === `${owner.id}:tool:${String(e.payload.tool_use_id)}`,
      );
      expect(named, `${edge.from} -> ${edge.to}`).toBe(true);
    }
  });

  it("an_edge_is_drawn_only_from_an_event_that_named_both_ends_with_a_handoff_on_the_graph", () => {
    // T057 extends the guard: with a receipt naming its source, the one edge between two
    // Threads is traceable to the receipt on the receiving Thread that named the other.
    const threads = [
      thread({ events: [event("thread.started"), requested("a", "cargo test")] }),
      thread({ id: "thr_two", events: [event("thread.started"), receipt("thr_one"), requested("b", "pnpm build")] }),
      thread({ id: "thr_three", title: "thr_one handed this over", events: [event("thread.started"), receipt()] }),
    ];
    for (const view of ["trace", "threads"] as const) {
      const fleet = deriveFleet({ ...NONE, view, threads });
      for (const edge of fleet.edges) {
        const named =
          edge.kind === "handoff"
            ? threads
                .find((t) => t.id === edge.to)!
                .events.some((e) => e.payload.type === "handoff.received" && e.payload.from_thread === edge.from)
            : threads
                .find((t) => t.id === edge.from)!
                .events.some(
                  (e) => e.payload.type === "tool.requested" && edge.to === `${edge.from}:tool:${String(e.payload.tool_use_id)}`,
                );
        expect(named, `${view} ${edge.kind} ${edge.from} -> ${edge.to}`).toBe(true);
      }
      expect(fleet.edges.filter((edge) => edge.kind === "handoff"), view).toHaveLength(1);
    }
  });

  it("two_threads_under_one_task_are_not_joined", () => {
    // Replaces `reports_no_edges_between_two_threads_that_merely_share_a_project`: a shared
    // Task, like a shared project, is a grouping and not a handoff.
    const runs = [
      sealedRun({ thread_id: "thr_one", task_id: "task_one" }),
      sealedRun({ id: "run_two", thread_id: "thr_two", task_id: "task_one" }),
    ];
    for (const view of ["trace", "threads", "roles"] as const) {
      const fleet = deriveFleet({
        ...NONE,
        view,
        threads: [thread(), thread({ id: "thr_two", title: "update the changelog" })],
        tasks: [task()],
        runs,
      });
      expect(fleet.edges, view).toEqual([]);
      // Boxed together in Trace, where a box is a Task; the Threads view's is a Spec, which
      // this Task has none of, and Roles draws none.
      expect(fleet.nodes.map((node) => node.cluster), view).toEqual(
        view === "trace" ? ["task_one", "task_one"] : [undefined, undefined],
      );
    }
  });

  it("nothing_is_ringed_live_blooms_or_travels_while_scrubbed", () => {
    // Spec 010 T047 (D:981, D:1018). A scrubbed graph is a moment in the past, and a ring or
    // a bloom says "running now". As of the playhead a Thread is finished only where its end
    // was recorded by then; otherwise it is drawn plain, whatever it is doing now.
    const cut = Date.parse("2026-01-01T00:00:30Z");
    const threads = [
      thread({
        events: [event("thread.started"), requested("t1", "cargo test"), progress("t1"), completed("t1", false, 10, "2026-01-01T00:01:00Z")],
      }),
      thread({
        id: "thr_two",
        state: "completed",
        events: [event("thread.started"), event("thread.completed", "2026-01-01T00:00:20Z")],
      }),
      thread({
        id: "thr_three",
        state: "failed",
        events: [event("thread.started"), event("thread.failed", "2026-01-01T00:02:00Z")],
      }),
    ];
    for (const view of ["trace", "threads", "roles"] as const) {
      const fleet = deriveFleet({ ...NONE, view, threads, cut });
      expect(fleet.nodes.filter((node) => node.state === "running"), view).toEqual([]);
      expect(fleet.edges.filter((edge) => edge.live), view).toEqual([]);
      const state = (id: string) => fleet.nodes.find((node) => node.id === id)!.state;
      // Ended by the playhead, and not yet failed at it.
      expect([state("thr_two"), state("thr_three")], view).toEqual(["done", "idle"]);
    }
    // Live, the same Threads ring as they are.
    const live = deriveFleet({ ...NONE, view: "trace", threads });
    expect(live.nodes.filter((node) => node.state === "running").length).toBeGreaterThan(0);
  });

  it("a_tool_call_after_the_playhead_is_not_on_the_graph", () => {
    const fleet = deriveFleet({
      ...NONE,
      view: "trace",
      threads: [thread({ events: [event("thread.started"), requested("t1", "cargo test", "2026-01-01T00:05:00Z")] })],
      cut: Date.parse("2026-01-01T00:01:00Z"),
    });
    expect(tools(fleet)).toEqual([]);
    expect(fleet.edges).toEqual([]);
  });
});

/** The host's receipt for a packet it handed over (`handoff.received`), with the source or not. */
function receipt(fromThread?: string, ts = "2026-01-01T00:00:02Z") {
  return event("handoff.received", ts, {
    prompt_event_id: "evt_prompt",
    edited: false,
    snapshot_built_at: "2026-01-01T00:00:01Z",
    ...(fromThread !== undefined && { from_thread: fromThread }),
  });
}

describe("where a Thread began (spec 010 T031)", () => {
  const handoffs = (threads: FleetInput["threads"], id: string) => {
    const fleet = deriveFleet({ ...NONE, view: "trace", threads });
    const node = fleet.nodes.find((n) => n.id === id)!;
    return inspectorRows(threads.find((t) => t.id === id)!, node, [], []).find(
      (row) => row.label === "Handoffs",
    );
  };

  it("a_thread_that_began_from_a_tervin_packet_says_so_and_is_joined_to_nothing", () => {
    // A receipt that names no source, which is every receipt stored before the host recorded
    // one: the packet is a fact about this Thread, and who it came from is not on record.
    const threads = [thread({ events: [event("thread.started"), receipt()] }), thread({ id: "thr_two" })];
    expect(handoffs(threads, "thr_one")).toEqual({ label: "Handoffs", value: "began from a packet Tervin built" });
    for (const view of ["trace", "threads", "roles"] as const) {
      expect(deriveFleet({ ...NONE, view, threads }).edges, view).toEqual([]);
    }
  });

  it("the_packets_own_text_and_the_threads_title_never_make_an_edge", () => {
    // Everything here reads like a handoff from thr_one, and none of it is the host's record:
    // a title anyone typed and a prompt that looks like a packet.
    const threads = [
      thread(),
      thread({
        id: "thr_two",
        title: "Continue thr_one: fix the flaky auth test",
        events: [
          event("user.prompted", "2026-01-01T00:00:01Z", {
            text: "## Packet\nFrom thr_one (fix the flaky auth test). Hash 9f2c4e1a.",
          }),
        ],
      }),
    ];
    for (const view of ["trace", "threads", "roles"] as const) {
      expect(deriveFleet({ ...NONE, view, threads }).edges, view).toEqual([]);
    }
    expect(handoffs(threads, "thr_two")).toEqual({ label: "Handoffs", value: "none recorded", absent: true });
  });
});

describe("the handoff edge (spec 010 T057)", () => {
  it("a_handoff_edge_joins_the_two_threads_its_event_names", () => {
    // The host's receipt on the Thread that received the packet names the Thread it was built
    // from (T055, T056): one record naming both ends, so one edge, source to receiver.
    const threads = [
      thread({ state: "completed", events: [event("thread.started")] }),
      thread({ id: "thr_two", state: "completed", events: [event("thread.started"), receipt("thr_one")] }),
    ];
    for (const view of ["trace", "threads"] as const) {
      expect(deriveFleet({ ...NONE, view, threads }).edges, view).toEqual([
        { from: "thr_one", to: "thr_two", label: "handoff", kind: "handoff", live: false },
      ]);
    }
    // Before the playhead reached the receipt, it had not happened.
    const early = deriveFleet({ ...NONE, view: "trace", threads, cut: Date.parse("2026-01-01T00:00:01Z") });
    expect(early.edges).toEqual([]);
  });

  it("a_handoff_whose_source_thread_is_not_on_the_graph_draws_no_edge_and_keeps_its_receipt_row", () => {
    // review-gate.md A.5: the id is kept even when the source row is gone, and nothing draws
    // a line to a node that is not there.
    const threads = [thread({ id: "thr_two", events: [event("thread.started"), receipt("thr_forgotten")] })];
    const fleet = deriveFleet({ ...NONE, view: "trace", threads });
    expect(fleet.edges).toEqual([]);
    const rows = inspectorRows(threads[0]!, fleet.nodes[0]!, [], []);
    expect(rows.find((row) => row.label === "Handoffs")).toEqual({
      label: "Handoffs",
      value: "began from a packet Tervin built",
    });
  });

  it("the_edge_travels_only_while_both_threads_are_in_flight_under_a_live_playhead", () => {
    const pair = (sourceState: ThreadView["state"]) => [
      thread({ state: sourceState, events: [event("thread.started")] }),
      thread({ id: "thr_two", state: "executing", events: [event("thread.started"), receipt("thr_one")] }),
    ];
    const live = (threads: ThreadView[], cut: number | null = null) =>
      deriveFleet({ ...NONE, view: "threads", threads, cut }).edges.map((edge) => edge.live);
    expect(live(pair("executing"))).toEqual([true]);
    expect(live(pair("completed"))).toEqual([false]);
    expect(live(pair("executing"), Date.parse("2026-01-01T00:00:03Z"))).toEqual([false]);
  });
});

describe("which Task a Thread is under", () => {
  it("a_thread_is_under_a_task_only_where_a_sealed_run_names_both", () => {
    const fleet = deriveFleet({
      ...NONE,
      view: "trace",
      threads: [thread(), thread({ id: "thr_two" }), thread({ id: "thr_three" })],
      // `Task.thread_id` names thr_two, and it is not a record of a launch: a relaunch
      // overwrites it and a Send back clears it. Only a sealed Run keeps both ids.
      tasks: [task({ thread_id: "thr_two" }), task({ id: "task_two", key: "T-15" })],
      runs: [
        sealedRun({ thread_id: "thr_one", task_id: "task_one" }),
        // A Run naming a Task that is not on the board has nothing to draw a label from.
        sealedRun({ id: "run_two", thread_id: "thr_three", task_id: "task_gone" }),
      ],
    });
    const cluster = (id: string) => fleet.nodes.find((node) => node.id === id)!.cluster;
    expect(cluster("thr_one")).toBe("task_one");
    expect(cluster("thr_two")).toBeUndefined();
    expect(cluster("thr_three")).toBeUndefined();
    expect(fleet.clusters).toEqual([{ id: "task_one", label: "T-14" }]);
  });

  it("a_cluster_is_labelled_with_the_tasks_key_from_the_sealed_run", () => {
    // Spec 010 T032, in Trace: the box is the Task the sealed Run names, labelled with its key,
    // and its tool calls stand in it with their agent.
    const fleet = deriveFleet({
      ...NONE,
      view: "trace",
      threads: [thread({ events: [requested("t1", "cargo test")] })],
      tasks: [task({ key: "T-14", thread_id: null })],
      runs: [sealedRun({ thread_id: "thr_one", task_id: "task_one" })],
    });
    expect(fleet.clusters).toEqual([{ id: "task_one", label: "T-14" }]);
    expect(fleet.nodes.map((node) => [node.id, node.cluster])).toEqual([
      ["thr_one", "task_one"],
      ["thr_one:tool:t1", "task_one"],
    ]);
  });

  it("a_thread_started_from_the_composer_has_no_task_and_no_cluster", () => {
    const fleet = deriveFleet({
      ...NONE,
      view: "trace",
      threads: [thread()],
      tasks: [task()],
      // A Run of this Thread that no Task launched: a command it ran, sealed on its own.
      runs: [sealedRun({ thread_id: "thr_one", task_id: null })],
    });
    expect(fleet.nodes[0]!.cluster).toBeUndefined();
    expect(fleet.clusters).toEqual([]);
  });
});

describe("what a node says about its Thread", () => {
  it("a_role_is_named_and_drawn_by_the_glyph_it_was_launched_under_and_never_by_a_colour", () => {
    // Spec 005, round 1 A2: the node reads the Thread's own record, so a Role re-drawn or
    // deleted since the launch leaves the node as it was launched, and no live list is read.
    const fleet = deriveFleet({
      ...NONE,
      threads: [
        thread({ role: { id: "role_coder", name: "Coder", glyph: "coder", colour: "#ff00aa" } }),
        // Written before glyphs were kept: its name, and no glyph borrowed, because `custom`
        // is a role somebody picks.
        thread({ id: "thr_two", role: { id: "role_old", name: "Reviewer", glyph: null, colour: "#ff00aa" } }),
        thread({ id: "thr_three" }),
      ],
    });
    const node = (id: string) => fleet.nodes.find((n) => n.id === id)!;
    expect([node("thr_one").role, node("thr_one").glyph]).toEqual(["Coder", "coder"]);
    expect([node("thr_two").role, node("thr_two").glyph]).toEqual(["Reviewer", undefined]);
    expect([node("thr_three").role, node("thr_three").glyph]).toEqual([undefined, undefined]);
    // The theme has no role hues, and the stored colour reaches nothing on the graph.
    expect(JSON.stringify(fleet)).not.toContain("#ff00aa");
  });

  it("a_failed_thread_is_drawn_failed_and_not_idle", () => {
    // It was drawn idle, on the argument that the graph had four states and none was failure.
    // Idle is a claim too: that the agent is there and could go on. A failed one cannot.
    const fleet = deriveFleet({ ...NONE, threads: [thread({ state: "failed" })] });
    expect(fleet.nodes[0]!.state).toBe("failed");
  });
});

describe("the Threads view (spec 010 T038)", () => {
  const threadsView = (over: Partial<FleetInput>) => deriveFleet({ ...NONE, view: "threads", ...over });

  it("the_threads_view_is_one_circle_per_thread_captioned_with_its_elapsed_time_and_state", () => {
    // Elapsed from the first recorded event: to now while it is in flight, and to its last
    // event once it has stopped, because a finished run does not go on getting longer.
    const fleet = threadsView({
      now: Date.parse("2026-01-01T00:12:48Z"),
      threads: [
        thread({ events: [event("thread.started"), requested("t1", "cargo test")] }),
        thread({
          id: "thr_two",
          title: "update the changelog",
          state: "completed",
          events: [event("thread.started"), event("thread.completed", "2026-01-01T00:00:42Z")],
        }),
      ],
    });
    expect(fleet.nodes.map((node) => [node.kind, node.name, node.caption])).toEqual([
      ["agent", "fix the flaky auth test", `${formatElapsed(768_000)} · running`],
      ["agent", "update the changelog", `${formatDuration(42_000)} · done`],
    ]);
    // Scrubbed, the clock is the playhead's, and a Thread that had not ended by it is in
    // progress: drawn plain (T047), and not called idle.
    const scrubbed = threadsView({
      now: Date.parse("2026-01-01T00:12:48Z"),
      cut: Date.parse("2026-01-01T00:00:30Z"),
      threads: [thread({ events: [event("thread.started")] })],
    });
    expect(scrubbed.nodes[0]!.caption).toBe(`${formatElapsed(30_000)} · in progress`);
  });

  it("threads_are_boxed_by_the_spec_their_task_belongs_to", () => {
    const input = {
      threads: [thread(), thread({ id: "thr_two" }), thread({ id: "thr_three" })],
      tasks: [task({ spec_id: "spec_one" }), task({ id: "task_two", key: "T-15", spec_id: null })],
      specs: [spec()],
      runs: [
        sealedRun({ thread_id: "thr_one", task_id: "task_one" }),
        sealedRun({ id: "run_two", thread_id: "thr_two", task_id: "task_two" }),
      ],
    };
    const fleet = threadsView(input);
    expect(fleet.clusters).toEqual([{ id: "spec_one", label: "SPEC auth" }]);
    expect(fleet.nodes.map((node) => node.cluster)).toEqual(["spec_one", undefined, undefined]);
    // Trace is still boxed by Task.
    expect(deriveFleet({ ...NONE, ...input, view: "trace" }).clusters).toEqual([
      { id: "task_one", label: "T-14" },
      { id: "task_two", label: "T-15" },
    ]);
  });

  it("the_designs_results_artifacts_and_task_edges_are_not_drawn_because_nothing_reports_them", () => {
    // D:1103 joins Threads of one Spec with "results", "artifacts" and "task 2/5". No event
    // reports any of the three, so none is drawn, however busy the Threads were.
    const fleet = threadsView({
      threads: [
        thread({ events: [requested("t1", "cargo test"), completed("t1", false, 10)] }),
        thread({ id: "thr_two", events: [requested("t2", "pnpm build")] }),
      ],
      tasks: [task({ spec_id: "spec_one" })],
      specs: [spec()],
      runs: [
        sealedRun({ thread_id: "thr_one", task_id: "task_one" }),
        sealedRun({ id: "run_two", thread_id: "thr_two", task_id: "task_one" }),
      ],
    });
    expect(fleet.edges).toEqual([]);
    expect(fleet.nodes).toHaveLength(2);
    expect(JSON.stringify(fleet)).not.toMatch(/results|artifacts|task \d+\/\d+/);
  });
});

describe("meters (spec 010 T040)", () => {
  const now = Date.parse("2026-01-01T00:01:00Z");
  const costs = { thr_one: [{ delta: 120, at: now - 60_000 }, { delta: 3_902, at: now - 12_000 }] };

  it("a_meter_reads_tokens_last_turn_and_how_long_ago", () => {
    // Tokens per turn with the gap named, never a rate: no interval was measured to divide by.
    for (const view of ["threads", "trace"] as const) {
      const fleet = deriveFleet({ ...NONE, view, now, threads: [thread()], costs });
      expect(fleet.nodes[0]!.meter, view).toBe("3,902 tok last turn, 12s ago");
    }
    // Scrubbed to before the newest turn, the last turn is the one before it, timed from the
    // playhead rather than from now.
    const scrubbed = deriveFleet({ ...NONE, now, threads: [thread()], costs, cut: now - 30_000 });
    expect(scrubbed.nodes[0]!.meter).toBe("120 tok last turn, 30s ago");
  });

  it("a_runtime_that_never_reported_tokens_reads_no_tokens_reported", () => {
    const fleet = deriveFleet({ ...NONE, now, threads: [thread({ runtimeId: "acp-gemini" })] });
    expect(fleet.nodes[0]!.meter).toBe("no tokens reported");
    const rows = inspectorRows(thread(), fleet.nodes[0]!, [], []);
    expect(rows.find((row) => row.label === "Tokens")).toEqual({
      label: "Tokens",
      value: "no tokens reported",
      absent: true,
    });
    const reported = deriveFleet({ ...NONE, now, threads: [thread()], costs }).nodes[0]!;
    expect(inspectorRows(thread(), reported, [], []).find((row) => row.label === "Tokens")).toEqual({
      label: "Tokens",
      value: "3,902 tok last turn, 12s ago",
    });
  });

  it("no_slot_in_the_graph_or_its_preview_draws_a_rate", () => {
    // R8: a `tok/s` is drawn only with its interval named, and the graph names none. Read as
    // text, so a rate added to any of these files fails here whichever slot it went into.
    const read = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");
    for (const path of [
      "./fleet.ts",
      "./useFleet.ts",
      "./AgentGraph.tsx",
      "./GraphSurface.tsx",
      "../terminal/Dock.tsx",
      "../../design/tervin/Graph.tsx",
    ]) {
      expect(read(path), path).not.toContain("tok/s");
    }
    const graphStrings = read("../../lib/strings.ts")
      .split("\n")
      .filter((line) => line.trim().startsWith('"graph.'));
    expect(graphStrings.length).toBeGreaterThan(0);
    expect(graphStrings.join("\n")).not.toContain("tok/s");
  });
});

describe("scale (spec 010 T048)", () => {
  it("five_hundred_threads_derive_five_hundred_nodes_and_none_is_thinned", () => {
    // Above `SVG_NODE_CEILING` and drawn anyway: dropping nodes to stay fast would be the same
    // defect as inventing edges, one direction over. Trace draws each Thread's tool call too.
    const threads = syntheticFleet(500);
    expect(deriveFleet({ ...NONE, view: "threads", threads }).nodes).toHaveLength(500);
    const trace = deriveFleet({ ...NONE, view: "trace", threads });
    expect(trace.nodes).toHaveLength(1000);
    expect(trace.edges).toHaveLength(500);
    expect(new Set(trace.nodes.map((node) => node.thread)).size).toBe(500);
  });
});
