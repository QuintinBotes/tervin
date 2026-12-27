/**
 * @vitest-environment jsdom
 *
 * Catalogues in Settings, Advanced, Extensions (#957). The host is stubbed at the IPC boundary; what it
 * checks before it answers is `extension_catalogue.rs`'s own tests.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { ExtensionsSection } from "./extensions";

const ADDRESS = "https://code.example.com/list.git";
const KEY = `SHA256:${"k".repeat(43)}`;
const COMMIT = "c".repeat(40);

const entry = (id: string, over: Partial<api.CatalogueEntry> = {}): api.CatalogueEntry => ({
  id: `example-dev.${id}`,
  name: id,
  description: "A plain thing",
  version: "1.0.0",
  repository: `https://code.example.com/${id}.git`,
  commit: COMMIT,
  sha256: "a".repeat(64),
  licence: "MIT",
  ...over,
});
const catalogue = (over: Partial<api.Catalogue> = {}): api.Catalogue => ({
  address: ADDRESS,
  key: KEY,
  number: 7,
  commit: COMMIT,
  at: "2020-01-02T10:00:00Z",
  entries: [entry("zebra", { description: "Shows a\u200b cluster" }), entry("apple"), entry("mango", { name: "Cluster" })],
  stopped: null,
  ...over,
});
const revocation = (over: Partial<api.ExtensionRevocation> = {}): api.ExtensionRevocation => ({
  sha256: "a".repeat(64),
  by: ADDRESS,
  reason: "It sends your keys\u200b away",
  at: "2020-01-02T10:00:00Z",
  on: false,
  ...over,
});
const row = (over: Partial<api.ExtensionRow> = {}): api.ExtensionRow => ({
  id: "example-dev.apple",
  folder: "/data/extensions/example-dev.apple",
  version: "1.0.0",
  ours: true,
  problem: null,
  off: false,
  program: null,
  files: [],
  palettes: [],
  origin: null,
  revoked: [],
  previous: null,
  ...over,
});

/** Every call that connects, so a test can say none was made. */
let connects: ReturnType<typeof vi.fn>[];

async function show(catalogues: api.Catalogue[], rows: api.ExtensionRow[] = []) {
  vi.spyOn(api, "catalogueList").mockResolvedValue(catalogues);
  vi.spyOn(api, "extensionList").mockResolvedValue(rows);
  await act(async () => {
    render(<ExtensionsSection />);
  });
}
const press = (name: string) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });
const type = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const names = () => screen.queryAllByTestId("catalogue-entry").map((e) => /Install (\S+)/.exec(e.innerHTML)?.[1]);

beforeEach(() => {
  vi.restoreAllMocks();
  useWorkspace.getState().setExtensions([]);
  connects = [
    vi.spyOn(api, "catalogueLook").mockResolvedValue({ address: ADDRESS, commit: COMMIT, key: KEY, number: 7, entries: 3 }),
    vi.spyOn(api, "catalogueRead").mockResolvedValue(undefined),
    vi.spyOn(api, "catalogueFetch").mockRejectedValue({ code: "x", message: "The files at that commit are other ones." }),
  ] as unknown as ReturnType<typeof vi.fn>[];
});
afterEach(cleanup);

describe("Catalogues in Settings", () => {
  it("suggests_no_address_and_connects_only_on_a_press_and_shows_the_key_before_adding", async () => {
    await show([]);
    const input = screen.getByLabelText("Catalogue address") as HTMLInputElement;
    expect([input.value, input.placeholder]).toEqual(["", ""]);
    const add = vi.spyOn(api, "catalogueAdd").mockResolvedValue(undefined);
    type("Catalogue address", ADDRESS);
    for (const call of connects) expect(call, "opening or typing connected").not.toHaveBeenCalled();

    await press("Read a catalogue to add it");
    expect(connects[0]).toHaveBeenCalledExactlyOnceWith(ADDRESS);
    expect(add, "reading added it").not.toHaveBeenCalled();
    const said = screen.getByTestId("catalogue-sheet").textContent!;
    expect(said).toContain(KEY);
    expect(said).toContain("Tervin does not know whose key it is");
    vi.spyOn(api, "catalogueList").mockResolvedValue([catalogue()]);
    await press("Add");
    expect(add).toHaveBeenCalledExactlyOnceWith(ADDRESS, KEY, COMMIT);
    expect(screen.getByTestId("catalogue").textContent).toContain(KEY);
  });

  it("says_when_each_was_last_read_and_why_a_later_read_was_stopped", async () => {
    await show([catalogue({ stopped: { at: "2020-02-03T10:00:00Z", why: "The list is signed with another key." } })], [row()]);
    const said = screen.getByTestId("catalogue").textContent!;
    expect(said).toMatch(/Last read on .*2020 \d\d:\d\d\. Its list is number 7, with 3 extensions\./);
    expect(said).toMatch(/The read on .*2020 .* was stopped, and what was read before is kept\. The list is signed with another key\./);
    expect(names()).toHaveLength(3);
    expect(screen.getByTestId("extension-example-dev.apple").textContent).not.toContain("Not in use.");
    vi.mocked(api.extensionList).mockResolvedValue([
      row({ problem: "A catalogue you added revoked its files.", revoked: [revocation()] }),
    ]);
    vi.mocked(api.catalogueList).mockResolvedValue([catalogue({ number: 8 })]);
    await press(`Read ${ADDRESS} again`);
    expect(connects[1]).toHaveBeenCalledExactlyOnceWith(ADDRESS);
    // The new list is drawn, and what it revoked is on the rows above at once.
    expect(screen.getByTestId("catalogue").textContent).toContain("number 8");
    expect(screen.getByTestId("extension-example-dev.apple").textContent).toContain("It sends your keys");
  });

  it("searches_names_and_descriptions_and_nothing_else_in_the_catalogues_own_order", async () => {
    await show([catalogue()]);
    expect(names()).toEqual(["example-dev.zebra", "example-dev.apple", "example-dev.mango"]);
    type("Search names and descriptions", " cluster ");
    expect(names()).toEqual(["example-dev.zebra", "example-dev.mango"]);
    // An id and an address are not searched, and a hidden character is named.
    type("Search names and descriptions", "example-dev");
    expect(names()).toEqual([]);
    type("Search names and descriptions", "zebra");
    expect(screen.getByTestId("catalogue-entry").textContent).toContain("Shows aU+200B cluster");
  });

  it("draws_fifty_says_how_many_there_are_and_the_rest_can_be_reached", async () => {
    await show([catalogue({ entries: Array.from({ length: 51 }, (_, i) => entry(`n${i}`)) })]);
    expect(names()).toHaveLength(50);
    expect(document.body.textContent).toContain("51 extensions. The first 50 are drawn.");
    await press("Draw 50 more");
    expect(names().at(-1)).toBe("example-dev.n50");
    expect(screen.queryByRole("button", { name: "Draw 50 more" })).toBeNull();
  });

  it("an_entry_goes_to_the_same_sheet_which_says_what_a_match_is_worth", async () => {
    await show([catalogue()]);
    await press(`Install example-dev.apple 1.0.0 from ${ADDRESS}`);
    expect(screen.queryByTestId("extension-sheet")).toBeNull();
    expect(document.body.textContent).toContain("The files at that commit are other ones.");

    vi.spyOn(api, "catalogueFetch").mockResolvedValue({
      folder: "",
      origin: { address: "https://code.example.com/apple.git", commit: COMMIT, revision: COMMIT, repository: null },
      id: "example-dev.apple",
      version: "1.0.0",
      program: null,
      files: [],
      digest: "a".repeat(64),
      replaces: null,
      off: false,
      update: null,
      listed: ADDRESS,
    });
    const page = document.body.textContent!;
    await press(`Install example-dev.apple 1.0.0 from ${ADDRESS}`);
    expect(api.catalogueFetch).toHaveBeenLastCalledWith(ADDRESS, "example-dev.apple", "a".repeat(64));
    expect(screen.getByTestId("extension-listed").textContent).toContain(
      "The files match the catalogue's hashes. Nobody has reviewed the code for you.",
    );
    expect(page).toContain("Listed is not reviewed");
    expect(page + document.body.textContent).not.toMatch(/\bsafe\b|verified|trusted|approved|rating|installs\b|popular/i);
  });

  it("a_revoked_extension_has_the_catalogues_reason_as_the_catalogues_and_can_be_turned_on_or_removed", async () => {
    const off = row({ problem: "A catalogue you added revoked its files.", revoked: [revocation()] });
    await show([catalogue()], [off]);
    const drawn = () => screen.getByTestId("extension-example-dev.apple");
    expect(drawn().textContent).toContain("Not in use.");
    expect(drawn().textContent).toMatch(/The catalogue at https:\S+ revoked these files, .* The reason it gives: It sends your keysU\+200B away/);
    expect(screen.getByRole("button", { name: "Remove example-dev.apple" })).toBeTruthy();
    // Reading its files again would answer another question.
    expect(screen.queryByRole("button", { name: /Read the files of/ })).toBeNull();
    const on = vi.spyOn(api, "extensionSwitch").mockResolvedValue([row({ revoked: [revocation({ on: true })] })]);
    await press("Turn example-dev.apple on again");
    expect(on).toHaveBeenCalledExactlyOnceWith("example-dev.apple", true, [revocation()]);
    expect(drawn().textContent).not.toContain("Not in use.");
    expect(drawn().textContent).toContain("You turned it on again.");
    expect(screen.queryByRole("button", { name: /on again$/ })).toBeNull();
  });
});
