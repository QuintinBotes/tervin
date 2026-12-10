/**
 * @vitest-environment jsdom
 *
 * An import changes what the draft looks like, never which saved palette Save and Delete
 * act on (#390).
 *
 * The editor's heading names the palette it was opened on, and that palette is the one
 * Save changes and Delete removes. An import used to copy the file's id into the draft,
 * and that read-only field was what Save and Delete used: editing Midnight and importing a
 * file called Dracula saved over, or deleted, a different saved palette called `dracula`.
 * A new palette that arrived with a saved palette's id replaced it with no question asked.
 *
 * Mocked the way `settings.themes.dom.test.tsx` mocks it and for the same reason: the
 * dialog and `theme_import` are the host. What the host hands back is the real Ghostty
 * fixture, so the id the import brings is the one an ordinary file name produces.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { PaletteEditor } from "../../components/ThemeEditor";
import { findPalette, registerCustomPalettes } from "../../design/themes";
import type { TerminalPalette } from "../../design/themes";
import { draftFrom, paletteFromDraft } from "../../design/theme-file";

/** The fixture `theme-file.ghostty.test.ts` reads, unedited. */
const DRACULA = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "..", "design", "ghostty-dracula.fixture.txt"),
  "utf8",
);

const chooseFile = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: chooseFile }));

/** A saved palette copied from a shipped one, under its own id and name. */
function saved(from: string, id: string, name: string): TerminalPalette {
  const built = paletteFromDraft(draftFrom(findPalette(from), id, name));
  if ("problem" in built) throw new Error(built.problem);
  return built.palette;
}

let midnight: TerminalPalette;
let dracula: TerminalPalette;

beforeEach(() => {
  midnight = saved("tervin-dark", "midnight", "Midnight");
  dracula = saved("nocturne", "dracula", "Dracula");
  registerCustomPalettes([midnight, dracula]);
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE },
    customPalettes: [midnight, dracula],
  });
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  chooseFile.mockReset();
  // No extension, as Ghostty themes are published, so the id the import brings is
  // `dracula`: the id of the other saved palette.
  chooseFile.mockResolvedValue("/Users/dev/Downloads/Dracula");
  vi.spyOn(api, "themeImport").mockResolvedValue(DRACULA);
});

afterEach(cleanup);

function stored(id: string): TerminalPalette | undefined {
  return useWorkspace.getState().customPalettes.find((p) => p.id === id);
}

async function importDracula(view: ReturnType<typeof render>) {
  fireEvent.click(view.getByTestId("theme-import"));
  // Dracula's blue, so the import has landed before anything is asserted about it.
  await waitFor(() =>
    expect((view.getByTestId("theme-colour-blue") as HTMLInputElement).value).toBe("#bd93f9"),
  );
}

describe("importing while editing a saved palette", () => {
  it("saves_the_imported_colours_into_the_palette_being_edited_and_leaves_the_other_alone", async () => {
    // Guards the assertion below: were the two blues the same, it would prove nothing.
    expect(midnight.ansi.blue).not.toBe("#bd93f9");
    const view = render(<PaletteEditor base={midnight} editing onClose={() => {}} />);
    await importDracula(view);

    expect((view.getByTestId("theme-id") as HTMLInputElement).value).toBe("midnight");
    expect((view.getByTestId("theme-name") as HTMLInputElement).value).toBe("Midnight");

    fireEvent.click(view.getByTestId("theme-save"));
    expect(stored("midnight")!.ansi.blue).toBe("#bd93f9");
    expect(stored("dracula")).toEqual(dracula);
  });

  it("keeps_a_name_and_a_note_typed_before_the_import", async () => {
    const view = render(<PaletteEditor base={midnight} editing onClose={() => {}} />);
    fireEvent.change(view.getByTestId("theme-name"), { target: { value: "Night Shift" } });
    fireEvent.change(view.getByTestId("theme-note"), { target: { value: "For late." } });
    await importDracula(view);

    fireEvent.click(view.getByTestId("theme-save"));
    expect(stored("midnight")).toMatchObject({ name: "Night Shift", note: "For late." });
  });

  it("saves_a_palette_whose_id_holds_a_space_over_no_other", async () => {
    const spaced = { ...midnight, id: " midnight " };
    useWorkspace.setState({ customPalettes: [spaced, midnight] });
    const view = render(<PaletteEditor base={spaced} editing onClose={() => {}} />);
    await importDracula(view);

    fireEvent.click(view.getByTestId("theme-save"));
    expect(stored("midnight")).toEqual(midnight);
  });

  it("deletes_the_palette_the_button_names_after_an_import", async () => {
    const view = render(<PaletteEditor base={midnight} editing onClose={() => {}} />);
    await importDracula(view);

    fireEvent.click(view.getByTestId("theme-delete"));
    expect(view.getByTestId("theme-delete-confirm").textContent).toContain("Midnight");
    fireEvent.click(view.getByTestId("theme-delete-confirm"));

    expect(useWorkspace.getState().customPalettes.map((p) => p.id)).toEqual(["dracula"]);
  });
});

describe("importing into a new palette", () => {
  it("refuses_to_save_under_a_saved_palettes_id_rather_than_overwrite_it", async () => {
    const view = render(
      <PaletteEditor base={findPalette("tervin-dark")} editing={false} onClose={() => {}} />,
    );
    await importDracula(view);
    expect((view.getByTestId("theme-id") as HTMLInputElement).value).toBe("dracula");

    fireEvent.click(view.getByTestId("theme-save"));

    expect(view.getByTestId("theme-message").textContent).toContain("dracula");
    expect(stored("dracula")).toEqual(dracula);
    expect(useWorkspace.getState().customPalettes).toHaveLength(2);
    expect(useWorkspace.getState().appearance.themeId).not.toBe("dracula");
  });

  it("suggests_one_id_for_each_of_two_files_that_differ_after_a_dot", async () => {
    chooseFile.mockResolvedValue("/Users/dev/Downloads/Dracula.v2");
    const view = render(
      <PaletteEditor base={findPalette("tervin-dark")} editing={false} onClose={() => {}} />,
    );
    await importDracula(view);
    expect((view.getByTestId("theme-id") as HTMLInputElement).value).toBe("dracula-v2");
  });
});
