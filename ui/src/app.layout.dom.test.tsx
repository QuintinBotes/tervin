/**
 * @vitest-environment jsdom
 *
 * Collapse, never squeeze.
 *
 * The supporting column of a two-column surface hides entirely below a threshold
 * and comes back through a button, rather than shrinking — because a two-column
 * compromise at 700px produces two columns that are both too narrow to use. The
 * threshold is one bare constant in `App.tsx`:
 *
 * > `const NARROW = 860;`
 *
 * Nothing tested it. A number with no test is a number anyone can round, and the
 * failure it produces is not a crash: it is a workspace that looks fine in a
 * screenshot and is unusable on the laptop it was widened for. So these assert
 * either side of it — 861 keeps both columns, 859 keeps one — which is what makes
 * moving the constant in either direction a red suite rather than a silent change.
 *
 * There are two thresholds now. `INSPECTOR_MIN = 1048` is above `NARROW` and closes
 * zone 4, and the second half of this file is about it. Its number is a measurement
 * rather than a choice — the comment on the constant records the cell width, the engine
 * and the machine — so the same argument applies twice over: the one thing a reader
 * cannot tell from a screenshot is whether anybody measured, and a test either side of
 * it is what stops the number drifting once nobody remembers.
 *
 * The whole application is mounted, so what is measured is the real chain: the
 * window width `App` reads at startup, the `resize` listener that follows it, and
 * the branch `TwoColumn` takes. Nothing here crosses IPC; see `app.harness.tsx`
 * for why the backend is absent rather than mocked.
 *
 * jsdom lays nothing out, so "squeezes at neither" is asserted as absence from the tree
 * rather than as a measured width — a column that is gone cannot be a narrow one. A
 * painted pixel is spec 22's screenshot.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import * as api from "./lib/api";
import { LAYOUT_MODES, useWorkspace, type ThreadView } from "./lib/store";

/** One pixel either side of `NARROW`, named so a failure says which side it is. */
const JUST_WIDE_ENOUGH = 861;
const JUST_TOO_NARROW = 859;

/**
 * One pixel either side of `INSPECTOR_MIN`, named the same way.
 *
 * 1048 is the measured width at which the well still holds 80 columns with zone 4
 * beside it; 1047 is the width at which it holds 79. Both are above `NARROW`, which is
 * what makes the two thresholds separately observable in the walk below.
 */
const INSPECTOR_FITS = 1048;
const INSPECTOR_DOES_NOT_FIT = 1047;

/** The two ends of the resize the spec's exit criterion names. */
const WIDE = 1920;
const NARROWEST = 720;

/**
 * A Thread with a request against it, and the request.
 *
 * Only the fields the approval sheet's hand-off consults are real: the request has to
 * belong to a Thread the workspace knows about before the move is offered at all, so a
 * pair is the smallest fixture that can tell the width apart from the other reasons the
 * button stays hidden.
 */
const WAITING_THREAD: ThreadView = {
  id: "thr_width",
  profileId: "profile_1",
  runtimeId: "claude-code",
  title: "Rebuild the index",
  state: "waiting_for_permission",
  events: [],
  capabilities: { tier: "enhanced_cli" } as unknown as api.Capabilities,
  permissions: null,
  info: null,
  paneId: null,
};

const BLOCKED_REQUEST = {
  id: "req-width",
  action: "rm -rf build",
  kind: "command",
  cwd: "/tmp/project",
  host: "local",
  thread_id: WAITING_THREAD.id,
  actor: "claude",
  risk: {
    level: "high",
    categories: ["filesystem_write"],
    reasons: ["Removes a directory tree"],
    side_effects: ["build/ is deleted"],
    matched_rule: null,
    enforceable: true,
  },
  reason: "Deletes files under the project root.",
  interceptable: true,
  created_at: "2026-01-01T00:00:00Z",
  available_scopes: [{ scope: "once" }],
} as unknown as api.ApprovalRequest;

/**
 * A line that only the supporting column renders.
 *
 * Asserted instead of the word "Repository", which is also the label on the button
 * that brings the column back — so the obvious query cannot tell a hidden column
 * from a visible one.
 *
 * It is `GitPanel`'s answer for a workspace with no repository behind it, which is what
 * `app.harness` gives every test here: nothing crosses the IPC boundary, so `refreshGit`
 * answers nothing and the panel says so. That is a real state and the string is the
 * column's own — the diff beside it draws neither.
 */
const IN_THE_LIST_COLUMN = "This project is not a git repository.";

beforeAll(installBrowserGaps);

beforeEach(() => {
  resetWorkspace();
  // Review, because it is the surface `TwoColumn` still has. Agents was this file's
  // example until the redesign made it one full-width column of zones — the header, the
  // decisions held, the agents, the composer — with a Thread's timeline drawn in the
  // agents' place rather than beside them. Plan and Tasks went the same way. Review's
  // supporting column draws a sentence with nothing behind it, which is what this
  // harness has, so the threshold either side of `NARROW` is still observable here.
  useWorkspace.setState({ surface: "review" });
});

afterEach(cleanup);

/** The divider between the two columns. It exists only while there are two. */
function dividers(container: HTMLElement): number {
  return container.querySelectorAll('[role="separator"][aria-label="Resize columns"]').length;
}

describe("a two-column surface at width", () => {
  it("keeps both columns one pixel above the threshold", async () => {
    setWindowWidth(JUST_WIDE_ENOUGH);
    const { container, queryByRole } = await mountApp();

    expect(container.textContent).toContain(IN_THE_LIST_COLUMN);
    expect(dividers(container)).toBe(1);
    // No toggle, because there is nothing hidden to toggle back.
    expect(queryByRole("button", { name: "Repository" })).toBeNull();
  });

  it("hides the supporting column one pixel below it, rather than shrinking it", async () => {
    setWindowWidth(JUST_TOO_NARROW);
    const { container, getByRole } = await mountApp();

    expect(container.textContent).not.toContain(IN_THE_LIST_COLUMN);
    // Gone from the tree, not squeezed: a divider with nothing to divide would
    // mean the column was still on screen at some unusable width.
    expect(dividers(container)).toBe(0);
    expect(getByRole("button", { name: "Repository" })).toBeTruthy();
  });

  it("brings the hidden column back on demand, so collapsing is not a one-way door", async () => {
    // A control that hides something and cannot show it again has taken a feature
    // away rather than made room.
    setWindowWidth(JUST_TOO_NARROW);
    const { container, getByRole } = await mountApp();

    fireEvent.click(getByRole("button", { name: "Repository" }));

    expect(container.textContent).toContain(IN_THE_LIST_COLUMN);
    expect(getByRole("button", { name: "Back" })).toBeTruthy();
  });

  it("collapses when the window is resized, not only when it opens narrow", async () => {
    // Two separate mechanisms: the width read once for the initial state, and the
    // `resize` listener. The tests above only exercise the first, and a dropped
    // listener would leave a window that has to be reopened to lay itself out.
    setWindowWidth(JUST_WIDE_ENOUGH);
    const { container } = await mountApp();
    expect(container.textContent).toContain(IN_THE_LIST_COLUMN);

    await act(async () => {
      setWindowWidth(JUST_TOO_NARROW);
      window.dispatchEvent(new Event("resize"));
    });

    expect(container.textContent).not.toContain(IN_THE_LIST_COLUMN);
    expect(dividers(container)).toBe(0);
  });

  it("widens back out again", async () => {
    // The other direction, because a one-way collapse would pass the test above
    // and leave a maximised window still showing one column.
    setWindowWidth(JUST_TOO_NARROW);
    const { container } = await mountApp();

    await act(async () => {
      setWindowWidth(JUST_WIDE_ENOUGH);
      window.dispatchEvent(new Event("resize"));
    });

    expect(container.textContent).toContain(IN_THE_LIST_COLUMN);
    expect(dividers(container)).toBe(1);
  });
});

describe("a terminal surface with nothing in it", () => {
  it("names the key that opens a shell rather than showing an empty rectangle", async () => {
    // Reached by closing the last pane, which is a state the app spends real time
    // in and the one place a terminal workspace has nothing to show.
    setWindowWidth(JUST_WIDE_ENOUGH);
    useWorkspace.setState({ surface: "terminal" });
    const { container } = await mountApp();

    const paneId = Object.keys(useWorkspace.getState().panes)[0];
    expect(paneId).toBeTruthy();
    await act(async () => {
      useWorkspace.getState().removePane(paneId!);
    });

    expect(container.textContent).toContain("No panes open");
    // The shortcut is written out, not implied: an empty state that does not say
    // what to press is a dead end with a sentence in it.
    expect(container.textContent).toContain("⌘T");
  });
});

/** Zone 4, found by the test id its own component carries. */
function inspector(container: HTMLElement): HTMLElement | null {
  return container.querySelector('[data-testid="context-inspector"]');
}

/** Resize the real window and let the listener run. */
async function resizeTo(width: number): Promise<void> {
  await act(async () => {
    setWindowWidth(width);
    window.dispatchEvent(new Event("resize"));
  });
}

describe("the context inspector at width", () => {
  beforeEach(() => {
    // Review rather than Agents: the Agents surface is the Thread, so no inspector is
    // drawn beside it at any width and the claims below would all pass vacuously. It is
    // also a two-column surface, which is what lets one test watch both thresholds.
    useWorkspace.setState({ surface: "review" });
  });

  it("draws the inspector at the width where the well still holds eighty columns", async () => {
    setWindowWidth(INSPECTOR_FITS);
    useWorkspace.setState({ inspectorOpen: true });
    const { container } = await mountApp();

    expect(inspector(container)).not.toBeNull();
    // Full width or absent, never in between: the column has one size, and asserting it
    // here is what makes "collapse" different from "squeeze" in a tree nobody laid out.
    expect(inspector(container)!.style.width).toBe("var(--inspector-w)");
  });

  it("force closes the inspector one pixel below it rather than narrowing the well", async () => {
    setWindowWidth(INSPECTOR_DOES_NOT_FIT);
    useWorkspace.setState({ inspectorOpen: true });
    const { container } = await mountApp();

    expect(inspector(container)).toBeNull();
    // The supporting column is untouched, which is what makes this a second threshold
    // rather than `NARROW` fired early: 1047 is well above 860.
    expect(dividers(container)).toBe(1);
  });

  it("leaves the preference alone while the window is too narrow to honour it", async () => {
    setWindowWidth(INSPECTOR_DOES_NOT_FIT);
    useWorkspace.setState({ inspectorOpen: true });
    await mountApp();

    // The whole of spec 15.8's second half. A force-close written into `inspectorOpen`
    // would look identical on screen and turn one narrow moment into a permanent
    // preference, and nothing outside the store could tell the two apart.
    expect(useWorkspace.getState().inspectorOpen).toBe(true);
    expect(useWorkspace.getState().inspectorForceClosed).toBe(true);
  });

  it("restores an inspector that was open when the window grows back", async () => {
    setWindowWidth(WIDE);
    useWorkspace.setState({ inspectorOpen: true });
    const { container } = await mountApp();
    expect(inspector(container)).not.toBeNull();

    await resizeTo(INSPECTOR_DOES_NOT_FIT);
    expect(inspector(container)).toBeNull();

    await resizeTo(WIDE);
    expect(inspector(container)).not.toBeNull();
  });

  it("does not open an inspector nobody asked for when the window grows", async () => {
    // The other half of remembering the answer, and the half a single flag would get
    // wrong: growing the window must restore the preference, not assert one.
    setWindowWidth(NARROWEST);
    useWorkspace.setState({ inspectorOpen: false });
    const { container } = await mountApp();

    await resizeTo(WIDE);

    expect(inspector(container)).toBeNull();
    expect(useWorkspace.getState().inspectorOpen).toBe(false);
  });

  it("collapses at both thresholds on the way from 1920 to 720 and squeezes at neither", async () => {
    setWindowWidth(WIDE);
    useWorkspace.setState({ inspectorOpen: true });
    const { container } = await mountApp();

    // 1920: three columns — the repository list, the diff, and zone 4.
    expect(dividers(container)).toBe(1);
    expect(inspector(container)).not.toBeNull();

    // 1000: past `INSPECTOR_MIN` only. Zone 4 is gone; the list column is not.
    await resizeTo(1000);
    expect(dividers(container)).toBe(1);
    expect(inspector(container)).toBeNull();

    // 720: past `NARROW` as well. One column, and a button to reach the other.
    await resizeTo(NARROWEST);
    expect(dividers(container)).toBe(0);
    expect(inspector(container)).toBeNull();
    expect(container.textContent).toContain("Repository");

    // And back up, in the same order. Both come back, neither having been forgotten.
    await resizeTo(1000);
    expect(dividers(container)).toBe(1);
    expect(inspector(container)).toBeNull();

    await resizeTo(WIDE);
    expect(dividers(container)).toBe(1);
    expect(inspector(container)).not.toBeNull();
  });

  it("says why the chord cannot act instead of toggling a column that cannot be drawn", async () => {
    setWindowWidth(INSPECTOR_DOES_NOT_FIT);
    useWorkspace.setState({ inspectorOpen: false });
    const { container } = await mountApp();

    // ⌘B, the way the window handler sees one.
    await act(async () => {
      pressKey(document.body, "b", { meta: true });
    });

    expect(inspector(container)).toBeNull();
    // Not silently recorded either. A preference set while the reason for the refusal
    // is on screen would arrive as a surprise the next time the window was widened.
    expect(useWorkspace.getState().inspectorOpen).toBe(false);
    expect(container.textContent).toContain("under 80 columns");
  });

  it("says which half of a layout mode the window could not deliver", async () => {
    // Review Desk's own hint reads "Review, inspector open". Below the threshold it
    // gets the surface and not the column, and half a mode arriving in silence is the
    // failure this spec exists to remove.
    setWindowWidth(INSPECTOR_DOES_NOT_FIT);
    const { container } = await mountApp();

    const reviewDesk = LAYOUT_MODES.find((m) => m.id === "review-desk")!;
    await act(async () => {
      useWorkspace.getState().applyLayoutMode(reviewDesk);
    });

    expect(useWorkspace.getState().surface).toBe("review");
    // The preference is recorded even though nothing was drawn — which is what makes
    // the sentence necessary rather than what makes it a lie.
    expect(useWorkspace.getState().inspectorOpen).toBe(true);
    expect(inspector(container)).toBeNull();
    expect(container.textContent).toContain("under 80 columns");
  });

  it("does not offer to move a request into an inspector the window cannot draw", async () => {
    // The sheet's hand-off closes the modal and expects the request to reappear in
    // zone 4. Below the threshold there is no zone 4, so `approvalSheetOpen` would put
    // the sheet straight back — a button whose whole effect is a flicker.
    setWindowWidth(INSPECTOR_DOES_NOT_FIT);
    useWorkspace.setState({
      threads: { [WAITING_THREAD.id]: WAITING_THREAD },
      pendingApprovals: [BLOCKED_REQUEST],
    });
    const { container } = await mountApp();

    expect(container.querySelector('[data-testid="approval-sheet"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="approval-to-inspector"]')).toBeNull();
  });

  it("offers it again at the width where the inspector fits", async () => {
    // The inverse, because an absence proves nothing on its own: the button has to be
    // missing *because of the width* rather than missing for some unrelated reason.
    setWindowWidth(INSPECTOR_FITS);
    useWorkspace.setState({
      threads: { [WAITING_THREAD.id]: WAITING_THREAD },
      pendingApprovals: [BLOCKED_REQUEST],
    });
    const { container } = await mountApp();

    expect(container.querySelector('[data-testid="approval-to-inspector"]')).not.toBeNull();
  });
});

/**
 * The three axes the threshold used to ignore, each of them a control the user has.
 *
 * 1048 was a bare constant, correct at `fontSize: 13` with the explorer hidden and the
 * tabs on top, and its comment argued the error could only ever run towards closing
 * early. That argument was about the font *family*. Font size, the file explorer and a
 * vertical tab strip all take width from the same place the inspector does, and every one
 * of them runs the other way: at a width the constant called wide enough, the inspector
 * stayed open beside a well of 45 to 64 columns and nothing said so.
 *
 * Each is asserted on its own, at a width that is comfortably past 1048 — so a threshold
 * that had gone back to being a constant would fail here rather than passing by accident
 * at some width where two effects cancelled.
 */
describe("the width the inspector needs, against the controls that change it", () => {
  beforeEach(() => {
    useWorkspace.setState({ surface: "review", inspectorOpen: true });
  });

  /** Change appearance the way a settings control does, and let the layout follow. */
  async function setAppearance(patch: Record<string, unknown>): Promise<void> {
    await act(async () => {
      useWorkspace.setState({ appearance: { ...useWorkspace.getState().appearance, ...patch } });
    });
  }

  it("closes the inspector when the terminal font grows past what the window can hold", async () => {
    // 1200 is 152px clear of the old constant, and ⌘= reaches 20 in seven presses. At 20
    // a cell is about 12.4px, so 80 columns wants about 1395: the column has to go, and
    // no `resize` event is ever fired to prompt it.
    setWindowWidth(1200);
    const { container } = await mountApp();
    expect(inspector(container)).not.toBeNull();

    await setAppearance({ fontSize: 20 });
    expect(inspector(container)).toBeNull();

    // And back: the preference was never touched, so shrinking the font returns it.
    await setAppearance({ fontSize: 13 });
    expect(inspector(container)).not.toBeNull();
    expect(useWorkspace.getState().inspectorOpen).toBe(true);
  });

  it("closes the inspector when the file explorer takes the width from the well", async () => {
    // 1100 with a 320px explorer leaves the well 369px — about 45 columns, where
    // `git log --oneline` wraps every line.
    setWindowWidth(1100);
    const { container } = await mountApp();
    expect(inspector(container)).not.toBeNull();

    await setAppearance({ explorerVisible: true });
    expect(inspector(container)).toBeNull();

    await setAppearance({ explorerVisible: false });
    expect(inspector(container)).not.toBeNull();
  });

  it("closes the inspector when the tab strip moves to the side of the window", async () => {
    // 168px in the same place, and the position is a dropdown rather than a drag: this is
    // the axis a tester watching the window's edge would never see move.
    setWindowWidth(1100);
    const { container } = await mountApp();
    expect(inspector(container)).not.toBeNull();

    await setAppearance({ tabBarPosition: "left" });
    expect(inspector(container)).toBeNull();

    await setAppearance({ tabBarPosition: "top" });
    expect(inspector(container)).not.toBeNull();
  });

  it("still answers 1048 at the appearance the measurement was taken at", async () => {
    // The regression that matters in the other direction. The threshold moved from a
    // constant to a computation, and a computation that quietly disagreed with the
    // measurement would be a number nobody took.
    setWindowWidth(INSPECTOR_FITS);
    const { container } = await mountApp();
    expect(inspector(container)).not.toBeNull();

    await resizeTo(INSPECTOR_DOES_NOT_FIT);
    expect(inspector(container)).toBeNull();
  });
});
