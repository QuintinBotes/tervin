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
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import { runAction } from "./App";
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
    tiers: { "claude-code": "structured", "my-endpoint-model": "conversational" }, model_selection: {},
    profiles_path: "~/.config/tervin/agents.toml",
    mcp_path: "~/.config/tervin/mcp.json",
  } as api.AgentsOverview);
  // **Named rather than empty, and the difference now matters.** These tests are about
  // which row a duplicate id resolves to, which presumes a profile is selected at all —
  // and since a defaulted profile naming a runtime discovery has *observed* absent is now
  // cleared (`refreshAgents`), an empty answer here would silently remove the selection
  // this file exists to inspect. `discovered: []` used to be a neutral placeholder and is
  // now a claim: probed, found nothing.
  vi.spyOn(api, "agentsDiscovery").mockResolvedValue({
    discovered: [
      { runtime_id: "codex", available: true },
      { runtime_id: "claude-code", available: true },
    ] as unknown as api.Discovery[],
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

/**
 * The picker, opened the way a user opens it: its chord, ⇧⌘P, which is the only route to it
 * since the chip left the tab band (spec 048). The composer opens and the chip draws there.
 */
async function openPicker(container: HTMLElement): Promise<HTMLElement> {
  await act(async () => {
    runAction("agent.profile", null);
  });
  const button = container.querySelector('[data-testid="default-agent-chip"]');
  expect(button, "the composer has no profile button").not.toBeNull();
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
      tiers: {}, model_selection: {},
      profiles_path: "~/.config/tervin/agents.toml",
      mcp_path: "~/.config/tervin/mcp.json",
    } as api.AgentsOverview);

    const { container } = await mountApp();
    const menu = await openPicker(container);
    const text = row(menu, "Ghost");
    expect(text).not.toMatch(/Tier|Answers/);
  });
});

/**
 * Two profiles saved under one id, which `agents.toml` can hold and did.
 *
 * React reported it before anybody else: *"Encountered two children with the same key,
 * `codex`"*. Every writer on the Rust side de-duplicates, but the file is hand-editable
 * and watched, so a file written by two Tervins or edited by a person arrives with
 * `[[profile]]` twice under one id — and a duplicate key is not a tidiness warning.
 * React reconciles by key, so one of the two is the row it draws and the other is a
 * profile the user can see in their file and not on screen.
 *
 * The answer is both rows and a refusal on the second, because every lookup that resolves
 * a profile — `ProfileConfig::profile`, `setActiveProfile`, `thread_start` — takes the
 * first match. Dropping the second would hide a config problem Tervin can see; drawing it
 * as selectable would be a control that silently selects something else.
 */
describe("two profiles saved under one id", () => {
  /** The overview with the duplicate in it, and the file that holds it. */
  function withDuplicate(): void {
    vi.mocked(api.agentsOverview).mockResolvedValue({
      profiles: [
        profile({ id: "codex", name: "Codex", runtime_id: "codex", binary: "codex" }),
        profile({ id: "codex", name: "Codex at work", runtime_id: "codex", binary: "codex" }),
      ],
      default_profile: "codex",
      launch_options: {},
      tiers: {}, model_selection: {},
      profiles_path: "~/.config/tervin/agents.toml",
      mcp_path: "~/.config/tervin/mcp.json",
    } as api.AgentsOverview);
  }

  it("draws_both_rows_rather_than_the_one_react_would_have_kept", async () => {
    withDuplicate();
    const { container } = await mountApp();
    const menu = await openPicker(container);

    // Both names. A list that showed one of two profiles in the file would leave nothing
    // on screen saying the file has a duplicate in it.
    expect(menu.textContent).toContain("Codex");
    expect(menu.textContent).toContain("Codex at work");
  });

  it("refuses_the_second_one_and_says_which_file_to_change", async () => {
    withDuplicate();
    const { container } = await mountApp();
    const menu = await openPicker(container);

    const rows = [...menu.querySelectorAll("button")].filter((b) =>
      (b.textContent ?? "").includes("Codex"),
    );
    expect(rows).toHaveLength(2);

    // The first resolves, so it is live and carries no explanation.
    expect(rows[0]!.disabled).toBe(false);
    // The second cannot be selected, started, or told apart from the first by anything
    // that resolves an id — so it is dim, it says so in a word rather than only in a
    // tone, and the tooltip names the id and the file.
    expect(rows[1]!.disabled).toBe(true);
    expect(rows[1]!.textContent).toContain("duplicate id");
    expect(rows[1]!.title).toContain('"codex"');
    expect(rows[1]!.title).toContain("~/.config/tervin/agents.toml");
  });

  it("marks_only_the_row_that_the_selection_actually_resolves_to", async () => {
    // `default_profile: "codex"` selects the first match, and a tick on both rows would
    // be the interface claiming a selection it cannot express.
    withDuplicate();
    const { container } = await mountApp();
    const menu = await openPicker(container);

    const selected = [...menu.querySelectorAll("button")].filter(
      (b) => b.getAttribute("aria-selected") === "true",
    );
    expect(selected).toHaveLength(1);
    expect(selected[0]!.textContent).toContain("Codex");
    expect(selected[0]!.textContent).not.toContain("Codex at work");
  });
});
