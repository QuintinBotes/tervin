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
 * The whole application is mounted, so what is measured is the real chain: the
 * window width `App` reads at startup, the `resize` listener that follows it, and
 * the branch `TwoColumn` takes. Nothing here crosses IPC; see `app.harness.tsx`
 * for why the backend is absent rather than mocked.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import { useWorkspace } from "./lib/store";

/** One pixel either side of `NARROW`, named so a failure says which side it is. */
const JUST_WIDE_ENOUGH = 861;
const JUST_TOO_NARROW = 859;

/**
 * A line that only the supporting column renders.
 *
 * Asserted instead of the word "Threads", which is also the label on the button
 * that brings the column back — so the obvious query cannot tell a hidden column
 * from a visible one.
 */
const IN_THE_LIST_COLUMN = "Waiting first, then running, then done";

beforeAll(installBrowserGaps);

beforeEach(() => {
  resetWorkspace();
  // The Agents surface, because `TwoColumn` is shared by Plan, Agents and Review
  // and this is the one whose supporting column has content without a repository
  // or a saved plan behind it.
  useWorkspace.setState({ surface: "agents" });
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
    expect(queryByRole("button", { name: "Threads" })).toBeNull();
  });

  it("hides the supporting column one pixel below it, rather than shrinking it", async () => {
    setWindowWidth(JUST_TOO_NARROW);
    const { container, getByRole } = await mountApp();

    expect(container.textContent).not.toContain(IN_THE_LIST_COLUMN);
    // Gone from the tree, not squeezed: a divider with nothing to divide would
    // mean the column was still on screen at some unusable width.
    expect(dividers(container)).toBe(0);
    expect(getByRole("button", { name: "Threads" })).toBeTruthy();
  });

  it("brings the hidden column back on demand, so collapsing is not a one-way door", async () => {
    // A control that hides something and cannot show it again has taken a feature
    // away rather than made room.
    setWindowWidth(JUST_TOO_NARROW);
    const { container, getByRole } = await mountApp();

    fireEvent.click(getByRole("button", { name: "Threads" }));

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
