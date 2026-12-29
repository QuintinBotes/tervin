/**
 * @vitest-environment jsdom
 *
 * The handoff window (spec 028 stage 4).
 *
 * Hand off opens a window holding the whole packet, the record beside it, the estimate and the
 * destination, and its one press calls `threadHandoffSend` with the box's text and nothing else.
 * Driven through the real app on the Agents surface, with `api` spied at the IPC wrappers: the
 * host's answers are what `thread_handoff` and `thread_handoff_send` return, written here.
 * `threadStart` and `threadSend` are spied too, so "nothing else is called" is a measurement.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace, type ThreadView } from "../lib/store";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";

const FROM = "thr_from";
const OTHER = "thr_other";
const PACKET = "You are picking up work in progress.\n\n## The task\n\nfix the parser\n";

function bundle(over: Partial<api.ContextBundle> = {}): api.ContextBundle {
  return {
    task: "fix the parser",
    origin: "codex",
    outcome: "idle",
    plan: [],
    files_touched: [],
    commands: [],
    tests: [],
    problems: [],
    refusals: [],
    last_message: null,
    carried_from: null,
    carried_briefing: null,
    omissions: [],
    cut: [],
    tokens_estimate: 0,
    over_ceiling_by: null,
    received_from_tervin: null,
    left_out: [],
    ask_of_next: "Continue from where it got to.",
    ...over,
  };
}

function prepared(over: Partial<api.HandoffResponse> = {}): api.HandoffResponse {
  return {
    prompt: PACKET,
    summary: "carries 0 files, 0 commands",
    bundle: bundle(),
    snapshot_id: "a".repeat(32),
    cut: [],
    tokens_estimate: Math.ceil(PACKET.length / 4),
    over_ceiling_by: null,
    ...over,
  };
}

function thread(id: string, title: string, accepts: boolean): ThreadView {
  return {
    id,
    profileId: "p1",
    runtimeId: "codex",
    title,
    state: "idle",
    events: [],
    capabilities: null,
    permissions: null,
    info: accepts
      ? ({ accepts_input: true, turn_active: false, running: true } as unknown as ThreadView["info"])
      : null,
    paneId: null,
    placement: null,
  } as ThreadView;
}

let send: ReturnType<typeof vi.spyOn>;

beforeAll(() => {
  installBrowserGaps();
  Element.prototype.scrollIntoView = function scrollIntoView(): void {};
  Element.prototype.scrollTo = function scrollTo(): void {};
});

beforeEach(() => {
  setWindowWidth(1400);
  resetWorkspace();
  useWorkspace.setState({ handoffWindow: null });
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "pty-1",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
  vi.spyOn(api, "threadSend").mockResolvedValue(undefined as never);
  vi.spyOn(api, "threadStart").mockResolvedValue(undefined as never);
  vi.spyOn(api, "threadHandoff").mockResolvedValue(prepared());
  send = vi.spyOn(api, "threadHandoffSend").mockResolvedValue({
    thread_id: "thr_new",
    prompt_event_id: "evt_1",
    handed_over: true,
    edited: false,
    tokens_estimate: 1,
    receipt_problem: null,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Open the Agents surface on the source Thread and press Hand off. */
async function openWindow(threads: ThreadView[] = [], withProfile = true): Promise<void> {
  await mountApp();
  await act(async () => {
    const all: Record<string, ThreadView> = { [FROM]: thread(FROM, "fix the parser", false) };
    for (const t of threads) all[t.id] = t;
    useWorkspace.setState({
      threads: all,
      activeThreadId: FROM,
      agents: {
        profiles: (withProfile ? [
          {
            id: "p_claude",
            name: "Claude Code",
            runtime_id: "claude-code",
            binary: "claude",
            args: [],
            env: {},
            model: null,
            permission_mode: null,
            badge: null,
            sensitive: false,
          },
        ] : []),
        default_profile: "p_claude",
        launch_options: { "claude-code": { models: [], efforts: [], modes: [] } },
        tiers: {},
        profiles_path: "~/.config/tervin/agents.toml",
        mcp_path: "~/.config/tervin/mcp.json",
      } as unknown as api.AgentsOverview,
    });
    useWorkspace.getState().setSurface("agents");
  });
  const press = await waitFor(() => {
    const found = [...document.querySelectorAll("button")].find((b) => b.textContent === "Hand off");
    if (!found) throw new Error("no Hand off button");
    return found;
  });
  await act(async () => {
    fireEvent.click(press);
  });
  await waitFor(() => {
    if (!box()) throw new Error("the handoff window did not open");
  });
}

const box = () => document.querySelector<HTMLTextAreaElement>('[data-testid="handoff-text"]');
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]');
const text = (id: string) => document.querySelector(`[data-testid="${id}"]`)?.textContent ?? "";
const primary = () =>
  [...(dialog()?.querySelectorAll("button") ?? [])].find(
    (b) => b.textContent === "Launch" || b.textContent === "Send",
  );

async function press(button: HTMLElement | undefined): Promise<void> {
  if (!button) throw new Error("no such button");
  await act(async () => {
    fireEvent.click(button);
  });
  await act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

const ask = () => document.querySelector<HTMLInputElement>('[data-testid="handoff-ask"]');
const leftOut = () => document.querySelector<HTMLTextAreaElement>('[data-testid="handoff-left-out"]');

async function change(field: HTMLInputElement | HTMLTextAreaElement | null, value: string): Promise<void> {
  await act(async () => {
    fireEvent.change(field!, { target: { value } });
  });
}

async function type(value: string): Promise<void> {
  await act(async () => {
    fireEvent.change(box()!, { target: { value } });
  });
}

describe("the handoff window", () => {
  it("hand_off_opens_a_window_holding_the_whole_packet_and_the_record_beside_it", async () => {
    await openWindow();
    expect(box()!.value).toBe(PACKET);
    expect(dialog()?.querySelector('[data-testid="prepared-briefing"]')).not.toBeNull();
    // Not the composer: the packet is no longer dropped into it.
    expect(useWorkspace.getState().pendingHandoff).toBeNull();
  });

  it("the_estimate_is_recounted_from_the_box_and_names_the_cuts", async () => {
    vi.spyOn(api, "threadHandoff").mockResolvedValue(
      prepared({ cut: ["28 earlier commands", "excerpts of 6 commands"] }),
    );
    await openWindow();
    expect(text("handoff-estimate")).toBe(
      `about ${Math.ceil(PACKET.length / 4)} tokens of 2,000; cut: 28 earlier commands, excerpts of 6 commands`,
    );
    await type("x".repeat(400));
    expect(text("handoff-estimate")).toContain("about 100 tokens of 2,000");
  });

  it("an_over_ceiling_packet_says_by_how_much_and_what_is_never_cut", async () => {
    const long = "y".repeat(8_400);
    vi.spyOn(api, "threadHandoff").mockResolvedValue(prepared({ prompt: long, over_ceiling_by: 100 }));
    await openWindow();
    expect(text("handoff-over")).toBe(
      "over the ceiling by about 100 tokens; refusals, tests, the carried history, what was left out and the ask of next are never cut",
    );
  });

  it("the_record_says_how_many_test_runs_tervin_observed_and_how_many_were_reported", async () => {
    const line = (by: api.Observer): api.TestLine => ({
      suite: "cargo test",
      passed: 5,
      failed: 0,
      skipped: 0,
      exit_code: 0,
      by,
    });
    vi.spyOn(api, "threadHandoff").mockResolvedValue(
      prepared({
        bundle: bundle({
          tests: [
            line({ kind: "tervin", block_id: "blk_1" }),
            line({ kind: "runtime", name: "Claude Code" }),
            line({ kind: "runtime", name: "Codex" }),
          ],
        }),
      }),
    );
    await openWindow();
    expect(text("briefing-tests")).toBe(
      "Test runs: 1 observed by Tervin, 2 as the agent reported them.",
    );
  });

  it("another_tools_test_run_is_counted_as_its_own_and_never_as_the_agents_report", async () => {
    const line = (by: api.Observer): api.TestLine => ({
      suite: "bun run test",
      passed: 30,
      failed: 0,
      skipped: 0,
      exit_code: 0,
      by,
    });
    vi.spyOn(api, "threadHandoff").mockResolvedValue(
      prepared({
        bundle: bundle({
          tests: [
            line({ kind: "foreign", tool: "Stint's daemon" }),
            line({ kind: "runtime", name: "Codex" }),
          ],
        }),
      }),
    );
    await openWindow();
    expect(text("briefing-tests")).toBe(
      "Test runs: 0 observed by Tervin, 1 as the agent reported them, 1 run by another tool and carried in its packet.",
    );
  });

  it("a_packet_with_no_test_result_draws_no_test_line", async () => {
    await openWindow();
    expect(document.querySelector('[data-testid="briefing-tests"]')).toBeNull();
  });

  it("editing_the_packet_says_edited_and_moves_no_count", async () => {
    await openWindow();
    expect(document.querySelector('[data-testid="briefing-edited"]')).toBeNull();
    const summary = text("briefing-summary");
    await type(`${PACKET}\nAlso check the lexer.`);
    expect(document.querySelector('[data-testid="briefing-edited"]')).not.toBeNull();
    // The record is the host's, so an edit changes the word and no count.
    expect(text("briefing-summary")).toBe(summary);
  });

  it("the_button_reads_launch_for_a_profile_and_send_for_a_running_thread", async () => {
    await openWindow();
    expect(primary()?.textContent).toBe("Launch");
    cleanup();
    resetWorkspace();
    useWorkspace.setState({ handoffWindow: null });

    // No profile, one running Thread that takes prompts: it is the destination, the button
    // says Send, and the press addresses that Thread and not the one the packet came from.
    await openWindow([thread(OTHER, "the lexer work", true)], false);
    expect(primary()?.textContent).toBe("Send");
    await press(primary());
    expect(send).toHaveBeenCalledWith("a".repeat(32), PACKET, { kind: "thread", thread_id: OTHER });
  });

  it("offers_a_running_thread_read_back_after_a_reload_that_nobody_has_opened", async () => {
    // #454: the host holds it and says it takes prompts. One it does not hold has no `info`.
    const remembered = { ...thread("thr_gone", "an old run", false), storedOnly: true };
    await openWindow([{ ...thread(OTHER, "the lexer work", true), storedOnly: true }, remembered], false);
    expect(primary()?.textContent).toBe("Send");
    await press(primary());
    expect(send).toHaveBeenCalledWith("a".repeat(32), PACKET, { kind: "thread", thread_id: OTHER });
    expect(document.body.textContent).not.toContain("an old run");
  });

  it("a_chosen_destination_that_stops_taking_prompts_is_cleared_not_swapped", async () => {
    // A profile is on offer too, so a silent fallback would have somewhere to go.
    await openWindow([thread(OTHER, "the lexer work", true)]);
    await act(async () => {
      const win = useWorkspace.getState().handoffWindow!;
      useWorkspace.getState().setHandoffWindow({ ...win, target: `thread:${OTHER}` });
    });
    expect(primary()?.textContent).toBe("Send");
    await act(async () => {
      const other = useWorkspace.getState().threads[OTHER]!;
      useWorkspace.setState({
        threads: {
          ...useWorkspace.getState().threads,
          [OTHER]: { ...other, info: { accepts_input: true, turn_active: true, running: true } as never },
        },
      });
    });
    await press(primary());
    expect(send).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain("The Thread you chose has stopped taking prompts");
  });

  it("a_stored_window_stays_on_screen_when_another_thread_is_selected", async () => {
    await openWindow([thread(OTHER, "the lexer work", true)]);
    await type(`${PACKET}edited`);
    await act(async () => useWorkspace.setState({ activeThreadId: OTHER }));
    // Past the closing animation, so a window that had closed and was merely still leaving
    // cannot pass for one that stayed open.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 400));
    });
    expect(dialog(), "the window is not on screen").not.toBeNull();
    expect(dialog()?.hasAttribute("data-closed")).toBe(false);
    expect(box()?.value).toBe(`${PACKET}edited`);
  });

  it("an_edited_packet_survives_looking_at_another_surface_and_coming_back", async () => {
    await openWindow();
    await type(`${PACKET}\nAlso check the lexer.`);
    await act(async () => useWorkspace.getState().setSurface("review"));
    await waitFor(() => expect(box()).toBeNull());
    await act(async () => useWorkspace.getState().setSurface("agents"));
    await waitFor(() => expect(box()?.value).toBe(`${PACKET}\nAlso check the lexer.`));
  });

  it("closing_during_a_send_is_allowed_and_its_answer_arrives_as_a_notice", async () => {
    // A write to an agent has no deadline, so a window that refused to close while one
    // returned could be held open for good.
    let fail: (reason: unknown) => void = () => {};
    send.mockReturnValueOnce(new Promise<api.HandoffSent>((_, reject) => (fail = reject)));
    await openWindow();
    await press(primary());
    expect(text("handoff-sending")).toContain("does not stop the send");
    const close = [...(dialog()?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent === "Close",
    );
    await press(close);
    await waitFor(() => expect(box()).toBeNull());
    await act(async () => {
      fail({
        code: "handoff_possibly_sent",
        message: "The send failed partway (broken pipe); Tervin cannot say whether the agent received the packet.",
      });
    });
    await waitFor(() =>
      expect(useWorkspace.getState().notices.join(" ")).toContain("cannot say whether"),
    );
  });

  it("a_window_being_dismissed_sends_nothing_even_while_it_animates_out", async () => {
    await openWindow();
    const launch = primary()!;
    const cancel = [...(dialog()?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent === "Cancel",
    )!;
    // Both in one turn: the dialog is still drawn, leaving, when Launch is pressed.
    await act(async () => {
      fireEvent.click(cancel);
      fireEvent.click(launch);
    });
    expect(send).not.toHaveBeenCalled();
  });

  it("the_sending_line_keeps_naming_a_thread_that_stops_taking_prompts_mid_send", async () => {
    send.mockReturnValueOnce(new Promise<api.HandoffSent>(() => {}));
    await openWindow([thread(OTHER, "the lexer work", true)], false);
    await press(primary());
    expect(text("handoff-target")).toBe("Sending to the lexer work");
    await act(async () => {
      const other = useWorkspace.getState().threads[OTHER]!;
      useWorkspace.setState({
        threads: {
          ...useWorkspace.getState().threads,
          [OTHER]: { ...other, info: { accepts_input: true, turn_active: true, running: true } as never },
        },
      });
    });
    expect(text("handoff-target")).toBe("Sending to the lexer work");
  });

  it("clearing_thread_history_closes_the_window", async () => {
    vi.spyOn(api, "threadsForgetAll").mockResolvedValue(0 as never);
    await openWindow();
    await act(async () => {
      await useWorkspace.getState().forgetAllThreads();
    });
    expect(useWorkspace.getState().handoffWindow).toBeNull();
  });

  it("forgetting_the_source_thread_closes_its_window", async () => {
    vi.spyOn(api, "threadForget").mockResolvedValue(0 as never);
    await openWindow();
    await act(async () => {
      await useWorkspace.getState().forgetThread(FROM);
    });
    expect(useWorkspace.getState().handoffWindow).toBeNull();
  });

  it("closing_returns_the_keyboard_to_hand_off", async () => {
    await openWindow();
    const cancel = [...(dialog()?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent === "Cancel",
    );
    await press(cancel);
    await waitFor(
      () => expect((document.activeElement as HTMLElement | null)?.textContent).toBe("Hand off"),
      { timeout: 2000 },
    );
  });

  it("the_press_calls_thread_handoff_send_with_the_box_and_the_target_and_nothing_else", async () => {
    // The host measured the edit and says so; the notice repeats the host's word.
    send.mockResolvedValueOnce({
      thread_id: "thr_new",
      prompt_event_id: "evt_1",
      handed_over: true,
      edited: true,
      tokens_estimate: 1,
      receipt_problem: null,
    });
    await openWindow();
    const edited = ` ${PACKET}See @src/lib.rs\n`;
    await type(edited);
    await press(primary());
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith("a".repeat(32), edited, {
      kind: "launch",
      profile_id: "p_claude",
      cwd: null,
      model: null,
      effort: null,
      permission_mode: null,
      share_worktree: false,
    });
    expect(api.threadStart).not.toHaveBeenCalled();
    expect(api.threadSend).not.toHaveBeenCalled();
    // The dialog animates out rather than vanishing, so it is gone once that has run.
    await waitFor(() => expect(dialog()).toBeNull());
    expect(useWorkspace.getState().notices.join(" ")).toContain(
      "Handed the packet to Claude Code, edited before it was sent.",
    );
  });

  it("a_send_that_did_not_go_keeps_the_edited_text_and_says_the_packet_is_still_prepared", async () => {
    send.mockRejectedValueOnce({
      code: "handoff_not_sent",
      message: "Nothing was sent: the agent could not start. The packet is still prepared.",
    });
    await openWindow();
    await type(`${PACKET}edited`);
    await press(primary());
    expect(box()!.value).toBe(`${PACKET}edited`);
    expect(text("handoff-problem")).toContain("still prepared");
    expect(primary()?.hasAttribute("disabled")).toBe(false);
  });

  it("a_send_that_may_have_gone_keeps_the_text_and_says_the_packet_is_used_up", async () => {
    send.mockRejectedValueOnce({
      code: "handoff_possibly_sent",
      message: "The send failed partway (broken pipe); Tervin cannot say whether the agent received the packet.",
    });
    await openWindow();
    await type(`${PACKET}edited`);
    await press(primary());
    expect(box()!.value).toBe(`${PACKET}edited`);
    expect(text("handoff-problem")).toContain("cannot say whether");
    const button = primary()!;
    expect(button.getAttribute("aria-disabled") ?? button.hasAttribute("disabled").toString()).toBe("true");
    expect(dialog()?.textContent).toContain("This packet is used up");
  });

  it("a_queued_send_is_said_to_be_queued_not_delivered", async () => {
    send.mockResolvedValueOnce({
      thread_id: "thr_new",
      prompt_event_id: "evt_1",
      handed_over: false,
      edited: false,
      tokens_estimate: 1,
      receipt_problem: null,
    });
    await openWindow();
    await press(primary());
    const said = useWorkspace.getState().notices.join(" ");
    expect(said).toContain("Queued the packet for Claude Code. Tervin cannot confirm it arrived.");
    expect(said).not.toContain("Handed");
  });

  it("an_unedited_send_says_unedited_and_a_receipt_problem_is_said_too", async () => {
    send.mockResolvedValueOnce({
      thread_id: "thr_new",
      prompt_event_id: "evt_1",
      handed_over: true,
      edited: false,
      tokens_estimate: 1,
      receipt_problem: "The packet was handed over, but Tervin could not save the record of it.",
    });
    await openWindow();
    await press(primary());
    const said = useWorkspace.getState().notices.join(" ");
    expect(said).toContain("Handed the packet to Claude Code, unedited.");
    expect(said).toContain("could not save the record of it");
  });

  for (const code of ["handoff_expired", "handoff_forgotten"]) {
    it(`a_${code}_answer_keeps_the_text_and_says_the_packet_is_used_up`, async () => {
      send.mockRejectedValueOnce({ code, message: `the host's sentence for ${code}` });
      await openWindow();
      await type(`${PACKET}edited`);
      await press(primary());
      expect(box()!.value).toBe(`${PACKET}edited`);
      expect(text("handoff-problem")).toBe(`the host's sentence for ${code}`);
      expect(dialog()?.textContent).toContain("This packet is used up");
    });
  }

  it("a_busy_answer_keeps_the_text_and_leaves_the_button_live", async () => {
    send.mockRejectedValueOnce({
      code: "handoff_busy",
      message: "That Thread is busy or has ended; nothing was sent.",
    });
    await openWindow();
    await press(primary());
    expect(text("handoff-problem")).toContain("busy");
    expect(primary()?.hasAttribute("disabled")).toBe(false);
    expect(dialog()?.textContent).not.toContain("This packet is used up");
  });

  it("the_box_and_destination_are_locked_while_a_send_returns", async () => {
    send.mockReturnValueOnce(new Promise<api.HandoffSent>(() => {}));
    await openWindow();
    await press(primary());
    expect(box()!.readOnly).toBe(true);
    expect(text("handoff-target")).toBe("Sending to Claude Code");
  });

  it("a_late_prepare_never_replaces_a_newer_window", async () => {
    // Hand off on this Thread is slow; a window from another Thread opens and is edited in
    // the meantime. The late packet must not land over it.
    let late: (value: api.HandoffResponse) => void = () => {};
    vi.spyOn(api, "threadHandoff").mockReturnValueOnce(
      new Promise<api.HandoffResponse>((resolve) => (late = resolve)),
    );
    await mountApp();
    await act(async () => {
      useWorkspace.setState({
        threads: { [FROM]: thread(FROM, "fix the parser", false) },
        activeThreadId: FROM,
      });
      useWorkspace.getState().setSurface("agents");
    });
    const handOff = await waitFor(() => {
      const found = [...document.querySelectorAll("button")].find((b) => b.textContent === "Hand off");
      if (!found) throw new Error("no Hand off button");
      return found;
    });
    await act(async () => {
      fireEvent.click(handOff);
    });
    const newer = {
      handoff: prepared({ snapshot_id: "b".repeat(32) }),
      from: { id: OTHER, title: "the lexer work" },
      text: "my edits to the other packet",
      ask: "Continue from where it got to.",
      askOwn: false,
      leftOut: "",
      builtWith: { ask: "Continue from where it got to.", leftOut: "" },
      target: null,
      sending: false,
      problem: null,
    };
    await act(async () => useWorkspace.getState().setHandoffWindow(newer));
    await act(async () => {
      late(prepared());
    });
    expect(useWorkspace.getState().handoffWindow?.text).toBe("my edits to the other packet");
    expect(useWorkspace.getState().notices.join(" ")).toContain("Press Hand off on fix the parser again");
  });

  it("closing_the_window_sends_nothing", async () => {
    await openWindow();
    const cancel = [...(dialog()?.querySelectorAll("button") ?? [])].find(
      (b) => b.textContent === "Cancel",
    );
    await press(cancel);
    expect(send).not.toHaveBeenCalled();
    expect(api.threadStart).not.toHaveBeenCalled();
    expect(api.threadSend).not.toHaveBeenCalled();
  });
});

/**
 * Spec 028 US3 (T031): the ask of the next agent and what was left out are the person's to set,
 * and the packet is built again with them, so the box still holds every byte that goes.
 */
describe("the ask of next and what was left out", () => {
  it("the_ask_row_is_prefilled_with_the_proposed_ask", async () => {
    await openWindow();
    expect(ask()!.value).toBe("Continue from where it got to.");
    expect(leftOut()!.value).toBe("");
  });

  it("a_blank_ask_is_refused_beside_the_press_and_nothing_is_sent", async () => {
    await openWindow();
    const asked = vi.mocked(api.threadHandoff).mock.calls.length;
    await change(ask(), "   ");
    await press(primary());
    expect(send).not.toHaveBeenCalled();
    expect(dialog()?.textContent).toContain("Write one instruction for the next agent.");
    await act(async () => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(vi.mocked(api.threadHandoff).mock.calls.length).toBe(asked);
  });

  it("a_changed_ask_or_typed_lines_prepare_the_packet_again_and_the_box_shows_it", async () => {
    await openWindow();
    const rebuilt = `${PACKET}\n## Left out\n\n- the benches\n\n## Ask of next\n\nRead the test first.\n`;
    const again = vi.spyOn(api, "threadHandoff").mockResolvedValue(
      prepared({
        prompt: rebuilt,
        snapshot_id: "b".repeat(32),
        bundle: bundle({ ask_of_next: "Read the test first.", left_out: ["the benches"] }),
      }),
    );
    await change(ask(), "Read the test first.");
    await change(leftOut(), "the benches\n\n");
    // Until the new packet is back, the press waits for it rather than sending the old one.
    await press(primary());
    expect(send).not.toHaveBeenCalled();
    await waitFor(() => expect(box()!.value).toBe(rebuilt));
    expect(again).toHaveBeenLastCalledWith(FROM, "Read the test first.", ["the benches"]);
    await press(primary());
    expect(send).toHaveBeenCalledWith("b".repeat(32), rebuilt, expect.objectContaining({ kind: "launch" }));
    // A rebuilt packet is not an edited one.
    expect(document.querySelector('[data-testid="briefing-edited"]')).toBeNull();
  });

  it("an_edited_box_is_never_rebuilt_under_the_person", async () => {
    await openWindow();
    await type(`${PACKET}my own words`);
    expect(ask()!.readOnly).toBe(true);
    expect(leftOut()!.readOnly).toBe(true);
    const asked = vi.mocked(api.threadHandoff).mock.calls.length;
    await change(ask(), "Something else.");
    await act(async () => new Promise((resolve) => setTimeout(resolve, 400)));
    expect(vi.mocked(api.threadHandoff).mock.calls.length).toBe(asked);
    expect(box()!.value).toBe(`${PACKET}my own words`);
    await press(primary());
    expect(send).toHaveBeenCalledWith("a".repeat(32), `${PACKET}my own words`, expect.anything());
  });

  it("the_box_is_locked_while_a_change_to_the_ask_is_built_in", async () => {
    await openWindow();
    vi.spyOn(api, "threadHandoff").mockResolvedValue(
      prepared({ prompt: `${PACKET}rebuilt`, snapshot_id: "b".repeat(32),
        bundle: bundle({ ask_of_next: "Review only." }) }),
    );
    await change(ask(), "Review only.");
    // An edit now would lock the ask out of the packet while it still shows on screen.
    expect(box()!.readOnly).toBe(true);
    await waitFor(() => expect(box()!.value).toBe(`${PACKET}rebuilt`));
    expect(box()!.readOnly).toBe(false);
  });

  it("a_late_rebuild_never_replaces_the_packet_after_its_fields_changed_back_or_a_send", async () => {
    await openWindow();
    let late!: (value: api.HandoffResponse) => void;
    vi.spyOn(api, "threadHandoff").mockReturnValue(new Promise((resolve) => { late = resolve; }));
    send.mockRejectedValue({ code: "handoff_possibly_sent", message: "The send failed partway." });
    await change(ask(), "Review only.");
    await act(async () => new Promise((resolve) => setTimeout(resolve, 400)));
    await change(ask(), "Continue from where it got to.");
    await press(primary());
    expect(send).toHaveBeenCalledWith("a".repeat(32), PACKET, expect.anything());
    await act(async () => {
      late(prepared({ prompt: "a later packet", snapshot_id: "c".repeat(32) }));
    });
    expect(box()!.value).toBe(PACKET);
    expect(dialog()?.textContent).toContain("This packet is used up.");
  });

  it("an_untouched_proposed_ask_is_proposed_again_by_the_host", async () => {
    await openWindow();
    const again = vi.spyOn(api, "threadHandoff").mockResolvedValue(
      prepared({ prompt: `${PACKET}rebuilt`, snapshot_id: "b".repeat(32),
        bundle: bundle({ ask_of_next: "Continue the task; check its last edits first." }) }),
    );
    await change(leftOut(), "the docs");
    await waitFor(() => expect(box()!.value).toBe(`${PACKET}rebuilt`));
    expect(again).toHaveBeenLastCalledWith(FROM, undefined, ["the docs"]);
    expect(ask()!.value).toBe("Continue the task; check its last edits first.");
    expect(ask()!.maxLength).toBe(400);
  });

  const PREPARING = "Preparing the packet again with your changes.";
  const again = () =>
    [...(dialog()?.querySelectorAll("button") ?? [])].find((b) => b.textContent === "Prepare again");
  const rebuiltWith = (askOfNext: string) =>
    prepared({
      prompt: `${PACKET}${askOfNext}`,
      snapshot_id: "b".repeat(32),
      bundle: bundle({ ask_of_next: askOfNext }),
    });

  /** Open the window, change the ask, and let the host refuse the rebuild with this reason. */
  async function failRebuild(reason: string) {
    await openWindow();
    const host = vi
      .spyOn(api, "threadHandoff")
      .mockReset()
      .mockRejectedValueOnce({ code: "internal", message: reason });
    await change(ask(), "Review only.");
    await waitFor(() => expect(text("handoff-problem")).toBe(reason));
    return host;
  }

  it("a_failed_rebuild_says_why_and_never_that_it_is_still_preparing", async () => {
    await failRebuild("The Thread's record could not be read.");
    expect(text("handoff-problem")).toBe("The Thread's record could not be read.");
    expect(dialog()?.textContent).not.toMatch(/preparing/i);
  });

  it("one_press_after_a_failed_rebuild_asks_again_with_the_same_fields_and_a_success_can_be_sent", async () => {
    const host = await failRebuild("The Thread's record could not be read.");
    host.mockResolvedValueOnce(rebuiltWith("Review only."));
    await press(again());
    await waitFor(() => expect(box()!.value).toBe(`${PACKET}Review only.`));
    expect(host).toHaveBeenCalledTimes(2);
    expect(host.mock.calls[1]).toEqual(host.mock.calls[0]);
    expect(document.querySelector('[data-testid="handoff-problem"]')).toBeNull();
    expect(again()).toBeUndefined();
    await press(primary());
    expect(send).toHaveBeenCalledWith("b".repeat(32), `${PACKET}Review only.`, expect.anything());
  });

  it("a_second_failed_rebuild_is_said_again_and_can_be_asked_again", async () => {
    const host = await failRebuild("The first reason.");
    host.mockRejectedValueOnce({ code: "internal", message: "The second reason." });
    await press(again());
    await waitFor(() => expect(text("handoff-problem")).toBe("The second reason."));
    expect(dialog()?.textContent).not.toMatch(/preparing/i);
    expect(again()).toBeDefined();
  });

  it("the_press_that_prepares_again_leaves_the_keyboard_in_the_window", async () => {
    const host = await failRebuild("The first reason.");
    host.mockReturnValueOnce(new Promise(() => {}));
    again()?.focus();
    await press(again());
    expect(again()).toBeUndefined();
    expect(document.activeElement).toBe(box());
  });

  it("a_running_rebuild_says_it_is_preparing_the_first_time_and_after_the_press", async () => {
    await openWindow();
    let fail!: (reason: unknown) => void;
    const host = vi
      .spyOn(api, "threadHandoff")
      .mockReset()
      .mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }))
      .mockReturnValueOnce(new Promise(() => {}));
    await change(ask(), "Review only.");
    await waitFor(() => expect(host).toHaveBeenCalledTimes(1));
    expect(dialog()?.textContent).toContain(PREPARING);
    await act(async () => fail({ code: "internal", message: "The first reason." }));
    await press(again());
    expect(dialog()?.textContent).toContain(PREPARING);
    await waitFor(() => expect(host).toHaveBeenCalledTimes(2));
    expect(dialog()?.textContent).toContain(PREPARING);
    expect(again()).toBeUndefined();
  });

  it("after_a_failed_rebuild_the_old_packet_can_be_neither_sent_nor_edited", async () => {
    await failRebuild("The Thread's record could not be read.");
    expect(primary()?.hasAttribute("disabled")).toBe(true);
    expect(box()!.readOnly).toBe(true);
    await press(primary());
    expect(send).not.toHaveBeenCalled();
  });

  it("changing_a_field_after_a_failed_rebuild_prepares_again_without_the_old_reason", async () => {
    const host = await failRebuild("The first reason.");
    host.mockResolvedValueOnce(rebuiltWith("Fix the lexer."));
    await change(ask(), "Fix the lexer.");
    expect(dialog()?.textContent).not.toContain("The first reason.");
    expect(dialog()?.textContent).toContain(PREPARING);
    await waitFor(() => expect(box()!.value).toBe(`${PACKET}Fix the lexer.`));
    expect(host).toHaveBeenLastCalledWith(FROM, "Fix the lexer.", []);
    expect(dialog()?.textContent).not.toContain("The first reason.");
  });

  it("a_late_failure_of_an_older_rebuild_is_not_said_of_the_one_running", async () => {
    await openWindow();
    let fail!: (reason: unknown) => void;
    const host = vi
      .spyOn(api, "threadHandoff")
      .mockReset()
      .mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }))
      .mockReturnValueOnce(new Promise(() => {}));
    await change(ask(), "Review only.");
    await waitFor(() => expect(host).toHaveBeenCalledTimes(1));
    // Away and back, so the fields match the older request while a newer one is out.
    await change(ask(), "Fix the lexer.");
    await change(ask(), "Review only.");
    await waitFor(() => expect(host).toHaveBeenCalledTimes(2));
    await act(async () => fail({ code: "internal", message: "The older reason." }));
    expect(dialog()?.textContent).not.toContain("The older reason.");
    expect(dialog()?.textContent).toContain(PREPARING);
  });

  it("the_strip_calls_what_tervin_did_not_carry_not_included", async () => {
    vi.spyOn(api, "threadHandoff").mockResolvedValue(
      prepared({ bundle: bundle({ omissions: ["terminal scrollback"] }) }),
    );
    await openWindow();
    expect(text("briefing-omissions")).toBe("Not included: terminal scrollback.");
  });
});
