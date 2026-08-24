/**
 * The Deck's grouping and Rust's own classification are one partition, in two languages.
 *
 * `deckGroup` files each of the seventeen `ThreadState`s into one of five buckets.
 * `crates/tervin-core/src/thread.rs` does the same job with `needs_user()`,
 * `is_working()` and `is_terminal()`, and it has to: the runtime side decides with those
 * and cannot import a TypeScript module. Two implementations of one partition is the
 * arrangement that drifts, and the drift is invisible — a state added to `needs_user()`
 * for a new adapter still renders in the Deck, still gets a colour, and simply stops
 * being counted as waiting on the user. Nothing on the screen looks broken. The waiting
 * chip is just quietly one short.
 *
 * So this reads the Rust file and asserts the two partitions are the same partition. It
 * is the same static-check idiom as `ipc.registered.test.ts` and, on the Rust side,
 * `state.rs`'s `every_shell_tool_name_is_one_an_adapter_actually_sends`: a fact about two
 * source files is checked by reading both, which fails at the moment the second one is
 * forgotten rather than whenever someone happens to open the Deck.
 *
 * What it does not check: that either side is *right* about a given state. Both could
 * agree that `testing` is idle. It checks that they agree, which is the failure that
 * actually happens — one side edited, the other not.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import type * as api from "./api";
import { deckGroup, type DeckGroup } from "./threadstate";

const LIB = new URL("./", import.meta.url).pathname;
const THREAD_RS = join(LIB, "..", "..", "..", "crates", "tervin-core", "src", "thread.rs");

const rust = readFileSync(THREAD_RS, "utf8");

/**
 * PascalCase variant to the string that crosses the wire.
 *
 * `#[serde(rename_all = "snake_case")]` is what actually performs this, and the test
 * below asserts the attribute is still on the enum — without it this function would be
 * inventing names that nothing sends, and every set below would be empty in the same way.
 */
function wireName(variant: string): string {
  return variant.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase();
}

/** Every variant of `ThreadState`, in the order the enum declares them. */
function variants(): string[] {
  const body = /enum ThreadState \{([\s\S]*?)\n\}/.exec(rust);
  if (!body) return [];
  return [...body[1]!.matchAll(/^\s{4}([A-Z][A-Za-z]*),$/gm)].map((m) => wireName(m[1]!));
}

/**
 * The variants one `matches!` predicate answers true for.
 *
 * Anchored on the function's own closing brace at four spaces of indentation, so `tone()`
 * — which mentions `Self::` seven more times and calls two of these predicates — cannot
 * leak into another's set.
 */
function classifiedBy(fn: string): string[] {
  const body = new RegExp(`fn ${fn}\\(&self\\) -> bool \\{([\\s\\S]*?)\\n    \\}`).exec(rust);
  if (!body) return [];
  return [...body[1]!.matchAll(/Self::([A-Z][A-Za-z]*)/g)].map((m) => wireName(m[1]!));
}

/** The states `deckGroup` files under any of `groups`, as the Rust enum orders them. */
function filedUnder(...groups: DeckGroup[]): string[] {
  return variants().filter((state) => groups.includes(deckGroup(state as api.ThreadState)));
}

describe("the Deck's grouping and thread.rs", () => {
  it("file_exactly_the_same_states_under_waiting_as_rust_calls_needs_user", () => {
    expect(filedUnder("waiting").sort()).toEqual(classifiedBy("needs_user").sort());
  });

  it("file_exactly_the_same_states_under_working_as_rust_calls_is_working", () => {
    expect(filedUnder("working").sort()).toEqual(classifiedBy("is_working").sort());
  });

  it("file_exactly_the_states_rust_calls_terminal_under_failed_or_done", () => {
    // Two groups against one predicate, because the Deck splits what Rust does not: a
    // Thread that completed and a Thread that failed are both over, and a reader has
    // entirely different business with them.
    expect(filedUnder("failed", "done").sort()).toEqual(classifiedBy("is_terminal").sort());
  });

  it("file_under_idle_exactly_the_states_rust_classifies_as_none_of_the_three", () => {
    // The remainder, asserted rather than left over. Without this a state added to the
    // Rust enum and to no predicate would land in `deckGroup`'s fallback on one side and
    // in `tone()`'s `_ =>` on the other, and the three assertions above would all pass
    // while the two sides had quietly stopped covering the same seventeen states.
    const classified = new Set([
      ...classifiedBy("needs_user"),
      ...classifiedBy("is_working"),
      ...classifiedBy("is_terminal"),
    ]);
    const remainder = variants().filter((state) => !classified.has(state));

    expect(filedUnder("idle").sort()).toEqual(remainder.sort());
  });

  it("agree_about_every_state_the_enum_declares_and_leave_none_unclassified", () => {
    // The four assertions above compare sets; this one says the sets cover the enum. A
    // variant the scan failed to read would be absent from both sides of every
    // comparison and would break none of them.
    const grouped = [
      ...filedUnder("waiting"),
      ...filedUnder("working"),
      ...filedUnder("failed", "done"),
      ...filedUnder("idle"),
    ];

    expect(grouped.sort()).toEqual([...variants()].sort());
  });

  it("build_the_wire_names_serde_actually_writes_rather_than_a_guess_at_them", () => {
    // `wireName` reimplements one serde attribute. If the attribute goes, the names this
    // whole file compares are fiction — and fiction that compares equal to itself, so
    // every assertion above would still pass.
    expect(rust).toMatch(/#\[serde\(rename_all = "snake_case"\)\]\s*pub enum ThreadState/);
    // Spot-checked against the union in `api.ts`, which is hand-written from the same
    // serde output: the two-word and four-word cases are where a transformation goes
    // wrong, and both exist here.
    expect(wireName("AwaitingInput")).toBe("awaiting_input");
    expect(wireName("WaitingForExternalTool")).toBe("waiting_for_external_tool");
  });

  it("a_broken_scan_cannot_report_success", () => {
    // Every function above returns `[]` when its pattern stops matching, and two empty
    // sets compare equal. Without these floors a renamed predicate or a reformatted enum
    // would turn this file green while it checked nothing at all. The numbers are the
    // counts at the time of writing, as a lower bound: the vocabulary grows.
    expect(variants().length).toBeGreaterThanOrEqual(17);
    expect(classifiedBy("needs_user").length).toBeGreaterThanOrEqual(3);
    expect(classifiedBy("is_working").length).toBeGreaterThanOrEqual(8);
    expect(classifiedBy("is_terminal").length).toBeGreaterThanOrEqual(4);
  });
});
