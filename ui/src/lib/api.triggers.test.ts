/**
 * The three trigger wrappers, against the command signatures they call.
 *
 * `ipc.registered.test.ts` asks whether a command the UI invokes exists. It cannot ask
 * whether the *arguments* line up, and that is the half that fails at runtime with the
 * command silently receiving `null`: Tauri matches a JavaScript key to a Rust parameter
 * by name, so `{ trigger }` against `triggers: Vec<Trigger>` type-checks on both sides,
 * registers, and then saves nothing.
 *
 * So the second test below reads `commands.rs` itself and compares its parameter names
 * with the keys the wrapper actually sends. The Rust source is the real thing here —
 * there is no fixture of it — and the only stub is `invoke`, which is the boundary being
 * measured rather than the thing under test.
 *
 * What this does not check, said rather than left to be found: the *types* on either
 * side. `TriggerSet` in `api.ts` is a hand-written mirror of the `serde` shape and
 * nothing compares the two.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
// Type-only, so it is erased before the mock below has to be hoisted above it.
import type { Trigger } from "./api";

/** Every `invoke` the wrappers made, in order. */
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

const COMMANDS_RS = join(
  new URL("./", import.meta.url).pathname,
  "..",
  "..",
  "..",
  "crates",
  "tervin-app",
  "src",
  "commands.rs",
);

/**
 * The parameter names of one `#[tauri::command]`, less the ones Tauri supplies itself.
 *
 * A name counts when it is at the start of the list or after a top-level comma, so
 * `Vec<block_engine::Trigger>` contributes nothing — `block_engine` is preceded by `<`
 * and its `::` is not the `:` of a binding.
 */
function parameters(name: string): string[] {
  const source = readFileSync(COMMANDS_RS, "utf8");
  const at = source.search(new RegExp(`pub (?:async )?fn ${name}\\s*\\(`));
  expect(at, `commands.rs no longer declares ${name}`).toBeGreaterThan(-1);
  const open = source.indexOf("(", at);
  let depth = 0;
  let close = open;
  for (; close < source.length; close++) {
    const ch = source[close]!;
    if (ch === "(") depth++;
    else if (ch === ")" && --depth === 0) break;
  }
  const params = source.slice(open, close + 1);
  return [...params.matchAll(/(?:^|[(,])\s*(?:mut\s+)?([a-z_][a-z0-9_]*)\s*:(?!:)/g)]
    .map((m) => m[1]!)
    .filter((param) => param !== "state" && param !== "app" && param !== "window");
}

beforeEach(() => {
  calls.length = 0;
});

describe("the trigger IPC wrappers", () => {
  it("each_wrapper_invokes_the_command_the_host_registers", async () => {
    await api.triggersList();
    await api.triggersSave([
      {
        id: "t_1",
        name: "Build failed",
        pattern: "^error:",
        enabled: true,
        actions: [{ action: "highlight" }],
        source: "global",
      },
    ], "absent");
    await api.triggersTest("^error:", "error: here\n");

    expect(calls.map((c) => c.command)).toEqual([
      "triggers_list",
      "triggers_save",
      "triggers_test",
    ]);
    // The values go through untouched: a wrapper that rewrote a pattern on the way past
    // would be a second place a regular expression is interpreted.
    expect(calls[2]!.args).toEqual({ pattern: "^error:", sample: "error: here\n" });
    const saved = calls[1]!.args.triggers as Trigger[];
    expect(saved[0]!.pattern).toBe("^error:");
  });

  it("the_arguments_each_wrapper_sends_are_the_ones_the_command_declares", async () => {
    await api.triggersList();
    await api.triggersSave([], "absent");
    await api.triggersTest("x", "y");

    for (const call of calls) {
      // Guard: a parse that found nothing would make every comparison below trivially
      // true for the two-argument commands as well.
      const declared = parameters(call.command);
      expect(
        Object.keys(call.args).sort(),
        `${call.command} is invoked with different arguments than it declares`,
      ).toEqual(declared.sort());
    }
    // And the scan is reading real signatures, not empty ones.
    expect(parameters("triggers_test")).toEqual(["pattern", "sample"]);
  });

  it("the_subject_a_tested_pattern_is_reported_by_is_the_one_the_host_writes", async () => {
    // `Triggers.tsx` swaps this prefix for the trigger's own name so that a refusal can
    // say which of several rows it is about. The swap is written to pass an unrecognised
    // sentence through whole, so drift here is not a broken message — it is a refusal
    // that silently stops naming the trigger, which is exactly the kind of quiet loss
    // nobody notices. Read out of the Rust rather than duplicated as a fixture.
    const source = readFileSync(COMMANDS_RS, "utf8");
    const declared = /const PATTERN_UNDER_TEST: &str = "([^"]*)";/.exec(source);
    expect(declared, "commands.rs no longer declares PATTERN_UNDER_TEST").not.toBeNull();
    expect(api.PATTERN_UNDER_TEST).toBe(declared![1]);
  });
});
