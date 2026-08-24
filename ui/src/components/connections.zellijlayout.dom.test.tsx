/**
 * @vitest-environment jsdom
 *
 * Importing a zellij layout from Connections.
 *
 * Spec 35.3 asks for zellij's KDL layout files to arrive as a Tervin pane arrangement —
 * "not an emulation of zellij: the layout is geometry, and geometry is portable" — and
 * three things have to be true of that for it to be worth having.
 *
 * **The shape that opens is the file's shape.** Nesting and fractions both: a tab that
 * is a narrow column beside a stacked pair opens as exactly that, rather than as three
 * panes in reading order. The tree is asserted through the store, so what is checked is
 * the arrangement the workspace holds and not a rendering of it.
 *
 * **A file that is not a layout says why, where the button was.** The host's refusal is
 * one sentence naming the file and ending "Nothing was imported."; it is shown as
 * written, and nothing opens.
 *
 * **A command a layout carries is never submitted.** It arrives as the pane's
 * `pendingCommand` — typed at that pane's prompt when the shell reports one, and
 * pressing Return is the user's. Nothing in this file writes a byte to a PTY, which is
 * asserted rather than assumed: a layout arrives with a `git clone`, so this is the one
 * claim in the slice where being wrong is somebody else's command running.
 *
 * What is mocked and why. `@tauri-apps/plugin-dialog` is an OS file dialog, and
 * `zellij_layout_import` is a disk read by a parser that has its own tests against real
 * layout files — including one a real zellij 0.44.3 dumped. The wire shape the mock
 * returns is not invented here: it is what
 * `the_json_that_crosses_ipc_is_the_tree_ui_src_lib_panes_draws` in
 * `crates/session-manager/src/zellij_layout.rs` pins on the other side. Everything
 * between the two — the panel, the store, the tree — is live.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { listPanes, type PaneNode } from "../lib/panes";
import { useWorkspace } from "../lib/store";
import { ConnectionsPanel } from "./ConnectionsPanel";

const chooseFile = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: chooseFile }));

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

/**
 * A layout of two tabs: `files | (editor / server)`, and a second tab of one pane.
 *
 * The narrow first pane and the uneven stack are the point — an import that dropped the
 * fractions would still pass a test that only compared nesting.
 */
const TWO_TABS: api.ZellijLayoutImport = {
  source: "~/dev/api/layout.kdl",
  notes: [
    "A pane in this layout runs the zellij plugin `zellij:tab-bar`. A plugin is a " +
      "program of zellij's own, not a command a shell can run, so the pane was not imported.",
  ],
  tabs: [
    {
      name: "edit",
      cwd: "/proj",
      root: {
        type: "split",
        direction: "row",
        fractions: [0.25, 0.75],
        children: [
          { type: "leaf", name: "files", cwd: "/proj", command: null },
          {
            type: "split",
            direction: "column",
            fractions: [0.6, 0.4],
            children: [
              { type: "leaf", name: "editor", cwd: "/proj/src", command: null },
              { type: "leaf", name: "server", cwd: "/proj", command: "npm run dev" },
            ],
          },
        ],
      },
    },
    {
      name: null,
      cwd: null,
      root: { type: "leaf", name: null, cwd: "/proj/logs", command: null },
    },
  ],
};

/** Nesting and names, so a tree can be compared without comparing generated ids. */
function shape(node: PaneNode, name: (paneId: string) => string): unknown {
  if (node.type === "leaf") return name(node.paneId);
  return { [node.direction]: node.children.map((child) => shape(child, name)) };
}

beforeEach(() => {
  chooseFile.mockReset();
  vi.spyOn(api, "sshKeyStatus").mockResolvedValue([]);
  vi.spyOn(api, "connectionProfiles").mockResolvedValue({ profiles: [], unreadable: [] });
  vi.spyOn(api, "workspaceList").mockResolvedValue([]);
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  useWorkspace.setState({
    tabs: [],
    panes: {},
    activeTabId: null,
    layouts: null,
    notices: [],
    terminalProfiles: null,
    environment: {
      shell: "/bin/zsh",
      integration: [],
      aliases: {
        aliases: {},
        functions: [],
        global_aliases: {},
        shell: null,
        notes: [],
        enumerated: false,
      },
      project_root: "/proj",
      home: "/Users/someone",
      notices: [],
      completion: null,
      supervisor: { kind: "window", socket: null, reason: "no daemon", lost: null },
      version: "0.1.0",
    },
    connections: {
      shells: [],
      ssh_hosts: [],
      ssh_warnings: [],
      multiplexers: [],
      serial: [],
      wsl: [],
      tmux_control_mode: { level: "unknown" },
      zellij: { level: "unknown" },
    },
  });
});

afterEach(cleanup);

function buttonNamed(container: HTMLElement, label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((b) => b.textContent === label);
  if (!found) throw new Error(`no button labelled ${label}`);
  return found as HTMLButtonElement;
}

/** Render the panel, press Import, and wait for whatever the import settled into. */
async function importLayout(container: HTMLElement) {
  fireEvent.click(buttonNamed(container, "Import a zellij layout…"));
  await waitFor(() => expect(chooseFile).toHaveBeenCalled());
}

describe("importing a zellij layout", () => {
  it("opens_a_tab_per_tab_in_the_split_shape_and_the_fractions_the_file_names", async () => {
    chooseFile.mockResolvedValue("/Users/someone/dev/api/layout.kdl");
    const read = vi.spyOn(api, "zellijLayoutImport").mockResolvedValue(TWO_TABS);
    // Something already open, so "beside" is asserted rather than assumed: an import is
    // not a restore, and it must not close the tab somebody is working in.
    useWorkspace.setState({
      tabs: [
        {
          id: "existing",
          title: "scratch",
          titlePinned: false,
          root: { type: "leaf", id: "n0", paneId: "kept" },
          activePaneId: "kept",
          zoomedPaneId: null,
        },
      ],
      activeTabId: "existing",
      panes: {
        kept: {
          id: "kept",
          title: "kept",
          cwd: "/proj",
          threadId: null,
          exited: false,
          exitCode: null,
          bell: false,
        },
      },
    });

    const { container } = render(<ConnectionsPanel />);
    await waitFor(() => expect(api.workspaceList).toHaveBeenCalled());
    await importLayout(container);

    await waitFor(() => expect(useWorkspace.getState().tabs).toHaveLength(3));
    expect(read).toHaveBeenCalledWith("/Users/someone/dev/api/layout.kdl");

    const after = useWorkspace.getState();
    expect(after.panes.kept).toBeDefined();

    const [edit, logs] = after.tabs.slice(1);
    const nameOf = (paneId: string) => after.panes[paneId]!.title;
    expect(shape(edit!.root!, nameOf)).toEqual({
      row: ["files", { column: ["editor", "server"] }],
    });
    // The geometry, which is the half of a layout that is worth importing at all.
    const root = edit!.root as Extract<PaneNode, { type: "split" }>;
    expect(root.sizes).toEqual([0.25, 0.75]);
    const stacked = root.children[1] as Extract<PaneNode, { type: "split" }>;
    expect(stacked.sizes).toEqual([0.6, 0.4]);

    // A tab the layout named nothing is called after the file rather than "Tab #1":
    // zellij's numbering is zellij's, and is not in the file.
    expect(edit!.title).toBe("edit");
    expect(logs!.title).toBe("layout.kdl");
    expect(listPanes(logs!.root!)).toHaveLength(1);

    // Each pane opens where the layout said, and the import lands on the layout's own
    // first tab rather than on whichever tab happens to be last.
    expect(after.panes[listPanes(edit!.root!)[1]!]!.cwd).toBe("/proj/src");
    expect(after.panes[listPanes(logs!.root!)[0]!]!.cwd).toBe("/proj/logs");
    expect(after.activeTabId).toBe(edit!.id);
  });

  it("resolves_a_relative_directory_against_the_project_and_a_tilde_against_home", async () => {
    // The two cases a layout can name that are not a directory on their own. zellij
    // resolves a relative `cwd` against the directory the session was started in, which
    // is not a thing this window has — the project root stands in for it, because
    // launching zellij from here is what would have resolved `backend` to this project's
    // `backend`. A `~` is a shell's expansion rather than a path, and the host reported
    // the home directory this window expands it against.
    chooseFile.mockResolvedValue("/Users/someone/dev/api/relative.kdl");
    vi.spyOn(api, "zellijLayoutImport").mockResolvedValue({
      source: "~/dev/api/relative.kdl",
      notes: [],
      tabs: [
        {
          name: "work",
          cwd: null,
          root: {
            type: "split",
            direction: "column",
            fractions: [0.5, 0.5],
            children: [
              { type: "leaf", name: "rel", cwd: "backend", command: null },
              { type: "leaf", name: "tilde", cwd: "~/notes", command: null },
            ],
          },
        },
      ],
    });

    const { container } = render(<ConnectionsPanel />);
    await waitFor(() => expect(api.workspaceList).toHaveBeenCalled());
    await importLayout(container);
    await waitFor(() => expect(useWorkspace.getState().tabs).toHaveLength(1));

    const panes = Object.values(useWorkspace.getState().panes);
    expect(panes.find((p) => p.title === "rel")?.cwd).toBe("/proj/backend");
    expect(panes.find((p) => p.title === "tilde")?.cwd).toBe("/Users/someone/notes");
  });

  it("says_in_the_panel_what_the_layout_carried_that_the_panes_did_not", async () => {
    chooseFile.mockResolvedValue("/Users/someone/dev/api/layout.kdl");
    vi.spyOn(api, "zellijLayoutImport").mockResolvedValue(TWO_TABS);

    const { container } = render(<ConnectionsPanel />);
    await waitFor(() => expect(api.workspaceList).toHaveBeenCalled());
    await importLayout(container);

    // The host's own sentence about the plugin pane, whole: an import that came back
    // with fewer panes than the file describes is one the user would have to diff by eye.
    await waitFor(() =>
      expect(useWorkspace.getState().notices).toContain(TWO_TABS.notes[0]!),
    );
    // And what was opened, counted rather than claimed.
    await waitFor(() =>
      expect(container.textContent).toContain("Opened 2 tabs from ~/dev/api/layout.kdl."),
    );
  });

  it("types_a_command_the_layout_carries_at_the_pane_and_submits_nothing", async () => {
    chooseFile.mockResolvedValue("/Users/someone/dev/api/layout.kdl");
    vi.spyOn(api, "zellijLayoutImport").mockResolvedValue(TWO_TABS);

    const { container } = render(<ConnectionsPanel />);
    await waitFor(() => expect(api.workspaceList).toHaveBeenCalled());
    await importLayout(container);
    await waitFor(() => expect(useWorkspace.getState().tabs).toHaveLength(2));

    const panes = Object.values(useWorkspace.getState().panes);
    expect(panes.find((p) => p.title === "server")?.pendingCommand).toBe("npm run dev");
    expect(panes.find((p) => p.title === "editor")?.pendingCommand).toBeUndefined();
    // Held, not sent. A layout arrives with a `git clone`, so nothing may reach a PTY
    // until the pane's own shell reports a prompt and the user presses Return — and the
    // carriage return is never Tervin's to add.
    expect(api.ptyWrite).not.toHaveBeenCalled();
    for (const call of vi.mocked(api.ptyWrite).mock.calls) {
      expect(String(call[1])).not.toContain("\r");
    }
  });

  it("shows_the_hosts_refusal_word_for_word_and_opens_nothing", async () => {
    const refusal =
      "~/dev/api/broken.kdl is not KDL Tervin can read. The parser stopped at line 4: " +
      "Expected a valid node entry. A zellij layout is a KDL file. Nothing was imported.";
    chooseFile.mockResolvedValue("/Users/someone/dev/api/broken.kdl");
    vi.spyOn(api, "zellijLayoutImport").mockRejectedValue({
      message: refusal,
      code: "not_a_layout",
    });

    const { container, getByTestId } = render(<ConnectionsPanel />);
    await waitFor(() => expect(api.workspaceList).toHaveBeenCalled());
    await importLayout(container);

    // Verbatim. Summarising it into "could not import that file" would throw away the
    // half of the sentence that says what to do about it.
    await waitFor(() => expect(getByTestId("zellij-layout-message").textContent).toBe(refusal));
    expect(useWorkspace.getState().tabs).toHaveLength(0);
    expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(0);
  });

  it("treats_a_dismissed_dialog_as_an_answer_rather_than_a_failure", async () => {
    // Null is somebody pressing Cancel. A message would be the app complaining about a
    // decision the user made on purpose.
    chooseFile.mockResolvedValue(null);
    const read = vi.spyOn(api, "zellijLayoutImport").mockResolvedValue(TWO_TABS);

    const { container, queryByTestId } = render(<ConnectionsPanel />);
    await waitFor(() => expect(api.workspaceList).toHaveBeenCalled());
    await importLayout(container);

    expect(read).not.toHaveBeenCalled();
    expect(queryByTestId("zellij-layout-message")).toBeNull();
    expect(useWorkspace.getState().tabs).toHaveLength(0);
    expect(useWorkspace.getState().notices).toHaveLength(0);
  });
});
