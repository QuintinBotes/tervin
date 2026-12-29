/**
 * @vitest-environment jsdom
 *
 * A pane drawn on the background its palette brings (#1025): what the theme does not give is
 * worked out, and everything a pane writes on it can be read.
 */

import { afterEach, beforeAll, describe, expect, it } from "vitest";
import { WCAG, contrastRatio } from "./contrast";
import { groundIsDark, paletteGround, terminalToken } from "./ground";
import { PALETTES, findPalette, registerCustomPalettes, toXtermTheme, type TerminalPalette } from "./themes";
import { installThemeSheet } from "./themesheet.testkit";

beforeAll(installThemeSheet);
afterEach(() => {
  document.documentElement.classList.remove("dark", "terminal-dark");
  document.body.replaceChildren();
  registerCustomPalettes([]);
});

/** Backgrounds, texts and cursors as Ghostty's own themes have them, and the two worst cases. */
const THEMES: [string, string, string, string][] = [
  ["Dracula", "#282a36", "#f8f8f2", "#f8f8f2"],
  ["Solarized Dark", "#002b36", "#839496", "#839496"],
  ["Solarized Light", "#fdf6e3", "#657b83", "#657b83"],
  ["Gruvbox Light", "#fbf1c7", "#3c3836", "#3c3836"],
  ["Catppuccin Latte", "#eff1f5", "#4c4f69", "#dc8a78"],
  ["Nord", "#2e3440", "#d8dee9", "#d8dee9"],
  ["black", "#000000", "#ffffff", "#ffffff"],
  ["white", "#ffffff", "#000000", "#000000"],
  ["a middle grey", "#767676", "#808080", "#777777"],
];
const on = (base: TerminalPalette, [, background, foreground, cursor]: (typeof THEMES)[number]) =>
  ({ ...base, background, foreground, cursor }) satisfies TerminalPalette;

describe("a palette that brings a background", () => {
  it("everything_a_pane_writes_can_be_read_on_it_under_either_theme", () => {
    // Every shipped palette's text on every background, and each theme with its own.
    const palettes = THEMES.flatMap((theme) => [
      on(PALETTES[0]!, theme),
      ...PALETTES.map((p) => ({ ...p, background: theme[1] })),
    ]);
    for (const dark of [true, false]) {
      document.documentElement.classList.toggle("dark", dark);
      for (const p of palettes) {
        const ground = paletteGround(p)!;
        const where = `${p.id} on ${p.background}, dark ${dark}`;
        for (const surface of ["--terminal", "--terminal-card"]) {
          for (const ink of ["--terminal-foreground", "--terminal-muted", "--success", "--destructive", "--primary", "--path", "--attention-text"]) {
            expect(contrastRatio(ground[ink]!, ground[surface]!), `${ink} on ${surface}: ${where}`).toBeGreaterThanOrEqual(WCAG.aa);
          }
        }
        // A changed line's text on its tint, and the words on a filled strip.
        for (const tint of ["--add", "--del"]) {
          expect(contrastRatio(ground["--terminal-foreground"]!, ground[tint]!), `${tint}: ${where}`).toBeGreaterThanOrEqual(WCAG.aaLarge);
        }
        expect(contrastRatio(ground["--primary-foreground"]!, ground["--primary"]!), where).toBeGreaterThanOrEqual(WCAG.aa);
        expect(contrastRatio(ground["--terminal-cursor"]!, ground["--terminal"]!), where).toBeGreaterThanOrEqual(WCAG.aaLarge);
      }
    }
  });

  it("colours_that_can_be_read_are_the_themes_own_to_the_digit", () => {
    const xterm = toXtermTheme(on(PALETTES[0]!, THEMES[0]!));
    expect(xterm).toMatchObject({
      background: "#282A36", foreground: "#f8f8f2", cursor: "#f8f8f2", cursorAccent: "#282A36",
      red: PALETTES[0]!.ansi.red,
    });
    // The cursor is its own colour, and not the text's.
    expect(toXtermTheme(on(PALETTES[0]!, ["", "#282a36", "#f8f8f2", "#ff5555"])).cursor).toBe("#ff5555");
  });

  it("no_palette_that_ships_brings_one_and_each_stays_on_tervins_own_terminal", () => {
    document.documentElement.classList.add("dark");
    for (const p of PALETTES) {
      expect(paletteGround(p), p.id).toBeNull();
      expect(toXtermTheme(p).background, p.id).toBe("#05070c");
    }
  });

  it("the_colours_stay_inside_the_pane_and_the_rest_of_the_window_keeps_its_own", () => {
    document.documentElement.classList.add("dark");
    const pane = document.createElement("div");
    pane.className = "terminal-surface";
    pane.innerHTML = "<i></i>";
    document.body.append(pane);
    for (const [name, value] of Object.entries(paletteGround(on(PALETTES[0]!, THEMES[2]!))!)) pane.style.setProperty(name, value);
    expect(terminalToken("--terminal-card", pane.firstElementChild)).toBe(pane.style.getPropertyValue("--terminal-card"));
    expect(terminalToken("--terminal-card")).toBe("#090d16");
    expect(document.documentElement.getAttribute("style") ?? "").not.toContain("--terminal");
  });

  it("a_ghostty_theme_imported_before_its_background_was_kept_gets_it_from_its_note_once", () => {
    const old = { ...PALETTES[0]!, id: "dracula", name: "Dracula", note: "Imported from a Ghostty theme drawn for #282a36." };
    registerCustomPalettes([old, { ...old, id: "mine", note: "Like the Ghostty theme drawn for #282a36." }]);
    expect(findPalette("dracula").background).toBe("#282a36");
    expect(findPalette("mine").background).toBeUndefined();
    // Taken out in the editor, which saves the note the registry gave it.
    const { background: _, ...without } = findPalette("dracula");
    registerCustomPalettes([without]);
    expect(findPalette("dracula").background).toBeUndefined();
  });

  it("a_background_that_is_not_a_colour_refuses_the_palette", () => {
    const { rejected } = registerCustomPalettes([{ ...PALETTES[0]!, id: "x", background: "url(evil)" }]);
    expect(rejected[0]).toContain("background is not a hex colour");
  });

  it("a_program_is_told_light_or_dark_from_the_background", () => {
    expect(THEMES.map(([name, background]) => [name, groundIsDark(background)])).toEqual([
      ["Dracula", true], ["Solarized Dark", true], ["Solarized Light", false], ["Gruvbox Light", false],
      ["Catppuccin Latte", false], ["Nord", true], ["black", true], ["white", false], ["a middle grey", false],
    ]);
  });
});
