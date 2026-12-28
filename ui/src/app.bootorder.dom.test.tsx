/**
 * @vitest-environment jsdom
 *
 * What the first pane is allowed to wait for at startup.
 *
 * The startup effect in `App.tsx` awaits a `Promise.all` and then restores the session,
 * so anything inside that array is something every pane in the window queues behind —
 * and `Promise.all` waits for the slowest member. That has now been the same defect
 * twice. The first time it was agent discovery, which spawns a subprocess per configured
 * agent and cost 3351 ms of a 4006 ms cold start; the second was `refreshGit`, which runs
 * `git status` porcelain v2 over the working tree and cost 76 ms of the 76 ms the whole
 * array took on this checkout. Both are now started rather than awaited.
 *
 * The rule that came out of it, and the one this file pins: the awaited part of startup
 * may only contain work whose cost the window controls. A read of Tervin's own settings
 * is bounded; a `git status` over somebody's monorepo is not, and neither is a
 * subprocess. What makes a call safe to move is that nothing which opens a pane reads
 * what it writes — `gitStatus` starts `null`, every reader already draws that state, and
 * the window has painted a frame in it before this effect runs at all.
 *
 * A promise that never settles is the instrument, because it is the only one that tells
 * the two arrangements apart. A rejected call settles, and the store catches it, so a
 * backend that is merely absent — which is what the rest of this lane runs against —
 * produces a pane either way.
 *
 * The timings are in `docs/PERFORMANCE.md`. This asserts the shape rather than any
 * number: a threshold in milliseconds inside jsdom would be a claim about the machine
 * running the suite.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, waitFor } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace } from "./app.harness";
import { leaf, serialise } from "./lib/panes";
import { useWorkspace } from "./lib/store";

/** Whether the window asked for the project's Git status at all. */
let gitAsked = 0;

/**
 * The host, with one call that never answers.
 *
 * Only `gitStatus` is given a pending promise. Everything else is left to reject on its
 * own the way the rest of this lane does, so the arrangement under test is the only
 * thing that differs from an ordinary mount.
 */
function backendWhereGitNeverAnswers(): void {
  gitAsked = 0;
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "gitStatus").mockImplementation(() => {
    gitAsked += 1;
    // Never settles: a repository being walked, or one on a filesystem that has gone
    // away. `refreshGit` has no timeout of its own and is not owed one — what it must
    // not do is hold a terminal shut.
    return new Promise<never>(() => {});
  });
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend-1",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
}

beforeAll(installBrowserGaps);

beforeEach(() => {
  resetWorkspace();
  backendWhereGitNeverAnswers();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("what startup waits for", () => {
  it("opens a terminal even though the project's Git status never comes back", async () => {
    await mountApp();

    const s = useWorkspace.getState();
    expect(s.tabs).toHaveLength(1);
    expect(Object.keys(s.panes)).toHaveLength(1);
    // The state every reader of `gitStatus` already draws, and the state the window was
    // in when it painted its first frame. Unchanged is the correct outcome here: the
    // call has not answered, so there is nothing honest to show.
    expect(s.gitStatus).toBeNull();
  });

  it("still asks for the project's Git status, rather than having stopped reading it", async () => {
    await mountApp();

    // The half that makes the test above mean something. Without this, deleting the
    // call entirely would pass it, and the window would have quietly lost the branch
    // name, the ahead/behind counts and the changed-file list.
    expect(gitAsked).toBeGreaterThan(0);
  });
});

describe("a terminal opened while the window starts", () => {
  const s = () => useWorkspace.getState();
  const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
  const saved = JSON.stringify({
    version: 1,
    savedAt: "2026-12-28T00:00:00Z",
    activeTabIndex: 0,
    panes: [{ id: "old", title: "Shell", cwd: "/yesterday" }],
    tabs: [{ title: "yesterday", titlePinned: true, tree: serialise(leaf("old")), activePaneId: "old" }],
  });

  /** ⌘T now, `answer` after it, and both the new terminal and the last session are there. */
  async function openThen(answer: () => void) {
    const save = vi.spyOn(api, "workspaceSave").mockResolvedValue(undefined);
    const retain = vi.spyOn(api, "scrollbackRetain").mockResolvedValue(0);
    // `mountApp` came back with no tab, which is a window still starting.
    expect(s().tabs).toHaveLength(0);
    await act(async () => {
      pressKey(document.body, "t", { meta: true });
      await settle();
    });
    const [opened] = s().tabs;
    const paneId = opened!.activePaneId!;
    expect(s().panes[paneId]).toBeDefined();
    // A window closed or put away now flushes its save, which would be over the last session.
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
      await settle();
    });
    expect(save).not.toHaveBeenCalled();
    expect(retain).not.toHaveBeenCalled();

    await act(async () => {
      answer();
      await settle();
    });
    expect(s().bootstrapped).toBe(true);
    expect(s().tabs.map((tab) => tab.title)).toEqual(["yesterday", opened!.title]);
    expect(s().activeTabId).toBe(opened!.id);
    expect(s().panes[paneId]).toBeDefined();
    expect(api.ptyClose).not.toHaveBeenCalled();

    await act(async () => s().saveSession(() => null));
    const cwds = JSON.parse(save.mock.lastCall![2]).panes.map((pane: { cwd: string }) => pane.cwd);
    expect(cwds).toHaveLength(2);
    expect(cwds).toContain("/yesterday");
  }

  it("a_terminal_opened_while_the_session_is_read_stays_in_front_beside_what_came_back", async () => {
    let answer!: (json: string) => void;
    const load = vi.spyOn(api, "workspaceLoad").mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await mountApp();
    expect(load).toHaveBeenCalled();
    await openThen(() => answer(saved));
  });

  it("a_terminal_opened_before_the_session_is_asked_for_does_not_keep_it_from_coming_back", async () => {
    const load = vi.spyOn(api, "workspaceLoad").mockResolvedValue(saved);
    let refuse!: (why: Error) => void;
    vi.spyOn(api, "environment").mockReturnValue(new Promise((_, reject) => (refuse = reject)));
    await mountApp();
    expect(load).not.toHaveBeenCalled();
    await openThen(() => refuse(new Error("no host")));
  });
});

describe("a last session this window cannot read", () => {
  const s = () => useWorkspace.getState();
  const row = (tabs: unknown, version = 1) =>
    JSON.stringify({ version, savedAt: "", activeTabIndex: 0, panes: [{ id: "old", title: "Shell", cwd: "/yesterday" }], tabs });
  const yesterday = [{ title: "yesterday", titlePinned: true, tree: serialise(leaf("old")), activePaneId: "old" }];
  const said = () => s().notices.some((notice) => /could not read your last session.*is kept/.test(notice));

  /** Every write of a session there is, and all that can ask for one, the debounce included. */
  async function started() {
    const save = vi.spyOn(api, "workspaceSave").mockResolvedValue(undefined);
    const writes = [
      save,
      vi.spyOn(api, "scrollbackSave").mockResolvedValue(undefined),
      vi.spyOn(api, "scrollbackRetain").mockResolvedValue(0),
    ];
    vi.spyOn(api, "workspaceList").mockResolvedValue([]);
    await mountApp();
    await waitFor(() => expect(s().bootstrapped).toBe(true), { timeout: 4000 });
    await act(async () => {
      window.dispatchEvent(new Event("pagehide"));
      await s().saveSession(() => "what it printed");
      await new Promise((resolve) => setTimeout(resolve, 1400));
    });
    return { save, writes };
  }

  it.each([
    ["a read that fails each time", () => Promise.reject(new Error("database is locked"))],
    ["damaged JSON", async () => '{"version":1,"tabs":[{'],
    ["a newer version", async () => row(yesterday, 99)],
    ["tabs that are none", async () => row([{ title: "yesterday", tree: "junk" }])],
    ["no tabs at all in what was read", async () => '{"version":1}'],
  ])("is_kept_and_said_and_nothing_here_writes_over_it: %s", async (_, load) => {
    vi.spyOn(api, "workspaceLoad").mockImplementation(load);
    const { save, writes } = await started();
    expect(s().tabs).toHaveLength(1);
    expect(said()).toBe(true);
    for (const write of writes) expect(write).not.toHaveBeenCalled();

    // Switched off, it is deleted as any session is, and from then on this window has its own.
    await act(async () => {
      s().setAppearance({ restoreSession: false });
      await s().forgetSession();
    });
    expect(save.mock.lastCall![2]).toBe("");
    await act(async () => {
      s().setAppearance({ restoreSession: true });
      await s().saveSession(() => null);
    });
    expect(JSON.parse(save.mock.lastCall![2]).tabs).toHaveLength(1);
  });

  it("is_read_again_where_the_first_reads_fail_and_then_comes_back", async () => {
    const load = vi
      .spyOn(api, "workspaceLoad")
      .mockRejectedValueOnce(new Error("database is locked"))
      .mockRejectedValueOnce(new Error("database is locked"))
      .mockResolvedValue(row(yesterday));
    const { save } = await started();
    expect(load).toHaveBeenCalledTimes(3);
    expect(s().tabs.map((tab) => tab.title)).toEqual(["yesterday"]);
    expect(said()).toBe(false);
    expect(save).toHaveBeenCalled();
  });

  it.each([
    ["no row", null],
    ["a deleted one", ""],
    ["a window left with no tab", JSON.stringify({ version: 1, savedAt: "", tabs: [], panes: [], activeTabIndex: 0 })],
  ])("is_not_what_nothing_saved_is: %s", async (_, saved) => {
    vi.spyOn(api, "workspaceLoad").mockResolvedValue(saved);
    const { save } = await started();
    expect(said()).toBe(false);
    expect(JSON.parse(save.mock.lastCall![2]).tabs).toHaveLength(1);
  });
});
