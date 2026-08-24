/**
 * @vitest-environment jsdom
 *
 * The update check's consent switch and Check-now button, in Settings → About.
 *
 * Spec 30.1. The gate itself is Rust — `update::check` reads the stored consent
 * before any socket opens, and `crates/tervin-app/tests/update_check.rs` counts
 * connections against a real listener to prove the off state opens none — so what is
 * held here is the half a component can get wrong on its own:
 *
 * - The switch ships **off**, and arriving at the section stores nothing. "Off" and
 *   "never asked" stay distinguishable in the database, exactly as the Touch ID
 *   switch keeps them.
 * - It writes the key the Rust gate reads, as a literal, because there is no shared
 *   source for a settings key across the two languages.
 * - Check now is disabled until the switch is on — with the reason in its title, not
 *   silently — and pressing it never happens as a side effect of consenting.
 * - What a check shows is the Rust side's own sentence and route commands, verbatim;
 *   and a failed check shows the failure, never anything that reads as up to date.
 *
 * The sentences themselves — both versions named, the route named or admitted
 * unknown — are composed and tested in Rust, which is why nothing here asserts on
 * their wording beyond printing what arrived.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { SettingsPanel } from "./SettingsPanel";

/** What the Rust side answers when a newer release exists and the route is unknown. */
const REPORT: api.UpdateReport = {
  current: "0.1.0",
  latest: "0.2.0",
  newer: true,
  sentence:
    "v0.2.0 is available, you run v0.1.0. Tervin cannot tell how this copy was " +
    "installed, so every route is listed: the curl installer, `brew upgrade tervin` " +
    "if it came through Homebrew, or download the new .dmg from the releases page.",
  upgrade_commands: [
    "curl -fsSL https://raw.githubusercontent.com/QuintinBotes/tervin/main/packaging/install.sh | sh",
    "brew upgrade tervin",
    "Download the new .dmg: https://github.com/QuintinBotes/tervin/releases/latest",
  ],
};

/** Every `settings_set` the panel made, in order. */
let saved: [string, string][] = [];

beforeEach(() => {
  saved = [];
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE },
    environment: { version: "0.1.0", home: "/Users/dev" } as api.ShellEnvironment,
  });
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openAbout() {
  const view = render(<SettingsPanel />);
  fireEvent.click(view.getByTestId("settings-nav-about"));
  await view.findByTestId("about-updates-consent");
  return view;
}

describe("the update check in Settings › About", () => {
  it("ships_off_and_a_press_on_arrival_can_ask_nothing", async () => {
    const spy = vi.spyOn(api, "updateCheck").mockResolvedValue(REPORT);
    const view = await openAbout();

    const box = view.getByTestId("about-updates-consent") as HTMLInputElement;
    expect(box.checked).toBe(false);

    // Disabled rather than failing on press, and never silently: the title carries
    // the reason, which is what keeps this side of the "no silent disabled controls"
    // rule while the Rust side keeps the actual gate.
    const button = view.getByTestId("about-check-now") as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    expect(button.title).toContain("nothing is asked of GitHub");
    fireEvent.click(button);
    expect(spy).not.toHaveBeenCalled();

    // Arriving at the section read the setting and wrote nothing — a default row
    // written on first read would collapse "never asked" into "chose off".
    await waitFor(() => expect(api.settingsGet).toHaveBeenCalledWith(api.UPDATE_CHECK_KEY));
    expect(saved).toEqual([]);
  });

  it("stores_consent_under_the_key_the_rust_gate_reads_and_runs_no_check_for_it", async () => {
    const spy = vi.spyOn(api, "updateCheck").mockResolvedValue(REPORT);
    const view = await openAbout();

    fireEvent.click(view.getByTestId("about-updates-consent"));
    await waitFor(() => expect(saved).toEqual([[api.UPDATE_CHECK_KEY, "true"]]));
    // The literal, not only the constant: this is the half of the cross-language pair
    // that lives here, and `update::CONSENT_KEY` is the half in Rust, pinned by
    // `the_consent_key_is_the_literal_the_settings_toggle_writes`.
    expect(api.UPDATE_CHECK_KEY).toBe("updates.check");

    // Consenting to a capability and exercising it are two decisions. A check that
    // ran here would make the switch a request button wearing a switch's label.
    expect(spy).not.toHaveBeenCalled();

    fireEvent.click(view.getByTestId("about-updates-consent"));
    await waitFor(() => expect(saved.at(-1)).toEqual([api.UPDATE_CHECK_KEY, "false"]));
  });

  it("prints_the_rust_sides_sentence_and_route_commands_verbatim", async () => {
    vi.spyOn(api, "settingsGet").mockResolvedValue("true");
    vi.spyOn(api, "updateCheck").mockResolvedValue(REPORT);
    const view = await openAbout();

    fireEvent.click(view.getByTestId("about-check-now"));
    const result = await view.findByTestId("about-update-result");
    expect(result.textContent).toBe(REPORT.sentence);

    const routes = view.getAllByTestId("about-update-route").map((el) => el.textContent);
    expect(routes).toEqual(REPORT.upgrade_commands);
  });

  it("shows_a_failed_check_as_a_failure_and_never_as_up_to_date", async () => {
    vi.spyOn(api, "settingsGet").mockResolvedValue("true");
    vi.spyOn(api, "updateCheck").mockRejectedValue({
      code: "update_check",
      message:
        "GitHub's answer could not be read, so whether a newer release exists is " +
        "unknown: the reply carries no tag_name",
    });
    const view = await openAbout();

    fireEvent.click(view.getByTestId("about-check-now"));
    const failed = await view.findByTestId("about-update-failed");
    // The Rust sentence verbatim — it says what is unknown, which is the entire
    // difference between a failed check and a claim of being current.
    expect(failed.textContent).toContain("unknown");
    expect(view.queryByTestId("about-update-result")).toBeNull();
  });

  it("names_the_version_this_build_runs_without_any_check", async () => {
    const view = await openAbout();
    // Half of what a check would compare, visible before — and without — consenting:
    // a user deciding whether to allow the check deserves to know what they run first.
    expect(view.getByTestId("about-version").textContent).toBe("Version 0.1.0");
  });
});
