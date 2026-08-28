/**
 * @vitest-environment jsdom
 *
 * The four palette sources that come from behind the IPC boundary: git branches, git
 * commits, the hosts in `~/.ssh/config`, and the connections the user saved.
 *
 * Unlike the five sources in `palette.sources.dom.test.tsx`, none of these is state the
 * workspace already holds, and that is what these tests are about.
 *
 * **The fetch shape is the risk.** `git_branches` and `git_log` each fork a `git`
 * subprocess and `connection_profiles` reads a file and resolves a launch command per
 * row. Fetched on `[query]` — the schedule the file rows correctly use — that is a
 * process per character. So they are read once when the palette opens and ranked
 * locally, and the first test types five characters and counts the reads.
 *
 * **A row fills the pane and does not run it.** `TESTING.md` 4.5 is the rule for the
 * three pickers and `tests/e2e/pickers.e2e.ts` asserts it there by pressing Return in
 * the terminal afterwards. Here it is asserted on the bytes: what `writeToPane` sent
 * carries the command and no newline, so `git switch` and `git show` are offered rather
 * than performed and nothing in the palette checks anything out.
 *
 * **A commit Tervin did not make is not presented as the user's own.** `external` is
 * the whole reason the host reads the log rather than the UI, and a row that dropped it
 * would put an agent's commit and the user's on the same footing.
 *
 * **A pattern is not a machine.** `Host *.internal` in an SSH config exists to apply
 * options to hosts that match it; `ssh '*.internal'` resolves to nothing. It must not
 * become a row that offers to connect somewhere.
 *
 * **A connection row opens the session the host builds.** The two connection sources
 * are the exception to the paragraph above, and deliberately: they open a pane rather
 * than writing on a prompt, because `ssh <alias>` typed at one is not the same session —
 * `-t` and the marker a hook on the far side reads are added by `session_manager` and
 * neither survives being typed. A saved connection opens the command its row already
 * showed; an alias from the config is resolved when it is pressed.
 *
 * Everything is real except the Tauri boundary: the real palette inside the real `App`,
 * a real pane with a real xterm behind it, the real ranker, and `api.ptyWrite` spied on
 * so the bytes a row sent can be read back exactly.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  type RenderResult,
} from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace, type Pane } from "../lib/store";
import { ConnectionsPanel } from "./ConnectionsPanel";
import { paneObservability } from "./TerminalPane";

/** Three branches: the one checked out, one to switch to, and one that needs quoting. */
const BRANCHES: api.Branch[] = [
  {
    name: "main",
    is_head: true,
    upstream: "origin/main",
    last_commit_sha: "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b",
    last_commit_subject: "Write down the road to 1.0",
    last_commit_date: "2026-08-10T09:00:00+02:00",
  },
  {
    name: "feature/17-search",
    is_head: false,
    upstream: null,
    last_commit_sha: "2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c",
    last_commit_subject: "Fan one query out to four sources",
    last_commit_date: "2026-08-11T11:00:00+02:00",
  },
  // A branch name is `refs/heads/` minus the prefix, so it holds whatever a person
  // typed. This one is unquotable by concatenation and has no subject either.
  {
    name: "wip: don't ship",
    is_head: false,
    upstream: null,
    last_commit_sha: null,
    last_commit_subject: null,
    last_commit_date: null,
  },
];

/** The command the row for `wip: don't ship` must put on the prompt, quoted. */
const QUOTED_SWITCH = "git switch 'wip: don'\\''t ship'";

/** One commit Tervin made, and one it did not. */
const COMMITS: api.Commit[] = [
  {
    sha: "9f2c1ab34d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a",
    short_sha: "9f2c1ab",
    subject: "Rewrite the retry loop",
    author_name: "Dana Okafor",
    author_email: "dana@example.com",
    date: "2026-08-11T16:20:00+02:00",
    external: true,
  },
  {
    sha: "4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c2d3e",
    short_sha: "4d5e6f7",
    subject: "Stop the gate from ending every Thread",
    author_name: "Quintin Botes",
    author_email: "quintin@example.com",
    date: "2026-08-12T08:05:00+02:00",
    external: false,
  },
];

/** An SSH config with a pattern in it, which is the shape the parser really returns. */
const SSH_HOSTS: api.SshHostInfo[] = [
  {
    alias: "*.internal",
    hostname: null,
    user: null,
    port: null,
    identity_file: null,
    proxy_jump: null,
    proxy_command: null,
    forward_agent: null,
    request_tty: null,
    source_file: "~/.ssh/config",
    is_pattern: true,
  },
  {
    alias: "build-box",
    hostname: "10.0.0.4",
    user: "dev",
    port: 2222,
    identity_file: "~/.ssh/id_ed25519",
    proxy_jump: null,
    proxy_command: null,
    forward_agent: null,
    request_tty: null,
    source_file: "~/.ssh/config",
    is_pattern: false,
  },
];

/**
 * What `session_manager::resolve` builds for an SSH alias.
 *
 * The two additions are the point of resolving at all: `-t` forces a TTY, and the
 * variable — sent by name on the command line and by value in the process environment —
 * is the only thing that tells a Tervin hook on the far side it is inside a Tervin pane.
 * `session-manager`'s own tests check this against the real resolver.
 */
const SSH_SPEC: api.LaunchSpec = {
  program: "ssh",
  args: ["-t", "-o", "SendEnv=LC_TERVIN", "build-box"],
  cwd: null,
  env: [["LC_TERVIN", "1"]],
  description: "SSH to build-box",
};

/** A saved connection as the host returns one: a profile, a resolved spec, remoteness. */
const SAVED: api.SavedConnection = {
  profile: {
    id: "cp_1",
    label: "Production (eu-west)",
    kind: { kind: "ssh", alias: "prod" },
    cwd: null,
  },
  spec: {
    program: "ssh",
    args: ["-t", "prod"],
    // Dropped by `session_manager::resolve` for ssh: a local path is not on the other
    // machine.
    cwd: null,
    env: [],
    description: "SSH to prod",
  },
  remote: true,
};

/** Everything `connections` answers with, of which only the hosts matter here. */
function connections(hosts: api.SshHostInfo[] = SSH_HOSTS): api.Connections {
  return {
    shells: [],
    ssh_hosts: hosts,
    ssh_warnings: [],
    multiplexers: [],
    serial: [],
    wsl: [],
    tmux_control_mode: { level: "unknown" },
    zellij: { level: "unknown" },
  };
}

/**
 * A palette row as it is drawn: category, label, and a hint only where the entry has
 * one.
 *
 * Read span by span rather than out of the row's text, the way
 * `palette.sources.dom.test.tsx` reads them, so a claim about the category is about the
 * column that says it rather than a substring that could have come from anywhere.
 */
function paletteRows(
  view: RenderResult,
): { category: string; label: string; hint: string | null }[] {
  return view.queryAllByTestId("palette-result").map((row) => {
    const spans = [...row.querySelectorAll("span")];
    if (spans.length < 2 || spans.length > 3) {
      throw new Error(`a palette row has ${spans.length} spans; this reader assumes 2 or 3`);
    }
    return {
      category: spans[0]!.textContent ?? "",
      label: spans[1]!.textContent ?? "",
      hint: spans.length === 3 ? (spans[2]!.textContent ?? "") : null,
    };
  });
}

/** Open the palette and type, the way somebody looking for something by name does. */
function search(view: RenderResult, query: string): void {
  act(() => useWorkspace.getState().setPalette(true));
  fireEvent.change(view.getByTestId("palette-input"), { target: { value: query } });
}

/**
 * Wait for the one row with this label, since these sources arrive from a promise.
 *
 * Fails naming what the palette drew instead, because "the row is not here yet" and
 * "the row is not offered at all" look identical at a timeout.
 */
async function rowLabelled(
  view: RenderResult,
  label: string,
): Promise<{ category: string; label: string; hint: string | null }> {
  let rows = paletteRows(view);
  await waitFor(() => {
    rows = paletteRows(view);
    if (rows.filter((row) => row.label === label).length !== 1) {
      throw new Error(
        `no single row labelled “${label}”; the palette drew ` +
          rows.map((r) => `${r.category}: ${r.label}`).join(" | "),
      );
    }
  });
  return rows.find((row) => row.label === label)!;
}

/** What `writeToPane` sent, decoded back from the bytes it wrote. */
function written(): string[] {
  return vi
    .mocked(api.ptyWrite)
    .mock.calls.map((call) => new TextDecoder().decode(call[1] as Uint8Array));
}

/**
 * Mount the workspace and wait until its pane can actually send.
 *
 * Not "the spawn was called": until the backend id lands, `writeToPane` drops
 * everything, and an assertion about what a row sent would pass against a pane that
 * could not have sent it.
 */
async function openWorkspace(): Promise<RenderResult> {
  const view = await mountApp();
  const paneId = useWorkspace.getState().tabs[0]?.activePaneId;
  if (!paneId) throw new Error("the workspace opened with no pane to fill");
  await waitFor(() => expect(paneObservability(paneId)).toEqual({ kind: "observed" }));
  return view;
}

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that nothing collapses; width is not this file's question.
  setWindowWidth(1400);
});

beforeEach(() => {
  resetWorkspace();
  // Neither is in `resetWorkspace`, and both survive a `cleanup()`: a list one test read
  // would be drawn by the next one, and the count of reads is what the first test here
  // is about.
  useWorkspace.setState({ layouts: null, connections: null });

  vi.spyOn(api, "gitBranches").mockResolvedValue(BRANCHES);
  vi.spyOn(api, "gitLog").mockResolvedValue(COMMITS);
  vi.spyOn(api, "connectionProfiles").mockResolvedValue({
    profiles: [SAVED],
    unreadable: [],
  });
  vi.spyOn(api, "connections").mockResolvedValue(connections());
  vi.spyOn(api, "sshKeyStatus").mockResolvedValue([]);
  // Spied so that "nothing resolved a launch command twice" is checkable. A saved
  // connection arrives with its command already resolved, and the panel's own test
  // makes the same assertion about the same call.
  vi.spyOn(api, "connectionLaunchSpec").mockRejectedValue(
    new Error("no row here may resolve a launch command"),
  );

  // The palette asks the file index on every keystroke and the workspace table once when
  // it opens. Answering both keeps the rows under test the only rows on screen.
  vi.spyOn(api, "pathComplete").mockResolvedValue([]);
  vi.spyOn(api, "workspaceList").mockResolvedValue([]);
  vi.spyOn(api, "workspaceLoad").mockResolvedValue(null);
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend_pane",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockReturnValue(undefined);
  vi.spyOn(api, "on").mockResolvedValue(() => {});
});

// `App` listens on `window` with capture, so an instance left mounted would keep
// answering after its test finished.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the palette sources that come from behind the IPC boundary", () => {
  it("branches_and_commits_are_fetched_once_when_the_palette_opens", async () => {
    const view = await openWorkspace();

    // Five keystrokes, which is what typing a branch name is. Each one is a real change
    // event and the rows below prove they arrived: a component that stopped re-rendering
    // would satisfy a call count of one for the wrong reason.
    search(view, "f");
    for (const query of ["fe", "fea", "feat", "featu"]) {
      fireEvent.change(view.getByTestId("palette-input"), { target: { value: query } });
    }
    expect((await rowLabelled(view, "feature/17-search")).category).toBe("Branch");

    fireEvent.change(view.getByTestId("palette-input"), { target: { value: "Rewrite" } });
    expect((await rowLabelled(view, "Rewrite the retry loop")).category).toBe("Commit");

    // One `git for-each-ref` and one `git log` for the whole visit, not one per
    // character. This is the assertion the rest of the file rests on: a source ranked
    // locally can be as large as it likes, and one refetched per keystroke cannot.
    expect(api.gitBranches).toHaveBeenCalledTimes(1);
    expect(api.gitLog).toHaveBeenCalledTimes(1);
    expect(api.connectionProfiles).toHaveBeenCalledTimes(1);
    // And the scan of the machine, which the Connections panel pays for on the same
    // condition — whichever surface opens first.
    expect(api.connections).toHaveBeenCalledTimes(1);

    // Bounded, and within what the host will answer: `git_log` clamps at 500, so a
    // palette asking for more would be asking for a number that silently becomes
    // another one. The exact figure is `RECENT_COMMITS`'s business, not this test's.
    const [limit] = vi.mocked(api.gitLog).mock.calls[0]!;
    expect(limit).toBeGreaterThan(0);
    expect(limit).toBeLessThanOrEqual(500);
  });

  it("a_branch_row_fills_the_pane_with_git_switch_and_does_not_run_it", async () => {
    const view = await openWorkspace();

    search(view, "17-search");
    expect(await rowLabelled(view, "feature/17-search")).toEqual({
      category: "Branch",
      label: "feature/17-search",
      hint: "Fan one query out to four sources",
    });
    fireEvent.click(view.getAllByTestId("palette-result")[0]!);

    // The line is on the prompt and it is only the line: no newline, no carriage
    // return. That is the whole claim — `git switch` was offered, not performed.
    expect(written()).toEqual(["git switch feature/17-search"]);
    expect(written()[0]).not.toMatch(/[\r\n]/);
    expect(useWorkspace.getState().paletteOpen).toBe(false);

    // A branch name is not a shell word. Concatenated, this one would send `git switch
    // wip:` and then `don't ship` as two further arguments with an unbalanced quote.
    search(view, "wip");
    expect(await rowLabelled(view, "wip: don't ship")).toEqual({
      category: "Branch",
      label: "wip: don't ship",
      // No subject and not checked out, so there is nothing to put in the column.
      hint: null,
    });
    fireEvent.click(view.getAllByTestId("palette-result")[0]!);

    expect(written()[1]).toBe(QUOTED_SWITCH);
    expect(written()[1]).not.toMatch(/[\r\n]/);

    // The branch that is checked out is marked from the repository's own answer.
    // Nothing here compares a name against `gitStatus`, which is why a detached HEAD
    // marks nothing rather than marking the wrong one.
    search(view, "main");
    expect((await rowLabelled(view, "main")).hint).toBe("current · Write down the road to 1.0");
  });

  it("a_commit_made_outside_tervin_is_not_shown_as_the_users_own", async () => {
    const view = await openWorkspace();

    // `external` is true for a commit with no Tervin trailer — an agent's `git commit`
    // inside a pane, a colleague's, one made from another terminal — and the row names
    // the author rather than leaving the work unattributed.
    search(view, "Rewrite the retry");
    expect(await rowLabelled(view, "Rewrite the retry loop")).toEqual({
      category: "Commit",
      label: "Rewrite the retry loop",
      hint: "9f2c1ab · Dana Okafor",
    });

    // The other half, which is what makes the first one mean anything: a row Tervin did
    // make says so, so an unmarked row never happens and the mark is never assumed.
    search(view, "Stop the gate");
    const own = await rowLabelled(view, "Stop the gate from ending every Thread");
    expect(own.hint).toBe("4d5e6f7 · committed through Tervin");
    expect(own.hint).not.toContain("Dana Okafor");

    // And a commit row fills the pane like every other row here: `git show`, unrun.
    search(view, "Rewrite the retry");
    fireEvent.click(view.getAllByTestId("palette-result")[0]!);
    expect(written()).toEqual(["git show 9f2c1ab"]);
    expect(written()[0]).not.toMatch(/[\r\n]/);
  });

  it("an_ssh_config_pattern_is_not_offered_as_a_host", async () => {
    const view = await openWorkspace();

    // The machine, with the target the Connections panel names it by — the same
    // `sshDetail`, so the two lists cannot describe one host differently.
    search(view, "build-box");
    expect(await rowLabelled(view, "build-box")).toEqual({
      category: "SSH host",
      label: "build-box",
      hint: "dev@10.0.0.4:2222",
    });

    // `Host *.internal` applies options to whatever matches it. There is no machine at
    // the other end of it, so it is not offered as somewhere to go — searched for by
    // the two spellings a person would reach for.
    for (const query of ["internal", "*.internal"]) {
      search(view, query);
      // Waited on rather than sampled, so this is an absence after the fetch landed
      // rather than before it: the host rows are on screen and the pattern is not one.
      await waitFor(() => expect(api.connections).toHaveBeenCalled());
      expect(paletteRows(view).filter((row) => row.label.includes("internal"))).toEqual([]);
      expect(paletteRows(view).filter((row) => row.category === "SSH host")).toEqual([]);
    }

    // And the host that is a machine opens the session the host builds, rather than a
    // command line assembled here. `-t` and the marker a hook on the far side reads are
    // `session_manager`'s to add, and neither survives being typed on a prompt — so a
    // row that filled the pane with `ssh build-box` would be a quietly lesser
    // connection wearing the same name as the Connections panel's.
    vi.mocked(api.connectionLaunchSpec).mockResolvedValue(SSH_SPEC);
    search(view, "build-box");
    await rowLabelled(view, "build-box");
    fireEvent.click(view.getAllByTestId("palette-result")[0]!);

    await waitFor(() =>
      expect(
        Object.values(useWorkspace.getState().panes).filter((pane) => pane.program === "ssh"),
      ).toHaveLength(1),
    );
    const pane = Object.values(useWorkspace.getState().panes).find((p) => p.program === "ssh")!;
    expect(api.connectionLaunchSpec).toHaveBeenCalledWith({ kind: "ssh", alias: "build-box" });
    expect([pane.program, ...(pane.args ?? [])]).toEqual([SSH_SPEC.program, ...SSH_SPEC.args]);
    expect(pane.env).toEqual(SSH_SPEC.env);
    // Beyond this machine, which is what decides what a destructive command in this
    // pane means. Read off the kind by the store, not by the row.
    expect(pane.remote).toBe(true);
    // Nothing was typed into the pane the user was already in.
    expect(written()).toEqual([]);
  });

  it("the_palette_and_the_connections_panel_open_a_saved_connection_the_same_way", async () => {
    // Both routes go through the store's action, and both are recorded on the way past
    // — wrapped rather than replaced, so each still opens the pane it would have opened
    // and the panes themselves can be compared afterwards.
    const opened: api.SavedConnection[] = [];
    const real = useWorkspace.getState().launchConnectionProfile;
    act(() =>
      useWorkspace.setState({
        launchConnectionProfile: (entry) => {
          opened.push(entry);
          real(entry);
        },
      }),
    );

    // The panel first, on its own, which is how `connections.saved.dom.test.tsx` drives
    // it.
    const panel = render(<ConnectionsPanel />);
    await waitFor(() => expect(panel.container.textContent).toContain(SAVED.profile.label));
    const row = [...panel.container.querySelectorAll(".list-row")].find((r) =>
      r.textContent?.includes(SAVED.profile.label),
    );
    if (!row) throw new Error("the panel drew no row for the saved connection");
    // The row's own control rather than the row element. `.list-row` is a container and
    // the row's other actions — `rename`, `forget` — are siblings of the control that
    // opens the connection, because a button may not contain a button. That control is
    // the first of them, and it is the one carrying the label and the preview.
    fireEvent.click(row.querySelector("button")!);

    const fromPanel = Object.values(useWorkspace.getState().panes);
    expect(fromPanel).toHaveLength(1);
    cleanup();

    // Then the palette, into an empty workspace so the pane it opens is unambiguous.
    act(() => useWorkspace.setState({ tabs: [], panes: {}, activeTabId: null }));
    const view = await openWorkspace();

    search(view, "Production");
    expect(await rowLabelled(view, SAVED.profile.label)).toEqual({
      category: "Connection",
      label: SAVED.profile.label,
      // The command the host resolved when the list was read, which is the string the
      // panel previews on its own row: a saved connection cannot show one command here
      // and open another.
      hint: "ssh -t prod",
    });
    fireEvent.click(view.getAllByTestId("palette-result")[0]!);

    const fromPalette = Object.values(useWorkspace.getState().panes).filter(
      (pane) => pane.program === "ssh",
    );
    expect(fromPalette).toHaveLength(1);

    // The same entry, through the same action, from both surfaces.
    expect(opened).toEqual([SAVED, SAVED]);
    // And the same pane out of it, down to the label it wears and the remoteness that
    // decides what a destructive command in it means. Ids differ by construction.
    const withoutId = (pane: Pane) => ({ ...pane, id: "" });
    expect(withoutId(fromPalette[0]!)).toEqual(withoutId(fromPanel[0]!));
    expect(fromPalette[0]!.title).toBe(SAVED.profile.label);
    expect(fromPalette[0]!.remote).toBe(true);
    // Nothing was resolved a second time on either route: a second resolution is a
    // second answer to a question the row already showed the answer to.
    expect(api.connectionLaunchSpec).not.toHaveBeenCalled();
  });
});
