/**
 * @vitest-environment jsdom
 *
 * Guided mode's one sentence under a Block, and the levels that draw none.
 *
 * `DESIGN.md` allows *exactly one* plain-English sentence under a command in Guided, and
 * the constraint is the design: a mode that becomes chatty defeats it. Two things can
 * break that and neither is visible in a diff — a row that draws the sentence twice, and
 * a level other than Guided that draws it at all.
 *
 * **What the sentence says is not this file's claim.** It comes from `rules_engine`'s
 * `explain`, which is where the corpus lives and where `a_guided_explanation_is_one_
 * sentence_or_none` proves the shape of every string this can be handed. What is proved
 * here is the half only the interface can be wrong about: that the level decides whether
 * a line is drawn, that the directory the Block ran in is what gets asked about, and that
 * a row with no answer draws nothing rather than a placeholder.
 *
 * These go through `window.__TAURI_INTERNALS__` rather than spying on `lib/api`, for the
 * reason `blocks-note.dom.test.tsx` does: the claim includes *what crosses to Rust*, and
 * a spy on the wrapper cannot see a `cwd` that was dropped on the way.
 *
 * The module-level answer cache in `BlocksPanel` outlives `cleanup()`, so every test here
 * uses a command string of its own. A shared one would let a later test read an earlier
 * test's answer and call it a fetch.
 */

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, waitFor } from "@testing-library/react";
import { BlocksPanel } from "./BlocksPanel";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import type { BlockSummary } from "../lib/api";

/** One call that crossed the IPC boundary. */
type Call = { cmd: string; args: Record<string, unknown> };

const CWD = "/Users/dev/proj";

/**
 * What the Rust classifier answers for the command under test, keyed by the line.
 *
 * Real sentences, copied from `rules_engine::explain`'s table and from the rules it
 * restates, so this file is not asserting against text nothing produces. A line with no
 * entry answers `null`, which is the ordinary case on most rows.
 */
const EXPLANATIONS: Record<string, string> = {};

let calls: Call[] = [];

function block(over: Partial<BlockSummary> = {}): BlockSummary {
  return {
    id: "blk_1",
    pane_id: "pane_1",
    thread_id: null,
    command: "git status",
    cwd: CWD,
    host: "local",
    project: "proj",
    started_at: "2026-01-01T09:00:00.000Z",
    duration_ms: 12,
    exit_code: 0,
    status: "succeeded",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 64,
    output_truncated: false,
    git_branch: "main",
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "nothing to commit, working tree clean",
    ...over,
  };
}

/** Every `command_inspect` that crossed, oldest first. */
function inspections(): Record<string, unknown>[] {
  return calls.filter((c) => c.cmd === "command_inspect").map((c) => c.args);
}

/** The Guided lines currently on screen. */
function explanationLines(container: HTMLElement): string[] {
  return [...container.querySelectorAll('[data-testid="block-explanation"]')].map(
    (el) => el.textContent ?? "",
  );
}

beforeEach(() => {
  calls = [];
  for (const key of Object.keys(EXPLANATIONS)) delete EXPLANATIONS[key];

  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (cmd: string, args: Record<string, unknown>) => {
      calls.push({ cmd, args });
      if (cmd === "command_inspect") {
        const line = args.line as string;
        // The whole shape the command returns, not just the field under test: a
        // component reading `explanation` off a response that has lost its other fields
        // would pass here and fail against the real host.
        return Promise.resolve({
          commands: [],
          line: {
            level: "low",
            categories: [],
            reasons: [],
            side_effects: [],
            matched_rule: null,
            enforceable: false,
          },
          cross_command_reasons: [],
          explanation: EXPLANATIONS[line] ?? null,
          expansion: null,
          caveats: [],
        });
      }
      return Promise.reject(new Error(`unstubbed command: ${cmd}`));
    },
  };

  useWorkspace.setState({
    blocks: [],
    runningBlocks: {},
    appearance: DEFAULT_APPEARANCE,
    notices: [],
    disclosure: "standard",
  });
});

afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

describe("Guided mode under a Block", () => {
  it("a_block_carries_one_explanation_in_guided_and_none_in_standard", async () => {
    const command = "git status --guided-one";
    const sentence = "Lists the files in this project that have changed since the last commit.";
    EXPLANATIONS[command] = sentence;
    useWorkspace.setState({ blocks: [block({ command })], disclosure: "guided" });

    const guided = render(<BlocksPanel />);
    await waitFor(() => expect(explanationLines(guided.container)).toHaveLength(1));

    // Exactly one line, carrying exactly one sentence. Two lines and one line holding
    // two sentences are different bugs with the same symptom on screen, so both are
    // measured rather than the easier one.
    const drawn = explanationLines(guided.container).join("");
    expect(drawn).toBe(sentence);
    expect(drawn.split(".").filter((part) => part.trim() !== "")).toHaveLength(1);

    cleanup();
    calls = [];

    // Standard is the product as it was. Not "the line is empty" — the element is not
    // there, because a muted rule with nothing behind it is furniture.
    useWorkspace.setState({ disclosure: "standard" });
    const standard = render(<BlocksPanel />);
    expect(explanationLines(standard.container)).toHaveLength(0);
    // And nothing was asked. A level that fetched an answer it then declined to draw
    // would be doing the work and hiding it, which is a different product.
    expect(inspections()).toHaveLength(0);

    cleanup();
    calls = [];

    // Expert is the other direction and the same answer: it removes explanation, so it
    // certainly does not add any.
    useWorkspace.setState({ disclosure: "expert" });
    const expert = render(<BlocksPanel />);
    expect(explanationLines(expert.container)).toHaveLength(0);
    expect(inspections()).toHaveLength(0);
  });

  it("a_command_the_classifier_says_nothing_about_gets_no_line_at_all", async () => {
    // The load-bearing half of the design, seen from the interface. Most commands get
    // no sentence, and the row for one of them has to be identical to a Standard row —
    // otherwise Guided is a screen of empty rules, which is exactly the clutter the
    // "no second sentence" constraint exists to prevent.
    const described = "git status --guided-silence";
    const undescribed = "./scripts/testbed.sh --guided-silence";
    EXPLANATIONS[described] = "Lists the files in this project that have changed since the last commit.";

    useWorkspace.setState({
      blocks: [block({ id: "blk_a", command: described }), block({ id: "blk_b", command: undescribed })],
      disclosure: "guided",
    });

    const { container } = render(<BlocksPanel />);
    await waitFor(() => expect(inspections()).toHaveLength(2));
    await waitFor(() => expect(explanationLines(container)).toHaveLength(1));
    expect(explanationLines(container)[0]).toContain("Lists the files");
  });

  it("the_explanation_is_asked_for_with_the_directory_the_block_ran_in", async () => {
    // `rm -rf .` deleting the whole project is a different sentence from `rm -rf .`
    // deleting a directory, and the classifier can only tell them apart if it is given
    // the directory. The Block recorded the one it ran in; sending the current project
    // root instead would explain a command that ran somewhere else.
    const command = "rm -rf . --guided-cwd";
    const elsewhere = "/Users/dev/scratch";
    EXPLANATIONS[command] = "Deletes a root, home, or whole-project path.";

    useWorkspace.setState({
      blocks: [block({ command, cwd: elsewhere })],
      disclosure: "guided",
    });

    render(<BlocksPanel />);
    await waitFor(() => expect(inspections()).toHaveLength(1));
    expect(inspections()[0]).toEqual({ line: command, cwd: elsewhere });
  });

  it("a_block_recorded_on_another_host_is_not_explained_by_this_machines_aliases", async () => {
    // `command_inspect` expands the local alias table before it classifies. A `deploy`
    // that ran on `build-07` is not this laptop's `deploy`, so a sentence about it would
    // describe a command that never ran on that host — and unlike the completion strip,
    // which draws `expansion` beside the sentence, a Block row has nowhere to show that
    // a different string was read. So the question is not asked at all.
    const command = "deploy --guided-remote";
    EXPLANATIONS[command] = "kubectl targets what looks like a production environment.";

    useWorkspace.setState({
      blocks: [
        block({ id: "blk_remote", command, host: "build-07" }),
        block({ id: "blk_here", command, host: "local" }),
      ],
      disclosure: "guided",
    });

    // With the host column on, because the last assertion here is that the row still
    // says where it ran while saying nothing about what the command means.
    const { container } = render(<BlocksPanel hostColumn />);
    // The local row is the control: it proves the absence above is about the host and
    // not about a classifier that answered nothing for this string.
    await waitFor(() => expect(explanationLines(container)).toHaveLength(1));
    expect(explanationLines(container)[0]).toContain("kubectl targets");
    // And the remote row cost no IPC either — the shared cache means the two rows would
    // ask once between them, so this is the count for the local row alone.
    expect(inspections()).toHaveLength(1);
    expect(container.textContent).toContain("build-07");
  });

  it("the_same_command_on_two_rows_is_asked_about_once", async () => {
    // A history list is mostly the same twenty commands. Without the cache a screen of
    // Blocks asks the same question of the same string once per row, which is work
    // nobody sees until the list is long.
    const command = "cargo test --guided-cache";
    EXPLANATIONS[command] = "Runs this project's tests.";

    useWorkspace.setState({
      blocks: [
        block({ id: "blk_a", command }),
        block({ id: "blk_b", command }),
        block({ id: "blk_c", command }),
      ],
      disclosure: "guided",
    });

    const { container } = render(<BlocksPanel />);
    await waitFor(() => expect(explanationLines(container)).toHaveLength(3));
    expect(inspections()).toHaveLength(1);
  });

  it("an_explanation_that_could_not_be_read_leaves_the_row_alone_and_the_rail_quiet", async () => {
    // Drawn exactly as an explanation that does not exist, which is what most rows are.
    // A notice would put one sentence on the rail per command in the history, and the
    // thing lost is an aside — `docs/INDICATION.md` section 8 records the decision.
    const command = "git status --guided-failure";
    useWorkspace.setState({ blocks: [block({ command })], disclosure: "guided" });
    (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
      invoke: (cmd: string, args: Record<string, unknown>) => {
        calls.push({ cmd, args });
        return Promise.reject(new Error("the host is gone"));
      },
    };

    const { container } = render(<BlocksPanel />);
    await waitFor(() => expect(inspections()).toHaveLength(1));
    expect(explanationLines(container)).toHaveLength(0);
    expect(useWorkspace.getState().notices).toHaveLength(0);
  });
});
