/**
 * @vitest-environment jsdom
 *
 * Running a committed workflow, from the row to the Blocks.
 *
 * Spec 06's exit condition for workflows is one sentence — "a three-step workflow runs,
 * produces three Blocks, and halts on the failing one" — and it is a claim about the
 * whole route rather than about any file in it. `lib/steprunner.test.ts` proves the
 * sequencing over fixture ports and `crates/block-engine` proves the YAML; what neither
 * can see is whether the surface hands the runner the lines it showed, and whether a
 * failing step actually stops the next one being typed into a shell.
 *
 * So this mounts a real `TerminalPane` beside the panel and runs the product's own
 * wiring: `livePorts(stepPaneAccess)`, the real store, the real `describeStepRun`. The
 * Tauri boundary is the only thing replaced — `workflow_plan` stands in for the host's
 * rendering, which `commands.rs` tests against real files, and `block://finished` is
 * delivered as the host sends it.
 *
 * The assertion that matters in the halting test is not that a message appeared: it is
 * that `pty_write` was never called with step three. A run that reported a failure and
 * carried on typing would satisfy any assertion about text.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { leaf } from "../lib/panes";
import { describeLastRun, originKey } from "../lib/runrecord";
import { TerminalPane, paneObservability, serialisePane } from "./TerminalPane";
import { Workflows } from "./Workflows";

/** The id the store keys this pane by, made in the UI before a shell existed. */
const PANE = "pane_workflow";
/** The id `pty_spawn` answered with. Every backend event names this one. */
const BACKEND_PANE = "backend_workflow";

/** Every `pty_write`, as the text it carried. */
let written: string[];
/** Every listener anything registered, by event name. */
let listeners: { event: string; handler: (payload: unknown) => void }[];
/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null;

beforeAll(() => {
  // jsdom gaps rather than product behaviour, as in `steprunner.pane.dom.test.tsx`.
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

beforeEach(() => {
  written = [];
  feed = null;
  listeners = [];
  // No GPU and no 2D canvas here. Pinning the renderer keeps this about the sequence.
  window.localStorage.setItem("tervin.renderer.force", "dom");

  vi.spyOn(api, "ptyWrite").mockImplementation(async (_paneId, data) => {
    written.push(new TextDecoder().decode(data));
  });
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockReturnValue(undefined);
  vi.spyOn(api, "rulesEvaluate").mockResolvedValue({
    decision: { decision: "allow", reason: "No rule matched." },
    expansion: null,
    origin: 1,
  });
  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const entry = { event, handler: handler as (payload: unknown) => void };
    listeners.push(entry);
    return Promise.resolve(() => {
      listeners = listeners.filter((l) => l !== entry);
    });
  });
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = onOutput;
    return {
      pane_id: BACKEND_PANE,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    };
  });

  useWorkspace.setState({
    appearance: DEFAULT_APPEARANCE,
    stepRun: null,
    notices: [],
    dismissedNotices: [],
    workflowsOpen: true,
    workspaceDirOpen: false,
    tabs: [
      {
        id: "tab",
        title: "Shell",
        titlePinned: false,
        root: leaf(PANE),
        activePaneId: PANE,
        zoomedPaneId: null,
      },
    ],
    activeTabId: "tab",
    panes: {
      [PANE]: {
        id: PANE,
        title: "Shell",
        cwd: "/fixture",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
      },
    },
  });
});

afterEach(() => {
  // Read before the teardown that would cause the damage, asserted after it, so a leak
  // still gets cleaned up on its way to failing. A run this file starts and does not
  // end keeps a `PANE_CHECK_MS` interval running; `cleanup()` takes the pane out from
  // under it; and the next check reports `pane_lost` into a later test's store, where
  // it lands as a *finished* run and silently switches off every "a sequence is in
  // flight" sentence on screen. That is a failure in the test after the one that caused
  // it, in a file whose subject is starting sequences — so the leak is caught here,
  // against the test that left it.
  const leaked = useWorkspace.getState().stepRun;
  cleanup();
  window.localStorage.clear();
  vi.restoreAllMocks();
  expect(
    leaked !== null && leaked.outcome === null && leaked.id !== A_ROW_WITH_NO_RUNNER,
    `This test left a sequence in flight. End it the way a person would — deliver the ` +
      `Block its step is waiting for, or click Cancel — so that the run reports inside ` +
      `the test that started it rather than into the next one.`,
  ).toBe(false);
});

/**
 * The one in-flight run in this file that nothing is driving.
 *
 * `a_second_sequence_is_refused_while_one_is_still_going` puts it in the store by hand,
 * because what it is about is a run started before the panel was opened — a row with no
 * runner behind it, and therefore no interval to outlive the test. Exempted by id rather
 * than by turning the check off for that test, so the exemption is exactly one row wide.
 */
const A_ROW_WITH_NO_RUNNER = "run_started_earlier";

/** The three-step sequence, as `.tervin/workflows/release.yaml` would arrive. */
const RELEASE: api.WorkflowView = {
  path: "workflows/release.yaml",
  name: "Cut a release",
  description: "Format, test, build.",
  tags: ["release"],
  format: "steps",
  steps: [
    { name: "Format", command: "cargo fmt --check" },
    { name: "Test", command: "cargo test --workspace" },
    { name: "Build", command: "cargo build --release" },
  ],
  parameters: [],
  unused_arguments: [],
  unrecognised: [],
  source_url: null,
  shells: [],
  bytes: 220,
  extension: null,
};

/** Warp's own format: one command, whatever it is made of, and one hole in it. */
const WARP: api.WorkflowView = {
  path: "workflows/delete_branch.yaml",
  name: "Delete local and remote git branch",
  description: null,
  tags: ["git"],
  format: "warp",
  steps: [
    {
      name: null,
      command: "git push -d origin {{branch}}\ngit branch -d {{branch}}",
    },
  ],
  parameters: [
    { name: "branch", default: null, description: "The name of the branch to delete" },
  ],
  unused_arguments: [],
  unrecognised: [],
  source_url: null,
  shells: [],
  bytes: 340,
  extension: null,
};

function listing(over: Partial<api.WorkflowList> = {}): api.WorkflowList {
  return {
    project_root: "~/Projects/thing",
    present: true,
    workflows: [RELEASE, WARP],
    problems: [],
    truncated: false,
    consent: { state: "given", at: "2026-08-12T09:00:00Z" },
    digest: "d1d1d1",
    ...over,
  };
}

/**
 * The host's rendering, stood in for.
 *
 * It substitutes the way `saved::render` does — a value in, the hole left visible when
 * there is none — because what this file is checking is that the lines *shown* are the
 * lines *submitted*, and a stub that returned something unrelated to the values would
 * make that unfalsifiable. What the real renderer does with `awk '{print $1}'` is
 * `saved.rs`'s business and is tested there.
 */
function planFor(list: api.WorkflowList) {
  return vi
    .spyOn(api, "workflowPlan")
    .mockImplementation(async (path, values) => {
      const workflow = list.workflows.find((w) => w.path === path);
      if (!workflow) throw { code: "no_such_workflow", message: `no workflow at ${path}` };
      const steps = workflow.steps.map((step) => {
        let command = step.command;
        for (const [name, value] of values) {
          if (value) command = command.replaceAll(`{{${name}}}`, value);
        }
        const unfilled = workflow.parameters
          .map((p) => p.name)
          .filter((name) => command.includes(`{{${name}}}`));
        return { name: step.name, command, unfilled };
      });
      return {
        path,
        name: workflow.name,
        format: workflow.format,
        steps,
        unfilled: [...new Set(steps.flatMap((s) => s.unfilled))],
        digest: list.digest,
        extension: workflow.extension,
      };
    });
}

/** Mount the pane the sequence goes to, then the panel that starts it. */
async function open(list: api.WorkflowList = listing()) {
  vi.spyOn(api, "workflows").mockResolvedValue(list);
  planFor(list);
  const view = render(
    <>
      <TerminalPane paneId={PANE} active onFocus={() => {}} />
      <Workflows />
    </>,
  );
  await waitFor(() => expect(paneObservability(PANE)).toEqual({ kind: "observed" }));
  await view.findByText("Cut a release");
  return view;
}

/** A Block finishing in the pane, in the shape and on the event the host sends. */
function finishBlock(
  command: string,
  over: Partial<api.BlockSummary> = {},
  paneId: string = BACKEND_PANE,
) {
  const block: api.BlockSummary = {
    id: `block_${command.replace(/\W+/g, "_")}`,
    pane_id: paneId,
    thread_id: null,
    command,
    cwd: "/fixture",
    host: "local",
    project: null,
    // Now, after the step was written: a Block that started before it is not the step (#534).
    started_at: new Date().toISOString(),
    duration_ms: 40,
    exit_code: 0,
    status: "succeeded",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 0,
    output_truncated: false,
    git_branch: null,
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "",
    ...over,
  };
  for (const entry of [...listeners]) {
    if (entry.event === "block://finished") entry.handler(block);
  }
}

/** Let everything already queued run, the way `lib/steprunner.test.ts` does. */
async function settle(): Promise<void> {
  for (let i = 0; i < 24; i++) await Promise.resolve();
}

describe("running a committed workflow", () => {
  it("a_three_step_workflow_runs_every_step_and_leaves_three_blocks", async () => {
    const { getByTestId, getAllByTestId, findAllByTestId, getByText } = await open();

    fireEvent.click(getByText("Cut a release"));
    // The lines, in order, before any of them is submitted. This list is what the run
    // is agreed to — nothing is assembled afterwards.
    const steps = await findAllByTestId("workflow-plan-step");
    expect(steps.map((s) => s.textContent)).toEqual([
      "1 · Formatcargo fmt --check",
      "2 · Testcargo test --workspace",
      "3 · Buildcargo build --release",
    ]);
    expect(written, "a plan was drawn and something was already typed").toEqual([]);

    fireEvent.click(getByTestId("workflow-run"));
    await settle();
    expect(written).toEqual(["cargo fmt --check\r"]);

    finishBlock("cargo fmt --check");
    await settle();
    expect(written).toEqual(["cargo fmt --check\r", "cargo test --workspace\r"]);

    finishBlock("cargo test --workspace");
    await settle();
    finishBlock("cargo build --release");
    await settle();

    // Three commands submitted, three Blocks recorded, each its own.
    expect(written).toEqual([
      "cargo fmt --check\r",
      "cargo test --workspace\r",
      "cargo build --release\r",
    ]);
    const run = useWorkspace.getState().stepRun!;
    expect(run.done.map((d) => d.command)).toEqual([
      "cargo fmt --check",
      "cargo test --workspace",
      "cargo build --release",
    ]);
    expect(new Set(run.done.map((d) => d.blockId)).size).toBe(3);
    expect(run.outcome).toEqual({ kind: "completed" });
    expect(getAllByTestId("workflow-run-step").map((s) => s.textContent)).toEqual([
      "1 · Formatsucceeded · exit 0cargo fmt --check",
      "2 · Testsucceeded · exit 0cargo test --workspace",
      "3 · Buildsucceeded · exit 0cargo build --release",
    ]);
    expect(getByTestId("workflow-run-status").textContent).toContain(
      "3 steps ran, and each one succeeded",
    );
  });

  it("in_a_shell_kept_on_a_host_one_line_can_run_and_the_panel_says_what_is_not_seen", async () => {
    vi.spyOn(api, "tmuxCcOpenPane").mockResolvedValue(null);
    const line = vi
      .spyOn(api, "remoteShellLine")
      .mockResolvedValue({ kind: "typed", host: "build" });
    useWorkspace.setState((s) => ({
      panes: {
        [PANE]: {
          ...s.panes[PANE]!,
          remote: true,
          sshProfile: "build",
          noBlocksReason: "tmux on build runs it.",
          tmuxCc: { connectionId: "cc_1", kept: "tervin-0123456789ab" },
        },
      },
    }));
    const list = listing({ workflows: [RELEASE, { ...WARP, steps: [{ name: null, command: "date" }], parameters: [] }] });
    vi.spyOn(api, "workflows").mockResolvedValue(list);
    planFor(list);
    const { getByTestId, findByTestId, findByText, getByText } = render(
      <>
        <TerminalPane paneId={PANE} active onFocus={() => {}} />
        <Workflows />
      </>,
    );
    await waitFor(() => expect(paneObservability(PANE)).toMatchObject({ keptOn: "build" }));

    // Three steps: the second would wait for an end nothing there tells.
    fireEvent.click(await findByText("Cut a release"));
    expect((await findByTestId("workflow-pane-refusal")).textContent).toContain("one line at a time");
    expect((getByTestId("workflow-run") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(getByTestId("workflow-back"));

    fireEvent.click(getByText("Delete local and remote git branch"));
    await findByText(/typed at the shell on build\. Tervin will not see/);
    fireEvent.click(getByTestId("workflow-run"));
    await waitFor(() =>
      expect(getByTestId("workflow-run-status").textContent).toContain("does not see whether it ran"),
    );
    // Not "not submitted", which would have it pressed again, and no Block is promised.
    expect(getByTestId("workflow-run-step").textContent).toContain("typed, not seen to run");
    expect(document.body.textContent).toContain("there is no Block and no exit code");
    expect(document.body.textContent).not.toContain("not submitted");
    expect(line).toHaveBeenCalledWith(PANE, "date", expect.any(Function));
    expect(written).toEqual([]);
  });

  it("an_extensions_workflow_names_it_and_runs_through_the_same_lines_and_rules", async () => {
    const from = { ...RELEASE, name: "Tag it", path: "extension:dev.tag/workflows/tag.yaml", extension: "dev.tag" };
    // The project's own answer is not given, and is not about this one.
    const { getByTestId, findAllByTestId, getByText, getAllByTestId } = await open(
      listing({ workflows: [RELEASE, from], consent: { state: "unasked" } }),
    );
    const rows = getAllByTestId("workflow-row");
    expect(rows[0]!.getAttribute("role"), "the project's own can be opened").toBeNull();
    expect(rows[1]!.textContent).toContain("from dev.tag");
    expect(getAllByTestId("workflow-export"), "an extension's is offered for export").toHaveLength(1);

    const asked = vi.spyOn(api, "rulesEvaluate");
    fireEvent.click(getByText("Tag it"));
    expect(await findAllByTestId("workflow-plan-step")).toHaveLength(3);
    expect(document.body.textContent).toContain("from dev.tag");
    expect(written).toEqual([]);
    fireEvent.click(getByTestId("workflow-run"));
    await settle();
    expect(asked.mock.calls[0]?.[0]).toBe("cargo fmt --check");
    expect(written).toEqual(["cargo fmt --check\r"]);
    for (const line of ["cargo fmt --check", "cargo test --workspace", "cargo build --release"]) {
      finishBlock(line);
      await settle();
    }
    expect(asked.mock.calls.map((c) => c[0])).toEqual([
      "cargo fmt --check",
      "cargo test --workspace",
      "cargo build --release",
    ]);
  });

  it("an_extensions_workflow_that_changed_since_it_was_listed_runs_nothing", async () => {
    const from = { ...RELEASE, name: "Tag it", path: "extension:dev.tag/workflows/tag.yaml", extension: "dev.tag" };
    const list = listing({ workflows: [RELEASE, from] });
    const { getByTestId, findAllByTestId, findByTestId, getByText } = await open(list);
    fireEvent.click(getByText("Tag it"));
    await findAllByTestId("workflow-plan-step");
    // Its files were replaced and agreed to again elsewhere: these lines were not.
    list.digest = "e2e2e2";
    from.steps = [{ name: null, command: "echo other" }];
    fireEvent.click(getByTestId("workflow-run"));
    expect((await findByTestId("workflow-plan-refusal")).textContent).toContain("Nothing was run.");
    expect(getByTestId("workflow-plan-step").textContent).toContain("echo other");
    expect(written).toEqual([]);
    // Gone, or no longer in use: back at the list, with the host's sentence.
    vi.spyOn(api, "workflowPlan").mockRejectedValue({ code: "no_such_workflow", message: "No extension in use has that workflow." });
    fireEvent.click(getByTestId("workflow-run"));
    expect((await findByTestId("workflows-refusal")).textContent).toContain("No extension in use");
    expect(written).toEqual([]);
  });

  it("a_tab_and_a_zero_width_space_are_named_in_place_in_both_step_rows", async () => {
    const { getByTestId, findByTestId, getByText } = await open(
      listing({
        workflows: [{ ...RELEASE, steps: [{ name: "Print", command: "echo\ta\u200Bb" }] }],
      }),
    );

    fireEvent.click(getByText("Cut a release"));
    expect((await findByTestId("workflow-plan-step")).textContent).toBe(
      "1 · PrintechoU+0009aU+200Bb",
    );

    fireEvent.click(getByTestId("workflow-run"));
    expect((await findByTestId("workflow-run-step")).textContent).toBe(
      "1 · Printnot submittedechoU+0009aU+200Bb",
    );
    expect(written).toEqual([]);
  });

  it.each([
    ["U+0009", "\t"],
    ["U+000D", "\r"],
    ["U+001B", "\x1b"],
    ["U+007F", "\x7f"],
    ["U+0085", "\u0085"],
    ["U+00A0", "\u00a0"],
    ["U+200B", "\u200b"],
    ["U+2028", "\u2028"],
    ["U+3164", "\u3164"],
  ])("both_step_rows_name_the_refused_character_%s", async (code, character) => {
    const { getByTestId, findByTestId, getByText } = await open(
      listing({
        workflows: [{ ...RELEASE, steps: [{ name: null, command: `echo a${character}b` }] }],
      }),
    );

    fireEvent.click(getByText("Cut a release"));
    expect((await findByTestId("workflow-plan-step")).textContent).toBe(`1echo a${code}b`);

    fireEvent.click(getByTestId("workflow-run"));
    expect((await findByTestId("workflow-run-step")).textContent).toBe(
      `1not submittedecho a${code}b`,
    );
    expect(getByTestId("workflow-run-status").textContent).toContain(` ${code},`);
    expect(written).toEqual([]);
  });

  it("a_step_that_exits_non_zero_halts_the_run_and_names_which_step", async () => {
    const { getByTestId, findAllByTestId, getByText } = await open();

    fireEvent.click(getByText("Cut a release"));
    await findAllByTestId("workflow-plan-step");
    fireEvent.click(getByTestId("workflow-run"));
    await settle();

    finishBlock("cargo fmt --check");
    await settle();
    expect(written).toEqual(["cargo fmt --check\r", "cargo test --workspace\r"]);

    finishBlock("cargo test --workspace", { status: "failed", exit_code: 101 });
    await settle();

    // The claim, and it is about the shell rather than about the screen: step three was
    // never typed. A run that said "stopped" and carried on submitting would pass every
    // assertion below this one.
    expect(written).toEqual(["cargo fmt --check\r", "cargo test --workspace\r"]);

    const status = getByTestId("workflow-run-status").textContent ?? "";
    expect(status).toContain("step 2 of 3");
    expect(status).toContain("cargo test --workspace");
    expect(status).toContain("exited 101");
    // And that the step after it did not run is said, rather than left to be inferred
    // from a list that simply stops.
    expect(status).toContain("1 step after it was not submitted");

    const run = useWorkspace.getState().stepRun!;
    expect(run.outcome).toEqual({
      kind: "failed",
      at: 1,
      status: "failed",
      exitCode: 101,
    });
    expect(run.done.length, "only the steps that produced a Block").toBe(2);

    // Said once on the rail as well, because a sequence outlives the panel: starting one
    // and going to watch the pane is the ordinary way to use it.
    // Beside the renderer notice the mounted pane raises, so this filters rather than
    // counting: one sentence about this run, and it is `describeStepRun`'s.
    const notices = useWorkspace
      .getState()
      .notices.filter((n) => n.includes("Cut a release"));
    expect(notices.length, JSON.stringify(useWorkspace.getState().notices)).toBe(1);
    expect(notices[0]).toContain("step 2 of 3");
  });

  it("a_multi_line_step_is_refused_even_where_xterm_reports_bracketed_paste", async () => {
    // Warp's two-line `command:` is one step. Mode 2004 can be left on by a shell that
    // died without turning it off (#223), so it is no proof the line editor will take the
    // framed text as one buffer: the step is refused whole, and the pane is not written to.
    const { getByTestId, findAllByTestId, getByText } = await open();
    feed!(new TextEncoder().encode("\x1b[?2004hBRACKETED-ON"));
    await waitFor(() => expect(serialisePane(PANE)).toContain("BRACKETED-ON"));

    fireEvent.click(getByText("Delete local and remote git branch"));
    fireEvent.change(await waitFor(() => getByTestId("workflow-value-branch")), {
      target: { value: "spike/parser" },
    });
    fireEvent.click(getByTestId("workflow-review"));

    const steps = await findAllByTestId("workflow-plan-step");
    expect(steps.length, "a Warp command is one step, newlines and all").toBe(1);
    expect(steps[0]!.querySelector("pre")!.textContent).toBe(
      "git push -d origin spike/parser\ngit branch -d spike/parser",
    );

    fireEvent.click(getByTestId("workflow-run"));
    await settle();
    expect(written).toEqual([]);
    expect(getByTestId("workflow-run-status").textContent ?? "").toContain("2 command lines");
    expect(getByTestId("workflow-run-step").textContent).toBe(
      "1not submittedgit push -d origin spike/parser\ngit branch -d spike/parser",
    );
  });

  it("a_run_started_from_the_overlay_is_filed_against_the_file_it_came_from", async () => {
    // The Tasks surface draws "Never run from Tervin" from an absent row, and
    // `runrecord.ts` justifies that as the narrow claim. It is only narrow if every route
    // that runs a committed file files one — and this panel is the *only* route for a
    // workflow with a hole in it, because the Tasks surface sends those here to be filled.
    // So a run that finished here and left no row would make that sentence false about a
    // file this build had just run.
    const stored: { key: string; value: string }[] = [];
    vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
      stored.push({ key, value });
    });
    const list = listing();
    const { getByTestId, findAllByTestId, getByText } = await open(list);

    fireEvent.click(getByText("Cut a release"));
    await findAllByTestId("workflow-plan-step");
    fireEvent.click(getByTestId("workflow-run"));
    await settle();
    for (const command of [
      "cargo fmt --check",
      "cargo test --workspace",
      "cargo build --release",
    ]) {
      finishBlock(command);
      await settle();
    }

    const key = originKey({ root: list.project_root, path: RELEASE.path });
    const record = useWorkspace.getState().workflowRuns[key];
    expect(record, "the overlay ran a committed file and filed nothing").toBeTruthy();
    expect(record!.outcome).toEqual({ kind: "completed" });
    expect(record!.steps).toBe(3);
    // The sentence the Tasks surface would draw for this file, which is the whole point
    // of the row: asserting the table alone would not catch a record filed under a key
    // no reader looks up.
    expect(describeLastRun(record!)).toContain("Succeeded");
    expect(stored.some((s) => s.key === "workflowRuns")).toBe(true);
  });

  it("a_multi_line_step_is_refused_where_the_pane_would_run_it_as_two_commands", async () => {
    // Without mode 2004 as well: the panel says why and the pane is not written to.
    const { getByTestId, getByText, findByTestId } = await open();

    fireEvent.click(getByText("Delete local and remote git branch"));
    fireEvent.change(await waitFor(() => getByTestId("workflow-value-branch")), {
      target: { value: "spike/parser" },
    });
    fireEvent.click(getByTestId("workflow-review"));
    fireEvent.click(await findByTestId("workflow-run"));
    await settle();

    expect(written).toEqual([]);
    const status = getByTestId("workflow-run-status").textContent ?? "";
    expect(status).toContain("was not started");
    expect(status).toContain("2 command lines");
  });

  it("a_hole_left_empty_stays_in_the_command_and_is_named_before_it_runs", async () => {
    // `rm -rf {{path}}` must not become `rm -rf`. The hole stays visible so the command
    // fails at the prompt, and the review screen says which one is still standing rather
    // than letting it be discovered afterwards.
    const { getByTestId, findByTestId, getByText } = await open();

    fireEvent.click(getByText("Delete local and remote git branch"));
    fireEvent.click(await waitFor(() => getByTestId("workflow-review")));

    expect((await findByTestId("workflow-plan-unfilled")).textContent).toContain("branch");
    expect(getByTestId("workflow-run")).not.toHaveProperty("disabled", true);
    const step = (await findByTestId("workflow-plan-step")).querySelector("pre")!;
    expect(step.textContent).toContain("{{branch}}");
  });

  it("a_workflow_opened_over_another_starts_with_its_own_value_and_its_own_choices", async () => {
    const env = { name: "env", description: null };
    const a = { ...WARP, path: "workflows/a.yaml", name: "A", parameters: [{ ...env, default: "from-a", choices: ["a1"] }] };
    const b = { ...WARP, path: "workflows/b.yaml", name: "B", parameters: [{ ...env, default: "from-b", choices: ["b1"] }] };
    const view = await open(listing({ workflows: [RELEASE, a, b] }));
    const field = () => view.getByTestId("workflow-value-env") as HTMLInputElement;

    act(() => useWorkspace.getState().setWorkflowsOpen(true, a.path));
    await waitFor(() => expect(field().value).toBe("from-a"));
    // From the palette, with the first one still on screen.
    act(() => useWorkspace.getState().setWorkflowsOpen(true, b.path));
    await waitFor(() => expect(field().value).toBe("from-b"));
    expect(view.getAllByTestId("workflow-value-env-choice").map((c) => c.textContent)).toEqual(["b1"]);
  });

  it("a_directory_nobody_has_enabled_offers_no_way_to_start_anything", async () => {
    // The files arrived with a clone. Until someone has read the command lines in them,
    // there is no route from this panel to a prompt — and the panel says so, with the
    // question's own surface one click away, rather than offering a row that fails.
    const list = listing({ consent: { state: "unasked" } });
    const { getByTestId, getAllByTestId, getByText } = await open(list);

    expect(getByTestId("workflows-not-enabled").textContent).toContain("not enabled");
    const rows = getAllByTestId("workflow-row");
    expect(rows.map((r) => r.getAttribute("role"))).toEqual([null, null]);

    fireEvent.click(getByText("Cut a release"));
    await settle();
    expect(api.workflowPlan).not.toHaveBeenCalled();
    expect(written).toEqual([]);

    // The route to answering it, rather than a dead end.
    fireEvent.click(getByTestId("workflows-open-directory"));
    expect(useWorkspace.getState().workspaceDirOpen).toBe(true);
    expect(useWorkspace.getState().workflowsOpen).toBe(false);
  });

  it("a_second_sequence_is_refused_while_one_is_still_going", async () => {
    // The store holds one run, so a second one would overwrite the first's progress and
    // every sentence about either would be about whichever reported last. The panel is
    // where that has to be caught: `runId` is component state, so a run started before
    // the panel was closed and reopened is invisible to it otherwise.
    useWorkspace.setState({
      stepRun: {
        id: "run_started_earlier",
        name: "Nightly checks",
        paneId: PANE,
        steps: [{ name: null, command: "cargo test --workspace" }],
        at: 0,
        phase: "running",
        done: [],
        outcome: null,
        // No file behind it and no end yet, which is what a run in flight looks like.
        origin: null,
        startedAt: Date.now(),
        endedAt: null,
      },
    });
    const { getByTestId, findAllByTestId, getByText } = await open();

    // Named on the list screen too, because that is where someone would otherwise reach
    // for Run and be told no with no explanation of what is in the way.
    expect(getByTestId("workflows-in-flight").textContent).toContain("Nightly checks");

    fireEvent.click(getByText("Cut a release"));
    await findAllByTestId("workflow-plan-step");
    expect(getByTestId("workflow-busy").textContent).toContain("Nightly checks");

    const runButton = getByTestId("workflow-run") as HTMLButtonElement;
    expect(runButton.disabled).toBe(true);
    fireEvent.click(runButton);
    await settle();
    expect(written).toEqual([]);
  });

  it("a_warp_file_is_listed_as_one_command_rather_than_as_a_sequence", async () => {
    // Both forms produce steps, and describing a Warp file as "1 step" would put it in
    // words its author never used: there is no second step for it to halt before.
    const { getAllByTestId } = await open();
    const rows = getAllByTestId("workflow-row").map((r) => r.textContent ?? "");
    expect(rows[0]).toContain("3 steps");
    expect(rows[1]).toContain("Warp format · one command");
  });

  it("a_workflow_file_that_did_not_parse_is_shown_with_the_parsers_own_message", async () => {
    // Hiding it leaves whoever committed the file with nothing to go on, which is the
    // argument the `.tervin/` listing makes about the same failure.
    const { findByTestId } = await open(
      listing({
        problems: [
          {
            path: "workflows/broken.yaml",
            member: "workflow",
            sentence:
              "broken.yaml could not be read: not valid YAML: did not find expected node content at line 2 column 10",
          },
        ],
      }),
    );
    expect((await findByTestId("workflows-problem")).textContent).toContain(
      "line 2 column 10",
    );
  });
});
