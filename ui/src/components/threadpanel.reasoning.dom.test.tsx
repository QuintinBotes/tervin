/**
 * @vitest-environment jsdom
 *
 * "Show reasoning" stops being a control that does nothing.
 *
 * The button un-hides `agent.message { is_reasoning: true }` rows and nothing else.
 * Claude Code's non-interactive stream contains none of those: its `thinking` content
 * blocks arrive with empty text and a signature, and the normaliser correctly skips an
 * empty one. What it does send is `system/thinking_tokens` — a running count with no
 * words in it, 381 of them in the owner's recorded session — so the toggle moved a
 * filter across an empty set for the whole life of the product and said nothing about
 * why the panel looked identical either way.
 *
 * The numbers and the ordering in these tests are read out of that session
 * (`~/Library/Application Support/tervin/workspace.sqlite3`, read-only): the count
 * starts at 50, steps by 100, reaches 2950, and the very next event is the agent's
 * first spoken message. Nothing here is a shape invented for the fix.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";

/**
 * The recorded run, as the normaliser now emits it.
 *
 * 50 then 150 then every hundred to 2950: the runtime restates a running total rather
 * than accumulating one, which is why the last report is the whole answer and why no
 * denominator exists anywhere in the payload.
 */
const RECORDED_COUNTS = [50, ...Array.from({ length: 29 }, (_, i) => 150 + i * 100)];

/** What the agent actually said at the end of that stretch, quoted from the store. */
const FIRST_SPOKEN_MESSAGE =
  '"Plan this again" is ambiguous, and I can\'t ask — no `AskUserQuestion`';

let nextEventId = 0;

function event(
  summary: string,
  payload: { type: string } & Record<string, unknown>,
): api.TervinEvent {
  nextEventId += 1;
  return {
    id: `ev_${nextEventId}`,
    thread_id: "thr_reason",
    ts: new Date(1_760_000_000_000 + nextEventId * 1000).toISOString(),
    agent: { runtime_id: "claude", display_name: "Claude Code", tier: "structured" },
    project: null,
    cwd: null,
    summary,
    raw: null,
    links: [],
    payload,
  };
}

/** One `reasoning.progress`, exactly as `EventPayload::ReasoningProgress` serialises. */
function reasoningProgress(estimated: number, delta: number): api.TervinEvent {
  return event(`Reasoning · ~${estimated} tokens`, {
    type: "reasoning.progress",
    estimated_tokens: estimated,
    delta,
  });
}

/** The recorded stretch of thinking, in order. */
function recordedReasoningRun(): api.TervinEvent[] {
  return RECORDED_COUNTS.map((total, i) =>
    reasoningProgress(total, i === 0 ? 50 : 100),
  );
}

function info(turnActive: boolean): api.ThreadInfo {
  return {
    thread_id: "thr_reason",
    profile_id: "p_claude",
    runtime_id: "claude",
    running: true,
    accepts_input: true,
    turn_active: turnActive,
    // Deliberately nothing else to draw. The strip above the composer is gated on
    // having something honest to put in it, so a meter that appears here appeared on
    // its own account rather than riding a capability row that was there anyway.
    capabilities: null,
    metadata: { hook_runs: [], modes: [] },
    permissions: null,
    diagnostics: [],
  } as unknown as api.ThreadInfo;
}

function thread(
  events: api.TervinEvent[],
  turnActive: boolean,
  capabilities: unknown = null,
): ThreadView {
  return {
    id: "thr_reason",
    profileId: "p_claude",
    runtimeId: "claude",
    title: "plan this again",
    state: "executing",
    events,
    capabilities,
    permissions: null,
    paneId: null,
    info: info(turnActive),
  } as unknown as ThreadView;
}

/**
 * A capability set that answers only the question these tests ask.
 *
 * Every other field is `unknown`, which is the honest baseline and also keeps the
 * disclosure strip from drawing rows this file is not about.
 */
function withReasoning(level: unknown): unknown {
  const unknown = { level: "unknown" };
  return {
    tier: "enhanced_cli",
    plan_mode: unknown,
    resume: unknown,
    tool_events: unknown,
    file_edits: unknown,
    native_permission_bridge: unknown,
    mcp: unknown,
    hooks: unknown,
    subagents: unknown,
    reasoning_text: level,
    image_input: unknown,
    cost_reporting: unknown,
    model_selection: unknown,
    remote_execution: unknown,
    multi_turn: unknown,
    concurrent_turns: unknown,
    interrupt: unknown,
  };
}

/** Every timeline row's event kind, in the order they are drawn. */
function timelineKinds(root: HTMLElement): string[] {
  return Array.from(root.querySelectorAll("[data-testid='thread-event']")).map(
    (el) => el.getAttribute("data-event-kind") ?? "",
  );
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  nextEventId = 0;
  useWorkspace.setState({
    threads: {},
    activeThreadId: null,
    tabs: [],
    panes: {},
    activeTabId: null,
    appearance: DEFAULT_APPEARANCE,
    agents: null,
    notices: [],
    pendingApprovals: [],
    stagedAttachments: [],
    composerDrafts: {},
    queuedPrompts: {},
    activeModel: "",
    activeEffort: "",
    activeMode: "",
    activeCwd: null,
  });
});

describe("the reasoning a runtime actually sends", () => {
  it("show_reasoning_says_what_arrived_when_only_the_meter_did", async () => {
    vi.spyOn(api, "threadInfo").mockResolvedValue(info(true));
    const events = [
      event("Prompt sent", { type: "user.prompted", text: "plan this again" }),
      ...recordedReasoningRun(),
    ];
    useWorkspace.setState({
      activeThreadId: "thr_reason",
      threads: { thr_reason: thread(events, true) },
    });

    const { container, getByTestId, getByText, queryByTestId } = render(<ThreadPanel />);

    // The count is on screen while the turn is in flight, and it is the runtime's
    // latest total rather than the first report or a sum of the deltas.
    expect(getByTestId("thread-reasoning-meter").textContent).toBe(
      `Reasoning · ~${(2950).toLocaleString()} tokens`,
    );

    // And all thirty stayed out of the transcript. This is the whole reason the meter
    // is folded: the recorded session holds 381 of these, and a timeline drawing one
    // row each is a timeline of nothing else.
    expect(timelineKinds(container)).toEqual(["user.prompted"]);

    // Before the click the panel says nothing about reasoning, which is correct: the
    // control has not been asked anything yet.
    expect(queryByTestId("thread-reasoning-note")).toBeNull();

    fireEvent.click(getByText("Show reasoning"));

    // The claim that used to be missing entirely. Not an empty region, and not a
    // promise of text this runtime never sent.
    //
    // This is the case where the runtime has declared *no* capabilities — `info`
    // above carries `capabilities: null` on purpose — so all the panel can say is what
    // has arrived in this Thread. When a runtime does answer the question, the sentence
    // moves out of here and into the control's place; the test below is that one.
    const note = getByTestId("thread-reasoning-note").textContent ?? "";
    expect(note).toContain("No reasoning text in this Thread yet");
    expect(note).toContain("A count of it has arrived");
    // Still no rows: the sentence explains the absence rather than papering over it.
    expect(timelineKinds(container)).toEqual(["user.prompted"]);

    // The poll must not undo any of it — this is the panel's steady state, not a
    // frame that survives one render.
    await waitFor(() => expect(api.threadInfo).toHaveBeenCalledWith("thr_reason"));
    expect(getByTestId("thread-reasoning-meter").textContent).toBe(
      `Reasoning · ~${(2950).toLocaleString()} tokens`,
    );
  });

  it("stops reporting a reasoning count once the runtime has spoken", async () => {
    vi.spyOn(api, "threadInfo").mockResolvedValue(info(true));
    const events = [
      ...recordedReasoningRun(),
      // The event recorded immediately after the 2950th token in the owner's store.
      event(FIRST_SPOKEN_MESSAGE, { type: "agent.message", is_reasoning: false }),
    ];
    useWorkspace.setState({
      activeThreadId: "thr_reason",
      threads: { thr_reason: thread(events, true) },
    });

    const { queryByTestId } = render(<ThreadPanel />);

    // The turn is still active, so this is not the turn ending — it is the stretch the
    // meter measures ending. A count left standing beside the agent's own words would
    // report thinking that has already turned into a sentence.
    expect(queryByTestId("thread-reasoning-meter")).toBeNull();
  });

  it("keeps the count off screen once the turn is over", async () => {
    vi.spyOn(api, "threadInfo").mockResolvedValue(info(false));
    const events = [
      ...recordedReasoningRun(),
      // The `result` message the CLI ends a turn with, as the normaliser emits it.
      // This is what "the turn is over" *is* on the wire: `turn_active` is not, and a
      // fixture that ended the turn by flipping that field would have been asserting
      // something the runtime never says. See the test below.
      event("Completed", { type: "thread.completed", result: null, duration_ms: 41_000 }),
    ];
    useWorkspace.setState({
      activeThreadId: "thr_reason",
      threads: { thr_reason: thread(events, false) },
    });

    const { queryByTestId } = render(<ThreadPanel />);
    // Nothing is thinking, so there is nothing to meter. The last total is a fact
    // about a turn that has finished, and drawing it live would say otherwise.
    expect(queryByTestId("thread-reasoning-meter")).toBeNull();
  });

  it("draws_the_meter_on_the_runtime_that_sends_it_and_reports_no_turn_boundary", async () => {
    // `turn_active` is `false` here because that is what Claude Code reports, always:
    // it is the narrow question "would a second prompt be refused right now", and this
    // runtime's answer is no even mid-answer, since a prompt joins the same stdin.
    // `ClaudeSession` keeps the trait's `false` and says so in a comment. So a meter
    // gated on that field is one the only runtime feeding it could never raise — the
    // shape this whole file exists to stop, a control that draws nothing and says
    // nothing about why.
    vi.spyOn(api, "threadInfo").mockResolvedValue(info(false));
    useWorkspace.setState({
      activeThreadId: "thr_reason",
      threads: { thr_reason: thread(recordedReasoningRun(), false) },
    });

    const { getByTestId } = render(<ThreadPanel />);
    expect(getByTestId("thread-reasoning-meter").textContent).toBe(
      `Reasoning · ~${(2950).toLocaleString()} tokens`,
    );
  });

  it("reasoning_text_still_appears_under_the_toggle_when_a_runtime_sends_it", () => {
    vi.spyOn(api, "threadInfo").mockResolvedValue(info(true));
    const words = "The parser owns the split, so the fix belongs there and not in the caller.";
    const events = [
      event("Prompt sent", { type: "user.prompted", text: "why is this slow" }),
      event(words, { type: "agent.message", is_reasoning: true }),
    ];
    useWorkspace.setState({
      activeThreadId: "thr_reason",
      threads: { thr_reason: thread(events, true) },
    });

    const { container, getByText, queryByText, queryByTestId } = render(<ThreadPanel />);

    // Collapsed by default, which is the behaviour the toggle exists for.
    expect(timelineKinds(container)).toEqual(["user.prompted"]);
    expect(queryByText(words)).toBeNull();

    fireEvent.click(getByText("Show reasoning"));

    expect(timelineKinds(container)).toEqual(["user.prompted", "agent.message"]);
    expect(queryByText(words)).not.toBeNull();
    // And no sentence about an absence, because nothing is absent here. Saying "no
    // reasoning text" above a paragraph of it is the same defect pointed the other way.
    expect(queryByTestId("thread-reasoning-note")).toBeNull();
  });

  it("says nothing was measured when a runtime sends neither words nor a count", () => {
    vi.spyOn(api, "threadInfo").mockResolvedValue(info(true));
    const events = [event("Prompt sent", { type: "user.prompted", text: "hello" })];
    useWorkspace.setState({
      activeThreadId: "thr_reason",
      threads: { thr_reason: thread(events, true) },
    });

    const { getByTestId, getByText } = render(<ThreadPanel />);
    fireEvent.click(getByText("Show reasoning"));

    // "This runtime reports a token count" is a claim, and it is false for a runtime
    // that reported nothing at all. The two absences are both named — in one sentence
    // now rather than two, because the second used to say "Nothing has arrived under
    // this toggle", which is what the first sentence already said. The claim asserted
    // here is unchanged: neither the words nor the measure came, and each is named.
    const note = getByTestId("thread-reasoning-note").textContent ?? "";
    expect(note).toContain("No reasoning in this Thread");
    expect(note).toContain("neither the text nor a count has arrived");
    expect(note).not.toContain("This runtime reports");
  });
});

describe("a control that offers reasoning only where reasoning can arrive", () => {
  /**
   * Spec 37.1's exit, and the finding behind it.
   *
   * "Show reasoning" was offered on every runtime and answered, once pressed, that this
   * one reports a count rather than words. The sentence was true — the honesty rule
   * working — and it was still a control that could never do what its label said. The
   * specification asked for the fact to be established before the fix, and it was: a
   * live `claude` 2.1.241 run at `--effort max` with `--include-partial-messages`
   * produced a `thinking` block, 31 `thinking_delta` events and a `signature_delta`,
   * every delta carrying `"thinking": ""` and a running token estimate. The runtime
   * discloses how much it thought and never a word of it.
   *
   * So the offer is not made where the runtime has said it cannot be kept.
   */
  it("does_not_offer_to_show_reasoning_a_runtime_has_said_it_cannot_send", async () => {
    vi.spyOn(api, "threadInfo").mockResolvedValue(info(true));
    const reason =
      "Claude Code reports how many reasoning tokens it produced and never what they " +
      "said: the stream's thinking blocks arrive empty.";
    useWorkspace.setState({
      activeThreadId: "thr_reason",
      threads: {
        thr_reason: thread(recordedReasoningRun(), true, withReasoning({
          level: "unsupported",
          reason,
        })),
      },
    });

    const { queryByText, getByTestId, queryByTestId } = render(<ThreadPanel />);

    // No control, in either state — a toggle that cannot toggle anything is the defect.
    expect(queryByText("Show reasoning")).toBeNull();
    expect(queryByText("Hide reasoning")).toBeNull();

    // The reason stands where the control would have been, so it is read instead of
    // being discovered by pressing.
    expect(getByTestId("thread-reasoning-unsupported").textContent).toBe(reason);
    // And not both: the after-the-press sentence has nothing left to explain.
    expect(queryByTestId("thread-reasoning-note")).toBeNull();

    // The meter is untouched. What the runtime *does* disclose is still disclosed —
    // removing the control must not remove the count it was standing next to.
    expect(getByTestId("thread-reasoning-meter").textContent).toBe(
      `Reasoning · ~${(2950).toLocaleString()} tokens`,
    );
  });

  it("keeps_the_control_where_the_runtime_can_send_text_but_has_not_yet", async () => {
    // The distinction the capability exists to draw. A supporting runtime that has not
    // reasoned this turn still gets the button, because the next turn may fill it; the
    // unsupporting one above never will however long anyone waits.
    vi.spyOn(api, "threadInfo").mockResolvedValue(info(true));
    useWorkspace.setState({
      activeThreadId: "thr_reason",
      threads: {
        thr_reason: thread(recordedReasoningRun(), true, withReasoning({ level: "supported" })),
      },
    });

    const { getByText, getByTestId, queryByTestId } = render(<ThreadPanel />);
    expect(queryByTestId("thread-reasoning-unsupported")).toBeNull();

    fireEvent.click(getByText("Show reasoning"));
    expect(getByTestId("thread-reasoning-note").textContent).toContain(
      "No reasoning text in this Thread yet",
    );
  });

  it("carries_a_partial_runtimes_caveat_on_the_control_rather_than_hiding_it", async () => {
    // Codex sends a summary of its reasoning rather than the whole of it. That is a
    // caveat and not an absence, so the control stays and the note travels with it —
    // `Partial` requires a note, and this is where this one is read.
    vi.spyOn(api, "threadInfo").mockResolvedValue(info(true));
    const note = "Codex sends a summary of its reasoning rather than the whole of it.";
    useWorkspace.setState({
      activeThreadId: "thr_reason",
      threads: {
        thr_reason: thread(recordedReasoningRun(), true, withReasoning({ level: "partial", note })),
      },
    });

    const { getByText, queryByTestId } = render(<ThreadPanel />);
    expect(queryByTestId("thread-reasoning-unsupported")).toBeNull();
    expect(getByText("Show reasoning").getAttribute("title")).toBe(note);
  });

  it("a_partial_reasoning_capability_offers_the_toggle_and_says_its_note", async () => {
    // A caveat a pointer has to find is a caveat most readers never get: the note is text
    // beside the control, as an unsupported one's reason already is.
    vi.spyOn(api, "threadInfo").mockResolvedValue(info(true));
    const note = "Tervin shows the thought passages an agent sends as reasoning. No ACP agent has been seen sending one.";
    useWorkspace.setState({
      activeThreadId: "thr_reason",
      threads: {
        thr_reason: thread(recordedReasoningRun(), true, withReasoning({ level: "partial", note })),
      },
    });

    const { getByText, getByTestId } = render(<ThreadPanel />);
    expect(getByText("Show reasoning")).toBeTruthy();
    expect(getByTestId("thread-reasoning-partial").textContent).toBe(note);
  });
});
