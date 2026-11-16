/**
 * @vitest-environment jsdom
 *
 * Settings, Model providers: one row per provider the host returned, each naming the
 * runtimes it serves, a pill that is a record and never an activity, and a button only where
 * the host said there is something to test (spec 009, US1).
 *
 * The rows are the host's wire shape, written out: what is under test is the panel's reading
 * of them, and `providers.rs`'s own tests hold how they are composed.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import * as api from "../../lib/api";
import { ProvidersPanel } from "./providers";
import { SettingsSurface } from "./SettingsSurface";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function row(provider: api.ProviderId, over: Partial<api.ProviderRow> = {}): api.ProviderRow {
  return {
    provider,
    name: provider,
    runtimes: [`${provider}-runtime`],
    variable: null,
    cli: null,
    tests: [],
    endpoints: [],
    ...over,
  };
}

/** The five rows as `providers_status` returns them before anything has been pressed. */
function status(): api.ProvidersStatus {
  return {
    rows: [
      row("anthropic", {
        name: "Anthropic",
        runtimes: ["claude-code", "claude-code-acp"],
        variable: { name: "ANTHROPIC_API_KEY", set: true, named_by: [] },
        cli: { binary: "claude", located: { kind: "on_path", value: "/usr/local/bin/claude" } },
        tests: [
          { kind: "request", host: "api.anthropic.com", path: "/v1/models", variable: "ANTHROPIC_API_KEY" },
          { kind: "cli", command: "claude auth status --json" },
        ],
      }),
      row("openai", {
        name: "OpenAI",
        runtimes: ["codex"],
        variable: { name: "OPENAI_API_KEY", set: false, named_by: [] },
        cli: { binary: "codex", located: { kind: "not_installed" } },
        tests: [{ kind: "request", host: "api.openai.com", path: "/v1/models", variable: "OPENAI_API_KEY" }],
      }),
      row("google", {
        name: "Google",
        runtimes: ["gemini", "gemini-acp"],
        variable: { name: "GEMINI_API_KEY", set: false, named_by: [] },
        cli: { binary: "gemini", located: { kind: "not_installed" } },
        tests: [
          {
            kind: "request",
            host: "generativelanguage.googleapis.com",
            path: "/v1beta/models",
            variable: "GEMINI_API_KEY",
          },
        ],
      }),
      // Before spec 003 registers `muse`, nothing serves Meta, and the CLI was not looked for.
      row("meta", {
        name: "Meta",
        runtimes: [],
        variable: { name: "META_API_KEY", set: false, named_by: [] },
        cli: { binary: "muse", located: null },
      }),
      row("local", { name: "Local", runtimes: ["local-1234", "local-11434"] }),
    ],
    own_configuration: ["Aider", "OpenCode", "Cursor Agent", "GitHub Copilot"],
    discovered_at: null,
  };
}

function draw(over: { status?: api.ProvidersStatus; onTest?: (p: api.ProviderId, a: api.TestAction) => void } = {}) {
  return render(
    <ProvidersPanel
      status={over.status ?? status()}
      results={{}}
      discoveredAt={null}
      onTest={over.onTest ?? (() => {})}
    />,
  );
}

describe("the Model providers panel", () => {
  it("the_five_rows_are_drawn_in_the_order_the_host_returned_and_each_names_its_runtimes", () => {
    const given = status();
    // Reversed, so a panel that sorted or kept a list of its own would draw them differently.
    given.rows.reverse();
    draw({ status: given });
    const drawn = screen.getAllByTestId(/^provider-row-/).map((el) => el.getAttribute("data-testid"));
    expect(drawn).toEqual(given.rows.map((r) => `provider-row-${r.provider}`));
    for (const r of given.rows) {
      const runtimes = within(screen.getByTestId(`provider-row-${r.provider}`)).getByTestId("provider-runtimes");
      for (const id of r.runtimes) expect(runtimes.textContent).toContain(id);
    }
  });

  it("agents_that_choose_their_own_provider_are_named_under_the_rows_and_inside_none", () => {
    draw();
    const line = screen.getByTestId("providers-own-configuration");
    expect(line.textContent).toBe(
      "Aider, OpenCode, Cursor Agent, GitHub Copilot: provider chosen in their own configuration; " +
        "Tervin does not read it.",
    );
    for (const r of screen.getAllByTestId(/^provider-row-/)) {
      expect(r.textContent).not.toMatch(/Aider|OpenCode|Cursor Agent|Copilot/);
    }
  });

  it("a_provider_with_no_registered_runtime_says_so_in_its_sub", () => {
    draw();
    const meta = within(screen.getByTestId("provider-row-meta")).getByTestId("provider-runtimes");
    expect(meta.textContent).toBe("No runtime registered in this build is served by Meta.");
  });

  it("no_pill_carries_a_glow_or_an_animation_class", () => {
    draw();
    const pills = document.querySelectorAll(".glow-pill");
    expect(pills.length).toBe(5);
    for (const pill of pills) {
      expect(pill.hasAttribute("data-live")).toBe(false);
      expect(pill.className).not.toMatch(/is-(running|waiting|executing)/);
    }
  });

  it("the_test_button_is_absent_and_not_disabled_where_the_row_has_nothing_to_test", () => {
    draw();
    for (const id of ["meta", "local"]) {
      const r = screen.getByTestId(`provider-row-${id}`);
      expect(within(r).queryAllByRole("button")).toEqual([]);
    }
    // Every button that is drawn can be pressed.
    for (const button of screen.getAllByRole("button")) {
      expect((button as HTMLButtonElement).disabled).toBe(false);
    }
  });

  it("a_row_offering_both_tests_draws_one_button_per_plan_and_each_sends_its_own_action", () => {
    const onTest = vi.fn();
    draw({ onTest });
    const anthropic = within(screen.getByTestId("provider-row-anthropic"));
    const buttons = anthropic.getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual([
      "Test: GET api.anthropic.com/v1/models with ANTHROPIC_API_KEY",
      "Test: claude auth status --json",
    ]);
    fireEvent.click(buttons[0]!);
    fireEvent.click(buttons[1]!);
    expect(onTest.mock.calls).toEqual([
      ["anthropic", "request"],
      ["anthropic", "cli_status"],
    ]);
  });
});

describe("Settings, Model providers, drawn from the host", () => {
  it("model_providers_draws_rows_and_no_longer_an_absence", async () => {
    const asked = vi.spyOn(api, "providersStatus").mockResolvedValue(status());
    render(<SettingsSurface />);
    fireEvent.click(screen.getByTestId("settings-nav-providers"));
    await waitFor(() => expect(screen.getAllByTestId(/^provider-row-/)).toHaveLength(5));
    expect(asked).toHaveBeenCalled();
    expect(document.querySelector(".glow-empty")).toBeNull();
    expect(screen.queryByText(/not built in this tree/)).toBeNull();
  });

  it("a_provider_row_says_not_tested_until_a_reply_arrived", async () => {
    vi.spyOn(api, "providersStatus").mockResolvedValue(status());
    render(<SettingsSurface />);
    fireEvent.click(screen.getByTestId("settings-nav-providers"));
    await waitFor(() => expect(screen.getAllByTestId(/^provider-row-/)).toHaveLength(5));
    // A set variable and an installed CLI on the Anthropic row earn nothing on their own.
    for (const id of ["anthropic", "openai", "google", "meta"]) {
      const pill = screen.getByTestId(`provider-row-${id}`).querySelector(".glow-pill");
      expect(pill?.textContent, id).toBe("Not tested");
    }
  });
});

describe("a press, and what it says afterwards", () => {
  async function open() {
    render(<SettingsSurface />);
    fireEvent.click(screen.getByTestId("settings-nav-providers"));
    await waitFor(() => expect(screen.getAllByTestId(/^provider-row-/)).toHaveLength(5));
  }

  function answered(over: Partial<api.TestResult> = {}): api.TestResult {
    return {
      kind: "request",
      outcome: "answered",
      models: 6,
      more: false,
      reason: null,
      from: "tervin",
      checked_at: "2026-11-16T09:41:07.123Z",
      ...over,
    };
  }

  it("the_test_button_names_the_host_and_the_variable_before_anything_is_sent", async () => {
    vi.spyOn(api, "providersStatus").mockResolvedValue(status());
    const press = vi.spyOn(api, "providerTest").mockResolvedValue(answered());
    await open();
    expect(screen.getByTestId("provider-test-anthropic-request").textContent).toBe(
      "Test: GET api.anthropic.com/v1/models with ANTHROPIC_API_KEY",
    );
    expect(screen.getByTestId("provider-test-openai-request").textContent).toBe(
      "Test: GET api.openai.com/v1/models with OPENAI_API_KEY, read from your login shell " +
        "if Tervin's environment does not have it",
    );
    expect(press).not.toHaveBeenCalled();
  });

  it("a_press_sends_one_test_for_that_provider_and_none_at_mount", async () => {
    vi.spyOn(api, "providersStatus").mockResolvedValue(status());
    const press = vi.spyOn(api, "providerTest").mockResolvedValue(answered());
    await open();
    expect(press).not.toHaveBeenCalled();
    fireEvent.click(screen.getByTestId("provider-test-openai-request"));
    await waitFor(() => expect(press).toHaveBeenCalledTimes(1));
    expect(press).toHaveBeenCalledWith("openai", "request");
  });

  it("connected_is_drawn_only_with_the_time_a_reply_arrived_in_this_window", async () => {
    vi.spyOn(api, "providersStatus").mockResolvedValue(status());
    vi.spyOn(api, "providerTest").mockResolvedValue(answered());
    await open();
    const row = () => screen.getByTestId("provider-row-anthropic");
    expect(row().querySelector(".glow-pill")?.textContent).toBe("Not tested");
    fireEvent.click(screen.getByTestId("provider-test-anthropic-request"));
    await waitFor(() => expect(row().querySelector(".glow-pill")?.textContent).toBe("Connected"));
    const sub = within(row()).getByTestId("provider-sub");
    expect(sub.textContent).toMatch(/^Reached api\.anthropic\.com, 6 models listed, \d\d:\d\d\.$/);
    expect(sub.getAttribute("title")).toBe("2026-11-16T09:41:07.123Z");
  });

  it("a_value_read_from_the_login_shell_is_said_to_be_from_there", async () => {
    vi.spyOn(api, "providersStatus").mockResolvedValue(status());
    vi.spyOn(api, "providerTest").mockResolvedValue(answered({ from: "login_shell" }));
    await open();
    fireEvent.click(screen.getByTestId("provider-test-openai-request"));
    const sub = () => within(screen.getByTestId("provider-row-openai")).getByTestId("provider-sub");
    await waitFor(() => expect(sub().textContent).toContain("The key was read from your login shell."));
  });

  it("a_cli_answer_reads_signed_in_and_never_connected", async () => {
    vi.spyOn(api, "providersStatus").mockResolvedValue(status());
    vi.spyOn(api, "providerTest").mockResolvedValue(
      answered({ kind: "cli", outcome: "signed_in", models: 0, from: null }),
    );
    await open();
    fireEvent.click(screen.getByTestId("provider-test-anthropic-cli"));
    const row = () => screen.getByTestId("provider-row-anthropic");
    await waitFor(() => expect(row().querySelector(".glow-pill")?.textContent).toBe("Signed in"));
    expect(within(row()).getByTestId("provider-sub").textContent).toMatch(
      /^claude auth status --json reports signed in, \d\d:\d\d\.$/,
    );
    expect(row().textContent).not.toMatch(/Connected|Reached/);
  });

  it("a_test_result_is_gone_when_the_panel_is_remounted_in_a_new_window", async () => {
    vi.spyOn(api, "providersStatus").mockResolvedValue(status());
    vi.spyOn(api, "providerTest").mockResolvedValue(answered());
    await open();
    fireEvent.click(screen.getByTestId("provider-test-anthropic-request"));
    const pill = () => screen.getByTestId("provider-row-anthropic").querySelector(".glow-pill")?.textContent;
    await waitFor(() => expect(pill()).toBe("Connected"));
    cleanup();
    await open();
    expect(pill()).toBe("Not tested");
  });

  it("after_variable_unset_the_cli_button_sends_the_cli_status_action", async () => {
    vi.spyOn(api, "providersStatus").mockResolvedValue(status());
    const press = vi
      .spyOn(api, "providerTest")
      .mockResolvedValueOnce(answered({ outcome: "variable_unset", models: 0, from: null }))
      .mockResolvedValueOnce(answered({ kind: "cli", outcome: "signed_in", models: 0, from: null }));
    await open();
    fireEvent.click(screen.getByTestId("provider-test-anthropic-request"));
    const sub = () => within(screen.getByTestId("provider-row-anthropic")).getByTestId("provider-sub");
    await waitFor(() => expect(sub().textContent).toContain("ANTHROPIC_API_KEY is not set in your environment"));
    fireEvent.click(screen.getByTestId("provider-test-anthropic-cli"));
    await waitFor(() => expect(press).toHaveBeenCalledTimes(2));
    expect(press.mock.calls[1]).toEqual(["anthropic", "cli_status"]);
  });
});
