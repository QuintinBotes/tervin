/**
 * @vitest-environment jsdom
 *
 * Settings, Notifications: the Slack column of the matrix and the delivery log (spec 015
 * US2). The desktop column is `macos.tsx`'s rows, held by `settings.notifyprogram.dom.test.tsx`
 * and `settings.macos.dom.test.tsx`. A Slack cell is a switch only where a webhook variable
 * is set; elsewhere it is a word that opens Integrations. Email is not built (owner,
 * 2026-12-10) and has no column.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import * as api from "../../lib/api";
import { NoticeOptions } from "./notices";
import { NotificationMatrix } from "./notifications";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const OFF: api.SlackCells = {
  approval: false,
  runFailed: false,
  gateRefused: false,
  threadEnd: false,
  longCommand: false,
  includeCommand: false,
};

const PREFS: api.NotificationPrefs = {
  longCommand: true,
  longCommandSecs: 30,
  approval: true,
  threadEnd: true,
  program: false,
  password: true,
  sounds: { approval: false, password: false, threadEnd: false, longCommand: false, program: false },
  dockBounce: false,
  quietHours: { on: false, from: "22:00:00", to: "07:00:00" },
};

function settings(slack: Partial<api.SlackCells> = {}): api.NotificationSettings {
  return {
    prefs: { ...PREFS, slack: { ...OFF, ...slack } },
    authorisation: "granted",
    systemNotice: null,
  };
}

function slackRow(set: boolean): api.IntegrationRow {
  return {
    kind: "slack",
    display: "Slack",
    tracker: false,
    host: null,
    host_example: null,
    hosts: ["hooks.slack.com"],
    sends: ["the event", "the Thread's title", "the Task's key", "what the request waits on", "the time"],
    variable: "SLACK_WEBHOOK_URL",
    variable_words: set ? "SLACK_WEBHOOK_URL is set" : "SLACK_WEBHOOK_URL is not set in your environment",
    variable_set: set,
    last_test: null,
    connected: false,
    note: "",
    proxy: null,
  };
}

async function open(
  over: { settings?: api.NotificationSettings; slackSet?: boolean; log?: api.Delivery[]; onOpenIntegrations?: () => void } = {},
) {
  vi.spyOn(api, "notificationSettings").mockResolvedValue(over.settings ?? settings());
  vi.spyOn(api, "integrationList").mockResolvedValue([slackRow(over.slackSet ?? true)]);
  vi.spyOn(api, "notificationList").mockResolvedValue(over.log ?? []);
  const save = vi.spyOn(api, "notificationSettingsSave");
  const view = render(<NotificationMatrix onOpenIntegrations={over.onOpenIntegrations ?? (() => {})} />);
  await view.findByTestId("slack-cell-approval");
  return { view, save };
}

describe("the Slack column", () => {
  it("the_matrix_asks_for_slack_alone", async () => {
    // Any other connector's variable could wait on a login shell of its own.
    await open();
    expect(vi.mocked(api.integrationList).mock.calls).toEqual([["slack"]]);
  });

  it("draws_six_event_rows_and_reads_each_channels_word_from_what_the_host_said", async () => {
    await open({ settings: settings({ gateRefused: true }) });
    const rows = screen.getAllByTestId(/^matrix-row-/).map((r) => r.getAttribute("data-testid"));
    expect(rows).toEqual([
      "matrix-row-approval",
      "matrix-row-runFailed",
      "matrix-row-gateRefused",
      "matrix-row-threadEnd",
      "matrix-row-longCommand",
      "matrix-row-program",
    ]);
    expect(within(screen.getByTestId("slack-cell-gateRefused")).getByRole("switch").getAttribute("aria-checked")).toBe(
      "true",
    );
    expect(within(screen.getByTestId("slack-cell-approval")).getByRole("switch").getAttribute("aria-checked")).toBe(
      "false",
    );
    // A program's text stays on this Mac: no switch, a sentence.
    const program = screen.getByTestId("slack-cell-program");
    expect(within(program).queryByRole("switch")).toBeNull();
    expect(program.textContent).toContain("stays on this Mac");
  });

  it("a_channel_with_no_connector_is_a_word_that_opens_integrations_not_a_switch", async () => {
    const opened = vi.fn();
    await open({ slackSet: false, onOpenIntegrations: opened });
    const cell = screen.getByTestId("slack-cell-approval");
    expect(within(cell).queryByRole("switch")).toBeNull();
    const word = within(cell).getByRole("button");
    expect(word.textContent).toBe("no webhook set");
    fireEvent.click(word);
    expect(opened).toHaveBeenCalled();
  });

  it("turning_a_cell_on_names_the_host_and_the_fields", async () => {
    const { save } = await open();
    save.mockResolvedValue();
    vi.mocked(api.notificationSettings).mockResolvedValue(settings({ runFailed: true }));
    fireEvent.click(within(screen.getByTestId("slack-cell-runFailed")).getByRole("switch"));
    await waitFor(() => expect(save).toHaveBeenCalledWith({ fields: { set: { slack: { runFailed: true } } } }));
    const named = await screen.findByTestId("slack-sends");
    expect(named.textContent).toContain("hooks.slack.com");
    expect(named.textContent).toContain("the Thread's title");
  });

  it("a_cell_change_from_an_old_window_never_says_command_text_is_on", async () => {
    // #1024: another window switched it off since this one read it. The host's half of the claim
    // is `command_text_for_slack_switched_off_never_comes_back_through_another_windows_notice`.
    const { save } = await open({ settings: settings({ approval: true, includeCommand: true }) });
    const text = () => within(screen.getByTestId("slack-include-command")).getByRole("switch");
    expect(text().getAttribute("aria-checked")).toBe("true");
    save.mockResolvedValue();
    vi.mocked(api.notificationSettings).mockResolvedValue(settings({ runFailed: true }));
    fireEvent.click(within(screen.getByTestId("slack-cell-runFailed")).getByRole("switch"));
    await waitFor(() => expect(text().getAttribute("aria-checked")).toBe("false"));
    expect(save.mock.calls).toEqual([[{ fields: { set: { slack: { runFailed: true } } } }]]);
  });

  it("a_change_that_was_not_saved_is_drawn_as_it_is_stored", async () => {
    const { save } = await open();
    save.mockRejectedValue(new Error("no"));
    const cell = () => within(screen.getByTestId("slack-cell-runFailed")).getByRole("switch");
    fireEvent.click(cell());
    expect(cell().getAttribute("aria-checked")).toBe("true");
    await waitFor(() => expect(cell().getAttribute("aria-checked")).toBe("false"));
  });

  it("reads_the_settings_only_once_it_would_hear_another_window_change_them", async () => {
    let listening = () => {};
    vi.spyOn(api, "on").mockImplementation(
      () => new Promise((resolve) => {
        const before = listening;
        listening = () => (before(), resolve(() => {}));
      }),
    );
    const opened = open();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(api.notificationSettings).not.toHaveBeenCalled();
    listening();
    await opened;
    expect(api.notificationSettings).toHaveBeenCalledTimes(1);
  });

  it("follows_a_notice_changed_in_another_window_or_in_the_file", async () => {
    const heard = new Map<string, (payload: unknown) => void>();
    vi.spyOn(api, "on").mockImplementation(async (event, listen) => {
      heard.set(event, listen as (payload: unknown) => void);
      return () => {};
    });
    await open({ settings: settings({ includeCommand: true }) });
    const text = () => within(screen.getByTestId("slack-include-command")).getByRole("switch");
    const says = async (on: boolean, event: string, payload: unknown) => {
      vi.mocked(api.notificationSettings).mockResolvedValue(settings({ includeCommand: on }));
      heard.get(event)!(payload);
      await waitFor(() => expect(text().getAttribute("aria-checked")).toBe(String(on)));
    };
    await says(false, api.SETTING_CHANGED_EVENT, { key: api.NOTIFICATIONS_KEY, emptiesPasteHistory: false });
    await says(true, "config://reloaded", { file: "settings", applied: true });
  });

  it("include_the_command_text_is_off_and_its_own_switch", async () => {
    await open();
    const sw = within(screen.getByTestId("slack-include-command")).getByRole("switch");
    expect(sw.getAttribute("aria-checked")).toBe("false");
  });
});

describe("the delivery log", () => {
  it("the_delivery_log_lists_channel_host_time_and_outcome_newest_first", async () => {
    const log: api.Delivery[] = [
      {
        id: 2,
        event: "run_failed",
        channel: "slack",
        destination_host: "hooks.slack.com",
        posted_at: "2026-12-17T09:42:00Z",
        outcome: "hooks.slack.com answered 404: no_service",
        ok: false,
        thread_id: null,
        task_id: null,
      },
      {
        id: 1,
        event: "approval",
        channel: "slack",
        destination_host: "hooks.slack.com",
        posted_at: "2026-12-17T09:41:00Z",
        outcome: "hooks.slack.com answered",
        ok: true,
        thread_id: null,
        task_id: null,
      },
    ];
    await open({ log });
    const rows = await screen.findAllByTestId("delivery-row");
    expect(rows).toHaveLength(2);
    expect(rows[0]!.textContent).toContain("Run failed");
    expect(rows[0]!.textContent).toContain("slack");
    expect(rows[0]!.textContent).toContain("hooks.slack.com answered 404: no_service");
    expect(rows[0]!.getAttribute("data-ok")).toBe("false");
    expect(rows[1]!.textContent).toContain("Approval requested");
    const time = new Date("2026-12-17T09:41:00Z").toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    expect(rows[1]!.textContent).toContain(time);
  });

  it("an_empty_log_says_nothing_was_sent", async () => {
    await open({ log: [] });
    expect((await screen.findByTestId("delivery-log")).textContent).toContain("Nothing has been sent");
  });
});

describe("how a macOS notice arrives", () => {
  async function options(prefs: Partial<api.NotificationPrefs> = {}) {
    const held = { ...settings(), prefs: { ...PREFS, ...prefs } };
    vi.spyOn(api, "notificationSettings").mockResolvedValue(held);
    const save = vi.spyOn(api, "notificationSettingsSave").mockResolvedValue();
    const view = render(<NoticeOptions />);
    await view.findByTestId("notice-quiet");
    return { view, save };
  }

  it("draws_every_sound_and_the_dock_bounce_off_until_one_is_switched_on", async () => {
    const { save } = await options();
    const switches = screen.getAllByRole("switch");
    expect(switches).toHaveLength(7);
    for (const one of switches) expect(one.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(within(screen.getByTestId("notice-sound-password")).getByRole("switch"));
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({ fields: { set: { sounds: { password: true } } } }),
    );
  });

  it("shows_a_length_from_the_settings_file_that_is_not_one_of_the_choices", async () => {
    await options({ longCommandSecs: 45 });
    expect(screen.getByTestId("notice-length").textContent).toContain("45 seconds");
  });

  it("saves_a_quiet_hour_when_its_field_is_left_and_never_an_incomplete_one", async () => {
    const { save } = await options({ quietHours: { ...PREFS.quietHours, on: true } });
    const from = screen.getByTestId("notice-quiet-from") as HTMLInputElement;
    expect(from.value).toBe("22:00");
    fireEvent.change(from, { target: { value: "" } });
    fireEvent.blur(from);
    expect(from.value).toBe("22:00");
    expect(save).not.toHaveBeenCalled();
    fireEvent.change(from, { target: { value: "23:30" } });
    expect(save).not.toHaveBeenCalled();
    fireEvent.blur(from);
    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({ fields: { set: { quietHours: { from: "23:30" } } } }),
    );
  });
});
