/**
 * @vitest-environment jsdom
 *
 * Moving an agent to another machine (spec 063): what the sheet says before a press, and what the
 * card says after one. The host is mocked; `crates/tervin-app/tests/move_agent.rs` moves one over a
 * real `sshd`.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { MoveAgent } from "./MoveAgent";

const SHEET: api.MoveSheet = {
  taskId: "t1", alias: "build-1", repo: "/srv/app", threadThere: "thread_2",
  resolved: "ssh connects to build-1 as you.", hostKeys: ["SHA256:abc"], head: "a1", commits: 1,
  changed: [{ name: "README", bytes: 12 }], new: [{ name: "sub/new.txt", bytes: 5 }], removed: ["old.txt"],
  workSha256: "w",
  conversation: { bytes: 2048, sha256: "c", beside: 1, besideBytes: 0, besideSha256: "b" },
  ignored: [".env"], stays: ["A command that runs."], checks: ["It has room for this."], misses: ["Tervin's rules."],
  crosses: ["The files go to a new worktree."], command: "claude --resume /x.jsonl", firstMessage: "Your folder is now /srv.", left: [],
};

const CARD = { task: { id: "t1", key: "TERV-1" } } as api.TaskCard;
const onClose = vi.fn();
const onMoved = vi.fn();
let said: (step: api.MoveStepSaid) => void = () => {};

beforeEach(() => {
  useWorkspace.setState({
    connections: { ssh_hosts: [{ alias: "build-1", is_pattern: false }, { alias: "*", is_pattern: true }] },
  } as never);
  vi.spyOn(api, "on").mockImplementation(async (_name, handler) => {
    said = handler as typeof said;
    return () => {};
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.clearAllMocks();
});

async function checked() {
  render(<MoveAgent card={CARD} onClose={onClose} onMoved={onMoved} />);
  fireEvent.click(screen.getByRole("button", { name: /Machine/ }));
  fireEvent.click(screen.getByRole("option", { name: "build-1" }));
  fireEvent.change(screen.getByLabelText("The project's folder on build-1"), { target: { value: "/srv/app" } });
  fireEvent.click(screen.getByRole("button", { name: "Check" }));
  return (await screen.findByTestId("move-sheet")).textContent ?? "";
}

it("the_sheet_says_tervin_cannot_stop_its_commands_before_anything_is_sent", async () => {
  const check = vi.spyOn(api, "agentMoveCheck").mockResolvedValue(SHEET);
  let end: (went: api.MoveWent) => void = () => {};
  const move = vi.spyOn(api, "agentMove").mockReturnValue(new Promise((resolve) => { end = resolve; }));
  const text = await checked();
  expect(check).toHaveBeenCalledExactlyOnceWith("t1", "build-1", "/srv/app");
  expect(move).not.toHaveBeenCalled();
  for (const words of [
    "There, Tervin cannot stop its commands or ask you about them. The agent's own questions will wait in its pane.",
    "It holds everything the agent read or printed here, also any secret.",
    "Running claude --resume by hand is not prevented",
    "SHA256:abc", "README · 12 B", "sub/new.txt · 5 B", "old.txt", "One ignored file, not sent.env",
    "Your folder is now /srv.", "Tervin's rules.",
  ]) expect(text).toContain(words);

  // One press sends it once, exactly as it was shown, and each step is named.
  const press = screen.getByRole("button", { name: "Move to build-1" });
  act(() => { press.click(); press.click(); });
  expect(move).toHaveBeenCalledExactlyOnceWith(SHEET);
  for (const [step, words] of [
    ["stopping", "Stopping here…"], ["packing", "Packing…"], ["sending", "Sending…"],
    ["checking", "Checking there…"], ["starting", "Starting there…"],
  ] as const) {
    act(() => said({ taskId: "another", step: "packing" }));
    act(() => said({ taskId: "t1", step }));
    expect(screen.getByTestId("move-step").textContent).toBe(words);
  }
  await act(async () => end({ known: true, words: "On build-1, not gated by Tervin." }));
  expect(screen.getByTestId("move-went").textContent).toBe("On build-1, not gated by Tervin.");
  expect(onMoved).toHaveBeenCalledExactlyOnceWith("build-1");
});

it("a_move_that_failed_or_was_not_heard_says_so_and_opens_no_pane", async () => {
  vi.spyOn(api, "agentMoveCheck").mockResolvedValue(SHEET);
  const move = vi.spyOn(api, "agentMove").mockRejectedValueOnce({
    code: "sheet_changed", message: "Something is no longer what this sheet showed.",
  });
  await checked();
  fireEvent.click(screen.getByRole("button", { name: "Move to build-1" }));
  expect((await screen.findByRole("alert")).textContent).toContain("no longer what this sheet showed");
  // That sheet is spent: only a new Check makes one to move by.
  expect(screen.queryByRole("button", { name: "Move to build-1" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Check" }));
  move.mockResolvedValueOnce({ known: false, words: "Not known whether it started on build-1." });
  fireEvent.click(await screen.findByRole("button", { name: "Move to build-1" }));
  await waitFor(() => expect(screen.getByTestId("move-went").textContent).toContain("Not known"));
  expect(onMoved).not.toHaveBeenCalled();
});
