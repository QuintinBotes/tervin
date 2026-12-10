/**
 * @vitest-environment jsdom
 *
 * A terminal profile, from the row that opens it to the process it starts.
 *
 * Two claims, and they are the two halves of what a profile is. The first is that what
 * the profile says runs is what `pty_spawn` is actually asked for — program, arguments
 * and environment — asserted at the IPC boundary rather than at the store, because a
 * pane that holds the right record and sends the wrong request looks correct in every
 * other test in the tree. The second is that a profile's palette reaches that pane and
 * stops there: a per-pane appearance that leaked into its neighbours would be worse
 * than one that did not work.
 *
 * Since spec 20.4 a profile's `theme_id` names a **palette** and the background is not
 * the evidence any more: the well is chrome-owned, so two panes on different palettes
 * paint the same viewport. So what is read here is the colour object the live `Terminal`
 * was handed (its sixteen slots; since spec 048 the foreground is the theme's
 * `--terminal-foreground`, like the background) and the well is asserted separately as
 * the thing a profile deliberately cannot move.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, defaultPaneFields, useWorkspace } from "../lib/store";
import { TerminalPane, paneObservability, paneRenderedColours } from "./TerminalPane";
import { findPalette } from "../design/themes";
import { installThemeSheet, terminalPainted } from "../design/themesheet.testkit";

/** The profile under test: everything a profile can change about what runs. */
const WORK: api.TerminalProfile = {
  id: "work",
  name: "Work · bash",
  program: "/bin/bash",
  args: ["-l"],
  cwd: "~/work",
  env: { EDITOR: "nvim" },
  theme_id: "parchment",
  font_family: null,
  font_size: null,
};

/** What the host resolves it to: `~` expanded, the rest passed through. */
const RESOLVED: api.TerminalLaunch = {
  program: "/bin/bash",
  args: ["-l"],
  cwd: "/home/dev/work",
  env: [["EDITOR", "nvim"]],
  description: "Work · bash (/bin/bash)",
};

beforeAll(() => {
  installThemeSheet();
  // jsdom gaps rather than product behaviour, exactly as in `terminal-themesync`.
  Element.prototype.scrollIntoView = () => {};
  const global = globalThis as unknown as Record<string, unknown>;
  if (typeof global.ResizeObserver !== "function") {
    global.ResizeObserver = class {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
  if (typeof global.matchMedia !== "function") {
    global.matchMedia = (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    });
  }
});

let spawn: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  // No GPU and no 2D canvas here. The DOM renderer is the one that writes the
  // background onto an element this test can read.
  window.localStorage.setItem("tervin.renderer.force", "dom");

  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "colorSchemeSet").mockResolvedValue(0);
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "terminalProfileLaunchSpec").mockResolvedValue(RESOLVED);
  spawn = vi.spyOn(api, "ptySpawn").mockImplementation(
    async () =>
      ({
        pane_id: "backend_profile",
        shell: "bash",
        integration_installed: true,
        integration_note: null,
      }) as Awaited<ReturnType<typeof api.ptySpawn>>,
  );

  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE, themeId: "tervin-dark" },
    systemAppearance: null,
    tabs: [],
    panes: {},
    activeTabId: null,
    notices: [],
    terminalProfiles: { path: "/config/terminals.toml", default_profile: null, profiles: [WORK] },
    defaultTerminalLaunch: null,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

/** The one pane the store now holds. */
function onlyPaneId(): string {
  const ids = Object.keys(useWorkspace.getState().panes);
  expect(ids, "the launch should have opened exactly one pane").toHaveLength(1);
  return ids[0]!;
}

describe("opening a terminal profile", () => {
  it("starts_the_program_arguments_and_environment_the_profile_names", async () => {
    await act(async () => {
      await useWorkspace.getState().launchTerminalProfile("work");
    });

    const paneId = onlyPaneId();
    render(<TerminalPane paneId={paneId} active onFocus={() => {}} />);
    await waitFor(() => expect(spawn).toHaveBeenCalled());

    const request = spawn.mock.calls[0]![0] as api.SpawnRequest;
    expect(request.program).toBe("/bin/bash");
    expect(request.args).toEqual(["-l"]);
    // The whole reason a profile has an environment. A pane that opened with the right
    // shell and none of these would look correct until the first `git commit` opened
    // the wrong editor.
    expect(request.env).toEqual([["EDITOR", "nvim"]]);
    // The host expanded `~`; an unexpanded one is a directory that does not exist.
    expect(request.cwd).toBe("/home/dev/work");
  });

  it("names_the_pane_after_the_profile_and_records_which_one_it_was", async () => {
    await act(async () => {
      await useWorkspace.getState().launchTerminalProfile("work");
    });
    const pane = useWorkspace.getState().panes[onlyPaneId()]!;
    expect(pane.title).toBe("Work · bash");
    // Carried so a saved session can bring the pane back as what it is rather than
    // only as what it runs.
    expect(pane.profileId).toBe("work");
  });

  it.each([
    ["/usr/bin/ssh", true],
    ["/bin/bash", undefined],
  ])("is_remote_from_the_start_where_it_runs_%s", async (program, remote) => {
    // #486: so its strip offers Reconnect, and its launch directory never moves the project.
    vi.mocked(api.terminalProfileLaunchSpec).mockResolvedValue({ ...RESOLVED, program });
    await act(async () => {
      await useWorkspace.getState().launchTerminalProfile("work");
    });
    expect(useWorkspace.getState().panes[onlyPaneId()]!.remote).toBe(remote);
    expect(
      defaultPaneFields({
        terminalProfiles: { path: "", default_profile: "work", profiles: [WORK] },
        defaultTerminalLaunch: { ...RESOLVED, program },
      }).remote,
    ).toBe(remote);
  });

  it("says_so_rather_than_opening_a_shell_when_the_profile_is_gone", async () => {
    // The file can be edited by hand while the palette is open. Opening a bare login
    // shell here would be an action doing something other than its own name.
    await act(async () => {
      await useWorkspace.getState().launchTerminalProfile("deleted-since");
    });
    expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(0);
    expect(useWorkspace.getState().notices.join(" ")).toContain("deleted-since");
  });
});

describe("a profile's theme", () => {
  it("paints_that_pane_and_leaves_the_rest_of_the_workspace_alone", async () => {
    await act(async () => {
      await useWorkspace.getState().launchTerminalProfile("work");
    });
    const withProfile = onlyPaneId();

    // A second pane opened the ordinary way, alongside it.
    act(() => {
      useWorkspace.getState().addPane({
        id: "pane_plain",
        title: "Shell",
        cwd: "/fixture",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
      });
    });

    const profiled = render(<TerminalPane paneId={withProfile} active onFocus={() => {}} />);
    const plain = render(<TerminalPane paneId="pane_plain" active={false} onFocus={() => {}} />);
    await waitFor(() => expect(paneObservability(withProfile)).toEqual({ kind: "observed" }));
    await waitFor(() => expect(paneObservability("pane_plain")).toEqual({ kind: "observed" }));

    const viewportOf = (view: ReturnType<typeof render>) =>
      (view.container.querySelector(".xterm-scrollable-element") as HTMLElement).style
        .backgroundColor;

    expect(paneRenderedColours(withProfile)!.magenta).toBe(findPalette("parchment").ansi.magenta);
    // The claim that makes the first one mean something: the override is this pane's,
    // not the workspace's. Set globally it would recolour every pane on screen.
    expect(paneRenderedColours("pane_plain")!.magenta).toBe(
      findPalette("tervin-dark").ansi.magenta,
    );
    expect(findPalette("parchment").ansi.magenta).not.toBe(findPalette("tervin-dark").ansi.magenta);

    // And the half a profile deliberately cannot reach. The background is the theme's
    // `--terminal` under both palettes, so two panes on different palettes are the same
    // rectangle, which is what stops a profile putting a patch in the middle of the
    // workspace.
    expect(viewportOf(profiled)).toBe(terminalPainted());
    expect(viewportOf(plain)).toBe(terminalPainted());
  });

  it("falls_back_to_the_workspace_palette_when_the_profile_names_one_that_is_not_installed", async () => {
    // A profile written on another machine, or whose custom palette was deleted.
    // `findPalette` would answer the default here, which is a third palette nobody chose;
    // the workspace's own is the answer that leaves the pane looking like its
    // neighbours. Settings names the missing id beside the profile.
    useWorkspace.setState({
      appearance: { ...DEFAULT_APPEARANCE, themeId: "ember" },
      terminalProfiles: {
        path: "/config/terminals.toml",
        default_profile: null,
        profiles: [{ ...WORK, theme_id: "a-theme-from-another-machine" }],
      },
    });
    await act(async () => {
      await useWorkspace.getState().launchTerminalProfile("work");
    });

    const paneId = onlyPaneId();
    render(<TerminalPane paneId={paneId} active onFocus={() => {}} />);
    await waitFor(() => expect(paneObservability(paneId)).toEqual({ kind: "observed" }));

    expect(paneRenderedColours(paneId)!.magenta).toBe(findPalette("ember").ansi.magenta);
    expect(paneRenderedColours(paneId)!.magenta).not.toBe(
      findPalette(DEFAULT_APPEARANCE.themeId).ansi.magenta,
    );
  });
});
