/**
 * Two readers decide what state a Thread is in, and they must not disagree.
 *
 * `lastThreadState` in `store.ts` derives the state of a Thread reopened from history by
 * walking its events. `EventPayload::announces_state` in `tervin-core` derives the state
 * of a *live* Thread for the `thread://state` channel. Same question, two answers, in two
 * languages — which is exactly the shape the surface list defect had, and it failed the
 * same way: the host matched only on `ThreadState`, so a Thread that had finished went on
 * reading as working, while the same Thread reopened from history read as completed.
 *
 * This holds them level by comparing which payload kinds each one treats as an
 * announcement. It cannot check that the *states* agree — one side names them in Rust and
 * the other in TypeScript — so it checks the part that actually drifted: the list.
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const LIB = new URL("./", import.meta.url).pathname;
const EVENTS_RS = join(LIB, "..", "..", "..", "crates", "tervin-core", "src", "events.rs");
const STORE_TS = join(LIB, "store.ts");

/** The body of a named `fn`/`function`, from its opening brace to the matching close. */
function bodyOf(source: string, signature: string): string {
  const start = source.indexOf(signature);
  expect(start, `${signature} is gone — this guard is reading the wrong file`).toBeGreaterThan(-1);
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) return source.slice(open, i + 1);
  }
  throw new Error(`unbalanced braces after ${signature}`);
}

/**
 * `Self::ThreadCompleted` → `thread.completed`.
 *
 * The Rust variant names and the wire kinds are the same words in different cases, and
 * `kind()` in the same file is what makes that true.
 */
function wireKind(variant: string): string {
  return variant.replace(/^Thread/, "thread.").toLowerCase().replace("thread.state", "thread.state");
}

describe("what a payload says about a Thread's state", () => {
  it("the_two_readings_of_a_finished_thread_agree", () => {
    const rust = bodyOf(readFileSync(EVENTS_RS, "utf8"), "pub fn announces_state(");
    const hostKinds = new Set(
      [...rust.matchAll(/Self::(Thread[A-Za-z]+)\s*\{/g)].map((m) => wireKind(m[1]!)),
    );

    const ts = bodyOf(readFileSync(STORE_TS, "utf8"), "function lastThreadState(");
    const historyKinds = new Set(
      [...ts.matchAll(/payload\.type === "([a-z.]+)"/g)].map((m) => m[1]!),
    );

    expect(hostKinds.size, "announces_state matched no payloads").toBeGreaterThan(0);
    expect([...historyKinds].sort()).toEqual([...hostKinds].sort());
  });

  it("a_finished_thread_is_one_of_the_kinds_both_of_them_read", () => {
    // The regression this exists for, named on its own so a failure says which half
    // broke: whichever list shrinks, `thread.completed` has to stay in both.
    const rust = bodyOf(readFileSync(EVENTS_RS, "utf8"), "pub fn announces_state(");
    const ts = bodyOf(readFileSync(STORE_TS, "utf8"), "function lastThreadState(");

    expect(rust).toContain("ThreadCompleted");
    expect(rust).toContain("ThreadFailed");
    expect(ts).toContain('"thread.completed"');
    expect(ts).toContain('"thread.failed"');
  });
});
