/**
 * @vitest-environment jsdom
 *
 * What the workspace does when a config file changes underneath it.
 *
 * `agents.toml` and `mcp.json` are edited by hand, and the host now watches both and
 * emits `config://reloaded`. The half tested here is the half the host cannot decide:
 * the host says whether the new contents are in force, and the UI has to refetch on a
 * yes, refetch on nothing else, and say what happened either way.
 *
 * Getting the "nothing else" wrong is the interesting failure. A file that did not
 * parse arrives with `applied: false` precisely because the configuration in use is
 * unchanged — refetching there would be a list redrawn to say what it already said,
 * next to a notice claiming something went wrong.
 *
 * The keeping-the-last-good-value decision itself belongs to the host and is proven
 * against real files in `crates/tervin-app/tests/config_reload.rs`.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { useWorkspace } from "./lib/store";

/** Every handler currently subscribed, by event name. */
let listeners: Map<string, Set<(payload: unknown) => void>>;
/** How many times the host was asked for the configured profiles. */
let overviewCalls: number;
/** What the next `agents_overview` answers with. */
let overview: api.AgentsOverview;

function profile(id: string, name: string): api.AgentProfile {
  return {
    id,
    name,
    runtime_id: "claude-code",
    binary: "claude",
    args: [],
    env: {},
    sensitive: false,
  };
}

function overviewOf(profiles: api.AgentProfile[], defaultProfile: string | null) {
  return {
    profiles,
    default_profile: defaultProfile,
    launch_options: {},
    tiers: {}, model_selection: {},
    profiles_path: "~/Library/Application Support/tervin/agents.toml",
    mcp_path: "~/Library/Application Support/tervin/mcp.json",
  } satisfies api.AgentsOverview;
}

function backend(): void {
  listeners = new Map();
  overviewCalls = 0;
  overview = overviewOf([profile("writing", "Claude · Writing")], "writing");

  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const set = listeners.get(event) ?? new Set();
    set.add(handler as (payload: unknown) => void);
    listeners.set(event, set);
    return Promise.resolve(() => {
      set.delete(handler as (payload: unknown) => void);
    });
  });

  vi.spyOn(api, "agentsOverview").mockImplementation(async () => {
    overviewCalls += 1;
    return overview;
  });
  vi.spyOn(api, "agentsDiscovery").mockResolvedValue({
    discovered: [],
    import_candidates: [],
  });
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend-1",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
}

/** Deliver a backend event to everything listening for it. */
async function emit(event: string, payload: unknown): Promise<void> {
  await act(async () => {
    for (const handler of listeners.get(event) ?? []) handler(payload);
  });
  await settle();
}

async function settle(ticks = 4): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

function reload(over: Partial<api.ConfigReloaded> = {}): api.ConfigReloaded {
  return {
    file: "profiles",
    path: "~/Library/Application Support/tervin/agents.toml",
    applied: true,
    notice: null,
    recorder: null,
    ...over,
  };
}

function notices(container: HTMLElement): string {
  return [...container.querySelectorAll('[data-testid="notice"]')]
    .map((n) => n.textContent ?? "")
    .join("\n");
}

beforeAll(installBrowserGaps);

beforeEach(() => {
  setWindowWidth(1400);
  resetWorkspace();
  backend();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a config file reloaded under the running workspace", () => {
  it("puts_a_newly_added_profile_in_the_picker_without_a_relaunch", async () => {
    await mountApp();
    expect(useWorkspace.getState().agents?.profiles.map((p) => p.id)).toEqual(["writing"]);
    const atStartup = overviewCalls;

    overview = overviewOf(
      [profile("writing", "Claude · Writing"), profile("review", "Claude · Review")],
      "writing",
    );
    await emit("config://reloaded", reload({ applied: true }));

    expect(overviewCalls).toBe(atStartup + 1);
    expect(useWorkspace.getState().agents?.profiles.map((p) => p.id)).toEqual([
      "writing",
      "review",
    ]);
  });

  it("says_a_file_did_not_parse_and_refetches_nothing", async () => {
    const { container } = await mountApp();
    const atStartup = overviewCalls;

    const message =
      "/Users/x/Library/Application Support/tervin/agents.toml could not be parsed: " +
      "TOML parse error at line 2, column 11. The agent profiles already loaded are still in use.";
    await emit("config://reloaded", reload({ applied: false, notice: message }));

    expect(notices(container)).toContain("could not be parsed");
    expect(notices(container)).toContain("still in use");
    // The configuration did not move, so neither does the list.
    expect(overviewCalls).toBe(atStartup);
  });

  it("drops_a_selected_profile_the_file_no_longer_has", async () => {
    // Otherwise the picker keeps showing a name that `thread_start` would refuse,
    // which is the worst version of a stale selection: visible and wrong.
    await mountApp();
    await act(async () => useWorkspace.getState().setActiveProfile("writing"));
    expect(useWorkspace.getState().activeProfileId).toBe("writing");

    overview = overviewOf([profile("review", "Claude · Review")], null);
    await emit("config://reloaded", reload({ applied: true }));

    expect(useWorkspace.getState().activeProfileId).toBe("review");
  });

  it("keeps_a_selected_profile_that_survived_the_edit", async () => {
    await mountApp();
    await act(async () => useWorkspace.getState().setActiveProfile("writing"));

    overview = overviewOf(
      [profile("review", "Claude · Review"), profile("writing", "Claude · Writing")],
      "review",
    );
    await emit("config://reloaded", reload({ applied: true }));

    // Not the file's default and not the first entry: the user chose this one, and a
    // reload is not a reason to choose again for them.
    expect(useWorkspace.getState().activeProfileId).toBe("writing");
  });

  it("raises_an_mcp_notice_without_touching_the_profile_list", async () => {
    // `mcp.json` is read by each agent session as it starts, so nothing in the
    // workspace holds it. The reload is a report, and the report is all of it.
    const { container } = await mountApp();
    const atStartup = overviewCalls;

    await emit(
      "config://reloaded",
      reload({
        file: "mcp",
        path: "~/Library/Application Support/tervin/mcp.json",
        applied: false,
        notice:
          "/Users/x/Library/Application Support/tervin/mcp.json could not be parsed: " +
          "expected value at line 1 column 22. A new agent session starts with no MCP " +
          "servers until it does.",
      }),
    );

    expect(notices(container)).toContain("mcp.json");
    expect(notices(container)).toContain("no MCP servers");
    expect(overviewCalls).toBe(atStartup);
  });
  it("reads_the_appearance_again_when_settings_toml_applied_and_not_when_it_was_refused", async () => {
    // #333: the host has written the file's values into the rows; the window reads them
    // the way it does at launch, and only on a yes.
    let stored = JSON.stringify({ fontSize: 13 });
    vi.spyOn(api, "settingsGet").mockImplementation(async (key) =>
      key === "appearance" ? stored : null,
    );
    await mountApp();
    expect(useWorkspace.getState().appearance.fontSize).toBe(13);

    stored = JSON.stringify({ fontSize: 18 });
    const settings = { file: "settings", path: "~/settings.toml" } as const;
    await emit("config://reloaded", reload({ ...settings, applied: false, notice: "refused" }));
    expect(useWorkspace.getState().appearance.fontSize).toBe(13);

    await emit("config://reloaded", reload({ ...settings, applied: true }));
    expect(useWorkspace.getState().appearance.fontSize).toBe(18);
  });

  it("a_setting_changed_in_another_window_is_read_again_and_a_width_kept_there_is_not", async () => {
    let stored: Record<string, string> = { listColumnWidth: "300" };
    vi.spyOn(api, "settingsGet").mockImplementation(async (key) => stored[key] ?? null);
    await mountApp();
    const { listColumnWidth } = useWorkspace.getState();

    stored = { appearance: JSON.stringify({ theme: "dark", hideSecrets: true }), listColumnWidth: "500" };
    await emit(api.SETTING_CHANGED_EVENT, { key: "listColumnWidth", emptiesPasteHistory: false });
    await emit(api.SETTING_CHANGED_EVENT, { key: "appearance", emptiesPasteHistory: false });
    await settle();
    expect(useWorkspace.getState().appearance.hideSecrets).toBe(true);
    expect(useWorkspace.getState().listColumnWidth).toBe(listColumnWidth);
  });

  it("a_saved_settings_toml_is_recorded_only_in_the_window_the_host_names", async () => {
    let fontSize = 13;
    vi.spyOn(api, "settingsGet").mockImplementation(async (key) =>
      key === "appearance" ? JSON.stringify({ theme: "dark", fontSize }) : null,
    );
    useWorkspace.setState({ settingsHistory: null });
    await mountApp();
    await settle();
    const saved = async (recorder: string) => {
      fontSize++;
      await emit("config://reloaded", reload({ file: "settings", recorder }));
      await settle();
      expect(useWorkspace.getState().appearance.fontSize).toBe(fontSize);
      return useWorkspace.getState().settingsHistory?.length;
    };
    expect(await saved("main-2")).toBe(0);
    expect(await saved(api.windowLabel())).toBe(1);
  });
});
