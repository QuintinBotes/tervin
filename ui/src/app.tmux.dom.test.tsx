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
import { dispatchAction, requestCloseTabs } from "./App";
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

it("a_pane_whose_size_is_another_clients_says_so_in_its_header_and_draws_tmuxs_grid", async () => {
  const { view } = await attached();
  expect(view.queryByTestId("pane-head-tmux-size")).toBeNull();
  const tell = (window: { held?: [number, number]; shared?: boolean }) =>
    act(async () => {
      const pane = { paneId: "pane_0", tmuxId: "%0", window: "@0", active: true, left: 0, top: 0, path: "/" };
      useWorkspace.getState().handleTmuxCcEvent({
        kind: "arranged",
        connectionId: "cc_1",
        session: "work",
        windows: [{ id: "@0", name: "sh", active: true, layout: { type: "leaf", paneId: "pane_0" }, ...window }],
        panes: [{ ...pane, width: 70, height: 15 }],
      });
    });
  await tell({ held: [70, 15] });
  const head = view.getByTestId("pane-head-tmux-size");
  expect(head.textContent).toBe("70×15, set by tmux");
  expect(head.title).toContain("makes it no smaller for anybody else");
  await tell({ shared: true });
  expect(view.getByTestId("pane-head-tmux-size").textContent).toBe(t("tmux.shared"));
  await tell({});
  expect(view.queryByTestId("pane-head-tmux-size")).toBeNull();
});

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

it("closing_several_tabs_with_a_tmux_one_among_them_says_so_and_ends_it_in_tmux", async () => {
  const { run, view } = await attached();
  const tmux = useWorkspace.getState().activeTabId!;
  await act(async () => void useWorkspace.getState().addTab());
  const local = useWorkspace.getState().activeTabId!;
  expect(local).not.toBe(tmux);

  await act(async () => requestCloseTabs([local, tmux]));
  expect(view.getByRole("dialog").textContent).toContain(t("app.tabClose.endsInTmux"));
  await act(async () => void fireEvent.click(view.getByTestId("close-confirm")));
  expect(run.mock.calls).toEqual([["pane_0", { do: "killWindow", window: "@0" }]]);
  const left = useWorkspace.getState().tabs.map((tab) => tab.id);
  expect(left).not.toContain(local);
  expect(left).not.toContain(tmux);
});
