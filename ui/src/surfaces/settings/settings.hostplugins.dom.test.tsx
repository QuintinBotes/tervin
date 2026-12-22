/**
 * @vitest-environment jsdom
 *
 * Settings, Agent tools: the plugins each host reports (spec 004, US3, T024).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { HostPluginRows } from "./hostplugins";
import { SettingsSurface } from "./SettingsSurface";

const URL = "https://github.com/QuintinBotes/claude-plugins.git";

function cell(over: Partial<api.PluginCell> = {}): api.PluginCell {
  return {
    host: "claude",
    version: "1.30.0",
    enabled: true,
    marketplace: "quintinbotes",
    source_url: URL,
    skills: [],
    ...over,
  };
}

function answer(
  rows: api.HostPluginRow[],
  hosts: Partial<Record<api.PluginHost, api.HostAnswer>> = {},
): api.HostPlugins {
  return {
    hosts: (["claude", "codex"] as const).map((host) => ({
      host,
      answer: hosts[host] ?? { kind: "listed" },
    })),
    rows,
    read_at: "2026-12-17T09:41:07Z",
  };
}

beforeEach(() => {
  vi.spyOn(api, "agentsDiscovery").mockResolvedValue({ discovered: [], import_candidates: [] });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function draw(read: api.HostPlugins) {
  vi.spyOn(api, "hostPlugins").mockResolvedValue(read);
  const view = render(<HostPluginRows />);
  await view.findByTestId("host-plugins");
  return view;
}

describe("host plugin rows", () => {
  it("a_row_names_the_plugin_in_mono_and_one_line_per_host", async () => {
    const view = await draw(
      answer([
        {
          name: "review-voice",
          cells: [
            cell({ skills: ["draft-review", "review"] }),
            cell({ host: "codex", version: "1.29.0" }),
          ],
        },
      ]),
    );
    const row = view.getByTestId("host-plugin-review-voice");
    expect(within(row).getByText("review-voice").className).toContain("font-mono");
    const lines = within(row).getAllByTestId("host-plugin-cell").map((l) => l.textContent);
    expect(lines).toEqual(["Claude 1.30.0 from quintinbotes", "Codex 1.29.0 from quintinbotes"]);
    expect(row.textContent).toContain("Claude skills: draft-review, review");
    expect(view.getByTestId("host-plugins").textContent).toMatch(/\d\d:\d\d/);
  });

  it("the_unknot_row_says_a_host_in_a_pane_carries_no_tervin_agent_and_no_other_row_does", async () => {
    const view = await draw(
      answer([
        { name: "ponytail", cells: [cell()] },
        { name: "unknot", cells: [cell()] },
      ]),
    );
    const said = "A host started in a pane carries no TERVIN_AGENT.";
    expect(view.getByTestId("host-plugin-unknot").textContent).toContain(said);
    expect(view.getByTestId("host-plugin-ponytail").textContent).not.toContain(said);
  });

  it("a_disabled_plugin_reads_its_version_and_disabled_with_a_disabled_pill", async () => {
    const view = await draw(
      answer([{ name: "unknot", cells: [cell({ version: "0.5.1", enabled: false })] }]),
    );
    const row = view.getByTestId("host-plugin-unknot");
    expect(within(row).getByTestId("host-plugin-cell").textContent).toBe(
      "Claude 0.5.1, disabled from quintinbotes",
    );
    expect(within(row).getByTestId("host-plugin-disabled").textContent).toBe("Disabled");
  });

  it("a_plugin_with_no_git_source_has_no_control_that_writes", async () => {
    // Codex's bundled plugins come from a local folder: there is no URL to offer Claude.
    const view = await draw(
      answer([
        {
          name: "visualize",
          cells: [cell({ host: "codex", marketplace: "openai-bundled", source_url: null })],
        },
      ]),
    );
    expect(within(view.getByTestId("host-plugin-visualize")).queryByRole("button")).toBeNull();
  });

  it("each_absence_is_one_of_the_sentences", async () => {
    const cases: Array<[api.HostAnswer, string]> = [
      [{ kind: "not_installed" }, "claude was not found on the login PATH."],
      [{ kind: "unproven", reason: "the login shell did not answer" }, "Could not tell whether claude is installed: the login shell did not answer"],
      [{ kind: "failed", reason: "Error: locked" }, "`claude plugin list` failed: Error: locked"],
      [{ kind: "timed_out" }, "`claude plugin list` did not answer in 10 s."],
      [{ kind: "no_plugins" }, "claude reports no plugins."],
    ];
    for (const [said, sentence] of cases) {
      const view = await draw(answer([], { claude: said }));
      expect(view.getByTestId("host-plugins-claude").textContent).toBe(sentence);
      cleanup();
    }
  });

  it("a_host_that_could_not_be_checked_never_reads_not_installed", async () => {
    const view = await draw(
      answer([], { claude: { kind: "unproven", reason: "no login shell" }, codex: { kind: "timed_out" } }),
    );
    expect(view.getByTestId("host-plugins").textContent).not.toMatch(/not found|not installed/i);
  });

  it("the_rows_are_in_agent_tools_after_the_runtime_rows", async () => {
    vi.spyOn(api, "hostPlugins").mockResolvedValue(answer([{ name: "orbit", cells: [cell()] }]));
    const view = render(<SettingsSurface />);
    const rows = await view.findByTestId("host-plugin-orbit");
    expect(view.getByTestId("settings-section-agentTools").contains(rows)).toBe(true);
  });
});
