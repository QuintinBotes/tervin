/**
 * @vitest-environment jsdom
 *
 * Review's checks (spec 026 US3): what Run Ponytail sends is on screen before it is sent, and what
 * became of the run is said in the host's words. The host half, a stand-in `claude` over real
 * pipes, is `crates/tervin-app/tests/lane_findings.rs`.
 */

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../../lib/api";
import { ChecksSection } from "../../design/tervin/Checks";
import { markOf, payloadOf } from "./useFindings";
import { useCheck } from "./useCheck";

const TREE = "/w/task-a";
const FILE = {
  path: "src/a.rs", old_path: null, raw_header: ["diff --git a/src/a.rs b/src/a.rs"],
  hunks: [{ old_start: 1, old_lines: 1, new_start: 1, new_lines: 1, section: null, digest: "d",
    lines: [{ kind: "added", content: "let a = 2;", old_lineno: null, new_lineno: 1 }] }],
} as unknown as api.FileDiff;
const EMPTY = "No finding from a check is kept on this change set. Run one above.";

const HOST: api.CheckSheet = { profile_id: "claude", profile: "Claude", identity: "id-1", lead: "/ponytail:ponytail-review\n\n" };

let ended: (e: api.CheckEnded) => void;
beforeEach(() => {
  vi.spyOn(api, "onCheckEnded").mockImplementation(async (handler) => { ended = handler; return () => {}; });
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function Harness({ files = [FILE], task = "tsk_1", onPartner = null, tools = [] }: {
  tools?: api.ToolReviewer[]; files?: api.FileDiff[]; task?: string | null; onPartner?: (() => void) | null;
}) {
  return <ChecksSection check={useCheck({ tree: TREE, task, files, checked: false, tools })} onPartner={onPartner} />;
}
const press = async (name: string) => { fireEvent.click(screen.getByRole("button", { name })); await act(async () => {}); };

it("run_ponytail_sends_only_what_the_sheet_showed_and_only_after_run", async () => {
  vi.spyOn(api, "checkSheet").mockResolvedValue(HOST);
  const run = vi.spyOn(api, "checkRun").mockResolvedValue("thr_1");
  const partner = vi.fn();
  const view = render(<Harness onPartner={partner} />);
  expect(screen.getByText(EMPTY)).toBeTruthy();
  await press("Partner review");
  expect(partner).toHaveBeenCalled();
  await press("Run Ponytail");
  expect(run).not.toHaveBeenCalled();
  const payload = payloadOf([FILE]);
  expect(screen.getByTestId("check-sent").textContent).toBe(`/ponytail:ponytail-review\n\n${payload}`);
  // The diff moving under an open sheet does not change what Run sends.
  view.rerender(<Harness files={[FILE, FILE]} onPartner={partner} />);
  await press("Run");
  expect(run).toHaveBeenCalledWith(HOST, TREE, payload, { task_id: "tsk_1", diff_mark: markOf(payload) }, null);
  expect(screen.getByRole("status").textContent).toContain("running as a Thread");
  expect(screen.queryByRole("button", { name: "Run Ponytail" })).toBeNull();
  act(() => ended({ task_id: "tsk_1", said: "Ponytail's last message is not the findings shape: x", text: "Looks fine." }));
  expect(screen.getByRole("status").textContent).toContain("not the findings shape");
  expect(screen.getByTestId("check-text").textContent).toBe("Looks fine.");
  expect(screen.getByRole("button", { name: "Run Ponytail" })).toBeTruthy();
});

it("a_claude_without_ponytail_is_said_in_words_and_dims_no_control", async () => {
  const said = "Ponytail is not installed on Claude; Settings, Agent tools lists the install sequence.";
  vi.spyOn(api, "checkSheet").mockRejectedValue({ code: "no_ponytail", message: said });
  render(<Harness />);
  await press("Run Ponytail");
  expect(screen.getByRole("status").textContent).toContain(said);
  expect(screen.queryByTestId("check-sheet")).toBeNull();
  for (const button of screen.getAllByRole("button")) expect((button as HTMLButtonElement).disabled).toBe(false);
});

it("a_change_set_no_task_holds_has_no_checks_section", () => {
  const { container } = render(<Harness task={null} onPartner={() => {}} />);
  expect(container.innerHTML).toBe("");
});

it("a_check_that_started_without_its_record_is_said_to_be_running_and_offers_no_second_run", async () => {
  vi.spyOn(api, "checkSheet").mockResolvedValue(HOST);
  vi.spyOn(api, "checkRun").mockRejectedValue({ code: "launch_persistence", message: "Agent started, and its record could not be saved." });
  render(<Harness />);
  await press("Run Ponytail");
  await press("Run");
  expect(screen.getByRole("status").textContent).toContain("Agent started");
  expect(screen.getByRole("status").textContent).not.toContain("did not start");
  expect(screen.queryByRole("button", { name: "Run Ponytail" })).toBeNull();
});

it("an_mcp_tool_reviewer_is_run_through_an_agent_as_its_sheet_said", async () => {
  const lint = { name: "lint", tool: "mcp__house__lint" };
  const ask = vi.spyOn(api, "checkSheet").mockResolvedValue({ ...HOST, lead: "Call the MCP tool `mcp__house__lint`\n\n" });
  const run = vi.spyOn(api, "checkRun").mockResolvedValue("thr_1");
  render(<Harness tools={[lint]} />);
  await press("Run lint");
  expect(ask).toHaveBeenCalledWith(lint);
  const sheet = screen.getByRole("group", { name: "Run lint" });
  expect(sheet.textContent).toContain("told to call mcp__house__lint, and that server may send the change set elsewhere");
  expect(sheet.textContent).not.toContain("Ponytail");
  expect(run).not.toHaveBeenCalled();
  await press("Run");
  const payload = payloadOf([FILE]);
  expect(run).toHaveBeenCalledWith(expect.anything(), TREE, payload, { task_id: "tsk_1", diff_mark: markOf(payload) }, lint);
  expect(screen.getByRole("status").textContent).toContain("lint is running as a Thread");
});
