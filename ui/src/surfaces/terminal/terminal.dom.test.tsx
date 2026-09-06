/**
 * @vitest-environment jsdom
 *
 * Terminal is three columns, and the middle one is the well.
 *
 * The claims here are about the arrangement rather than about anything inside it: that
 * Threads and the dock stand either side of the panes, that the composer is between the
 * well and the status bar rather than on another surface, that each side column closes and
 * that closing it is remembered, and that the control which closes one is still on screen
 * once it has.
 *
 * The well's own interior is untouched by this task and is phase 2d's; what is asserted
 * about it here is only that it is still in the middle.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../../app.harness";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  resetWorkspace();
  vi.restoreAllMocks();
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
});

afterEach(cleanup);

/** The three columns and the well, in the order the document holds them. */
function columns(container: HTMLElement): string[] {
  return [
    ...container.querySelectorAll<HTMLElement>(
      '[data-testid="terminal-threads"], [data-testid="terminal-stack"], [data-testid="terminal-dock"]',
    ),
  ].map((el) => el.getAttribute("data-testid")!);
}

describe("the surface's three columns", () => {
  it("stands_threads_and_the_dock_either_side_of_the_well", async () => {
    const { container } = await mountApp();
    expect(columns(container)).toEqual([
      "terminal-threads",
      "terminal-stack",
      "terminal-dock",
    ]);
  });

  it("puts_the_composer_between_the_well_and_the_status_bar", async () => {
    const { container } = await mountApp();
    const order = [
      ...container.querySelectorAll<HTMLElement>(
        '[data-testid="terminal-stack"], [data-testid="composer"], [data-testid="statusbar"]',
      ),
    ].map((el) => el.getAttribute("data-testid"));
    // The composer belongs to the centre column rather than to the window: it sends to the
    // pane above it, and the bar under it describes that pane.
    expect(order).toEqual(["terminal-stack", "composer", "statusbar"]);
  });

  it("closes_a_side_column_and_leaves_the_control_that_reopens_it_on_screen", async () => {
    const { container, getByTestId } = await mountApp();
    expect(container.querySelector('[data-testid="terminal-threads"]')).not.toBeNull();

    fireEvent.click(getByTestId("terminal-threads-toggle"));

    // A control that vanishes with what it hides is a control nothing can bring back, so
    // the toggle sits on the edge rather than inside the column.
    expect(container.querySelector('[data-testid="terminal-threads"]')).toBeNull();
    expect(getByTestId("terminal-threads-toggle").getAttribute("aria-label")).toBe(
      "Show Threads",
    );

    fireEvent.click(getByTestId("terminal-threads-toggle"));
    expect(container.querySelector('[data-testid="terminal-threads"]')).not.toBeNull();
  });

  it("writes_a_closed_column_down_so_a_restart_opens_the_layout_that_was_left", async () => {
    const { getByTestId } = await mountApp();

    fireEvent.click(getByTestId("terminal-dock-toggle"));

    await waitFor(() =>
      expect(api.settingsSet).toHaveBeenCalledWith("terminalDockOpen", "false"),
    );
  });

  it("reads_only_the_two_values_it_writes_and_leaves_anything_else_alone", async () => {
    // `Boolean` on a stored string reads every value except the empty one as true, so a
    // row edited by hand would become a preference the user never expressed.
    vi.spyOn(api, "settingsGet").mockImplementation(async (key: string) =>
      key === "terminalThreadsOpen" ? "yes please" : null,
    );
    const { container } = await mountApp();
    await act(async () => {});
    expect(container.querySelector('[data-testid="terminal-threads"]')).not.toBeNull();
  });

  it("keeps_the_panes_mounted_while_another_surface_is_in_front", async () => {
    // The reason this surface is hidden rather than unmounted: a `TerminalPane`'s cleanup
    // closes its PTY, so a tab rendered only while selected loses its shell the moment you
    // look at something else.
    const { container } = await mountApp();
    act(() => useWorkspace.getState().setSurface("ledger"));
    expect(container.querySelector('[data-testid="terminal-stack"]')).not.toBeNull();
  });
});
