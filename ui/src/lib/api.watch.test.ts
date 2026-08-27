/**
 * The two open-file watch wrappers, against the command signatures they call, and the
 * event name against the host's own constant.
 *
 * `ipc.registered.test.ts` asks whether a command the UI invokes exists. It cannot ask
 * whether the *arguments* line up, and that is the half that fails at runtime with the
 * command silently receiving `null`: Tauri matches a JavaScript key to a Rust parameter
 * by name, so `{ text }` against `expected: String` type-checks on both sides, registers,
 * and then watches the file against an empty baseline — which would report every file as
 * changed the moment it was opened. So the second test reads `commands.rs` itself.
 *
 * The event name is the same shape of defect one door along. A listener and an emitter
 * agreeing on a string is the whole of the wiring, and nothing about a rename of either
 * fails: the UI would simply stop being told that files it has open have changed, which
 * looks exactly like nothing having changed. It is read out of `open_files.rs` rather
 * than duplicated as a fixture.
 *
 * What this does not check, said rather than left to be found: the *types* on either
 * side. `WatchedFile` and `OpenFileChanged` in `api.ts` are hand-written mirrors of the
 * `serde` shapes and nothing compares the two.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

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

const HOST = join(new URL("./", import.meta.url).pathname, "..", "..", "..", "crates", "tervin-app", "src");
const COMMANDS_RS = join(HOST, "commands.rs");
const OPEN_FILES_RS = join(HOST, "open_files.rs");

/**
 * The parameter names of one `#[tauri::command]`, less the ones Tauri supplies itself.
 *
 * A name counts when it is at the start of the list or after a top-level comma, so a
 * generic argument inside a type contributes nothing.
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
  return [...params.matchAll(/(?:^|[(,])\s*([a-z_][a-z0-9_]*)\s*:(?!:)/g)]
    .map((m) => m[1]!)
    .filter((param) => param !== "state" && param !== "app" && param !== "window");
}

beforeEach(() => {
  calls.length = 0;
});

describe("the open-file watch IPC wrappers", () => {
  it("each_watch_wrapper_invokes_the_command_the_host_registers", async () => {
    await api.fsWatchOpen("/p/src/lib.rs", "fn main() {}\n");
    await api.fsWatchClose("/p/src/lib.rs");

    expect(calls.map((c) => c.command)).toEqual(["fs_watch_open", "fs_watch_close"]);
    // The text goes through untouched. The host hashes this exact string as the baseline
    // it will compare the disk against, so a wrapper that trimmed or normalised anything
    // would make every file read as changed the instant it was opened.
    expect(calls[0]!.args).toEqual({ path: "/p/src/lib.rs", expected: "fn main() {}\n" });
  });

  it("the_arguments_each_watch_wrapper_sends_are_the_ones_the_command_declares", async () => {
    await api.fsWatchOpen("/p/README.md", "# Title\n");
    await api.fsWatchClose("/p/README.md");

    for (const call of calls) {
      const declared = parameters(call.command);
      expect(
        Object.keys(call.args).sort(),
        `${call.command} is invoked with different arguments than it declares`,
      ).toEqual(declared.sort());
    }
    // And the scan is reading a real signature, not an empty one.
    expect(parameters("fs_watch_open")).toEqual(["path", "expected"]);
  });

  it("the_event_the_ui_listens_for_is_the_one_the_host_emits", () => {
    const source = readFileSync(OPEN_FILES_RS, "utf8");
    const declared = /pub const CHANGED_EVENT: &str = "([^"]+)"/.exec(source);
    expect(declared, "open_files.rs no longer declares CHANGED_EVENT").not.toBeNull();
    expect(api.FILE_CHANGED_EVENT).toBe(declared![1]!);
  });
});
