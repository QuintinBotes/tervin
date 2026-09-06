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

/** One discovered runtime, in the shape the host returns. */
function runtime(id: string, available: boolean): api.Discovery {
  return {
    runtime_id: id,
    name: id,
    available,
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
});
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

    render(<SettingsSurface />);
    fireEvent.click(await screen.findByTestId("settings-nav-advanced"));
    fireEvent.click(await screen.findByTestId("settings-nav-agents"));
    await waitFor(() => expect(screen.getByTestId("agents-look-again")).toBeTruthy());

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

    render(<SettingsSurface />);
    fireEvent.click(await screen.findByTestId("settings-nav-advanced"));
    fireEvent.click(await screen.findByTestId("settings-nav-agents"));
    fireEvent.click(await screen.findByTestId("agents-look-again"));

    await waitFor(() => {
      const said = useWorkspace.getState().notices.at(-1) ?? "";
      expect(said).toContain("none of the 2 endpoints answered");
    });
  });
});
