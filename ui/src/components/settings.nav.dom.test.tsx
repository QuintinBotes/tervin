/**
 * @vitest-environment jsdom
 *
 * The settings rail: five pages, twelve sections, and nothing that stopped being reachable.
 *
 * The rail was eleven flat rows named after the subsystem each configures, then eleven
 * rows under five headings naming the question that brought somebody here. The second
 * arrangement fixed the reading and not the length — sixteen rows deep, five of them
 * furniture nothing could be reached through — so the headings became the rail. Five rows,
 * each a real destination, and the seven sections that were rail rows of their own now
 * open inside the page they belong to.
 *
 * A rearrangement can quietly get three things wrong, and this file is the three:
 *
 * - **A section can fall out of the panel.** Every section is drawn either as a page or as
 *   a group inside one, and one that is neither exists, has a header, and is reachable by
 *   nothing. `Record<Section, Page>` is a compile error for a section added without a
 *   page; it says nothing about a page id going stale, which is the same outcome. So the
 *   census is taken against the section table read out of the source rather than against a
 *   list written here that would fall behind it in the same way.
 * - **A page can end up over the wrong sections.** There is real containment now — a
 *   group is drawn inside the page's own column — but "inside" is still only document
 *   order to a scan, so what is checked is which page each section appears under.
 * - **A group can become a control that reveals nothing.** The whole claim of the
 *   arrangement is that pressing the row opens the section, so every one of the seven is
 *   pressed and the section under it is read back by its own header.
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
import { SettingsSurface } from "./SettingsPanel";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The panel's source, so the claims below are about what ships rather than about a copy. */
function source(): string {
  return readFileSync(join(SRC, "components/SettingsPanel.tsx"), "utf8");
}

/**
 * Every section id the panel declares, read off `SECTIONS`.
 *
 * The same table `design/columns.test.ts` reads to measure the rail's names, found the
 * same way. Read rather than written out here because a list written here is a second copy
 * of the vocabulary, and a second copy is what lets a section be added, forgotten by the
 * panel, and still reported as covered.
 */
function declaredSections(): string[] {
  const table = /const SECTIONS: \[Section, string\]\[\] = \[([\s\S]*?)\n\];/.exec(source());
  expect(table, "SettingsPanel no longer declares a SECTIONS table").not.toBeNull();
  const ids = [...table![1]!.matchAll(/\["([a-z]+)", "[^"]+"\]/g)].map(([, id]) => id!);
  expect(ids.length, "SettingsPanel's SECTIONS table was not readable").toBeGreaterThan(5);
  return ids;
}

/** Every page the rail draws, in document order, which for a rail is reading order. */
function railPages(view: ReturnType<typeof render>): string[] {
  const rail = view.getByTestId("settings-surface").querySelector("nav")!;
  return [...rail.querySelectorAll<HTMLElement>("[data-testid^='settings-nav-']")].map((el) =>
    el.getAttribute("data-testid")!.slice("settings-nav-".length),
  );
}

/**
 * Which sections each page files under it, taken from the pages themselves.
 *
 * Walked rather than declared, because a map written here would be the second copy of the
 * arrangement and the one thing every assertion below rests on. The one place it *is*
 * written twice is the equality in `files_every_section_…`, deliberately.
 */
function groupsByPage(view: ReturnType<typeof render>): Record<string, string[]> {
  const dialog = view.getByTestId("settings-surface");
  const under: Record<string, string[]> = {};
  for (const page of railPages(view)) {
    fireEvent.click(view.getByTestId(`settings-nav-${page}`));
    under[page] = [
      ...dialog.querySelectorAll<HTMLElement>("[data-testid^='settings-group-']"),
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

describe("the settings rail, five pages over twelve sections", () => {
  it("draws_a_rail_of_pages_that_is_shorter_than_the_sections_it_covers", () => {
    const view = render(<SettingsSurface />);
    const pages = railPages(view);

    // The arrangement itself, written out. This is the one place it is stated twice on
    // purpose: everything else here is derived from the component, so a rail silently
    // gaining or losing a row would pass every census below it. Changing the rail is a
    // decision about the interface and has to be made here as well as there.
    expect(pages).toEqual(["appearance", "ledger", "agents", "bridge", "about"]);

    // Strictly fewer rows than sections, which is what makes this a grouping rather than
    // a rename, and no row drawn twice — two rows for one page would be two rows carrying
    // `aria-selected`.
    expect(pages.length).toBeLessThan(declaredSections().length);
    expect(new Set(pages).size, "a page is drawn in the rail more than once").toBe(pages.length);

    // Every page is a section as well, and opens on it. That is the property the type
    // `Page = Extract<Section, …>` states and the reason the rail needs no labels of its
    // own: a page's name is the name of the section it opens on.
    for (const page of pages) expect(declaredSections()).toContain(page);
  });

  it("reaches_every_declared_section_from_the_rail_in_at_most_two_presses", () => {
    const view = render(<SettingsSurface />);
    const dialog = view.getByTestId("settings-surface");
    const pages = railPages(view);
    const under = groupsByPage(view);

    // The whole point of the rearrangement is that nothing became unreachable, so this is
    // asserted over the sections the panel actually declares rather than over a sample.
    for (const id of declaredSections()) {
      if (pages.includes(id)) {
        // A page. One press, and the section's own header names it.
        const row = view.getByTestId(`settings-nav-${id}`);
        fireEvent.click(row);
        expect(row.getAttribute("aria-selected"), `${id} does not open when pressed`).toBe(
          "true",
        );
        expect(dialog.querySelector(".surface-title")!.textContent).toBe(row.textContent);
        continue;
      }

      // A group. Two presses: the page it is filed under, then the row that opens it.
      const page = pages.find((p) => under[p]!.includes(id));
      expect(page, `${id} is drawn under no page and is reachable by nothing`).toBeDefined();
      fireEvent.click(view.getByTestId(`settings-nav-${page}`));

      const row = view.getByTestId(`settings-nav-${id}`);
      fireEvent.click(row);
      // `aria-expanded` is what a screen reader is told, and a row that revealed a section
      // without announcing it would pass the next assertion while saying nothing.
      expect(row.getAttribute("aria-expanded"), `${id} is not drawn as a disclosure`).toBe(
        "true",
      );
      // And there is something behind it. The body is what `aria-controls` points at, so
      // an empty one would be a control that announces a section and reveals none.
      const body = dialog.querySelector(`#${row.getAttribute("aria-controls")}`);
      expect(body, `${id} announces a body that is not in the document`).not.toBeNull();
      expect(body!.textContent!.length, `${id} opened onto nothing`).toBeGreaterThan(0);
    }
  });

  it("files_every_section_that_is_not_a_page_under_exactly_one_page", () => {
    const view = render(<SettingsSurface />);
    const pages = railPages(view);
    const under = groupsByPage(view);

    // The arrangement, stated here as well as in the component for the reason the rail's
    // own order is: moving a section between pages is a decision about where a reader will
    // look for it, and a decision made in one place is one nothing records.
    expect(under).toEqual({
      appearance: ["keys", "shell", "terminals"],
      ledger: [],
      agents: ["triggers", "rules"],
      bridge: ["hosts"],
      about: ["macos"],
    });

    // The census: every declared section is either a page or filed under exactly one, and
    // no section is drawn under two pages.
    const filed = Object.values(under).flat();
    expect(new Set(filed).size, "a section is filed under more than one page").toBe(filed.length);
    expect([...pages, ...filed].sort()).toEqual(declaredSections().slice().sort());
  });

  it("opens_one_group_at_a_time_so_a_page_is_never_two_sections_deep", () => {
    const view = render(<SettingsSurface />);

    // Appearance is the page with three groups, which makes it the one where a second open
    // section would put the thing you just pressed below the first one's table.
    fireEvent.click(view.getByTestId("settings-nav-appearance"));
    fireEvent.click(view.getByTestId("settings-nav-terminals"));
    expect(view.getByTestId("settings-nav-terminals").getAttribute("aria-expanded")).toBe("true");

    fireEvent.click(view.getByTestId("settings-nav-keys"));
    expect(view.getByTestId("settings-nav-keys").getAttribute("aria-expanded")).toBe("true");
    expect(view.getByTestId("settings-nav-terminals").getAttribute("aria-expanded")).toBe(
      "false",
    );

    // And pressing the open one again shuts it, which is what makes it a disclosure rather
    // than a second rail: there is a way back to the page you came for.
    fireEvent.click(view.getByTestId("settings-nav-keys"));
    expect(view.getByTestId("settings-nav-keys").getAttribute("aria-expanded")).toBe("false");
  });

  it("names_each_group_control_after_its_section_rather_than_after_the_state", () => {
    const view = render(<SettingsSurface />);
    fireEvent.click(view.getByTestId("settings-nav-appearance"));

    const row = view.getByTestId("settings-nav-terminals");
    // The visible word is what the control does; the accessible name carries the section
    // after it, so a rotor listing three of these does not read "Show, Show, Show". Visible
    // text first, which is what a voice-control user says.
    expect(row.textContent).toBe("Show");
    expect(row.getAttribute("aria-label")).toBe("Show Terminal profiles");
    expect(row.getAttribute("aria-controls")).toBe("settings-group-body-terminals");

    fireEvent.click(row);
    expect(row.textContent).toBe("Hide");
    expect(row.getAttribute("aria-label")).toBe("Hide Terminal profiles");
    // The body the row claims to control is really there, which is the half `aria-controls`
    // cannot state on its own.
    expect(view.getByTestId("settings-surface").querySelector("#settings-group-body-terminals"))
      .not.toBeNull();
  });

  it("keeps_the_full_name_of_a_section_that_stopped_being_a_rail_row", () => {
    // The move most likely to strand somebody: a reader who used "Terminal profiles" has to
    // find it, and what they know is the name. Not "Profiles" — the Agents section has
    // profiles of its own that mean something else entirely.
    const view = render(<SettingsSurface />);
    fireEvent.click(view.getByTestId("settings-nav-appearance"));
    expect(view.getByTestId("settings-group-terminals").textContent).toContain(
      "Terminal profiles",
    );
    // And the sentence that used to sit under its title is on the row, before the press
    // rather than after it.
    expect(view.getByTestId("settings-group-terminals").textContent).toContain(
      "A saved way to open a terminal",
    );
  });
});
