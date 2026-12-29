/**
 * @vitest-environment jsdom
 *
 * One threshold, and it is a measurement.
 *
 * This file held two. `NARROW = 860` was the width below which a two-column surface hid
 * its supporting column entirely and offered a button to bring it back: collapse, never
 * squeeze, because a two-column compromise at 700px produces two columns that are both too
 * narrow to use. That argument was right and the threshold is gone: the window config
 * refuses anything under 900 (1280 until spec 048), so `window.innerWidth < 860` is false
 * for the life of every process, and a branch nothing can enter is a rendering nobody sees
 * and every reader has to reason about. The tests either side of it went with it, and what stands in their place
 * is one claim that the collapse is not back.
 *
 * What is left is the inspector's, which was never a breakpoint at all: it is arithmetic
 * against the well's eighty columns, and the sidebar is a term in it at either of its two
 * widths. Its number
 * is a measurement rather than a choice: the comment on `CELL_W_PER_FONT_PX` records the
 * cell width, the engine and the machine, so the argument that made this file worth
 * writing still applies: the one thing a reader cannot tell from a screenshot is whether
 * anybody measured, and a test either side of the number is what stops it drifting once
 * nobody remembers.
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
import { act, cleanup, waitFor } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import * as api from "./lib/api";
import { LAYOUT_MODES, useWorkspace, type ThreadView } from "./lib/store";

/**
 * One pixel either side of the width the inspector needs, named so a failure says which
 * side it is.
 *
 * 1261 is the width at which the well still holds 80 columns with the inspector beside it
 * and the sidebar drawn in full, which is how a workspace starts; 1260 is the width at
 * which it holds 79. It is `inspectorMinWidth`'s own sum at the default appearance: 362 of
 * fixed chrome, 80 cells of 8.0361px (642.888), and the sidebar's 256, rounded up. It was
 * 1303 until spec 048 took the surface area's 14px inset and 14px gap away (42px in all).
 *
 * Both are *above* the 900 the window config permits, so a person reaches either side by
 * dragging the window, and at the minimum itself the inspector is closed. That is the
 * trade spec 048 took when it let the window go narrower than the inspector's column.
 */
const INSPECTOR_FITS = 1261;
const INSPECTOR_DOES_NOT_FIT = 1260;

/**
 * The same pair beside the 64px rail, which is the sidebar somebody collapsed.
 *
 * 1111 was the figure *measured*: the width at which the well held 80 columns beside the
 * inspector and a 64px rail. It was 1048 before any rail stood between the window edge and
 * every surface, and 1112 until xterm.js 6.0.0: the fit addon reserves 14px for the
 * scrollbar now where it used to reserve a measured 15. It is 1069 since spec 048 removed
 * the surface area's 42px of inset and gap, which is arithmetic on the measurement and not a
 * second one. The full sidebar's figure above is this
 * one plus the 192px between the two widths, and is arithmetic on it rather than a second
 * measurement.
 */
const INSPECTOR_FITS_BESIDE_THE_RAIL = 1069;
const INSPECTOR_DOES_NOT_FIT_BESIDE_THE_RAIL = 1068;

/**
 * The two ends of the resize: the design's widest frame, and the narrowest window the
 * config permits, which is 900 since spec 048 and was 1280.
 */
const WIDE = 1920;
const NARROWEST = 900;

/**
 * Comfortably past the bare threshold, for the cases that move one control and watch the
 * column go. 139px clear of 1261, and under every figure the three controls raise it to:
 * 1429 with the tabs on the side, 1587 with the explorer, 1607 at a 20px font (each 42px
 * lower than before spec 048 removed the surface inset).
 */
const PAST_THE_THRESHOLD = 1400;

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
  // supporting column draws a sentence with nothing behind it, which is what this harness
  // has, so a column that stopped being drawn is still observable here. Opened, because
  // since the fidelity pass Review draws the repository only when the palette asks: the
  // design puts the change sets beside the sidebar. The default is the first test below.
  useWorkspace.setState({ surface: "review", repositoryColumnOpen: true });
});

afterEach(cleanup);

/** The divider between the two columns. It exists only while there are two. */
function dividers(container: HTMLElement): number {
  return container.querySelectorAll('[role="separator"][aria-label="Resize columns"]').length;
}

describe("the repository beside Review", () => {
  it("is not drawn until the palette asks for it, and then is", async () => {
    setWindowWidth(WIDE);
    useWorkspace.setState({ repositoryColumnOpen: false });
    const { container } = await mountApp();
    await waitFor(() => expect(container.querySelector('[data-testid="review-sets"], [data-testid="review-empty"]')).not.toBeNull());
    expect(container.textContent).not.toContain(IN_THE_LIST_COLUMN);
    expect(dividers(container)).toBe(0);

    await act(async () => {
      useWorkspace.getState().setRepositoryColumn(true);
    });
    await waitFor(() => expect(container.textContent).toContain(IN_THE_LIST_COLUMN));
    expect(dividers(container)).toBe(1);
  });
});

describe("the two-column collapse, which is gone with the width that reached it", () => {
  it("keeps both columns at every width the window config permits", async () => {
    // The narrowest the product allows, which is what the collapse would have had to fire
    // under. Both columns and the divider between them, at the width somebody can actually
    // make the window.
    setWindowWidth(NARROWEST);
    const { container, queryByRole } = await mountApp();

    // The supporting column is drawn. `waitFor` rather than a bare `expect`, because
    // Review is fetched when it is opened and `beforeEach` opens it before the mount, so
    // the first frame here is the `Suspense` boundary's empty fallback. The claim is the
    // one this file has always made; the wait is for the surface it is about.
    await waitFor(() => expect(container.textContent).toContain(IN_THE_LIST_COLUMN));
    expect(dividers(container)).toBe(1);
    // And no toggle, because there is nothing hidden to toggle back. This is the assertion
    // that would fail if the collapse came back with a threshold somebody could reach.
    expect(queryByRole("button", { name: "Repository" })).toBeNull();
  });

  it("does not collapse when the window is dragged to its own floor", async () => {
    // Two separate mechanisms: the width read once for the initial state, and the `resize`
    // listener. A collapse re-added to only one of them would pass the test above.
    setWindowWidth(WIDE);
    const { container } = await mountApp();
    expect(dividers(container)).toBe(1);

    await act(async () => {
      setWindowWidth(NARROWEST);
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
    setWindowWidth(NARROWEST);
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
    // The supporting column is untouched, which is the half that says the inspector's
    // threshold is about the well rather than about the window: it takes a column away
    // and leaves the surface's own two alone.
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

  it("collapses one column on the way from 1920 to 900 and squeezes neither", async () => {
    // **This walked two thresholds and now walks one.** The second was `NARROW`, and the
    // surface's own columns stay side by side the whole way down because nothing can
    // reach it. What the walk still proves is the thing it was written for: the inspector
    // is taken away and given back without the preference behind it moving, and no column
    // is ever drawn at a width it cannot be used at.
    setWindowWidth(WIDE);
    useWorkspace.setState({ inspectorOpen: true });
    const { container } = await mountApp();

    // 1920: three columns, the repository list, the diff, and the inspector.
    expect(dividers(container)).toBe(1);
    expect(inspector(container)).not.toBeNull();

    // 1250, 11px short of what the well needs beside the inspector and the full sidebar
    // (1261 since spec 048 removed the surface inset; 1280, the old minimum, fits now). The
    // inspector is gone; the list column is not.
    await resizeTo(1250);
    expect(dividers(container)).toBe(1);
    expect(inspector(container)).toBeNull();

    // 900, the narrowest window the config permits. The minimum no longer promises the
    // inspector: spec 048 lowered it below the column's own arithmetic, so what holds at
    // the floor is that the inspector stays away and the surface keeps both its columns.
    await resizeTo(NARROWEST);
    expect(dividers(container)).toBe(1);
    expect(inspector(container)).toBeNull();
    // Taken away by the layout and not by the person, all the way down.
    expect(useWorkspace.getState().inspectorOpen).toBe(true);

    await resizeTo(WIDE);
    expect(dividers(container)).toBe(1);
    expect(inspector(container)).not.toBeNull();
  });

  it("says why the chord cannot act instead of toggling a column that cannot be drawn", async () => {
    setWindowWidth(INSPECTOR_DOES_NOT_FIT);
    useWorkspace.setState({ inspectorOpen: false });
    const { container } = await mountApp();

    // The palette's row, which runs the store's rule (⌘B pins the Agents panel since T066).
    await act(async () => {
      useWorkspace.getState().toggleInspector();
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
 * It was a bare constant, 1048, correct at `fontSize: 13` with the explorer hidden and the
 * tabs on top, and its comment argued the error could only ever run towards closing early.
 * That argument was about the font *family*. Font size, the file explorer and a vertical tab
 * strip all take width from the same place the inspector does, and every one of them runs
 * the other way: at a width the constant called wide enough, the inspector stayed open
 * beside a well of 45 to 64 columns and nothing said so. The sidebar is the fourth and it
 * is the one that is always there, at 256px or at 64.
 *
 * Each is asserted on its own, at a width that is comfortably past the bare threshold, so
 * one that had gone back to being a constant would fail here rather than passing by
 * accident at some width where two effects cancelled.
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
    // ⌘= reaches 20 in seven presses. At 20 a cell is about 12.4px, so 80 columns wants
    // about 989 and the threshold is 1607: the column has to go, and no `resize` event is
    // ever fired to prompt it.
    setWindowWidth(PAST_THE_THRESHOLD);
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
    // 1400 with a 320px explorer leaves the well about 51 columns, where
    // `git log --oneline` wraps every line.
    setWindowWidth(PAST_THE_THRESHOLD);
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
    setWindowWidth(PAST_THE_THRESHOLD);
    const { container } = await mountApp();
    expect(inspector(container)).not.toBeNull();

    await setAppearance({ tabBarPosition: "left" });
    expect(inspector(container)).toBeNull();

    await setAppearance({ tabBarPosition: "top" });
    expect(inspector(container)).not.toBeNull();
  });

  it("counts the space around the terminal's text as the well's to lose", async () => {
    setWindowWidth(INSPECTOR_FITS);
    const { container } = await mountApp();
    expect(inspector(container)).not.toBeNull();

    await setAppearance({ terminalPaddingX: 17 });
    expect(inspector(container)).toBeNull();
  });

  it("still answers the measured figure, less the inset spec 048 removed", async () => {
    // The regression that matters in the other direction. The threshold moved from a
    // constant to a computation, and a computation that quietly disagreed with the
    // measurement would be a number nobody took. 1111 was 1048 plus the 64px rail, less
    // the pixel xterm.js 6.0.0 gave back at the scrollbar; 1069 is that less the 42px of
    // surface inset and gap spec 048 removed. The rail is what the measurement was taken
    // beside, so the sidebar is collapsed to it here.
    useWorkspace.setState({ railExpanded: false });
    setWindowWidth(INSPECTOR_FITS_BESIDE_THE_RAIL);
    const { container } = await mountApp();
    expect(inspector(container)).not.toBeNull();

    await resizeTo(INSPECTOR_DOES_NOT_FIT_BESIDE_THE_RAIL);
    expect(inspector(container)).toBeNull();
  });

  it("asks for 192px more beside the full sidebar than beside the rail", async () => {
    // The sidebar's term, moved by the control a person has for it and with no `resize`
    // fired. At a width the rail leaves room at, expanding the sidebar takes the
    // inspector away, and collapsing it gives the inspector back.
    useWorkspace.setState({ railExpanded: false });
    setWindowWidth(INSPECTOR_DOES_NOT_FIT);
    const { container } = await mountApp();
    expect(inspector(container)).not.toBeNull();

    await act(async () => {
      useWorkspace.getState().setRailExpanded(true);
    });
    expect(inspector(container)).toBeNull();

    await act(async () => {
      useWorkspace.getState().setRailExpanded(false);
    });
    expect(inspector(container)).not.toBeNull();
    expect(useWorkspace.getState().inspectorOpen).toBe(true);
  });
});
