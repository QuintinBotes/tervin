/**
 * @vitest-environment jsdom
 *
 * Terminal is three columns, and the middle one is the well.
 *
 * The claims here are about the arrangement rather than about anything inside it: that the
 * terminal opens on the well alone, that Threads and the dock stand either side of the panes
 * once opened, that the composer is under the well rather than on another surface, that each side column closes and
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
import { toggleTerminalColumn } from "./useTerminalSurface";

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
  it("the_terminal_opens_with_the_well_alone_and_both_columns_are_one_palette_row_away", async () => {
    // Spec 048 (T054): the design's terminal is the well alone, and with both columns open
    // at the default window the well holds 60 columns (`columns.test.ts`). Each column is a
    // row in the palette, and the band at rest is the tabs alone: no chevron until a column
    // is open to be closed.
    const { container, getByTestId, queryByTestId } = await mountApp();
    expect(columns(container)).toEqual(["terminal-stack"]);
    expect(queryByTestId("terminal-threads-toggle")).toBeNull();
    expect(queryByTestId("terminal-dock-toggle")).toBeNull();
    act(() => useWorkspace.getState().setPalette(true));
    const input = await waitFor(() => getByTestId("palette-input"));
    fireEvent.change(input, { target: { value: "Show the" } });
    const rows = await waitFor(() => {
      const text = document.body.textContent ?? "";
      if (!text.includes("Show the Threads column")) throw new Error("the palette has no Threads row");
      return text;
    });
    expect(rows).toContain("Show the agent graph dock");
  });

  it("stands_threads_and_the_dock_either_side_of_the_well_once_opened", async () => {
    const { container } = await mountApp();
    act(() => toggleTerminalColumn("threads"));
    act(() => toggleTerminalColumn("dock"));
    expect(columns(container)).toEqual([
      "terminal-threads",
      "terminal-stack",
      "terminal-dock",
    ]);
  });

  it("puts_the_composer_under_the_well_and_nothing_under_the_composer", async () => {
    const { container } = await mountApp();
    const composer = container.querySelector<HTMLElement>('[data-testid="composer"]')!;
    const stack = container.querySelector<HTMLElement>('[data-testid="terminal-stack"]')!;
    // The composer belongs to the centre column rather than to the window: it sends to the
    // pane above it. The status bar that stood under it went in spec 048's phase 3, each
    // field to the pane header it described, so the composer is the column's last child.
    expect(composer.parentElement!.contains(stack)).toBe(true);
    expect(stack.compareDocumentPosition(composer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(composer.parentElement!.lastElementChild).toBe(composer);
    expect(container.querySelector('[data-testid="statusbar"]')).toBeNull();
  });

  it("closes_a_side_column_from_its_chevron_and_the_palette_route_brings_it_back", async () => {
    const { container, getByTestId, queryByTestId } = await mountApp();
    act(() => toggleTerminalColumn("threads"));
    expect(container.querySelector('[data-testid="terminal-threads"]')).not.toBeNull();
    // Open, the column has a chevron in the band that closes it, outside the column.
    expect(getByTestId("terminal-threads-toggle").getAttribute("aria-label")).toBe("Hide Threads");

    fireEvent.click(getByTestId("terminal-threads-toggle"));
    expect(container.querySelector('[data-testid="terminal-threads"]')).toBeNull();
    expect(queryByTestId("terminal-threads-toggle")).toBeNull();

    // The route back is the palette row, which runs the same toggle.
    act(() => toggleTerminalColumn("threads"));
    expect(container.querySelector('[data-testid="terminal-threads"]')).not.toBeNull();
  });

  it("writes_a_column_s_state_down_so_a_restart_opens_the_layout_that_was_left", async () => {
    const { getByTestId } = await mountApp();

    act(() => toggleTerminalColumn("dock"));
    await waitFor(() =>
      expect(api.settingsSet).toHaveBeenCalledWith("terminalDockOpen", "true"),
    );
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
    // The default stands, which is closed since spec 048 (T054).
    expect(container.querySelector('[data-testid="terminal-threads"]')).toBeNull();
  });

  it("keeps_the_panes_mounted_while_another_surface_is_in_front", async () => {
    // The reason this surface is hidden rather than unmounted: a `TerminalPane`'s cleanup
    // closes its PTY, so a tab rendered only while selected loses its shell the moment you
    // look at something else.
    const { container } = await mountApp();
    act(() => useWorkspace.getState().setSurface("history"));
    expect(container.querySelector('[data-testid="terminal-stack"]')).not.toBeNull();
  });

  it("draws_no_pane_for_a_tab_that_has_never_been_on_screen_and_draws_one_the_moment_it_is", async () => {
    // The other half of the rule above, and the half that misled a reader of the real
    // window. Mounting a `TerminalPane` opens a PTY, so a tab nobody has looked at has no
    // pane in the document at all: `everShown` in `TerminalSurface` is what holds that.
    //
    // It mattered most while every window opened on Board: after a restart the panes were
    // in the store and none of them was in the document until somebody pressed ⌘1, and
    // `persistence.e2e.ts` counted panes before it did, read zero, and reported "the
    // restored session opened no panes" about a restore that had worked. A launch opens on
    // the Terminal now, and the rule is unchanged for a window that is anywhere else.
    //
    // Board rather than the harness's terminal default, because a surface that is not the
    // Terminal is the whole of what this is about.
    act(() => useWorkspace.setState({ surface: "board" }));
    const { container } = await mountApp();
    expect(useWorkspace.getState().tabs.length).toBeGreaterThan(0);
    expect(container.querySelector("[data-pane]")).toBeNull();

    act(() => useWorkspace.getState().setSurface("terminal"));
    await act(async () => {});
    expect(container.querySelector("[data-pane]")).not.toBeNull();
  });
});
