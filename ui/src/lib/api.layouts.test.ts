/**
 * The two committed-layout wrappers, against the command signatures they call (spec 051,
 * T039).
 *
 * `ipc.registered.test.ts` asks whether a command the UI invokes exists; it cannot ask
 * whether the *arguments* line up, and Tauri matches a JavaScript key to a Rust parameter by
 * name, so a misnamed key type-checks on both sides and the command receives nothing. So
 * this reads `commands.rs` itself, as `api.search.test.ts` does. The only stub is `invoke`,
 * the boundary being measured. What the routes answer is held against a real repository in
 * `crates/tervin-app/tests/committed_layout.rs`.
 *
 * Not checked, said rather than left to be found: the response types on either side.
 * `CommittedLayout` and `DirectoryAnswers` in `api.ts` mirror the `serde` shapes by hand.
 * Their one reader, the committed-layout review (T041), is not built.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Every `invoke` the wrappers made, in order. */
const calls = vi.hoisted(() => [] as { command: string; args: Record<string, unknown> }[]);

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args: args ?? {} });
    return Promise.resolve({});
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

/** The parameter names of one `#[tauri::command]`, less the ones Tauri supplies itself. */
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
  return [...params.matchAll(/(?:^|[(,])\s*([a-z_][a-z0-9_]*)\s*:(?!:)/g)]
    .map((m) => m[1]!)
    .filter((param) => param !== "state" && param !== "app" && param !== "window");
}

beforeEach(() => {
  calls.length = 0;
});

describe("the committed-layout wrappers", () => {
  it("the_read_sends_the_one_argument_the_command_declares", async () => {
    await api.workspaceLayoutRead("layouts/api.json");
    expect(calls).toEqual([{ command: "workspace_layout_read", args: { path: "layouts/api.json" } }]);
    expect(parameters("workspace_layout_read")).toEqual(["path"]);
  });

  it("the_directory_question_sends_the_one_argument_the_command_declares", async () => {
    await api.workspaceLayoutDirs(["src", "outside"]);
    expect(calls).toEqual([{ command: "workspace_layout_dirs", args: { dirs: ["src", "outside"] } }]);
    expect(parameters("workspace_layout_dirs")).toEqual(["dirs"]);
  });
});
