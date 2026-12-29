/**
 * @vitest-environment jsdom
 *
 * Which panes let go of their WebGL drawing, decided by what is on screen (#927).
 *
 * `terminal/drawing.dom.test.ts` holds what a release and a return do to one terminal. This is
 * the whole workspace, with the real addon over a stand-in for the GPU: a hidden tab, a pane
 * behind a zoom and every pane behind another surface rest, and what can be seen never does.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { attached, contexts, installGpu } from "./gpu.harness";
import * as api from "./lib/api";
import { useWorkspace } from "./lib/store";
import { attachedRenderers } from "./components/TerminalPane";
import { REST_AFTER_MS } from "./terminal/drawing";

let spawned = 0;
let run = 0;
let removeGpu: () => void;

const store = () => useWorkspace.getState();
const pane = (name: string) => ({
  id: `${name}-${run}`,
  title: "Shell",
  cwd: "/",
  threadId: null,
  exited: false,
  exitCode: null,
  bell: false,
});

/** The panes drawn with WebGL now, by id. */
const drawn = () => attached().map((c) => c.canvas.closest("[data-pane]")!.getAttribute("data-pane")!);

async function panesReady(count: number): Promise<void> {
  await vi.waitFor(async () => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 5));
    });
    expect(spawned).toBe(count);
  });
}

/** Do `change`, then let `ms` pass with nobody touching anything. */
async function wait(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** The first pane, and a second one in a tab of its own, which is the tab in front. */
async function twoTabs(): Promise<{ first: string; firstTab: string; second: string; secondTab: string }> {
  await mountApp();
  await panesReady(1);
  const firstTab = store().activeTabId!;
  const first = store().tabs[0]!.activePaneId!;
  const second = pane("second");
  // From here, so that a pane sent out of sight is timed by the test's clock.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"], shouldAdvanceTime: true });
  await act(async () => {
    const tab = store().addTab();
    store().addPane(second, tab);
    store().setActiveTab(tab);
  });
  await panesReady(2);
  return { first, firstTab, second: second.id, secondTab: store().activeTabId! };
}

beforeAll(installBrowserGaps);

beforeEach(() => {
  run += 1;
  spawned = 0;
  setWindowWidth(1400);
  resetWorkspace();
  // `twoTabs` changes the clock after the first pane is up, so that pane's blink is a real timer
  // that the test's clock cannot cancel, and it fires into a window that has gone.
  useWorkspace.setState((s) => ({ appearance: { ...s.appearance, cursorBlink: false } }));
  localStorage.removeItem("tervin.renderer.force");
  removeGpu = installGpu();
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async () => ({
    pane_id: `backend-${run}-${++spawned}`,
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  }));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  removeGpu();
});

describe("what rests", () => {
  it("a_tab_out_of_sight_rests_and_is_drawn_again_in_the_turn_it_is_shown", async () => {
    const { first, firstTab, second } = await twoTabs();
    expect(drawn().sort()).toEqual([first, second].sort());
    await wait(REST_AFTER_MS + 100);
    expect(drawn()).toEqual([second]);
    // Not a frame later: a paint can come as soon as this returns.
    act(() => store().setActiveTab(firstTab));
    expect(drawn().sort()).toEqual([first, second].sort());
    expect(attached().at(-1)!.draws).toBeGreaterThan(0);
    expect(api.ptyClose).not.toHaveBeenCalled();
  });

  it("going_round_the_tabs_makes_no_context", async () => {
    const { firstTab, secondTab } = await twoTabs();
    for (let i = 0; i < 4; i++) {
      act(() => store().setActiveTab(i % 2 ? secondTab : firstTab));
      await wait(REST_AFTER_MS / 2);
    }
    expect(contexts).toHaveLength(2);
    expect(attached()).toHaveLength(2);
  });

  it("both_halves_of_a_split_on_screen_are_kept_and_a_zoom_rests_the_one_it_hides", async () => {
    const { first, second } = await twoTabs();
    const half = pane("half");
    await act(async () => store().splitFocusedPane("row", half));
    await panesReady(3);
    await wait(REST_AFTER_MS + 100);
    expect(drawn()).not.toContain(first);
    expect(drawn().sort()).toEqual([second, half.id].sort());

    act(() => store().setActivePane(second));
    act(() => store().toggleZoom());
    await wait(1_000);
    expect(drawn()).toContain(half.id);
    await wait(REST_AFTER_MS);
    expect(drawn()).toEqual([second]);
    act(() => store().toggleZoom());
    expect(drawn().sort()).toEqual([second, half.id].sort());
  });

  it("behind_settings_every_pane_rests_and_none_is_reported_as_fallen_back", async () => {
    await twoTabs();
    act(() => store().setSurface("settings"));
    await wait(REST_AFTER_MS + 100);
    expect(drawn()).toEqual([]);
    expect(attachedRenderers()).toEqual(["webgl"]);
    expect(localStorage.getItem("tervin.renderer.fellBack")).toBeNull();
    act(() => store().setSurface("terminal"));
    expect(drawn()).toHaveLength(1);
  });

  it("a_resting_pane_moved_into_the_tab_in_front_is_drawn_there", async () => {
    const { first, secondTab, second } = await twoTabs();
    await wait(REST_AFTER_MS + 100);
    expect(drawn()).toEqual([second]);
    await act(async () => store().movePaneToTab(first, secondTab));
    act(() => store().setActiveTab(secondTab));
    expect(drawn().sort()).toEqual([first, second].sort());
    expect(api.ptyClose).not.toHaveBeenCalled();
  });

  it("a_pane_closed_while_its_delay_runs_is_not_touched_when_it_ends", async () => {
    const { first, second } = await twoTabs();
    await wait(REST_AFTER_MS / 2);
    await act(async () => store().removePane(first));
    await wait(REST_AFTER_MS);
    expect(drawn()).toEqual([second]);
    expect(contexts).toHaveLength(2);
  });

  it("with_dom_pinned_no_pane_ever_asks_for_a_context", async () => {
    localStorage.setItem("tervin.renderer.force", "dom");
    const { firstTab } = await twoTabs();
    await wait(REST_AFTER_MS + 100);
    act(() => store().setActiveTab(firstTab));
    expect(contexts).toHaveLength(0);
  });
});
