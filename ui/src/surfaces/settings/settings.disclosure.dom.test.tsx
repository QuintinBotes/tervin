/**
 * @vitest-environment jsdom
 *
 * The disclosure control in Settings: pressing it moves the level and stores it.
 *
 * `lib/disclosure.test.ts` proves what a stored row means and that a chosen level
 * survives a restart; `shell/statusbar.dom.test.tsx` proves the status bar names whatever
 * the store holds. Neither of them presses anything, so neither would notice a row of three
 * buttons wired to nothing — which is the defect `DESIGN.md` names outright, and the one
 * this file exists to keep out of the panel.
 *
 * The settings write is the only thing stubbed. Everything else is live: the real store,
 * the real panel, the real vocabulary the rail reads from.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { SettingsSurface } from "./SettingsSurface";
import {
  DEFAULT_DISCLOSURE,
  DISCLOSURE_KEY,
  DISCLOSURE_READS_TODAY,
} from "../../lib/disclosure";

/** Settings written, by key, most recent last. */
let saved: [string, string][];

beforeEach(() => {
  saved = [];
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
  });
  useWorkspace.setState({ disclosure: DEFAULT_DISCLOSURE });
});

afterEach(cleanup);

/**
 * Settings, open on Policy, where the level is drawn.
 *
 * It sat in Appearance while Settings was a rail of subsystems. The design files it under
 * Policy, which is the better reading: how much Tervin says before it acts is the same
 * question the rules under it answer from the other side.
 */
function policy() {
  const view = render(<SettingsSurface />);
  fireEvent.click(view.getByTestId("settings-nav-policy"));
  return view;
}

/** One of the three options, found by the word a reader sees on it. */
function level(view: ReturnType<typeof render>, name: string): HTMLElement {
  return view.getByRole("tab", { name });
}

describe("the disclosure control", () => {
  it("choosing_a_disclosure_level_in_settings_puts_it_in_force_and_stores_it", () => {
    const settings = policy();

    // All three offered, and the one in force says so rather than only being coloured.
    // Glow's `Segmented` writes it to `aria-selected`, which is a fact available to
    // something that cannot see the fill.
    expect(level(settings, "Standard").getAttribute("aria-selected")).toBe("true");
    expect(level(settings, "Guided").getAttribute("aria-selected")).toBe("false");
    expect(level(settings, "Expert").getAttribute("aria-selected")).toBe("false");

    fireEvent.click(level(settings, "Expert"));

    expect(useWorkspace.getState().disclosure).toBe("expert");
    expect(level(settings, "Expert").getAttribute("aria-selected")).toBe("true");
    expect(level(settings, "Standard").getAttribute("aria-selected")).toBe("false");
    // The bare word under its own key, which is what the next launch reads back.
    expect(saved.filter(([k]) => k === DISCLOSURE_KEY).at(-1)?.[1]).toBe("expert");
  });

  it("expert_does_not_claim_to_remove_a_safety_confirmation", () => {
    // The claim that matters, and the one this control is closest to making by
    // accident: 19.4 says a level that quietly disabled a check is `bypassPermissions`
    // under another name. So the panel says what Expert leaves alone, on screen, rather
    // than only in a tooltip nobody can reach by keyboard or by touch.
    useWorkspace.setState({ disclosure: "expert" });
    const settings = policy();

    expect(settings.getByText(/Safety confirmations stay/)).toBeTruthy();
    // And the panel says the level decides explanation only — not what an agent is
    // allowed to do, which is a different section answering a different question.
    expect(settings.getByText(/No level removes a safety confirmation/)).toBeTruthy();
  });

  it("the_panel_names_the_one_surface_that_reads_the_level_and_what_still_does_not", () => {
    // Exactly one surface reads the level, and everything else is identical at all
    // three. A picker that said only what Guided *means* would be describing behaviour
    // Tervin does not have, in the panel whose job is to say what it does.
    //
    // This sentence was "nothing reads the level yet" until Guided started drawing a
    // line under a Block, and it narrows again in the change that widens what reads it.
    // That is what it is for: the edit has to be deliberate, made by whoever makes the
    // old wording untrue.
    const settings = policy();
    expect(settings.getByTestId("disclosure-reads-today").textContent).toBe(
      DISCLOSURE_READS_TODAY,
    );
    expect(DISCLOSURE_READS_TODAY).toContain("One surface reads the level");
    // Both halves: what Guided adds, and what no level takes away.
    expect(DISCLOSURE_READS_TODAY).toContain("Guided");
    expect(DISCLOSURE_READS_TODAY).toContain("no level removes a safety confirmation");
  });
});
