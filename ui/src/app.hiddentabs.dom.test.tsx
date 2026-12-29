/**
 * @vitest-environment jsdom
 *
 * The tab strip hidden, the close button's side, and a broadcast said on the tabs (#1007).
 *
 * jsdom lays nothing out, so what a hidden strip gives back in height is not claimed here; that the
 * band holds nothing, which is what `terminal.css` collapses it on, is.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, screen, within } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { runAction } from "./App";
import { useWorkspace, type Pane } from "./lib/store";

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1600);
});
beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
});
afterEach(cleanup);

const store = () => useWorkspace.getState();
const pane = (id: string): Pane => ({
  id,
  title: id,
  cwd: `/${id}`,
  threadId: null,
  exited: false,
  exitCode: null,
  bell: false,
});
const strip = () => document.querySelector('[data-testid="pane-tab-strip"]');
const toggle = () => act(async () => void runAction("tabstrip.toggle", null));

/** Three tabs, api in front, then web and logs. */
async function threeTabs(): Promise<void> {
  await mountApp();
  await act(async () => {
    const first = store().tabs[0]!;
    store().renameTab(first.id, "api");
    for (const name of ["web", "logs"]) {
      const tab = store().addTab();
      store().addPane(pane(name), tab);
      store().renameTab(tab, name);
    }
    store().setActiveTab(first.id);
  });
}

function openMenu(): HTMLElement {
  act(() => fireEvent.click(screen.getByTestId("hidden-tabs")));
  return screen.getByRole("menu");
}

describe("the strip hidden", () => {
  it("is_drawn_by_default_and_hidden_in_every_position_without_a_pane_mounted_again", async () => {
    await threeTabs();
    expect(strip()).not.toBeNull();
    expect(screen.queryByTestId("hidden-tabs")).toBeNull();
    const drawn = document.querySelector("[data-pane]");

    for (const tabBarPosition of ["top", "bottom", "left", "right"] as const) {
      act(() => store().setAppearance({ tabBarPosition }));
      await toggle();
      expect(strip(), tabBarPosition).toBeNull();
      expect(document.querySelector(".terminal-band-bare")?.childNodes, tabBarPosition).toHaveLength(0);
      expect(document.querySelector("[data-pane]")).toBe(drawn);
      // The window's buttons and its handle are the sidebar's.
      expect(screen.getByTestId("sidebar-head").hasAttribute("data-tauri-drag-region")).toBe(true);
      await toggle();
      expect(strip(), tabBarPosition).not.toBeNull();
    }
  });

  it("takes_no_width_from_the_panes_where_the_strip_was_at_the_side", async () => {
    // A width with room for the pinned Agents panel only where no strip stands beside the panes.
    setWindowWidth(1360);
    await threeTabs();
    act(() => store().setAppearance({ tabBarPosition: "left" }));
    expect(store().agentsPanelForceClosed).toBe(true);
    await toggle();
    expect(store().agentsPanelForceClosed).toBe(false);
    setWindowWidth(1600);
  });

  it("says_which_tabs_want_you_and_which_ended_and_goes_to_one", async () => {
    await threeTabs();
    await toggle();
    expect(screen.getByTestId("hidden-tabs").textContent).toBe("3 tabs");

    act(() =>
      useWorkspace.setState((s) => ({
        panes: { ...s.panes, web: { ...s.panes.web!, bell: true }, logs: { ...s.panes.logs!, exited: true } },
      })),
    );
    expect(screen.getByTestId("hidden-tabs").textContent).toContain("1 waiting on you");
    expect(screen.getByTestId("hidden-tabs").textContent).toContain("1 finished or ended");

    const rows = within(openMenu()).getAllByTestId("hidden-tab");
    expect(rows.map((row) => row.textContent)).toEqual(["api", "webwaiting on you", "logsa pane has exited"]);
    // A mute is said on the strip's tab, so it is said here too (#1011).
    act(() =>
      useWorkspace.setState((s) => ({ tabs: s.tabs.map((tab) => (tab.title === "web" ? { ...tab, muted: true } : tab)) })),
    );
    expect(rows[1]!.querySelector("[data-tab-muted]")?.textContent).toBe("muted");
    act(() => fireEvent.click(rows[2]!));
    expect(store().tabs.find((tab) => tab.id === store().activeTabId)!.title).toBe("logs");
  });

  it("brings_the_strip_back_from_the_menu_and_says_it_all_in_the_rail", async () => {
    await threeTabs();
    await toggle();
    act(() => {
      useWorkspace.setState((s) => ({ railExpanded: false, panes: { ...s.panes, web: { ...s.panes.web!, bell: true } } }));
    });
    expect(screen.getByTestId("hidden-tabs").getAttribute("aria-label")).toBe("3 tabs: 1 waiting on you");
    const back = within(openMenu()).getByText("Show the tab strip");
    act(() => fireEvent.click(back));
    expect(strip()).not.toBeNull();
    expect(screen.queryByTestId("hidden-tabs")).toBeNull();
  });
});

describe("the close button", () => {
  it("is_at_the_right_unless_it_is_set_to_the_left", async () => {
    await threeTabs();
    const close = () => document.querySelector<HTMLElement>("[data-tab-close]")!.style;
    expect([close().left, close().right]).toEqual(["", "2px"]);
    act(() => store().setAppearance({ tabCloseSide: "left" }));
    expect([close().left, close().right]).toEqual(["2px", ""]);
  });
});

describe("a broadcast over tabs", () => {
  const cover = () => {
    const front = store().tabs.find((tab) => tab.id === store().activeTabId)!;
    const web = store().tabs.find((tab) => tab.title === "web")!;
    useWorkspace.setState({
      broadcast: { tabId: front.id, paneIds: [front.activePaneId!, "web"], others: { web: web.id } },
    });
  };

  it("is_said_on_each_tab_it_reaches_also_in_a_collapsed_group", async () => {
    await threeTabs();
    act(() => {
      cover();
      for (const name of ["web", "logs"]) store().setTabGroup(store().tabs.find((tab) => tab.title === name)!.id, "g");
      store().setGroupCollapsed("g", true);
    });
    const tabs = [...document.querySelectorAll('[role="tab"][data-tab]')];
    expect(tabs.map((tab) => tab.querySelector("[data-tab-broadcast]")?.textContent)).toEqual(["broadcast", "broadcast"]);
    expect(tabs[1]!.querySelector("[data-tab-broadcast]")!.getAttribute("title")).toContain("“web”");
  });

  it("is_said_in_the_sidebar_while_the_strip_is_hidden", async () => {
    await threeTabs();
    await toggle();
    act(cover);
    expect(screen.getByTestId("hidden-tabs").textContent).toContain("Broadcast is on");
    expect(within(openMenu()).getAllByTestId("hidden-tab")[1]!.textContent).toBe("webbroadcast reaches “web”");
  });

  it("a_tab_that_closes_leaves_it_whichever_tab_it_began_in", async () => {
    await threeTabs();
    act(() => {
      cover();
      const logs = store().tabs.find((tab) => tab.title === "logs")!;
      useWorkspace.setState((s) => ({
        broadcast: {
          ...s.broadcast!,
          paneIds: [...s.broadcast!.paneIds, "logs"],
          others: { ...s.broadcast!.others, logs: logs.id },
        },
      }));
      store().closeTab(store().broadcast!.tabId);
    });
    expect(store().broadcast?.paneIds).toEqual(["web", "logs"]);
    // A pane in another tab than the one it was added in is not a member.
    act(() => store().movePaneToTab("web", store().tabs.find((tab) => tab.title === "logs")!.id));
    expect(store().broadcast).toBeNull();
  });
});
