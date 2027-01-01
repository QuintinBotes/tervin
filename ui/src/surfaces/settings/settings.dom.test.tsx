/**
 * @vitest-environment jsdom
 *
 * Settings as one scrolling page: the design's sections in its order, every control the
 * old nine sections held still on it, and no control drawn that nothing saves.
 *
 * This file was the sub-nav's. The nav is gone (`design/screens/Settings.png` draws one
 * page), so its claims about arrows, selection and the five unbuilt sections went with
 * it; `seen.md` (phase 6) lists them. What a rearrangement can still get wrong is what is
 * here: a setting falling off the page, a group revealing nothing, and a switch that
 * changes nothing.
 *
 * The surface is the real one and the store is the real store. `settingsSet` is stubbed,
 * and each command a section reads on mount is answered here when the claim needs it.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { HostDisconnectSection } from "./hostdisconnect";
import { SettingsSurface } from "./SettingsSurface";
import { SETTINGS_SECTIONS } from "./useSettings";
import { mergeLikeTheHost } from "../../settingsrows.harness";

function discovery(rows: Array<Partial<api.Discovery>>): api.AgentsDiscovery {
  return {
    discovered: rows.map((r) => ({
      runtime_id: "claude-code",
      display_name: "Claude Code",
      available: true,
      presence: { kind: "observed" },
      checked_at: "2026-11-16T09:41:07Z",
      version: null,
      path: "/opt/homebrew/bin/claude",
      notes: [],
      capabilities: {} as api.Capabilities,
      ...r,
    })),
    import_candidates: [],
  };
}

const RULES: api.PolicyRule[] = [
  {
    id: "r1",
    name: "Force push",
    pattern: { match: "prefix", prefix: "git push --force" },
    effect: "require_approval",
    reason: "rewrites history",
    enabled: true,
    source: "built_in",
  },
  {
    id: "r2",
    name: "Tests",
    pattern: { match: "exact", command: "npm test" },
    effect: "allow",
    reason: "",
    enabled: true,
    source: "built_in",
  },
  {
    id: "r3",
    name: "Root",
    pattern: { match: "regex", pattern: "^rm -rf /" },
    effect: "deny",
    reason: "",
    enabled: false,
    source: "built_in",
  },
];

beforeEach(() => {
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE } });
  mergeLikeTheHost();
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "rulesList").mockResolvedValue(RULES);
  vi.spyOn(api, "auditRecent").mockResolvedValue([]);
  vi.spyOn(api, "agentsDiscovery").mockResolvedValue(
    discovery([
      {},
      { runtime_id: "gemini", display_name: "Gemini CLI", available: false, path: null },
    ]),
  );
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The section headings, in document order. */
function headings(view: ReturnType<typeof render>): string[] {
  return [...view.getByTestId("settings-surface").querySelectorAll("h2")].map(
    (h) => h.textContent ?? "",
  );
}

describe("settings, one page", () => {
  it("settings_is_one_page_with_six_sections_in_order", () => {
    const view = render(<SettingsSurface />);
    // The design's seven less Account, which the owner removed: Tervin has no account.
    expect(headings(view)).toEqual([
      "Appearance",
      "Approvals",
      "Notifications",
      "Readouts",
      "Agent tools",
      "Advanced",
    ]);
    expect(SETTINGS_SECTIONS.map((s) => s.name)).toEqual(headings(view));
    // One page: no sub-nav, and every section is in the document at once.
    expect(view.getByTestId("settings-surface").querySelector("nav")).toBeNull();
    for (const s of SETTINGS_SECTIONS) {
      expect(view.getByTestId(`settings-section-${s.id}`)).toBeTruthy();
    }
  });

  it("every_setting_the_old_sections_held_is_on_the_page", () => {
    const view = render(<SettingsSurface />);

    // Groups: the old Advanced's nine and the two the old Appearance and Policy filed,
    // each under the section whose question it answers now, and the two sections the v3
    // build wrote since (spec 009's Model providers, spec 008's Isolation defaults, spec
    // 015's Integrations).
    const filed: Record<string, string[]> = {
      appearance: ["terminals", "otherTerminals", "settingsSets"],
      approvals: ["triggers", "phone"],
      notifications: [],
      readouts: [],
      agentTools: ["agents", "agentSkills", "providers", "isolation", "bridge"],
      advanced: ["extras", "integrations", "roles", "boardRules", "routines", "checks", "reviewers", "reviewVoice", "keys", "shell", "variables", "hosts", "sidecars", "extensions", "browser", "ledger", "macos", "changes", "about"],
    };
    for (const [section, groups] of Object.entries(filed)) {
      const under = [
        ...view
          .getByTestId(`settings-section-${section}`)
          .querySelectorAll<HTMLElement>("[data-testid^='settings-group-']"),
      ].map((el) => el.getAttribute("data-testid")!.slice("settings-group-".length));
      expect(under, section).toEqual(groups);
    }

    // The rows the old Appearance and Policy sections drew inline, by the control each is.
    const appearance = within(view.getByTestId("settings-section-appearance"));
    expect(appearance.getByTestId("terminal-font-input")).toBeTruthy();
    expect(appearance.getByTestId("scrollback-lines")).toBeTruthy();
    expect(appearance.getByTestId("theme-new")).toBeTruthy();
    expect(appearance.getByTestId("inactive-pane-dim")).toBeTruthy();
    const approvals = within(view.getByTestId("settings-section-approvals"));
    expect(approvals.getByTestId("disclosure-reads-today")).toBeTruthy();
    expect(approvals.getByTestId("clipboard-hosts-empty")).toBeTruthy();
  });

  it("opens_one_group_at_a_time_so_a_section_is_never_two_deep", () => {
    const view = render(<SettingsSurface />);
    fireEvent.click(view.getByTestId("settings-nav-ledger"));
    expect(view.getByTestId("settings-nav-ledger").getAttribute("aria-expanded")).toBe("true");

    // Across sections too: one group open on the whole page.
    fireEvent.click(view.getByTestId("settings-nav-terminals"));
    expect(view.getByTestId("settings-nav-terminals").getAttribute("aria-expanded")).toBe("true");
    expect(view.getByTestId("settings-nav-ledger").getAttribute("aria-expanded")).toBe("false");

    fireEvent.click(view.getByTestId("settings-nav-terminals"));
    expect(view.getByTestId("settings-nav-terminals").getAttribute("aria-expanded")).toBe("false");
  });

  it("names_each_group_control_after_its_group_rather_than_after_the_state", () => {
    const view = render(<SettingsSurface />);
    const row = view.getByTestId("settings-nav-terminals");
    expect(row.textContent).toBe("Show");
    expect(row.getAttribute("aria-label")).toBe("Show Terminal profiles");
    expect(row.getAttribute("aria-controls")).toBe("settings-group-body-terminals");

    fireEvent.click(row);
    expect(row.textContent).toBe("Hide");
    expect(row.getAttribute("aria-label")).toBe("Hide Terminal profiles");
    expect(view.container.querySelector("#settings-group-body-terminals")).not.toBeNull();
    // And the sentence that says what it is sits on the row, before the press.
    expect(view.getByTestId("settings-group-terminals").textContent).toContain(
      "A saved way to open a terminal",
    );
  });
});

describe("the rows the design draws", () => {
  it("the_theme_and_terminal_colours_rows_write_the_record", async () => {
    const view = render(<SettingsSurface />);
    fireEvent.click(view.getByTestId("settings-theme-light"));
    expect(useWorkspace.getState().appearance.theme).toBe("light");
    fireEvent.click(view.getByTestId("settings-theme-system"));
    expect(useWorkspace.getState().appearance.theme).toBe("system");
    fireEvent.click(view.getByTestId("settings-terminal-colours-dark"));
    expect(useWorkspace.getState().appearance.terminalColours).toBe("dark");
    // Written one at a time, in the order chosen (#437).
    await waitFor(() =>
      expect(api.settingsSet).toHaveBeenCalledWith(
        "appearance",
        expect.stringContaining('"terminalColours":"dark"'),
      ),
    );
  });

  it("system_says_what_it_observed_and_says_so_when_it_could_not", () => {
    useWorkspace.setState({
      appearance: { ...DEFAULT_APPEARANCE, theme: "system" },
      systemAppearance: "light",
    });
    const view = render(<SettingsSurface />);
    expect(view.getByTestId("settings-theme-row").textContent).toContain(
      "The system is currently light.",
    );
    act(() => useWorkspace.setState({ systemAppearance: "unreadable" }));
    expect(view.getByTestId("settings-theme-row").textContent).toContain(
      "did not answer when Tervin asked",
    );
  });

  it("a_switch_says_on_or_off_in_a_word", () => {
    const view = render(<SettingsSurface />);
    // The word drawn beside the switch, in the same control group.
    const row = view.getByTestId("settings-readout-tokens").parentElement!;
    expect(row.textContent).toContain("Off");
    expect(row.textContent).not.toContain("On");
    fireEvent.click(view.getByTestId("settings-readout-tokens"));
    expect(row.textContent).toContain("On");
    expect(row.textContent).not.toContain("Off");
  });

  it("a_readout_is_absent_until_switched_on", () => {
    const view = render(<SettingsSurface />);
    // Every one is off on a new workspace, each with its own switch.
    for (const key of ["tokens", "cost", "load", "versions", "python", "node", "kube"] as const) {
      const control = view.getByTestId(`settings-readout-${key}`);
      expect(control.getAttribute("aria-checked"), key).toBe("false");
    }
    fireEvent.click(view.getByTestId("settings-readout-load"));
    expect(useWorkspace.getState().appearance.readouts).toEqual({
      tokens: false,
      cost: false,
      load: true,
      versions: false,
      python: false,
      node: false,
      kube: false,
    });
  });

  it("the_rules_table_draws_each_pattern_and_effect_and_says_what_a_rule_added_here_does", async () => {
    const view = render(<SettingsSurface />);
    const table = await view.findByTestId("settings-rules");
    expect(within(table).getByTestId("settings-rule-r1").textContent).toContain("git push --force*");
    expect(within(table).getByTestId("settings-rule-r1").textContent).toContain("Ask every time");
    expect(within(table).getByTestId("settings-rule-r2").textContent).toContain("npm test");
    expect(within(table).getByTestId("settings-rule-r2").textContent).toContain("Allow");
    expect(within(table).getByTestId("settings-rule-r3").textContent).toContain("Always deny");
    expect(within(table).getByTestId("settings-rule-r3").textContent).toContain("Switched off");
    expect(view.getByTestId("settings-section-approvals").textContent).toContain(
      "Rules you add here deny a command whenever it is put to Tervin Rules",
    );
  });

  it("no_control_is_drawn_that_nothing_saves", async () => {
    const view = render(<SettingsSurface />);
    const approvals = view.getByTestId("settings-section-approvals");
    await view.findByTestId("settings-rules");
    // Spec 006 adds deny rules, removes your own and switches a built-in one that asks
    // (settings.rules.dom.test.tsx). Still not drawn: a select on a rule, since no effect is
    // changed in place. These rules are all built in, so not one offers Remove.
    expect(within(approvals).queryByText(/Add deny rule/)).not.toBeNull();
    expect(within(view.getByTestId("settings-rules")).queryAllByRole("combobox")).toEqual([]);
    expect(within(view.getByTestId("settings-rules")).queryAllByRole("switch")).toHaveLength(1);
    expect(within(view.getByTestId("settings-rules")).queryAllByRole("button")).toEqual([]);
    // No account exists, so nothing signs out of one.
    expect(view.queryByText(/Sign out/)).toBeNull();
    expect(headings(view)).not.toContain("Account");
    // And every switch the page draws itself moves the record when pressed.
    const switches = [
      ...view.getByTestId("settings-section-readouts").querySelectorAll<HTMLElement>("[role='switch']"),
    ];
    expect(switches).toHaveLength(7);
    for (const control of switches) {
      const before = JSON.stringify(useWorkspace.getState().appearance);
      fireEvent.click(control);
      expect(JSON.stringify(useWorkspace.getState().appearance)).not.toBe(before);
    }
  });

  it("agents_started_outside_tervin_are_named_observed_only", () => {
    const view = render(<SettingsSurface />);
    const note = view.getByTestId("settings-observed");
    expect(note.textContent).toContain("Agents started outside Tervin");
    expect(note.textContent).toContain("Observed only.");
    expect(note.textContent).toContain("cannot pause or stop them");
    expect(note.textContent).not.toMatch(/approved/i);
  });

  it("an_agent_tool_says_found_with_its_path_or_not_found", async () => {
    const view = render(<SettingsSurface />);
    const found = await view.findByTestId("settings-tool-claude-code");
    expect(found.textContent).toContain("Claude Code");
    expect(found.textContent).toContain("/opt/homebrew/bin/claude");
    expect(found.textContent).toContain("Found");
    const missing = view.getByTestId("settings-tool-gemini");
    expect(missing.textContent).toContain("Not found");
    // "Locate" is not drawn: no profile field stores a binary path for it to write.
    expect(within(missing).queryByRole("button")).toBeNull();
  });

  it("a_tool_tervin_could_not_check_does_not_read_not_found", async () => {
    vi.mocked(api.agentsDiscovery).mockRejectedValue(new Error("the probe timed out"));
    const view = render(<SettingsSurface />);
    const unread = await view.findByTestId("settings-tools-unread");
    expect(unread.textContent).toContain("could not check");
    expect(unread.textContent).toContain("the probe timed out");
    const tools = view.getByTestId("settings-section-agentTools");
    expect(tools.textContent).not.toContain("Not found");
  });

  it("advanced_goes_to_diagnostics_and_to_the_decisions", () => {
    const view = render(<SettingsSurface />);
    fireEvent.click(view.getByTestId("settings-open-diagnostics"));
    expect(useWorkspace.getState().surface).toBe("diagnostics");
    fireEvent.click(view.getByTestId("settings-open-decisions"));
    expect(useWorkspace.getState().surface).toBe("history");
    expect(useWorkspace.getState().historyView).toBe("decisions");
  });
});

describe("the project's skills (spec 014)", () => {
  const listed = (skills: string[]): api.ProjectNotes => ({ project: "/proj", path: ".tervin/memory/proj.md", notes: [], skills });

  it("with_no_skills_directory_the_row_says_tervin_writes_one_only_from_a_promoted_note", async () => {
    vi.spyOn(api, "memoryList").mockResolvedValue(listed([]));
    const view = render(<SettingsSurface />);
    await waitFor(() => expect(view.container.textContent).toContain("only when you promote an approved note to a skill"));
  });

  it("after_one_promote_the_row_says_one_skill", async () => {
    vi.spyOn(api, "memoryList").mockResolvedValue(listed(["one-worker"]));
    const view = render(<SettingsSurface />);
    await waitFor(() =>
      expect(view.container.textContent).toContain("1 skill in .tervin/skills/: one-worker."),
    );
    fireEvent.click(view.getByTestId("settings-skills"));
    expect(useWorkspace.getState().surface).toBe("diagnostics");
  });
});

describe("the reads a section makes on mount", () => {
  it("a_rules_read_that_failed_says_so_rather_than_drawing_an_empty_table", async () => {
    vi.mocked(api.rulesList).mockRejectedValue(new Error("no engine"));
    const view = render(<SettingsSurface />);
    await waitFor(() => expect(view.getByTestId("settings-rules-unread")).toBeTruthy());
    expect(view.queryByTestId("settings-rules")).toBeNull();
  });
});

describe("the Warden row (spec 019)", () => {
  const row = (over: Partial<api.WardenProbe> = {}): api.WardenProbe => ({
    cli: "/work/warden/packages/cli/dist/bin/warden.js",
    found: true,
    store: "/work/tervin/artifacts/warden/warden.sqlite",
    store_found: false,
    version: null,
    note: null,
    ...over,
  });

  it("the_warden_row_names_the_cli_and_store_and_never_says_connected", async () => {
    const probe = vi
      .spyOn(api, "wardenProbe")
      .mockImplementation(async (shown) => row(shown !== null ? { version: "0.4.2" } : {}));
    const view = render(<SettingsSurface />);
    const warden = await waitFor(() => view.getByTestId("settings-warden"));
    await waitFor(() => expect(warden.textContent).toContain("/work/warden/packages/cli/dist/bin/warden.js"));
    expect(warden.textContent).toContain("/work/tervin/artifacts/warden/warden.sqlite");
    // Opening Settings starts no process: the CLI is a file outside the project.
    expect(probe).toHaveBeenCalledWith(null);
    expect(probe).toHaveBeenCalledTimes(1);

    fireEvent.click(within(warden).getByRole("button"));
    // The press names the file the row showed, so the host runs only that one.
    expect(probe).toHaveBeenLastCalledWith("/work/warden/packages/cli/dist/bin/warden.js");
    await waitFor(() => expect(warden.textContent).toContain("0.4.2"));
    expect(warden.textContent?.toLowerCase()).not.toContain("connected");
  });

  it("with_no_cli_the_row_says_not_found_and_how_to_build_it", async () => {
    vi.spyOn(api, "wardenProbe").mockResolvedValue(
      row({ found: false, note: "Warden CLI not found at /x; build it there with `pnpm -w build` or set WARDEN_CLI" }),
    );
    const view = render(<SettingsSurface />);
    const warden = await waitFor(() => view.getByTestId("settings-warden"));
    await waitFor(() => expect(warden.textContent).toContain("Not found"));
    expect(warden.textContent).toContain("pnpm -w build");
    expect(within(warden).queryByRole("button")).toBeNull();
    expect(warden.textContent?.toLowerCase()).not.toContain("connected");
  });
});

describe("a host's disconnect setting (spec 045)", () => {
  const host = (alias: string, is_pattern = false) => ({ alias, is_pattern }) as api.SshHostInfo;

  it("each_host_has_its_own_disconnect_choice_and_deny_only_is_unselectable_with_its_reason", async () => {
    useWorkspace.setState({
      connections: { ssh_hosts: [host("build-box"), host("gpu"), host("*.internal", true)] } as api.Connections,
    });
    vi.spyOn(api, "remoteDisconnectSettings").mockResolvedValue({ gpu: "pause" });
    const save = vi.spyOn(api, "remoteDisconnectSettingSave").mockResolvedValue(undefined);
    const view = render(<HostDisconnectSection />);

    const row = (alias: string) => within(view.getByTestId(`host-disconnect-${alias}`));
    await waitFor(() =>
      expect(row("gpu").getByRole("button", { name: "Pause the run" }).getAttribute("aria-pressed")).toBe("true"),
    );
    // Every other host waits, and a pattern stanza names no host.
    expect(row("build-box").getByRole("button", { name: "Wait" }).getAttribute("aria-pressed")).toBe("true");
    expect(view.queryByTestId("host-disconnect-*.internal")).toBeNull();

    fireEvent.click(row("build-box").getByRole("button", { name: "Pause the run" }));
    await waitFor(() => expect(save).toHaveBeenCalledWith("build-box", "pause"));
    expect(save).toHaveBeenCalledTimes(1);
    expect(row("gpu").getByRole("button", { name: "Pause the run" }).getAttribute("aria-pressed")).toBe("true");

    // The third choice is an absence with its reason, never a control.
    for (const alias of ["build-box", "gpu"]) {
      expect(row(alias).queryByRole("button", { name: /deny-only/i })).toBeNull();
      expect(row(alias).queryByRole("radio", { name: /deny-only/i })).toBeNull();
    }
    expect(view.getByTestId("host-disconnect-deny-only").textContent).toContain(
      "not built: needs a reviewed design",
    );
    // A pause says what it does to the agent, a lost request included.
    expect(row("gpu").getByText(/SIGSTOP/).textContent).toContain("may be lost");
  });
});

describe("the person's routing rules (spec 002)", () => {
  it("the_rules_row_names_agents_toml_its_rule_count_and_default_or_its_parse_error", async () => {
    const path = "~/.config/tervin/agents.toml";
    const answer = (routing: api.RoutingInUse) =>
      ({ profiles: [], default_profile: null, profiles_path: path, routing }) as unknown as api.AgentsOverview;
    const inUse = { rules: 2, off: 1, default_runtime: "claude-code", problem: null };
    const read = vi.spyOn(api, "agentsOverview").mockResolvedValue(answer(inUse));
    const view = render(<SettingsSurface />);
    fireEvent.click(view.getByTestId("settings-nav-agents"));
    const row = await view.findByTestId("settings-routing-rules");
    expect(row.textContent).toContain(`${path}: 2 rules, 1 off, default claude-code`);
    expect(row.textContent).not.toContain("cannot be used");

    // The file is refused, or deleted, or saved from another window: nothing moves in the store
    // and no event need arrive, and the row still says it, beside the count that routes (N5).
    read.mockResolvedValue(answer({ ...inUse, problem: "agents.toml could not be parsed: line 9" }));
    await waitFor(() => expect(row.textContent).toContain("could not be parsed: line 9"), { timeout: 5000 });
    expect(row.textContent).toContain("2 rules, 1 off");
    expect(row.textContent).toContain("not what the file says now");

    // A link that leaves the home directory is the host's question, answered by a second press.
    const away = "/Volumes/Shared/agents.toml";
    const openPath = vi
      .spyOn(api, "openPath")
      .mockResolvedValueOnce({ kind: "needs_confirmation", path: away, reason: "It resolves outside." })
      .mockResolvedValue({ kind: "opened", path: away });
    const press = async () =>
      act(async () => void fireEvent.click(within(row).getByRole("button", { name: "Open the file" })));
    await press();
    expect(openPath).toHaveBeenLastCalledWith(path, false);
    expect(JSON.stringify(useWorkspace.getState().notices)).toContain(away);
    await press();
    expect(openPath).toHaveBeenLastCalledWith(away, true);
  });
});
