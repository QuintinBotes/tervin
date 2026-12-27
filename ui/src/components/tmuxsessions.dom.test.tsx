/**
 * @vitest-environment jsdom
 *
 * Starting a tmux session here, and attaching one on a host, from Connections (#967). That tmux
 * does it is `tervin-app/tests/tmux_follow.rs`.
 */

import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { HostTmuxAttached, HostTmuxSessions, NewTmuxSession } from "./TmuxSessions";

const grid = () => ({ cols: 100, rows: 30 });
const attached = (session: string): api.TmuxCcAttached => ({
  connectionId: `cc_${session}`,
  session,
  windows: [{ id: "@0", name: "sh", active: true, layout: { type: "leaf", paneId: `p_${session}` } }],
  panes: [
    { paneId: `p_${session}`, tmuxId: "%0", window: "@0", active: true, width: 80, height: 24, left: 0, top: 0, path: "/srv" },
  ],
});

beforeEach(() => {
  useWorkspace.setState({ tabs: [], panes: {}, activeTabId: null, tmuxConnections: {}, notices: [] });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("a_session_is_started_in_the_folder_in_use_and_a_refusal_keeps_the_name_to_change", async () => {
  const attach = vi
    .spyOn(api, "tmuxCcAttach")
    .mockRejectedValueOnce({ code: "tmux_cc_attach", message: "tmux refused: duplicate session: work" });
  const onOpened = vi.fn();
  const ui = render(<NewTmuxSession grid={grid} onOpened={onOpened} />);
  const name = ui.getByRole("textbox") as HTMLInputElement;
  fireEvent.change(name, { target: { value: " work " } });
  fireEvent.click(ui.getByRole("button"));
  await waitFor(() => expect(ui.getByRole("alert").textContent).toMatch(/duplicate session/));
  expect(name.value).toBe(" work ");
  expect(onOpened).not.toHaveBeenCalled();

  attach.mockResolvedValueOnce(attached("work2"));
  fireEvent.change(name, { target: { value: "work2" } });
  fireEvent.keyDown(name, { key: "Enter" });
  await waitFor(() => expect(onOpened).toHaveBeenCalledOnce());
  expect(attach).toHaveBeenLastCalledWith("work2", 100, 30, { createIn: expect.any(String) });
  expect(useWorkspace.getState().tabs).toHaveLength(1);
});

it("a_host_is_asked_only_on_the_press_and_the_session_picked_is_drawn_as_that_hosts", async () => {
  const ask = vi
    .spyOn(api, "tmuxHostSessions")
    .mockResolvedValue([
      { name: "deploy", windows: 2, attached: true, ours: false },
      { name: "tervin-0123456789ab", windows: 1, attached: false, ours: true },
    ]);
  const attach = vi.spyOn(api, "tmuxCcAttach").mockResolvedValue(attached("deploy"));
  const ui = render(<HostTmuxSessions alias="box" grid={grid} onOpened={vi.fn()} onClose={vi.fn()} />);
  expect(ask).not.toHaveBeenCalled();
  fireEvent.click(ui.getByRole("button", { name: "Ask box" }));
  fireEvent.click(await ui.findByRole("button", { name: "Attach as tabs" }));
  await waitFor(() => expect(attach).toHaveBeenCalledWith("deploy", 100, 30, { host: "box" }));
  await waitFor(() =>
    expect(useWorkspace.getState().panes["p_deploy"]).toMatchObject({ remote: true, sshProfile: "box" }),
  );

  // It is let go of from here, which is where the close question sends a person.
  const detach = vi.spyOn(api, "tmuxCcDetach").mockResolvedValue(undefined);
  const held = render(<HostTmuxAttached />);
  expect(held.getByTestId("tmux-host-attached").textContent).toContain("deploy on box");
  fireEvent.click(held.getByRole("button", { name: "Detach" }));
  expect(detach).toHaveBeenCalledWith("cc_deploy");
  expect(ui.queryByRole("button", { name: "Attach as tabs" })).toBeNull();
});

it("a_host_with_no_sessions_and_one_that_was_not_reached_are_two_sentences", async () => {
  const ask = vi.spyOn(api, "tmuxHostSessions").mockResolvedValueOnce([]);
  const ui = render(<HostTmuxSessions alias="box" grid={grid} onOpened={vi.fn()} onClose={vi.fn()} />);
  fireEvent.click(ui.getByRole("button", { name: "Ask box" }));
  await ui.findByText("tmux on box has no sessions.");
  ask.mockRejectedValueOnce({ code: "host_unreached", message: "Tervin could not reach box: timed out." });
  fireEvent.click(ui.getByRole("button", { name: "Ask box" }));
  expect((await ui.findByRole("alert")).textContent).toMatch(/could not reach box/);
  expect(ui.queryByText("tmux on box has no sessions.")).toBeNull();
});
