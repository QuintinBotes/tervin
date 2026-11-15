/**
 * @vitest-environment jsdom
 *
 * The branch, the dirty glyph, and the pane that walked out of the repository.
 *
 * Three claims. The chip says which branch is checked out; it says `[!?]` and not a count
 * when the working tree is dirty, because the count of changed files is already the rail's
 * badge and the status bar's; and it draws nothing at all while the focused pane is
 * somewhere `gitStatus` does not describe, which is the guard the bar lacked when it went
 * on naming a branch over a shell in a directory git has never heard of.
 *
 * Mounted on its own with a real store: the chip is a function of `gitStatus`, the panes
 * and the project root, and mounting `App` to reach it would put an xterm instance behind
 * assertions about a line of text.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import type * as api from "../../lib/api";
import { leaf } from "../../lib/panes";
import { useWorkspace, type Pane, type Tab } from "../../lib/store";
import { GitChip } from "./GitChip";

const ROOT = "/Users/dev/proj";

/** A repository status with only the fields the chip reads set. */
function repo(over: Partial<api.RepoStatus> = {}): api.RepoStatus {
  return {
    root: ROOT,
    branch: "main",
    head_sha: "3f2ad19",
    detached: false,
    upstream: "origin/main",
    ahead: 0,
    behind: 0,
    files: [],
    dirty: false,
    operation_in_progress: null,
    ...over,
  };
}

function pane(cwd: string): Pane {
  return {
    id: "pane_1",
    title: "Shell",
    cwd,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
}

function tab(): Tab {
  return {
    id: "tab_1",
    title: "Tab",
    titlePinned: false,
    root: leaf("pane_1"),
    activePaneId: "pane_1",
    zoomedPaneId: null,
  };
}

/** The store with a pane pointed somewhere and a status on hand. */
function open(cwd: string, status: api.RepoStatus | null): void {
  useWorkspace.setState({
    environment: { project_root: ROOT } as api.ShellEnvironment,
    gitStatus: status,
    panes: { pane_1: pane(cwd) },
    tabs: [tab()],
    activeTabId: "tab_1",
  });
}

function chip(): HTMLElement | null {
  const { container } = render(<GitChip />);
  return container.querySelector<HTMLElement>('[data-testid="git-chip"]');
}

beforeEach(() => {
  useWorkspace.setState({ gitStatus: null, environment: undefined, panes: {}, tabs: [] });
});

afterEach(() => cleanup());

describe("what the git chip says", () => {
  it("names_the_branch_and_says_nothing_about_the_tree_when_it_is_clean", () => {
    open(ROOT, repo());

    const el = chip()!;
    expect(el.textContent).toContain("main");
    // No glyph, rather than a clean one. A mark that is always there is a mark nobody
    // reads, and `[!?]` means "there is work here" by being absent the rest of the time.
    expect(el.textContent).not.toContain("[!?]");
    expect(el.title).toContain("Working tree clean");
  });

  it("draws_the_porcelains_own_glyph_when_the_tree_is_dirty_rather_than_a_count", () => {
    open(ROOT, repo({ dirty: true }));

    const el = chip()!;
    expect(el.textContent).toContain("[!?]");
    // `!` and `?` are what `git status --short` prints for a modified and an untracked
    // file, so the mark reads as git's own to somebody who reads git's output. And it is
    // text: colour is never the only statement of a state.
    expect(el.querySelector('[data-testid="git-chip-dirty"]')?.textContent).toBe("[!?]");
    // The number of changed files is deliberately not here. It is Review's rail badge and
    // the status bar's, and three renderings of one number in one window is two too many.
    expect(el.textContent).not.toMatch(/\d/);
  });

  it("says_detached_rather_than_inventing_a_branch_name_for_a_detached_head", () => {
    open(ROOT, repo({ detached: true, branch: null }));

    expect(chip()!.textContent).toContain("detached");
  });

  it("draws_nothing_while_the_focused_pane_is_outside_the_repository_it_describes", () => {
    // `git_status` is confined to the project, so the status on hand is about a repository
    // the pane may have walked out of. Saying nothing is the answer rather than reaching
    // outside the project to find out what is true where the pane actually is.
    open("/Users/dev", repo());

    expect(chip()).toBeNull();
  });

  it("draws_nothing_when_there_is_no_status_at_all", () => {
    // Null covers a directory that is not a repository *and* a call that failed, and the
    // two are not distinguishable from here, so neither is claimed.
    open(ROOT, null);

    expect(chip()).toBeNull();
  });
});
