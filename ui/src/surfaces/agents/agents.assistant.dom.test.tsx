/** @vitest-environment jsdom */

/** The one Thread that sees the others starts on a press, after the sheet that says what it sees (#1034). */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { Assistant } from "./Assistant";

vi.mock(import("../../lib/api"), async (original) => ({
  ...(await original()),
  assistantStatus: vi.fn(),
  assistantStart: vi.fn(),
  assistantStop: vi.fn(),
  threadSend: vi.fn(),
  on: vi.fn(async () => () => {}),
}));

const view = (id: string, more: Partial<ThreadView> = {}): ThreadView => ({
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
  ...more,
});

const NAME = "Claude Code · Thread aaaa1111";

beforeEach(() => {
  vi.mocked(api.assistantStatus).mockResolvedValueOnce(null).mockResolvedValue("aaaa1111-x");
  vi.mocked(api.assistantStart).mockResolvedValue(undefined);
  vi.mocked(api.assistantStop).mockResolvedValue(undefined);
  useWorkspace.setState({
    threads: {
      "aaaa1111-x": view("aaaa1111-x"),
      "bbbb2222-x": view("bbbb2222-x", { paneId: "pane-1" } as Partial<ThreadView>),
      "cccc3333-x": view("cccc3333-x", { info: { running: false } as api.ThreadInfo }),
    },
    composerDrafts: {},
    activeThreadId: null,
    notices: [],
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

async function choose() {
  render(<Assistant />);
  fireEvent.click(await screen.findByRole("button", { name: "Choose an assistant" }));
  const sheet = within(screen.getByRole("dialog", { name: "Make a Thread the assistant" }));
  expect(sheet.getAllByRole("radio")).toHaveLength(1);
  expect(sheet.getByText(/A request can hold a secret/)).toBeTruthy();
  expect(api.assistantStart).not.toHaveBeenCalled();
  fireEvent.click(sheet.getByRole("radio", { name: NAME }));
  await act(async () => fireEvent.click(sheet.getByRole("button", { name: "Make it the assistant" })));
}

it("a_thread_is_the_assistant_only_after_the_press_and_its_first_prompt_is_not_sent", async () => {
  await choose();
  expect(api.assistantStart).toHaveBeenCalledExactlyOnceWith("aaaa1111-x");
  const now = useWorkspace.getState();
  expect(now.composerDrafts["aaaa1111-x"]).toContain("ctl list-agents");
  expect(now.activeThreadId).toBe("aaaa1111-x");
  expect(api.threadSend).not.toHaveBeenCalled();
  expect(screen.getByText(new RegExp(`${NAME} is the assistant`))).toBeTruthy();
  vi.mocked(api.assistantStatus).mockResolvedValue(null);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Stop being the assistant" })));
  expect(api.assistantStop).toHaveBeenCalledExactlyOnceWith("aaaa1111-x");
  expect(screen.getByText("No Thread is the assistant.")).toBeTruthy();
});

it("a_choice_made_in_another_window_is_drawn_here", async () => {
  render(<Assistant />);
  expect(await screen.findByText("No Thread is the assistant.")).toBeTruthy();
  const heard = vi.mocked(api.on).mock.calls.find(([event]) => event === api.ASSISTANT_EVENT)![1];
  await act(async () => heard(null));
  expect(screen.getByText(new RegExp(`${NAME} is the assistant`))).toBeTruthy();
});

it("the_first_prompt_never_takes_the_place_of_a_draft", async () => {
  useWorkspace.setState({ composerDrafts: { "aaaa1111-x": "mine" } });
  await choose();
  expect(useWorkspace.getState().composerDrafts["aaaa1111-x"]).toBe("mine");
});

it("a_refusal_is_read_in_the_sheet_and_makes_no_assistant", async () => {
  vi.mocked(api.assistantStart).mockRejectedValue({ code: "assistant", message: "External control is off." });
  await choose();
  expect(screen.getByRole("alert").textContent).toContain("External control is off.");
  expect(useWorkspace.getState().composerDrafts["aaaa1111-x"]).toBeUndefined();
});
