/**
 * The universal-search wrapper, against the command signature it calls.
 *
 * Same shape and same argument as `api.triggers.test.ts`, one slice later.
 * `ipc.registered.test.ts` asks whether a command the UI invokes exists; it cannot ask
 * whether the *arguments* line up, and that is the half that fails at runtime with the
 * command silently receiving `null`. Tauri matches a JavaScript key to a Rust parameter
 * by name, so `{ query, limit }` against `request: SearchRequest` type-checks on both
 * sides, registers, and then searches for nothing at all.
 *
 * So the second test reads `commands.rs` itself and compares its parameter names with
 * the keys the wrapper sends. The Rust source is the real thing here — there is no
 * fixture of it — and the only stub is `invoke`, which is the boundary being measured
 * rather than the thing under test. What universal search actually *finds* is proved
 * against real stores in `crates/tervin-app/tests/universal_search.rs`; nothing here
 * makes a claim about that.
 *
 * What this does not check, said rather than left to be found: the types on either
 * side. `SearchResults` in `api.ts` is a hand-written mirror of the `serde` shape and
 * nothing compares the two.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/** Every `invoke` the wrapper made, in order. */
const calls = vi.hoisted(() => [] as { command: string; args: Record<string, unknown> }[]);

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (command: string, args?: Record<string, unknown>) => {
    calls.push({ command, args: args ?? {} });
    return Promise.resolve({ hits: [], sources: [] });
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

/** The fields `SearchRequest` declares, which is what goes inside `request`. */
function requestFields(): string[] {
  const source = readFileSync(COMMANDS_RS, "utf8");
  const at = source.indexOf("pub struct SearchRequest");
  expect(at, "commands.rs no longer declares SearchRequest").toBeGreaterThan(-1);
  const open = source.indexOf("{", at);
  const close = source.indexOf("}", open);
  return [...source.slice(open, close).matchAll(/^\s*pub ([a-z_][a-z0-9_]*)\s*:/gm)].map(
    (m) => m[1]!,
  );
}

beforeEach(() => {
  calls.length = 0;
});

describe("the universal search wrapper", () => {
  it("the_arguments_it_sends_are_the_ones_the_command_declares", async () => {
    await api.searchAll("parser", 5);

    expect(calls.map((c) => c.command)).toEqual(["search_all"]);
    expect(Object.keys(calls[0]!.args).sort()).toEqual(parameters("search_all").sort());
    // And the scan is reading a real signature, not an empty one.
    expect(parameters("search_all")).toEqual(["request"]);

    // The nested half, which the parameter comparison above cannot see: a request whose
    // fields were misnamed would arrive as a `SearchRequest` that fails to deserialise.
    const request = calls[0]!.args.request as Record<string, unknown>;
    expect(Object.keys(request).sort()).toEqual(requestFields().sort());
    // The filters travel inside the request rather than beside it, which is why
    // `SearchRequest` is a struct at all — a command whose parameter list grew by eight
    // would be a command every caller had to be edited to keep calling. A caller that
    // names none of them sends the empty object, which the host reads as "no narrowing".
    expect(request).toEqual({ query: "parser", limit: 5, filters: {} });
  });

  it("the_query_goes_through_untouched", async () => {
    // A wrapper that trimmed, lower-cased or escaped on the way past would be a second
    // place a query is interpreted, and the host would then be searching for something
    // other than what was typed. `  a1b2c3d ` is the case that shows it: the host trims
    // and matches a sha prefix, and a wrapper that had already lower-cased would hide
    // which of the two did it.
    await api.searchAll("  A1B2C3D ");
    expect((calls[0]!.args.request as Record<string, unknown>).query).toBe("  A1B2C3D ");
  });
});
