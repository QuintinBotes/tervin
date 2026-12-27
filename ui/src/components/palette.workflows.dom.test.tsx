/**
 * @vitest-environment jsdom
 *
 * A committed workflow and a committed notebook, found in the palette by their own names.
 *
 * The exit condition for this slice is one sentence — "typing a workflow name in the
 * palette offers to run it" — and the whole of the work is in what *offers* means. Every
 * other row in every picker fills the pane and stops there (`CLAUDE.md`), and a
 * palette row that submitted a three-step sequence on Return would be the most dangerous
 * control in the product: reachable by fuzzy match from two characters, with no screen in
 * between showing what the three lines are.
 *
 * So the claim each test makes is a pair. The row is there, under the right category, with
 * the right count beside it — and after it is activated the surface that shows the command
 * lines is on screen and `pty_write` has not been called once. The second half is the one
 * that matters: a route that reported a plan and typed it anyway would satisfy every
 * assertion about text on screen.
 *
 * The app is mounted whole, so the row, the store and the panel are the product's own —
 * only the Tauri boundary is replaced. The pane is spawned and observed before anything is
 * typed into the palette, deliberately: Run being *enabled* on the review screen is what
 * makes "nothing was written" a claim about the palette rather than about a workspace that
 * had nowhere to write to.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor, type RenderResult } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { paneObservability } from "./TerminalPane";

/** The id `pty_spawn` answers with. Every backend event names this one. */
const BACKEND_PANE = "backend_palette";
const PROJECT = "~/fixture";
const WORKFLOW = "workflows/release.yaml";
const NOTEBOOK = "notebooks/database.md";
/** The three lines the workflow holds, and the three a run would submit. */
const STEPS = ["cargo test --workspace", "cargo fmt --check", "git tag v0.1.0"];
/** The notebook's single runnable cell. */
const CELL = "docker compose up -d db";

/** Every `pty_write`, as the text it carried. Empty is the assertion in every test here. */
let written: string[];
/** What the fixture directory says the user has answered about `.tervin/`. */
let consent: api.WorkspaceConsent;
/** What the project listing in the store holds — the rows the palette is drawn from. */
let inDirectory: api.WorkflowView[];
/**
 * What `workflows` answers with when the panel opens.
 *
 * Separate from the listing above rather than derived from it, because the two are read
 * at different moments and the gap between them is a case with its own test: the palette
 * offers what the project had when it was opened, and the panel reads the directory again
 * as it opens.
 */
let listed: api.WorkflowView[];

function workflow(): api.WorkflowView {
  return {
    path: WORKFLOW,
    name: "Cut a release",
    description: "Test, check formatting, tag.",
    tags: [],
    format: "steps",
    steps: STEPS.map((command) => ({ name: null, command })),
    parameters: [],
    unused_arguments: [],
    unrecognised: [],
    source_url: null,
    shells: [],
    bytes: 240,
    extension: null,
  };
}

/** A second workflow, for the case where one panel is asked about two of them. */
function deps(): api.WorkflowView {
  return {
    ...workflow(),
    path: "workflows/deps.yaml",
    name: "Update deps",
    description: null,
    steps: [{ name: null, command: "cargo update" }],
  };
}

/** One directory entry, as discovery reports a workflow file. */
function entryFor(view: api.WorkflowView): api.WorkspaceEntry {
  return {
    path: view.path,
    member: "workflow",
    name: view.name,
    description: view.description,
    commands: view.steps,
    triggers: [], routing: [],
    panes: null,
    bytes: view.bytes,
  };
}

/** The listing the store holds after the project was opened, as the palette reads it. */
function directory(): api.WorkspaceDirectory {
  return {
    project_root: PROJECT,
    present: true,
    entries: [
      ...inDirectory.map(entryFor),
      {
        path: NOTEBOOK,
        member: "notebook",
        name: "Bring the database up",
        description: null,
        commands: [{ name: null, command: CELL }],
        triggers: [], routing: [],
        panes: null,
        bytes: 512,
      },
      // A member with no surface that takes one by name. It is in the fixture so the
      // absence of a row for it is asserted against a directory that actually holds one.
      {
        path: "layouts/desk.json",
        member: "layout",
        name: "Desk",
        description: null,
        commands: [],
        triggers: [], routing: [],
        panes: 3,
        bytes: 128,
      },
    ],
    problems: [],
    truncated: false,
    policy: null,
    trigger_problems: [],
    command_count: 4,
    consent,
    digest: "fixture-digest",
    consent_key: "workspace_dir.consent:/fixture",
    revision: 0,
  };
}

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that nothing collapses; width is not this file's question.
  setWindowWidth(1400);
});

beforeEach(() => {
  resetWorkspace();
  written = [];
  consent = { state: "given", at: "2026-08-15T09:00:00Z" };
  inDirectory = [workflow()];
  listed = [workflow()];

  vi.spyOn(api, "ptyWrite").mockImplementation(async (_paneId, data) => {
    written.push(new TextDecoder().decode(data));
  });
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockReturnValue(undefined);
  vi.spyOn(api, "on").mockResolvedValue(() => {});
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: BACKEND_PANE,
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  // The palette asks the file index on every keystroke. `.tervin/` is hidden and the
  // walker skips hidden directories, so the real answer for these queries is no files —
  // which is what makes the rows under test come from the directory listing and from
  // nowhere else.
  vi.spyOn(api, "pathComplete").mockResolvedValue([]);

  vi.spyOn(api, "workspaceDir").mockImplementation(async () => directory());
  vi.spyOn(api, "workflows").mockImplementation(async () => ({
    project_root: PROJECT,
    present: true,
    workflows: listed,
    problems: [],
    truncated: false,
    consent,
    digest: "fixture-digest",
  }));
  vi.spyOn(api, "workflowPlan").mockImplementation(async (path) => ({
    path,
    name: "Cut a release",
    format: "steps",
    steps: STEPS.map((command) => ({ name: null, command, unfilled: [] })),
    unfilled: [],
    digest: "fixture-digest",
    extension: null,
  }));
  vi.spyOn(api, "notebooks").mockImplementation(async () => ({
    project_root: PROJECT,
    present: true,
    notebooks: [
      { path: NOTEBOOK, name: "Bring the database up", cells: 1, runs: 0, bytes: 512 },
    ],
    problems: [],
    truncated: false,
    policy: null,
    trigger_problems: [],
    consent,
    digest: "fixture-digest",
  }));
  vi.spyOn(api, "notebookOpen").mockImplementation(async (path) => ({
    path,
    title: "Bring the database up",
    segments: [
      { kind: "prose", text: "# Bring the database up\n\nOne container, then migrate." },
      { kind: "cell", index: 0, info: "sh tervin", command: CELL, runs: [], evidence: [] },
    ],
    problems: [],
    bytes: 512,
    consent,
    digest: "fixture-digest",
    runs_dropped: 0,
    text: "",
  }));
  vi.spyOn(api, "notebookPlan");
  vi.spyOn(api, "rulesEvaluate");
});

// `App` listens on `window` with capture, so an instance left mounted would keep
// answering after its test finished.
afterEach(cleanup);

/**
 * Mount the workspace with a pane that can be typed into.
 *
 * Waits for observability rather than for the spawn call, because that is the state the
 * review screen reads when it decides whether Run is offered — and a test that opened the
 * plan before the pane was observed would be asserting that nothing ran in a workspace
 * where nothing could have.
 */
async function workspace(): Promise<RenderResult> {
  const view = await mountApp();
  await waitFor(() => {
    expect(useWorkspace.getState().workspaceDir).not.toBeNull();
    const paneId = useWorkspace.getState().tabs[0]?.activePaneId;
    expect(paneId && paneObservability(paneId).kind).toBe("observed");
  });
  return view;
}

/** Open the palette and type, the way somebody looking for a workflow by name does. */
function search(view: RenderResult, query: string): void {
  act(() => useWorkspace.getState().setPalette(true));
  fireEvent.change(view.getByTestId("palette-input"), { target: { value: query } });
}

/**
 * A palette row as it is drawn: category, label, and a hint where the entry has one.
 *
 * Read span by span, so a claim about the category is about the column that says it
 * rather than about a substring that could have come from anywhere in the row.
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

describe("workflows and notebooks in the command palette", () => {
  it("a_workflow_found_by_name_is_opened_and_not_run", async () => {
    const view = await workspace();

    search(view, "Cut a release");
    expect(paletteRows(view)[0]).toEqual({
      category: "Workflow",
      label: "Cut a release",
      // Command lines rather than steps: the listing does not carry which of the two
      // formats the file is in, and a Warp workflow's one `command:` is not three steps.
      hint: "3 command lines",
    });

    fireEvent.click(view.getAllByTestId("palette-result")[0]!);

    // The palette closed and the surface that shows the lines opened on this workflow.
    expect(useWorkspace.getState().paletteOpen).toBe(false);
    expect(useWorkspace.getState().workflowsOpen).toBe(true);

    await waitFor(() => expect(view.queryAllByTestId("workflow-plan-step")).toHaveLength(3));
    expect(api.workflowPlan).toHaveBeenCalledWith(WORKFLOW, []);
    // The exact strings a run would submit, each read out of the element that holds it.
    expect(
      view.getAllByTestId("workflow-plan-step").map((step) => step.querySelector("pre")!.textContent),
    ).toEqual(STEPS);

    // Offered, and genuinely offerable: nothing stands between this screen and a run
    // except the person who has not pressed the button.
    expect((view.getByTestId("workflow-run") as HTMLButtonElement).disabled).toBe(false);
    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(written).toEqual([]);
    // Nothing was even put to the gate, which is what a submission would have gone through
    // first — so this is the absence of an attempt rather than of a permission.
    expect(api.rulesEvaluate).not.toHaveBeenCalled();

    // The request was taken rather than left standing, which is what Back is worth: a
    // focus still in the store would put this screen straight back on the list.
    expect(useWorkspace.getState().workflowFocus).toBeNull();
    fireEvent.click(view.getByTestId("workflow-back"));
    expect(view.queryAllByTestId("workflow-plan-step")).toHaveLength(0);
    expect(view.queryAllByTestId("workflow-row")).toHaveLength(1);
  });

  it("a_notebook_found_by_name_is_opened_and_no_cell_of_it_runs", async () => {
    const view = await workspace();

    search(view, "Bring the database up");
    expect(paletteRows(view)[0]).toEqual({
      category: "Notebook",
      label: "Bring the database up",
      hint: "1 cell",
    });

    fireEvent.click(view.getAllByTestId("palette-result")[0]!);

    expect(useWorkspace.getState().notebooksOpen).toBe(true);

    // The document itself, with the cell shown as text.
    await waitFor(() => expect(view.queryByTestId("notebook-document")).not.toBeNull());
    expect(api.notebookOpen).toHaveBeenCalledWith(NOTEBOOK);
    expect(view.getByTestId("notebook-command").textContent).toBe(CELL);

    // Taken rather than left standing, as above: Back from a document reaches the list.
    expect(useWorkspace.getState().notebookFocus).toBeNull();
    fireEvent.click(view.getByTestId("notebook-back"));
    expect(view.queryByTestId("notebook-document")).toBeNull();
    expect(view.queryAllByTestId("notebook-row")).toHaveLength(1);

    expect(api.ptyWrite).not.toHaveBeenCalled();
    expect(written).toEqual([]);
    // The route from a cell to a prompt starts at `notebook_plan`, and it was not taken.
    expect(api.notebookPlan).not.toHaveBeenCalled();
    expect(api.rulesEvaluate).not.toHaveBeenCalled();
  });

  it("an_extensions_workflow_is_found_under_its_name_and_one_not_in_use_is_not", async () => {
    const view = await workspace();
    const file: api.ExtensionFile = {
      path: "workflows/tag.yaml",
      bytes: 40,
      sha256: "4".repeat(64),
      adds: "workflow",
      name: "Tag a build",
      commands: [{ name: null, command: "git tag {{version}}" }],
      executable: false,
    };
    const row: api.ExtensionRow = {
      id: "example-dev.tag", folder: "/x", version: "1.0.0", ours: true, problem: null, off: false, program: null, files: [file], palettes: [], origin: null, revoked: [], previous: null,
    };
    act(() => useWorkspace.getState().setExtensions([row]));
    search(view, "Tag a build");
    expect(paletteRows(view)[0]).toEqual({
      category: "Workflow",
      label: "Tag a build",
      hint: "from example-dev.tag · 1 command line",
    });
    act(() => useWorkspace.getState().setExtensions([{ ...row, problem: "Its files changed." }]));
    search(view, "Tag a buil");
    expect(paletteRows(view).filter((r) => r.label === "Tag a build")).toEqual([]);
    expect(written).toEqual([]);
  });

  it("a_workflow_row_says_it_is_not_enabled_and_opening_it_asks_for_no_command_lines", async () => {
    // The gate is the host's, and the palette is a route to the panel rather than around
    // it: a directory nobody has read cannot have its lines rendered, so the row says so
    // before it is pressed and the panel shows the question rather than a plan.
    consent = { state: "unasked" };
    const view = await workspace();

    search(view, "Cut a release");
    expect(paletteRows(view)[0]!.hint).toBe("3 command lines · not enabled");

    fireEvent.click(view.getAllByTestId("palette-result")[0]!);

    await waitFor(() => expect(view.queryByTestId("workflows-not-enabled")).not.toBeNull());
    expect(view.queryAllByTestId("workflow-plan-step")).toHaveLength(0);
    expect(api.workflowPlan).not.toHaveBeenCalled();
    expect(written).toEqual([]);
  });

  it("a_workflow_the_repository_no_longer_holds_is_said_rather_than_silently_dropped", async () => {
    // The palette draws its rows from the listing read when the project was opened; the
    // panel reads the directory again as it opens. A `git pull` between the two is the
    // case this covers, and the failure it is written against is the panel opening on an
    // empty list with nothing on screen saying why the row appeared to do nothing.
    listed = [];
    const view = await workspace();

    search(view, "Cut a release");
    fireEvent.click(view.getAllByTestId("palette-result")[0]!);

    await waitFor(() => expect(view.queryByTestId("workflows-refusal")).not.toBeNull());
    expect(view.getByTestId("workflows-refusal").textContent).toContain(WORKFLOW);
    expect(api.workflowPlan).not.toHaveBeenCalled();
    expect(written).toEqual([]);
  });

  it("a_second_workflow_named_over_the_open_panel_is_answered_rather_than_ignored", async () => {
    // The palette opens over this panel, so the request has to be answerable more than
    // once. A panel that took the first name and remembered it had been focused would
    // ignore every one after it — a control that does nothing when pressed, which this
    // project treats as a defect rather than a rough edge.
    inDirectory = [workflow(), deps()];
    listed = [workflow(), deps()];
    vi.mocked(api.workflowPlan).mockImplementation(async (path) => ({
      path,
      name: path === WORKFLOW ? "Cut a release" : "Update deps",
      format: "steps",
      steps: (path === WORKFLOW ? STEPS : ["cargo update"]).map((command) => ({
        name: null,
        command,
        unfilled: [],
      })),
      unfilled: [],
      digest: "fixture-digest",
      extension: null,
    }));
    const view = await workspace();

    search(view, "Cut a release");
    fireEvent.click(view.getAllByTestId("palette-result")[0]!);
    await waitFor(() => expect(view.queryAllByTestId("workflow-plan-step")).toHaveLength(3));

    search(view, "Update deps");
    fireEvent.click(view.getAllByTestId("palette-result")[0]!);
    await waitFor(() =>
      expect(view.getAllByTestId("workflow-plan-step")[0]!.querySelector("pre")!.textContent).toBe(
        "cargo update",
      ),
    );
    expect(view.queryAllByTestId("workflow-plan-step")).toHaveLength(1);
    expect(written).toEqual([]);
  });

  it("only_the_members_with_a_surface_behind_them_get_a_row", async () => {
    // A committed layout is in the fixture directory and is deliberately not offered: no
    // surface takes one by name, so a row for it could only open something that has never
    // heard of it. A stated absence rather than a silent one — this is the assertion that
    // says so.
    const view = await workspace();

    search(view, "Desk");
    expect(paletteRows(view).filter((row) => row.label === "Desk")).toEqual([]);
  });
});
