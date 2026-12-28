/**
 * @vitest-environment jsdom
 *
 * Launch configurations in the Connections panel.
 *
 * Three claims, in the order a user meets them.
 *
 * **Saving keeps the arrangement, not a list of panes.** The form collects a name and an
 * optional command per pane, and what reaches the workspace table is the tree — `edit |
 * (build / serve)` — with each pane's command attached to the pane it was typed against.
 *
 * **Opening it produces the arrangement again.** One tab, three panes, the same nesting.
 * Beside what was already open rather than instead of it: Launch is not Restore, and a
 * button that silently closed the tabs someone was working in would be unrecoverable.
 *
 * **A stored command is shown before it runs, and is not run here.** It appears on the
 * row before the launch, and after the launch it is still *pending* on the pane — held,
 * not sent. Nothing in this file writes a byte to a PTY, which is asserted rather than
 * assumed. The other half of that claim — that when it does go in, it goes onto a prompt
 * without a newline — is `terminal-storedcommand.dom.test.tsx`, because it needs a real
 * terminal and a real OSC 133;B to make it.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { fromWorkspace, type LaunchConfiguration } from "../lib/layouts";
import { leaf, listPanes, splitPane, type PaneNode } from "../lib/panes";
import { useWorkspace } from "../lib/store";
import { ConnectionsPanel } from "./ConnectionsPanel";

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

/** A workspace holding one tab of `edit | (build / serve)` — the shape a list cannot hold. */
function threePaneWorkspace() {
  const twoWide = splitPane(leaf("edit"), "edit", "row", "build");
  const root = splitPane(twoWide, "build", "column", "serve");
  useWorkspace.setState({
    tabs: [
      { id: "t1", title: "api", titlePinned: false, root, activePaneId: "build", zoomedPaneId: null },
    ],
    activeTabId: "t1",
    panes: {
      edit: paneRecord("edit"),
      build: paneRecord("build", { profileId: "work" }),
      serve: paneRecord("serve"),
    },
  });
  return root;
}

function paneRecord(id: string, over: Record<string, unknown> = {}) {
  return {
    id,
    title: id,
    cwd: `/proj/${id}`,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
    ...over,
  } as ReturnType<typeof useWorkspace.getState>["panes"][string];
}

/** A stored configuration, built through the real model rather than hand-written JSON. */
function stored(commands: Record<string, string> = {}): LaunchConfiguration {
  const before = useWorkspace.getState();
  threePaneWorkspace();
  const config = fromWorkspace(useWorkspace.getState(), {
    id: "layout:api",
    name: "API service",
    savedAt: "2026-08-12T09:30:00.000Z",
    commands,
  });
  useWorkspace.setState({ tabs: before.tabs, panes: before.panes, activeTabId: before.activeTabId });
  return config;
}

/** Nesting and names, so a tree can be compared without comparing generated ids. */
function shape(node: PaneNode, name: (paneId: string) => string): unknown {
  if (node.type === "leaf") return name(node.paneId);
  return { [node.direction]: node.children.map((child) => shape(child, name)) };
}

beforeEach(() => {
  vi.spyOn(api, "sshKeyStatus").mockResolvedValue([]);
  vi.spyOn(api, "connectionProfiles").mockResolvedValue({ profiles: [], unreadable: [] });
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  useWorkspace.setState({
    tabs: [],
    panes: {},
    activeTabId: null,
    layouts: null,
    notices: [],
    terminalProfiles: null,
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

afterEach(cleanup);

/** The listing the panel reads, with the saved session in it — which is not one of these. */
function listing(configs: LaunchConfiguration[]) {
  vi.spyOn(api, "workspaceList").mockResolvedValue([
    ...configs.map((c) => [c.id, c.name] as [string, string]),
    ["last-session", "Last session"],
  ]);
  vi.spyOn(api, "workspaceLoad").mockImplementation(async (id) => {
    const found = configs.find((c) => c.id === id);
    return found ? JSON.stringify(found) : null;
  });
}

function buttonNamed(container: HTMLElement, label: string): HTMLButtonElement {
  const found = [...container.querySelectorAll("button")].find((b) => b.textContent === label);
  if (!found) throw new Error(`no button labelled ${label}`);
  return found as HTMLButtonElement;
}

describe("saving the arrangement you are in", () => {
  it("what_is_typed_while_the_other_windows_answer_is_kept_and_their_panes_are_listed", async () => {
    listing([]);
    threePaneWorkspace();
    vi.spyOn(api, "workspaceWindows").mockResolvedValue(["main", "main-2"]);
    let answer: (p: api.ArrangementAnswer) => void = () => {};
    vi.spyOn(api, "on").mockImplementation(async (_event, handler) => {
      answer = handler as typeof answer;
      return () => {};
    });
    const ask = vi.spyOn(api, "arrangementAsk").mockResolvedValue(undefined);

    const { container, getByLabelText, findByLabelText, findByRole } = render(<ConnectionsPanel />);
    await waitFor(() => expect(api.workspaceList).toHaveBeenCalled());
    fireEvent.click(buttonNamed(container, "Save this arrangement"));
    fireEvent.click(await findByRole("switch", { name: "Every window, not only this one" }));
    await waitFor(() => expect(ask).toHaveBeenCalled());
    fireEvent.change(getByLabelText("Arrangement name"), { target: { value: "All of it" } });
    answer({
      id: ask.mock.calls[0]![0],
      window: "main-2",
      arrangement: { tabs: [{ title: "x" }], panes: [{ id: "far", title: "Far", cwd: "/w" }] },
    });
    expect(await findByLabelText("Command for Far")).toBeTruthy();
    expect((getByLabelText("Arrangement name") as HTMLInputElement).value).toBe("All of it");
  });

  it("a_place_for_an_answer_is_asked_about_and_saved_as_the_kind_its_name_says", async () => {
    listing([]);
    threePaneWorkspace();
    const save = vi.spyOn(api, "workspaceSave").mockResolvedValue(undefined);
    vi.spyOn(api, "workspaceWindows").mockResolvedValue(["main"]);
    // The host's own scanner answers this; here it answers for the one command below.
    vi.spyOn(api, "templateQuestions").mockImplementation(async (commands) => (commands.length ? ["branch", "port"] : []));

    const { container, getByLabelText, findByLabelText } = render(<ConnectionsPanel />);
    await waitFor(() => expect(api.workspaceList).toHaveBeenCalled());
    fireEvent.click(buttonNamed(container, "Save this arrangement"));
    fireEvent.change(getByLabelText("Arrangement name"), { target: { value: "Ask" } });
    fireEvent.change(getByLabelText("Command for serve"), { target: { value: "serve {{branch}} {{port}}" } });
    expect((await findByLabelText("{{branch}}")).textContent).toContain("Ask for a branch");
    fireEvent.click(buttonNamed(container, "Save"));

    await waitFor(() => expect(save).toHaveBeenCalled());
    expect(JSON.parse(save.mock.calls[0]![2]).questions).toEqual([
      { name: "branch", kind: "branch" },
      { name: "port", kind: "text" },
    ]);
  });

  it("stores_the_tree_and_the_command_typed_against_each_pane", async () => {
    listing([]);
    threePaneWorkspace();
    const save = vi.spyOn(api, "workspaceSave").mockResolvedValue(undefined);

    const { container, getByLabelText } = render(<ConnectionsPanel />);
    await waitFor(() => expect(api.workspaceList).toHaveBeenCalled());

    fireEvent.click(buttonNamed(container, "Save this arrangement"));
    fireEvent.change(getByLabelText("Arrangement name"), { target: { value: "API service" } });
    // One field per pane, named after the pane it belongs to — so a command cannot be
    // attached to a pane the user was not looking at.
    fireEvent.change(getByLabelText("Command for edit"), { target: { value: "nvim ." } });
    fireEvent.change(getByLabelText("Command for serve"), { target: { value: "npm run dev" } });
    fireEvent.click(buttonNamed(container, "Save"));

    await waitFor(() => expect(save).toHaveBeenCalled());
    const [id, name, json] = save.mock.calls[0]!;
    expect(id.startsWith("layout:")).toBe(true);
    expect(name).toBe("API service");

    const document = JSON.parse(json) as LaunchConfiguration;
    expect(document.panes.map((p) => p.id).sort()).toEqual(["build", "edit", "serve"]);
    expect(document.panes.find((p) => p.id === "edit")?.command).toBe("nvim .");
    expect(document.panes.find((p) => p.id === "serve")?.command).toBe("npm run dev");
    // Left blank, so nothing is stored against it rather than an empty line that would
    // be typed as nothing at all.
    expect(document.panes.find((p) => p.id === "build")?.command).toBeUndefined();
    expect(shape(JSON.parse(document.tabs[0]!.tree), (paneId) => paneId)).toEqual({
      row: ["edit", { column: ["build", "serve"] }],
    });
  });

  it("refuses_a_nameless_arrangement_with_a_sentence_rather_than_a_dead_button", async () => {
    listing([]);
    threePaneWorkspace();
    const save = vi.spyOn(api, "workspaceSave").mockResolvedValue(undefined);

    const { container, getByLabelText, queryByLabelText } = render(<ConnectionsPanel />);
    await waitFor(() => expect(api.workspaceList).toHaveBeenCalled());
    fireEvent.click(buttonNamed(container, "Save this arrangement"));
    fireEvent.change(getByLabelText("Command for edit"), { target: { value: "nvim ." } });
    fireEvent.click(buttonNamed(container, "Save"));

    await waitFor(() =>
      expect(useWorkspace.getState().notices.some((n) => n.includes("needs a name"))).toBe(
        true,
      ),
    );
    expect(save).not.toHaveBeenCalled();
    // The form is still up with what was typed in it, rather than having been thrown away
    // along with the refusal.
    expect((queryByLabelText("Command for edit") as HTMLInputElement | null)?.value).toBe(
      "nvim .",
    );
  });
});

describe("launching a saved arrangement", () => {
  it("opens_one_tab_of_three_panes_in_the_shape_it_was_saved_in", async () => {
    listing([stored({ edit: "nvim .", serve: "npm run dev" })]);
    // Something already open, so "beside" is what gets asserted rather than assumed.
    useWorkspace.setState({
      tabs: [
        {
          id: "existing",
          title: "scratch",
          titlePinned: false,
          root: leaf("kept"),
          activePaneId: "kept",
          zoomedPaneId: null,
        },
      ],
      activeTabId: "existing",
      panes: { kept: paneRecord("kept") },
    });

    const { container } = render(<ConnectionsPanel />);
    await waitFor(() => expect(container.textContent).toContain("API service"));

    fireEvent.click(buttonNamed(container, "Launch"));

    const after = useWorkspace.getState();
    expect(after.tabs).toHaveLength(2);
    const opened = after.tabs[1]!;
    expect(listPanes(opened.root!)).toHaveLength(3);
    expect(after.panes.kept).toBeDefined();

    const nameOf = (paneId: string) => after.panes[paneId]!.title;
    expect(shape(opened.root!, nameOf)).toEqual({ row: ["edit", { column: ["build", "serve"] }] });
    // Fresh panes, not the saved ids: those name processes that were never started.
    expect(listPanes(opened.root!)).not.toContain("edit");
    expect(after.activeTabId).toBe(opened.id);
  });

  it("shows_a_stored_command_before_it_is_launched_and_does_not_send_it_after", async () => {
    listing([stored({ edit: "nvim .", serve: "npm run dev" })]);

    const { container } = render(<ConnectionsPanel />);
    await waitFor(() => expect(container.textContent).toContain("API service"));

    // Before the launch: the row says what it will type. A command that first became
    // visible by appearing in a terminal would be a command nobody agreed to.
    expect(container.textContent).toContain("nvim .");
    expect(container.textContent).toContain("npm run dev");

    fireEvent.click(buttonNamed(container, "Launch"));

    const panes = Object.values(useWorkspace.getState().panes);
    expect(panes.find((p) => p.title === "edit")?.pendingCommand).toBe("nvim .");
    expect(panes.find((p) => p.title === "serve")?.pendingCommand).toBe("npm run dev");
    expect(panes.find((p) => p.title === "build")?.pendingCommand).toBeUndefined();
    // Held, not sent. Nothing has reached a PTY, and nothing will until the pane's own
    // shell reports a prompt to type onto.
    expect(api.ptyWrite).not.toHaveBeenCalled();
  });

  it("names_a_terminal_profile_it_needs_and_this_machine_no_longer_has", async () => {
    listing([stored()]);
    useWorkspace.setState({
      terminalProfiles: { path: "/tmp/terminals.toml", default_profile: null, profiles: [] },
    });

    const { container } = render(<ConnectionsPanel />);
    await waitFor(() => expect(container.textContent).toContain("API service"));

    // Said on the row, before the launch, because this is the one thing about a saved
    // arrangement that goes stale without anyone touching it.
    expect(container.textContent).toContain("terminals.toml");
    expect(container.textContent).toContain("“build”");

    fireEvent.click(buttonNamed(container, "Launch"));
    // And again as a notice, because the panel is an overlay and closes over the panes
    // the sentence is about.
    await waitFor(() =>
      expect(
        useWorkspace.getState().notices.some((n) => n.includes("no longer in terminals.toml")),
      ).toBe(true),
    );
    // The pane still opens: what it runs was saved with the arrangement.
    expect(Object.values(useWorkspace.getState().panes)).toHaveLength(3);
  });

  it("does_not_offer_the_saved_session_as_an_arrangement", async () => {
    // Both live in the `workspaces` table. Offering the last session here would make
    // "Forget" delete it, which is not what that button says it does.
    listing([]);
    const { container } = render(<ConnectionsPanel />);
    await waitFor(() => expect(api.workspaceList).toHaveBeenCalled());
    await waitFor(() => expect(container.textContent).toContain("None yet"));
    expect(container.textContent).not.toContain("Last session");
    expect(api.workspaceLoad).not.toHaveBeenCalledWith("last-session");
  });

  it("forgets_one_without_touching_anything_that_is_open", async () => {
    listing([stored()]);
    const forget = vi.spyOn(api, "workspaceDelete").mockResolvedValue(undefined);
    threePaneWorkspace();

    const { container } = render(<ConnectionsPanel />);
    await waitFor(() => expect(container.textContent).toContain("API service"));
    fireEvent.click(buttonNamed(container, "Forget"));

    await waitFor(() => expect(forget).toHaveBeenCalledWith("layout:api"));
    await waitFor(() => expect(container.textContent).not.toContain("API service"));
    expect(useWorkspace.getState().tabs).toHaveLength(1);
    expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(3);
  });

  it("keeps_a_row_it_cannot_read_visible_instead_of_dropping_it", async () => {
    // A row that vanishes is a row the user saves again and then finds twice.
    vi.spyOn(api, "workspaceList").mockResolvedValue([["layout:broken", "Half a thing"]]);
    vi.spyOn(api, "workspaceLoad").mockResolvedValue("{ truncated");

    const { container } = render(<ConnectionsPanel />);
    await waitFor(() => expect(container.textContent).toContain("Half a thing"));
    expect(container.textContent).toContain("save the arrangement again");
  });
});

describe("layouts that belong to a project (spec 051, US7)", () => {
  /** `stored()`, saved as though the window had been in `root`. */
  function storedUnder(id: string, name: string, root: string): LaunchConfiguration {
    return { ...stored(), id, name, projectRoot: root };
  }

  it("this_projects_layouts_are_listed_first_under_its_name", async () => {
    // Listed in the table's order (most recently written first), and the project the
    // window is in pulls its own to the top, each row saying whose it is.
    listing([
      storedUnder("layout:web", "Web dev", "/code/shop-web"),
      storedUnder("layout:api", "API dev", "/code/shop-api"),
    ]);
    useWorkspace.setState({
      environment: { aliases: {}, project_root: "/code/shop-api" } as unknown as ReturnType<
        typeof useWorkspace.getState
      >["environment"],
    });

    const { container } = render(<ConnectionsPanel />);
    await waitFor(() => expect(container.textContent).toContain("Web dev"));

    const rows = [...container.querySelectorAll('[data-testid="connection-row"]')]
      .map((row) => row.textContent ?? "")
      .filter((text) => text.includes(" dev"));
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain("API dev");
    expect(rows[0]).toContain("shop-api");
    expect(rows[1]).toContain("Web dev");
    expect(rows[1]).toContain("shop-web");
  });
});

