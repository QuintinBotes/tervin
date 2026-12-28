/**
 * @vitest-environment jsdom
 *
 * Bridge and Hosts, the two Settings tabs spec 21.8 adds — and the two statements that
 * **moved** into Bridge rather than being said in a second place.
 *
 * Three specs had written exit criteria against a "Bridge panel" that was never built:
 * `03-completion.md` wanted the completion degradation said once there, `11-agent-ux.md`
 * wanted the unclassified count per runtime there, and the previous spec 15 listed it as
 * a rail entry. The rail is gone. Both facts already existed on the surfaces that could
 * hold them, each with a comment saying this slice should move it — so the first test
 * here is the one that would catch a copy: it renders **both** sections and counts the
 * sentence, because two places stating the same degradation is how one of them goes
 * stale, and a duplicate reads as correct in review.
 *
 * The Hosts half is the same claim about a list rather than a sentence. The overlay is
 * the switcher and the tab is the editor, and what makes that safe is that there is one
 * list: `connection_profiles.rs` holds it, both surfaces ask the same command for it, and
 * neither keeps a copy. That is asserted by saving from the tab and finding the result in
 * the overlay, rather than by trusting the shared component.
 *
 * **What is stubbed and what is not.** A jsdom process has no Tauri host, so the IPC
 * boundary is the one thing that cannot be real here — `connection_profiles` is stood in
 * for by a map that behaves as the backend does, keyed on id, and what the real store
 * does with a save is asserted against a real file in `session-manager`. Everything above
 * the boundary is the shipped component: the real `SettingsSurface`, the real
 * `ConnectionsPanel`, the real workspace store, and the real `refreshAgentsUnclassified`.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import { SettingsSurface } from "./SettingsSurface";
import { ConnectionsPanel } from "../../components/ConnectionsPanel";
import * as api from "../../lib/api";
import { keymapFor } from "../../lib/keymap";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

/** Agent teams as splits, as a fresh profile answers it (#1027). */
const agent_teams: api.CtlStatus["agent_teams"] = {
  enabled: false,
  level: { level: "partial", note: "No real team has been seen here." },
};

/**
 * `crates/tervin-app/`, from this file.
 *
 * Via `fileURLToPath` for the reason `settings.translucency.dom.test.tsx` writes out:
 * under jsdom the global `URL` is jsdom's own and resolves a relative base to `/`, so
 * the path would silently point at the root of the filesystem instead of at the crate.
 */
const APP = join(dirname(fileURLToPath(import.meta.url)), "../../../../crates/tervin-app");

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});

/** The reason the Rust side composes for a shell it has no completion driver for. */
const NO_DRIVER =
  "Tervin has no completion driver for this shell — it drives zsh, bash and fish. " +
  "Path and command history still complete.";

/** The environment as `commands::environment` reports it, with one shell installed. */
function environment(completion: api.UndrivableShell | null): api.ShellEnvironment {
  return {
    shell: "/usr/local/bin/nu",
    integration: [
      {
        shell: "zsh",
        script_written: true,
        script_path: "/Users/dev/Library/Application Support/tervin/shell/tervin.zsh",
        installed: true,
        rc_path: "/Users/dev/.zshrc",
        proposed_line: "source ~/.config/tervin/shell/tervin.zsh",
        mechanism: "source_line",
      },
    ],
    aliases: {
      aliases: {},
      functions: [],
      global_aliases: {},
      shell: "/usr/local/bin/nu",
      notes: [],
      enumerated: true,
    },
    project_root: "/Users/dev/Projects/tervin",
    project_key: "/Users/dev/Projects/tervin",
    home: "/Users/dev",
    notices: [],
    completion,
    supervisor: { kind: "window", socket: null, reason: "No daemon was asked for.", lost: null },
    version: "0.1.0",
  };
}

/** Every capability unknown but `mcp`, which is what each of these tests is about. */
function capabilities(mcp: api.CapabilityLevel): api.Capabilities {
  const unknown: api.CapabilityLevel = { level: "unknown" };
  return {
    tier: "structured",
    plan_mode: unknown,
    resume: unknown,
    fork: { level: "unknown" }, hold: { level: "unknown" }, compact: { level: "unknown" },
    tool_events: unknown,
    file_edits: unknown,
    native_permission_bridge: unknown,
    mcp,
    hooks: unknown,
    subagents: unknown,
    reasoning_text: unknown,
    image_input: unknown,
    cost_reporting: unknown,
    model_selection: unknown,
    remote_execution: unknown,
    multi_turn: unknown,
    concurrent_turns: unknown,
    steer: unknown,
    channel_relay: unknown,
    skills: unknown,
    interrupt: unknown,
  };
}

function discovered(
  runtimeId: string,
  displayName: string,
  mcp: api.CapabilityLevel,
): api.Discovery {
  return {
    runtime_id: runtimeId,
    display_name: displayName,
    available: true,
    presence: { kind: "observed" },
    checked_at: "2026-11-16T09:41:07Z",
    version: "1.0.0",
    path: `/usr/local/bin/${runtimeId}`,
    notes: [],
    capabilities: capabilities(mcp),
  };
}

/** A Thread as the store holds one, with the session facts a runtime reported. */
function thread(over: Partial<ThreadView>, metadata: Partial<api.SessionMetadata>): ThreadView {
  const id = over.id ?? "th_1";
  return {
    id,
    profileId: "p1",
    runtimeId: "claude-code",
    title: "apply the pending migration",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    ...over,
    info: {
      thread_id: id,
      profile_id: "p1",
      runtime_id: over.runtimeId ?? "claude-code",
      running: true,
      accepts_input: true,
      turn_active: false,
      metadata: {
        resume_id: null,
        model: null,
        permission_mode: null,
        runtime_version: null,
        tools: [],
        mcp_servers: [],
        slash_commands: [],
        instruction_sources: [],
        hook_runs: [],
        modes: [],
        ...metadata,
      },
      permissions: { mode: "", tervin_can_intercept: true, explanation: "", denials: [] },
      capabilities: capabilities({ level: "unknown" }),
      diagnostics: [], placement: { kind: "shared", path: "/fixture", reason: "asked" },
    },
  };
}

/** One runtime's unclassified count, in the shape `commands::agents_unclassified` returns. */
function unclassified(over: Partial<api.UnclassifiedRuntime> = {}): api.UnclassifiedRuntime {
  return {
    runtime_id: "claude-code",
    runtime_name: "Claude Code",
    count: 3,
    newest_summary: "Unrecognised runtime message: rate_limit_event",
    newest_ts: new Date().toISOString(),
    raw_pointer: "evt_9",
    raw_redacted: false,
    ...over,
  };
}

/** How many times `needle` occurs in `haystack`. Overlapping matches are not a case here. */
function occurrences(haystack: string, needle: string): number {
  let count = 0;
  for (let i = haystack.indexOf(needle); i !== -1; i = haystack.indexOf(needle, i + 1)) count += 1;
  return count;
}

beforeEach(() => {
  // Anything a previous test left in the store would decide what this one draws, and
  // three of these tests are claims that something is *not* drawn.
  useWorkspace.setState({
    environment: undefined,
    agents: null,
    agentsDiscovery: null,
    agentsUnclassified: null,
    threads: {},
    notices: [],
    panes: {},
    tabs: [],
    surface: "settings",
    connections: null,
    layouts: null,
  });
  vi.spyOn(api, "agentsUnclassified").mockResolvedValue([]);
  vi.spyOn(api, "eventRawPayload").mockResolvedValue(null);
  vi.spyOn(api, "sshKeyStatus").mockResolvedValue([]);
  vi.spyOn(api, "connectionProfiles").mockResolvedValue({ profiles: [], unreadable: [] });
  // What a fresh profile answers: nothing is listening. Off by default is one of the
  // claims under test below, so the stub is the backend's honest default, not a blank.
  vi.spyOn(api, "ctlStatus").mockResolvedValue({
    enabled: false,
    listening: false,
    socket: null,
    mode: "spawned", agent_teams,
  });
});

afterEach(cleanup);

/**
 * The control that opens the connection a `connection-row` describes.
 *
 * Not the row element. `connection-row` is a container and the row's actions are siblings —
 * `rename`, `forget`, `check`, `name` — because a button may not contain a button and a
 * button's descendants are folded into its accessible name. The control that opens the
 * connection is the first of them, and it is the one carrying the title and the preview.
 */
function openControl(row: Element): HTMLButtonElement {
  const button = row.querySelector("button");
  if (!button) throw new Error(`no control opens ${row.textContent}`);
  return button as HTMLButtonElement;
}

/**
 * Settings, opened on one section, with the reads that section fires on mount flushed.
 *
 * One press since Settings became one page: the row that opens the group.
 */
async function section(id: string) {
  const view = render(<SettingsSurface />);
  fireEvent.click(view.getByTestId(`settings-nav-${id}`));
  await act(async () => {});
  return view;
}

describe("Settings' sections", () => {
  it("keeps_bridge_and_hosts_reachable_now_that_the_sub_nav_is_the_designs_own", async () => {
    const view = render(<SettingsSurface />);

    // What this claim was always worth is unchanged: no section came off the rail when it
    // was rearranged. Neither the bridge nor a host is one of the design's eight, so both
    // are filed under Advanced, and each opens from a row there under its own name.
    expect(view.getByTestId("settings-group-bridge").textContent).toContain("Bridge");
    expect(view.getByTestId("settings-group-hosts").textContent).toContain("Hosts");

    fireEvent.click(view.getByTestId("settings-nav-hosts"));
    await act(async () => {});
    expect(
      view.getByTestId("settings-surface").querySelector("#settings-group-body-hosts"),
      "Hosts is drawn nowhere",
    ).not.toBeNull();
  });
});

describe("a capability degradation, stated once", () => {
  it("says_an_undrivable_shell_in_bridge_and_nowhere_else_in_settings", async () => {
    useWorkspace.setState({ environment: environment({ shell: "nushell", reason: NO_DRIVER }) });

    // Both sections, in one mounted dialog, because the failure this catches is a second
    // row added rather than the first one moved — and that failure is invisible from
    // either section alone.
    const view = render(<SettingsSurface />);

    // Two presses: Shell integration is filed under Advanced, which is where every
    // section that is none of the design's eight keeps its home.
    fireEvent.click(view.getByTestId("settings-nav-shell"));
    await act(async () => {});
    const shellText = view.getByTestId("settings-surface").textContent ?? "";
    expect(view.queryByTestId("completion-support")).toBeNull();
    expect(occurrences(shellText, NO_DRIVER)).toBe(0);

    fireEvent.click(view.getByTestId("settings-nav-bridge"));
    await act(async () => {});
    const bridgeText = view.getByTestId("settings-surface").textContent ?? "";
    const row = view.getByTestId("completion-support");
    expect(occurrences(bridgeText, NO_DRIVER)).toBe(1);
    // The two halves the backend sends apart are drawn apart: the shell in the leading
    // column, the reason beside it. Neither is composed here.
    expect(row.textContent).toContain("nushell");
    expect(row.textContent).toContain(NO_DRIVER);
    // Nothing to press. There is no action to take about a shell with no driver, and a
    // disabled control would be the silent dead end DESIGN.md rejects.
    expect(row.querySelector("button")).toBeNull();
  });

  it("says_nothing_about_completion_for_a_shell_there_is_a_driver_for", async () => {
    // The honesty half: a row reading "supported" because zsh is on the path would be a
    // capability claimed from configuration. Only the shortfall is ever drawn.
    useWorkspace.setState({ environment: environment(null) });

    const view = await section("bridge");

    expect(view.queryByTestId("completion-support")).toBeNull();
    expect(view.container.textContent).not.toContain("no completion driver");
  });
});

describe("what each runtime sent that no adapter could read", () => {
  it("counts_it_per_runtime_in_bridge_and_opens_the_message_behind_the_count", async () => {
    // `11-agent-ux.md` 11.2's exit criterion, on the tab that satisfies it. The count is
    // per runtime because a single total says Tervin has a blind spot without saying
    // whose protocol moved, and the body has to open or the number has nothing behind it.
    const body = '{"type":"rate_limit_event","rate_limit":{"status":"throttled"}}';
    vi.mocked(api.agentsUnclassified).mockResolvedValue([unclassified({ count: 12 })]);
    vi.mocked(api.eventRawPayload).mockResolvedValue(body);

    const view = await section("bridge");
    const row = view.getByTestId("unclassified-runtime");
    expect(row.getAttribute("data-runtime-id")).toBe("claude-code");
    expect(row.textContent).toContain("12 messages");
    // Not fetched on render: a tab that read every payload on open would pull the whole
    // discard bucket over IPC to draw four lines.
    expect(api.eventRawPayload).not.toHaveBeenCalled();

    fireEvent.click(view.getByRole("button", { name: "Show message" }));
    await waitFor(() => expect(view.getByTestId("unclassified-raw").textContent).toBe(body));
    expect(api.eventRawPayload).toHaveBeenCalledWith("evt_9");
  });

  it("is_not_counted_a_second_time_under_agents", async () => {
    // The move, asserted from the side it left. A count in both places is two numbers
    // read from one query, and the one nobody looks at is the one that rots.
    vi.mocked(api.agentsUnclassified).mockResolvedValue([unclassified()]);

    const view = await section("agents");

    expect(view.queryAllByTestId("unclassified-runtime")).toEqual([]);
    expect(view.container.textContent).not.toContain("Messages Tervin could not classify");
  });
});

describe("the adapters and what they carry", () => {
  /**
   * The list draws one row per entry, whatever the entries are called.
   *
   * This is the UI half of a defect whose fix is in the walk: `discover_snapshot`
   * probed every adapter and then every generic agent, and `codex` was in both lists,
   * so the window logged *"Encountered two children with the same key, `codex`"* at
   * every startup. `no_runtime_is_discovered_twice` in `agent-runtime` is what stops
   * the array arriving that way. This asserts the other thing, which is what happens
   * to a reader if it ever does again — **React reconciles by key, so two rows sharing
   * one leaves a row that is silently not drawn**, and a row this product cannot draw
   * is a row it may not have been given.
   *
   * Driven through an update rather than a first mount, because that is where a
   * duplicate key actually loses a child: the initial render walks the array either
   * way.
   */
  it("draws_every_discovered_row_even_when_two_of_them_share_a_runtime_id", async () => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    // The shape the walk used to produce: the adapter's row, which ran the binary and
    // has a version, and the generic entry's, which only asked PATH where it is. Two
    // rows, one id, and they disagree — which is the reason neither may be dropped
    // without somebody deciding which.
    const adapter = discovered("codex", "Codex", { level: "supported" });
    const generic: api.Discovery = {
      ...discovered("codex", "Codex (managed pane)", { level: "unknown" }),
      version: null,
    };
    useWorkspace.setState({
      agentsDiscovery: { discovered: [adapter, generic], import_candidates: [] },
    });

    const view = await section("bridge");
    // A re-render with the same list, which is what a `LookAgain` or any other store
    // write causes and what reconciliation-by-key is asked to survive.
    await act(async () => {
      useWorkspace.setState({
        agentsDiscovery: { discovered: [adapter, generic], import_candidates: [] },
      });
    });

    const rows = view.getAllByTestId("bridge-adapter");
    expect(rows).toHaveLength(2);
    expect(rows.map((r) => r.getAttribute("data-runtime-id"))).toEqual(["codex", "codex"]);
    // `data-runtime-id` stays the bare id on both: the key is composed for React and is
    // not an identifier, and a test or a ledger reading this attribute must still find
    // the runtime's own name here.
    expect(rows[0]!.textContent).toContain("Codex");
    expect(rows[1]!.textContent).toContain("Codex (managed pane)");

    const complaints = errors.mock.calls
      .map((call) => call.map(String).join(" "))
      .filter((line) => line.includes("same key"));
    expect(complaints).toEqual([]);
  });

  it("draws_each_adapters_mcp_support_in_the_words_the_adapter_used", async () => {
    useWorkspace.setState({
      agentsDiscovery: {
        discovered: [
          discovered("claude-code", "Claude Code", { level: "supported" }),
          discovered("codex", "Codex", {
            level: "partial",
            note: "Servers are read from the session's own config; Tervin does not add any.",
          }),
          discovered("gemini-cli", "Gemini CLI (own UI)", {
            level: "unsupported",
            reason: "This runtime is driven as a terminal program and reports no MCP at all.",
          }),
        ],
        import_candidates: [],
      },
    });

    const view = await section("bridge");
    const rows = view.getAllByTestId("bridge-adapter");
    expect(rows).toHaveLength(3);

    expect(rows[0]!.textContent).toContain("MCP supported");
    // Nothing invented for the two levels that carry no sentence: `supported` and
    // `unknown` have no note in the type, so the column is empty rather than filled with
    // a line this component wrote on the adapter's behalf.
    expect(rows[0]!.textContent).not.toContain("no note");

    expect(rows[1]!.textContent).toContain("MCP partial");
    expect(rows[1]!.textContent).toContain("Tervin does not add any");

    expect(rows[2]!.textContent).toContain("MCP unsupported");
    expect(rows[2]!.textContent).toContain("reports no MCP at all");
  });

  it("draws_each_adapters_channel_relay_reason_in_the_adapters_own_words", async () => {
    // Spec 030 US3.4: where a binary's help lacks the flag, the relay's row says so in the
    // adapter's sentence. A level with no sentence (`unknown`) draws no line at all, rather
    // than one this component wrote on the adapter's behalf.
    const claude = discovered("claude-code", "Claude Code", { level: "supported" });
    claude.capabilities.channel_relay = {
      level: "unsupported",
      reason: "This `claude` lists no `--channels` in its `--help`.",
    };
    useWorkspace.setState({
      agentsDiscovery: {
        discovered: [claude, discovered("codex", "Codex", { level: "supported" })],
        import_candidates: [],
      },
    });

    const view = await section("bridge");
    const rows = view.getAllByTestId("bridge-adapter");
    expect(rows[0]!.textContent).toContain("Channel relay unsupported");
    expect(rows[0]!.textContent).toContain("lists no `--channels` in its `--help`");
    expect(rows[1]!.textContent).not.toContain("Channel relay");
  });

  it("lists_a_mcp_server_a_session_reported_and_none_that_only_a_file_names", async () => {
    // The distinction the list exists for: `mcp.json` is configuration and a session's
    // report is an observation. A server configured and never started is not on the
    // bridge, so this list is read off `SessionMetadata` and the file is named in a
    // sentence instead.
    useWorkspace.setState({
      agents: {
        profiles: [],
        default_profile: null,
        launch_options: {},
        tiers: {}, model_selection: {},
        profiles_path: "/Users/dev/.config/tervin/agents.toml",
        mcp_path: "/Users/dev/.config/tervin/mcp.json",
      },
      threads: {
        th_1: thread(
          {},
          {
            mcp_servers: [
              { name: "github", status: "connected" },
              { name: "linear", status: "failed to start" },
            ],
            tools: ["Bash", "Read", "mcp__github__create_issue"],
          },
        ),
        // A session that reported none is absent rather than drawn as zero — the rule
        // both moved fields already carried.
        th_2: thread({ id: "th_2", title: "read the parser" }, { tools: ["Bash"] }),
      },
    });

    const view = await section("bridge");
    const sessions = view.getAllByTestId("bridge-mcp-session");
    expect(sessions).toHaveLength(1);
    expect(sessions[0]!.textContent).toContain("apply the pending migration");
    expect(view.container.textContent).not.toContain("read the parser");

    const servers = view.getAllByTestId("bridge-mcp-server");
    expect(servers.map((s) => s.textContent)).toEqual([
      "githubconnected",
      "linearfailed to start",
    ]);

    // Counted as the session's whole tool list and said as such: nothing in a session's
    // report says which server provided which tool, so a per-server count would be an
    // attribution Tervin invented.
    expect(sessions[0]!.textContent).toContain("2 servers");
    expect(sessions[0]!.textContent).toContain("3 tools in the session");

    // The path from the backend, because it differs by platform.
    expect(view.container.textContent).toContain("/Users/dev/.config/tervin/mcp.json");
  });

  it("says_where_mcp_servers_are_configured_even_with_nothing_to_list", async () => {
    // Not an empty state: the sentence is what the tab is for, and it is drawn whether
    // or not a session has reported anything. What it must not do is claim MCP is
    // needed — "supported, never required" is the framing this tab keeps.
    const view = await section("bridge");

    expect(view.queryAllByTestId("bridge-mcp-server")).toEqual([]);
    expect(view.container.textContent).toContain("each session reads");
    expect(view.container.textContent).toContain("required nowhere");
  });
});

/**
 * The external-control switch, and the position it is in.
 *
 * The row carries the test id and Glow's `Toggle` carries the state: a `role="switch"`
 * button with `aria-checked`, which is what `checked` on a replaced element used to be.
 */
function ctlSwitch(view: ReturnType<typeof render>): HTMLElement {
  return within(view.getByTestId("ctl-toggle")).getByRole("switch");
}

/** Whether that switch is on. */
function ctlOn(view: ReturnType<typeof render>): boolean {
  return ctlSwitch(view).getAttribute("aria-checked") === "true";
}

describe("who external control answers (spec 040 Part A)", () => {
  /** The option of the access-mode row whose label starts `name`. */
  function modeOption(view: ReturnType<typeof render>, name: RegExp): HTMLElement {
    const group = view.getByRole("group", { name: "Who external control answers" });
    const option = [...group.querySelectorAll("button")].find((b) => name.test(b.textContent ?? ""));
    if (!option) throw new Error(`no option ${name}`);
    return option;
  }

  it("the_mode_defaults_to_processes_started_in_a_tervin_pane", async () => {
    const view = await section("bridge");
    expect(modeOption(view, /^Programs started in a Tervin pane/).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("the_mode_says_it_is_a_narrowing_and_not_a_boundary", async () => {
    const view = await section("bridge");
    const text = view.getByRole("group", { name: "Who external control answers" }).parentElement
      ?.textContent;
    expect(text).toContain("a narrowing, not a boundary");
    expect(text).toContain("new tab and run workflow");
  });

  it("the_wider_mode_says_it_includes_every_program_you_run", async () => {
    vi.mocked(api.ctlStatus).mockResolvedValue({
      enabled: true,
      listening: true,
      socket: "/tmp/ctl.sock",
      mode: "same-user", agent_teams,
    });
    const view = await section("bridge");
    const text = view.getByRole("group", { name: "Who external control answers" }).parentElement
      ?.textContent;
    expect(text).toContain("every program you run");
  });

  it("choosing_a_mode_writes_it_and_draws_what_the_host_reads_back", async () => {
    const set = vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
    const view = await section("bridge");
    vi.mocked(api.ctlStatus).mockResolvedValue({
      enabled: false,
      listening: false,
      socket: null,
      mode: "same-user", agent_teams,
    });
    await act(async () => {
      fireEvent.click(modeOption(view, /^Any program running as you/));
    });
    expect(set).toHaveBeenCalledWith("ctl.mode", "same-user");
    expect(modeOption(view, /^Any program running as you/).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("a_written_mode_is_drawn_even_when_reading_it_back_fails", async () => {
    vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
    const view = await section("bridge");
    vi.mocked(api.ctlStatus).mockRejectedValue(new Error("no read"));
    await act(async () => {
      fireEvent.click(modeOption(view, /^Any program running as you/));
    });
    // The write took, so the host now answers wide; the narrow option would claim otherwise.
    expect(modeOption(view, /^Any program running as you/).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });

  it("a_mode_changed_in_another_window_is_drawn_when_this_one_is_focused", async () => {
    const view = await section("bridge");
    vi.mocked(api.ctlStatus).mockResolvedValue({
      enabled: true,
      listening: true,
      socket: "/tmp/ctl.sock",
      mode: "same-user", agent_teams,
    });
    await act(async () => {
      window.dispatchEvent(new Event("focus"));
    });
    expect(modeOption(view, /^Any program running as you/).getAttribute("aria-pressed")).toBe(
      "true",
    );
  });
});

describe("external control, off by default and switched in Bridge", () => {
  it("renders_the_toggle_off_by_default_with_the_copy_naming_the_gate", async () => {
    const view = await section("bridge");

    expect(ctlOn(view)).toBe(false);
    // No socket path is shown while nothing listens: a path would be a claim that
    // something is there to connect to.
    expect(view.queryByTestId("ctl-socket")).toBeNull();

    // The copy is the consent surface, so it has to say what turning it on exposes
    // and that a submitted command is gated — before the box is ever ticked.
    const text = view.getByTestId("settings-surface").textContent ?? "";
    expect(text).toContain("Off by default");
    expect(text).toContain("tervin ctl");
    expect(text).toContain("Tervin Rules");
    expect(text).toContain("audit log");
    expect(text).toContain("Anything running as your user can reach the socket");
  });

  it("ticks_the_box_from_the_switch_and_writes_out_a_route_that_is_missing", async () => {
    // The state a bind that failed at launch leaves behind: the stored row is on —
    // which is what both AppleScript verbs read before they act — and no socket is
    // bound. A box drawn from `listening` read *off* here, under copy that says both
    // verbs refuse in words, while `osascript ... new tab` opened a tab with a login
    // shell in it. The Rust half of the repair is `external_control.rs`'s
    // `what_settings_draws_is_the_switch_the_apple_verbs_consult`.
    vi.mocked(api.ctlStatus).mockResolvedValue({
      enabled: true,
      listening: false,
      socket: null,
      mode: "spawned", agent_teams,
    });

    const view = await section("bridge");

    expect(ctlOn(view)).toBe(true);
    // No path drawn, because there is nothing to connect to — and the absence is said
    // rather than left as a missing line.
    expect(view.queryByTestId("ctl-socket")).toBeNull();
    const said = view.getByTestId("ctl-no-socket").textContent ?? "";
    expect(said).toContain("No socket is bound");
    // The half a sentence about the socket alone would leave out, which is the half
    // that decides what a script can still do.
    expect(said).toContain("AppleScript verbs still answer");
  });

  it("names_both_routes_the_switch_covers_and_the_properties_it_does_not", async () => {
    // Until slice 34.1d this row said "tervin ctl" and nothing else, while
    // `install_scripting` registered `new tab` unconditionally — so a script could open
    // a tab with a login shell in it under copy that read "Off by default". The Rust
    // half of the repair is `scripting_dictionary.rs`; this half is that the sentence a
    // user reads before ticking the box describes the whole of what the box governs.
    //
    // The verbs are read out of `macos.rs` rather than written here, because a third
    // one added to the dictionary is exactly the change that would leave this copy a
    // member behind — the defect `SURFACES` exists to prevent, one layer over.
    const scripting = readFileSync(join(APP, "src/macos.rs"), "utf8");

    const verbs = [...scripting.matchAll(/pub const VERB_[A-Z_]+: &str = "([^"]+)";/g)].map(
      (m) => m[1]!,
    );
    const commands = /pub const COMMANDS: \[\(&str, &str\); (\d+)\]/.exec(scripting);
    const properties = [
      ...(
        /pub const PROPERTIES: \[\(&str, &str\); (\d+)\] = \[([\s\S]*?)\];/.exec(scripting)?.[2] ??
        ""
      ).matchAll(/\("([^"]+)"/g),
    ].map((m) => m[1]!);
    const propertyCount = /pub const PROPERTIES: \[\(&str, &str\); (\d+)\]/.exec(scripting);

    // Each list is held against the arity the Rust declares rather than against a number
    // written here: a renamed constant would otherwise leave this test asserting things
    // about an empty list and passing while it did.
    expect(commands).not.toBeNull();
    expect(propertyCount).not.toBeNull();
    expect(verbs).toHaveLength(Number(commands![1]));
    expect(properties).toHaveLength(Number(propertyCount![1]));

    const view = await section("bridge");
    const text = view.getByTestId("settings-surface").textContent ?? "";

    // Route one, named as before.
    expect(text).toContain("tervin ctl");
    // Route two, and every verb of it by the spelling a script types.
    expect(text).toContain("AppleScript");
    for (const verb of verbs) expect(text).toContain(verb);
    // What "off" means on that route: not an absent socket — a refusal in words. The
    // sentence itself is `ctl::SWITCHED_OFF`, asserted in the Rust suite.
    expect(text).toContain("refuse in words");

    // And the stated exception, so the disclosure the switch does not cover is read
    // rather than discovered: three properties that answer whichever way it is set.
    for (const property of properties) expect(text).toContain(property);
    expect(text).toContain("answer either way");
  });

  it("flips_the_setting_through_the_host_and_draws_what_the_host_answered", async () => {
    // The stub behaves as `ctl_set` does: the answer is the state that now exists,
    // socket path exactly when listening. What the real toggle does to a real socket
    // is `crates/tervin-app/tests/external_control.rs`; this half is that the checkbox
    // is drawn from the answer rather than from the click.
    vi.spyOn(api, "ctlSet").mockImplementation(async (enabled: boolean) => ({
      enabled,
      listening: enabled,
      socket: enabled ? "/Users/dev/Library/Application Support/tervin/sock/ctl.sock" : null,
      mode: "spawned" as const, agent_teams,
    }));

    const view = await section("bridge");
    fireEvent.click(ctlSwitch(view));
    await waitFor(() =>
      expect(ctlOn(view)).toBe(true),
    );
    expect(api.ctlSet).toHaveBeenCalledWith(true);
    // Where the socket is, shown only while it exists — the one fact a script author
    // needs and the one the panel may not invent.
    expect(view.getByTestId("ctl-socket").textContent).toContain("ctl.sock");

    fireEvent.click(ctlSwitch(view));
    await waitFor(() =>
      expect(ctlOn(view)).toBe(false),
    );
    expect(api.ctlSet).toHaveBeenLastCalledWith(false);
    expect(view.queryByTestId("ctl-socket")).toBeNull();
  });
});

describe("agent teams as splits, off by default (#1027)", () => {
  it("is_off_says_no_real_team_was_seen_and_draws_what_the_host_answers", async () => {
    const view = await section("bridge");
    const toggle = () => view.getByTestId("agent-teams-toggle");
    const note = view.getByTestId("agent-teams-note").textContent ?? "";
    expect(note).toContain("Off by default");
    expect(note).toContain("You approve each member before it starts");
    // The capability's own note, from the host and not from this file.
    expect(note).toContain("No real team has been seen here.");
    expect(view.queryByTestId("agent-teams-needs")).toBeNull();

    const set = vi.spyOn(api, "agentTeamsSet").mockResolvedValue({
      enabled: false,
      listening: false,
      socket: null,
      mode: "spawned",
      agent_teams: { ...agent_teams, enabled: true },
    });
    const press = toggle().querySelector("[role=switch]") ?? toggle();
    await act(async () => {
      fireEvent.click(press);
    });
    expect(set).toHaveBeenCalledWith(true);
    // On, with nothing listening behind it, it would do nothing, and says so.
    expect(view.getByTestId("agent-teams-needs").textContent).toContain("External control is off");
  });
});

describe("Hosts: the tab is the editor and the overlay is the switcher", () => {
  /** The backend's list, standing in for `connection_profiles.rs` across both mounts. */
  function backend() {
    const profiles: api.SavedConnection[] = [];
    vi.mocked(api.connectionProfiles).mockImplementation(async () => ({
      profiles: [...profiles],
      unreadable: [],
    }));
    vi.spyOn(api, "connectionProfileSave").mockImplementation(async (profile) => {
      const spec: api.LaunchSpec = {
        program: "ssh",
        args: ["-t", "prod"],
        cwd: null,
        env: [],
        description: "SSH to prod",
      };
      profiles.push({ profile, spec, remote: true });
      return { profiles: [...profiles], unreadable: [] };
    });
    vi.spyOn(api, "connectionLaunchSpec").mockResolvedValue({
      program: "ssh",
      args: ["-t", "prod"],
      cwd: null,
      env: [],
      description: "SSH to prod",
    });
    return profiles;
  }

  /** The machine as `connections()` reports it: one shell, one host. */
  function machine() {
    useWorkspace.setState({
      connections: {
        shells: [
          {
            id: "zsh",
            name: "zsh",
            program: "/bin/zsh",
            args: ["-l"],
            env: [],
            cwd: null,
            integration: { level: "observed", note: "Everything a Block is made of." },
          },
        ],
        ssh_hosts: [
          {
            alias: "prod",
            hostname: "10.0.0.4",
            user: "deploy",
            port: 22,
            identity_file: null,
            proxy_jump: null,
            proxy_command: null,
            forward_agent: null,
            request_tty: null,
            source_file: "~/.ssh/config",
            is_pattern: false,
          },
        ],
        ssh_warnings: [],
        multiplexers: [],
        wsl: [],
        tmux_control_mode: { level: "unknown" },
      },
      layouts: { configurations: [], unreadable: [] },
    });
  }

  it("a_host_named_in_settings_is_in_the_switcher_without_a_restart", async () => {
    backend();
    machine();

    const settings = await section("hosts");
    await waitFor(() => expect(settings.container.textContent).toContain("prod"));

    // Named through the shipped form, not by writing to the store: the claim is about
    // the list both surfaces read, and a state poke would prove nothing about it.
    const row = [...settings.container.querySelectorAll('[data-testid="connection-row"]')].find((r) =>
      r.textContent?.includes("prod"),
    )!;
    fireEvent.click([...row.querySelectorAll("button")].find((b) => b.textContent === "name")!);
    await waitFor(() => settings.getByLabelText("Connection name"));
    fireEvent.change(settings.getByLabelText("Connection name"), {
      target: { value: "Production (eu-west)" },
    });
    fireEvent.click(settings.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(settings.container.textContent).toContain("Production (eu-west)"),
    );

    // The switcher, mounted fresh — which is what "without a restart" means from the
    // overlay's side: it asks the same command and there is one answer.
    cleanup();
    const overlay = render(<ConnectionsPanel />);
    await waitFor(() => expect(overlay.container.textContent).toContain("Production (eu-west)"));
    // And it is the switcher: no division statement, because the sentence points at
    // the overlay and a panel telling you about itself is a sentence nobody needs.
    expect(overlay.queryByTestId("hosts-division")).toBeNull();
  });

  it("states_the_division_in_the_tab_and_names_the_chord_that_opens_the_switcher", async () => {
    backend();
    machine();

    const view = await section("hosts");
    const division = view.getByTestId("hosts-division");

    expect(division.textContent).toContain("This is the editor.");
    // The user's own binding, printed by `Shortcut` rather than written as a literal — a
    // rebound ⇧⌘O prints as whatever it was rebound to. Read back out of the keymap for
    // the same reason: a literal here would also be a claim about which platform's
    // modifier names get drawn, which is not what this test is about.
    const chord = view.container.querySelector("[data-testid='hosts-division'] kbd");
    expect(chord?.textContent).toBe(keymapFor({}).keysFor("connections.open"));
  });

  it("gets_out_of_the_way_of_a_pane_it_opened_from_settings", async () => {
    // Settings is a modal dialog over the workspace, so a connection opened from the tab
    // lands behind the thing that opened it. The overlay deliberately does not do this:
    // it is where somebody opens several panes in a row.
    backend();
    machine();

    const view = await section("hosts");
    await waitFor(() => expect(view.container.textContent).toContain("zsh"));
    const row = [...view.container.querySelectorAll('[data-testid="connection-row"]')].find((r) =>
      r.textContent?.includes("/bin/zsh"),
    )!;

    fireEvent.click(openControl(row));

    await waitFor(() => expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(1));
    // The Terminal surface, because the pane it opened is on it. Settings is a surface
    // since phase 2b, so "gets out of the way" is a move rather than a dismissal.
    expect(useWorkspace.getState().surface).toBe("terminal");
  });

  it("keeps_the_switcher_open_when_a_connection_opens_from_it", async () => {
    backend();
    machine();
    useWorkspace.setState({ surface: "terminal", connectionsOpen: true });

    const view = render(<ConnectionsPanel />);
    await waitFor(() => expect(view.container.textContent).toContain("zsh"));
    const row = [...view.container.querySelectorAll('[data-testid="connection-row"]')].find((r) =>
      r.textContent?.includes("/bin/zsh"),
    )!;

    fireEvent.click(openControl(row));

    await waitFor(() => expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(1));
    expect(useWorkspace.getState().connectionsOpen).toBe(true);
  });

  it("stays_on_settings_when_the_connection_did_not_open", async () => {
    // A refusal is answered with a notice and no pane. Leaving Settings over it would
    // take away the surface holding the explanation, so the count is compared rather
    // than the call trusted.
    backend();
    machine();
    vi.mocked(api.connectionLaunchSpec).mockRejectedValue({
      code: "session_error",
      message: "no shell profile named zsh",
    });

    const view = await section("hosts");
    await waitFor(() => expect(view.container.textContent).toContain("zsh"));
    const row = [...view.container.querySelectorAll('[data-testid="connection-row"]')].find((r) =>
      r.textContent?.includes("/bin/zsh"),
    )!;

    fireEvent.click(openControl(row));

    await waitFor(() =>
      expect(useWorkspace.getState().notices.at(-1)).toContain("no shell profile named zsh"),
    );
    expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(0);
    expect(useWorkspace.getState().surface).toBe("settings");
  });
});
