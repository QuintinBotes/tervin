/**
 * What the store holds of a program's own status report (OSC 7501), and for how long.
 *
 * The status is the program's claim, so the questions here are all about when it stops
 * standing: the program withdraws it, the process ends, this window loses the supervisor
 * holding the pane, or a shell prompt begins after a program that never said it stopped.
 * The last is the protocol's rule, quoted in `specs/039-program-status/research.md`.
 */

import { beforeEach, describe, expect, it } from "vitest";
import type { ProgramStatus } from "./api";
import { paneWantsYou, useWorkspace, type Pane } from "./store";

const PANE = "pane-1";
const STATES = ["idle", "working", "done", "blocked", "error"] as const;

function pane(): Pane {
  return {
    id: PANE,
    title: "Shell",
    cwd: "/repo",
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
}

const store = () => useWorkspace.getState();
const standing = (): ProgramStatus | undefined => store().panes[PANE]?.programStatus;
const report = (state: ProgramStatus["state"]) =>
  store().applyProgramStatusChange(PANE, { change: "reported", status: { state } });

beforeEach(() => {
  useWorkspace.setState({ panes: { [PANE]: pane() }, threads: {} });
});

describe("a program's reported status in the store", () => {
  it("the_same_report_arriving_again_returns_the_same_state", () => {
    report("working");
    const before = store().panes;
    // A program re-reports on every redraw; a new object each time would re-render the
    // tab strip and the pane head for nothing.
    report("working");
    expect(store().panes).toBe(before);
    // And a withdrawal of nothing is nothing.
    useWorkspace.setState({ panes: { [PANE]: pane() } });
    const bare = store().panes;
    store().applyProgramStatusChange(PANE, { change: "withdrawn" });
    store().applyProgramStatusChange(PANE, { change: "prompt_started" });
    expect(store().panes).toBe(bare);
  });

  it("a_status_is_held_only_while_the_claim_stands", () => {
    report("working");
    expect(standing()).toEqual({ state: "working" });
    report("blocked");
    expect(standing()).toEqual({ state: "blocked" });

    store().applyProgramStatusChange(PANE, { change: "withdrawn" });
    // Removed rather than set to nothing: a pane whose program withdrew and one whose
    // program never spoke are the same object.
    expect("programStatus" in store().panes[PANE]!).toBe(false);

    report("done");
    store().markPaneExited(PANE, 0);
    expect(standing()).toBeUndefined();

    useWorkspace.setState({ panes: { [PANE]: pane() } });
    report("done");
    store().markPaneSupervisorLost(PANE, "the daemon went away");
    expect(standing()).toBeUndefined();
  });

  it("a_shell_prompt_ends_working_blocked_and_idle_and_leaves_done_and_error", () => {
    // A program that was killed never says it stopped; the prompt that follows does.
    // `done` and `error` are what the program left behind to be found.
    for (const state of STATES) {
      report(state);
      store().applyProgramStatusChange(PANE, { change: "prompt_started" });
      const kept = state === "done" || state === "error";
      expect(standing(), state).toEqual(kept ? { state } : undefined);
    }
  });

  it("only_a_blocked_report_makes_the_pane_one_that_wants_you", () => {
    for (const state of STATES) {
      report(state);
      expect(paneWantsYou(store(), PANE), state).toBe(state === "blocked");
    }
    store().applyProgramStatusChange(PANE, { change: "withdrawn" });
    expect(paneWantsYou(store(), PANE)).toBe(false);
  });

  it("a_report_for_a_pane_that_is_not_open_changes_nothing", () => {
    const before = store().panes;
    store().applyProgramStatusChange("pane-closed", {
      change: "reported",
      status: { state: "blocked" },
    });
    expect(store().panes).toBe(before);
  });
});
