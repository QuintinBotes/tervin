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
 * A declared value with its one indirection followed.
 *
 * jsdom hands back the literal `var(--surface-pad)` for a property written as one; the
 * custom property itself does resolve, so the chain is walked by hand. Asserting the
 * string would pass while the token said any number at all.
 */
function declared(el: Element, property: string): string {
  const value = getComputedStyle(el).getPropertyValue(property).trim();
  const token = /^var\((--[\w-]+)\)$/.exec(value);
  if (!token) return value;
  return getComputedStyle(document.documentElement).getPropertyValue(token[1]!).trim();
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

/** The shell's three children, in the order they are stacked. */
function zones(): { bar: HTMLElement; surface: HTMLElement; rail: HTMLElement } {
  const bar = document.querySelector("header");
  const surface = document.querySelector<HTMLElement>('[data-testid="surface-area"]');
  const rail = document.querySelector("footer");
  if (!bar || !surface || !rail) throw new Error("the shell is not on screen");
  return { bar: bar as HTMLElement, surface, rail: rail as HTMLElement };
}

/** The tab row, whichever of the four sides it is on. */
function tabRow(): HTMLElement {
  const strip = document.querySelector<HTMLElement>('[role="tablist"]');
  if (!strip) throw new Error("the tab row is not on screen");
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
  sheet.textContent = baseCss();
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

describe("zone 1 and zone 5, and the asymmetry between them", () => {
  /**
   * Every token a fill is allowed to name, and therefore every token a *rule* is not.
   *
   * Under Graphite a fill token in a border position looks like a slightly dark line
   * and passes review. Under Paper it is one or two levels off the page and the border
   * is simply not there — which is how the top bar's bottom rule, the status rail's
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

  it("paints_a_fill_on_the_status_rail_and_none_on_the_top_bar", async () => {
    await mountApp();
    const { bar, rail } = zones();

    // The bar sits on the page. `body` paints `--tervin-bg` and nothing in between
    // paints anything, which is what makes the bar and the surface area below it one
    // continuous field with a line across it rather than two stacked slabs.
    expect(
      chrome(bar).filter((d) => d.startsWith("background")),
      `The top bar has a fill. It is not a ceiling: a filled band at the top and a ` +
        `filled band at the bottom turn the window into a slab with a hole in it, and ` +
        `the hole is the terminal, which is the one surface Paper Chrome is built around.`,
    ).toEqual([]);

    // The rail has one, and it is the only zone that does.
    expect(chrome(rail).filter((d) => d.startsWith("background"))).toEqual([
      "background: var(--tervin-raised)",
    ]);
  });

  it("rules_both_zones_on_the_edge_that_faces_the_surface_area_and_in_the_divider_token", async () => {
    await mountApp();
    const { bar, rail } = zones();

    // One edge each, and they face each other. A bar ruled on both edges is a box.
    expect(chrome(bar).filter((d) => d.startsWith("border"))).toEqual([
      "border-bottom: 1px solid var(--tervin-line)",
    ]);
    expect(chrome(rail).filter((d) => d.startsWith("border"))).toEqual([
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

  it("never_makes_the_floor_the_brightest_surface_either_chrome_paints", async () => {
    await mountApp();
    const { rail } = zones();
    // Whatever the rail actually names, measured — rather than the token this expects
    // it to name, which is pinned at the end so that a rail moved to some other fill is
    // measured on its merits before it is compared with the answer.
    const railToken = tokenOf(chrome(rail).find((d) => d.startsWith("background")));
    expect(railToken, "the status rail declares no fill").not.toBeNull();

    for (const [index, theme] of CHROMES.entries()) {
      const surfaces = furniture(index);
      const brightest = Object.entries(surfaces).sort(
        (a, b) => relativeLuminance(b[1]) - relativeLuminance(a[1]),
      )[0]!;
      // A floor is not the brightest thing in a room. The rail was `--tervin-panel`
      // until spec 20.8, which is the brightest surface under both chromes — and under
      // Paper that is `#F8F6F1` against a `#F2EFE8` page, so the zone whose whole job
      // is to read as the floor was the one band lighter than everything around it.
      expect(
        { chrome: theme.name, brightest: brightest[0] },
        `The status rail is painted the brightest surface \`${theme.name}\` writes.`,
      ).not.toEqual({ chrome: theme.name, brightest: railToken });

      // And it is still separated from the page, in whichever direction that chrome
      // moves — down under Paper, up under Graphite. Equal to `--tervin-bg` would be a
      // rail with a line above it and nothing under the line.
      expect({ chrome: theme.name, same: surfaces[railToken!] === surfaces["--tervin-bg"] }).toEqual(
        { chrome: theme.name, same: false },
      );
    }

    // And the token itself, because two chromes both happening to satisfy the two
    // measurements above is not the same as the rail being painted `panel2`, which is
    // what Paper Chrome names and what a third chrome would have to honour.
    expect(railToken).toBe("--tervin-raised");
  });
});

describe("zone 2, the surface area", () => {
  it("keeps_the_status_rail_on_screen_under_four_hundred_lines_of_output", async () => {
    await mountApp();
    const paneId = firstPaneId();
    await waitFor(() => expect(feeds.length).toBe(1));

    await output(0, lines(1, 400), paneId, "line 400");
    // Non-vacuity: the assertions below say nothing about a pane with no output in it,
    // and a pane that never received any would pass all of them.
    expect(serialisePane(paneId)).toContain("line 1\r\n");

    const { bar, surface, rail } = zones();
    // The two fixed zones cannot be pushed, and the growing one cannot refuse to
    // shrink. `min-height: 0` is the whole claim: with the flex default of `auto` in
    // its place, 400 lines is taller than the window and the rail goes under the edge.
    expect(getComputedStyle(bar).flexGrow).toBe("0");
    expect(getComputedStyle(rail).flexGrow).toBe("0");
    expect(getComputedStyle(surface).flexGrow).toBe("1");
    expect(declared(surface, "min-height")).toBe("0px");
    // And the page has no scroll of its own to reach anything pushed off it, which is
    // what makes the paragraph above a defect rather than an inconvenience.
    for (const el of [document.documentElement, document.body, document.getElementById("root")]) {
      if (el) expect(getComputedStyle(el).overflow).toBe("hidden");
    }

    // The rail is still the last thing in the shell rather than merely still mounted.
    expect(rail.parentElement).toBe(surface.parentElement);
    expect(rail.parentElement!.lastElementChild).toBe(rail);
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
    // screenshot, which is also where `--topbar-h`'s 44 real pixels are settled.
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

    const { bar, surface, rail } = zones();
    // Between the bar and the surface area, not inside either — a notice is an
    // interruption rather than a zone. What matters is that it takes its space from the
    // region that grows: the bar keeps its height and the rail keeps its place.
    expect(surface.contains(notice)).toBe(false);
    expect(bar.contains(notice)).toBe(false);
    expect(declared(bar, "height")).toBe("52px");
    expect(rail.parentElement!.lastElementChild).toBe(rail);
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

    const positions: TabBarPosition[] = ["top", "bottom", "left", "right"];
    for (const position of positions) {
      act(() =>
        useWorkspace.setState((s) => ({
          appearance: { ...s.appearance, tabBarPosition: position },
        })),
      );

      const strip = tabRow();
      const tabs = Array.from(strip.querySelectorAll('[role="tab"]'));
      expect(tabs.length).toBeGreaterThan(0);

      // The row itself and every tab in it. A tab that looks like a button competes
      // with the well below for the eye, and the well is the subject of the zone.
      expect({ position, chrome: chrome(strip) }).toEqual({ position, chrome: [] });
      for (const tab of tabs) {
        expect({ position, chrome: chrome(tab) }).toEqual({ position, chrome: [] });
      }
    }
  });

  it("says_which_tab_is_selected_with_weight_and_colour_and_nothing_else", async () => {
    await mountApp();
    act(() => {
      const store = useWorkspace.getState();
      store.addTab();
      store.addPane(pane("pane_weighted"));
    });

    await waitFor(() => expect(document.querySelectorAll('[role="tab"]').length).toBe(2));
    const tabs = Array.from(document.querySelectorAll<HTMLElement>('[role="tab"]'));
    const selected = tabs.filter((t) => t.getAttribute("aria-selected") === "true");
    expect(selected).toHaveLength(1);

    for (const tab of tabs) {
      const isSelected = tab.getAttribute("aria-selected") === "true";
      expect({
        selected: isSelected,
        weight: tab.style.fontWeight,
        colour: tab.style.color,
      }).toEqual({
        selected: isSelected,
        weight: isSelected ? "600" : "400",
        colour: isSelected ? "var(--tervin-ink)" : "var(--tervin-muted)",
      });
    }
  });

  it("bounds_the_well_and_gives_the_pane_box_the_same_corner", async () => {
    await mountApp();

    const well = document.querySelector<HTMLElement>(".terminal-surface");
    const box = document.querySelector<HTMLElement>("[data-pane]");
    if (!well || !box) throw new Error("no pane is on screen");

    // A bounded region rather than a patch of the same colour as the chrome: an edge
    // and a corner, at the panel radius. The edge is the *well's* since spec 20.5 —
    // `--tervin-line` here was a chrome colour on the well's own boundary, which under
    // Paper drew a light hairline around a dark slab. What the ordering that token now
    // carries is worth is `well.dom.test.tsx`'s subject; this is the geometry.
    expect(declared(well, "border-radius")).toBe("8px");
    expect(well.style.border).toBe("1px solid var(--tervin-well-line)");

    // The focused pane's hairline is an outline on this box at `outline-offset: -1`,
    // which lands on the well's own border. An outline follows `border-radius`, so a
    // square box around a rounded well shows as four accent ticks across the corners.
    expect(declared(box, "border-radius")).toBe(declared(well, "border-radius"));
  });
});

describe("the tab row's keyboard hint", () => {
  /** The hint, read as the pairs it is drawn as. */
  function hints(): { id: string; chord: string; label: string }[] {
    const row = document.querySelector('[data-testid="zone-hint"]');
    if (!row) throw new Error("the tab row drew no keyboard hint");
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
});
