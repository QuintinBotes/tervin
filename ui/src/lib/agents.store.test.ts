/**
 * What the user configured must survive what Tervin failed to find.
 *
 * This file exists because of a specific failure. `agents_overview` returned the
 * user's profiles and the results of probing the machine for installed agents in one
 * call, so a probe that failed failed the whole command — and a user with five
 * profiles in `agents.toml` was shown "No agent profile configured". The profiles
 * were never the problem; they had been read correctly and then thrown away.
 *
 * So these assert the seam rather than the symptom: profiles are set from their own
 * call, and nothing discovery does afterwards can take them back off the screen.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "./api";
import { useWorkspace } from "./store";

function profile(id: string): api.AgentProfile {
  return {
    id,
    name: id,
    runtime_id: "claude-code",
    binary: "claude",
    args: [],
    env: {},
    model: null,
    permission_mode: null,
    badge: null,
    sensitive: false,
  };
}

const OVERVIEW: api.AgentsOverview = {
  profiles: [profile("work"), profile("personal")],
  default_profile: "work",
  launch_options: {
    "claude-code": {
      models: [
        { value: "", label: "Profile default" },
        { value: "opus", label: "Opus" },
      ],
      efforts: [
        { value: "", label: "Default effort" },
        { value: "high", label: "High" },
      ],
      modes: [{ value: "plan", label: "Plan" }],
    },
  },
  tiers: {}, model_selection: {},
  profiles_path: "~/.config/tervin/agents.toml",
  mcp_path: "~/.config/tervin/mcp.json",
};

const DISCOVERED_OVERVIEW: api.AgentsOverview = {
  ...OVERVIEW,
  launch_options: {
    ...OVERVIEW.launch_options,
    codex: {
      models: [{ value: "catalogue-model", label: "Catalogue model" }],
      efforts: [],
      modes: [],
    },
  },
};

beforeEach(() => {
  vi.restoreAllMocks();
  useWorkspace.setState({
    agents: null,
    agentsDiscovery: null,
    activeProfileId: null,
    profileChosenByUser: false,
    activeModel: "",
    activeEffort: "",
    activeMode: "",
    notices: [],
  });
});

describe("refreshAgents", () => {
  it("keeps the configured profiles when discovery fails", async () => {
    vi.spyOn(api, "agentsOverview").mockResolvedValue(OVERVIEW);
    vi.spyOn(api, "agentsDiscovery").mockRejectedValue(
      new Error("$SHELL -ic alias never returned"),
    );

    await useWorkspace.getState().refreshAgents();

    const s = useWorkspace.getState();
    expect(s.agents?.profiles.map((p) => p.id)).toEqual(["work", "personal"]);
    expect(s.activeProfileId).toBe("work");
    // The failure is reported, not swallowed — it just costs nothing above it.
    expect(s.notices.length).toBeGreaterThan(0);
    expect(s.agentsDiscovery).toBeNull();
  });

  it("still asks for discovery when it can succeed", async () => {
    const discovery: api.AgentsDiscovery = { discovered: [], import_candidates: [] };
    vi.spyOn(api, "agentsOverview").mockResolvedValue(OVERVIEW);
    vi.spyOn(api, "agentsDiscovery").mockResolvedValue(discovery);

    await useWorkspace.getState().refreshAgents();

    expect(useWorkspace.getState().agentsDiscovery).toEqual(discovery);
    expect(useWorkspace.getState().agents?.profiles).toHaveLength(2);
  });

  it("reads the catalogue after discovery without restoring an unavailable default", async () => {
    let finishDiscovery!: (value: api.AgentsDiscovery) => void;
    const discovery = vi.spyOn(api, "agentsDiscovery").mockReturnValue(
      new Promise((resolve) => { finishDiscovery = resolve; }),
    );
    const overview = vi.spyOn(api, "agentsOverview")
      .mockResolvedValueOnce(OVERVIEW)
      .mockResolvedValueOnce(DISCOVERED_OVERVIEW);
    useWorkspace.setState({ activeProfileId: "work", activeModel: "opus", activeEffort: "high" });

    const refresh = useWorkspace.getState().refreshAgents();
    await vi.waitFor(() => expect(discovery).toHaveBeenCalledOnce());
    expect(overview).toHaveBeenCalledOnce();
    expect(useWorkspace.getState().agents?.launch_options).toEqual(OVERVIEW.launch_options);

    finishDiscovery({ discovered: [], import_candidates: [] });
    await refresh;

    const s = useWorkspace.getState();
    expect(s.agents?.launch_options).toEqual(DISCOVERED_OVERVIEW.launch_options);
    expect(s.agents?.profiles).toEqual(OVERVIEW.profiles);
    expect(s.activeProfileId).toBeNull();
    expect(s.activeModel).toBe("");
    expect(s.activeEffort).toBe("");
  });

  it("keeps the user's launch selection when the discovered catalogue arrives", async () => {
    vi.spyOn(api, "agentsOverview")
      .mockResolvedValueOnce(OVERVIEW)
      .mockResolvedValueOnce(DISCOVERED_OVERVIEW);
    vi.spyOn(api, "agentsDiscovery").mockResolvedValue({ discovered: [], import_candidates: [] });
    useWorkspace.getState().setActiveProfile("personal");
    useWorkspace.setState({ activeModel: "profile-model", activeEffort: "high", activeMode: "plan" });

    await useWorkspace.getState().refreshAgents();

    const s = useWorkspace.getState();
    expect(s.agents?.launch_options).toEqual(DISCOVERED_OVERVIEW.launch_options);
    expect(s.activeProfileId).toBe("personal");
    expect(s.profileChosenByUser).toBe(true);
    expect(s.activeModel).toBe("profile-model");
    expect(s.activeEffort).toBe("high");
    expect(s.activeMode).toBe("plan");
  });

  it("keeps discovery and profiles when rereading the catalogue fails", async () => {
    const discovery: api.AgentsDiscovery = { discovered: [], import_candidates: [] };
    vi.spyOn(api, "agentsOverview")
      .mockResolvedValueOnce(OVERVIEW)
      .mockRejectedValueOnce(new Error("Could not reread launch options"));
    vi.spyOn(api, "agentsDiscovery").mockResolvedValue(discovery);

    await useWorkspace.getState().refreshAgents();

    const s = useWorkspace.getState();
    expect(s.agentsDiscovery).toEqual(discovery);
    expect(s.agents).toEqual(OVERVIEW);
    expect(s.activeProfileId).toBeNull();
    expect(s.notices).toContain("Could not reread launch options");
  });

  it("does not replace a newer profile refresh with an earlier catalogue response", async () => {
    let finishCatalogue!: (value: api.AgentsOverview) => void;
    const newerOverview: api.AgentsOverview = {
      ...OVERVIEW,
      profiles: [profile("new-profile")],
      default_profile: "new-profile",
      launch_options: {},
    };
    const overview = vi.spyOn(api, "agentsOverview")
      .mockResolvedValueOnce(OVERVIEW)
      .mockReturnValueOnce(new Promise((resolve) => { finishCatalogue = resolve; }))
      .mockResolvedValueOnce(newerOverview);
    vi.spyOn(api, "agentsDiscovery").mockResolvedValue({ discovered: [], import_candidates: [] });

    const refresh = useWorkspace.getState().refreshAgents();
    await vi.waitFor(() => expect(overview).toHaveBeenCalledTimes(2));
    await useWorkspace.getState().refreshAgentProfiles();
    finishCatalogue(DISCOVERED_OVERVIEW);
    await refresh;

    const s = useWorkspace.getState();
    expect(s.agents).toEqual(newerOverview);
    expect(s.activeProfileId).toBe("new-profile");
  });

  it("ignores a late catalogue response after another discovery has committed", async () => {
    let finishEarlier!: (value: api.AgentsOverview) => void;
    let finishLater!: (value: api.AgentsOverview) => void;
    const overview = vi.spyOn(api, "agentsOverview")
      .mockResolvedValueOnce(OVERVIEW)
      .mockReturnValueOnce(new Promise((resolve) => { finishEarlier = resolve; }))
      .mockResolvedValueOnce(OVERVIEW)
      .mockReturnValueOnce(new Promise((resolve) => { finishLater = resolve; }));
    vi.spyOn(api, "agentsDiscovery")
      .mockResolvedValueOnce({ discovered: [], import_candidates: [] })
      .mockResolvedValueOnce({ discovered: [], import_candidates: [] });

    const earlier = useWorkspace.getState().refreshAgents();
    await vi.waitFor(() => expect(overview).toHaveBeenCalledTimes(2));
    const later = useWorkspace.getState().refreshAgents();
    await vi.waitFor(() => expect(overview).toHaveBeenCalledTimes(4));
    finishEarlier({ ...OVERVIEW, launch_options: {} });
    await earlier;
    finishLater(DISCOVERED_OVERVIEW);
    await later;

    expect(useWorkspace.getState().agents?.launch_options).toEqual(DISCOVERED_OVERVIEW.launch_options);
  });

  it("drops the model and effort when the profile changes", async () => {
    // A profile can change the runtime, and an alias one runtime resolves is one
    // another may reject or, worse, read as something else. Carrying the old
    // selection across would send it anyway.
    useWorkspace.setState({ activeModel: "opus", activeEffort: "max" });

    useWorkspace.getState().setActiveProfile("personal");

    const s = useWorkspace.getState();
    expect(s.activeProfileId).toBe("personal");
    expect(s.activeModel).toBe("");
    expect(s.activeEffort).toBe("");
  });

  it("does not probe the machine when the profiles themselves could not be read", async () => {
    // Nothing to fill in around, and a second failure would only be noise.
    vi.spyOn(api, "agentsOverview").mockRejectedValue(new Error("agents.toml is malformed"));
    const discovery = vi.spyOn(api, "agentsDiscovery").mockResolvedValue({
      discovered: [],
      import_candidates: [],
    });

    await useWorkspace.getState().refreshAgents();

    expect(discovery).not.toHaveBeenCalled();
    expect(useWorkspace.getState().notices.length).toBeGreaterThan(0);
  });
});
