/**
 * @vitest-environment jsdom
 *
 * New tab and close, pressed in a tab that is a tmux window (#967).
 *
 * Closing such a pane ends what runs in it, in tmux, so the close question comes before the act and
 * the act is sent only by the answer.
 */

import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent } from "@testing-library/react";
import * as api from "./lib/api";
import { dispatchAction } from "./App";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { t } from "./lib/strings";
import { useWorkspace } from "./lib/store";

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});
beforeEach(resetWorkspace);
afterEach(cleanup);

/** One tmux window holding one pane, attached to and followed. */
async function attached() {
  const run = vi.spyOn(api, "tmuxCcRun").mockResolvedValue(null);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "tmuxCcOpenPane").mockResolvedValue(undefined);
  const view = await mountApp();
  await act(async () => {
    useWorkspace.getState().attachTmuxAsTabs({
      connectionId: "cc_1",
      session: "work",
      windows: [
        { id: "@0", name: "sh", active: true, layout: { type: "leaf", paneId: "pane_0" } },
      ],
      panes: [
        {
          paneId: "pane_0",
          tmuxId: "%0",
          window: "@0",
          active: true,
          width: 80,
          height: 24,
          left: 0,
          top: 0,
          path: "/tmp",
        },
      ],
    });
  });
  return { run, view };
}

it("new_tab_in_a_tmux_tab_is_a_tmux_window_and_no_local_shell", async () => {
  const { run } = await attached();
  const before = useWorkspace.getState().tabs.length;
  await act(async () => void dispatchAction("tab.new", "pane_0", undefined, false));
  expect(run.mock.calls).toEqual([["pane_0", { do: "newWindow" }]]);
  expect(useWorkspace.getState().tabs).toHaveLength(before);
});

for (const [action, sent] of [
  ["pane.close", { do: "killPane" }],
  ["tab.close", { do: "killWindow", window: "@0" }],
] as const) {
  it(`${action}_in_a_tmux_tab_asks_first_and_only_the_answer_ends_it_in_tmux`, async () => {
    const { run, view } = await attached();
    await act(async () => void dispatchAction(action, "pane_0", undefined, false));
    expect(run).not.toHaveBeenCalled();
    expect(view.getByRole("dialog").textContent).toContain(t("app.tabClose.endsInTmux"));

    // tmux has not answered, and the question is not there to be answered again.
    run.mockReturnValue(new Promise(() => {}));
    await act(async () => void fireEvent.click(view.getByTestId("close-confirm")));
    expect(run.mock.calls).toEqual([["pane_0", sent]]);
    expect(view.queryByRole("dialog")).toBeNull();
  });
}
