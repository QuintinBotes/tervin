/** @vitest-environment jsdom */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { AgentsSurface } from "./AgentsSurface";

vi.mock(import("../../lib/api"), async (original) => ({
  ...(await original()),
  driveList: vi.fn(),
  driveGrant: vi.fn(),
  driveStop: vi.fn(),
}));

const preview: api.PreviewRow = { id: 7, address: "127.0.0.1:5173", driving: null };
const driver = { thread_id: "abcd1234-second", name: "Claude Code · Thread abcd1234", session: 2 };
const driven = { ...preview, driving: driver };

function thread(id: string, running: boolean): ThreadView {
  return {
    id,
    profileId: "p1",
    runtimeId: "claude-code",
    displayName: "Claude Code",
    title: "Check the form",
    state: running ? "executing" : "completed",
    events: [],
    capabilities: null,
    permissions: null,
    info: { running, metadata: { cwd: "/proj" } } as api.ThreadInfo,
  };
}

beforeEach(() => {
  vi.mocked(api.driveList).mockResolvedValue([preview]);
  vi.mocked(api.driveGrant).mockResolvedValue(driven);
  vi.mocked(api.driveStop).mockResolvedValue(undefined);
  const threads = [thread("1234abcd-first", true), thread(driver.thread_id, true), thread("finished", false)];
  useWorkspace.setState({
    surface: "agents",
    threads: Object.fromEntries(threads.map((view) => [view.id, view])),
    threadsLoaded: "loaded",
    activeThreadId: null,
    pendingApprovals: [],
    tasks: [],
  });
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

async function openSheet() {
  render(<AgentsSurface />);
  fireEvent.click(await screen.findByRole("button", { name: "Let an agent drive" }));
  return within(screen.getByRole("dialog", { name: "Let an agent drive this preview" }));
}

it("the_main_window_names_the_thread_driving_and_draws_stop", async () => {
  vi.mocked(api.driveList).mockResolvedValueOnce([driven]).mockResolvedValue([]);
  render(<AgentsSurface />);
  const group = within(await screen.findByRole("region", { name: "Previews" }));
  expect(screen.getByRole("heading", { name: /^Previews\s*1$/ })).toBeTruthy();
  expect(group.getByText(preview.address)).toBeTruthy();
  expect(group.getByText("Claude Code · Thread abcd1234 is driving this page")).toBeTruthy();
  expect(group.queryByText("Let an agent drive")).toBeNull();
  await act(async () => fireEvent.click(group.getByRole("button", { name: "Stop" })));
  expect(api.driveStop).toHaveBeenCalledExactlyOnceWith(preview.id);
  expect(api.driveList).toHaveBeenCalledTimes(2);
  expect(screen.queryByText("Previews")).toBeNull();
});

it("the_grant_sheet_names_the_address_and_what_the_page_may_send_on", async () => {
  const sheet = await openSheet();
  expect(screen.getByText("No agent is driving this page")).toBeTruthy();
  expect(sheet.getByText(preview.address)).toBeTruthy();
  expect(sheet.getByText(/click, type and go to other pages at that address/i)).toBeTruthy();
  expect(sheet.getByText(/the page can send what the agent types to that address/i)).toBeTruthy();
  expect(sheet.getByText(/Stop here or in the preview.s own bar.*closes the window/i)).toBeTruthy();
  expect(sheet.getAllByRole("radio")).toHaveLength(2);
  expect(sheet.getByRole("radio", { name: "Claude Code · Thread 1234abcd" })).toBeTruthy();
  expect(sheet.getByRole("radio", { name: driver.name })).toBeTruthy();
  expect(sheet.queryByText(/Thread finished/)).toBeNull();
});

it("refuse_grants_nothing", async () => {
  const sheet = await openSheet();
  fireEvent.click(sheet.getByRole("radio", { name: driver.name }));
  fireEvent.click(sheet.getByRole("button", { name: "Refuse" }));
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(api.driveGrant).not.toHaveBeenCalled();
  expect(api.driveStop).not.toHaveBeenCalled();
});

it("start_grants_the_chosen_thread_and_nothing_else", async () => {
  const sheet = await openSheet();
  const start = sheet.getByRole("button", { name: "Start" });
  expect(start.hasAttribute("disabled")).toBe(true);
  fireEvent.click(sheet.getByRole("radio", { name: driver.name }));
  expect(api.driveGrant).not.toHaveBeenCalled();
  vi.mocked(api.driveList).mockResolvedValue([driven]);
  await act(async () => fireEvent.click(start));
  expect(api.driveGrant).toHaveBeenCalledExactlyOnceWith(preview.id, driver.thread_id);
  expect(api.driveStop).not.toHaveBeenCalled();
  expect(api.driveList).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByText(`${driver.name} is driving this page`)).toBeTruthy();
});

it("no_running_thread_means_nothing_to_start", async () => {
  useWorkspace.setState({ threads: { finished: thread("finished", false) } });
  const sheet = await openSheet();
  expect(sheet.getByText("No Thread is running.")).toBeTruthy();
  expect(sheet.queryByRole("radio")).toBeNull();
  expect(sheet.getByRole("button", { name: "Start" }).hasAttribute("disabled")).toBe(true);
  expect(api.driveGrant).not.toHaveBeenCalled();
});

it("a_thread_that_ends_is_not_replaced_by_another_choice", async () => {
  const sheet = await openSheet();
  fireEvent.click(sheet.getByRole("radio", { name: driver.name }));
  act(() => {
    const threads = useWorkspace.getState().threads;
    useWorkspace.setState({ threads: { ...threads, [driver.thread_id]: thread(driver.thread_id, false) } });
  });
  expect(sheet.getAllByRole("radio")).toHaveLength(1);
  expect(sheet.getByRole("button", { name: "Start" }).hasAttribute("disabled")).toBe(true);
  expect(api.driveGrant).not.toHaveBeenCalled();
});

it("a_refusal_stays_in_the_sheet_when_the_list_refreshes", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  const message = "That Thread is not running.";
  vi.mocked(api.driveGrant).mockRejectedValueOnce({ code: "no_thread", message });
  const sheet = await openSheet();
  fireEvent.click(sheet.getByRole("radio", { name: driver.name }));
  await act(async () => fireEvent.click(sheet.getByRole("button", { name: "Start" })));
  await act(async () => vi.advanceTimersByTimeAsync(3000));
  expect(sheet.getByRole("alert").textContent).toBe(message);
});

it("a_preview_closed_in_its_own_window_disappears_on_the_next_poll", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  vi.mocked(api.driveList).mockResolvedValueOnce([driven]).mockResolvedValue([]);
  const view = render(<AgentsSurface />);
  await act(async () => vi.advanceTimersByTimeAsync(2999));
  expect(screen.getByText(preview.address)).toBeTruthy();
  await act(async () => vi.advanceTimersByTimeAsync(1));
  expect(screen.queryByText("Previews")).toBeNull();
  view.unmount();
  await act(async () => vi.advanceTimersByTimeAsync(3000));
  expect(api.driveList).toHaveBeenCalledTimes(2);
});

it("a_poll_started_before_stop_cannot_bring_the_preview_back", async () => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  let finishPoll!: (rows: api.PreviewRow[]) => void;
  vi.mocked(api.driveList)
    .mockResolvedValueOnce([driven])
    .mockReturnValueOnce(new Promise((resolve) => { finishPoll = resolve; }))
    .mockResolvedValue([]);
  render(<AgentsSurface />);
  await act(async () => vi.advanceTimersByTimeAsync(3000));
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Stop" })));
  expect(api.driveList).toHaveBeenCalledTimes(3);
  await act(async () => finishPoll([driven]));
  expect(screen.queryByText("Previews")).toBeNull();
});
