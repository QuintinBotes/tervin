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
import { STALL_AFTER_MS, deriveFleet, inspectorRows, type FleetInput } from "./fleet";
import { approval, event, role, sealedRun, spec, syntheticFleet, task, thread } from "./fleet.fixture";

const NONE: FleetInput = {
  threads: [],
  tasks: [],
  specs: [],
  runs: [],
  view: "threads",
  costs: {},
  now: Date.parse("2026-01-01T00:00:00Z"),
  cut: null,
  roles: [],
  approvals: [],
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

  it("a_call_another_hook_rewrote_is_not_drawn_as_the_command_that_was_asked_for", () => {
    const rewrite = event("tool.rewritten", "2026-01-01T00:00:05Z", { tool_use_id: "t1", shown: "git status", rewritten: "rtk git status" });
    const threads = [thread({ state: "completed", events: [requested("t1", "git status"), rewrite, completed("t1", false, 10)] })];
    const at = (cut: number | null) => {
      const node = deriveFleet({ ...NONE, view: "trace", threads, cut }).nodes.find((n) => n.id === "thr_one:tool:t1")!;
      return [node.tag, value(inspectorRows(threads[0]!, node, [], [], [], NONE.now, cut), "Command")?.value];
    };
    expect(at(null)).toEqual(["Bash", "git status (as the agent asked for it; the Thread says what another hook did to it)"]);
    // A replay does not know yet what the hook will answer.
    expect(at(Date.parse("2026-01-01T00:00:02Z"))).toEqual(["git", "git status"]);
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
      // Roles folds by stored Role (T039), and these two Threads were launched under none.
      expect(fleet.nodes.map((node) => node.cluster), view).toEqual(
        view === "trace" ? ["task_one", "task_one"] : view === "roles" ? [] : [undefined, undefined],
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
    for (const view of ["trace", "threads"] as const) {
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
  it("a_role_is_named_drawn_by_its_glyph_and_filled_in_the_colour_it_was_launched_under", () => {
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
    // T024 and T029: the Role's own colour, the one its author chose, is the node's fill; a
    // Thread with no Role takes the panel's ink, and so does a Role stored with no colour.
    expect([node("thr_one").colour, node("thr_two").colour, node("thr_three").colour]).toEqual(["#ff00aa", "#ff00aa", undefined]);
    const blank = deriveFleet({ ...NONE, threads: [thread({ role: { id: "r", name: "Coder", glyph: "coder", colour: "" } })] });
    expect(blank.nodes[0]!.colour).toBeUndefined();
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

  it("the_threads_inspector_says_tokens_in_and_out_elapsed_and_cost_from_the_newest_report", () => {
    // D:1114-1122: "8,410 in  3,902 out, last turn 12s ago", Elapsed and Cost, each from the
    // newest `cost.updated` the Thread holds by the playhead, and each absence in the muted ink.
    const report = (ts: string, snapshot: Record<string, unknown>) => event("cost.updated", ts, { snapshot });
    const started = event("thread.started", "2026-01-01T00:00:00Z");
    const priced = thread({
      events: [
        started,
        report("2026-01-01T00:00:20Z", { input_tokens: 100, output_tokens: 20, total_cost_usd: 0.01 }),
        report("2026-01-01T00:00:48Z", { input_tokens: 8_410, output_tokens: 3_902, total_cost_usd: 0.4215 }),
      ],
    });
    const rowsAt = (subject: ThreadView, cut: number | null = null) => {
      const node = deriveFleet({ ...NONE, now, cut, threads: [subject], costs }).nodes[0]!;
      return inspectorRows(subject, node, [], [], [], now, cut);
    };
    const value = (rows: ReturnType<typeof inspectorRows>, label: string) => rows.find((row) => row.label === label);
    const rows = rowsAt(priced);
    expect(value(rows, "Tokens")).toEqual({ label: "Tokens", value: "8,410 in  3,902 out, last turn 12s ago" });
    expect(value(rows, "Elapsed")).toEqual({ label: "Elapsed", value: formatElapsed(60_000) });
    expect(value(rows, "Cost")).toEqual({ label: "Cost", value: "$0.42" });

    // Under the playhead the newest report is the one before it, and the clock is the playhead's.
    const scrubbed = rowsAt(priced, now - 30_000);
    expect(value(scrubbed, "Tokens")?.value).toBe("100 in  20 out, last turn 10s ago");
    expect(value(scrubbed, "Cost")?.value).toBe("$0.01");
    expect(value(scrubbed, "Elapsed")?.value).toBe(formatElapsed(30_000));

    // Tokens without money, as Codex reports: no Cost, said so, and never "$0.00".
    const unpriced = rowsAt(thread({ events: [started, report("2026-01-01T00:00:48Z", { input_tokens: 5, output_tokens: 6 })] }));
    expect(value(unpriced, "Tokens")?.value).toBe("5 in  6 out, last turn 12s ago");
    expect(value(unpriced, "Cost")).toEqual({ label: "Cost", value: "not reported by this runtime", absent: true });

    // Nothing recorded at all: no time to measure from, and no report.
    const silent = inspectorRows(thread(), deriveFleet({ ...NONE, now, threads: [thread()] }).nodes[0]!, [], [], [], now);
    expect(value(silent, "Elapsed")).toEqual({ label: "Elapsed", value: "not reported by this runtime", absent: true });
    expect(value(silent, "Cost")?.absent).toBe(true);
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

/** A request for permission, as every adapter writes it: `permission.requested`. */
function asked(id: string, ts = "2026-01-01T00:00:03Z", interceptable = true) {
  return event("permission.requested", ts, {
    request_id: id,
    action: "git push",
    risk: { level: "high", reasons: [], enforceable: interceptable },
    interceptable,
  });
}
/** The answer to one, naming it or not. */
function answered(type: "permission.granted" | "permission.denied", id: string | null, ts = "2026-01-01T00:00:05Z") {
  return event(type, ts, {
    ...(id !== null && { request_id: id }),
    action: "git push",
    authority: "user",
    ...(type === "permission.granted" ? { scope: "once" } : { reason: "not now" }),
  });
}
const gatesOf = (fleet: ReturnType<typeof deriveFleet>) =>
  fleet.nodes.filter((node) => node.kind === "gate" || node.kind === "you");

describe("gates (spec 010 T025)", () => {
  it("a_permission_request_is_a_gate_joined_to_the_agent_that_was_asked", () => {
    const threads = [thread({ events: [event("thread.started"), asked("r1"), answered("permission.denied", "r1")] })];
    const fleet = deriveFleet({ ...NONE, view: "trace", threads });
    expect(gatesOf(fleet)).toMatchObject([
      { id: "thr_one:gate:r1", thread: "thr_one", kind: "gate", tag: "gate", caption: "refused" },
    ]);
    expect(fleet.edges).toEqual([{ from: "thr_one", to: "thr_one:gate:r1", label: "deferred", kind: "gate" }]);
    // Trace alone draws what a Thread did.
    expect(gatesOf(deriveFleet({ ...NONE, view: "threads", threads }))).toEqual([]);
  });

  it("no_line_joins_a_gate_to_a_tool_because_no_event_names_both", () => {
    // `permission.requested` carries no `tool_use_id` (T007): the gate hangs off the agent.
    const threads = [
      thread({ events: [event("thread.started"), requested("t1", "git push"), asked("r1"), answered("permission.denied", "r1")] }),
    ];
    const edges = deriveFleet({ ...NONE, view: "trace", threads }).edges;
    expect(edges.filter((edge) => edge.to === "thr_one:gate:r1").map((edge) => edge.from)).toEqual(["thr_one"]);
    expect(edges.some((edge) => edge.from.includes(":tool:") && edge.to.includes(":gate:"))).toBe(false);
  });

  it("an_open_request_is_drawn_waiting_with_no_verdict_yet", () => {
    const threads = [thread({ state: "waiting_for_permission", events: [event("thread.started"), asked("r1")] })];
    const fleet = deriveFleet({ ...NONE, view: "trace", threads });
    // A state and a word, never a colour: the node says Waiting under its dashed ring (T066).
    expect(gatesOf(fleet)).toMatchObject([{ kind: "you", tag: "Q", caption: "decision open", state: "waiting" }]);
    expect(fleet.edges).toEqual([
      { from: "thr_one", to: "thr_one:gate:r1", label: "no verdict yet", kind: "blocked" },
    ]);
    const node = gatesOf(fleet)[0]!;
    expect(inspectorRows(threads[0]!, node, [], []).find((row) => row.label === "Verdict")).toEqual({
      label: "Verdict",
      value: "pending",
      absent: true,
    });
    // A request this window holds and no event has drawn yet is the same open gate.
    const held = deriveFleet({
      ...NONE,
      view: "trace",
      threads: [thread({ state: "waiting_for_permission", events: [event("thread.started")] })],
      approvals: [approval()],
    });
    expect(gatesOf(held)).toMatchObject([{ id: "thr_one:gate:req_one", kind: "you", state: "waiting" }]);
  });

  it("a_gate_says_refused_or_allowed_from_the_answer_that_carried_its_request_id", () => {
    const threads = [
      thread({
        events: [
          event("thread.started"),
          asked("r1"),
          asked("r2", "2026-01-01T00:00:04Z"),
          answered("permission.granted", "r1"),
          answered("permission.denied", "r2", "2026-01-01T00:00:06Z"),
        ],
      }),
    ];
    const fleet = deriveFleet({ ...NONE, view: "trace", threads });
    expect(gatesOf(fleet).map((node) => [node.id, node.caption])).toEqual([
      ["thr_one:gate:r1", "allowed"],
      ["thr_one:gate:r2", "refused"],
    ]);
    const rows = inspectorRows(threads[0]!, gatesOf(fleet)[1]!, [], []);
    expect(rows.find((row) => row.label === "Verdict")?.value).toBe("refused");
    expect(rows.find((row) => row.label === "Answered in")?.value).toBe("2.0s");
  });

  it("an_answer_with_no_request_id_closes_no_gate", () => {
    const threads = [thread({ events: [event("thread.started"), asked("r1"), answered("permission.denied", null)] })];
    const [gate] = gatesOf(deriveFleet({ ...NONE, view: "trace", threads }));
    expect(gate!.caption).not.toBe("refused");
    // Not waiting on you either: the Thread is working, so the record says only that no
    // verdict was written down.
    expect(gate).toMatchObject({ kind: "gate", caption: "no verdict recorded" });
    // The inspector called it pending, which is a claim that somebody is still to answer.
    const verdict = inspectorRows(threads[0]!, gate!, [], []).find((row) => row.label === "Verdict");
    expect(verdict).toMatchObject({ value: "no verdict recorded", absent: true });
  });

  it("a_request_tervin_could_only_watch_reads_observed", () => {
    // FR-015: no gate word where Tervin could not intercept, whatever answer followed.
    const threads = [
      thread({ events: [event("thread.started"), asked("r1", undefined, false), answered("permission.granted", "r1")] }),
    ];
    const fleet = deriveFleet({ ...NONE, view: "trace", threads });
    const [gate] = gatesOf(fleet);
    expect(gate).toMatchObject({ kind: "gate", caption: "observed" });
    expect(inspectorRows(threads[0]!, gate!, [], []).find((row) => row.label === "Verdict")?.value).toBe("observed");
  });
});

describe("a scrubbed graph (spec 010 T047)", () => {
  it("a_tool_or_gate_that_had_not_happened_yet_is_absent_from_a_scrubbed_graph", () => {
    const threads = [
      thread({
        events: [
          event("thread.started"),
          requested("t1", "cargo test", "2026-01-01T00:00:10Z"),
          asked("r1", "2026-01-01T00:00:20Z"),
          answered("permission.denied", "r1", "2026-01-01T00:00:40Z"),
        ],
      }),
    ];
    const at = (ts: string) => deriveFleet({ ...NONE, view: "trace", threads, cut: Date.parse(ts) });
    expect(at("2026-01-01T00:00:05Z").nodes.map((node) => node.id)).toEqual(["thr_one"]);
    expect(gatesOf(at("2026-01-01T00:00:15Z"))).toEqual([]);
    // Asked by the playhead and not yet answered by it: open as of then, and not refused.
    expect(gatesOf(at("2026-01-01T00:00:30Z")).map((node) => node.caption)).not.toContain("refused");
    expect(gatesOf(at("2026-01-01T00:00:50Z")).map((node) => node.caption)).toEqual(["refused"]);
    // A request held now is not on a graph of the past.
    expect(
      gatesOf(deriveFleet({ ...NONE, view: "trace", threads, approvals: [approval()], cut: Date.parse("2026-01-01T00:00:05Z") })),
    ).toEqual([]);
  });
});

describe("flags (spec 010 T033 to T035)", () => {
  const start = Date.parse("2026-01-01T00:00:00Z");
  const iso = (ms: number) => new Date(start + ms).toISOString();
  const flagged = (fleet: ReturnType<typeof deriveFleet>) =>
    fleet.nodes.filter((node) => node.flag).map((node) => [node.id, node.flag, node.alert]);

  it("a_running_thread_silent_for_longer_than_the_bound_is_stalled_by_the_age_of_its_last_event_of_any_kind", () => {
    const now = start + 4 * 60_000 + 2_000;
    // The last event is a read, which is no milestone: any event counts as a sign of life.
    const threads = [thread({ events: [event("thread.started"), event("file.read", iso(0))] })];
    for (const view of ["trace", "threads"] as const) {
      expect(flagged(deriveFleet({ ...NONE, view, threads, now })), view).toEqual([
        ["thr_one", "stalled", "fix the flaky auth test has produced no output for 4m 02s. Nothing failed."],
      ]);
    }
    // Inside the bound, nothing.
    expect(flagged(deriveFleet({ ...NONE, view: "trace", threads, now: start + STALL_AFTER_MS }))).toEqual([]);
    // Scrubbed, a flag would be about the present under a picture of the past.
    expect(flagged(deriveFleet({ ...NONE, view: "trace", threads, now, cut: start }))).toEqual([]);
  });

  it("a_thread_streaming_messages_is_never_stalled", () => {
    const now = start + 10 * 60_000;
    const threads = [
      thread({ events: [event("thread.started"), event("agent.message", iso(10 * 60_000 - 1_000), { text: "still going" })] }),
    ];
    expect(flagged(deriveFleet({ ...NONE, view: "trace", threads, now }))).toEqual([]);
  });

  it("a_finished_thread_is_never_stalled", () => {
    const now = start + 60 * 60_000;
    for (const state of ["completed", "failed", "waiting_for_permission"] as const) {
      const threads = [thread({ state, events: [event("thread.started")] })];
      expect(flagged(deriveFleet({ ...NONE, view: "threads", threads, now })), state).toEqual([]);
    }
  });

  it("the_stall_sentence_blames_a_tool_only_while_one_is_open_and_no_request_is", () => {
    const now = start + 5 * 60_000;
    const alert = (events: ReturnType<typeof event>[]) =>
      deriveFleet({ ...NONE, view: "trace", threads: [thread({ events })], now }).nodes.find((node) => node.id === "thr_one")!
        .alert;
    expect(alert([event("thread.started"), requested("t1", "sleep 999", iso(0))])).toBe(
      "fix the flaky auth test has produced no output for 5m 00s. Nothing failed; it is waiting on a tool that is waiting on nothing.",
    );
    expect(alert([event("thread.started"), requested("t1", "sleep 999", iso(0)), asked("r1", iso(0))])).toBe(
      "fix the flaky auth test has produced no output for 5m 00s. Nothing failed.",
    );
  });

  it("a_tool_open_longer_than_the_bound_and_every_completed_one_is_the_bottleneck", () => {
    const now = start + 10 * 60_000;
    const threads = [
      thread({
        events: [
          event("thread.started"),
          requested("t1", "cargo build", iso(0)),
          completed("t1", false, 60_000, iso(60_000)),
          requested("t2", "cargo test", iso(4 * 60_000)),
          // A sign of life, so the agent is not stalled and the tool is the one named.
          event("agent.message", iso(10 * 60_000 - 1_000), { text: "waiting on the tests" }),
        ],
      }),
    ];
    expect(flagged(deriveFleet({ ...NONE, view: "trace", threads, now }))).toEqual([
      ["thr_one:tool:t2", "bottleneck", "cargo has been open for 6m 00s, 6 times the longest call that finished."],
    ]);
    // Inside the bound it is only slow, whatever the others took.
    expect(flagged(deriveFleet({ ...NONE, view: "trace", threads, now: start + 5 * 60_000 }))).toEqual([]);
  });

  it("the_ratio_is_named_only_when_a_completed_span_exists_to_divide_by", () => {
    const now = start + 3 * 60_000;
    const threads = [
      thread({
        events: [
          event("thread.started"),
          requested("t1", "cargo test", iso(0)),
          event("agent.message", iso(3 * 60_000 - 1_000), { text: "." }),
        ],
      }),
    ];
    expect(flagged(deriveFleet({ ...NONE, view: "trace", threads, now }))).toEqual([
      ["thr_one:tool:t1", "bottleneck", "cargo has been open for 3m 00s, and no call on this Thread has finished to compare it with."],
    ]);
  });

  it("a_call_held_at_a_gate_is_drawn_waiting_on_you_and_never_as_running_or_overdue", () => {
    const now = start + 10 * 60_000;
    // Claude Code sends no event while its request is held, so the call's own is the last one.
    const threads = [
      thread({ state: "executing", events: [event("thread.started"), requested("t1", "sleep 30", iso(0)), requested("t2", "git push", iso(1))] }),
    ];
    const drawn = (held: Parameters<typeof approval>[0][], cut: number | null = null) => {
      const fleet = deriveFleet({ ...NONE, view: "trace", threads, approvals: held.map((one) => approval(one)), now, cut });
      return { calls: fleet.nodes.filter((n) => n.kind === "tool").map((n) => [n.state, n.caption]), flags: flagged(fleet) };
    };
    // The one the request names waits; the other is a call nobody was asked about.
    expect(drawn([{ call_id: "t2" }])).toEqual({ calls: [["running", "still open"], ["waiting", "waiting on you"]], flags: [] });
    // A request that names no call is not matched to one by guess, and neither is called running.
    expect(drawn([{}])).toEqual({ calls: [["idle", "still open"], ["idle", "still open"]], flags: [] });
    // Another Thread's request, one that stops nothing, and a moment in the past change nothing.
    for (const other of [{ call_id: "t2", thread_id: "thr_two" }, { call_id: "t2", interceptable: false }]) {
      expect(drawn([other]).calls).toEqual([["running", "still open"], ["running", "still open"]]);
    }
    expect(drawn([{ call_id: "t2" }], now).calls).toEqual([["idle", "still open"], ["idle", "still open"]]);
  });

  it("a_held_request_is_flagged_with_the_time_its_own_holds_until_leaves", () => {
    const now = start + 1_000;
    const threads = [thread({ state: "waiting_for_permission", events: [event("thread.started")] })];
    const held = approval({ holds_until: iso(3_500) });
    const [gate] = gatesOf(deriveFleet({ ...NONE, view: "trace", threads, approvals: [held], now }));
    expect(gate).toMatchObject({ flag: "deadline" });
    expect(gate!.alert).toContain("3.5 seconds");
    const rows = inspectorRows(threads[0]!, gate!, [], [], [held], now);
    expect(rows.find((row) => row.label === "Deadline")?.value).toBe("held about 3.5 seconds");
  });

  it("the_deadline_figure_is_read_from_the_request_and_never_written_as_a_literal", () => {
    const threads = [thread({ state: "waiting_for_permission", events: [event("thread.started")] })];
    const alertFor = (holdMs: number) =>
      gatesOf(deriveFleet({ ...NONE, view: "trace", threads, approvals: [approval({ holds_until: iso(holdMs) })], now: start }))[0]!
        .alert;
    expect(alertFor(7_000)).toContain("7 seconds");
    expect(alertFor(60_000)).toContain("60 seconds");
    const source = readFileSync(new URL("./fleet.ts", import.meta.url), "utf8");
    expect(source).not.toMatch(/3\.5|HOLD_BUDGET/);
  });

  it("a_request_with_no_holds_until_waits_indefinitely_and_is_not_flagged", () => {
    const threads = [thread({ state: "waiting_for_permission", events: [event("thread.started")] })];
    const open = approval({ holds_until: null });
    const fleet = deriveFleet({ ...NONE, view: "trace", threads, approvals: [open] });
    expect(flagged(fleet)).toEqual([]);
    const rows = inspectorRows(threads[0]!, gatesOf(fleet)[0]!, [], [], [open], NONE.now);
    expect(rows.find((row) => row.label === "Deadline")?.value).toBe("waits for your answer");
  });
});

describe("the Roles view (spec 010 T039, T040, T058)", () => {
  const coder = role();
  const tester = role({ id: "role_tester", name: "Tester", glyph: "tester" });
  const as = (r: ReturnType<typeof role>) => ({ id: r.id, name: r.name, glyph: r.glyph, colour: r.colour });

  it("the_roles_view_is_one_circle_per_stored_role", () => {
    const threads = [thread({ role: as(coder) }), thread({ id: "thr_two", runtimeId: "codex", role: as(coder) })];
    const fleet = deriveFleet({ ...NONE, view: "roles", threads, roles: [coder, tester] });
    expect(fleet.nodes).toMatchObject([
      { id: "role:role_coder", role: "Coder", glyph: "coder", caption: "2 agents", tag: "CC+" },
      // A stored Role nobody has launched as is still a role, with none behind it.
      { id: "role:role_tester", role: "Tester", glyph: "tester", caption: "0 agents", tag: "none", state: "idle" },
    ]);
    expect(fleet.clusters).toEqual([]);
  });

  it("a_thread_with_no_role_is_in_no_node", () => {
    // R5: no stand-in bucket. A Role deleted since the launch is not a stored Role either.
    const gone = role({ id: "role_gone", name: "Gone" });
    const threads = [thread(), thread({ id: "thr_two", role: as(gone) }), thread({ id: "thr_three", role: as(coder) })];
    const fleet = deriveFleet({ ...NONE, view: "roles", threads, roles: [coder] });
    expect(fleet.nodes.map((node) => [node.id, node.caption])).toEqual([["role:role_coder", "1 agent"]]);
  });

  it("a_role_says_waiting_while_any_of_its_threads_waits_on_you", () => {
    const threads = [
      thread({ role: as(coder) }),
      thread({ id: "thr_two", state: "waiting_for_permission", role: as(coder) }),
    ];
    const [node] = deriveFleet({ ...NONE, view: "roles", threads, roles: [coder] }).nodes;
    expect(node).toMatchObject({
      state: "waiting",
      caption: "2 agents · 1 waiting",
      flag: "waiting",
      alert: "Coder has a decision open. Work behind this role does not move until you answer.",
    });
    // Scrubbed, nothing is ringed: the fold is a moment in the past too.
    const scrubbed = deriveFleet({ ...NONE, view: "roles", threads, roles: [coder], cut: NONE.now });
    expect(scrubbed.nodes.map((n) => n.state)).toEqual(["idle"]);
    expect(scrubbed.nodes[0]!.flag).toBeUndefined();
  });

  it("no_line_joins_two_roles_until_a_handoff_names_both_threads", () => {
    const threads = [
      thread({ role: as(coder) }),
      thread({ id: "thr_two", role: as(tester), events: [event("thread.started")] }),
    ];
    expect(deriveFleet({ ...NONE, view: "roles", threads, roles: [coder, tester] }).edges).toEqual([]);
  });

  it("two_roles_are_joined_by_the_number_of_handoffs_recorded_between_their_threads", () => {
    const threads = [
      thread({ state: "completed", role: as(coder) }),
      thread({ id: "thr_two", state: "completed", role: as(tester), events: [receipt("thr_one")] }),
      thread({ id: "thr_three", state: "completed", role: as(tester), events: [receipt("thr_one")] }),
      // Within one role, and from a Thread under no role: neither is a line between two roles.
      thread({ id: "thr_four", state: "completed", role: as(coder), events: [receipt("thr_one")] }),
      thread({ id: "thr_five", state: "completed", events: [receipt("thr_two")] }),
    ];
    const fleet = deriveFleet({ ...NONE, view: "roles", threads, roles: [coder, tester] });
    expect(fleet.edges).toEqual([
      { from: "role:role_coder", to: "role:role_tester", label: "2 handoffs", kind: "handoff", live: false },
    ]);
  });

  it("a_role_meter_says_how_many_of_its_threads_reported", () => {
    const now = Date.parse("2026-01-01T00:01:00Z");
    const threads = [
      thread({ role: as(coder) }),
      thread({ id: "thr_two", role: as(coder) }),
      thread({ id: "thr_three", role: as(coder) }),
    ];
    const costs = {
      thr_one: [{ delta: 3_000, at: now - 12_000 }],
      thr_two: [{ delta: 900, at: now - 30_000 }],
    };
    const [node] = deriveFleet({ ...NONE, view: "roles", threads, roles: [coder, tester], costs, now }).nodes;
    expect(node!.meter).toBe("3,900 tok last turn, 2 of 3 reporting");
    const [none] = deriveFleet({ ...NONE, view: "roles", threads, roles: [coder], now }).nodes;
    expect(none!.meter).toBe("no tokens reported");
  });
});
