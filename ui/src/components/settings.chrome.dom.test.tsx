/**
 * @vitest-environment jsdom
 *
 * Settings' own chrome: the rail, the framed lists, and the state a choice carries.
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
import * as api from "../lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "../lib/store";
import { CHROMES, PALETTES, applyChrome } from "../design/themes";
import { DISCLOSURE_LEVELS } from "../lib/disclosure";
import { SettingsPanel } from "./SettingsPanel";

/** The shipped stylesheet, found from either working directory vitest may run in. */
function baseCss(): string {
  for (const candidate of ["ui/src/design/base.css", "src/design/base.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`base.css was not found from ${process.cwd()}`);
}

/**
 * Every section, by the id its nav button is found under.
 *
 * Written out rather than derived from the component, so adding a section is a
 * deliberate edit here: the two-chrome comparison below is "these eleven and nothing
 * else", and a list that grew itself would absorb a surface nobody had looked at.
 */
const SECTIONS = [
  "appearance",
  "keys",
  "shell",
  "terminals",
  "agents",
  "bridge",
  "hosts",
  "triggers",
  "rules",
  "macos",
  "about",
] as const;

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
    remoteIntegrationHosts: [],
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
  return render(<SettingsPanel />);
}

describe("the section rail", () => {
  it("marks_the_current_section_as_state_and_not_only_as_a_colour", () => {
    const view = open();
    const nav = (id: string) => view.getByTestId(`settings-nav-${id}`);

    // Before this slice the rail was nine `.btn .btn-ghost` whose current one differed
    // by an inline `background` and `color`. Nothing announced which was current, so a
    // screen reader read nine identical buttons in a dialog whose whole shape is "pick
    // a section, then read it".
    expect(nav("appearance").getAttribute("aria-selected")).toBe("true");
    expect(nav("about").getAttribute("aria-selected")).toBe("false");

    fireEvent.click(nav("about"));
    expect(nav("about").getAttribute("aria-selected")).toBe("true");
    expect(nav("appearance").getAttribute("aria-selected")).toBe("false");

    // Exactly one at a time, across all eleven.
    const selected = SECTIONS.filter(
      (id) => nav(id).getAttribute("aria-selected") === "true",
    );
    expect(selected).toEqual(["about"]);
  });

  it("marks_it_with_an_edge_rather_than_a_fill_that_sinks_under_the_light_chrome", () => {
    for (const chrome of CHROMES) {
      const view = open(chrome.id);
      const current = view.getByTestId("settings-nav-appearance");
      const style = getComputedStyle(current);

      // The fill it used to carry was `--tervin-raised`, which is Paper Chrome's
      // `panel2`: under Paper that is #EDE9E0 against the dialog card's #F5F2EC, so the
      // current section *sank* into the rail while every other selected row in the
      // product lifts. The mark is `.nav-item`'s instead — weight, ink and a 2px accent
      // edge — moved to the leading edge because a rail is read down.
      //
      // Both halves: the element writes no inline style at all, which is where the fill
      // lived, and what the cascade gives it is transparent.
      expect(
        current.getAttribute("style"),
        `${chrome.name}: the rail's current item writes an inline style again`,
      ).toBeNull();
      expect(style.backgroundColor).toBe("rgba(0, 0, 0, 0)");
      expect(style.borderLeftColor).toBe("var(--tervin-accent)");
      expect(style.fontWeight).toBe("600");

      // Reserved on every item, so the label does not shift 2px as the selection walks
      // the rail — `.nav-item`'s own argument one zone up.
      const other = view.getByTestId("settings-nav-about");
      // `rgba(0, 0, 0, 0)` is jsdom's serialisation of `transparent`.
      expect(getComputedStyle(other).borderLeft).toBe("2px solid rgba(0, 0, 0, 0)");
      cleanup();
    }
  });
});

describe("a choice among alternatives", () => {
  it("says_which_option_is_current_rather_than_leaving_it_to_a_border_colour", () => {
    const view = open();

    // The chrome row and the disclosure row carried `aria-pressed` before this slice;
    // seven more rows did not, and each of those marked its current option with an
    // inline accent border and nothing else. `Choice` is what makes that impossible to
    // forget — the state and the outline are one component now.
    const dialog = view.getByTestId("settings-dialog");
    const pressed = [...dialog.querySelectorAll("[aria-pressed]")];
    // Derived rather than written, so a sixteenth palette or a fourth disclosure level
    // is not a failure here: the chromes, the disclosure levels, the palettes, four tab
    // positions, two `+` actions, three composer modes and four renderers. The
    // explorer's two sides are absent because the explorer is hidden by default, which
    // the next assertion is what proves.
    expect(pressed.length, "a choice row in the Appearance section lost its state").toBe(
      CHROMES.length + DISCLOSURE_LEVELS.length + PALETTES.length + 4 + 2 + 3 + 4,
    );

    act(() => {
      useWorkspace.setState({
        appearance: { ...useWorkspace.getState().appearance, explorerVisible: true },
      });
    });
    expect(
      dialog.querySelectorAll("[aria-pressed]").length - pressed.length,
      "the explorer's two sides do not say which one is current",
    ).toBe(2);

    // And the mark and the state agree. A button that says it is pressed and draws no
    // outline is the half a screen reader gets right and the eye does not.
    for (const el of pressed) {
      const outlined = (el as HTMLElement).style.borderColor === "var(--tervin-accent)";
      const marked = el.getAttribute("aria-pressed") === "true";
      // The palette cards mark themselves with a whole 1px border rather than the
      // `borderColor` shorthand `Choice` writes, so they are checked through `border`.
      const border = (el as HTMLElement).style.border;
      expect(
        outlined || border.includes("var(--tervin-accent)"),
        `a control claims to be current and draws no accent: ${el.textContent}`,
      ).toBe(marked);
    }
  });
});

describe("a field's list", () => {
  it("rules_between_its_rows_and_never_under_the_last_one", () => {
    const view = open();
    fireEvent.click(view.getByTestId("settings-nav-keys"));

    const lists = [...view.getByTestId("settings-dialog").querySelectorAll(".field-list")];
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
    const list = view.getByTestId("settings-dialog").querySelector(".field-list")!;
    // `--radius-sm` is `--radius-control`, a button's corner, and all six framed lists
    // wrote it. This is a card of rows inside a dialog's card. Same rung-by-proximity
    // correction spec 20.10.3 made on `.permission-card`.
    expect(getComputedStyle(list).borderRadius).toBe("var(--radius-md)");
  });
});

describe("the terminal font picker", () => {
  it("still_offers_a_nerd_font_after_the_pass", () => {
    const view = open();
    // Spec 20.6 forbids reducing this list to four Plex names, which would delete both
    // Nerd Fonts — and the specimen under it makes a claim that only a Nerd Font can
    // answer: four private-use glyphs that draw as boxes without one.
    const labels = [...view.getByTestId("settings-dialog").querySelectorAll("button")].map(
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

describe("the whole panel under both chromes", () => {
  /** Every element, as tag, classes, testid and order — the shape, without the paint. */
  function shape(root: HTMLElement): string[] {
    return [...root.querySelectorAll("*")].map((el) => {
      const id = el.getAttribute("data-testid");
      const role = el.getAttribute("role") ?? el.getAttribute("type") ?? "";
      return `${el.tagName}.${el.className || "-"}${role && `[${role}]`}${id ? `#${id}` : ""}`;
    });
  }

  it("draws_the_same_elements_in_paper_as_in_graphite_on_every_section", async () => {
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
    const drawn: Record<string, string[][]> = {};
    for (const chrome of CHROMES) {
      drawn[chrome.id] = [];
      const view = open(chrome.id);
      for (const id of SECTIONS) {
        fireEvent.click(view.getByTestId(`settings-nav-${id}`));
        // Settle the reads each section fires on mount, so the comparison is of two
        // finished renderings rather than of two races.
        await waitFor(() =>
          expect(view.getByTestId("settings-dialog").textContent).not.toContain("Reading"),
        );
        drawn[chrome.id]!.push(shape(view.getByTestId("settings-dialog")));
      }
      cleanup();
    }

    for (const [i, id] of SECTIONS.entries()) {
      expect(
        drawn["paper"]![i],
        `the ${id} section draws different elements under Paper than under Graphite`,
      ).toEqual(drawn["graphite"]![i]);
      expect(
        drawn["graphite"]![i]!.length,
        `the ${id} section rendered nothing, so the comparison proved nothing`,
      ).toBeGreaterThan(3);
    }
  });

  it("names_no_chrome_anywhere_in_the_sources_this_dialog_is_built_from", () => {
    // The other half, and the one that catches a branch the structural walk cannot: a
    // ternary picking between two *strings* changes no element. Scanned over the four
    // files the dialog is assembled from rather than over `ui/src`, because this is the
    // slice that owns them; `design/overlays.test.ts` makes the same claim for the
    // dialogs it mounts.
    const files = [
      "SettingsPanel.tsx",
      "ThemeEditor.tsx",
      "Triggers.tsx",
      "ProjectInstructions.tsx",
    ];
    for (const file of files) {
      for (const candidate of [`ui/src/components/${file}`, `src/components/${file}`]) {
        const path = resolve(process.cwd(), candidate);
        if (!existsSync(path)) continue;
        const text = readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
        expect(
          text,
          `${file} decides something by asking which chrome is in force. A chrome is a ` +
            `token set on the document root; a component that reads its id is a surface ` +
            `that has to be re-checked every time either chrome moves.`,
        ).not.toMatch(/chromeId\s*===|===\s*["'](?:paper|graphite)["']|PAPER_CHROME_ID\s*===/);
        break;
      }
    }
  });
});

describe("a section's own heading", () => {
  it("is_not_drawn_smaller_than_the_groups_underneath_it", async () => {
    const view = open();
    fireEvent.click(view.getByTestId("settings-nav-macos"));
    const dialog = view.getByTestId("settings-dialog");
    // The section asks the host what this build does before it draws anything.
    await waitFor(() => expect(dialog.querySelector(".surface-title")).not.toBeNull());

    // The inversion spec 20.10.1 found and handed here: "macOS" and "Tervin" were 14px
    // above `Field` labels at 16, then 18 above 16, and are now the surface rung. The
    // claim has not moved and the rung under it has twice — which is the argument for
    // asserting the *relationship* rather than two numbers: what must never be true is a
    // section named smaller than the groups inside it, and neither half is pinned here.
    const heading = dialog.querySelector(".surface-title");
    expect(heading, "the macOS section lost its heading").not.toBeNull();
    expect(heading!.textContent).toBe("macOS");

    const css = baseCss().replace(/\/\*[\s\S]*?\*\//g, "");
    const rung = (name: string) =>
      Number(new RegExp(`${name}:\\s*([\\d.]+)px`).exec(css)![1]);

    expect(
      rung("--text-surface"),
      "a section is named smaller than the groups inside it again",
    ).toBeGreaterThan(rung("--text-title"));
    expect(getComputedStyle(heading!).fontSize).toBe("var(--text-surface)");

    // And there is still a group under it wearing the title role, so the comparison is
    // about two things that are actually on screen together.
    expect(dialog.querySelectorAll(".title").length).toBeGreaterThan(0);

    // And it is the section's only heading. This section drew two — `.section-title`
    // reading "macOS" over a paragraph, with the rail saying "macOS" a third time — and
    // one of them had to go because they were the same word rather than two levels.
    // About keeps its `.section-title`, where the block under the header is called
    // "Tervin" and the pair is a hierarchy: 23 over 18 over `Field`'s 16.
    expect(
      dialog.querySelectorAll(".section-title").length,
      "the macOS section names itself twice again",
    ).toBe(0);
  });

  it("opens_every_section_with_the_same_kicker_title_and_one_line", () => {
    const view = open();
    const dialog = view.getByTestId("settings-dialog");

    // Every section the rail offers, by the id its button carries. The rail is the list
    // — a second copy here would fall behind it, which is the defect the panel's own
    // `SECTION_LINES` is a `Record<Section, string>` to prevent one level down.
    const rail = [...dialog.querySelectorAll<HTMLElement>("[data-testid^='settings-nav-']")];
    expect(rail.length, "the section rail is empty").toBeGreaterThan(0);

    for (const button of rail) {
      fireEvent.click(button);
      const head = dialog.querySelector(".surface-head");
      expect(head, `${button.textContent} draws no surface header`).not.toBeNull();

      // The kicker is the *surface's* name, not the section's: Settings is one surface
      // however many sections it holds, and the section is the title underneath.
      expect(head!.querySelector(".label")!.textContent).toBe("settings");
      expect(head!.querySelector(".surface-title")!.textContent).toBe(button.textContent);

      // One sentence, and one is the whole rule — a surface needing two is a surface
      // that is not clear. Counted rather than eyeballed: a full stop mid-sentence is
      // what an abbreviation looks like, so this counts sentence *ends*, which is a
      // terminator followed by the end of the string or by a space and a capital.
      const line = head!.querySelector(".surface-line")!.textContent!;
      expect(line.length, `${button.textContent} opens with no line`).toBeGreaterThan(0);
      expect(
        [...line.matchAll(/[.?!](?=$|\s+[A-Z])/g)].length,
        `${button.textContent} explains itself in more than one sentence: "${line}"`,
      ).toBe(1);
    }
  });
});
