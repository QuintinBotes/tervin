/**
 * @vitest-environment jsdom
 *
 * Tailscale's machines in Connections (#1012). What is read of the program's answer is proven in
 * `crates/session-manager/src/tailscale.rs`; here, that nothing asks before a press.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { ConnectionsPanel } from "./ConnectionsPanel";

beforeEach(() => {
  useWorkspace.setState({
    tabs: [],
    panes: {},
    connections: {
      shells: [],
      ssh_hosts: [],
      ssh_warnings: [],
      multiplexers: [],
      wsl: [],
      tmux_control_mode: { level: "unknown" },
    },
  });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("asks_tailscale_on_a_press_only_and_opens_a_machine_over_ssh", async () => {
  const ask = vi.spyOn(api, "tailscaleMachines").mockResolvedValue({
    machines: [
      { address: "build.example.ts.net", online: true },
      { address: "100.64.0.4", online: null },
    ],
    unreadable: 1,
  });
  const openConnection = vi.fn(async () => {});
  useWorkspace.setState({ openConnection });
  render(<ConnectionsPanel />);
  expect(ask).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("List machines"));
  fireEvent.click(await screen.findByText("build.example.ts.net"));
  expect(openConnection).toHaveBeenCalledWith({ kind: "ssh", alias: "build.example.ts.net" }, "build.example.ts.net");
  expect(screen.getByText("Tailscale says: online")).toBeDefined();
  expect(screen.getByText("Tailscale did not say whether it is online")).toBeDefined();
  expect(screen.getByText(/could not be read: 1/)).toBeDefined();
});

it("draws_the_reason_there_is_no_list_and_no_empty_one", async () => {
  vi.spyOn(api, "tailscaleMachines").mockRejectedValue({ code: "tailscale", message: "Tailscale is signed out on this Mac." });
  render(<ConnectionsPanel />);
  fireEvent.click(screen.getByText("List machines"));
  expect((await screen.findByRole("alert")).textContent).toBe("Tailscale is signed out on this Mac.");
  expect(screen.queryByText(/knows no other machine/)).toBeNull();
});
