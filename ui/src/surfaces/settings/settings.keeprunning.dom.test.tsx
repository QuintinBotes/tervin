/**
 * @vitest-environment jsdom
 *
 * The switch that keeps an agent running when Tervin closes (#911): off, with the risk beside it.
 */

import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { KeepRunningGroup } from "./keeprunning";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

const profile = (over: Partial<api.AgentProfile> = {}): api.AgentProfile => ({
  id: "codex",
  name: "Codex",
  runtime_id: "codex",
  binary: "codex",
  args: [],
  env: {},
  sensitive: false,
  ...over,
});

const claude = profile({ id: "claude", name: "Claude Code", runtime_id: "claude-code" });

const withProfiles = (...profiles: api.AgentProfile[]) => {
  const row = (runtime_id: string, hold: api.CapabilityLevel) => ({ runtime_id, capabilities: { hold } });
  useWorkspace.setState({
    agents: { profiles, default_profile: "codex" } as unknown as api.AgentsOverview,
    agentsDiscovery: {
      discovered: [
        row("codex", { level: "partial", note: "n" }),
        row("claude-code", { level: "unsupported", reason: "r" }),
      ],
      import_candidates: [],
    } as unknown as api.AgentsDiscovery,
    refreshAgents: async () => {},
    notices: [],
  });
};

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it("the_switch_is_off_and_the_risk_is_said_beside_it", () => {
  withProfiles(profile(), claude);
  const view = render(<KeepRunningGroup />);
  const only = view.getByRole("switch");
  expect(only.getAttribute("aria-label")).toBe("Keep Codex running when Tervin closes");
  expect(only.getAttribute("aria-checked")).toBe("false");
  const text = view.container.textContent!;
  expect(text).toContain("any program that runs as you may be able to reach the agent");
  expect(text).toContain("While Tervin is closed it answers nothing");
  // The other agent stops sooner than the first, and that is said too.
  expect(text).toContain("Claude Code waits at its next tool call, also at one your rules allow");
  // What nobody gates is said before it is turned on (spec 056 D2).
  expect(text).toContain("commands its sandbox allows, and tools from your own MCP servers");
  expect(text).toContain("A newer Tervin put where this one is goes on with the agent.");
  expect(text).toContain("Do not open an older one while an agent is kept");
});

it("turning_it_on_saves_that_profile_and_leaves_the_others_as_they_were", async () => {
  withProfiles(profile(), claude);
  const save = vi.spyOn(api, "agentsSaveProfiles").mockResolvedValue("/agents.toml");
  const view = render(<KeepRunningGroup />);
  fireEvent.click(view.getByRole("switch"));
  await waitFor(() =>
    expect(save).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ profiles: [profile(), claude], default_profile: "codex" }),
      [profile({ keep_on_quit: true }), claude],
      "codex",
    ),
  );
});

it("a_refused_save_is_said_and_the_profiles_are_read_again", async () => {
  withProfiles(profile());
  vi.spyOn(api, "agentsSaveProfiles").mockRejectedValue({ code: "profiles_changed", message: "Nothing was saved." });
  const refreshAgents = vi.fn(async () => {});
  useWorkspace.setState({ refreshAgents });
  const view = render(<KeepRunningGroup />);
  fireEvent.click(view.getByRole("switch"));
  await waitFor(() => expect(refreshAgents).toHaveBeenCalledOnce());
  expect(JSON.stringify(useWorkspace.getState().notices)).toContain("Nothing was saved.");
});

it("a_profile_whose_secret_ends_with_tervin_is_refused_with_the_reason", () => {
  withProfiles(profile({ secret_addresses: [{ name: "T", host: "h", address_env: "U" }] }));
  const save = vi.spyOn(api, "agentsSaveProfiles");
  const view = render(<KeepRunningGroup />);
  expect(view.container.textContent).toContain("that address closes with Tervin");
  fireEvent.click(view.getByRole("switch"));
  expect(save).not.toHaveBeenCalled();
});

it("a_switch_that_is_on_can_be_turned_off_whatever_its_runtime_says_now", () => {
  withProfiles(profile({ ...claude, keep_on_quit: true }));
  const view = render(<KeepRunningGroup />);
  expect(view.getByRole("switch").getAttribute("aria-checked")).toBe("true");
});
