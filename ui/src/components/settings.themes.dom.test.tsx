/**
 * @vitest-environment jsdom
 *
 * The palette editor: what it flags, what it refuses to block, and what it stores.
 *
 * Spec 05.5 asks for a theme that can be "created, applied, exported and re-imported",
 * and states the one rule the interface must not get wrong: "a theme failing contrast is
 * flagged, not blocked". That sentence is the reason the first two tests exist and are
 * separate. A warning is easy to render and easy to render *instead of* saving, and the
 * second failure is the one a screenshot cannot tell from the first.
 *
 * Spec 20.4 took the chrome out of the editor. Fourteen surface fields are gone because
 * there are exactly two chromes and neither is authorable; what is left is the sixteen
 * slots, the foreground and the cursor, all of which are drawn on a well the palette
 * does not own. So every measurement here is against *both* wells and the weaker is what
 * the report shows — a palette is not chosen per chrome, and a number that changed when
 * the room got dark would be a number nobody could act on.
 *
 * What is mocked and why. `@tauri-apps/plugin-dialog` and the two theme commands are the
 * host: an OS file dialog and a real disk write are outside the webview by definition,
 * and the disk half is tested for real, on real files, in `commands.rs`. Everything
 * between them is live — the draft, the validator, the registry, the contrast
 * measurement, and the settings write the next launch reads back.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { SettingsPanel } from "./SettingsPanel";
import { PaletteEditor } from "./ThemeEditor";
import {
  ANSI_ORDER,
  GRAPHITE_CHROME_ID,
  PALETTES,
  findChrome,
  findPalette,
  registerCustomPalettes,
} from "../design/themes";
import { weakestPair } from "../design/contrast";
import { draftFrom, paletteFileText, paletteFromDraft } from "../design/theme-file";
import type { TerminalPalette } from "../design/themes";

const chooseFile = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: chooseFile }));

beforeEach(() => {
  // Every test starts with no custom palettes, in both copies of the list: the registry
  // is module state and would otherwise carry the previous test's palette into this one.
  registerCustomPalettes([]);
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE }, customPalettes: [] });
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  chooseFile.mockReset();
});

afterEach(cleanup);

/** A palette whose foreground is nearly the well: legible to nobody. */
function unreadableDraft() {
  const draft = draftFrom(findPalette("tervin-dark"), "unreadable", "Unreadable");
  draft.text.foreground = "#151515";
  draft.ansi.blue = "#121212";
  return draft;
}

function paletteOf(draft: ReturnType<typeof unreadableDraft>): TerminalPalette {
  const built = paletteFromDraft(draft);
  if ("problem" in built) throw new Error(built.problem);
  return built.palette;
}

/** `#RRGGBB` as the `rgb(r, g, b)` jsdom normalises an inline background to. */
function rgb(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

/** The editor opened on a copy of a shipped palette, as "New palette" opens it. */
function openEditor(base = findPalette("tervin-dark"), editing = false) {
  return render(<PaletteEditor base={base} editing={editing} onClose={() => {}} />);
}

describe("a palette that fails the contrast check", () => {
  it("is flagged with the pair and the ratio, not with a verdict on the palette", () => {
    const view = openEditor(paletteOf(unreadableDraft()));

    const warning = view.getByTestId("theme-contrast-warning");
    // The pair, so the author knows which colour to change — a bare "low contrast" says
    // nothing about a palette with eighteen of them.
    expect(warning.textContent).toContain("foreground on the well");
    // The measurement, printed as a contrast checker prints one.
    expect(warning.textContent).toMatch(/\d\.\d\d:1/);
    // And the threshold it is measured against, named rather than implied.
    expect(warning.textContent).toContain("WCAG AA");
  });

  /**
   * The five shipped palettes that are flagged, and why each one is.
   *
   * The claim this list makes is that the warning is worth reading. Ranked as one list
   * under WCAG AA every palette has pairs below it — a terminal palette's bright and dim
   * slots sit under 4.5:1 in every palette anyone has published — so a report built that
   * way would flag all fifteen and mean nothing by the sixteenth.
   *
   * Four of the five are the palettes drawn for a light page, and the flag is the honest
   * outcome of spec 20.4 rather than a defect: their ink colours are dark by design and
   * the well is dark under both chromes. Spec 20.4 chose to keep them selectable — a
   * palette is somebody's prompt — and this warning is the other half of that choice.
   * Nocturne is the fifth and predates the split: its `brightBlack` measures 2.90.
   */
  const FLAGGED = {
    nocturne: "brightBlack",
    "tervin-light": "brightWhite",
    parchment: "brightWhite",
    porcelain: "brightWhite",
    sandstone: "brightWhite",
  } as Record<string, string>;

  it("is a warning that stays silent on the ten shipped palettes with nothing to say", () => {
    for (const palette of PALETTES) {
      const view = render(<PaletteEditor base={palette} editing={false} onClose={() => {}} />);
      const flagged = view.queryByTestId("theme-contrast-warning");
      const expected = FLAGGED[palette.id];
      if (expected) {
        expect(flagged?.textContent, `${palette.id} was not flagged`).toContain(expected);
      } else {
        expect(flagged, `${palette.id} was flagged`).toBeNull();
      }
      cleanup();
    }
  });

  it("reports what it measured even when nothing is flagged, including ansi black", () => {
    const view = openEditor(findPalette("tervin-dark"));
    const measured = view.getByTestId("theme-contrast-measured").textContent ?? "";

    // The foreground and the slots, by name and by ratio.
    expect(measured).toContain("foreground on the well");
    expect(measured).toContain("palette slots");
    expect(measured).toMatch(/\d\.\d\d:1/);
    // Which well each number came from. "1.9:1" with no background named is a
    // measurement nobody can reproduce, and there are two backgrounds now.
    expect(measured).toMatch(/on the (Paper|Graphite) well/);
    // And `ansi black`, which is near 1:1 against any dark well. Kept in the report and
    // out of the warning: dropping the number would hide a measurement, and ranking it
    // with the rest would put a warning on almost every palette in existence.
    expect(measured).toContain("ansi black");
    expect(measured).toContain("a fill rather than a text colour");
  });

  it("still saves, because the spec says flag and not block", () => {
    const view = openEditor(paletteOf(unreadableDraft()));

    const save = view.getByTestId("theme-save") as HTMLButtonElement;
    // Asserted before it is pressed: a disabled control with a warning beside it is the
    // silent dead end DESIGN.md rejects, and it would look identical in a screenshot.
    expect(save.disabled).toBe(false);
    expect(save.getAttribute("aria-disabled")).toBeNull();
    // Said out loud in the warning too. The reader has to know the palette will save
    // before deciding whether to change it.
    expect(view.getByTestId("theme-contrast-warning").textContent).toContain(
      "warning, not a block",
    );

    fireEvent.click(save);

    // Saved under the id the editor suggested for a copy, and applied: a new palette is
    // a copy of the one it started from, so it cannot take that palette's id.
    const stored = useWorkspace.getState().customPalettes;
    expect(stored.map((p) => p.id)).toEqual(["unreadable-copy"]);
    expect(useWorkspace.getState().appearance.themeId).toBe("unreadable-copy");
  });
});

describe("a palette the user writes", () => {
  it("survives being saved, so the next launch resolves it", async () => {
    const view = openEditor();
    fireEvent.change(view.getByTestId("theme-name"), { target: { value: "Midnight Lab" } });
    fireEvent.change(view.getByTestId("theme-colour-brightMagenta"), {
      target: { value: "#d9a4e0" },
    });
    fireEvent.click(view.getByTestId("theme-save"));

    // The registry, which is what colours a running terminal: `findPalette` is called
    // from TerminalPane and from the store, both outside React.
    expect(findPalette("midnight-lab").ansi.brightMagenta).toBe("#d9a4e0");

    // And the settings row `loadAppearance` reads at startup, under the key it reads.
    // This is the half of "quit and relaunch" a jsdom test can actually assert.
    await waitFor(() => expect(api.settingsSet).toHaveBeenCalled());
    const write = vi
      .mocked(api.settingsSet)
      .mock.calls.find(([key]) => key === "customThemes");
    expect(write, "nothing was written under the key the next launch reads").toBeTruthy();
    const persisted = JSON.parse(write![1]) as TerminalPalette[];
    expect(persisted).toHaveLength(1);
    expect(persisted[0]!.id).toBe("midnight-lab");
    expect(Object.keys(persisted[0]!.ansi)).toHaveLength(16);
  });

  it("does_not_re_answer_a_programs_light_dark_question_because_it_cannot_change_it", async () => {
    // DEC mode 2031: a program that asked to be told which way round the terminal is. It
    // used to be a palette's business, because a theme carried the background — an edit
    // that flipped the applied theme's own tag changed the answer, and saving had to
    // report it. A palette cannot: the well is the chrome's under both themes. So the
    // claim inverts, and it is worth holding because the old call is easy to reinstate
    // "for safety" and would report a scheme change that never happened.
    const mine = paletteOf(draftFrom(findPalette("tervin-dark"), "flips", "Flips"));
    registerCustomPalettes([mine]);
    useWorkspace.setState({
      customPalettes: [mine],
      appearance: { ...DEFAULT_APPEARANCE, themeId: "flips" },
    });
    const reported = vi.spyOn(api, "colorSchemeSet").mockResolvedValue(0);

    const view = render(<PaletteEditor base={mine} editing onClose={() => {}} />);
    fireEvent.change(view.getByTestId("theme-appearance"), { target: { value: "light" } });
    fireEvent.click(view.getByTestId("theme-save"));

    await waitFor(() => expect(findPalette("flips").drawnFor).toBe("light"));
    expect(reported).not.toHaveBeenCalled();
  });

  it("is refused by name when it takes the id of a shipped palette", () => {
    const view = openEditor();
    fireEvent.change(view.getByTestId("theme-id"), { target: { value: "nocturne" } });
    fireEvent.click(view.getByTestId("theme-save"));

    expect(view.getByTestId("theme-message").textContent).toContain("nocturne");
    expect(useWorkspace.getState().customPalettes).toEqual([]);
    // The shipped palette is untouched: taking its id is refused precisely so there is
    // always a way back to one that is known to be readable.
    expect(findPalette("nocturne").name).toBe("Nocturne");
  });

  it("appears in the picker beside the fifteen that ship, and can be reopened", () => {
    const palette = paletteOf(unreadableDraft());
    registerCustomPalettes([palette]);
    useWorkspace.setState({
      customPalettes: [palette],
      appearance: { ...DEFAULT_APPEARANCE, themeId: palette.id },
    });
    const settings = render(<SettingsPanel />);

    // In the same grid as the shipped palettes rather than in a list of its own: one the
    // user wrote is a palette.
    expect(settings.getAllByText("Unreadable").length).toBeGreaterThan(0);
    expect(settings.getAllByText("Nocturne").length).toBeGreaterThan(0);

    // And there is a route back into it. Without one, a saved palette is a file the user
    // can no longer change from inside Tervin.
    fireEvent.click(settings.getByTestId("theme-edit"));
    expect(settings.getByTestId("theme-editor").textContent).toContain("Editing Unreadable");
    // The id is fixed once saved, because it is the file name and the stored key.
    expect((settings.getByTestId("theme-id") as HTMLInputElement).readOnly).toBe(true);
  });

  it("offers no editor for a shipped palette, which nothing may write through", () => {
    const settings = render(<SettingsPanel />);
    // `tervin-dark` is applied. New palette copies it; there is no Edit, because the
    // fifteen are module constants and editing one would change it under every
    // workspace that had chosen it, with nothing on disk to explain why.
    expect(settings.queryByTestId("theme-edit")).toBeNull();
    fireEvent.click(settings.getByTestId("theme-new"));
    expect(settings.getByTestId("theme-editor").textContent).toContain(
      "New palette from Tervin Dark",
    );
  });
});

describe("the picker", () => {
  it("draws every palette on the well it will actually be read on", () => {
    const settings = render(<SettingsPanel />);
    const well = rgb(findChrome(GRAPHITE_CHROME_ID).tokens.well);

    // Every swatch, not the selected one. A preview drawn on the palette's own idea of a
    // background would show a light card for the four that were inked for a light page —
    // and the terminal would then look nothing like the swatch that sold it.
    const swatches = [...settings.container.querySelectorAll<HTMLElement>("[style]")].filter(
      (el) => el.style.background === well,
    );
    expect(swatches.length).toBeGreaterThanOrEqual(PALETTES.length);
  });

  it("prints the measurement rather than a light or dark tag it no longer has", () => {
    const settings = render(<SettingsPanel />);

    // A palette has no appearance of its own any more, so the old `· dark` tag would be
    // a claim about nothing. What replaces it is the number the four light palettes make
    // necessary: how the weakest slot fares on the well it is about to be drawn on.
    //
    // The values, not the shape. `/weakest \d\.\d:1/` passed for eight months while the
    // number printed was `ansi black on the well` for all fifteen cards — a fill colour
    // that measures near 1:1 against any dark well — so the picker ranked the palettes
    // backwards and its own test could not tell. A number a user chooses by has to be
    // asserted as a number.
    const graphite = findChrome(GRAPHITE_CHROME_ID);
    const printed = (id: string) =>
      settings.getByTestId(`palette-weakest-${id}`).textContent;
    const measured = (id: string) =>
      `weakest ${weakestPair(findPalette(id), graphite).ratio.toFixed(1)}:1`;

    expect(printed("tervin-light")).toBe(measured("tervin-light"));
    expect(printed("tervin-dark")).toBe(measured("tervin-dark"));

    // And the ordering the card exists to make visible: `tervin-light` was drawn for a
    // light page and reads low on the well, `tervin-dark` was not. The card that warns
    // has to carry the smaller number.
    //
    // Both fell by a tenth when the redesign lifted Graphite's ordinary well off
    // `#050506` — a lighter ground is a harder one for a light-on-dark palette — and both
    // have since risen by one, for two unrelated reasons that happen to be the same
    // pass. The violet took the well two levels back down to `#0F0E13`, which is what
    // moved `tervin-light` from 1.2 to 1.3; `tervin-dark` moved from 3.9 to 4.1 because
    // it is the default palette and took the spec's sixteen when the product went violet.
    // Written out rather than derived so that either moving shows up here as an edit
    // somebody made; `design/contrast.test.ts` carries the whole table and the palette
    // slots that sit under AA large.
    expect(printed("tervin-light")).toBe("weakest 1.3:1");
    expect(printed("tervin-dark")).toBe("weakest 4.1:1");
  });
});

describe("exporting and re-importing", () => {
  it("writes the file the host names, and says where it went", async () => {
    const exported = vi
      .spyOn(api, "themeExport")
      .mockResolvedValue("/somewhere/tervin/themes/midnight-lab.json");

    const view = openEditor();
    fireEvent.change(view.getByTestId("theme-id"), { target: { value: "midnight-lab" } });
    fireEvent.click(view.getByTestId("theme-export"));

    await waitFor(() => expect(exported).toHaveBeenCalled());
    // The document handed to the host is the palette file, with all sixteen colours in
    // it and no background anywhere.
    const written = JSON.parse(exported.mock.calls[0]![0]) as TerminalPalette;
    expect(written.id).toBe("midnight-lab");
    expect(Object.keys(written.ansi)).toHaveLength(16);
    expect(exported.mock.calls[0]![0]).not.toContain("terminalBg");

    // The path is the host's answer, not a path composed in the UI: the config directory
    // is platform-dependent, and a sentence naming the wrong one is worse than none.
    await waitFor(() =>
      expect(view.getByTestId("theme-message").textContent).toContain(
        "/somewhere/tervin/themes/midnight-lab.json",
      ),
    );
  });

  it("loads a palette file back into the editor without saving it behind the user", async () => {
    const original = paletteOf(draftFrom(findPalette("nocturne"), "carried", "Carried Over"));
    chooseFile.mockResolvedValue("/Users/dev/Downloads/carried.json");
    vi.spyOn(api, "themeImport").mockResolvedValue(paletteFileText(original));

    const view = openEditor();
    fireEvent.click(view.getByTestId("theme-import"));

    await waitFor(() =>
      expect((view.getByTestId("theme-name") as HTMLInputElement).value).toBe("Carried Over"),
    );
    expect((view.getByTestId("theme-id") as HTMLInputElement).value).toBe("carried");
    expect((view.getByTestId("theme-colour-brightCyan") as HTMLInputElement).value).toBe(
      original.ansi.brightCyan,
    );

    // Nothing is stored yet, and the message says so. An import that saved on arrival
    // would put a file somebody sent you into the picker before you had looked at it.
    expect(useWorkspace.getState().customPalettes).toEqual([]);
    expect(view.getByTestId("theme-message").textContent).toContain("Nothing is saved");

    fireEvent.click(view.getByTestId("theme-save"));
    expect(useWorkspace.getState().customPalettes.map((p) => p.id)).toEqual(["carried"]);
  });

  it("says what a file written before the split left behind, and still loads it", async () => {
    // The upgrade path a user meets by hand: a theme file exported by an older build,
    // opened in the editor that no longer has a field for half of it.
    chooseFile.mockResolvedValue("/Users/dev/Downloads/older.json");
    const base = findPalette("tervin-dark");
    vi.spyOn(api, "themeImport").mockResolvedValue(
      JSON.stringify({
        id: "older",
        name: "Older",
        appearance: "dark",
        note: "Exported by an older build.",
        surface: {
          bg: "#141514",
          panel: "#1B1D1C",
          raised: "#232624",
          line: "#323634",
          ink: "#E5E8E5",
          muted: "#909894",
          accent: "#68AEA5",
          green: "#85BC7E",
          amber: "#D5AB68",
          red: "#D77D79",
          terminalBg: "#FDFCF8",
          terminalFg: "#C8CFD4",
          cursor: "#4E9A96",
          selection: "#2F4B47",
        },
        ansi: base.ansi,
      }),
    );

    const view = openEditor();
    fireEvent.click(view.getByTestId("theme-import"));

    await waitFor(() =>
      expect((view.getByTestId("theme-name") as HTMLInputElement).value).toBe("Older"),
    );
    // The two colours that were ever the palette's are in the form.
    expect((view.getByTestId("theme-colour-foreground") as HTMLInputElement).value).toBe(
      "#C8CFD4",
    );
    // And the sentence naming what went, because a user who set a terminal background
    // and finds no field for it will otherwise go looking for a bug.
    const message = view.getByTestId("theme-message").textContent ?? "";
    expect(message).toContain("chrome colours were");
    expect(message).toContain("Nothing is saved");
  });

  it("says what is wrong with a file that is not a palette rather than applying half of it", async () => {
    chooseFile.mockResolvedValue("/Users/dev/Downloads/almost.json");
    const missing = JSON.parse(paletteFileText(findPalette("nocturne"))) as Record<
      string,
      Record<string, string>
    >;
    delete missing.ansi!.brightWhite;
    vi.spyOn(api, "themeImport").mockResolvedValue(JSON.stringify(missing));

    const view = openEditor();
    const before = (view.getByTestId("theme-name") as HTMLInputElement).value;
    fireEvent.click(view.getByTestId("theme-import"));

    await waitFor(() =>
      expect(view.getByTestId("theme-message").textContent).toContain("ansi.brightWhite"),
    );
    // The draft is untouched: a partial load would leave the editor holding a palette
    // that is neither the file's nor the one that was being written.
    expect((view.getByTestId("theme-name") as HTMLInputElement).value).toBe(before);
  });

  it("treats a dismissed dialog as nothing happening", async () => {
    chooseFile.mockResolvedValue(null);
    const imported = vi.spyOn(api, "themeImport");

    const view = openEditor();
    fireEvent.click(view.getByTestId("theme-import"));

    await waitFor(() => expect(chooseFile).toHaveBeenCalled());
    expect(imported).not.toHaveBeenCalled();
    expect(view.queryByTestId("theme-message")).toBeNull();
  });
});

describe("importing a Terminal.app export through the same button", () => {
  /** A read outcome in the shape `theme_import_terminal` answers with. */
  function terminalRead(): Awaited<ReturnType<typeof api.themeImportTerminal>> {
    const source = findPalette("nocturne");
    return {
      source: "terminal_app",
      display_name: "Terminal.app",
      path: "~/Desktop/Clear Dark.terminal",
      profile: "Clear Dark",
      outcome: {
        state: "read",
        colors: ANSI_ORDER.map((slot) => source.ansi[slot]),
        notes: [
          "This profile stores its colours in the display's own colour space (device " +
            "RGB) rather than naming one, so they were read as sRGB.",
        ],
      },
    };
  }

  it("routes a .terminal path to the Terminal.app reader and loads the sixteen into the draft", async () => {
    chooseFile.mockResolvedValue("/Users/dev/Desktop/Clear Dark.terminal");
    const read = vi.spyOn(api, "themeImportTerminal").mockResolvedValue(terminalRead());
    const json = vi.spyOn(api, "themeImport");

    const view = openEditor();
    fireEvent.click(view.getByTestId("theme-import"));

    // The route is by extension: the JSON reader must never see this file, whose
    // colours are archived NSColor objects it would refuse as "not a theme".
    await waitFor(() => expect(read).toHaveBeenCalledWith("/Users/dev/Desktop/Clear Dark.terminal"));
    expect(json).not.toHaveBeenCalled();

    // The sixteen are in the form, named for where they came from; the foreground is
    // still the base's, because a .terminal profile has no equivalent that survives
    // the move and a guessed foreground is a terminal you cannot read.
    await waitFor(() =>
      expect((view.getByTestId("theme-name") as HTMLInputElement).value).toBe(
        "Terminal.app · Clear Dark",
      ),
    );
    const nocturne = findPalette("nocturne");
    expect((view.getByTestId("theme-colour-red") as HTMLInputElement).value).toBe(
      nocturne.ansi.red,
    );
    expect((view.getByTestId("theme-colour-brightWhite") as HTMLInputElement).value).toBe(
      nocturne.ansi.brightWhite,
    );

    // The note travels: a palette read as sRGB out of device RGB must say so where the
    // user decides whether to keep it — and nothing is saved until they do.
    const message = view.getByTestId("theme-message").textContent ?? "";
    expect(message).toContain("device RGB");
    expect(message).toContain("Nothing is saved");
    expect(useWorkspace.getState().customPalettes).toEqual([]);
  });

  it("shows a Terminal.app refusal as the answer it is and leaves the draft alone", async () => {
    chooseFile.mockResolvedValue("/Users/dev/Desktop/Old Theme.terminal");
    vi.spyOn(api, "themeImportTerminal").mockResolvedValue({
      source: "terminal_app",
      display_name: "Terminal.app",
      path: "~/Desktop/Old Theme.terminal",
      outcome: {
        state: "refused",
        reason:
          "Terminal.app's `ANSIRedColor` is stored in NSCalibratedRGBColorSpace — " +
          "Apple's Generic RGB. It can be entered by hand in the theme editor.",
      },
    });

    const view = openEditor();
    const before = (view.getByTestId("theme-colour-red") as HTMLInputElement).value;
    fireEvent.click(view.getByTestId("theme-import"));

    // The refusal is the message — a sentence the user acts on — not a thrown error,
    // and not a half-loaded palette: the draft holds exactly what it held.
    await waitFor(() =>
      expect(view.getByTestId("theme-message").textContent).toContain("Generic RGB"),
    );
    expect((view.getByTestId("theme-colour-red") as HTMLInputElement).value).toBe(before);
  });
});

describe("deleting a palette", () => {
  it("takes two presses, and moves a workspace that was using it back to a shipped one", () => {
    const palette = paletteOf(unreadableDraft());
    registerCustomPalettes([palette]);
    useWorkspace.setState({
      customPalettes: [palette],
      appearance: { ...DEFAULT_APPEARANCE, themeId: palette.id },
    });

    const view = render(<PaletteEditor base={palette} editing onClose={() => {}} />);
    fireEvent.click(view.getByTestId("theme-delete"));
    // Still there: the first press asks, it does not act.
    expect(useWorkspace.getState().customPalettes).toHaveLength(1);

    fireEvent.click(view.getByTestId("theme-delete-confirm"));
    expect(useWorkspace.getState().customPalettes).toEqual([]);
    // Not left naming a palette that no longer exists. `findPalette` would fall back to
    // the default anyway, but the picker would show nothing selected and the stored id
    // would be a lie about what is on screen.
    expect(useWorkspace.getState().appearance.themeId).toBe("tervin-dark");
  });
});

describe("the preview", () => {
  it("draws the draft on the well and leaves the workspace alone", () => {
    const view = openEditor();
    fireEvent.change(view.getByTestId("theme-colour-cursor"), { target: { value: "#7fd4c8" } });

    const preview = view.getByTestId("theme-preview");
    expect(preview.textContent).toContain("cargo test");
    // The background is the chrome's, read off the chrome object rather than from a
    // token: this element has to show the well even while sitting inside a light panel.
    const well = rgb(findChrome(GRAPHITE_CHROME_ID).tokens.well);
    expect(preview.querySelector<HTMLElement>("div")!.style.background).toBe(well);
    // The workspace underneath keeps what it had. A preview on the document root would
    // repaint every pane on every keystroke, and would leave the terminal in a
    // half-written palette if the editor were closed.
    expect(document.documentElement.style.getPropertyValue("--tervin-accent")).not.toBe(
      "#7fd4c8",
    );
  });

  it("holds the last whole palette while a colour is half-typed, and says so", () => {
    const view = openEditor();
    fireEvent.change(view.getByTestId("theme-colour-cyan"), { target: { value: "#7f" } });

    expect(view.getByTestId("theme-preview-stale")).toBeTruthy();
    // Measuring `#7f` would mean guessing what it meant, so the report says it cannot.
    expect(view.getByTestId("theme-contrast-unmeasurable")).toBeTruthy();

    // And saving names the field rather than storing a palette with a broken colour.
    fireEvent.click(view.getByTestId("theme-save"));
    expect(view.getByTestId("theme-message").textContent).toContain("ansi.cyan");
    expect(useWorkspace.getState().customPalettes).toEqual([]);
  });
});
