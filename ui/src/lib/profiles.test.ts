/**
 * A profile list that keeps a row `agents.toml` holds twice, and says which one is dead.
 *
 * The bug this exists for is a file the product cannot express: two `[[profile]]` blocks
 * under one id. Dropping the second would leave the reader with a list that silently
 * disagrees with what they wrote; keying the list by id would leave React drawing one of
 * the two and the other nowhere. Both rows are kept, and the second is named unavailable.
 */

import { describe, expect, it } from "vitest";
import type * as api from "./api";
import { profileRows, shadowedProfileNote } from "./profiles";

function profile(id: string, name: string): api.AgentProfile {
  return { id, name, runtime_id: "claude-code" } as unknown as api.AgentProfile;
}

describe("a profile list drawn from a file that may repeat an id", () => {
  it("keeps_both_rows_and_marks_the_second_as_the_one_no_lookup_reaches", () => {
    const rows = profileRows([
      profile("codex", "Codex"),
      profile("claude", "Claude Code"),
      profile("codex", "Codex, again"),
    ]);

    expect(rows.map((row) => row.profile.name)).toEqual(["Codex", "Claude Code", "Codex, again"]);
    // Every lookup that resolves a profile takes the first match, so the second is a row
    // naming something that cannot be selected, started, or told apart from the first.
    expect(rows.map((row) => row.shadowed)).toEqual([false, false, true]);
  });

  it("gives_every_row_a_key_no_other_row_can_have_whatever_the_file_holds", () => {
    const rows = profileRows([profile("codex", "one"), profile("codex", "two")]);
    expect(new Set(rows.map((row) => row.key)).size).toBe(2);
    // The position, because two rows at the same position is the one thing a list cannot
    // have, so it is unique without having to be right about anything else.
    expect(rows.map((row) => row.key)).toEqual(["codex#0", "codex#1"]);
  });

  it("answers_nothing_at_all_for_a_file_with_no_profiles_in_it", () => {
    expect(profileRows([])).toEqual([]);
  });
});

describe("the sentence a shadowed row carries", () => {
  it("names_the_file_where_the_caller_knows_which_file_it_is", () => {
    const said = shadowedProfileNote("codex", "/Users/dev/.tervin/agents.toml");
    expect(said).toContain("codex");
    expect(said).toContain("/Users/dev/.tervin/agents.toml");
  });

  it("still_says_what_is_wrong_where_the_path_has_not_been_read", () => {
    // A reading that has not come back is no reason to go quiet about the row that cannot
    // be chosen; what is lost is only where to go and fix it.
    const said = shadowedProfileNote("codex", undefined);
    expect(said).toContain("codex");
    expect(said).not.toContain("undefined");
  });
});
