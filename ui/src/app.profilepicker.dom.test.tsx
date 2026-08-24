/**
 * @vitest-environment jsdom
 *
 * What the composer's profile picker says about a profile before a Thread starts.
 *
 * A model endpoint is choosable there because it needs a profile to be startable at
 * all — a Thread comes from a profile and from nothing else. What it must never be is
 * indistinguishable from an agent: it answers, and it cannot run a command or edit a
 * file, so a user picking it and typing "fix the failing test" gets prose and no
 * action. That distinction is the runtime's tier, and the picker had been credited with
 * drawing it while drawing nothing of the sort — an endpoint profile has no binary and
 * no environment, so its row was a bare name between "Claude Code" and "Codex" with an
 * empty line under it.
 *
 * The tier comes from the adapter's own declaration, carried on `agentsOverview`
 * because this picker draws before anything has been probed.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";

function profile(over: Partial<api.AgentProfile> = {}): api.AgentProfile {
  return {
    id: "claude",
    name: "Claude Code",
    runtime_id: "claude-code",
    binary: "claude",
    args: [],
    env: {},
    model: null,
    permission_mode: null,
    badge: null,
    sensitive: false,
    ...over,
  };
}

/**
 * The endpoint profile exactly as `AgentProfile::for_endpoint` builds it.
 *
 * Empty `binary` and empty `env` are the point rather than an omission: that is what a
 * profile which launches no process looks like, and it is why the row had nothing to
 * draw.
 */
const ENDPOINT = profile({
  id: "my-endpoint-model",
  name: "My endpoint",
  runtime_id: "my-endpoint-model",
  binary: "",
  endpoint: "http://127.0.0.1:1234/v1",
});

function backend(): void {
  vi.spyOn(api, "on").mockImplementation(() => Promise.resolve(() => {}));
  vi.spyOn(api, "agentsOverview").mockResolvedValue({
    profiles: [profile(), ENDPOINT],
    default_profile: "claude",
    launch_options: {},
    // Both, from the registry: `LocalModelRuntime` declares `Tier::Conversational` and
    // `ClaudeCodeRuntime` declares `Tier::Structured`.
    tiers: { "claude-code": "structured", "my-endpoint-model": "conversational" },
    profiles_path: "~/.config/tervin/agents.toml",
    mcp_path: "~/.config/tervin/mcp.json",
  } as api.AgentsOverview);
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

/** The picker, opened the way a user opens it. */
async function openPicker(container: HTMLElement): Promise<HTMLElement> {
  const button = container.querySelector('[data-testid="agent-profile-button"]');
  expect(button, "the composer has no profile button").not.toBeNull();
  await act(async () => {
    fireEvent.click(button!);
  });
  const menu = container.querySelector<HTMLElement>('[data-testid="agent-profile-menu"]');
  expect(menu, "the picker did not open").not.toBeNull();
  return menu!;
}

/** One row's whole text, by the profile's name. */
function row(menu: HTMLElement, name: string): string {
  const found = [...menu.querySelectorAll("button")].find((b) =>
    (b.textContent ?? "").includes(name),
  );
  expect(found, `no row for ${name}: ${menu.textContent}`).toBeDefined();
  return found!.textContent ?? "";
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

describe("the composer's agent profile picker", () => {
  it("marks_an_endpoint_as_something_that_answers_rather_than_acts", async () => {
    const { container } = await mountApp();
    const menu = await openPicker(container);

    // The word that separates the two kinds of thing. `Answers` is what the tier table
    // gives `conversational`, deliberately not numbered, so it does not read as a worse
    // agent than a Tier 3 one — it is a different kind of thing.
    expect(row(menu, "My endpoint")).toContain("Answers");
    expect(row(menu, "Claude Code")).toContain("Tier 1");
  });

  it("says_which_address_a_thread_on_an_endpoint_would_reach", async () => {
    // The line under the name was `env` or `binary`, and an endpoint profile has
    // neither, so it rendered empty — two endpoints were then told apart by nothing but
    // whatever their owner called them.
    const { container } = await mountApp();
    const menu = await openPicker(container);
    expect(row(menu, "My endpoint")).toContain("http://127.0.0.1:1234/v1");
    // And an agent still shows what it launches rather than being given an address it
    // does not have.
    expect(row(menu, "Claude Code")).toContain("claude");
  });

  it("claims_no_tier_for_a_profile_whose_runtime_is_not_registered", async () => {
    // A profile in `agents.toml` naming a runtime that is not in the registry — a typo,
    // or an ACP agent removed from the file — has no tier to show. Nothing is drawn:
    // guessing the weakest one would be a claim about a runtime Tervin has not got, and
    // guessing the strongest would be worse.
    vi.mocked(api.agentsOverview).mockResolvedValue({
      profiles: [profile({ id: "ghost", name: "Ghost", runtime_id: "not-registered" })],
      default_profile: "ghost",
      launch_options: {},
      tiers: {},
      profiles_path: "~/.config/tervin/agents.toml",
      mcp_path: "~/.config/tervin/mcp.json",
    } as api.AgentsOverview);

    const { container } = await mountApp();
    const menu = await openPicker(container);
    const text = row(menu, "Ghost");
    expect(text).not.toMatch(/Tier|Answers/);
  });
});
