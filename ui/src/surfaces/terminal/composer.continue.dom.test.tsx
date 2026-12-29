/**
 * @vitest-environment jsdom
 *
 * The composer continues a Thread instead of forking one.
 *
 * The defect this file pins down was invisible on three runtimes out of four. The
 * composer chose between `thread_send` and `thread_start` on the session's
 * `running` flag, and `running` means two different things: for ACP, Claude and a
 * model endpoint it is "the process is alive", but Codex holds no process between
 * turns — each one is its own `codex exec resume`. So on Codex every prompt after
 * the first started a *new* Thread, and one piece of work arrived in the Deck as a
 * row of unrelated one-turn Threads with no way to tell they belonged together.
 *
 * `accepts_input` is the question that actually gets asked, and `turn_active` is
 * the separate one about whether a prompt would be refused right now. Both come
 * from the runtime, and the refusal shown is the runtime's own sentence rather
 * than one written in the interface — three adapters refuse for three different
 * causes and name three different ways out.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../../lib/store";
import { Composer } from "./Composer";

/**
 * Codex's own words, copied from `codex_capabilities()`.
 *
 * Used verbatim so the assertion is about a sentence that exists in the adapter
 * rather than one invented for the test — if the interface ever starts writing its
 * own explanation, this stops matching.
 */
const CODEX_REFUSAL =
  "`codex exec` runs one turn at a time, and nothing is held open between them: a second " +
  "turn is a fresh `codex exec resume` of the same thread, so two at once would be two " +
  "processes resuming the same conversation. Tervin refuses the second and says so. " +
  "Start another Thread to work in parallel.";

/** Capabilities as a Codex session reports them, with only the field under test set. */
function codexCapabilities(): api.Capabilities {
  return {
    tier: "enhanced_cli",
    plan_mode: { level: "unknown" },
    resume: { level: "supported" },
    fork: { level: "unknown" }, hold: { level: "unknown" }, compact: { level: "unknown" },
    tool_events: { level: "supported" },
    file_edits: { level: "supported" },
    native_permission_bridge: { level: "unsupported", reason: "Codex's own sandbox decides." },
    mcp: { level: "unknown" },
    hooks: { level: "unknown" },
    subagents: { level: "unknown" },
    reasoning_text: { level: "unknown" },
    image_input: { level: "unknown" },
    cost_reporting: { level: "unknown" },
    model_selection: { level: "supported" },
    remote_execution: { level: "unknown" },
    multi_turn: { level: "partial", note: "Each turn is a separate `codex exec resume`." },
    concurrent_turns: { level: "unsupported", reason: CODEX_REFUSAL },
    steer: { level: "unknown" },
    channel_relay: { level: "unknown" },
    skills: { level: "unknown" },
    interrupt: { level: "partial", note: "Tervin kills the running turn." },
  };
}

/**
 * A Codex Thread between turns, as `thread_info` describes one.
 *
 * `running: false` with `accepts_input: true` is not a contrived combination — it is
 * the state a healthy Codex session sits in for the whole time nobody is typing.
 */
function codexThread(over: { accepts_input?: boolean; turn_active?: boolean } = {}): ThreadView {
  return {
    id: "thr_codex",
    profileId: "p_codex",
    runtimeId: "codex",
    title: "rename the parser",
    state: "awaiting_input",
    events: [],
    capabilities: codexCapabilities(),
    permissions: null,
    paneId: null,
    info: {
      thread_id: "thr_codex",
      profile_id: "p_codex",
      runtime_id: "codex",
      running: over.turn_active ?? false,
      accepts_input: over.accepts_input ?? true,
      turn_active: over.turn_active ?? false,
      capabilities: codexCapabilities(),
      metadata: { hook_runs: [], modes: [], resume_id: "0199-codex-thread" },
      diagnostics: [],
    } as unknown as api.ThreadInfo,
  } as ThreadView;
}

beforeAll(() => {
  // jsdom implements neither, and the timeline calls both to stay pinned to its
  // newest row. Real browsers and the WebView Tervin ships have them.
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

/** Type into the composer and press the button. */
function compose(text: string) {
  const { getByTestId } = render(<Composer />);
  const composer = getByTestId("composer-box") as HTMLTextAreaElement;
  fireEvent.change(composer, { target: { value: text } });
  return { getByTestId, composer };
}

describe("the composer, on a runtime with no process between turns", () => {
  it("sends the next prompt into the same Thread rather than starting a second one", async () => {
    const send = vi.spyOn(api, "threadSend").mockResolvedValue([]);
    const start = vi.spyOn(api, "threadStart");
    useWorkspace.setState({
      activeThreadId: "thr_codex",
      threads: { thr_codex: codexThread({ accepts_input: true, turn_active: false }) },
    });

    const { getByTestId } = compose("now do the tests");
    fireEvent.click(getByTestId("composer-send"));

    expect(send).toHaveBeenCalledWith("thr_codex", "now do the tests", []);
    // The whole defect in one assertion. A Codex session between turns is not dead,
    // and starting a Thread here is what filled the Deck with one-turn Threads.
    expect(start).not.toHaveBeenCalled();
  });

  it("says the button continues the Thread rather than starting one", () => {
    useWorkspace.setState({
      activeThreadId: "thr_codex",
      threads: { thr_codex: codexThread({ accepts_input: true }) },
    });
    const { getByTestId } = compose("carry on");
    // The label is the user's only warning before clicking. "Start Thread" on a
    // session that is about to be continued is a lie about what the click does.
    expect(getByTestId("composer-send").textContent).toBe("Send");
  });

  it("starts a Thread when the session has no id to resume from", async () => {
    // The other half, and the reason `accepts_input` is not just `true`. Codex issues
    // a thread id partway through its first turn; a session whose first turn died
    // before that has nothing to resume, and `send_input` would only refuse.
    const send = vi.spyOn(api, "threadSend");
    const start = vi.spyOn(api, "threadStart").mockResolvedValue({
      thread_id: "thr_new",
      profile_id: "p_codex",
      runtime_id: "codex",
      capabilities: codexCapabilities(),
      permissions: { mode: "codex sandbox", tervin_can_intercept: false, explanation: "", denials: [] },
    } as unknown as api.ThreadStartResponse);
    useWorkspace.setState({
      activeThreadId: "thr_codex",
      threads: { thr_codex: codexThread({ accepts_input: false }) },
    });

    const { getByTestId } = compose("start over");
    expect(getByTestId("composer-send").textContent).toBe("Start Thread");
    fireEvent.click(getByTestId("composer-send"));

    expect(start).toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });
});

describe("the composer, while a turn is in flight", () => {
  it("offers the hold with the runtime's own reason, rather than a control that cannot act", () => {
    useWorkspace.setState({
      activeThreadId: "thr_codex",
      threads: { thr_codex: codexThread({ accepts_input: true, turn_active: true }) },
    });

    const { getByTestId } = compose("and another thing");

    // This button was disabled once, with the sentence below as the whole of the
    // answer. It is live because there is now something for it to do, and it is
    // labelled for that rather than for sending, which is not what the click does.
    const button = getByTestId("composer-send") as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe("Hold");
    // Verbatim and first, because the point is that the reason comes from the adapter
    // that would do the refusing. A sentence written here would be wrong for ACP, wrong
    // for a model endpoint, and unfixable from the interface when a runtime changes.
    const shown = getByTestId("composer-turn-limit").textContent ?? "";
    expect(shown.startsWith(CODEX_REFUSAL)).toBe(true);
    // What Tervin does about it is Tervin's own claim and stays outside the quotation:
    // Codex refuses a second turn, and it has queued nothing.
    expect(shown.slice(CODEX_REFUSAL.length)).toContain("Tervin holds");
  });

  it("holds what ⌘⏎ types rather than letting it past the decision the button made", async () => {
    // The composer reads ⌘⏎ itself, so the keyboard never passes the button. That is
    // why the guard lives in `send` — and why, now that the button holds instead of
    // refusing, ⌘⏎ has to hold too, or one keystroke means two different things.
    const send = vi.spyOn(api, "threadSend").mockResolvedValue([]);
    const start = vi.spyOn(api, "threadStart");
    useWorkspace.setState({
      activeThreadId: "thr_codex",
      threads: { thr_codex: codexThread({ accepts_input: true, turn_active: true }) },
    });

    const { composer, getByTestId } = compose("and another thing");
    fireEvent.keyDown(composer, { key: "Enter", metaKey: true });

    expect(send).not.toHaveBeenCalled();
    expect(start).not.toHaveBeenCalled();
    expect(getByTestId("composer-queued-prompt").textContent).toBe("and another thing");
  });

  it("says the reason is missing rather than disabling in silence anyway", () => {
    // Every adapter carries a reason today, so this is the case that arrives when one
    // stops. The failure mode being avoided is a Send button that is dead with nothing
    // next to it, which reads as a bug rather than as a limit.
    const thread = codexThread({ accepts_input: true, turn_active: true });
    const caps = codexCapabilities();
    caps.concurrent_turns = { level: "unknown" };
    // And no Stop to offer instead: a partial interrupt draws one, which is not this case.
    caps.interrupt = { level: "unknown" };
    thread.capabilities = caps;
    useWorkspace.setState({ activeThreadId: "thr_codex", threads: { thr_codex: thread } });

    const { getByTestId } = compose("and another thing");
    expect((getByTestId("composer-send") as HTMLButtonElement).disabled).toBe(true);
    const shown = getByTestId("composer-turn-limit").textContent ?? "";
    expect(shown).toContain("turn already in flight");
    expect(shown).toContain("did not say why");
  });

  it("says nothing about a limit when no turn is running", () => {
    // The refusal appears when it applies and not a moment before, or it is just
    // decoration that stops being read.
    useWorkspace.setState({
      activeThreadId: "thr_codex",
      threads: { thr_codex: codexThread({ accepts_input: true, turn_active: false }) },
    });
    const { queryByTestId } = render(<Composer />);
    expect(queryByTestId("composer-turn-limit")).toBeNull();
  });
});
