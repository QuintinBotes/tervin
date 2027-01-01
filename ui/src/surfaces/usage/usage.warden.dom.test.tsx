/**
 * @vitest-environment jsdom
 *
 * Warden's two sections on Usage (spec 019 US4). `ANSWER` has the shape `warden coverage --json`
 * gives through the host; the real CLI's own is read in `crates/tervin-app/tests/warden_coverage.rs`.
 */
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, it } from "vitest";
import { map } from "../../design/unknot.testkit";
import type * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { UsageSurface } from "./UsageSurface";

const CLI = "/work/warden/packages/cli/dist/bin/warden.js";
const STORE = "/work/tervin/artifacts/warden/warden.sqlite";
const latest = { execution_id: "EXEC-af84b7fe", started_at: "2026-12-30T14:00:00Z" };
const ANSWER: api.WardenOverview = {
  store: STORE,
  requirements: [
    { id: "REQ-1", title: "It opens", status: "PASSED", linked_keys: ["a::one"], unlinked_keys: [], latest },
    { id: "REQ-2", title: "It closes", status: "FAILED", linked_keys: ["a::two"], unlinked_keys: [], latest },
    { id: "REQ-3", title: "It waits", status: "PARTIAL", linked_keys: ["a::three"], unlinked_keys: ["a::four"], latest },
    { id: "REQ-4", title: "It ends", status: "NOT_TESTED", linked_keys: [], unlinked_keys: ["tests/e2e/x.ts::gone"], latest: null },
  ],
  flaky: [
    { key: "a::three", quarantined: true, quarantine_events: 2 },
    { key: "a::five", quarantined: false, quarantine_events: 1 },
  ],
};

let sent: [string, unknown][];
let probe: Partial<api.WardenProbe>;

beforeEach(() => {
  sent = [];
  probe = {};
  (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ = {
    invoke: (command: string, args: unknown) => {
      sent.push([command, args]);
      if (command === "unknot_architecture") return Promise.resolve({ map, hubs: [], cycles: [], edge_type: "IMPORTS" });
      if (command === "warden_probe") {
        return Promise.resolve({ cli: CLI, found: true, store: STORE, store_found: true, version: null, note: null, ...probe });
      }
      return command === "warden_coverage" ? Promise.resolve(ANSWER) : Promise.reject(new Error(`unstubbed command: ${command}`));
    },
  };
  useWorkspace.setState({ threads: {}, environment: { project_root: "/work/tervin" } as api.ShellEnvironment });
});
afterEach(() => {
  cleanup();
  delete (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
});

async function asked() {
  render(<UsageSurface />);
  const coverage = within(await screen.findByTestId("usage-warden-coverage"));
  expect(sent.some(([command]) => command === "warden_coverage")).toBe(false);
  fireEvent.click(coverage.getByRole("button", { name: "Ask Warden" }));
  await coverage.findByText(`As ${CLI} answered from ${STORE}.`);
  expect(sent.at(-1)).toEqual(["warden_coverage", { shown: CLI, store: STORE }]);
  return coverage.getAllByTestId("warden-requirement");
}

it("each_requirement_is_a_row_with_wardens_coverage_word_verbatim", async () => {
  const rows = await asked();
  expect(rows).toHaveLength(4);
  ANSWER.requirements.forEach((requirement, at) => {
    expect(within(rows[at]!).getByText(requirement.status)).toBeTruthy();
    expect(rows[at]!.textContent).toContain(requirement.title);
  });
  expect(rows[0]!.textContent).toContain("EXEC-af84b7fe");
});

it("a_not_tested_requirement_names_its_unlinked_key", async () => {
  const rows = await asked();
  expect(rows[3]!.textContent).toContain("NOT_TESTED");
  expect(rows[3]!.textContent).toContain("No execution in the store holds tests/e2e/x.ts::gone");
});

it("a_flaky_key_reads_quarantined_or_flaky_with_its_event_count", async () => {
  await asked();
  const rows = within(screen.getByTestId("usage-warden-flaky")).getAllByTestId("warden-flaky").map((row) => row.textContent);
  expect(rows).toEqual(["Quarantineda::three2 quarantine events", "Flakya::five1 quarantine event"]);
});

it("with_no_store_the_empty_sentence_names_the_path_and_the_command", async () => {
  probe = { store_found: false };
  render(<UsageSurface />);
  const coverage = within(await screen.findByTestId("usage-warden-coverage"));
  expect(coverage.getByText(`There is no Warden store at ${STORE}. \`node scripts/warden.mjs\` builds one.`)).toBeTruthy();
  expect(coverage.queryByRole("button")).toBeNull();
  expect(screen.queryByTestId("usage-warden-flaky")).toBeNull();
});

it("an_answer_asked_for_before_the_project_changed_is_dropped_also_after_a_return_to_it", async () => {
  const answers: ((answer: api.WardenOverview) => void)[] = [];
  const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
  const { invoke } = internals;
  internals.invoke = (command, args) => command === "warden_coverage" ? new Promise((resolve) => { answers.push(resolve); }) : invoke(command, args);
  const root = (project_root: string) => act(async () => useWorkspace.setState({ environment: { project_root } as api.ShellEnvironment }));
  const press = async () => fireEvent.click(await screen.findByRole("button", { name: "Ask Warden" }));
  render(<UsageSurface />);
  await press();
  await root("/work/other");
  await root("/work/tervin");
  await press();
  await act(async () => answers[1]!({ ...ANSWER, requirements: [ANSWER.requirements[1]!] }));
  await act(async () => answers[0]!(ANSWER));
  expect(screen.getAllByTestId("warden-requirement")).toHaveLength(1);
});
