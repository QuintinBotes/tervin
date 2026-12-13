/**
 * @vitest-environment jsdom
 *
 * Reopening a tab or pane that was just closed (#563): ⇧⌘T brings back the arrangement and its
 * output as a new shell in the old directory, and never starts what the closed pane ran.
 *
 * The backend is mocked the way `app.tabclose.dom.test.tsx` mocks it, and for its reason:
 * what is under test is what `App` asks `pty_spawn` for after a close and a reopen.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace, setWindowWidth } from "./app.harness";
import { useWorkspace, type Pane } from "./lib/store";
import { listPanes } from "./lib/panes";
import { REOPEN_WINDOW_MS } from "./lib/reopen";

let spawned: api.SpawnRequest[];

function backend(): void {
  spawned = [];
  vi.spyOn(api, "on").mockResolvedValue(() => {});
  vi.spyOn(api, "ptySpawn").mockImplementation(async (request) => {
    spawned.push(request);
    return {
      pane_id: `backend-${spawned.length}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
}

async function settle(ticks = 4): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

async function spawns(count: number): Promise<void> {
  for (let i = 0; i < 60 && spawned.length < count; i++) await settle(1);
  if (spawned.length < count) throw new Error(`only ${spawned.length} of ${count} panes spawned`);
  await settle();
}

function pane(id: string, cwd: string, over: Partial<Pane> = {}): Pane {
  return { id, title: "Shell", cwd, threadId: null, exited: false, exitCode: null, bell: false, ...over };
}

function chord(container: HTMLElement, key: string, mods: { shift?: boolean } = {}) {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  return pressKey(input ?? document.body, key, { meta: true, ...mods });
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("reopening what was closed", () => {
  it("brings_a_closed_tab_back_as_a_new_shell_in_its_directory_without_running_its_program", async () => {
    backend();
    const { container } = await mountApp();
    await spawns(1);
    await act(async () => {
      const s = useWorkspace.getState();
      s.addPane(pane("pane-top", "/proj/top", { program: "htop" }), s.addTab());
    });
    await spawns(2);
    expect(spawned[1]).toMatchObject({ cwd: "/proj/top", program: "htop" });

    chord(container, "w", { shift: true });
    expect(useWorkspace.getState().tabs).toHaveLength(1);

    chord(container, "t", { shift: true });
    await spawns(3);

    const s = useWorkspace.getState();
    expect(s.tabs).toHaveLength(2);
    const back = s.panes[s.tabs[1]!.activePaneId!]!;
    expect(back.cwd).toBe("/proj/top");
    expect(back.reopened).toBeDefined();
    // A shell, not `htop` again: a reopen runs nothing nobody typed.
    expect(spawned[2]!.cwd).toBe("/proj/top");
    expect(spawned[2]!.program ?? null).toBeNull();
  });

  it("puts_a_closed_pane_back_where_it_was_in_its_tab", async () => {
    backend();
    const { container } = await mountApp();
    await spawns(1);
    const first = useWorkspace.getState().tabs[0]!.activePaneId!;
    await act(async () => {
      useWorkspace.getState().splitFocusedPane("column", pane("pane-low", "/proj/low"));
    });
    await spawns(2);
    // ⌘W closes the focused pane, so the one being closed is the one with focus.
    await act(async () => useWorkspace.getState().setActivePane("pane-low"));

    chord(container, "w");
    expect(listPanes(useWorkspace.getState().tabs[0]!.root!)).toEqual([first]);

    chord(container, "t", { shift: true });
    await spawns(3);

    const tab = useWorkspace.getState().tabs[0]!;
    expect(useWorkspace.getState().tabs).toHaveLength(1);
    const ids = listPanes(tab.root!);
    expect(ids).toHaveLength(2);
    expect(ids[0]).toBe(first);
    expect(tab.root).toMatchObject({ type: "split", direction: "column" });
    expect(useWorkspace.getState().panes[ids[1]!]!.cwd).toBe("/proj/low");
  });

  it("says_there_is_nothing_once_the_minute_has_passed", async () => {
    backend();
    const { container } = await mountApp();
    await spawns(1);
    chord(container, "w", { shift: true });
    const [closed] = useWorkspace.getState().recentlyClosed;
    expect(closed).toBeDefined();

    vi.spyOn(Date, "now").mockReturnValue(closed!.closedAt + REOPEN_WINDOW_MS);
    chord(container, "t", { shift: true });
    expect(useWorkspace.getState().tabs).toEqual([]);
    expect(useWorkspace.getState().notices).toContainEqual(expect.stringContaining("nothing to reopen"));
  });
});
