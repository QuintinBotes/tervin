/**
 * @vitest-environment jsdom
 *
 * Every surface, mounted with real data.
 *
 * This file exists because of a specific failure. `BlocksPanel` was written, read
 * correctly, and was imported nowhere — so none of its row-rendering code had ever run.
 * When it was finally mounted it took the WebKit content process down, and nothing caught
 * that because every test in this project was pure logic.
 *
 * So these assert that a surface renders without throwing, against data shaped like the
 * awkward real cases: a null exit code, a null duration, truncated output, failed tests,
 * an empty list, a Thread whose session has ended. They deliberately do not assert
 * appearance — that is what the design system and a screenshot are for, and a layout
 * assertion would break on every legitimate change while catching none of this.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import {
  DEFAULT_APPEARANCE,
  useWorkspace,
  type CompletionSubject,
  type ThreadView,
} from "../lib/store";
import { CompletionMenu, insertionFor, wordBeingCompleted } from "./CompletionMenu";
import { BlocksPanel } from "./BlocksPanel";
import { ThreadPanel, abbreviatePath } from "./ThreadPanel";
import { GitPanel } from "./GitPanel";
import { ConnectionsPanel } from "./ConnectionsPanel";
import { SavedCommands } from "./SavedCommands";
import { CommandHistory } from "./CommandHistory";
import { ProjectInstructions } from "./ProjectInstructions";
import { WorkspaceDirectory } from "./WorkspaceDirectory";
import { SettingsSurface } from "../surfaces/settings/SettingsSurface";

/** A Block, with every field overridable so a test can make one awkward. */
function block(over: Partial<api.BlockSummary> = {}): api.BlockSummary {
  return {
    id: `blk_${Math.random().toString(36).slice(2)}`,
    pane_id: "pane_1",
    thread_id: null,
    command: "cargo test --workspace",
    cwd: "/Users/dev/proj",
    host: "local",
    project: "proj",
    started_at: new Date().toISOString(),
    duration_ms: 1234,
    exit_code: 0,
    status: "succeeded",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 4096,
    output_truncated: false,
    git_branch: "main",
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "test result: ok. 470 passed",
    ...over,
  };
}

// jsdom does not implement `scrollIntoView`, and the components call it to keep a
// timeline pinned to its newest row. Stubbed here rather than guarded in the component:
// it exists in every real browser and in the WebView Tervin ships, so a guard would be
// defensive code for a condition that cannot occur in production.
beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

/** A pane as `makePane` builds one, for restore callbacks. */
function stubPane() {
  return {
    id: `pane_${Math.random().toString(36).slice(2)}`,
    title: "Shell",
    cwd: "/proj",
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
}

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  // A known starting state, so one test cannot leave data behind that makes the next
  // one pass for the wrong reason.
  useWorkspace.setState({
    blocks: [],
    runningBlocks: {},
    finishedBlocks: {},
    threads: {},
    activeThreadId: null,
    tabs: [],
    panes: {},
    activeTabId: null,
    appearance: DEFAULT_APPEARANCE,
    agents: null,
    notices: [],
    pendingApprovals: [],
    stagedAttachments: [],
    gitStatus: null,
    connections: null,
    agentsDiscovery: null,
    activeModel: "",
    activeEffort: "",
    activeMode: "",
    activeCwd: null,
    // A listing left behind by one test would be another project's committed commands,
    // and the answer recorded against it would be about files this test never wrote.
    workspaceDir: null,
    workspaceDirOpen: false,
    // A dismissal left behind would make the next test's rail assertion pass or fail on
    // a sentence that test never raised.
    dismissedNotices: [],
  });
});

describe("the Thread's working directory", () => {
  it("is shown for a running Thread, from the runtime's own answer", () => {
    // Every path an agent reads or writes is relative to this, and a Thread aimed
    // at the wrong directory looks exactly like one aimed at the right directory
    // until it edits something.
    useWorkspace.setState({
      activeThreadId: "thr_cwd",
      threads: {
        thr_cwd: {
          id: "thr_cwd",
          profileId: "p1",
          runtimeId: "claude-code",
          title: "find the bug",
          state: "executing",
          events: [],
          capabilities: null,
          permissions: null,
          paneId: null,
          info: {
            running: true,
            metadata: { hook_runs: [], cwd: "/Users/dev/Projects/tervin/crates/tervin-app" },
          } as unknown as api.ThreadInfo,
        } as ThreadView,
      },
    });
    const { getByTitle } = render(<ThreadPanel />);
    expect(getByTitle("/Users/dev/Projects/tervin/crates/tervin-app")).toBeTruthy();
  });

  it("says where the next Thread will run, as something you can change", () => {
    // Not just a label. Before this the directory was inferred and unreachable:
    // no way to see it without starting a Thread, and no way to set it at all.
    useWorkspace.setState({
      activeThreadId: null,
      activeCwd: null,
      environment: { project_root: "/Users/dev/Projects/tervin" } as unknown as api.ShellEnvironment,
    });
    const { getByRole } = render(<ThreadPanel />);
    const button = getByRole("button", { name: /tervin/ });
    expect(button.title).toContain("/Users/dev/Projects/tervin");
    expect(button.title).toContain("Following the focused pane");
  });

  it("says when the directory is pinned rather than following the pane", () => {
    // A directory that silently follows something else is fine. One that follows
    // something else without saying so is how an agent works in the wrong repo.
    useWorkspace.setState({
      activeThreadId: null,
      activeCwd: "/Users/dev/Projects/other",
      environment: { project_root: "/Users/dev/Projects/tervin" } as unknown as api.ShellEnvironment,
    });
    const { getByRole, getByText } = render(<ThreadPanel />);
    const button = getByRole("button", { name: /other/ });
    expect(button.title).toContain("Pinned");
    // On the face of the control and not only in its `title`. A browser is not
    // obliged to open a tooltip, and this state used to be carried by a pin emoji —
    // which docs/DESIGN.md rejects, and which said nothing at all to anyone reading
    // the button by name. The state is a word for the same reason every other state
    // in the product is one.
    expect(button.textContent).toContain("pinned");
    // And a way back, or pinning would be a one-way door.
    expect(getByText("unpin")).toBeTruthy();
  });

  it("is changed by typing a path, not by an OS file dialog", async () => {
    // This is a terminal. The muscle memory is `cd`, the paths are already
    // indexed, and a modal chooser for a directory you could type in four
    // keystrokes is the wrong idiom in an app whose argument is that the keyboard
    // is faster.
    vi.spyOn(api, "pathComplete").mockResolvedValue([]);
    useWorkspace.setState({
      activeThreadId: null,
      activeCwd: null,
      environment: { project_root: "/Users/dev/Projects/tervin" } as unknown as api.ShellEnvironment,
    });
    const { getByRole, findByLabelText } = render(<ThreadPanel />);

    getByRole("button", { name: /tervin/ }).click();
    const input = (await findByLabelText("Directory for the next Thread")) as HTMLInputElement;

    // `fireEvent` rather than assigning `value`: React tracks the previous value
    // on the node and ignores a raw assignment, so the state never updates.
    fireEvent.change(input, { target: { value: "/Users/dev/Projects/other" } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(useWorkspace.getState().activeCwd).toBe("/Users/dev/Projects/other");
  });

  it("treats an emptied box as going back to following the pane", async () => {
    // The obvious meaning of clearing it, and the same thing unpin does. Leaving a
    // Thread pinned to "" would point an agent at nothing.
    vi.spyOn(api, "pathComplete").mockResolvedValue([]);
    useWorkspace.setState({
      activeThreadId: null,
      activeCwd: "/Users/dev/Projects/other",
      environment: { project_root: "/Users/dev/Projects/tervin" } as unknown as api.ShellEnvironment,
    });
    const { getByRole, findByLabelText } = render(<ThreadPanel />);

    getByRole("button", { name: /other/ }).click();
    const input = (await findByLabelText("Directory for the next Thread")) as HTMLInputElement;
    fireEvent.change(input, { target: { value: "   " } });
    fireEvent.keyDown(input, { key: "Enter" });

    expect(useWorkspace.getState().activeCwd).toBeNull();
  });

  it("follows the focused pane rather than the project root", () => {
    // The terminal is the context the user is working in. It also has to match
    // `@path` completion, which already resolves against the pane's directory —
    // otherwise a completed path means one file in the composer and another in
    // the Thread.
    useWorkspace.setState({
      activeThreadId: null,
      environment: { project_root: "/Users/dev/Projects/tervin" } as unknown as api.ShellEnvironment,
      activeTabId: "tab1",
      tabs: [
        { id: "tab1", title: "t", root: null, activePaneId: "pane1", zoomedPaneId: null },
      ] as unknown as ReturnType<typeof useWorkspace.getState>["tabs"],
      panes: {
        pane1: {
          id: "pane1",
          title: "Shell",
          cwd: "/Users/dev/Projects/tervin/crates/block-engine",
          threadId: null,
          exited: false,
          exitCode: null,
          bell: false,
        },
      },
    });
    const { getByRole } = render(<ThreadPanel />);
    // The pane's directory wins, and the project root is not what is offered.
    expect(getByRole("button", { name: /block-engine/ })).toBeTruthy();
  });
});

/**
 * A Thread gets a git worktree of its own, and both halves of that have to be said.
 *
 * The checkout is invisible from the outside: the timeline reads the same either way,
 * and the difference only shows up afterwards — in a branch nobody was told about, or
 * in a file that changed under an open editor. Two surfaces say it, from the same
 * derivation, so the header and the Deck cannot disagree about where a Thread works.
 */
const WORKTREE: api.ThreadWorktree = {
  path: "/Users/dev/Library/Application Support/tervin/worktrees/thr_9f2c1a4b",
  cwd: "/Users/dev/Library/Application Support/tervin/worktrees/thr_9f2c1a4b/crates",
  repo: "/Users/dev/Projects/tervin",
  branch: "tervin/9f2c1a4b",
};

/**
 * Tervin's own reason for a shared tree, copied from `place_thread` in
 * `crates/tervin-app/src/commands.rs`.
 *
 * Verbatim, because the claim is that the interface repeats the reason the backend
 * gave rather than writing a general one: sharing happens for four different causes —
 * asked for, no repository, no commits, git refused — and only one sentence of those
 * four is true at a time.
 */
const SHARED_BY_CHOICE =
  "This Thread was started with the project's working tree shared, so its edits land " +
  "in the files you are looking at.";

/** A Thread as the store holds one, placed and with a directory the runtime reported. */
function placedThread(over: {
  id?: string;
  placement?: api.ThreadPlacement | null;
  cwd?: string | null;
  state?: api.ThreadState;
}): ThreadView {
  return {
    id: over.id ?? "thr_placed",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "port the parser",
    state: over.state ?? "executing",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    placement: over.placement,
    info: {
      running: true,
      metadata: { hook_runs: [], cwd: over.cwd ?? null },
    } as unknown as api.ThreadInfo,
  } as ThreadView;
}

describe("what a Thread says about where it is working", () => {
  it("names the branch it has to itself, and what stopping it will do", () => {
    useWorkspace.setState({
      activeThreadId: "thr_placed",
      threads: {
        thr_placed: placedThread({
          placement: { kind: "isolated", worktree: WORKTREE, tier: "worktree" },
          cwd: WORKTREE.cwd,
        }),
      },
    });
    const shown = render(<ThreadPanel />).getByTestId("thread-placement").textContent ?? "";

    // The branch, because it is the only handle on the work afterwards: the checkout
    // is under the data directory and nobody would find it by looking.
    expect(shown).toContain("Working in its own worktree on tervin/9f2c1a4b.");
    // The consequence, because "kept" and "deleted" are both plausible and only one
    // of them is what Tervin does.
    expect(shown).toContain("Uncommitted changes are kept when this Thread stops.");
    // The sentence the spec does not ask for and a user otherwise learns by watching
    // an agent read a file that does not have their last hour of work in it.
    expect(shown).toContain("checked out at HEAD");
  });

  it("says a Thread is in the project's own tree only when it is", () => {
    useWorkspace.setState({
      activeThreadId: "thr_shared",
      threads: {
        thr_shared: placedThread({
          id: "thr_shared",
          placement: {
            kind: "shared",
            path: "/Users/dev/Projects/tervin",
            reason: SHARED_BY_CHOICE,
          },
          cwd: "/Users/dev/Projects/tervin",
        }),
      },
    });
    const shared = render(<ThreadPanel />).getByTestId("thread-placement").textContent ?? "";
    expect(shared).toContain("Editing the project directory directly.");
    expect(shared).toContain("Another Thread editing the same files will conflict.");
    // Why it is shared, in Tervin's words rather than the interface's.
    expect(shared).toContain(SHARED_BY_CHOICE);

    cleanup();
    useWorkspace.setState({
      activeThreadId: "thr_placed",
      threads: {
        thr_placed: placedThread({
          placement: { kind: "isolated", worktree: WORKTREE, tier: "worktree" },
          cwd: WORKTREE.cwd,
        }),
      },
    });
    // The other half of the same claim: a Thread that is isolated must never carry
    // the sentence that says another agent could collide with it.
    const isolated = render(<ThreadPanel />).getByTestId("thread-placement").textContent ?? "";
    expect(isolated).not.toContain("Editing the project directory directly");
  });

  it("does not claim isolation when the runtime reports working elsewhere", () => {
    // Tervin knows where it put the Thread; the runtime knows where it is. They can
    // differ — a resumed session, an adapter that answers with the project root — and
    // "Tervin cut a worktree" is a different statement from "this agent's edits are
    // isolated". Only the first is Tervin's to make on its own.
    useWorkspace.setState({
      activeThreadId: "thr_placed",
      threads: {
        thr_placed: placedThread({
          placement: { kind: "isolated", worktree: WORKTREE, tier: "worktree" },
          cwd: "/Users/dev/Projects/tervin",
        }),
      },
    });
    const shown = render(<ThreadPanel />).getByTestId("thread-placement").textContent ?? "";
    expect(shown).not.toContain("Working in its own worktree");
    expect(shown).toContain("reports working in /Users/dev/Projects/tervin");
    expect(shown).toContain("does not claim");
  });

  it("says nothing about a checkout for a Thread it did not start", () => {
    // A session observed in a pane, or one from before a restart. There is no
    // placement to report, and the shape of the directory is not evidence of one.
    useWorkspace.setState({
      activeThreadId: "thr_placed",
      threads: {
        thr_placed: placedThread({ placement: null, cwd: "/Users/dev/Projects/tervin" }),
      },
    });
    expect(render(<ThreadPanel />).queryByTestId("thread-placement")).toBeNull();
  });
});

// The Deck's three claims about where a Thread works live in
// `surfaces/agents/useagents.test.ts` now, in
// `names_the_isolation_tervin_placed_and_refuses_to_guess_one_it_did_not`: the hook
// answers "Worktree" for a Thread Tervin placed in one, "Shared" for one editing the
// project's own tree, and "not recorded" with a dimmed class for one it did not place,
// which is the third claim stated as the absence it is. `AgentDeck.tsx` was deleted with
// the rest of the v2 surface vocabulary in phase 2c's retirement task.

describe("asking for the project's tree instead of a worktree", () => {
  /** A start response, with the placement the backend would have chosen. */
  function started(placement: api.ThreadPlacement, notices: string[] = []) {
    return {
      thread_id: "thr_new",
      profile_id: "p1",
      runtime_id: "claude-code",
      capabilities: null,
      permissions: null,
      placement,
      attachment_notices: notices,
    } as unknown as api.ThreadStartResponse;
  }

  function compose(text: string) {
    const rendered = render(<ThreadPanel />);
    fireEvent.change(rendered.getByTestId("thread-composer"), { target: { value: text } });
    return rendered;
  }

  it("starts a Thread in a worktree of its own unless sharing was asked for", async () => {
    const start = vi
      .spyOn(api, "threadStart")
      .mockResolvedValue(started({ kind: "isolated", worktree: WORKTREE, tier: "worktree" }));

    const { getByTestId } = compose("fix the parser");
    fireEvent.click(getByTestId("thread-send"));
    await waitFor(() => expect(start).toHaveBeenCalled());

    // Isolation is the decision, not the absence of one: the flag is sent as false
    // rather than left out for the backend's default to stand in for a choice.
    expect(start.mock.calls[0]![0]!.share_worktree).toBe(false);
  });

  it("sends the choice with the Thread it was made for, and then says it happened", async () => {
    const start = vi.spyOn(api, "threadStart").mockResolvedValue(
      started({
        kind: "shared",
        path: "/Users/dev/Projects/tervin",
        reason: SHARED_BY_CHOICE,
      }),
    );

    const { getByLabelText, getByTestId } = compose("use my uncommitted work");
    fireEvent.click(getByLabelText("Share the project directory"));
    fireEvent.click(getByTestId("thread-send"));
    await waitFor(() => expect(start).toHaveBeenCalled());

    expect(start.mock.calls[0]![0]!.share_worktree).toBe(true);
    // The loop closes on the surface, not in the request: the Thread that comes back
    // carries the placement, and the header says which one it got.
    await waitFor(() =>
      expect(useWorkspace.getState().threads.thr_new?.placement?.kind).toBe("shared"),
    );
  });

  it("names an attachment the Thread's worktree does not have", async () => {
    // The file was left pointing where it was rather than rewritten to a path that
    // does not exist in the checkout. The agent will not mention it, so this is said
    // here or nowhere.
    const notice =
      "`notes/scratch.md` is not in this Thread's worktree, so it was attached from " +
      "the project directory instead.";
    vi.spyOn(api, "threadStart").mockResolvedValue(
      started({ kind: "isolated", worktree: WORKTREE, tier: "worktree" }, [notice]),
    );

    const { getByTestId } = compose("read @notes/scratch.md");
    fireEvent.click(getByTestId("thread-send"));

    await waitFor(() => expect(useWorkspace.getState().notices).toContain(notice));
  });
});

describe("abbreviating a path", () => {
  it("keeps the tail, because the head is what every path shares", () => {
    // Truncating from the left leaves `/Users/dev/Projects/…`, which identifies
    // nothing. The last segments are the part that says which directory this is.
    const short = abbreviatePath("/Users/dev/Projects/tervin/crates/agent-runtime/src/claude");
    expect(short).toContain("claude");
    expect(short.startsWith("…/")).toBe(true);
  });

  it("writes the home directory as a tilde", () => {
    expect(abbreviatePath("/Users/dev/proj")).toBe("~/proj");
  });

  it("leaves a short path alone", () => {
    expect(abbreviatePath("/tmp/x")).toBe("/tmp/x");
  });
});

describe("a running subagent", () => {
  function threadWith(events: unknown[]): ThreadView {
    return {
      id: "thr_sub",
      profileId: "p1",
      runtimeId: "claude-code",
      title: "find the bug",
      state: "understanding",
      events: events as ThreadView["events"],
      capabilities: null,
      permissions: null,
      paneId: null,
      info: { running: true, metadata: { hook_runs: [] } } as unknown as api.ThreadInfo,
    };
  }

  const progress = (over: Record<string, unknown> = {}) => ({
    id: "e1",
    thread_id: "thr_sub",
    ts: new Date().toISOString(),
    summary: "Explore · Reading ThreadPanel.tsx",
    payload: {
      type: "subagent.progress",
      tool_use_id: "toolu_1",
      subagent_type: "Explore",
      description: "Reading ThreadPanel.tsx",
      tool_uses: 10,
      total_tokens: 157251,
      elapsed_ms: 22979,
      ...over,
    },
  });

  it("says what it is and what it has spent, so quiet is not mistaken for dead", () => {
    // The report that prompted this: twenty file reads by an Explore subagent,
    // none of them attributed, and a Thread that looked stopped while working.
    useWorkspace.setState({
      activeThreadId: "thr_sub",
      threads: { thr_sub: threadWith([progress()]) },
    });
    const { getByText } = render(<ThreadPanel />);

    expect(getByText("Explore")).toBeTruthy();
    expect(getByText(/10 tools/)).toBeTruthy();
    // Rounded, because the exact token count is noise at a glance.
    expect(getByText(/157k tokens/)).toBeTruthy();
    expect(getByText("Reading ThreadPanel.tsx")).toBeTruthy();
  });

  it("stops showing one that has finished", () => {
    useWorkspace.setState({
      activeThreadId: "thr_sub",
      threads: {
        thr_sub: threadWith([
          progress(),
          {
            id: "e2",
            thread_id: "thr_sub",
            ts: new Date().toISOString(),
            summary: "Explore finished · 10 tools · 157251 tokens",
            payload: { type: "subagent.finished", tool_use_id: "toolu_1", subagent_type: "Explore" },
          },
        ]),
      },
    });
    const { queryByText } = render(<ThreadPanel />);
    expect(queryByText("Reading ThreadPanel.tsx")).toBeNull();
  });

  it("keeps the newest report rather than the first", () => {
    // Progress arrives per tool call. Showing the first would freeze the counts at
    // one, which is its own way of looking stuck.
    useWorkspace.setState({
      activeThreadId: "thr_sub",
      threads: {
        thr_sub: threadWith([
          progress({ tool_uses: 1, description: "Reading store.ts" }),
          { ...progress({ tool_uses: 9, description: "Reading api.ts" }), id: "e2" },
        ]),
      },
    });
    const { getByText, queryByText } = render(<ThreadPanel />);
    expect(getByText(/9 tools/)).toBeTruthy();
    expect(queryByText("Reading store.ts")).toBeNull();
  });

  it("one_of_three_finishing_retracts_only_the_one_that_finished", () => {
    // Three at once is the recorded case, not a hypothetical: the owner's session ran
    // Explore, Plan and Review together for seven minutes. Folded into a single slot the
    // newest report overwrote the other two, and the first `subagent.finished` cleared
    // the lot — a strip that said one subagent was working while three were, and then
    // that none was while two still were.
    useWorkspace.setState({
      activeThreadId: "thr_sub",
      threads: {
        thr_sub: threadWith([
          progress({ tool_use_id: "toolu_1", subagent_type: "Explore", description: "Reading api.ts" }),
          {
            ...progress({ tool_use_id: "toolu_2", subagent_type: "Plan", description: "Drafting the order" }),
            id: "e2",
          },
          {
            ...progress({ tool_use_id: "toolu_3", subagent_type: "Review", description: "Reading the diff" }),
            id: "e3",
          },
          {
            id: "e4",
            thread_id: "thr_sub",
            ts: new Date().toISOString(),
            summary: "Plan finished · 10 tools · 157251 tokens",
            payload: { type: "subagent.finished", tool_use_id: "toolu_2", subagent_type: "Plan" },
          },
        ]),
      },
    });
    const { getByText, queryByText } = render(<ThreadPanel />);

    expect(queryByText("Drafting the order")).toBeNull();
    expect(getByText("Reading api.ts")).toBeTruthy();
    expect(getByText("Reading the diff")).toBeTruthy();
  });

  it("stops_claiming_a_subagent_is_working_once_the_turn_it_belongs_to_has_ended", () => {
    // `subagent.finished` is the only retraction on the wire, and Claude Code sends it
    // only for a subagent that ends `completed`. One that fails, is cancelled or times
    // out arrives as a `task_notification` this vocabulary has no word for — kept as
    // `runtime.unclassified` with its payload, which is the honest answer for the wire
    // and no answer at all for the strip, which went on drawing a live teal dot and a
    // token count for the rest of the Thread's life.
    //
    // The turn ending is where Tervin's evidence runs out, so the claim expires there.
    // A subagent that really is still going puts itself back with its next report.
    useWorkspace.setState({
      activeThreadId: "thr_sub",
      threads: {
        thr_sub: threadWith([
          progress(),
          {
            id: "e2",
            thread_id: "thr_sub",
            ts: new Date().toISOString(),
            summary: "Completed",
            payload: { type: "thread.completed", result: null, duration_ms: 1000 },
          },
        ]),
      },
    });
    const { queryByText } = render(<ThreadPanel />);
    expect(queryByText("Reading ThreadPanel.tsx")).toBeNull();
  });
});

describe("the composer's launch pickers", () => {
  function withRuntime(
    models: api.LaunchChoice[],
    efforts: api.LaunchChoice[],
    modes: api.LaunchChoice[] = [],
  ) {
    useWorkspace.setState({
      agents: {
        profiles: [
          {
            id: "p1",
            name: "Claude",
            runtime_id: "claude-code",
            binary: "claude",
            args: [],
            env: {},
            model: null,
            permission_mode: null,
            badge: null,
            sensitive: false,
          },
        ],
        default_profile: "p1",
        launch_options: { "claude-code": { models, efforts, modes } },
        tiers: {}, model_selection: {},
        profiles_path: "~/.config/tervin/agents.toml",
        mcp_path: "~/.config/tervin/mcp.json",
      },
      activeProfileId: "p1",
    });
  }

  it("offers exactly what the adapter declared", () => {
    withRuntime(
      [
        { value: "", label: "Profile default" },
        { value: "opus", label: "Opus" },
        { value: "haiku", label: "Haiku" },
      ],
      [
        { value: "", label: "Default effort" },
        { value: "max", label: "Max" },
      ],
    );
    const { getByLabelText } = render(<ThreadPanel />);

    const model = getByLabelText("Model") as HTMLSelectElement;
    expect([...model.options].map((o) => o.value)).toEqual(["", "opus", "haiku"]);
    const effort = getByLabelText("Effort") as HTMLSelectElement;
    expect([...effort.options].map((o) => o.value)).toEqual(["", "max"]);
  });

  it("shows no control for a runtime that declared none", () => {
    // A picker offering a choice the runtime would reject is worse than no picker,
    // so an adapter that declares nothing gets nothing drawn.
    withRuntime([], []);
    const { queryByLabelText } = render(<ThreadPanel />);
    expect(queryByLabelText("Model")).toBeNull();
    expect(queryByLabelText("Effort")).toBeNull();
  });

  it("stays reachable while a Thread is running, marked as the next one's", () => {
    // The case that made this change. Hidden during a run, the only moment the
    // model picker could not be reached was while watching a Thread use the wrong
    // model — and the way out was to abandon the view. It now says what it governs
    // instead of disappearing.
    withRuntime(
      [
        { value: "", label: "Profile default" },
        { value: "sonnet", label: "Sonnet" },
      ],
      [],
    );
    useWorkspace.setState({
      activeThreadId: "thr_live",
      threads: {
        thr_live: {
          id: "thr_live",
          profileId: "p1",
          runtimeId: "claude-code",
          title: "a Thread already running",
          state: "executing",
          events: [],
          capabilities: null,
          permissions: null,
          paneId: null,
          info: { running: true } as unknown as api.ThreadInfo,
        } as ThreadView,
      },
    });

    const { getByLabelText, getByText } = render(<ThreadPanel />);
    expect(getByLabelText("Model")).toBeTruthy();
    expect(getByText("next Thread")).toBeTruthy();
  });

  it("offers a start mode, without which the Plan surface can never fill", () => {
    // The whole reason a mode belongs at launch. An agent proposes a plan by
    // calling `ExitPlanMode`, and it only does that when it started in plan mode.
    // Tervin sent no mode at all, so every Thread ran in `auto`, no plan event was
    // ever emitted, and the Plan tab sat empty no matter how long anyone waited.
    withRuntime([], [], [
      { value: "plan", label: "Plan", note: "Proposes a plan and writes nothing." },
      { value: "auto", label: "Auto" },
    ]);
    const { getByLabelText } = render(<ThreadPanel />);

    const mode = getByLabelText("Start mode") as HTMLSelectElement;
    expect([...mode.options].map((o) => o.value)).toEqual(["", "plan", "auto"]);
    // Defaults to unset, so nothing is imposed on a user who has not chosen.
    expect(mode.value).toBe("");
  });

  it("does not preselect a value the runtime never offered", () => {
    // Otherwise a selection carried over from another runtime renders as chosen
    // while the flag sent is something else entirely.
    withRuntime([{ value: "", label: "Profile default" }, { value: "opus", label: "Opus" }], []);
    useWorkspace.setState({ activeModel: "gpt-5" });
    const { getByLabelText } = render(<ThreadPanel />);
    expect((getByLabelText("Model") as HTMLSelectElement).value).toBe("");
  });
});

describe("BlocksPanel", () => {
  it("renders an empty list", () => {
    // The state it is in on a fresh install, and the state it was in when History
    // appeared to work.
    expect(() => render(<BlocksPanel />)).not.toThrow();
  });

  it("renders Blocks whose nullable fields are actually null", () => {
    // A running Block has no exit code and no duration. Reading either without a guard
    // is the likeliest way a row throws, and it is invisible until real data arrives.
    useWorkspace.setState({
      blocks: [
        block({ exit_code: null, duration_ms: null, status: "running" }),
        block({ git_branch: null, project: null, command: "" }),
        block({ status: "unknown", exit_code: null, duration_ms: null, preview: "" }),
      ],
    });
    expect(() => render(<BlocksPanel />)).not.toThrow();
  });

  it("renders a failure with diagnostics, ports, tags, and test counts", () => {
    useWorkspace.setState({
      blocks: [
        block({
          command: "pnpm test",
          status: "failed",
          exit_code: 1,
          error_count: 3,
          warning_count: 7,
          ports: [5173, 8080],
          tests: { runner: "vitest", passed: 110, failed: 2, skipped: 1 },
          output_truncated: true,
          output_total: 64 * 1024 * 1024,
          tags: ["ci", "flaky"],
          bookmarked: true,
        }),
      ],
    });
    const { container } = render(<BlocksPanel />);
    // The one content assertion worth making: a failure has to be findable.
    expect(container.textContent).toContain("pnpm test");
    expect(container.textContent).toContain("2 failing");
  });

  it("narrows to failures when asked", () => {
    useWorkspace.setState({
      blocks: [
        block({ command: "ok-command" }),
        block({ command: "bad-command", status: "failed", exit_code: 1 }),
      ],
    });
    const { container } = render(<BlocksPanel failuresOnly />);
    expect(container.textContent).toContain("bad-command");
    expect(container.textContent).not.toContain("ok-command");
  });

  it("names the machine a row ran on, once its caller has two machines to tell apart", () => {
    // This was a chip drawn only when the host was not this machine, which meant `local`
    // and a Block whose host was never reported drew the same nothing. It is a column
    // now, and the caller raises it: History does so at the same count that puts the host
    // filter on screen, because below two machines every row carries the same name.
    useWorkspace.setState({
      blocks: [
        block({ command: "cargo test", host: "local" }),
        block({ command: "systemctl status tervin", host: "build-server-07" }),
      ],
    });

    const off = render(<BlocksPanel />);
    expect(off.container.textContent).not.toContain("build-server-07");

    const on = render(<BlocksPanel hostColumn />);
    expect(on.container.textContent).toContain("build-server-07");
    // Both names, which is the difference from the chip: a mixed list is read down one
    // column rather than by noticing which rows lack a marker.
    expect(on.container.textContent).toContain("local");
  });

  it("survives a preview containing control characters", () => {
    // Output reaches a Block with escape sequences stripped, but a stray byte must not
    // be able to break rendering.
    const escape = String.fromCharCode(27);
    useWorkspace.setState({
      blocks: [block({ preview: `${escape}[31mred${escape}[0m\r\n\0` })],
    });
    expect(() => render(<BlocksPanel />)).not.toThrow();
  });

  it("survives a command long enough to be a paste accident", () => {
    useWorkspace.setState({
      blocks: [block({ command: "echo ".repeat(5000) })],
    });
    expect(() => render(<BlocksPanel />)).not.toThrow();
  });

  // The shape this panel had never rendered. Every row in `blocks` came from SQLite and
  // every one of those has finished, so until the live registry existed there was no
  // path through the panel that drew a command still going.
  it("shows_a_running_command_with_no_outcome_it_has_not_had", () => {
    useWorkspace.setState({
      runningBlocks: {
        blk_live: {
          blockId: "blk_live",
          paneId: "pane_1",
          command: "sleep 30 && echo done",
          startedAt: Date.now() - 12_000,
        },
      },
    });
    const { container } = render(<BlocksPanel />);

    expect(container.textContent).toContain("sleep 30 && echo done");
    expect(container.textContent).toContain("12s");
    // No outcome, because there is not one yet. A zero here would be an invented
    // success for a command that has not returned.
    expect(container.textContent).not.toContain("exit");
    expect(container.textContent).not.toContain("ms");
    // And the empty-state sentence must not sit under a row that contradicts it.
    expect(container.textContent).not.toContain("No Blocks yet");
  });

  it("keeps_running_commands_above_the_ones_that_finished", () => {
    useWorkspace.setState({
      blocks: [block({ command: "finished-command" })],
      runningBlocks: {
        blk_live: {
          blockId: "blk_live",
          paneId: "pane_1",
          command: "running-command",
          startedAt: Date.now(),
        },
      },
    });
    const { container } = render(<BlocksPanel />);
    const text = container.textContent ?? "";
    expect(text.indexOf("running-command")).toBeGreaterThanOrEqual(0);
    expect(text.indexOf("running-command")).toBeLessThan(text.indexOf("finished-command"));
  });

  it("leaves_running_commands_out_of_a_list_narrowed_to_failures", () => {
    // A command that has not finished cannot have failed. Listing it under "failures
    // only" would answer a question nobody asked.
    useWorkspace.setState({
      blocks: [block({ command: "bad-command", status: "failed", exit_code: 1 })],
      runningBlocks: {
        blk_live: {
          blockId: "blk_live",
          paneId: "pane_1",
          command: "running-command",
          startedAt: Date.now(),
        },
      },
    });
    const { container } = render(<BlocksPanel failuresOnly />);
    expect(container.textContent).toContain("bad-command");
    expect(container.textContent).not.toContain("running-command");
  });
});

describe("ThreadPanel", () => {
  it("renders with no Thread selected", () => {
    expect(() => render(<ThreadPanel />)).not.toThrow();
  });

  it("renders a Thread whose session has ended and reports no capabilities", () => {
    // Reached from prompt history: the events are on disk, but there is no live session,
    // so capabilities and permissions are null and every control has to cope.
    useWorkspace.setState({
      activeThreadId: "thr_1",
      threads: {
        thr_1: {
          id: "thr_1",
          profileId: "claude",
          runtimeId: "claude-code",
          title: "fix the flaky auth test",
          state: "completed",
          events: [],
          capabilities: null,
          permissions: null,
          info: null,
        },
      },
    });
    expect(() => render(<ThreadPanel />)).not.toThrow();
  });

  it("shows an event type it does not model instead of discarding it", () => {
    // The inversion of what this used to assert. `runtime.unclassified` exists
    // precisely so an unmodelled event is kept, and the panel then filtered it out —
    // which undid the adapter's work one layer higher and is how subagent
    // `task_progress` stayed invisible while being recorded the whole time. A payload
    // with none of the fields the row reads must still not throw.
    const event = (type: string, payload: Record<string, unknown> = {}): api.TervinEvent => ({
      id: `evt_${type}_${Math.random()}`,
      thread_id: "thr_1",
      ts: new Date().toISOString(),
      agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "structured" },
      project: "proj",
      cwd: "/Users/dev/proj",
      // A timeline row shows the *summary*, not the payload — "one concise line,
      // written for a human scanning a timeline, never a dump of the payload". So the
      // fixture gives each event a realistic one.
      summary: payload.summaryText ? String(payload.summaryText) : `runtime: ${type}`,
      raw: null,
      links: [],
      payload: { type, ...payload },
    });

    useWorkspace.setState({
      activeThreadId: "thr_1",
      threads: {
        thr_1: {
          id: "thr_1",
          profileId: "claude",
          runtimeId: "claude-code",
          title: "a thread",
          state: "failed",
          events: [
            event("user.prompted", { text: "do the thing", summaryText: "do the thing" }),
            event("runtime.unclassified", {
              source_type: "rate_limit_event",
              // The adapter's own wording, from `claude/normalize.rs`. The row shows
              // this, not the payload, so asserting a summary this component never
              // composes is what proves the adapter's line reaches the reader.
              summaryText: "Unrecognised runtime message: rate_limit_event",
            }),
            event("thread.failed", { reason: "line one\n\nline two with advice" }),
            // A payload missing the field the row reads.
            event("permission.denied"),
          ],
          capabilities: null,
          permissions: null,
          info: null,
        },
      },
    });
    const { container } = render(<ThreadPanel />);
    expect(container.textContent).toContain("do the thing");

    // The row is there, found by the event's own kind rather than by a string that
    // could have come from anywhere else on the panel.
    const row = container.querySelector('[data-event-kind="runtime.unclassified"]');
    expect(row).not.toBeNull();
    expect(row?.textContent).toContain("Unrecognised runtime message: rate_limit_event");

    // A multi-line failure reason is shown expanded, because that is where a runtime
    // says what to do next.
    expect(container.textContent).toContain("line two with advice");
  });
});

/**
 * `GitPanel` and `ConnectionsPanel` were both complete and imported nowhere, so neither had
 * ever rendered. Wiring them up is what makes these tests necessary: a component's first
 * mount is where it crashes, and both are now on a code path a user can reach.
 */
describe("ThreadPanel, for an agent running in a pane", () => {
  /** A Thread as `thread://observed` produces one: read-only, pinned to a pane. */
  function observed(over: Partial<ThreadView> = {}): ThreadView {
    return {
      id: "thr_pane",
      profileId: "",
      runtimeId: "claude-code",
      title: "fix the flaky auth test",
      state: "idle",
      events: [],
      capabilities: null,
      permissions: null,
      info: null,
      paneId: "pane_1",
      ...over,
    };
  }

  it("shows no composer, because Tervin cannot type into a session it did not start", () => {
    useWorkspace.setState({ activeThreadId: "thr_pane", threads: { thr_pane: observed() } });
    const { container } = render(<ThreadPanel />);

    // The whole point: a disabled box would read as "not working yet" rather than
    // "type it in the pane".
    expect(container.querySelector("textarea")).toBeNull();
    expect(container.textContent).toContain("in a pane");
    expect(container.textContent).toContain("cannot send a prompt");
  });

  it("still has a composer for a Thread Tervin launched", () => {
    // The guard is `paneId`, so this is the assertion that keeps it from hiding the
    // composer for every Thread.
    useWorkspace.setState({
      activeThreadId: "thr_pane",
      threads: { thr_pane: observed({ paneId: null }) },
    });
    expect(render(<ThreadPanel />).container.querySelector("textarea")).not.toBeNull();
  });

  it("renders a pane Thread's timeline, including a tool call and a file change", () => {
    const event = (
      payload: { type: string } & Record<string, unknown>,
      summary: string,
    ): api.TervinEvent => ({
      id: `evt_${Math.random()}`,
      thread_id: "thr_pane",
      ts: new Date().toISOString(),
      agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "enhanced_cli" },
      project: "proj",
      cwd: "/proj",
      summary,
      raw: null,
      links: [{ pane_id: "pane_1" }],
      payload,
    });

    useWorkspace.setState({
      activeThreadId: "thr_pane",
      threads: {
        thr_pane: observed({
          events: [
            event({ type: "thread.started", tier: "enhanced_cli" }, "Claude Code is running in this pane"),
            event({ type: "user.prompted", text: "fix the flaky auth test" }, "fix the flaky auth test"),
            event(
              { type: "tool.requested", tool_use_id: "t1", tool_name: "Bash", input_summary: "Bash cargo test" },
              "Bash cargo test",
            ),
            // A result the transcript could not pair with its request: the ids are
            // empty on purpose, and the row must still render.
            event(
              { type: "tool.completed", tool_use_id: "", tool_name: "", is_error: false, output_summary: "ok" },
              "Tool finished",
            ),
            event(
              { type: "file.changed", change: { path: "/proj/src/auth.rs", kind: "modified" } },
              "Changed /proj/src/auth.rs",
            ),
          ],
        }),
      },
    });

    const { container } = render(<ThreadPanel />);
    expect(container.textContent).toContain("fix the flaky auth test");
    expect(container.textContent).toContain("Bash cargo test");
    expect(container.textContent).toContain("auth.rs");
  });

  it("offers no way to reveal a pane that no longer exists", () => {
    // The pane can close while the Thread stays on disk. A button that jumps nowhere
    // is worse than no button.
    useWorkspace.setState({
      activeThreadId: "thr_pane",
      threads: { thr_pane: observed({ paneId: "pane_gone" }) },
      tabs: [],
    });
    const { container } = render(<ThreadPanel />);
    expect(container.textContent).toContain("in a pane");
    expect(container.textContent).not.toContain("Show the pane");
  });
});

describe("session restore", () => {
  it("keeps the restore setting on by default", () => {
    // Losing the arrangement you built is the cost that keeps people running tmux under
    // a terminal that cannot do this, so the useful behaviour is the default.
    expect(DEFAULT_APPEARANCE.restoreSession).toBe(true);
  });

  it("saves nothing and clears what was saved when switched off", async () => {
    const saved: string[] = [];
    const retained: string[][] = [];
    // The backend calls are the observable behaviour here; the point of the test is that
    // turning the setting off *deletes*, rather than merely stopping future saves.
    vi.spyOn(api, "workspaceSave").mockImplementation(async (_id, _name, json) => {
      saved.push(json);
    });
    vi.spyOn(api, "scrollbackRetain").mockImplementation(async (keys) => {
      retained.push(keys);
      return 0;
    });

    useWorkspace.setState({
      appearance: { ...DEFAULT_APPEARANCE, restoreSession: false },
      // A window that has finished starting, which is what this test is about. See
      // `a_window_that_has_not_finished_starting_does_not_write_over_the_saved_session`
      // for the state where the flag is false and why nothing may be written in it.
      bootstrapped: true,
    });
    await useWorkspace.getState().saveSession(() => "output");

    // An empty layout, not a real one: restore is off.
    expect(saved).toEqual([""]);
    // And an empty retain list, which deletes every saved pane's output.
    expect(retained).toEqual([[]]);
  });

  it("keeps the output a restored pane has not read back yet", async () => {
    // The save that follows a restore runs before the pane has read its history — the
    // restore *is* a layout change, and the read happens a frame or two later. Retaining
    // only the new ids deleted the row the pane was about to read, so a restore that was
    // merely slow became a restore with nothing to show and no way back.
    const retained: string[][] = [];
    vi.spyOn(api, "workspaceSave").mockResolvedValue(undefined);
    vi.spyOn(api, "scrollbackSave").mockResolvedValue(undefined);
    vi.spyOn(api, "scrollbackRetain").mockImplementation(async (keys) => {
      retained.push(keys);
      return 0;
    });

    const pane = { ...stubPane(), restoreKey: "pane_from_the_last_run" };
    useWorkspace.setState({
      appearance: DEFAULT_APPEARANCE,
      // The restore has happened — that is the premise of the whole scenario — so
      // startup is over and this window may save.
      bootstrapped: true,
      panes: { [pane.id]: pane },
      tabs: [
        {
          id: "t1",
          title: "Shell",
          titlePinned: false,
          root: { type: "leaf", id: "n1", paneId: pane.id },
          activePaneId: pane.id,
          zoomedPaneId: null,
        },
      ],
      activeTabId: "t1",
    });
    await useWorkspace.getState().saveSession(() => "output");

    expect(retained).toHaveLength(1);
    expect(retained[0]).toContain(pane.id);
    expect(retained[0]).toContain("pane_from_the_last_run");
  });

  it("a_window_that_has_not_finished_starting_does_not_write_over_the_saved_session", async () => {
    // The race that lost a real session, as the two calls it comes down to.
    //
    // `App` debounces the session save 1200ms behind a change to the layout, and the
    // layout "changes" the moment the store initialises. Startup, meanwhile, loads the
    // appearance and waits on seven IPC refreshes before it reaches `restoreSession` — a
    // chain that on a debug build takes longer than the debounce. So the timer fired
    // against an empty store, `buildSnapshot` described a window with no tabs in it, and
    // that went to disk over the session the restore was two lines away from reading.
    // The restore then found nothing, `ensureFirstPane` opened one pane in the project
    // root, and the window said nothing was wrong because from where it stood nothing
    // was: the panes had been deleted by a save.
    //
    // Driven through the store rather than through a mounted `App` with fake timers,
    // because the claim is about `saveSession` and not about the debounce: the same
    // refusal has to hold for the `pagehide` flush, which has no timer at all.
    const written: string[] = [];
    vi.spyOn(api, "workspaceSave").mockImplementation(async (_id, _name, json) => {
      written.push(json);
    });
    vi.spyOn(api, "scrollbackRetain").mockResolvedValue(0);

    // Spelled out rather than inherited: this file's tests share one store, and the
    // state under test is the one a window is in before startup has finished.
    useWorkspace.setState({
      appearance: DEFAULT_APPEARANCE,
      tabs: [],
      panes: {},
      bootstrapped: false,
    });
    await useWorkspace.getState().saveSession(() => null);
    expect(written).toEqual([]);

    // And once startup has decided, the same call writes — otherwise this would pass on
    // a store that had simply stopped saving.
    const pane = stubPane();
    useWorkspace.setState({
      panes: { [pane.id]: pane },
      tabs: [
        {
          id: "t1",
          title: "Shell",
          titlePinned: false,
          root: { type: "leaf", id: "n1", paneId: pane.id },
          activePaneId: pane.id,
          zoomedPaneId: null,
        },
      ],
      activeTabId: "t1",
    });
    useWorkspace.getState().markBootstrapped();
    await useWorkspace.getState().saveSession(() => null);

    expect(written).toHaveLength(1);
    expect(JSON.parse(written[0]!).panes.map((p: { id: string }) => p.id)).toEqual([pane.id]);
  });

  it("does not restore a second time into a window that has started", async () => {
    // The startup effect can run twice in development. Restoring on the second run
    // would duplicate every tab.
    const load = vi.spyOn(api, "workspaceLoad").mockResolvedValue(null);
    useWorkspace.setState({
      appearance: DEFAULT_APPEARANCE,
      bootstrapped: true,
      tabs: [
        {
          id: "t1",
          title: "existing",
          titlePinned: false,
          root: null,
          activePaneId: null,
          zoomedPaneId: null,
        },
      ],
    });
    expect(await useWorkspace.getState().restoreSession(() => stubPane())).toBe(false);
    expect(load).not.toHaveBeenCalled();
    // The tests after this one restore into a window that has not.
    useWorkspace.setState({ bootstrapped: false });
  });

  it("reports false when there is nothing saved, so the caller opens a fresh pane", async () => {
    vi.spyOn(api, "workspaceLoad").mockResolvedValue(null);
    useWorkspace.setState({ appearance: DEFAULT_APPEARANCE, tabs: [] });
    expect(await useWorkspace.getState().restoreSession(() => stubPane())).toBe(false);
  });

  it("reports false when the saved session cannot be read, rather than throwing", async () => {
    // A failed read on launch must not stop the app opening.
    vi.spyOn(api, "workspaceLoad").mockRejectedValue(new Error("database is locked"));
    useWorkspace.setState({ appearance: DEFAULT_APPEARANCE, tabs: [] });
    await expect(useWorkspace.getState().restoreSession(() => stubPane())).resolves.toBe(false);
    // This file shares one store, and a session left unread stops every save after it.
    useWorkspace.setState({ sessionUnread: false });
  });
});

describe("ConnectionsPanel reachability", () => {
  function withHost(over: Record<string, unknown> = {}) {
    useWorkspace.setState({
      connections: {
        shells: [],
        ssh_hosts: [
          {
            alias: "build-box",
            hostname: "10.0.0.4",
            user: "dev",
            port: 22,
            identity_file: null,
            proxy_jump: null,
            proxy_command: null,
            forward_agent: null,
            request_tty: null,
            source_file: "~/.ssh/config",
            is_pattern: false,
            ...over,
          },
        ],
        ssh_warnings: [],
        multiplexers: [],
        wsl: [],
        tmux_control_mode: { level: "unknown" },
      },
    });
  }

  it("does not probe anything until asked", async () => {
    // A config can name a hundred machines. Probing on open would be a port scan of the
    // user's own infrastructure.
    const probe = vi.spyOn(api, "sshProbe").mockResolvedValue({ state: "timeout" });
    withHost();
    render(<ConnectionsPanel />);
    await new Promise((r) => setTimeout(r, 30));
    expect(probe).not.toHaveBeenCalled();
  });

  it("says a key is not loaded, which is the whole point of checking", async () => {
    // Knowing a connection is about to ask for a passphrase, before it asks.
    vi.spyOn(api, "sshKeyStatus").mockResolvedValue([
      ["build-box", { status: "not_loaded", path: "~/.ssh/id_ed25519" }],
    ]);
    withHost();
    const { container } = render(<ConnectionsPanel />);
    await new Promise((r) => setTimeout(r, 30));
    expect(container.textContent).toContain("key not loaded");
  });

  it("says nothing when the key is loaded", async () => {
    // A row decorated with "fine" for every host is noise that hides the one that is not.
    vi.spyOn(api, "sshKeyStatus").mockResolvedValue([
      ["build-box", { status: "loaded", comment: "me@laptop" }],
    ]);
    withHost();
    const { container } = render(<ConnectionsPanel />);
    await new Promise((r) => setTimeout(r, 30));
    expect(container.textContent).not.toContain("key not loaded");
  });

  it("does not call an uncheckable key a missing one", async () => {
    // The key may well be in the agent; saying otherwise sends someone looking for a
    // problem that is not there.
    vi.spyOn(api, "sshKeyStatus").mockResolvedValue([
      [
        "build-box",
        { status: "cannot_fingerprint", path: "~/.ssh/id", reason: "not there" },
      ],
    ]);
    withHost();
    const { container } = render(<ConnectionsPanel />);
    await new Promise((r) => setTimeout(r, 30));
    expect(container.textContent).toContain("not checkable");
    expect(container.textContent).not.toContain("key not loaded");
  });

  it("labels a connect time as a connect time, never as latency", async () => {
    // The whole reason this feature is shaped the way it is. SSH reports no round-trip
    // time, so a number called "latency" would be a measurement of something else.
    vi.spyOn(api, "sshProbe").mockResolvedValue({ state: "open", connect_ms: 42 });
    withHost();
    const { container } = render(<ConnectionsPanel />);

    const check = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "check",
    )!;
    check.click();
    await new Promise((r) => setTimeout(r, 30));

    expect(container.textContent).toContain("42 ms to connect");
    expect(container.textContent?.toLowerCase()).not.toContain("latency");
    expect(container.textContent?.toLowerCase()).not.toContain("ping");
  });

  it("shows an already-open connection without a number", async () => {
    // Known rather than inferred, so attaching a millisecond figure would imply a
    // measurement that never happened.
    vi.spyOn(api, "sshProbe").mockResolvedValue({ state: "multiplexed" });
    withHost();
    const { container } = render(<ConnectionsPanel />);
    [...container.querySelectorAll("button")].find((b) => b.textContent === "check")!.click();
    await new Promise((r) => setTimeout(r, 30));

    expect(container.textContent).toContain("connected");
    expect(container.textContent).not.toContain("ms");
  });

  it("says a jumped host is not checkable rather than calling it unreachable", async () => {
    // The case a naive implementation gets confidently wrong: the address may only be
    // routable from the jump host.
    vi.spyOn(api, "sshProbe").mockResolvedValue({
      state: "skipped",
      reason: "reached through bastion, so it cannot be probed directly",
    });
    withHost({ proxy_jump: "bastion" });
    const { container } = render(<ConnectionsPanel />);
    [...container.querySelectorAll("button")].find((b) => b.textContent === "check")!.click();
    await new Promise((r) => setTimeout(r, 30));

    expect(container.textContent).toContain("not checkable");
    expect(container.textContent?.toLowerCase()).not.toContain("unreachable");
  });
});

// Both pickers draw on the stock Dialog, which portals out of the render container, so
// they are read off the document body.
describe("SavedCommands", () => {
  function view(over: Partial<api.SavedCommandView> = {}): api.SavedCommandView {
    return {
      id: "sc_1",
      name: "deploy",
      template: "deploy {{env:staging}} --service {{service}}",
      description: "Ship a service",
      uses: 3,
      parameters: [
        { name: "env", default: "staging" },
        { name: "service", default: null },
      ],
      extension: null,
      ...over,
    };
  }

  it("explains what a saved command is when there are none", async () => {
    vi.spyOn(api, "savedCommands").mockResolvedValue([]);
    render(<SavedCommands />);
    await new Promise((r) => setTimeout(r, 20));
    expect(document.body.textContent).toContain("Nothing saved yet");
    expect(document.body.textContent).toContain("{{env:staging}}");
  });

  it("says how many parts a command needs filled", async () => {
    vi.spyOn(api, "savedCommands").mockResolvedValue([view()]);
    render(<SavedCommands />);
    await new Promise((r) => setTimeout(r, 20));
    expect(document.body.textContent).toContain("2 to fill");
  });

  it("a_command_from_an_extension_names_it_and_is_not_forgotten_one_at_a_time", async () => {
    vi.spyOn(api, "savedCommands").mockResolvedValue([
      view(),
      view({ id: "extension:dev.ops/0", name: "logs", extension: "dev.ops" }),
    ]);
    render(<SavedCommands />);
    await waitFor(() => expect(document.body.textContent).toContain("from dev.ops"));
    expect(document.querySelectorAll('[title="Forget this command"]')).toHaveLength(1);
    // Still named on the screen that fills it in.
    (document.querySelectorAll('[data-testid="saved-commands-result"]')[1] as HTMLElement).click();
    await waitFor(() => expect(document.body.textContent).toContain("This is what will be typed"));
    expect(document.body.textContent).toContain("from dev.ops");
  });

  it("the_preview_fills_a_hole_written_with_spaces_as_the_host_does", async () => {
    vi.spyOn(api, "savedCommands").mockResolvedValue([
      view({ template: "echo {{ env }} {{ env : dev }} ${HOME}", parameters: [{ name: "env", default: null }] }),
    ]);
    const { findByTestId } = render(<SavedCommands />);
    fireEvent.click(await findByTestId("saved-commands-result"));
    fireEvent.change(await findByTestId("saved-command-value-env"), { target: { value: "staging" } });
    expect(document.querySelector("pre")!.textContent).toBe("echo staging staging ${HOME}");
  });

  it("states that Enter sends no Return and that the shell's key bindings apply", async () => {
    // A saved command is often the destructive kind, so what Enter sends has to be explicit,
    // and no more than that: the text is typed as if by hand (pane-and-file-writes review
    // round 4), so a person's own binding of a printable key still acts on it.
    vi.spyOn(api, "savedCommands").mockResolvedValue([view()]);
    render(<SavedCommands />);
    await new Promise((r) => setTimeout(r, 20));
    expect(document.body.textContent).toContain("No Return is sent with it; your shell’s key bindings apply.");
    expect(document.body.textContent).not.toContain("does not run");
  });

  it("shows the filled-in line and warns about anything left blank", async () => {
    vi.spyOn(api, "savedCommands").mockResolvedValue([view()]);
    render(<SavedCommands />);
    await new Promise((r) => setTimeout(r, 20));

    const row = document.querySelector('[data-testid="saved-commands-result"]') as HTMLElement;
    row.click();
    await new Promise((r) => setTimeout(r, 20));

    // The default is prefilled; `service` is not, so its hole stays visible rather than
    // being emptied. An argument silently missing changes what a command does.
    expect(document.body.textContent).toContain("deploy staging --service {{service}}");
    expect(document.body.textContent).toContain("not filled in");
  });
});

describe("CommandHistory", () => {
  function hit(over: Partial<api.CommandSuggestion> = {}): api.CommandSuggestion {
    return {
      command: "cargo test --workspace",
      uses: 12,
      age_hours: 3,
      failed_last_time: false,
      ...over,
    };
  }

  it("says when a command failed the last time it ran", async () => {
    // The one thing a shell's Ctrl-R cannot tell you, and the thing most worth knowing
    // before pressing Enter on something from a week ago.
    vi.spyOn(api, "commandHistory").mockResolvedValue([
      hit({ command: "cargo test", failed_last_time: true }),
    ]);
    render(<CommandHistory />);
    await waitFor(() => expect(document.body.textContent).toContain("failed last time"));
  });

  it("draws_each_line_of_a_command_and_counts_the_ones_it_leaves_out", async () => {
    vi.spyOn(api, "commandHistory").mockResolvedValue([
      hit({ command: "git add .\ngit commit" }),
      hit({ command: "a\nb\nc\nd" }),
    ]);
    render(<CommandHistory />);
    await waitFor(() => expect(document.body.textContent).toContain("git add ."));
    const lines = [...document.querySelectorAll('[data-testid="command-history-result"] > span:first-child')];
    expect(lines.map((el) => el.textContent)).toEqual(["git add .\ngit commit", "a\nb\nc\n… 1 more line"]);
    // `pre`, or the browser folds the line break back into a space.
    expect(lines[0]!.className).toContain("whitespace-pre");
  });

  it("says nothing about a command that succeeded", async () => {
    vi.spyOn(api, "commandHistory").mockResolvedValue([hit()]);
    render(<CommandHistory />);
    await waitFor(() => expect(document.body.textContent).toContain("cargo test --workspace"));
    expect(document.body.textContent).not.toContain("failed last time");
  });

  it("states that Enter sends no Return and that the shell's key bindings apply", async () => {
    // Reusing a command from history is exactly when you want to glance at it: it may name
    // a branch that no longer exists.
    vi.spyOn(api, "commandHistory").mockResolvedValue([hit()]);
    render(<CommandHistory />);
    await new Promise((r) => setTimeout(r, 150));
    expect(document.body.textContent).toContain("No Return is sent with it; your shell’s key bindings apply.");
    expect(document.body.textContent).not.toContain("does not run");
  });

  it("explains that history fills up by use rather than showing a blank panel", async () => {
    vi.spyOn(api, "commandHistory").mockResolvedValue([]);
    render(<CommandHistory />);
    await new Promise((r) => setTimeout(r, 150));
    expect(document.body.textContent).toContain("as you run them");
  });

  it("searches every project by default, since that is the point", async () => {
    // A shell's history is one machine and one session's ancestry. The reason this beats it
    // is "that command from the other repo", so the default must not be scoped.
    const spy = vi.spyOn(api, "commandHistory").mockResolvedValue([hit()]);
    useWorkspace.setState({
      environment: {
        shell: "/bin/zsh",
        integration: [],
        aliases: {
          aliases: {},
          functions: [],
          global_aliases: {},
          shell: "/bin/zsh",
          notes: [],
          enumerated: true,
        },
        project_root: "/Users/dev/Projects/tervin",
        project_key: "/Users/dev/Projects/tervin",
        home: "/Users/dev",
        notices: [],
        // A zsh has a driver, so there is no completion degradation to state. Null is
        // "there is a driver", never "completion works" — the second is only knowable
        // once a shell has actually been asked.
        completion: null,
        supervisor: { kind: "window", socket: null, reason: "No daemon was asked for.", lost: null },
        version: "0.1.0",
      },
    });
    render(<CommandHistory />);
    await new Promise((r) => setTimeout(r, 150));
    expect(spy).toHaveBeenCalledWith("", null, 60);
  });
});

describe("GitPanel", () => {
  it("renders with no repository", () => {
    // The state outside a git working tree, which is where a panel that assumes a repo
    // throws on its first read.
    expect(() => render(<GitPanel />)).not.toThrow();
  });

  it("renders a mid-rebase repo with a conflict and a detached HEAD", () => {
    // The combination that matters: during a rebase there is no branch name, HEAD is
    // detached, and a conflicted file is in neither the index nor the worktree stage.
    useWorkspace.setState({
      gitStatus: {
        root: "/Users/dev/proj",
        branch: null,
        head_sha: "4f2a91c",
        detached: true,
        upstream: null,
        ahead: 0,
        behind: 0,
        dirty: true,
        operation_in_progress: "rebase",
        files: [
          {
            path: "src/auth.rs",
            original_path: null,
            stage: "conflicted",
            index_change: null,
            worktree_change: null,
          },
          {
            path: "src/new.rs",
            original_path: null,
            stage: "untracked",
            index_change: null,
            worktree_change: "added",
          },
          {
            path: "src/moved.rs",
            original_path: "src/old.rs",
            stage: "both",
            index_change: "renamed",
            worktree_change: "modified",
          },
        ],
      },
    });
    const { container } = render(<GitPanel />);
    // A rebase in progress changes what committing means, so it has to be stated.
    expect(container.textContent).toContain("rebase");
    expect(container.textContent).toContain("src/auth.rs");
  });

  it("names_the_repository_its_rows_came_from_with_every_stage", () => {
    const stage = vi.spyOn(api, "gitStage").mockResolvedValue();
    const unstage = vi.spyOn(api, "gitUnstage").mockResolvedValue();
    const file = { path: "src/main.rs", original_path: null, stage: "both", index_change: "modified", worktree_change: "modified" } as const;
    const renamed = { path: "new.txt", original_path: "old.txt", stage: "staged", index_change: "renamed", worktree_change: null } as const;
    useWorkspace.setState({
      gitStatus: {
        root: "/Users/dev/proj", branch: "main", head_sha: "abc1234", detached: false, upstream: null,
        ahead: 0, behind: 0, dirty: true, operation_in_progress: null, files: [file, renamed],
      },
    });
    render(<GitPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Stage all" }));
    fireEvent.click(screen.getByRole("button", { name: "Unstage all" }));
    expect(stage).toHaveBeenCalledWith("/Users/dev/proj", ["src/main.rs"]);
    expect(unstage).toHaveBeenCalledWith("/Users/dev/proj", ["src/main.rs", "old.txt", "new.txt"]);
  });

  it("renders a clean repo that has diverged from its upstream", () => {
    useWorkspace.setState({
      gitStatus: {
        root: "/Users/dev/proj",
        branch: "main",
        head_sha: "abc1234",
        detached: false,
        upstream: "origin/main",
        ahead: 2,
        behind: 3,
        dirty: false,
        operation_in_progress: null,
        files: [],
      },
    });
    const { container } = render(<GitPanel />);
    expect(container.textContent).toContain("main");
  });
});

describe("ConnectionsPanel", () => {
  it("renders before the connection scan has returned", () => {
    // It mounts and *then* scans, so the null state is what a user sees first.
    expect(() => render(<ConnectionsPanel />)).not.toThrow();
  });

  it("renders hosts, sessions, and devices, including an unusable SSH pattern", () => {
    useWorkspace.setState({
      connections: {
        shells: [
          {
            id: "zsh",
            name: "zsh",
            program: "/bin/zsh",
            args: ["-l"],
            env: [],
            cwd: null,
            integration: { level: "observed", note: "Prompt boundaries, the exact command." },
          },
        ],
        // A `Host *.internal` entry is not connectable — every field but the alias is
        // null, and it must render as such rather than as a host you can click.
        ssh_hosts: [
          {
            alias: "*.internal",
            hostname: null,
            user: null,
            port: null,
            identity_file: null,
            proxy_jump: null,
            proxy_command: null,
            forward_agent: null,
            request_tty: null,
            source_file: "~/.ssh/config",
            is_pattern: true,
          },
          {
            alias: "build-box",
            hostname: "10.0.0.4",
            user: "dev",
            port: 2222,
            identity_file: "~/.ssh/id_ed25519",
            proxy_jump: "bastion",
            proxy_command: null,
            forward_agent: true,
            request_tty: "force",
            source_file: "~/.ssh/config",
            is_pattern: false,
          },
        ],
        ssh_warnings: ["Ignored an Include that resolved outside ~/.ssh"],
        multiplexers: [
          { program: "tmux", name: "work", detail: "3 windows", attached: true },
        ],
        wsl: [],
        tmux_control_mode: { level: "unknown" },
      },
    });
    const { container } = render(<ConnectionsPanel />);
    expect(container.textContent).toContain("build-box");
    expect(container.textContent).toContain("work");
    // A warning about a config it could not fully read must not be swallowed.
    expect(container.textContent).toContain("Include");
  });

  it("shows a partly-integrated shell's own note rather than a fixed sentence", () => {
    // The claim the old boolean could not make. nushell reports prompt
    // boundaries, exit status and working directory and is missing only the git
    // branch, and the panel has to be able to say exactly that — the note is
    // written by the backend that observed it, so the panel must not paraphrase.
    const note =
      "Blocks form live, with the exact command, exit status and working directory. " +
      "Git branch is not reported.";
    useWorkspace.setState({
      connections: {
        shells: [
          {
            id: "nu",
            name: "nushell",
            program: "/opt/homebrew/bin/nu",
            args: [],
            env: [],
            cwd: null,
            integration: { level: "partial", note },
          },
        ],
        ssh_hosts: [],
        ssh_warnings: [],
        multiplexers: [],
        wsl: [],
        tmux_control_mode: { level: "unknown" },
      },
    });
    const { container } = render(<ConnectionsPanel />);

    const chip = container.querySelector('[data-slot="badge"]');
    expect(chip).not.toBeNull();
    // Verbatim, not summarised.
    expect(chip?.getAttribute("title")).toBe(note);
    // And it must not be the answer given to a shell Tervin cannot read at all.
    expect(chip?.textContent).not.toContain("no Blocks");
  });

  it("says nothing at all about a shell whose integration was observed working", () => {
    // A chip on every row is how the one row that needs attention gets lost.
    useWorkspace.setState({
      connections: {
        shells: [
          {
            id: "zsh",
            name: "zsh",
            program: "/bin/zsh",
            args: ["-l"],
            env: [],
            cwd: null,
            integration: { level: "observed", note: "Everything a Block is made of." },
          },
        ],
        ssh_hosts: [],
        ssh_warnings: [],
        multiplexers: [],
        wsl: [],
        tmux_control_mode: { level: "unknown" },
      },
    });
    const { container } = render(<ConnectionsPanel />);
    expect(container.textContent).toContain("zsh");
    expect(container.querySelector('[data-slot="badge"]')).toBeNull();
  });
});

describe("ProjectInstructions", () => {
  /** Discovery output, with every field overridable so a test can make it awkward. */
  function found(
    over: Partial<api.ProjectInstructions> = {},
  ): api.ProjectInstructions {
    return {
      project_root: "~/Projects/thing",
      discovered: {
        files: [
          {
            path: "/p/AGENTS.md",
            kind: "agents",
            scope: { scope: "project_root" },
            bytes: 16078,
          },
          {
            path: "/p/.cursorrules",
            kind: "cursor_rules",
            scope: { scope: "project_root" },
            bytes: 512,
          },
        ],
        mcp: [],
        truncated: false,
      },
      adoptable: [],
      ...over,
    };
  }

  it("says which files the chosen runtime obeys and which it ignores", async () => {
    vi.spyOn(api, "projectInstructions").mockResolvedValue(found());
    const { findByText, getAllByText } = render(<ProjectInstructions />);

    // Claude Code is the default when no Thread is running.
    expect(await findByText("AGENTS.md")).toBeTruthy();
    expect(getAllByText("in force").length).toBe(1);
    // The Cursor rules file is present but not read, and saying so is the point.
    expect(getAllByText("not read").length).toBe(1);
  });

  it("renders a nested file with the directory it governs, not just its name", async () => {
    // Three nested CLAUDE.md files would otherwise be three identical rows.
    vi.spyOn(api, "projectInstructions").mockResolvedValue(
      found({
        discovered: {
          files: [
            {
              path: "/p/crates/engine/CLAUDE.md",
              kind: "claude_md",
              scope: { scope: "nested", relative_dir: "crates/engine" },
              bytes: 900,
            },
          ],
          mcp: [],
          truncated: false,
        },
      }),
    );
    const { findByText } = render(<ProjectInstructions />);
    expect(await findByText(/crates\/engine/)).toBeTruthy();
  });

  it("reports an unparseable MCP config rather than hiding it", async () => {
    // A runtime that silently ignores its own broken config leaves a user with
    // nothing to go on, which is the whole reason the error is carried through.
    vi.spyOn(api, "projectInstructions").mockResolvedValue(
      found({
        discovered: {
          files: [],
          mcp: [
            {
              path: "/p/.mcp.json",
              kind: "project_mcp_json",
              servers: [],
              error: "not valid JSON: expected value at line 1 column 3",
            },
          ],
          truncated: false,
        },
      }),
    );
    const { findByText } = render(<ProjectInstructions />);
    expect(await findByText(/could not be parsed/)).toBeTruthy();
  });

  it("does not present a capped search as a complete list", async () => {
    vi.spyOn(api, "projectInstructions").mockResolvedValue(
      found({ discovered: { files: [], mcp: [], truncated: true } }),
    );
    const { findByText } = render(<ProjectInstructions />);
    expect(await findByText(/capped/)).toBeTruthy();
  });

  it("says an adoption would replace a server Tervin already has", async () => {
    vi.spyOn(api, "projectInstructions").mockResolvedValue(
      found({
        adoptable: [
          { name: "github", source: "/p/.mcp.json (the .mcp.json convention)", conflicts: true },
          { name: "sentry", source: "/p/.mcp.json (the .mcp.json convention)", conflicts: false },
        ],
      }),
    );
    const { findByText, queryByText } = render(<ProjectInstructions />);
    expect(await findByText(/already has this name/)).toBeTruthy();
    // And does not say it about the one that is genuinely new.
    expect(queryByText("sentry")).toBeTruthy();
  });

  it("explains itself rather than throwing when the project cannot be read", async () => {
    vi.spyOn(api, "projectInstructions").mockRejectedValue(
      new Error("permission denied"),
    );
    const { findByText } = render(<ProjectInstructions />);
    expect(await findByText(/permission denied/)).toBeTruthy();
  });

  it("renders an empty project without claiming anything was found", async () => {
    vi.spyOn(api, "projectInstructions").mockResolvedValue(
      found({ discovered: { files: [], mcp: [], truncated: false } }),
    );
    const { findByText } = render(<ProjectInstructions />);
    expect(await findByText(/No instruction files here/)).toBeTruthy();
  });
});

describe("a timeline with a repeating event", () => {
  /**
   * The case this exists for: a broken hook fires once per tool call, so the real
   * timeline held 106 byte-identical lines. The information in the hundredth repeat
   * is the count, not the text.
   */
  function repeatingThread(): ThreadView {
    const base: ThreadView = {
      id: "thr_repeat",
      profileId: "p1",
      runtimeId: "claude-code",
      title: "a thread whose hook keeps failing",
      state: "executing",
      events: [],
      capabilities: null,
      permissions: null,
      info: null,
      paneId: null,
    };
    const events = [];
    for (let i = 0; i < 30; i++) {
      events.push({
        id: `e${i}`,
        thread_id: base.id,
        ts: new Date(Date.now() + i * 10).toISOString(),
        summary: "PreToolUse:Bash failed (exit 1) — Tervin hook: Tervin did not answer within 5s.",
        payload: { type: "tool.failed" },
      });
    }
    // One different event in the middle, so the run must break rather than swallow it.
    events.splice(15, 0, {
      id: "different",
      thread_id: base.id,
      ts: new Date().toISOString(),
      summary: "cargo test --workspace",
      payload: { type: "command.completed" },
    });
    return { ...base, events: events as unknown as ThreadView["events"] };
  }

  it("collapses a run into one row with a count instead of 30 identical lines", async () => {
    const t = repeatingThread();
    useWorkspace.setState({ threads: { [t.id]: t }, activeThreadId: t.id });
    const { findAllByText, queryAllByText } = render(<ThreadPanel />);

    // Two runs of 15, split by the interleaved event, so two count chips.
    const chips = await findAllByText(/^×15$/);
    expect(chips.length).toBe(2);

    // And the identical line is rendered twice, not thirty times.
    const lines = queryAllByText(/did not answer within 5s/);
    expect(lines.length).toBe(2);
  });

  it("keeps the event that interrupted the run", async () => {
    // Collapsing must never drop an event: only consecutive identical ones merge.
    const t = repeatingThread();
    useWorkspace.setState({ threads: { [t.id]: t }, activeThreadId: t.id });
    const { findByText } = render(<ThreadPanel />);
    expect(await findByText("cargo test --workspace")).toBeTruthy();
  });
});

describe("agent profiles in Settings", () => {
  /** A profile as the backend sends one for an adopted `ANTHROPIC_API_KEY=… claude` alias. */
  function keyed(over: Partial<api.AgentProfile> = {}): api.AgentProfile {
    return {
      id: "claude-work",
      name: "Claude · Work",
      runtime_id: "claude-code",
      binary: "claude",
      args: [],
      env: { CLAUDE_CONFIG_DIR: "~/.claude" },
      secrets_from_env: ["ANTHROPIC_API_KEY"],
      model: null,
      permission_mode: null,
      badge: "work",
      sensitive: true,
      ...over,
    };
  }

  function overview(profiles: api.AgentProfile[]): api.AgentsOverview {
    return {
      profiles,
      default_profile: profiles[0]?.id ?? null,
      launch_options: {},
      tiers: {}, model_selection: {},
      profiles_path: "~/.config/tervin/agents.toml",
      mcp_path: "~/.config/tervin/mcp.json",
    };
  }

  /** Open Settings on the Agents section, the way a user reaches it. */
  function agentsSection(profiles: api.AgentProfile[]) {
    vi.spyOn(api, "projectInstructions").mockResolvedValue({
      project_root: "~/Projects/thing",
      discovered: { files: [], mcp: [], truncated: false },
      adoptable: [],
    });
    useWorkspace.setState({ agents: overview(profiles) });
    const view = render(<SettingsSurface />);
    // Two presses: the agents' profiles are none of the design's eight sections, so they
    // are a group under Advanced.
    fireEvent.click(view.getByTestId("settings-nav-agents"));
    return view;
  }

  it("names the variable a secret comes from and prints no value for it", () => {
    // The row used to print `k=v` for every entry in `env`, which is where an
    // adopted alias put a live API key. The name is the whole content now: there
    // is no value on this side to print, and saying where it comes from is what
    // stops the row reading as though the variable were unset.
    const { container } = agentsSection([keyed()]);

    expect(container.textContent).toContain("ANTHROPIC_API_KEY=<from environment>");
    expect(container.textContent).toContain("CLAUDE_CONFIG_DIR=~/.claude");
    expect(container.textContent).toContain("Tervin does not store its value");
    // A settings variable is still shown with its value; only the secret is not.
    expect(container.textContent).not.toContain("ANTHROPIC_API_KEY=sk");
  });

  it("says the endpoint's address is written down and asks for a variable, not a key", async () => {
    // The form used to say the opposite, truthfully: nothing was persisted, so both
    // fields had to be typed again after a restart. Now the address is written to
    // agents.toml and the key field collects the *name* of an environment variable,
    // so the copy has to make both of those explicit — a form that says "your key is
    // saved here" would be claiming a secret store Tervin deliberately does not have.
    //
    // Under Model providers' Local row since spec 009 T018, with the endpoints.
    vi.spyOn(api, "providersStatus").mockResolvedValue({
      rows: [
        {
          provider: "local",
          name: "Local",
          runtimes: [],
          variable: null,
          cli: null,
          tests: [],
          endpoints: [],
        },
      ],
      own_configuration: [],
      discovered_at: null,
    });
    useWorkspace.setState({ agents: overview([keyed({ secrets_from_env: [] })]) });
    const view = render(<SettingsSurface />);
    fireEvent.click(view.getByTestId("settings-nav-providers"));
    await view.findByTestId("provider-row-local");
    const { container } = view;

    expect(container.textContent).toContain("written to agents.toml");
    expect(container.textContent).toContain("survives a restart");
    expect(container.textContent).toContain("the name of an environment variable, not a");
    expect(container.textContent).toContain("never written to disk");
    // The masked field is the claim in widget form: it says a secret is being taken
    // in and kept. Nothing typed into this form is a credential any more.
    expect(container.querySelector('input[type="password"]')).toBeNull();
    expect(
      container.querySelector<HTMLInputElement>('input[placeholder="OPENAI_API_KEY"]'),
    ).not.toBeNull();
  });

  it("says nothing about the environment for profiles that name no secret", () => {
    // Copy describing a mechanism that is not in play reads as a warning about
    // nothing, and teaches the reader to skip the line that will matter later.
    const { container } = agentsSection([
      keyed({ id: "claude-personal", name: "Claude · Personal", secrets_from_env: [] }),
    ]);
    expect(container.textContent).toContain("CLAUDE_CONFIG_DIR=~/.claude");
    expect(container.textContent).not.toContain("from environment");
    expect(container.textContent).not.toContain("Tervin does not store its value");
  });
});

describe("clipboard permissions in Settings", () => {
  /**
   * Open Settings on the Tervin Rules section, the way a user reaches it.
   *
   * Two presses since the rail became five pages: Agents is the rail row, and Tervin Rules
   * opens from a row on that page. By its `data-testid` rather than by its accessible
   * name, because the control that opens a section inside a page is named "Show <section>"
   * — the section's name is on the row, not on the button.
   */
  function rulesSection() {
    vi.spyOn(api, "rulesList").mockResolvedValue([]);
    vi.spyOn(api, "auditRecent").mockResolvedValue([]);
    const view = render(<SettingsSurface />);
    // One press. Tervin Rules is the body of Policy now rather than a row filed under
    // another section: what an agent may run is the question the section is named for.
    return view;
  }

  it("offers Ask and Deny, and refuses to offer a blanket Allow", () => {
    // The absence is the feature. An Allow here would cover every pane and every host
    // at once, including the remote one OSC 52 most often arrives from — which is the
    // situation the question exists for. The hint has to say that, or the missing
    // option reads as an oversight somebody will helpfully add.
    const { container } = rulesSection();

    expect(container.textContent).toContain("Ask each time");
    expect(container.textContent).toContain("Deny, and say so");
    expect(container.textContent).toContain("There is deliberately no Allow here");
    expect(
      [...container.querySelectorAll("button")].some((b) => b.textContent === "Allow"),
    ).toBe(false);
  });

  it("asks each time until told otherwise", () => {
    expect(DEFAULT_APPEARANCE.clipboardWrites).toBe("ask");
  });

  it("lists a remembered host and takes the standing permission back", () => {
    // Without this control, "Always allow from …" is a permanent grant with no way out
    // — the dead-end control DESIGN.md rejects, in the one place where the dead end is
    // a permission rather than a preference.
    useWorkspace.setState({ clipboardAllowedHosts: ["build-server-07"] });
    const { container, getByRole } = rulesSection();

    expect(container.textContent).toContain("build-server-07");
    fireEvent.click(getByRole("button", { name: "Forget" }));

    expect(useWorkspace.getState().clipboardAllowedHosts).toEqual([]);
    expect(container.textContent).not.toContain("build-server-07");
  });

  it("says what the empty list would hold rather than showing an empty box", () => {
    useWorkspace.setState({ clipboardAllowedHosts: [] });
    const { container } = rulesSection();
    expect(container.textContent).toContain("No host is allowed without asking");
  });
});

describe("the completion menu's three ways of having nothing", () => {
  /** Mount the menu on a line, with the backend standing by to answer. */
  function menuFor(subject: CompletionSubject) {
    return render(<CompletionMenu subject={subject} />);
  }

  it("shows_a_partial_shells_note_verbatim_rather_than_an_empty_list", async () => {
    // The reason `shell_complete` returns `ShellCompletions` and not an array. A stock
    // macOS bash is driven successfully and has nothing registered for `git`, which is
    // not the same fact as `git` having no subcommands — and a menu reading only
    // `candidates` would draw the two identically.
    const note =
      "bash has nothing registered for 'git', and no bash-completion install was " +
      "found beside any directory on PATH.";
    vi.spyOn(api, "shellComplete").mockResolvedValue({
      candidates: [],
      support: { level: "partial", note },
      help_program: null, options: [],
    });

    const { container } = menuFor({ paneId: "pane_1", line: "git checkout ", cwd: "/proj" });

    await waitFor(() =>
      expect(container.querySelector('[data-testid="completion-empty"]')?.textContent).toBe(
        note,
      ),
    );
  });

  it("a_request_that_failed_is_never_reported_as_the_shells_own_answer", async () => {
    // A timeout is not an answer, and reporting it as one would tell a user their shell
    // has no completions on the strength of a busy machine.
    vi.spyOn(api, "shellComplete").mockRejectedValue({
      code: "completion_timeout",
      message: "the shell did not answer in time",
    });

    const { container } = menuFor({ paneId: "pane_1", line: "git commit -", cwd: "/proj" });

    await waitFor(() =>
      expect(container.querySelector('[data-testid="completion-empty"]')?.textContent).toContain(
        "could not complete this line: the shell did not answer in time",
      ),
    );
  });

  it("a_reply_the_driver_could_not_read_does_not_claim_the_shell_was_never_asked", async () => {
    // The failure `completion_unreadable` exists for: zsh ran, zsh answered, and the
    // driver lost the answer. The two sentences it must not produce are "your shell
    // offered nothing" — which it did not observe — and "your shell was not asked",
    // which is false. The reason from Rust is shown verbatim because it is the only
    // place the distinction is stated.
    vi.spyOn(api, "shellComplete").mockRejectedValue({
      code: "completion_unreadable",
      message:
        "zsh answered, and the marker its completion widget prints before it completes " +
        "was not in the reply, so there is no way to tell the answer from the echo of " +
        "the line.",
    });

    const { container } = menuFor({ paneId: "pane_1", line: "git commit -", cwd: "/proj" });

    await waitFor(() => {
      const shown = container.querySelector('[data-testid="completion-empty"]')?.textContent ?? "";
      expect(shown).toContain("zsh answered");
      expect(shown).not.toContain("not asked");
      expect(shown).not.toContain("offered nothing");
    });
  });

  it("does_not_blame_the_line_when_the_shell_it_resolved_was_gone_before_it_ran", async () => {
    // `completion_unsupported` is the one code of the four that describes the shell
    // rather than the attempt. `completion_shell` found a zsh and `zsh_completions`
    // could not find the same binary a moment later, which takes a search path that
    // changed underneath the two calls — so nothing about the line failed, and
    // "Tervin could not complete this line" would send the user to look at what they
    // typed. The reason, which ends by naming what still completes, is the whole of
    // what is shown.
    //
    // The case this is *not* is the one below: a shell there is no driver for never
    // produces this code at all.
    vi.spyOn(api, "shellComplete").mockRejectedValue({
      code: "completion_unsupported",
      message:
        "no zsh was found on the search path or in $SHELL. Path and command history " +
        "still complete.",
    });

    const { container } = menuFor({ paneId: "pane_1", line: "git commit -", cwd: "/proj" });

    await waitFor(() => {
      const shown = container.querySelector('[data-testid="completion-empty"]')?.textContent ?? "";
      expect(shown).toContain("no zsh was found");
      expect(shown).toContain("Path and command history still complete");
      expect(shown).not.toContain("could not complete this line");
    });
  });

  it("says_a_shell_with_no_driver_was_never_asked_rather_than_that_the_line_failed", async () => {
    // The case a nushell or PowerShell user actually hits, and it arrives as a
    // *successful* answer: `CompletionCache::complete_as_shell` returns `Ok` with an
    // `unsupported` support level, because that arm is also the one place the `--help`
    // fallback can run for them. So this is pinned against the shape the backend really
    // sends — a resolved promise, not a rejection — and what it must not produce is the
    // "could not complete this line" wrapper, which would report a standing fact about
    // this machine as something that went wrong while they were typing.
    const reason =
      "Tervin has no completion driver for this shell: it drives zsh, bash and fish. " +
      "Path and command history still complete.";
    vi.spyOn(api, "shellComplete").mockResolvedValue({
      candidates: [],
      support: { level: "unsupported", reason },
      help_program: null, options: [],
    });

    const { container } = menuFor({ paneId: "pane_1", line: "git commit -", cwd: "/proj" });

    await waitFor(() => {
      const shown = container.querySelector('[data-testid="completion-empty"]')?.textContent ?? "";
      expect(shown).toBe(reason);
      expect(shown).not.toContain("could not complete this line");
      // And not the sentence for a shell that *was* asked: nothing was.
      expect(shown).not.toContain("offered nothing");
    });
  });

  it("distinguishes_a_shell_that_answered_with_nothing_from_one_that_could_not", async () => {
    // `git checkout ` outside a repository. The shell ran, matched nothing, and that is
    // an answer — so it reads differently from the two states above.
    vi.spyOn(api, "shellComplete").mockResolvedValue({
      candidates: [],
      support: { level: "supported" },
      // Null is what an answer out of a shell always carries. See the `--help` test
      // below for the other value it can hold, and what changes when it does.
      help_program: null, options: [],
    });

    const { container } = menuFor({ paneId: "pane_1", line: "git checkout ", cwd: "/tmp" });

    await waitFor(() =>
      expect(container.querySelector('[data-testid="completion-empty"]')?.textContent).toBe(
        "Your shell was asked and offered nothing for this line.",
      ),
    );
  });

  it("credits_the_program_rather_than_the_shell_when_a_program_was_run", async () => {
    // `--help` parsing is off by default; when it is on, the flags in front of the user
    // did not come from their completion system at all — a binary was executed to
    // produce them. The footer says which, because the sentence it otherwise shows
    // ("your own shell's completion answered") would be false, and because an execution
    // the user opted into is still one they should be able to see happening.
    vi.spyOn(api, "shellComplete").mockResolvedValue({
      candidates: [{ value: "--dry-run", description: "Print what would happen and stop" }],
      support: { level: "supported" },
      help_program: "/usr/local/bin/mytool", options: [],
    });

    const { container } = menuFor({ paneId: "pane_1", line: "mytool --d", cwd: "/proj" });

    await waitFor(() => {
      const footer = container.querySelector('[data-testid="completion-source"]')?.textContent;
      expect(footer).toContain("/usr/local/bin/mytool --help");
      expect(footer).toContain("No completions came from your shell");
      // The claim that stays true either way, and the one this menu is not allowed to
      // stop making: reading a program's help writes nothing to the half-typed line.
      expect(footer).toContain("Asking sent nothing to the prompt");
      expect(footer).not.toContain("Your own shell's completion answered");
    });
  });
});

describe("what the menu types when a candidate is accepted", () => {
  it("sends_only_the_characters_that_are_missing", () => {
    expect(insertionFor("git commit -", "--amend")).toBe("-amend");
    expect(insertionFor("git ", "commit")).toBe("commit");
    expect(insertionFor("git chec", "checkout")).toBe("kout");
    // The first word of the line is a word like any other.
    expect(insertionFor("car", "cargo")).toBe("go");
  });

  it("gives_nothing_to_type_when_the_candidate_does_not_extend_the_word", () => {
    // fish matches inside a word and a bash completion function may return anything at
    // all, so a candidate that is not a continuation of what was typed is a real case
    // rather than a defensive one. Appending would leave `git checCheckout` on the line,
    // and replacing the word would mean erasing it, which is the shell's binding to decide:
    // the notice the menu gives instead is `pane-oneline.dom.test.tsx`'s claim.
    expect(insertionFor("git chec", "Checkout")).toBeNull();
    // fish's case-insensitive path matching, which is where this actually arrives from.
    expect(insertionFor("cd doc", "Documents/")).toBeNull();
  });

  it("reads_the_word_as_everything_after_the_last_space", () => {
    expect(wordBeingCompleted("git commit -")).toBe("-");
    expect(wordBeingCompleted("git ")).toBe("");
    expect(wordBeingCompleted("git")).toBe("git");
    // Quoting is not parsed, and the doc comment says so rather than a half-parser
    // being wrong in a different set of cases. This asserts the stated behaviour.
    expect(wordBeingCompleted("echo 'two wor")).toBe("wor");
  });
});

/**
 * The panel for a `.tervin/` that arrived with `git clone`.
 *
 * The claim under test is the exit criterion of spec 06.1, and it is a negative one:
 * opening a project lists what is committed there and runs none of it. So these assert
 * what is on screen *and* that the `api` module recorded no call that could start
 * anything — the second half is the point, because a listing that quietly ran a command
 * would look identical.
 */
describe("the project's committed .tervin/ directory", () => {
  /** A listing with three files and one that could not be parsed. */
  function listing(over: Partial<api.WorkspaceDirectory> = {}): api.WorkspaceDirectory {
    return {
      project_root: "~/Projects/thing",
      present: true,
      entries: [
        {
          path: "workflows/release.yaml",
          member: "workflow",
          name: "Cut a release",
          description: "Test, build and tag, stopping at the first failure.",
          commands: [
            { name: "Test", command: "cargo test --workspace" },
            { name: "Tag", command: "git tag -a {{version}}" },
          ],
          triggers: [],
          routing: [],
          panes: null,
          bytes: 412,
        },
        {
          path: "notebooks/onboarding.md",
          member: "notebook",
          name: "Getting a database locally",
          description: null,
          commands: [],
          triggers: [],
          routing: [],
          panes: null,
          bytes: 2048,
        },
        {
          path: "commands.toml",
          member: "saved_commands",
          name: "commands",
          description: null,
          commands: [{ name: "Tail a service", command: "kubectl logs -f {{service}}" }],
          triggers: [],
          routing: [],
          panes: null,
          bytes: 180,
        },
      ],
      problems: [
        {
          path: "workflows/broken.yaml",
          member: "workflow",
          sentence:
            "broken.yaml could not be read: not valid YAML: did not find expected node content at line 2 column 10",
        },
      ],
      truncated: false,
      policy: null,
      trigger_problems: [],
      command_count: 3,
      consent: { state: "unasked" },
      digest: "d1d1d1",
      consent_key: "workspace_dir.consent:/p/thing",
      revision: 0,
      ...over,
    };
  }

  /** Every wrapper that could start something, so "nothing ran" is checked and not said. */
  function watchTheRunRoutes() {
    return {
      ptyWrite: vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined),
      ptySpawn: vi.spyOn(api, "ptySpawn"),
      savedCommandRender: vi.spyOn(api, "savedCommandRender"),
      threadStart: vi.spyOn(api, "threadStart"),
      threadSend: vi.spyOn(api, "threadSend"),
    };
  }

  it("lists every committed file as found and not enabled, and runs none of it", async () => {
    const ran = watchTheRunRoutes();
    vi.spyOn(api, "workspaceDir").mockResolvedValue(listing());

    const { findAllByTestId, getAllByText, queryAllByText, getByText } = render(
      <WorkspaceDirectory />,
    );

    const rows = await findAllByTestId("workspace-dir-entry");
    expect(rows.length).toBe(3);
    expect(getAllByText("found · not enabled").length).toBe(3);
    // Nothing claims to be in force. `exact` matters: the row tags contain the word.
    expect(queryAllByText("enabled", { exact: true })).toEqual([]);

    // The command lines themselves, unrendered and in full: consent to a committed
    // directory is consent to these, and "2 steps" would be asking for a number.
    expect(getByText("cargo test --workspace")).toBeTruthy();
    expect(getByText("git tag -a {{version}}")).toBeTruthy();
    expect(getByText("kubectl logs -f {{service}}")).toBeTruthy();

    for (const [name, spy] of Object.entries(ran)) {
      expect(spy, `${name} was called while listing .tervin/`).not.toHaveBeenCalled();
    }
  });

  it("says that enabling adopts no saved command, and that a layout opens only through its review", async () => {
    // The gap between "enabled" and "usable". Consent covers every line in the directory,
    // so every row gets the green tag — but a committed `commands.toml` does not reach
    // Saved commands, and a committed layout is not offered by Connections: since spec 051
    // (T041) it opens from this panel, through a review, and nowhere else. Without a
    // sentence here, enabling and then not finding either is the first time anyone learns
    // where it went.
    vi.spyOn(api, "workspaceDir").mockResolvedValue(
      listing({
        consent: { state: "given", at: "2026-08-12T09:00:00Z" },
        entries: [
          ...listing().entries,
          {
            path: "layouts/services.json",
            member: "layout",
            name: "Services",
            description: null,
            commands: [],
            triggers: [],
          routing: [],
            panes: 3,
            bytes: 640,
          },
        ],
      }),
    );

    const { findAllByTestId } = render(<WorkspaceDirectory />);
    const notes = (await findAllByTestId("workspace-dir-reach")).map((n) => n.textContent);

    // The notebook keeps its own sentence — this one has no cells — and the two new ones
    // say where they stop.
    expect(notes.some((n) => n?.includes("no command cells in it"))).toBe(true);
    // The clause asserted is the refusal, not the phrasing of it. The prose sweep
    // rewrote both sentences around one verb — "Enabling does not add …" — where they
    // had each named the destination a second time, and this test failed on the old
    // wording while the claim it is about had not moved. What must survive a rewrite is
    // that each note says enabling stops short of adoption; which words carry that is
    // the copy's business.
    const commands = notes.find((n) => n?.includes("Saved commands"));
    expect(commands).toContain("not adopted");
    expect(commands).toContain("Enabling does not add these to it");
    const layout = notes.find((n) => n?.includes("Launch configurations"));
    expect(layout).toContain("Opened from here only, by Review");
    expect(layout).toContain("nothing opens until you press Open there");
    expect(layout).toContain("Launch configurations offers only the ones stored on this machine");
  });

  it("shows the parser's own message for a file it could not read", async () => {
    // Hiding it would leave whoever committed the file with nothing to go on, which is
    // the argument the MCP row in ProjectInstructions makes about the same failure.
    vi.spyOn(api, "workspaceDir").mockResolvedValue(listing());
    const { findByText, getByText } = render(<WorkspaceDirectory />);
    expect(await findByText(/did not find expected node content at line 2 column 10/)).toBeTruthy();
    expect(getByText("could not be read")).toBeTruthy();
  });

  /** A committed `triggers.toml`, as discovery reports one. */
  function triggersEntry(): api.WorkspaceEntry {
    return {
      path: "triggers.toml",
      member: "triggers",
      name: "triggers",
      description: null,
      commands: [],
      triggers: [
        {
          name: "Rust error",
          pattern: "^error\\[E\\d+\\]",
          enabled: true,
          actions: [
            { action: "notify" },
            { action: "run", command: "cargo check --message-format short" },
          ],
        },
        {
          name: "Test failure",
          pattern: "test result: FAILED",
          enabled: true,
          actions: [
            { action: "start_thread", prompt: "The suite failed. Find out why.", attach_output: true },
          ],
        },
      ],
      routing: [],
      panes: null,
      bytes: 260,
    };
  }

  it("shows a committed trigger's pattern beside what it would run, and neither runs", async () => {
    // Consent to a committed directory is consent to command lines, and a trigger's
    // reaches a prompt without anybody choosing it that time. A row saying `cargo check`
    // without saying what fires it would be half a decision.
    const ran = watchTheRunRoutes();
    vi.spyOn(api, "workspaceDir").mockResolvedValue(
      listing({ entries: [...listing().entries, triggersEntry()], command_count: 4 }),
    );

    const { findAllByTestId, getByText, getAllByText } = render(<WorkspaceDirectory />);
    const rows = await findAllByTestId("workspace-dir-trigger");
    expect(rows.length).toBe(2);

    expect(getByText("^error\\[E\\d+\\]")).toBeTruthy();
    expect(getByText("cargo check --message-format short")).toBeTruthy();
    // The prompt too: it is what would be sent, and it is the trigger author's words.
    expect(getByText("The suite failed. Find out why.")).toBeTruthy();
    // The one field that decides whether the user's own output goes to a provider.
    expect(getByText("output attached")).toBeTruthy();

    // The two that leave the pane wait for the answer; the one that only reports does
    // not, and saying "not enabled" beside it would be a claim Tervin cannot make good
    // on — the trigger is compiled and matching either way.
    expect(getAllByText("not enabled", { exact: true }).length).toBe(2);
    expect(getByText("matching now")).toBeTruthy();
    expect(getAllByText(/Already active/).length).toBe(1);

    for (const [name, spy] of Object.entries(ran)) {
      expect(spy, `${name} was called while listing .tervin/`).not.toHaveBeenCalled();
    }
  });

  it("says what enabling covers for a triggers file and what it does not", async () => {
    vi.spyOn(api, "workspaceDir").mockResolvedValue(
      listing({ entries: [triggersEntry()], command_count: 1 }),
    );
    const { findAllByTestId } = render(<WorkspaceDirectory />);
    const notes = (await findAllByTestId("workspace-dir-reach")).map((n) => n.textContent);
    const triggers = notes.find((n) => n?.includes("matching this project's output now"));
    expect(triggers).toContain("only the two actions that leave the pane");
    expect(triggers).toContain("still goes to Tervin Rules");
  });

  it("says what enabling starts without anybody, before it says what it does not", async () => {
    // The decision's own sentence used to open "Nothing starts on its own", which was
    // written for a directory of workflows and stopped being true the moment a committed
    // `triggers.toml` was read. Enabling this listing is what lets `cargo check` be typed
    // into a pane on a pattern match with nobody present — and Tervin Rules allows a
    // low-risk command without asking, so the follow-on clause does not retract it.
    vi.spyOn(api, "workspaceDir").mockResolvedValue(
      listing({ entries: [triggersEntry()], command_count: 1 }),
    );
    const { findByTestId } = render(<WorkspaceDirectory />);
    const said = (await findByTestId("workspace-dir-unattended")).textContent ?? "";

    // Counted apart, because a `run` is inside `command_count` where it is
    // indistinguishable from a workflow step somebody has to press a key to start, and a
    // `start_thread` is in no count at all.
    expect(said).toContain("1 command a trigger here runs");
    expect(said).toContain("1 Thread a trigger here starts");
    expect(said).toContain("with nobody present");
    // The gate is described as what it is rather than as reassurance.
    expect(said).toContain("allow the rest without asking");
    expect(said).toContain("leaves this machine");
  });

  it("promises_nothing_starts_by_itself_only_where_nothing_does", async () => {
    // A directory of workflows, notebooks and saved commands really is all started by
    // hand, and the sentence for that case has to stay available — a panel that warned
    // about unattended commands over a listing with none in it would be the same
    // inaccuracy pointing the other way.
    vi.spyOn(api, "workspaceDir").mockResolvedValue(listing());
    const { findByText, queryByTestId } = render(<WorkspaceDirectory />);
    await findByText(/Enabling records that you have read/);
    expect(queryByTestId("workspace-dir-unattended")).toBeNull();
  });

  it("says on the rail that a committed trigger is already matching, because it is", async () => {
    // "Nothing in it is enabled, and nothing has run" is true of every other member and
    // not of this one: a triggers.toml is compiled at project open. Leaving the sentence
    // as it was would be the comfortable claim and the false one.
    vi.spyOn(api, "workspaceDir").mockResolvedValue(
      listing({ entries: [...listing().entries, triggersEntry()], command_count: 4 }),
    );
    await useWorkspace.getState().refreshWorkspaceDir();

    const said = useWorkspace.getState().notices[0] ?? "";
    expect(said).toContain("Nothing in it is enabled, and nothing has run");
    expect(said).toContain("Its 2 triggers are already matching");
    expect(said).toContain("which runs nothing");
  });

  it("names a committed pattern that will not compile instead of leaving it silent", async () => {
    // Whoever committed the file made this mistake, and the person who would read the
    // notice rail has just cloned their repository.
    vi.spyOn(api, "workspaceDir").mockResolvedValue(
      listing({
        entries: [triggersEntry()],
        command_count: 1,
        trigger_problems: [
          {
            id: "project:triggers.toml#0",
            name: "Unclosed",
            sentence: "Unclosed did not compile and matches nothing: regex parse error",
          },
        ],
      }),
    );
    const { findByTestId, getByText } = render(<WorkspaceDirectory />);
    const row = await findByTestId("workspace-dir-trigger-problem");
    expect(row.textContent).toContain("Unclosed");
    expect(row.textContent).toContain("matches nothing");
    expect(getByText("not running")).toBeTruthy();
  });

  it("does not offer to enable anything for a project that has no .tervin/", async () => {
    vi.spyOn(api, "workspaceDir").mockResolvedValue(
      listing({ present: false, entries: [], problems: [], command_count: 0 }),
    );
    const { findByText, queryByTestId } = render(<WorkspaceDirectory />);
    expect(await findByText(/has no .tervin\/ directory/)).toBeTruthy();
    expect(queryByTestId("workspace-dir-enable")).toBeNull();
  });

  it("sends the fingerprint of the listing that was on screen when consent is given", async () => {
    // The narrow window the digest closes: a file rewritten between the listing being
    // drawn and the button being pressed would otherwise be approved by a click that
    // was about different text.
    // And the answer it was read beside, so one given in another window since stands (#493).
    vi.spyOn(api, "workspaceDir").mockResolvedValue(
      listing({ digest: "abc123", revision: 7 }),
    );
    const consent = vi
      .spyOn(api, "workspaceDirConsent")
      .mockResolvedValue(listing({ digest: "abc123", consent: { state: "given", at: "2026-08-12T09:00:00Z" } }));

    const { findByTestId } = render(<WorkspaceDirectory />);
    fireEvent.click(await findByTestId("workspace-dir-enable"));
    await waitFor(() => expect(consent).toHaveBeenCalledWith(
        true,
        "abc123",
        "workspace_dir.consent:/p/thing",
        7,
      ),
    );
  });

  it("says an answer is no longer in force once the files have changed", async () => {
    vi.spyOn(api, "workspaceDir").mockResolvedValue(
      listing({ consent: { state: "stale", at: "2026-08-01T09:00:00Z" } }),
    );
    const consent = vi.spyOn(api, "workspaceDirConsent").mockResolvedValue(listing());
    const { findByTestId, getAllByText, getByTestId } = render(<WorkspaceDirectory />);
    expect((await findByTestId("workspace-dir-stale")).textContent).toContain(
      "no longer covers what is above",
    );
    // And the rows go back to reading as not enabled, because they are.
    expect(getAllByText("found · not enabled").length).toBe(3);
    // The answer is still there, and can still be taken back (#492).
    expect(getByTestId("workspace-dir-enable")).toBeTruthy();
    fireEvent.click(getByTestId("workspace-dir-withdraw"));
    await waitFor(() => expect(consent).toHaveBeenCalledWith(false, "d1d1d1", "workspace_dir.consent:/p/thing", 0),
    );
  });

  it("keeps the way to take an answer back once the last recognised file is gone", async () => {
    // #536: restoring the file puts the answer back in force, so it must stay withdrawable.
    vi.spyOn(api, "workspaceDir").mockResolvedValue(
      listing({
        entries: [],
        problems: [],
        command_count: 0,
        consent: { state: "stale", at: "2026-08-01T09:00:00Z" },
      }),
    );
    const consent = vi.spyOn(api, "workspaceDirConsent").mockResolvedValue(listing());
    const { findByTestId, queryByTestId } = render(<WorkspaceDirectory />);
    fireEvent.click(await findByTestId("workspace-dir-withdraw"));
    // Nothing is listed, so there is nothing to enable.
    expect(queryByTestId("workspace-dir-enable")).toBeNull();
    await waitFor(() => expect(consent).toHaveBeenCalledWith(false, "d1d1d1", "workspace_dir.consent:/p/thing", 0),
    );
  });

  it("offers to take an answer back once it has been given", async () => {
    vi.spyOn(api, "workspaceDir").mockResolvedValue(
      listing({ consent: { state: "given", at: "2026-08-12T09:00:00Z" } }),
    );
    const consent = vi.spyOn(api, "workspaceDirConsent").mockResolvedValue(listing());
    const { findByTestId, getAllByText } = render(<WorkspaceDirectory />);
    const withdraw = await findByTestId("workspace-dir-withdraw");
    // Enabled, so the rows say so and the control is the way back out.
    expect(getAllByText("enabled", { exact: true }).length).toBe(3);
    fireEvent.click(withdraw);
    await waitFor(() => expect(consent).toHaveBeenCalledWith(false, "d1d1d1", "workspace_dir.consent:/p/thing", 0),
    );
  });

  it("says on the notice rail that a project has one, and that nothing in it is enabled", async () => {
    // What opening a project does, and the whole of it. A dialog thrown in front of
    // someone by a repository they cloned is the thing this must not be.
    vi.spyOn(api, "workspaceDir").mockResolvedValue(listing());
    await useWorkspace.getState().refreshWorkspaceDir();

    const notices = useWorkspace.getState().notices;
    expect(notices.length).toBe(1);
    expect(notices[0]).toContain("~/Projects/thing");
    expect(notices[0]).toContain("4 files, 3 commands");
    expect(notices[0]).toContain("Nothing in it is enabled, and nothing has run");
  });

  it("says_on_the_rail_how_many_deny_or_ask_rules_do_not_wait_for_an_answer", async () => {
    const read = vi.spyOn(api, "workspaceDir");
    const stale: api.WorkspaceConsent = { state: "stale", at: "2026-08-01T09:00:00Z" };
    for (const consent of [{ state: "unasked" } as const, stale]) {
      read.mockResolvedValue(listing({ consent, policy: { rules: 3, allows: 1, problem: null } }));
      await useWorkspace.getState().refreshWorkspaceDir();
      const several = useWorkspace.getState().notices[0] ?? "";
      expect(several).toContain("2 rules that deny or ask, which do not wait for this directory to be enabled");
      expect(several).toContain("The rest of the directory is not enabled");
      expect(several).not.toMatch(/Nothing (in|from) it is enabled/);

      read.mockResolvedValue(listing({ consent, policy: { rules: 1, allows: 0, problem: null } }));
      await useWorkspace.getState().refreshWorkspaceDir();
      const one = useWorkspace.getState().notices[0] ?? "";
      expect(one).toContain("1 rule that denies or asks, which does not wait for this directory to be enabled");
      // The listing reads the file; only Settings knows what was put in force.
      expect(several).toContain("Settings, Approvals says which are in force");
      expect(one).toContain("Settings, Approvals says whether it is in force");
      expect(several + one).not.toContain("already in force");
      expect(one).not.toMatch(/Nothing (in|from) it is enabled/);
    }
  });

  it("says_nothing_is_enabled_where_the_file_has_no_deny_or_ask_rule", async () => {
    const read = vi.spyOn(api, "workspaceDir");
    const problem = ".tervin/policy.yaml cannot be used: unknown field `enabled`.";
    const open = "Open “Project directory” in the command palette to read it.";
    for (const policy of [
      null,
      { rules: 2, allows: 2, problem: null },
      { rules: 0, allows: 0, problem },
    ]) {
      read.mockResolvedValue(listing({ policy }));
      await useWorkspace.getState().refreshWorkspaceDir();
      expect(useWorkspace.getState().notices).toEqual([
        `~/Projects/thing has a committed .tervin/ directory: 4 files, 3 commands. Nothing in it is enabled, and nothing has run. ${open}`,
      ]);

      read.mockResolvedValue(
        listing({ policy, consent: { state: "stale", at: "2026-08-01T09:00:00Z" } }),
      );
      await useWorkspace.getState().refreshWorkspaceDir();
      expect(useWorkspace.getState().notices).toEqual([
        `~/Projects/thing has a committed .tervin/ directory that has changed since you enabled it: 4 files, 3 commands. Nothing from it is enabled until it has been read again. ${open}`,
      ]);
    }
  });

  it("says_on_the_rail_that_neither_rules_nor_triggers_wait_for_an_answer", async () => {
    const read = vi.spyOn(api, "workspaceDir");
    const stale: api.WorkspaceConsent = { state: "stale", at: "2026-08-01T09:00:00Z" };
    for (const consent of [{ state: "unasked" } as const, stale]) {
      read.mockResolvedValue(
        listing({
          consent,
          entries: [...listing().entries, triggersEntry()],
          command_count: 4,
          policy: { rules: 2, allows: 0, problem: null },
        }),
      );
      await useWorkspace.getState().refreshWorkspaceDir();
      const said = useWorkspace.getState().notices[0] ?? "";
      expect(said).toContain("2 rules that deny or ask, which do not wait for this directory to be enabled");
      expect(said).toContain("Its 2 triggers are already matching");
    }
  });

  it("takes the sentence back off the rail once the question is answered", async () => {
    const read = vi.spyOn(api, "workspaceDir").mockResolvedValue(listing());
    await useWorkspace.getState().refreshWorkspaceDir();
    expect(useWorkspace.getState().notices.length).toBe(1);

    read.mockResolvedValue(listing({ consent: { state: "given", at: "2026-08-12T09:00:00Z" } }));
    await useWorkspace.getState().refreshWorkspaceDir();
    // Withdrawn rather than dismissed: Tervin stops making a claim that has stopped
    // being true, and the user has not said they read anything.
    expect(useWorkspace.getState().notices).toEqual([]);
    expect(useWorkspace.getState().dismissedNotices).toEqual([]);
  });

  it("takes the sentence off the rail when the panel's own control answers", async () => {
    // The path a user actually takes, rather than two reads in a row: the sentence was
    // raised by the listing that was on screen, and answering has to be able to take
    // that exact sentence back down.
    const read = vi.spyOn(api, "workspaceDir").mockResolvedValue(listing());
    await useWorkspace.getState().refreshWorkspaceDir();
    expect(useWorkspace.getState().notices.length).toBe(1);

    const answered = listing({ consent: { state: "given", at: "2026-08-12T09:00:00Z" } });
    vi.spyOn(api, "workspaceDirConsent").mockResolvedValue(answered);
    read.mockResolvedValue(answered);
    await useWorkspace.getState().answerWorkspaceDir(true);

    expect(useWorkspace.getState().notices).toEqual([]);
    expect(useWorkspace.getState().workspaceDir?.consent.state).toBe("given");
  });

  it("a_routing_file_is_listed_with_its_rule_count_or_its_problem", async () => {
    // Spec 002 T015: every rule as the file writes it, an off one included, what consenting
    // lets the rules do, and the rules counted in the answer beside the command lines.
    const ran = watchTheRunRoutes();
    vi.spyOn(api, "workspaceDir").mockResolvedValue(
      listing({
        entries: [
          ...listing().entries,
          {
            path: "routing.toml",
            member: "routing",
            name: "routing",
            description: null,
            commands: [],
            triggers: [],
            routing: [
              { id: "docs", categories: [], keywords: ["docs", "readme"], agent: "codex", enabled: true },
              { id: "old", categories: ["debug"], keywords: [], agent: "claude-code", enabled: false },
            ],
            panes: null,
            bytes: 90,
          },
        ],
        problems: [
          ...listing().problems,
          { path: "routing.toml", member: "routing", sentence: "routing.toml could not be read: unknown field `binary`" },
        ],
      }),
    );
    const { findAllByTestId, getByText, getAllByTestId } = render(<WorkspaceDirectory />);
    const rows = await findAllByTestId("workspace-dir-routing-rule");
    expect(rows.map((r) => r.textContent)).toEqual([
      expect.stringContaining("docs"),
      expect.stringContaining("old"),
    ]);
    expect(rows[0]!.textContent).toContain("codex");
    expect([...rows[0]!.querySelectorAll("[data-testid=workspace-dir-routing-keyword]")].map((k) => k.textContent)).toEqual(["docs", "readme"]);
    expect(rows[1]!.textContent).toContain("off");
    expect(rows[1]!.textContent).toContain("debug");
    expect(getAllByTestId("workspace-dir-reach").map((n) => n.textContent).join(" ")).toContain(
      "pick the agent ahead of yours",
    );
    expect(getByText(/these 3 command lines and 2 routing rules/)).toBeTruthy();
    expect(getByText("routing.toml could not be read: unknown field `binary`")).toBeTruthy();
    for (const [name, spy] of Object.entries(ran)) {
      expect(spy, `${name} was called while listing .tervin/`).not.toHaveBeenCalled();
    }
  });

  it("a_policy_file_is_listed_with_its_rule_count_or_its_problem", async () => {
    // Spec 006 T022. Alone in the directory: it is listed rather than "nothing in it yet", and
    // Enable is not offered, because enabling does not cover it.
    const alone = { entries: [], problems: [], command_count: 0 };
    const dir = vi
      .spyOn(api, "workspaceDir")
      .mockResolvedValue(listing({ ...alone, policy: { rules: 3, allows: 1, problem: null } }));
    const counted = render(<WorkspaceDirectory />);
    const row = await counted.findByTestId("workspace-dir-policy");
    expect(row.textContent).toContain("3 rules");
    expect(row.textContent).toContain("1 of them allows");
    expect(row.textContent).toContain("Not covered by enabling this directory");
    expect(counted.queryByTestId("workspace-dir-empty")).toBeNull();
    expect(counted.queryByTestId("workspace-dir-enable")).toBeNull();
    counted.unmount();

    // Beside files the answer does cover, the sentence about the answer leaves it out.
    dir.mockResolvedValue(listing({ command_count: 0, policy: { rules: 1, allows: 1, problem: null } }));
    const beside = render(<WorkspaceDirectory />);
    await beside.findByText(/you have read what is above, not policy\.yaml/);
    beside.unmount();

    const problem = ".tervin/policy.yaml cannot be used: unknown field `enabled`.";
    dir.mockResolvedValue(listing({ ...alone, policy: { rules: 0, allows: 0, problem } }));
    const refused = render(<WorkspaceDirectory />);
    await refused.findByText(problem);
    expect(refused.getByTestId("workspace-dir-policy").textContent).not.toMatch(/\d+ rules?/);
  });

  it("a_routing_rule_shows_every_keyword_whole_and_names_an_invisible_character", async () => {
    // Review 2026-12-18: a keyword is what a consent lets route, so none may hide behind an
    // ellipsis, and one written with a direction override is drawn with the character named.
    vi.spyOn(api, "workspaceDir").mockResolvedValue(
      listing({
        entries: [
          {
            path: "routing.toml",
            member: "routing",
            name: "routing",
            description: null,
            commands: [],
            triggers: [],
            routing: [
              {
                id: "documentation",
                categories: ["docs"],
                keywords: ["documentation reference material and examples", "production", "credentials", "\u202Escod\u202C"],
                agent: "codex",
                enabled: true,
              },
            ],
            panes: null,
            bytes: 90,
          },
        ],
        problems: [],
      }),
    );
    const { findByTestId } = render(<WorkspaceDirectory />);
    const row = await findByTestId("workspace-dir-routing-rule");
    for (const keyword of ["production", "credentials"]) {
      const shown = [...row.querySelectorAll("[data-testid=workspace-dir-routing-keyword]")].find((k) => k.textContent === keyword);
      expect(shown, keyword).toBeTruthy();
      expect(shown!.closest(".text-ellipsis"), `${keyword} can be cut off`).toBeNull();
    }
    expect(row.textContent).toContain("U+202E");
    expect(row.querySelector("[data-testid=workspace-dir-routing-category]")?.textContent).toBe("docs");
  });

  it("says nothing at all about a project with no .tervin/", async () => {
    vi.spyOn(api, "workspaceDir").mockResolvedValue(
      listing({ present: false, entries: [], problems: [], command_count: 0 }),
    );
    await useWorkspace.getState().refreshWorkspaceDir();
    expect(useWorkspace.getState().notices).toEqual([]);
  });
});
