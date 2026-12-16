/**
 * @vitest-environment jsdom
 *
 * What a deletion leaves calling it, on the hunk that takes it out (#344). The host's half, and
 * its check that Proofmesh read what was taken out, is in `crates/tervin-app/src/deletions.rs`.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { ReviewSurface } from "./ReviewSurface";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";

function fileDiff(): api.FileDiff {
  const removed = (n: number, content: string) =>
    ({ kind: "removed", content, old_lineno: n, new_lineno: null }) as const;
  return {
    path: "src/v.ts",
    old_path: null,
    kind: "modified",
    binary: false,
    added_lines: 0,
    removed_lines: 3,
    raw_header: ["diff --git a/src/v.ts b/src/v.ts"],
    hunks: [
      {
        old_start: 1,
        old_lines: 1,
        new_start: 1,
        new_lines: 1,
        section: null,
        digest: "d1",
        lines: [{ kind: "context", content: "import x", old_lineno: 1, new_lineno: 1 }],
      },
      {
        old_start: 3,
        old_lines: 3,
        new_start: 2,
        new_lines: 0,
        section: null,
        digest: "d2",
        lines: [removed(3, "export function parse_v1(s) {"), removed(4, "  return s"), removed(5, "}")],
      },
    ],
  };
}

const PARSE: api.Deletion = {
  name: "parse_v1",
  line: 3,
  verdict: "refuted",
  used: 3,
  users: [
    { path: "api/routes.ts", line: 41 },
    { path: "cli.ts", line: null },
  ],
  why: null,
  limitations: ["Not a safety proof."],
};

beforeEach(() => {
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
  vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
  vi.spyOn(api, "gitDiff").mockResolvedValue([fileDiff()]);
  useWorkspace.setState({ reviewFile: null, notices: [], dismissedNotices: [] });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("a_deleted_function_still_used_names_what_uses_it_on_its_own_hunk_with_the_commit", async () => {
  const asked = vi
    .spyOn(api, "reviewDeletions")
    .mockResolvedValue({ state: "deleted", commit: COMMIT, deleted: [PARSE] });
  const view = render(<ReviewSurface />);
  const note = await waitFor(() => view.getByTestId("review-deletions"));
  // In the mode of the diff drawn: the file has unstaged hunks to accept, so that one.
  expect(asked).toHaveBeenCalledWith("src/v.ts", "unstaged", undefined);
  expect(note.textContent).toBe(
    "Proofmesh, reading commit 01234567: 3 places use parse_v1, which this deletes: api/routes.ts:41, cli.ts and 1 more",
  );
  expect(note.querySelector("span")?.getAttribute("title")).toBe("Not a safety proof.");
  // Under the second hunk's `@@` line, which takes it out, and not the first.
  const rows = [...view.getByTestId("diff").children[0]!.children];
  const at = rows.indexOf(note);
  expect(rows[at - 1]?.textContent).toContain("@@ -3,3 +2,0 @@");
});

it("says_when_nothing_it_can_see_uses_it_and_says_nothing_without_proofmesh", async () => {
  vi.spyOn(api, "reviewDeletions").mockResolvedValue({
    state: "deleted",
    commit: COMMIT,
    deleted: [{ ...PARSE, verdict: "supported", used: 0, users: [] }],
  });
  const view = render(<ReviewSurface />);
  const note = await waitFor(() => view.getByTestId("review-deletions"));
  expect(note.textContent).toBe(
    "Proofmesh, reading commit 01234567: nothing it can see uses parse_v1, which this deletes.",
  );
  cleanup();

  vi.spyOn(api, "reviewDeletions").mockResolvedValue({ state: "nothing" });
  const again = render(<ReviewSurface />);
  await waitFor(() => expect(again.queryByText(/@@ -3,3/)).toBeTruthy());
  expect(again.queryByTestId("review-deletions")).toBeNull();
});

// Round 1: a deletion on no drawn hunk was put under the first hunk, which does not take it out.
it("a_deletion_no_drawn_hunk_takes_out_is_said_above_the_diff_and_under_no_hunk", async () => {
  vi.spyOn(api, "reviewDeletions").mockResolvedValue({
    state: "deleted",
    commit: COMMIT,
    deleted: [{ ...PARSE, line: 40 }],
  });
  const view = render(<ReviewSurface />);
  const note = await waitFor(() => view.getByTestId("review-deletions"));
  const rows = [...view.getByTestId("diff").children[0]!.children];
  expect(rows).not.toContain(note);
  expect(note.compareDocumentPosition(view.getByTestId("diff")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

// Round 1: a use Proofmesh found but named no place for read as "0 places use it".
it("a_use_proofmesh_names_no_place_for_says_its_reason_and_never_zero", async () => {
  vi.spyOn(api, "reviewDeletions").mockResolvedValue({
    state: "deleted",
    commit: COMMIT,
    deleted: [{ ...PARSE, used: 0, users: [], why: "Only test code uses it." }],
  });
  const view = render(<ReviewSurface />);
  const note = await waitFor(() => view.getByTestId("review-deletions"));
  expect(note.textContent).toBe(
    "Proofmesh, reading commit 01234567: something uses parse_v1, which this deletes, though it names no place: Only test code uses it.",
  );
});

it("a_check_is_drawn_with_how_stale_proofmeshs_snapshot_is_and_none_is_asked_without_one", async () => {
  const fresh = vi.spyOn(api, "proofmeshFreshness").mockResolvedValue({
    project: "/code/app",
    state: "behind", line: "Proofmesh: 2 commits behind (snapshot at 1794201).",
    watch: { command: null, running: false, note: "Off.", last: null, budget: "" },
  });
  vi.spyOn(api, "reviewDeletions").mockResolvedValue({ state: "nothing" });
  const none = render(<ReviewSurface />);
  await waitFor(() => expect(none.queryByText(/@@ -3,3/)).toBeTruthy());
  expect(fresh).not.toHaveBeenCalled();
  cleanup();

  vi.spyOn(api, "reviewDeletions").mockResolvedValue({ state: "deleted", commit: COMMIT, deleted: [PARSE] });
  const view = render(<ReviewSurface />);
  await waitFor(() => view.getByTestId("review-deletions"));
  expect(await view.findByText("Proofmesh: 2 commits behind (snapshot at 1794201).")).toBeTruthy();
});
