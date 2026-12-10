/**
 * The boundary between "Tervin cut a worktree" and "this Thread's edits are isolated".
 *
 * `surfaces.dom.test.tsx` asserts what each surface says. This asserts the three cases
 * underneath it that a rendering test cannot reach cleanly: a runtime that reports
 * nothing, a directory inside the checkout, and a directory whose *name* starts the
 * same way as the checkout's. The last one is the reason the comparison is a path
 * prefix on a separator boundary rather than `startsWith` — Thread ids are hex and the
 * worktrees sit side by side under one directory, so `thr_abc` is a prefix of
 * `thr_abcdef` the day both exist.
 */

import { describe, expect, it } from "vitest";
import { placementNote } from "./placement";
import type { ThreadPlacement, ThreadWorktree } from "./api";

const WORKTREE: ThreadWorktree = {
  path: "/data/tervin/worktrees/thr_abc",
  cwd: "/data/tervin/worktrees/thr_abc",
  repo: "/Users/dev/Projects/tervin",
  branch: "tervin/abc12345",
};

const ISOLATED: ThreadPlacement = { kind: "isolated", worktree: WORKTREE, tier: "worktree" };

describe("what Tervin will say about a Thread's checkout", () => {
  it("claims the worktree when the runtime has not said where it is", () => {
    // Silence is not a contradiction. Tervin launched the agent in the worktree and
    // nothing has said otherwise, which is the state every Thread is in for the first
    // few seconds and the whole life of a runtime that reports no directory.
    expect(placementNote(ISOLATED, null)?.claim).toContain("Working in its own worktree");
  });

  it("claims the worktree for a directory inside it", () => {
    // A project opened at `repo/crates` puts the agent at `<worktree>/crates`, so the
    // reported directory is normally below the checkout rather than equal to it.
    const note = placementNote(ISOLATED, "/data/tervin/worktrees/thr_abc/crates");
    expect(note?.claim).toContain("Working in its own worktree on tervin/abc12345");
    expect(note?.marker).toBe("tervin/abc12345");
  });

  it("does not claim the worktree for a sibling whose name merely starts the same", () => {
    // `/…/thr_abcdef` is a different Thread's checkout. A prefix test that ignored the
    // separator would report this Thread as isolated while its edits landed in another
    // agent's tree, which is the one wrong answer this whole line exists to prevent.
    const note = placementNote(ISOLATED, "/data/tervin/worktrees/thr_abcdef");
    expect(note?.claim).not.toContain("Working in its own worktree");
    expect(note?.marker).toBe("not in its worktree");
  });

  it("the_tier_word_comes_from_the_placements_own_field", () => {
    // The same checkout path under every tier: the word is never read off the directory.
    for (const tier of ["worktree", "container", "gvisor"] as const) {
      expect(placementNote({ ...ISOLATED, tier }, null)?.tier).toBe(tier);
    }
    expect(
      placementNote({ kind: "shared", path: "/Users/dev/Projects/tervin", reason: "asked" }, null)
        ?.tier,
    ).toBeNull();
  });

  it("does not claim the project directory for a runtime that reports another", () => {
    const shared: ThreadPlacement = { kind: "shared", path: "/repo/a", reason: "You asked for it." };
    const note = placementNote(shared, "/repo/b");
    expect(note?.claim).toBe(
      "Tervin started this Thread in /repo/a, and the runtime reports working in /repo/b instead.",
    );
    expect(note?.disagrees).toBe(true);
    expect(note?.detail).not.toContain("You asked for it");
    expect(placementNote(shared, "/repo/a/crates")?.disagrees).toBe(false);
    expect(placementNote(shared, "/repo/a/../b")?.disagrees).toBe(true);
  });

  it("says nothing at all for a Thread with no placement", () => {
    expect(placementNote(null, "/Users/dev/Projects/tervin")).toBeNull();
  });
});
