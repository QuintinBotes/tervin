import { describe, expect, it } from "vitest";
import type { ChangeKind } from "./api";
import { markerFor } from "./changekind";

describe("the shared change marker", () => {
  it.each([
    ["added", "A"],
    ["modified", "M"],
    ["deleted", "D"],
    ["renamed", "R"],
    ["copied", "C"],
    ["type_changed", "T"],
    ["untracked", "?"],
    ["unmerged", "!"],
  ] satisfies [ChangeKind, string][])("marks %s as %s", (kind, marker) => {
    expect(markerFor(kind)).toBe(marker);
  });

  it("never gives an untracked file the same marker as an unresolved conflict", () => {
    expect(markerFor("untracked")).not.toBe(markerFor("unmerged"));
  });

  it("keeps the modified fallback for a kind this build does not know", () => {
    expect(markerFor("future_kind" as ChangeKind)).toBe("M");
  });
});
