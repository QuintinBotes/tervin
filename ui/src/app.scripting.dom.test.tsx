/**
 * @vitest-environment jsdom
 *
 * What the window does when AppleScript's `run workflow` names one.
 *
 * Slice 32.2 shipped the deciding half — `macos::scripting` resolves the name against
 * the files on disk, refuses an unknown or an ambiguous one, writes the two audit rows
 * and emits `scripting://run-workflow` — and no listener. The verb validated, audited,
 * emitted into silence and returned "Asked the window to open the consent surface…",
 * with nothing on screen changing: a control that succeeds and visibly does nothing,
 * which is the shape `DESIGN.md` rejects outright. The reply's words were true and the
 * product still knew the ask could not be answered.
 *
 * The claim here is the half that was missing, and it is the surface rather than the
 * subscription: a handler that listened and opened nothing would pass any assertion
 * about the event having been heard. So what is asserted is the workflow's own lines on
 * screen — the consent surface the dictionary names — and, just as load-bearing, that
 * nothing was submitted to reach them.
 *
 * The Apple event itself is out of reach from here and from `cargo test` alike: it
 * needs a bundle with `NSAppleScriptEnabled`, and nobody has driven the built app
 * from a script.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { useWorkspace } from "./lib/store";

/** Every handler currently subscribed, by event name. */
let listeners: Map<string, Set<(payload: unknown) => void>>;

/** The workflow the host resolved, as `workflows` serves the listing it is in. */
const RELEASE = {
  path: "workflows/release.yaml",
  name: "Cut a release",
  description: "The two commands, in order",
  tags: [],
  format: "tervin",
  steps: [
    { name: null, command: "cargo fmt --check" },
    { name: null, command: "cargo test --workspace --no-fail-fast" },
  ],
  parameters: [],
  unused_arguments: [],
  unrecognised: [],
  source_url: null,
  shells: [],
} as unknown as api.WorkflowView;

const LISTING = {
  project_root: "/tmp/a-project",
  present: true,
  workflows: [RELEASE],
  problems: [],
  truncated: false,
  consent: { state: "given", at: "2026-01-01T00:00:00Z" },
  digest: "d1",
} as unknown as api.WorkflowList;

/** The lines a run would submit — what the consent surface exists to show. */
const PLAN = {
  path: RELEASE.path,
  name: RELEASE.name,
  format: "tervin",
  steps: [
    { name: null, command: "cargo fmt --check", unfilled: [] },
    { name: null, command: "cargo test --workspace --no-fail-fast", unfilled: [] },
  ],
  unfilled: [],
  digest: "d1",
} as unknown as api.WorkflowPlan;

function backend(): void {
  listeners = new Map();

  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const set = listeners.get(event) ?? new Set();
    set.add(handler as (payload: unknown) => void);
    listeners.set(event, set);
    return Promise.resolve(() => {
      set.delete(handler as (payload: unknown) => void);
    });
  });

  vi.spyOn(api, "workflows").mockResolvedValue(LISTING);
  vi.spyOn(api, "workflowPlan").mockResolvedValue(PLAN);
  vi.spyOn(api, "agentsOverview").mockResolvedValue({
    profiles: [],
    default_profile: null,
    launch_options: {},
    tiers: {}, model_selection: {},
    profiles_path: "/tmp/agents.toml",
    mcp_path: "/tmp/mcp.json",
  });
  vi.spyOn(api, "agentsDiscovery").mockResolvedValue({
    discovered: [],
    import_candidates: [],
  });
  vi.spyOn(api, "rulesPending").mockResolvedValue([]);
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend-1",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
}

/** Deliver a backend event to everything listening for it. */
async function emit(event: string, payload: unknown): Promise<void> {
  await act(async () => {
    for (const handler of listeners.get(event) ?? []) handler(payload);
  });
  await act(async () => {
    for (let i = 0; i < 8; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

beforeAll(() => {
  installBrowserGaps();
});

beforeEach(() => {
  setWindowWidth(1400);
  resetWorkspace();
  backend();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("AppleScript's run workflow, once the event reaches the window", () => {
  it("opens_the_named_workflows_consent_surface_with_every_line_it_would_submit", async () => {
    const view = await mountApp();
    const wrote = vi.spyOn(api, "ptyWrite");

    // Exactly the payload `install_scripting` emits: the name the script asked for and
    // the path relative to `.tervin/`, which is the spelling the surface names its own
    // rows by.
    await emit(api.SCRIPTING_RUN_WORKFLOW_EVENT, {
      name: RELEASE.name,
      path: RELEASE.path,
    });

    // The lines themselves, not a count and not the workflow's name: the surface is the
    // showing that consent is given to, so what it draws is what is asserted.
    const steps = view.getAllByTestId("workflow-plan-step").map((el) => el.textContent);
    expect(steps.join("\n")).toContain("cargo fmt --check");
    expect(steps.join("\n")).toContain("cargo test --workspace --no-fail-fast");

    // And the request is spent, so Back reaches the list rather than bouncing straight
    // out of it — the same taking the palette's rows rely on.
    expect(useWorkspace.getState().workflowFocus).toBeNull();

    // The whole reason the dictionary has this verb instead of `do script`: asking for
    // the surface is all a script can do, and nothing reached a pane.
    expect(wrote).not.toHaveBeenCalled();
  });

  it("says_the_file_is_gone_rather_than_opening_the_list_as_though_nothing_was_asked", async () => {
    const view = await mountApp();

    // The host resolved the name against the disk a moment ago; this listing was read
    // when the panel opened. A file that left the repository between the two is the one
    // case where the window knows something the verb did not, and the surface opening
    // on its plain list would read as the script having done nothing.
    await emit(api.SCRIPTING_RUN_WORKFLOW_EVENT, {
      name: "Deploy",
      path: "workflows/deploy.yaml",
    });

    expect(view.getByTestId("workflows-refusal").textContent).toContain(
      "workflows/deploy.yaml",
    );
  });
});
