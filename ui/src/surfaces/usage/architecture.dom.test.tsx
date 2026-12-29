/** @vitest-environment jsdom */

import { afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { installBrowserGaps } from "../../app.harness";
import { paneObservability, TerminalPane } from "../../components/TerminalPane";
import { map } from "../../design/unknot.testkit";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { UsageSurface } from "./UsageSurface";

const diagnose = "Run unknot diagnose (records a run in .unknot/)";
const time = "2026-12-10T09:41:00Z";
const finding: api.UnknotFinding = {
  id: "F-12", kind: "coupling", risk: "low", priority: 0.812, title: "Split the reader",
  evidence: [
    { label: "contradicted", summary: "Importer present", source_ref: "a.ts:1" },
    { label: "observed", summary: "Importer removed", source_ref: "b.ts:2" },
  ],
};
const answers = Array.from({ length: 10 }, (_, i) => ({
  key: `${i + 1}_question`, answer: i === 1 ? [] : i === 2 ? null : `answer ${i + 1}`,
}));

beforeAll(installBrowserGaps);
beforeEach(() => {
  useWorkspace.setState((s) => ({ threads: {}, projectSwitches: s.projectSwitches + 1 }));
  vi.spyOn(api, "ledgerRecent").mockResolvedValue([]);
  vi.spyOn(api, "usageByWork").mockRejectedValue(new Error("No history"));
  vi.spyOn(api, "insightsSeries").mockRejectedValue(new Error("No board"));
  vi.spyOn(api, "unknotArchitecture").mockResolvedValue({
    map, edge_type: "IMPORTS", hubs: [{ id: "module:core", n: 17 }], cycles: [{ members: ["x.ts", "y.ts"] }],
  });
  vi.spyOn(api, "unknotDiagnose").mockResolvedValue({ map, ran_at: time, findings: [finding] });
  vi.spyOn(api, "unknotExplain").mockResolvedValue({
    map, id: finding.id, answers, alternatives: [{ id: "retain" }, { id: "delete" }],
  });
});
afterEach(cleanup);

function open() {
  render(<UsageSurface />);
  return screen.getByRole("region", { name: "Architecture, per Unknot" });
}

async function run() {
  const panel = open();
  fireEvent.click(within(panel).getByRole("button", { name: diagnose }));
  await within(panel).findByText(finding.title);
  return panel;
}

async function explain() {
  const panel = await run();
  fireEvent.click(within(panel).getByRole("button", { name: "Explain" }));
  await within(panel).findByText("1_question");
  return panel;
}

it("a_contradicted_finding_draws_its_tag_and_both_evidence_items", async () => {
  const panel = await run();
  within(panel).getByText("Contradicted");
  within(panel).getByText("F-12 · coupling · low · priority 0.812, per unknot 0.4.0 at abc1234");
  for (const item of finding.evidence) {
    expect(panel.textContent).toContain(item.summary);
    expect(panel.textContent).toContain(item.source_ref);
  }
  expect(panel.textContent).toContain(time);
  cleanup();
  expect(open().textContent).toContain(finding.title);
  expect(api.unknotDiagnose).toHaveBeenCalledTimes(1);
});

it("an_empty_answer_draws_cannot_answer", async () => {
  const panel = await explain();
  expect(within(panel).getAllByText("cannot answer")).toHaveLength(2);
});

it("no_bar_is_drawn_anywhere_in_the_panel", async () => {
  const panel = await explain();
  expect(panel.querySelector("progress, meter, [role=progressbar], [role=meter], [data-slot=progress]")).toBeNull();
  expect(panel.textContent).not.toContain("%");
});

it("opening_the_panel_spawns_no_diagnose_and_the_button_says_what_it_records", async () => {
  const panel = open();
  await within(panel).findByText("module:core");
  within(panel).getByText("17");
  within(panel).getByText(/x.ts.*y.ts/);
  within(panel).getByText("per unknot 0.4.0 at abc1234");
  within(panel).getByRole("button", { name: diagnose });
  expect(api.unknotArchitecture).toHaveBeenCalledTimes(1);
  expect(api.unknotDiagnose).not.toHaveBeenCalled();
  expect(api.unknotExplain).not.toHaveBeenCalled();
});

it("explain_draws_ten_rows_in_unknots_order_with_retain_among_the_alternatives", async () => {
  const panel = await explain();
  expect(api.unknotExplain).toHaveBeenCalledWith("F-12");
  expect([...panel.querySelectorAll("dt")].map((row) => row.textContent)).toEqual(answers.map((a) => a.key));
  expect(panel.querySelectorAll("dd")).toHaveLength(10);
  within(panel).getByText("answer 10");
  within(panel).getByText("retain");
  within(panel).getByText("delete");
});

it("the_accept_action_fills_the_pane_and_runs_nothing", async () => {
  const write = vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "on").mockResolvedValue(() => {});
  vi.spyOn(api, "blockOutput").mockResolvedValue("");
  vi.spyOn(api, "annotationList").mockResolvedValue([]);
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend", shell: "zsh", integration_installed: true, integration_note: null,
  } as Awaited<ReturnType<typeof api.ptySpawn>>);
  useWorkspace.setState({
    surface: "usage", tabs: [{ id: "tab", activePaneId: "pane" } as never], activeTabId: "tab",
    panes: { pane: { id: "pane", title: "zsh", cwd: "/proj", threadId: null, exited: false, exitCode: null, bell: false } },
  });
  render(<TerminalPane paneId="pane" active onFocus={() => {}} />);
  await waitFor(() => expect(paneObservability("pane").kind).not.toBe("no-shell"));
  const panel = await run();
  const command = 'unknot accept F-12 --rationale ""';
  fireEvent.click(within(panel).getByRole("button", { name: `Fill a pane with ${command}` }));
  const sent = write.mock.calls.map(([id, bytes]) => [id, new TextDecoder().decode(bytes)]);
  expect(sent).toEqual([["backend", command]]);
  expect(sent[0]![1]).not.toMatch(/[\r\n]/);
  expect(useWorkspace.getState().surface).toBe("terminal");
});
