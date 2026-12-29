/**
 * @vitest-environment jsdom
 *
 * A control that will not act, saying so where it was pressed.
 *
 * Finding #11: *"show inspector button bottom right does nothing"*. It was doing
 * something: refusing, correctly, because the window was too narrow to draw a second
 * column, and saying so two ways that both miss the moment. The `title` needs a hover from
 * a reader who has already decided to press. The notice `toggleInspector` pushes is a
 * dismissable sentence somewhere else, which a busy session may have scrolled past and
 * which the reader may already have cleared.
 *
 * `docs/INDICATION.md` §4 carries the row. What is asserted here is the part a document
 * cannot: that the sentence arrives on the press, that it is not standing there before it,
 * and that it goes when the reason does.
 *
 * **There were two refusals and the control can now only meet one of them.** The other is
 * the Agents surface, where the inspector would be the same Thread twice, and the toggle
 * lives on the status bar, which is drawn under the terminal well and nowhere else, so
 * there is no control on Agents to press. That is a narrowing rather than a loss and the
 * last two tests below are what keep it honest: `⌘B` still refuses, and it still says why.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import { NO_INSPECTOR_ON_AGENTS, TOO_NARROW_FOR_INSPECTOR, useWorkspace } from "./lib/store";

/** The status bar's inspector control. */
function toggle(container: HTMLElement): HTMLElement {
  const found = container.querySelector<HTMLElement>('[data-testid="bar-inspector"]');
  if (!found) throw new Error("the status bar has no inspector control");
  return found;
}

function refusal(container: HTMLElement): string | null {
  return (
    container.querySelector('[data-testid="bar-inspector-refusal"]')?.textContent ?? null
  );
}

beforeAll(() => {
  installBrowserGaps();
});

beforeEach(() => {
  resetWorkspace();
  setWindowWidth(1400);
});

afterEach(() => {
  cleanup();
});

describe("pressing the inspector toggle where it cannot act", () => {
  it("says nothing until it is pressed", async () => {
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.setState({ surface: "terminal", inspectorForceClosed: true, inspectorOpen: true });
    });

    // A sentence under an ordinary-looking button is furniture. The control is pressable on
    // purpose, and the answer belongs to the press.
    expect(refusal(container)).toBeNull();
    expect(toggle(container).getAttribute("title")).toBe(TOO_NARROW_FOR_INSPECTOR());
  });

  it("answers at the control, in the words the store would have put in a notice", async () => {
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.setState({ surface: "terminal", inspectorForceClosed: true, inspectorOpen: true });
    });

    act(() => {
      fireEvent.click(toggle(container));
    });

    expect(refusal(container)).toBe(TOO_NARROW_FOR_INSPECTOR());
    // One sentence, two places, one source: the toast and the line at the control must not
    // be able to disagree about why.
    expect(useWorkspace.getState().notices).toContain(TOO_NARROW_FOR_INSPECTOR());
  });

  it("is announced as the control's own description rather than as a row elsewhere", async () => {
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.setState({ surface: "terminal", inspectorForceClosed: true, inspectorOpen: true });
    });
    act(() => {
      fireEvent.click(toggle(container));
    });

    const described = toggle(container).getAttribute("aria-describedby");
    expect(described).toBe("bar-inspector-refusal");
    expect(container.querySelector(`#${described}`)?.textContent).toBe(TOO_NARROW_FOR_INSPECTOR());
  });

  it("takes the sentence back when the reason stops holding", async () => {
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.setState({ surface: "terminal", inspectorForceClosed: true, inspectorOpen: true });
    });
    act(() => {
      fireEvent.click(toggle(container));
    });
    expect(refusal(container)).toBe(TOO_NARROW_FOR_INSPECTOR());

    // The reason can end without a second press, the window widening is how, and a
    // sentence outliving its reason is the same defect one level along.
    await act(async () => {
      useWorkspace.setState({ inspectorForceClosed: false });
    });
    expect(refusal(container)).toBeNull();
  });

  it("stays silent on a surface where it can actually act", async () => {
    const { container } = await mountApp();
    await act(async () => {
      // Open, so the control is drawn: at rest the band carries none (spec 048).
      useWorkspace.setState({ surface: "terminal", inspectorForceClosed: false, inspectorOpen: true });
    });

    act(() => {
      fireEvent.click(toggle(container));
    });
    // It did the thing, so there is nothing to explain.
    expect(refusal(container)).toBeNull();
  });
});

describe("the Agents surface, where there is no control to press at all", () => {
  it("draws no inspector toggle off the terminal surface", async () => {
    // The toggle is in the terminal's tab band (it was the status bar's until spec 048's
    // phase 3), and the Agents surface has no terminal. So the refusal that used to be
    // answered at a control on this surface has no control here: a toggle drawn over a
    // surface with no inspector *and* no terminal was a button in a place it did not
    // belong.
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.setState({ surface: "agents" });
    });

    expect(container.querySelector('[data-testid="statusbar"]')).toBeNull();
    expect(container.querySelector('[data-testid="bar-inspector"]')).toBeNull();
  });

  it("still refuses the chord and still says why, which is the half that had to survive", async () => {
    // The palette's row is the route that is left (⌘B pins the Agents panel since spec 048
    // T066), and `toggleInspector` is where the refusal has always lived. The sentence
    // reaches the toast host, which is mounted from every surface.
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.setState({ surface: "agents", inspectorOpen: false });
    });

    await act(async () => {
      useWorkspace.getState().toggleInspector();
    });

    expect(useWorkspace.getState().inspectorOpen).toBe(false);
    expect(useWorkspace.getState().notices).toContain(NO_INSPECTOR_ON_AGENTS());
    expect(container.querySelector('[data-testid="toast-host"]')?.textContent).toContain(
      NO_INSPECTOR_ON_AGENTS(),
    );
  });
});
