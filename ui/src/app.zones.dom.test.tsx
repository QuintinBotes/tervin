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
 *  - The keyboard hint is built from the keymap. Two chords in this repository's history
 *    were written out beside a control and went stale when the binding moved.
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
 * growing child that may shrink to zero, two fixed ones, and a page that does not
 * scroll — rather than as a measurement. The painted pixel is a screenshot's job and
 * spec 22 owns it. That division is the same one `topbar.dom.test.tsx` makes.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, waitFor } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import * as api from "./lib/api";
import { serialisePane } from "./components/TerminalPane";
import { formatChord, type BindingOverrides } from "./lib/keymap";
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
 * The shell's top bar is a Glow primitive, so the rule that gives it a bottom edge and no
 * fill is declared there rather than in `base.css`. Reading only one of the two sheets
 * would make the bar look like an element with no chrome at all, which is the answer this
 * file is here to tell apart from an element that deliberately paints nothing.
 */
function glowCss(): string {
  for (const candidate of ["ui/src/design/glow/glow.css", "src/design/glow/glow.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`glow.css was not found from ${process.cwd()}`);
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
  // A chain rather than one hop: `--radius-well` is `--radius-card` is
  // `--tervin-radius-card`, which `applyChrome` writes on the root. The bound is what
  // stops a cycle in a stylesheet hanging the run, and an unresolvable name is returned as
  // written so the assertion fails on the `var()` rather than on an empty string.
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

/** Override a binding the way Settings does, before `App` first renders. */
function withBindings(overrides: BindingOverrides): void {
  useWorkspace.setState({ keybindings: overrides });
}

/**
 * The three bands the asymmetry below is about.
 *
 * `floor` was a `<footer>` running the whole width of the window and is the 28px band under
 * the terminal well: it moved, and what it says about the chrome did not. The pair is still
 * a bar with no fill at the top and a painted band with a rule on the edge facing the
 * surface, which is the whole of the argument these tests hold.
 */
function zones(): { bar: HTMLElement; surface: HTMLElement; floor: HTMLElement } {
  const bar = document.querySelector("header");
  const surface = document.querySelector<HTMLElement>('[data-testid="surface-area"]');
  const floor = document.querySelector<HTMLElement>('[data-testid="statusbar"]');
  if (!bar || !surface || !floor) throw new Error("the shell is not on screen");
  return { bar: bar as HTMLElement, surface, floor };
}

/**
 * The pane tab row, whichever of the four sides it is on.
 *
 * Found by its own testid rather than by its role, because a `tablist` no longer names it:
 * the command bar's surface switcher is one, and so are the Terminal surface's composer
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
  sheet.textContent = `${baseCss()}\n${glowCss()}`;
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

describe("the bar and the floor, and the asymmetry between them", () => {
  /**
   * Every token a fill is allowed to name, and therefore every token a *rule* is not.
   *
   * Under Graphite a fill token in a border position looks like a slightly dark line
   * and passes review. Under Paper it is one or two levels off the page and the border
   * is simply not there, which is how the top bar's bottom rule, the status band's
   * top rule and the outline on three of the bar's own buttons all came to be drawn in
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

  it("paints_a_fill_on_the_status_bar_and_none_on_the_top_bar", async () => {
    await mountApp();
    const { bar, floor } = zones();

    // The bar sits on the page. `body` paints `--tervin-bg` and nothing in between
    // paints anything, which is what makes the bar and the surface area below it one
    // continuous field with a line across it rather than two stacked slabs.
    expect(
      chrome(bar).filter((d) => d.startsWith("background")),
      `The top bar has a fill. It is not a ceiling: a filled band at the top and a ` +
        `filled band at the bottom turn the window into a slab with a hole in it, and ` +
        `the hole is the terminal, which is the one surface Paper Chrome is built around.`,
    ).toEqual([]);

    // The floor has one, and it is the only band that does.
    expect(chrome(floor).filter((d) => d.startsWith("background"))).toEqual([
      "background: var(--tervin-raised)",
    ]);
  });

  it("rules_both_zones_on_the_edge_that_faces_the_surface_area_and_in_the_divider_token", async () => {
    await mountApp();
    const { bar, floor } = zones();

    // One edge each, and they face each other. A bar ruled on both edges is a box.
    expect(chrome(bar).filter((d) => d.startsWith("border"))).toEqual([
      "border-bottom: 1px solid var(--tervin-line)",
    ]);
    expect(chrome(floor).filter((d) => d.startsWith("border"))).toEqual([
      "border-top: 1px solid var(--tervin-line)",
    ]);
  });

  it("never_draws_an_edge_anywhere_in_the_top_bar_in_a_token_meant_for_a_fill", async () => {
    await mountApp();
    const { bar } = zones();

    const offenders: string[] = [];
    for (const el of [bar, ...Array.from(bar.querySelectorAll("*"))]) {
      for (const declaration of chrome(el)) {
        if (!declaration.startsWith("border")) continue;
        const token = tokenOf(declaration);
        if (token && FILL_TOKENS.includes(token)) {
          offenders.push(`${el.tagName.toLowerCase()}.${el.className} ${declaration}`);
        }
      }
    }
    expect(
      offenders,
      `A control in the top bar outlines itself in a fill token. \`.btn\` already ` +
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

      // And it is still separated from the page, in whichever direction that chrome
      // moves — down under Paper, up under Graphite. Equal to `--tervin-bg` would be a
      // band with a line above it and nothing under the line.
      expect({ chrome: theme.name, same: surfaces[railToken!] === surfaces["--tervin-bg"] }).toEqual(
        { chrome: theme.name, same: false },
      );
    }

    // And the token itself, because three chromes all happening to satisfy the two
    // measurements above is not the same as the band being painted `panel2`, which is
    // what Paper Chrome names and what a fourth chrome would have to honour.
    expect(railToken).toBe("--tervin-raised");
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

    const { bar, surface, floor } = zones();
    // The two fixed bands cannot be pushed, and the growing one cannot refuse to shrink.
    // `min-height: 0` is the whole claim: with the flex default of `auto` in its place,
    // 400 lines is taller than the window and the band under the well goes past the edge.
    // The bar is a grid row now rather than a flex item, so it does not grow by having no
    // `flex-grow` at all; the surface and the floor are still flex children of the column
    // the rail put beside them.
    expect(getComputedStyle(bar).flexGrow).toBe("0");
    expect(getComputedStyle(floor).flexGrow).toBe("0");
    expect(getComputedStyle(surface).flexGrow).toBe("1");
    expect(declared(surface, "min-height")).toBe("0px");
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
    // screenshot, which is also where `--topbar-h`'s 56 real pixels are settled.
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

    const { bar, surface, floor } = zones();
    // Outside all three, not inside any: a notice is an interruption rather than a band.
    // What matters first is that it takes no space from any of them: the bar keeps its
    // height, the band keeps its place, and the surface does not shorten.
    expect(surface.contains(notice)).toBe(false);
    expect(bar.contains(notice)).toBe(false);
    expect(floor.contains(notice)).toBe(false);
    expect(declared(bar, "height")).toBe("56px");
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

  it("draws_a_tab_row_with_no_border_background_or_radius_on_any_of_its_four_sides", async () => {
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
    // Scoped to the surface area: the command bar's surface switcher is a `tablist` too,
    // so a document-wide count is the five tabs plus the panes'.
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

      // And every tab that is *not* the selected one, which is the half of the old
      // claim that survives the redesign. What changed is the selected tab: it now
      // wears the well's fill and a rule on three of its four sides, so that the strip
      // and the rectangle below it read as one shape rather than two rows that happen
      // to be adjacent. See `the_selected_tab_is_the_near_end_of_the_well` below for
      // what it is allowed to draw. An unselected tab that grew chrome would be back to
      // a row of buttons competing with the well for the eye.
      for (const tab of unselected) {
        // Every colour it names is transparent, which is the claim: a tab that is not
        // the one you are looking at paints no edge and no fill.
        const style = (tab as HTMLElement).style;
        expect({
          position,
          background: style.background,
          sides: [
            style.getPropertyValue("border-top-color"),
            style.getPropertyValue("border-right-color"),
            style.getPropertyValue("border-bottom-color"),
            style.getPropertyValue("border-left-color"),
          ],
        }).toEqual({
          position,
          background: "transparent",
          sides: ["transparent", "transparent", "transparent", "transparent"],
        });

        // What is left after `chrome()` drops everything that paints nothing: a reserved
        // 1px border and the corner, both carried by every tab whether or not it is
        // selected. The border has to be reserved rather than absent, or gaining and
        // losing the selected tab's rule would move the eleven tabs after it sideways;
        // the corner rounds an edge that is transparent, so it rounds nothing. Neither
        // is a colour, and a colour is the only thing that could compete with the well.
        expect({ position, chrome: chrome(tab) }).toEqual({
          position,
          chrome: [
            "border-width: 1px",
            "border-top-width: 1px",
            "border-right-width: 1px",
            "border-bottom-width: 1px",
            "border-left-width: 1px",
            "border-style: solid",
            "border-top-style: solid",
            "border-right-style: solid",
            "border-bottom-style: solid",
            "border-left-style: solid",
            `border-radius: ${
              position === "left" || position === "right"
                ? "var(--radius-panel)"
                : position === "bottom"
                  ? "0 0 var(--radius-panel) var(--radius-panel)"
                  : "var(--radius-panel) var(--radius-panel) 0 0"
            }`,
          ],
        });
      }
    }
  });

  it("stands_its_tabs_on_the_edge_the_well_begins_at_and_floats_everything_else", async () => {
    await mountApp();

    // The half of "the selected tab is the near end of the well" that is about position
    // rather than about colour. The tab wears the well's fill, opens the border on the
    // edge that faces the well, and squares the two corners on it — and all three of
    // those describe a join that only exists if the tab is actually *touching* that
    // edge. Centred in the strip it floated, and the open edge was an opening onto a
    // pixel of chrome.
    const strip = tabRow();
    expect(strip.style.alignItems).toBe("flex-end");
    const tab = strip.querySelector<HTMLElement>('[role="tab"]')!;
    // Shorter than the strip, which is what leaves the shoulder above it. Written as the
    // two rungs rather than as numbers, so a change to either fails here and in
    // `design-doc.test.ts` together.
    expect(tab.style.height).toBe("var(--h-28)");
    expect(strip.style.height).toBe("var(--tabstrip-h)");

    // And everything in the row that is not a tab is centred instead, because it has no
    // join to make: a control resting on the same line reads as one more tab.
    //
    // Two entries rather than three. The keyboard hint left this row for the foot of the
    // terminal — a sentence beside a tab label competes with it and wins on width, which
    // is how the strip came to read `⌘B Toggle cor` next to `quintinbot…`. It is asserted
    // where it now lives, one describe down.
    for (const testid of ["tabstrip-files", "recording-note"]) {
      const el = document.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
      expect(el, `${testid} is gone from the tab row`).not.toBeNull();
      expect({ testid, align: el!.style.alignSelf }).toEqual({ testid, align: "center" });
    }
    // The hint is not in the strip at all, which is the half of the move that matters:
    // put back, it takes the width the tab labels needed.
    expect(strip.querySelector('[data-testid="zone-hint"]')).toBeNull();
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

  it("the_selected_tab_is_the_near_end_of_the_well_and_opens_the_edge_that_faces_it", async () => {
    await mountApp();

    for (const [position, open, corner] of [
      ["top", "border-bottom-color", "var(--radius-panel) var(--radius-panel) 0 0"],
      ["bottom", "border-top-color", "0 0 var(--radius-panel) var(--radius-panel)"],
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
      expect(tab.style.borderRadius).toBe(corner);
      // Three sides ruled, and the fourth open, because the well continues through it.
      // Read one side at a time, which is how the tab writes them: a `border` shorthand
      // holding a `var()` becomes a pending substitution as soon as one of its longhands
      // disagrees, and CSSOM then serialises every property it covers as an empty string
      // — so the three ruled sides would be asserted against nothing and would pass
      // however they were actually drawn.
      expect(tab.style.borderWidth).toBe("1px");
      expect(tab.style.borderStyle).toBe("solid");
      for (const side of [
        "border-top-color",
        "border-right-color",
        "border-bottom-color",
        "border-left-color",
      ]) {
        expect({ position, side, colour: tab.style.getPropertyValue(side) }).toEqual({
          position,
          side,
          colour: side === open ? "transparent" : "var(--tervin-line)",
        });
      }
    }
  });

  it("says_which_tab_is_selected_in_weight_and_colour_as_well_as_in_the_fill", async () => {
    await mountApp();
    act(() => {
      const store = useWorkspace.getState();
      store.addTab();
      store.addPane(pane("pane_weighted"));
    });

    // Scoped to the surface area: the command bar's surface switcher is a `tablist` too,
    // so a document-wide count is the five tabs plus the panes'.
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

    // The fill is what joins the tab to the well; the weight and the colour are what
    // say which tab is selected, and they are still here on their own account. A state
    // carried by a background alone is a state told by colour, which `DESIGN.md`
    // refuses — and a fill is exactly what a hovered row will one day also draw.
    for (const tab of tabs) {
      const isSelected = tab.getAttribute("aria-selected") === "true";
      expect({
        selected: isSelected,
        weight: tab.style.fontWeight,
        colour: tab.style.color,
      }).toEqual({
        selected: isSelected,
        weight: isSelected ? "600" : "400",
        colour: isSelected ? "var(--tervin-well-ink)" : "var(--tervin-muted)",
      });
    }
  });

  it("bounds_the_well_and_gives_the_pane_box_the_same_corner", async () => {
    await mountApp();

    const well = document.querySelector<HTMLElement>(".terminal-surface");
    const box = document.querySelector<HTMLElement>("[data-pane]");
    if (!well || !box) throw new Error("no pane is on screen");

    // A bounded region rather than a patch of the same colour as the chrome: an edge
    // and a corner, at the well's own radius. The edge is the *well's* since spec 20.5 —
    // `--tervin-line` here was a chrome colour on the well's own boundary, which under
    // Paper drew a light hairline around a dark slab. What the ordering that token now
    // carries is worth is `well.dom.test.tsx`'s subject; this is the geometry.
    //
    // 10 rather than the 8 this said for the life of the two-chrome split: the design
    // draws the pane at `border-radius:10px` and puts a button at 8, and the well is not
    // a button. `--radius-well` is its own name: an alias of the card's corner, which is
    // where the design's one 10 lives: see `design/token-values.test.ts`, which holds the
    // vocabulary and why the well does not simply read the overlay's.
    expect(declared(well, "border-radius")).toBe("10px");
    expect(well.style.border).toBe("1px solid var(--tervin-well-line)");

    // The focused pane's hairline is an outline on this box at `outline-offset: -1`,
    // which lands on the well's own border. An outline follows `border-radius`, so a
    // square box around a rounded well shows as four accent ticks across the corners.
    expect(declared(box, "border-radius")).toBe(declared(well, "border-radius"));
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

describe("the terminal's keyboard hint", () => {
  /** The hint, read as the pairs it is drawn as. */
  function hints(): { id: string; chord: string; label: string }[] {
    const row = document.querySelector('[data-testid="zone-hint"]');
    if (!row) throw new Error("zone 3 drew no keyboard hint");
    return Array.from(row.querySelectorAll<HTMLElement>("[data-hint]")).map((entry) => ({
      id: entry.getAttribute("data-hint")!,
      chord: entry.querySelector("kbd")?.textContent ?? "",
      // Everything after the cap, which is the binding's own label.
      label: (entry.textContent ?? "")
        .replace(entry.querySelector("kbd")?.textContent ?? "", "")
        .replace("·", "")
        .trim(),
    }));
  }

  it("names_the_chord_the_binding_actually_has_rather_than_a_written_one", async () => {
    await mountApp();
    expect(hints()).toEqual([
      { id: "pane.split.right", chord: formatChord("mod+d"), label: "Split right" },
      // ⌘B's label is the keymap's, and it says what ⌘B does. It read "Toggle Agents
      // surface" until zone 4 existed; the hint followed the keymap rather than being
      // edited, which is the whole reason it is built from ids.
      { id: "inspector.toggle", chord: formatChord("mod+b"), label: "Toggle context inspector" },
    ]);
  });

  it("follows_a_rebound_chord_into_the_hint", async () => {
    // ⌥⌘J is bound to nothing by default, so a hint reading it can only have come from
    // the override in force.
    withBindings({ "pane.split.right": "mod+alt+j" });
    await mountApp();

    expect(hints().map((hint) => hint.chord)).toEqual([
      formatChord("mod+alt+j"),
      formatChord("mod+b"),
    ]);
  });

  it("drops_an_action_left_unbound_rather_than_naming_it_with_no_key", async () => {
    // A deliberate unbinding. The sentence is about which key to press, so an entry
    // with no key is not a shorter version of it — and a stale chord would be worse
    // than both.
    withBindings({ "pane.split.right": null });
    await mountApp();

    expect(hints().map((hint) => hint.id)).toEqual(["inspector.toggle"]);
  });

  it("sits_under_the_panes_rather_than_in_the_row_holding_the_tab_labels", async () => {
    await mountApp();

    const hint = document.querySelector<HTMLElement>('[data-testid="zone-hint"]')!;
    // Not in the strip, and after the panes in document order — which is what "the foot
    // of the terminal" means in a column. The two are asserted separately because a hint
    // that had merely left the strip could have landed above the panes, where it would
    // push the terminal down instead of resting under it.
    expect(hint.closest('[role="tablist"]')).toBeNull();
    const panes = document.querySelector<HTMLElement>('[data-pane]')!;
    expect(panes.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Drawn from the stylesheet rather than from inline styles, so the well's own
    // material is what it is painted in — `frame-hint` in `base.css` carries the ground,
    // the hairline and the ink, and every one of them is a `--tervin-well-*` token.
    expect(hint.className).toBe("frame-hint");
  });
});

describe("the terminal's own stack, which used to be a frame", () => {
  it("holds_the_panes_and_the_hint_and_nothing_else_from_the_surface", async () => {
    await mountApp();

    const stack = document.querySelector<HTMLElement>('[data-testid="terminal-stack"]');
    if (!stack) throw new Error("the Terminal surface drew no stack of panes and hint");
    // The two things inside it, in the order they are read. One stack per window and not
    // one per pane: a split puts four wells inside this one column.
    expect(stack.contains(document.querySelector("[data-pane]"))).toBe(true);
    expect(stack.contains(document.querySelector('[data-testid="zone-hint"]'))).toBe(true);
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
