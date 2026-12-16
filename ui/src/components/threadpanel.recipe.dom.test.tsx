/**
 * @vitest-environment jsdom
 *
 * A verification recipe an agent prepared with Proofmesh, approved and run from the Thread
 * (#344). The binding is read from the person's Proofmesh and drawn before the press, and the
 * press names the binding it was shown. The host's half is `crates/tervin-app/src/verification.rs`.
 */

import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { ThreadPanel } from "./ThreadPanel";

const ID = "vr_0a1b2c3d4e5f60718293a4b5";

function completed(tool_name: string, output_summary: string, is_error = false): api.TervinEvent {
  return {
    id: `ev_${tool_name}_${output_summary}`,
    thread_id: "thr_1",
    ts: "2026-08-12T09:30:00.000Z",
    agent: { runtime_id: "codex", display_name: "Codex", tier: "structured" },
    project: "proj",
    cwd: "/proj",
    summary: `${tool_name} completed`,
    raw: null,
    links: [],
    payload: { type: "tool.completed", tool_use_id: "", tool_name, is_error, output_summary },
  } as api.TervinEvent;
}

function thread(events: api.TervinEvent[]) {
  useWorkspace.setState({
    activeThreadId: "thr_1",
    threads: {
      thr_1: { id: "thr_1", runtimeId: "codex", title: "t", state: "executing", events } as unknown as ThreadView,
    },
  });
}

const RECIPE: api.ProofmeshRecipe = {
  id: ID,
  state: "prepared",
  binding: '{\n  "recipe": {\n    "command": ["pnpm", "test"]\n  }\n}',
  binding_hash: "h1",
  expires_at: "2026-12-16T15:00:00Z",
};

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({
    threads: {}, activeThreadId: null, tabs: [], panes: {}, activeTabId: null, appearance: DEFAULT_APPEARANCE,
    agents: null, notices: [], pendingApprovals: [], stagedAttachments: [], activeModel: "", activeEffort: "",
    activeMode: "", activeCwd: null,
  });
});

it("a_recipe_is_approved_and_run_only_after_its_binding_is_drawn_and_names_that_binding", async () => {
  const read = vi.spyOn(api, "proofmeshRecipe").mockResolvedValue(RECIPE);
  const run = vi.spyOn(api, "proofmeshRecipeRun").mockResolvedValue({
    approved: [`approved ${ID} by me`],
    ran: [`verification ${ID} finished: exit 0`],
    exit_code: 0,
  });
  thread([
    completed("proofmesh/prepare_verification", `Proofmesh verification recipe: ${ID}`),
    // Another server's tool, a failed call, and the line as a tool's own output: no offer.
    completed("other/prepare_verification", `Proofmesh verification recipe: ${ID}`),
    completed("proofmesh/prepare_verification", `Proofmesh verification recipe: ${ID}`, true),
    completed("proofmesh/prepare_verification", `output: Proofmesh verification recipe: ${ID}`),
  ]);
  render(<ThreadPanel />);
  const offers = screen.getAllByRole("button", { name: "Read the recipe" });
  expect(offers).toHaveLength(1);
  expect(read).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Approve and run" })).toBeNull();

  await act(async () => fireEvent.click(offers[0]!));
  expect(read).toHaveBeenCalledWith(ID);
  expect(screen.getByTestId("recipe-binding").textContent).toBe(RECIPE.binding);
  // What the binding cannot promise is said before the press: no container, no network limit.
  expect(screen.getByTestId("recipe").textContent).toContain("without a container");
  expect(run).not.toHaveBeenCalled();

  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Approve and run" })));
  expect(run).toHaveBeenCalledWith(ID, "h1");
  expect(screen.getByTestId("recipe-ran").textContent).toContain(`verification ${ID} finished: exit 0`);
});

it("a_recipe_proofmesh_no_longer_holds_as_prepared_offers_no_approval", async () => {
  vi.spyOn(api, "proofmeshRecipe").mockResolvedValue({ ...RECIPE, state: "expired" });
  thread([completed("mcp__proofmesh__prepare_verification", `Proofmesh verification recipe: ${ID}`)]);
  render(<ThreadPanel />);
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Read the recipe" })));
  expect(screen.getByTestId("recipe").textContent).toContain("expired");
  expect(screen.queryByRole("button", { name: "Approve and run" })).toBeNull();
});

it("two_consecutive_proofmesh_answers_that_differ_are_two_rows", () => {
  thread([
    completed("proofmesh/verify_claim", "Proofmesh verdict: supported"),
    completed("proofmesh/verify_claim", "Proofmesh verdict: refuted"),
  ]);
  render(<ThreadPanel />);
  const chips = screen.getAllByTestId("thread-event-claim").map((c) => c.textContent);
  expect(chips).toEqual(["agent's Proofmesh check: supported", "agent's Proofmesh check: refuted"]);
});
