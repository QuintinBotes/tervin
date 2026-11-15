/**
 * @vitest-environment jsdom
 *
 * Zones 2 and 3: the surface area, and the terminal canvas inside it.
 *
 * Four claims, and they are the four things that break silently:
 *
 *  - The surface area is the only region that grows, and it can shrink to nothing. A
 *    flex item defaults to `min-height: auto`, which refuses to go below its content —
 *    so the moment that default comes back, a long run of output pushes the status rail
 *    off the bottom of a window that has `overflow: hidden` and cannot scroll to reach
 *    it. Nothing throws; the rail is simply gone.
 *  - Selecting a tab moves the workspace and disturbs nothing else. `TerminalPane`'s
 *    unmount closes its PTY, so a tab switch that unmounted the tab you left would end
 *    the command you started there.
 *  - The tab row carries no chrome in any of the four `tabBarPosition` settings. Three
 *    of the four are easy to forget, because only one of them is on screen while the
 *    work is being done.
 *  - The tab's status marker says what a tab's panes are doing in a shape and not only in
 *    a colour, and the strip's selected tab is the near end of the well.
 *
 * A fourth claim stood here until R3 — "the keyboard hint is built from the keymap", with
 * five tests under it — and it went with the hint. The row of key caps under the panes
 * carried two chords that the status strip and the command palette already carry, and the
 * design's terminal column has no band for it. The claim it made about building a hint
 * from ids rather than from literals is still held, one component over, by `KeyHintBar`'s
 * own tests in `app.keybindings.dom.test.tsx`.
 *
 * ## What is real here, and what is not
 *
 * The terminal is real: a real `Terminal`, opened, with real bytes arriving through the
 * `onOutput` callback `ptySpawn` is handed — the same path PTY output takes in the
 * product. Only the Tauri boundary is absent, exactly as in `terminal-scroll.dom.test.tsx`,
 * and for the reason `app.harness.tsx` gives: there is no browser path behind `invoke`,
 * and giving it one would mean shipping a workspace with no terminal in it.
 *
 * What jsdom cannot do is lay anything out. Nothing here reports a height in pixels, so
 * "the rail is still on screen" is asserted as the mechanism that puts it there — one
 * growing child that may shrink to zero, a fixed band under the well, a fixed sidebar
 * beside the surface, and a page that does not scroll — rather than as a measurement.
 * The painted pixel is a screenshot's job and spec 22 owns it.
 *
 * The sidebar is drawn in Tailwind utilities and no sheet installed here carries them, so
 * what is read of the new frame is the class that declares a thing rather than a computed
 * value. The Terminal surface is still the old interface, and its rules are still read
 * from the sheets below.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, waitFor } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import * as api from "./lib/api";
import { serialisePane } from "./components/TerminalPane";
import { formatChord } from "./lib/keymap";
import { useWorkspace, type Pane } from "./lib/store";
import { relativeLuminance } from "./design/contrast";
import { applyChrome, CHROMES } from "./design/themes";

/** The four sides the tab row can be on, as `Appearance` names them. */
type TabBarPosition = "top" | "bottom" | "left" | "right";

/**
 * The shipped stylesheet, found from the working directory.
 *
 * Installed rather than imported: the claims below are about what the cascade actually
 * puts on an element, so the rules have to be the ones the app ships. Both candidates
 * are tried because vitest's root is `ui/` while the command is normally run from the
 * repository root.
 */
function baseCss(): string {
  for (const candidate of ["ui/src/design/base.css", "src/design/base.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`base.css was not found from ${process.cwd()}`);
}

/**
 * The Glow stylesheet, installed beside the base one.
 *
 * What the Terminal surface is composed from is Glow primitives, so their edges and fills
 * are declared there rather than in `base.css`. Reading only one of the two sheets would
 * make such an element look like one with no chrome at all, which is the answer this file
 * is here to tell apart from an element that deliberately paints nothing.
 */
function glowCss(): string {
  for (const candidate of ["ui/src/design/glow/glow.css", "src/design/glow/glow.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`glow.css was not found from ${process.cwd()}`);
}

/**
 * The Terminal surface's own sheet, installed beside the other two.
 *
 * Zone 3 is this file's subject and part of zone 3's geometry is declared where the surface
 * that draws it lives — the band across the top of the centre column, and the `gap: 0` that
 * makes the three columns abut. Reading only the two shared sheets would leave `.row`'s 8px
 * gap standing in the cascade this file measures against, which is exactly the gutter the
 * v3 well was found floating in.
 */
function terminalCss(): string {
  for (const candidate of [
    "ui/src/surfaces/terminal/terminal.css",
    "src/surfaces/terminal/terminal.css",
  ]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`terminal.css was not found from ${process.cwd()}`);
}

/**
 * A declared value with its one indirection followed.
 *
 * jsdom hands back the literal `var(--surface-pad)` for a property written as one; the
 * custom property itself does resolve, so the chain is walked by hand. Asserting the
 * string would pass while the token said any number at all.
 */
function declared(el: Element, property: string): string {
  let value = getComputedStyle(el).getPropertyValue(property).trim();
  // A chain rather than one hop: `--radius-card` is `--tervin-radius-card`, which
  // `applyChrome` writes on the root. The bound is what stops a cycle in a stylesheet
  // hanging the run, and an unresolvable name is returned as written so the assertion fails
  // on the `var()` rather than on an empty string.
  for (let depth = 0; depth < 8; depth++) {
    const token = /^var\((--[\w-]+)\)$/.exec(value);
    if (!token) break;
    const next = getComputedStyle(document.documentElement)
      .getPropertyValue(token[1]!)
      .trim();
    if (next === "") break;
    value = next;
  }
  return value;
}

/**
 * Values that declare the absence of the thing they are declaring.
 *
 * The first four are how an element says it has no chrome. The rest are CSS's own
 * initial values, and they appear because jsdom expands a shorthand into every longhand
 * it covers — `button { background: none; border: none }` in base.css arrives as two
 * dozen declarations holding the defaults. Dropping them is what leaves the list holding
 * only what would actually paint.
 */
const PAINTS_NOTHING = new Set([
  "none",
  "transparent",
  "0",
  "0px",
  "initial",
  "medium",
  "currentcolor",
  "auto",
  "repeat",
  "scroll",
  "padding-box",
  "border-box",
  "0%",
  "0% 0%",
]);

/**
 * Every declaration reaching an element that paints an edge, a fill or a corner.
 *
 * Both sources are read, because chrome can arrive from either and the two failures look
 * identical on screen: the element's own inline style, and every rule in the installed
 * stylesheet whose selector matches it. `getComputedStyle` cannot answer this on its own
 * — jsdom does not expand an inline `border` shorthand, and reports `medium` for the
 * width of an element with no border at all — so the declarations are read rather than
 * the computed box.
 */
function chrome(el: Element): string[] {
  const found: string[] = [];
  const collect = (style: CSSStyleDeclaration) => {
    for (const property of Array.from(style)) {
      if (!/border|background|radius/.test(property)) continue;
      const value = style.getPropertyValue(property).trim();
      if (!value || PAINTS_NOTHING.has(value.toLowerCase())) continue;
      found.push(`${property}: ${value}`);
    }
  };

  for (const sheet of Array.from(document.styleSheets)) {
    for (const rule of Array.from(sheet.cssRules)) {
      if (!(rule instanceof CSSStyleRule)) continue;
      if (!el.matches(rule.selectorText)) continue;
      collect(rule.style);
    }
  }
  collect((el as HTMLElement).style);
  return found;
}

/**
 * The furniture a chrome paints, as hex, resolved through `applyChrome` itself.
 *
 * A detached element rather than a copy of the token table: `applyChrome` takes the
 * root to write onto, so handing it a `<div>` gives the real property-name → colour
 * mapping for one chrome without touching the document the test is mounted in. A
 * hand-written table here would be a second copy of the thing under test, and it would
 * agree with a mistake.
 *
 * `well` is in the set and every measurement below says so, because the well is a
 * surface the chrome paints and leaving it out would let the rail be measured against a
 * shorter list than the eye uses.
 */
function furniture(chromeIndex: number): Record<string, string> {
  const probe = document.createElement("div");
  applyChrome(CHROMES[chromeIndex]!, probe);
  const out: Record<string, string> = {};
  for (const property of [
    "--tervin-bg",
    "--tervin-panel",
    "--tervin-raised",
    "--tervin-overlay",
    "--tervin-block-hover",
    "--tervin-well",
  ]) {
    out[property] = probe.style.getPropertyValue(property);
  }
  return out;
}

/** The `--tervin-…` name a declaration reads, or null for a literal. */
function tokenOf(declaration: string | undefined): string | null {
  if (!declaration) return null;
  const match = /var\((--[\w-]+)\)/.exec(declaration);
  return match ? match[1]! : null;
}

/** Numbered lines, so the buffer's contents say where in the stream they came from. */
function lines(from: number, count: number): string {
  let out = "";
  for (let i = 0; i < count; i++) out += `line ${from + i}\r\n`;
  return out;
}

/**
 * The `onOutput` callbacks the mounted panes have been handed, in mount order.
 *
 * `SpawnRequest` carries no pane id — the backend answers with one of its own — so the
 * feeds are correlated by order, which is deterministic here: `TerminalSurface` mounts a
 * tab's panes the first time that tab is shown and never unmounts them, so the pane in
 * the first tab spawns at startup and a second tab's pane spawns when it is selected.
 * Every assertion that depends on the correlation also names the line it fed, so a
 * mis-correlation fails rather than passing against the wrong pane.
 */
let feeds: ((bytes: Uint8Array) => void)[] = [];

/** A pane record as the store holds one. */
function pane(id: string): Pane {
  return {
    id,
    title: "Shell",
    cwd: "/fixture",
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
}

/**
 * The three regions the asymmetry below is about.
 *
 * `side` is the sidebar, which is the fixed zone beside the surface since spec 048 took the
 * top bar away. `floor` was a `<footer>` running the whole width of the window and is the
 * 28px band under the terminal well: it moved, and what it says about the chrome did not.
 * The pair is a column ruled on the edge facing the surface and a painted band ruled on
 * the edge facing the surface, with nothing drawn over the surface at all.
 */
function zones(): { side: HTMLElement; surface: HTMLElement; floor: HTMLElement } {
  const side = document.querySelector<HTMLElement>('[data-testid="sidebar"]');
  const surface = document.querySelector<HTMLElement>('[data-testid="surface-area"]');
  const floor = document.querySelector<HTMLElement>('[data-testid="statusbar"]');
  if (!side || !surface || !floor) throw new Error("the shell is not on screen");
  return { side, surface, floor };
}

/**
 * The pane tab row, whichever of the four sides it is on.
 *
 * Found by its own testid rather than by its role, because a `tablist` does not name it:
 * Board's and History's views are one each, and so are the Terminal surface's composer
 * route pair and the dock's Threads or Roles choice, both drawn as a Glow `Segmented`.
 */
function tabRow(): HTMLElement {
  const strip = document.querySelector<HTMLElement>('[data-testid="pane-tab-strip"]');
  if (!strip) throw new Error("the pane tab row is not on screen");
  return strip;
}

/** The pane whose output the first tab is showing. */
function firstPaneId(): string {
  const id = useWorkspace.getState().tabs[0]?.activePaneId;
  if (!id) throw new Error("the workspace opened with no pane");
  return id;
}

/** Print into a pane the way a PTY does, and wait for the parser to catch up. */
async function output(feed: number, text: string, paneId: string, lastLine: string) {
  feeds[feed]!(new TextEncoder().encode(text));
  await waitFor(() => expect(serialisePane(paneId)).toContain(lastLine));
}

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that nothing collapses; width is 15.8's question, not this one.
  setWindowWidth(1400);
  const sheet = document.createElement("style");
  sheet.textContent = `${baseCss()}\n${glowCss()}\n${terminalCss()}`;
  document.head.append(sheet);
});

beforeEach(() => {
  resetWorkspace();
  feeds = [];
  // The Tauri boundary, and only it. Everything else in this file is the product:
  // `ptyClose` is spied because one claim below is that it was *not* called.
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feeds.push(onOutput);
    return {
      pane_id: `backend_${feeds.length}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

// `App` listens on `window` with capture, so an instance left mounted would keep
// answering after its test finished.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the sidebar and the floor, and the asymmetry between them", () => {
  /**
   * Every token a fill is allowed to name, and therefore every token a *rule* is not.
   *
   * Under Graphite a fill token in a border position looks like a slightly dark line
   * and passes review. Under Paper it is one or two levels off the page and the border
   * is simply not there, which is how the old top bar's bottom rule, the status band's
   * top rule and the outline on three of that bar's buttons all came to be drawn in
   * `panel2`. The list is the fills; the assertion is that no edge names one.
   */
  const FILL_TOKENS = [
    "--tervin-bg",
    "--tervin-panel",
    "--tervin-raised",
    "--tervin-overlay",
    "--tervin-hover",
    "--tervin-block-hover",
    "--tervin-well",
    "--tervin-well-raised",
  ];

  it("paints_a_fill_on_the_status_bar_and_draws_no_band_over_the_surface_area", async () => {
    await mountApp();
    const { side, surface, floor } = zones();

    // There was a bar here with no fill, and the claim was that a filled band at the top
    // and a filled band at the bottom turn the window into a slab with a hole in it. Spec
    // 048 settled it the other way round: there is no band at the top at all. So nothing
    // precedes the surface in its own column, nothing in the frame is a `banner`, and the
    // only thing beside that column is the sidebar.
    const column = surface.parentElement!;
    expect(column.firstElementChild, "something is drawn over the surface area").toBe(surface);
    const shell = document.querySelector('[data-testid="shell"]')!;
    expect(column.parentElement).toBe(shell);
    expect(shell.firstElementChild!.contains(side)).toBe(true);
    expect(shell.querySelector('[role="banner"]')).toBeNull();
    expect(
      [...shell.querySelectorAll("header")].filter((h) => !surface.contains(h)),
      "a header stands in the frame outside the surface it would belong to",
    ).toEqual([]);

    // The floor has a fill, and it is the only band that does.
    expect(chrome(floor).filter((d) => d.startsWith("background"))).toEqual([
      "background: var(--tervin-bg)",
    ]);
  });

  it("rules_both_zones_on_the_edge_that_faces_the_surface_area_and_the_floor_in_the_divider_token", async () => {
    await mountApp();
    const { side, floor } = zones();

    // One edge each, and each faces the surface. A zone ruled on two edges is a box.
    //
    // The sidebar's rule is the utility class, because that is where it is declared and no
    // sheet in this file carries Tailwind's output. Its colour is the theme's border
    // colour, which `tailwind.css` decides, so the token is asserted for the floor only
    // and the sidebar's is not claimed here.
    expect([...side.classList].filter((c) => /^border(-[trblxy])?$/.test(c))).toEqual(["border-r"]);
    expect(chrome(floor).filter((d) => d.startsWith("border"))).toEqual([
      "border-top: 1px solid var(--tervin-line)",
    ]);
  });

  it("never_draws_an_edge_anywhere_in_the_sidebar_in_a_token_meant_for_a_fill", async () => {
    await mountApp();
    const { side } = zones();

    // What this can see is narrower than it was over the top bar and is said rather than
    // implied: an inline style, and a rule in the three old sheets that reaches something
    // the sidebar draws out of the old vocabulary. A Tailwind utility is in neither.
    const offenders: string[] = [];
    for (const el of [side, ...Array.from(side.querySelectorAll("*"))]) {
      for (const declaration of chrome(el)) {
        if (!declaration.startsWith("border")) continue;
        const token = tokenOf(declaration);
        if (token && FILL_TOKENS.includes(token)) {
          offenders.push(`${el.tagName.toLowerCase()}.${el.getAttribute("class")} ${declaration}`);
        }
      }
    }
    expect(
      offenders,
      `A control in the sidebar outlines itself in a fill token. \`.btn\` already ` +
        `borders \`--tervin-line\`, so an override to a fill is a control asking to have ` +
        `no outline without saying so.`,
    ).toEqual([]);
  });

  it("never_makes_the_floor_the_brightest_surface_any_chrome_paints", async () => {
    await mountApp();
    const { floor } = zones();
    // Whatever the band actually names, measured, rather than the token this expects it
    // to name, which is pinned at the end so that a floor moved to some other fill is
    // measured on its merits before it is compared with the answer.
    const railToken = tokenOf(chrome(floor).find((d) => d.startsWith("background")));
    expect(railToken, "the status bar declares no fill").not.toBeNull();

    for (const [index, theme] of CHROMES.entries()) {
      const surfaces = furniture(index);
      const brightest = Object.entries(surfaces).sort(
        (a, b) => relativeLuminance(b[1]) - relativeLuminance(a[1]),
      )[0]!;
      // A floor is not the brightest thing in a room. The band that came before this one
      // was `--tervin-panel` until spec 20.8, which was the brightest surface under each of
      // the two chromes that shipped then, and under Paper that is `#F8F6F1` against a
      // `#F2EFE8` page, so the band whose whole job is to read as the floor was the one
      // lighter than everything around it.
      expect(
        { chrome: theme.name, brightest: brightest[0] },
        `The status bar is painted the brightest surface \`${theme.name}\` writes.`,
      ).not.toEqual({ chrome: theme.name, brightest: railToken });

      // **The claim that used to be here was that the band is separated from the page,
      // and it is overturned.** It read: "equal to `--tervin-bg` would be a band with a
      // line above it and nothing under the line", and it was written when this band was
      // a `<footer>` across the whole window, lying on the page. It is not that any more:
      // it is inside the Terminal surface's centre column, and what it is under is the
      // well. So the separation that matters is from the well, and that is what is
      // measured. The design composites `rgba(10,11,15,0.7)` over `--well: #0D0E14` to
      // `#0B0C10`, which is Glow's page to within a step per channel — the design's own
      // band *is* the page showing through, and a flat chrome has nothing behind it to
      // show through with.
      expect({
        chrome: theme.name,
        same: surfaces[railToken!] === surfaces["--tervin-well"],
      }).toEqual({ chrome: theme.name, same: false });
    }

    // And the token itself, because three chromes all happening to satisfy the two
    // measurements above is not the same as the band being painted the page. It was
    // `--tervin-raised` until the v3 design pass: under Glow that is `#0E0F16` against a
    // `#0D0E14` well, one step *above* the thing it sits under where the design is two
    // below it, which is a floor that reads as a shelf.
    expect(railToken).toBe("--tervin-bg");
  });
});

describe("zone 2, the surface area", () => {
  it("keeps_the_status_bar_on_screen_under_four_hundred_lines_of_output", async () => {
    await mountApp();
    const paneId = firstPaneId();
    await waitFor(() => expect(feeds.length).toBe(1));

    await output(0, lines(1, 400), paneId, "line 400");
    // Non-vacuity: the assertions below say nothing about a pane with no output in it,
    // and a pane that never received any would pass all of them.
    expect(serialisePane(paneId)).toContain("line 1\r\n");

    const { side, surface, floor } = zones();
    // The band under the well cannot be pushed, and the growing region cannot refuse to
    // shrink. `min-height: 0` is the whole claim: with the flex default of `auto` in its
    // place, 400 lines is taller than the window and the band goes past the edge.
    //
    // The frame is Tailwind utilities since spec 048, and no sheet here carries them, so
    // the frame's half is read as the class that declares it: `flex-1` is the one region
    // that grows, `min-h-0` is the permission to shrink, and it has to be on every box
    // from the surface out to the shell, because one that refused anywhere in the chain
    // would push the band past the bottom edge just as surely. The sidebar's wrapper is
    // `flex-none`: the fixed zone is beside the surface now and takes no height from it.
    expect(getComputedStyle(floor).flexGrow).toBe("0");
    expect([...surface.classList]).toEqual(expect.arrayContaining(["flex-1", "min-h-0"]));
    const shell = document.querySelector('[data-testid="shell"]')!;
    for (let el: Element | null = surface; el; el = el === shell ? null : el.parentElement) {
      expect(
        el.classList.contains("min-h-0"),
        `${el.getAttribute("class")} between the surface area and the window does not ` +
          `allow itself to shrink`,
      ).toBe(true);
    }
    expect(surface.parentElement!.classList.contains("flex-1")).toBe(true);
    expect(side.parentElement!.classList.contains("flex-none")).toBe(true);
    // And the page has no scroll of its own to reach anything pushed off it, which is
    // what makes the paragraph above a defect rather than an inconvenience.
    for (const el of [document.documentElement, document.body, document.getElementById("root")]) {
      if (el) expect(getComputedStyle(el).overflow).toBe("hidden");
    }

    // The band is still the last thing in the terminal's own column rather than merely
    // still mounted. It is not a sibling of the surface area any more and that is the
    // move: it belongs to the centre column of the Terminal surface, under the well it
    // describes, rather than to the window.
    expect(surface.contains(floor)).toBe(true);
    expect(floor.parentElement!.lastElementChild).toBe(floor);

    // And every ancestor between it and the surface area re-establishes the same
    // `min-height`, which is what the extra nesting costs: a column that refused to shrink
    // anywhere in the chain would push the band past the bottom edge just as surely.
    for (let el = floor.parentElement; el && el !== surface; el = el.parentElement) {
      expect(
        declared(el, "min-height"),
        `${el.className || "(no class)"} between the band and the surface area does not ` +
          `allow itself to shrink`,
      ).toBe("0px");
    }
  });

  it("gaps_the_zones_inside_it_by_the_same_number_it_is_inset_by", async () => {
    await mountApp();
    const { surface } = zones();

    // The gutter between the canvas and the window and the gutter between the canvas
    // and the inspector are the same measurement, which is what makes the two zones
    // read as sitting in one field rather than one inside a frame the other is outside.
    expect(declared(surface, "gap")).toBe("14px");

    // The inset itself is written from the same token in the same declaration, and it
    // is not asserted here because it cannot be: jsdom drops any *shorthand* whose
    // value is a `var()` — `padding` goes, `gap` and `height` survive — so the element
    // reports a padding of 0 whatever the source says. Asserting the token instead
    // would be asserting nothing about the element. The painted inset is spec 22's
    // screenshot.
    expect(
      getComputedStyle(document.documentElement).getPropertyValue("--surface-pad").trim(),
    ).toBe("14px");
  });

  it("leaves_a_notice_outside_the_two_fixed_zones_rather_than_inside_the_growing_one", async () => {
    await mountApp();
    act(() => useWorkspace.getState().pushNotice("A backend call failed."));

    const notice = await waitFor(() => {
      const found = document.querySelector('[data-testid="notice"]');
      if (!found) throw new Error("the notice was not drawn");
      return found;
    });

    const { side, surface, floor } = zones();
    // Outside all three, not inside any: a notice is an interruption rather than a band.
    // What matters first is that it takes no space from any of them: the sidebar keeps its
    // width, the band keeps its place, and the surface does not shorten. The fixed zones
    // are the sidebar beside the surface and the band under the well; the bar that was the
    // third went with spec 048, and its 56px with it.
    expect(surface.contains(notice)).toBe(false);
    expect(side.contains(notice)).toBe(false);
    expect(floor.contains(notice)).toBe(false);
    expect(side.parentElement!.style.getPropertyValue("--sidebar-width")).toBe("256px");
    expect(floor.parentElement!.lastElementChild).toBe(floor);

    // And where it now is: out of flow entirely, at the foot of the window.
    //
    // It was a full-bleed rail between the surface and the footer, and the move is asserted
    // rather than left to drift back because the rail's position had an argument of its own
    //: a notice is not a zone, so a band under the surface was as defensible as a band
    // over it. What settles it is what a band costs: the rail was `flex: none` above a
    // region that grows, so every row it gained came out of the terminal, and the rows that
    // caused it are the ones nobody has read yet. A stack that floats costs nothing.
    const host = document.querySelector<HTMLElement>('[data-testid="toast-host"]')!;
    expect(host.contains(notice)).toBe(true);
    expect(getComputedStyle(host).position).toBe("fixed");
    // `pointer-events: none` on the stack, so the gaps between sentences do not swallow a
    // press aimed at the terminal underneath. This is the one thing drawn over the well,
    // and it may not take the pointer with it.
    expect(getComputedStyle(host).pointerEvents).toBe("none");
  });
});

describe("zone 3, the terminal canvas", () => {
  it("selecting_a_tab_leaves_the_other_tab_s_pane_running", async () => {
    await mountApp();
    const first = firstPaneId();
    await waitFor(() => expect(feeds.length).toBe(1));
    await output(0, lines(1, 400), first, "line 400");

    // A second tab, with a pane of its own. It mounts — and spawns — when it is first
    // shown, which is what makes `feeds[1]` its pane and not a second feed for the first.
    act(() => {
      const store = useWorkspace.getState();
      store.addTab();
      store.addPane(pane("pane_second"));
    });
    // Read after the writes, not from the snapshot they were called on: `getState`
    // returns the state as it was, and the tab this adds does not exist in it.
    const second = useWorkspace.getState().tabs[1]!.id;
    await waitFor(() => expect(feeds.length).toBe(2));
    await output(1, lines(900, 4), "pane_second", "line 903");

    // Back to the first tab, which is the move the claim is about.
    act(() => useWorkspace.getState().setActiveTab(useWorkspace.getState().tabs[0]!.id));

    // The pane that was left is untouched: its buffer still holds everything that was
    // printed into it, and nothing closed its PTY. `TerminalPane`'s unmount closes the
    // session, so a switch that unmounted the tab you left would end the command you
    // started there — and the failure looks like a tab that has simply gone quiet.
    // `?? ` rather than a bare read: `serialisePane` answers null for a pane that is no
    // longer mounted, which is the exact failure this claims cannot happen, and the
    // sentence says so instead of the assertion complaining about a null.
    expect(serialisePane("pane_second") ?? "the pane was unmounted").toContain("line 903");
    expect(serialisePane(first) ?? "the pane was unmounted").toContain("line 400");
    expect(vi.mocked(api.ptyClose)).not.toHaveBeenCalled();
    // And the switch really happened, so the assertions above are about a workspace
    // that moved rather than one that never left.
    expect(useWorkspace.getState().activeTabId).not.toBe(second);
  });

  it("draws_no_chrome_on_the_row_and_separates_two_tabs_with_a_rule_rather_than_a_gap", async () => {
    await mountApp();
    // A second tab, so that the loop below has an unselected one to look at. With one
    // tab open every tab in the row is the selected tab, the `continue` inside skips it,
    // and the assertion this test exists for is never reached — a walk over an empty
    // list, which is the failure mode `terminal-surfaces.test.ts` puts floors under.
    act(() => {
      const store = useWorkspace.getState();
      store.addTab();
      store.addPane(pane("pane_unselected"));
    });
    // Scoped to the pane tab strip: a `tablist` is not only the panes', so a
    // document-wide count is whatever else draws tabs plus the panes'.
    await waitFor(() =>
      expect(
        document.querySelectorAll('[data-testid="pane-tab-strip"] [role="tab"]').length,
      ).toBe(2),
    );

    const positions: TabBarPosition[] = ["top", "bottom", "left", "right"];
    for (const position of positions) {
      act(() =>
        useWorkspace.setState((s) => ({
          appearance: { ...s.appearance, tabBarPosition: position },
        })),
      );

      const strip = tabRow();
      const tabs = Array.from(strip.querySelectorAll('[role="tab"]'));
      const unselected = tabs.filter((t) => t.getAttribute("aria-selected") !== "true");
      expect({ position, tabs: tabs.length, unselected: unselected.length }).toEqual({
        position,
        tabs: 2,
        unselected: 1,
      });

      // The row itself, which is still nothing at all. A fill here would read as a
      // toolbar the tabs are sitting in, and the well below is the subject of the zone.
      expect({ position, chrome: chrome(strip) }).toEqual({ position, chrome: [] });

      // And no gap, in either arrangement: the rule between two tabs is the separation
      // now, and a rule with five pixels of nothing on each side of it is a third thing
      // in the row rather than an edge between two. `.row` declares a real 8px, so the
      // zero here is cancelling something rather than restating a default.
      expect({ position, gap: strip.style.gap }).toEqual({ position, gap: "0px" });

      // And every tab that is *not* the selected one.
      //
      // **This claim was overturned by the v3 design pass and the old one is written out
      // here so the change is legible.** It used to be that an unselected tab painted
      // nothing at all — no fill and four transparent edges — while the selected one
      // carried a 1px rule on three sides and a 12px panel corner, with the tabs held
      // apart by a 5px gap. `Tervin.dc.html:203` draws the opposite arrangement: every
      // tab carries `border-right: 1px solid var(--bd)`, the tabs abut, and there is no
      // corner anywhere in the strip. The separator moved from the gap to the rule, which
      // is why an unselected tab now paints one edge; what it still does not paint is a
      // fill, which is the half of the old claim that was actually about competing with
      // the well. A 12px panel corner on a 29px control was the other half and it was a
      // defect on its own account, named in the parent change list against the palette
      // pill.
      for (const tab of unselected) {
        expect({ position, background: (tab as HTMLElement).style.background }).toEqual({
          position,
          background: "transparent",
        });

        // One rule, on the strip's own axis, so that what separates two tabs is the same
        // line whichever of the four sides the strip is on. No corner and no reserved
        // border: every tab carries this edge whether or not it is selected, so gaining
        // and losing a selection moves nothing sideways.
        expect({ position, chrome: chrome(tab) }).toEqual({
          position,
          chrome: [
            `${
              position === "left" || position === "right" ? "border-bottom" : "border-right"
            }: 1px solid var(--tervin-line)`,
          ],
        });
      }
    }
  });

  it("fills_the_strip_with_its_tabs_and_floats_everything_else", async () => {
    await mountApp();

    // The half of "the selected tab is the near end of the well" that is about position
    // rather than about colour. The tab wears the well's fill and carries the selection
    // mark on the edge that faces the well, and both describe a join that only exists if
    // the tab is actually *touching* that edge.
    //
    // **The tab used to be a rung shorter than the strip and stood on its lower edge,
    // leaving a pixel of shoulder above it; that is overturned here.** The design's tab
    // is the strip's own height (`Tervin.dc.html:201`, `:203` — 36 and 36) with the row
    // stretched, so the fill runs the whole band and the 2px mark sits exactly on the
    // line the well starts at. A shoulder is a second edge a pixel away from that line.
    const strip = tabRow();
    expect(strip.style.alignItems).toBe("stretch");
    const tab = strip.querySelector<HTMLElement>('[role="tab"]')!;
    // One rung for both, written as the token rather than as a number so that the strip
    // and its tabs cannot move apart. The rung is the design's 36 now: `--tabstrip-h`
    // reads `--h-36` rather than declaring a height, which it was free to do once R3
    // stopped the pane header being the other end of one shape with it.
    expect(tab.style.height).toBe("var(--tabstrip-h)");
    expect(strip.style.height).toBe("var(--tabstrip-h)");

    // And everything in the row that is not a tab is centred instead, because it has no
    // join to make: a control resting on the same line reads as one more tab.
    //
    // Two entries rather than three. The keyboard hint left this row for the foot of the
    // terminal — a sentence beside a tab label competes with it and wins on width, which
    // is how the strip came to read `⌘B Toggle cor` next to `quintinbot…`. R3 then
    // removed it from the foot as well, so there is no longer a third thing to assert the
    // absence of: a `queryByTestId` for it would pass against a component that does not
    // exist, which is an assertion that can never fail.
    for (const testid of ["tabstrip-files", "recording-note"]) {
      const el = document.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
      expect(el, `${testid} is gone from the tab row`).not.toBeNull();
      expect({ testid, align: el!.style.alignSelf }).toEqual({ testid, align: "center" });
    }
  });

  it("says_on_the_tab_that_a_name_was_typed_rather_than_only_in_its_tooltip", async () => {
    await mountApp();
    const before = tabRow().querySelector<HTMLElement>('[role="tab"]')!;
    expect(before.textContent).not.toContain("pinned");

    // The rename is what pins it: from then on the tab keeps this name whatever the
    // program in its pane calls itself, which is a difference from every other tab in
    // the strip and was visible only by hovering.
    act(() => {
      useWorkspace.getState().renameTab(useWorkspace.getState().tabs[0]!.id, "deploy");
    });

    await waitFor(() => {
      const tab = tabRow().querySelector<HTMLElement>('[role="tab"]')!;
      expect(tab.textContent).toContain("deploy");
      expect(tab.textContent).toContain("pinned");
    });
    // The word is the mark and the sentence is the tooltip, which is the split this row
    // makes everywhere: there is no room in a tab for the reason.
    const mark = [...tabRow().querySelectorAll("span")].find(
      (span) => span.textContent === "pinned",
    );
    expect(mark?.getAttribute("title")).toBe(
      "This name was typed, so no program in the tab may change it.",
    );
  });

  it("puts_the_explorer_toggle_at_the_end_of_the_strip_and_says_which_way_it_is", async () => {
    await mountApp();

    const files = document.querySelector<HTMLButtonElement>('[data-testid="tabstrip-files"]');
    if (!files) throw new Error("the tab strip has no files toggle");
    expect(tabRow().contains(files)).toBe(true);

    // One word for what it is, and the state in `aria-pressed` rather than in the label.
    // A control whose word changes under the pointer is one whose width moves when you
    // use it, and one whose label has to be read twice to work out which way round it is
    // — the explorer's own header carries three of those and this is deliberately not a
    // fourth. That claim is unchanged by the chord now printed in front of it: the chord
    // is the same string in both states, so nothing here moves when the toggle is used.
    //
    // The chord is *in the label* rather than only in the tooltip, which the redesign
    // draws and this row is the right place for: zone 3 is where the product teaches its
    // keys — the argument `ZoneHint` beside it is built on — and a tooltip teaches nobody
    // who has not already decided to hover. Read from the binding at both ends, so a
    // rebind moves the label and this assertion together and neither can go stale.
    const chord = formatChord("mod+shift+e");
    expect(files.textContent).toBe(`${chord} files`);
    expect(files.getAttribute("aria-pressed")).toBe("false");
    expect(files.title).toContain("Show the file explorer");
    expect(files.title).toContain(chord);

    act(() => files.click());

    await waitFor(() =>
      expect(useWorkspace.getState().appearance.explorerVisible).toBe(true),
    );
    // Re-queried rather than re-read: the strip re-renders under `display: none` while
    // another surface is up, and React is free to hand back a different node for the
    // same button. Holding the first one would assert against an element that has left
    // the document.
    const pressed = document.querySelector<HTMLButtonElement>(
      '[data-testid="tabstrip-files"]',
    )!;
    expect(pressed.getAttribute("aria-pressed")).toBe("true");
    expect(pressed.title).toContain("Hide the file explorer");
    expect(document.querySelector('[data-testid="explorer-column"]')).not.toBeNull();
  });

  it("the_selected_tab_is_the_near_end_of_the_well_and_marks_the_edge_that_faces_it", async () => {
    await mountApp();
    // A second tab, so the last assertion in the loop — that an unselected tab carries no
    // mark — is a walk over something rather than over an empty list.
    act(() => {
      const store = useWorkspace.getState();
      store.addTab();
      store.addPane(pane("pane_unmarked"));
    });
    await waitFor(() =>
      expect(
        document.querySelectorAll('[data-testid="pane-tab-strip"] [role="tab"]').length,
      ).toBe(2),
    );

    for (const [position, edge] of [
      ["top", "bottom"],
      ["bottom", "top"],
      ["left", "right"],
      ["right", "left"],
    ] as const) {
      act(() =>
        useWorkspace.setState((s) => ({
          appearance: { ...s.appearance, tabBarPosition: position },
        })),
      );
      const tab = tabRow().querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
      if (!tab) throw new Error(`no tab is selected with the strip on ${position}`);

      // The well's own fill and the well's own ink, not the chrome's. Under Paper the
      // chrome's ink is near-black and the well is not, so a tab wearing the well's
      // background and the chrome's text would be unreadable in exactly one theme.
      expect(tab.style.background).toBe("var(--tervin-well)");
      expect(tab.style.color).toBe("var(--tervin-well-ink)");
      // No corner anywhere on it. The design draws none (`Tervin.dc.html:203`), and the
      // 12px this used to carry was `--radius-panel` on a 29px control, which is a panel's
      // corner on something that is not a panel.
      expect({ position, corner: tab.style.borderRadius }).toEqual({ position, corner: "" });

      // The 2px gradient along the edge that faces the well, which is the design's own
      // active mark (`Tervin.dc.html:206`, `:595`). A gradient on a *selected* element is
      // what `DESIGN.md` permits — state and focus only — and it is drawn as a child
      // rather than as a border so that it does not change the box the tabs after it are
      // laid out in.
      const mark = tab.querySelector<HTMLElement>("[data-tab-mark]");
      expect(mark, `the selected tab carries no mark with the strip on ${position}`).not.toBeNull();
      expect({ position, fill: mark!.style.background }).toEqual({
        position,
        fill: "var(--tervin-gradient)",
      });
      // Two pixels thick across the strip's own axis, and pinned to the edge that faces
      // the well. The thickness is a width down the side of the window and a height
      // along the top or the bottom of it, which is the one arrangement rotated.
      const thickness = position === "left" || position === "right" ? "width" : "height";
      expect({ position, edge: mark!.style[edge], thick: mark!.style[thickness] }).toEqual({
        position,
        edge: "0px",
        thick: "2px",
      });

      // And no unselected tab draws one, which is what makes it a mark rather than a
      // decoration on the row.
      for (const other of tabRow().querySelectorAll('[role="tab"][aria-selected="false"]')) {
        expect({ position, marks: other.querySelectorAll("[data-tab-mark]").length }).toEqual({
          position,
          marks: 0,
        });
      }
    }
  });

  it("says_which_tab_is_selected_without_changing_the_width_of_any_tab", async () => {
    await mountApp();
    act(() => {
      const store = useWorkspace.getState();
      store.addTab();
      store.addPane(pane("pane_weighted"));
    });

    // Scoped to the pane tab strip: a `tablist` is not only the panes', so a
    // document-wide count is whatever else draws tabs plus the panes'.
    await waitFor(() =>
      expect(
        document.querySelectorAll('[data-testid="pane-tab-strip"] [role="tab"]').length,
      ).toBe(2),
    );
    const tabs = Array.from(
      document.querySelectorAll<HTMLElement>('[data-testid="pane-tab-strip"] [role="tab"]'),
    );
    const selected = tabs.filter((t) => t.getAttribute("aria-selected") === "true");
    expect(selected).toHaveLength(1);

    // The fill is what joins the tab to the well and the ink is what says which tab it
    // is. **The weight that used to be the third channel is gone, and this is the claim
    // that replaced it.** It was 600 on the selected tab and it cost no layout while the
    // label was monospaced — 600 and 400 draw on one advance there. The label is the
    // interface's proportional face now, which is the design's (`Tervin.dc.html:203`
    // sets a size and no family, and `:593` sets no weight), and in a proportional face
    // the weight is a width: the tab gaining it and the tab losing it would both change
    // size on every switch, sliding every tab after them under a pointer that had not
    // moved. A state told by colour alone is what `DESIGN.md` refuses, and that is not
    // what is left — the 2px mark asserted above is a position, not a hue.
    for (const tab of tabs) {
      const isSelected = tab.getAttribute("aria-selected") === "true";
      expect({
        selected: isSelected,
        weight: tab.style.fontWeight,
        colour: tab.style.color,
      }).toEqual({
        selected: isSelected,
        weight: "",
        colour: isSelected ? "var(--tervin-well-ink)" : "var(--tervin-muted)",
      });
    }
  });

  it("says_what_a_tabs_panes_are_doing_in_a_shape_and_not_only_in_a_colour", async () => {
    await mountApp();
    const paneId = firstPaneId();
    const marker = () =>
      tabRow().querySelector<HTMLElement>('[role="tab"] [data-tab-activity]')!;
    const read = () => ({
      glyph: marker().textContent,
      tone: marker().className,
      said: marker().getAttribute("aria-label"),
    });

    // **Why this is a glyph and not the 5px dot it replaced.** The dot carried five
    // states in five colours and no shape, which is `CLAUDE.md`'s "colour as the only
    // statement of a state": the sentence existed in `title` and `aria-label` and nowhere
    // a sighted reader could see it. The design's own tab marker is a bracketed mono
    // glyph for exactly that reason — it is readable at 10.5px because the brackets give
    // it an outline — and the colour is a second channel rather than the only one.
    //
    // **The fact it carries is activity, not worktree dirtiness.** The design's glyph is
    // the porcelain's (`Tervin.dc.html:476-478`), and that fact is already on screen once,
    // in the tab band's git chip, at the same `[!?]`. A tab is a pane tree rather than a
    // repository — several tabs can sit in one worktree and a pane that has `cd`-ed out
    // of the project sits in none — so a dirty mark per tab would be one fact drawn N
    // times while the bell, the running command and the finish, which are per-tab and are
    // news, had nowhere left to go.
    expect(read(), "a resting tab").toEqual({
      glyph: "[ ]",
      tone: "tone-muted",
      said: null,
    });

    // The ladder, in the order it is answered, each rung outranking the one below it.
    act(() =>
      useWorkspace.setState((s) => ({
        panes: { ...s.panes, [paneId]: { ...s.panes[paneId]!, exited: true } },
      })),
    );
    await waitFor(() =>
      expect(read(), "a pane that has exited").toEqual({
        glyph: "[×]",
        tone: "tone-muted",
        said: "A pane in this tab has exited",
      }),
    );

    act(() =>
      useWorkspace.setState({
        finishedBlocks: {
          [paneId]: { blockId: "b1", paneId, command: "pnpm test", status: "failed" },
        },
      }),
    );
    await waitFor(() =>
      expect(read(), "a command that failed out of sight").toEqual({
        glyph: "[✗]",
        tone: "tone-red",
        said: "Finished (failed): pnpm test",
      }),
    );

    act(() =>
      useWorkspace.setState({
        finishedBlocks: {
          [paneId]: { blockId: "b1", paneId, command: "pnpm test", status: "succeeded" },
        },
      }),
    );
    await waitFor(() => expect(read().glyph, "a command that succeeded").toBe("[✓]"));
    expect(read().tone).toBe("tone-green");

    act(() =>
      useWorkspace.setState({
        runningBlocks: {
          b2: { blockId: "b2", paneId, command: "cargo build", startedAt: 1 },
        },
      }),
    );
    await waitFor(() =>
      expect(read(), "a command still running").toEqual({
        glyph: "[…]",
        tone: "tone-teal",
        said: "Still running: cargo build",
      }),
    );

    act(() =>
      useWorkspace.setState((s) => ({
        panes: { ...s.panes, [paneId]: { ...s.panes[paneId]!, bell: true } },
      })),
    );
    await waitFor(() =>
      expect(read().glyph, "a program ringing the bell outranks the rest").toBe("[!]"),
    );
    expect(read().tone).toBe("tone-amber");
  });

  it("sets_a_tab_label_in_the_interface_face_and_its_marker_in_the_chromes_own_mono", async () => {
    await mountApp();
    const tab = tabRow().querySelector<HTMLElement>('[role="tab"]')!;

    // The design's tab label inherits the sheet's sans (`Tervin.dc.html:203` sets a size
    // and no family); ours set `--font-mono`, which is the face the *user* chose for
    // their shell. A tab is chrome, and chrome is not drawn in the terminal's face.
    expect(tab.style.fontFamily, "the tab label is still in the terminal's face").toBe("");
    expect(tab.style.fontSize).toBe("var(--text-control)");

    // The marker beside it is machine vocabulary and stays monospaced, in the chrome's
    // own mono rather than the terminal's: the glyph vocabulary includes ✓ and ✗, and a
    // user's shell font is not required to have either.
    const marker = tab.querySelector<HTMLElement>("[data-tab-activity]")!;
    expect(marker.style.fontFamily).toBe("var(--font-meta)");
  });

  it("draws_the_well_as_its_column_with_no_corner_and_no_resting_border", async () => {
    await mountApp();

    const well = document.querySelector<HTMLElement>(".terminal-surface");
    const box = document.querySelector<HTMLElement>("[data-pane]");
    if (!well || !box) throw new Error("no pane is on screen");

    // **This test used to assert the opposite and the claim was overturned by a
    // photograph.** It said `bounds_the_well_and_gives_the_pane_box_the_same_corner`: a
    // radius-10 well with a `1px solid var(--tervin-well-line)` rim, on the argument that a
    // well is "a bounded region rather than a patch of the same colour as the chrome". What
    // the real window showed at 1440x900 is that the argument was being made against the
    // wrong background — the well was a rounded, bordered panel floating in a column with
    // 50px of page either side of it, and the design (`Tervin.dc.html:199`) draws the well
    // as the `<section>` that *is* the column: `background: var(--well)`, no border, no
    // radius, no gutter.
    //
    // The well is still bounded and it is still its own material: what bounds it is the
    // rule each neighbour already carries — `.terminal-band`'s `border-bottom` above, the
    // Threads column's `border-right` and the dock's `border-left` beside it, the
    // composer's `border-top` below. Each edge drawn once, by the chrome side of it.
    // `--tervin-well-line` did not go with it; it is still the well's boundary with the
    // chrome wherever one is drawn, and four readers still draw one: the command echo, the
    // ANSI swatch, and the palette editor in each of its two places.
    expect(declared(well, "border-radius")).toBe("");
    expect(well.style.border).toBe("");
    expect(well.style.borderRadius).toBe("");

    // The pane box's corner went with the well's, and it was only ever the well's: the
    // focused-pane hairline is an `outline` at `outline-offset: -1` and an outline follows
    // `border-radius`, so the box carried the radius to stop a square ring showing as four
    // accent ticks across a rounded corner. Square well, square ring, nothing to agree.
    expect(declared(box, "border-radius")).toBe("");
  });

  it("leaves_no_gutter_between_the_well_and_the_columns_beside_it", async () => {
    // The other half of the same finding, and the half that measured 50px a side. The
    // chevrons that collapse the two side columns stood in full-height columns of their own
    // between the Threads column and the panes, with `.row`'s 8px gap on each side of each.
    // They are in the band across the top of the centre column now, so the three columns
    // abut and the well is the width of its own.
    await mountApp();

    const row = document
      .querySelector<HTMLElement>('[data-testid="terminal-stack"]')
      ?.closest<HTMLElement>(".terminal-columns");
    if (!row) throw new Error("the Terminal surface drew no column row");
    expect(getComputedStyle(row).gap).toBe("0px");

    // Both controls are still on screen and both are still outside the column they close,
    // which is the claim that made them live on the edge in the first place.
    const band = document.querySelector<HTMLElement>(".terminal-band");
    if (!band) throw new Error("the Terminal surface drew no band");
    for (const id of ["terminal-threads-toggle", "terminal-dock-toggle"]) {
      const control = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
      expect(control, `${id} is not on screen`).not.toBeNull();
      expect(band.contains(control), `${id} is not in the band`).toBe(true);
    }
    expect(band.contains(document.querySelector('[data-testid="terminal-threads"]'))).toBe(
      false,
    );
    expect(band.contains(document.querySelector('[data-testid="terminal-dock"]'))).toBe(false);
  });
});

describe("zone 3's other column, the file explorer", () => {
  /** A listing shaped like a repository root, with one entry git forgets. */
  const LISTING: api.DirEntry[] = [
    {
      name: "src",
      path: "/repo/src",
      is_dir: true,
      hidden: false,
      ignored: false,
      symlink: false,
    },
    {
      name: "target",
      path: "/repo/target",
      is_dir: true,
      hidden: false,
      ignored: true,
      symlink: false,
    },
  ];

  it("says_an_entry_is_ignored_in_a_word_and_not_only_in_the_ink", async () => {
    vi.spyOn(api, "fsListDir").mockResolvedValue(LISTING);
    await mountApp();
    act(() => {
      const store = useWorkspace.getState();
      store.setAppearance({ explorerVisible: true, explorerShowIgnored: true });
    });

    await waitFor(() => expect(document.body.textContent).toContain("target"));

    // One suffix, on the one row that earns it. The quieter ink was carrying "git forgets
    // this" alone, and a state told by colour is one that reaches assistive technology as
    // nothing at all and reads as "disabled" to anyone who has not learnt the convention.
    const marks = [...document.querySelectorAll('[data-testid="tree-ignored"]')];
    expect(marks.map((m) => m.textContent)).toEqual(["ignored"]);
    // Not hidden from the accessibility tree, which is the half the word exists for.
    expect(marks[0]!.getAttribute("aria-hidden")).toBeNull();
  });

  it("says_what_a_refresh_re_read_and_what_it_still_will_not_do", async () => {
    vi.spyOn(api, "fsListDir").mockResolvedValue(LISTING);
    await mountApp();
    act(() => useWorkspace.getState().setAppearance({ explorerVisible: true }));
    await waitFor(() => expect(document.body.textContent).toContain("src"));

    const refresh = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (b) => b.textContent === "Refresh",
    );
    if (!refresh) throw new Error("the explorer has no refresh control");
    act(() => refresh.click());

    // A control whose whole effect is that rows are re-read said nothing, and re-reading
    // an unchanged directory draws exactly what was there before — so a press that worked
    // and a press that did nothing looked identical. The second sentence is the one worth
    // the space: a refresh button is where somebody asks why they had to press it.
    //
    // The wording moved with the behaviour. It said "Refresh dropped the cache", which was
    // wrong twice over: there is no cache, `load` always calls `fs_list_dir`, and what the
    // button had actually been doing was collapsing the tree, which is why it was reported
    // as not working. It now re-reads every open directory and leaves them open.
    await waitFor(() =>
      expect(useWorkspace.getState().notices).toContainEqual(
        expect.stringContaining("Re-read every open directory"),
      ),
    );
    // Found rather than taken by index: this harness leaves the host's own calls
    // unstubbed, so the rail already holds a sentence about something else.
    const said = useWorkspace
      .getState()
      .notices.find((n) => n.startsWith("Re-read every open directory"))!;
    // Still says what it will not do, which is the half worth keeping: there is no
    // watcher, and the tree is a moment stale until something asks it again. What
    // changed is that "something" now includes the window regaining focus, so the
    // sentence names that rather than leaving a reader to press the button to find out.
    expect(said).toContain("No watcher");
    expect(said).toContain("re-reads on focus");
  });
});

describe("the terminal's own stack, which used to be a frame", () => {
  it("holds_the_panes_and_nothing_else_from_the_surface", async () => {
    await mountApp();

    const stack = document.querySelector<HTMLElement>('[data-testid="terminal-stack"]');
    if (!stack) throw new Error("the Terminal surface drew no stack of panes");
    // One thing inside it now, and one stack per window rather than one per pane: a split
    // puts four wells inside this one column. **The keyboard hint was the second thing
    // here and R3 removed it** — the design's terminal column is four boxes and this row
    // of key caps was a fifth, carrying two chords that the status strip and the command
    // palette already carry. The claim the name used to make was "the panes and the hint";
    // what is left is the stronger half, that the stack holds the panes and no furniture.
    expect(stack.contains(document.querySelector("[data-pane]"))).toBe(true);
    // And the strip is outside it. The tabs name the terminal; they are not in it.
    expect(stack.querySelector('[role="tablist"]')).toBeNull();

    // **No frame, and that absence is the assertion.** This was a bordered, rounded
    // rectangle drawn in the accent with the terminal inside it, at a corner of its own.
    // The v3 design's first idea is that the well *is* the surface, so a rectangle around
    // it says the terminal is a thing placed on a page. Both the class and its corner went;
    // a rule matching either would be the frame back under another name.
    expect(document.querySelector(".workspace-frame")).toBeNull();
    expect(chrome(stack).filter((d) => d.startsWith("border"))).toEqual([]);
    expect(
      getComputedStyle(document.documentElement).getPropertyValue("--radius-frame").trim(),
      "the frame's corner is declared again",
    ).toBe("");
  });

  it("carries_no_filter_transform_or_partial_opacity_on_itself_or_any_ancestor", async () => {
    // The one rule in this file that is about frame rate rather than about shape. xterm's
    // canvas and WebGL renderers draw into their own layers, and any of the three forces
    // the compositor to rasterise that layer a second time: on WebGL it drops the fast
    // path outright, and on canvas it resamples the grid — a terminal rendered blurry.
    //
    // Asserted over the *ancestors* because that is where it would be added: nobody puts a
    // fade on the terminal, they put one on a container that happens to hold it. The
    // inactive-pane dim is the shape a fade has to take instead, and it is a sibling layer
    // over the pane rather than an opacity on it, so it is a descendant here and correctly
    // not caught.
    //
    // The walk starts at the stack rather than at the frame, and the chain it climbs is
    // longer than it was: the shell is a grid holding a grid now, and every one of those
    // containers is somewhere a fade could be written.
    await mountApp();
    const stack = document.querySelector<HTMLElement>('[data-testid="terminal-stack"]')!;

    const offenders: string[] = [];
    for (let el: HTMLElement | null = stack; el; el = el.parentElement) {
      const style = getComputedStyle(el);
      const where = `${el.tagName.toLowerCase()}.${el.className || "(no class)"}`;
      for (const property of ["filter", "transform", "backdrop-filter"]) {
        const value = style.getPropertyValue(property).trim();
        if (value && value !== "none") offenders.push(`${where} — ${property}: ${value}`);
      }
      const opacity = style.getPropertyValue("opacity").trim();
      if (opacity && opacity !== "" && Number(opacity) < 1) {
        offenders.push(`${where} — opacity: ${opacity}`);
      }
    }

    expect(
      offenders,
      "A filter, a transform or a partial opacity on the terminal's stack or one of its " +
        "ancestors makes the compositor rasterise xterm's layer a second time. Put the " +
        "effect on a sibling layer over the pane, the way the inactive-pane dim is drawn.",
    ).toEqual([]);
  });

  it("keeps_the_three_forbidden_properties_out_of_every_rule_the_chain_wears", async () => {
    // The stylesheet half, which the DOM walk above cannot make: a rule could gain one of
    // these behind a media query or a state selector that this mount never enters, and the
    // walk would report a clean tree.
    //
    // It read one rule, `.workspace-frame`, because one element carried the whole chain's
    // chrome. There is no such element now, so what is read is every class the chain
    // actually wears, which is a stricter check than the one it replaces, and it is the
    // reason the frame's departure did not quietly cost this claim.
    await mountApp();
    const stack = document.querySelector<HTMLElement>('[data-testid="terminal-stack"]')!;
    const sheet = `${baseCss()}\n${glowCss()}`.replace(/\/\*[\s\S]*?\*\//g, "");

    const classes = new Set<string>();
    for (let el: HTMLElement | null = stack; el; el = el.parentElement) {
      for (const name of el.classList) classes.add(name);
    }
    expect(classes.size, "the terminal's chain wears no classes at all").toBeGreaterThan(0);

    for (const name of classes) {
      const rule = new RegExp(`\\.${name}\\s*\\{([^}]*)\\}`).exec(sheet);
      if (!rule) continue;
      for (const property of ["filter:", "transform:", "opacity:"]) {
        expect(rule[1]!, `.${name} declares ${property} on the terminal's own chain`).not.toContain(
          property,
        );
      }
    }
  });
});
