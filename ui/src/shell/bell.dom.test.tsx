/**
 * @vitest-environment jsdom
 *
 * The bell: a badge that equals its list, and a row per thing that is waiting.
 *
 * Two claims carry the rest. **The badge is the length of the list**, so a number nobody
 * can account for by opening the panel is a failure rather than a rounding; and **each
 * waiting row names the deadline it is under**, which is the fact a person cannot work out
 * from the row and the one the design's own table spells out: an ACP agent waits for as
 * long as you take, and a Claude Code hook is held for its hold, a few seconds or about a
 * minute, and then the tool call is denied.
 *
 * The list is derived rather than stored, which is what the last test is about: nothing
 * writes a notification anywhere, so answering a request removes its row by arithmetic
 * rather than by a second update somebody has to remember to send.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import type * as api from "../lib/api";
import { useWorkspace, type FinishedBlock, type ThreadView } from "../lib/store";
import { Bell } from "./Bell";

/** A request as the rules engine hands one over, with only what the bell reads set. */
function request(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  const made: api.ApprovalRequest = {
    id: "req_1",
    action: "rm -rf ./build",
    kind: "command",
    cwd: "/Users/dev/proj",
    host: "local",
    thread_id: "thr_1",
    actor: "claude",
    risk: {
      level: "high",
      categories: [],
      reasons: [],
      side_effects: [],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Deletes a directory",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [],
    ...over,
  };
  // A hook request is made the length of its hold before it expires; an older runtime's
  // hold is three and a half seconds, which is what these rows read back.
  const until = Date.parse(made.holds_until ?? "");
  if (Number.isFinite(until) && over.created_at === undefined) {
    made.created_at = new Date(until - 3_500).toISOString();
  }
  return made;
}

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_1",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "apply the pending migration",
    state: "awaiting_input",
    events: [],
    capabilities: null,
    permissions: null,
    info: null,
    ...over,
  };
}

/** A command that ended in a pane nobody was looking at, as the store records one. */
function finished(command: string, status: api.BlockStatus): FinishedBlock {
  return { blockId: "blk_1", paneId: "pane_1", command, status };
}

/** The bell, with its panel open. */
function open() {
  const view = render(<Bell />);
  fireEvent.click(view.getByTestId("bell"));
  return view;
}

beforeEach(() => {
  useWorkspace.setState({
    pendingApprovals: [],
    threads: {},
    finishedBlocks: {},
    unseenLogErrors: 0,
    surface: "terminal",
  });
});

afterEach(() => cleanup());

describe("the badge", () => {
  it("is_absent_rather_than_zero_when_there_is_nothing_to_say", () => {
    const view = render(<Bell />);

    expect(view.queryByTestId("bell-badge")).toBeNull();
    // And the button still says what it is, because a control that goes quiet when it has
    // no news is one nobody learns to press.
    expect(view.getByTestId("bell").getAttribute("aria-label")).toBe("Notifications");
  });

  it("counts_exactly_the_rows_the_panel_lists", () => {
    useWorkspace.setState({
      pendingApprovals: [request()],
      // A second Thread that is waiting and has asked nothing: one agent, no question.
      threads: { thr_2: thread({ id: "thr_2", title: "upgrade the lockfile" }) },
      unseenLogErrors: 2,
      finishedBlocks: { pane_1: finished("cargo test", "failed") },
    });

    const view = open();
    // The approval, the waiting agent with no question, one row for the errors however
    // many there are, and the command that finished out of sight.
    expect(view.getAllByTestId("bell-row")).toHaveLength(4);
    expect(view.getByTestId("bell-badge").textContent).toBe("4");
  });

  it("counts_one_agent_once_when_it_is_both_waiting_and_asking", () => {
    // A Thread holding a request is one wait and one question, and the row that carries
    // the deadline is the question's. Counting the Thread again would report the same
    // stop twice.
    useWorkspace.setState({
      pendingApprovals: [request({ thread_id: "thr_1" })],
      threads: { thr_1: thread({ state: "waiting_for_permission" }) },
    });

    const view = open();
    expect(view.getAllByTestId("bell-row")).toHaveLength(1);
  });

  it("glows_only_while_something_is_waiting_on_a_person", () => {
    useWorkspace.setState({
      finishedBlocks: { pane_1: finished("cargo test", "succeeded") },
    });
    const record = render(<Bell />);
    // A record of something that has already happened is not live, and `[data-live]` is
    // the attribute the stylesheet reads for the glow.
    expect(record.getByTestId("bell-badge").hasAttribute("data-live")).toBe(false);
    cleanup();

    useWorkspace.setState({ finishedBlocks: {}, pendingApprovals: [request()] });
    expect(render(<Bell />).getByTestId("bell-badge").hasAttribute("data-live")).toBe(true);
  });
});

describe("what a row says", () => {
  it("says_an_acp_style_request_waits_for_as_long_as_you_take", () => {
    // No `holds_until` is the ACP gate and the `can_use_tool` bridge: both block on the
    // answer, so there is no deadline to name and saying one would invent a clock.
    useWorkspace.setState({ pendingApprovals: [request({ holds_until: null })] });

    const row = open().getAllByTestId("bell-row")[0]!;
    expect(row.textContent).toContain("rm -rf ./build");
    expect(row.textContent).toContain("as long as you take");
  });

  it("names_the_hooks_own_deadline_rather_than_an_average_or_a_countdown", () => {
    useWorkspace.setState({
      pendingApprovals: [request({ holds_until: new Date(Date.now() + 3_000).toISOString() })],
    });

    const row = open().getAllByTestId("bell-row")[0]!;
    // The number is what the hook does every time (`HOLD_BUDGET` is five seconds less the
    // second and a half of margin) and not a figure counting down towards a race Tervin
    // has usually already lost.
    expect(row.textContent).toContain("3.5 seconds");
    expect(row.textContent).toContain("the tool call is denied");
  });

  it("says_a_passed_deadline_no_longer_reaches_the_agent_and_still_records_the_answer", () => {
    useWorkspace.setState({
      pendingApprovals: [request({ holds_until: new Date(Date.now() - 60_000).toISOString() })],
    });

    const row = open().getAllByTestId("bell-row")[0]!;
    // Both halves, because a row that said only the first would read as "so do not
    // bother": the decision is still recorded and still creates any grant chosen.
    expect(row.textContent).toContain("stopped waiting");
    expect(row.textContent).toContain("still recorded");
  });

  it("sends_each_row_to_the_surface_the_evidence_is_on", () => {
    useWorkspace.setState({ unseenLogErrors: 3 });

    const view = open();
    const row = view.getAllByTestId("bell-row")[0]!;
    // The count and the sentence that makes "since" true: `unseenLogErrors` is cleared by
    // opening Debug, which is where the lines themselves are.
    expect(row.textContent).toContain("3 errors logged since you last opened Debug");
    fireEvent.click(row);
    expect(useWorkspace.getState().surface).toBe("debug");
  });
});

describe("the list is derived and not stored", () => {
  it("loses_a_row_the_moment_the_thing_behind_it_is_gone", () => {
    useWorkspace.setState({ pendingApprovals: [request()] });
    const view = open();
    expect(view.getAllByTestId("bell-row")).toHaveLength(1);

    // Answered in the sheet, the inbox or the menu bar: the store's pending list is what
    // every one of them changes, and nothing tells this component anything.
    act(() => useWorkspace.setState({ pendingApprovals: [] }));

    expect(view.queryAllByTestId("bell-row")).toHaveLength(0);
    expect(view.queryByTestId("bell-badge")).toBeNull();
  });

  it("says_nothing_is_waiting_and_names_where_the_answers_went", () => {
    const view = open();

    const panel = view.getByTestId("bell-panel");
    expect(panel.textContent).toContain("Nothing is waiting on you.");
    // An absence with a way out of it, which is what the empty state is for: the Ledger is
    // the record of every decision already taken.
    expect(panel.textContent).toContain("Ledger");
  });
});
