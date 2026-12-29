/**
 * @vitest-environment jsdom
 *
 * An idle agent Tervin paused (#1006): the time in Settings, and which pane the host is told has
 * the keyboard.
 */

import { afterEach, beforeEach, expect, it } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ShellSection } from "./surfaces/settings/terminal";
import { DEFAULT_APPEARANCE, paneLookedAt, useWorkspace, type Pane } from "./lib/store";

const pane = (over: Partial<Pane> = {}): Pane => ({
  id: "pane-1",
  title: "Shell",
  cwd: "/repo",
  threadId: null,
  exited: false,
  exitCode: null,
  bell: false,
  ...over,
});

beforeEach(() => {
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE }, panes: { "pane-1": pane() } });
});
afterEach(cleanup);

it("agents_are_never_paused_until_a_time_is_chosen_and_a_time_from_the_file_is_shown", () => {
  render(<ShellSection />);
  const pressed = () =>
    screen.getByRole("group", { name: "Pause idle agents" }).querySelector("[data-pressed]")?.textContent;
  expect(pressed()).toBe("Never");
  fireEvent.click(screen.getByRole("button", { name: "30 min" }));
  expect(useWorkspace.getState().appearance.pauseAgentsAfter).toBe(30);
  cleanup();

  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, pauseAgentsAfter: 45 } });
  render(<ShellSection />);
  expect(pressed()).toBe("45 min");
});

it("the_host_is_told_the_pane_with_the_keyboard_by_its_own_id_and_none_from_another_surface", () => {
  const looked = () => paneLookedAt(useWorkspace.getState());
  useWorkspace.setState({
    surface: "terminal",
    activeTabId: "t",
    tabs: [{ id: "t", title: "", root: null, activePaneId: "pane-1" }] as never,
    panes: { "pane-1": pane({ backendId: "host-7" }) },
  });
  expect(looked()).toBe("host-7");
  useWorkspace.setState({ surface: "board" });
  expect(looked()).toBeNull();
});

it("a_pause_is_kept_on_its_own_pane_and_one_for_a_pane_that_is_gone_is_nothing", () => {
  const { setPaneAgentPaused } = useWorkspace.getState();
  setPaneAgentPaused("pane-1", true);
  setPaneAgentPaused("pane-9", true);
  expect(useWorkspace.getState().panes["pane-1"]?.agentPaused).toBe(true);
  expect(Object.keys(useWorkspace.getState().panes)).toEqual(["pane-1"]);
});
