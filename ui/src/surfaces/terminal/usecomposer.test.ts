/**
 * @vitest-environment jsdom
 *
 * The composer's rules, against the real store and the fake Tauri boundary.
 *
 * The label machine is the subject: a button's words are a claim about what pressing it
 * does, so the label and the action have to move together. Beside it are the two pure
 * functions the composer's sentences are built from, which the DOM tests exercise through
 * a rendered box and which are worth stating directly.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type * as api from "../../lib/api";
import { NEW_THREAD_DRAFT, useWorkspace, type ThreadView } from "../../lib/store";
import { abbreviatePath, describe as describeChoice, sendDestination, composerRows, useComposer, REFUSED_BY } from "./useComposer";

const ipc = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: ipc, Channel: class {} }));

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_one",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "fix the flaky auth test",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  };
}

/** A capability report with only the fields the composer reads. */
function caps(over: Record<string, unknown>): api.Capabilities {
  return {
    concurrent_turns: { level: "unknown" },
    interrupt: { level: "unknown" },
    model_selection: { level: "unknown" },
    ...over,
  } as unknown as api.Capabilities;
}

beforeEach(() => {
  useWorkspace.setState({
    surface: "terminal",
    threads: {},
    activeThreadId: null,
    composerDrafts: {},
    queuedPrompts: {},
    stagedAttachments: [],
    pendingApprovals: [],
    notices: [],
    dismissedNotices: [],
    agents: null,
    tabs: [],
    panes: {},
    activeTabId: null,
    activeCwd: null,
    environment: null,
  });
  ipc.mockReset();
  ipc.mockImplementation(async () => null);
});
afterEach(cleanup);

/** The composer over one Thread, with a draft in the box so an empty one never decides. */
function over(view: ThreadView | null, draft = "do the thing") {
  useWorkspace.setState({
    threads: view ? { [view.id]: view } : {},
    activeThreadId: view?.id ?? null,
    composerDrafts: { [view?.id ?? NEW_THREAD_DRAFT]: draft },
  });
  return renderHook(useComposer).result;
}

describe("what the primary button claims pressing it does", () => {
  it("says_start_thread_with_nothing_selected_and_send_once_one_takes_input", () => {
    expect(over(null).current.primary.label).toBe("Start Thread");
    cleanup();
    expect(
      over(thread({ info: { accepts_input: true } as api.ThreadInfo })).current.primary.label,
    ).toBe("Send");
  });

  it("says_type_into_the_pane_on_the_terminal_route_and_never_send", () => {
    const result = over(null);
    act(() => result.current.onRoute("terminal"));
    // "Send" here would be a claim about a wire this route deliberately stays off.
    expect(result.current.primary.label).toBe("Type into the pane");
  });

  it("says_hold_where_tervin_keeps_the_prompt_back_rather_than_the_runtime_taking_it", () => {
    const result = over(
      thread({
        info: { accepts_input: true, turn_active: true } as api.ThreadInfo,
        capabilities: caps({
          concurrent_turns: { level: "unsupported", reason: "One turn at a time." },
        }),
      }),
    );
    expect(result.current.primary.label).toBe("Hold");
    expect(result.current.primary.disabled).toBe(false);
    // Two claims kept apart: the runtime refuses a second turn, and Tervin holds the
    // prompt. Writing "queued" would attribute Tervin's queue to the agent.
    expect(result.current.note).toContain("One turn at a time.");
  });

  it("offers_stop_only_where_the_runtime_declared_a_turn_can_be_interrupted", () => {
    const declared = over(
      thread({
        info: { accepts_input: true, turn_active: true } as api.ThreadInfo,
        capabilities: caps({ interrupt: { level: "supported" } }),
      }),
    );
    expect(declared.current.primary.label).toBe("Stop");
    // No prompt needed: the press ends a turn rather than starting one.
    expect(declared.current.primary.disabled).toBe(false);
  });

  it("keeps_a_disabled_send_with_the_runtimes_own_reason_where_it_declared_nothing", () => {
    // A capability is upgraded by evidence and never by an absence. A Stop offered on a
    // runtime's silence is a control that may do nothing, standing where the sentence
    // explaining the refusal used to be.
    const silent = over(
      thread({
        info: { accepts_input: true, turn_active: true } as api.ThreadInfo,
        capabilities: caps({ concurrent_turns: { level: "unknown" } }),
      }),
    );
    expect(silent.current.primary.label).toBe("Send");
    expect(silent.current.primary.disabled).toBe(true);
    expect(silent.current.primary.reason).toContain("did not say why");
  });

  it("refuses_an_empty_box_on_both_routes_without_a_reason_to_explain", () => {
    const empty = over(null, "   ");
    expect(empty.current.primary.disabled).toBe(true);
    expect(empty.current.primary.reason).toBeNull();
  });
});

describe("the pickers that are drawn only where they can do something", () => {
  it("replaces_the_model_picker_with_the_reason_where_the_runtime_refused_it", () => {
    const reason = "Codex takes its model from the profile it was launched with.";
    const result = over(
      thread({ capabilities: caps({ model_selection: { level: "unsupported", reason } }) }),
    );
    expect(result.current.modelUnsupported).toBe(reason);
  });

  it("leaves_the_picker_offered_on_a_thread_that_has_not_started_yet", () => {
    // No capabilities is a Thread that has not run, where the picker is a launch flag.
    expect(over(null).current.modelUnsupported).toBeNull();
  });

  it("names_the_route_and_never_a_profile_beside_a_button_that_reaches_no_agent", () => {
    const result = over(null);
    expect(result.current.profileLine).not.toBeNull();
    expect(result.current.routeNote).toBeNull();

    act(() => result.current.onRoute("terminal"));
    expect(result.current.profileLine).toBeNull();
    expect(result.current.routeNote).toContain("Nothing runs until you press Return there");
    // A directory sentence about an agent, beside a button that reaches none, is the
    // fake parity DESIGN.md rejects.
    expect(result.current.destination).toBeNull();
  });
});

describe("the sentences the composer is built from", () => {
  it("names_a_destination_in_full_and_says_which_absence_it_is_reporting", () => {
    expect(sendDestination(true, "/Users/dev/proj", null, false)).toContain("/Users/dev/proj");
    expect(sendDestination(true, null, "/anything", false)).toContain(
      "has not reported which directory",
    );
    // The host falls back to its own project root, so the honest line names that fallback
    // rather than going quiet in the one moment before a Thread is started from nothing.
    expect(sendDestination(false, null, null, false)).toContain("project root");
    expect(sendDestination(false, null, "/repo", true)).not.toContain("own copy");
  });

  it("keeps_the_whole_path_where_a_header_would_have_dropped_the_half_that_identifies_it", () => {
    const deep = "/Users/dev/Projects/tervin-testbed/crates/block-engine/src";
    expect(abbreviatePath(deep)).not.toContain("tervin-testbed");
    expect(sendDestination(false, null, deep, false)).toContain(deep);
  });

  it("joins_an_options_own_note_to_the_scope_and_answers_nothing_for_neither", () => {
    const choices = [{ value: "opus", label: "Opus", note: "The larger model." }] as api.LaunchChoice[];
    expect(describeChoice(choices, "opus", "Applies to the next Thread.")).toBe(
      "The larger model. Applies to the next Thread.",
    );
    expect(describeChoice(choices, "none", "")).toBeUndefined();
  });

  it("opens_the_box_at_six_lines_and_stops_growing_at_twenty_four", () => {
    expect(composerRows("")).toBe(6);
    expect(composerRows("a\n".repeat(100))).toBe(24);
  });

  it("names_no_gate_for_a_refusal_that_matched_neither_rather_than_picking_one", () => {
    // Guessing would put Tervin's name on another runtime's decision, or the reverse.
    expect(REFUSED_BY.unattributed).not.toContain("Tervin");
    expect(REFUSED_BY.tervin_rules).toContain("Tervin");
  });
});
