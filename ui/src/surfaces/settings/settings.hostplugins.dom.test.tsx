/**
 * @vitest-environment jsdom
 *
 * Settings, Agent tools: the plugins each host reports (spec 004, US3, T024).
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, render, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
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
    family: null,
    review: [],
    ...over,
  };
}

function answer(
  rows: api.HostPluginRow[],
  hosts: Partial<Record<api.PluginHost, api.HostAnswer>> = {},
): api.HostPlugins {
  return {
    hosts: (["claude", "codex", "muse"] as const).map((host) => ({
      host,
      answer: hosts[host] ?? { kind: "listed" },
    })),
    rows,
    muse_marketplaces: [],
    muse_skills: null,
    codex_skills: null,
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

  it("a_muse_cell_names_its_family_and_what_muse_holds_with_what_it_runs", async () => {
    const review = [{ id: "plugin:probe:hook:h1", hash: "", runs: "SessionStart: echo one\necho\u202e two" }];
    const view = await draw(
      answer([{ name: "probe", cells: [cell({ host: "muse", version: "0.0.2", family: "claude-compatible", review })] }]),
    );
    expect(view.getByTestId("host-plugin-cell").textContent).toBe(
      "Muse 0.0.2 from quintinbotes, read as claude-compatible",
    );
    expect(view.getByTestId("host-plugin-held").textContent).toBe(
      "Muse holds this until you approve it. SessionStart: echo one\nechoU+202E two",
    );
  });

  it("the_skills_of_the_project_before_this_one_are_never_drawn_as_this_ones", async () => {
    const of = (name: string) => ({ ...answer([]), muse_skills: { names: [name], said: [] } });
    const waiting: Array<(r: api.HostPlugins) => void> = [];
    vi.spyOn(api, "hostPlugins").mockImplementation(() => new Promise((resolve) => waiting.push(resolve)));
    const open = (project_root: string) =>
      act(() => useWorkspace.setState({ environment: { project_root } as ReturnType<typeof useWorkspace.getState>["environment"] }));
    open("/a");
    const view = render(<HostPluginRows />);
    open("/b");
    expect(waiting).toHaveLength(2);
    await act(async () => waiting[1]!(of("b-only")));
    await act(async () => waiting[0]!(of("a-only")));
    expect(view.getByTestId("host-plugins-muse-skills").textContent).toBe("Muse's skills in this project: b-only");
    act(() => useWorkspace.setState({ environment: null }));
  });

  it("an_untrusted_workspace_is_said_in_muses_words_and_never_as_no_skills", async () => {
    const said = "project skills skipped because workspace is untrusted";
    const view = await draw({ ...answer([]), muse_skills: { names: [], said: [said] } });
    expect(view.getByTestId("host-plugins-muse-skills").textContent).toBe(`Muse says: ${said}`);
  });

  it("codexs_project_skills_are_drawn_as_codex_gave_them_with_its_own_words_for_the_rest", async () => {
    const line = async (names: string[], said: string[]) => {
      const view = await draw({ ...answer([]), codex_skills: { names, said } });
      const text = view.getByTestId("host-plugins-codex-skills").textContent;
      cleanup();
      return text;
    };
    expect(await line(["speckit-plan", "speckit-tasks"], ["old is turned off"])).toBe(
      "Codex's skills in this project: speckit-plan, speckit-tasks Codex's skill list: old is turned off.",
    );
    expect(await line([], [])).toBe("Codex lists no skills in this project.");
    expect(await line([], ["`codex app-server` did not answer in 10 s"])).not.toContain("no skills");
  });

  it("orbits_row_says_of_each_host_that_it_lists_it_does_not_or_gave_no_answer", async () => {
    const orbit = [{ name: "orbit", cells: [cell({ version: "0.4.1" })] }];
    const said = async (rows: api.HostPluginRow[], codex: api.HostAnswer) => {
      const view = await draw(answer(rows, { codex }));
      const row = view.getByTestId("host-plugin-orbit");
      const cells = within(row).queryAllByTestId("host-plugin-cell").map((l) => l.textContent);
      const absent = within(row).queryAllByTestId(/^host-plugin-absent-/).map((l) => l.textContent);
      cleanup();
      return [...cells, ...absent];
    };
    const installed = "Claude 0.4.1 from quintinbotes";
    const notListed = "Codex does not list it.";
    const notAsked = "Codex was not asked, so whether it has this is not known.";
    const notRead = "Codex gave no plugin list Tervin could read, so whether it has this is not known.";
    const muse = "Muse does not list it.";
    expect(await said(orbit, { kind: "listed" })).toEqual([installed, notListed, muse]);
    expect(await said(orbit, { kind: "no_plugins" })).toEqual([installed, notListed, muse]);
    expect(await said(orbit, { kind: "not_installed" })).toEqual([installed, notAsked, muse]);
    expect(await said(orbit, { kind: "unproven", reason: "x" })).toEqual([installed, notAsked, muse]);
    expect(await said(orbit, { kind: "failed", reason: "x" })).toEqual([installed, notRead, muse]);
    expect(await said(orbit, { kind: "timed_out" })).toEqual([installed, notRead, muse]);
    // No host lists it: the row is there all the same.
    expect(await said([], { kind: "timed_out" })).toEqual(["Claude does not list it.", notRead, muse]);
  });

  it("a_row_other_than_orbits_lists_only_the_hosts_that_have_it", async () => {
    const view = await draw(answer([{ name: "ponytail", cells: [cell()] }]));
    expect(within(view.getByTestId("host-plugin-ponytail")).queryAllByTestId(/^host-plugin-absent-/)).toEqual([]);
  });

  it("the_plugins_codex_keeps_at_openai_are_said_to_be_missing_only_where_codex_answered", async () => {
    const answered = await draw(answer([]));
    expect(answered.queryByTestId("host-plugins-codex-remote")).not.toBeNull();
    cleanup();
    const silent = await draw(answer([], { codex: { kind: "timed_out" } }));
    expect(silent.queryByTestId("host-plugins-codex-remote")).toBeNull();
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
