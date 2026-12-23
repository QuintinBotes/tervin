/**
 * @vitest-environment jsdom
 *
 * Settings, Advanced, Integrations (spec 015 US1 and US3): one row per connector the host
 * returned. `Connected` is drawn only from a stored observation that succeeded, with its
 * time; a failure is red with the status and the words; nothing is sent until Test
 * connection is pressed. The rows are the host's wire shape (`connect.rs`'s
 * `IntegrationRow`), written out; `crates/tervin-app/tests/connect.rs` holds how they are
 * composed.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { IntegrationsPanel } from "./integrations";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function github(over: Partial<api.IntegrationRow> = {}): api.IntegrationRow {
  return {
    kind: "github",
    display: "GitHub",
    tracker: false,
    host: null,
    host_example: null,
    hosts: ["api.github.com"],
    sends: [
      "Authorization: the token's value",
      "User-Agent: Tervin",
      "Accept: application/vnd.github+json",
      "the repository's owner and name, in the path",
    ],
    variable: "GITHUB_TOKEN",
    variable_words: "GITHUB_TOKEN is not set in your environment",
    variable_set: false,
    last_test: null,
    connected: false,
    note: "Not tested. Nothing has been sent to api.github.com.",
    proxy: null,
    ...over,
  };
}

function slack(over: Partial<api.IntegrationRow> = {}): api.IntegrationRow {
  return {
    kind: "slack",
    display: "Slack",
    tracker: false,
    host: null,
    host_example: null,
    hosts: ["hooks.slack.com"],
    sends: ["the event", "the Thread's title", "the Task's key", "what the request waits on", "the time"],
    variable: "SLACK_WEBHOOK_URL",
    variable_words: "SLACK_WEBHOOK_URL is not set in your environment",
    variable_set: false,
    last_test: null,
    connected: false,
    note: "Not tested. No post has been sent to hooks.slack.com.",
    proxy: null,
    ...over,
  };
}

/** The seven as the host lists them before anybody saved a variable. */
function trackers(over: Record<string, Partial<api.IntegrationRow>> = {}): api.IntegrationRow[] {
  return ["Jira", "Linear", "Asana", "Monday", "ClickUp", "Trello", "GitLab"].map((display) => {
    const kind = display.toLowerCase();
    const named = kind === "jira" || kind === "gitlab";
    return github({
      kind,
      display,
      tracker: true,
      host: named ? "" : null,
      host_example: named ? "gitlab.com" : null,
      hosts: named ? [] : [`api.${kind}.com`],
      sends: ["Authorization: the token"],
      variable: `${display.toUpperCase()}_TOKEN`,
      variable_words: "No variable saved",
      ...over[kind],
    });
  });
}

function mcp(files: Array<[string, string[]]>): api.ProjectInstructions {
  return {
    discovered: {
      files: [],
      mcp: files.map(([path, servers]) => ({ path, kind: "mcp_json" as api.McpConfigKind, servers, error: null })),
      truncated: false,
    },
    adoptable: [],
    project_root: "/p",
  };
}

async function open(rows: api.IntegrationRow[], instructions: api.ProjectInstructions = mcp([])) {
  vi.spyOn(api, "projectInstructions").mockResolvedValue(instructions);
  const list = vi.spyOn(api, "integrationList").mockResolvedValue(rows);
  const test = vi.spyOn(api, "integrationTest");
  const save = vi.spyOn(api, "integrationSave");
  const view = render(<IntegrationsPanel />);
  await view.findByTestId("integration-row-github");
  return { view, list, test, save };
}

describe("the Integrations rows", () => {
  it("with_the_variable_unset_the_row_says_not_set_in_your_environment_and_sends_nothing", async () => {
    const { test } = await open([github(), slack()]);
    const row = screen.getByTestId("integration-row-github");
    expect(within(row).getByTestId("integration-pill").textContent).toBe("Not tested");
    expect(row.textContent).toContain("GITHUB_TOKEN is not set in your environment");
    expect(test).not.toHaveBeenCalled();
  });

  it("after_saving_a_name_the_row_says_set_not_tested_and_names_the_host", async () => {
    const saved = github({
      variable: "MY_TOKEN",
      variable_words: "MY_TOKEN is set",
      variable_set: true,
    });
    const { save, test } = await open([github(), slack()]);
    save.mockResolvedValue(saved);
    const row = screen.getByTestId("integration-row-github");
    fireEvent.change(within(row).getByTestId("integration-variable"), { target: { value: "MY_TOKEN" } });
    fireEvent.click(within(row).getByTestId("integration-save"));
    await waitFor(() => expect(save).toHaveBeenCalledWith("github", "MY_TOKEN", null));
    await waitFor(() => expect(row.textContent).toContain("MY_TOKEN is set, not tested"));
    expect(within(row).getByTestId("integration-pill").textContent).toBe("Not tested");
    expect(within(row).getByTestId("integration-test").textContent).toContain("api.github.com");
    expect(test).not.toHaveBeenCalled();
  });

  it("connected_is_drawn_only_from_a_stored_observation_with_its_time", async () => {
    const at = "2026-12-17T09:41:00Z";
    await open([
      github({
        variable_set: true,
        variable_words: "GITHUB_TOKEN is set",
        connected: true,
        last_test: { at, words: "Reached QuintinBotes/tervin with GITHUB_TOKEN. Sends to api.github.com.", ok: true },
      }),
      // Set, but never tested: no observation, so not Connected.
      slack({ variable_set: true, variable_words: "SLACK_WEBHOOK_URL is set" }),
    ]);
    const gh = screen.getByTestId("integration-row-github");
    expect(within(gh).getByTestId("integration-pill").textContent).toBe("Connected");
    expect(gh.textContent).toContain("Reached QuintinBotes/tervin with GITHUB_TOKEN");
    const time = new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    expect(gh.textContent).toContain(time);
    expect(within(screen.getByTestId("integration-row-slack")).getByTestId("integration-pill").textContent).toBe(
      "Not tested",
    );
  });

  it("a_failure_is_red_with_the_status_and_the_words", async () => {
    await open([
      github({
        variable_set: true,
        last_test: { at: "2026-12-17T09:41:00Z", words: "api.github.com answered 401: Bad credentials", ok: false },
      }),
      slack(),
    ]);
    const row = screen.getByTestId("integration-row-github");
    const pill = within(row).getByTestId("integration-pill");
    expect(pill.textContent).toBe("Failed");
    expect(pill.getAttribute("data-tone")).toBe("bad");
    expect(row.textContent).toContain("api.github.com answered 401: Bad credentials");
  });

  it("an_edited_name_is_saved_before_it_can_be_tested", async () => {
    // Review finding 13: Test reads the saved variable, so it is not offered beside another.
    const { test } = await open([github({ variable_set: true, variable_words: "GITHUB_TOKEN is set" }), slack()]);
    const row = screen.getByTestId("integration-row-github");
    fireEvent.change(within(row).getByTestId("integration-variable"), { target: { value: "OTHER_TOKEN" } });
    expect(within(row).queryByTestId("integration-test")).toBeNull();
    expect(row.textContent).toContain("Save OTHER_TOKEN to test it");
    fireEvent.change(within(row).getByTestId("integration-variable"), { target: { value: "GITHUB_TOKEN" } });
    expect(within(row).getByTestId("integration-test")).toBeTruthy();
    expect(test).not.toHaveBeenCalled();
  });

  it("a_test_press_sends_once_and_draws_what_the_host_stored", async () => {
    const { test } = await open([github({ variable_set: true, variable_words: "GITHUB_TOKEN is set" }), slack()]);
    test.mockResolvedValue(
      github({
        variable_set: true,
        connected: true,
        last_test: { at: "2026-12-17T09:41:00Z", words: "Reached o/r with GITHUB_TOKEN. Sends to api.github.com.", ok: true },
      }),
    );
    fireEvent.click(within(screen.getByTestId("integration-row-github")).getByTestId("integration-test"));
    await waitFor(() =>
      expect(within(screen.getByTestId("integration-row-github")).getByTestId("integration-pill").textContent).toBe(
        "Connected",
      ),
    );
    expect(test).toHaveBeenCalledTimes(1);
    expect(test).toHaveBeenCalledWith("github");
  });

  it("slack_reads_no_webhook_set_until_a_name_is_saved", async () => {
    await open([github(), slack()]);
    const row = screen.getByTestId("integration-row-slack");
    expect(row.textContent).toContain("No webhook set.");
  });

  it("each_test_control_says_what_it_sends_and_where", async () => {
    await open([github({ variable_set: true }), slack({ variable_set: true })]);
    for (const [kind, host] of [
      ["github", "api.github.com"],
      ["slack", "hooks.slack.com"],
    ] as const) {
      const row = screen.getByTestId(`integration-row-${kind}`);
      expect(within(row).getByTestId("integration-test").textContent).toContain(host);
      expect(within(row).getByTestId("integration-sends").textContent).toContain(
        kind === "github" ? "Authorization: the token's value" : "the Thread's title",
      );
    }
  });

  it("a_proxy_from_the_environment_is_named_on_the_row", async () => {
    await open([github({ proxy: "HTTPS_PROXY is set; this request goes direct and not through it" }), slack()]);
    expect(screen.getByTestId("integration-row-github").textContent).toContain(
      "HTTPS_PROXY is set; this request goes direct and not through it",
    );
  });

  it("board_sync_names_all_seven_and_says_none_is_connected", async () => {
    const { test } = await open([github(), slack(), ...trackers()]);
    const row = screen.getByTestId("integration-row-board-sync");
    expect(row.textContent).toContain("Jira, Linear, Asana, Monday, ClickUp, Trello, GitLab. None connected.");
    for (const { kind } of trackers()) {
      const tracker = screen.getByTestId(`integration-row-${kind}`);
      expect(tracker.textContent).toContain("No variable saved");
      expect(within(tracker).getByTestId("integration-pill").textContent).toBe("Not tested");
      expect(within(tracker).queryByTestId("integration-test")).toBeNull();
    }
    expect(test).not.toHaveBeenCalled();
  });

  it("board_sync_names_all_seven_and_says_which_answered_and_when", async () => {
    const at = "2026-12-23T09:41:00Z";
    const ready = { variable_set: true, variable_words: "LINEAR_TOKEN is set" };
    const { test } = await open([github(), slack(), ...trackers({ linear: ready })]);
    const words = "Linear answered as Ada with LINEAR_TOKEN. Sends to api.linear.com.";
    test.mockResolvedValue(
      trackers({ linear: { ...ready, connected: true, last_test: { at, words, ok: true } } })[1]!,
    );
    const linear = screen.getByTestId("integration-row-linear");
    expect(within(linear).getByTestId("integration-test").textContent).toContain("api.linear.com");
    expect(within(linear).getByTestId("integration-sends").textContent).toContain("Authorization: the token");
    fireEvent.click(within(linear).getByTestId("integration-test"));
    const time = new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    const board = screen.getByTestId("integration-row-board-sync");
    await waitFor(() => expect(board.textContent).toContain(`Linear answered ${time}`));
    expect(board.textContent).toContain("Not connected: Jira, Asana, Monday, ClickUp, Trello, GitLab");
    expect(linear.textContent).toContain(`${words} · ${time}`);
    expect(test).toHaveBeenCalledTimes(1);
    expect(test).toHaveBeenCalledWith("linear");
  });

  it("a_refused_tracker_is_never_counted_as_connected", async () => {
    const last_test = { at: "2026-12-23T09:41:00Z", words: "api.asana.com answered 401: Not Authorized", ok: false };
    await open([github(), slack(), ...trackers({ asana: { variable_set: true, last_test } })]);
    expect(screen.getByTestId("integration-row-board-sync").textContent).toContain("None connected");
    expect(within(screen.getByTestId("integration-row-asana")).getByTestId("integration-pill").textContent).toBe("Failed");
  });

  it("a_host_the_person_names_is_saved_before_it_can_be_tested", async () => {
    const set = { variable_set: true, variable_words: "GITLAB_TOKEN is set" };
    const { save } = await open([github(), slack(), ...trackers({ gitlab: set })]);
    const row = screen.getByTestId("integration-row-gitlab");
    expect(within(row).queryByTestId("integration-test")).toBeNull();
    const field = within(row).getByLabelText("GitLab host");
    fireEvent.change(field, { target: { value: "https://gitlab.example.com/" } });
    expect(row.textContent).toContain("Save GitLab's host to test it");
    save.mockResolvedValue(
      trackers({ gitlab: { ...set, host: "gitlab.example.com", hosts: ["gitlab.example.com"] } })[6]!,
    );
    fireEvent.click(within(row).getByTestId("integration-save"));
    await waitFor(() =>
      expect(within(row).getByTestId("integration-test").textContent).toContain("gitlab.example.com"),
    );
    expect(save).toHaveBeenCalledWith("gitlab", "GITLAB_TOKEN", "https://gitlab.example.com/");
    fireEvent.change(field, { target: { value: "gitlab.com" } });
    expect(within(row).queryByTestId("integration-test")).toBeNull();
  });

  it("mcp_connectors_count_distinct_names_and_name_each_file", async () => {
    await open(
      [github(), slack()],
      mcp([
        ["/p/.mcp.json", ["filesystem", "postgres"]],
        ["/home/.claude.json", ["postgres", "fetch"]],
      ]),
    );
    const row = await screen.findByTestId("integration-row-mcp");
    await waitFor(() => expect(row.textContent).toContain("3 registered"));
    expect(row.textContent).toContain("filesystem (/p/.mcp.json)");
    expect(row.textContent).toContain("postgres (/p/.mcp.json, /home/.claude.json)");
    expect(row.textContent).toContain("fetch (/home/.claude.json)");
  });

  it("mcp_connectors_never_say_local", async () => {
    await open([github(), slack()], mcp([["/p/.mcp.json", ["filesystem"]]]));
    const row = await screen.findByTestId("integration-row-mcp");
    await waitFor(() => expect(row.textContent).toContain("1 registered"));
    expect(row.textContent!.toLowerCase()).not.toContain("local");
  });

  it("no_mcp_server_named_says_so", async () => {
    await open([github(), slack()], mcp([]));
    const row = await screen.findByTestId("integration-row-mcp");
    await waitFor(() =>
      expect(row.textContent).toContain("No MCP server is named in any config file Tervin read."),
    );
  });

  it("a_sessions_status_is_added_only_while_observed", async () => {
    const thread = (id: string, running: boolean) =>
      ({
        id,
        title: `Thread ${id}`,
        runtimeId: "claude-code",
        info: { running, metadata: { mcp_servers: [{ name: "postgres", status: "connected" }], tools: [] } },
      }) as unknown as ReturnType<typeof useWorkspace.getState>["threads"][string];
    const before = useWorkspace.getState().threads;
    useWorkspace.setState({ threads: { a: thread("a", true), b: thread("b", false) } });
    try {
      await open([github(), slack()], mcp([["/p/.mcp.json", ["postgres"]]]));
      const row = await screen.findByTestId("integration-row-mcp");
      await waitFor(() => expect(row.textContent).toContain("postgres: connected in Thread a"));
      expect(row.textContent).not.toContain("Thread b");
    } finally {
      useWorkspace.setState({ threads: before });
    }
  });
});

describe("the SCF row (spec 042)", () => {
  it("the_scf_rows_take_a_url_and_a_variable_name_and_never_a_token", async () => {
    vi.spyOn(api, "scfSettingsGet").mockResolvedValue({ url: null, token_env: null });
    const save = vi
      .spyOn(api, "scfSettingsSave")
      .mockResolvedValue({ url: "https://scf.test", token_env: "SCF_TOKEN" });
    await open([github()]);
    const row = screen.getByTestId("integration-row-scf");
    expect(row.textContent).toContain("Tervin keeps the name and reads the value when it connects.");
    // Two fields, a URL and a name: there is nowhere to put a token's value.
    expect(within(row).getAllByRole("textbox")).toHaveLength(2);
    expect(within(row).queryByLabelText(/secret|password|token value/i)).toBeNull();
    expect(row.querySelector('input[type="password"]')).toBeNull();
    fireEvent.change(within(row).getByTestId("scf-url"), { target: { value: "https://scf.test" } });
    fireEvent.click(within(row).getByTestId("scf-save"));
    await waitFor(() => expect(save).toHaveBeenCalledWith("https://scf.test", "SCF_TOKEN"));
  });

  it("the_scf_mcp_sentence_says_http_and_which_agents_get_it", async () => {
    // T019: not "stdio servers only", which stopped being true with HTTP entries (#176).
    vi.spyOn(api, "scfSettingsGet").mockResolvedValue({ url: null, token_env: null });
    await open([github()]);
    const said = screen.getByTestId("integration-row-scf").textContent;
    expect(said).toContain("speaks HTTP");
    expect(said).toContain("an ACP agent that declares support for one");
    expect(said).toContain("Saving here adds none");
    expect(said).toMatch(/mcp\.json as type http, with its url and bearerTokenEnv/);
    expect(said).not.toMatch(/stdio/);
  });

  it("a_refused_name_is_shown_as_the_host_said_it", async () => {
    vi.spyOn(api, "scfSettingsGet").mockResolvedValue({ url: null, token_env: null });
    vi.spyOn(api, "scfSettingsSave").mockRejectedValue(
      "That looks like a token, not a variable's name. Put the token in a variable in your shell's profile and name the variable here.",
    );
    await open([github()]);
    const row = screen.getByTestId("integration-row-scf");
    fireEvent.click(within(row).getByTestId("scf-save"));
    expect((await within(row).findByRole("alert")).textContent).toContain("looks like a token");
  });
});
