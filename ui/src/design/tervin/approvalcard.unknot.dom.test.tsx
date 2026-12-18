/** @vitest-environment jsdom */

import { StrictMode } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import * as api from "@/lib/api";
import { useWorkspace } from "@/lib/store";
import { ApprovalSheet } from "@/components/ApprovalSheet";
import { map, reach } from "../unknot.testkit";
import { ApprovalCard } from "./ApprovalCard";

afterEach(cleanup);

const path = "/project/b.ts";
const named: api.NamedPath = { text: "./b.ts", resolved: path, reach: "inside_worktree", recursive: true };
const request: api.ApprovalRequest = {
  id: "req", action: "rm -rf ./b.ts *", kind: "command", cwd: "/project", host: "local",
  thread_id: "thr1", actor: "claude-code", reason: "Deletes files.",
  risk: { level: "high", categories: [], reasons: [], side_effects: [], matched_rule: "rm", enforceable: true },
  blast: { named: [named], widenings: [{ kind: "recursive", program: "rm" }, { kind: "glob", text: "*" }] },
  interceptable: true, created_at: "2026-01-01T00:00:00Z", available_scopes: [{ scope: "once" }],
};

function draw(paths = [named]) {
  return render(<ApprovalCard request={{ ...request, blast: { named: paths, widenings: [] } }} total={1} />);
}

it("the_reach_rows_appear_under_the_named_path_with_the_version_and_map_commit", async () => {
  const read = vi.spyOn(api, "unknotReach").mockResolvedValue(reach(path, {
    hub: { rank: 3, listed: 50, edge_type: "IMPORTS" },
  }));
  render(<StrictMode><ApprovalCard request={request} total={1} /></StrictMode>);
  const section = screen.getByRole("region", { name: "Reaches, per Unknot's map" });
  expect(section.textContent).toContain(named.text);
  await within(section).findByText("per unknot 0.4.0 at abc1234");
  within(section).getByText("imported by module:a.ts");
  within(section).getByText("hub rank 3 of the top 50 by IMPORTS fan-in");
  expect(within(section).getByText("module:a.ts").classList.contains("font-mono")).toBe(true);
  expect(read.mock.calls).toEqual([[path]]);
});

it("the_risk_row_and_every_widening_are_the_same_dom_with_and_without_unknot", async () => {
  vi.spyOn(api, "unknotReach").mockResolvedValue(reach(path));
  useWorkspace.setState({ pendingApprovals: [request], notices: [] });
  const approval = (card: api.ApprovalRequest) => (
    <><ApprovalSheet /><ApprovalCard request={card} total={1} /></>
  );
  const elsewhere: api.NamedPath = { ...named, text: "/other", resolved: "/other", reach: "elsewhere" };
  const without = { ...request, blast: { named: [elsewhere], widenings: request.blast!.widenings } };
  const view = render(approval(without));
  expect(screen.queryByText("Reaches, per Unknot's map")).toBeNull();
  const facts = () => [
    "approval-risk", "approval-widening-recursive", "approval-widening-glob", "approval-blast-paths",
    "approval-card-reaches", "approval-card-rule", "approval-card-allow", "approval-card-deny", "approval-card-always-deny",
  ].map((id) => screen.getByTestId(id).outerHTML);
  const before = facts();
  view.rerender(approval({ ...without, blast: { ...without.blast, named: [elsewhere, named] } }));
  expect(facts()).toEqual(before);
  await screen.findByText("imported by module:a.ts");
  expect(facts()).toEqual(before);
});

it("a_stale_map_draws_both_commits_and_still_draws_its_rows_labelled_stale", async () => {
  vi.spyOn(api, "unknotReach").mockResolvedValue(reach(path, {
    map: { ...map, stale: true, head: "def567890" },
  }));
  draw();
  await screen.findByText("stale: map at abc1234, HEAD at def5678; `unknot map` refreshes it");
  screen.getByText("module:a.ts");
});

it("not_installed_and_could_not_tell_are_two_sentences", async () => {
  const absent = "unknot is not on PATH; from a terminal, run the plugin's `bin/unknot cli install`";
  const uncertain = "could not tell whether unknot is installed: lookup timed out";
  vi.spyOn(api, "unknotReach")
    .mockRejectedValueOnce({ code: "unknot_not_installed", message: absent })
    .mockRejectedValueOnce({ code: "unknot_unproven", message: uncertain });
  draw([named, { ...named, reach: "inside_project", text: "../c.ts", resolved: "/project/c.ts" }]);
  await screen.findByText(absent);
  screen.getByText(uncertain);
});

it("the_buttons_draw_before_the_reach_answers_and_the_section_says_reading_unknots_map", () => {
  vi.spyOn(api, "unknotReach").mockReturnValue(new Promise(() => {}));
  draw();
  for (const id of ["allow", "deny", "always-deny"]) {
    expect(screen.getByTestId(`approval-card-${id}`).hasAttribute("disabled")).toBe(false);
  }
  screen.getByText("reading Unknot's map");
});

it("a_cut_list_says_n_shown_cut_by_unknots_cap", async () => {
  vi.spyOn(api, "unknotReach").mockResolvedValue(reach(path, { cut: true, importers: ["a", "c"] }));
  draw();
  await screen.findByText("2 shown, cut by Unknot's cap");
  screen.getByText("imported by 2 modules");
});

it("a_path_elsewhere_or_at_system_root_draws_no_unknot_row", async () => {
  const read = vi.spyOn(api, "unknotReach").mockResolvedValue(reach(path, { outside_map: true, importers: [] }));
  const view = draw((["elsewhere", "system_root", "inside_home"] as const).map((reach) => ({ ...named, reach })));
  expect(screen.queryByText("Reaches, per Unknot's map")).toBeNull();
  expect(read).not.toHaveBeenCalled();
  view.unmount();
  draw();
  await screen.findByText(/map holds no node at this path/);
});

async function expand(source_ref: string) {
  const id = "module:a.ts";
  const provenance = [{ source_ref, source_type: "inference", extractor: "typescript", confidence: "0.67" }];
  const read = vi.spyOn(api, "unknotReach").mockResolvedValueOnce(reach(path))
    .mockResolvedValueOnce(reach(path, { expanded: { id, provenance } }));
  draw();
  fireEvent.click(await screen.findByText(id));
  expect(read.mock.calls).toEqual([[path], [path, id]]);
  return screen.findByText(source_ref);
}

it("an_inference_source_draws_its_confidence_in_the_sub", async () => {
  const source = await expand("a.ts:1");
  expect(source.parentElement?.textContent).toContain("typescript");
  expect(source.parentElement?.textContent).toContain("inference");
  expect(source.parentElement?.querySelector("small")?.textContent).toContain("0.67");
});

it("a_redacted_value_is_drawn_as_unknot_wrote_it", async () => {
  const source = await expand("[REDACTED:token]");
  expect(source.textContent).toBe("[REDACTED:token]");
});
