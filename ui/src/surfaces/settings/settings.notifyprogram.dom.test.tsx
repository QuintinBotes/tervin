/**
 * @vitest-environment jsdom
 *
 * The fourth notification switch: a program in a pane asking to notify you (spec 036 US4).
 *
 * Whether such a banner is raised is decided in Rust and held by
 * `crates/tervin-app/tests/notification_policy.rs`; what this side owns is the switch. It
 * is drawn in the off position on a fresh profile, it writes the field the host reads,
 * and where macOS has refused Tervin it sits under the sentence that says nothing will be
 * delivered. The host's answers are stood in for, as in `settings.touchid.dom.test.tsx`:
 * the Tauri boundary is the one thing jsdom cannot be.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { MacosSection } from "./macos";

const PROGRAM_ROW: api.MacosRow = {
  id: "notify_program",
  label: "A program asks to notify you",
  detail: "Off until you turn it on.",
  level: { level: "partial", note: "Nobody has observed one from the built app." },
};

const STATUS: api.MacosStatus = {
  on_macos: true,
  platform: "macos",
  not_applicable: null,
  groups: [{ title: "Notification Center", rows: [PROGRAM_ROW] }],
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

/** What the host answers for a profile that has never opened Settings. */
function fresh(authorisation: api.NotificationSettings["authorisation"]): api.NotificationSettings {
  return {
    prefs: PREFS,
    authorisation,
    systemNotice:
      authorisation === "refused"
        ? "macOS is not delivering notifications from Tervin. These switches still record what you want; nothing will appear until Tervin is switched on in System Settings › Notifications."
        : null,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function open(settings: api.NotificationSettings) {
  vi.spyOn(api, "macosStatus").mockResolvedValue(STATUS);
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "notificationSettings").mockResolvedValue(settings);
  const view = render(<MacosSection only="notifications" onOpenAppearance={() => {}} />);
  await view.findByTestId("macos-notify-notify_program");
  return view;
}

function toggle(view: ReturnType<typeof render>): HTMLButtonElement {
  return within(view.getByTestId("macos-notify-notify_program")).getByRole(
    "switch",
  ) as HTMLButtonElement;
}

describe("the switch for a program's notifications", () => {
  it("is_off_on_a_profile_that_has_never_turned_it_on", async () => {
    const view = await open(fresh("granted"));
    expect(toggle(view).getAttribute("aria-checked")).toBe("false");
  });

  it("writes_the_program_field_and_no_other", async () => {
    const save = vi
      .spyOn(api, "notificationSettingsSave")
      .mockResolvedValue();
    const view = await open(fresh("granted"));
    const stored = fresh("granted");
    vi.mocked(api.notificationSettings).mockResolvedValue({ ...stored, prefs: { ...stored.prefs, program: true } });

    fireEvent.click(toggle(view));

    await waitFor(() =>
      expect(save).toHaveBeenCalledWith({ fields: { set: { program: true } } }),
    );
    await waitFor(() => expect(toggle(view).getAttribute("aria-checked")).toBe("true"));
  });

  it("says_macos_is_not_delivering_these_where_macos_refused_tervin", async () => {
    const view = await open(fresh("refused"));
    // The same sentence the other three switches sit under, not a second mechanism.
    expect(view.getByTestId("macos-notification-notice").textContent).toContain(
      "macOS is not delivering",
    );
  });
});
