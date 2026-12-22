/** @vitest-environment jsdom */
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { ReviewSurface } from "./ReviewSurface";

const item = (number: number, kind: string, task_key: string | null = null): api.LaunchpadItem =>
  ({ number, title: `Title ${number}`, url: `https://github.com/o/r/${kind}/${number}`, task_key });
const pad = (over: Partial<api.Launchpad> = {}): api.Launchpad =>
  ({ repo: "o/r", absent: null, problem: null, issues: [], pull_requests: [], more: false, ...over });

beforeEach(() => {
  useWorkspace.setState({ environment: { project_root: "/repo" } as api.ShellEnvironment, projectSwitches: 0, reviewView: "launchpad" });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); useWorkspace.setState({ reviewView: "changes" }); });

it("an_issue_can_be_made_a_task_and_one_a_task_holds_or_a_pull_request_cannot", async () => {
  const list = vi.spyOn(api, "launchpadList")
    .mockResolvedValueOnce(pad({ issues: [item(9, "issues"), item(8, "issues", "T-1")], pull_requests: [item(12, "pull")] }))
    .mockResolvedValue(pad({ issues: [item(9, "issues", "T-2")] }));
  const take = vi.spyOn(api, "launchpadTake").mockResolvedValue("T-2");
  const view = render(<ReviewSurface />);
  const press = await view.findByRole("button", { name: "Make a Task of #9" });
  expect(view.getAllByRole("button", { name: /^Make a Task/ })).toHaveLength(1);
  expect(view.getByText("On T-1")).toBeTruthy();
  fireEvent.click(press);
  await view.findByText("#9 is T-2 on the Board.");
  expect(take).toHaveBeenCalledWith("/repo", "o/r", 9);
  await waitFor(() => expect(list).toHaveBeenCalledTimes(2));
  await view.findByText("On T-2");
});

it("an_unread_github_is_a_problem_and_never_an_empty_list", async () => {
  vi.spyOn(api, "launchpadList").mockResolvedValue(pad({ problem: "gh is not signed in" }));
  const view = render(<ReviewSurface />);
  await view.findByText("gh is not signed in");
  expect(view.queryByText("None open.")).toBeNull();
});

it("review_voices_queue_is_asked_only_on_its_press_and_drawn_in_its_own_words", async () => {
  vi.spyOn(api, "launchpadList").mockResolvedValue(pad());
  const ask = vi.spyOn(api, "reviewVoiceQueue").mockResolvedValueOnce({ not_reached: 2, outside_allowlist: 3, truncated: true, entries: [
    { repository: "o/r", pull: 12, author: "ann", word: "REVIEW", rule: null },
    { repository: "o/other", pull: 4, author: "bot", word: "SKIP", rule: "drafts" },
  ] }).mockRejectedValueOnce({ code: "review_voice", message: "No repositories are allowlisted." });
  const view = render(<ReviewSurface />);
  const press = await view.findByRole("button", { name: "Ask Review Voice what needs your review" });
  expect(ask).not.toHaveBeenCalled();
  expect(view.getByText(/It starts no review\./)).toBeTruthy();
  fireEvent.click(press);
  await view.findByText("o/r#12 @ann");
  expect(ask).toHaveBeenCalledExactlyOnceWith("/repo");
  expect(view.getByText("SKIP (drafts)")).toBeTruthy();
  expect(view.getByText(/2 not reached in this pass, 3 in repositories.*GitHub holds more than it read\./)).toBeTruthy();
  // A refusal is not an empty queue, and the earlier answer does not stand under it.
  fireEvent.click(press);
  await view.findByText("No repositories are allowlisted.");
  expect(view.queryByTestId("voice-queue-row")).toBeNull();
  expect(view.queryByText("It lists none.")).toBeNull();
});
