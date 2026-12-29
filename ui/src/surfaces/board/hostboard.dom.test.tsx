/**
 * @vitest-environment jsdom
 *
 * The Board of a folder on another machine, in the window (spec 057, slice 3).
 *
 * What is stored, sent and started is proven against a real `sshd` and `tmux` in
 * `crates/tervin-app/tests/support/host_board.rs`. Here only the Tauri boundary is stubbed.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { drawHost, useHostRead } from "../../lib/hostread";
import { useWorkspace } from "../../lib/store";
import { BoardSurface } from "./BoardSurface";

const SESSION = "tervin-0123456789ab";
const MAC = "This Board belongs to the project on this Mac. The focused pane is on build-box.";
const SHEET: api.HostReadSheet = {
  session: SESSION, alias: "build-box", folder: "/srv/app", resolved: "you@10.0.0.4 port 22",
  hostKeys: ["SHA256:abc"], commandLine: "'sh' '-s'", options: "", start: "", crosses: [],
  reads: [{ what: "Git status", script: "g status" }],
};
const PREVIEW = {
  preview_id: "p1", task_id: "t1", task_key: "APP-1", task_title: "Mend it", profile_id: "claude", role_id: null, model: "m",
  effort: null, isolation: "worktree", branch: "task/app-1", base_branch: "HEAD", base_sha: "abc123", base_choices: ["HEAD"],
  fetch_note: "build-box reported this commit.", worktree: "/srv/app/.git/tervin-worktrees/x", mounts: [], writes: [],
  isolation_detail: null, isolation_note: null, cost_basis: "", isolation_options: [{ value: "worktree", label: "Worktree", unmet: null }],
  prompt: "Do it", launch_unmet: null, permission_note: null, limit_note: null, approval_note: "Nothing is merged.",
  profiles: [{ id: "claude", name: "Claude", runtime_id: "claude-code", models: [{ value: "m", label: "M" }], efforts: [], note: null, lifecycle_unmet: null, located: null }],
  roles: [], pattern: { kind: "single", sentence: "One", warnings: [] }, tools: { kinds: [], lacks: [], line: "All" },
  proofmesh: { available: false, note: "", adds: null }, skills: [], route: null, purpose_note: null,
  host: { alias: "build-box", repo: "/srv/app", worktree: "w", session: "s", command_line: "'sh' '-s'", stdin: "the script", crosses: [], capability: { level: "supported" } },
} as unknown as api.LaunchPreview;

const card = (status: string, more: Partial<api.TaskCard> = {}) =>
  ({ task: { id: "t1", key: "APP-1", title: "Mend it", status, branch: "task/app-1", thread_id: "th1" }, criteria: [], ...more }) as unknown as api.TaskCard;
const REMOTE = { alias: "build-box", gate: "not gated by Tervin", reach: "Tervin is not connected to build-box" } as api.RemoteCard;
const board = (...cards: api.TaskCard[]): api.HostBoard => ({ alias: "build-box", folder: "/srv/app", cards });

const pane = (kept?: string) => ({ id: "p", remote: true, sshProfile: "build-box", tmuxCc: { connectionId: "c", kept } });
const focus = (panes: object) => useWorkspace.setState({ panes: panes as never });

beforeEach(() => {
  vi.spyOn(api, "taskList").mockResolvedValue([]);
  vi.spyOn(api, "remoteBoard").mockResolvedValue(board());
  vi.spyOn(api, "remoteReadSheet").mockResolvedValue([SHEET, null]);
  vi.spyOn(api, "remoteReadAgree").mockResolvedValue("yes");
  vi.spyOn(api, "remoteRead");
  vi.spyOn(api, "remoteBoardLook").mockResolvedValue("ticket");
  vi.spyOn(api, "remoteBoardPreview").mockResolvedValue(PREVIEW);
  vi.spyOn(api, "remoteBoardStep").mockResolvedValue(null);
  vi.spyOn(api, "launchPreview");
  vi.spyOn(api, "taskLaunch");
  vi.spyOn(api, "taskCreate");
  useHostRead.setState({}, true);
  useWorkspace.setState({
    boardView: "tasks", newTaskFrom: null, notices: [],
    tabs: [{ id: "t", activePaneId: "p" }] as never, activeTabId: "t",
    environment: { project_root: "/here", project_key: "/here" } as api.ShellEnvironment,
  });
  focus({ p: pane(SESSION) });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function there(...cards: api.TaskCard[]) {
  vi.mocked(api.remoteBoard).mockResolvedValue(board(...cards));
  const drawn = render(<BoardSurface />);
  fireEvent.click(screen.getByRole("button", { name: "Show the Board of the folder on build-box" }));
  await screen.findByTestId("host-board-folder");
  return drawn;
}

it("the_board_says_which_machine_it_is_about_while_the_focused_pane_is_on_another", async () => {
  focus({ p: { id: "p" } });
  render(<BoardSurface />);
  expect(screen.queryByText(MAC)).toBeNull();
  // A run's pane there is no kept shell, so there is a sentence and nothing to press.
  act(() => focus({ p: pane() }));
  expect(screen.getByText(MAC)).toBeTruthy();
  expect(screen.queryByRole("button", { name: /Show the Board of/ })).toBeNull();
  expect(api.remoteBoard).not.toHaveBeenCalled();

  act(() => focus({ p: pane(SESSION) }));
  fireEvent.click(screen.getByRole("button", { name: "Show the Board of the folder on build-box" }));
  expect(screen.getByRole("heading", { name: "Board of a folder on build-box" })).toBeTruthy();
  expect((await screen.findByTestId("host-board-folder")).textContent).toBe("/srv/app");
  expect(screen.queryByText(MAC)).toBeNull();
  // A yes to reading the folder is another panel's business, and takes the Board nowhere.
  act(() => drawHost(SESSION, "another"));
  expect(screen.getByRole("heading", { name: "Board of a folder on build-box" })).toBeTruthy();

  fireEvent.click(screen.getByRole("button", { name: "Show this Mac's Board" }));
  expect(screen.getByRole("heading", { name: "Board" })).toBeTruthy();
  expect(screen.getByText(MAC)).toBeTruthy();
});

it("a_task_is_filed_for_the_folder_there_and_not_for_the_project_here", async () => {
  const file = vi.spyOn(api, "remoteBoardFile").mockResolvedValue(card("ready_for_agent"));
  await there();
  fireEvent.click(screen.getAllByRole("button", { name: "New task" })[0]!);
  const sheet = await screen.findByRole("dialog");
  expect(sheet.textContent).toContain("for this folder on build-box");
  expect(screen.getByTestId("host-place").textContent).toBe("Folder on build-box: /srv/app");
  expect(within(sheet).queryByRole("button", { name: /^Spec|^Role/ })).toBeNull();
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Mend it" } });
  fireEvent.change(screen.getByLabelText("Acceptance criteria, one on each line"), { target: { value: "It works\n\n" } });
  fireEvent.click(screen.getByRole("button", { name: "File task" }));
  await waitFor(() => expect(file).toHaveBeenCalledWith(SESSION, "Mend it", ["It works"]));
  expect(api.taskCreate).not.toHaveBeenCalled();
});

it("a_launch_asks_the_host_only_after_a_yes_and_offers_no_other_place_to_run", async () => {
  const launch = vi.spyOn(api, "remoteBoardLaunch").mockResolvedValue(card("in_progress").task);
  await there(card("ready_for_agent"));
  fireEvent.click(screen.getByRole("button", { name: "Launch on build-box" }));
  await screen.findByText("g status");
  expect(api.remoteBoardLook).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Agree and read" }));
  expect(await screen.findByText("the script")).toBeTruthy();
  expect(vi.mocked(api.remoteBoardLook).mock.calls).toEqual([[SESSION, "yes"]]);
  for (const absent of ["Where it runs", "Isolation", "Base branch", "Code graph"]) expect(screen.queryByText(absent)).toBeNull();
  await waitFor(() => expect(screen.getByRole("button", { name: "Launch agent" })).toHaveProperty("disabled", false));
  fireEvent.click(screen.getByRole("button", { name: "Launch agent" }));
  await waitFor(() => expect(launch).toHaveBeenCalledWith(SESSION, "ticket", { taskId: "t1", previewId: "p1" }));
  expect(api.launchPreview).not.toHaveBeenCalled();
  expect(api.taskLaunch).not.toHaveBeenCalled();
  expect(api.remoteRead).not.toHaveBeenCalled();
});

it("a_host_that_gives_no_commit_says_why_and_shows_no_launch", async () => {
  vi.mocked(api.remoteReadSheet).mockResolvedValue([SHEET, "yes"]);
  vi.mocked(api.remoteBoardLook).mockRejectedValue({ code: "host_commit", message: "It has no commit yet." });
  await there(card("ready_for_agent"));
  fireEvent.click(screen.getByRole("button", { name: "Launch on build-box" }));
  expect((await screen.findByRole("alert")).textContent).toBe("It has no commit yet.");
  expect(api.remoteBoardPreview).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Ask again" }));
  await waitFor(() => expect(api.remoteBoardLook).toHaveBeenCalledTimes(2));
});

it("a_run_there_is_answered_in_words_and_a_reject_needs_a_note", async () => {
  vi.mocked(api.remoteBoardStep).mockResolvedValue("The run on build-box was not stopped.");
  await there(card("in_review", { remote: REMOTE }));
  const drawn = screen.getByTestId("host-card-t1");
  for (const line of ["on build-box", "not gated by Tervin", REMOTE.reach, "Tervin does not fetch or merge it."]) {
    expect(drawn.textContent).toContain(line);
  }
  fireEvent.click(screen.getByRole("button", { name: "Reject" }));
  const dialog = await screen.findByRole("dialog");
  const reject = within(dialog).getByRole("button", { name: "Reject" });
  fireEvent.click(reject);
  expect(api.remoteBoardStep).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Note"), { target: { value: "Not this" } });
  fireEvent.click(reject);
  await waitFor(() => expect(api.remoteBoardStep).toHaveBeenCalledWith(SESSION, "t1", "reject", "th1", "Not this"));
  await waitFor(() => expect(JSON.stringify(useWorkspace.getState().notices)).toContain("was not stopped"));
});

it("an_answer_for_a_pane_that_lost_the_focus_is_not_drawn_as_another_s", async () => {
  const other = "tervin-ba9876543210";
  let late: (value: api.HostBoard) => void = () => {};
  vi.mocked(api.remoteBoard).mockImplementation((session) =>
    session === SESSION ? new Promise((done) => { late = done; }) : Promise.resolve({ ...board(), folder: "/srv/other" }));
  useHostRead.setState({});
  render(<BoardSurface />);
  fireEvent.click(screen.getByRole("button", { name: /Show the Board of/ }));
  act(() => focus({ p: pane(other) }));
  // The other shell shows this Mac's Board until it is asked for its own.
  expect(screen.getByText(MAC)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: /Show the Board of/ }));
  await act(async () => late(board(card("ready_for_agent"))));
  expect((await screen.findByTestId("host-board-folder")).textContent).toBe("/srv/other");
  expect(screen.queryByTestId("host-card-t1")).toBeNull();
});

it("the_launch_window_names_the_machine_and_folder_whatever_it_is_waiting_for", async () => {
  vi.mocked(api.remoteReadSheet).mockResolvedValue([SHEET, "yes"]);
  let commit: (ticket: string) => void = () => {};
  let preview: (value: api.LaunchPreview) => void = () => {};
  vi.mocked(api.remoteBoardLook).mockReturnValue(new Promise((done) => { commit = done; }));
  vi.mocked(api.remoteBoardPreview).mockReturnValue(new Promise((done) => { preview = done; }));
  vi.spyOn(api, "remoteBoardLaunch").mockReturnValue(new Promise(() => {}));
  await there(card("ready_for_agent"));
  fireEvent.click(screen.getByRole("button", { name: "Launch on build-box" }));
  const says = () => expect(screen.getByTestId("host-place").textContent).toBe("Folder on build-box: /srv/app");
  await screen.findByText(/which commit this folder is on/);
  says();
  await act(async () => commit("ticket"));
  await waitFor(() => expect(api.remoteBoardPreview).toHaveBeenCalledWith(SESSION, "ticket", { taskId: "t1" }));
  says();
  // Another project on this Mac is no reason to close it.
  act(() => useWorkspace.setState((s) => ({ projectSwitches: s.projectSwitches + 1, environment: { project_root: "/else" } as api.ShellEnvironment })));
  says();
  await act(async () => preview(PREVIEW));
  await waitFor(() => expect(screen.getByRole("button", { name: "Launch agent" })).toHaveProperty("disabled", false));
  fireEvent.click(screen.getByRole("button", { name: "Launch agent" }));
  await screen.findByRole("status");
  says();
});

it("a_reconnect_answered_after_the_person_went_elsewhere_leaves_them_there", async () => {
  let late: (value: api.RemoteReconnected) => void = () => {};
  vi.spyOn(api, "remoteBoardReconnect").mockReturnValue(new Promise((done) => { late = done; }));
  const attach = vi.fn(() => useWorkspace.setState({ activeTabId: "run" }));
  useWorkspace.setState({ attachTmuxAsTabs: attach, surface: "board" });
  const drawn = await there(card("in_progress", { remote: REMOTE }));
  fireEvent.click(screen.getByRole("button", { name: "Reconnect" }));
  await screen.findByRole("button", { name: "Connecting…" });
  drawn.unmount();
  act(() => useWorkspace.setState({ surface: "history", activeTabId: "t" }));
  await act(async () => late({ attached: { panes: [] }, report: "" } as unknown as api.RemoteReconnected));
  expect(attach).toHaveBeenCalled();
  expect(useWorkspace.getState().activeTabId).toBe("t");
  expect(useWorkspace.getState().surface).toBe("history");
  expect(JSON.stringify(useWorkspace.getState().notices)).toContain("Reconnected to build-box");
});

it("a_task_made_from_a_block_opens_on_this_mac_s_board", async () => {
  vi.spyOn(api, "specList").mockResolvedValue([]);
  vi.spyOn(api, "roleList").mockResolvedValue([]);
  await there();
  act(() => useWorkspace.setState({ newTaskFrom: { root: "/here", title: "From a block", body: "b", cwd: "/here" } as never }));
  expect(await screen.findByDisplayValue("From a block")).toBeTruthy();
  expect(screen.getByText(MAC)).toBeTruthy();
});
