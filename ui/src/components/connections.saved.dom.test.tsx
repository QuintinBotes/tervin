/**
 * @vitest-environment jsdom
 *
 * Named connections in the Connections panel.
 *
 * The claim the whole feature rests on is the identity between what a row previews
 * and what it opens: a saved connection carries the launch spec the host resolved,
 * the row renders that spec, and clicking it puts that same spec in a pane. A preview
 * built one way and a spawn built another is a command the user did not agree to,
 * arriving with their agreement attached.
 *
 * The second claim is the label. `~/.ssh/config` says `prod`; Tervin may say
 * "Production (eu-west)"; the command line still says `prod`, because that is the
 * name `ssh` looks up. Naming a host here changes nothing on disk.
 *
 * `connection_launch_spec` is stubbed here with the same shape `session_manager::resolve`
 * produces — cwd carried for a shell, dropped for ssh. That correspondence is not
 * assumed: `a_kind_that_says_it_honours_a_directory_passes_it_on` in `session-manager`
 * checks it against the real resolver for every kind there is.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { ConnectionsPanel } from "./ConnectionsPanel";

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

/** A saved connection as the host returns one: profile, resolved spec, and remoteness. */
function saved(over: Partial<api.ConnectionProfile> = {}): api.SavedConnection {
  const profile: api.ConnectionProfile = {
    id: "cp_1",
    label: "Production (eu-west)",
    kind: { kind: "ssh", alias: "prod" },
    cwd: null,
    ...over,
  };
  return {
    profile,
    spec: launch(profile.kind, profile.cwd ?? undefined),
    remote: profile.kind.kind === "ssh",
  };
}

/** What `session_manager::resolve` builds, in the two shapes these tests use. */
function launch(kind: api.SessionKind, cwd?: string): api.LaunchSpec {
  if (kind.kind === "ssh") {
    return {
      program: "ssh",
      args: ["-t", kind.alias],
      // Dropped on purpose: a local path does not exist on the other machine.
      cwd: null,
      env: [],
      description: `SSH to ${kind.alias}`,
    };
  }
  return {
    program: "/bin/zsh",
    args: ["-l"],
    cwd: cwd ?? null,
    env: [],
    description: "zsh (/bin/zsh)",
  };
}

beforeEach(() => {
  vi.spyOn(api, "sshKeyStatus").mockResolvedValue([]);
  vi.spyOn(api, "connectionProfiles").mockResolvedValue({ profiles: [], unreadable: [] });
  vi.spyOn(api, "connectionLaunchSpec").mockImplementation(async (kind, cwd) =>
    launch(kind, cwd),
  );

  useWorkspace.setState({
    tabs: [],
    panes: {},
    connections: {
      shells: [
        {
          id: "zsh",
          name: "zsh",
          program: "/bin/zsh",
          args: ["-l"],
          env: [],
          cwd: null,
          integration: { level: "observed", note: "Everything a Block is made of." },
        },
      ],
      ssh_hosts: [
        {
          alias: "prod",
          hostname: "10.0.0.4",
          user: "deploy",
          port: 22,
          identity_file: "~/.ssh/id_ed25519",
          proxy_jump: null,
          proxy_command: null,
          forward_agent: null,
          request_tty: null,
          source_file: "~/.ssh/config",
          is_pattern: false,
        },
      ],
      ssh_warnings: [],
      multiplexers: [],
      wsl: [],
      tmux_control_mode: { level: "unknown" },
    },
  });
});

afterEach(cleanup);

/** The button that names a connection, on the row whose title is `title`. */
function nameButtonFor(container: HTMLElement, title: string): HTMLButtonElement {
  const row = [...container.querySelectorAll('[data-testid="connection-row"]')].find((r) =>
    r.textContent?.includes(title),
  );
  if (!row) throw new Error(`no row for ${title}`);
  const button = [...row.querySelectorAll("button")].find((b) => b.textContent === "name");
  if (!button) throw new Error(`the ${title} row offers no way to name it`);
  return button as HTMLButtonElement;
}

describe("Saved connections", () => {
  it("opens_a_pane_running_exactly_the_command_the_row_previewed", async () => {
    vi.mocked(api.connectionProfiles).mockResolvedValue({
      profiles: [saved()],
      unreadable: [],
    });
    const { container } = render(<ConnectionsPanel />);
    await waitFor(() => expect(container.textContent).toContain("Production (eu-west)"));

    const row = [...container.querySelectorAll('[data-testid="connection-row"]')].find((r) =>
      r.textContent?.includes("Production (eu-west)"),
    )!;
    // Read off the screen rather than assumed: this is the string the user saw.
    const previewed = row.querySelector('[data-testid="connection-preview"]')?.textContent ?? "";
    expect(previewed).toBe("ssh -t prod");

    // The row's own control rather than the row element. `.list-row` is the container
    // and not the button: `Rename` and `Forget` are siblings of the control that opens
    // the connection, because a button may not contain a button. The open control is
    // the first of them, and it is the one carrying the name and the preview.
    fireEvent.click(row.querySelector("button")!);

    const pane = Object.values(useWorkspace.getState().panes)[0];
    expect(pane).toBeDefined();
    expect([pane!.program, ...(pane!.args ?? [])].join(" ")).toBe(previewed);
    // The pane wears the user's name for the connection, not the alias.
    expect(pane!.title).toBe("Production (eu-west)");
    expect(pane!.remote).toBe(true);
    // Nothing was resolved a second time: a second resolution is a second answer.
    expect(api.connectionLaunchSpec).not.toHaveBeenCalled();
  });

  it("keeps_the_label_out_of_the_command_it_runs", async () => {
    // The alias is what `~/.ssh/config` answers to. A label on the command line
    // would be a hostname `ssh` has never heard of.
    vi.mocked(api.connectionProfiles).mockResolvedValue({
      profiles: [saved()],
      unreadable: [],
    });
    const { container } = render(<ConnectionsPanel />);
    await waitFor(() => expect(container.textContent).toContain("Production (eu-west)"));

    const row = [...container.querySelectorAll('[data-testid="connection-row"]')].find((r) =>
      r.textContent?.includes("Production (eu-west)"),
    ) as HTMLButtonElement;
    expect(row.querySelector('[data-testid="connection-preview"]')?.textContent).not.toContain("Production");
  });

  it("saves_a_name_a_kind_and_nothing_else", async () => {
    // Everything a saved connection deliberately does not hold, asserted as a set:
    // no host, no user, no port, no identity file, nothing secret.
    const save = vi
      .spyOn(api, "connectionProfileSave")
      .mockResolvedValue({ profiles: [], unreadable: [] });
    const { container, getByLabelText, getByRole } = render(<ConnectionsPanel />);
    await waitFor(() => expect(container.textContent).toContain("prod"));

    fireEvent.click(nameButtonFor(container, "prod"));
    await waitFor(() => getByLabelText("Connection name"));
    fireEvent.change(getByLabelText("Connection name"), {
      target: { value: "Production (eu-west)" },
    });
    fireEvent.click(getByRole("button", { name: "Save" }));

    await waitFor(() => expect(save).toHaveBeenCalled());
    const payload = save.mock.calls[0]![0];
    expect(Object.keys(payload).sort()).toEqual(["cwd", "id", "kind", "label"]);
    expect(payload.label).toBe("Production (eu-west)");
    expect(payload.kind).toEqual({ kind: "ssh", alias: "prod" });
  });

  it("says_why_a_remote_session_has_no_directory_field_instead_of_leaving_it_out", async () => {
    // An absent control with no explanation reads as a missing feature. The reason
    // is put where the field would have been.
    const { container, getByLabelText, queryByLabelText } = render(<ConnectionsPanel />);
    await waitFor(() => expect(container.textContent).toContain("prod"));

    fireEvent.click(nameButtonFor(container, "prod"));
    await waitFor(() => getByLabelText("Connection name"));

    expect(queryByLabelText("Working directory")).toBeNull();
    expect(container.textContent).toContain("starts wherever the other end puts you");
  });

  it("offers_a_directory_for_a_shell_because_the_command_actually_carries_one", async () => {
    const save = vi
      .spyOn(api, "connectionProfileSave")
      .mockResolvedValue({ profiles: [], unreadable: [] });
    const { container, getByLabelText, getByRole } = render(<ConnectionsPanel />);
    await waitFor(() => expect(container.textContent).toContain("zsh"));

    fireEvent.click(nameButtonFor(container, "zsh"));
    await waitFor(() => getByLabelText("Connection name"));
    fireEvent.change(getByLabelText("Connection name"), { target: { value: "API" } });
    fireEvent.change(getByLabelText("Working directory"), {
      target: { value: "/Users/me/work/api" },
    });
    fireEvent.click(getByRole("button", { name: "Save" }));

    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(save.mock.calls[0]![0].cwd).toBe("/Users/me/work/api");
  });

  it("names_a_stored_row_it_could_not_read_rather_than_leaving_it_out_silently", async () => {
    // The backend keeps the row and says so; the panel's job is not to summarise it.
    const complaint =
      'The saved connection "Lab rig" could not be read (unknown variant `quantum`), ' +
      "so it is not offered. It has been left as it is.";
    vi.mocked(api.connectionProfiles).mockResolvedValue({
      profiles: [],
      unreadable: [complaint],
    });
    const { container } = render(<ConnectionsPanel />);

    await waitFor(() => expect(container.textContent).toContain(complaint));
  });

  it("forgets_a_connection_by_id_and_shows_what_the_host_says_is_left", async () => {
    vi.mocked(api.connectionProfiles).mockResolvedValue({
      profiles: [saved(), saved({ id: "cp_2", label: "Build box", kind: { kind: "ssh", alias: "build" } })],
      unreadable: [],
    });
    const remove = vi
      .spyOn(api, "connectionProfileDelete")
      .mockResolvedValue({ profiles: [saved({ id: "cp_2", label: "Build box" })], unreadable: [] });
    const { container } = render(<ConnectionsPanel />);
    await waitFor(() => expect(container.textContent).toContain("Build box"));

    const row = [...container.querySelectorAll('[data-testid="connection-row"]')].find((r) =>
      r.textContent?.includes("Production (eu-west)"),
    )!;
    const forget = [...row.querySelectorAll("button")].find((b) => b.textContent === "Forget")!;
    fireEvent.click(forget);

    await waitFor(() => expect(remove).toHaveBeenCalledWith("cp_1"));
    await waitFor(() => expect(container.textContent).not.toContain("Production (eu-west)"));
  });

  it("never_labels_anything_here_latency_and_never_shows_a_credential", async () => {
    // Both refusals are older than this surface and are re-checked with the saved
    // rows on screen: SSH reports no round-trip time, and Tervin is not a vault.
    vi.mocked(api.connectionProfiles).mockResolvedValue({
      profiles: [saved()],
      unreadable: [],
    });
    vi.mocked(api.sshKeyStatus).mockResolvedValue([
      ["prod", { status: "not_loaded", path: "~/.ssh/id_ed25519" }],
    ]);
    const { container } = render(<ConnectionsPanel />);
    await waitFor(() => expect(container.textContent).toContain("Production (eu-west)"));

    const text = (container.textContent ?? "").toLowerCase();
    for (const forbidden of ["latency", "ping", "round-trip"]) {
      expect(text).not.toContain(forbidden);
    }
    // The key chip says a key is *not loaded* and names the file; it never carries a
    // key, a fingerprint or a passphrase into the page.
    expect(text).not.toContain("begin openssh private key");
    expect(text).not.toContain("ssh-ed25519 aaaa");
  });
});
