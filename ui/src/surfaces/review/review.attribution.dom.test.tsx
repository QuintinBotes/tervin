/**
 * @vitest-environment jsdom
 *
 * Cross-Thread diff attribution, as Review reads it out.
 *
 * Three claims, and two of them are about what is *not* said.
 *
 * A file one Thread changed names that Thread. A file two Threads changed names both
 * and says Tervin does not merge them : and nowhere in the surface is there a control
 * that would, because §4.1 asks for the overlap to be surfaced and explicitly not
 * resolved. A file no Thread claimed gets neither sentence: an agent that edited
 * through a shell command leaves no attribution event, and the Thread that happened to
 * be running is not the answer to who changed it.
 *
 * The backend those rows come from is tested against a real SQLite store and real git
 * repositories in `crates/tervin-app/tests/review_attribution.rs`; what is stubbed here
 * is the IPC boundary, which has no host in this lane.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, type RenderResult } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { ReviewSurface } from "./ReviewSurface";

/** A file diff with one trivial hunk: this file is about the sentence above the diff. */
function fileDiff(path: string): api.FileDiff {
  return {
    path,
    old_path: null,
    kind: "modified",
    binary: false,
    added_lines: 1,
    removed_lines: 1,
    raw_header: [`diff --git a/${path} b/${path}`],
    hunks: [
      {
        old_start: 1,
        old_lines: 1,
        new_start: 1,
        new_lines: 1,
        section: null,
        lines: [
          { kind: "removed", content: "let a = 1;", old_lineno: 1, new_lineno: null },
          { kind: "added", content: "let a = 2;", old_lineno: null, new_lineno: 1 },
        ],
      },
    ],
  };
}

function claim(runtime_name: string, thread_id: string): api.ThreadClaim {
  return {
    thread_id,
    runtime_id: runtime_name.toLowerCase().replace(/\s+/g, "-"),
    runtime_name,
    ts: "2026-08-14T10:00:00+00:00",
  };
}

beforeEach(() => {
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  // Which trees Review can be pointed at. Empty is the project tree alone, which is the
  // frame every claim in this file is made in; the worktree case is its own file.
  vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
  useWorkspace.setState({ diffSideBySide: false, reviewFile: null, notices: [], dismissedNotices: [] });
});

afterEach(cleanup);

/** Mount Review and wait for the diff to arrive. */
async function reviewPanel(): Promise<RenderResult> {
  const view = render(<ReviewSurface />);
  await waitFor(() => expect(view.queryByText(/@@/)).toBeTruthy());
  // The attribution call settles after the diff does, and it is what this file reads.
  await waitFor(() => expect(view.queryByTestId("review-attribution")).toBeTruthy());
  return view;
}

/** Everything the attribution strip says, as one string. */
function attributionText(view: RenderResult): string {
  return view.getByTestId("review-attribution").textContent?.replace(/\s+/g, " ").trim() ?? "";
}

describe("who changed the file on screen", () => {
  it("an_attributed_file_names_the_thread_that_changed_it", async () => {
    vi.spyOn(api, "gitDiff").mockResolvedValue([fileDiff("src/lib.rs")]);
    vi.spyOn(api, "reviewAttribution").mockResolvedValue([
      {
        path: "src/lib.rs",
        author: claim("Claude Code", "thr_c0ffee3f2a"),
        also: [],
      },
    ]);

    const view = await reviewPanel();
    // The mockup's sentence, with the scope the reader chose rather than a fixed word.
    expect(attributionText(view)).toContain(
      "Uncommitted. Authored by Claude Code in thread 3f2a.",
    );
    // The limit that is real, stated where the claim is made rather than in a comment:
    // `patch.applied` carries a path and no line ranges. Asserted as the whole sentence,
    // because a stray space before the full stop is what a JSX expression on its own
    // line produces and nobody notices in a screenshot.
    expect(attributionText(view)).toContain(
      "Attribution is file-level: the events name the file that changed, not the lines.",
    );
    // The same claim in the four words the diff header can hold. Two renderings of one
    // fact rather than two facts: the header is the glance, and the sentence above is
    // what that glance does and does not cover.
    expect(view.queryByText("changed by Claude Code")).toBeTruthy();
    expect(view.container.querySelectorAll(".glow-diff-agent")).toHaveLength(0);
  });

  it("the_scope_the_reader_chose_is_what_the_sentence_says", async () => {
    // "Uncommitted" is true of the working tree and loses the distinction in the staged
    // scope, where the change is uncommitted *and* staged.
    //
    // The scope is chosen with a chip now rather than a `<select>`, and the chip's label
    // is one word : "Staged" : because three of them have to sit across a 236px column.
    // That is why this claim matters more than it did: the chip is the short form and
    // this sentence is the only place the scope is written out in full.
    vi.spyOn(api, "gitDiff").mockResolvedValue([fileDiff("src/lib.rs")]);
    vi.spyOn(api, "reviewAttribution").mockResolvedValue([
      { path: "src/lib.rs", author: claim("Claude Code", "thr_c0ffee3f2a"), also: [] },
    ]);

    const view = await reviewPanel();
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Staged" }));
    });

    await waitFor(() =>
      expect(attributionText(view)).toContain("Staged. Authored by Claude Code in thread 3f2a."),
    );
  });

  it("two_threads_on_one_file_are_both_named_and_neither_is_merged", async () => {
    vi.spyOn(api, "gitDiff").mockResolvedValue([fileDiff("src/lib.rs")]);
    vi.spyOn(api, "reviewAttribution").mockResolvedValue([
      {
        path: "src/lib.rs",
        author: claim("Claude Code", "thr_c0ffee3f2a"),
        also: [claim("Codex", "thr_deadbe91b7")],
      },
    ]);

    const view = await reviewPanel();
    const text = attributionText(view);
    expect(text).toContain("Authored by Claude Code in thread 3f2a.");
    expect(text).toContain("Also changed by Codex in thread 91b7.");
    // Surfaced and stopped there. This is the sentence that says Tervin will not take
    // the decision about whose work survives.
    expect(text).toContain("Tervin does not merge these.");
    // And the overlap is a claim about the file, not about the lines: nothing here has
    // line ranges to compare, so "the same region" is not Tervin's to say.
    expect(text).toContain(
      "not the lines, so this is the same file and not necessarily the same region.",
    );

    // No control anywhere on the surface would resolve it. A "merge" or "take theirs"
    // button is the thing §4.1 rules out, and the absence is the feature.
    for (const control of view.container.querySelectorAll("button, select, input")) {
      expect(control.textContent ?? "").not.toMatch(/merge|resolve|take (theirs|mine)|accept all/i);
    }
  });

  it("a_file_no_thread_claimed_is_not_attributed_to_the_thread_that_was_running", async () => {
    // An agent editing through a shell command emits a command, not a `file.changed`.
    // The honest answer is that nothing said who changed this.
    vi.spyOn(api, "gitDiff").mockResolvedValue([fileDiff("scripts/build.sh")]);
    vi.spyOn(api, "reviewAttribution").mockResolvedValue([
      { path: "src/lib.rs", author: claim("Claude Code", "thr_c0ffee3f2a"), also: [] },
    ]);

    const view = await reviewPanel();
    const text = attributionText(view);
    expect(text).not.toContain("Authored by");
    expect(text).not.toContain("Also changed by");
    // "agent" rather than "Thread": the redesign's copy rules put plain nouns in front of
    // the reader and keep Tervin's own vocabulary in the code. The claim is unchanged :
    // nothing reported changing it, and Tervin does not fill that in from what was
    // running.
    expect(text).toContain("No agent reported changing this file.");
  });

  it("attribution_that_could_not_be_read_claims_nothing_at_all", async () => {
    // A failed call must not read as "no Thread changed this": that sentence is a
    // finding, and there was no finding. The diff still renders, and the failure is
    // said once as a notice.
    vi.spyOn(api, "gitDiff").mockResolvedValue([fileDiff("src/lib.rs")]);
    vi.spyOn(api, "reviewAttribution").mockRejectedValue(new Error("no such command"));

    const view = render(<ReviewSurface />);
    await waitFor(() => expect(view.queryByText(/@@/)).toBeTruthy());
    await waitFor(() => expect(useWorkspace.getState().notices.length).toBe(1));

    expect(view.queryByTestId("review-attribution")).toBeNull();
    expect(view.queryByText(/No agent reported changing this file/)).toBeNull();
    expect(view.queryByText(/Authored by/)).toBeNull();
    // And the header over the diff says nothing either. It carries a four-word version of
    // the same claim : "changed by Claude Code" : and the redesign gave it a third state
    // that is the one this test is about: absent, because a slot where a name goes reads
    // as "nobody" and nobody is a finding.
    expect(view.queryByText(/no agent reported changing it/)).toBeNull();
    expect(view.queryByText(/changed by/)).toBeNull();
  });
});
