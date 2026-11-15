/**
 * The component vocabulary, pinned.
 *
 * `docs/COMPONENTS.md` prints the table; this reads the same numbers out of the
 * stylesheet and out of every shipped source file, so the document and the product
 * cannot disagree without something going red. Spec 20.9's argument for the file is
 * that an unnamed component is an unpinned one — the reference build ships five button
 * heights across two radii because each of them was correct at the call site that added
 * it, and no single call site is where that becomes visible.
 *
 * The exit criterion this file owns is a grep: `height: 2[0-9]` over the components
 * must find no control height outside the pinned set. A grep is a thing somebody has to
 * remember to run, so it is an assertion here instead, widened in the two directions
 * that matter — it covers 30 as well as 20–29, and it covers `App.tsx` and the
 * stylesheet as well as `components/`, because a fifth rung has no reason to prefer one
 * of those files.
 *
 * **What this cannot say.** Nothing here renders. jsdom performs no layout and does not
 * resolve `var()`, so "the dialog's decisions are 30 device-independent pixels tall" is
 * a screenshot's claim and spec 22 owns it. These are claims about which declaration a
 * component reaches for and what the stylesheet gives that declaration.
 *
 * Node rather than jsdom, for the reason `geometry.test.ts` gives at the same import:
 * under the jsdom transform `new URL("./", import.meta.url)` misresolves and this file
 * cannot find the stylesheet it exists to read.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DESIGN = new URL("./", import.meta.url).pathname;
const SRC = join(DESIGN, "..");
const BASE_CSS = readFileSync(join(DESIGN, "base.css"), "utf8");
const GLOW_CSS = readFileSync(join(DESIGN, "glow", "glow.css"), "utf8");

/** Every shipped source file under `ui/src`, tests excluded. */
function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.tsx?$/.test(entry.name) && !entry.name.includes(".test.")) out.push(path);
  }
  return out;
}

const SOURCES = walk(SRC).map((path) => ({
  name: path.slice(SRC.length + 1),
  text: readFileSync(path, "utf8"),
}));

/**
 * Every shipping module of the Settings surface, and the one file they concatenate to.
 *
 * Settings is a folder since phase 2c rather than the one `components/SettingsPanel.tsx`
 * these scans used to open, and 2c's retirement task deleted that file. A scan that opened
 * one of the section modules would measure a fraction of the call sites and report the rest
 * as gone, so the census reads all of them and the assertions that only count call sites
 * read the concatenation.
 */
const SETTINGS_MODULES = SOURCES.filter((s) => s.name.startsWith("surfaces/settings/"));
const SETTINGS_TEXT = SETTINGS_MODULES.map((s) => s.text).join("\n");

/** `file:line` for an index into a file's text, so a failure names where to look. */
function at(name: string, text: string, index: number): string {
  return `${name}:${text.slice(0, index).split("\n").length}`;
}

/**
 * The stylesheet with its comments blanked, preserving offsets and line numbers.
 *
 * Blanked rather than stripped for the reason `motion.test.ts` gives: the prose in this
 * sheet names the declarations it is explaining the absence of — the palette row's note
 * says "no `border-left`" and the button's says `.btn-sm` — so a scan that read comments
 * would fail the file against its own documentation, and one that deleted them would
 * report the wrong line.
 */
const CSS = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));

/** Every top-level rule in the sheet, as selector → body. Nested at-rules included. */
function rules(): Array<{ selector: string; body: string }> {
  const out: Array<{ selector: string; body: string }> = [];
  for (const [, selector, body] of CSS.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
    out.push({ selector: selector!.trim(), body: body! });
  }
  return out;
}

/** The body of the one rule whose selector is exactly `selector`. */
function rule(selector: string): string {
  const found = rules().filter((r) => r.selector === selector);
  expect(found, `base.css has no rule for \`${selector}\``).toHaveLength(1);
  return found[0]!.body;
}

/** The value of `property` inside a rule body, whitespace collapsed. */
function declaration(body: string, property: string): string | null {
  const match = new RegExp(`(?<![-A-Za-z])${property}\\s*:([^;]*)`).exec(body);
  return match ? match[1]!.trim().replace(/\s+/g, " ") : null;
}

/** Every `var(--name)` a rule body reads. */
function tokensIn(body: string): string[] {
  return [...body.matchAll(/var\(\s*(--[A-Za-z0-9_-]+)/g)].map((m) => m[1]!);
}

/**
 * The opening tag containing `index`, as source.
 *
 * Brace depth rather than the first `>`, because a JSX attribute holds arbitrary
 * expressions: `onClick={() => s.setPalette(false)}` contains both a `>` and a `}` that
 * would end the tag early under a naive scan. The same reader `geometry.test.ts` carries,
 * and deliberately a second copy rather than an import from a test file — the two ask
 * different questions of it and neither should be able to break the other by refining it.
 */
function openingTag(text: string, index: number): string {
  const start = text.lastIndexOf("<", index);
  let depth = 0;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return text.slice(start, i + 1);
  }
  return text.slice(start);
}

/* ------------------------------------------------------------ the height set */

describe("the control heights, which is one closed set and not an open one", () => {
  it("defines_six_rungs_shared_by_the_three_chromes_and_no_others", () => {
    const defined = [...CSS.matchAll(/(--h-\d+)\s*:\s*([^;]+);/g)].map(
      ([, name, value]) => `${name}: ${value!.trim()}`,
    );
    // Roles, not sizes. 20 is a state chip, 28 a filter chip, 32 an inline button and a
    // tab, 36 a form control, 44 the search pill and the primary action, 56 the command
    // bar. `docs/COMPONENTS.md` prints the table.
    //
    // **This used to be two sets and it is one.** Four surface rungs, 20 / 22 / 26 / 30,
    // sat beside two chrome heights, 31 and 32, on the argument that a control inside a
    // surface is chosen for how it reads while a control inside a band is the band's
    // height less the air the band leaves. The argument was sound and the split is gone
    // anyway, because the geometry is global now: three chromes, one layout, one scale,
    // and a band's control is on it like everything else. What kept the two sets apart was
    // that the bands had been drawn to numbers the surface rungs could not reach; the six
    // below are drawn to fit both, so the distinction has nothing left to hold.
    //
    // The discipline the split protected is unchanged and it is now the whole of this
    // test: **six rungs, no seventh.** A system acquires seven button heights the way it
    // acquires five, one correct call site at a time, and the assertion below is what
    // makes the seventh a conversation rather than a commit.
    //
    // 56 is the one rung with a reader that is not a control, and that is worth saying
    // out loud. `--topbar-h: var(--h-56)` since 18c7702: the bar reads the rung rather
    // than repeating the number, because the design does not draw a bar and a top rung
    // that differ. No *control* in the product is 56 tall; the ones the design puts on
    // this rung arrive with the surfaces of phases 2b and 2c. It used to sit here as a
    // rung nothing read at all, carried by `tokens.test.ts` as unread, and it left that
    // list when the bar was pointed at it.
    expect(defined.sort()).toEqual([
      "--h-20: 20px",
      "--h-28: 28px",
      "--h-32: 32px",
      "--h-36: 36px",
      "--h-44: 44px",
      "--h-56: 56px",
    ]);
  });

  it("is_read_rather_than_written_at_every_height_in_its_range", () => {
    // The exit criterion as an assertion. `(?<![-A-Za-z])` is what keeps `max-height`,
    // `min-height` and `lineHeight` out: only the property itself, in CSS or in a style
    // object, and only where the value is a bare number rather than a rung.
    //
    // The range is the scale's own, so it widened with it: 20 to 56 rather than 20 to 30.
    // That is twenty-six more numbers a call site cannot write, and the only ones it
    // costs are the ones the six rungs already answer.
    const literals: string[] = [];
    const scan = (name: string, text: string) => {
      for (const m of text.matchAll(/(?<![-A-Za-z])height\s*:\s*"?(\d+)/g)) {
        const px = Number(m[1]);
        if (px >= 20 && px <= 56) literals.push(`${at(name, text, m.index)} height: ${px}`);
      }
    };
    scan("design/base.css", CSS);
    for (const source of SOURCES) if (source.name !== "main.tsx") scan(source.name, source.text);

    expect(
      literals,
      `A control height was written as a number instead of read from a rung. The set is ` +
        `--h-20 / --h-28 / --h-32 / --h-36 / --h-44 / --h-56 and docs/COMPONENTS.md says ` +
        `what each is for. A seventh height is how a system acquires seven button ` +
        `heights: every one of them is correct at the call site that adds it.`,
    ).toEqual([]);
  });

  it("names_every_chrome_height_in_base_css_that_is_arithmetic_rather_than_a_rung", () => {
    // **The hole the scan above cannot see, closed the way `glow.css`'s already is.** That
    // scan reads the `height` *property*, and a chrome band declares its own custom property
    // instead: `--keyhint-h: 32px` contains no `height:` at all, so five numbers between 20
    // and 56 crossed the whole census in silence. The Glow sheet's half of this test has
    // read `--glow-*-h` by name since the composites landed, for exactly this reason; this
    // is the same reader pointed at the sheet those five live in.
    //
    // A band is not a control and none of these is asking to be a rung. What each one has to
    // do is say why it is a number, which is the same bar the nine exempted heights in
    // `glow.css` clear:
    //
    // - **`--pane-head-h`, 29px.** `--h-28` plus the hairline the band rules itself off
    //   with, under the `border-box` rule every element in this product is sized by: a
    //   28px line of `--text-meta` over a 1px rule. 28 is the rung the four `.well-mark`
    //   bars on the same edge take, so the header and the strips that stack under it are
    //   one line-height apart from each other by exactly the pixel you can see.
    //
    //   **It was 29 because `--tabstrip-h` was 29, and that pairing is gone.** The two
    //   were the ends of one shape while the header was drawn on every pane and the
    //   active tab was painted in the well's fill immediately above it. R3 made the
    //   header a split-only band and the strip took the design's 36, so a single pane has
    //   no header for its tab to meet and a split's header is a whole band away from one.
    //   `--tabstrip-h` left this table with that argument: it reads `--h-36` now, which is
    //   what the design draws and is not a literal to explain.
    // - **`--panelheader-h`, 38px.** A panel's own header band, between the form rung and
    //   the search pill and neither of them: it holds a label and, sometimes, one `.btn-xs`.
    // - **`--keyhint-h`, 32px.** The one that *coincides* with a rung and is a literal
    //   anyway. It is the 28px control inside it plus two pixels of air at each edge, so a
    //   band that read `--h-32` would be claiming to be the inline button's height rather
    //   than to be derived from `--h-28`. `--topbar-h` reads `--h-56` for the opposite
    //   reason: the design draws the bar at the top rung.
    // - **`--review-dock-h`, 172px.** Above the scale, like the stat chip and the chart in
    //   the Glow sheet, and for the same kind of reason: four `.list-row`s and part of a
    //   fifth, where the part of the fifth is what tells a reader the band scrolls.
    // - **`--wordmark-h`, 34px, was here and has left.** It was the height the old lockup
    //   image was drawn at. The lockup is the mark and the word now, the mark at the
    //   lockup's own `--h-32` and the word on the type scale, so nothing reads a 34.
    //
    // `--review-tree-w`, `--inspector-w` and `--handle-w` are widths and are not in the
    // range this is about; `--topbar-h` is absent because it reads a rung and so is not a
    // literal to explain.
    const NOT_A_RUNG: Record<string, number> = {
      "--pane-head-h": 29,
      "--panelheader-h": 38,
      "--keyhint-h": 32,
      "--review-dock-h": 172,
    };

    const declared: Array<{ name: string; px: number }> = [];
    for (const found of CSS.matchAll(/^\s*(--[a-z0-9-]+-h)\s*:\s*(\d+)px;/gm)) {
      declared.push({ name: found[1]!, px: Number(found[2]) });
    }
    // Non-vacuity: a pattern that stopped matching would agree with an empty table.
    expect(declared.length, "base.css declares no chrome height as a literal").toBeGreaterThan(
      3,
    );

    expect(
      declared
        .filter(({ name, px }) => NOT_A_RUNG[name] !== px)
        .map(({ name, px }) => `${name}: ${px}px`),
      `A chrome height in base.css is a number and nothing says why. Either point it at a ` +
        `rung, the way --topbar-h reads --h-56 and --tabstrip-h reads --h-36, or add it ` +
        `to NOT_A_RUNG with the argument for why the band is not a control: the five ` +
        `already there are a rung plus its own hairline, a panel header between two ` +
        `rungs, a band derived from the control inside it, one above the scale entirely, ` +
        `and the height an image is drawn at.`,
    ).toEqual([]);

    // And an exemption that stopped being drawn is deleted rather than left as permission
    // nothing uses, which is the rule the Glow half of this test already keeps.
    expect(
      Object.entries(NOT_A_RUNG).filter(
        ([name, px]) => !declared.some((d) => d.name === name && d.px === px),
      ),
      `An exempted chrome height is no longer declared. Delete the entry.`,
    ).toEqual([]);
  });

  it("holds_the_fatal_overlays_two_buttons_at_the_default_rung_it_cannot_read", () => {
    // `main.tsx`'s failure overlay is deliberately plain DOM with inline styles, because
    // it exists for the case where the stylesheet, the theme or React is the thing that
    // failed. A custom property with no stylesheet behind it resolves to nothing, so the
    // two controls there would collapse to their content at the moment they are the only
    // ones on screen — the file is exempt from the scan above for that reason and not
    // because two buttons went unnoticed.
    //
    // Exempt from the mechanism, not from the number: this compares the literals against
    // the rung, which is the mirror `bell-pulse.test.ts` keeps between a keyframe and a
    // constant in `TerminalPane`.
    const main = SOURCES.find((s) => s.name === "main.tsx")!;
    const rung = /--h-32:\s*(\d+)px/.exec(CSS)![1];
    const heights = [...main.text.matchAll(/height:(\d+)px/g)].map((m) => m[1]);
    expect(heights, `main.tsx draws two controls and both are the default rung`).toEqual([
      rung,
      rung,
    ]);
  });

  it("counts_the_files_it_walked_so_a_broken_walk_cannot_pass_silently", () => {
    // Without this a path mistake makes the scan above walk nothing and report success.
    expect(SOURCES.length).toBeGreaterThan(40);
    expect(CSS.length).toBeGreaterThan(10_000);
  });
});

/* -------------------------------------------------- the Glow component sheet */

/**
 * The two rules the Glow library is held to that its own tests cannot state.
 *
 * A component's dom test can say what class arrives and what text is drawn; neither of
 * these is visible from there. The colour rule is about a file that no component test
 * reads, and the height rule is about a *set*, which is only checkable by enumerating it.
 */
describe("the Glow component sheet, which is one closed set of colours and heights", () => {
  /** `glow.css` with its comments blanked, offsets and line numbers preserved. */
  const GLOW = GLOW_CSS.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));

  /** Every `.ts` and `.tsx` under `design/glow/`, tests excluded. */
  const GLOW_SOURCES = SOURCES.filter((source) => source.name.startsWith("design/glow/"));

  it("writes_no_colour_literal_in_the_stylesheet_or_in_any_component_beside_it", () => {
    // Every colour in the Glow library is a `--tervin-*` token or a `color-mix` of one.
    // The reason is the same one `no_component_writes_a_colour_literal` gives one describe
    // up and it is sharper here: this library is the vocabulary the whole product is about
    // to be re-composed from, so a literal in it is a colour no chrome can reach, in a
    // component every surface will draw.
    //
    // Both halves are scanned, because a colour that cannot be written in the sheet gets
    // written at the call site. `fill=`, `stroke=` and a `style` object are how it would
    // arrive in a `.tsx`, and the icons are the obvious place: twenty-four SVG glyphs
    // whose design file gives each of them a hex. They draw in `currentColor` instead.
    const literal = /#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(/g;
    const offenders: string[] = [];

    for (const found of GLOW.matchAll(literal)) {
      offenders.push(`${at("design/glow/glow.css", GLOW, found.index)} ${found[0]}`);
    }
    for (const source of GLOW_SOURCES) {
      // Line comments as well as block ones: the prose in these files quotes the design's
      // own values while explaining which token replaced them, and a scan that read
      // comments would fail each file against its own documentation.
      const text = source.text
        .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "))
        .replace(/\/\/[^\n]*/g, (m) => " ".repeat(m.length));
      for (const found of text.matchAll(literal)) {
        offenders.push(`${at(source.name, text, found.index)} ${found[0]}`);
      }
    }

    expect(
      offenders,
      `The Glow library writes a colour literal. Every colour here is a --tervin-* token ` +
        `or a color-mix of one, so that a component never asks which chrome it is in and ` +
        `a chrome can never be handed a surface it cannot paint.`,
    ).toEqual([]);
  });

  it("reads_a_rung_for_every_height_but_the_nine_that_are_not_control_heights", () => {
    // The height scan one describe up covers `base.css` and every `.tsx`; this is the same
    // rule over the component sheet, with the difference that makes it a separate test.
    // Nine heights in `glow.css` are not read from a rung, and none of them is a control
    // height. Six are literals at the rule that draws them:
    //
    // - **22px, the switch track.** The height scale is what a button, a chip or a field
    //   *is*. A switch track is a graphic sized by the thumb inside it plus its air, and
    //   its three numbers are arithmetic: 40 wide, a 16px thumb, 3px of air, so 18px of
    //   travel. Putting 22 on the scale would make a seventh rung out of a number no
    //   control will ever be.
    // - **24px, a bare glyph's hit target.** What a pointer has to reach rather than what
    //   the control is. `--h-24` was on the scale once and spec 20.9 deleted it precisely
    //   because it was a size rather than a role. The rule has two wearers now, the kebab's
    //   trigger and the modal's close, and the key below is the whole selector so that a
    //   third wearer is a visible change rather than a silent one.
    // - **22px, the select's provider tile**, and **24px, the rail's icon slot and the
    //   role tile.** All three are *squares a glyph sits in* rather than controls: the
    //   provider tile holds one capital, the rail's slot an 18px icon, and the role tile a
    //   14px one punched out of the role's own colour; each is declared with a matching
    //   `width` on the same rule, which is the shape that says "a box" rather than "a
    //   control". Their heights coincide with the two above and that is a coincidence
    //   rather than a relationship: the switch track is 22 because of the thumb inside it,
    //   and the provider tile is 22 because that is what fits a letter beside a 44px
    //   field's text. The rail's slot and the role tile share one rule rather than writing
    //   24 twice, so the key below is the whole selector and a third wearer is a visible
    //   change rather than a silent one — the same arrangement the kebab's trigger and the
    //   modal's close already have.
    // - **96px, the stat chip**, and **120px, the chart's box with no data in it.** Both
    //   are *above* the scale rather than beside it, which is a different argument again:
    //   the top rung is 56 and is the command bar's, so a number nearly twice it is not a
    //   control that grew, it is a panel. 96 is what fits a 40px badge over a 24px figure
    //   with the design's padding; 120 is the height of the chart the sentence stands in
    //   for, so a surface does not reflow the moment the first point arrives.
    //
    // Three are custom properties, because each is drawn in more than one place and the
    // design moves them together. A literal repeated across three rules is how a row height
    // comes to be 48 in a table and 46 in a rail:
    //
    // - **`--glow-row-h`, 48px.** A row of a list somebody scans: a table row, a rail item,
    //   the timeline's track. One decision and not three.
    // - **`--glow-badge-h`, 40px.** The stat chip's badge, which is a circle with a count in
    //   it. The one round surface in the library, so it takes a name rather than a rung: a
    //   rung would invite a 40px button.
    // - **`--glow-list-row-h`, 40px.** A row inside a floating list. Tighter than a table's
    //   because a list you are choosing from is scanned in one pass with the pointer already
    //   moving.
    //
    // Enumerated with the value, so a tenth fails and so does any of these moving. That is
    // what makes this an exemption for a list of numbers rather than for a file, and the
    // count in the prose above is the length of this table rather than a second copy of it:
    // the sentence said "two" for a whole task while the table held seven.
    const NOT_CONTROL_HEIGHTS: Record<string, number> = {
      ".glow-toggle": 22,
      ".glow-kebab-trigger, .glow-modal-close": 24,
      ".glow-select-tile": 22,
      ".glow-role-tile, .glow-rail-icon": 24,
      ".glow-stat": 96,
      ".glow-chart-absent": 120,
      "--glow-row-h": 48,
      "--glow-badge-h": 40,
      "--glow-list-row-h": 40,
    };
    expect(
      Object.keys(NOT_CONTROL_HEIGHTS),
      "the prose above says nine; count the table rather than the sentence",
    ).toHaveLength(9);

    // **The floor is 20 and there is no longer a ceiling.** Below 20 is not a control at
    // all: a 16px switch thumb, a 6px progress track, a 3px timeline rule and a 9px grip are
    // graphics, and a rule that made those name a rung would be asking for a seventh one.
    // Above 56 used to be excluded too, on the reading that the scale's top rung was the
    // top of the question, and that let two real numbers through in silence: the stat chip's
    // 96 and the chart's 120 were outside the range and outside the enumeration at once,
    // which is the exact state this test exists to prevent. A number above the scale still
    // has to say why it is not a control, so it is now in the same list with the same
    // argument beside it.
    //
    // `min-height` is read as well as `height`, and it was not until the composites landed.
    // The old pattern excluded it through the lookbehind that keeps `line-height` out, so a
    // row written `min-height: 40px` crossed the whole scan in silence, which is the same
    // shape of hole one level down. `max-height` is deliberately still out: it is a bound on
    // a surface that fits its contents, not a height, and the two in this sheet are the
    // select list's 300 and the modal's 88vh.
    const literals: Array<{ selector: string; px: number }> = [];
    for (const [, selector, body] of GLOW.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      for (const found of body!.matchAll(/(?<![-A-Za-z])(?:min-)?height\s*:\s*(\d+)px/g)) {
        const px = Number(found[1]);
        if (px < 20) continue;
        literals.push({ selector: selector!.trim().replace(/\s+/g, " "), px });
      }
    }

    // And the custom properties that stand in for a rung, keyed by their own names. A
    // property is not a rule, so it would otherwise never reach the scan at all, and
    // "declare it as a variable" would be the way round every argument above.
    for (const found of GLOW.matchAll(/(--glow-[a-z-]*-h)\s*:\s*(\d+)px/g)) {
      literals.push({ selector: found[1]!, px: Number(found[2]) });
    }

    const unexplained = literals.filter(
      ({ selector, px }) => NOT_CONTROL_HEIGHTS[selector] !== px,
    );
    expect(
      unexplained.map(({ selector, px }) => `${selector} { height: ${px}px }`),
      `A height in glow.css is written as a number rather than read from a rung. The set ` +
        `is --h-20 / --h-28 / --h-32 / --h-36 / --h-44 / --h-56 and docs/COMPONENTS.md ` +
        `says what each is for. If this is genuinely not a control height, add it to ` +
        `NOT_CONTROL_HEIGHTS with the argument, the way the switch track, the bare glyph's ` +
        `hit target, the two panels above the scale and the three named properties are.`,
    ).toEqual([]);

    // And both exemptions are still exercised, so one that stopped being drawn is deleted
    // rather than left as permission nothing uses.
    expect(
      Object.entries(NOT_CONTROL_HEIGHTS).filter(
        ([selector, px]) => !literals.some((l) => l.selector === selector && l.px === px),
      ),
      `An exempted height is no longer drawn. Delete the entry.`,
    ).toEqual([]);

    // Non-vacuity: the sheet does read rungs, and a parse that found none of them would
    // agree with the empty list above.
    expect([...GLOW.matchAll(/height:\s*var\(--h-\d+\)/g)].length).toBeGreaterThan(6);
  });

  it("reads_a_role_token_for_every_corner_but_the_graphics_that_are_not_surfaces", () => {
    // The height scan's shape, pointed at the other half of the geometry. `base.css` pins
    // five corners by role, panel / card / chip / button / modal, and the argument for
    // reading them rather than writing numbers is the one spec 20.9 made about heights: a
    // size is a thing anybody can add another of and a role is not. The product carried two
    // overlay corners at once for exactly as long as seven dialogs each wrote their own.
    //
    // What is not a surface has no role to read, and those are enumerated here with the
    // same discipline the heights get: a value, a selector, and the reason it is a shape
    // rather than a corner.
    //
    // - **11px, the switch track.** Half of 22, which is what makes a pill out of a
    //   rectangle. It is arithmetic on the track's own height rather than a corner somebody
    //   chose, and it moves when the track does.
    // - **50%, the switch thumb and the stat chip's badge.** A circle. There is no corner
    //   token that means "round", and a role scale that grew one would be a scale with a
    //   shape in it.
    // - **3px, the 6px tracks**, the criteria meter and the chart's bar rows. Half of six,
    //   the same arithmetic as the switch, and both halves of each track carry it so the
    //   fill's end matches the well it sits in.
    // - **2px, the 3px and 2px rules**, the tab underline, the timeline's track, its
    //   elapsed part, the playhead and its grip. A 2px bar with a 2px corner is a capsule;
    //   these are the thinnest marks in the library and none of them is a surface.
    // - **0 2px 2px 0, the rail's active bar.** Flush to the panel's left edge, so only the
    //   two corners inside the panel are rounded. The one asymmetric corner in the sheet,
    //   and the asymmetry is what says the mark belongs to the edge rather than floating
    //   beside it.
    // - **7px, the role tile.** `Tervin.dc.html:176`'s own figure for a 24px square with a
    //   glyph punched out of it, and the same argument the heights table makes about that
    //   24: a corner token names a *surface* and this is a shape the size of the thing
    //   inside it. Reading `--radius-chip` here would be the tail wagging the dog — a chip
    //   is a control with a word in it and this is neither — and it would also be a
    //   different number, since that role is 6.
    const NOT_SURFACE_CORNERS: Record<string, string> = {
      ".glow-toggle": "11px",
      ".glow-toggle::after": "50%",
      ".glow-stat-badge": "50%",
      ".glow-bar": "3px",
      ".glow-bar-fill": "3px",
      ".glow-chart-bar": "3px",
      ".glow-chart-bar-fill": "3px",
      ".glow-tabs-underline": "2px",
      ".glow-timeline-track": "2px",
      ".glow-timeline-elapsed": "2px",
      ".glow-timeline-playhead": "2px",
      ".glow-timeline-grip": "2px",
      ".glow-rail-bar": "0 2px 2px 0",
      ".glow-role-tile": "7px",
    };

    const corners: Array<{ selector: string; value: string }> = [];
    for (const [, selector, body] of GLOW.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      for (const found of body!.matchAll(/border-radius\s*:\s*([^;]+)/g)) {
        corners.push({
          selector: selector!.trim().replace(/\s+/g, " "),
          value: found[1]!.trim(),
        });
      }
    }

    const ROLE = /^var\(--radius-(panel|card|chip|button|modal)\)$/;
    const unexplained = corners.filter(
      ({ selector, value }) => !ROLE.test(value) && NOT_SURFACE_CORNERS[selector] !== value,
    );
    expect(
      unexplained.map(({ selector, value }) => `${selector} { border-radius: ${value} }`),
      `A corner in glow.css is written as a number rather than read from a role token. The ` +
        `set is --radius-panel / --radius-card / --radius-chip / --radius-button / ` +
        `--radius-modal, the chrome writes all five, and docs/DESIGN.md says what each is ` +
        `for. If this is genuinely a shape rather than a surface, add it to ` +
        `NOT_SURFACE_CORNERS with the argument, the way the switch track and the 6px ` +
        `tracks are.`,
    ).toEqual([]);

    // And every exemption is still drawn, so one that stopped being used is deleted rather
    // than left as permission nothing exercises.
    expect(
      Object.entries(NOT_SURFACE_CORNERS).filter(
        ([selector, value]) => !corners.some((c) => c.selector === selector && c.value === value),
      ),
      `An exempted corner is no longer drawn. Delete the entry.`,
    ).toEqual([]);

    // Non-vacuity: the sheet does read the role tokens, and a parse that found no corners
    // at all would agree with both empty lists above.
    expect(corners.filter(({ value }) => ROLE.test(value)).length).toBeGreaterThan(20);
  });
});

/* ---------------------------------------------------------------- the button */

describe("the button, pinned by role", () => {
  it("gives_each_of_the_three_rungs_its_own_height_and_all_three_one_corner", () => {
    expect(declaration(rule(".btn"), "height")).toBe("var(--h-32)");
    expect(declaration(rule(".btn"), "border-radius")).toBe("var(--radius-button)");
    expect(declaration(rule(".btn-xs"), "height")).toBe("var(--h-28)");
    expect(declaration(rule(".btn-lg"), "height")).toBe("var(--h-36)");
    // **One button corner, and this test used to assert the opposite.** Paper Chrome
    // pinned a pair, radius 5 below 30 and 6 at 30, and `.btn-lg` was the one control
    // in the product the second half applied to. The design gives buttons a single corner,
    // so the pair is gone; remapping the declaration rather than deleting it would have
    // left the largest button in the product two pixels *tighter* than `.btn`, which is
    // the inversion the pair existed to prevent. Both modifiers state no radius and take
    // `.btn`'s.
    expect(declaration(rule(".btn-lg"), "border-radius")).toBeNull();
    expect(declaration(rule(".btn-xs"), "border-radius")).toBeNull();
  });

  it("keeps_the_tightest_rung_an_enumeration_rather_than_a_height_anything_may_take", () => {
    // **This asserted three readers and now asserts two, and the change is a retirement
    // rather than a change to the scale.** 28 was a fifth rung admitted beside four on the
    // argument that a height arrives with a role attached or not at all, and the way that
    // argument stops being true is a call site taking 28 because it was there. The Glow
    // scale has six rungs and no rung on sufferance, so an inline button and the bars drawn
    // on the terminal grid take it as ordinary members.
    //
    // The claim lived in `surface-vocabulary.test.ts`, beside `.filter-chip`, which was the
    // rung's first reader and left with the rest of the v2 surface vocabulary in phase 2c's
    // retirement task. Here instead, because this is the file the six rungs are declared and
    // counted in, and a claim about the scale parked next to one of its readers goes
    // wherever that reader goes. `.well-mark` is in the list because
    // `terminal-surfaces.test.ts` holds it equal to a constant in TypeScript; a third reader
    // is a decision somebody makes in this file.
    const readers = [...CSS.matchAll(/([^{}]*)\{([^{}]*)\}/g)]
      .filter(([, , body]) => /var\(--h-28\)/.test(body!))
      .map(([, selector]) => selector!.trim())
      .sort();
    expect(readers).toEqual([".btn-xs", ".well-mark"]);
  });

  it("draws_a_toggle_that_is_on_without_reaching_for_the_accent", () => {
    // The vocabulary had three fill recipes and no pressed state, and the census at the
    // bottom of this file is where that showed up: four `.btn`s carry `aria-pressed` and
    // one of them says which way it is set nowhere a person can see.
    const pressed = rule('.btn[aria-pressed="true"]');
    expect(declaration(pressed, "background")).toBe("var(--tervin-raised)");
    // `.btn`'s own ink, written out for the one recipe that would otherwise stay muted:
    // `.btn-ghost` has no border to change, so the fill and the ink are all it can say.
    expect(declaration(pressed, "color")).toBe("var(--tervin-ink)");
    // Not the accent, which means "this needs you" in this product. A toggle that is
    // simply on is not asking for anything, and the accent discipline would in any case
    // have to admit a fill it has no entry for.
    expect(declaration(pressed, "background")).not.toMatch(/accent/);

    // After `:hover`, at equal specificity, so a pressed control does not lose its fill
    // under the pointer — which would be a flicker at the moment you are about to press
    // it again. The two share a value and that is a real cost, recorded in `base.css`:
    // this sheet has one lift for a control, and inventing a second so hover and pressed
    // could differ would put a new ground behind the least of the questions a ground
    // gets asked.
    const order = rules().map((r) => r.selector);
    expect(order.indexOf('.btn[aria-pressed="true"]')).toBeGreaterThan(
      order.indexOf(".btn:hover:not(:disabled)"),
    );
  });

  it("has_no_size_modifier_that_returns_the_default_to_the_shell_rung", () => {
    // `.btn-sm` existed because `.btn` was 28, a rung Paper Chrome names for nothing, and
    // twenty-one call sites wrote the modifier to get back to 26. The default is 26 now,
    // so the modifier is a class that would change nothing — which is worse than a wrong
    // default, because it looks like it is doing something.
    const uses = SOURCES.flatMap((s) =>
      [...s.text.matchAll(/btn-sm/g)].map((m) => at(s.name, s.text, m.index)),
    );
    expect(uses).toEqual([]);
    expect(CSS).not.toMatch(/\.btn-sm\s*[,{]/);
  });

  it("draws_the_label_on_a_filled_button_out_of_the_chromes_own_ink_for_that_fill", () => {
    // `--tervin-accent-ink` equals `--tervin-bg` under two of the three today, Glow and
    // Paper, which is why this moves no pixel under either and is still worth asserting:
    // they are equal by coincidence, and a chrome that lightened its page by a step would
    // take this label with it. Graphite is the one that already parted, `#FFFFFF` against
    // a `#08080A` page, and it is the reason the label reads its own token rather than
    // the page's.
    expect(declaration(rule(".btn-primary"), "color")).toBe("var(--tervin-accent-ink)");
    expect(declaration(rule(".btn-primary"), "background")).toBe("var(--tervin-accent)");
    // Outlined, never filled: filled red reads as a state rather than as a choice.
    expect(declaration(rule(".btn-danger"), "background")).toBeNull();
    expect(declaration(rule(".btn-danger"), "border-color")).toBe("var(--tervin-red)");
  });

  it("puts_the_dialog_rung_only_on_the_controls_that_end_a_question", () => {
    // An enumeration rather than a rule, because "is this control a decision" is not a
    // thing a scan can answer. Spec 20.10 restyles the other dialogs and will add to this
    // list; the point is that it is added to deliberately. `.btn-ghost` and `.btn-lg` on
    // one control would be the tell that it is not: the ghost recipe is for a control
    // that must not read as an answer.
    // `className="…"` rather than the bare word: the prose in `ApprovalSheet` explains
    // which controls take the rung and which deliberately does not, and a scan that read
    // comments would count the explanation as a sixth control.
    const uses = SOURCES.flatMap((s) =>
      [...s.text.matchAll(/className="[^"]*btn-lg/g)].map((m) => ({
        where: at(s.name, s.text, m.index),
        tag: openingTag(s.text, m.index),
      })),
    );
    expect(uses.map((u) => u.where.split(":")[0])).toEqual([
      "components/ApprovalSheet.tsx",
      "components/ApprovalSheet.tsx",
      "components/ApprovalSheet.tsx",
      "components/ApprovalSheet.tsx",
      "components/ApprovalSheet.tsx",
    ]);
    expect(uses.filter((u) => u.tag.includes("btn-ghost")).map((u) => u.where)).toEqual([]);
  });
});

/* ----------------------------------------------------------------- the chips */

describe("the state chip, and the chip that asked for something", () => {
  it("keeps_the_state_chip_at_the_rung_the_waiting_chip_had_to_stay_clear_of", () => {
    // **One of the two is gone, and what it was pinned against is not.** `.chip-waiting`
    // was the top bar's pending pill and the v3 cluster replaced it with the bell's badge,
    // so the rule left the sheet the way `.zone-bar` and `.zone-rail` did. The claim it
    // was half of was that a chip you glance past and a button you are meant to press may
    // not be within a rung of each other in height, corner or size, and the half that can
    // still be asserted is the state chip's own rung: 20 tall, a chip's corner, the chip
    // type rung. A pending chip written from memory at those three values is the collapse
    // this pair existed to refuse, and it fails the assertion below rather than this one.
    const state = rule(".chip");
    expect(declaration(state, "height")).toBe("var(--h-20)");
    expect(declaration(state, "border-radius")).toBe("var(--radius-chip)");
    expect(declaration(state, "font-size")).toBe("var(--text-chip)");
  });

  it("has_no_waiting_chip_rule_left_for_a_new_control_to_wear_without_re_deciding_it", () => {
    // The absence, asserted rather than left to the sheet's prose. A rule with nothing
    // wearing it is worse than no rule: the next person who needs a chip that *asks* for
    // something finds a ready-made one and takes none of the decisions inside it, and two
    // of those decisions cost something to get right: that such a chip is its own control
    // and never a `.chip` modifier, and that its amber is Paper Chrome's block rather than
    // the dot colour, which `contrast.test.ts` caught at 2.70 under Paper.
    expect(
      rules().filter((r) => /(^|[\s,]).chip-waiting\b/.test(r.selector)).map((r) => r.selector),
      "a `.chip-waiting` rule is back; base.css keeps the argument and not the rule",
    ).toEqual([]);
    expect(CSS).not.toMatch(/\.chip-waiting-/);
  });

  it("never_lets_a_chip_that_asks_be_worn_as_a_modifier_of_the_state_chip", () => {
    // Six pixels of height and one pixel of corner is the difference between a label you
    // glance past and a button you are meant to press. A class string carrying both would
    // be a control that is neither. Kept pointed at the old name because that is the
    // spelling a revert would reach for, and it costs one regex to keep the trap set.
    const both = SOURCES.flatMap((s) =>
      [...s.text.matchAll(/className="([^"]*chip-waiting[^"]*)"/g)].map((m) =>
        at(s.name, s.text, m.index),
      ),
    );
    expect(both).toEqual([]);
  });
});

/* ------------------------------------------------------------------ the rows */

describe("the row geometries, of which there are five on purpose", () => {
  it("gives_the_palette_row_none_of_the_three_marks_a_list_row_carries", () => {
    const list = rule(".list-row");
    const palette = rule(".palette-row");
    // What a list row is: a hairline under it, and a 2px left border reserved on every
    // row so the selected one does not shift its content sideways.
    expect(declaration(list, "border-bottom")).toBe("1px solid var(--tervin-hairline)");
    expect(declaration(list, "border-left")).toBe("2px solid transparent");
    expect(declaration(list, "padding")).toBe("var(--sp-5) var(--sp-6)");
    // What the palette's is not. Written out rather than derived with three overrides,
    // because an implementer building one shared Row primitive would find every
    // declaration cancelled — so this is a decision recorded, not a discovery waiting.
    expect(declaration(palette, "border-bottom")).toBeNull();
    expect(declaration(palette, "border-left")).toBeNull();
    expect(declaration(palette, "border")).toBe("none");
    expect(declaration(palette, "padding")).toBe("var(--sp-3) var(--surface-pad)");
    // 8 and 14. The second is `--surface-pad` rather than a spacing rung, which is the
    // token that already holds 14 in this product.
    expect(CSS).toMatch(/--sp-3:\s*8px/);
    expect(CSS).toMatch(/--surface-pad:\s*14px/);

    // The one thing it takes that a list row does not: the overlay's own corner. A row
    // that reached both edges of the card would need none — the card would clip the
    // fill — but the list is inset, and inside an inset the selection is a free-standing
    // rectangle whose sharp corners would be the only square ones in the dialog. The
    // overlay's rung rather than a control's, because the row is the width of the card
    // and follows it rather than being a box you press between other boxes.
    expect(declaration(palette, "border-radius")).toBe("var(--radius-modal)");
    expect(declaration(list, "border-radius")).toBeNull();
  });

  it("marks_the_palette_selection_with_a_fill_and_nothing_else", () => {
    const selected = rule('.palette-row[aria-selected="true"]');
    expect(declaration(selected, "background")).toBe("var(--tervin-panel)");
    expect(declaration(selected, "border-left-color")).toBeNull();
    // One declaration for hover and selection, because in this control they are one
    // state: `onMouseEnter` moves the index, so a hovered row *is* the row Return runs.
    expect(CSS).not.toMatch(/\.palette-row:hover/);
    // The palette's rows left `.palette-row` in spec 048 phase 2 for the stock command
    // item, and the rule moved with them: one fill on the selected row, and no hover
    // style of its own, because hover moves the selection.
    const palette = SOURCES.find((s) => s.name === "components/CommandPalette.tsx")!;
    expect(palette.text).toMatch(/<CommandItem/);
    expect(palette.text).not.toMatch(/className="(?:palette|list)-row/);
    const item = SOURCES.find((s) => s.name === "components/ui/command.tsx")!;
    expect(item.text).toMatch(/aria-selected:bg-accent/);
    expect(item.text).not.toMatch(/hover:bg-|border-l/);
  });

  it("draws_no_rule_between_tree_rows_because_the_indent_is_the_hierarchy", () => {
    // A hairline runs the full width of the column and therefore straight across the
    // indentation, which after spec 38.3 is the only thing carrying the nesting. It is
    // `.field-log`'s argument — rules between rows fight the walk down them — with a
    // second reason this list has and that one does not.
    const tree = rule(".tree-row");
    expect(declaration(tree, "border-bottom")).toBe("none");
    // The one mark it keeps from `.list-row`: it is still a list of things you pick one
    // of, and the 2px is reserved on every row so choosing one moves no text.
    expect(declaration(tree, "border-left")).toBe("2px solid transparent");
    expect(declaration(rule('.tree-row[aria-selected="true"]'), "border-left-color")).toBe(
      "var(--tervin-accent)",
    );

    const explorer = SOURCES.find((s) => s.name === "components/FileExplorer.tsx")!;
    expect(explorer.text).toMatch(/className="tree-row"/);
    expect(explorer.text).not.toMatch(/className="list-row/);
  });

  it("fits_twice_as_many_entries_in_a_column_as_the_list_row_it_replaced", () => {
    // The reported defect as a number. `.list-row` is 12px above and below plus a
    // hairline, which at the meta rung is 41.68px — so the explorer showed fifteen
    // entries in a full-height column and the owner said so. Every term is read out of
    // the rules that declare it, so moving the inset or the meta rung fails here rather
    // than quietly changing what the claim means.
    const px = (name: string) => Number(new RegExp(`--${name}:\\s*([\\d.]+)px`).exec(CSS)![1]);
    const lineHeight = Number(
      /^body \{[^}]*?line-height:\s*([\d.]+)/ms.exec(CSS.slice(CSS.indexOf("\nbody {")))![1],
    );
    const lineBox = px("text-meta") * lineHeight;

    const listInset = px(/var\(--(sp-\d)\)/.exec(declaration(rule(".list-row"), "padding")!)![1]!);
    const listRow = listInset * 2 + 1 + lineBox;

    const treeInset = px(
      /var\(--(sp-\d)\)/.exec(declaration(rule(".tree-row"), "padding-block")!)![1]!,
    );
    // No hairline to add: the rule above asserts there is none.
    const treeRow = treeInset * 2 + lineBox;

    // A full-height column on the machine this was reported from, less the panel header
    // and the footer sentence — the space the rows actually get.
    const COLUMN = 630;
    expect(
      Math.floor(COLUMN / listRow),
      `A \`.list-row\` is ${listRow.toFixed(2)}px, which is what the explorer used to ` +
        `draw. If this is no longer fifteen the finding this slice answers has changed.`,
    ).toBe(15);
    expect(
      Math.floor(COLUMN / treeRow),
      `A \`.tree-row\` is ${treeRow.toFixed(2)}px, so a ${COLUMN}px column shows ` +
        `${Math.floor(COLUMN / treeRow)} entries against the fifteen it showed before. ` +
        `Spec 38.3 asks for substantially more than fifteen; if this drops back toward ` +
        `it, the tree is air again.`,
    ).toBeGreaterThanOrEqual(28);
  });

  it("keeps_the_row_action_out_of_the_way_without_letting_the_name_reflow", () => {
    // An *Open* button drawn on every markdown row is a second column of controls down
    // a panel whose first column is the thing you came to read. Revealed on hover, on
    // focus inside the row, and on selection — the third is what keeps it from being
    // mouse-only, since a keyboard reaches the row before the button.
    expect(declaration(rule(".tree-row .tree-row-action"), "visibility")).toBe("hidden");
    const shown = rule(
      '.tree-row:hover .tree-row-action, .tree-row:focus-within .tree-row-action, .tree-row[aria-selected="true"] .tree-row-action',
    );
    expect(declaration(shown, "visibility")).toBe("visible");
    // `visibility`, never `display`: the button holds its space at all times, so a name
    // does not reflow the moment a pointer crosses the row.
    expect(shown).not.toMatch(/display:/);
  });
});

/* -------------------------------------------------- the eight nobody named */

describe("the fact list", () => {
  it("holds_its_key_column_at_one_width_in_both_declarations_that_set_it", () => {
    const key = rule(".fact-list dt");
    // Both, because a flex basis alone loses to content and a width alone loses to
    // `flex-shrink`. 118 is the reference build's narrowest of three, and
    // `design/columns.test.ts` measures every key this product draws against it.
    expect(declaration(key, "flex")).toBe("0 0 118px");
    expect(declaration(key, "width")).toBe("118px");
  });

  it("is_a_definition_list_rather_than_a_row_with_a_label_in_a_tooltip", () => {
    // The three facts in the approval sheet were bare spans whose labels lived only in a
    // `title`. `docs/INDICATION.md` §5 records that nobody has checked whether the
    // shipped webview opens a tooltip at all; a tooltip that is the only copy of a label
    // is that bet with the approval's "where will this run" riding on it.
    const sheet = SOURCES.find((s) => s.name === "components/ApprovalSheet.tsx")!;
    expect(sheet.text).toMatch(/<dl className="fact-list"/);
    expect(sheet.text).toMatch(/<dt>Working directory<\/dt>/);
    expect(sheet.text).not.toMatch(/title="Working directory"/);
  });
});

describe("the command echo", () => {
  it("is_drawn_in_the_wells_material_and_never_in_the_chromes", () => {
    const echo = rule(".command-echo");
    const chrome = tokensIn(echo).filter(
      (name) => name.startsWith("--tervin-") && !name.startsWith("--tervin-well"),
    );
    expect(
      chrome,
      `The command echo reads a chrome colour. A command quoted inside a card is terminal ` +
        `text, so it is drawn on the material terminal text is drawn on — under Paper the ` +
        `chrome's ink is near-black and its panels near-white, either of which on the well ` +
        `is a slab nobody can read.`,
    ).toEqual([]);
    expect(declaration(echo, "background")).toBe("var(--tervin-well)");
    expect(declaration(echo, "border")).toBe("1px solid var(--tervin-well-line)");
    expect(declaration(echo, "border-radius")).toBe("var(--radius-panel)");
  });

  it("is_not_the_block_and_not_the_well", () => {
    // The Block is a unit of scrollback with a prompt glyph, a state border and a meta
    // line; the well is a live surface a program draws into. This is a quotation of one
    // line, and spec 20.9 asks for exactly one way to show a command inside chrome.
    expect(declaration(rule(".command-echo"), "border-left")).toBeNull();

    // Four call sites. Settings' is the one spec 20.10.6 added, and it is why the
    // component was worth naming: a `<pre>` slab painting `--tervin-bg`, the *page*
    // colour, inside a dialog card. Under Graphite the card is a step lighter than the
    // page and under Paper a step darker, so the same slab sank into the sheet under one
    // chrome and floated on it under the other. It holds machine text quoted back
    // verbatim, which is what this component is, and it keeps only its own bound and its
    // own wrapping at the call site. Spec 20.10.6 fixed a second slab of the same kind
    // beside it, the remote installer's uninstall script, and that one went with the
    // installer on 2026-09-02.
    //
    // The approval sheet's is the one that is not a `<pre>` or a
    // `<code>`: it is the `<textarea>` holding the line a decision is about, which is
    // editable because `steprunner.ts` honours an edited command and re-gates it. That
    // makes it the one call site where the quoted text is also an input — and it is
    // still the same component, because the argument for the material is about *what the
    // text is* and not about which element carries it. A command quoted inside a card is
    // terminal text whether or not you can type into it, and the sheet drawing it in the
    // page colour was the same slab-in-a-dialog defect the other two had. Its one
    // override is the size, invited by the component's own note: `.command-echo` draws at
    // the meta rung, which is right beside something and too small for the one string a
    // decision is about.
    //
    // The inspector's second is the call site that shows the component was named for
    // the right thing rather than for a dialog. History's Block
    // card quotes the command a Block recorded — a line that was genuinely typed into a
    // pane, rather than one an agent is proposing — and it takes the same slab, because
    // the argument was always about *what the text is*. Its one override is the
    // wrapping: the row in the list truncates a command because it has a hundred
    // neighbours, and the card that exists to identify the row must not.
    //
    // Counted per file rather than listed by file, which is a distinction a mutation
    // found: dropping the class from *one* of a file's two slabs left the file still on
    // a list of names, so the assertion passed against a call site that had gone back to
    // painting the page colour. The inspector is the file with two of them today.
    const users = SOURCES.flatMap((s) =>
      [...s.text.matchAll(/className="command-echo/g)].map(() => s.name),
    );
    expect(users.sort()).toEqual([
      "components/ApprovalSheet.tsx",
      "components/ContextInspector.tsx",
      "components/ContextInspector.tsx",
      // The bridge's command echo, on the surface that draws it since phase 2c.
      // `components/SettingsPanel.tsx` drew the same slab and left with the rest of the
      // v2 surface vocabulary in 2c's retirement task.
      "surfaces/settings/agents.tsx",
    ]);
  });
});

describe("teal as text", () => {
  it("is_declared_in_one_component_rule_and_one_utility_and_nowhere_else", () => {
    // Spec 20.8's accent discipline is a list of lines and fills. A rule that colours
    // *text* with the accent and does not also draw a border in it is outside that list,
    // so each one has to be here with the argument for it.
    const asText = rules()
      .filter((r) => declaration(r.body, "color") === "var(--tervin-accent)")
      .filter((r) => !/border[a-z-]*color\s*:\s*var\(--tervin-accent\)/.test(r.body))
      .map((r) => r.selector);
    expect(
      asText.sort(),
      `A rule paints text in the accent. The product sanctions one component for that: ` +
        `the changed-file link, which is the only row that leaves the surface it is drawn ` +
        `on, plus the prompt glyph, the anchor default and the tone utility. An exception ` +
        `nobody can find is an exception everybody copies; see docs/COMPONENTS.md.`,
      // **`.lockup` was the second and has left.** It was the product's own name set in
      // the accent, the single place on screen where the colour was an identity rather
      // than a state or a destination, and what it coloured was the word `tervin` beside
      // the mark. The word is back beside the mark since 2026-11-15 and is set in the ink
      // rather than the accent, as the logo's own lockup draws it, so `.lockup` is still
      // not on this list. The identity reading is the far stop of the mark's own gradient,
      // which `design/accent.test.ts` holds.
      //
      // `.run-glyph` is the second and it is the only one of the four that the discipline
      // names outright: **a prompt glyph** is one of the six entries on spec 20.8's own
      // list, and it was drawn inline at its call sites until the run row made it a
      // component. It is a character rather than a word — `❯`, standing in for the prompt
      // a shell drew — so it is text to this scan and a mark to a reader, which is why it
      // needs the entry here and does not need an argument of its own beyond the one the
      // discipline already carries.
    ).toEqual([".file-link", ".run-glyph", ".tone-teal", "a"]);
  });

  it("accounts_for_every_place_the_tone_utility_is_worn", () => {
    const uses = SOURCES.flatMap((s) =>
      [...s.text.matchAll(/tone-teal/g)].map((m) => at(s.name, s.text, m.index)),
    );
    // Two different jobs rather than one worn several times.
    //
    // `shell/TopBar.tsx` is the original and it is a selection marker rather than a
    // sentence: the ✓ against the agent profile in force. Same role as `.dot-teal` one
    // class up, drawn as a glyph because it sits in a list where the other rows have
    // nothing in that column. It was in `App.tsx` until the v3 shell took the bar out of
    // there; the profile menu moved with it and the role did not change.
    //
    // The others are the redesign's one meaning for this colour, *this needs you*, and
    // each is the same fact said in the same words, which is what keeps them from being
    // exceptions:
    //
    // - `surfaces/agents/AgentsSurface.tsx`, three times: the table's stoppable column,
    //   `can be stopped` in green against `cannot be stopped` in the accent, one per row;
    //   the inbox band's `needs your answer` kicker; and the same green/accent pair on
    //   every row in the queue.
    // - `surfaces/terminal/ThreadsColumn.tsx`, the same gate word in the Terminal
    //   surface's Thread list.
    //
    // The pairing is the argument. Green means *enforceably gated* everywhere in this
    // design, and its opposite is not a failure and not a risk level — it is a decision
    // that has arrived at you and that Tervin cannot hold on your behalf. There is no
    // third hue for that and there should not be one. In every case the word carries the
    // state on its own and the colour reinforces it, so this stays inside the state-word
    // rule rather than being an exception to it: a reader who cannot tell the two hues
    // apart still reads "cannot be stopped".
    //
    // A new name here is the question worth asking, not this list growing. These are all
    // `.label` or `.meta` spans built at their call sites, and the point has been reached
    // at which the gate word should be a component that owns both arms and both tooltips,
    // the way the Glow `Chip` took the chips.
    //
    // **It was eight and is five, and the three that left were duplicates rather than
    // sites.** `AgentDeck.tsx` and `ApprovalInbox.tsx` drew the Deck's and the queue's
    // gate words until phase 2c re-composed both onto the Agents surface, and 2c's
    // retirement task deleted the two files; the claims are unmoved, and the list lost
    // three rows without any surface losing one. The component the paragraph above asks
    // for is what settles the rest, and it is phase 3's.
    expect(uses.map((u) => u.split(":")[0]).sort()).toEqual([
      "surfaces/agents/AgentsSurface.tsx",
      "surfaces/agents/AgentsSurface.tsx",
      "surfaces/agents/AgentsSurface.tsx",
      // In `shell/` until spec 048 phase 2 removed the top bar it sat in.
      "surfaces/terminal/DefaultAgentChip.tsx",
      "surfaces/terminal/ThreadsColumn.tsx",
    ]);
  });

  it("gives_the_link_no_chrome_of_its_own", () => {
    const link = rule(".file-link");
    expect(declaration(link, "padding")).toBe("0");
    expect(declaration(link, "border")).toBe("none");
    expect(declaration(link, "background")).toBe("transparent");
    expect(declaration(link, "color")).toBe("var(--tervin-accent)");
    // Not underlined: a second horizontal line per row, twelve rows deep in a 330px
    // column, stops it being scannable.
    expect(declaration(link, "text-decoration")).toBeNull();
    expect(declaration(rule(".file-link:hover"), "color")).toBe("var(--tervin-accent-hi)");
  });
});

describe("the chrome swatch, the nav badge and the tab label", () => {
  it("sizes_the_swatch_from_a_rung_and_leaves_only_its_two_colours_at_the_call_site", () => {
    const swatch = rule(".theme-swatch");
    expect(declaration(swatch, "width")).toBe("var(--h-32)");
    expect(declaration(swatch, "height")).toBe("var(--h-32)");
    expect(declaration(swatch, "border-radius")).toBe("var(--radius-chip)");
    // The gradient cannot live in the stylesheet: a running document carries one chrome's
    // tokens and this control's job is to draw the other one. So the rule owns the
    // geometry and the call site owns the stops, read off the `ChromeTheme` object.
    expect(declaration(swatch, "background")).toBeNull();
    expect(SETTINGS_TEXT).toMatch(/className="theme-swatch"/);
    expect(SETTINGS_TEXT).toMatch(/linear-gradient\(135deg, \$\{c\.tokens\.bg\}/);
  });

  it("keeps_no_nav_badge_rule_in_the_sheet_now_that_nothing_wears_one", () => {
    // This test used to read the rule and then check the call site in `App.tsx` for a
    // chip. The dock that drew the badge went with phase 2b, `indexOf` returned -1, and
    // `openingTag` was handed the whole file from position 0: the last assertion passed on
    // text that had nothing to do with a badge. So the claim is inverted rather than
    // repaired. An orphaned rule is worse than an absent one, because the next person to
    // want a count beside a label finds a ready-made treatment and wears it without
    // re-taking any of the decisions in it, and the argument survives as prose in the sheet
    // where a reader looking for the rule will find it.
    expect(rules().filter((r) => r.selector.includes(".nav-badge"))).toEqual([]);

    // Both halves, because deleting the rule while a call site kept the class would be the
    // same defect the other way up: an element asking for a treatment nothing declares.
    const wearing = SOURCES.filter((s) => s.text.includes("nav-badge")).map((s) => s.name);
    expect(wearing).toEqual([]);
  });

  it("gives_the_tab_chrome_only_while_it_is_the_near_end_of_the_well", () => {
    // Pinned as a component precisely because Paper Chrome's list has no tab entry, and
    // without a claim saying so the next person builds a button. Styled inline rather
    // than as a class, which is still honest: the treatment is one conditional and
    // naming it would put a class in `base.css` that only ever matches one element.
    //
    // The claim used to be that a tab carries *no* chrome at all; then that an unselected
    // tab paints nothing while the selected one takes the well's fill, a rule on three
    // sides and a 12px corner. **The v3 design pass overturned the second half of that
    // and this is the third statement of it.** `Tervin.dc.html:203` rules *every* tab on
    // one edge, draws no corner anywhere in the strip, and marks the selected one with
    // the well's fill and a 2px gradient on the edge that faces the well. So the rule is
    // unconditional and no longer a selection mark, the corner is gone — 12px was
    // `--radius-panel` on a 29px control — and the mark is a child element rather than a
    // border, because a border changes the box the tabs after it are laid out in.
    const app = SOURCES.find((s) => s.name === "App.tsx")!;
    const tag = openingTag(app.text, app.text.indexOf('role="tab"'));
    expect(tag).toMatch(/background: selected \? "var\(--tervin-well\)" : "transparent"/);

    // The rule is a name, and the name is where the four strip positions are resolved: a
    // literal here would be a rule that cannot follow the strip down the side of the
    // window. Written as a longhand, because a `border` shorthand holding a `var()` is
    // what a browser and CSSOM disagree about the moment one side differs — see the zones
    // test, which reads this back off a mounted tab.
    expect(tag).toMatch(/\.\.\.tabRule,/);
    expect(tag).not.toMatch(/\bborder: /);
    expect(app.text).toMatch(
      /const tabRule = vertical\s*\n\s*\? \{ borderBottom: "1px solid var\(--tervin-line\)" \}\s*\n\s*: \{ borderRight: "1px solid var\(--tervin-line\)" \};/,
    );

    // No corner, in any of the four positions.
    expect(tag).not.toMatch(/borderRadius/);

    // And no weight, which went with the label's face. Selection was 600 and cost no
    // layout because the label was monospaced; the design sets a size and no family, so
    // the label is the interface's proportional face now and 600 would change the tab's
    // width — moving every tab after it when the selection moved, under a pointer that
    // had not. What is left saying which tab it is: the well's fill above, the well's
    // ink, and the 2px mark, which is a position rather than a colour.
    expect(tag).not.toMatch(/fontWeight/);
    expect(tag).not.toMatch(/fontFamily/);
    expect(tag).toMatch(/color: selected \? "var\(--tervin-well-ink\)" : "var\(--tervin-muted\)"/);
  });
});

/* ------------------------------------------------------- what spec 20.10.6 added */

describe("the field's list, which is the frame a Settings row list sits in", () => {
  it("owns_the_hairline_so_the_last_row_cannot_carry_one", () => {
    const list = rule(".field-list");
    // All six framed lists in Settings were written at a button's corner. This is a card
    // of rows inside a dialog's card rather than a box you press, so it takes an
    // inner-card corner: the same correction 20.10.3 made on `.permission-card` and
    // 20.10.5 made on the plan's raw slab.
    expect(declaration(list, "border-radius")).toBe("var(--radius-chip)");
    expect(declaration(list, "border")).toBe("1px solid var(--tervin-line)");
    expect(declaration(list, "overflow")).toBe("hidden");

    // The half no call site can express. Thirteen lists drew this pattern and seven of
    // them wrote the rule on each row, which leaves the last row of each with a hairline
    // under it and nothing beneath — a line separating a row from the *field below*.
    const ruled = rule(".field-list > *:not(:last-child)");
    expect(declaration(ruled, "border-bottom")).toBe("1px solid var(--tervin-line)");

    // And no call site writes it back. The scan is over `borderBottom` in the files
    // Settings is built from, because those are the ones that had it: the three panels that
    // open beside it, and the Settings surface's own folder, which is where
    // `components/SettingsPanel.tsx`'s rows went before 2c's retirement task deleted it.
    const dialog = [
      ...SOURCES.filter((s) =>
        /components\/(ThemeEditor|Triggers|ProjectInstructions)\.tsx/.test(s.name),
      ),
      ...SETTINGS_MODULES,
    ];
    expect(dialog.length, "the Settings sources were not found").toBeGreaterThan(9);
    const written = dialog.flatMap((s) =>
      [...s.text.matchAll(/borderBottom:/g)].map((m) => at(s.name, s.text, m.index!)),
    );
    expect(
      written,
      `A row inside the Settings dialog writes its own hairline. \`.field-list\` owns it, ` +
        `and the reason is the last row: a rule written per row cannot say "not the last".`,
    ).toEqual([]);
  });

  it("rules_the_last_settings_row_too_because_that_one_has_no_frame_around_it", () => {
    // The exception to the rule above, asserted beside it so a reader meets both at once.
    //
    // A `.field-list` is a bordered card of rows, so a hairline under its last row
    // separates a row from the field *below the card* — a line with nothing on the far
    // side of it. A settings row is drawn on the surface with nothing around it, and
    // there the same line is what says the section continues past the fold. The reference
    // rules the last one too.
    //
    // What the ban above forbids is a *row* deciding its own separator; this is the row's
    // class deciding it once for all of them, which is why it is in `base.css` and why
    // the scan cannot see it. `--tervin-hairline` and not `--tervin-line`: this divides
    // rows inside one section rather than two regions.
    expect(declaration(rule(".setting-row"), "border-bottom"))
      .toBe("1px solid var(--tervin-hairline)");
    // And there is no `:last-child` escape on it, which would be the shape of somebody
    // importing `.field-list`'s answer to a question this row does not have.
    expect(CSS).not.toMatch(/\.setting-row[^{]*last-child/);

    // Its control is the form-control rung, pinned by the row rather than by the button:
    // a settings row is a sentence with one decision at the end of it, sized against the
    // two lines of text beside it and not against a toolbar it is not in. The corner does
    // not move with the height any more (the design has one button corner), so this rule
    // states a height and nothing else, and `.btn-lg` beside it does the same.
    const control = rule(".setting-row .btn");
    expect(declaration(control, "height")).toBe("var(--h-36)");
    expect(declaration(control, "border-radius")).toBeNull();
    expect(declaration(rule(".btn-lg"), "border-radius")).toBeNull();
  });

  it("keeps_a_second_frame_for_the_two_lists_that_are_read_as_a_block", () => {
    // The alias table and the audit log. Both scroll, both are two columns read across
    // and hundreds of rows read down, and nothing selects a row of either — so a rule
    // every 21px is a grey field with text in it. `.palette-row`'s argument one
    // component over: rules between rows fight the walk down them.
    const log = rule(".field-log");
    expect(declaration(log, "border-radius")).toBe("var(--radius-chip)");
    expect(declaration(log, "overflow")).toBe("auto");
    expect(
      rules().some((r) => r.selector.startsWith(".field-log") && /border-bottom/.test(r.body)),
      "the log frame started ruling its rows, which is the other component",
    ).toBe(false);
    // It owns the inset instead, which is what both call sites wrote identically.
    expect(declaration(rule(".field-log > .row"), "padding")).toBe("var(--sp-0) var(--sp-2)");

    const users = [...SETTINGS_TEXT.matchAll(/className="field-log"/g)];
    expect(users.length, "the two dense lists are no longer the only ones").toBe(2);
  });
});

describe("where a line written about a settings row starts", () => {
  it("is_declared_as_the_sum_of_the_terms_that_produce_it", () => {
    // The same claim `terminal-surfaces.test.ts` makes about `--block-detail-indent`,
    // and it caught the same defect: both call sites wrote a literal 22 against a real
    // edge of 14, so a runtime's note and a stored message's body sat eight pixels right
    // of the name they belong to. A row here carries its inset on itself and the detail
    // line is a sibling inside that padding box, so the terms are the status dot and the
    // gap after it — read from the rules that declare them rather than from this file.
    const root = rule(":root");
    /** A length, with `var()` substituted and a `calc()` of additions summed. */
    const px = (value: string): number => {
      const expanded = value.replace(/var\((--[a-z0-9-]+)\)/g, (_, name: string) =>
        declaration(root, name)!,
      );
      const terms = [...expanded.matchAll(/([\d.]+)px/g)].map((m) => Number(m[1]));
      expect(terms.length, `${value} is not a length this reader understands`).toBeGreaterThan(0);
      expect(expanded, `${value} subtracts, and this reader only adds`).not.toMatch(/[-*/]\s*\d/);
      return terms.reduce((a, b) => a + b, 0);
    };
    const dot = px(declaration(rule(".dot"), "width")!);
    const gap = px(declaration(rule(".row"), "gap")!);

    expect(
      px(declaration(root, "--field-detail-indent")!),
      `--field-detail-indent must equal the status dot (${dot}) plus the gap after it ` +
        `(${gap}). A copied number is a claim with a date on it that nobody writes down.`,
    ).toBe(dot + gap);
    // A `calc()` rather than the number it evaluates to, which is the half that keeps
    // the sum true when one of the terms moves.
    expect(declaration(root, "--field-detail-indent")).toMatch(/^calc\(/);

    // All three readers take the token — a discovered runtime's note, a stored message's
    // body, and the Bridge tab's MCP servers under the session that reported them, each
    // of which is a detail line under a row led by a status dot. The two rows led by a
    // native radio deliberately do not: a radio's box is the user agent's and no
    // declaration here can read it, which is the one indent in the panel written as a
    // number.
    expect(
      [...SETTINGS_TEXT.matchAll(/paddingLeft: "var\(--field-detail-indent\)"/g)].length,
    ).toBe(3);
    expect(
      [...SETTINGS_TEXT.matchAll(/paddingLeft: (\d+)/g)].map((m) => m[1]),
      "a settings detail line is indented by a bare number again",
    ).toEqual([]);
  });
});

describe("the stacked navigation, which is the second one in the product", () => {
  it("moves_the_mark_to_the_leading_edge_and_fills_the_selected_row_with_the_accent", () => {
    const stacked = rule(".nav-col > .nav-item");
    const selected = rule('.nav-col > .nav-item[aria-selected="true"]');
    // The bottom border is switched off rather than left at zero width, so the box stays
    // exactly its rung under `box-sizing: border-box`, and the 2px is reserved on every
    // item for `.nav-item`'s own reason: a mark that appears from nothing shifts the
    // label as the selection walks the rail.
    expect(declaration(stacked, "border-bottom")).toBe("none");
    expect(declaration(stacked, "border-left")).toBe("2px solid transparent");
    expect(declaration(selected, "border-left-color")).toBe("var(--tervin-accent)");

    // The fill, which the reference draws and both settings screenshots show: the accent
    // with the label as a hole in it, the same recipe `.btn-primary` uses.
    //
    // This assertion used to say the opposite — "no fill" — and the difference is worth
    // being exact about, because the argument it was written against is still right. The
    // rail once marked its current section with an inline `--tervin-raised`, which is
    // Paper Chrome's `panel2` and under Paper is *darker* than the dialog card it sits
    // on, so the current section sank while every other selected row in the product
    // lifts. What was wrong there was a *surface* used as a selection mark: a ground has
    // to invert between a light chrome and a dark one, so one of them always reads
    // backwards. The accent does not invert: it is a violet under all three rather than a
    // value that flips with the page, so a filled row reads as the same mark whichever
    // chrome is on, and its ink is the token that exists for text drawn on it.
    expect(declaration(selected, "background")).toBe("var(--tervin-accent)");
    expect(declaration(selected, "color")).toBe("var(--tervin-accent-ink)");
    // Never on the unselected row, which is where a fill would become a tint on a region.
    expect(declaration(stacked, "background")).toBeNull();

    // The height is on this rule rather than inherited, and that is load-bearing twice:
    // `design/accent.test.ts` measures an accent fill against the box the rule declares,
    // and 36 is under the 44 at which the accent stops being a control. A rail row that
    // grew past the pill rung would have to give the fill up.
    expect(declaration(stacked, "height")).toBe("var(--h-36)");
    expect(declaration(stacked, "border-radius")).toBe("var(--radius-panel)");

    const settings = SOURCES.find((s) => s.name === "surfaces/settings/SettingsSurface.tsx")!;
    const railTag = openingTag(settings.text, settings.text.indexOf('className="nav-item"'));
    expect(railTag).not.toMatch(/style=/);
    expect(railTag).toMatch(/aria-selected=/);
  });
});

describe("the plan step, which is the run row in the one list that is numbered", () => {
  it("takes_the_hairline_and_the_single_line_inset_that_a_run_row_cannot_own", () => {
    // Three declarations, and each is a place where "a step" and "a run" genuinely
    // differ. A modifier rather than a fourth row geometry, because everything else
    // `.run-row` gives it is correct.
    //
    // The hairline belongs to the numbered list and not to `.run-row`, which is drawn in
    // three places: the Ledger's runs are separated by their own seams and their
    // metadata, and a rule under each would make a table out of a history.
    expect(declaration(rule(".step-row"), "border-bottom"))
      .toBe("1px solid var(--tervin-hairline)");
    expect(declaration(rule(".run-row"), "border-bottom")).toBeNull();

    // 14 and 14, where the class gives 7 / 14 / 14. The asymmetry is right for the row it
    // was written for — a run carries `.run-sub` under the command, so the extra space at
    // the bottom is the gap after a *pair* of lines. A plan step draws no sub-line,
    // because no runtime tells Tervin which step it is on, and the same padding on a
    // single line puts the text visibly above the middle of its own row.
    expect(declaration(rule(".step-row > .run-body"), "padding"))
      .toBe("var(--dc-5) var(--sp-7)");
    expect(declaration(rule(".run-body"), "padding"))
      .toBe("var(--dc-2) var(--sp-7) var(--dc-5)");

    // The title at the nearest rung to the design's 14.5, and `pretty` because these are
    // sentences a person typed: it is the one property that stops a step ending in a
    // single orphaned word. The strike-through on a skipped step is not here — that is
    // state, and it stays at the call site.
    const title = rule(".step-row .step-title");
    expect(declaration(title, "font-size")).toBe("var(--text-subsection)");
    expect(declaration(title, "text-wrap")).toBe("pretty");
    expect(declaration(title, "text-decoration")).toBeNull();
  });
});

describe("the event feed's row, and the dock under it", () => {
  it("aligns_the_row_on_a_baseline_because_its_three_columns_are_set_differently", () => {
    const row = rule(".log-row");
    // Not `center`, and the two are not interchangeable here: the kind is set in a
    // different face and at a different size from the message beside it, so centred boxes
    // put two texts on two invisible lines and the row stops being a row. Which is the
    // whole reading model of a feed — scan down the timestamps, then read across one.
    expect(declaration(row, "align-items")).toBe("baseline");
    expect(declaration(row, "font-size")).toBe("var(--text-secondary)");
    // A leading rather than a height. This is the one list in the product where a line
    // routinely wraps, and a fixed row would clip the second line of the one event
    // anybody is reading closely.
    expect(declaration(row, "height")).toBeNull();
    expect(declaration(row, "line-height")).toBe("1.55");

    // The hover, which is the one thing in this component no call site could have
    // written: there is nowhere in JSX to put a hover, which is how a feed of two
    // thousand lines ended up with no way to tell which line the pointer is on. The same
    // lift every other row in the product hovers to.
    expect(declaration(rule(".log-row:hover"), "background")).toBe("var(--tervin-panel)");
  });

  it("draws_the_rule_over_the_dock_only_where_there_is_no_well_edge_to_borrow", () => {
    // A modifier and deliberately not the base rule. Debug draws the feed and the dock as
    // one bordered region, where there is no well edge and the boundary between them has
    // to be drawn; the unmodified dock sits under a well that already draws its own
    // hairline all the way round, and a second edge a pixel below the first is one
    // boundary drawn twice.
    expect(declaration(rule(".diagnostics-dock"), "border-top")).toBeNull();
    expect(declaration(rule(".diagnostics-dock.is-framed"), "border-top"))
      .toBe("1px solid var(--tervin-hairline)");
    // `--hairline` and not `--line`: this divides two parts of one framed region, where
    // Review's dock separated two regions and took the louder rule. That pair said the two
    // docks were one geometry with two boundaries rather than two components, and half of it
    // is gone: `.review-dock` was deleted with the width that chose it, because the v3
    // window minimum puts `NARROW` out of reach and a rule nothing wears is worse than no
    // rule. So what is asserted is the half that is still drawn, plus the absence of the
    // half that is not, because a rule coming back without a wearer is exactly what this
    // census is for.
    expect(
      /\n\.review-dock\s*\{/.test(CSS),
      "`.review-dock` is back and no width the window permits can reach it",
    ).toBe(false);
    // The token survives its rule, and this is what makes that honest rather than dead: the
    // diagnostics dock is its one wearer and reads it at the value the argument gives.
    expect(declaration(rule(".diagnostics-dock"), "height")).toBe("var(--review-dock-h)");
  });
});

describe("the ANSI swatch, which two previews draw", () => {
  it("is_one_size_with_one_corner_and_takes_the_wells_edge_rather_than_the_chromes", () => {
    const swatch = rule(".ansi-swatch");
    expect(declaration(swatch, "width")).toBe("12px");
    expect(declaration(swatch, "height")).toBe("12px");
    // 2 was never a rung — the radius scale starts at 4 — and spec 20.7's exit grep
    // names both call sites as the product's only 2px corners.
    expect(declaration(swatch, "border-radius")).toBe("var(--radius-chip)");
    // The half that was a defect rather than drift: both strips are drawn *on the well*,
    // and the editor's bordered its chips in `--tervin-line`, which under Paper is a
    // near-white line ruled around every slot on a near-black background.
    expect(declaration(swatch, "border")).toBe("1px solid var(--tervin-well-line)");

    const users = SOURCES.filter((s) => /className="ansi-swatch/.test(s.text)).map((s) => s.name);
    expect(users.sort()).toEqual([
      // The palette grid, on the surface that draws it since phase 2c, and the editor it
      // opens. `components/SettingsPanel.tsx` drew the third and left with the rest of the
      // v2 surface vocabulary in 2c's retirement task.
      "components/ThemeEditor.tsx",
      "surfaces/settings/appearance.tsx",
    ]);
  });
});

describe("the two mono previews in Settings, which are one face on two materials", () => {
  it("draws_the_terminal_specimen_on_the_well_and_the_interface_one_on_the_chrome", () => {
    const block = (testId: string) => {
      const at = SETTINGS_TEXT.indexOf(`data-testid="${testId}"`);
      expect(at, `${testId} is no longer drawn`).toBeGreaterThan(0);
      return openingTag(SETTINGS_TEXT, at);
    };

    // The terminal font specimen is a piece of the well sitting inside a chrome panel,
    // so it takes the well's edge, the well's ink, and the well's corner. It was written
    // at a button's; `.command-echo` puts the same three declarations at `--radius-panel`,
    // which is what the well itself is drawn at.
    const specimen = block("terminal-font-preview");
    expect(specimen).toMatch(/background: "var\(--tervin-well\)"/);
    expect(specimen).toMatch(/border: "1px solid var\(--tervin-well-line\)"/);
    expect(specimen).toMatch(/borderRadius: "var\(--radius-panel\)"/);

    // Its neighbour previews Tervin's *own* monospaced text — a Block, a diff, a command
    // line in the Deck — which is drawn on panels and not in the well. So it is chrome
    // material at the inner-card rung, and the difference between the two is a claim
    // about what each is showing rather than drift.
    const ligatures = block("interface-ligature-preview");
    expect(ligatures).toMatch(/border: "1px solid var\(--tervin-line\)"/);
    expect(ligatures).toMatch(/borderRadius: "var\(--radius-chip\)"/);
    expect(ligatures).not.toMatch(/tervin-well/);
  });
});

describe("the section title, which is the fourth type role", () => {
  it("is_a_rule_rather_than_two_inline_declarations_and_sits_above_the_surface_title", () => {
    const section = rule(".section-title");
    expect(declaration(section, "font-size")).toBe("var(--text-section)");
    expect(declaration(section, "font-weight")).toBe("600");
    // No tracking, unlike `.title`: at the section rung the size is already doing the work
    // -0.01em does at 16, and a second adjustment would be a value nobody could see chosen.
    expect(declaration(section, "letter-spacing")).toBeNull();

    // The call sites that carry it, and the alias they used to read, which is gone.
    const users = SOURCES.filter((s) => /className="section-title"/.test(s.text)).map(
      (s) => s.name,
    );
    // One, and it is About's: the block in Settings that is a level under the section
    // heading rather than the heading itself, "Tervin" under "Advanced". It was two while
    // `components/SettingsPanel.tsx` drew the same block, and 2c's retirement task deleted
    // that file with the rest of the v2 surface vocabulary.
    expect(users.sort()).toEqual(["surfaces/settings/about.tsx"]);
    for (const source of SOURCES) {
      expect(source.text, `${source.name} reads the deleted heading alias`).not.toMatch(
        /--text-heading/,
      );
    }
  });
});

describe("the colours a component writes that are not tokens", () => {
  it("are_the_logos_own_tile_and_the_native_colour_inputs_own_fallback", () => {
    // Spec 20.4's grep, as an assertion. A component that writes a colour literal is a
    // component whose colour cannot move when a chrome does — so each one has to be here
    // with the reason it is not a token.
    //
    // The chrome swatch is not in this list and is the exception the exit criterion
    // names, because it writes no literal at all: every one of its stops is read off
    // the `ChromeTheme` object, which is what lets it draw the chrome the running
    // document has no tokens for. That is asserted three describes up.
    // Over `components/` only, which is the scope spec 20.4's grep had: `design/` is
    // where the colours legitimately live: `themes.ts` declares the three chromes and the
    // fifteen palettes, and `contrast.ts` names in prose the grounds it measures against.
    const literals = SOURCES.filter((s) => s.name.startsWith("components/")).flatMap((s) =>
      [...s.text.matchAll(/#[0-9a-fA-F]{3,8}\b/g)].map((m) => ({
        where: at(s.name, s.text, m.index!),
        text: m[0],
      })),
    );
    expect(
      literals.map((l) => `${l.where.split(":")[0]} ${l.text}`),
      `A component writes a colour literal. Every colour in this product comes from a ` +
        `chrome or from a palette; a literal is one that cannot move when either does.`,
      // The native `<input type="color">` only understands `#rrggbb` and has to be given
      // something when the field holds a half-typed value. It is the control's own
      // format and its own fallback rather than a design colour, and it is annotated at
      // the call site.
      //
      // The mark's two are its tile: the logo's own near-black ground and the hairline
      // around it, which the design draws identically on a dark page and a light one. A
      // tile that moved with the chrome would not be the logo's. `accent.test.ts` holds
      // that the mark writes no third, and that its bars still take the chrome.
    ).toEqual([
      "components/Mark.tsx #060911",
      "components/Mark.tsx #1c2740",
      "components/ThemeEditor.tsx #000000",
    ]);
  });
});

describe("two things this pass found and did not build, recorded so they are not lost", () => {
  it("records_that_the_switch_component_in_the_stylesheet_has_no_renderer", () => {
    // `.toggle` is Paper Chrome's switch: a 17px track, a knob, `aria-checked`. Spec
    // 20.8 enumerated its accent fill, 20.9 measured it against the height rungs, 20.11
    // took the transition off its knob, and 20.12a covered its focus — and nothing in
    // `ui/src` renders it. Every switch in the product is a native `<input
    // type="checkbox">`: five in Triggers, and one each in the status rail, a Thread's
    // composer and a notebook. It was eighteen while `components/SettingsPanel.tsx` drew
    // Settings' thirteen; the Settings folder draws those rows with the Glow `Toggle`
    // instead, and 2c's retirement task deleted the file. The floor is what matters here
    // rather than the count: the component is still unbuilt while real controls wait for
    // it, so it is set under what is on disk today.
    //
    // Not built here. Turning a checkbox into a `role="switch"` button changes the
    // accessible control as well as the drawing, in five files, and Settings is only the
    // largest of them — which makes it somebody's slice rather than a detail of this
    // one. Recorded rather than deleted because three slices have deliberately shaped
    // this rule and it is the component the brief names.
    expect(rule(".toggle")).toMatch(/aria-checked|width|height/);
    const rendered = SOURCES.filter((s) => /className="toggle"/.test(s.text));
    expect(
      rendered.map((s) => s.name),
      `\`.toggle\` has a renderer now. That is the change this note was waiting for — ` +
        `delete the note, and check that the other four files went with it.`,
    ).toEqual([]);
    const checkboxes = SOURCES.flatMap((s) =>
      [...s.text.matchAll(/type="checkbox"/g)].map((m) => at(s.name, s.text, m.index!)),
    );
    expect(checkboxes.length, "the native checkboxes this would replace").toBeGreaterThan(6);
  });

  it("records_the_eight_call_sites_that_draw_a_pressed_control_inline", () => {
    // The pair `Choice` replaced inside Settings — an accent border and an accent label
    // on a `.btn` that is one of several — is written inline at nine more call sites in
    // seven other files. A `.btn[aria-pressed="true"]` rule would collapse all ten and
    // would be wrong: two of the twelve `.btn` in the product carrying `aria-pressed`
    // are toggles whose *label* changes between states, and spec 20.9's rule is that a
    // state reads as a word. Giving those an outline as well is a second mark for a
    // state the label already carries.
    //
    // So the distinction is real and the sweep is not this slice's: those seven files
    // belong to zones 1, 4 and 5 and to three other surfaces. The list is here so the
    // next pass finds it rather than rediscovering it.
    //
    // Read as whole opening tags rather than as two greps, because the claim is about a
    // control that carries *both* — the accent pair on its own is a selected card or a
    // matched row, and `aria-pressed` on its own is one of the two label-carrying
    // toggles this note exists to distinguish.
    const inline = SOURCES.flatMap((s) =>
      [...s.text.matchAll(/aria-pressed=/g)]
        .map((m) => ({ where: at(s.name, s.text, m.index!), tag: openingTag(s.text, m.index!) }))
        .filter(({ tag }) => /borderColor:[^,}]*var\(--tervin-accent\)/.test(tag))
        .map(({ where }) => where),
    );
    expect(
      inline.map((i) => i.split(":")[0]).sort(),
      `The set of call sites drawing a pressed control inline changed. Nine of Settings' ` +
        `own rows used to be on this list and are \`Choice\` now, which is the one entry ` +
        `here that is a component rather than a copy — a new name beside it is a surface ` +
        `that reached for the pattern instead.`,
    ).toEqual([
      // `App.tsx` left this list in phase 2b, and it is the direction the list wants to
      // be read in: its one entry was the dock's Settings button, drawn with the accent
      // pair because Settings was a dialog rather than a place to be. Settings is a
      // surface now and its row in the switcher is marked the way the other eleven are.
      "components/CommandHistory.tsx",
      // History's two went the other way, which is the direction this list wants to be
      // read in: its filter buttons and its tag chips are the Glow `Chip` now, and that
      // component carries `aria-pressed` with the fill in the stylesheet rather than a
      // border colour written at the call site. A name leaving here is a surface that
      // stopped copying the pattern; a name arriving is one that started.
      // The file panel's Edit | Preview pair. Two labels that never change — the mode is
      // "which of these two am I looking at" and neither word can carry that on its own
      // — so the pressed one is said by the accent pair, exactly as `ThreadPanel`'s
      // Agent | Terminal below. It is a copy rather than `Choice` because `Choice` is a
      // Settings row: a label, a description and a set of options in a column, and this
      // is two buttons in a panel header.
      "components/MarkdownView.tsx",
      "components/MarkdownView.tsx",
      "components/PromptHistory.tsx",
      "components/SearchOverlay.tsx",
      // `Choice` was here, the component the others were copies of, in
      // `components/SettingsPanel.tsx`. It left in the direction this list wants to be read
      // in rather than by the case going away: Settings' rows are the Glow `Segmented` and
      // the Glow `Button` with `pressed` now, both of which carry `aria-pressed` with the
      // fill in `glow.css` rather than a border colour written at the call site, and 2c's
      // retirement task deleted the file.
      // The composer's Agent | Terminal route pair (spec 32.4): two labels that never
      // change, so the pressed one is said by the accent pair and not by a word.
      "components/ThreadPanel.tsx",
      "components/ThreadPanel.tsx",
      "components/UniversalSearch.tsx",
    ]);

    // The same pair in the well's vocabulary, which is a third case rather than a ninth
    // copy or a defect. `--tervin-accent` under Paper measures 3.19:1 against the well —
    // `base.css` says so at `.well-strip :focus-visible` and `design/well.test.ts`
    // refuses a chrome colour named in a well rule — so a pressed control down there
    // draws `--tervin-well-accent` or draws nothing anybody can see. Listed separately
    // because a rule collapsing the nine above would give this one the wrong teal.
    const inWell = SOURCES.flatMap((s) =>
      [...s.text.matchAll(/aria-pressed=/g)]
        .map((m) => ({ where: at(s.name, s.text, m.index!), tag: openingTag(s.text, m.index!) }))
        .filter(({ tag }) => /borderColor:[^,}]*var\(--tervin-well-accent\)/.test(tag))
        .map(({ where }) => where.split(":")[0]),
    );
    // Empty, and it got there the way the note above wanted rather than by the case
    // going away. `DebugSurface` was the one entry: its filter words were drawn inside
    // the well, so a pressed one had to take `--tervin-well-accent` — `--tervin-accent`
    // under Paper measures 3.19:1 against the well, which `base.css` says at
    // `.well-strip :focus-visible` and `design/well.test.ts` enforces by refusing a
    // chrome colour in a well rule. The redesign gave every surface the same chip row and
    // moved it out of the well into chrome, so the control is a class with an
    // `[aria-pressed="true"]` rule behind it and no inline colour at either accent. It was
    // `Surface.tsx`'s `FilterChip` when this was written and it is the Glow `Chip` with
    // `kind="filter"` now; 2c's retirement task deleted the first.
    //
    // Kept as an assertion at zero rather than deleted, because the trap is still there:
    // a surface that puts a pressable word back inside the well and reaches for
    // `--tervin-accent` gets a colour nobody can read against that material, and this is
    // the only check that would name the file. A name appearing here means either use the
    // Glow `Chip` in chrome, or draw it in `--tervin-well-accent` and say why it could not
    // be the chip.
    expect(
      inWell.sort(),
      `A pressed control is drawn inline in the well's accent again. The one surface ` +
        `that had filter words inside the well is a Glow \`Chip\` in chrome now; a name ` +
        `here is a call site that went back to painting the state itself.`,
    ).toEqual([]);

    // And the ones that carry `aria-pressed` and draw no accent outline, named so the
    // distinction is on the record rather than inferred from an absence. All but one are
    // deliberate and that one is a finding this describe block exists to hold.
    //
    // Deliberate, because the label is the state and a second copy of it in colour would
    // be saying the same thing twice:
    //
    // - `ContextInspector.tsx` — "Pin" / "Unpin".
    // - The status bar's inspector toggle, "show inspector" / "hide inspector", which
    //   is not on this list at all any more, and that is the one departure worth naming.
    //   It was `.btn btn-xs` in the status rail and then in the band that replaced it; it
    //   is the Glow ghost button at the `band` rung now, so it is outside a census of
    //   `.btn`. The argument did not change with the class: the label is the state, and
    //   `glow.css` draws the same pressed lift the base sheet draws.
    // - The Review surface's "Mark reviewed" / "Reviewed ✓", the redesign's, which draws
    //   a `--tervin-green` outline as well. Green is what green means everywhere here,
    //   and it is reinforcement: the word already changed. It was
    //   `components/ReviewPanel.tsx` and is a Glow `Button` with `pressed` now, so it is
    //   outside a census of `.btn` for the reason the entry above it gives.
    //
    // **The third is `App.tsx`'s only entry now, the tab strip's `files` toggle, and it
    // is the reason `base.css` has a `[aria-pressed="true"]` rule for `.btn`.** Its
    // label is the noun `files` in both states and the only other copy of the state was
    // the `title`, so a sighted reader was told which way the explorer is set by nothing
    // at all: not by the word, not by a fill, and not by an outline. That is one step
    // past the state-word rule's usual failure — not a state told by colour alone, a
    // state told by the accessibility tree alone.
    //
    // This entry used to end "not repaired here because `App.tsx` is not this file's to
    // change", offering two fixes: give the label both words, or draw the pressed state.
    // The second was taken, and in the stylesheet rather than at the call site, because
    // the missing thing was a *vocabulary* — the product had four toggles and no rule for
    // what a toggle looks like when it is on. All four names stay on this list: the rule
    // draws the state, and what this census asks is a different question, which is
    // whether the control also outlines itself in the accent. Three of them deliberately
    // do not, and that is still the right answer for all three.
    const wordy = SOURCES.flatMap((s) =>
      [...s.text.matchAll(/aria-pressed=/g)]
        .map((m) => ({ where: at(s.name, s.text, m.index!), tag: openingTag(s.text, m.index!) }))
        .filter(({ tag }) => /className="btn/.test(tag))
        .filter(({ tag }) => !/borderColor:[^,}]*var\(--tervin-(well-)?accent\)/.test(tag))
        .map(({ where }) => where.split(":")[0]),
    );
    expect(
      wordy.sort(),
      `A pressed \`.btn\` draws no accent outline. Three do, on purpose, because their ` +
        `label is the state ("Pin"/"Unpin", "Compare"/"Back to the file", "Mark ` +
        `reviewed"/"Reviewed"), and the fourth, the tab strip's \`files\`, is the ` +
        `control that says what it is doing once for a screen reader and not at all for ` +
        `anybody looking at it. A new name here needs the label to carry the state or ` +
        `the state to be drawn.`,
    ).toEqual([
      "App.tsx",
      "components/ContextInspector.tsx",
      // The file panel's Compare toggle, and it is the deliberate kind: "Compare" against
      // "Back to the file", which is not a word that changed but a different sentence
      // about where the reader is. It is also the only control on this list whose pressed
      // state is unmissable without any mark at all — pressing it replaces the body of
      // the panel with two columns.
      "components/MarkdownView.tsx",
      // `components/ReviewPanel.tsx` was the fourth, with "Mark reviewed"/"Reviewed",
      // and it left this scan without leaving the pattern: Review is a surface composed
      // from the Glow library since phase 2c and its control is a `Button` with `pressed`,
      // so `aria-pressed` is written inside the component and no longer at a call site
      // this scan can see. The label still carries the state, which is what the entry was
      // about, and `review.layout.dom.test.tsx`'s
      // `says_reviewed_in_a_word_and_not_only_in_the_colour_of_a_seam` is where that is
      // asserted. 2c's retirement task deleted the file.
    ]);
  });
});

/**
 * The per-file test counts `docs/COMPONENTS.md` prints for the Terminal surface, held
 * against the folder.
 *
 * **They were printed and checked by nothing, and they had drifted by a third.** The
 * document listed fifteen files totalling 115 while the folder held seventeen totalling
 * 152, and two files — `tokenline.test.ts` and `threads.head.dom.test.tsx` — were not named
 * at all. Nothing went red, for the same reason `contrast.test.ts`'s `BELOW_AA` census
 * carries its own count: a number in prose and the thing it counts are edited by different
 * hands at different times, and only an assertion makes them move together.
 *
 * Set equality and not a total, which is the half that matters. A total can be right while
 * a file is missing and another is over-counted, and a new test file appearing unnamed is
 * exactly the drift that happened here — the folder grew two files during one afternoon's
 * work and the document did not notice either.
 *
 * `it(` at the head of a line is the count, which is how every file in this folder writes
 * one. A `describe` block's own line is not a test and neither is a commented-out `it`, so
 * neither is matched.
 */
describe("what docs/COMPONENTS.md says the Terminal surface tests", () => {
  const FOLDER = join(SRC, "surfaces", "terminal");

  /**
   * The document's Terminal section alone, heading to the next heading.
   *
   * **The section bound is the whole correctness of this.** The scan below reads a short
   * spelling — `` `usethreads.test.ts`: **21** `` without the folder in front of it —
   * because the document drops the prefix after the first entry in a run. Run over the
   * whole file that pattern matches every other surface's listing too, and six of the
   * Agents surface's files arrived in the Terminal map as files the folder does not have.
   * It failed against the committed tree as well; the first assertion merely threw first.
   */
  function terminalSection(): string {
    const doc = readFileSync(join(SRC, "..", "..", "docs", "COMPONENTS.md"), "utf8");
    const start = doc.indexOf("### Terminal surface: `surfaces/terminal/`");
    expect(start, "docs/COMPONENTS.md no longer has a Terminal surface heading").toBeGreaterThan(
      -1,
    );
    const next = doc.indexOf("\n### ", start + 1);
    return next === -1 ? doc.slice(start) : doc.slice(start, next);
  }

  /** `` `name`: **N** `` as the document writes it, in either spelling. */
  function documented(): Map<string, number> {
    const section = terminalSection();
    const out = new Map<string, number>();
    for (const [, name, count] of section.matchAll(
      /`surfaces\/terminal\/([\w.]+\.tsx?)`:\s*\*\*(\d+)(?:\s*tests?)?\*\*/g,
    )) {
      out.set(name!, Number(count));
    }
    for (const [, name, count] of section.matchAll(
      /(?:^|;\s|\n)`([\w.]+\.(?:test\.ts|dom\.test\.tsx))`:\s*\*\*(\d+)(?:\s*tests?)?\*\*/g,
    )) {
      if (!out.has(name!)) out.set(name!, Number(count));
    }
    return out;
  }

  function actual(): Map<string, number> {
    const out = new Map<string, number>();
    for (const entry of readdirSync(FOLDER, { withFileTypes: true })) {
      if (!entry.isFile() || !/\.test\.tsx?$/.test(entry.name)) continue;
      const text = readFileSync(join(FOLDER, entry.name), "utf8");
      out.set(entry.name, [...text.matchAll(/^\s*it\(/gm)].length);
    }
    return out;
  }

  it("names_every_test_file_in_the_folder_and_counts_each_one_right", () => {
    const doc = documented();
    const real = actual();

    expect(
      [...real.keys()].sort().filter((name) => !doc.has(name)),
      `A test file in surfaces/terminal/ that docs/COMPONENTS.md does not name. A count ` +
        `that is right about the files it lists and silent about the rest is the shape ` +
        `this assertion exists to catch.`,
    ).toEqual([]);

    expect(
      [...doc.keys()].sort().filter((name) => !real.has(name)),
      `docs/COMPONENTS.md names a test file surfaces/terminal/ does not have.`,
    ).toEqual([]);

    const wrong = [...real.entries()]
      .filter(([name, count]) => doc.get(name) !== count)
      .map(([name, count]) => `${name}: document says ${doc.get(name)}, folder has ${count}`)
      .sort();
    expect(wrong, `A count in docs/COMPONENTS.md is not what the file holds.`).toEqual([]);
  });

  it("adds_up_to_the_total_the_document_prints_for_the_folder", () => {
    const total = [...actual().values()].reduce((sum, n) => sum + n, 0);
    // The section and not the document, for the reason `terminalSection` gives: another
    // surface printing its own folder total would otherwise answer for this one.
    const printed = /\*\*(\d+) in the folder\*\*/.exec(terminalSection())?.[1];
    expect(
      printed,
      "docs/COMPONENTS.md stopped printing a folder total for surfaces/terminal/.",
    ).toBeDefined();
    expect(Number(printed), `The folder holds ${total} tests.`).toBe(total);
  });
});
