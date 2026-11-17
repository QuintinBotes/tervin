/**
 * @vitest-environment jsdom
 *
 * Discovery runs once, and a control to run it again.
 *
 * **The defect this is about is a stale truth, not a wrong one.** `App.tsx` calls
 * `refreshAgents` during startup and nothing calls it after, so the local-endpoint probe
 * answers for the moment the window opened and keeps answering with it. A user who starts
 * LM Studio afterwards reads "Nothing is answering at http://127.0.0.1:1234/v1" — a
 * sentence that was true when it was measured and is false when it is read, with nothing
 * on screen to say which. That is the harder half of the honesty rule: an observation with
 * no freshness is indistinguishable from a current one.
 *
 * Observed on 2026-08-28 with LM Studio serving two models at that exact address while the
 * section said nothing was there.
 *
 * So the claims here are about the chain rather than the button: pressing it asks the host
 * again, and what comes back is what the surface then draws.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { SettingsSurface } from "./SettingsSurface";

const CHECKED_AT = "2026-11-16T09:41:07Z";

/** One discovered runtime, in the shape the host returns. */
function runtime(
  id: string,
  available: boolean,
  presence: api.Presence = available ? { kind: "observed" } : { kind: "absent" },
): api.Discovery {
  return {
    runtime_id: id,
    name: id,
    display_name: id,
    available,
    presence,
    checked_at: CHECKED_AT,
    path: available ? `/usr/local/bin/${id}` : null,
    version: null,
    notes: available ? [] : [`Nothing is answering at http://127.0.0.1:1234/v1.`],
    // The row reads `capabilities.native_permission_bridge.level`, so a fixture without
    // it throws before the assertion this file is about is ever reached.
    capabilities: { native_permission_bridge: { level: "unsupported", reason: "answers only" } },
  } as unknown as api.Discovery;
}

/** The overview in the shape `commands::agents_overview` returns, seeded not fetched. */
function overview(): api.AgentsOverview {
  return {
    profiles: [],
    default_profile: null,
    launch_options: {},
    tiers: {},
    profiles_path: "~/.config/tervin/agents.toml",
    mcp_path: "~/.config/tervin/mcp.json",
  } as unknown as api.AgentsOverview;
}

beforeEach(() => {
  // Seeded rather than fetched, the way settings.agentprofiles.dom.test.tsx does it: the
  // panel draws from the store, and what this file is about is the SECOND read, not the
  // first.
  useWorkspace.setState({
    notices: [],
    agents: overview(),
    agentsDiscovery: { discovered: [runtime("lmstudio", false)], import_candidates: [] },
  });
  vi.spyOn(api, "agentsUnclassified").mockResolvedValue([]);
  vi.spyOn(api, "eventRawPayload").mockResolvedValue(null);
  // `refreshAgents` reads BOTH: the profiles off disk and the discovery walk. Stubbing
  // only the second leaves the first reaching for a Tauri `invoke` that jsdom has not
  // got, and the refresh throws before it can replace anything.
  vi.spyOn(api, "agentsOverview").mockResolvedValue(overview());
  // Look again is under Model providers' Local row since spec 009.
  vi.spyOn(api, "providersStatus").mockResolvedValue({
    rows: [
      {
        provider: "local",
        name: "Local",
        runtimes: ["local-1234"],
        variable: null,
        cli: null,
        tests: [],
        endpoints: [],
      },
    ],
    own_configuration: [],
    discovered_at: null,
  });
});

/** Settings, Model providers, with the Local row drawn and Look again under it. */
async function openProviders() {
  render(<SettingsSurface />);
  fireEvent.click(await screen.findByTestId("settings-nav-providers"));
  await waitFor(() => expect(screen.getByTestId("agents-look-again")).toBeTruthy());
}
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("looking for agents again", () => {
  it("asks the host again rather than redrawing what startup found", async () => {
    // The whole point. The first answer is the one a window that opened before LM Studio
    // would hold, and the second is what the same probe returns once it is up. A control
    // that re-rendered the first would look identical and be useless.
    // The store is seeded with the stale answer in `beforeEach` — that IS the window
    // that opened before LM Studio did. The host now returns the true one, so a control
    // that re-reads shows it and a control that redraws does not.
    const discovery = vi.spyOn(api, "agentsDiscovery").mockResolvedValue({
      discovered: [runtime("lmstudio", true)],
      import_candidates: [],
    } as unknown as api.AgentsDiscovery);

    await openProviders();

    // The seeded state, before the press, is the thing being complained about.
    expect(useWorkspace.getState().agentsDiscovery?.discovered[0]?.available).toBe(false);

    const before = discovery.mock.calls.length;
    fireEvent.click(screen.getByTestId("agents-look-again"));

    await waitFor(() => expect(discovery.mock.calls.length).toBeGreaterThan(before));
    await waitFor(() =>
      expect(useWorkspace.getState().agentsDiscovery?.discovered[0]?.available).toBe(true),
    );
  });

  it("says what the second look found, including when it found nothing", async () => {
    // A press that reports nothing is worse than one that reports no change: the reader
    // cannot tell the probe ran from the button being dead. So both outcomes speak, and
    // the sentence carries counts rather than a bare acknowledgement.
    vi.spyOn(api, "agentsDiscovery").mockResolvedValue({
      discovered: [runtime("lmstudio", false), runtime("ollama", false)],
      import_candidates: [],
    } as unknown as api.AgentsDiscovery);

    await openProviders();
    fireEvent.click(screen.getByTestId("agents-look-again"));

    await waitFor(() => {
      const said = useWorkspace.getState().notices.at(-1) ?? "";
      expect(said).toContain("Looked again: 0 found, 2 not found, 0 could not be checked.");
    });
  });

  it("says_how_many_were_found_how_many_were_not_and_how_many_could_not_be_checked", async () => {
    vi.spyOn(api, "agentsDiscovery").mockResolvedValue({
      discovered: [
        runtime("claude-code", true),
        runtime("aider", false, { kind: "observed" }),
        runtime("lmstudio", false),
        runtime("codex", false, { kind: "unproven", reason: "The login shell did not answer." }),
      ],
      import_candidates: [],
    } as unknown as api.AgentsDiscovery);

    await openProviders();
    fireEvent.click(screen.getByTestId("agents-look-again"));

    await waitFor(() => {
      const said = useWorkspace.getState().notices.at(-1) ?? "";
      expect(said).toBe("Looked again: 2 found, 1 not found, 1 could not be checked. claude-code, aider");
    });
    // "Found" includes a binary located and never run, so nothing may say it answered.
    expect(useWorkspace.getState().notices.at(-1)).not.toContain("answered");
  });

  it("look_again_is_reached_from_model_providers_and_asks_the_host_once", async () => {
    const discovery = vi.spyOn(api, "agentsDiscovery").mockResolvedValue({
      discovered: [runtime("lmstudio", true)],
      import_candidates: [],
    } as unknown as api.AgentsDiscovery);
    await openProviders();
    const local = screen.getByTestId("provider-row-local");
    expect(local.contains(screen.getByTestId("agents-look-again"))).toBe(true);
    const before = discovery.mock.calls.length;
    fireEvent.click(screen.getByTestId("agents-look-again"));
    await waitFor(() => expect(useWorkspace.getState().notices.at(-1)).toContain("Looked again"));
    expect(discovery.mock.calls.length - before).toBe(1);
  });
});

/** Settings, Agent tools, Agents: the Discovered runtimes list, which keeps the agents. */
async function openAgents() {
  render(<SettingsSurface />);
  fireEvent.click(await screen.findByTestId("settings-nav-agents"));
  await waitFor(() => expect(document.getElementById("settings-group-body-agents")).toBeTruthy());
}

function seed(...rows: api.Discovery[]) {
  useWorkspace.setState({ agentsDiscovery: { discovered: rows, import_candidates: [] } });
}

/** The mark drawn on the row named `id` (`bodyparts.tsx`'s `Mark`, the redesign's dot). */
function dotFor(id: string): HTMLElement {
  const name = screen.getAllByTitle(id).find((el) => el.textContent === id)!;
  return name.parentElement!.querySelector("[role=img]") as HTMLElement;
}

describe("what each discovered row says it found, and when", () => {
  it("draws_the_check_time_as_a_rows_first_note_with_the_full_stamp_in_its_title", async () => {
    seed(runtime("claude-code", true));
    await openAgents();
    // Computed here from the same stamp, in this test's own time zone.
    const at = new Date(CHECKED_AT);
    const hhmm = `${String(at.getHours()).padStart(2, "0")}:${String(at.getMinutes()).padStart(2, "0")}`;
    const note = screen.getByText(`Checked ${hhmm}`);
    expect(note.getAttribute("title")).toBe(CHECKED_AT);
  });

  it("says_looking_and_no_time_before_the_first_probe_returns", async () => {
    useWorkspace.setState({ agentsDiscovery: null });
    vi.spyOn(api, "agentsDiscovery").mockReturnValue(new Promise(() => {}));
    await openAgents();
    expect(screen.getByText("Looking for installed agents…")).toBeTruthy();
    expect(screen.queryByText(/^Checked /)).toBeNull();
  });

  it("never_labels_a_row_that_could_not_be_checked_as_having_no_binary", async () => {
    const reason = "The login shell did not answer within 3 seconds.";
    seed(runtime("codex", false, { kind: "unproven", reason }));
    await openAgents();
    const dot = dotFor("codex");
    expect(dot.getAttribute("aria-label")).toBe("Could not be checked");
    expect(dot.getAttribute("title")).toContain(reason);
    expect(document.body.textContent).not.toContain("No binary");
  });

  it("the_dot_reads_the_pair_and_a_found_row_that_is_not_ready_says_found_not_ready", async () => {
    seed(
      runtime("ready", true),
      runtime("loaded-nothing", false, { kind: "observed" }),
      runtime("absent", false),
      runtime("unchecked", false, { kind: "unproven", reason: "Could not read the login shell's PATH." }),
    );
    await openAgents();
    expect(dotFor("ready").getAttribute("aria-label")).toBe("Found");
    // The mark is on, in the success ink, only for both halves of the pair.
    expect(dotFor("ready").className).toContain("text-success");
    expect(dotFor("loaded-nothing").getAttribute("aria-label")).toBe("Found, not ready");
    expect(dotFor("absent").getAttribute("aria-label")).toBe("Not found");
    expect(dotFor("unchecked").getAttribute("aria-label")).toBe("Could not be checked");
    for (const id of ["loaded-nothing", "absent", "unchecked"]) {
      expect(dotFor(id).className, id).toContain("text-muted-foreground");
    }
  });
});
