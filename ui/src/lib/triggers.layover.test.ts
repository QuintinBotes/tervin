import { describe, expect, it } from "vitest";
import type * as api from "./api";
import { layOver } from "./triggers";

const row = (id: string, over: Partial<api.Trigger> = {}): api.Trigger => ({
  id,
  name: id,
  pattern: `^${id}`,
  enabled: true,
  actions: [],
  source: "global",
  ...over,
});

describe("laying this window's edits over another's save (#494)", () => {
  it("a_rename_here_does_not_switch_back_on_a_trigger_switched_off_there", () => {
    const before = [row("a")];
    const draft = [row("a", { name: "Compile" })];
    const theirs = [row("a", { enabled: false })];
    expect(layOver(before, draft, theirs)).toEqual([row("a", { name: "Compile", enabled: false })]);
  });

  it("removals_additions_and_their_own_rows_are_all_kept", () => {
    const before = [row("a"), row("b")];
    const draft = [row("b"), row("mine")];
    const theirs = [row("a"), row("b", { pattern: "x" }), row("theirs")];
    expect(layOver(before, draft, theirs)).toEqual([
      row("b", { pattern: "x" }),
      row("theirs"),
      row("mine"),
    ]);
  });
});
