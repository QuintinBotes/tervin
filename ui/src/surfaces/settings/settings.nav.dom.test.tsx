/**
 * @vitest-environment jsdom
 *
 * The settings sub-nav: the design's eight sections, the ninth that keeps what does not
 * fit under them, and nothing that stopped being reachable.
 *
 * The nav was eleven flat rows named after the subsystem each configures, then eleven
 * under five headings, then five pages over twelve sections. It is the design's own list
 * now: Appearance, Model providers, Isolation defaults, Integrations, Policy, Team,
 * Notifications, Board rules, and Advanced. Five of those nine have nothing behind them in
 * this tree, and each says so on its own face.
 *
 * A rearrangement can quietly get four things wrong, and this file is the four:
 *
 * - **A section can fall out of the surface.** Every section Settings had is drawn either
 *   as one of the nine or as a group inside one, and one that is neither exists, has
 *   controls, and is reachable by nothing. The census is taken against
 *   `SETTINGS_SECTIONS` read out of the module rather than against a list written here
 *   that would fall behind it in the same way.
 * - **A section can open onto a blank.** The five the v3 build has not written must say
 *   what is absent and where the specification is, because a nav row that opens onto
 *   nothing is the silent dead end this product refuses by name.
 * - **A group can become a control that reveals nothing.** The whole claim of the
 *   arrangement is that pressing the row opens the section, so every group is pressed and
 *   what is under it is read back.
 * - **The nav can stop being reachable from the keyboard.** The arrows move, a press
 *   selects, and the current row says so with `aria-current` rather than with a colour.
 *
 * The surface is the real one and the store is the real store. Only `settingsSet` is
 * stubbed, for the reason every settings test stubs it: mounting reads and a press
 * writes, and neither belongs on a machine running a test suite.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import * as api from "../../lib/api";
import { SettingsSurface } from "./SettingsSurface";
import { SETTINGS_SECTIONS, nextSection } from "./useSettings";

/** Every section the nav draws, in document order, which for a nav is reading order. */
function navSections(view: ReturnType<typeof render>): string[] {
  const nav = view.getByTestId("settings-surface").querySelector("nav")!;
  return [...nav.querySelectorAll<HTMLElement>("[data-testid^='settings-nav-']")].map((el) =>
    el.getAttribute("data-testid")!.slice("settings-nav-".length),
  );
}

/**
 * Which sections each of the nine files under it, taken from the sections themselves.
 *
 * Walked rather than declared, because a map written here would be a second copy of the
 * arrangement and the one thing every assertion below rests on. The one place it *is*
 * written twice is the equality in `files_every_section_…`, deliberately.
 */
function groupsBySection(view: ReturnType<typeof render>): Record<string, string[]> {
  const surface = view.getByTestId("settings-surface");
  const under: Record<string, string[]> = {};
  for (const id of navSections(view)) {
    fireEvent.click(view.getByTestId(`settings-nav-${id}`));
    under[id] = [
      ...surface.querySelectorAll<HTMLElement>("[data-testid^='settings-group-']"),
    ].map((el) => el.getAttribute("data-testid")!.slice("settings-group-".length));
  }
  return under;
}

beforeEach(() => {
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the settings sub-nav, the design's eight and the ninth beside them", () => {
  it("draws_the_designs_eight_sections_in_the_designs_order_and_advanced_last", () => {
    const view = render(<SettingsSurface />);

    // The arrangement itself, written out. This is the one place it is stated twice on
    // purpose: everything else here is derived from the component, so a nav silently
    // gaining or losing a row would pass every census below it. Changing the nav is a
    // decision about the interface and has to be made here as well as there.
    expect(navSections(view)).toEqual([
      "appearance",
      "providers",
      "isolation",
      "integrations",
      "policy",
      "team",
      "notifications",
      "board",
      "advanced",
    ]);

    // And no row drawn twice: two rows for one section would be two rows carrying
    // `aria-current`.
    const ids = navSections(view);
    expect(new Set(ids).size, "a section is drawn in the nav more than once").toBe(ids.length);

    // The nav is the module's list rather than a copy of it.
    expect(ids).toEqual(SETTINGS_SECTIONS.map((s) => s.id));
  });

  it("marks_the_section_you_are_on_with_a_word_a_screen_reader_reads", () => {
    const view = render(<SettingsSurface />);
    const row = (id: string) => view.getByTestId(`settings-nav-${id}`);

    // Both, and neither is redundant. `aria-selected` is what the selection edge is drawn
    // from and what this surface's own tests read; it is not supported on a button's role
    // and assistive technology drops it. `aria-current="page"` is the half announced.
    expect(row("appearance").getAttribute("aria-current")).toBe("page");
    expect(row("policy").getAttribute("aria-current")).toBeNull();

    fireEvent.click(row("policy"));
    expect(row("policy").getAttribute("aria-current")).toBe("page");
    expect(row("appearance").getAttribute("aria-current")).toBeNull();

    const current = navSections(view).filter(
      (id) => row(id).getAttribute("aria-current") === "page",
    );
    expect(current, "the nav says you are on two sections, or on none").toEqual(["policy"]);
  });

  it("moves_the_focus_with_the_arrows_and_selects_only_when_a_row_is_pressed", () => {
    const view = render(<SettingsSurface />);
    const nav = view.getByTestId("settings-surface").querySelector("nav")!;
    const row = (id: string) => view.getByTestId(`settings-nav-${id}`);

    row("appearance").focus();
    fireEvent.keyDown(nav, { key: "ArrowDown" });
    expect(document.activeElement).toBe(row("providers"));

    // **Moving is not selecting.** Half of these sections ask the host a question when
    // they mount, so a nav that selected on focus would ask eight of them on the way past.
    expect(row("appearance").getAttribute("aria-current")).toBe("page");
    expect(row("providers").getAttribute("aria-current")).toBeNull();

    // A press is what selects, which is what Return and Space already do to a focused
    // button and is why the nav claims neither key.
    fireEvent.click(document.activeElement!);
    expect(row("providers").getAttribute("aria-current")).toBe("page");

    // The horizontal pair move the same way as the vertical one, which is the ARIA
    // practice for a list a reader can reach either way and is behaviour that was
    // written and asserted by nothing: Left and Right are the arrows a screen reader in
    // its own browse mode sends, so a nav that answered only Up and Down would be one
    // half of its readers cannot walk.
    fireEvent.keyDown(nav, { key: "ArrowRight" });
    expect(document.activeElement).toBe(row("isolation"));
    fireEvent.keyDown(nav, { key: "ArrowLeft" });
    expect(document.activeElement).toBe(row("providers"));

    // The ends, and no wrapping. A nav that wrapped would make the last row and the first
    // neighbours, which is true of a menu you cycle and false of a list you read down.
    fireEvent.keyDown(nav, { key: "End" });
    expect(document.activeElement).toBe(row("advanced"));
    fireEvent.keyDown(nav, { key: "ArrowDown" });
    expect(document.activeElement).toBe(row("advanced"));
    fireEvent.keyDown(nav, { key: "Home" });
    expect(document.activeElement).toBe(row("appearance"));
    fireEvent.keyDown(nav, { key: "ArrowUp" });
    expect(document.activeElement).toBe(row("appearance"));

    // And a key the nav does not claim is left alone, which is what keeps a keystroke
    // meant for the section beside it from being eaten by the rail.
    expect(nextSection("appearance", "a")).toBeNull();
  });

  it("reaches_every_section_from_the_nav_in_at_most_two_presses", () => {
    const view = render(<SettingsSurface />);
    const surface = view.getByTestId("settings-surface");
    const sections = navSections(view);
    const under = groupsBySection(view);

    for (const id of sections) {
      const row = view.getByTestId(`settings-nav-${id}`);
      fireEvent.click(row);
      expect(row.getAttribute("aria-selected"), `${id} does not open when pressed`).toBe("true");
      // The section's own header names it, so a press that changed nothing but the
      // highlight would fail here rather than look like a working nav.
      const name = SETTINGS_SECTIONS.find((s) => s.id === id)!.name;
      expect(surface.querySelector(".surface-title")!.textContent).toBe(name);

      // And every group it files opens from a row inside it and reveals something.
      for (const group of under[id]!) {
        const control = view.getByTestId(`settings-nav-${group}`);
        fireEvent.click(control);
        // `aria-expanded` is what a screen reader is told, and a row that revealed a
        // section without announcing it would pass the next assertion while saying
        // nothing.
        expect(control.getAttribute("aria-expanded"), `${group} is not a disclosure`).toBe(
          "true",
        );
        const body = surface.querySelector(`#${control.getAttribute("aria-controls")}`);
        expect(body, `${group} announces a body that is not in the document`).not.toBeNull();
        expect(body!.textContent!.length, `${group} opened onto nothing`).toBeGreaterThan(0);
        fireEvent.click(control);
      }
    }
  });

  it("files_every_section_that_is_not_one_of_the_nine_under_exactly_one_of_them", () => {
    const view = render(<SettingsSurface />);
    const under = groupsBySection(view);

    // The arrangement, stated here as well as in the component for the reason the nav's
    // own order is: moving a section is a decision about where a reader will look for it,
    // and a decision made in one place is one nothing records.
    expect(under).toEqual({
      appearance: ["terminals"],
      providers: [],
      isolation: [],
      integrations: [],
      policy: ["triggers"],
      team: [],
      notifications: [],
      board: [],
      // Roles leads Advanced since the `role_*` commands landed: it is the one group here
      // that is board vocabulary rather than a piece of this window's own machinery, and
      // Board rules, the section it would otherwise sit under, is one of the five this
      // tree has not built — a live control under a sentence saying the section is absent
      // is the contradiction `says_what_a_phase_will_bring` exists to keep off one screen.
      advanced: [
        "roles",
        "keys",
        "shell",
        "agents",
        "bridge",
        "hosts",
        "ledger",
        "macos",
        "about",
      ],
    });

    // Nothing Settings could do before is filed in two places, which is what makes this a
    // rearrangement rather than a second copy of a section.
    const filed = Object.values(under).flat();
    expect(new Set(filed).size, "a section is filed under more than one").toBe(filed.length);

    // And every one of the old twelve has a home: Tervin Rules is the body of Policy with
    // the disclosure level above it, Appearance is its own, and the other ten are groups.
    //
    // `roles` is the one member of this list that is not one of the twelve. It is new
    // rather than kept — the `role_*` commands gave Settings something it could not do
    // before — and it is named here instead of being filtered out, so that this stays one
    // list of what Settings holds and a section arriving unannounced still fails.
    const kept = [...filed, "appearance", "policy"].sort();
    expect(kept).toEqual(
      [
        "about",
        "agents",
        "appearance",
        "bridge",
        "hosts",
        "keys",
        "ledger",
        "macos",
        "policy",
        "roles",
        "shell",
        "terminals",
        "triggers",
      ].sort(),
    );
  });

  it("opens_one_group_at_a_time_so_a_section_is_never_two_deep", () => {
    const view = render(<SettingsSurface />);

    // Advanced is the section with eight groups, which makes it the one where a second
    // open group would put the thing you just pressed below the first one's table.
    fireEvent.click(view.getByTestId("settings-nav-advanced"));
    fireEvent.click(view.getByTestId("settings-nav-ledger"));
    expect(view.getByTestId("settings-nav-ledger").getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(view.getByTestId("settings-nav-keys"));
    expect(view.getByTestId("settings-nav-keys").getAttribute("aria-expanded")).toBe("true");
    expect(view.getByTestId("settings-nav-ledger").getAttribute("aria-expanded")).toBe("false");

    // And pressing the open one again shuts it, which is what makes it a disclosure
    // rather than a second nav: there is a way back to the section you came for.
    fireEvent.click(view.getByTestId("settings-nav-keys"));
    expect(view.getByTestId("settings-nav-keys").getAttribute("aria-expanded")).toBe("false");
  });

  it("names_each_group_control_after_its_section_rather_than_after_the_state", () => {
    const view = render(<SettingsSurface />);

    const row = view.getByTestId("settings-nav-terminals");
    // The visible word is what the control does; the accessible name carries the section
    // after it, so a rotor listing eight of these does not read "Show, Show, Show".
    // Visible text first, which is what a voice-control user says.
    expect(row.textContent).toBe("Show");
    expect(row.getAttribute("aria-label")).toBe("Show Terminal profiles");
    expect(row.getAttribute("aria-controls")).toBe("settings-group-body-terminals");

    fireEvent.click(row);
    expect(row.textContent).toBe("Hide");
    expect(row.getAttribute("aria-label")).toBe("Hide Terminal profiles");
    // The body the row claims to control is really there, which is the half
    // `aria-controls` cannot state on its own.
    expect(
      view.getByTestId("settings-surface").querySelector("#settings-group-body-terminals"),
    ).not.toBeNull();
  });

  it("keeps_the_full_name_of_a_section_that_stopped_being_a_nav_row", () => {
    // The move most likely to strand somebody: a reader who used "Terminal profiles" has
    // to find it, and what they know is the name. Not "Profiles"; the agents have
    // profiles of their own that mean something else entirely.
    const view = render(<SettingsSurface />);
    expect(view.getByTestId("settings-group-terminals").textContent).toContain(
      "Terminal profiles",
    );
    // And the sentence that used to sit under its title is on the row, before the press
    // rather than after it.
    expect(view.getByTestId("settings-group-terminals").textContent).toContain(
      "A saved way to open a terminal",
    );
  });

  it("says_what_is_absent_and_which_phase_brings_it_on_every_unbuilt_section", () => {
    const view = render(<SettingsSurface />);
    const surface = view.getByTestId("settings-surface");

    // The five, read off the module rather than listed here, so a section that gained an
    // implementation and kept its absence would fail rather than keep apologising.
    const absent = SETTINGS_SECTIONS.filter((s) => s.absence);
    expect(absent.map((s) => s.id)).toEqual([
      "providers",
      "isolation",
      "integrations",
      "team",
      "board",
    ]);

    for (const section of absent) {
      fireEvent.click(view.getByTestId(`settings-nav-${section.id}`));
      const empty = surface.querySelector(".empty");
      expect(empty, `${section.id} opens onto nothing at all`).not.toBeNull();

      // What is missing, in the section's own name, so a reader who pressed the row knows
      // this is the row they pressed rather than a failure to load.
      expect(empty!.textContent).toContain(section.name);
      expect(empty!.textContent).toContain("not built in this tree yet");

      // And the way out. There is no control, because nothing a reader can press builds a
      // settings section, so the route names the specification and says which phase.
      const route = section.absence!.route;
      expect(route.kind, `${section.id} offers a route that is not a path`).toBe("path");
      if (route.kind !== "path") continue;
      expect(empty!.textContent).toContain(route.path);
      expect(empty!.textContent).toContain(route.because);
      expect(route.because, `${section.id} does not name a phase`).toMatch(/phase \d/);

      // Nothing to press. A control on a section that does not exist is the dead end this
      // product refuses; the sentence is the whole answer.
      expect(empty!.querySelectorAll("button, input, select").length).toBe(0);
    }
  });

  it("draws_the_notification_rows_it_has_beside_the_matrix_it_does_not", () => {
    // The honest half of a half-built section: Notifications is one of the design's
    // eight, the preferences Tervin can actually post are real controls, and the matrix
    // of events by channel is not built. The absence is drawn *beside* the controls
    // rather than instead of them, and it names the phase.
    const view = render(<SettingsSurface />);
    fireEvent.click(view.getByTestId("settings-nav-notifications"));
    const surface = view.getByTestId("settings-surface");

    const empty = surface.querySelector(".empty")!;
    expect(empty.textContent).toContain("matrix is not built in this tree yet");
    expect(empty.textContent).toContain("phase 8");
    // And the section is not only the absence: the header names it, and whatever the host
    // reports is drawn above the sentence.
    expect(surface.querySelector(".surface-title")!.textContent).toBe("Notifications");
  });
});
