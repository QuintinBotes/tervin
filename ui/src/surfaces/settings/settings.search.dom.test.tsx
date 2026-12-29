/**
 * @vitest-environment jsdom
 *
 * The search in Settings (#985): every row the page draws can be found, and finding one lands on it.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { SettingsSurface } from "./SettingsSurface";
import { rowsMatching, rowsOn } from "./useSettingsSearch";

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
});
beforeEach(() => {
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE }, environment: undefined, notices: [] });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const settle = () => act(() => new Promise((r) => setTimeout(r, 50)));

/** Settings with a query typed, so that every group is mounted. */
async function search(query: string) {
  const view = render(<SettingsSurface />);
  const field = view.getByTestId("settings-search");
  fireEvent.change(field, { target: { value: query } });
  await settle();
  return { view, field };
}

const results = (view: { queryAllByTestId: (id: string) => HTMLElement[] }) =>
  view.queryAllByTestId("settings-search-result");

describe("the search in Settings", () => {
  it("every_control_on_the_page_is_in_a_row_the_search_finds", async () => {
    const { view } = await search("a");
    const page = view.container.querySelector<HTMLElement>("[data-settings-page]")!;
    const controls = [
      ...page.querySelectorAll<HTMLElement>(
        'input:not([type="hidden"]):not([aria-hidden="true"]), textarea, select, [role="switch"], [role="combobox"], [data-slot="toggle-group"]',
      ),
    ];
    // The guard on the guard: a query that matched nothing would pass every line below.
    expect(controls.length).toBeGreaterThan(40);
    const rows = rowsOn(page);
    const all = new Set(rows.map((f) => f.row));
    const lost = controls
      .filter((c) => {
        const row = c.closest<HTMLElement>("[data-settings-row]");
        return !row || !all.has(row);
      })
      .map((c) => `${c.closest("[data-settings-group]")?.getAttribute("data-settings-group") ?? c.closest("section")?.getAttribute("data-testid")}: ${c.getAttribute("aria-label") ?? c.getAttribute("data-testid") ?? c.outerHTML.slice(0, 160)}`);
    expect(lost, "build the row from SettingsRow, SettingRow, Group, SwitchRow or TextField").toEqual([]);

    // And each is found by its own name.
    for (const { label, row } of rows) {
      expect(rowsMatching(rows, label).some((f) => f.row === row), label).toBe(true);
    }
  });

  it("a_word_only_an_explanation_holds_finds_its_row", async () => {
    const { view } = await search("theme");
    const page = view.container.querySelector<HTMLElement>("[data-settings-page]")!;
    const rows = rowsOn(page);
    const some = rows.find((f) => f.line.length > 30)!;
    expect(rowsMatching(rows, some.line).map((f) => f.row)).toContain(some.row);
    expect(rowsMatching(rows, "zzz no such setting")).toEqual([]);
  });

  it("lands_on_a_row_inside_a_group_that_was_closed_with_the_keyboard_alone", async () => {
    const { view, field } = await search("--help");
    expect(view.getByTestId("settings-search-count").textContent).toMatch(/setting/);
    expect(view.container.querySelector("[data-settings-page]")!.hasAttribute("hidden")).toBe(true);

    const row = results(view)[0]!;
    expect(row, "nothing found").toBeTruthy();
    fireEvent.keyDown(field, { key: "ArrowDown" });
    expect(document.activeElement).toBe(row);
    fireEvent.keyDown(row, { key: "ArrowUp" });
    expect(document.activeElement).toBe(field);
    fireEvent.keyDown(field, { key: "Enter" });
    await settle();

    expect((field as HTMLInputElement).value).toBe("");
    expect(results(view)).toEqual([]);
    const landed = document.activeElement as HTMLElement;
    expect(landed.hasAttribute("data-settings-row")).toBe(true);
    expect(landed.textContent!.toLowerCase()).toContain("--help");
    // On screen: nothing around it is hidden and its fold is open.
    expect(landed.closest("[hidden]")).toBeNull();
    expect(landed.closest("details")?.open ?? true).toBe(true);
  });

  it("says_so_when_nothing_matches_and_escape_puts_the_page_back", async () => {
    const { view, field } = await search("zzz no such setting");
    expect(view.getByTestId("settings-search-count").textContent).toContain("No setting matches");
    fireEvent.keyDown(field, { key: "Escape" });
    await waitFor(() => expect(view.queryByTestId("settings-search-count")).toBeNull());
    expect(view.container.querySelector("[data-settings-page]")!.hasAttribute("hidden")).toBe(false);
    // The groups mounted for the search are gone with it.
    expect(view.container.querySelectorAll("[data-settings-group]").length).toBe(0);
  });

  it("a_field_with_only_a_label_is_found_and_a_row_put_away_inside_the_page_is_not", () => {
    const page = document.createElement("div");
    page.hidden = true;
    page.innerHTML = `
      <div data-settings-group="g" hidden>
        <label><span>SCF server</span><input value="typed" /></label>
        <label><span>Language</span><select><option>Dutch</option></select></label>
        <label for="x">Named elsewhere</label>
        <div hidden><label><span>Git address</span><input /></label></div>
      </div>`;
    expect(rowsOn(page).map((f) => f.label)).toEqual(["SCF server", "Language"]);
  });
});
