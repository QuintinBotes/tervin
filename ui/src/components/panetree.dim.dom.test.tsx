/**
 * @vitest-environment jsdom
 *
 * Which pane is dimmed, and what the dimming is allowed to cost.
 *
 * The whole workspace is mounted and the panes are real ones — split through the store
 * action the chord calls, rendered by the real `PaneTree`, each with a real `Terminal`
 * inside it, and switched on through the real control in Settings. Nothing stands in
 * for the pane; see `app.harness.tsx` for why the backend behind it is absent rather
 * than mocked.
 *
 * What jsdom cannot answer, said plainly rather than dressed up. It composites nothing,
 * so no assertion here shows a pane *looking* dimmer, and nobody has checked that
 * or the reduced-motion half of it. It also performs no layout, so
 * `elementFromPoint` cannot hit-test and the claim about the mouse is made against the
 * property that decides the hit rather than against a click that landed. The property
 * is the whole mechanism: with `pointer-events` anything but `none`, a dimmed pane
 * swallows the click that would have made it the active one, and the dim then has no
 * route back except Settings.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  resetWorkspace,
  setWindowWidth,
} from "../app.harness";
import { MAX_INACTIVE_PANE_DIM, useWorkspace, type Pane } from "../lib/store";

/** A dim deep enough to be unmistakable and well inside the maximum. */
const DIM = 0.3;

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that nothing collapses; the width claims are made in app.layout.
  setWindowWidth(1400);
  // jsdom does not implement it and xterm calls it when a pane takes focus.
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(resetWorkspace);

// `App` listens on `window` with capture, so a surviving instance would answer the
// next test's events as well as its own.
afterEach(cleanup);

/** Split the focused pane, and hand back the id of the pane that was created. */
async function split(cwd: string): Promise<string> {
  const pane: Pane = {
    id: `pane-${cwd}`,
    title: "Shell",
    cwd,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
  await act(async () => useWorkspace.getState().splitFocusedPane("row", pane));
  return pane.id;
}

async function setDim(inactivePaneDim: number): Promise<void> {
  await act(async () => useWorkspace.getState().setAppearance({ inactivePaneDim }));
}

async function focusPane(paneId: string): Promise<void> {
  await act(async () => useWorkspace.getState().setActivePane(paneId));
}

/** Every pane on screen, keyed by the pane id its leaf carries. */
function leaves(container: HTMLElement): Map<string, Element> {
  return new Map(
    [...container.querySelectorAll("[data-pane]")].map((leaf) => [
      leaf.getAttribute("data-pane")!,
      leaf,
    ]),
  );
}

/**
 * The dim layer over one pane, or null when that pane has none.
 *
 * Scoped to the leaf rather than found by index: the two panes are siblings in the
 * document and a query across both would pass while dimming the wrong one.
 */
function dimLayer(container: HTMLElement, paneId: string): HTMLElement | null {
  const leaf = leaves(container).get(paneId);
  if (!leaf) throw new Error(`no pane ${paneId} on screen`);
  return leaf.querySelector<HTMLElement>('[data-testid="pane-dim"]');
}

/** How far a pane is faded, as the layer over it actually renders. */
function dimOf(container: HTMLElement, paneId: string): number {
  const layer = dimLayer(container, paneId);
  if (!layer) throw new Error(`pane ${paneId} has no dim layer`);
  return Number(layer.style.opacity);
}

describe("dimming panes that do not have the keyboard", () => {
  it("fades_the_pane_without_focus_and_leaves_the_focused_one_alone", async () => {
    const { container } = await mountApp();
    const first = useWorkspace.getState().tabs[0]!.activePaneId!;
    const second = await split("/split");
    await setDim(DIM);

    // Splitting focuses the pane it made, so the first one is the one nobody is
    // typing into.
    expect(useWorkspace.getState().tabs[0]!.activePaneId).toBe(second);
    expect(dimOf(container, first)).toBe(DIM);
    expect(dimOf(container, second)).toBe(0);

    // And it follows the keyboard rather than being decided once at split time.
    await focusPane(first);

    expect(dimOf(container, first)).toBe(0);
    expect(dimOf(container, second)).toBe(DIM);
  });

  it("never_takes_the_click_that_would_make_a_dimmed_pane_the_active_one", async () => {
    const { container } = await mountApp();
    const first = useWorkspace.getState().tabs[0]!.activePaneId!;
    await split("/split");
    await setDim(DIM);

    // The dimmed pane's layer above all, which is the one lying between a mouse and
    // the terminal it is trying to focus.
    expect(dimLayer(container, first)!.style.pointerEvents).toBe("none");
    for (const [, leaf] of leaves(container)) {
      const layer = leaf.querySelector<HTMLElement>('[data-testid="pane-dim"]');
      expect(layer!.style.pointerEvents).toBe("none");
    }
  });

  it("renders_no_layer_over_any_pane_while_the_preference_is_off", async () => {
    const { container } = await mountApp();
    const first = useWorkspace.getState().tabs[0]!.activePaneId!;
    const second = await split("/split");

    // Off is the default, so this is the state a workspace opens in: nothing at all
    // between the user and either terminal, not a transparent layer over both.
    expect(useWorkspace.getState().appearance.inactivePaneDim).toBe(0);
    expect(dimLayer(container, first)).toBeNull();
    expect(dimLayer(container, second)).toBeNull();

    // And switching it off again takes the layers away rather than leaving them
    // hanging at zero.
    await setDim(DIM);
    expect(dimLayer(container, first)).not.toBeNull();
    await setDim(0);
    expect(dimLayer(container, first)).toBeNull();
    expect(dimLayer(container, second)).toBeNull();
  });

  it("is_turned_on_by_the_settings_control_and_by_nothing_else", async () => {
    // The control and the layer are one feature, and the failure worth catching is the
    // half-built one: a slider that moves, persists, and dims nothing.
    const { container } = await mountApp();
    const first = useWorkspace.getState().tabs[0]!.activePaneId!;
    await split("/split");
    await act(async () => useWorkspace.getState().setSurface("settings"));

    // Waited for, because Settings is fetched when it is opened.
    // The first fetch of the chunk outlasts waitFor's one second on a loaded machine.
    await waitFor(
      () => expect(container.querySelector('[data-testid="inactive-pane-dim"]')).not.toBeNull(),
      { timeout: 30_000 },
    );
    const slider = container.querySelector<HTMLInputElement>(
      '[data-testid="inactive-pane-dim"]',
    );
    expect(slider, "Settings has no dim control").not.toBeNull();
    // The control cannot offer a value the pane would clamp away; both read the same
    // constant, and this is what says so.
    expect(slider!.max).toBe(String(MAX_INACTIVE_PANE_DIM));
    expect(slider!.value).toBe("0");

    await act(async () => {
      fireEvent.change(slider!, { target: { value: String(DIM) } });
    });

    expect(useWorkspace.getState().appearance.inactivePaneDim).toBe(DIM);
    expect(dimOf(container, first)).toBe(DIM);
  });

  it("refuses_to_paint_a_pane_out_when_the_stored_value_is_past_the_maximum", async () => {
    const { container } = await mountApp();
    const first = useWorkspace.getState().tabs[0]!.activePaneId!;
    await split("/split");

    // Not a value the slider can produce. It is the value a settings row written by a
    // future build — or edited by hand — can hold, and 0.95 would leave a pane showing
    // nothing at all with no visible way back.
    await setDim(0.95);

    expect(dimOf(container, first)).toBe(MAX_INACTIVE_PANE_DIM);
  });
});
