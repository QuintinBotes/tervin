/**
 * The board's wrappers, against the command signatures they call.
 *
 * The same shape and the same argument as `api.search.test.ts`, one noun later.
 * `ipc.registered.test.ts` asks whether a command the UI invokes exists; it cannot ask
 * whether the *arguments* line up, and that is the half that fails at runtime with the
 * host silently receiving `null`. Tauri matches a JavaScript key to a Rust parameter by
 * name, so `{ task_id }` against `task_id: String` looks right in both files, registers,
 * and then moves nothing.
 *
 * Eight wrappers arrive at once here, which is exactly when that mistake is cheapest to
 * make. So the parameter names are read out of `crates/tervin-app/src/work.rs` itself,
 * and so are the field names of the four structs that travel *inside* an argument, where
 * a rename would deserialise into a default rather than failing loudly.
 *
 * What this does not check, said rather than left to be found: what the commands actually
 * do. That is `crates/tervin-app/tests/board_tasks_and_the_plan_gate.rs`, against a real
 * SQLite board. And the types: `Task` and `TaskCard` in `api.ts` are hand-written mirrors
 * of the `serde` shapes and nothing here compares those.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { TASK_STATUSES } from "./board";

/** Every `invoke` a wrapper made, in order. */
const calls = vi.hoisted(() => [] as { command: string; args: Record<string, unknown> }[]);

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args: args ?? {} });
    return Promise.resolve(null);
  },
  // `api.ts` imports it for the terminal's output channel; nothing here opens one.
  Channel: class {},
}));

const api = await import("./api");

const WORK_RS = join(
  new URL("./", import.meta.url).pathname,
  "..",
  "..",
  "..",
  "crates",
  "tervin-app",
  "src",
  "work.rs",
);

function source(): string {
  return readFileSync(WORK_RS, "utf8");
}

/** `task_id` to `taskId`, which is the conversion Tauri and `serde` both apply here. */
function camel(name: string): string {
  return name.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
}

/**
 * The parameter names of one `#[tauri::command]`, as JavaScript spells them.
 *
 * Tauri converts a camelCase key to a snake_case parameter on the way through, which is
 * why every wrapper in `api.ts` writes `{ taskId }` against `task_id: String`. The
 * conversion is done here rather than compared raw, so what this asserts is the rule Tauri
 * applies rather than a spelling that happens to match. The ones Tauri supplies itself are
 * dropped.
 */
function parameters(name: string): string[] {
  const text = source();
  const at = text.search(new RegExp(`pub (?:async )?fn ${name}\\s*\\(`));
  expect(at, `work.rs no longer declares ${name}`).toBeGreaterThan(-1);
  const open = text.indexOf("(", at);
  let depth = 0;
  let close = open;
  for (; close < text.length; close += 1) {
    const ch = text[close]!;
    if (ch === "(") depth += 1;
    else if (ch === ")" && (depth -= 1) === 0) break;
  }
  return [...text.slice(open, close + 1).matchAll(/(?:^|[(,])\s*([a-z_][a-z0-9_]*)\s*:(?!:)/g)]
    .map((m) => m[1]!)
    .filter((param) => param !== "state" && param !== "app" && param !== "window")
    .map(camel);
}

/**
 * The public field names of one struct, as the wire spells them.
 *
 * Each of these four carries `#[serde(rename_all = "camelCase")]`, which the test below
 * checks is still there rather than assuming: a struct that lost the attribute would
 * expect `spec_id` and would go on reading `specId` as absent.
 */
function wireFields(name: string): string[] {
  const text = source();
  const at = text.indexOf(`pub struct ${name} {`);
  expect(at, `work.rs no longer declares ${name}`).toBeGreaterThan(-1);
  const header = text.slice(Math.max(0, at - 400), at);
  expect(header, `${name} is no longer renamed to camelCase`).toContain(
    'rename_all = "camelCase"',
  );
  const open = text.indexOf("{", at);
  const close = text.indexOf("\n}", open);
  return [...text.slice(open, close).matchAll(/^\s*pub ([a-z_][a-z0-9_]*)\s*:/gm)]
    .map((m) => m[1]!)
    .map(camel);
}

beforeEach(() => {
  calls.length = 0;
});

describe("the board's wrappers", () => {
  it("every_wrapper_sends_the_arguments_its_command_declares", async () => {
    await api.taskList({ specId: "spec_1", statuses: ["backlog"], includeArchived: true });
    await api.taskCreate("/repo", { title: "Mirror the transition table" });
    await api.taskUpdate("task_1", { title: "Renamed" });
    await api.taskMove("task_1", "in_progress", "starting on this");
    await api.taskArchive("task_1");
    await api.taskDelete("task_1");
    await api.taskCriteriaSet("task_1", [{ text: "It is done" }]);
    await api.planGateApprove("thr_1@09:00", "spec_1", [{ title: "Write the drag" }]);

    expect(calls.map((c) => c.command)).toEqual([
      "task_list",
      "task_create",
      "task_update",
      "task_move",
      "task_archive",
      "task_delete",
      "task_criteria_set",
      "plan_gate_approve",
    ]);

    for (const call of calls) {
      const declared = parameters(call.command);
      // The scan is reading a real signature rather than an empty one. Without this a
      // regex that stopped matching would compare two empty lists and pass.
      expect(declared.length, `${call.command} appears to take nothing`).toBeGreaterThan(0);
      expect(
        Object.keys(call.args).sort(),
        `${call.command} is called with keys the host does not declare`,
      ).toEqual(declared.sort());
    }
  });

  it("a_filter_a_draft_a_patch_and_a_criterion_carry_the_field_names_the_host_reads", async () => {
    // The nested half, which comparing parameter names cannot see: a struct field whose
    // name the wrapper spells differently deserialises into its default, so a listing
    // silently includes archived cards or a draft silently loses its Spec.
    await api.taskList({ specId: "spec_1", statuses: ["backlog"], includeArchived: true });
    expect(Object.keys(calls[0]!.args.filter as object).sort()).toEqual(
      wireFields("TaskQuery").sort(),
    );

    calls.length = 0;
    await api.taskCreate("/repo", {
      specId: "spec_1",
      title: "Mirror the transition table",
      body: "ui/src/lib/board.ts",
      roleId: "role_1",
      executionMode: "single_agent",
      isolation: "worktree",
    });
    expect(Object.keys(calls[0]!.args.draft as object).sort()).toEqual(
      wireFields("TaskDraft").sort(),
    );
    // And a draft says nothing about where the card lands: the status is the host's
    // answer, from the Spec, which is ruling R5 with decision 25.
    expect(Object.keys(calls[0]!.args.draft as object)).not.toContain("status");
    expect(Object.keys(calls[0]!.args.draft as object)).not.toContain("key");

    calls.length = 0;
    await api.taskUpdate("task_1", {
      title: "Renamed",
      body: "Why",
      roleId: "role_1",
      executionMode: "supervised_multi_agent",
      isolation: "container",
    });
    expect(Object.keys(calls[0]!.args.patch as object).sort()).toEqual(
      wireFields("TaskPatch").sort(),
    );
    // A patch cannot move a card either. `taskMove` is what writes a transition row.
    expect(Object.keys(calls[0]!.args.patch as object)).not.toContain("status");

    calls.length = 0;
    await api.taskCriteriaSet("task_1", [
      { id: "crit_1", text: "It is done", testName: "a_claim", met: true, specCriterion: "C1" },
    ]);
    const criteria = calls[0]!.args.criteria as object[];
    expect(Object.keys(criteria[0]!).sort()).toEqual(wireFields("CriterionDraft").sort());

    calls.length = 0;
    await api.planGateApprove("thr_1@09:00", null, [
      // The Role chosen on the row (spec 012, IPC B1), which a misspelt key would drop.
      { title: "Write the drag", body: "pointer events", roleId: "role_1", criteria: [] },
    ]);
    const proposed = calls[0]!.args.tasks as object[];
    expect(Object.keys(proposed[0]!).sort()).toEqual(wireFields("ProposedTask").sort());
    // A plan with no Spec sends `null` rather than omitting the key, because the host's
    // parameter is an `Option` and a missing key is the same value: this is the arm where
    // decision 25 files the cards ready for an agent.
    expect(calls[0]!.args.specId).toBeNull();
    // And the plan's own identity travels with it. Without it the host cannot tell a
    // second approval of one plan from a second plan, and a double click files twice.
    expect(calls[0]!.args.planId).toBe("thr_1@09:00");
  });

  it("a_move_names_a_status_in_the_words_both_sides_store", async () => {
    // The mirror's words, sent unchanged. A wrapper that title-cased or hyphenated on the
    // way past would be a second place a status is spelled, and `TaskStatus::from_wire`
    // would refuse every one of them.
    for (const status of TASK_STATUSES) {
      calls.length = 0;
      await api.taskMove("task_1", status);
      expect(calls[0]!.args.status).toBe(status);
    }
  });
});
