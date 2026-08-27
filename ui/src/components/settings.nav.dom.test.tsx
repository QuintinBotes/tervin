/**
 * @vitest-environment jsdom
 *
 * The settings rail's bands: every section still reachable, and read in an order.
 *
 * The rail was eleven flat rows named after the subsystem each configures, and the cost
 * of that shape is not a rendering defect — nothing was broken, and nothing here would
 * have failed. It is that a reader looking for what an agent is allowed to run has to
 * already know the answer is called "Tervin Rules". Banding the rail by the question that
 * brought somebody here is a claim about the *arrangement*, and the two things an
 * arrangement can quietly get wrong are what this file asserts:
 *
 * - **A section can fall out of the rail.** The bands are built by filtering the section
 *   table against `SECTION_GROUP`, and a section in neither is drawn nowhere — a settings
 *   page that exists, has a header, and is reachable by nothing. `Record<Section,
 *   NavGroup>` is a compile error for the case where the section is *added* without a
 *   band; it says nothing about a band id going stale, which is the same outcome. So the
 *   count is asserted against the section table read out of the source, not against a
 *   list written here that would fall behind it in the same way.
 * - **A band can end up over the wrong rows.** A heading is only grouping if the members
 *   under it are the ones it names, and "under" in a flat `.nav-col` is document order and
 *   nothing else. There is no containment to check, so what is checked is the sequence.
 *
 * The panel is the real one and the store is the real store. Only `settingsSet` is
 * stubbed, for the reason every settings test stubs it: mounting the panel reads and a
 * press writes, and neither belongs on a machine running a test suite.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import * as api from "../lib/api";
import { SettingsPanel } from "./SettingsPanel";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The panel's source, so the claims below are about what ships rather than about a copy. */
function source(): string {
  return readFileSync(join(SRC, "components/SettingsPanel.tsx"), "utf8");
}

/**
 * Every section id the panel declares, read off `SECTIONS`.
 *
 * The same table `design/columns.test.ts` reads to measure the rail's names, found the
 * same way. Read rather than written out here because a list written here is a second
 * copy of the vocabulary, and a second copy is what lets a section be added, forgotten by
 * the rail, and still reported as covered.
 */
function declaredSections(): string[] {
  const table = /const SECTIONS: \[Section, string\]\[\] = \[([\s\S]*?)\n\];/.exec(source());
  expect(table, "SettingsPanel no longer declares a SECTIONS table").not.toBeNull();
  const ids = [...table![1]!.matchAll(/\["([a-z]+)", "[^"]+"\]/g)].map(([, id]) => id!);
  expect(ids.length, "SettingsPanel's SECTIONS table was not readable").toBeGreaterThan(5);
  return ids;
}

beforeEach(() => {
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the settings rail, banded by what a reader came to change", () => {
  it("draws_every_declared_section_exactly_once_under_a_band", () => {
    const view = render(<SettingsPanel />);
    const rail = view.getByTestId("settings-dialog").querySelector("nav")!;

    // Document order, which for a rail is reading order: `querySelectorAll` returns the
    // tree in the order it is drawn, so one walk answers both "is it there" and "is it in
    // the right band".
    const rows = [...rail.querySelectorAll<HTMLElement>("[data-testid^='settings-']")]
      .map((el) => el.getAttribute("data-testid")!)
      .filter((id) => id.startsWith("settings-nav-") || id.startsWith("settings-group-"));

    const drawn = rows
      .filter((id) => id.startsWith("settings-nav-"))
      .map((id) => id.slice("settings-nav-".length));

    // Set equality, and the multiplicity matters as much as the membership: a section
    // named in two bands would be two rows for one page, and `aria-selected` would then
    // be true on both.
    expect(drawn.slice().sort()).toEqual(declaredSections().slice().sort());
    expect(new Set(drawn).size, "a section is drawn in more than one band").toBe(drawn.length);

    // Not an empty rail passing on a technicality, and not a rail of bands with nothing
    // under them: the first row is a band and there are strictly fewer bands than
    // sections, which is what makes the arrangement a grouping rather than a rename.
    const bands = rows.filter((id) => id.startsWith("settings-group-"));
    expect(rows[0], "the rail does not open with a band").toMatch(/^settings-group-/);
    expect(bands.length).toBeGreaterThan(1);
    expect(bands.length).toBeLessThan(drawn.length);
  });

  it("puts_the_sections_a_band_names_directly_under_that_band_and_no_others", () => {
    const view = render(<SettingsPanel />);
    const rail = view.getByTestId("settings-dialog").querySelector("nav")!;
    const rows = [...rail.querySelectorAll<HTMLElement>("[data-testid^='settings-']")]
      .map((el) => el.getAttribute("data-testid")!)
      .filter((id) => id.startsWith("settings-nav-") || id.startsWith("settings-group-"));

    // The rail folded back into bands, by the only thing that groups a flat list: which
    // heading each row was drawn after.
    const under: Record<string, string[]> = {};
    let band = "";
    for (const id of rows) {
      if (id.startsWith("settings-group-")) {
        band = id.slice("settings-group-".length);
        under[band] = [];
      } else under[band]!.push(id.slice("settings-nav-".length));
    }

    // The arrangement itself, written out. This is the one place it is stated twice on
    // purpose: everything else here is derived from the component, so a band silently
    // acquiring a section would pass every count above it. Moving a section between bands
    // is a decision about the interface and has to be made here as well as there.
    expect(under).toEqual({
      window: ["appearance", "keys"],
      shells: ["shell", "terminals", "hosts"],
      agents: ["agents", "bridge"],
      running: ["triggers", "rules"],
      build: ["macos", "about"],
    });

    // Every band is drawn, and none of them is empty — a heading over nothing is the
    // furniture this panel spends its time removing.
    for (const [name, members] of Object.entries(under)) {
      expect(members.length, `the ${name} band is a heading over no sections`).toBeGreaterThan(0);
    }
  });

  it("names_the_question_rather_than_repeating_the_section_under_it", () => {
    const view = render(<SettingsPanel />);
    const dialog = view.getByTestId("settings-dialog");
    const rail = dialog.querySelector("nav")!;

    const bands = [...rail.querySelectorAll<HTMLElement>("[data-testid^='settings-group-']")];
    const sections = [...rail.querySelectorAll<HTMLElement>("[data-testid^='settings-nav-']")].map(
      (el) => el.textContent!,
    );

    for (const heading of bands) {
      // A band is a heading for the rotor and not a control: pressing it reaches no
      // section, so drawing it as something pressable would be a control that does
      // nothing.
      expect(heading.tagName, `${heading.textContent} is drawn as a control`).not.toBe("BUTTON");
      expect(heading.getAttribute("role")).toBe("heading");
      // Level two, for the Deck's reason: level one belongs to whatever names the window.
      expect(heading.getAttribute("aria-level")).toBe("2");
      // The band names the question. A heading that repeats the row beneath it — "Agents"
      // over Agents and Bridge — teaches nothing and reads as a row drawn twice.
      expect(
        sections,
        `the ${heading.textContent} band is named after a section it holds`,
      ).not.toContain(heading.textContent);
    }
  });

  it("still_opens_the_section_whose_row_is_pressed_in_every_band", () => {
    const view = render(<SettingsPanel />);
    const dialog = view.getByTestId("settings-dialog");

    // The whole point of the rearrangement is that nothing became unreachable, so this is
    // asserted over the sections the rail actually draws rather than over a sample.
    for (const id of declaredSections()) {
      const row = view.getByTestId(`settings-nav-${id}`);
      fireEvent.click(row);
      expect(row.getAttribute("aria-selected"), `${id} does not open when pressed`).toBe("true");
      // And the section under it is the one that opened: the header every section draws
      // carries the row's own name as its title.
      expect(dialog.querySelector(".surface-title")!.textContent).toBe(row.textContent);
    }
  });
});
