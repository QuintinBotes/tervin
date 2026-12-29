/**
 * @vitest-environment jsdom
 *
 * The four answers of the check for a newer version, as About draws them (#928). What is sent and
 * when is held in `crates/tervin-app/src/newer_version.rs`, against a real local server.
 */

import { afterEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../../lib/api";
import { NewerVersion } from "./newerversion";

const state = (over: Partial<api.NewerVersion> = {}): api.NewerVersion => ({
  on: true,
  build: "2.2.0",
  asked_at: "2026-12-26T09:00:00Z",
  answer: { kind: "not_checked" },
  ...over,
});

async function draw(answer: api.NewerVersion["answer"]) {
  cleanup();
  vi.spyOn(api, "newerVersionRead").mockResolvedValue(state({ answer }));
  render(<NewerVersion />);
  await act(async () => {});
  return screen.getByTestId("newer-answer").textContent!;
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("each_answer_has_its_own_words_and_a_failure_never_reads_as_none_newer", async () => {
  expect(await draw({ kind: "not_checked" })).toContain("Not checked yet");
  expect(await draw({ kind: "none_newer", latest: "2.2.0", ahead: false })).toContain("No newer release");
  const ahead = await draw({ kind: "none_newer", latest: "2.1.0", ahead: true });
  expect(ahead).toContain("ahead of the latest release, 2.1.0");
  const failed = await draw({ kind: "could_not_check", reason: "GitHub answered 500." });
  expect(failed).toContain("Could not check. GitHub answered 500.");
  expect(failed).not.toMatch(/no newer|up to date/i);
  expect(screen.queryByTestId("newer-steps")).toBeNull();
});

it("a_newer_release_says_what_to_run_and_what_a_restart_ends", async () => {
  expect(await draw({ kind: "newer", latest: "2.3.0" })).toContain("Tervin 2.3.0 is published. This build says 2.2.0.");
  const steps = screen.getByTestId("newer-steps").textContent!;
  expect(steps).toContain("git checkout v2.3.0");
  expect(steps).toContain("pnpm app:build");
  expect(steps).toContain("Threads do not carry on when Tervin quits");
  expect(steps).toContain("asks before it ends any");
});

it("off_draws_no_answer_and_no_way_to_ask_and_opening_it_checks_nothing", async () => {
  const check = vi.spyOn(api, "newerVersionCheck").mockResolvedValue(state());
  const flip = vi.spyOn(api, "newerVersionSwitch").mockResolvedValue(state({ asked_at: null }));
  vi.spyOn(api, "newerVersionRead").mockResolvedValue(state({ on: false }));
  render(<NewerVersion />);
  await act(async () => {});
  expect(screen.getByTestId("newer-answer").textContent).toBe("");
  expect(screen.queryByRole("button", { name: "Check now" })).toBeNull();

  fireEvent.click(screen.getByTestId("newer-switch"));
  await act(async () => {});
  expect(flip).toHaveBeenCalledWith(true);
  expect(check).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Check now" }));
  await act(async () => {});
  expect(check).toHaveBeenCalledTimes(1);
});

it("a_check_the_host_refused_leaves_no_older_answer_standing", async () => {
  await draw({ kind: "none_newer", latest: "2.2.0", ahead: false });
  vi.spyOn(api, "newerVersionCheck").mockRejectedValue({ code: "error", message: "the database is locked" });
  fireEvent.click(screen.getByRole("button", { name: "Check now" }));
  await act(async () => {});
  expect(screen.getByTestId("newer-answer").textContent).toBe("the database is locked");
  expect(document.body.textContent).not.toContain("No newer release");
});

it("an_automatic_failure_replaces_the_answer_already_on_screen", async () => {
  vi.useFakeTimers();
  try {
    expect(await draw({ kind: "none_newer", latest: "2.2.0", ahead: false })).toContain("No newer release");
    vi.spyOn(api, "newerVersionRead").mockResolvedValue(
      state({ answer: { kind: "could_not_check", reason: "GitHub answered 500." } }),
    );
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(screen.getByTestId("newer-answer").textContent).toContain("Could not check. GitHub answered 500.");
    expect(document.body.textContent).not.toContain("No newer release");
  } finally {
    vi.useRealTimers();
  }
});
