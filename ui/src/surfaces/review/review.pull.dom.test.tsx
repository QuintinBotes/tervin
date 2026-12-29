/**
 * @vitest-environment jsdom
 *
 * A pull request from any pushed branch, opened from Review (#1016).
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { ReviewSurface } from "./ReviewSurface";
import { useTyped } from "./typed";

const HEAD = "a".repeat(40);
const AT = "/repo";
const view: api.BranchPullView = {
  at: AT, read_at: "2026-12-28T10:00:00Z", repo: "owner/repo", here: "work", pushed: ["main", "other", "work"],
  branch: "work", base: "main",
  bringing: { head: HEAD, unpushed: 0, count: 1, commits: ["Add it"], title: "Add it", body: "Why." },
  existing: null, create: { base: "main", command: "gh pr create --head work" }, cannot: null, problem: null,
};

beforeEach(() => {
  vi.spyOn(api, "gitCheckouts").mockResolvedValue([]);
  useWorkspace.setState({ environment: { project_root: AT } as Awaited<ReturnType<typeof api.environment>>, reviewView: "pull", reviewAt: { root: null, path: null } });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useTyped.setState({ lines: {}, pulls: {} });
  useWorkspace.setState({ reviewView: "changes" });
});

it("the_title_and_text_are_shown_changed_and_sent_by_one_press_with_what_was_drawn", async () => {
  const offer = vi.spyOn(api, "gitPullOffer").mockResolvedValue(view);
  const create = vi.spyOn(api, "gitPullCreate").mockResolvedValue({ url: "https://github.com/owner/repo/pull/7", problem: null });
  const drawn = render(<ReviewSurface />);
  const title = await drawn.findByLabelText("Title") as HTMLInputElement;
  expect(offer).toHaveBeenCalledWith(null, null, null);
  expect([title.value, (drawn.getByLabelText("Text") as HTMLTextAreaElement).value]).toEqual(["Add it", "Why."]);
  expect(drawn.getByTestId("pull-command").textContent).toContain("gh pr create");
  fireEvent.change(title, { target: { value: "" } });
  // The store is read again only after React's own effects, which a form just drawn may still owe.
  await waitFor(() => expect(drawn.getByRole("button", { name: "Create pull request" })).toHaveProperty("disabled", true));
  fireEvent.change(title, { target: { value: "Mine" } });
  expect(create).not.toHaveBeenCalled();
  fireEvent.click(drawn.getByRole("button", { name: "Create pull request" }));
  await drawn.findByText("Opened https://github.com/owner/repo/pull/7.");
  expect(create.mock.calls).toEqual([[null, AT, { title: "Mine", body: "Why.", repo: "owner/repo", branch: "work", base: "main", head: HEAD }]]);
});

it("another_base_keeps_what_was_typed_and_another_branch_starts_from_its_own_commits", async () => {
  const offer = vi.spyOn(api, "gitPullOffer").mockImplementation(async (_root, branch, base) =>
    ({ ...view, branch: branch ?? "work", base: base ?? "main", bringing: { ...view.bringing!, title: `From ${branch ?? "work"}` } }));
  const drawn = render(<ReviewSurface />);
  const title = () => (drawn.getByLabelText("Title") as HTMLInputElement).value;
  fireEvent.change(await drawn.findByLabelText("Title"), { target: { value: "Mine" } });
  const choose = async (picker: string, row: string) => {
    fireEvent.click(drawn.getByRole("button", { name: new RegExp(picker) }));
    fireEvent.click(await drawn.findByRole("option", { name: row }));
  };
  await choose("Branch it goes into", "other");
  await waitFor(() => expect(offer).toHaveBeenLastCalledWith(null, null, "other"));
  await waitFor(() => expect(title()).toBe("Mine"));
  await choose("Branch to open it from", "other");
  await waitFor(() => expect(offer).toHaveBeenLastCalledWith(null, "other", "other"));
  await waitFor(() => expect(title()).toBe("From other"));
  await choose("Branch to open it from", "work");
  await waitFor(() => expect(title()).toBe("Mine"));
  // Out to push what is missing, and back.
  act(() => useWorkspace.setState({ reviewView: "compare" }));
  act(() => useWorkspace.setState({ reviewView: "pull" }));
  await waitFor(() => expect(title()).toBe("Mine"));
});

it("a_branch_that_is_not_pushed_has_no_create_and_goes_to_commit_and_push", async () => {
  vi.spyOn(api, "gitPullOffer").mockResolvedValue({ ...view, pushed: ["main"], base: null, bringing: null, create: null, cannot: "This clone has not seen work on origin." });
  const drawn = render(<ReviewSurface />);
  await drawn.findByText("This clone has not seen work on origin.");
  expect(drawn.queryByRole("button", { name: "Create pull request" })).toBeNull();
  vi.spyOn(api, "gitCommitOffer").mockRejectedValue(new Error("not read here"));
  vi.spyOn(api, "gitPushOffer").mockRejectedValue(new Error("not read here"));
  fireEvent.click(drawn.getByRole("button", { name: "Commit and push" }));
  expect(useWorkspace.getState().reviewView).toBe("commit");
});

it("a_branch_with_a_pull_request_shows_it_and_says_what_is_not_pushed", async () => {
  vi.spyOn(api, "gitPullOffer").mockResolvedValue({ ...view, create: null, bringing: { ...view.bringing!, unpushed: 2 },
    existing: { number: 7, url: "https://github.com/owner/repo/pull/7", title: "Theirs", state: "open", draft: false, base: "main" } });
  const drawn = render(<ReviewSurface />);
  await drawn.findByText("#7 Theirs");
  expect(drawn.container.textContent).toContain("2 commits on work here are not on origin");
  expect(drawn.getByRole("button", { name: "Commit and push" })).toBeTruthy();
  expect(drawn.queryByLabelText("Title")).toBeNull();
});

it("a_refused_create_is_an_alert_and_keeps_what_was_typed", async () => {
  vi.spyOn(api, "gitPullOffer").mockResolvedValue(view);
  vi.spyOn(api, "gitPullCreate").mockRejectedValue({ code: "rules", message: "Tervin Rules stopped it: a rule" });
  const drawn = render(<ReviewSurface />);
  fireEvent.change(await drawn.findByLabelText("Title"), { target: { value: "Mine" } });
  fireEvent.click(drawn.getByRole("button", { name: "Create pull request" }));
  expect((await drawn.findByRole("alert")).textContent).toContain("Tervin Rules stopped it");
  expect((drawn.getByLabelText("Title") as HTMLInputElement).value).toBe("Mine");
});

it("a_refresh_after_the_checkout_went_to_another_branch_does_not_carry_the_text_over", async () => {
  const offer = vi.spyOn(api, "gitPullOffer").mockResolvedValue(view);
  const drawn = render(<ReviewSurface />);
  fireEvent.change(await drawn.findByLabelText("Text"), { target: { value: "About work" } });
  offer.mockResolvedValue({ ...view, here: "other", branch: "other", bringing: { ...view.bringing!, title: "Other", body: "Its own." } });
  fireEvent.click(drawn.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect((drawn.getByLabelText("Title") as HTMLInputElement).value).toBe("Other"));
  expect((drawn.getByLabelText("Text") as HTMLTextAreaElement).value).toBe("Its own.");
});

it("nothing_can_be_typed_after_the_press_until_it_is_answered", async () => {
  vi.spyOn(api, "gitPullOffer").mockResolvedValue(view);
  vi.spyOn(api, "gitPullCreate").mockReturnValue(new Promise(() => {}));
  const drawn = render(<ReviewSurface />);
  fireEvent.click(await drawn.findByRole("button", { name: "Create pull request" }));
  await waitFor(() => expect(drawn.getByLabelText("Title")).toHaveProperty("readOnly", true));
  expect(drawn.getByLabelText("Text")).toHaveProperty("readOnly", true);
});
