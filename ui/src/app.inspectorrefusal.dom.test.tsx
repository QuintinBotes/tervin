/**
 * @vitest-environment jsdom
 *
 * A control that will not act, saying so where it was pressed.
 *
 * Finding #11: *"show inspector button bottom right does nothing"*. It was doing
 * something — refusing, correctly, because the Agents surface *is* the Thread and there
 * is no second thing to inspect — and saying so two ways that both miss the moment. The
 * `title` needs a hover from a reader who has already decided to press. The notice
 * `toggleInspector` pushes is a dismissable row on the rail, which a busy session may
 * have scrolled past and which the reader may already have cleared.
 *
 * `docs/INDICATION.md` §4 carries the row. What is asserted here is the part a document
 * cannot: that the sentence arrives on the press, that it is not standing there before
 * it, and that it goes when the reason does.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { NO_INSPECTOR_ON_AGENTS, TOO_NARROW_FOR_INSPECTOR, useWorkspace } from "./lib/store";

/** The rail's inspector control. */
function toggle(container: HTMLElement): HTMLElement {
  const found = container.querySelector<HTMLElement>('[data-testid="rail-inspector"]');
  if (!found) throw new Error("the rail has no inspector control");
  return found;
}

function refusal(container: HTMLElement): string | null {
  return (
    container.querySelector('[data-testid="rail-inspector-refusal"]')?.textContent ?? null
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
      useWorkspace.setState({ surface: "agents" });
    });

    // A sentence under an ordinary-looking button on every surface without an inspector
    // is furniture. The control is pressable on purpose, and the answer belongs to the
    // press.
    expect(refusal(container)).toBeNull();
    expect(toggle(container).getAttribute("title")).toBe(NO_INSPECTOR_ON_AGENTS);
  });

  it("answers at the control, in the words the store would have put in a notice", async () => {
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.setState({ surface: "agents" });
    });

    act(() => {
      fireEvent.click(toggle(container));
    });

    expect(refusal(container)).toBe(NO_INSPECTOR_ON_AGENTS);
    // One sentence, two places, one source: the row on the rail and the line at the
    // control must not be able to disagree about why.
    expect(useWorkspace.getState().notices).toContain(NO_INSPECTOR_ON_AGENTS);
  });

  it("is announced as the control's own description rather than as a row elsewhere", async () => {
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.setState({ surface: "agents" });
    });
    act(() => {
      fireEvent.click(toggle(container));
    });

    const described = toggle(container).getAttribute("aria-describedby");
    expect(described).toBe("rail-inspector-refusal");
    expect(container.querySelector(`#${described}`)?.textContent).toBe(NO_INSPECTOR_ON_AGENTS);
  });

  it("takes the sentence back when the reason stops holding", async () => {
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.setState({ surface: "agents" });
    });
    act(() => {
      fireEvent.click(toggle(container));
    });
    expect(refusal(container)).toBe(NO_INSPECTOR_ON_AGENTS);

    // The reason can end without a second press — leaving the surface is one way, a
    // window widening is the other — and a sentence outliving its reason is the same
    // defect one level along.
    await act(async () => {
      useWorkspace.setState({ surface: "terminal" });
    });
    expect(refusal(container)).toBeNull();
  });

  it("names the narrow-window refusal when that is the one in force", async () => {
    // Two refusals, and the control must say which. A single "cannot do that" would be
    // the same control saying nothing, in more words.
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.setState({ surface: "terminal", inspectorForceClosed: true });
    });

    act(() => {
      fireEvent.click(toggle(container));
    });
    expect(refusal(container)).toBe(TOO_NARROW_FOR_INSPECTOR);
    expect(refusal(container)).not.toBe(NO_INSPECTOR_ON_AGENTS);
  });

  it("stays silent on a surface where it can actually act", async () => {
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.setState({ surface: "terminal", inspectorForceClosed: false });
    });

    act(() => {
      fireEvent.click(toggle(container));
    });
    // It did the thing, so there is nothing to explain.
    expect(refusal(container)).toBeNull();
  });
});
