/**
 * @vitest-environment jsdom
 *
 * Exporting a workflow and a notebook, and the copy that is allowed to be near it.
 *
 * Spec 06.5 has two exit conditions and they are unequal in kind. "Export produces a
 * file" is a claim about a write, and it is proved against real files in `commands.rs` —
 * the YAML byte for byte, the markdown with and without what each run printed, the
 * refusals. "No copy in the UI implies a hosted share" is a claim about *words*, and
 * nothing in Rust can see it. This file is where the second one is asserted, and it
 * carries the first as far as a webview can: through the real panels, the real dialog
 * call, and out the other side to a real file on this machine's disk.
 *
 * What the stand-in host does and does not prove. `workflow_export` and `notebook_export`
 * are replaced by implementations that write with `node:fs` — so the path the panel
 * reports is a path something really wrote to, and the assertion that a file exists there
 * with the expected bytes is an assertion about a filesystem rather than about a promise
 * that resolved. What those bytes *are* is the fixture's, not the host's: the rendering,
 * the disclosure written into the file and the run resolution are `commands.rs`'s and are
 * tested there. What is proved here is the wiring — that the destination the dialog
 * returned is the destination that was written to, that output is carried only when it is
 * asked for, and that a dismissed dialog writes nothing.
 *
 * The word test reads what the two surfaces actually rendered. Its fixtures deliberately
 * hold no banned word of their own, because a notebook's prose is its author's and not
 * Tervin's copy: what is under test is every sentence this product wrote.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { Notebook } from "./Notebook";
import { Workflows } from "./Workflows";

/** The save dialog, which is the operating system's and cannot be driven from here. */
const chooseDestination = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-dialog", () => ({ save: chooseDestination }));

/**
 * Every word that would turn an export into a claim about a service.
 *
 * The account, the server and the hosted share are refused permanently, so a control
 * called Share that hands back a file path is exactly the fake feature parity DESIGN.md
 * lists as an instant reject. Asserted rather than reviewed because the way this
 * regresses is somebody adding a friendlier label years from now.
 */
const FORBIDDEN = ["share", "link", "publish", "upload", "cloud"];

/** A real directory on this machine, so "a file exists at that path" means what it says. */
let scratch: string;

beforeAll(() => {
  scratch = mkdtempSync(join(tmpdir(), "tervin-export-"));
  const global = globalThis as unknown as Record<string, unknown>;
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

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

/** The workflow file, as `.tervin/workflows/release.yaml` holds it. */
const RELEASE_YAML =
  "name: Cut a release\n" +
  "description: Format, test, build.\n" +
  "tags: [release]\n" +
  "steps:\n" +
  "  - name: Format\n" +
  "    command: cargo fmt --check\n" +
  "  - name: Test\n" +
  "    command: cargo test --workspace\n";

/** The notebook file, as `.tervin/notebooks/database.md` holds it: no output in it. */
const DATABASE_MD =
  "# Getting a database locally\n\nRun this first.\n\n" +
  "```sh tervin\ndocker compose up -d\n```\n" +
  "```tervin-run\nblock blk_1\nat 2026-08-12T09:30:00Z\nexit 0\nstatus succeeded\n" +
  "command docker compose up -d\n```\n";

/** What that run printed. In the Blocks history, and in no committed file. */
const RUN_OUTPUT = "Creating db ... done\n";

const RELEASE: api.WorkflowView = {
  path: "workflows/release.yaml",
  name: "Cut a release",
  description: "Format, test, build.",
  tags: ["release"],
  format: "steps",
  steps: [
    { name: "Format", command: "cargo fmt --check" },
    { name: "Test", command: "cargo test --workspace" },
  ],
  parameters: [],
  unused_arguments: [],
  unrecognised: [],
  source_url: null,
  shells: [],
  bytes: RELEASE_YAML.length,
  extension: null,
};

function workflowList(over: Partial<api.WorkflowList> = {}): api.WorkflowList {
  return {
    project_root: "~/Projects/thing",
    present: true,
    workflows: [RELEASE],
    problems: [],
    truncated: false,
    consent: { state: "given", at: "2026-08-12T09:00:00Z" },
    digest: "d1d1d1",
    ...over,
  };
}

function notebookView(): api.NotebookView {
  return {
    path: "notebooks/database.md",
    title: "Getting a database locally",
    segments: [
      { kind: "prose", text: "# Getting a database locally\n\nRun this first.\n" },
      {
        kind: "cell",
        index: 0,
        info: "sh tervin",
        command: "docker compose up -d",
        runs: [
          {
            block_id: "blk_1",
            at: "2026-08-12T09:30:00Z",
            exit_code: 0,
            status: "succeeded",
            command: "docker compose up -d",
            unrecognised: [],
          },
        ],
        evidence: [
          {
            kind: "block",
            block_id: "blk_1",
            command: "docker compose up -d",
            status: "succeeded",
            exit_code: 0,
            started_at: "2026-08-12T09:30:00.000Z",
            duration_ms: 1200,
            preview: RUN_OUTPUT,
            output_bytes: RUN_OUTPUT.length,
            preview_truncated: false,
          },
        ],
      },
    ],
    problems: [],
    bytes: DATABASE_MD.length,
    consent: { state: "given", at: "2026-08-12T09:00:00Z" },
    digest: "d1d1d1",
    runs_dropped: 0,
    text: "",
  };
}

/** Every destination the stand-in host was asked to write, with what it wrote there. */
let wrote: { destination: string; includeOutput: boolean }[];

beforeEach(() => {
  wrote = [];
  chooseDestination.mockReset();
  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    stepRun: null,
    notices: [],
    dismissedNotices: [],
    tabs: [],
    activeTabId: null,
    panes: {},
  });

  vi.spyOn(api, "workflows").mockResolvedValue(workflowList());
  vi.spyOn(api, "notebooks").mockResolvedValue({
    project_root: "~/Projects/thing",
    present: true,
    notebooks: [{ path: "notebooks/database.md", name: "Getting a database locally", cells: 1, runs: 1, bytes: DATABASE_MD.length }],
    problems: [],
    truncated: false,
    consent: { state: "given", at: "2026-08-12T09:00:00Z" },
    digest: "d1d1d1",
  });
  vi.spyOn(api, "notebookOpen").mockResolvedValue(notebookView());

  // The host, stood in for by something that really writes. The bytes are the fixture's;
  // what is under test is that they land where the dialog said and nowhere else.
  vi.spyOn(api, "workflowExport").mockImplementation(async (path, destination) => {
    if (path !== "workflows/release.yaml") throw { code: "no_such_workflow", message: "no" };
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, RELEASE_YAML);
    wrote.push({ destination, includeOutput: false });
    return { path: destination, bytes: RELEASE_YAML.length, runs_written: 0, runs_unresolved: 0 };
  });
  vi.spyOn(api, "notebookExport").mockImplementation(async (path, destination, includeOutput) => {
    if (path !== "notebooks/database.md") throw { code: "no_such_notebook", message: "no" };
    // The two documents the host produces, in the shape that matters here: the committed
    // markdown, and the committed markdown with what the run printed appended to it.
    const body = includeOutput
      ? `${DATABASE_MD}\n## What each run printed\n\n\`\`\`text\n${RUN_OUTPUT}\`\`\`\n`
      : DATABASE_MD;
    mkdirSync(dirname(destination), { recursive: true });
    writeFileSync(destination, body);
    wrote.push({ destination, includeOutput });
    return {
      path: destination,
      bytes: body.length,
      runs_written: includeOutput ? 1 : 0,
      runs_unresolved: 0,
    };
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** Open the workflows panel with its listing read. */
async function openWorkflows(list: api.WorkflowList = workflowList()) {
  vi.spyOn(api, "workflows").mockResolvedValue(list);
  const view = render(<Workflows />);
  await view.findByText("Cut a release");
  return view;
}

/** Open the notebooks panel, on the one document it holds. */
async function openNotebook() {
  const view = render(<Notebook />);
  fireEvent.click(await view.findByTestId("notebook-row"));
  await view.findByTestId("notebook-document");
  return view;
}

/**
 * Everything a reader can see, including what only a tooltip or a screen reader says.
 *
 * `textContent` alone would miss a `title` or an `aria-label`, and a control whose label
 * is honest while its tooltip is not would pass a weaker check.
 */
function everythingSaid(container: HTMLElement): string {
  const attributes = [...container.querySelectorAll("*")].flatMap((element) =>
    ["title", "aria-label", "placeholder", "alt"]
      .map((name) => element.getAttribute(name))
      .filter((value): value is string => value !== null),
  );
  return [container.textContent ?? "", ...attributes].join(" ");
}

describe("exporting to a file", () => {
  it("a_workflow_and_a_notebook_each_land_at_the_path_the_panel_names", async () => {
    // The exit condition, end to end through the surfaces: choose a destination, and a
    // file is there afterwards with the document in it. The path asserted against is the
    // one the panel reported, not the one the test chose, because reporting a path
    // nothing was written to is the failure a weaker assertion would let through.
    const yaml = join(scratch, "release.yaml");
    chooseDestination.mockResolvedValue(yaml);
    const workflows = await openWorkflows();
    fireEvent.click(workflows.getByTestId("workflow-export"));

    const said = await workflows.findByTestId("workflows-export-result");
    const namedYaml = /Wrote \S+ bytes to (\S+)\./.exec(said.textContent ?? "")?.[1];
    expect(namedYaml, said.textContent ?? "").toBe(yaml);
    expect(existsSync(namedYaml!)).toBe(true);
    expect(readFileSync(namedYaml!, "utf8")).toBe(RELEASE_YAML);
    // The dialog opened on the file's own name rather than on something composed here.
    expect(chooseDestination.mock.calls[0]![0].defaultPath).toBe("release.yaml");
    cleanup();

    const markdown = join(scratch, "database.md");
    chooseDestination.mockResolvedValue(markdown);
    const notebook = await openNotebook();
    fireEvent.click(notebook.getByTestId("notebook-export"));

    const alsoSaid = await notebook.findByTestId("notebook-export-result");
    const namedMarkdown = /Wrote \S+ bytes to (\S+)\./.exec(alsoSaid.textContent ?? "")?.[1];
    expect(namedMarkdown, alsoSaid.textContent ?? "").toBe(markdown);
    expect(existsSync(namedMarkdown!)).toBe(true);
    expect(readFileSync(namedMarkdown!, "utf8")).toBe(DATABASE_MD);
  });

  it("neither_surface_says_share_link_publish_upload_or_cloud", async () => {
    // The other half of 06.5, and the half no Rust test can see. Every screen either
    // panel can be on is walked, because the sentence that breaks this rule is the one
    // somebody adds to a state nobody looked at.
    const seen: string[] = [];

    for (const list of [workflowList(), workflowList({ consent: { state: "unasked" } })]) {
      const view = await openWorkflows(list);
      seen.push(everythingSaid(document.body));
      // The review screen, which only opens when the directory has been enabled.
      if (list.consent.state === "given") {
        vi.spyOn(api, "workflowPlan").mockResolvedValue({
          path: RELEASE.path,
          name: RELEASE.name,
          format: "steps",
          steps: RELEASE.steps.map((s) => ({ ...s, unfilled: [] })),
          unfilled: [],
          digest: "d1d1d1",
          extension: null,
        });
        fireEvent.click(view.getByText("Cut a release"));
        await view.findAllByTestId("workflow-plan-step");
        seen.push(everythingSaid(document.body));
      }
      cleanup();
    }

    chooseDestination.mockResolvedValue(join(scratch, "words.yaml"));
    const exported = await openWorkflows();
    fireEvent.click(exported.getByTestId("workflow-export"));
    await exported.findByTestId("workflows-export-result");
    seen.push(everythingSaid(document.body));
    cleanup();

    const list = render(<Notebook />);
    await list.findByTestId("notebook-row");
    seen.push(everythingSaid(document.body));
    cleanup();

    const notebook = await openNotebook();
    seen.push(everythingSaid(document.body));
    // With output turned on, which is where the longest sentence in either panel is.
    fireEvent.click(notebook.getByTestId("notebook-export-output"));
    seen.push(everythingSaid(document.body));
    chooseDestination.mockResolvedValue(join(scratch, "words.md"));
    fireEvent.click(notebook.getByTestId("notebook-export"));
    await notebook.findByTestId("notebook-export-result");
    seen.push(everythingSaid(document.body));

    // Guard first: a walk that rendered nothing would pass this vacuously.
    const all = seen.join(" ");
    expect(all.length, "the surfaces rendered nothing to read").toBeGreaterThan(2000);
    expect(all).toContain("Export to a file");
    for (const word of FORBIDDEN) {
      expect(
        all.toLowerCase().includes(word),
        `“${word}” appears on one of these two surfaces. There is no service behind an ` +
          `export — it writes a file on this machine — and a word implying otherwise is ` +
          `the fake feature parity DESIGN.md refuses.`,
      ).toBe(false);
    }
  });

  it("a_run_is_written_into_the_exported_file_only_when_it_is_asked_for", async () => {
    // The committed notebook holds a reference and never the output, because output
    // routinely carries a token, an internal hostname or a home directory. Export is the
    // one route that puts it in a document, so the default is off and the control is a
    // control: what is asserted is the file, not the checkbox.
    const off = join(scratch, "no-output.md");
    chooseDestination.mockResolvedValue(off);
    const notebook = await openNotebook();
    fireEvent.click(notebook.getByTestId("notebook-export"));
    await notebook.findByTestId("notebook-export-result");

    expect(wrote.at(-1)?.includeOutput, "output went without being asked for").toBe(false);
    expect(readFileSync(off, "utf8")).not.toContain(RUN_OUTPUT.trim());

    const on = join(scratch, "with-output.md");
    chooseDestination.mockResolvedValue(on);
    fireEvent.click(notebook.getByTestId("notebook-export-output"));
    fireEvent.click(notebook.getByTestId("notebook-export"));
    await waitFor(() =>
      expect(notebook.getByTestId("notebook-export-result").textContent).toContain(on),
    );

    expect(wrote.at(-1)?.includeOutput).toBe(true);
    expect(readFileSync(on, "utf8")).toContain(RUN_OUTPUT.trim());
    // And the panel says how much of it went in, rather than reporting only a path.
    expect(notebook.getByTestId("notebook-export-result").textContent).toContain(
      "What 1 run printed is in the file",
    );
  });

  it("a_dismissed_dialog_writes_nothing_and_reports_nothing", async () => {
    // Cancelling a save dialog is not an error and is not an export. A panel that said
    // "written to null" or wrote to a path nobody chose would be worse than either.
    chooseDestination.mockResolvedValue(null);
    const workflows = await openWorkflows();
    fireEvent.click(workflows.getByTestId("workflow-export"));
    await waitFor(() => expect(chooseDestination).toHaveBeenCalled());

    expect(api.workflowExport).not.toHaveBeenCalled();
    expect(wrote).toEqual([]);
    expect(workflows.queryByTestId("workflows-export-result")).toBeNull();
  });

  it("a_refused_export_says_why_on_the_panel_that_asked_for_it", async () => {
    // The host refuses a destination it cannot write, with the path and the system's own
    // reason. That sentence has to arrive somewhere a person is looking — a failed write
    // reported only to a console is a file somebody thinks they have.
    chooseDestination.mockResolvedValue(join(scratch, "locked", "release.yaml"));
    vi.spyOn(api, "workflowExport").mockRejectedValue({
      code: "export_not_written",
      message: `${join(scratch, "locked", "release.yaml")} could not be written: Permission denied (os error 13)`,
    });
    const workflows = await openWorkflows();
    fireEvent.click(workflows.getByTestId("workflow-export"));

    const said = await workflows.findByTestId("workflows-export-result");
    expect(said.textContent).toContain("Permission denied");
    expect(said.textContent).toContain("release.yaml");
    expect(existsSync(join(scratch, "locked", "release.yaml"))).toBe(false);
  });

  it("a_directory_nobody_enabled_can_still_have_its_workflows_read_out", async () => {
    // Consent gates the route that puts a committed command line at a prompt. Copying a
    // file the user can already open in their editor is not that route, and an export
    // that refused until somebody enabled the directory would be a gate pretending to
    // protect something it does not.
    chooseDestination.mockResolvedValue(join(scratch, "unasked.yaml"));
    const workflows = await openWorkflows(workflowList({ consent: { state: "unasked" } }));

    // The row itself is not clickable — that is the gate, and it is still there.
    expect(workflows.getByTestId("workflow-row").getAttribute("role")).toBeNull();
    fireEvent.click(workflows.getByTestId("workflow-export"));
    await workflows.findByTestId("workflows-export-result");
    expect(readFileSync(join(scratch, "unasked.yaml"), "utf8")).toBe(RELEASE_YAML);
  });
});
