/**
 * @vitest-environment jsdom
 *
 * Shells that stay on a host, in Connections (spec 057, slice 1).
 *
 * What the host is sent, and what it answers, is proven against a real `sshd` and `tmux` in
 * `crates/tervin-app/tests/kept_shell.rs`. Here only the Tauri boundary is stubbed, and the claim
 * is about what a person reads before a press and what each press asks for.
 */

import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { ConnectionsPanel } from "./ConnectionsPanel";
import { StashesView } from "../surfaces/review/GitViews";
import { HostNote } from "./HostNote";

const SHEET: api.RemoteShellSheet = {
  alias: "build-box",
  folder: "/srv/app",
  session: "tervin-0123456789ab",
  resolved: "you@10.0.0.4 port 22",
  hostKeys: ["SHA256:abc ED25519"],
  commandLine: "'sh' '-s'",
  script: "tmux new-session -d -s tervin-0123456789ab",
  attachLine: "tmux -C attach-session -t tervin-0123456789ab",
  options: "-T -o ForwardAgent=no",
  crosses: ["What you type there, and nothing else of this Mac."],
};

const SHELL: api.RemoteShell = {
  alias: SHEET.alias,
  folder: SHEET.folder,
  session: SHEET.session,
  hostKey: "SHA256:abc",
  openedAt: "2026-12-26T14:00:00Z",
  lastHeardAt: "2026-12-26T14:02:00Z",
  missingAt: null,
};

function live(connectionId = "cc_1"): api.RemoteReconnected {
  return {
    heard: "live",
    report: "",
    attached: {
      connectionId,
      session: SHEET.session,
      windows: [{ id: "@0", name: "bash", active: true }],
      panes: [
        { paneId: `pane_${connectionId}`, tmuxId: "%0", window: "@0", active: true, width: 80, height: 24, left: 0, top: 0, path: "/srv/app" },
      ],
    },
  };
}

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  vi.spyOn(api, "sshKeyStatus").mockResolvedValue([]);
  vi.spyOn(api, "connectionProfiles").mockResolvedValue({ profiles: [], unreadable: [] });
  vi.spyOn(api, "workspaceList").mockResolvedValue([]);
  vi.spyOn(api, "remoteShells").mockResolvedValue([]);
  vi.spyOn(api, "remoteShellPreview").mockResolvedValue(SHEET);
  vi.spyOn(api, "remoteShellOpen").mockResolvedValue(live());
  vi.spyOn(api, "remoteShellReconnect").mockResolvedValue(live("cc_2"));
  vi.spyOn(api, "remoteShellEnd").mockResolvedValue("tmux on build-box ended it.");
  vi.spyOn(api, "remoteShellForget").mockResolvedValue(undefined);
  useWorkspace.setState({
    tabs: [],
    panes: {},
    activeTabId: null,
    tmuxConnections: {},
    reachingShells: [],
    notices: [],
    connections: {
      shells: [],
      ssh_hosts: [
        { alias: "build-box", hostname: null, user: null, port: null, identity_file: null, proxy_jump: null, proxy_command: null, forward_agent: null, request_tty: null, source_file: null, is_pattern: false },
      ],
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

async function shown() {
  render(<ConnectionsPanel />);
  fireEvent.click(screen.getByText("Open a shell that stays"));
  const folder = screen.getByLabelText("Folder on build-box");
  fireEvent.change(folder, { target: { value: "/srv/app" } });
  fireEvent.click(screen.getByText("Show what it does"));
  await screen.findByTestId("kept-shell-script");
  return folder;
}

it("open_is_offered_only_under_a_sheet_that_shows_all_of_it_and_sends_that_sheet", async () => {
  const folder = await shown();
  const sheet = screen.getByTestId("kept-shell-sheet").textContent!;
  for (const part of [SHEET.resolved, SHEET.commandLine, SHEET.script, SHEET.attachLine, SHEET.options, ...SHEET.hostKeys, ...SHEET.crosses]) {
    expect(sheet).toContain(part);
  }
  expect(sheet).toContain("you agree to this being put on build-box");
  expect(api.remoteShellOpen).not.toHaveBeenCalled();

  // Another folder is another sheet: the one read does not stand for it.
  fireEvent.change(folder, { target: { value: "/srv/other" } });
  expect(screen.queryByText("Open on build-box")).toBeNull();
  fireEvent.click(screen.getByText("Show what it does"));
  fireEvent.click(await screen.findByText("Open on build-box"));
  await waitFor(() => expect(useWorkspace.getState().panes["pane_cc_1"]).toBeTruthy());
  expect(vi.mocked(api.remoteShellOpen).mock.calls[0]![0]).toEqual(SHEET);
  expect(useWorkspace.getState().panes["pane_cc_1"]).toMatchObject({
    remote: true,
    sshProfile: "build-box",
    tmuxCc: { connectionId: "cc_1", kept: SHEET.session },
  });
});

it("a_refused_open_says_why_and_takes_the_sheet_away", async () => {
  vi.mocked(api.remoteShellOpen).mockRejectedValue({ code: "sheet_changed", message: "Read it again." });
  await shown();
  fireEvent.click(screen.getByText("Open on build-box"));
  expect((await screen.findByRole("alert")).textContent).toContain("Read it again.");
  expect(screen.queryByText("Open on build-box")).toBeNull();
  expect(useWorkspace.getState().panes).toEqual({});
});

it("an_open_tervin_heard_no_answer_to_is_listed_at_once", async () => {
  vi.mocked(api.remoteShellOpen).mockImplementation(async () => {
    vi.mocked(api.remoteShells).mockResolvedValue([{ ...SHELL, lastHeardAt: null }]);
    throw { code: "host_unsure", message: "It may be there." };
  });
  await shown();
  fireEvent.click(screen.getByText("Open on build-box"));
  const row = await screen.findByTestId("kept-shell");
  expect(row.textContent).toContain("could not confirm that it was made");
});

it("a_listed_shell_says_when_it_was_last_heard_and_nothing_is_reached_until_a_press", async () => {
  vi.mocked(api.remoteShells).mockResolvedValue([SHELL]);
  render(<ConnectionsPanel />);
  const row = await screen.findByTestId("kept-shell");
  expect(row.textContent).toContain("last heard");
  expect(row.textContent).toContain(`${SHELL.session} ${SHELL.hostKey}`);
  expect(row.textContent).not.toMatch(/exited|ended|finished|running/);
  expect(api.remoteShellReconnect).not.toHaveBeenCalled();
  fireEvent.click(within(row).getByText("Reconnect"));
  await waitFor(() => expect(useWorkspace.getState().panes["pane_cc_2"]).toBeTruthy());
  expect(vi.mocked(api.remoteShellReconnect).mock.calls).toEqual([[SHELL.session, 80, 24]]);
});

it("a_shell_that_is_gone_is_not_said_to_have_exited", async () => {
  vi.mocked(api.remoteShells).mockResolvedValue([{ ...SHELL, missingAt: "2026-12-26T15:00:00Z" }]);
  render(<ConnectionsPanel />);
  const row = await screen.findByTestId("kept-shell");
  expect(row.textContent).toContain("no longer on build-box");
  expect(row.textContent).toContain("no exit was observed");
});

it("ending_a_shell_takes_a_second_press_that_says_what_goes_with_it", async () => {
  vi.mocked(api.remoteShells).mockResolvedValue([SHELL]);
  render(<ConnectionsPanel />);
  fireEvent.click(await screen.findByText("End shell on build-box"));
  expect(api.remoteShellEnd).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("End it and what runs in it"));
  await waitFor(() => expect(api.remoteShellEnd).toHaveBeenCalledExactlyOnceWith(SHELL.session));
  await waitFor(() =>
    expect(JSON.stringify(useWorkspace.getState().notices)).toContain("tmux on build-box ended it."),
  );
});

it("files_git_and_review_say_they_show_this_mac_while_a_pane_on_a_host_has_focus", () => {
  const all = () => (
    <>
      <HostNote of="files" />
      <HostNote of="git" />
      <StashesView />
    </>
  );
  const { container, rerender } = render(all());
  expect(container.querySelector('[data-testid^="host-note"]')).toBeNull();
  useWorkspace.getState().attachTmuxAsTabs(live().attached!, "build-box", true);
  rerender(all());
  for (const of of ["files", "git", "review"]) {
    expect(screen.getByTestId(`host-note-${of}`).textContent).toMatch(/this Mac.*build-box|build-box.*here/);
  }
});
