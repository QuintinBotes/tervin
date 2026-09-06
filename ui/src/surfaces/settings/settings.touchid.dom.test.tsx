/**
 * @vitest-environment jsdom
 *
 * The one switch in the macOS section, and the three things it must never do.
 *
 * Slice 18.4b. Every other row in Settings › macOS states a level and carries nothing to
 * press, because the thing behind it does not exist. This row carries a real switch over
 * a real gate — `commands::resolve_request` asks for a fingerprint before it puts a High
 * or Critical approval through — so the claims worth holding on this side are about the
 * switch's behaviour rather than about its existence:
 *
 * - It is **off** on arrival, whatever the mockup draws. A biometric prompt nobody asked
 *   for is hostile, and a switch that read as on before anything was stored would be the
 *   product asking on a first launch.
 * - It writes the key the host reads. There is no shared source for a settings key across
 *   Rust and TypeScript, so `the_setting_the_panel_writes_is_the_setting_the_gate_reads`
 *   pins the other end to the same literal.
 * - It cannot be turned **on** where the machine says it cannot ask, and it can always be
 *   turned **off**. The second is the one that is easy to miss: a Mac whose biometrics
 *   stop working would otherwise take away the only control that stops every high-risk
 *   approval being refused.
 *
 * The host status is stood in for, as `settings.macos.dom.test.tsx` explains: it is the
 * one thing in a jsdom test that cannot be the real Tauri boundary, and
 * `crates/tervin-app/tests/macos_capabilities.rs` owns whether the levels are honest.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { SettingsSurface } from "./SettingsSurface";
import { TOUCH_ID_KEY } from "./macos";

/** The row as the host sends it from a Mac that reports it could ask. */
const READY: api.MacosRow = {
  id: "touch_id",
  label: "Touch ID for high-risk approvals",
  detail: "A fingerprint before a High or Critical action proceeds.",
  level: {
    level: "partial",
    note: "Off until you turn it on below — a biometric prompt nobody asked for is hostile.",
  },
};

/** The same row from a Mac that reports it cannot. */
const CANNOT_ASK: api.MacosRow = {
  ...READY,
  level: {
    level: "unsupported",
    reason:
      "This Mac reports that it cannot ask for a fingerprint: No identities are enrolled.",
  },
};

function status(row: api.MacosRow): api.MacosStatus {
  return {
    on_macos: true,
    platform: "macos",
    not_applicable: null,
    groups: [{ title: "Security and system", rows: [row] }],
  };
}

/** Every `settings_set` the panel made, in order. */
let saved: [string, string][] = [];

beforeEach(() => {
  saved = [];
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE } });
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

async function openMacos(row: api.MacosRow) {
  vi.spyOn(api, "macosStatus").mockResolvedValue(status(row));
  const view = render(<SettingsSurface />);
  // Two presses: macOS is filed under About since the rail became five pages.
  fireEvent.click(view.getByTestId("settings-nav-advanced"));
  fireEvent.click(view.getByTestId("settings-nav-macos"));
  await view.findByTestId("macos-row-touch_id");
  return view;
}

/**
 * The switch itself, and the position it is in.
 *
 * The row carries the test id and Glow's `Toggle` is the control inside it: a
 * `role="switch"` button with `aria-checked`, which is what `checked` on a replaced
 * element used to be. Every claim below is the claim it was; the element it is read off
 * has moved one level in.
 */
function box(view: ReturnType<typeof render>): HTMLButtonElement {
  return within(view.getByTestId("macos-touch-id")).getByRole("switch") as HTMLButtonElement;
}

/** Whether that switch is on. */
function on(view: ReturnType<typeof render>): boolean {
  return box(view).getAttribute("aria-checked") === "true";
}

describe("requiring Touch ID for high-risk approvals", () => {
  it("is_off_before_anybody_has_asked_for_it", async () => {
    const view = await openMacos(READY);
    
    // Nothing stored, so nothing is required. The mockup draws this row on by default and
    // that is the part of it this slice declines to build: the first high-risk approval
    // after installing Tervin must not open a biometric prompt.
    expect(on(view)).toBe(false);
    // And arriving at the section wrote nothing. A default row written on first read would
    // make "never asked" indistinguishable from "chose off" in the database.
    await waitFor(() => expect(api.settingsGet).toHaveBeenCalledWith(TOUCH_ID_KEY));
    expect(saved).toEqual([]);
  });

  it("stores_the_answer_under_the_key_the_host_reads", async () => {
    const view = await openMacos(READY);

    fireEvent.click(box(view));
    await waitFor(() => expect(saved).toEqual([[TOUCH_ID_KEY, "true"]]));
    // The literal, not only the constant: this is the half of the cross-language pair that
    // lives here, and `touch_id::SETTING_KEY` is the half that lives in Rust.
    expect(TOUCH_ID_KEY).toBe("security.touch_id_high_risk");

    fireEvent.click(box(view));
    await waitFor(() => expect(saved.at(-1)).toEqual([TOUCH_ID_KEY, "false"]));
  });

  it("shows_what_was_stored_rather_than_a_default", async () => {
    vi.spyOn(api, "settingsGet").mockResolvedValue("true");
    const view = await openMacos(READY);

        await waitFor(() => expect(on(view)).toBe(true));
  });

  it("goes_back_to_what_it_was_when_the_answer_could_not_be_stored", async () => {
    vi.spyOn(api, "settingsSet").mockRejectedValue(new Error("database is locked"));
    const view = await openMacos(READY);
    
    fireEvent.click(box(view));

    // A switch left showing "on" after the write failed would be claiming a gate that is
    // not there — which is the one direction this setting must never be wrong in. The
    // failure is said out loud rather than swallowed.
    await waitFor(() => expect(on(view)).toBe(false));
    await waitFor(() =>
      expect(
        useWorkspace.getState().notices.some((n) => n.includes("database is locked")),
      ).toBe(true),
    );
  });

  it("cannot_be_turned_on_where_the_machine_says_it_cannot_ask", async () => {
    const view = await openMacos(CANNOT_ASK);
    
    // Disabled, and never silently: the host's reason is on screen underneath, saying what
    // this Mac reported and what to do about it. Turning the gate on here would not gate a
    // High or Critical approval — it would refuse every one of them.
    expect(box(view).disabled).toBe(true);
    expect(view.getByTestId("macos-reason-touch_id").textContent).toContain(
      "No identities are enrolled",
    );
    expect(saved).toEqual([]);
  });

  it("can_always_be_turned_off_even_where_the_machine_can_no_longer_ask", async () => {
    vi.spyOn(api, "settingsGet").mockResolvedValue("true");
    const view = await openMacos(CANNOT_ASK);
        await waitFor(() => expect(on(view)).toBe(true));

    // The trap this avoids: biometrics that stop working — locked out, or a failed sensor
    // — with the setting on and the switch taken away would leave somebody unable to
    // approve anything high-risk and unable to do anything about it.
    expect(box(view).disabled).toBe(false);
    expect(view.getByTestId("macos-touch-id-stranded").textContent).toContain(
      "refused, not confirmed",
    );

    fireEvent.click(box(view));
    await waitFor(() => expect(saved).toEqual([[TOUCH_ID_KEY, "false"]]));
  });
});
