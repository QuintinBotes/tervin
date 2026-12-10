/**
 * @vitest-environment jsdom
 *
 * Board rules in Settings, Advanced (spec 012, T033).
 *
 * The two commands are stubbed in the shapes `crates/tervin-app/src/work.rs` answers in,
 * because a jsdom process has no Tauri host. What the host refuses, which project a save
 * lands in and how a trip is cleared are asserted against a real board file in
 * `crates/tervin-app/tests/board_rules.rs`; this file asserts what the row says and sends.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { SettingsSurface } from "./SettingsSurface";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

const TRIPPED_AT = "2026-11-19T09:42:00Z";
const SUB = "Turned itself off at 10:42: it moved AUTH-107 10 times after one change, and its 11th move was not made.";

function rule(over: Partial<api.BoardRule> = {}): api.BoardRule {
  return {
    id: "rule_1",
    project_root: "/Users/q/Projects/tervin",
    when_status: "ready",
    move_to: "ready_for_agent",
    enabled: true,
    tripped_at: null,
    sub: "",
    created_at: "2026-11-19T09:00:00Z",
    updated_at: "2026-11-19T09:00:00Z",
    ...over,
  };
}

beforeEach(() => {
  useWorkspace.setState({ panes: {}, tabs: [], notices: [], workspaceDirOpen: false });
  vi.spyOn(api, "boardRuleSave").mockImplementation(async (draft) =>
    rule({ id: draft.id ?? "rule_new", enabled: draft.enabled }),
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function boardRulesSection() {
  const rendered = render(<SettingsSurface />);
  fireEvent.click(rendered.getByTestId("settings-nav-boardRules"));
  await act(async () => {});
  return rendered;
}

describe("a board rule's row", () => {
  it("a_tripped_rule_is_off_and_its_row_says_when_and_why", async () => {
    vi.spyOn(api, "boardRuleList").mockResolvedValue([
      rule({ enabled: false, tripped_at: TRIPPED_AT, sub: SUB }),
    ]);
    const rendered = await boardRulesSection();
    const row = await rendered.findByTestId("board-rule-rule_1");
    expect(row.textContent).toContain("board");
    expect(row.textContent).toContain("When a Task moves into Ready, move it to Ready for agent.");
    expect(row.textContent).toContain("Off");
    expect(row.textContent).toContain(SUB);
    expect(rendered.container.textContent).toContain(
      "At most 10 moves per rule after one change. A rule that trips it turns itself off and says so here.",
    );

    // Turning it on from the row that shows the trip carries that trip.
    await act(async () => {
      fireEvent.click(within(row).getByRole("switch"));
    });
    expect(api.boardRuleSave).toHaveBeenCalledWith({
      id: "rule_1",
      whenStatus: "ready",
      moveTo: "ready_for_agent",
      enabled: true,
      seenTrippedAt: TRIPPED_AT,
    });
  });

  it("a_rule_that_never_tripped_is_saved_without_a_trip_and_a_refusal_is_drawn_in_its_words", async () => {
    vi.spyOn(api, "boardRuleList").mockResolvedValue([rule()]);
    vi.mocked(api.boardRuleSave).mockRejectedValueOnce({
      code: "board_rule_refused",
      message: "The board does not allow a move from ready_for_agent to backlog.",
    });
    const rendered = await boardRulesSection();
    const row = await rendered.findByTestId("board-rule-rule_1");
    await act(async () => {
      fireEvent.click(within(row).getByRole("switch"));
    });
    expect(api.boardRuleSave).toHaveBeenCalledWith({
      id: "rule_1",
      whenStatus: "ready",
      moveTo: "ready_for_agent",
      enabled: false,
    });
    expect(rendered.getByTestId("board-rules-problem").textContent).toContain(
      "The board does not allow a move from ready_for_agent to backlog.",
    );
  });
});

describe("a project switch", () => {
  it("drops_the_rows_of_the_project_the_window_left_and_reads_the_new_ones", async () => {
    // #402's sibling: the rows were read once, and a switch toggled from one of them would
    // save another project's rule against the one the window is in now.
    const inProject = (root: string) =>
      useWorkspace.setState((s) => ({
        environment: { ...(s.environment ?? {}), project_root: root } as api.ShellEnvironment,
      }));
    inProject("/projects/x");
    vi.spyOn(api, "boardRuleList").mockResolvedValue([rule()]);
    const rendered = await boardRulesSection();
    await rendered.findByTestId("board-rule-rule_1");

    vi.mocked(api.boardRuleList).mockResolvedValue([]);
    await act(async () => inProject("/projects/y"));

    await waitFor(() => expect(rendered.queryByTestId("board-rule-rule_1")).toBeNull());
    expect(api.boardRuleList).toHaveBeenCalledTimes(2);
  });
});
