/**
 * @vitest-environment jsdom
 *
 * Tailscale's machines and Open with mosh in Connections (#1012). What is read of the program's answer is proven in
 * `crates/session-manager/src/tailscale.rs`; here, that nothing asks before a press.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { ConnectionsPanel } from "./ConnectionsPanel";

const { openConnection: real } = useWorkspace.getState();

beforeEach(() => {
  useWorkspace.setState({
    openConnection: real,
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
      { address: "build.example.ts.net", ip: "100.64.0.3", online: true },
      { address: "100.64.0.4", ip: null, online: null },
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
  // The panel is dim until the first has opened.
  const byAddress = screen.getByText<HTMLButtonElement>("Open by address");
  await vi.waitFor(() => expect(byAddress.disabled).toBe(false));
  fireEvent.click(byAddress);
  expect(openConnection).toHaveBeenLastCalledWith({ kind: "ssh", alias: "100.64.0.3" }, "build.example.ts.net");
  expect(screen.getByText("Tailscale says: online")).toBeDefined();
  expect(screen.getByText("Tailscale did not say whether it is online")).toBeDefined();
  expect(screen.getByText(/could not be read: 1/)).toBeDefined();
});

it("does_not_call_a_tailnet_empty_when_what_is_on_it_could_not_be_read", async () => {
  vi.spyOn(api, "tailscaleMachines").mockResolvedValue({ machines: [], unreadable: 1 });
  render(<ConnectionsPanel />);
  fireEvent.click(screen.getByText("List machines"));
  expect(await screen.findByText(/could not be read: 1/)).toBeDefined();
  expect(screen.queryByText(/knows no other machine/)).toBeNull();
});

it("draws_the_reason_there_is_no_list_and_no_empty_one", async () => {
  vi.spyOn(api, "tailscaleMachines").mockRejectedValue({ code: "tailscale", message: "Tailscale is signed out on this Mac." });
  render(<ConnectionsPanel />);
  fireEvent.click(screen.getByText("List machines"));
  expect((await screen.findByRole("alert")).textContent).toBe("Tailscale is signed out on this Mac.");
  expect(screen.queryByText(/knows no other machine/)).toBeNull();
});

it("offers_mosh_only_where_there_is_one_and_the_host_is_reached_directly_and_marks_its_pane_remote", async () => {
  const host = { hostname: null, user: null, port: null, identity_file: null, proxy_command: null, forward_agent: null, request_tty: null, source_file: null, is_pattern: false };
  const hosts = [
    { ...host, alias: "direct", proxy_jump: null },
    { ...host, alias: "behind", proxy_jump: "bastion" },
  ];
  const seen = useWorkspace.getState().connections!;
  useWorkspace.setState({ connections: { ...seen, ssh_hosts: hosts, mosh: { level: "unsupported", reason: "`mosh` is not installed." } } });
  const { rerender } = render(<ConnectionsPanel />);
  expect(screen.queryByText("Open with mosh")).toBeNull();
  expect(screen.getByText("`mosh` is not installed.")).toBeDefined();

  useWorkspace.setState({ connections: { ...seen, ssh_hosts: hosts, mosh: { level: "partial", note: "Tried with a stand-in." } } });
  rerender(<ConnectionsPanel />);
  const spec = vi.spyOn(api, "connectionLaunchSpec").mockResolvedValue({ program: "mosh", args: ["direct"], cwd: null, env: [], description: "" });
  fireEvent.click(screen.getByText("Open with mosh"));
  await vi.waitFor(() => expect(Object.values(useWorkspace.getState().panes)).toHaveLength(1));
  expect(spec).toHaveBeenCalledWith({ kind: "mosh", alias: "direct" });
  expect(Object.values(useWorkspace.getState().panes)[0]).toMatchObject({ program: "mosh", args: ["direct"], remote: true });
});
