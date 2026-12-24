/**
 * The project root follows the focused pane, and refuses what it must.
 *
 * This file exists because of one incident. The pane footer read
 * `…/quintinbotes/tervin-testbed` while the tag, the explorer, the status bar and — the
 * part that mattered — the directory a Thread started writing in all read
 * `~/Projects/tervin`, a root resolved once at launch and never revisited. The owner
 * believed they were pointed at a scratch repository. An agent edited the real one.
 *
 * So what is asserted here is not "the root can change": it is which events move it and,
 * more of them, which events must not. The store is driven directly and
 * `api.followProjectRoot` is spied, because the question this half answers is *whether
 * the host is asked at all*. The walk itself, and the refusals that belong to it — the
 * enclosing repository rather than the literal cwd, never `/`, never the home directory,
 * never a worktree Tervin cut for a Thread — are proven against real directories on disk
 * by `project_root_for`'s own tests in `crates/tervin-app/src/state.rs` and by
 * `crates/tervin-app/tests/project_root_follows.rs`. A spy that is never called is the
 * claim in four of these; a spy called once, with the directory the pane reported, is the
 * claim in the rest.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { leaf, splitPane } from "./panes";
import { useWorkspace, type Pane, type ThreadView } from "./store";

/** Where the window is rooted when each of these starts. */
const HERE = "/repos/tervin";
/** Another repository on the same machine, and the project a pane walks into. */
const THERE = "/repos/testbed";

const FOCUSED = "pane_focused";
const BACKGROUND = "pane_background";

/** A pane as the store holds one, carrying only the fields these claims turn on. */
function pane(id: string, cwd: string, over: Partial<Pane> = {}): Pane {
  return {
    id,
    title: "Shell",
    cwd,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
    ...over,
  };
}

/**
 * A window with two panes in one tab, the focused one sitting in the project the root
 * names — which is the state every one of these starts from and the state a workspace is
 * in for most of its life.
 *
 * `followedCwd` is set to the focused pane's directory rather than left null, because
 * that is what the window looks like a moment after it opens: the first prompt in each
 * pane reports its directory, and the root was decided from that report.
 */
function workspace(over: Partial<Pane> = {}): void {
  useWorkspace.setState({
    tabs: [
      {
        id: "tab_1",
        title: "Shell",
        titlePinned: false,
        root: splitPane(leaf(FOCUSED), FOCUSED, "row", BACKGROUND),
        activePaneId: FOCUSED,
        zoomedPaneId: null,
      },
    ],
    activeTabId: "tab_1",
    panes: {
      [FOCUSED]: pane(FOCUSED, HERE, over),
      [BACKGROUND]: pane(BACKGROUND, HERE),
    },
    followedCwd: HERE,
    environment: { project_root: HERE } as unknown as api.ShellEnvironment,
    notices: [],
    // The rail's memo of a sentence about a root that moved under a running Thread. Left
    // behind by one case it would be withdrawn in the next one, from a move that case
    // never made.
    rootMoveNotice: null,
    // Zustand's store is module state and outlives a test, so the Thread one case starts
    // would otherwise decide what the next case's root move is allowed to say.
    threads: {},
  });
}

/**
 * Let the follow finish.
 *
 * `setPaneCwd` starts it without awaiting it — a store setter cannot be async — so the
 * assertions have to wait for the round trip and the three reads `adoptProject` makes
 * after it. A macrotask rather than a fixed number of `await`s: the chain's length is an
 * implementation detail and counting microtask hops would make these fail on a refactor
 * that changed nothing they claim.
 */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * The three reads `adoptProject` makes, answered so the follow completes quietly.
 *
 * A `.tervin/` that is not present rather than a null listing: `refreshWorkspaceDir`
 * builds the rail's sentence out of what it read, so a null would fail inside it and
 * arrive as a notice — which is the thing two of these tests are counting.
 */
function quietRefreshes(): void {
  // Background work is a list about the open project, so a move re-reads it. Without
  // this the real command is called, fails for want of a bridge, and the failure notice
  // lands beside the one these tests are about.
  vi.spyOn(api, "tasksList").mockResolvedValue([]);
  vi.spyOn(api, "gitStatus").mockResolvedValue(null);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  // A host asked to follow has moved by the time it is asked this.
  vi.spyOn(api, "environment").mockResolvedValue({
    project_root: THERE,
    project_key: `/private${THERE}`,
    notices: [],
  } as unknown as api.ShellEnvironment);
  vi.spyOn(api, "workspaceDir").mockResolvedValue({
    present: false,
    entries: [],
    problems: [],
  } as unknown as api.WorkspaceDirectory);
}

beforeEach(() => {
  vi.restoreAllMocks();
  quietRefreshes();
  workspace();
});

describe("A pane that walks into another project", () => {
  it("moves_the_window_to_the_project_the_host_resolves_around_it", async () => {
    const follow = vi.spyOn(api, "followProjectRoot").mockResolvedValue(THERE);

    // A subdirectory, because that is the shape of the risk: the root must become the
    // repository around it and not the directory itself.
    useWorkspace.getState().setPaneCwd(FOCUSED, `${THERE}/src`);
    await settle();

    expect(follow).toHaveBeenCalledTimes(1);
    expect(follow).toHaveBeenCalledWith(`${THERE}/src`);
    // What the host answered, not what it was asked — `adoptProject`'s own contract.
    expect(useWorkspace.getState().environment?.project_root).toBe(THERE);
    // A Task is filed under this, so a stale one refuses every filing until a restart.
    expect(useWorkspace.getState().environment?.project_key).toBe(`/private${THERE}`);
  });

  it("asks_the_host_nothing_when_the_directory_it_reports_has_not_changed", async () => {
    const follow = vi.spyOn(api, "followProjectRoot").mockResolvedValue(THERE);

    useWorkspace.getState().setPaneCwd(FOCUSED, `${THERE}/src`);
    await settle();
    // The same directory again, which is what every prompt redraw sends: OSC 7 is
    // written by the hook on each prompt, not on each `cd`.
    useWorkspace.getState().setPaneCwd(FOCUSED, `${THERE}/src`);
    await settle();

    expect(follow).toHaveBeenCalledTimes(1);
  });

  it("does_not_move_the_window_when_the_pane_is_not_the_focused_one", async () => {
    const follow = vi.spyOn(api, "followProjectRoot").mockResolvedValue(THERE);

    useWorkspace.getState().setPaneCwd(BACKGROUND, `${THERE}/src`);
    await settle();

    // Nothing asked, so nothing to answer: a `cd` in a pane nobody is looking at is that
    // pane's business, and re-rooting the window from it would move the file index and
    // the next Thread's directory with nothing on screen to account for it.
    expect(follow).not.toHaveBeenCalled();
    expect(useWorkspace.getState().environment?.project_root).toBe(HERE);
    // The pane still knows where it is. The refusal is about the window, not about the
    // pane's own record of its directory, which the footer and file links read.
    expect(useWorkspace.getState().panes[BACKGROUND]?.cwd).toBe(`${THERE}/src`);
  });

  it("does_not_resolve_a_remote_panes_directory_against_this_machine", async () => {
    const follow = vi.spyOn(api, "followProjectRoot").mockResolvedValue(THERE);
    workspace({ remote: true });

    useWorkspace.getState().setPaneCwd(FOCUSED, "/home/deploy/service");
    await settle();

    // `/home/deploy/service` is a path on the far side of an ssh session. It may also
    // exist here and be something else entirely, so the only honest answer is not to ask.
    expect(follow).not.toHaveBeenCalled();
    expect(useWorkspace.getState().environment?.project_root).toBe(HERE);
  });

  it("leaves_the_project_where_it_was_when_the_host_declines_to_move_it", async () => {
    // `null` is what the host answers for a `cd` that stayed inside the project already
    // open, for `/` and the home directory, and for a worktree cut for a Thread.
    const follow = vi.spyOn(api, "followProjectRoot").mockResolvedValue(null);

    useWorkspace.getState().setPaneCwd(FOCUSED, `${HERE}/crates/tervin-app`);
    await settle();

    expect(follow).toHaveBeenCalledTimes(1);
    expect(useWorkspace.getState().environment?.project_root).toBe(HERE);
  });

  it("says_nothing_on_the_rail_when_the_question_itself_fails", async () => {
    vi.spyOn(api, "followProjectRoot").mockRejectedValue(new Error("no such directory"));

    useWorkspace.getState().setPaneCwd(FOCUSED, `${THERE}/src`);
    await settle();

    // Nobody pressed anything, and no claim went wrong: the root did not move and every
    // surface still names the root that is in force. What must not happen is a notice
    // per `cd` for a question the user never asked.
    expect(useWorkspace.getState().notices).toHaveLength(0);
    expect(useWorkspace.getState().environment?.project_root).toBe(HERE);
    // And the failure is not made permanent: the directory can be asked about again.
    expect(useWorkspace.getState().followedCwd).toBeNull();
  });
});

describe("A root that moves while an agent is working", () => {
  /** Where the Thread was started, and where it goes on writing after the window moves. */
  const THREAD_CWD = `${HERE}/crates/block-engine`;

  /**
   * A Thread holding a live process, in a directory of its own.
   *
   * `info.running` rather than a working state, because that is the question the sentence
   * turns on: a session that still holds a directory, not a turn that happens to be in
   * flight. `info.metadata.cwd` sits beside it in the same object, which is what stops the
   * sentence naming a directory belonging to a session the same read says is gone.
   */
  function threadIsRunningIn(cwd: string | null): void {
    useWorkspace.setState({
      threads: {
        th_1: {
          id: "th_1",
          state: "editing",
          info: { running: true, metadata: { cwd } },
        } as unknown as ThreadView,
      },
    });
  }

  it("names_the_directory_the_thread_keeps_and_the_root_the_next_one_starts_in", async () => {
    vi.spyOn(api, "followProjectRoot").mockResolvedValue(THERE);
    threadIsRunningIn(THREAD_CWD);

    useWorkspace.getState().setPaneCwd(FOCUSED, THERE);
    await settle();

    // The move is allowed and is not allowed to be silent: it changes where the next
    // Thread writes, and it was made by a `cd` rather than by anything anyone pressed.
    const [notice] = useWorkspace.getState().notices;
    expect(useWorkspace.getState().notices).toHaveLength(1);
    // Both directories, because the split between them is the whole of what is being
    // said. Naming only the new root leaves the reader to work out that their agent is
    // not in it, which is the guess this spec's incident was made of.
    expect(notice).toContain(THREAD_CWD);
    expect(notice).toContain(THERE);
    // And it is the sentence the rail is holding, which is what makes it withdrawable.
    expect(useWorkspace.getState().rootMoveNotice).toBe(notice);
  });

  it("says_only_what_it_knows_when_the_runtime_reported_no_directory", async () => {
    vi.spyOn(api, "followProjectRoot").mockResolvedValue(THERE);
    // Some sessions are adopted rather than started — one observed in a pane, one from
    // before a restart — and `metadata.cwd` is then absent. There is still a process
    // writing somewhere, so the move is still not silent; what changes is that the
    // sentence stops naming a directory nothing observed.
    threadIsRunningIn(null);

    useWorkspace.getState().setPaneCwd(FOCUSED, THERE);
    await settle();

    const [notice] = useWorkspace.getState().notices;
    expect(notice).toContain(THERE);
    expect(notice).toContain("keeps the directory it started in");
  });

  it("says_nothing_when_no_thread_is_running", async () => {
    vi.spyOn(api, "followProjectRoot").mockResolvedValue(THERE);

    useWorkspace.getState().setPaneCwd(FOCUSED, THERE);
    await settle();

    // With nothing running, the move is what the tag and the status bar already show,
    // and a rail line for it would be the app narrating its own correctness.
    expect(useWorkspace.getState().environment?.project_root).toBe(THERE);
    expect(useWorkspace.getState().notices).toHaveLength(0);
  });

  it("replaces_the_line_when_the_root_moves_again_rather_than_stacking_a_second", async () => {
    vi.spyOn(api, "followProjectRoot").mockImplementation(async (cwd) => cwd);
    threadIsRunningIn(THREAD_CWD);

    useWorkspace.getState().setPaneCwd(FOCUSED, THERE);
    await settle();
    useWorkspace.getState().setPaneCwd(FOCUSED, "/repos/third");
    await settle();

    // The first line named a root that has stopped being in force. Two sentences about
    // two different roots on one rail is the disagreement this spec exists to remove,
    // arrived at through the one surface that is meant to explain it.
    const notices = useWorkspace.getState().notices;
    expect(notices).toHaveLength(1);
    expect(notices[0]).toContain("/repos/third");
    expect(notices[0]).not.toContain(THERE);
  });

  it("keeps_the_sentence_up_while_the_thread_it_is_about_is_still_running", async () => {
    vi.spyOn(api, "followProjectRoot").mockResolvedValue(THERE);
    threadIsRunningIn(THREAD_CWD);
    useWorkspace.getState().setPaneCwd(FOCUSED, THERE);
    await settle();

    // The poll that runs every 1500ms while the Thread is on screen, answering that the
    // session is exactly as alive as it was.
    vi.spyOn(api, "threadInfo").mockResolvedValue({
      running: true,
      metadata: { cwd: THREAD_CWD },
    } as unknown as api.ThreadInfo);
    await useWorkspace.getState().refreshThreadInfo("th_1");

    expect(useWorkspace.getState().notices).toHaveLength(1);
  });

  it("takes_the_sentence_back_once_the_thread_it_is_about_has_ended", async () => {
    vi.spyOn(api, "followProjectRoot").mockResolvedValue(THERE);
    threadIsRunningIn(THREAD_CWD);
    useWorkspace.getState().setPaneCwd(FOCUSED, THERE);
    await settle();
    expect(useWorkspace.getState().notices).toHaveLength(1);

    // `null` is the registry answering that it holds no such session, which is what both
    // a finished turn and End Thread arrive at. The claim was about a Thread still
    // working in a directory the window has left; there is no such Thread now, and a rail
    // that goes on carrying the line is describing one the user finished with.
    vi.spyOn(api, "threadInfo").mockResolvedValue(null);
    await useWorkspace.getState().refreshThreadInfo("th_1");

    expect(useWorkspace.getState().notices).toHaveLength(0);
    expect(useWorkspace.getState().rootMoveNotice).toBeNull();
    // Withdrawn, not undone: the root the sentence announced is still where the window is.
    expect(useWorkspace.getState().environment?.project_root).toBe(THERE);
  });

  it("takes_the_sentence_back_when_the_thread_finishes_on_another_surface", async () => {
    vi.spyOn(api, "followProjectRoot").mockResolvedValue(THERE);
    threadIsRunningIn(THREAD_CWD);
    useWorkspace.getState().setPaneCwd(FOCUSED, THERE);
    await settle();
    expect(useWorkspace.getState().notices).toHaveLength(1);

    // The route the app actually takes when a Thread ends while nobody is looking at
    // it. `thread://state` is a window-wide listener, so this arrives whatever surface
    // is on screen — and being on the Terminal surface is the ordinary thing to be
    // doing while an agent works. The withdrawal does not wait on `refreshThreadInfo`:
    // its only poll lives in `ThreadPanel`, which is mounted only under the Agents
    // surface and only follows the *selected* Thread, so hanging the withdrawal on it
    // left this line up for the rest of the session. A state change does ask the
    // registry, and that answer is held back here for good.
    vi.spyOn(api, "threadInfo").mockReturnValue(new Promise(() => {}));
    useWorkspace.getState().setThreadState("th_1", "completed");
    await settle();

    expect(useWorkspace.getState().notices).toHaveLength(0);
    expect(useWorkspace.getState().rootMoveNotice).toBeNull();
  });

  it("says_nothing_about_a_thread_whose_last_reading_is_older_than_its_state", async () => {
    vi.spyOn(api, "followProjectRoot").mockResolvedValue(THERE);
    // What a background Thread looks like after it finishes: `info` is whatever the one
    // reading taken when it started said — `running: true`, and nothing has asked
    // since — while the state has been carried all the way to `completed` by the event
    // stream. Raising the line off the frozen flag would be a claim that an agent is
    // working in a directory, about a session that has ended.
    threadIsRunningIn(THREAD_CWD);
    useWorkspace.getState().setThreadState("th_1", "completed");

    useWorkspace.getState().setPaneCwd(FOCUSED, THERE);
    await settle();

    expect(useWorkspace.getState().environment?.project_root).toBe(THERE);
    expect(useWorkspace.getState().notices).toHaveLength(0);
    expect(useWorkspace.getState().rootMoveNotice).toBeNull();
  });

  it("does_not_announce_a_move_when_the_project_chosen_is_the_one_already_open", async () => {
    vi.spyOn(api, "followProjectRoot").mockResolvedValue(THERE);
    threadIsRunningIn(THREAD_CWD);
    useWorkspace.getState().setPaneCwd(FOCUSED, THERE);
    await settle();
    const raised = useWorkspace.getState().notices[0];
    expect(raised).toContain(THREAD_CWD);

    // A second Thread starts, in a directory of its own. Nothing about the move that
    // raised the line has changed — but the sentence a fresh call would now build has,
    // because two Threads in two directories cannot both be named in one line. Which is
    // what makes the next assertion able to tell "said nothing" from "said the same
    // thing again".
    useWorkspace.setState((s) => ({
      threads: {
        ...s.threads,
        th_2: {
          id: "th_2",
          state: "editing",
          info: { running: true, metadata: { cwd: `${THERE}/ui` } },
        } as unknown as ThreadView,
      },
    }));

    // "Open a different project", pointed at the project already open — one press in
    // the palette, and the same path a `tervin://project/<current root>` link carries.
    // `follow_project` refuses this in Rust and says why; the picker and the link have
    // no equivalent, because neither is asking a question.
    await useWorkspace.getState().adoptProject(THERE);

    // Nothing announced, and — the half that made it worse than noise — the line that
    // was already there is still there. Clearing it to make room for a sentence about a
    // move nobody made would replace a true claim with a false one.
    expect(useWorkspace.getState().notices).toEqual([raised]);
    expect(useWorkspace.getState().rootMoveNotice).toBe(raised);
  });
});

describe("Focus moving between two projects", () => {
  it("moves_the_window_to_the_project_of_the_pane_now_being_looked_at", async () => {
    const follow = vi.spyOn(api, "followProjectRoot").mockResolvedValue(THERE);
    // The background pane is somewhere else, and reported it while it was in the
    // background — which is why nothing moved at the time.
    useWorkspace.getState().setPaneCwd(BACKGROUND, THERE);
    await settle();
    expect(follow).not.toHaveBeenCalled();

    useWorkspace.getState().setActivePane(BACKGROUND);
    await settle();

    // Without this, clicking into a pane in another repository leaves the tag, the
    // explorer and the next Thread's directory describing the project of the pane just
    // left — spec 36's failure reached by a click instead of by typing.
    expect(follow).toHaveBeenCalledWith(THERE);
    expect(useWorkspace.getState().environment?.project_root).toBe(THERE);
  });

  it("does_not_undo_a_project_chosen_by_hand_when_that_pane_is_clicked_again", async () => {
    const follow = vi.spyOn(api, "followProjectRoot").mockResolvedValue(HERE);
    // "Open a different project" — the picker's answer, adopted the way `chooseProject`
    // adopts it, while the focused pane stays where it was.
    await useWorkspace.getState().adoptProject("/repos/elsewhere");

    useWorkspace.getState().setActivePane(FOCUSED);
    await settle();

    // The pane is in the directory the root was last decided from, so there is no new
    // question to ask — and the choice made by hand survives being clicked back into.
    expect(follow).not.toHaveBeenCalled();
    expect(useWorkspace.getState().environment?.project_root).toBe("/repos/elsewhere");
  });

  // The three routes below change which pane has focus without anyone clicking on one,
  // and none of them went through the follow. That was the whole of the defect: the
  // follow hung off `setActivePane` and `setPaneCwd`, so a keyboard user got spec 36's
  // incident back — the pane footer naming one repository while the identity tag, the
  // file explorer, the Blocks list and `confined_to_project` all named another, and
  // nothing on screen saying they disagreed. `mod+]`, `mod+[` and `tab.goto` are all
  // default bindings, and closing a pane is not a binding at all.

  it("moves_the_window_when_the_keyboard_moves_focus_to_another_projects_pane", async () => {
    const follow = vi.spyOn(api, "followProjectRoot").mockResolvedValue(THERE);
    useWorkspace.getState().setPaneCwd(BACKGROUND, THERE);
    await settle();

    // `mod+]`, which is what `focusAdjacentPane` is bound to.
    useWorkspace.getState().focusAdjacentPane(true);
    await settle();

    expect(follow).toHaveBeenCalledWith(THERE);
    expect(useWorkspace.getState().environment?.project_root).toBe(THERE);
  });

  it("moves_the_window_when_a_tab_switch_puts_another_projects_pane_in_front", async () => {
    const follow = vi.spyOn(api, "followProjectRoot").mockResolvedValue(THERE);
    // A second tab holding one pane, in the other repository. The focused pane is
    // `tabs.find(t => t.id === activeTabId).activePaneId`, so changing the tab changes
    // the focused pane without touching `setActivePane`.
    const OTHER = "pane_other_tab";
    useWorkspace.setState((s) => ({
      tabs: [
        ...s.tabs,
        {
          id: "tab_2",
          title: "Shell",
          titlePinned: false,
          root: leaf(OTHER),
          activePaneId: OTHER,
          zoomedPaneId: null,
        },
      ],
      panes: { ...s.panes, [OTHER]: pane(OTHER, THERE) },
    }));
    await settle();
    expect(follow).not.toHaveBeenCalled();

    useWorkspace.getState().setActiveTab("tab_2");
    await settle();

    expect(follow).toHaveBeenCalledWith(THERE);
    expect(useWorkspace.getState().environment?.project_root).toBe(THERE);
  });

  it("moves_the_window_when_closing_a_pane_hands_focus_to_another_projects_pane", async () => {
    const follow = vi.spyOn(api, "followProjectRoot").mockResolvedValue(THERE);
    useWorkspace.getState().setPaneCwd(BACKGROUND, THERE);
    await settle();

    // `removePane` reassigns `activePaneId` to whatever survived the close, which is a
    // focus change nobody asked for and the one easiest to leave uncovered.
    useWorkspace.getState().removePane(FOCUSED);
    await settle();

    expect(follow).toHaveBeenCalledWith(THERE);
    expect(useWorkspace.getState().environment?.project_root).toBe(THERE);
  });
});

describe("Two directories asked about at once", () => {
  it("drops_an_answer_that_arrives_after_the_pane_has_moved_on", async () => {
    // `cd a && cd b` is two round trips, and they can finish in either order.
    const answers = new Map<string, (root: string | null) => void>();
    vi.spyOn(api, "followProjectRoot").mockImplementation(
      (cwd) => new Promise<string | null>((resolve) => answers.set(cwd, resolve)),
    );

    useWorkspace.getState().setPaneCwd(FOCUSED, "/repos/first");
    useWorkspace.getState().setPaneCwd(FOCUSED, "/repos/second");
    await settle();

    // The second directory answers first; the first answers afterwards.
    answers.get("/repos/second")!("/repos/second");
    await settle();
    answers.get("/repos/first")!("/repos/first");
    await settle();

    // The window is in `/repos/second`. Adopting the late answer would root it at a
    // directory its pane has already left, which is the same disagreement in a smaller
    // window of time.
    expect(useWorkspace.getState().environment?.project_root).toBe("/repos/second");
  });
});
