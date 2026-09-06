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
});
