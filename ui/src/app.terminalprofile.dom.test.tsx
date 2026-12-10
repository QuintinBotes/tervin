/**
 * @vitest-environment jsdom
 *
 * The default terminal profile, on the pane the app opens by itself.
 *
 * `makePane` is not exported and should not be: it is what every route to a new pane
 * goes through — the first pane at startup, `⌘T`, the tab strip's `+`, both splits —
 * and a test that called it directly would be asserting against a copy of the one line
 * that matters. So this mounts the real app with a default profile set and reads the
 * pane the app made for itself.
 *
 * The ordering claim is the one that would otherwise be invisible. The profile set is
 * read inside the same `Promise.all` as the environment and the Blocks, *before*
 * anything opens a pane; move that read after the restore and every assertion about
 * profiles still passes while the first pane of every session is a plain login shell.
 * Here it fails, because the pane is read from the store the app actually built.
 *
 * The second describe is the restore path, which reaches `makePane` by the same route
 * and then has to undo half of it. That pane already knows what it runs — it was saved
 * — so only its *appearance* is decided again, and the default profile's appearance is
 * exactly what must not survive that.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { useWorkspace } from "./lib/store";
import { SESSION_VERSION, type SessionSnapshot, type SavedPane } from "./lib/session";
import { leaf, serialise } from "./lib/panes";

const LOGS: api.TerminalProfile = {
  id: "logs",
  name: "Logs · tail",
  program: "/bin/zsh",
  args: ["-l"],
  cwd: null,
  env: { PAGER: "less -R" },
  theme_id: "paper",
  font_family: null,
  font_size: 15,
};

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1440);
});

beforeEach(() => {
  resetWorkspace();
  // Left over from another test in this file, and the store outlives `cleanup()`.
  useWorkspace.setState({ terminalProfiles: null, defaultTerminalLaunch: null });

  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "ptySpawn").mockImplementation(async () => ({
    pane_id: "backend-terminalprofile",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  }));
  // The rest of the boundary is absent rather than stubbed, which is this harness's
  // whole arrangement: every other call rejects on its own and the app carries on.
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The pane the app opened for itself. */
function firstPane() {
  const panes = Object.values(useWorkspace.getState().panes);
  expect(panes, "the app should have opened exactly one pane").toHaveLength(1);
  return panes[0]!;
}

describe("the pane a new window opens", () => {
  it("is_the_default_terminal_profile_when_one_is_set", async () => {
    vi.spyOn(api, "agentsOverview").mockResolvedValue({
      agent_programs: ["claude"],
    } as unknown as api.AgentsOverview);
    vi.spyOn(api, "terminalProfiles").mockResolvedValue({
      path: "/config/terminals.toml",
      default_profile: "logs",
      profiles: [LOGS],
    });
    vi.spyOn(api, "terminalProfileLaunchSpec").mockResolvedValue({
      program: "/bin/zsh",
      args: ["-l"],
      cwd: null,
      env: [["PAGER", "less -R"]],
      description: "Logs · tail (/bin/zsh)",
    });

    await mountApp();

    const pane = firstPane();
    expect(pane.title).toBe("Logs · tail");
    expect(pane.program).toBe("/bin/zsh");
    expect(pane.args).toEqual(["-l"]);
    expect(pane.env).toEqual([["PAGER", "less -R"]]);
    expect(pane.profileId).toBe("logs");
    // The appearance travels with it, or "set it as the default" would deliver the
    // shell and quietly drop the half of the profile you can see.
    expect(pane.themeId).toBe("paper");
    expect(pane.fontSize).toBe(15);
  });

  it.each([
    ["an_agent", "claude", ["claude"], {}],
    ["anything_while_the_host_cannot_say", "/usr/bin/ssh", null, { unchecked: true, cwd: expect.any(String) }],
  ])("starts_no_default_profile_that_is_%s_and_offers_it", async (_what, program, agents, mark) => {
    // #487: nobody pressed for this pane.
    const asked = vi.spyOn(api, "agentsOverview");
    if (agents) asked.mockResolvedValue({ agent_programs: agents } as unknown as api.AgentsOverview);
    else asked.mockRejectedValue(new Error("gone"));
    vi.spyOn(api, "terminalProfiles").mockResolvedValue({
      path: "/config/terminals.toml",
      default_profile: "logs",
      profiles: [{ ...LOGS, program }],
    });
    vi.spyOn(api, "terminalProfileLaunchSpec").mockResolvedValue({
      program,
      args: ["-x"],
      cwd: null,
      env: [],
      description: "",
    });

    await mountApp();
    await vi.waitFor(() => expect(api.ptySpawn).toHaveBeenCalled());

    const config = vi.mocked(api.ptySpawn).mock.calls[0]![0];
    expect(config.program ?? null).toBeNull();
    expect(config.args).toEqual([]);
    const pane = firstPane();
    expect(pane.heldCommand).toEqual({ program, args: ["-x"], ...mark });
    expect(pane.remote).toBeUndefined();
    const offered = () => useWorkspace.getState().toasts.map((toast) => toast.text).join();
    await vi.waitFor(() => expect(offered()).toContain(`${program} -x`), { timeout: 10_000 });
  });

  it("is_a_plain_login_shell_when_no_default_is_set", async () => {
    // The state Tervin ships in, and the one a user returns to by choosing "No
    // default". No program at all: `pty_spawn` opens the login shell itself, in the
    // process that is about to run it, which is the last moment $SHELL is still current.
    vi.spyOn(api, "terminalProfiles").mockResolvedValue({
      path: "/config/terminals.toml",
      default_profile: null,
      profiles: [LOGS],
    });
    const resolve = vi.spyOn(api, "terminalProfileLaunchSpec");

    await mountApp();

    const pane = firstPane();
    expect(pane.title).toBe("Shell");
    expect(pane.program).toBeUndefined();
    expect(pane.profileId).toBeUndefined();
    expect(pane.themeId).toBeUndefined();
    expect(
      resolve,
      "nothing is resolved when no default is set; there is nothing to resolve",
    ).not.toHaveBeenCalled();
  });
});

/** A profile that overrides only the theme, so a leaked font size has somewhere to show. */
const SOLAR: api.TerminalProfile = {
  id: "solar",
  name: "Solar",
  program: null,
  args: [],
  cwd: null,
  env: {},
  theme_id: "tervin-light",
  font_family: null,
  font_size: null,
};

/** One saved session holding exactly the panes given, one per tab. */
function snapshotOf(panes: SavedPane[]): string {
  const snapshot: SessionSnapshot = {
    version: SESSION_VERSION,
    savedAt: "2026-08-12T00:00:00.000Z",
    tabs: panes.map((p) => ({
      title: p.title,
      tree: serialise(leaf(p.id)),
      activePaneId: p.id,
    })),
    panes,
    activeTabIndex: 0,
  };
  return JSON.stringify(snapshot);
}

describe("a pane the last session brings back", () => {
  beforeEach(() => {
    // `LOGS` is the default: a theme *and* a size, which is what leaks. Both halves of
    // the finding need a default that overrides something.
    vi.spyOn(api, "terminalProfiles").mockResolvedValue({
      path: "/config/terminals.toml",
      default_profile: "logs",
      profiles: [LOGS, SOLAR],
    });
    vi.spyOn(api, "terminalProfileLaunchSpec").mockResolvedValue({
      program: "/bin/zsh",
      args: ["-l"],
      cwd: null,
      env: [["PAGER", "less -R"]],
      description: "Logs · tail (/bin/zsh)",
    });
  });

  it("named_no_profile_so_it_comes_back_on_the_workspace_appearance", async () => {
    // An SSH pane, which `ConnectionsPanel` opens without a profile at all. It ran ssh
    // and it has to come back running ssh — but nothing about it ever asked for the
    // default profile's colours, and `makePane` supplies them to every pane it builds.
    vi.spyOn(api, "agentsOverview").mockResolvedValue({
      agent_programs: ["claude"],
    } as unknown as api.AgentsOverview);
    vi.spyOn(api, "workspaceLoad").mockResolvedValue(
      snapshotOf([
        { id: "saved-ssh", title: "build-01", cwd: "/", program: "/usr/bin/ssh", args: ["build-01"] },
      ]),
    );

    await mountApp();

    const pane = firstPane();
    expect(pane.program).toBe("/usr/bin/ssh");
    expect(pane.args).toEqual(["build-01"]);
    expect(pane.profileId).toBeUndefined();
    // Absent, not "the default's". `paneAppearance` reads absence as "follow the
    // workspace", so this is the pane painted like every other pane with no override —
    // the alternative is an SSH session in Paper at 15px that no profile claims and
    // nothing in Settings explains.
    expect(pane.themeId).toBeUndefined();
    expect(pane.fontFamily).toBeUndefined();
    expect(pane.fontSize).toBeUndefined();
  });

  it("keeps_only_the_overrides_its_own_profile_sets_and_none_from_the_default", async () => {
    vi.spyOn(api, "workspaceLoad").mockResolvedValue(
      snapshotOf([{ id: "saved-solar", title: "Solar", cwd: "/proj", profileId: "solar" }]),
    );

    await mountApp();

    const pane = firstPane();
    expect(pane.profileId).toBe("solar");
    // Solar's theme, because Solar sets one and a restored pane's appearance is decided
    // again from the configuration in force.
    expect(pane.themeId).toBe("tervin-light");
    // And not Logs' size. Solar sets no size, and the default profile's is not a stand-in
    // for a profile that deliberately left it alone: a pane half in one profile and half
    // in another is the state neither of them describes.
    expect(pane.fontSize).toBeUndefined();
  });
});
