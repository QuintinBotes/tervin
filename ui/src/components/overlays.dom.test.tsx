/**
 * @vitest-environment jsdom
 *
 * Every overlay, mounted, under every chrome.
 *
 * `design/overlays.test.ts` reads the sources and the stylesheet as text: it says no
 * dialog *writes* a card of its own. That is the guard against the next one being
 * written, and it is not the claim spec 20.10.1 exits on. This file is the other half —
 * the dialogs are mounted, the shipped `base.css` is in the document, and the card is
 * found by walking the scrim rather than by matching a string, so a dialog that wears
 * `.overlay-surface` and then loses to something else in the cascade fails here.
 *
 * Two things are asserted per overlay and they fail differently. First, the card the
 * scrim wraps reaches `.overlay-surface` for its fill, edge, corner and shadow — which
 * is a claim about the cascade rather than about the class attribute, because an inline
 * `background` beats a stylesheet rule and would show up here as the literal winning.
 * Second, the markup under Paper is character-for-character the markup under Graphite,
 * which is Paper Chrome's one rule: *a component never branches on theme, only tokens
 * do.* Settings is the exception and it is covered rather than skipped — its Appearance
 * section is the one surface whose subject is the chrome, so `components.dom.test.tsx`
 * owns that comparison with the two excisions written out, and this file asserts the
 * card and leaves the body to it.
 *
 * **What this cannot say.** jsdom lays nothing out and resolves no `var()`. So the
 * computed values below are the unexpanded declarations — `var(--tervin-overlay)`, not
 * a colour — and "the card lifts off the page under Paper" is a screenshot's job that
 * spec 22 owns. What is proved is which declaration wins for each of the four
 * properties, on every dialog the product opens, which is precisely the thing thirteen
 * inline copies had made unknowable.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, type RenderResult } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace, type ThreadView } from "../lib/store";
import { CHROMES, applyChrome } from "../design/themes";
import { formatChord } from "../lib/keymap";
import { Bell } from "../shell/Bell";
import { ApprovalSheet } from "./ApprovalSheet";
import { CommandHistory } from "./CommandHistory";
import { CommandPalette } from "./CommandPalette";
import { DirectoryJump } from "./DirectoryJump";
import { KeyReference } from "./KeyReference";
import { PasteHistory } from "./PasteHistory";
import { SavedCommands } from "./SavedCommands";
import { SearchOverlay } from "./SearchOverlay";
import { UniversalSearch } from "./UniversalSearch";

/**
 * The shipped stylesheet, found from the working directory.
 *
 * The same two candidates `accessibility.dom.test.tsx` tries, and for the same reason:
 * jsdom rewrites `import.meta.url`, and vitest's root is `ui/` while the command is
 * normally run from the repository root.
 */
function baseCss(): string {
  for (const candidate of ["ui/src/design/base.css", "src/design/base.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`base.css was not found from ${process.cwd()}`);
}

function thread(): ThreadView {
  return {
    id: "thr_overlay",
    profileId: "profile_1",
    runtimeId: "claude-code",
    title: "Run the pending migration",
    state: "waiting_for_permission",
    events: [],
    capabilities: { tier: "enhanced_cli" } as unknown as api.Capabilities,
    permissions: null,
    info: null,
    paneId: null,
  };
}

function request(): api.ApprovalRequest {
  return {
    id: "req-overlay",
    action: "sqlx migrate run --database-url $DATABASE_URL",
    kind: "command",
    cwd: "/Users/dev/proj",
    host: "local",
    thread_id: "thr_overlay",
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
  };
}

/**
 * Store state that puts every overlay here on screen at once.
 *
 * Deterministic in every field a rendering can reach — no `Date.now()`, no random id —
 * because the second half of this file compares two renderings character by character.
 */
function seed(): void {
  useWorkspace.setState({
    surface: "terminal",
    appearance: DEFAULT_APPEARANCE,
    systemAppearance: null,
    threads: { thr_overlay: thread() },
    activeThreadId: "thr_overlay",
    pendingApprovals: [request()],
    deferredApprovalId: null,
    inspectorOpen: false,
    inspectorForceClosed: false,
    inspectorPin: null,
    paletteOpen: true,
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
  // jsdom implements neither, and several of these keep a selected row in view.
  // Stubbed rather than guarded in the components: both exist in every real browser and
  // in the WebView Tervin ships, so a guard would be defensive code for a condition
  // that cannot occur in production.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};

  const sheet = document.createElement("style");
  sheet.textContent = baseCss();
  document.head.append(sheet);
});

beforeEach(() => {
  seed();
  // The four vocabulary reads Universal Search fires on mount and the list Saved
  // Commands loads. Stubbed because there is no Tauri host behind `invoke` here, not
  // because the surface under test is being stood in for: every component below is the
  // shipped module. Each already survives a rejection — that is asserted elsewhere —
  // and an unhandled one here would be noise in a run about card geometry.
  vi.spyOn(api, "blockBranchesAll").mockResolvedValue([]);
  vi.spyOn(api, "blockAgentsAll").mockResolvedValue([]);
  vi.spyOn(api, "blockHostsAll").mockResolvedValue([]);
  vi.spyOn(api, "blockTagsAll").mockResolvedValue([]);
  vi.spyOn(api, "savedCommands").mockResolvedValue([]);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  // The chrome is written on the document root, which outlives a `cleanup()`. Left
  // behind, one test's chrome would decide what the next one renders into.
  document.documentElement.removeAttribute("style");
});

/**
 * Every dialog that opens over the scrim, as the element that draws it.
 *
 * `SearchOverlay` is in the list and has no scrim of its own: it is a find bar pinned
 * inside a pane, so it *is* the card. It belongs here because it reads the same rule,
 * and the walk below handles it by treating an element that is itself an
 * `.overlay-surface` as its own card.
 *
 * **This list is written by hand and that is the weakness it has to be read with.**
 * `design/overlays.test.ts` walks the sources, so a dialog written tomorrow is inside its
 * floor whether anybody remembers it or not; here each entry needs its own props and its
 * own store state, which no walk can supply. A component can wear `.overlay-surface` from
 * its first line and still sit outside this hand-written set for a whole programme before
 * anybody notices, so the next dialog has to be added here the same deliberate way.
 *
 * The last is the application menu, and it is why there is a third member: its card is
 * drawn only while the menu is open, and `open` is what puts it there. Every other entry
 * renders its card on mount. The step is a press on the control the product ships rather
 * than a flag set on the component, so what is measured is the card a person actually
 * sees.
 *
 * Settings left this list in phase 2b. It is a surface now rather than a card over one,
 * so it has no card to hold to the shared recipe, which is a dialog becoming a place
 * rather than a dialog escaping the rule.
 */
const OVERLAYS: Array<
  [name: string, element: React.ReactNode, open?: (view: RenderResult) => void]
> = [
  ["command palette", <CommandPalette key="p" onNewPane={() => {}} />],
  ["approval sheet", <ApprovalSheet key="a" />],
  ["saved commands", <SavedCommands key="v" />],
  ["command history", <CommandHistory key="h" />],
  ["directory jump", <DirectoryJump key="d" />],
  ["paste history", <PasteHistory key="t" />],
  ["universal search", <UniversalSearch key="u" />],
  ["keyboard reference", <KeyReference key="k" />],
  ["find in pane", <SearchOverlay key="f" paneId={null} />],
  [
    // The application menu was here until the v3 cluster; its rows are the identity's
    // menu now, and that sheet is the Glow `Kebab`'s own surface rather than this
    // recipe's. What replaces it in this list is the other popover the top bar opens.
    "notifications",
    <Bell key="m" />,
    // `fireEvent` rather than a bare `.click()`: React 19 flushes a state update
    // inside `act`, and a raw DOM click leaves the card unrendered when the line
    // below reads for it.
    (view) => fireEvent.click(view.getByTestId("bell")),
  ],
];

/** Mount one overlay with a chrome applied, exactly as `App` applies it. */
function mount(element: React.ReactNode, chromeId: string) {
  applyChrome(CHROMES.find((c) => c.id === chromeId)!);
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, chromeId } });
  return render(<>{element}</>);
}

/** The card a dialog draws: the box inside its scrim, or the box itself if it has none. */
function card(container: HTMLElement): HTMLElement {
  const scrim = container.querySelector(".overlay-scrim");
  if (scrim === null) {
    const own = container.querySelector(".overlay-surface");
    if (own === null) throw new Error("the overlay drew neither a scrim nor a surface");
    return own as HTMLElement;
  }
  const inner = scrim.firstElementChild;
  if (inner === null) throw new Error("the overlay's scrim wrapped nothing");
  return inner as HTMLElement;
}

/**
 * The four properties `.overlay-surface` owns, as the cascade resolves them.
 *
 * Read back through `getComputedStyle` rather than off the class attribute, because
 * the failure being guarded is not "the class went missing" — it is a card that wears
 * the class and then beats it inline, which is what an ordinary-looking
 * `style={{ background: "var(--tervin-panel)" }}` does. jsdom expands no `var()`, so
 * these come back as the declarations themselves; the assertion is about which
 * declaration won, which is the part a stylesheet audit cannot see.
 *
 * Read as shorthands and never as longhands, which is the same jsdom mechanic seen from
 * the other side: a shorthand whose value contains `var()` cannot be split into its
 * parts, so jsdom keeps it whole and leaves `border-top-left-radius` at its initial
 * value. Asking for a longhand here would return `0` for a card with a perfectly good
 * corner — a green test that measured nothing.
 *
 * **The border is deliberately not in this set, and the reason is a limit rather than a
 * choice.** `border: 1px solid var(--tervin-line)` is a shorthand jsdom *does* try to
 * expand, and the `var()` in the colour position makes every part of it invalid, so the
 * declaration is dropped entirely — the element comes back at `medium none
 * rgba(0,0,0,0)` whether the rule reached it or not. The edge is therefore asserted
 * against the stylesheet in `design/overlays.test.ts`, and a card writing its own border
 * inline is caught by that file's scan of the style objects, which sees the text rather
 * than a parse of it. Written here rather than left as an absence in a list of four.
 */
function material(el: HTMLElement): Record<string, string> {
  const style = getComputedStyle(el);
  return {
    background: style.getPropertyValue("background"),
    radius: style.getPropertyValue("border-radius"),
    shadow: style.getPropertyValue("box-shadow"),
  };
}

describe("the card every dialog opens on", () => {
  for (const chrome of CHROMES) {
    for (const [name, element, open] of OVERLAYS) {
      it(`draws_the_${name.replace(/ /g, "_")}_on_the_shared_surface_under_${chrome.id}`, () => {
        const view = mount(element, chrome.id);
        open?.(view);
        const box = card(view.container);

        expect(
          box.classList.contains("overlay-surface"),
          `The ${name}'s card does not wear .overlay-surface, so its fill, edge, corner ` +
            `and shadow are its own. Thirteen dialogs were written that way and the ` +
            `shadow was on none of them.`,
        ).toBe(true);

        // The cascade, not the attribute. An inline copy of any of the four would show
        // up here as a literal where a token belongs.
        expect(material(box)).toEqual({
          background: "var(--tervin-overlay)",
          radius: "var(--radius-modal)",
          shadow: "var(--shadow-overlay)",
        });
      });
    }
  }

  it("keeps_the_approval_sheets_edge_the_only_thing_a_card_recolours", () => {
    // The one permitted deviation, asserted as a deviation rather than excluded from
    // the sweep. The redesign moved the edge from the risk level's colour to the accent
    // and thickened it by half a pixel: the accent is this design's one word for *this
    // needs you*, and it is the same edge a focused pane wears, so the card reads as the
    // thing holding the keyboard. The level lost nothing by it — it was drawn in the edge
    // *and* in a word and a dot in the kicker row, and those are still there.
    //
    // The material is still the stylesheet's, which is the half this test exists for:
    // the fill, the corner and the shadow are untouched, and the width is the only other
    // declaration the sheet writes.
    const { container } = mount(<ApprovalSheet />, "graphite");
    const box = card(container);
    expect(box.style.borderColor).toBe("var(--tervin-accent)");
    expect(box.style.borderWidth).toBe("1.5px");
    expect(box.style.background).toBe("");
    expect(box.style.borderRadius).toBe("");
    expect(box.style.boxShadow).toBe("");
  });

  it("keeps_the_approval_sheet_s_decisions_on_screen_by_scrolling_only_its_body", () => {
    // The rule this replaced, and why it was wrong. `.overlay-surface` is
    // `overflow: hidden` and every other dialog has an inner `.grow` that scrolls; the
    // sheet had no such child and overrode the card to `auto` instead, so the whole card
    // scrolled as one piece. On a request carrying a long command and every reason behind
    // it, that put "Allow once" and "Don't run it" past the bottom edge at 1440x900:
    // the two controls answering the question were reachable only by a scroll nothing
    // advertised, on the surface where a wrong answer costs the most.
    //
    // So the card is back to hiding, and the body between the kicker and the decisions is
    // the scroll box. Both halves are asserted, because either one alone is satisfied by
    // the broken arrangement: a card that hides with nothing scrolling inside it simply
    // clips the decisions instead of pushing them off.
    const { container } = mount(<ApprovalSheet />, "graphite");
    expect(card(container).style.overflow).toBe("");

    const scrollers = [...card(container).children].filter(
      (el) => (el as HTMLElement).style.overflow === "auto",
    );
    expect(scrollers, "the sheet's body is the one scroll box inside the card").toHaveLength(1);
    // `min-height: 0` is what lets it shrink: a flex item's floor is its own content, so
    // without it the body refuses to give way and pushes the decisions back off screen.
    expect((scrollers[0] as HTMLElement).style.minHeight).toBe("0px");

    // And the decisions are a sibling of that box rather than inside it, which is the
    // claim the reader actually cares about: they do not move when the body scrolls.
    const decisions = card(container).querySelector('[data-testid="approval-approve-workspace"]');
    expect(decisions, "the sheet drew no decisions to check").toBeTruthy();
    expect(scrollers[0]!.contains(decisions!)).toBe(false);
  });
});

describe("no overlay branches on which chrome is in force", () => {
  for (const [name, element, open] of OVERLAYS) {
    // Settings is the one surface whose *subject* is the chrome — the picker's pressed
    // state and the terminal-palette previews both move with it, on purpose — so its
    // body comparison lives in `components.dom.test.tsx`, which excises exactly those
    // two regions and then asserts both are genuinely there and genuinely
    // chrome-dependent. Comparing it here as well would either duplicate that argument
    // or fail on it, and the card is already covered above.
    if (name === "settings") continue;

    it(`renders_the_${name.replace(/ /g, "_")}_identically_under_every_chrome`, () => {
      // Every chrome against the first rather than one pair: three ship, and a comparison
      // of two would leave the third free to branch with nothing to say so.
      const under = mount(element, CHROMES[0]!.id);
      open?.(under);
      const reference = under.container.innerHTML;
      expect(reference.length, `the ${name} rendered nothing to compare`).toBeGreaterThan(50);

      for (const chrome of CHROMES.slice(1)) {
        cleanup();
        seed();
        const other = mount(element, chrome.id);
        open?.(other);

        expect(
          other.container.innerHTML,
          `The ${name} rendered differently under ${chrome.name} than under ` +
            `${CHROMES[0]!.name}. The one rule of this design system is that a component ` +
            `never branches on the chrome, only tokens do, because a branch is what ` +
            `makes a screenshot under one chrome stop describing the others.`,
        ).toBe(reference);
      }
    });
  }
});

describe("a dialog's heading", () => {
  for (const chrome of CHROMES) {
    it(`sets_the_approval_sheets_heading_in_the_title_role_under_${chrome.id}`, () => {
      // The role rather than a size: `.title` is 16px at 600 with -0.01em, and the
      // three confirmations that used to write `fontSize: var(--text-subsection)` on a
      // `<strong>` were drawing 14px at the user agent's 700 — a weight this product
      // bundles no file for. Every dialog heading is now this one role.
      const { container } = mount(<ApprovalSheet />, chrome.id);
      const heading = container.querySelector("#approval-heading") as HTMLElement;
      expect(heading.tagName).toBe("STRONG");
      expect(heading.classList.contains("title")).toBe(true);
      expect(heading.style.fontSize).toBe("");
      expect(getComputedStyle(heading).getPropertyValue("font-weight")).toBe("600");
    });
  }
});

describe("the header the redesign gives every picker", () => {
  /**
   * The four pickers that open on a query box, and the mark each one opens with.
   *
   * Written out rather than derived, because the mark is a *choice* per surface: `❯` is a
   * prompt and belongs to the two overlays whose answer is typed at one, `cd` is the
   * command the directory picker writes, and the magnifier belongs to the box that
   * searches stores rather than composing a line. A walk that accepted any mark would
   * pass on a palette that had grown a magnifier.
   */
  const HEADED: Array<[name: string, element: React.ReactNode, mark: string]> = [
    ["command palette", <CommandPalette key="p" onNewPane={() => {}} />, "❯"],
    ["directory jump", <DirectoryJump key="d" />, "cd"],
  ];

  for (const [name, element, mark] of HEADED) {
    it(`opens_the_${name.replace(/ /g, "_")}_with_its_mark_in_the_accent_beside_the_box`, () => {
      const { container } = mount(element, "graphite");
      const box = container.querySelector("input");
      expect(box, "the picker drew no query box").toBeTruthy();

      // The mark is the first thing in the header row and the box is beside it, which is
      // what makes the row read as one control rather than as an ornament above a field.
      const header = box!.parentElement!;
      const first = header.firstElementChild as HTMLElement;
      expect(first.textContent).toBe(mark);
      expect(first.style.color).toBe("var(--tervin-accent)");
      expect(header.contains(box!)).toBe(true);

      // And the rule under the header belongs to the row, not to the input: an input
      // carrying its own bottom border left the mark and the chord outside the line.
      // Read off the longhand style, because jsdom serialises both `border` and
      // `borderBottom` back from the shorthand and answers `medium` for a box that has
      // written `border: none` — which is indistinguishable from a box that wrote
      // nothing at all.
      expect(box!.style.borderBottomStyle).toBe("none");
      expect((header as HTMLElement).style.borderBottom).toContain("var(--tervin-line)");
    });
  }

  it("prints_the_chord_that_opens_a_picker_only_where_one_is_bound", () => {
    // A picker header ends in the key that reached it, and the key is read from the
    // keymap rather than written into the component — a user who moved ⌘J would be
    // looking at an instruction to press a key that opens nothing. The slot is empty
    // rather than defaulted when the action has been unbound, which is the case this
    // asserts from both ends.
    const { container } = mount(<DirectoryJump key="d" />, "graphite");
    const header = container.querySelector("input")!.parentElement!;
    expect(header.lastElementChild?.textContent).toBe(formatChord("mod+j"));
    cleanup();

    useWorkspace.setState({ keybindings: { "directory.jump": null } });
    const unbound = mount(<DirectoryJump key="d" />, "graphite").container;
    const bare = unbound.querySelector("input")!.parentElement!;
    expect(bare.lastElementChild?.textContent).not.toBe(formatChord("mod+j"));
    expect(bare.textContent).not.toContain("⌘J");
  });
});
