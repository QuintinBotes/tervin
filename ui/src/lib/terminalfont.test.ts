/**
 * The terminal's face, and the wait for it.
 *
 * `document.fonts` is a fake here, because jsdom has none, and the terminal is a fake that
 * records what xterm.js would be told. Whether a pane in the real WebView ends up with
 * JetBrains Mono's cell width is a claim for the window, and nobody has looked yet.
 */

import { describe, expect, it } from "vitest";
import { measureOnceLoaded } from "./terminalfont";
import { DEFAULT_APPEARANCE, appearanceFromStored } from "./store";

const STACK = '"JetBrains Mono", ui-monospace, monospace';

function terminal(fontFamily = STACK) {
  const set: string[] = [];
  let cleared = 0;
  let current = fontFamily;
  return {
    set,
    cleared: () => cleared,
    term: {
      options: {
        get fontFamily() {
          return current;
        },
        set fontFamily(value: string) {
          // xterm ignores a value equal to the one it holds, which is the reason for the
          // detour this module takes.
          if (value !== current) set.push(value);
          current = value;
        },
      },
      clearTextureAtlas: () => void cleared++,
    },
  };
}

function fonts(loaded: boolean) {
  let release!: () => void;
  const arrived = new Promise<void>((resolve) => (release = resolve));
  const asked: string[] = [];
  return {
    asked,
    release: () => {
      loaded = true;
      release();
    },
    set: {
      check: () => loaded,
      load: (font: string) => {
        asked.push(font);
        return arrived.then(() => []);
      },
    },
  };
}

describe("a pane that opens before its face has loaded", () => {
  it("a_pane_opened_before_the_face_loads_is_measured_again_once_it_has", async () => {
    const { term, set, cleared } = terminal();
    const loader = fonts(false);

    const measured = measureOnceLoaded(term, () => true, loader.set);
    await Promise.resolve();
    expect(set, "measured again before the face arrived").toEqual([]);

    loader.release();
    expect(await measured).toBe(true);
    expect(loader.asked).toEqual([`13px ${STACK}`, `bold 13px ${STACK}`]);
    // Away and back, so xterm sees two changes and ends on the font it was given.
    expect(set).toEqual([`${STACK}, monospace`, STACK]);
    expect(term.options.fontFamily).toBe(STACK);
    expect(cleared()).toBe(1);
  });

  it("a_face_already_loaded_or_installed_is_not_measured_twice", async () => {
    const { term, set, cleared } = terminal();
    expect(await measureOnceLoaded(term, () => true, fonts(true).set)).toBe(false);
    expect(set).toEqual([]);
    expect(cleared()).toBe(0);
  });

  it("a_pane_closed_while_the_face_loaded_is_left_alone", async () => {
    const { term, set } = terminal();
    const loader = fonts(false);
    const measured = measureOnceLoaded(term, () => false, loader.set);
    loader.release();
    expect(await measured).toBe(false);
    expect(set).toEqual([]);
  });

  it("a_font_chosen_while_the_face_loaded_is_not_overwritten", async () => {
    const { term, set } = terminal();
    const loader = fonts(false);
    const measured = measureOnceLoaded(term, () => true, loader.set);
    term.options.fontFamily = "Menlo";
    loader.release();
    expect(await measured).toBe(false);
    expect(set).toEqual(["Menlo"]);
  });

  it("a_webview_without_a_font_set_does_nothing", async () => {
    const { term, set } = terminal();
    expect(await measureOnceLoaded(term, () => true, undefined)).toBe(false);
    expect(set).toEqual([]);
  });
});

describe("the default terminal font", () => {
  it("is_the_bundled_jetbrains_mono_at_13px", () => {
    expect(DEFAULT_APPEARANCE.fontFamily.startsWith('"JetBrains Mono",')).toBe(true);
    expect(DEFAULT_APPEARANCE.fontSize).toBe(13);
    // Behind it, so a powerlevel10k or starship glyph JetBrains Mono lacks still draws.
    expect(DEFAULT_APPEARANCE.fontFamily).toContain('"MesloLGS NF"');
  });

  it("a_record_holding_the_previous_default_gets_the_new_one", () => {
    const previous =
      '"MesloLGS NF", "JetBrainsMono Nerd Font", "Berkeley Mono", "JetBrains Mono", "Iosevka", ui-monospace, Menlo, monospace';
    expect(appearanceFromStored({ fontFamily: previous }).fontFamily).toBe(
      DEFAULT_APPEARANCE.fontFamily,
    );
  });

  it("a_font_somebody_chose_keeps_working", () => {
    const chosen = '"Berkeley Mono", ui-monospace, monospace';
    expect(appearanceFromStored({ fontFamily: chosen }).fontFamily).toBe(chosen);
  });
});
