/**
 * @vitest-environment jsdom
 *
 * Fork, in a Thread's menu (#915): offered where the runtime declared it, off with a reason
 * everywhere else, and asked before it is done because uncommitted changes stay behind. The
 * host's half is `crates/tervin-app/tests/thread_fork.rs`.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { ThreadsColumn } from "./ThreadsColumn";

const NOTE = "Seen copying a conversation, and no further.";
const partial = { fork: { level: "partial", note: NOTE } } as unknown as api.Capabilities;
const idle = { running: true, accepts_input: true, turn_active: false } as unknown as api.ThreadInfo;

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_parent",
    profileId: "",
    runtimeId: "codex",
    title: "tidy the README",
    state: "idle",
    events: [],
    capabilities: partial,
    permissions: null,
    paneId: null,
    info: idle,
    ...over,
  };
}

function show(...threads: ThreadView[]) {
  useWorkspace.setState({ threads: Object.fromEntries(threads.map((one) => [one.id, one])) });
  render(<ThreadsColumn />);
}

const forkItem = () => menuItem("Fork into a new worktree");

async function menuItem(label: string): Promise<HTMLElement> {
  fireEvent.click(document.querySelector<HTMLElement>('[aria-label="More actions"]')!);
  return waitFor(() => {
    const found = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (item) => item.textContent === label,
    );
    if (!found) throw new Error(`no ${label} in the menu`);
    return found;
  });
}

const off = (item: HTMLElement) =>
  item.hasAttribute("data-disabled") || item.getAttribute("aria-disabled") === "true";

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({
    surface: "terminal",
    threads: {},
    activeThreadId: null,
    pendingApprovals: [],
    costPoints: {},
    tasks: [],
    agents: null,
    keybindings: {},
    threadsLoaded: "loaded",
    notices: [],
  });
});

describe("forking a Thread from its menu", () => {
  it("says_uncommitted_changes_stay_behind_before_it_forks_and_forks_only_on_the_answer", async () => {
    const fork = vi
      .spyOn(api, "threadFork")
      .mockResolvedValue({ thread_id: "thr_fork", attachment_notices: [] } as unknown as api.ThreadStartResponse);
    show(thread());

    const item = await forkItem();
    expect(off(item)).toBe(false);
    // The caveat the adapter declared is in front of the person where the control is.
    expect(document.body.textContent).toContain(NOTE);
    fireEvent.click(item);

    const confirm = await waitFor(() => document.querySelector<HTMLElement>('[data-testid="threads-fork-confirm"]')!);
    expect(confirm).not.toBeNull();
    expect(document.body.textContent).toContain("Uncommitted changes are not carried over.");
    expect(fork).not.toHaveBeenCalled();

    fireEvent.click(confirm);
    await waitFor(() => expect(fork).toHaveBeenCalledWith("thr_parent"));
    await waitFor(() => expect(useWorkspace.getState().activeThreadId).toBe("thr_fork"));
    expect(useWorkspace.getState().notices.join(" ")).toContain("Uncommitted changes were not carried over");
  });

  it("is_off_with_the_reason_wherever_a_fork_would_be_refused", async () => {
    const reason = "Not seen here. Paste it into a new Thread.";
    const role = { id: "r", name: "Coder", glyph: null, colour: "#fff" } as unknown as api.ThreadRole;
    const cases: [Partial<ThreadView>, string][] = [
      [{ capabilities: { fork: { level: "unsupported", reason } } as unknown as api.Capabilities }, reason],
      // Declared by nothing: silence is not support.
      [{ capabilities: null }, "has not seen this runtime copy a conversation"],
      [{ info: { ...idle, turn_active: true } }, "a turn is in flight"],
      [{ role }, "works on a Task"],
      [{ info: null, storedOnly: true, resumable: { can: true }, canFork: false }, "no record of a conversation it can copy"],
      [{ onTask: true }, "works on a Task"],
    ];
    for (const [over, why] of cases) {
      cleanup();
      show(thread(over));
      expect(off(await forkItem()), why).toBe(true);
      expect(document.body.textContent).toContain(why);
    }
  });

  it("offers_a_thread_read_back_after_a_restart_by_what_its_adapter_declares", async () => {
    useWorkspace.setState({ agents: { profiles: [], forks: { codex: partial.fork } } as unknown as api.AgentsOverview });
    show(thread({ capabilities: null, info: null, storedOnly: true, canFork: true }));
    expect(off(await forkItem())).toBe(false);
  });

  it("puts_the_hosts_refusal_in_front_of_the_person", async () => {
    vi.spyOn(api, "threadFork").mockRejectedValue({ code: "fork_no_worktree", message: "Tervin could not cut a new worktree." });
    show(thread());
    fireEvent.click(await forkItem());
    fireEvent.click(await waitFor(() => document.querySelector<HTMLElement>('[data-testid="threads-fork-confirm"]')!));
    await waitFor(() => expect(useWorkspace.getState().notices.join(" ")).toContain("could not cut a new worktree"));
    expect(useWorkspace.getState().activeThreadId).toBeNull();
  });

  it("names_the_parent_on_the_forks_card_also_after_a_restart_and_after_the_parent_is_forgotten", async () => {
    vi.spyOn(api, "threadInfo").mockResolvedValue(null);
    vi.spyOn(api, "threadsRecent").mockResolvedValue([
      {
        id: "thr_fork",
        agent: { runtime_id: "codex", display_name: "Codex" },
        state: "completed",
        task_title: "Fork of tidy the README",
        cwd: "/w",
        created_at: "",
        updated_at: "",
        resume_id: "s",
        launch: { profile_id: "cx", can_fork: true },
        lineage: { parent: "thr_parent" },
      } as unknown as api.StoredThread,
    ]);
    useWorkspace.setState({ threads: { thr_parent: thread() } });
    await useWorkspace.getState().loadRecentThreads();
    expect(useWorkspace.getState().threads.thr_fork).toMatchObject({ canFork: true, onTask: false });
    render(<ThreadsColumn />);
    const from = () => document.querySelector('[data-testid="threads-forked-from"]')?.textContent;
    expect(from()).toBe("Forked from “tidy the README”");

    cleanup();
    const { thr_parent: _gone, ...left } = useWorkspace.getState().threads;
    useWorkspace.setState({ threads: left });
    render(<ThreadsColumn />);
    expect(from()).toBe("Forked from a Thread this window does not list");
  });
});

describe("shortening a conversation from its menu", () => {
  const LABEL = "Shorten the conversation";
  const can = { compact: { level: "partial", note: "Its own command." } } as unknown as api.Capabilities;

  it("is_asked_first_and_the_agent_is_asked_only_on_the_answer", async () => {
    const compact = vi.spyOn(api, "threadCompact").mockResolvedValue(undefined);
    show(thread({ capabilities: can }));
    const item = await menuItem(LABEL);
    expect(document.body.textContent).toContain("Its own command.");
    fireEvent.click(item);
    const confirm = await waitFor(() => document.querySelector<HTMLElement>('[data-testid="threads-shorten-confirm"]')!);
    expect(document.body.textContent).toContain("it cannot be undone here");
    expect(compact).not.toHaveBeenCalled();
    fireEvent.click(confirm);
    await waitFor(() => expect(compact).toHaveBeenCalledWith("thr_parent"));
  });

  it("is_off_with_the_reason_where_the_agent_has_no_way_or_is_at_work", async () => {
    const none = { compact: { level: "unsupported", reason: "It has no way to." } } as unknown as api.Capabilities;
    const cases: [Partial<ThreadView>, string][] = [
      [{ capabilities: none }, "It has no way to."],
      [{ capabilities: null }, "Tervin knows of no way"],
      [{ capabilities: can, info: null }, "holds no session of this Thread to ask"],
      [{ capabilities: can, info: { ...idle, turn_active: true } }, "Shorten the conversation when it ends"],
    ];
    for (const [over, why] of cases) {
      cleanup();
      show(thread(over));
      expect(off(await menuItem(LABEL)), why).toBe(true);
      expect(document.body.textContent).toContain(why);
    }
  });
});
