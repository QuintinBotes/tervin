/**
 * @vitest-environment jsdom
 *
 * A new pane opens where you are working (spec 051, US1).
 *
 * Split a pane sitting in `~/code/shop-api/src/checkout` and the new shell used to start in
 * `~/code/shop-api`, the project root, on every route that opens a terminal beside or
 * instead of the focused one. The directory was already in the store, kept current by
 * OSC 7 through `pane://cwd`; nothing read it.
 *
 * The claim is about the directory `pty_spawn` is asked for, so that is what is asserted:
 * the request each new pane sends across the boundary. The whole application is mounted
 * with a real xterm per pane, and only the PTY boundary is stubbed, exactly as
 * `app.panemove.dom.test.tsx` stubs it: there is no Tauri here, so `ptySpawn` answers in
 * the backend's shape and records what it was asked. What this cannot show is a real shell
 * landing in that directory and `pwd` printing it; that is the real-window scenario in
 * `tests/e2e/layouts.e2e.ts` (T009), and what a spawn does with a directory that has gone
 * is `crates/tervin-app/tests/spawn_into_a_gone_directory.rs` (T007).
 *
 * The focused pane's directory is reported through `setPaneCwd`, which is what the pane's
 * `pane://cwd` listener calls once it has matched the backend's id to the pane's.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor, type RenderResult } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import { runAction } from "./App";
import * as api from "./lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "./lib/store";

/** The project the window opened in, which is where a pane goes when nothing better is known. */
const PROJECT = "/Users/dev/code/shop-api";
/** Where the focused pane's shell has `cd`ed to. */
const HERE = "/tmp/a/b";

/** The host's answer for a split, for a case that gives one of its own. */
const ANSWER: api.SpawnResponse = {
  pane_id: "backend_split",
  shell: "zsh",
  integration_installed: true,
  integration_note: null,
};

/** The directory every spawn was asked for, in order. */
let spawnedIn: (string | null | undefined)[];

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
  // jsdom does not implement it and xterm calls it when a pane takes focus.
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  resetWorkspace();
  useWorkspace.setState({ terminalProfiles: null, defaultTerminalLaunch: null });
  spawnedIn = [];

  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "environment").mockResolvedValue({
    shell: "zsh",
    project_root: PROJECT,
    home: null,
    notices: [],
    // The palette lists aliases as rows, so it reads these the moment it opens.
    aliases: { aliases: {}, functions: [], global_aliases: {}, shell: "zsh", notes: [] },
  } as unknown as api.ShellEnvironment);
  // The host's answer for a `cd` that moves no project, so the root stays where it is and
  // "the project root" means one directory for the whole of each case.
  vi.spyOn(api, "followProjectRoot").mockResolvedValue(null);
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (request) => {
    spawnedIn.push(request.cwd);
    return {
      pane_id: `backend_${spawnedIn.length}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function focusedPane(): string {
  const s = useWorkspace.getState();
  const paneId = s.tabs.find((t) => t.id === s.activeTabId)?.activePaneId;
  if (!paneId) throw new Error("no focused pane, so there is nothing to split");
  return paneId;
}

/** Where a keystroke in the focused pane lands: the textarea xterm reads input from. */
function paneInput(view: RenderResult): Element {
  const input = view.container.querySelector(
    `[data-pane="${focusedPane()}"] .xterm-helper-textarea`,
  );
  if (!input) throw new Error("the focused pane has no terminal to press keys in");
  return input;
}

/** Mount the window and wait for its first shell, which is in the project root. */
async function mountWithOnePane(): Promise<RenderResult> {
  const view = await mountApp();
  await waitFor(() => expect(spawnedIn).toHaveLength(1));
  expect(spawnedIn[0]).toBe(PROJECT);
  return view;
}

/** The focused pane's shell reports a directory, as OSC 7 does after a `cd`. */
async function reportCwd(cwd: string): Promise<void> {
  await act(async () => {
    useWorkspace.getState().setPaneCwd(focusedPane(), cwd);
  });
}

/** Run a palette row the way a person does: open it, type, Return on the best match. */
function paletteRow(view: RenderResult, query: string): void {
  act(() => useWorkspace.getState().setPalette(true));
  const input = view.getByTestId("palette-input");
  fireEvent.change(input, { target: { value: query } });
  fireEvent.keyDown(input, { key: "Enter" });
}

/** Every route FR-001 names that opens a terminal beside or instead of the focused one. */
const ROUTES: [string, (view: RenderResult) => void][] = [
  ["⌘D", (view) => pressKey(paneInput(view), "d", { meta: true })],
  ["⇧⌘D", (view) => pressKey(paneInput(view), "d", { meta: true, shift: true })],
  [
    "the header's split button",
    (view) => {
      const button = view.container.querySelector(
        `[data-pane="${focusedPane()}"] [data-testid="pane-head-split"]`,
      );
      if (!button) throw new Error("the focused pane's header has no split button");
      fireEvent.click(button);
    },
  ],
  ["the palette's Split right", (view) => paletteRow(view, "split right")],
  ["the palette's Split down", (view) => paletteRow(view, "split down")],
  ["the palette's New pane", (view) => paletteRow(view, "new pane")],
  // By action rather than by chord: the owner moved New tab to ⌘T and took ⌘T from New pane
  // (Q1), and which key reaches which action is `app.keybindings.dom.test.tsx`'s claim.
  ["New pane", () => act(() => void runAction("pane.new", focusedPane()))],
  ["New tab", () => act(() => void runAction("tab.new", focusedPane()))],
  [
    "the + making a tab",
    (view) => {
      const plus = view.container.querySelector('button[aria-label="New tab"]');
      if (!plus) throw new Error("the strip has no + for a new tab");
      fireEvent.click(plus);
    },
  ],
  [
    "the + making a pane",
    (view) => {
      act(() =>
        useWorkspace.setState({
          appearance: { ...DEFAULT_APPEARANCE, newButtonAction: "pane" },
        }),
      );
      const plus = view.container.querySelector('button[aria-label="New pane"]');
      if (!plus) throw new Error("the strip has no + for a new pane");
      fireEvent.click(plus);
    },
  ],
];

describe("a new pane opens where you are working", () => {
  it.each(ROUTES)(
    "a_split_spawns_its_shell_in_the_focused_panes_directory, by %s",
    async (_route, open) => {
      const view = await mountWithOnePane();
      await reportCwd(HERE);

      open(view);

      await waitFor(() => expect(spawnedIn).toHaveLength(2));
      expect(spawnedIn[1]).toBe(HERE);
    },
  );

  it("a_tab_a_script_asks_for_starts_in_the_project_as_it_did_and_not_beside_the_person", async () => {
    let openTab: (p: { cwd: string | null }) => void = () => {};
    vi.mocked(api.on).mockImplementation(async (event, handler) => {
      if (event === api.CTL_OPEN_TAB_EVENT) openTab = handler as typeof openTab;
      return () => {};
    });
    await mountWithOnePane();
    await reportCwd(HERE);
    act(() => openTab({ cwd: null }));
    await waitFor(() => expect(spawnedIn).toHaveLength(2));
    expect(spawnedIn[1]).toBe(PROJECT);
  });

  it("a_window_made_for_a_layout_opens_that_and_not_an_older_session_under_its_label", async () => {
    const saved = (cwd: string) => ({
      version: 1,
      savedAt: "",
      id: "layout:a",
      name: "a",
      tabs: [{ title: "t", tree: JSON.stringify({ type: "leaf", paneId: "p" }), activePaneId: "p" }],
      panes: [{ id: "p", title: "p", cwd }],
      activeTabIndex: 0,
    });
    vi.spyOn(api, "windowLabel").mockReturnValue("main-2");
    vi.spyOn(api, "workspaceLoad").mockResolvedValue(JSON.stringify(saved("/older")));
    vi.spyOn(api, "windowOpeningTake").mockResolvedValue(JSON.stringify({ layout: saved("/asked") }));
    await mountApp();
    await waitFor(() => expect(spawnedIn).toEqual(["/asked"]));
  });

  it("a_new_tab_and_a_split_each_start_where_their_own_setting_says", async () => {
    const view = await mountWithOnePane();
    await reportCwd(HERE);
    act(() => useWorkspace.getState().setAppearance({ newTabFolder: "project", newPaneFolder: "/chosen" }));

    pressKey(paneInput(view), "d", { meta: true });
    await waitFor(() => expect(spawnedIn).toHaveLength(2));
    expect(spawnedIn[1]).toBe("/chosen");
    act(() => void runAction("tab.new", focusedPane()));
    await waitFor(() => expect(spawnedIn).toHaveLength(3));
    expect(spawnedIn[2]).toBe(PROJECT);
  });

  it("a_remote_panes_split_opens_in_the_project_root", async () => {
    // A path on another machine does not exist here, so a local shell asked for it would
    // land wherever the host falls back to rather than anywhere the person meant.
    const view = await mountWithOnePane();
    act(() => {
      const s = useWorkspace.getState();
      const id = focusedPane();
      useWorkspace.setState({
        panes: { ...s.panes, [id]: { ...s.panes[id]!, remote: true, cwd: "/srv/app" } },
      });
    });

    pressKey(paneInput(view), "d", { meta: true });

    await waitFor(() => expect(spawnedIn).toHaveLength(2));
    expect(spawnedIn[1]).toBe(PROJECT);
  });

  it("a_default_profiles_directory_still_wins", async () => {
    // The person chose that directory for every new terminal; a `cd` in some other pane
    // is not a reason to overrule them.
    const view = await mountWithOnePane();
    act(() =>
      useWorkspace.setState({
        terminalProfiles: {
          path: "/config/terminals.toml",
          default_profile: "work",
          profiles: [
            {
              id: "work",
              name: "Work",
              program: null,
              args: [],
              cwd: "/profile/dir",
              env: {},
              theme_id: null,
              font_family: null,
              font_size: null,
            },
          ],
        },
        defaultTerminalLaunch: {
          program: null,
          args: [],
          cwd: "/profile/dir",
          env: [],
          description: "Work",
        } as unknown as api.TerminalLaunch,
      }),
    );
    await reportCwd(HERE);

    pressKey(paneInput(view), "d", { meta: true });

    await waitFor(() => expect(spawnedIn).toHaveLength(2));
    expect(spawnedIn[1]).toBe("/profile/dir");
  });

  it("a_pane_that_never_reported_a_directory_splits_into_the_project_root", async () => {
    // `.` is the placeholder a pane made before the environment answered carries: it names
    // no directory, and a shell spawned "in `.`" lands wherever the host process happens to
    // be.
    const view = await mountWithOnePane();
    act(() => {
      const s = useWorkspace.getState();
      const id = focusedPane();
      useWorkspace.setState({ panes: { ...s.panes, [id]: { ...s.panes[id]!, cwd: "." } } });
    });

    pressKey(paneInput(view), "d", { meta: true });

    await waitFor(() => expect(spawnedIn).toHaveLength(2));
    expect(spawnedIn[1]).toBe(PROJECT);
  });

  it("a_split_into_a_directory_that_has_gone_opens_in_the_project_root_and_says_which", async () => {
    // The host looks before it spawns and answers that it took the fallback
    // (`spawn_directory`, `crates/tervin-app/tests/spawn_into_a_gone_directory.rs`).
    const view = await mountWithOnePane();
    await reportCwd(HERE);
    vi.mocked(api.ptySpawn).mockResolvedValueOnce({ ...ANSWER, fell_back: true });

    pressKey(paneInput(view), "d", { meta: true });
    await waitFor(() => expect(api.ptySpawn).toHaveBeenCalledTimes(2));

    expect(vi.mocked(api.ptySpawn).mock.calls[1]![0]).toMatchObject({
      cwd: HERE,
      fallback_cwd: PROJECT,
    });
    await waitFor(() =>
      expect(document.body.textContent).toContain(
        `${HERE} is not there, so this shell started in ${PROJECT}.`,
      ),
    );
    expect(useWorkspace.getState().panes[focusedPane()]?.cwd).toBe(PROJECT);
    // So the next split is asked for the directory this one is really in.
    pressKey(paneInput(view), "d", { meta: true });
    await waitFor(() => expect(spawnedIn).toHaveLength(2));
    expect(spawnedIn[1]).toBe(PROJECT);
  });

  it("a_directory_the_shell_reports_before_the_spawn_answers_is_the_panes", async () => {
    // Through the listener itself: the report names the host's id, which the pane learns only
    // from the answer.
    const heard: ((payload: unknown) => void)[] = [];
    vi.mocked(api.on).mockImplementation((name, handler) => {
      if (name === "pane://cwd") heard.push(handler as (payload: unknown) => void);
      return Promise.resolve(() => {});
    });
    const view = await mountWithOnePane();
    await reportCwd(HERE);
    let answer!: (response: api.SpawnResponse) => void;
    vi.mocked(api.ptySpawn).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    pressKey(paneInput(view), "d", { meta: true });
    await waitFor(() => expect(api.ptySpawn).toHaveBeenCalledTimes(2));

    const report = (paneId: string, cwd: string) =>
      heard.forEach((hear) => hear({ paneId, cwd, host: null }));
    await act(async () => {
      report(ANSWER.pane_id, "/from/its/startup/file");
      report("another_pane", "/somewhere/else");
      answer({ ...ANSWER, fell_back: true });
    });
    expect(useWorkspace.getState().panes[focusedPane()]?.cwd).toBe("/from/its/startup/file");
  });

  it("what_is_typed_into_a_new_pane_before_its_shell_answers_reaches_that_shell_in_order", async () => {
    const view = await mountWithOnePane();
    let answer!: (response: api.SpawnResponse) => void;
    vi.mocked(api.ptySpawn).mockReturnValueOnce(new Promise((resolve) => (answer = resolve)));
    const type = (text: string) => {
      for (const c of text) fireEvent.keyPress(paneInput(view), { key: c, charCode: c.charCodeAt(0) });
    };
    pressKey(paneInput(view), "d", { meta: true });
    // Before the pane has even asked for a shell, and again while the shell is starting.
    type("l");
    expect(api.ptySpawn).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(api.ptySpawn).toHaveBeenCalledTimes(2));
    type("s");
    expect(api.ptyWrite).not.toHaveBeenCalled();
    await act(async () => answer(ANSWER));
    type("!");

    const sent = vi.mocked(api.ptyWrite).mock.calls;
    expect(sent.map(([to]) => to)).toEqual([ANSWER.pane_id, ANSWER.pane_id, ANSWER.pane_id]);
    expect(sent.map(([, bytes]) => new TextDecoder().decode(bytes)).join("")).toBe("ls!");
  });

  it("what_was_typed_for_a_shell_that_never_started_is_not_kept_for_the_next_one", async () => {
    const view = await mountWithOnePane();
    let fail!: (reason: unknown) => void;
    vi.mocked(api.ptySpawn).mockReturnValueOnce(new Promise((_, reject) => (fail = reject)));
    pressKey(paneInput(view), "d", { meta: true });
    await waitFor(() => expect(api.ptySpawn).toHaveBeenCalledTimes(2));
    fireEvent.keyPress(paneInput(view), { key: "x", charCode: 120 });
    await act(async () => fail(new Error("no such shell")));
    fireEvent.keyPress(paneInput(view), { key: "y", charCode: 121 });
    expect(api.ptyWrite).not.toHaveBeenCalled();
  });

  it("a_pane_opened_in_a_directory_somebody_named_is_given_no_fallback", async () => {
    // A Task's worktree that has gone must not become a shell in the person's own checkout.
    const view = await mountWithOnePane();
    vi.spyOn(api, "fsListDir").mockRejectedValue({ code: "read_dir", message: "not a directory" });
    await act(() => useWorkspace.getState().openTaskTab({ title: "T", worktree: "/wt/task-42" }));
    await waitFor(() => expect(spawnedIn).toHaveLength(2));
    expect(vi.mocked(api.ptySpawn).mock.calls[1]![0]).toMatchObject({
      cwd: "/wt/task-42",
      fallback_cwd: null,
    });
    view.unmount();
  });
});
