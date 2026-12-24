/**
 * @vitest-environment jsdom
 *
 * A Thread Tervin launched, read back after a restart, and started again only on a press.
 *
 * The row says what it was doing (`threads.interrupted.dom.test.tsx`); this is the half about
 * what a person can do with it: Resume in its menu where the host recorded how it was launched
 * and its runtime reported a session id, and where it did not, Resume disabled with the reason
 * in words. Nothing is resumed on mount or on any press but that one. The host's own checks are
 * `crates/tervin-app/tests/thread_resume.rs`.
 */

import { storedPage } from "../../storedpage.harness";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { ThreadsColumn } from "./ThreadsColumn";

function stored(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_back",
    profileId: "",
    runtimeId: "claude-code",
    title: "tidy the README",
    state: "failed",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    storedOnly: true,
    interruptedByRestart: { wasDoing: "executing", cwd: "/repo" },
    ...over,
  };
}

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({
    surface: "terminal",
    threads: {},
    activeThreadId: null,
    pendingApprovals: [],
    costPoints: {},
    tasks: [],
    keybindings: {},
    threadsLoaded: "loaded",
    notices: [],
  });
});

async function resumeItem(): Promise<HTMLElement> {
  fireEvent.click(document.querySelector<HTMLElement>('[aria-label="More actions"]')!);
  return waitFor(() => {
    const found = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
      (item) => item.textContent === "Resume",
    );
    if (!found) throw new Error("no Resume in the menu");
    return found;
  });
}

describe("a Thread Tervin launched, after a restart", () => {
  it("resumes_only_when_resume_is_pressed_and_says_nothing_was_sent", async () => {
    const unchecked = "Tervin has no record of the mode this session ran in.";
    const resume = vi
      .spyOn(api, "threadResume")
      .mockResolvedValue({ attachment_notices: [unchecked] } as unknown as api.ThreadStartResponse);
    const history = vi.spyOn(api, "threadEvents").mockResolvedValue(storedPage([]));
    useWorkspace.setState({ threads: { thr_back: stored({ resumable: { can: true } }) } });
    const { getByTestId } = render(<ThreadsColumn />);

    expect(getByTestId("threads-interrupted").getAttribute("title")).toContain(
      "starts it again with its runtime's own resume, where it ran",
    );
    expect(resume).not.toHaveBeenCalled();

    const item = await resumeItem();
    expect(item.getAttribute("aria-disabled")).not.toBe("true");
    fireEvent.click(item);
    await waitFor(() => expect(resume).toHaveBeenCalledWith("thr_back"));
    // Its history before the restart is read, so the resumed timeline is not only what follows.
    await waitFor(() => expect(history).toHaveBeenCalledWith("thr_back", expect.any(Number), expect.any(Array)));
    await waitFor(() =>
      expect(JSON.stringify(useWorkspace.getState().notices)).toContain(
        "Tervin started “tidy the README” again with its saved session id and sent it no prompt.",
      ),
    );
    // What the host could not check about it is said too (#782).
    expect(JSON.stringify(useWorkspace.getState().notices)).toContain(unchecked);
  });

  it("says_why_a_thread_cannot_be_resumed_and_offers_no_press_that_would", async () => {
    const resume = vi.spyOn(api, "threadResume");
    const why = "Claude Code reported no session id for this Thread, so there is nothing to resume.";
    useWorkspace.setState({
      threads: { thr_back: stored({ resumable: { can: false, why } }) },
    });
    const { getByTestId } = render(<ThreadsColumn />);

    expect(getByTestId("threads-interrupted").getAttribute("title")).toContain(why);
    const item = await resumeItem();
    expect(item.hasAttribute("data-disabled") || item.getAttribute("aria-disabled") === "true").toBe(true);
    expect(document.body.textContent).toContain(why);
    expect(resume).not.toHaveBeenCalled();
  });

  it("puts_the_hosts_refusal_in_front_of_the_person", async () => {
    vi.spyOn(api, "threadResume").mockRejectedValue({
      code: "resume_placement",
      message: "This Thread's worktree /w is no longer a checkout of /repo on tervin/x, so it is not resumed.",
    });
    useWorkspace.setState({ threads: { thr_back: stored({ resumable: { can: true } }) } });
    render(<ThreadsColumn />);
    fireEvent.click(await resumeItem());
    await waitFor(() =>
      expect(JSON.stringify(useWorkspace.getState().notices)).toContain("is no longer a checkout of"),
    );
  });

  it("no_longer_offers_resume_once_the_thread_was_stopped", () => {
    useWorkspace.setState({ threads: { thr_back: stored({ resumable: { can: true } }) } });
    useWorkspace.getState().noteStopOutcome("thr_back", { kind: "none" });
    expect(useWorkspace.getState().threads.thr_back!.resumable).toMatchObject({ can: false });
  });

  it("a_failed_read_says_so_and_leaves_the_thread_unopened", async () => {
    vi.spyOn(api, "threadEvents").mockRejectedValue(new Error("the database is locked"));
    useWorkspace.setState({ threads: { thr_back: stored() } });
    render(<ThreadsColumn />);
    fireEvent.click(document.querySelector<HTMLElement>('[data-threads-card="thr_back"] [data-slot="card"]')!);
    await waitFor(() => expect(useWorkspace.getState().notices.join(" ")).toContain("the database is locked"));
    expect(useWorkspace.getState().activeThreadId).toBeNull();
  });
});
