/**
 * @vitest-environment jsdom
 *
 * A prompt typed while the agent is working is held visibly, and released visibly.
 *
 * The runtimes that matter here refuse a second prompt outright — ACP, Codex and the
 * local endpoint each report `concurrent_turns: unsupported` and each guards
 * `send_input` with a compare-and-swap — so the composer's only two honest answers used
 * to be a disabled Send button with the runtime's sentence under it, or, through ⌘⏎, a
 * protocol error in the notice rail. Neither is a way through, and the user's own
 * verdict on it was *"the agent is useless in responding"*.
 *
 * So the queue is Tervin's, in the one place both halves of it can be shown, and every
 * sentence about it has to say so: the runtime is never told a held prompt exists, and
 * that is exactly why it can still be cancelled.
 *
 * These tests drive the real store and the real component through the real polling
 * lifecycle, because the release happens inside `refreshThreadInfo` and a test that put
 * `info` into the store by hand would prove nothing about when it fires.
 */

import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../../lib/store";
import { Composer } from "./Composer";

/** The composer as a user meets it: focused, which opens it from its one resting line. */
function openComposer(): ReturnType<typeof render> {
  const view = render(<Composer />);
  fireEvent.focus(view.getByTestId("composer-box"));
  return view;
}

/** ACP's own words, copied from the adapter's `concurrent_turns` capability. */
const ACP_REFUSAL =
  "ACP runs one turn at a time. A prompt sent while the agent is working is refused " +
  "rather than queued.";

/**
 * Claude's own words for the same capability — and the reason this file cannot branch
 * on the capability alone.
 *
 * Claude says `unsupported` too, but it is not refusing: the second prompt is written
 * onto the same stdin and joins the conversation. `turn_active` is what tells the two
 * apart, and Claude leaves it false for precisely that reason.
 */
const CLAUDE_STDIN =
  "A session is one conversation: a prompt sent while the agent is working is written " +
  "onto the same input stream, not run alongside it. Start a second Thread to work on " +
  "two things at once — Threads are separate processes and do not share a session.";

function capabilities(reason: string): api.Capabilities {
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
    concurrent_turns: { level: "unsupported", reason },
    interrupt: { level: "supported" },
  } as unknown as api.Capabilities;
}

/** What `thread_info` answers for this session, with only the fields under test set. */
function info(turnActive: boolean, reason = ACP_REFUSAL): api.ThreadInfo {
  return {
    thread_id: "thr_q",
    profile_id: "p_q",
    runtime_id: "gemini",
    running: true,
    accepts_input: true,
    turn_active: turnActive,
    capabilities: capabilities(reason),
    metadata: { hook_runs: [], modes: [] },
    permissions: null,
    diagnostics: [],
  } as unknown as api.ThreadInfo;
}

/** A Thread mid-turn: working, and the last poll saw a turn in flight. */
function workingThread(turnActive = true, reason = ACP_REFUSAL): ThreadView {
  return {
    id: "thr_q",
    profileId: "p_q",
    runtimeId: "gemini",
    title: "rename the parser",
    state: "executing",
    events: [],
    capabilities: capabilities(reason),
    permissions: null,
    paneId: null,
    info: info(turnActive, reason),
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
    queuedPrompts: {},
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

describe("a prompt sent while the agent is working", () => {
  it("is held with its text on screen instead of going to a runtime that would refuse it", async () => {
    vi.spyOn(api, "threadInfo").mockResolvedValue(info(true));
    const send = vi.spyOn(api, "threadSend").mockResolvedValue([]);
    useWorkspace.setState({ activeThreadId: "thr_q", threads: { thr_q: workingThread() } });

    const { getByTestId } = openComposer();
    const composer = getByTestId("composer-box") as HTMLTextAreaElement;
    fireEvent.change(composer, { target: { value: "and then run the tests" } });

    // The control says what the click will do before it is clicked. It used to be
    // disabled here, which is the silent no this replaces.
    const button = getByTestId("composer-send") as HTMLButtonElement;
    expect(button.disabled).toBe(false);
    expect(button.textContent).toBe("Hold");

    fireEvent.click(button);

    await waitFor(() => {
      expect(getByTestId("composer-queued-prompt").textContent).toBe("and then run the tests");
    });
    // The whole claim: nothing was offered to the runtime.
    expect(send).not.toHaveBeenCalled();
    // And the composer is empty, so the prompt is in one place rather than two.
    expect(composer.value).toBe("");
    // Who is holding it, and why. The runtime's sentence is the runtime's; the clause
    // about holding is plainly Tervin's, because the runtime queued nothing.
    const note = getByTestId("composer-turn-limit").textContent ?? "";
    expect(note).toContain(ACP_REFUSAL);
    expect(note).toContain("Tervin holds your next prompt");
  });

  it("goes out when the turn ends, and stops being shown as held", async () => {
    const threadInfo = vi.spyOn(api, "threadInfo").mockResolvedValue(info(true));
    const send = vi.spyOn(api, "threadSend").mockResolvedValue([]);
    useWorkspace.setState({ activeThreadId: "thr_q", threads: { thr_q: workingThread() } });

    const { getByTestId, queryByTestId } = openComposer();
    fireEvent.change(getByTestId("composer-box"), { target: { value: "now the tests" } });
    fireEvent.click(getByTestId("composer-send"));
    await waitFor(() => expect(getByTestId("composer-queued-prompt")).toBeTruthy());

    // The runtime's side of the turn ending: the adapter clears the flag and then emits
    // the state that takes the Thread out of the working set, which is what arrives on
    // `thread://state` and what makes the panel ask again.
    threadInfo.mockResolvedValue(info(false));
    useWorkspace.getState().setThreadState("thr_q", "completed");

    await waitFor(() => expect(send).toHaveBeenCalledWith("thr_q", "now the tests", []));
    // Released means released: the entry leaves the screen when the runtime has it, so
    // "held" never describes a prompt that is already being answered.
    await waitFor(() => expect(queryByTestId("composer-queue")).toBeNull());
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("carries the attachments it was written with, not the ones staged during the turn", async () => {
    const threadInfo = vi.spyOn(api, "threadInfo").mockResolvedValue(info(true));
    const send = vi.spyOn(api, "threadSend").mockResolvedValue([]);
    useWorkspace.setState({ activeThreadId: "thr_q", threads: { thr_q: workingThread() } });
    useWorkspace.getState().stageAttachment({ kind: "block", block_id: "blk_first" });

    const { getByTestId } = openComposer();
    fireEvent.change(getByTestId("composer-box"), { target: { value: "look at @src/tax.rs" } });
    fireEvent.click(getByTestId("composer-send"));
    await waitFor(() => expect(getByTestId("composer-queued-prompt")).toBeTruthy());
    // Counted on the entry, because what a held prompt carries is what will leave the
    // machine when it goes — the same reason the staged chips are shown before sending.
    expect(getByTestId("composer-queued-attachments").textContent).toBe("2 attachments");

    // Staged after the prompt was held. Reading the staging area at release time would
    // send this with text written before it existed — one prompt's context on another's
    // words, which is the one direction the honesty rule cannot bend in.
    useWorkspace.getState().stageAttachment({ kind: "block", block_id: "blk_later" });

    threadInfo.mockResolvedValue(info(false));
    useWorkspace.getState().setThreadState("thr_q", "completed");

    await waitFor(() =>
      expect(send).toHaveBeenCalledWith("thr_q", "look at @src/tax.rs", [
        { kind: "block", block_id: "blk_first" },
        { kind: "file", path: "src/tax.rs" },
      ]),
    );
    // The later one is still staged, so it goes with whatever is typed next.
    expect(useWorkspace.getState().stagedAttachments).toEqual([
      { kind: "block", block_id: "blk_later" },
    ]);
  });

  it("can be taken back while it is still held, and then nothing is sent", async () => {
    const threadInfo = vi.spyOn(api, "threadInfo").mockResolvedValue(info(true));
    const send = vi.spyOn(api, "threadSend").mockResolvedValue([]);
    useWorkspace.setState({ activeThreadId: "thr_q", threads: { thr_q: workingThread() } });

    const { getByTestId, queryByTestId } = openComposer();
    fireEvent.change(getByTestId("composer-box"), { target: { value: "wrong instruction" } });
    fireEvent.click(getByTestId("composer-send"));
    await waitFor(() => expect(getByTestId("composer-queued-prompt")).toBeTruthy());

    fireEvent.click(getByTestId("composer-queued-cancel"));
    expect(queryByTestId("composer-queue")).toBeNull();

    threadInfo.mockResolvedValue(info(false));
    useWorkspace.getState().setThreadState("thr_q", "completed");
    await waitFor(() => {
      expect((getByTestId("composer-send") as HTMLButtonElement).textContent).toBe("Send");
    });
    // A turn runs for minutes. Cancelling is the whole reason the hold is safe, so a
    // cancelled prompt arriving anyway is worse than never having offered the control.
    expect(send).not.toHaveBeenCalled();
  });

  it("goes straight through on a runtime that takes a prompt mid-turn, and is never held", async () => {
    // Claude-shaped: the same `unsupported` capability as ACP, and a `turn_active` that
    // stays false because the second prompt joins the same stdin rather than being
    // refused. A composer branching on the capability alone would hold this one, and
    // holding a prompt the runtime would have taken is the same silent decision in the
    // other direction.
    vi.spyOn(api, "threadInfo").mockResolvedValue(info(false, CLAUDE_STDIN));
    const send = vi.spyOn(api, "threadSend").mockResolvedValue([]);
    useWorkspace.setState({
      activeThreadId: "thr_q",
      threads: { thr_q: workingThread(false, CLAUDE_STDIN) },
    });

    const { getByTestId, queryByTestId } = openComposer();
    fireEvent.change(getByTestId("composer-box"), { target: { value: "also check the CSV" } });
    expect((getByTestId("composer-send") as HTMLButtonElement).textContent).toBe("Send");

    fireEvent.click(getByTestId("composer-send"));
    await waitFor(() => expect(send).toHaveBeenCalledWith("thr_q", "also check the CSV", []));
    // Nothing was held, so there is nothing on screen claiming to be waiting — and no
    // amber sentence quoting a refusal at a runtime that did not refuse.
    expect(queryByTestId("composer-queue")).toBeNull();
    expect(queryByTestId("composer-turn-limit")).toBeNull();
    expect(useWorkspace.getState().queuedPrompts.thr_q ?? []).toEqual([]);
  });

  it("is released even with the panel showing some other Thread", async () => {
    // The panel polls the Thread it is showing and no other. Left at that, a hold would
    // last until somebody came back to look at it — the same silence this replaces,
    // moved one surface along. `thread://state` arrives for every Thread, so the store
    // asks there too. No component is rendered here, which is the point.
    const threadInfo = vi.spyOn(api, "threadInfo").mockResolvedValue(info(false));
    const send = vi.spyOn(api, "threadSend").mockResolvedValue([]);
    useWorkspace.setState({ activeThreadId: null, threads: { thr_q: workingThread() } });
    useWorkspace.getState().queuePrompt("thr_q", "and the changelog", []);

    useWorkspace.getState().setThreadState("thr_q", "completed");

    await waitFor(() => expect(send).toHaveBeenCalledWith("thr_q", "and the changelog", []));
    expect(threadInfo).toHaveBeenCalledWith("thr_q");
    expect(useWorkspace.getState().queuedPrompts.thr_q).toEqual([]);
  });

  it("is kept and says why when the session ends before the turn does", async () => {
    const threadInfo = vi.spyOn(api, "threadInfo").mockResolvedValue(info(true));
    const send = vi.spyOn(api, "threadSend").mockResolvedValue([]);
    useWorkspace.setState({ activeThreadId: "thr_q", threads: { thr_q: workingThread() } });

    const { getByTestId, getByText } = openComposer();
    fireEvent.change(getByTestId("composer-box"), { target: { value: "finish the refactor" } });
    fireEvent.click(getByTestId("composer-send"));
    await waitFor(() => expect(getByTestId("composer-queued-prompt")).toBeTruthy());

    // `thread_info` answers null for a session the registry no longer holds — what
    // `thread_stop` leaves behind. There is nothing left to release into.
    threadInfo.mockResolvedValue(null);
    useWorkspace.getState().setThreadState("thr_q", "completed");

    await waitFor(() => expect(getByText(/The session ended before it could be sent/)).toBeTruthy());
    expect(getByTestId("composer-queued-prompt").textContent).toBe("finish the refactor");
    expect(send).not.toHaveBeenCalled();
    const said = () => useWorkspace.getState().notices.filter((n) => n.includes("The session ended"));
    expect(said()).toHaveLength(1);
    // Asked again, it is one sentence and not one for each poll.
    await useWorkspace.getState().refreshThreadInfo("thr_q");
    expect(said()).toHaveLength(1);
  });

  it("a_refused_one_stays_whole_holds_back_the_next_and_goes_only_on_send_again", async () => {
    vi.spyOn(api, "threadInfo").mockResolvedValue(info(false));
    const send = vi.spyOn(api, "threadSend").mockRejectedValueOnce("the agent said no").mockResolvedValue([]);
    const first = `${"a long instruction ".repeat(10)}end`;
    const file = { kind: "file", path: "src/a.ts" };
    useWorkspace.setState({
      activeThreadId: "thr_q",
      threads: { thr_q: workingThread() },
      queuedPrompts: {
        thr_q: [
          { id: "1", text: first, attachments: [file] },
          { id: "2", text: "and the changelog", attachments: [] },
        ],
      },
    });
    const { findByText, getByRole, getAllByTestId } = openComposer();
    await useWorkspace.getState().refreshThreadInfo("thr_q");
    await findByText("Sending it failed: the agent said no");
    expect(getAllByTestId("composer-queued-prompt").map((row) => row.textContent)).toEqual([first, "and the changelog"]);

    await useWorkspace.getState().refreshThreadInfo("thr_q");
    expect(send).toHaveBeenCalledTimes(1);

    fireEvent.click(getByRole("button", { name: "Send again" }));
    await waitFor(() => expect(send).toHaveBeenCalledTimes(2));
    expect(send).toHaveBeenLastCalledWith("thr_q", first, [file]);
    // The next turn's end, as the poll reports it.
    await waitFor(async () => {
      await useWorkspace.getState().refreshThreadInfo("thr_q");
      expect(send).toHaveBeenLastCalledWith("thr_q", "and the changelog", []);
    });
    expect(useWorkspace.getState().queuedPrompts.thr_q).toEqual([]);
  });
});
