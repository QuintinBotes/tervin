/**
 * What the agent graph is derived from, as a pure function of what crosses IPC (spec 010).
 *
 * `deriveFleet` is the whole of the graph's knowledge: the Threads the window holds, the
 * board's Tasks, the stored Roles and the sealed Runs. Every claim here is about what that
 * function may and may not conclude from them, and the rule every one of them carries is the
 * spec's: nothing is joined unless a record names both ends.
 */

import { describe, expect, it } from "vitest";
import { deriveFleet, type FleetInput } from "./fleet";
import { role, sealedRun, task, thread } from "./fleet.fixture";

const NONE: FleetInput = { threads: [], tasks: [], roles: [], runs: [], view: "threads", cut: null };

describe("which Task a Thread is under", () => {
  it("a_thread_is_under_a_task_only_where_a_sealed_run_names_both", () => {
    const fleet = deriveFleet({
      ...NONE,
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

  it("a_thread_started_from_the_composer_has_no_task_and_no_cluster", () => {
    const fleet = deriveFleet({
      ...NONE,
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
  it("a_role_is_named_and_drawn_by_its_glyph_and_never_by_a_colour", () => {
    const fleet = deriveFleet({
      ...NONE,
      threads: [
        thread({ role: { id: "role_coder", name: "Coder" } }),
        // A Role the board no longer holds: its name is what the launch recorded, and no
        // glyph is borrowed for it, because `custom` is a role somebody picks.
        thread({ id: "thr_two", role: { id: "role_gone", name: "Reviewer" } }),
        thread({ id: "thr_three" }),
      ],
      roles: [role({ colour: "#ff00aa", glyph: "coder" })],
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
