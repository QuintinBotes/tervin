/**
 * @vitest-environment jsdom
 *
 * Extensions in Settings, Advanced (#952). The host is stubbed at the IPC boundary; the section,
 * the store and the palette registry are the shipped ones.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import exported from "../../design/exported-palette.fixture.json";
import { DEFAULT_PALETTE_ID, findPalette, registerCustomPalettes, resolvePalette } from "../../design/themes";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { AppearanceSection } from "./appearance";
import { ExtensionsSection } from "./extensions";

const picked = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: picked, save: vi.fn() }));

const ID = "example-dev.dusk";
const PALETTE_ID = `extension:${ID}/${exported.id}`;
const FILES: api.ExtensionFile[] = [
  { path: "LICENSE", bytes: 3, adds: "nothing", name: null, commands: [] },
  {
    path: "commands.toml",
    bytes: 90,
    adds: "commands",
    name: null,
    commands: [{ name: "Logs", command: "tail -f {{file}}\u200b" }],
  },
  { path: "extension.toml", bytes: 70, adds: "manifest", name: null, commands: [] },
  { path: "palettes/dusk.json", bytes: 700, adds: "palette", name: exported.name, commands: [] },
  {
    path: "workflows/tag.yaml",
    bytes: 40,
    adds: "workflow",
    name: "Tag",
    commands: [{ name: null, command: "git tag {{version}}" }],
  },
];

const row = (over: Partial<api.ExtensionRow> = {}): api.ExtensionRow => ({
  id: ID,
  folder: `/data/extensions/${ID}`,
  version: "1.0.0",
  ours: true,
  problem: null,
  files: FILES,
  palettes: [exported],
  origin: null,
  ...over,
});

const sheet = (over: Partial<api.ExtensionSheet> = {}): api.ExtensionSheet => ({
  folder: "/picked/dusk",
  origin: null,
  id: ID,
  version: "1.0.0",
  files: FILES,
  digest: "d".repeat(64),
  replaces: false,
  ...over,
});

async function show(rows: api.ExtensionRow[]) {
  vi.spyOn(api, "extensionList").mockResolvedValue(rows);
  await act(async () => {
    render(<ExtensionsSection />);
  });
}

const press = (name: string | RegExp) =>
  act(async () => {
    fireEvent.click(screen.getByRole("button", { name }));
  });

beforeEach(() => {
  vi.restoreAllMocks();
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  useWorkspace.getState().setExtensions([]);
});
afterEach(cleanup);

describe("Extensions in Settings", () => {
  it("lists_every_file_before_anything_is_installed_and_sends_back_the_digest_it_listed", async () => {
    await show([]);
    expect(document.body.textContent).toContain("No extensions are installed.");
    picked.mockResolvedValue("/picked/dusk");
    const inspect = vi.spyOn(api, "extensionInspect").mockResolvedValue(sheet());
    const install = vi.spyOn(api, "extensionInstall").mockResolvedValue([row()]);

    await press("Install from a folder");
    expect(inspect).toHaveBeenCalledWith("/picked/dusk");
    expect(install, "a pick installed something").not.toHaveBeenCalled();
    const files = screen.getAllByTestId("extension-file").map((f) => f.textContent ?? "");
    expect(files).toHaveLength(FILES.length);
    for (const [i, file] of FILES.entries()) expect(files[i]).toContain(file.path);
    expect(files[0]).toContain("Adds nothing");
    // The whole line, with the character that would hide in it named.
    expect(files[1]).toContain("tail -f {{file}}U+200B");
    expect(files[4]).toContain("git tag {{version}}");
    expect(screen.getByTestId("extension-sheet").textContent).toContain("d".repeat(64));

    await press("Install");
    expect(install).toHaveBeenCalledWith(sheet());
    expect(screen.getByTestId(`extension-${ID}`).textContent).toContain("Data only");
    expect(screen.getByTestId(`extension-${ID}`).textContent).toContain("1 palette, 1 workflow, 1 saved command.");
  });

  it("a_git_address_connects_on_the_press_alone_and_the_sheet_and_the_row_say_the_whole_commit", async () => {
    const origin = { address: "https://code.example.com/dusk.git", commit: "ab".repeat(20) };
    const fetch = vi.spyOn(api, "extensionFetch").mockResolvedValue(sheet({ folder: "", origin }));
    await show([]);
    fireEvent.change(screen.getByLabelText("Git address"), { target: { value: origin.address } });
    fireEvent.change(screen.getByLabelText("Commit, branch or tag"), { target: { value: "main" } });
    expect(fetch, "opening or typing connected").not.toHaveBeenCalled();
    await press("Install from a Git address");
    expect(fetch).toHaveBeenCalledExactlyOnceWith(origin.address, "main");
    expect(screen.getByTestId("extension-origin").textContent).toBe(`From ${origin.address} at commit ${origin.commit}.`);
    expect(screen.getAllByTestId("extension-file")).toHaveLength(FILES.length);

    // The commit goes back with the digest, not the branch that was typed.
    const invoke = vi.fn().mockResolvedValue([row({ origin: { ...origin, at: "2020-01-02T10:00:00Z" } })]);
    vi.stubGlobal("__TAURI_INTERNALS__", { invoke });
    await press("Install");
    // A folder's sheet takes the folder's route.
    await api.extensionInstall(sheet());
    vi.unstubAllGlobals();
    expect(invoke.mock.calls.at(-1)?.slice(0, 2)).toEqual([
      "extension_install",
      { folder: "/picked/dusk", digest: "d".repeat(64), replaces: false },
    ]);
    expect(invoke.mock.calls.map(([command, args]) => [command, args])).toContainEqual([
      "extension_install_fetched",
      { origin, digest: "d".repeat(64), replaces: false },
    ]);
    const said = screen.getByTestId(`extension-${ID}`).textContent;
    expect(said).toContain(`From ${origin.address} at ${origin.commit},`);
    expect(said).toMatch(/2020 \d\d:\d\d\./);
    expect(fetch).toHaveBeenCalledOnce();
  });

  it("one_from_a_folder_says_so_and_a_refused_address_is_said", async () => {
    await show([row()]);
    expect(screen.getByTestId(`extension-${ID}`).textContent).toContain("From a folder on this Mac.");
    vi.spyOn(api, "extensionFetch").mockRejectedValueOnce({ code: "extension_fetch", message: "vendor is a submodule." });
    await press("Install from a Git address");
    expect(screen.getByRole("status").textContent).toBe("vendor is a submodule.");
    expect(screen.queryByTestId("extension-sheet")).toBeNull();
  });

  it("cancelling_the_list_installs_nothing_and_a_refusal_is_said", async () => {
    await show([]);
    picked.mockResolvedValue("/picked/dusk");
    const install = vi.spyOn(api, "extensionInstall").mockResolvedValue([]);
    vi.spyOn(api, "extensionInspect").mockResolvedValueOnce(sheet());
    await press("Install from a folder");
    await press("Cancel");
    expect(screen.queryByTestId("extension-sheet")).toBeNull();
    expect(install).not.toHaveBeenCalled();

    vi.spyOn(api, "extensionInspect").mockRejectedValueOnce({ code: "extension_unusable", message: "link.md is a link." });
    await press("Install from a folder");
    expect(screen.getByRole("status").textContent).toContain("link.md is a link.");
  });

  it("one_whose_files_changed_says_so_and_asks_again_about_the_copy", async () => {
    await show([row({ problem: "Its files changed after you agreed to them.", palettes: [] })]);
    expect(screen.getByTestId(`extension-${ID}`).textContent).toContain("Not in use. Its files changed");
    expect(resolvePalette(PALETTE_ID).matched).toBe(false);
    const inspect = vi.spyOn(api, "extensionInspect").mockResolvedValue(sheet({ replaces: true }));
    await press(`Read the files of ${ID} again`);
    expect(inspect).toHaveBeenCalledWith(`/data/extensions/${ID}`);
    expect(screen.getByTestId("extension-sheet").textContent).toContain(`You already have ${ID}.`);
  });

  it("a_folder_tervin_did_not_install_is_listed_with_nothing_to_press", async () => {
    await show([row({ ours: false, problem: "Tervin has no record of installing this folder.", files: [], palettes: [] })]);
    expect(screen.getByTestId(`extension-${ID}`).textContent).toContain("no record");
    expect(screen.getByTestId(`extension-${ID}`).querySelectorAll("button")).toHaveLength(0);
  });

  it("a_listing_that_failed_is_not_said_to_be_empty", async () => {
    vi.spyOn(api, "extensionList").mockRejectedValue({ code: "extension_io", message: "Tervin could not read them." });
    await act(async () => {
      render(<ExtensionsSection />);
    });
    expect(document.body.textContent).toContain("Tervin could not read them.");
    expect(document.body.textContent).not.toContain("No extensions are installed.");
  });

  it("opening_appearance_drops_a_palette_whose_extension_changed_since_the_launch", async () => {
    useWorkspace.getState().setExtensions([row()]);
    vi.spyOn(api, "extensionList").mockResolvedValue([row({ problem: "Its files changed.", palettes: [] })]);
    await act(async () => {
      render(<AppearanceSection />);
    });
    expect(screen.queryByText(`${exported.name} · ${ID}`)).toBeNull();
    // And no stored palette can stand in for an extension's.
    const kept = registerCustomPalettes([{ ...exported, id: PALETTE_ID }]);
    expect(kept.registered).toEqual([]);
    expect(kept.rejected[0]).toContain("kept for extensions");
  });

  it("claims_nothing_about_the_files_being_safe", async () => {
    await show([row()]);
    picked.mockResolvedValue("/picked/dusk");
    vi.spyOn(api, "extensionInspect").mockResolvedValue(sheet());
    const page = document.body.textContent ?? "";
    await press("Install from a folder");
    const all = page + (document.body.textContent ?? "");
    expect(all).toContain("nobody has reviewed them for you");
    expect(all).not.toMatch(/\bsafe\b|verified|trusted|approved|sandbox/i);
  });

  it("its_palette_is_offered_under_its_name_and_goes_when_it_is_removed", async () => {
    await show([row()]);
    // An id of its own: the shipped palette of the same id is still the shipped one.
    expect(findPalette(exported.id).name).toBe(exported.name);
    await act(async () => {
      render(<AppearanceSection />);
    });
    await act(async () => {
      fireEvent.click(screen.getByText(`${exported.name} · ${ID}`));
    });
    expect(useWorkspace.getState().appearance.themeId).toBe(PALETTE_ID);
    expect(resolvePalette(PALETTE_ID).matched).toBe(true);

    // Not in use keeps the choice; removed does not.
    act(() => useWorkspace.getState().setExtensions([row({ problem: "changed", palettes: [] })]));
    expect(useWorkspace.getState().appearance.themeId).toBe(PALETTE_ID);
    const remove = vi.spyOn(api, "extensionRemove").mockResolvedValue([]);
    await press(`Remove ${ID}`);
    expect(remove).toHaveBeenCalledWith(ID);
    await waitFor(() => expect(useWorkspace.getState().appearance.themeId).toBe(DEFAULT_PALETTE_ID));
    expect(resolvePalette(PALETTE_ID).matched).toBe(false);
  });

  it("a_launch_loads_its_palettes_and_says_once_which_one_is_not_in_use", async () => {
    vi.spyOn(api, "settingsGet").mockResolvedValue(null);
    vi.spyOn(api, "extensionList").mockResolvedValue([
      row(),
      row({ id: "example-dev.old", problem: "Its files changed after you agreed to them.", palettes: [] }),
    ]);
    const said = () => useWorkspace.getState().notices.filter((n) => n.includes("example-dev.old"));
    await useWorkspace.getState().loadAppearance();
    expect(resolvePalette(PALETTE_ID).matched).toBe(true);
    expect(said()).toHaveLength(1);
    await useWorkspace.getState().loadAppearance();
    expect(said()).toHaveLength(1);
  });
});
