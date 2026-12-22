/**
 * Spec 032 FR-005: the sources a question row draws are the ones the decision record stores.
 * Read from `model.rs` as text, as `board.transitions.test.ts` reads `status.rs`.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { DECISION_SOURCES } from "./api";

const MODEL = resolve(__dirname, "../../../crates/tervin-work/src/model.rs");

describe("the question sources", () => {
  it("the_question_sources_the_row_draws_are_the_ones_the_record_stores", () => {
    const text = readFileSync(MODEL, "utf8");
    const body = /impl DecisionSource \{[\s\S]*?fn as_str\(self\)[\s\S]*?match self \{([\s\S]*?)\n\s*\}/.exec(text);
    expect(body, "DecisionSource::as_str was not found").not.toBeNull();
    const words = [...body![1]!.matchAll(/=> "([a-z-]+)"/g)].map((m) => m[1]);
    expect(words.length).toBeGreaterThan(0);
    expect([...DECISION_SOURCES].sort()).toEqual([...words].sort());
  });
});
