/**
 * @vitest-environment jsdom
 *
 * The component vocabulary, rendered — once under each chrome.
 *
 * `design/components.test.ts` reads the pinned numbers out of `base.css` and out of the
 * sources. That is a claim about declarations; this is the claim spec 20.9 actually asks
 * for, which is that every component in `docs/COMPONENTS.md` **exists on screen** and
 * comes out the same under Paper and under Graphite.
 *
 * The two halves catch different things. A stylesheet rule for a component nothing
 * renders is dead code that reads as a system; a component that renders differently
 * under two of them is the failure Paper Chrome is built to prevent: *a component never
 * branches on theme, only tokens do.* So the markup under one chrome is compared against
 * the markup under the other, character for character, and a theme reaching a `? :`
 * anywhere in a component fails here rather than in a screenshot nobody takes.
 *
 * Two regions are cut out of that comparison and both are in Settings → Appearance, which
 * is the one surface whose *subject* is the chrome: the chrome picker and the terminal
 * palette previews. Neither is a component branching on a theme — each is a report about
 * one — and `comparable` below has the argument. The test after it asserts both regions
 * are genuinely there and genuinely chrome-dependent, so the exclusion cannot be hiding a
 * control that stopped working.
 *
 * **The real components, with the real store.** Nothing here is a fixture standing in
 * for a surface: `ApprovalSheet`, `ContextInspector`, `CommandPalette` and
 * `SettingsSurface` are the shipped modules, seeded through `useWorkspace` exactly as the
 * app seeds them, and the theme is applied with `applyTheme`, the same call `App`
 * makes in its own effect.
 *
 * **What this cannot say.** jsdom lays nothing out and resolves no `var()`, so "the
 * decisions are 30 pixels tall" and "the well slab is darker than the card" are both a
 * screenshot's job and spec 22 owns them. What is asserted is which component is on
 * screen, which classes it wears, what text it puts there, and that neither changes with
 * the chrome.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView, applyTheme, type Theme } from "../lib/store";
import { ApprovalSheet } from "./ApprovalSheet";
import { ContextInspector } from "./ContextInspector";
import { PasteHistory } from "./PasteHistory";
import { SettingsSurface } from "../surfaces/settings/SettingsSurface";
import { terminalSurface } from "../design/themes";

/** The two themes a window is drawn in. System resolves to one of them. */
const THEMES: Theme[] = ["dark", "light"];

/**
 * A command naming a secret rather than carrying one.
 *
 * Spec 20.9's own example, kept verbatim, because the claim below is about this exact
 * shape: the runtime sends the line the user would have typed, and the expansion of
 * `$DATABASE_URL` exists only inside the process that will run it.
 */
const COMMAND = "sqlx migrate run --database-url $DATABASE_URL";

/** What the variable would expand to. Never sent, never rendered, asserted absent. */
const SECRET = "postgres://tervin:hunter2@db.internal:5432/prod";

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_pinned",
    profileId: "profile_1",
    runtimeId: "claude-code",
    title: "Run the pending migration",
    state: "waiting_for_permission",
    events: [],
    capabilities: { tier: "enhanced_cli" } as unknown as api.Capabilities,
    permissions: null,
    info: null,
    paneId: null,
    ...over,
  };
}

function request(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  return {
    id: "req-pinned",
    action: COMMAND,
    kind: "command",
    cwd: "/Users/dev/proj",
    host: "local",
    thread_id: "thr_pinned",
    actor: "claude",
    risk: {
      level: "high",
      categories: ["database_write"],
      reasons: ["Alters a schema in a production database"],
      side_effects: ["The schema is migrated forward"],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Writes to a database named by an environment variable.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }, { scope: "workspace" }],
    ...over,
  };
}

function changed(path: string): api.FileStatus {
  return {
    path,
    original_path: null,
    stage: "unstaged",
    index_change: null,
    worktree_change: "modified",
  };
}

/**
 * The store state that puts every component in this file's scope on screen at once.
 *
 * Deterministic in every field a rendering can reach — no `Date.now()`, no random id —
 * because the second half of this file compares two renderings character by character.
 */
function seed(): void {
  useWorkspace.setState({
    surface: "terminal",
    appearance: DEFAULT_APPEARANCE,
    systemAppearance: null,
    threads: { thr_pinned: thread() },
    activeThreadId: "thr_pinned",
    pendingApprovals: [request()],
    deferredApprovalId: null,
    inspectorOpen: true,
    inspectorForceClosed: false,
    inspectorPin: null,
    paletteOpen: true,
    gitStatus: {
      branch: "main",
      upstream: null,
      ahead: 0,
      behind: 0,
      files: [changed("crates/rules-engine/src/lib.rs"), changed("ui/src/design/base.css")],
      worktrees: [],
    } as unknown as api.RepoStatus,
    tabs: [],
    panes: {},
    activeTabId: null,
    blocks: [],
    agents: null,
    notices: [],
    tasks: [],
    environment: undefined,
  });
}

beforeAll(() => {
  // jsdom implements neither, and the palette and the settings dialog both call them to
  // keep a selected row in view. Stubbed rather than guarded in the components: both
  // exist in every real browser and in the WebView Tervin ships, so a guard would be
  // defensive code for a condition that cannot occur in production.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(seed);
afterEach(() => {
  cleanup();
  // The chrome is written on the document root, which outlives a `cleanup()`. Left
  // behind, one test's chrome would decide what the next one renders into.
  document.documentElement.removeAttribute("style");
});

/**
 * Render every surface in this file's scope under one theme, into one container.
 *
 * Both halves of what "under a theme" means, because the app has both: `applyTheme`
 * writes the root's classes, and `appearance.theme` is the record Settings reports from.
 * Writing only the first would leave Settings naming the other theme while the root said
 * otherwise, which is a state the product cannot be in: `App` derives the call from the
 * record.
 */
function renderAll(theme: Theme) {
  const appearance = { ...DEFAULT_APPEARANCE, theme };
  applyTheme(appearance, null);
  useWorkspace.setState({ appearance });
  return render(
    <>
      <ApprovalSheet />
      <ContextInspector />
      {/* The picker whose list empties when a query matches nothing, which is how the
          empty state below is reached. The command palette stood here until spec 048
          phase 2 moved it to the stock dialog and out of this vocabulary. */}
      <PasteHistory />
      <SettingsSurface />
    </>,
  );
}

/** The terminal surface a theme paints, as `TERMINAL_SURFACES` names it. */
function well(theme: Theme): string {
  return terminalSurface(theme === "dark").background;
}

/** A hex colour in the form jsdom serialises an inline `background` back out as. */
function rgb(hex: string): string {
  const n = Number.parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
}

/** Every terminal-palette preview in the rendering, as the button that draws one. */
function palettePreviews(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll('[data-testid^="palette-weakest-"]')]
    .map((el) => el.closest("button"))
    .filter((el): el is HTMLButtonElement => el !== null);
}

/**
 * The markup with the two regions a chrome is *allowed* to change removed.
 *
 * Both are in Settings → Appearance, which is the one surface whose subject is the
 * chrome, and neither is a component branching on a theme — each is a **report about**
 * the chrome, which is the distinction Paper Chrome's rule actually draws:
 *
 *  - The chrome picker. Saying which chrome is in force is the whole reason it exists,
 *    and its swatches draw every chrome's colours whichever one is on, so the swatch is
 *    the same markup whichever is on and only `aria-pressed` moves.
 *  - The terminal-palette previews, which spec 20.4 deliberately draws on the *real*
 *    well: a palette shown on a surface the terminal never has is a preview of something
 *    the user will not get, and the four light palettes' problem is only visible on the
 *    well they will actually be read through. The weakest-ratio figure beside each one is
 *    measured against that same well, so it moves with it.
 *
 * Removed by node rather than by rewriting colours in the string, because a textual
 * substitution would also rewrite the picker's swatches — which must *not* move — and
 * would then be hiding the one thing it was aimed at. The test below asserts both
 * regions are genuinely there and genuinely chrome-dependent, which is what stops this
 * from concealing a control that stopped working.
 */
function comparable(container: HTMLElement): string {
  const clone = container.cloneNode(true) as HTMLElement;
  // The Theme row's segments: which one is pressed is the theme in force, by design.
  for (const el of clone.querySelectorAll('[data-testid="settings-theme"]')) el.remove();
  for (const el of palettePreviews(clone)) el.remove();
  return canonicalIds(clone.innerHTML);
}

/**
 * React's generated ids, renumbered from zero, so two renderings can be compared at all.
 *
 * `useId` counts up across every root in the process rather than restarting per render,
 * so the second mounting of an identical tree gets `_r_45_` where the first got `_r_35_`.
 * Nothing about that is a component branching on the chrome, which is what this file
 * exists to catch, and leaving it in makes every comparison here fail the moment any
 * component in the vocabulary renders an id at all. Glow's `Field` is the first that
 * does: its `<label for>` is the whole reason it exists, and `Button` and `Toggle` only
 * ever put theirs in the markup while they are disabled, which is why this went unnoticed
 * until Settings was composed from the library.
 *
 * Renumbered rather than stripped, and in order of first appearance: a rendering with a
 * *different number* of generated ids, or with the same ids in a different order, still
 * differs here. What is thrown away is the offset and nothing else.
 */
function canonicalIds(html: string): string {
  const seen = new Map<string, string>();
  return html.replace(/_r_[0-9a-z]+_/g, (id) => {
    if (!seen.has(id)) seen.set(id, `_id_${seen.size}_`);
    return seen.get(id)!;
  });
}

/**
 * Every component `docs/COMPONENTS.md` pins, as the selector that finds one.
 *
 * The list is the document's table. A component that stops rendering — because a surface
 * was rewritten, or because a class was renamed and one call site missed — fails here
 * naming itself, which is the failure `surfaces.dom.test.tsx` was written for one class
 * of and this file is written for the other.
 */
const VOCABULARY: Array<[name: string, selector: string]> = [
  // Spec 048 phase 7 redrew all four surfaces mounted here on the stock components, so the
  // list names what they are drawn from now: each Glow class it pinned before (`.btn` and
  // its variants, `.chip`, `.dot`, `.fact-list`, `.command-echo`, `.file-link`,
  // `.overlay-surface`, `.label`, `.meta`) has its new-system counterpart below.
  // `design/tailwind-usage.test.ts` holds what they may wear.
  ["button", "button[data-slot=button]"],
  ["state chip", "[data-slot=badge]"],
  ["switch", "[data-slot=switch]"],
  ["segmented control", "[data-slot=toggle-group]"],
  ["select", "[data-slot=select-trigger]"],
  ["text input", "input[data-slot=input]"],
  ["key cap", "kbd[data-slot=kbd]"],
  ["fact list", "dl"],
  ["fact key", "dl dt"],
  ["command echo", 'code[data-testid="inspector-command"]'],
  ["changed-file link", 'button[data-testid="inspector-changed-file"]'],
  // The approval sheet's card and the stock dialog the paste history opens in: the two
  // dialogs among these four surfaces, which `.overlay-surface` used to name together.
  ["overlay surface", '[data-testid="approval-sheet-card"]'],
  ["dialog", "[data-slot=command-dialog]"],
  ["empty row", "[data-slot=empty-row]"],
];

describe("every pinned component, under each theme", () => {
  for (const theme of THEMES) {
    it(`renders_the_whole_vocabulary_under_${theme}`, () => {
      renderAll(theme);
      // The document rather than the container: a stock dialog portals into `body`.
      const missing = VOCABULARY.filter(([, selector]) => !document.body.querySelector(selector)).map(
        ([name]) => name,
      );
      expect(
        missing,
        `docs/COMPONENTS.md pins a component that nothing renders under ${theme}. A ` +
          `rule for a component no surface draws is dead code that reads as a system.`,
      ).toEqual([]);
    });
  }

  it("draws_the_same_markup_under_both_themes_because_no_component_branches_on_the_theme", () => {
    const reference = comparable(renderAll(THEMES[0]!).container);
    expect(reference.length, "nothing was rendered to compare").toBeGreaterThan(500);

    for (const theme of THEMES.slice(1)) {
      cleanup();
      seed();
      expect(
        comparable(renderAll(theme).container),
        `A component rendered differently under ${theme} than under ` +
          `${THEMES[0]!}. The one rule of this design system is that a component ` +
          `never branches on the theme, only tokens do, because a branch is what ` +
          `makes a screenshot under one theme stop describing the other.`,
      ).toBe(reference);
    }
  });

  it("makes_both_of_the_differences_the_comparison_excises_and_makes_them_where_it_says", () => {
    // The complement, and what makes the two exclusions safe: each region has to be
    // genuinely present and genuinely chrome-dependent, or `comparable` above is quietly
    // deleting a control that stopped working.
    //
    // One pair rather than all three, on purpose. What is being shown is that the excised
    // regions *do* move with the chrome, and one pair that differs is a demonstration; a
    // walk over every pair would assert that no two chromes ever agree on a ratio, which
    // is not a rule the product holds and would fail the day two wells coincided.
    // Glow and not Graphite: since spec 048 the Dark theme applies Glow, and Graphite is no
    // longer a chrome the panel can be in.
    const first = renderAll("dark").container;
    const graphiteRatios = palettePreviews(first).map(
      (b) => b.querySelector('[data-testid^="palette-weakest-"]')!.textContent,
    );
    for (const preview of palettePreviews(first)) {
      expect((preview.firstElementChild as HTMLElement).style.background).toBe(
        rgb(well("dark")),
      );
    }
    cleanup();
    seed();

    const container = renderAll("light").container;
    // 1. The Theme row says which theme is in force, and only the one in force says so.
    const pressed = [...container.querySelectorAll('[data-testid^="settings-theme-"]')].filter(
      (el) => el.getAttribute("aria-pressed") === "true",
    );
    expect(pressed.map((el) => el.getAttribute("data-testid"))).toEqual(["settings-theme-light"]);

    // 2. Every palette preview is drawn on the well *this* chrome paints, and the ratio
    //    beside it is measured against that well rather than printed from a store. Two
    //    chromes reading the same figures would mean the measurement had stopped running.
    const previews = palettePreviews(container);
    expect(previews.length, "no palette preview was rendered to check").toBeGreaterThan(4);
    for (const preview of previews) {
      expect((preview.firstElementChild as HTMLElement).style.background).toBe(rgb(well("light")));
    }
    const paperRatios = previews.map(
      (b) => b.querySelector('[data-testid^="palette-weakest-"]')!.textContent,
    );
    expect(paperRatios).not.toEqual(graphiteRatios);
  });

  for (const theme of THEMES) {
    it(`draws_the_empty_state_under_${theme}_when_a_query_matches_nothing`, () => {
      // The empty state is the one component that cannot be on screen beside the
      // rest: it is what a surface draws *instead of* its rows. So it is rendered by
      // driving a picker to no results rather than by seeding a fixture into it,
      // which is also the only way to reach the sentence it is pinned for — an empty
      // state says what would appear here and how to make it appear.
      // The document: the paste history is a stock dialog, portalled into `body`.
      renderAll(theme);
      const input = document.body.querySelector('[data-testid="paste-history-input"]') as HTMLInputElement;
      fireEvent.change(input, { target: { value: "qqzzxx-nothing-matches-this" } });

      const empty = document.body.querySelector('[data-testid="paste-history-empty"][data-slot="empty"]');
      expect(empty, `nothing drew an empty state under ${theme}`).toBeTruthy();
      expect(empty!.textContent).toMatch(/Nothing you copied or pasted here matches|switched off in Settings/);
    });
  }

});

describe("the permission card and the value it must never draw", () => {
  for (const theme of THEMES) {
    it(`names_the_variable_and_never_its_value_under_${theme}`, () => {
      const { container } = renderAll(theme);

      // Both renderings of one request: the modal sheet, which is where a request
      // arrives, and the inspector's card, which is where it goes when the user moves
      // it. Two renderings that disagreed about this would be one of them leaking.
      const sheet = container.querySelector('[data-testid="approval-action"]') as
        | HTMLTextAreaElement
        | null;
      expect(sheet, "the approval sheet did not render the action").toBeTruthy();
      expect(sheet!.value).toBe(COMMAND);
      expect(sheet!.value).toContain("$DATABASE_URL");

      const card = container.querySelector('[data-testid="inspector-command"]');
      expect(card, "the inspector's permission card did not render the command").toBeTruthy();
      expect(card!.textContent).toBe(COMMAND);
      expect(card!.textContent).toContain("$DATABASE_URL");

      // Nowhere on screen, in any of the four surfaces mounted here. The tempting change
      // this guards is a helpful one — resolve the variable so the reader can see what
      // will really run — and it puts a credential into every screenshot of the sheet.
      expect(
        container.textContent,
        `A secret's value reached the interface. The permission card shows the variable ` +
          `name and never its contents; see docs/COMPONENTS.md.`,
      ).not.toContain(SECRET);
      expect(container.textContent).not.toContain("hunter2");
    });
  }

  it("renders_no_expansion_even_when_the_environment_holds_one", () => {
    // The value put somewhere a component could reach it if any component went looking.
    // Nothing does, and that is the claim: there is no code path from a rendered command
    // to an environment, so the absence is structural rather than a filter that could be
    // relaxed. Restored afterwards, because `process.env` outlives the test.
    const before = process.env.DATABASE_URL;
    process.env.DATABASE_URL = SECRET;
    try {
      const { container } = renderAll("dark");
      expect(container.textContent).not.toContain(SECRET);
      expect(container.querySelector('[data-testid="inspector-command"]')!.textContent).toBe(
        COMMAND,
      );
    } finally {
      if (before === undefined) delete process.env.DATABASE_URL;
      else process.env.DATABASE_URL = before;
    }
  });
});

describe("state reads as a word", () => {
  for (const theme of THEMES) {
    it(`puts_a_word_in_every_state_chip_under_${theme}`, () => {
      renderAll(theme);
      // The stock badge, which every state chip on these surfaces is drawn as since spec
      // 048 phase 7 retired `.chip` from them. A selector for a class nothing draws is a
      // selector that quietly matches nothing, which the count below refuses.
      const chips = [...document.body.querySelectorAll("[data-slot=badge]")];
      expect(chips.length, "no chip was rendered to check").toBeGreaterThan(0);

      // A chip whose whole content is a glyph is an icon standing in for a state, which
      // spec 20.9 forbids in exactly the place it is tempting: a dense row, where a
      // column of symbols looks tidier and says nothing to anyone who has not already
      // learned the legend. The colour reinforces the word; it never replaces it.
      const wordless = chips
        .filter((chip) => !/[A-Za-z]/.test(chip.textContent ?? ""))
        .map((chip) => `${chip.className}: ${JSON.stringify(chip.textContent)}`);
      expect(
        wordless,
        `A state chip renders without a word in it. State reads "waiting", "running", ` +
          `"done", "failed", "paused" — a dot beside a chip is a marker, not a substitute.`,
      ).toEqual([]);
    });
  }

  it("keeps_the_dot_a_marker_beside_the_word_rather_than_the_word_itself", () => {
    // A `.dot` is 6px of colour with no text in it at all, which is only honest while
    // there is a word next to it. Asserted on the inspector's permission card, which is
    // the densest place both appear.
    const { container } = renderAll("dark");
    const card = container.querySelector('[data-testid="inspector-permission"]')!;
    expect(card.textContent).toContain("high risk");
  });
});
