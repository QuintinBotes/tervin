/**
 * @vitest-environment jsdom
 *
 * When the chrome re-reads the repository, and the answer it used to get wrong.
 *
 * The branch and the count of changes are drawn in the top bar and in the status rail,
 * and they were refreshed at startup, on `block://finished`, and by the Git panel. Every
 * one of those is a command that ran *in Tervin*. A repository that moved any other way
 * left both places asserting a branch the user was no longer on: switch to `main` in
 * another terminal, come back to the window, and the chrome still names the branch you
 * left, with the changes that branch had. That is a wrong answer rather than a missing
 * one, and this product is least allowed to give those.
 *
 * The reported case is exactly that, in the owner's words: *"I switched to main but in
 * the bottom bar it still says I am on the remove-npm-branch and 3 changes."*
 *
 * Focus is the signal, because it is the moment the claim starts being read again. Both
 * events are asserted separately below and neither implies the other: `focus` is the
 * window regaining the keyboard, `visibilitychange` is it being unhidden, and on macOS
 * the close button hides a window rather than destroying it, so returning from that
 * gesture fires only the second.
 *
 * **What is deliberately not claimed here.** A repository that moves while the window is
 * already in front of you is not covered, and no assertion below pretends otherwise:
 * that is an agent running `git checkout` in a pane it opened no Block for, and watching
 * `.git/HEAD` is the answer to it. Written down rather than left as a gap, because a
 * reader who finds this file will otherwise take it for the whole rule.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace } from "./app.harness";

/** How many times the window has asked the host for the repository's state. */
let gitAsked = 0;

/** The branch `gitStatus` answers with, so a re-read can be told from a stale draw. */
let branch = "remove-npm-channel";

function backend(): void {
  gitAsked = 0;
  branch = "remove-npm-channel";
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "gitStatus").mockImplementation(() => {
    gitAsked += 1;
    const status: api.RepoStatus = {
      root: "/repo",
      branch,
      head_sha: "0123456789abcdef0123456789abcdef01234567",
      detached: false,
      upstream: null,
      ahead: 0,
      behind: 0,
      files: [],
      dirty: false,
      operation_in_progress: null,
    };
    return Promise.resolve(status);
  });
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend-1",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
}

beforeAll(installBrowserGaps);

beforeEach(() => {
  resetWorkspace();
  backend();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the branch the chrome shows after the repository moved elsewhere", () => {
  it("re_reads_the_repository_when_the_window_regains_focus", async () => {
    await mountApp();
    const atStartup = gitAsked;
    expect(atStartup, "startup did not read the repository at all").toBeGreaterThan(0);

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    expect(gitAsked).toBeGreaterThan(atStartup);
  });

  it("re_reads_it_when_the_window_is_unhidden_rather_than_only_when_it_is_focused", async () => {
    // Not the same event and not covered by the one above. macOS's close button hides
    // the window instead of destroying it, so the single most common way of putting this
    // application away and getting it back fires `visibilitychange` and no `focus`.
    await mountApp();
    const atStartup = gitAsked;

    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(gitAsked).toBeGreaterThan(atStartup);
  });

  it("shows_the_branch_the_repository_is_on_now_rather_than_the_one_it_was_on", async () => {
    // The defect itself, end to end, rather than a count of calls. The repository moves
    // while Tervin is not looking, which is what another terminal or a bare `git` is.
    const { useWorkspace } = await import("./lib/store");
    await mountApp();
    expect(useWorkspace.getState().gitStatus?.branch).toBe("remove-npm-channel");

    branch = "main";
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });

    expect(useWorkspace.getState().gitStatus?.branch).toBe("main");
  });

  it("stops_listening_when_the_window_goes_away", async () => {
    // A listener left on a torn-down tree calls into a store the next mount replaced.
    // Asserted because the cleanup is the half of an effect nothing else here exercises.
    const { unmount } = await mountApp();
    unmount();
    const afterUnmount = gitAsked;

    await act(async () => {
      window.dispatchEvent(new Event("focus"));
      document.dispatchEvent(new Event("visibilitychange"));
    });

    expect(gitAsked).toBe(afterUnmount);
  });
});
