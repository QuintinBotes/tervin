/**
 * @vitest-environment jsdom
 *
 * A Ghostty theme imported into the palette editor arrives as a draft with its contrast
 * measured, exactly as a Tervin palette file does, and a file that is not purely colours
 * is refused by the key that stopped it.
 *
 * Mocked the way `settings.themes.dom.test.tsx` mocks it and for the same reason: the
 * dialog and `theme_import` are the host. What the host hands back here is the real
 * fixture, so everything from the reader to the contrast report runs on a file somebody
 * publishes.
 *
 * The host's half, that `read_theme_file` lets both fixtures through and nothing shaped
 * like them, is `a_ghostty_theme_and_an_itermcolors_scheme_come_through_and_nothing_else_like_them`
 * in `commands.rs`.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { PaletteEditor } from "../../components/ThemeEditor";
import { findPalette, registerCustomPalettes, terminalSurface } from "../../design/themes";
import { contrastRatio } from "../../design/contrast";

/** The fixture `theme-file.ghostty.test.ts` reads, unedited. */
const DRACULA = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "..", "design", "ghostty-dracula.fixture.txt"),
  "utf8",
);

/** The same scheme as iTerm2 writes it (#574). */
const ITERM_DRACULA = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "..", "..", "design", "iterm-dracula.fixture.itermcolors"),
  "utf8",
);

const chooseFile = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: chooseFile }));

beforeEach(() => {
  registerCustomPalettes([]);
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE }, customPalettes: [] });
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  chooseFile.mockReset();
});

afterEach(cleanup);

function openEditor() {
  const view = render(
    <PaletteEditor base={findPalette("tervin-dark")} editing={false} onClose={() => {}} />,
  );
  const input = (id: string) => view.getByTestId(id) as HTMLInputElement;
  return { view, input };
}

describe("importing a Ghostty theme into the palette editor", () => {
  it("shows_the_file_as_a_draft_with_its_contrast_measured_and_saves_nothing", async () => {
    chooseFile.mockResolvedValue("/Users/dev/Downloads/Dracula");
    vi.spyOn(api, "themeImport").mockResolvedValue(DRACULA);

    const { view, input } = openEditor();
    fireEvent.click(view.getByTestId("theme-import"));

    // Named by its file, because the format carries no name of its own.
    await waitFor(() => expect(input("theme-name").value).toBe("Dracula"));
    expect(input("theme-colour-blue").value).toBe("#bd93f9");
    expect(input("theme-colour-brightWhite").value).toBe("#ffffff");
    expect(input("theme-colour-foreground").value).toBe("#f8f8f2");
    expect(input("theme-colour-cursor").value).toBe("#f8f8f2");
    // The background the hues were chosen against, said beside the draft rather than kept.
    expect(input("theme-note").value).toContain("drawn for #282a36");

    // The floor the editor prints for any draft, on the terminal in force, with the
    // number a contrast checker would give for the file's own foreground.
    const ratio = contrastRatio("#f8f8f2", terminalSurface(true).background).toFixed(2);
    expect(view.getByTestId("theme-contrast-measured").textContent).toContain(
      `foreground on the well · ${ratio}:1`,
    );

    expect(view.getByTestId("theme-message").textContent).toContain("Nothing is saved");
    // What it read and could not keep is said, not dropped silently (#337).
    expect(view.getByTestId("theme-message").textContent).toContain(
      "Read and not kept, as a palette has no place for them: cursor-text, selection-background, selection-foreground.",
    );
    expect(useWorkspace.getState().customPalettes).toEqual([]);
  });

  it("names_the_key_that_is_not_a_colour_and_leaves_the_draft_alone", async () => {
    chooseFile.mockResolvedValue("/Users/dev/.config/ghostty/config");
    vi.spyOn(api, "themeImport").mockResolvedValue(`${DRACULA}\nfont-size = 14\n`);

    const { view, input } = openEditor();
    const before = input("theme-name").value;
    fireEvent.click(view.getByTestId("theme-import"));

    await waitFor(() =>
      expect(view.getByTestId("theme-message").textContent).toContain("font-size"),
    );
    expect(input("theme-name").value).toBe(before);
  });

  it("reads_an_itermcolors_file_named_by_its_file_without_the_extension", async () => {
    // #574: the second common format, told apart from the others by opening with XML.
    chooseFile.mockResolvedValue("/Users/dev/Downloads/Dracula.itermcolors");
    vi.spyOn(api, "themeImport").mockResolvedValue(ITERM_DRACULA);

    const { view, input } = openEditor();
    fireEvent.click(view.getByTestId("theme-import"));

    await waitFor(() => expect(input("theme-name").value).toBe("Dracula"));
    expect(input("theme-colour-blue").value).toBe("#bd93f9");
    expect(input("theme-note").value).toContain("iTerm2 colour scheme drawn for #282a36");
    expect(view.getByTestId("theme-message").textContent).toContain(
      "Read and not kept, as a palette has no place for them: Bold Color, Cursor Guide Color",
    );
    expect(useWorkspace.getState().customPalettes).toEqual([]);
  });
});
