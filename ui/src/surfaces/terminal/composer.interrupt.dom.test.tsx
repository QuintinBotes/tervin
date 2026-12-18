/**
 * @vitest-environment jsdom
 *
 * Escape interrupts the turn from the native composer (spec 048 T052), and nowhere else.
 *
 * The design's composer reads "esc to interrupt". In the native mode Escape is free in a
 * text box, so it is `agent.interrupt`; in `vim` mode it is how a person leaves insert mode
 * and in `emacs` it is a meta prefix, so there it does nothing of Tervin's and the hint names
 * ⌘. instead. A terminal pane is not the composer: Escape there is the program's.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render } from "@testing-library/react";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../../lib/store";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace } from "../../app.harness";
import { formatChord } from "../../lib/keymap";
import { Composer } from "./Composer";

function capabilities(interrupt: string): api.Capabilities {
  return {
    tier: "structured",
    multi_turn: { level: "supported" },
    concurrent_turns: { level: "supported" },
    interrupt: { level: interrupt },
  } as unknown as api.Capabilities;
}

/** A Thread mid-turn whose runtime declares it can be interrupted. */
function workingThread(interrupt = "supported"): ThreadView {
  return {
    id: "thr_esc",
    profileId: "p_esc",
    runtimeId: "claude-code",
    title: "rename the parser",
    state: "executing",
    events: [],
    capabilities: capabilities(interrupt),
    permissions: null,
    paneId: null,
    info: {
      thread_id: "thr_esc",
      running: true,
      accepts_input: true,
      turn_active: true,
      capabilities: capabilities(interrupt),
      metadata: { hook_runs: [], modes: [] },
    } as unknown as api.ThreadInfo,
  } as ThreadView;
}

function press(box: HTMLElement): boolean {
  const event = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true });
  act(() => {
    box.dispatchEvent(event);
  });
  return event.defaultPrevented;
}

beforeAll(installBrowserGaps);
afterEach(cleanup);

describe("Escape in the composer", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(api, "threadInfo").mockResolvedValue(workingThread().info!);
    useWorkspace.setState({
      threads: { thr_esc: workingThread() },
      activeThreadId: "thr_esc",
      appearance: DEFAULT_APPEARANCE,
      notices: [],
      pendingApprovals: [],
    });
  });

  it("escape_interrupts_from_the_native_composer_and_reaches_vim_mode_untouched", () => {
    const interrupt = vi.spyOn(api, "threadInterrupt").mockResolvedValue(undefined as never);
    const { getByTestId, unmount } = render(<Composer />);

    // The line says what the key does before anybody presses it.
    expect(getByTestId("composer-interrupt-hint").textContent).toBe(`${formatChord("escape")} to interrupt`);
    expect(press(getByTestId("composer-box"))).toBe(true);
    expect(interrupt).toHaveBeenCalledWith("thr_esc");
    unmount();

    // In vim mode Escape leaves insert mode: Tervin takes nothing, and the hint names the
    // chord that does interrupt.
    interrupt.mockClear();
    act(() => useWorkspace.getState().setAppearance({ composerMode: "vim" }));
    const vim = render(<Composer />);
    expect(vim.getByTestId("composer-interrupt-hint").textContent).toBe(`${formatChord("mod+.")} to interrupt`);
    expect(press(vim.getByTestId("composer-box"))).toBe(false);
    expect(interrupt).not.toHaveBeenCalled();
  });

  it("escape_promises_nothing_where_the_runtime_cannot_interrupt", () => {
    const interrupt = vi.spyOn(api, "threadInterrupt").mockResolvedValue(undefined as never);
    act(() => useWorkspace.setState({ threads: { thr_esc: workingThread("unknown") } }));
    const { getByTestId, queryByTestId } = render(<Composer />);
    expect(queryByTestId("composer-interrupt-hint")).toBeNull();
    expect(press(getByTestId("composer-box"))).toBe(false);
    expect(interrupt).not.toHaveBeenCalled();
  });
});

describe("Escape in a terminal pane", () => {
  beforeEach(resetWorkspace);

  it("escape_in_a_terminal_pane_reaches_the_program", async () => {
    const interrupt = vi.spyOn(api, "threadInterrupt").mockResolvedValue(undefined as never);
    const { container } = await mountApp();
    act(() => useWorkspace.setState({ threads: { thr_esc: workingThread() }, activeThreadId: "thr_esc" }));
    const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
    expect(input, "no pane rendered").not.toBeNull();
    expect(pressKey(input!, "Escape").reachedTarget).toBe(true);
    expect(interrupt).not.toHaveBeenCalled();
  });
});
