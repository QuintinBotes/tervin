/**
 * @vitest-environment jsdom
 *
 * Port forwards, the SFTP note, and the history link in the Connections panel.
 *
 * Three claims, each scoped to what this surface can honestly say:
 *
 * - A host's declared forwards are listed in the config's own words, with one
 *   control for the stanza — because `ssh -N <alias>` opens every declared forward
 *   on one connection, and per-line switches would claim a selectivity the
 *   invocation does not have. The state beside the control comes from the status
 *   answer alone, never from the click: the backend's `try_wait` is the only thing
 *   that may call a process running, and its exit is shown in ssh's own words.
 *
 * - The SFTP sentence is the backend's `CapabilityLevel::Partial` note shown
 *   verbatim — the honesty rule forbids summarising it into a promise, and the
 *   Rust unit test pins what the sentence says while this one pins that the panel
 *   does not reword it.
 *
 * - The history link lands on History pre-filtered to the host, and is drawn only
 *   for hosts History's own vocabulary names — a link that opened a host-filtered
 *   list with nothing under it would read as History being broken.
 *
 * The api module is spied rather than `__TAURI_INTERNALS__` installed: the
 * wrapper-to-wire join for the host filter is already held by
 * `history.host.dom.test.tsx`, and what is under test here is which host crosses
 * the surfaces, not how it crosses the boundary. The real `ssh` against a real
 * sshd is `crates/session-manager/tests/real_ssh.rs`.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { ConnectionsPanel } from "./ConnectionsPanel";
import { HistorySurface } from "./HistorySurface";

beforeAll(() => {
  // jsdom implements neither, and the surfaces under test call both.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

/** The note exactly as `connection_profiles::sftp_capability` declares it. */
const SFTP_NOTE =
  "Tervin launches your own ssh and does not transfer files; use sftp or scp, which obey the same config.";

/** One SSH host as `Connections::discover` returns it, forwards included. */
function host(over: Partial<api.SshHostInfo> = {}): api.SshHostInfo {
  return {
    alias: "prod",
    hostname: "prod.example.com",
    user: "deploy",
    port: 22,
    identity_file: null,
    proxy_jump: null,
    proxy_command: null,
    forward_agent: null,
    request_tty: null,
    source_file: "~/.ssh/config",
    is_pattern: false,
    local_forwards: ["8080 localhost:80"],
    remote_forwards: ["9090 localhost:3000"],
    dynamic_forwards: ["1080"],
    ...over,
  };
}

beforeEach(() => {
  vi.spyOn(api, "sshKeyStatus").mockResolvedValue([]);
  vi.spyOn(api, "connectionProfiles").mockResolvedValue({ profiles: [], unreadable: [] });
  vi.spyOn(api, "sftpCapability").mockResolvedValue({ level: "partial", note: SFTP_NOTE });
  vi.spyOn(api, "blockHostsAll").mockResolvedValue([]);
  vi.spyOn(api, "blockTagsAll").mockResolvedValue([]);
  vi.spyOn(api, "sshForwardsStatus").mockResolvedValue([]);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);

  useWorkspace.setState({
    surface: "terminal",
    historyHost: null,
    tabs: [],
    panes: {},
    blocks: [],
    runningBlocks: {},
    notices: [],
    connections: {
      shells: [],
      ssh_hosts: [host(), host({ alias: "bare", hostname: "bare.example.com", local_forwards: [], remote_forwards: [], dynamic_forwards: [] })],
      ssh_warnings: [],
      multiplexers: [],
      serial: [],
      wsl: [],
      tmux_control_mode: { level: "unknown" },
      zellij: { level: "unknown" },
    },
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a host's declared forwards", () => {
  it("are_listed_in_the_configs_own_words_with_one_control_for_the_stanza", async () => {
    const { container } = render(<ConnectionsPanel />);
    const block = await screen.findByTestId("forwards-prod");

    // The config's own keywords and specs, so the line on screen is the line in
    // the file — no paraphrase to resolve when a port is not answering.
    expect(block.textContent).toContain("LocalForward 8080 localhost:80");
    expect(block.textContent).toContain("RemoteForward 9090 localhost:3000");
    expect(block.textContent).toContain("DynamicForward 1080");

    const start = [...block.querySelectorAll("button")].find(
      (b) => b.textContent === "Start forwards",
    );
    expect(start, "the stanza's one start control").toBeDefined();
    // The command that will run, stated before it runs.
    expect(start!.title).toBe("Runs: ssh -N -o ExitOnForwardFailure=yes prod");

    // A stanza declaring no forwards gets no block — nothing here is invented.
    expect(container.querySelector('[data-testid="forwards-bare"]')).toBeNull();
  });

  it("show_the_state_the_process_reported_never_the_click", async () => {
    // The panel mounts onto a forward that already died: the exit and ssh's own
    // words come from the status answer, before anything is pressed.
    vi.mocked(api.sshForwardsStatus).mockResolvedValue([
      {
        alias: "prod",
        state: {
          state: "exited",
          detail: "exited (exit status: 255): Permission denied (publickey).",
        },
      },
    ]);
    vi.spyOn(api, "sshForwardStart").mockResolvedValue({
      alias: "prod",
      state: { state: "running", pid: 4242 },
    });
    const stop = vi.spyOn(api, "sshForwardStop").mockResolvedValue({
      alias: "prod",
      state: { state: "exited", detail: "stopped (signal: 9 (SIGKILL))" },
    });

    render(<ConnectionsPanel />);
    const block = await screen.findByTestId("forwards-prod");
    await waitFor(() =>
      expect(block.textContent).toContain("Permission denied (publickey)."),
    );

    // Starting swaps the row to what the backend observed — a pid, not a promise.
    fireEvent.click(
      [...block.querySelectorAll("button")].find((b) => b.textContent === "Start forwards")!,
    );
    await waitFor(() => expect(block.textContent).toContain("ssh is running (pid 4242)"));

    // Stopping asks the backend and re-reads the registry rather than editing the
    // row in place; with the child gone, the control is a start again.
    vi.mocked(api.sshForwardsStatus).mockResolvedValue([]);
    fireEvent.click([...block.querySelectorAll("button")].find((b) => b.textContent === "Stop")!);
    await waitFor(() => expect(stop).toHaveBeenCalledWith("prod"));
    await waitFor(() =>
      expect(
        [...block.querySelectorAll("button")].some((b) => b.textContent === "Start forwards"),
      ).toBe(true),
    );
  });
});

describe("the SFTP declaration", () => {
  it("is_the_backends_partial_note_shown_verbatim", async () => {
    const { container } = render(<ConnectionsPanel />);
    // Verbatim, in the SSH group's own hint: the sentence is a CapabilityLevel
    // note the type will not let exist empty, and the panel must not reword it.
    await waitFor(() => expect(container.textContent).toContain(SFTP_NOTE));
  });
});

describe("the history link on a host row", () => {
  it("lands_on_history_prefiltered_on_the_name_blocks_were_recorded_under", async () => {
    // Recorded under the HostName, not the alias — a Block's host is whatever the
    // far side's OSC 7 reported, and the link must carry the name History can act
    // on rather than the stanza's nickname for it.
    vi.mocked(api.blockHostsAll).mockResolvedValue(["prod.example.com", "local"]);

    render(<ConnectionsPanel />);
    const link = await screen.findByTitle("Commands recorded on prod.example.com, in History");
    fireEvent.click(link);

    // The click is a cross-navigation: the surface switches and the host rides
    // across in the store the way `reviewFile` does.
    expect(useWorkspace.getState().surface).toBe("history");
    expect(useWorkspace.getState().historyHost).toBe("prod.example.com");
    cleanup();

    // History mounts filtered to that host, and consumes the handoff so a later
    // visit arrives unfiltered.
    render(<HistorySurface narrow={false} />);
    await waitFor(() => {
      const filters = vi.mocked(api.blocksQuery).mock.calls.map(([filter]) => filter);
      expect(filters.some((filter) => filter?.host === "prod.example.com")).toBe(true);
    });
    expect(useWorkspace.getState().historyHost).toBeNull();
  });

  it("moves_the_filter_of_a_history_surface_that_is_already_on_screen", async () => {
    // The overlay layers over any surface, History included, so this is the ordinary
    // way the link is pressed rather than an edge: History mounted, ⇧⌘O over it, click.
    // A handoff read only at mount made both halves no-ops — the overlay closed, the
    // filter did not move — and left the host in the store for whichever later mount
    // picked it up, which is a filter nobody chose on a visit nobody connected it to.
    vi.mocked(api.blockHostsAll).mockResolvedValue(["prod.example.com", "local"]);
    useWorkspace.setState({ surface: "history" });

    render(<HistorySurface narrow={false} />);
    // Mounted and settled on no host: the claim below is the filter *moving*, which a
    // surface that arrived filtered could not demonstrate.
    await waitFor(() => expect(vi.mocked(api.blocksQuery).mock.calls.length).toBeGreaterThan(0));
    const before = vi.mocked(api.blocksQuery).mock.calls.length;
    expect(
      vi.mocked(api.blocksQuery).mock.calls.every(([filter]) => !filter?.host),
    ).toBe(true);

    render(<ConnectionsPanel />);
    fireEvent.click(await screen.findByTitle("Commands recorded on prod.example.com, in History"));

    await waitFor(() => {
      const later = vi.mocked(api.blocksQuery).mock.calls.slice(before);
      expect(later.some(([filter]) => filter?.host === "prod.example.com")).toBe(true);
    });
    // Taken rather than left behind, so no later mount inherits it.
    expect(useWorkspace.getState().historyHost).toBeNull();
  });

  it("is_absent_for_a_host_no_block_names", async () => {
    vi.mocked(api.blockHostsAll).mockResolvedValue(["local"]);

    render(<ConnectionsPanel />);
    await screen.findByTestId("forwards-prod");
    // Absent on KeyChip's principle: the control appears when it has something to
    // show, and a link to an empty host-filtered list would read as History broken.
    expect(screen.queryByTitle(/Commands recorded on/)).toBeNull();
  });
});
