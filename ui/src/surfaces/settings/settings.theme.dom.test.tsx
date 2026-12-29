/**
 * @vitest-environment jsdom
 *
 * The Theme row, the Terminal colours row, and the sentence that says what System saw.
 *
 * This was the chrome picker's file. Spec 048 replaced the three chromes with System, Dark
 * and Light, so the claims about the three buttons, their lock while the system decided and
 * the sync switch went with them (`seen.md`, phase 6). What a rendered panel still has to
 * show is the same rule: a control is there only if it does something, and an absence is
 * stated rather than left as a gap.
 *
 * Only the settings write is stubbed. The store and the theme resolution are live.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, themeIsDark, useWorkspace } from "../../lib/store";
import { SettingsSurface } from "./SettingsSurface";
import { registerCustomPalettes } from "../../design/themes";
import { mergeLikeTheHost } from "../../settingsrows.harness";

beforeEach(() => {
  registerCustomPalettes([]);
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE },
    customPalettes: [],
    systemAppearance: "dark",
  });
  mergeLikeTheHost();
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "colorSchemeSet").mockResolvedValue(0);
});

afterEach(cleanup);

function inForce(): "dark" | "light" {
  const s = useWorkspace.getState();
  return themeIsDark(s.appearance.theme, s.systemAppearance) ? "dark" : "light";
}

describe("choosing the theme", () => {
  it("pressing_a_theme_repaints_the_workspace_and_stores_the_choice", async () => {
    const view = render(<SettingsSurface />);
    expect(inForce()).toBe("dark");

    fireEvent.click(view.getByTestId("settings-theme-light"));
    expect(inForce()).toBe("light");
    expect(view.getByTestId("settings-theme-light").getAttribute("aria-pressed")).toBe("true");
    expect(view.getByTestId("settings-theme-dark").getAttribute("aria-pressed")).toBe("false");
    await waitFor(() =>
      expect(api.settingsSet).toHaveBeenLastCalledWith(
        "appearance",
        expect.stringContaining('"theme":"light"'),
      ),
    );
  });

  it("exactly_three_themes_are_offered_and_no_chrome", () => {
    const view = render(<SettingsSurface />);
    const offered = [...view.getByTestId("settings-theme").querySelectorAll("button")].map(
      (b) => b.textContent,
    );
    expect(offered).toEqual(["System", "Dark", "Light"]);
    expect(view.container.querySelector('[data-testid^="chrome-"]')).toBeNull();
    expect(view.queryByTestId("theme-sync")).toBeNull();
  });

  it("what_the_system_was_observed_to_be_is_named_under_system", () => {
    useWorkspace.setState({ systemAppearance: "light" });
    const view = render(<SettingsSurface />);
    fireEvent.click(view.getByTestId("settings-theme-system"));
    expect(view.getByTestId("settings-theme-row").textContent).toContain(
      "The system is currently light.",
    );
    expect(inForce()).toBe("light");
  });

  it("a_host_that_cannot_be_asked_gets_a_sentence_and_system_stays_offered", () => {
    useWorkspace.setState({
      appearance: { ...DEFAULT_APPEARANCE, theme: "system" },
      systemAppearance: "unreadable",
    });
    const view = render(<SettingsSurface />);
    expect(view.getByTestId("settings-theme-row").textContent).toContain(
      "did not answer when Tervin asked for its appearance, so System is dark",
    );
    expect(inForce()).toBe("dark");
    act(() => useWorkspace.setState({ systemAppearance: "dark" }));
    expect(view.getByTestId("settings-theme-row").textContent).not.toContain("did not answer");
  });

  it("always_dark_is_a_choice_of_two_and_writes_the_record", () => {
    const view = render(<SettingsSurface />);
    const offered = [
      ...view.getByTestId("settings-terminal-colours").querySelectorAll("button"),
    ].map((b) => b.textContent);
    expect(offered).toEqual(["Follow theme", "Always dark"]);
    fireEvent.click(view.getByTestId("settings-terminal-colours-dark"));
    expect(useWorkspace.getState().appearance.terminalColours).toBe("dark");
  });

  it("the_palette_grid_does_not_claim_the_theme_decides_it", () => {
    const view = render(<SettingsSurface />);
    expect(view.getByTestId("settings-section-appearance").textContent).toContain(
      "The theme above does not change them",
    );
  });
});
