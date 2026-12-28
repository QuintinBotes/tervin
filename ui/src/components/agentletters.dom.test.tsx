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
  author: "Codex · Thread aaaa1111",
  text,
  at: "2026-12-28T10:00:00Z",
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

beforeEach(() => {
  vi.mocked(api.agentLetterSend).mockResolvedValue([]);
  vi.mocked(api.agentLetterDiscard).mockResolvedValue(true);
  useWorkspace.setState({
    ...initial,
    threads: { t1: view("t1"), t2: view("t2") },
    activeThreadId: "t1",
    composerDrafts: { t1: "what I was typing" },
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
  await act(async () => fireEvent.click(region.getByRole("button", { name: "Send" })));
  expect(api.agentLetterSend).toHaveBeenCalledExactlyOnceWith(1);
  expect(api.threadSend).not.toHaveBeenCalled();
  expect(useWorkspace.getState().composerDrafts.t1).toBe("what I was typing");
  expect(screen.queryByRole("region", { name: "Messages from other agents" })).toBeNull();
});

it("the_second_click_of_a_double_one_does_not_send_the_next_message", async () => {
  vi.mocked(api.agentLetters).mockResolvedValueOnce([letter(1), letter(2)]).mockResolvedValue([letter(2)]);
  render(<Composer />);
  const region = within(await waiting());
  await act(async () => fireEvent.click(region.getAllByRole("button", { name: "Send" })[0]!, { detail: 1 }));
  await act(async () => fireEvent.click(region.getByRole("button", { name: "Send" }), { detail: 2 }));
  expect(api.agentLetterSend).toHaveBeenCalledExactlyOnceWith(1);
});

it("one_that_was_not_sent_stays_with_the_reason", async () => {
  vi.mocked(api.agentLetters).mockResolvedValue([letter(1)]);
  vi.mocked(api.agentLetterSend).mockRejectedValue({ code: "send", message: "The agent is in a turn." });
  render(<Composer />);
  const region = within(await waiting());
  await act(async () => fireEvent.click(region.getByRole("button", { name: "Send" })));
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
