/**
 * @vitest-environment jsdom
 *
 * Warden's half of the Traceability panel (spec 019 US1): its five words, what each is beside,
 * and that nothing runs before the press. The host is stubbed at Tauri's own `invoke`; what the
 * real CLI answers is `crates/tervin-app/tests/warden_coverage.rs`.
 */
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import type * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { SpecFiles } from "./SpecFiles";
import type { SpecsView } from "./useSpecs";

const CLI = "/work/warden/packages/cli/dist/bin/warden.js";
const STORE = "/work/tervin/artifacts/warden/warden.sqlite";
const KEY = "ui/src/x.test.ts::name";
const NOT_FOUND = `Warden CLI not found at ${CLI}; build it there with \`pnpm -w build\` or set WARDEN_CLI`;

let sent: [string, Record<string, unknown>][];
let probe: Partial<api.WardenProbe>;
let answer: () => Promise<api.WardenTrace>;

const row = (over: Partial<api.TraceRow> = {}): api.TraceRow => ({
  requirement_id: "R1", text: "One", criterion_ids: ["C1"], task_keys: ["TERV-1"], test_keys: [KEY],
  tag: "Open", sub: "Warden has not been asked", execution_id: null, ...over,
});

beforeEach(() => {
  sent = [];
  probe = {};
  answer = () => Promise.reject(new Error("not asked in this test"));
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (command: string, args: Record<string, unknown>) => {
      sent.push([command, args]);
      if (command === "warden_probe") {
        return Promise.resolve({ cli: CLI, found: true, store: STORE, store_found: true, version: null, note: null, ...probe });
      }
      return command === "spec_trace_warden" ? answer() : Promise.reject(new Error(`unstubbed command: ${command}`));
    },
  };
  useWorkspace.setState({ environment: { project_root: "/work/tervin" } as api.ShellEnvironment });
});
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

function panel(trace: api.TraceRow[]) {
  const detail = {
    summary: { id: "spec_1", slug: "t", title: "T", status: "draft", speckit: null, hash: "h", criteria_total: 0, criteria_met: 0,
      open_questions: 0, unparsed_lines: 0, problem: null },
    text: "", requirements: [], criteria: [], questions: [], constraints: [], decisions: [], raw: [], decided: [],
    read_problem: null, frontmatter_problem: null, findings: [], task_count: 0, tasks_md: null, requirement_rows: [], trace,
  };
  const specs = {
    loaded: true, problem: null, specs: [], detail, campaign: { status: null, problem: null }, grills: [], busy: false,
    refusal: null, draft: null, filed: null, selectedId: "spec_1", select: () => {}, approvable: false,
  } as unknown as SpecsView;
  render(<SpecFiles specs={specs} />);
  return within(screen.getByTestId("spec-trace"));
}

async function ask(trace: api.TraceRow[], rows: api.TraceRow[], runs: Record<string, string> = {}) {
  answer = () => Promise.resolve({ rows, runs });
  const drawn = panel(trace);
  fireEvent.click(await drawn.findByRole("button", { name: "Ask Warden" }));
  await drawn.findByText(/^As /);
  return drawn;
}

it("each_of_the_five_warden_words_is_drawn_with_its_tone_and_its_execution_id", async () => {
  const words: [string, string][] = [
    ["Observed passing", "text-success"], ["Failed", "text-destructive"], ["Quarantined", "text-muted-foreground"],
    ["Not tested", "text-muted-foreground"], ["Unlinked", "text-muted-foreground"],
  ];
  const drawn = await ask([row()], words.map(([tag], at) => row({
    requirement_id: `R${at + 1}`, tag, sub: `per warden ingest EXEC-${at} on 2026-12-14: as Warden saw it`, execution_id: `EXEC-${at}`,
  })));
  const rows = drawn.getAllByTestId("trace-row");
  words.forEach(([tag, tone], at) => {
    expect(within(rows[at]!).getByText(tag).className).toContain(tone);
    expect(rows[at]!.textContent).toContain(`EXEC-${at}`);
  });
});

it("nothing_runs_until_the_press_and_the_press_names_the_cli_that_was_shown", async () => {
  const drawn = panel([row()]);
  await drawn.findByRole("button", { name: "Ask Warden" });
  expect(sent).toEqual([["warden_probe", { shown: null }]]);
  expect(drawn.getByText(`Runs ${CLI} on ${STORE}.`)).toBeTruthy();
  answer = () => Promise.resolve({ rows: [row()], runs: {} });
  fireEvent.click(drawn.getByRole("button", { name: "Ask Warden" }));
  await drawn.findByText(/^As /);
  expect(sent.at(-1)).toEqual(["spec_trace_warden", { specId: "spec_1", shown: CLI }]);
});

it("a_criterion_with_no_test_reads_not_written_and_open", async () => {
  const drawn = panel([row({ test_keys: [], sub: "C1 names no test" }), row({ requirement_id: "R2" })]);
  const first = drawn.getAllByTestId("trace-row")[0]!;
  expect(first.textContent).toContain("->  not written");
  expect(within(first).getByText("Open")).toBeTruthy();
  await drawn.findByRole("button", { name: "Ask Warden" });
});

it("warden_not_found_is_drawn_once_and_the_hops_before_it_still_draw", async () => {
  probe = { found: false, note: NOT_FOUND };
  const drawn = panel([row({ sub: NOT_FOUND }), row({ requirement_id: "R2", sub: NOT_FOUND })]);
  await waitFor(() => expect(drawn.getAllByText(NOT_FOUND)).toHaveLength(1));
  expect(drawn.queryByRole("button")).toBeNull();
  for (const drawnRow of drawn.getAllByTestId("trace-row")) {
    expect(drawnRow.textContent).toContain(`C1  ->  Task TERV-1  ->  ${KEY}`);
    expect(within(drawnRow).getByText("Open")).toBeTruthy();
  }
});

it("met_at_is_a_sub_line_and_never_the_tag_beside_a_warden_word", async () => {
  const drawn = await ask([row({ tag: "Met", sub: "met 2026-12-16, recorded through `task_criteria_set`" })], [
    row({ tag: "Failed", sub: "per warden ingest EXEC-7 on 2026-12-14: it broke; recorded met 2026-12-16", execution_id: "EXEC-7" }),
  ]);
  expect(drawn.queryByText("Met")).toBeNull();
  expect(drawn.getByText("Failed")).toBeTruthy();
  expect(drawn.getByText(/recorded met 2026-12-16$/)).toBeTruthy();
});

it("with_no_criterion_naming_a_test_the_empty_sentence_names_the_key_form", () => {
  const drawn = panel([row({ test_keys: [], sub: "C1 names no test" })]);
  expect(drawn.getByText(/\(test: <filePath>::<name>\)/)).toBeTruthy();
  expect(sent).toEqual([]);
});

it("a_refusal_is_said_and_leaves_the_rows_as_they_were", async () => {
  answer = () => Promise.reject({ code: "warden", message: "`warden coverage` failed: the store is locked" });
  const drawn = panel([row()]);
  fireEvent.click(await drawn.findByRole("button", { name: "Ask Warden" }));
  expect((await drawn.findByRole("alert")).textContent).toContain("the store is locked");
  expect(within(drawn.getByTestId("trace-row")).getByText("Open")).toBeTruthy();
  expect(drawn.getByRole("button", { name: "Ask Warden" })).toBeTruthy();
});

it("a_row_opens_the_run_that_ingested_its_execution_and_only_where_one_is_known", async () => {
  const seen = (id: string, execution_id: string) => row({ requirement_id: id, tag: "Observed passing", sub: `per warden ingest ${execution_id}`, execution_id });
  const drawn = await ask([row()], [seen("R1", "EXEC-1"), seen("R2", "EXEC-2")], { "EXEC-1": "run_7" });
  const open = drawn.getAllByRole("button", { name: "Open its Run" });
  expect(open).toHaveLength(1);
  fireEvent.click(open[0]!);
  expect(useWorkspace.getState().wantedRun).toBe("run_7");
});
