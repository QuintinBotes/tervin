/**
 * @vitest-environment jsdom
 *
 * Side tabs that say where a tab is and what is going on in it, and can be searched (#974).
 *
 * Git and `gh` are the host's, so each is a spy that answers in the shape the host defines; what
 * the host may read and send is held in Rust, in `tab_pull_request.rs`.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import * as api from "./lib/api";
import { useWorkspace, type Pane, type ThreadView } from "./lib/store";
import { useSideTabFacts } from "./surfaces/terminal/sidetabs";
import { setTabPulls, useTabPulls } from "./surfaces/terminal/tabpulls";
import { actingOn, pickTabs } from "./surfaces/terminal/pickedtabs";
import { mergeLikeTheHost } from "./settingsrows.harness";

const repo = (root: string, branch: string, files = 1): api.RepoStatus => ({
  root,
  branch,
  head_sha: "a".repeat(40),
  detached: false,
  upstream: null,
  ahead: 0,
  behind: 0,
  files: Array.from({ length: files }, (_, i) => ({
    path: `f${i}`,
    original_path: null,
    stage: "unstaged" as const,
    index_change: null,
    worktree_change: "modified" as const,
  })),
  dirty: files > 0,
  operation_in_progress: null,
});
const diff = (added_lines: number, removed_lines: number) => ({ added_lines, removed_lines }) as api.FileDiff;

/** The host's stored settings, which every window shares. */
let rows: Record<string, string>;
/** What git answers for each folder; a folder absent from it is refused, as the host refuses one. */
let git: Record<string, api.RepoStatus | null>;

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1600);
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
  useSideTabFacts.setState({ folders: {}, pulls: {} });
  git = { "/api": repo("/api", "feat-login"), "/web": repo("/web", "main", 0) };
  useTabPulls.setState({ on: false });
  pickTabs([]);
  rows = {};
  mergeLikeTheHost();
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => void (rows[key] = value));
  vi.spyOn(api, "settingsGet").mockImplementation(async (key) => rows[key] ?? null);
  vi.spyOn(api, "gitStatus").mockImplementation(async (path) => {
    if (!path) return repo("/api", "feat-login");
    if (!(path in git)) throw { code: "outside_project", message: `${path} is outside the open project.` };
    return git[path]!;
  });
  vi.spyOn(api, "gitDiff").mockResolvedValue([diff(10, 1), diff(2, 3)]);
});

afterEach(cleanup);

const store = () => useWorkspace.getState();
const id = (title: string) => store().tabs.find((t) => t.title === title)!.id;
const pane = (name: string, cwd: string): Pane => ({
  id: name,
  title: "Shell",
  cwd,
  threadId: null,
  exited: false,
  exitCode: null,
  bell: false,
});
const threadOf = (id: string, runtimeId: string, state: api.ThreadState) =>
  ({
    id,
    profileId: runtimeId,
    runtimeId,
    title: id,
    state,
    events: [],
    capabilities: null,
    permissions: null,
    info: null,
    windowPaneId: "pane-web",
  }) as unknown as ThreadView;
const settle = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
/** A command ended, or the window got focus: the project's status is read again. */
const event = async () => {
  await act(async () => store().refreshGit());
  await settle();
};

/** Tabs named api, web and other, in the folders of those names, in a strip at the side. */
async function sideTabs(): Promise<HTMLElement> {
  const { container } = await mountApp();
  await act(async () => {
    const first = store().tabs[0]!;
    store().renameTab(first.id, "api");
    store().setPaneCwd(first.activePaneId!, "/api");
    for (const name of ["web", "other"]) {
      const tab = store().addTab();
      store().addPane(pane(`pane-${name}`, `/${name}`), tab);
      store().renameTab(tab, name);
    }
    store().setAppearance({ tabBarPosition: "left" });
  });
  await settle();
  return container;
}

const fact = (c: HTMLElement, title: string, name: string) =>
  c.querySelector<HTMLElement>(`[data-tab="${id(title)}"] [data-fact="${name}"]`);

describe("what a side tab says", () => {
  it("names_the_folder_the_branch_and_the_lines_added_and_removed", async () => {
    const c = await sideTabs();
    expect(fact(c, "api", "folder")?.textContent).toBe("api");
    expect(fact(c, "api", "branch")?.textContent).toBe("feat-login");
    expect(fact(c, "api", "changes")?.textContent).toBe("+12−412 lines added, 4 removed");
    // Known to be clean, which only an answer from git can say.
    expect(fact(c, "web", "changes")?.textContent).toBe("no changes");
  });

  it("says_what_was_not_read_and_what_is_old_and_never_shows_it_as_nothing", async () => {
    const c = await sideTabs();
    expect(fact(c, "other", "branch")?.textContent).toBe("git not read");
    expect(fact(c, "other", "branch")?.title).toContain("outside the open project");
    expect(fact(c, "other", "changes")).toBeNull();

    // The project moves, and the host stops answering for the folder it answered for.
    delete git["/api"];
    await event();
    expect(fact(c, "api", "branch")?.textContent).toBe("feat-loginold");
    expect(fact(c, "api", "changes")?.textContent).toContain("old");
  });

  it("counts_the_files_and_not_the_lines_where_there_are_too_many_to_read", async () => {
    git["/api"] = repo("/api", "feat-login", 400);
    const c = await sideTabs();
    expect(fact(c, "api", "changes")?.textContent).toBe("400 files changed");
    expect(api.gitDiff).not.toHaveBeenCalled();
  });

  it("reads_on_an_event_and_not_while_the_strip_is_on_top", async () => {
    await sideTabs();
    await act(async () => store().setAppearance({ tabBarPosition: "top" }));
    await settle();
    const before = vi.mocked(api.gitDiff).mock.calls.length;
    await event();
    expect(vi.mocked(api.gitDiff).mock.calls.length).toBe(before);
    await act(async () => store().setAppearance({ tabBarPosition: "right" }));
    await settle();
    expect(vi.mocked(api.gitDiff).mock.calls.length).toBeGreaterThan(before);
  });

  it("counts_the_files_where_no_line_changed_or_the_host_may_have_left_some_out", async () => {
    for (const files of [[diff(0, 0)], Array.from({ length: 200 }, () => diff(1, 0))]) {
      vi.mocked(api.gitDiff).mockResolvedValue(files);
      const c = await sideTabs();
      expect(fact(c, "api", "changes")?.textContent).toBe("1 file changed");
      cleanup();
      resetWorkspace();
    }
  });

  it("reads_a_repository_below_a_project_that_is_not_one", async () => {
    const answer = vi.mocked(api.gitStatus).getMockImplementation()!;
    vi.mocked(api.gitStatus).mockImplementation(async (path) => (path ? answer(path) : null));
    const c = await sideTabs();
    git["/api"] = repo("/api", "next");
    await event();
    expect(fact(c, "api", "branch")?.textContent).toBe("next");
  });

  it("says_what_the_agent_is_doing_in_a_word_and_a_glyph", async () => {
    const c = await sideTabs();
    await act(async () =>
      useWorkspace.setState({
        threads: {
          t1: threadOf("t1", "claude-code", "awaiting_input"),
          t2: threadOf("t2", "codex", "completed"),
        },
      }),
    );
    const agent = fact(c, "web", "agent")!;
    expect(agent.textContent).toContain("claude-code");
    expect(agent.querySelector('[data-slot="state-glyph"] svg')).toBeTruthy();
    expect(agent.querySelector('[data-slot="state-glyph"]')!.textContent).not.toBe("");
    expect(agent.textContent).toContain("+1 more");
  });

  it("hides_each_field_by_its_own_switch", async () => {
    const c = await sideTabs();
    for (const [field, name] of [
      ["sideTabFolder", "folder"],
      ["sideTabBranch", "branch"],
      ["sideTabChanges", "changes"],
    ] as const) {
      expect(fact(c, "api", name), name).toBeTruthy();
      await act(async () => store().setAppearance({ [field]: false }));
      expect(fact(c, "api", name), name).toBeNull();
    }
    expect(c.querySelector('[data-testid="side-tab-facts"]')).toBeNull();
  });
});

describe("the pull request", () => {
  it("is_not_asked_for_until_the_person_turns_it_on_and_then_once_for_a_branch", async () => {
    const ask = vi.spyOn(api, "tabPullRequest").mockImplementation(async (path) => ({
      root: git[path]!.root,
      branch: git[path]!.branch,
      pull_request: path === "/api" ? { number: 12, state: "open", draft: false } : null,
    }));
    const c = await sideTabs();
    await event();
    expect(ask).not.toHaveBeenCalled();

    await act(async () => setTabPulls(true));
    await settle();
    expect(fact(c, "api", "pull")?.textContent).toBe("#12 open");
    expect(fact(c, "api", "pull")?.querySelector("svg")).toBeTruthy();
    expect(fact(c, "web", "pull")).toBeNull();
    // Never for a folder git was not read in, and not again for a command that ends a moment later.
    expect(ask.mock.calls.map(([path]) => path).sort()).toEqual(["/api", "/web"]);
    await event();
    expect(ask).toHaveBeenCalledTimes(2);

    await act(async () => setTabPulls(false));
    expect(fact(c, "api", "pull")).toBeNull();
  });

  it("says_it_was_not_read_where_gh_did_not_answer", async () => {
    vi.spyOn(api, "tabPullRequest").mockRejectedValue({ code: "tab_pull_request", message: "gh did not answer in 30 s." });
    const c = await sideTabs();
    await act(async () => setTabPulls(true));
    await settle();
    expect(fact(c, "api", "pull")?.textContent).toBe("pull request not read");
    expect(fact(c, "api", "pull")?.title).toContain("gh did not answer");
  });
});

describe("the pull request switch", () => {
  const answers = () =>
    vi.spyOn(api, "tabPullRequest").mockImplementation(async (path) => ({
      root: git[path]!.root,
      branch: git[path]!.branch,
      pull_request: { number: 12, state: "open", draft: false },
    }));

  it("stays_off_when_another_setting_is_saved_by_a_window_with_an_old_copy", async () => {
    answers();
    await sideTabs();
    await act(async () => setTabPulls(true));
    // Another window took it back; this one still draws it on.
    rows["tabs.pullRequests"] = "false";
    await act(async () => store().setAppearance({ fontSize: 15 }));
    await settle();
    expect(rows["tabs.pullRequests"]).toBe("false");
    expect(rows["appearance"]).not.toContain("ullRequest");
  });

  it("goes_off_here_when_the_host_says_it_is_off", async () => {
    vi.spyOn(api, "tabPullRequest").mockRejectedValue({ code: "switched_off", message: "off" });
    const c = await sideTabs();
    await act(async () => setTabPulls(true));
    await settle();
    expect(useTabPulls.getState().on).toBe(false);
    expect(fact(c, "api", "pull")).toBeNull();
  });

  it("stays_where_the_host_has_it_when_it_could_not_be_saved", async () => {
    answers();
    await sideTabs();
    await act(async () => setTabPulls(true));
    vi.mocked(api.settingsSet).mockRejectedValue({ code: "store", message: "disk full" });
    await act(async () => void (await setTabPulls(false).catch(() => {})));
    expect(useTabPulls.getState().on).toBe(true);
  });

  it("draws_the_number_as_old_once_the_branch_is", async () => {
    answers();
    const c = await sideTabs();
    await act(async () => setTabPulls(true));
    await settle();
    expect(fact(c, "api", "pull")?.textContent).toBe("#12 open");
    delete git["/api"];
    await event();
    expect(fact(c, "api", "pull")?.textContent).toBe("#12 openold");
  });

  it("drops_an_answer_about_another_checkout", async () => {
    answers().mockImplementation(async () => ({
      root: "/elsewhere",
      branch: "feat-login",
      pull_request: { number: 99, state: "open", draft: false },
    }));
    const c = await sideTabs();
    await act(async () => setTabPulls(true));
    await settle();
    expect(fact(c, "api", "pull")).toBeNull();
  });

  it("asks_nothing_more_once_the_strip_is_not_at_the_side", async () => {
    let answer = () => {};
    const ask = answers().mockImplementation(
      (path) =>
        new Promise((resolve) => {
          answer = () => resolve({ root: git[path]!.root, branch: git[path]!.branch, pull_request: null });
        }),
    );
    await sideTabs();
    await act(async () => setTabPulls(true));
    await settle();
    expect(ask).toHaveBeenCalledTimes(1);
    await act(async () => store().setAppearance({ tabBarPosition: "top" }));
    await act(async () => answer());
    await settle();
    expect(ask).toHaveBeenCalledTimes(1);
    expect(useSideTabFacts.getState()).toEqual({ folders: {}, pulls: {} });
  });
});

describe("the search", () => {
  const box = (c: HTMLElement) => c.querySelector<HTMLInputElement>('input[aria-label="Search tabs"]')!;
  const shown = (c: HTMLElement) =>
    [...c.querySelectorAll<HTMLElement>("[data-tab]")].map(
      (el) => store().tabs.find((t) => t.id === el.dataset.tab)!.title,
    );

  it("filters_by_what_a_tab_is_called_and_by_what_it_says", async () => {
    const c = await sideTabs();
    await act(async () => void fireEvent.change(box(c), { target: { value: "LOGIN" } }));
    expect(shown(c)).toEqual(["api"]);
    await act(async () => void fireEvent.change(box(c), { target: { value: "web" } }));
    expect(shown(c)).toEqual(["web"]);
    await act(async () => void fireEvent.keyDown(box(c), { key: "Enter" }));
    expect(store().activeTabId).toBe(id("web"));
    await act(async () => void fireEvent.keyDown(box(c), { key: "Escape" }));
    expect(shown(c)).toEqual(["api", "web", "other"]);
  });

  it("finds_a_tab_in_a_collapsed_group_and_says_when_one_not_shown_wants_you", async () => {
    const c = await sideTabs();
    await act(async () => {
      store().setTabGroup(id("web"), "front");
      store().setGroupCollapsed("front", true);
      store().setActiveTab(id("api"));
    });
    expect(shown(c)).toEqual(["api", "other"]);
    await act(async () => void fireEvent.change(box(c), { target: { value: "web" } }));
    expect(shown(c)).toEqual(["web"]);

    await act(async () =>
      useWorkspace.setState((s) => ({ panes: { ...s.panes, "pane-other": { ...s.panes["pane-other"]!, bell: true } } })),
    );
    expect(c.querySelector('[role="status"].text-xs')?.textContent).toBe("1 of 3 tabs · 1 tab not shown wants you");
  });

  it("never_acts_on_a_picked_tab_it_hides", async () => {
    const c = await sideTabs();
    const add = (title: string) =>
      act(async () => void fireEvent.click(c.querySelector(`[data-tab="${id(title)}"]`)!, { metaKey: true }));
    await act(async () => store().setActiveTab(id("api")));
    await act(async () => void fireEvent.change(box(c), { target: { value: "web" } }));
    // The tab in front is one of the picked everywhere else, and here it cannot be seen.
    await add("web");
    expect(actingOn(id("web"))).toEqual([id("web")]);

    await act(async () => void fireEvent.change(box(c), { target: { value: "" } }));
    await add("web");
    await add("other");
    expect(actingOn(id("web"))).toContain(id("other"));
    await act(async () => void fireEvent.change(box(c), { target: { value: "web" } }));
    expect(actingOn(id("web"))).toEqual([id("web")]);
  });

  it("is_not_drawn_over_a_strip_along_the_top", async () => {
    const { container } = await mountApp();
    expect(box(container)).toBeNull();
    expect(container.querySelector('[data-testid="side-tab-facts"]')).toBeNull();
  });
});
