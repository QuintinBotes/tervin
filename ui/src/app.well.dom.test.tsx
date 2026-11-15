/**
 * @vitest-environment jsdom
 *
 * The well against what the workspace actually paints behind it.
 *
 * Spec 20.5's idea, and the reason it needs a mounted app rather than only the token table
 * `chrome.test.ts` measures: an ordering is a claim about a stack of elements, not about a
 * list of colours. A chrome could keep every token in the right order and a component
 * could still paint the box *behind* the well out of `--tervin-well` itself, or out of a
 * literal, and the ordering would be true of the palette and false of the screen. So the
 * well is found in the rendered tree and every ancestor that paints anything is walked,
 * resolved through the properties `applyChrome` wrote on the root, and measured.
 *
 * **What is measured changed when the design gained a second well, and this is where the
 * mounted half of that was decided.** The claim used to be *nothing behind the well is as
 * dark as the well*. It cannot be: the redesign lifts Graphite's ordinary well to
 * `#0F0E13` so that a program claiming the alternate screen has somewhere darker to go,
 * which puts the page at `#08080A` below it on purpose. The two claims that replace it are
 * the two things the old one was really protecting — that the floor is still a floor, and
 * that the well is still a *distinct* surface rather than a patch of the page.
 *
 * The second claim is the one 20.4 made structurally and this one makes observably: a
 * palette cannot light the well, because the colour xterm.js is handed for its background
 * is the theme's `--terminal` (spec 048) and every palette is drawn on it. Fifteen palettes, every chrome, read
 * off the viewport xterm painted.
 *
 * What jsdom cannot do, said plainly: it applies no stylesheet — `css` is off in
 * `vitest.config.ts` — so a background arriving from a class is invisible here. That is
 * why the third test measures *inline* colour tokens and `design/well.test.ts` measures
 * the `.well-strip` rules out of `base.css` directly. Neither composites anything, so
 * nothing here shows the well *looking* like a recess, and nobody has looked.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { useWorkspace } from "./lib/store";
import { CHROMES, GRAPHITE_CHROME_ID, PALETTES } from "./design/themes";

/**
 * The chromes a theme still puts on screen. Since spec 048 the window is Light or Dark,
 * which apply Paper and Glow; Graphite is no longer reachable and has no well to measure.
 */
const REACHED = CHROMES.filter((c) => c.id !== GRAPHITE_CHROME_ID);
import { isHexColor, relativeLuminance } from "./design/contrast";
import { toggleScrollback } from "./components/TerminalPane";
import { installThemeSheet, terminalPainted } from "./design/themesheet.testkit";

beforeAll(() => {
  installThemeSheet();
  installBrowserGaps();
  setWindowWidth(1440);
  // jsdom does not implement it and xterm calls it when a pane takes focus.
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  resetWorkspace();
  // A pane with a real `Terminal` in it, which is what paints the viewport the palette
  // claims below are read from. Without a backend id the pane mounts no terminal.
  vi.spyOn(api, "ptySpawn").mockImplementation(async () => ({
    pane_id: "backend-well",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  }));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A `var(--name)` used as a whole value, which is how every surface here paints. */
const TOKEN = /^var\(\s*(--[A-Za-z0-9_-]+)\s*\)$/;

/**
 * A bare theme-token background utility, with no variant before it and no opacity after:
 * a `hover:bg-accent` paints nothing at rest and a `bg-input/30` is not the token's colour.
 */
const BG_UTILITY =
  /(?:^|\s)bg-(background|card|popover|muted|accent|secondary|sidebar|terminal|terminal-card)(?=\s|$)/;

/** Every `var(--name)` anywhere inside a value, including inside a shorthand or a mix. */
const TOKENS = /var\(\s*(--[A-Za-z0-9_-]+)/g;

/** What `applyChrome` wrote for a property, read back off the root it wrote it on. */
function applied(name: string): string {
  // The chrome's own properties are written inline on the root; the redesign's tokens
  // (`--terminal`, spec 048) are `theme.css`'s, selected by the root's `dark` class.
  const value =
    document.documentElement.style.getPropertyValue(name).trim() ||
    getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  if (!value) throw new Error(`${name} is neither a property applyChrome wrote nor a theme token`);
  return value;
}

/**
 * The colour an element paints, as a measurable hex, or null when it paints nothing.
 *
 * Throws rather than skipping on a value it cannot measure. A surface behind the well
 * that paints a gradient or an `rgba()` is exactly the case this test exists to notice,
 * and quietly passing over it would leave the ordering unchecked for the one element
 * somebody had to be clever about.
 */
function painted(el: HTMLElement): string | null {
  // A redrawn surface paints with a theme utility (`bg-background`) rather than an inline
  // `var()`. jsdom applies no Tailwind, so the utility is read as the token it names.
  const utility = typeof el.className === "string" ? BG_UTILITY.exec(el.className) : null;
  const value =
    (el.style.background || el.style.backgroundColor || "").trim() ||
    (utility ? `var(--${utility[1]})` : "");
  if (!value) return null;
  if (isHexColor(value)) return value;
  const token = TOKEN.exec(value);
  if (!token) {
    throw new Error(
      `${el.tagName}.${el.className} paints ${JSON.stringify(value)}, which is neither a ` +
        `custom property nor a hex colour, so nothing can measure it against the well.`,
    );
  }
  const resolved = applied(token[1]!);
  if (!isHexColor(resolved)) {
    throw new Error(`${token[1]} resolved to ${JSON.stringify(resolved)}, which is not a hex`);
  }
  return resolved;
}

/** The well element every pane draws its terminal inside. */
function wellElement(): HTMLElement {
  const well = document.querySelector<HTMLElement>(".terminal-surface");
  if (!well) throw new Error("no pane is on screen, so there is no well to measure");
  return well;
}

/** Every ancestor of the well that paints something, innermost first. */
function behindTheWell(): Array<{ what: string; colour: string }> {
  const out: Array<{ what: string; colour: string }> = [];
  for (let node = wellElement().parentElement; node; node = node.parentElement) {
    const colour = painted(node);
    if (colour) out.push({ what: `${node.tagName}.${node.className || "(no class)"}`, colour });
  }
  return out;
}

/**
 * The colour xterm actually painted the well.
 *
 * `.xterm-scrollable-element` and not `.xterm-viewport`: since xterm.js 6.0.0 the
 * viewport is an empty div and the scrollable element that replaced it is what carries
 * the background xterm writes from `theme.background`.
 */
function viewportBackground(): string {
  const painted = document.querySelector<HTMLElement>(".xterm-scrollable-element");
  if (!painted) throw new Error("no terminal is mounted, so nothing was painted");
  return painted.style.backgroundColor;
}

describe("the well against the workspace behind it", () => {
  for (const chrome of REACHED) {
    it(`the_well_is_the_terminal_surface_and_the_darkest_thing_in_the_dark_${chrome.id}`, async () => {
      await mountApp();
      act(() => useWorkspace.getState().setAppearance({ theme: chrome.appearance }));

      // The pane paints the theme's `--terminal` since spec 048, light under the light
      // theme and the darkest surface under the dark one; it was the chrome's own well.
      const well = painted(wellElement());
      expect(well, "the pane paints no well at all").toBe(applied("--terminal"));

      const behind = behindTheWell();
      // Two: the fill between panes and the page under the whole workspace. Asserted so
      // a layout change that stops painting either cannot leave this test comparing an
      // empty list and reporting success.
      expect(
        behind.map((s) => s.what),
        `Nothing between the well and the page paints a background any more, so this ` +
          `test measures nothing. Find what replaced them and measure that instead.`,
      ).toHaveLength(2);
      // The page is the theme's `--background` since spec 048's phase 7 redrew the shell;
      // it was the chrome's own `--tervin-bg`.
      expect(behind.at(-1)!.colour, "the outermost painted surface is the page").toBe(
        applied("--background"),
      );

      // The owner's rule, at the level of the rendered stack: in the dark theme the
      // terminal is the darkest surface, so everything painted behind it is lighter. The
      // old floor here was the alt-screen well, which the redesign retired.
      if (chrome.appearance === "dark") {
        for (const surface of behind) {
          expect(
            relativeLuminance(surface.colour),
            `${surface.what} paints ${surface.colour}, which is not above the terminal at ${well}.`,
          ).toBeGreaterThan(relativeLuminance(well!));
        }
      }

      // And the well is a bounded surface rather than a patch of the page: it may not be
      // the colour of anything behind it.
      for (const surface of behind) {
        expect(
          surface.colour.toLowerCase(),
          `${surface.what} paints the well's own colour, so the terminal has no boundary ` +
            `with the workspace except its border.`,
        ).not.toBe(well!.toLowerCase());
      }
    });
  }

  it("no_palette_moves_the_colour_xterm_paints_the_well", async () => {
    await mountApp();

    for (const chrome of REACHED) {
      act(() => useWorkspace.getState().setAppearance({ theme: chrome.appearance }));
      for (const palette of PALETTES) {
        act(() => useWorkspace.getState().setAppearance({ themeId: palette.id }));
        expect(
          viewportBackground(),
          `${palette.name} moved the well under ${chrome.name}. The background belongs to ` +
            `the theme's \`--terminal\`: four of these palettes were drawn for a light page, ` +
            `and a palette able to carry its own background would put that page in the ` +
            `middle of the workspace.`,
        ).toBe(terminalPainted());
      }
    }
  });

  it("every_bar_drawn_inside_the_well_is_coloured_out_of_the_well", async () => {
    await mountApp();
    const paneId = useWorkspace.getState().tabs[0]!.activePaneId!;
    // A real bar inside the well, entered through the action the chord calls. The
    // scrollback strip is the one of the seven that needs no backend event to appear.
    act(() => {
      toggleScrollback(paneId);
    });
    const strip = document.querySelector<HTMLElement>('[data-testid="scrollback-strip"]');
    if (!strip) throw new Error("the pane did not enter scrollback, so no strip is up");
    expect(strip.className).toContain("well-strip");
    // Said plainly: one of the seven is on screen here, so the walk below proves the rule
    // against that one and against whatever else a pane mounts by default. The other six
    // need a `sudo` prompt, a broadcast, a dead supervisor or a Block, and each is driven
    // by the fixture that owns it. What is not left to chance is the shared half — the
    // `.well-strip` rules every one of them takes, measured in `design/well.test.ts`.

    // Everything on the well, minus the overlays: a menu and a modal are chrome that
    // happens to be positioned over a pane, and they are excluded by what they are
    // rather than by name — see `ContextMenu` and the two confirm dialogs.
    const inside = [...wellElement().querySelectorAll<HTMLElement>("*")].filter(
      (el) => !el.closest('[role="menu"], [role="dialog"]'),
    );
    expect(inside.length, "nothing is drawn inside the well, so this checks nothing")
      .toBeGreaterThan(0);

    const chromeOnly: string[] = [];
    for (const el of inside) {
      for (const [, name] of el.style.cssText.matchAll(TOKENS)) {
        // The well's own family, and the tokens that carry no colour at all — spacing,
        // type, radius, and the user's mono face.
        if (name!.startsWith("--tervin-well")) continue;
        if (!name!.startsWith("--tervin-") || name === "--tervin-font-mono") continue;
        chromeOnly.push(`${el.tagName}.${el.className || "(no class)"} reads ${name}`);
      }
    }
    expect(
      chromeOnly,
      `A surface inside the well is coloured from the chrome. The well does not move with ` +
        `the chrome — that is what makes a screenshot of output the same artefact under ` +
        `Paper as under Graphite — so a chrome colour here is near-black ink on a ` +
        `near-black bar the moment somebody switches to the light chrome.`,
    ).toEqual([]);
  });
});
