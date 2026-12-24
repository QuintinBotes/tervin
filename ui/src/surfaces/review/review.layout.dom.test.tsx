/**
 * @vitest-environment jsdom
 *
 * What Review's rows draw: the change-set list, a file's counts, the header's count, and
 * the diff's columns under every face the terminal can be set to.
 *
 * Spec 048 redrew this surface from `design/screens/Review.html`. The claims this file made
 * about the old layout (the 236px changed-file column and its token, the scope chips, the
 * "Mark reviewed" seam, the side-by-side toggle's region) lost their subject with it, and
 * `specs/048-redesign-shadcn/seen.md` says which test holds what survived. jsdom loads no
 * Tailwind and lays nothing out, so what is asserted here is which utilities a row
 * carries, not the pixels they draw.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor, within, type RenderResult } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { GitPanel } from "../../components/GitPanel";
import { ReviewSurface } from "./ReviewSurface";

function fileDiff(path: string): api.FileDiff {
  return {
    path,
    old_path: null,
    kind: "modified",
    binary: false,
    hunks: [
      {
        old_start: 1,
        digest: "d31",
        old_lines: 1,
        new_start: 1,
        new_lines: 1,
        section: null,
        lines: [{ kind: "context", content: "fn main() {}", old_lineno: 1, new_lineno: 1 }],
      },
    ],
    added_lines: 3,
    removed_lines: 1,
    raw_header: [],
  };
}

const PATHS = [
  "ui/src/surfaces/review/ReviewSurface.tsx",
  "ui/src/surfaces/review/useChanges.ts",
];

beforeEach(() => {
  useWorkspace.setState({ notices: [], dismissedNotices: [], reviewFile: null, threads: {} });
  vi.spyOn(api, "gitDiff").mockResolvedValue(PATHS.map(fileDiff));
  vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
  vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
  vi.spyOn(api, "gateList").mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Review with its diff loaded. */
async function review(): Promise<RenderResult> {
  const view = render(<ReviewSurface />);
  await waitFor(() => expect(view.queryByTestId("diff")).toBeTruthy());
  return view;
}

describe("the change-set list", () => {
  it("marks_the_open_change_set_exactly_once", async () => {
    vi.spyOn(api, "threadWorktrees").mockResolvedValue([
      { path: "/tmp/wt/thr_live", branch: "tervin/c0ffee11", in_use: true, uncommitted: 2 },
    ]);
    const view = await review();
    await waitFor(() => expect(within(view.getByTestId("review-sets")).getAllByRole("button")).toHaveLength(2));
    const rows = within(view.getByTestId("review-sets")).getAllByRole("button");

    // A word to assistive technology and a fill on screen, never the fill alone.
    expect(rows.map((row) => row.getAttribute("aria-current"))).toEqual(["true", null]);
    expect(rows[0]!.className).toContain("bg-accent");
    expect(rows[1]!.className).not.toContain("bg-accent");
  });

  it("counts_the_change_sets_in_the_header", async () => {
    const view = await review();

    expect(view.getByRole("heading", { level: 1 }).textContent).toBe("Review");
    expect(view.getByText("1 change set")).toBeTruthy();
  });
});

describe("a file row", () => {
  it("says_what_a_file_costs_without_spending_a_state_colour_on_it", async () => {
    // `+3 −1` is two numbers with their own signs, in the muted ink. Green and red on every
    // row would be a red that has stopped meaning "failed" by the time it turns up on a test
    // result.
    const view = await review();
    const row = within(view.getByTestId("review-others")).getByRole("button");
    const counts = [...row.querySelectorAll("span")].find((el) => /^\+\d+ −\d+$/.test(el.textContent ?? ""));

    expect(counts, "the row no longer says what the file costs").toBeTruthy();
    expect(counts!.className).toContain("text-muted-foreground");
    expect(counts!.className).not.toMatch(/text-(success|destructive)/);
  });

  it("keeps_refresh_reachable_on_a_surface_with_no_diff_to_draw", async () => {
    vi.spyOn(api, "gitDiff").mockResolvedValue([]);
    const view = render(<ReviewSurface />);

    await waitFor(() => expect(view.queryByTestId("review-empty")).toBeTruthy());
    expect(view.getByRole("button", { name: "Refresh" })).toBeTruthy();
    // And no answer is drawn over nothing: with no file there is nothing to accept.
    expect(view.queryByRole("button", { name: /Accept/ })).toBeNull();
  });
});

/**
 * Every mono face the product can end up drawing the diff in.
 *
 * Read out of the picker rather than copied, for the reason `agents.dom.test.tsx` gives
 * at its own copy of this: a list that agrees with Settings until somebody adds a face
 * is exactly the change these assertions exist to survive. A second reader rather than
 * an import, because that one is a test module and this file would be importing a test
 * to get at a regex over a component.
 */
function offeredMonoFaces(): string[] {
  // `surfaces/settings/appearance.tsx` since phase 2c, where it was
  // `components/SettingsPanel.tsx` until 2c's retirement task deleted that file; and the
  // picker's own input is a Glow `Field` now, so the id arrives as `testId` rather than as
  // a `data-testid` attribute the call site writes.
  const settings = readFileSync(
    resolve(process.cwd(), existsSync(resolve(process.cwd(), "ui/src")) ? "ui/src" : "src",
      "surfaces/settings/appearance.tsx"),
    "utf8",
  );
  const list = /testId="terminal-font-input"[\s\S]*?\{\[([\s\S]*?)\]\.map\(\(font\)/.exec(
    settings,
  );
  if (!list) throw new Error("the terminal-font picker's face list was not readable");
  const faces = [...list[1]!.matchAll(/"([^"]+)"/g)].map(
    ([, face]) => `"${face!}", ui-monospace, monospace`,
  );
  expect(faces.length, "the terminal-font picker offers no faces").toBeGreaterThan(5);
  return faces;
}

describe("the diff under every mono face the picker offers", () => {
  it("draws_the_same_columns_whichever_face_the_terminal_is_set_to", async () => {
    // The diff's number and sign columns are fixed widths, which is safe only because
    // nothing in this surface branches on the face: the faces that cannot be measured here
    // render the markup that was. Layout is the real window's, not jsdom's.
    const renderings: Array<{ face: string; html: string }> = [];
    try {
      for (const face of offeredMonoFaces()) {
        document.documentElement.style.setProperty("--font-mono", face);
        const view = await review();
        renderings.push({ face, html: view.getByTestId("diff").innerHTML });
        cleanup();
      }
    } finally {
      document.documentElement.style.removeProperty("--font-mono");
    }

    const first = renderings[0]!;
    for (const other of renderings.slice(1)) {
      expect(
        other.html,
        `The diff renders differently under ${other.face} than under ${first.face}.`,
      ).toBe(first.html);
    }
    // And the columns are still there: a diff that drew nothing would pass the comparison.
    expect(first.html).toContain("grid-cols-[44px_44px_22px_minmax(0,1fr)]");
  });
});

describe("the repository panel beside it", () => {
  it("reports_an_unmerged_file_and_an_untracked_one_with_different_marks", async () => {
    // Both were `U`: the letter came from uppercasing the first character of the kind,
    // so a file nobody has added and a file with conflict markers in it were reported
    // by the same mark on the same surface. They read the Review tree's table now.
    useWorkspace.setState({
      gitStatus: {
        root: "/proj",
        branch: "main",
        head_sha: null,
        detached: false,
        upstream: null,
        ahead: 0,
        behind: 0,
        dirty: true,
        operation_in_progress: null,
        files: [
          {
            path: "src/conflict.rs",
            original_path: null,
            stage: "conflicted",
            index_change: "unmerged",
            worktree_change: "unmerged",
          },
          {
            path: "src/new.rs",
            original_path: null,
            stage: "untracked",
            index_change: null,
            worktree_change: "untracked",
          },
        ],
      } as api.RepoStatus,
    });
    vi.spyOn(api, "gitStatus").mockResolvedValue(useWorkspace.getState().gitStatus!);

    const view = render(<GitPanel />);
    const marks = [...view.container.querySelectorAll("[title='unmerged'], [title='untracked']")].map(
      (el) => el.textContent,
    );
    expect(marks).toEqual(["!", "?"]);
  });
});
