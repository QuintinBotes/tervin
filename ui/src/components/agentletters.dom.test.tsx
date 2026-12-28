/** @vitest-environment jsdom */

/** Another agent's message waits above the box, and only its own Send sends it (#1034). */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";
import { Composer } from "../surfaces/terminal/Composer";

vi.mock(import("../lib/api"), async (original) => ({
  ...(await original()),
  agentLetters: vi.fn(),
  agentLetterSend: vi.fn(),
  agentLetterDiscard: vi.fn(),
  threadSend: vi.fn(),
}));

const letter = (id: number, thread_id = "t1", text = "Tests pass."): api.AgentLetter => ({
  id,
  thread_id,
  to: "Claude Code · Thread t1",
  author: "Codex · Thread aaaa1111",
  text,
  at: "2026-12-28T10:00:00Z",
  sending: false,
  unsure: false,
});

const view = (id: string): ThreadView => ({
  id,
  profileId: "p1",
  runtimeId: "claude-code",
  displayName: "Claude Code",
  title: "Check the form",
  state: "executing",
  events: [],
  capabilities: null,
  permissions: null,
  info: { running: true, metadata: { cwd: "/proj" } } as api.ThreadInfo,
});

const initial = useWorkspace.getState();

let clock = 0;
/** A press by somebody who has read what is drawn, and not one that a new message slid under. */
async function press(button: HTMLElement) {
  clock += 1000;
  await act(async () => fireEvent.click(button));
}

beforeEach(() => {
  vi.spyOn(performance, "now").mockImplementation(() => clock);
  vi.mocked(api.agentLetterSend).mockResolvedValue([]);
  vi.mocked(api.agentLetterDiscard).mockResolvedValue(true);
  useWorkspace.setState({
    ...initial,
    threads: { t1: view("t1"), t2: view("t2") },
    activeThreadId: "t1",
    composerDrafts: { t1: "what I was typing" },
    queuedPrompts: {},
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const waiting = () => screen.findByRole("region", { name: "Messages from other agents" });

it.each([
  ["the terminal's composer", () => render(<Composer />)],
  ["the Agents panel", () => render(<ThreadPanel zone="composer" />)],
])("a_message_waits_above_%s_with_its_author_and_leaves_the_draft_alone", async (_, draw) => {
  vi.mocked(api.agentLetters).mockResolvedValueOnce([letter(1)]).mockResolvedValue([]);
  draw();
  const region = within(await waiting());
  expect(region.getByText("Written by Codex · Thread aaaa1111, not by you")).toBeTruthy();
  expect(region.getByText("Tests pass.")).toBeTruthy();
  expect(api.agentLetterSend).not.toHaveBeenCalled();
  await press(region.getByRole("button", { name: "Send" }));
  expect(api.agentLetterSend).toHaveBeenCalledExactlyOnceWith(1);
  expect(api.threadSend).not.toHaveBeenCalled();
  expect(useWorkspace.getState().composerDrafts.t1).toBe("what I was typing");
  expect(screen.queryByRole("region", { name: "Messages from other agents" })).toBeNull();
});

it("a_press_that_lands_on_a_message_that_just_moved_there_sends_nothing", async () => {
  vi.mocked(api.agentLetters).mockResolvedValueOnce([letter(1), letter(2)]).mockResolvedValue([letter(2)]);
  render(<Composer />);
  const region = within(await waiting());
  await press(region.getAllByRole("button", { name: "Send" })[0]!);
  // The second click of a double one: the next message is under the pointer now.
  await act(async () => fireEvent.click(region.getByRole("button", { name: "Send" })));
  expect(api.agentLetterSend).toHaveBeenCalledExactlyOnceWith(1);
  await press(region.getByRole("button", { name: "Send" }));
  expect(api.agentLetterSend).toHaveBeenLastCalledWith(2);
});

it("the_persons_own_waiting_prompt_goes_before_another_agents_message", async () => {
  vi.mocked(api.agentLetters).mockResolvedValue([letter(1)]);
  useWorkspace.setState({ queuedPrompts: { t1: [{ id: "q", text: "mine", attachments: [] }] } });
  render(<Composer />);
  const region = within(await waiting());
  await press(region.getByRole("button", { name: "Send" }));
  expect(api.agentLetterSend).not.toHaveBeenCalled();
  expect(region.getByText(/It goes first/)).toBeTruthy();
});

it("a_message_for_a_thread_this_window_does_not_list_names_it_and_cannot_be_sent_here", async () => {
  vi.mocked(api.agentLetters).mockResolvedValue([{ ...letter(1, "far"), to: "Codex · Thread far" }]);
  render(<Composer />);
  const region = within(await waiting());
  expect(region.getByText(/For Codex · Thread far, in another project/)).toBeTruthy();
  expect(region.queryByRole("button", { name: "Send" })).toBeNull();
  await press(region.getByRole("button", { name: "Discard" }));
  expect(api.agentLetterDiscard).toHaveBeenCalledExactlyOnceWith(1);
});

it("one_that_may_have_arrived_says_so_before_it_is_sent_again", async () => {
  vi.mocked(api.agentLetters).mockResolvedValue([{ ...letter(1), unsure: true }]);
  render(<Composer />);
  expect(within(await waiting()).getByText(/the agent may have it already/)).toBeTruthy();
});

it("one_that_was_not_sent_stays_with_the_reason", async () => {
  vi.mocked(api.agentLetters).mockResolvedValue([letter(1)]);
  vi.mocked(api.agentLetterSend).mockRejectedValue({ code: "send", message: "The agent is in a turn." });
  render(<Composer />);
  const region = within(await waiting());
  await press(region.getByRole("button", { name: "Send" }));
  expect(region.getByRole("alert").textContent).toContain("The agent is in a turn.");
  expect(region.getByText("Tests pass.")).toBeTruthy();
});

it("a_message_for_another_thread_is_named_here_and_never_sent_from_here", async () => {
  vi.mocked(api.agentLetters).mockResolvedValue([letter(1, "t2")]);
  render(<Composer />);
  const region = within(await waiting());
  expect(region.queryByRole("button", { name: "Send" })).toBeNull();
  expect(region.queryByText("Tests pass.")).toBeNull();
  await act(async () => fireEvent.click(region.getByRole("button", { name: "Claude Code · Thread t2" })));
  expect(useWorkspace.getState().activeThreadId).toBe("t2");
  expect(region.getByText("Tests pass.")).toBeTruthy();
});

it("a_character_that_would_not_be_seen_is_named_before_it_is_sent", async () => {
  vi.mocked(api.agentLetters).mockResolvedValue([letter(1, "t1", "safe\u202Etxt")]);
  render(<Composer />);
  expect(within(await waiting()).getByRole("img", { name: /202E/i })).toBeTruthy();
});
