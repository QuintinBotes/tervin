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
import {
  abbreviatePath,
  addressedThread,
  describe as describeChoice,
  mentionHandles,
  sendDestination,
  composerRows,
  threadHandle,
  useComposer,
  REFUSED_BY,
} from "./useComposer";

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

  it("carries_the_interrupt_note_where_interrupt_is_why_there_is_no_stop", () => {
    // Two questions and two answers. `concurrent_turns` says whether a second prompt would
    // be refused; `interrupt` says whether the turn can be stopped. Handing the reader the
    // first where the second is what is missing answers a question nobody asked and drops
    // the runtime's only sentence about the control that is not there.
    const result = over(
      thread({
        info: { accepts_input: true, turn_active: true } as api.ThreadInfo,
        capabilities: caps({
          concurrent_turns: { level: "unsupported", reason: "One turn at a time." },
          interrupt: { level: "partial", note: "The turn stops after the tool call in flight." },
        }),
      }),
    );
    expect(result.current.primary.label).toBe("Hold");
    // An unsupported interrupt is why there is no Stop, and its reason is on the control
    // it is about rather than dropped.
    const stopped = over(
      thread({
        info: { accepts_input: false, turn_active: true } as api.ThreadInfo,
        capabilities: caps({
          concurrent_turns: { level: "unknown" },
          interrupt: { level: "unsupported", reason: "This runtime cannot stop a turn it started." },
        }),
      }),
    );
    expect(stopped.current.primary.label).toBe("Start Thread");
    expect(stopped.current.primary.disabled).toBe(true);
    expect(stopped.current.primary.reason).toContain("cannot stop a turn it started");
  });

  it("a_partial_interrupt_offers_stop_and_says_its_note", () => {
    // Partial is "works, with a caveat the interface must show": the control is drawn and
    // the caveat travels with it, rather than the control being treated as absent.
    const note = "Tervin sends `session/cancel`; no ACP agent has been seen ending a turn on it.";
    const result = over(
      thread({
        info: { accepts_input: true, turn_active: true } as api.ThreadInfo,
        capabilities: caps({ interrupt: { level: "partial", note } }),
      }),
    );
    expect(result.current.primary.label).toBe("Stop");
    expect(result.current.primary.stops).toBe(true);
    expect(result.current.primary.disabled).toBe(false);
    expect(result.current.stopNote).toBe(note);
  });

  it("a_supported_interrupt_offers_stop_with_no_note", () => {
    const result = over(
      thread({
        info: { accepts_input: true, turn_active: true } as api.ThreadInfo,
        capabilities: caps({ interrupt: { level: "supported" } }),
      }),
    );
    expect(result.current.primary.stops).toBe(true);
    expect(result.current.stopNote).toBeNull();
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

  /** One profile on `runtime`, with the overview's options and declarations for it. */
  function overview(runtime: string, over: Partial<api.AgentsOverview> = {}): void {
    useWorkspace.setState({
      agents: {
        profiles: [
          { id: "p1", name: "Profile", runtime_id: runtime, binary: "", args: [], env: {},
            model: null, permission_mode: null, badge: null, sensitive: false },
        ],
        default_profile: null,
        launch_options: {},
        tiers: {},
        model_selection: {},
        profiles_path: "/Users/dev/.tervin/agents.toml",
        mcp_path: "/Users/dev/.tervin/mcp.json",
        ...over,
      } as api.AgentsOverview,
      activeProfileId: "p1",
    });
  }

  it("states_the_runtimes_own_reason_for_an_empty_model_list_rather_than_nothing", () => {
    const sentence = "Nothing is answering at http://127.0.0.1:1234.";
    overview("local", {
      launch_options: { local: { models: [], models_absent: sentence, efforts: [], modes: [] } },
      model_selection: { local: { level: "supported" } },
    });
    const result = over(null);
    expect(result.current.hasModels).toBe(false);
    expect(result.current.modelAbsent).toBe(sentence);
    expect(result.current.modelUnsupported).toBeNull();
  });

  it("reads_a_declared_refusal_from_the_overview_before_any_thread_has_started", () => {
    const reason = "The model is chosen by the agent's own configuration. ACP has no model selector.";
    overview("gemini-acp", {
      launch_options: { "gemini-acp": { models: [], efforts: [], modes: [] } },
      model_selection: { "gemini-acp": { level: "unsupported", reason } },
    });
    const result = over(null);
    expect(result.current.modelUnsupported).toBe(reason);
    expect(result.current.modelAbsent).toBeNull();
  });

  it("a_started_threads_own_capabilities_outrank_the_overview", () => {
    const reason = "This Thread's runtime says its model is fixed.";
    overview("claude-code", {
      launch_options: { "claude-code": { models: [{ value: "opus", label: "Opus" }], efforts: [], modes: [] } },
      model_selection: { "claude-code": { level: "supported" } },
    });
    const refused = over(
      thread({ capabilities: caps({ model_selection: { level: "unsupported", reason } }) }),
    );
    expect(refused.current.modelUnsupported).toBe(reason);
    cleanup();
    overview("claude-code", {
      launch_options: { "claude-code": { models: [{ value: "opus", label: "Opus" }], efforts: [], modes: [] } },
      model_selection: { "claude-code": { level: "unsupported", reason: "The overview's copy." } },
    });
    const offered = over(thread({ capabilities: caps({ model_selection: { level: "supported" } }) }));
    expect(offered.current.modelUnsupported).toBeNull();
  });

  it("says_nothing_about_models_for_a_profile_whose_runtime_is_not_registered", () => {
    overview("unregistered");
    const result = over(null);
    expect(result.current.hasModels).toBe(false);
    expect(result.current.modelUnsupported).toBeNull();
    expect(result.current.modelAbsent).toBeNull();
  });

  it("leaves_the_picker_offered_on_a_thread_that_has_not_started_yet", () => {
    // No capabilities is a Thread that has not run, where the picker is a launch flag.
    expect(over(null).current.modelUnsupported).toBeNull();
  });

  it("names_the_route_and_never_a_profile_beside_a_button_that_reaches_no_agent", () => {
    // `profileLine` was one field carrying `"{name} · {runtime_id}"` or, with nothing
    // configured, the absence. Both halves of the name became second copies of what the
    // picker already draws — the name on its closed face, the runtime on every row — and
    // what is left is the absence that stands where the control would be. The claim is
    // unchanged: it is not drawn beside a button that reaches no agent.
    const result = over(null);
    expect(result.current.profileAbsence).not.toBeNull();
    expect(result.current.routeNote).toBeNull();

    act(() => result.current.onRoute("terminal"));
    expect(result.current.profileAbsence).toBeNull();
    expect(result.current.routeNote).toContain("No Return is sent with it; your shell's key bindings apply");
    // A directory sentence about an agent, beside a button that reaches none, is the
    // fake parity DESIGN.md rejects.
    expect(result.current.destination).toBeNull();
  });

  it("states_the_absence_rather_than_offering_a_chooser_over_an_empty_list", () => {
    // The two halves of one rule, and they have to be asserted together: a picker with
    // nothing in it is the silent disabled control the design system rejects, and an
    // absence drawn nowhere is the fake parity beside it. `over(null)` leaves `agents`
    // unset, which is a workspace whose profile file declared none.
    const none = over(null);
    expect(none.current.hasProfiles).toBe(false);
    expect(none.current.profileAbsence).toBe("No agent profile configured");

    // And with one configured the picker is the control and the absence goes. The runtime
    // is not a field beside it any more: it is `note` on the row the picker draws, which
    // is asserted below on `profileGroups` rather than on a second copy in the band.
    act(() => {
      useWorkspace.setState({
        agents: {
          profiles: [
            {
              id: "p1",
              name: "Claude Code",
              runtime_id: "claude",
              binary: "claude",
              args: [],
              env: {},
              model: null,
              permission_mode: null,
              badge: null,
              sensitive: false,
            },
          ],
          profiles_path: "/Users/dev/.tervin/agents.toml",
          tiers: {},
        } as unknown as api.AgentsOverview,
        activeProfileId: "p1",
      });
    });
    expect(none.current.hasProfiles).toBe(true);
    expect(none.current.profileAbsence).toBeNull();
    // The runtime, where it is now the only copy of itself: on the row, as the `note`
    // `Select` draws muted at the row's right. A second rendering of it on the closed
    // field was the literal `claude-code` beside a control reading `Claude Code`, and it
    // was 85px of a band that had 696.
    expect(none.current.profileGroups[0]!.rows[0]).toMatchObject({
      label: "Claude Code",
      note: "claude",
    });
  });
});

describe("what leaves the machine with the prompt", () => {
  it("draws_every_staged_attachment_before_it_is_sent_rather_than_only_sending_it", () => {
    useWorkspace.setState({
      stagedAttachments: [
        { kind: "file", path: "src/lib.rs" },
        { kind: "block", command: "cargo test" },
      ],
    });
    const result = over(null);
    expect(result.current.attachments.map((a) => a.label)).toEqual([
      "src/lib.rs",
      "Block · cargo test",
    ]);
    expect(result.current.attachmentsLead).toBe("2 attachments go with this prompt");
  });

  it("takes_one_back_off_without_clearing_the_rest", () => {
    useWorkspace.setState({
      stagedAttachments: [
        { kind: "file", path: "src/lib.rs" },
        { kind: "file", path: "src/main.rs" },
      ],
    });
    const result = over(null);
    act(() => result.current.attachments[0]!.onRemove());
    expect(useWorkspace.getState().stagedAttachments).toEqual([
      { kind: "file", path: "src/main.rs" },
    ]);
  });

  it("says_nothing_at_all_where_nothing_is_staged", () => {
    // The absence is the claim: a row that is always there and usually empty is furniture
    // between the reader and the box.
    expect(over(null).current.attachmentsLead).toBeNull();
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

  it("opens_the_box_at_three_lines_and_stops_growing_at_twenty_four", () => {
    // Three from six: the design draws a single-line composer in a 44px row and the whole
    // of what it puts under the well is 64px. Three keeps this product's claim that a
    // prompt is a paragraph rather than a line, and the box still grows on every newline.
    expect(composerRows("")).toBe(3);
    expect(composerRows("a\nb")).toBe(3);
    expect(composerRows("a\nb\nc")).toBe(4);
    expect(composerRows("a\n".repeat(100))).toBe(24);
  });

  it("names_no_gate_for_a_refusal_that_matched_neither_rather_than_picking_one", () => {
    // Guessing would put Tervin's name on another runtime's decision, or the reverse.
    expect(REFUSED_BY.unattributed).not.toContain("Tervin");
    expect(REFUSED_BY.tervin_rules).toContain("Tervin");
  });
});

describe("the handle a mention addresses a Thread by", () => {
  it("is_the_threads_own_name_with_everything_a_prompt_cannot_carry_hyphenated", () => {
    // The design's rule is `name.toLowerCase().replace(/\s+/g, "-")`, which is right for
    // names made of words. Ours have to survive being read back out of a prompt by
    // `addressedThread`'s `[\w-]+`, so a slash, a quote or a colon becomes the same hyphen
    // a space does — otherwise the row would insert an address that matches nothing.
    expect(threadHandle("Claude Code", "thr_1")).toBe("claude-code");
    expect(threadHandle("fix  the   parser", "thr_1")).toBe("fix-the-parser");
    expect(threadHandle("ui/src: the well's floor", "thr_1")).toBe("ui-src-the-well-s-floor");
    // A title of punctuation slugifies to nothing, and the id is a real identifier for that
    // Thread rather than an invented name. A row with no handle could not be picked at all.
    expect(threadHandle("???", "thr_xyz")).toBe("thr-xyz");
  });

  it("is_capped_at_a_word_boundary_because_a_thread_is_named_by_the_prompt_that_started_it", () => {
    // `threadStart` writes `task_title: text.slice(0, 80)`, so the ordinary Thread in this
    // product is called the first eighty characters of a sentence. The capped string is the
    // handle — drawn, inserted and matched — rather than an abbreviation of a truer one.
    const long = threadHandle(
      "rewrite the OSC scanner so a marker can split across two reads",
      "thr_1",
    );
    expect(long.length).toBeLessThanOrEqual(32);
    expect(long).toBe("rewrite-the-osc-scanner-so-a");
    // Cut at a hyphen, so the last word is whole rather than sliced into something that
    // reads as a different word.
    expect(long.endsWith("-")).toBe(false);
  });

  it("numbers_a_handle_two_threads_would_otherwise_share_rather_than_drawing_it_twice", () => {
    // `Tervin.dc.html`'s own mention list draws `@claude-code` twice. Two identical rows
    // addressing two different sessions is worse than either alternative: the text can only
    // reach one of them, and the row that misses gives no sign.
    const handles = mentionHandles([
      { id: "a", title: "Claude Code" },
      { id: "b", title: "claude code" },
      // And a Thread genuinely named this cannot collide with the disambiguation of the one
      // before it, which is why the loop runs until the candidate is free.
      { id: "c", title: "Claude Code 2" },
    ]);
    expect(handles.map((row) => row.handle)).toEqual([
      "claude-code",
      "claude-code-2",
      "claude-code-2-2",
    ]);
  });

  it("addresses_the_first_known_handle_in_the_prompt_and_nothing_that_is_not_one", () => {
    const handles = new Map([
      ["claude-code", "thr_a"],
      ["gemini-cli", "thr_b"],
    ]);
    expect(addressedThread("@gemini-cli look at this", handles)?.thread).toBe("thr_b");
    // Wherever it is in the text, because the list opens wherever the design opens it and a
    // row that inserted text and routed nothing is the thing R2's second half was refused
    // for. The sentence under the band is what makes that visible before the press.
    expect(addressedThread("ask @claude-code about it", handles)?.thread).toBe("thr_a");
    // The token is what a handle is made of, so the comma stays in the prompt.
    expect(addressedThread("@gemini-cli, please", handles)?.handle).toBe("gemini-cli");
    // A name nobody is running is a word in a prompt, not an address.
    expect(addressedThread("@codex-cli look at this", handles)).toBeNull();
    // And an at sign inside a word is not a mention at all — an email address must not
    // redirect a prompt.
    expect(addressedThread("write to dev@gemini-cli", handles)).toBeNull();
  });
});
