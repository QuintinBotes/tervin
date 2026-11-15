/**
 * @vitest-environment jsdom
 *
 * Settings' own chrome: the framed lists, the headings, and the state a choice carries.
 *
 * Spec 20.10.6 is the last slice of the design pass and it owns the largest single file
 * in the interface. The other fifteen `settings.*.dom.test.tsx` files own what this
 * panel *says*; this one owns how it is drawn, and it exists because three of the four
 * things it asserts were invisible to every one of them.
 *
 * The claims are made against the cascade rather than against a class attribute,
 * with the shipped `base.css` in the document — the same arrangement
 * `overlays.dom.test.tsx` uses and for its reason: the failure worth catching is not "a
 * class went missing" but a call site that wears the class and then beats it inline,
 * which reading `className` cannot see.
 *
 * **What jsdom cannot say, stated once.** It performs no layout and does not resolve
 * `var()`. So "the rail's mark is two device-independent pixels of teal" is a
 * screenshot's claim and spec 22 owns it; what is asserted here is which declaration
 * reaches the element and what the stylesheet gives that declaration.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import * as api from "../../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../../lib/store";
import { CHROMES, PALETTES, applyChrome } from "../../design/themes";
import { SettingsSurface } from "./SettingsSurface";

/** The shipped stylesheet, found from either working directory vitest may run in. */
function baseCss(): string {
  for (const candidate of ["ui/src/design/base.css", "src/design/base.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`base.css was not found from ${process.cwd()}`);
}

/**
 * How many renderings the walk below compares: the one page, and each of the eleven
 * groups it files opened in turn.
 */
const SECTION_COUNT = 12;

/** The sections a page files under it, read off the page rather than written out here. */
function groupsOn(dialog: HTMLElement): string[] {
  return [...dialog.querySelectorAll<HTMLElement>("[data-testid^='settings-group-']")].map(
    (el) => el.getAttribute("data-testid")!.slice("settings-group-".length),
  );
}

const MACOS_STATUS: api.MacosStatus = {
  on_macos: true,
  platform: "macos",
  not_applicable: null,
  groups: [
    {
      title: "Notification Center",
      rows: [
        {
          id: "notifications",
          label: "Notifications",
          detail: "A banner when an agent stops to ask something.",
          level: { level: "supported" },
        },
        {
          id: "system_appearance",
          label: "Follow system appearance",
          detail: "The chrome follows the system light/dark setting.",
          level: { level: "partial", note: "Observed once, at launch." },
        },
      ],
    },
  ],
};

beforeAll(() => {
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
  const sheet = document.createElement("style");
  sheet.textContent = baseCss();
  document.head.append(sheet);
});

beforeEach(() => {
  useWorkspace.setState({
    appearance: { ...DEFAULT_APPEARANCE },
    systemAppearance: null,
    customPalettes: [],
    keybindings: {},
    recordingBinding: null,
    clipboardAllowedHosts: [],
    agents: null,
    agentsDiscovery: null,
    agentsUnclassified: null,
    terminalProfiles: null,
    environment: undefined,
    notices: [],
  });

  // The host. Every one of these is a Tauri command with no bridge behind it in jsdom;
  // `lib/ipc.registered.test.ts` is what proves each exists on the Rust side. They are
  // stubbed so the panel settles rather than to stand in for anything under test — the
  // component, the store and the stylesheet are all the shipped ones.
  vi.spyOn(api, "hotkeyStatus").mockResolvedValue({
    accelerator: null,
    registered: false,
    problem: null,
  });
  vi.spyOn(api, "settingsGet").mockResolvedValue(null);
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "macosStatus").mockResolvedValue(MACOS_STATUS);
  vi.spyOn(api, "rulesList").mockResolvedValue([]);
  vi.spyOn(api, "auditRecent").mockResolvedValue([]);
  vi.spyOn(api, "agentsUnclassified").mockResolvedValue([]);
  vi.spyOn(api, "projectInstructions").mockResolvedValue({
    discovered: { files: [], mcp: [], truncated: false },
    adoptable: [],
    project_root: "/Users/dev/proj",
  });
  vi.spyOn(api, "triggersList").mockResolvedValue({
    triggers: [],
    project: [],
    project_consent: { state: "unasked" },
    problems: [],
    in_force: 0,
    max_enabled: 24,
    max_stored: 200,
    unreadable: null,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  // The chrome is written on the document root, which outlives `cleanup()`.
  document.documentElement.removeAttribute("style");
});

/** Mount the panel with a chrome applied, exactly as `App` applies it. */
function open(chromeId = "graphite") {
  applyChrome(CHROMES.find((c) => c.id === chromeId)!);
  useWorkspace.setState({ appearance: { ...DEFAULT_APPEARANCE, chromeId } });
  return render(<SettingsSurface />);
}

describe("a choice among alternatives", () => {
  it("says_which_option_is_current_rather_than_leaving_it_to_a_border_colour", () => {
    const view = open();

    // The rows in Settings that choose between two and four fixed labels are Glow's
    // `Segmented` (a `role="tab"` with `aria-selected`), and the design's two new ones,
    // Theme and Terminal colours, are a ToggleGroup whose state is `aria-pressed`. Either
    // way the state is one attribute, not a border colour.
    const dialog = view.getByTestId("settings-surface");
    const lists = () => [...dialog.querySelectorAll('[role="tablist"]')];

    // Tab position, the `+` button, the composer's three modes and the renderers in
    // Appearance; the disclosure level and clipboard writes, inline in Approvals since
    // Settings became one page. The explorer's two sides appear only while it is shown.
    expect(lists().length, "a choice row on the page lost its control").toBe(6);
    for (const list of lists()) {
      const tabs = [...list.querySelectorAll('[role="tab"]')];
      expect(tabs.length, "a choice offers nothing to choose between").toBeGreaterThan(1);
      expect(
        tabs.filter((t) => t.getAttribute("aria-selected") === "true").length,
        "a choice row says two options are current, or none",
      ).toBe(1);
    }

    act(() => {
      useWorkspace.setState({
        appearance: { ...useWorkspace.getState().appearance, explorerVisible: true },
      });
    });
    expect(lists().length, "the explorer's two sides do not say which one is current").toBe(7);

    // The theme's three, the terminal colours' two, and the palette grid's previews.
    const pressed = [...dialog.querySelectorAll("[aria-pressed]")];
    expect(pressed.length, "the theme rows or the palette grid lost their state").toBe(
      3 + 2 + PALETTES.length,
    );
    expect(
      pressed.filter((el) => el.getAttribute("aria-pressed") === "true").length,
      "a theme, a terminal colour or a palette is current twice, or not at all",
    ).toBe(3);

    // A palette card that says it is applied and draws no outline is the half a screen
    // reader gets right and the eye does not.
    const cards = [...pressed].filter((el) => (el as HTMLElement).style.border !== "");
    expect(cards.length, "the palette cards stopped writing their own edge").toBe(
      PALETTES.length,
    );
    for (const el of cards) {
      const border = (el as HTMLElement).style.border;
      expect(
        border.includes("var(--tervin-accent)"),
        `a palette claims to be applied and draws no accent: ${el.textContent}`,
      ).toBe(el.getAttribute("aria-pressed") === "true");
    }

    // And the theme segments carry their state in the attribute alone: no inline style.
    for (const id of ["system", "dark", "light"]) {
      const button = dialog.querySelector(`[data-testid="settings-theme-${id}"]`)!;
      expect((button as HTMLElement).getAttribute("style")).toBeNull();
    }
  });
});

describe("a field's list", () => {
  it("rules_between_its_rows_and_never_under_the_last_one", () => {
    const view = open();
    fireEvent.click(view.getByTestId("settings-nav-keys"));

    const lists = [...view.getByTestId("settings-surface").querySelectorAll(".field-list")];
    expect(lists.length, "the keybinding editor draws no framed list").toBeGreaterThan(0);

    // Read through the selector engine rather than through `getComputedStyle`: the rule
    // is `border-bottom: 1px solid var(--tervin-line)`, a shorthand whose `var()` in the
    // colour position invalidates the whole declaration for jsdom, which is the same
    // limitation `overlays.dom.test.tsx` records at its own border check. What is
    // checkable here is which elements the rule reaches; `design/components.test.ts`
    // pins what it gives them.
    const ruled = new Set(document.querySelectorAll(".field-list > *:not(:last-child)"));

    for (const list of lists) {
      const rows = [...list.children] as HTMLElement[];
      expect(rows.length, "a framed list with nothing in it is a 2px box").toBeGreaterThan(0);
      // Seven of thirteen lists in this panel used to write the hairline on each row,
      // which leaves the last one with a rule under it and nothing beneath — a line
      // separating a row from the *field below* rather than from another row. The rule
      // owns it now, which is the half no call site can express.
      for (const row of rows.slice(0, -1)) {
        expect(ruled.has(row), "a row inside a framed list carries no rule under it").toBe(true);
        expect(row.style.borderBottom, "a row writes the hairline itself again").toBe("");
      }
      expect(
        ruled.has(rows[rows.length - 1]!),
        "the last row of a framed list carries a hairline",
      ).toBe(false);
    }
  });

  it("is_an_inner_card_rather_than_a_control", () => {
    const view = open();
    fireEvent.click(view.getByTestId("settings-nav-keys"));
    const list = view.getByTestId("settings-surface").querySelector(".field-list")!;
    // All six framed lists were written at a button's corner. This is a card of rows
    // inside a dialog's card rather than a box you press. Same rung-by-proximity
    // correction spec 20.10.3 made on `.permission-card`.
    expect(getComputedStyle(list).borderRadius).toBe("var(--radius-chip)");
  });
});

describe("the terminal font picker", () => {
  it("still_offers_a_nerd_font_after_the_pass", () => {
    const view = open();
    // Spec 20.6 forbids reducing this list to four Plex names, which would delete both
    // Nerd Fonts — and the specimen under it makes a claim that only a Nerd Font can
    // answer: four private-use glyphs that draw as boxes without one.
    const labels = [...view.getByTestId("settings-surface").querySelectorAll("button")].map(
      (b) => b.textContent ?? "",
    );
    expect(labels).toContain("MesloLGS NF");
    expect(labels).toContain("JetBrainsMono Nerd Font");

    // And the specimen still carries the four codepoints its sentence is about, which is
    // the half that makes the picker's claim checkable: the meta line under it says "if
    // the four glyphs after the arrows show as boxes, the selected font is not a Nerd
    // Font", and these are the four. Written as escapes rather than as characters
    // because `design/glyphs.test.ts` requires a coverage decision for every non-ASCII
    // character in `ui/src`, and a test file asserting about a glyph is not a call site
    // that draws one.
    const specimen = view.getByTestId("terminal-font-preview").textContent ?? "";
    for (const codepoint of ["\ue0b0", "\uf09b", "\uf126", "\uf015"]) {
      expect(
        specimen,
        `the Nerd Font specimen lost U+${codepoint.codePointAt(0)!.toString(16).toUpperCase()}`,
      ).toContain(codepoint);
    }
  });
});

describe("the whole panel under every chrome", () => {
  /** Every element, as tag, classes, testid and order — the shape, without the paint. */
  function shape(root: HTMLElement): string[] {
    return [...root.querySelectorAll("*")].map((el) => {
      const id = el.getAttribute("data-testid");
      const role = el.getAttribute("role") ?? el.getAttribute("type") ?? "";
      return `${el.tagName}.${el.className || "-"}${role && `[${role}]`}${id ? `#${id}` : ""}`;
    });
  }

  it("draws_the_same_elements_under_every_chrome_on_every_section", async () => {
    // Spec 20.10's exit criterion over the surface with the most branches in it: no
    // component branches on the theme.
    //
    // **What this compares and why it is the structure rather than the markup.** Three
    // things in this panel legitimately carry a chrome's *values* into what is drawn,
    // and all three are spec 20.4's design rather than a branch: the chrome swatch draws
    // the chrome you are **not** in, which no token on the running document can say;
    // every palette preview is painted on the well the workspace is currently showing,
    // so it shows what the terminal will look like; and the contrast figure under each
    // preview is measured against that well, so it moves with it. A byte-for-byte
    // comparison would fail on all three and would have to be taught to ignore them one
    // at a time, which is a list that grows until it covers the thing it was written to
    // catch. What cannot legitimately differ is which elements exist, in which order,
    // wearing which classes — that is what a `chromeId ===` in a render changes.
    // The one page, then each group on it opened one at a time. The names are collected
    // as the walk goes rather than listed, so a group filed under a different section is
    // still covered.
    const drawn: Record<string, string[][]> = {};
    const walked: string[] = [];
    for (const chrome of CHROMES) {
      drawn[chrome.id] = [];
      const view = open(chrome.id);
      const dialog = view.getByTestId("settings-surface");

      /**
       * Let a section's own reads land, by rendering until the shape stops changing.
       *
       * The older form waited for the word "Reading" to leave the dialog, and that stopped
       * being a pending state when a page began keeping its body mounted under an open
       * group: `ProjectInstructions` draws a *label* reading "Reading as", which never goes
       * away. Settling on the thing actually being compared has no such coupling.
       *
       * Twenty rounds is a ceiling rather than a count. One round flushes a generation of
       * microtasks, and the deepest chain in this panel is a read whose result sets state
       * that starts a second — so it settles in three or four, and twenty is cheap
       * headroom that still fails rather than hangs if something never stops re-rendering.
       */
      const settle = async () => {
        let previous = "";
        for (let round = 0; round < 20; round += 1) {
          await act(async () => {});
          const now = shape(dialog).join("\n");
          if (now === previous) return;
          previous = now;
        }
      };

      // Settle the reads the page fires on mount, so the comparison is of two finished
      // renderings rather than of two races.
      await settle();
      drawn[chrome.id]!.push(shape(dialog));
      if (chrome.id === CHROMES[0]!.id) walked.push("page");

      for (const group of groupsOn(dialog)) {
        fireEvent.click(view.getByTestId(`settings-nav-${group}`));
        await settle();
        drawn[chrome.id]!.push(shape(dialog));
        if (chrome.id === CHROMES[0]!.id) walked.push(group);
        // Shut it again, so the next group is compared against the same page rather
        // than against a page that has grown whatever the last one drew.
        fireEvent.click(view.getByTestId(`settings-nav-${group}`));
      }
      cleanup();
    }

    // **Every pair, which is three for the three chromes that ship.** The walk already
    // opened all three and the comparison read two of them, so a branch on the chrome a new
    // workspace actually starts on was drawn twice and compared with nothing. With three
    // chromes there is no "the other one", and a claim made of one pair is a claim about
    // two thirds of the product.
    for (const [index, chrome] of CHROMES.entries()) {
      for (const other of CHROMES.slice(index + 1)) {
        for (const [i, id] of walked.entries()) {
          expect(
            drawn[chrome.id]![i],
            `the ${id} section draws different elements under ${chrome.id} than under ${other.id}`,
          ).toEqual(drawn[other.id]![i]);
          expect(
            drawn[other.id]![i]!.length,
            `the ${id} section rendered nothing, so the comparison proved nothing`,
          ).toBeGreaterThan(3);
        }
      }
    }

    // And the walk really reached every section, rather than proving twenty things
    // about nine: a section whose groups stopped being drawn would shorten this silently.
    expect(walked.length, "the walk did not reach every section").toBe(SECTION_COUNT);
  });

  it("names_no_chrome_anywhere_in_the_sources_this_dialog_is_built_from", () => {
    // The other half, and the one that catches a branch the structural walk cannot: a
    // ternary picking between two *strings* changes no element. Scanned over the four
    // files the dialog is assembled from rather than over `ui/src`, because this is the
    // slice that owns them; `design/overlays.test.ts` makes the same claim for the
    // dialogs it mounts.
    const files = [
      "components/ThemeEditor.tsx",
      "components/Triggers.tsx",
      "components/ProjectInstructions.tsx",
      "surfaces/settings/SettingsSurface.tsx",
      "surfaces/settings/controls.tsx",
      "surfaces/settings/appearance.tsx",
      "surfaces/settings/keyboard.tsx",
      "surfaces/settings/terminal.tsx",
      "surfaces/settings/agents.tsx",
      "surfaces/settings/rules.tsx",
      "surfaces/settings/ledger.tsx",
      "surfaces/settings/macos.tsx",
      "surfaces/settings/about.tsx",
    ];
    let read = 0;
    for (const file of files) {
      for (const candidate of [`ui/src/${file}`, `src/${file}`]) {
        const path = resolve(process.cwd(), candidate);
        if (!existsSync(path)) continue;
        const text = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
        // Symmetric across every chrome that ships, which it was not: the alternation
        // named `paper`, `graphite` and `PAPER_CHROME_ID` alone, so a component comparing
        // against `"glow"` or `GLOW_CHROME_ID` walked straight past a test whose name says
        // no chrome is named anywhere. A guard that covers part of the set is a guard
        // whose name is false, and the id it would miss is the default chrome's.
        expect(
          text,
          `${file} decides something by asking which chrome is in force. A chrome is a ` +
            `token set on the document root; a component that reads its id is a surface ` +
            `that has to be re-checked every time any chrome moves.`,
        ).not.toMatch(
          /chromeId\s*===|===\s*["'](?:glow|graphite|paper)["']|(?:GLOW|GRAPHITE|PAPER)_CHROME_ID\s*===/,
        );
        read += 1;
        break;
      }
    }
    // Non-vacuity: a path that stopped resolving would leave the loop reading nothing and
    // this test passing on a scan of no files at all.
    expect(read, "the sources this surface is built from were not found").toBe(files.length);
  });
});

describe("a section's own heading", () => {
  it("is_not_drawn_smaller_than_the_rows_underneath_it", async () => {
    const view = open();
    const dialog = view.getByTestId("settings-surface");

    // A section named smaller than the rows inside it is the inversion spec 20.10.1
    // found. The design's numbers: a 15px heading in 600 over rows whose label is 14px
    // in 500. Read off the classes, since jsdom lays nothing out.
    const heading = view.getByTestId("settings-section-advanced").querySelector("h2")!;
    expect(heading.textContent).toBe("Advanced");
    expect(heading.className).toContain("text-[15px]");
    expect(heading.className).toContain("font-semibold");
    const label = view.getByTestId("settings-group-about").querySelector("span.font-medium")!;
    expect(label.textContent).toBe("About");
    expect(label.className).not.toMatch(/text-(?:base|lg|xl|\[)/);

    // And macOS is still named exactly once: the row that opens it is that one name.
    fireEvent.click(view.getByTestId("settings-nav-macos"));
    await waitFor(() =>
      expect(dialog.querySelector("#settings-group-body-macos")).not.toBeNull(),
    );
    const section = dialog.querySelector("#settings-group-body-macos")!;
    expect(
      section.querySelectorAll(".section-title, .surface-title, h2").length,
      "the macOS section names itself twice again",
    ).toBe(0);
    expect(view.getByTestId("settings-group-macos").textContent).toContain("macOS");
  });

  it("opens_every_section_with_a_heading_and_a_line_and_every_group_with_one_sentence", () => {
    const view = open();
    const dialog = view.getByTestId("settings-surface");
    const sections = [...dialog.querySelectorAll<HTMLElement>("[data-testid^='settings-section-']")];
    expect(sections.length).toBe(6);
    for (const section of sections) {
      const heading = section.querySelector("h2")!;
      expect(heading.textContent!.length).toBeGreaterThan(0);
      // The line the design writes under each heading, there and not empty.
      const line = heading.nextElementSibling!;
      expect(line.tagName, `${heading.textContent} has no line`).toBe("P");
      expect(line.textContent!.length).toBeGreaterThan(0);
    }

    // A group's row *is* its header: the name and one sentence, read before the press.
    for (const group of groupsOn(dialog)) {
      const row = view.getByTestId(`settings-group-${group}`);
      const clause = row.querySelector("span.text-xs")!.textContent!;
      expect(clause.length, `the ${group} row opens with no line`).toBeGreaterThan(0);
      expect(
        [...clause.matchAll(/[.?!](?=$|\s+[A-Z])/g)].length,
        `the ${group} row explains itself in more than one sentence: "${clause}"`,
      ).toBe(1);
    }
  });
});
