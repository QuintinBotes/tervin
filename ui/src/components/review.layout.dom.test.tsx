/**
 * @vitest-environment jsdom
 *
 * Where Review puts its changed-file list, and what a row of it draws.
 *
 * Spec 20.10.4 moved that list from a 180px band above the diff into a
 * `--review-tree-w` column beside it, with a `--review-dock-h` placement for the case
 * where the surface has one column for everything. Both numbers are Paper Chrome's
 * fixed dimensions and both are argued at the tokens; what is asserted here is that a
 * placement is a class rather than a set of inline declarations, so the two numbers
 * cannot drift apart from the argument for them.
 *
 * The shipped `base.css` is in the document and the styles are read back through the
 * cascade, for the reason `overlays.dom.test.tsx` gives at the same setup: a component
 * that wears the class and then beats it inline passes a class-attribute check and
 * fails this one.
 *
 * **What this cannot say.** jsdom performs no layout and resolves no `var()`, so
 * "the tree is 236 device-independent pixels wide" is a screenshot's claim and spec 22
 * owns it. `getComputedStyle` here reports the declaration a rule won with, which is
 * what makes "the width comes from the token" checkable and "the width is 236" not.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, waitFor, type RenderResult } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { GitPanel } from "./GitPanel";
import { ReviewPanel } from "./ReviewPanel";

/** The shipped stylesheet, found from either working directory vitest may be run in. */
function baseCss(): string {
  for (const candidate of ["ui/src/design/base.css", "src/design/base.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`base.css was not found from ${process.cwd()}`);
}

/**
 * Two changed files in one directory, which is the case the tree exists to tell apart.
 *
 * Long enough that a 236px column cannot hold either path whole — that is the point of
 * the pair, and it is why the assertions below are about which half survives rather
 * than about whether anything is clipped.
 */
function fileDiff(path: string): api.FileDiff {
  return {
    path,
    old_path: null,
    kind: "modified",
    binary: false,
    hunks: [
      {
        old_start: 1,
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
  "ui/src/components/ReviewPanel.tsx",
  "ui/src/components/ReviewSurface.tsx",
];

beforeAll(() => {
  const sheet = document.createElement("style");
  sheet.textContent = baseCss();
  document.head.append(sheet);
});

beforeEach(() => {
  useWorkspace.setState({ diffSideBySide: false, notices: [], dismissedNotices: [], reviewFile: null });
  vi.spyOn(api, "gitDiff").mockResolvedValue(PATHS.map(fileDiff));
  vi.spyOn(api, "reviewAttribution").mockResolvedValue([]);
  vi.spyOn(api, "threadWorktrees").mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Review, mounted in one of its two placements, with the diff loaded. */
async function review(narrow: boolean): Promise<RenderResult> {
  const view = render(<ReviewPanel narrow={narrow} />);
  await waitFor(() => expect(view.queryByTestId("review-files")).toBeTruthy());
  return view;
}

describe("the changed-file tree's two placements", () => {
  it("stands_beside_the_diff_as_a_column_and_takes_its_width_from_the_token", async () => {
    const view = await review(false);
    const tree = view.getByTestId("review-files");

    expect(tree.className).toContain("review-tree");
    const style = getComputedStyle(tree);
    expect(style.width).toBe("var(--review-tree-w)");
    // And the diff is what the rest of the row is: a tree that grew would take the
    // column the diff is read down with it.
    //
    // The edge each placement draws is deliberately not asserted here. `border-right:
    // 1px solid var(--tervin-line)` is a shorthand jsdom tries to expand, the `var()`
    // in the colour position invalidates the whole expansion, and the longhand reads
    // `16px` whether the rule reached the element or not — the same trap
    // `overlays.dom.test.tsx` records at its own border. `design/review.test.ts`
    // asserts the two edges against the stylesheet instead.
    expect(style.height).toBe("auto");
  });

  it("docks_above_the_diff_and_spends_height_when_the_surface_has_one_column", async () => {
    const view = await review(true);
    const tree = view.getByTestId("review-files");

    expect(tree.className).toContain("review-dock");
    const style = getComputedStyle(tree);
    expect(style.height).toBe("var(--review-dock-h)");
    // Not both at once: a docked band that also reserved 236px of width would be a
    // column lying on its side.
    expect(style.width).toBe("auto");
  });

  it("is_the_same_list_in_both_placements_rather_than_two_renderings_of_it", async () => {
    const wide = await review(false);
    const wideRows = [...wide.getByTestId("review-files").querySelectorAll(".list-row")].map(
      (row) => row.textContent,
    );
    cleanup();

    const docked = await review(true);
    const dockedRows = [...docked.getByTestId("review-files").querySelectorAll(".list-row")].map(
      (row) => row.textContent,
    );

    expect(wideRows).toHaveLength(PATHS.length);
    expect(dockedRows).toEqual(wideRows);
  });
});

describe("a changed-file row", () => {
  it("marks_the_selected_file_the_way_every_other_list_in_the_product_marks_one", async () => {
    const view = await review(false);
    const rows = [...view.getByTestId("review-files").querySelectorAll(".list-row")];

    // The first file is selected on load, and selection is `aria-selected` on a
    // `.list-row` — which is what puts the 2px accent border on it. It used to be an
    // inline `--tervin-raised` fill, a token that is *darker* than the panel under
    // Paper, so the selected row sank while every other list in the product lifted.
    expect(rows[0]!.getAttribute("aria-selected")).toBe("true");
    expect(rows[1]!.getAttribute("aria-selected")).toBe("false");
    expect(getComputedStyle(rows[0]!).borderLeftColor).toBe("var(--tervin-accent)");
    expect(getComputedStyle(rows[0]!).background).toBe("var(--tervin-panel)");
    // Won by the shared rule and not written here, which is the half a class-attribute
    // check cannot see: an inline fill would beat the rule and still wear the class.
    expect(rows[0]!.getAttribute("style") ?? "").not.toContain("background");
  });

  it("keeps_the_file_name_whole_and_lets_the_directory_before_it_give_way", async () => {
    const view = await review(false);
    const row = view.getByTestId("review-files").querySelector(".list-row")!;
    const label = row.querySelector(".path-label")!;
    const dir = label.querySelector(".path-dir")!;
    const name = label.querySelector(".path-name")!;

    expect(dir.textContent).toBe("ui/src/components/");
    expect(name.textContent).toBe("ReviewPanel.tsx");
    // Both can shrink, so a name longer than the column ellipsizes rather than
    // overflowing it; the directory's factor is what makes it the half that goes first.
    expect(getComputedStyle(dir).flexShrink).toBe("999");
    expect(getComputedStyle(name).flexShrink).toBe("1");
    expect(getComputedStyle(dir).textOverflow).toBe("ellipsis");
    expect(getComputedStyle(name).textOverflow).toBe("ellipsis");
    // The whole path is still one string to a reader who wants it, on the row rather
    // than on the label — two tooltips over one row is two answers to one question.
    expect(row.getAttribute("title")).toBe(PATHS[0]);
    expect(label.getAttribute("title")).toBeNull();
  });

  it("draws_a_file_at_the_project_root_as_all_name_and_no_directory", async () => {
    vi.spyOn(api, "gitDiff").mockResolvedValue([fileDiff("Cargo.toml")]);
    const view = await review(false);
    const label = view.getByTestId("review-files").querySelector(".path-label")!;

    expect(label.querySelector(".path-dir")).toBeNull();
    expect(label.querySelector(".path-name")!.textContent).toBe("Cargo.toml");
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
  const settings = readFileSync(
    resolve(process.cwd(), existsSync(resolve(process.cwd(), "ui/src")) ? "ui/src" : "src",
      "components/SettingsPanel.tsx"),
    "utf8",
  );
  const list = /data-testid="terminal-font-input"[\s\S]*?\{\[([\s\S]*?)\]\.map\(\(font\)/.exec(
    settings,
  );
  if (!list) throw new Error("the terminal-font picker's face list was not readable");
  const faces = [...list[1]!.matchAll(/"([^"]+)"/g)].map(
    ([, face]) => `"${face!}", ui-monospace, monospace`,
  );
  expect(faces.length, "the terminal-font picker offers no faces").toBeGreaterThan(5);
  return faces;
}

describe("the unified diff under every mono face the picker offers", () => {
  it("draws_the_same_columns_whichever_face_the_terminal_is_set_to", async () => {
    // The diff's two fixed columns are the product's one stated exception to "no fixed
    // column is drawn in the terminal's face" — a line number and a sign are furniture
    // around code and belong in the code's face. What makes that safe is that neither
    // column is *derived* from the face: they are pixel constants, measured against
    // Plex Mono standing in for the class in `design/columns.test.ts`, with the ceiling
    // any monospaced face has to be under stated there in em.
    //
    // What this file can add is the other half: nothing in this surface branches on the
    // face, so the eight faces that cannot be measured here render the markup that was
    // measured. Layout is spec 22's, not jsdom's.
    const renderings: Array<{ face: string; html: string }> = [];
    for (const face of offeredMonoFaces()) {
      document.documentElement.style.setProperty("--font-mono", face);
      const view = await review(false);
      renderings.push({ face, html: view.getByTestId("diff-unified").innerHTML });
      cleanup();
    }
    document.documentElement.removeAttribute("style");

    const first = renderings[0]!;
    for (const other of renderings.slice(1)) {
      expect(
        other.html,
        `The unified diff renders differently under ${other.face} than under ` +
          `${first.face}. Nothing here may branch on the terminal's face: the columns ` +
          `are constants and the measurement behind them assumes exactly that.`,
      ).toBe(first.html);
    }

    // And the columns are still there to be measured — a diff that had stopped drawing
    // its gutters would make the comparison above pass by rendering nothing.
    const row = first.html.match(/<span[^>]*class="meta tabular"/g) ?? [];
    expect(row.length, "the diff drew no line-number gutters").toBeGreaterThan(0);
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
