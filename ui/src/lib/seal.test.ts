import { describe, expect, it } from "vitest";
import { sealState } from "./seal";

describe("the seal reading shared by Ledger and Settings", () => {
  it("an_unchecked_file_is_never_reported_as_intact", () => {
    expect(sealState(null, false)).toMatchObject({ state: "seal not checked", detail: "nothing has walked it", tone: "tone-muted" });
  });
  it("a_walk_in_progress_does_not_reuse_an_earlier_intact_result", () => {
    expect(sealState({ result: "intact", checked: 3 }, true)).toMatchObject({ state: "seal checking", detail: "walking every row", tone: "tone-muted" });
  });
  it("an_empty_file_and_a_walked_file_name_what_was_counted", () => {
    expect(sealState({ result: "intact", checked: 0 }, false)).toMatchObject({ state: "seal checked", detail: "the ledger is empty", tone: "tone-green" });
    expect(sealState({ result: "intact", checked: 3 }, false).detail).toBe("3 rows walked");
  });
  it("a_break_names_only_the_first_row_that_does_not_agree", () => {
    expect(sealState({ result: "broken", checked: 1, at_seq: 2, run_id: "run_2", detail: "mismatch" }, false)).toMatchObject({ state: "seal broken", detail: "row 2 does not agree", tone: "tone-amber" });
  });
  it("a_row_whose_seal_cannot_decide_is_never_reported_as_a_broken_one", () => {
    // The row holds the byte the seal separates fields with, so its hash agrees and
    // decides nothing. "One row does not match its own seal" would be a false sentence
    // about it, and "intact" would be the forgery the answer exists to name.
    const read = sealState(
      { result: "unsealable", checked: 1, at_seq: 2, run_id: "run_2", field: "cost_json", detail: "a NUL" },
      false,
    );
    expect(read).toMatchObject({ state: "seal undecidable", detail: "row 2 cannot be sealed", tone: "tone-amber" });
    expect(read.why).not.toContain("does not match");
  });
  it("a_row_this_build_cannot_read_is_named_and_never_called_broken_or_intact", () => {
    const read = sealState(
      { result: "unreadable", checked: 1, at_seq: 2, run_id: "run_2", field: "gate", detail: "a word this build cannot read" },
      false,
    );
    expect(read).toMatchObject({ state: "seal unreadable", detail: "row 2 cannot be read", tone: "tone-amber" });
    expect(read.why).not.toMatch(/does not match|intact/);
  });
  it("a_ledger_that_ends_short_of_its_record_is_never_reported_as_intact_or_as_an_edited_row", () => {
    const read = sealState(
      { result: "end_mismatch", checked: 40, recorded_seq: 50, last_seq: 40, detail: "the ledger recorded row 50 as its last, and row 40 is last now" },
      false,
    );
    expect(read).toMatchObject({ state: "end does not match", tone: "tone-amber" });
    expect(read.why).not.toMatch(/its own seal|intact/);
  });
});
