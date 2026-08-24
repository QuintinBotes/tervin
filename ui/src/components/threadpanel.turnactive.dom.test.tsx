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
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";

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

    const { getByTestId, queryByTestId } = render(<ThreadPanel />);
    const composer = getByTestId("thread-composer") as HTMLTextAreaElement;
    fireEvent.change(composer, { target: { value: "now do the tests" } });
    // Mid-turn the button holds rather than sends, which is the state that used to
    // persist for the rest of the session — as a dead control, before it had anything
    // to offer.
    expect((getByTestId("thread-send") as HTMLButtonElement).textContent).toBe("Hold");

    // The event that ends the turn, exactly as `thread://state` delivers it.
    useWorkspace.getState().setThreadState("thr_acp", "completed");

    await waitFor(() => {
      expect((getByTestId("thread-send") as HTMLButtonElement).disabled).toBe(false);
    });
    // And the refusal goes with it. A sentence saying the runtime refuses a second turn
    // is false the moment the first one has finished.
    expect(queryByTestId("thread-turn-limit")).toBeNull();
    expect(threadInfo).toHaveBeenCalledWith("thr_acp");
  });

  it("sends that second prompt rather than swallowing it", async () => {
    vi.spyOn(api, "threadInfo").mockResolvedValue(info(false));
    const send = vi.spyOn(api, "threadSend").mockResolvedValue([]);
    useWorkspace.setState({
      activeThreadId: "thr_acp",
      threads: { thr_acp: workingThread() },
    });

    const { getByTestId } = render(<ThreadPanel />);
    fireEvent.change(getByTestId("thread-composer"), { target: { value: "carry on" } });
    useWorkspace.getState().setThreadState("thr_acp", "completed");
    await waitFor(() => {
      expect((getByTestId("thread-send") as HTMLButtonElement).disabled).toBe(false);
    });

    fireEvent.click(getByTestId("thread-send"));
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

    const { getByTestId, queryByTestId } = render(<ThreadPanel />);
    fireEvent.change(getByTestId("thread-composer"), { target: { value: "anything" } });
    useWorkspace.getState().setThreadState("thr_acp", "completed");

    await waitFor(() => {
      expect((getByTestId("thread-send") as HTMLButtonElement).disabled).toBe(false);
    });
    expect(queryByTestId("thread-turn-limit")).toBeNull();
    // With no session to continue, the button says what the click will do.
    expect(getByTestId("thread-send").textContent).toBe("Start Thread");
  });
});
