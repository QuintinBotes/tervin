/**
 * @vitest-environment jsdom
 *
 * The composer recovers when a turn ends.
 *
 * `turn_active` is the runtime's answer to "would a prompt be refused right now", and
 * it is what disables Send. Nothing pushes it: it arrives only on a `thread_info` poll,
 * and that poll used to be gated on the Thread being in a working state. Every turn
 * ends by *leaving* that set — ACP and Codex normalise the end of a turn to
 * `completed`, the local endpoint to `awaiting_input` — so the interval was torn down
 * while the last value read was still `true`, and no later call ever corrected it.
 *
 * The result was a Thread that took exactly one prompt. Send stayed disabled for the
 * rest of the session and the amber line quoted the runtime's turn limit — "one turn at
 * a time" — underneath a session that was idle. That is the honesty rule failing in the
 * expensive direction: a refusal presented as the runtime's when the runtime would have
 * accepted the prompt.
 *
 * These tests drive the real polling lifecycle rather than setting `info` by hand,
 * because setting it by hand is what made the existing coverage blind to this.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../../lib/store";
import { Composer } from "./Composer";

/** ACP's own refusal, copied from the adapter's `concurrent_turns` capability. */
const ACP_REFUSAL =
  "ACP runs one turn at a time. A prompt sent while the agent is working is refused " +
  "rather than queued.";

function acpCapabilities(): api.Capabilities {
  return {
    tier: "structured",
    plan_mode: { level: "unknown" },
    resume: { level: "unknown" },
    tool_events: { level: "supported" },
    file_edits: { level: "supported" },
    native_permission_bridge: { level: "supported" },
    mcp: { level: "unknown" },
    hooks: { level: "unknown" },
    subagents: { level: "unknown" },
    image_input: { level: "unknown" },
    cost_reporting: { level: "unknown" },
    model_selection: { level: "unknown" },
    remote_execution: { level: "unknown" },
    multi_turn: { level: "supported" },
    concurrent_turns: { level: "unsupported", reason: ACP_REFUSAL },
    interrupt: { level: "supported" },
  } as unknown as api.Capabilities;
}

/** What `thread_info` returns for this session, with only the fields under test set. */
function info(turnActive: boolean): api.ThreadInfo {
  return {
    thread_id: "thr_acp",
    profile_id: "p_acp",
    runtime_id: "gemini",
    running: true,
    accepts_input: true,
    turn_active: turnActive,
    capabilities: acpCapabilities(),
    metadata: { hook_runs: [], modes: [] },
    permissions: null,
    diagnostics: [],
  } as unknown as api.ThreadInfo;
}

/** A Thread mid-turn: working, and the last poll saw the turn in flight. */
function workingThread(): ThreadView {
  return {
    id: "thr_acp",
    profileId: "p_acp",
    runtimeId: "gemini",
    title: "rename the parser",
    state: "executing",
    events: [],
    capabilities: acpCapabilities(),
    permissions: null,
    paneId: null,
    info: info(true),
  } as ThreadView;
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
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
    activeModel: "",
    activeEffort: "",
    activeMode: "",
    activeCwd: null,
  });
});

describe("the composer, after a turn ends", () => {
  it("accepts a second prompt once the runtime says the turn is over", async () => {
    // The runtime's side of the story: the adapter cleared the flag before it emitted
    // the state that ends the turn, so this is what any call after the turn answers.
    const threadInfo = vi.spyOn(api, "threadInfo").mockResolvedValue(info(false));
    useWorkspace.setState({
      activeThreadId: "thr_acp",
      threads: { thr_acp: workingThread() },
    });

    const { getByTestId, queryByTestId } = render(<Composer />);
    const composer = getByTestId("composer-box") as HTMLTextAreaElement;
    fireEvent.change(composer, { target: { value: "now do the tests" } });
    // Mid-turn the button holds rather than sends, which is the state that used to
    // persist for the rest of the session — as a dead control, before it had anything
    // to offer.
    expect((getByTestId("composer-send") as HTMLButtonElement).textContent).toBe("Hold");

    // The event that ends the turn, exactly as `thread://state` delivers it.
    useWorkspace.getState().setThreadState("thr_acp", "completed");

    await waitFor(() => {
      expect((getByTestId("composer-send") as HTMLButtonElement).disabled).toBe(false);
    });
    // And the refusal goes with it. A sentence saying the runtime refuses a second turn
    // is false the moment the first one has finished.
    expect(queryByTestId("composer-turn-limit")).toBeNull();
    expect(threadInfo).toHaveBeenCalledWith("thr_acp");
  });

  it("sends that second prompt rather than swallowing it", async () => {
    vi.spyOn(api, "threadInfo").mockResolvedValue(info(false));
    const send = vi.spyOn(api, "threadSend").mockResolvedValue([]);
    useWorkspace.setState({
      activeThreadId: "thr_acp",
      threads: { thr_acp: workingThread() },
    });

    const { getByTestId } = render(<Composer />);
    fireEvent.change(getByTestId("composer-box"), { target: { value: "carry on" } });
    useWorkspace.getState().setThreadState("thr_acp", "completed");
    await waitFor(() => {
      expect((getByTestId("composer-send") as HTMLButtonElement).disabled).toBe(false);
    });

    fireEvent.click(getByTestId("composer-send"));
    // `send`, not `start`. The guard inside `send()` reads the same stale value the
    // button did, so a fix that only re-enabled the control would still drop ⌘⏎.
    await waitFor(() => expect(send).toHaveBeenCalledWith("thr_acp", "carry on", []));
  });

  it("stops asserting a turn is in flight when the session has ended", async () => {
    // `thread_info` returns null for a Thread the registry no longer holds — what
    // `thread_stop` leaves behind. Carrying the last `info` forward there would keep a
    // dead session's `turn_active` on screen for as long as the Thread is selected.
    vi.spyOn(api, "threadInfo").mockResolvedValue(null);
    useWorkspace.setState({
      activeThreadId: "thr_acp",
      threads: { thr_acp: workingThread() },
    });

    const { getByTestId, queryByTestId } = render(<Composer />);
    fireEvent.change(getByTestId("composer-box"), { target: { value: "anything" } });
    useWorkspace.getState().setThreadState("thr_acp", "completed");

    await waitFor(() => {
      expect((getByTestId("composer-send") as HTMLButtonElement).disabled).toBe(false);
    });
    expect(queryByTestId("composer-turn-limit")).toBeNull();
    // With no session to continue, the button says what the click will do.
    expect(getByTestId("composer-send").textContent).toBe("Start Thread");
  });
});

/**
 * Spec 030 US1: what the send chord does mid-turn is read off `steer`, and the word is
 * drawn only where the runtime declared it can do it.
 */
describe("the composer, while a turn runs", () => {
  function shaped(
    id: string,
    over: Partial<api.Capabilities>,
    turnActive: boolean,
  ): ThreadView {
    const capabilities = { ...acpCapabilities(), ...over };
    return {
      ...workingThread(),
      id,
      capabilities,
      info: { ...info(turnActive), thread_id: id, capabilities },
    } as ThreadView;
  }

  /** Codex over its app-server: `turn/steer`, unproven until Codex accepts one. */
  const codex = () =>
    shaped(
      "thr_codex",
      {
        concurrent_turns: { level: "partial", note: "steered with turn/steer" },
        steer: { level: "partial", note: "sent with turn/steer; unproven" },
        interrupt: { level: "partial", note: "asks, then ends the process" },
      },
      true,
    );
  /** Claude Code: takes a prompt mid-turn, reports no turn, and does not say when it reads one. */
  const claude = () =>
    shaped(
      "thr_claude",
      {
        concurrent_turns: { level: "unsupported", reason: "a session is one conversation" },
        steer: { level: "partial", note: "read in the running turn once; no receipt" },
      },
      false,
    );
  /** ACP version 1: refuses a second prompt mid-turn. */
  const acp = () =>
    shaped(
      "thr_acp",
      { steer: { level: "unsupported", reason: "ACP version 1 has no way" } },
      true,
    );

  async function press(thread: ThreadView) {
    vi.spyOn(api, "threadInfo").mockResolvedValue(thread.info as api.ThreadInfo);
    const send = vi.spyOn(api, "threadSend").mockResolvedValue([]);
    // One spy across the three presses; each counts its own.
    send.mockClear();
    useWorkspace.setState({ activeThreadId: thread.id, threads: { [thread.id]: thread } });
    const view = render(<Composer />);
    const box = view.getByTestId("composer-box") as HTMLTextAreaElement;
    // Read with the box in hand, where a person reads it before typing: at rest the
    // composer is one line naming who a press reaches (`restingPlaceholder`, spec 048).
    fireEvent.focus(box);
    const placeholder = box.placeholder;
    fireEvent.change(box, { target: { value: "and the tests too" } });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    // Give a send that was going to happen the chance to.
    await new Promise((r) => setTimeout(r, 0));
    const screen = `${view.container.textContent ?? ""} ${placeholder}`;
    view.unmount();
    return { placeholder, sent: send.mock.calls.length > 0, screen };
  }

  it("the_placeholder_names_what_the_send_chord_does_and_never_offers_a_steer_that_queues", async () => {
    const steered = await press(codex());
    const joined = await press(claude());
    const held = await press(acp());

    expect(steered.placeholder).toBe("Steer the running turn. ⌘⏎ sends this into it.");
    expect(steered.sent).toBe(true);
    // Nothing is refused there, so no line above the box says a second prompt is.
    expect(steered.screen).not.toMatch(/refused/i);

    expect(joined.placeholder).toBe(
      "The agent is working. ⌘⏎ sends this into the same conversation without stopping the turn.",
    );
    expect(joined.sent).toBe(true);
    expect(joined.screen).not.toMatch(/steer/i);

    expect(held.sent).toBe(false);
    expect(held.screen).not.toMatch(/steer/i);

    expect(new Set([steered.placeholder, joined.placeholder, held.placeholder]).size).toBe(3);
  });
});

/**
 * `Partial` is "works, with a caveat the interface must show verbatim". A Stop drawn only
 * for `supported` treated the caveat as an absence, which is the type's own words turned
 * round: the control is drawn, and the caveat is text beside it rather than a tooltip.
 */
describe("the Stop a partial interrupt offers", () => {
  const note = "Tervin sends `session/cancel`; no ACP agent has been seen ending a turn on it.";

  function partialThread(): ThreadView {
    const capabilities = {
      ...acpCapabilities(),
      concurrent_turns: { level: "unknown" },
      interrupt: { level: "partial", note },
    } as unknown as api.Capabilities;
    return {
      ...workingThread(),
      capabilities,
      info: { ...info(true), capabilities },
    } as ThreadView;
  }

  it("a_partial_interrupt_offers_stop_and_says_its_note", async () => {
    vi.spyOn(api, "threadInfo").mockResolvedValue(partialThread().info as api.ThreadInfo);
    const interrupt = vi.spyOn(api, "threadInterrupt").mockResolvedValue(undefined);
    useWorkspace.setState({ activeThreadId: "thr_acp", threads: { thr_acp: partialThread() } });

    const { getByTestId, container } = render(<Composer />);
    const stop = getByTestId("composer-send") as HTMLButtonElement;
    expect(stop.textContent).toBe("Stop");
    expect(stop.disabled).toBe(false);
    // Text on the page, not only an attribute a pointer has to find.
    const said = container.querySelector('[data-slot="composer-stop-note"]');
    expect(said?.textContent).toBe(note);
    expect(stop.getAttribute("aria-describedby")).toBe(said?.id);

    fireEvent.click(stop);
    await waitFor(() => expect(interrupt).toHaveBeenCalledWith("thr_acp"));
  });

  it("a_supported_interrupt_offers_stop_and_draws_no_note", () => {
    const capabilities = { ...acpCapabilities(), concurrent_turns: { level: "unknown" } } as unknown as api.Capabilities;
    const thread = { ...workingThread(), capabilities, info: { ...info(true), capabilities } } as ThreadView;
    vi.spyOn(api, "threadInfo").mockResolvedValue(thread.info as api.ThreadInfo);
    useWorkspace.setState({ activeThreadId: "thr_acp", threads: { thr_acp: thread } });

    const { getByTestId, container } = render(<Composer />);
    expect(getByTestId("composer-send").textContent).toBe("Stop");
    expect(container.querySelector('[data-slot="composer-stop-note"]')).toBeNull();
  });
});
