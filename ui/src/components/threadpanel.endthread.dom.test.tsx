/**
 * @vitest-environment jsdom
 *
 * Ending a Thread, and what that does to the checkout it was working in.
 *
 * `thread_stop` is the only call that retires a Thread worktree: it shuts the session
 * down, then removes a clean checkout with its branch, or keeps a dirty one whole
 * because Tervin never passes `--force`. It was registered, tested against real git, and
 * called by nothing — the Stop control in the header called `thread_interrupt`, which
 * stops the turn in flight and touches no worktree. So nothing in the product ever ended
 * a Thread, and every Thread ever started left a full checkout under the data directory
 * and a `tervin/` branch in the user's repository, for good.
 *
 * The claims here are that the decision is reachable, that it is not taken on one click,
 * and that its outcome is read out — a kept worktree is only findable again if something
 * says where it is.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";

function thread(): ThreadView {
  return {
    id: "thr_c0ffee",
    profileId: "p_claude",
    runtimeId: "claude-code",
    title: "rename the parser",
    state: "completed",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: {
      thread_id: "thr_c0ffee",
      profile_id: "p_claude",
      runtime_id: "claude-code",
      running: true,
      accepts_input: true,
      turn_active: false,
      metadata: { hook_runs: [], modes: [] },
      diagnostics: [],
    } as unknown as api.ThreadInfo,
  } as ThreadView;
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.spyOn(api, "threadInfo").mockResolvedValue(null);
  useWorkspace.setState({
    threads: { thr_c0ffee: thread() },
    activeThreadId: "thr_c0ffee",
    tabs: [],
    panes: {},
    activeTabId: null,
    appearance: DEFAULT_APPEARANCE,
    agents: null,
    notices: [],
    pendingApprovals: [],
    stagedAttachments: [],
    activeModel: "",
    activeEffort: "",
    activeMode: "",
    activeCwd: null,
  });
});

describe("ending a Thread", () => {
  it("names the worktree it kept and how much is in it", async () => {
    const stop = vi.spyOn(api, "threadStop").mockResolvedValue({
      kind: "kept",
      path: "/Users/x/Library/Application Support/tervin/worktrees/thr_c0ffee",
      branch: "tervin/c0ffee11",
      uncommitted: 4,
      // git's own words. Tervin does not paraphrase the refusal that decided this.
      reason: "'…/thr_c0ffee' contains modified or untracked files, use --force to delete it",
    });

    const { getByTestId } = render(<ThreadPanel />);
    fireEvent.click(getByTestId("thread-end"));
    fireEvent.click(getByTestId("thread-end-confirm"));

    await waitFor(() => expect(stop).toHaveBeenCalledWith("thr_c0ffee"));
    const said = useWorkspace.getState().notices.join(" ");
    // The path is the whole point: a kept checkout that is never named is a checkout
    // nobody can get back to the work in.
    expect(said).toContain("/Users/x/Library/Application Support/tervin/worktrees/thr_c0ffee");
    expect(said).toContain("tervin/c0ffee11");
    expect(said).toContain("4 uncommitted files");
  });

  it("counts one kept file without the parenthesis", async () => {
    // "1 uncommitted file(s)" is the one place this product wrote the form it writes
    // out properly everywhere else, and it lands in the sentence a reader uses to find
    // work git refused to destroy. The count is real, so the noun agrees with it.
    vi.spyOn(api, "threadStop").mockResolvedValue({
      kind: "kept",
      path: "/tmp/worktrees/thr_c0ffee",
      branch: "tervin/c0ffee11",
      uncommitted: 1,
      reason: "'…/thr_c0ffee' contains modified or untracked files, use --force to delete it",
    });

    const { getByTestId } = render(<ThreadPanel />);
    fireEvent.click(getByTestId("thread-end"));
    fireEvent.click(getByTestId("thread-end-confirm"));

    await waitFor(() =>
      expect(useWorkspace.getState().notices.join(" ")).toContain("1 uncommitted file:"),
    );
  });

  it("says a clean worktree and its branch are gone", async () => {
    vi.spyOn(api, "threadStop").mockResolvedValue({
      kind: "removed",
      path: "/tmp/worktrees/thr_c0ffee",
      branch: "tervin/c0ffee11",
    });

    const { getByTestId } = render(<ThreadPanel />);
    fireEvent.click(getByTestId("thread-end"));
    fireEvent.click(getByTestId("thread-end-confirm"));

    await waitFor(() =>
      expect(useWorkspace.getState().notices.join(" ")).toContain(
        "the branch tervin/c0ffee11 are gone",
      ),
    );
  });

  it("does not end anything on the first click", async () => {
    // It shuts down a running agent and decides about a checkout. One click away is the
    // same standard the hunk revert holds itself to.
    const stop = vi.spyOn(api, "threadStop").mockResolvedValue({ kind: "none" });
    const { getByTestId, queryByTestId } = render(<ThreadPanel />);

    fireEvent.click(getByTestId("thread-end"));
    expect(stop).not.toHaveBeenCalled();
    // And the confirmation states the outcome before the click rather than after it.
    expect(queryByTestId("thread-end-confirm")).toBeTruthy();
    expect(document.body.textContent).toContain("Uncommitted work in its worktree is kept");
  });

  it("a_session_held_across_a_webview_reload_can_be_ended_from_its_stored_row", async () => {
    // #300. Graph's Open, Replay and a node click make a stored row active without
    // fetching it, so the answer has to be on the row from the moment it is read back.
    const held = thread().info!;
    useWorkspace.setState({ threads: {}, activeThreadId: null });
    vi.spyOn(api, "threadsRecent").mockResolvedValue([
      {
        id: "thr_c0ffee",
        agent: { runtime_id: "codex", display_name: "Codex" },
        state: "completed",
        task_title: "rename the parser",
        cwd: "/repo",
        created_at: "2026-11-20T10:00:00Z",
        updated_at: "2026-11-20T10:30:00Z",
        has_plan: false,
      },
    ]);
    vi.spyOn(api, "threadInfo").mockResolvedValue(held);
    await useWorkspace.getState().loadRecentThreads();
    useWorkspace.getState().setActiveThread("thr_c0ffee");

    const { findByTestId } = render(<ThreadPanel />);
    expect(await findByTestId("thread-end")).toBeTruthy();
  });

  it("a_stop_that_fails_after_the_session_went_still_takes_end_thread_away", async () => {
    // #315. `thread_stop` can shut the session down and then fail in its worktree cleanup;
    // the registry's answer is read either way, and it is the answer that decides.
    vi.spyOn(api, "threadStop").mockRejectedValue(new Error("git worktree remove failed"));
    const { getByTestId, queryByTestId } = render(<ThreadPanel />);
    fireEvent.click(getByTestId("thread-end"));
    fireEvent.click(getByTestId("thread-end-confirm"));

    await waitFor(() => expect(queryByTestId("thread-end")).toBeNull());
    expect(useWorkspace.getState().threads.thr_c0ffee!.info).toBeNull();
  });

  it("keeps interrupting a turn separate from ending the session", () => {
    // The header control that used to say "Stop" called `thread_interrupt`, which leaves
    // the session and its worktree exactly where they were. Two different actions need
    // two different words.
    const interrupt = vi.spyOn(api, "threadInterrupt").mockResolvedValue(undefined);
    const stop = vi.spyOn(api, "threadStop");
    useWorkspace.setState({ threads: { thr_c0ffee: { ...thread(), state: "executing" } } });
    const { getByText } = render(<ThreadPanel />);

    fireEvent.click(getByText("Interrupt"));
    expect(interrupt).toHaveBeenCalledWith("thr_c0ffee");
    expect(stop).not.toHaveBeenCalled();
  });

  it("offers_no_interrupt_on_a_session_with_a_process_and_no_turn", () => {
    // #314. An idle Codex app-server session keeps its process between turns, and its
    // interrupt with no turn answers success having sent nothing. End Thread stays.
    const { queryByText, getByTestId } = render(<ThreadPanel />);
    expect(queryByText("Interrupt")).toBeNull();
    expect(getByTestId("thread-end")).toBeTruthy();
  });

  it("offers_end_thread_on_a_held_session_whose_agent_has_exited", () => {
    // #300. The registry still holds it, and its registration and worktree are released
    // only by a stop. Without this the Agents surface had nothing that could end it.
    const exited = thread();
    exited.info = { ...exited.info!, running: false, accepts_input: false };
    useWorkspace.setState({ threads: { thr_c0ffee: exited } });
    const { getByTestId } = render(<ThreadPanel />);
    expect(getByTestId("thread-end")).toBeTruthy();
  });
});
