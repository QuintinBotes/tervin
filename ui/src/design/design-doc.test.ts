/**
 * `docs/DESIGN.md` says what shipped, read back out of what shipped.
 *
 * The document calls itself the authoritative visual specification and `CLAUDE.md`
 * routes every interface change through it, so a number in it that the code does not
 * hold is worse than no number at all: the next person builds to the document, the
 * document is wrong, and nothing anywhere fails. That is not hypothetical. Before spec
 * 20.15 it published a spacing scale four rungs out of date, a radius band that had
 * become six rungs, a shadow authored when there was one chrome and it was dark, two
 * diff inks that were never in the product, a border colour taken from a mockup rather
 * than from the app, and two keyboard shortcuts that dispatch nothing.
 *
 * So this file is the other half of the rewrite. Every scale, rung, height, dimension,
 * material and colour the document prints is parsed out of it and compared with
 * `base.css`, `themes.ts` or `keymap.ts`, and a value that moves in either place fails
 * here. The parse is the load-bearing part: each pattern is required to match, so a
 * rewording that puts a claim out of reach throws rather than passing over a claim it
 * can no longer find. A scan that reads nothing and reports nothing is exactly the
 * failure mode this document already had.
 *
 * **What it cannot check is the prose**, and most of the document is prose. Nothing
 * here can tell whether the argument for a number is still the right argument, or
 * whether a paragraph describes a surface that has since been rebuilt. That stays a
 * reading job, and `docs/v1/specs/24-docs-truth.md` owns it. What is claimed is
 * narrower and worth having on its own: no number in this document is a claim about
 * the app that the app is not asked to confirm.
 *
 * The spec's other half could not be done as written. 20.15 says to land
 * `Tervin Workspace v3.dc.html` in `docs/reference/` and repoint the document at it;
 * that file is not in this repository under that name, and the directory it named is
 * gone with the v2 mockup that was in it. What ships instead is two design files under
 * `docs/superpowers/specs/assets/claude-design/`, which the document now names as the
 * pixel authority. So the last describe block below holds the absence rather than a
 * pointer: `docs/reference/` is not in the tree, and neither this document nor
 * `CLAUDE.md` may send anybody to it.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { CHROMES, applyChrome, type ChromeTheme } from "./themes";
import { ACTION_STATUS, DEFAULT_BINDINGS, parseChord, sameChord } from "../lib/keymap";

const DESIGN_DIR = new URL("./", import.meta.url).pathname;
const REPO = join(DESIGN_DIR, "..", "..", "..");
const DOCS = join(REPO, "docs");

const DESIGN_MD = readFileSync(join(DOCS, "DESIGN.md"), "utf8");
const BASE_CSS = readFileSync(join(DESIGN_DIR, "base.css"), "utf8");
const CLAUDE_MD = readFileSync(join(REPO, "CLAUDE.md"), "utf8");

/**
 * The document with every run of whitespace collapsed.
 *
 * Every sentence in `docs/DESIGN.md` is wrapped at 80 columns, so a claim and the
 * number in it routinely land on different lines. Matching against the raw text would
 * make each of these assertions depend on where a paragraph happened to break, which
 * is a reflow rather than a change to anything.
 */
const FLOW = DESIGN_MD.replace(/\s+/g, " ");

/**
 * One capture from the document, or a failure naming what went missing.
 *
 * Every parse in this file goes through here, because the dangerous failure is not a
 * wrong number — that fails loudly — but a pattern that stops matching after a
 * rewording and leaves an assertion comparing two empty lists.
 */
function claim(pattern: RegExp, what: string, text: string = FLOW): RegExpExecArray {
  const found = pattern.exec(text);
  if (!found) {
    throw new Error(
      `docs/DESIGN.md no longer states ${what} in a form this file can read. ` +
        `Either the claim was reworded — in which case move the pattern — or it was ` +
        `deleted, in which case the value it pinned is now unchecked.`,
    );
  }
  return found;
}

/** Every custom property declared in the one `:root` block, comments stripped. */
function rootDeclarations(): Map<string, string> {
  const open = BASE_CSS.indexOf(":root {");
  const close = BASE_CSS.indexOf("\n}", open);
  if (open < 0 || close < 0) throw new Error("base.css has no :root block to read");

  const body = BASE_CSS.slice(open, close).replace(/\/\*[\s\S]*?\*\//g, "");
  const out = new Map<string, string>();
  for (const [, name, value] of body.matchAll(/(--[A-Za-z0-9_-]+)\s*:\s*([^;]+);/g)) {
    out.set(name!, value!.trim());
  }
  return out;
}

const DECLARATIONS = rootDeclarations();

/**
 * The `--tervin-*` properties every chrome writes at one value.
 *
 * The radius scale left `base.css` in phase 2: `--radius-panel` is
 * `var(--tervin-radius-panel)`, so a chain that stopped at `:root` could not reach the
 * literal the document publishes. Agreement is the condition: the geometry is global, and
 * a corner the chromes disagreed on would be a number this document could not print once.
 * A property they disagree on is absent here, so `resolve` fails by name rather than
 * taking the first chrome's answer; the elevation and the scrim are that case, and the
 * materials block below reads them per chrome instead.
 */
const CHROME_TOKENS = ((): Map<string, string> => {
  const written = CHROMES.map((chrome) => {
    const seen = new Map<string, string>();
    const recorder = {
      style: { setProperty: (k: string, v: string) => void seen.set(k, v) },
      dataset: {} as Record<string, string>,
      // `applyChrome` also sets the `dark` class (spec 048); a recorder has no classes to set.
      classList: { toggle: () => false },
    };
    applyChrome(chrome, recorder as unknown as HTMLElement);
    return seen;
  });
  const shared = new Map<string, string>();
  for (const [name, value] of written[0]!) {
    if (written.every((w) => w.get(name) === value)) shared.set(name, value);
  }
  return shared;
})();

/** The literal a token ends at, with every `var()` on the way substituted. */
function resolve(name: string, seen: string[] = []): string {
  if (seen.includes(name)) throw new Error(`${name} resolves through itself`);
  const declared = DECLARATIONS.get(name) ?? CHROME_TOKENS.get(name);
  if (declared === undefined) {
    throw new Error(`${name} is neither in base.css :root nor written by every chrome`);
  }
  return declared
    .replace(/var\(\s*(--[A-Za-z0-9_-]+)\s*\)/g, (_, ref: string) => resolve(ref, [...seen, name]))
    .replace(/\s+/g, " ")
    .trim();
}

/** Every token matching a prefix, as numbers, sorted ascending and de-duplicated. */
function scale(prefix: string): number[] {
  const values = [...DECLARATIONS.keys()]
    .filter((name) => name.startsWith(prefix))
    .map((name) => Number.parseFloat(resolve(name)));
  if (values.length === 0) throw new Error(`base.css declares no ${prefix}* token`);
  return [...new Set(values)].sort((a, b) => a - b);
}

/** A comma- or slash-separated list of numbers from one captured string. */
function numbers(list: string): number[] {
  return [...list.matchAll(/[\d.]+/g)].map(([n]) => Number.parseFloat(n));
}


/** A declaration inside one rule of `base.css`, comments stripped first. */
function ruleProperty(selector: string, property: string): string {
  const css = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = new RegExp(`(?:^|[},])\\s*${selector}\\s*\\{([^}]*)\\}`, "m").exec(css);
  if (!rule) throw new Error(`base.css has no ${selector} rule`);
  const declared = new RegExp(`(?:^|;)\\s*${property}\\s*:\\s*([^;]+)`).exec(rule[1]!);
  if (!declared) throw new Error(`${selector} declares no ${property}`);
  return declared[1]!.trim();
}

describe("the scales docs/DESIGN.md publishes", () => {
  it("prints_the_spacing_scale_base_css_declares", () => {
    // The rungs moved with spec 20.7 and the `--sp-N` names deliberately did not, so
    // the document is the only place the scale is legible as a scale. It published
    // 4, 6, 8, 9, 11, 13, 16, 18, 22 for four specs after the values had changed.
    const stated = claim(/Padding and gaps come from one scale: ([\d, ]+)\./, "the spacing scale");

    expect(
      numbers(stated[1]!),
      `The spacing scale in docs/DESIGN.md is not the one base.css declares. The ` +
        `stylesheet is the authority for the values; the document is the authority ` +
        `for the fact that there is one scale and this is it.`,
    ).toEqual(scale("--sp-"));
  });

  it("prints_the_type_rungs_base_css_declares_and_no_others", () => {
    // Read from the table rather than from the flow: a rung is a row, and a row is a
    // line. `--text-tag` is an alias of `--text-chip`, so the set is of values.
    const rungs = [...DESIGN_MD.matchAll(/^\| ([\d.]+)px \| /gm)].map(([, px]) => Number(px));
    expect(rungs.length, "the type scale table in docs/DESIGN.md is unreadable")
      .toBeGreaterThan(6);

    expect(
      [...new Set(rungs)].sort((a, b) => a - b),
      `The type scale table in docs/DESIGN.md is not the set of rungs base.css ` +
        `declares. A rung in the document with no token is a size somebody will ` +
        `write as a literal; a token in no row is a size nobody knows they may use.`,
    ).toEqual(scale("--text-"));
  });

  it("prints_the_one_height_set_base_css_declares_and_no_member_outside_it", () => {
    // One sentence, because the document publishes one closed set. It was two: four
    // rungs for a control inside a surface, two chrome heights for a control inside a
    // band, and the split went with the Glow scale, which puts both families on one
    // scale of six. The union check that guarded the seam between the two sentences is
    // now the whole assertion.
    const stated = claim(
      /Controls are \*\*([\d /]+)\*\* px tall/,
      "the control height set",
    );

    expect(
      numbers(stated[1]!),
      `The control heights in docs/DESIGN.md are not the six rungs base.css declares. ` +
        `The document says there is no seventh, so a seventh token has to either arrive ` +
        `in that sentence or not exist.`,
    ).toEqual(scale("--h-"));
    expect(scale("--h-"), "the height scale is no longer six rungs").toHaveLength(6);
  });

  it("prints_the_radius_rungs_base_css_declares", () => {
    // The document writes them as `6 (chips, inner cards) / 8 (buttons, inputs) / …`, so
    // only a number immediately before a parenthesised role is a rung, which keeps the
    // "12 and 16 are one decision" sentence after it out of the list.
    //
    // Five of the seven resolve through the chrome's own `--tervin-radius-*`, which is
    // what `CHROME_TOKENS` above exists for: a corner the document prints is one
    // `applyChrome` writes, and the two are joined here rather than copied.
    const stated = claim(/Radius: ((?:[\d.]+ \([^)]*\) ?\/? ?)+)\. /, "the radius scale");
    const rungs = [...stated[1]!.matchAll(/([\d.]+) \(/g)].map(([, n]) => Number(n));

    expect(
      [...new Set(rungs)].sort((a, b) => a - b),
      `The radius rungs in docs/DESIGN.md are not the ones base.css declares. This ` +
        `published "6–8 (panels, overlays)" — a band rather than a decision — while ` +
        `the product carried 6, 8 and 10 for three different things.`,
    ).toEqual(scale("--radius-"));
  });
});

describe("the fixed dimensions docs/DESIGN.md publishes", () => {
  /** Each chrome zone, as the document names it and as `base.css` declares it. */
  const CHROME_HEIGHTS: [label: string, token: string][] = [
    // The top bar led this list at 56 until spec 048 phase 2 removed it. The test below
    // holds its absence rather than its height: a band the frame does not draw must not
    // be given a number by the document somebody builds from.
    ["tab strip", "--tabstrip-h"],
    ["panel header", "--panelheader-h"],
    // The band under the terminal well, which reads the control rung directly rather than
    // carrying a chrome token of its own. It is the one band in this list that is exactly a
    // rung: 28 is the filter chip's height, and the band is the control inside it plus
    // nothing, which is why there is no `--statusbar-h` to name here.
    ["status bar", "--h-28"],
    // Joined the list with spec 20.15, which is what `--keyhint-h`'s own comment
    // asked the design pass to decide: it was argued in the stylesheet and absent
    // from the document, which is the arrangement this whole file exists against.
    ["keyboard hint bar", "--keyhint-h"],
  ];

  it("names_every_chrome_height_at_the_value_its_token_holds", () => {
    const measured = CHROME_HEIGHTS.map(([label, token]) => {
      const stated = claim(new RegExp(`${label} \\*\\*(\\d+)\\*\\*`), `the ${label}'s height`);
      return `${label} ${stated[1]}/${resolve(token)}`;
    });

    expect(
      measured,
      `A chrome height in docs/DESIGN.md is not the height its token holds. These ` +
        `are the bands every surface is drawn between, so one of them being wrong in ` +
        `the document is wrong on every screen somebody builds from it. The status ` +
        `rail's 42 left this list with the rail: what replaced it is the 28px status ` +
        `bar under the well, which reads \`--h-28\` directly and is pinned by ` +
        `\`surfaces/terminal/statusbar.dom.test.tsx\` rather than by a chrome token of its own.`,
    ).toEqual(CHROME_HEIGHTS.map(([label, token]) => `${label} ${resolve(token).replace("px", "")}/${resolve(token)}`));
  });

  it("names_no_height_for_a_top_bar_the_frame_does_not_draw", () => {
    expect(
      existsSync(join(REPO, "ui", "src", "shell", "TopBar.tsx")),
      "ui/src/shell/TopBar.tsx is back, so the document has a band to give a height for again",
    ).toBe(false);
    expect(
      /top bar \*\*\d+\*\*/.test(FLOW),
      "docs/DESIGN.md publishes a height for the top bar, which spec 048 phase 2 removed",
    ).toBe(false);
  });

  it("names_the_sidebars_two_widths_and_its_breakpoint_at_the_values_app_tsx_declares", () => {
    // The sidebar is a width rather than a height, so it is not in the list above. Until
    // spec 048 phase 2 this read the Glow rail's 64 and 220 out of `glow.css`; the rail was
    // deleted, and the one declaration of each width is `SIDEBAR_W` in `App.tsx`, which
    // `shell/Sidebar.tsx` draws from. Read from there for the reason every other claim in
    // this file is read from the code: a number in this document that the product does
    // not hold is worse than no number at all.
    const app = readFileSync(join(REPO, "ui", "src", "App.tsx"), "utf8");
    const widths = /export const SIDEBAR_W = \{ rail: (\d+), full: (\d+) \} as const;/.exec(app);
    const below = /export const RAIL_BELOW = (\d+);/.exec(app);
    expect(widths, "App.tsx no longer declares SIDEBAR_W in the shape this reads").not.toBeNull();
    expect(below, "App.tsx no longer declares RAIL_BELOW").not.toBeNull();

    const stated = claim(
      /sidebar is a width rather than a height\*\*, at \*\*(\d+)\*\* as a rail and \*\*(\d+)\*\* at full width/,
      "the sidebar's two widths",
    );
    expect([Number(stated[1]), Number(stated[2])]).toEqual([
      Number(widths![1]),
      Number(widths![2]),
    ]);

    const breakpoint = claim(
      /It is the rail below \*\*(\d+)\*\* of window width/,
      "the width below which the sidebar is the rail",
    );
    expect(Number(breakpoint[1])).toBe(Number(below![1]));
  });

  it("names_the_pane_header_at_the_rung_and_the_hairline_it_is_made_of", () => {
    // The one height in the Geometry section that is not chrome, published there anyway
    // because everything around it is.
    //
    // **This was `names_the_pane_header_at_the_tab_strips_own_height`, and it asserted
    // `--pane-head-h === --tabstrip-h`.** The argument was that the active tab is painted
    // in the well's own fill and the header is the first line inside the well, so the two
    // were the ends of one shape. R3 made the header a split-only band and the strip took
    // the design's 36: under a single pane there is no header for the tab to meet, and in
    // a split the header is a whole strip away from one. The equality was a decision about
    // how two shapes meet, and they no longer meet.
    //
    // What replaces it is the header's own derivation, which the document now states:
    // `--h-28` plus the 1px rule the band draws under itself, under the `border-box`
    // sizing every element here takes. The other copy of the number, `PANE_HEAD_H` in
    // `TerminalPane.tsx`, is held by `design/terminal-surfaces.test.ts`, which is where
    // the arithmetic on that edge is and which also holds the band's split-only condition.
    const stated = Number(claim(/pane header \*\*(\d+)\*\*/, "the pane header's height")[1]);
    expect(stated).toBe(Number.parseFloat(resolve("--pane-head-h")));
    expect(
      stated - 1,
      `docs/DESIGN.md publishes the pane header as the --h-28 rung plus its own ` +
        `hairline and base.css no longer agrees. A band whose number is arithmetic has ` +
        `to keep the arithmetic or lose the argument for the number.`,
    ).toBe(Number.parseFloat(resolve("--h-28")));

    // And the sentence that says when it is drawn at all, because a band published with a
    // height and no condition reads as a band every pane has.
    claim(
      /drawn only when the pane tree holds more than one pane/,
      "the pane header's split-only condition",
    );
  });

  it("names_the_four_surface_dimensions_at_the_values_their_tokens_hold", () => {
    // The inspector's width is stated in the Layout section as a term in the
    // force-close arithmetic rather than in Geometry, which is where it belongs: the
    // number matters because of what it costs the terminal beside it.
    expect(Number(claim(/(\d+) of inspector/, "the inspector's width")[1]))
      .toBe(Number.parseFloat(resolve("--inspector-w")));

    expect(Number(claim(/changed-file tree is \*\*(\d+)\*\* wide/, "Review's tree width")[1]))
      .toBe(Number.parseFloat(resolve("--review-tree-w")));

    expect(Number(claim(/and \*\*(\d+)\*\* tall when the surface has/, "Review's dock height")[1]))
      .toBe(Number.parseFloat(resolve("--review-dock-h")));

    // Written twice in one sentence on purpose — the inset and the gutter are one
    // number doing two jobs — so both halves are checked and a change to one of them
    // fails rather than leaving the sentence half true.
    const pad = claim(
      /is inset \*\*(\d+)\*\* and separates the zones inside it by the same \*\*(\d+)\*\*/,
      "zone 2's inset and gutter",
    );
    expect([Number(pad[1]), Number(pad[2])]).toEqual([
      Number.parseFloat(resolve("--surface-pad")),
      Number.parseFloat(resolve("--surface-pad")),
    ]);
  });
});

describe("the layout thresholds docs/DESIGN.md publishes", () => {
  it("names_the_window_minimum_the_config_actually_holds_and_no_collapse_under_it", () => {
    // The one layout number that is not a token. It was `NARROW`, which decided when a
    // supporting column went, and the document and `App.tsx` were held to one figure. Both
    // are gone: the window config refuses anything under 900 by 760, so a threshold at 860
    // is unreachable, and the number this document has to agree with is the config's.
    const stated = claim(
      /the minimum window is \*\*(\d+) by (\d+)\*\*/,
      "the window minimum",
    );
    const conf = readFileSync(
      join(REPO, "crates", "tervin-app", "tauri.conf.json"),
      "utf8",
    );
    const width = /"minWidth"\s*:\s*(\d+)/.exec(conf);
    const height = /"minHeight"\s*:\s*(\d+)/.exec(conf);
    expect([Number(stated[1]), Number(stated[2])]).toEqual([
      Number(width![1]),
      Number(height![1]),
    ]);

    // And the threshold is not back in the tree under its old name, which is the half a
    // document cannot say: a constant re-added would make the sentence above false without
    // touching the sentence.
    const app = readFileSync(join(REPO, "ui", "src", "App.tsx"), "utf8");
    expect(
      /const NARROW = \d+;/.test(app),
      "App.tsx declares a collapse threshold again, and no window can reach it",
    ).toBe(false);
  });

  it("offers_no_collapse_mechanism_the_product_does_not_have", () => {
    // The bullet above it offered folding controls into a horizontal-ellipsis menu
    // for as long as the document existed, and no such glyph has ever been drawn
    // here. A mechanism named in the design authority and built nowhere is one
    // somebody builds to satisfy the document; spec 20.14's finding was the opposite,
    // that neither shell bar may get one. If an overflow menu is ever the right
    // answer, this fails and the sentence in the document changes first.
    //
    // The glyph is built from its codepoint rather than written out, so the scan does
    // not find this file and report itself. Writing it here and excluding this path
    // would work too and would leave the exclusion to be widened later.
    const ELLIPSIS = String.fromCodePoint(0x22ef);
    const sources: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.tsx?$/.test(entry.name)) sources.push(path);
      }
    };
    walk(join(REPO, "ui", "src"));
    expect(sources.length, "the source walk found nothing").toBeGreaterThan(50);

    expect(
      sources.filter((path) => readFileSync(path, "utf8").includes(ELLIPSIS)),
      `A horizontal-ellipsis (U+22EF) overflow menu is drawn in ui/src, and ` +
        `docs/DESIGN.md's Layout section says the product has none.`,
    ).toEqual([]);
  });
});

describe("the materials docs/DESIGN.md publishes", () => {
  it("names_the_rung_the_base_stylesheet_raises_with_and_the_one_scrim", () => {
    // Both were re-authored in spec 20.7 because a value picked against a dark page is
    // wrong on a light one, and the scrim is still a single point of failure: one scrim in
    // the whole product, so a stale claim here is the only place a reader would find the
    // wrong one.
    //
    // **The document quoted two values and now names two tokens, because there are three
    // of each.** A chrome states its own scrim and its own elevation rungs: the flat two
    // still state exactly what this sentence used to quote, and Glow states a deeper pair
    // for a near-black glass page, so a single quotation here would have been true of two
    // chromes and wrong about the third. The three values are in the token table above and
    // `holds_the_three_values_applyChrome_writes_for_every_row` checks each of them; what
    // this test holds is the sentence a reader acts on: which token the rule reads.
    //
    // **The elevation sentence used to say one rule read one rung and this is the pin that
    // moved with it.** It was written when nothing but `.overlay-surface` cast a shadow;
    // the Glow library brought eleven more rules across all three rungs, so the true
    // sentence is narrower and names the file it is about. `geometry.test.ts` enumerates
    // every raised rule in both stylesheets and is the other half of the claim.
    const elevation = claim(
      /`base\.css` raises exactly one thing: `([^`]+)` on `\.overlay-surface`, which is each\s+chrome's `([^`]+)`/,
      "the elevation",
    );
    expect(elevation[1]).toBe("--shadow-overlay");
    expect(ruleProperty("\\.overlay-surface", "box-shadow")).toBe(`var(${elevation[1]})`);
    expect(DECLARATIONS.get(elevation[1]!)).toBe(`var(${elevation[2]})`);

    const scrim = claim(/One scrim exists, in one rule:\*\* `([^`]+)`, in `\.overlay-scrim`/, "the scrim");
    expect(ruleProperty("\\.overlay-scrim", "background")).toBe(`var(${scrim[1]})`);

    // And every chrome writes both, so the two names the document hands a reader resolve
    // under whichever chrome they are in rather than under one of them.
    for (const chrome of CHROMES) {
      const written = new Map<string, string>();
      const recorder = {
        style: { setProperty: (k: string, v: string) => void written.set(k, v) },
        dataset: {} as Record<string, string>,
        // `applyChrome` also sets the `dark` class (spec 048); a recorder has no classes to set.
        classList: { toggle: () => false },
      };
      applyChrome(chrome, recorder as unknown as HTMLElement);
      expect(written.get(elevation[2]!), `${chrome.id} writes no ${elevation[2]}`).toBeTruthy();
      expect(written.get(scrim[1]!), `${chrome.id} writes no ${scrim[1]}`).toBeTruthy();
    }
  });

  it("draws_the_focus_ring_and_the_disabled_state_at_the_values_the_rules_hold", () => {
    // Two numbers a reader is most likely to copy rather than look up, because both
    // are stated as a rule in prose rather than as a token: there is no --focus-width
    // and no --disabled-opacity, so the document is the only index of either.
    const ring = claim(
      /Focus is `outline: (\d+)px solid` the accent at `outline-offset: (\d+)px`/,
      "the focus ring",
    );
    expect(ruleProperty(":focus-visible", "outline")).toBe(`${ring[1]}px solid var(--tervin-accent)`);
    expect(ruleProperty(":focus-visible", "outline-offset")).toBe(`${ring[2]}px`);

    const disabled = claim(/A disabled control is (\d+)% opacity/, "the disabled treatment");
    expect(ruleProperty(":disabled", "opacity")).toBe(String(Number(disabled[1]) / 100));
  });

  it("states_a_motion_ceiling_the_stylesheet_stays_under", () => {
    const stated = claim(/\*\*No motion exceeds (\d+)ms\.\*\*/, "the motion ceiling");

    // The hover is the one duration the document prints as a number *and* names the token
    // for, so it is read back rather than quoted here: a literal in this file would let
    // the document and the token drift together past a test that agreed with neither.
    const hover = claim(/A hover is still (\d+)ms, `(--motion-[a-z-]+)`/, "the hover duration");
    expect(`${hover[1]}ms`).toBe(resolve(hover[2]!));

    // And the scrim, which is the same token again under a different sentence. The two
    // both read `--motion-fast`, so a change to it has to move two paragraphs, and this is
    // what says so rather than leaving the second as an unchecked repetition.
    const scrim = claim(/An overlay's scrim fades 0 to ([\d.]+) over (\d+)ms/, "the scrim fade");
    expect(`${scrim[2]}ms`).toBe(resolve("--motion-fast"));
    expect(ruleProperty("\\.overlay-scrim", "animation")).toContain("var(--motion-fast)");

    // The ceiling is a bound rather than a rung, so it is checked the way a bound has
    // to be: against every duration in the stylesheet rather than against a token.
    // `design/motion.test.ts` owns the same rule over the call sites; what is added
    // here is that the number the *document* prints is the one being enforced.
    //
    // Milliseconds only, and that is exact rather than lucky: a loop is written in
    // seconds and is not what this bound is about, so a period of `1.2s` is out of this
    // scan by its unit. One written `1200ms` would be caught here and would be a false
    // alarm, which is the safe direction for a scan to be wrong in.
    const css = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
    const durations = [...css.matchAll(/([\d.]+)ms\b/g)].map(([, ms]) => Number(ms));
    expect(durations.length, "base.css declares no durations; the scan is broken")
      .toBeGreaterThan(2);
    expect(
      durations.filter((ms) => ms > Number(stated[1])),
      `A duration in base.css is longer than the ceiling docs/DESIGN.md publishes.`,
    ).toEqual([]);
  });

  it("prints_the_motion_table_and_every_duration_in_it_is_one_the_code_carries", () => {
    // The table is the design's section 12 and it is nine rows. Parsed from the raw
    // document rather than from `FLOW`, because a markdown table is the one structure in
    // this file whose line breaks are the syntax.
    const table = claim(
      /Motion is a table rather than a sentence[^\n]*\n\n(\| Interaction[\s\S]*?)\n\n/,
      "the motion table",
      DESIGN_MD,
    );
    const rows = table[1]!
      .split("\n")
      .slice(2)
      .map((line) => line.split("|").map((cell) => cell.trim()))
      .map((cells) => ({ interaction: cells[1]!, duration: cells[2]! }));

    expect(
      rows.map((row) => row.interaction),
      `The rows of the motion table changed. It is the design's section 12 verbatim; a ` +
        `row added here is an interaction nothing has been measured against.`,
    ).toEqual([
      "Modal enter / exit",
      "Card pill change",
      "Graph node appear",
      "Active edge flow",
      "Sparkline point",
      "Toast",
      "Tab underline",
      "Rail active border",
      "Running block accent",
    ]);

    // Every millisecond figure in the Duration column is a rung `base.css` declares.
    // Not which token, for every row: the sparkline's 200 and the underline's 200 are
    // one number under two roles and only one of them has a name, so the claim that can
    // be made of all nine is that the table invents no duration. The rows whose token is
    // unambiguous are pinned by name below.
    const rungs = new Set(
      [...DECLARATIONS.entries()]
        .filter(([name]) => name.startsWith("--motion-"))
        .map(([, value]) => value),
    );
    const invented: string[] = [];
    for (const row of rows) {
      for (const [, ms] of row.duration.matchAll(/(\d+)ms/g)) {
        if (!rungs.has(`${ms}ms`)) invented.push(`${row.interaction}: ${ms}ms`);
      }
      // A loop is not a rung and has no token: its period is written at the rule that
      // starts it. What is checked is the band, whose two numbers `design/motion.test.ts`
      // owns and holds over every loop in the stylesheet.
      for (const [, seconds] of row.duration.matchAll(/([\d.]+)s loop/g)) {
        const ms = Number(seconds) * 1000;
        if (ms < 1000 || ms > 2000) invented.push(`${row.interaction}: ${seconds}s`);
      }
    }
    expect(
      invented,
      `A duration in the motion table is not one base.css declares. Either add the ` +
        `rung with its reason or correct the document.`,
    ).toEqual([]);

    const rung = (interaction: string): string =>
      rows.find((row) => row.interaction === interaction)!.duration;
    expect(rung("Modal enter / exit")).toBe(
      `${resolve("--motion-modal-in")} / ${resolve("--motion-modal-out")}`,
    );
    expect(rung("Card pill change")).toBe(resolve("--motion-pill"));
    expect(rung("Graph node appear")).toBe(resolve("--motion-node"));
    expect(rung("Toast")).toBe(
      `${resolve("--motion-toast-in")} in / ${resolve("--motion-toast-out")} out`,
    );
    expect(rung("Tab underline")).toBe(resolve("--motion-underline"));
    expect(rung("Rail active border")).toBe(resolve("--motion-underline"));

    // The two looping rows name a keyframe each, and the third loop the stylesheet
    // declares is named in the prose below the table rather than in it. All three are
    // asserted here so a loop cannot be declared without the document saying it exists.
    for (const name of ["edge-flow", "accent-pulse", "glow-pulse"]) {
      expect(BASE_CSS, `base.css declares no @keyframes ${name}`).toContain(
        `@keyframes ${name}`,
      );
    }
    expect(claim(/`glow-pulse`, ([\d.]+)s, the/, "the third loop's period")[1]).toBe("1.6");

    // The edge's dash pattern is two numbers in a Notes cell, and the keyframe is where
    // they are spent: `edge-flow` offsets by two whole periods of dash plus gap, which is
    // what makes the loop seamless. Cheap to check and worth checking, because -28 is the
    // kind of number that survives a change to either figure beside it and stops meaning
    // what its comment says. The dash and the gap themselves reach a painted edge as
    // `stroke-dasharray` on the rule that reads this keyframe, which is Task 5's Graph.
    const dash = claim(/dash-offset, (\d+)px dash, (\d+)px gap/, "the edge's dash pattern");
    const offset = /@keyframes edge-flow \{[^}]*stroke-dashoffset:\s*(-?\d+)/.exec(
      BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\s+/g, " "),
    );
    expect(offset, "base.css no longer offsets edge-flow by a number this can read")
      .not.toBeNull();
    expect(Number(offset![1])).toBe(-2 * (Number(dash[1]) + Number(dash[2])));
  });
});

describe("the colour table docs/DESIGN.md publishes", () => {
  /**
   * What one chrome writes, by running the shipped `applyChrome` onto a recorder.
   *
   * The same idiom `contrast.test.ts` uses and for the same reason: the mapping from
   * a design name to a CSS property lives in the body of `applyChrome` and nowhere
   * else, so a table copied out of it here would be a second copy free to drift from
   * the first. Running it records what it actually writes.
   */
  function propertiesOf(chrome: ChromeTheme): Map<string, string> {
    const written = new Map<string, string>();
    const recorder = {
      style: { setProperty: (k: string, v: string) => void written.set(k, v) },
      dataset: {} as Record<string, string>,
      // `applyChrome` also sets the `dark` class (spec 048); a recorder has no classes to set.
      classList: { toggle: () => false },
    };
    applyChrome(chrome, recorder as unknown as HTMLElement);
    return written;
  }

  const WRITES = new Map(CHROMES.map((chrome) => [chrome.id, propertiesOf(chrome)]));

  /** The document's Colour tokens section, which is the only place hexes are pinned. */
  function colourSection(): string {
    const start = DESIGN_MD.indexOf("## Colour tokens");
    const end = DESIGN_MD.indexOf("\n## ", start + 1);
    if (start < 0 || end < 0) throw new Error("docs/DESIGN.md has no Colour tokens section");
    return DESIGN_MD.slice(start, end);
  }

  const COLOURS = colourSection();

  /**
   * Every row of the five-column token tables: property, Glow, Graphite, Paper.
   *
   * **Any cell text rather than a hex, and three value columns rather than two.** Both
   * changed when Glow arrived and both had to. A third chrome is a third column, and the
   * document publishes values that are not colours at all now: a filter function, three
   * box-shadows, a `color-mix`, five lengths, and a gradient whose own text contains two
   * hexes. A regex that required `#RRGGBB` would not have failed on those rows, it would
   * have *skipped* them, which is the quiet direction: the table would have grown
   * thirteen rows nothing checked while every assertion here stayed green.
   *
   * So a cell is matched as whatever sits between the backticks and compared to what
   * `applyChrome` writes by exact string. The section holds two tables of this shape, the
   * colours and the materials, and one regex reads both.
   */
  const ROWS = [
    ...COLOURS.matchAll(/^\| `(--[\w-]+)`[^|]*\| `([^`|]+)` \| `([^`|]+)` \| `([^`|]+)` \|/gm),
  ].map(([, property, glow, graphite, paper]) => ({
    property: property!,
    glow: glow!,
    graphite: graphite!,
    paper: paper!,
  }));

  it("holds_the_three_values_applyChrome_writes_for_every_row", () => {
    expect(ROWS.length, "the chrome token tables in docs/DESIGN.md are unreadable")
      .toBeGreaterThan(30);

    const wrong = ROWS.flatMap((row) =>
      CHROMES.flatMap((chrome) => {
        const written = WRITES.get(chrome.id)!.get(row.property);
        const stated = row[chrome.id as "glow" | "graphite" | "paper"];
        return written !== undefined && written.toLowerCase() === stated.toLowerCase()
          ? []
          : [`${row.property} under ${chrome.id}: document ${stated}, chrome ${written ?? "nothing"}`];
      }),
    );

    expect(
      wrong,
      `The chrome token tables in docs/DESIGN.md do not hold the values ` +
        `themes.ts writes. This table was one dark column for the whole life of the ` +
        `two-chrome split, and its border row printed #323634 — a colour that is in ` +
        `the v2 mockup and has never been in the app.`,
    ).toEqual([]);
  });

  it("accounts_for_every_property_a_chrome_writes", () => {
    // The other direction, and the one that goes stale quietly: a token added to
    // `ChromeTokens` reaches the product with nothing in the specification saying it
    // exists or what it is for. The properties that do not differ between the chromes are
    // named in a sentence under the table rather than in it, because a row with two
    // identical columns invites somebody to vary one.
    //
    // **Two families are chrome-invariant, not one.** The well's interior is the original
    // case; `--tervin-role-ink` is the second, and it is invariant for its own reason
    // rather than the well's — a role's colour is the role's, so the ink standing on it
    // cannot be the chrome's. The five role *colours* are in the table already.
    const documented = new Set(ROWS.map((row) => row.property));
    for (const [, name] of COLOURS.matchAll(/`(--tervin-(?:well|role)-[\w-]+)`/g)) {
      documented.add(name!);
    }

    const written = [...WRITES.values()].flatMap((map) => [...map.keys()]);
    const missing = [...new Set(written)].filter((property) => !documented.has(property));

    expect(
      missing,
      `applyChrome writes a custom property docs/DESIGN.md's colour section does ` +
        `not name. Either put it in the table with both values, or name it in the ` +
        `well-interior sentence — an undocumented colour is one nobody can be ` +
        `expected not to reinvent.`,
    ).toEqual(["--tervin-hover"]);
    // `--tervin-hover` is the one deliberate omission: applyChrome writes it from the
    // same `panel2` the table's `--tervin-raised` row already prints, so a row of its
    // own would publish one colour twice under two names. Named here rather than
    // silently filtered, so a second omission is a decision somebody makes in this file.
  });

  it("prints_no_hex_in_that_section_that_no_chrome_writes", () => {
    // The regression this catches by name. #323634 and #1B1D1C-as-a-border came out
    // of `docs/reference/tervin-workspace-v2.dc.html`, not out of the app, and read
    // as evidence for four years of borders drawn in the wrong token.
    const painted = new Set(
      [...WRITES.values()].flatMap((map) => [...map.values()]).map((hex) => hex.toLowerCase()),
    );
    const printed = [...COLOURS.matchAll(/#[0-9A-Fa-f]{6}\b/g)].map(([hex]) => hex.toLowerCase());

    expect(printed.length, "the colour section prints no hexes; the scan is broken")
      .toBeGreaterThan(20);
    // Every hex inside a `linear-gradient(...)` or a `color-mix(...)` cell has to be a
    // value some chrome writes on its own too, which is what makes the check below reach
    // inside those cells rather than past them: Glow's gradient prints `#22D3EE`, and the
    // reason that passes is `--tervin-role-coder`, not the gradient it is written in.
    expect(
      [...new Set(printed)].filter((hex) => !painted.has(hex)),
      `docs/DESIGN.md's colour section prints a hex no chrome writes. A colour in ` +
        `the specification that is in no chrome is a colour somebody will hard-code.`,
    ).toEqual([]);
  });

  it("says_the_well_interior_does_not_move_between_the_chromes", () => {
    // The document's claim is that a screenshot of output is the same artefact under any
    // chrome. That is only true while every well-interior property is equal across all
    // three, so the claim is checked rather than repeated, and it is checked over
    // `CHROMES` rather than over a pair.
    // Two of the `--tervin-well-*` family are excluded because they are *grounds* rather
    // than things drawn on a ground, and both have their own row in the table with both
    // columns printed. `--tervin-well-line` is the well's boundary with the chrome and
    // equals the well under Paper on purpose. `--tervin-well-alt` is the second well — it
    // happens not to differ between the chromes today, so including it would pass, but it
    // would be passing for the wrong reason: it is not part of the artefact this claim is
    // about, and when Paper's well migrates to white it will differ.
    const wellProperties = [...WRITES.values()]
      .flatMap((map) => [...map.keys()])
      .filter(
        (name) =>
          name.startsWith("--tervin-well-") &&
          name !== "--tervin-well-line" &&
          name !== "--tervin-well-alt",
      );
    expect(new Set(wellProperties).size).toBeGreaterThan(4);

    const moved = [...new Set(wellProperties)].filter(
      (property) =>
        new Set(CHROMES.map((chrome) => WRITES.get(chrome.id)!.get(property))).size !== 1,
    );

    expect(
      moved,
      `A well-interior colour differs between the chromes, which contradicts what ` +
        `docs/DESIGN.md says about the well. --tervin-well-line is the one exception ` +
        `and is excluded above: it equals the well under Paper on purpose.`,
    ).toEqual([]);

    // And the hexes the sentence prints are those values, not a third copy of them.
    for (const property of new Set(wellProperties)) {
      const written = WRITES.get(CHROMES[0]!.id)!.get(property)!;
      const stated = claim(
        new RegExp(`\`${property}\`\\s*\`(#[0-9A-Fa-f]{6})\``),
        `${property}'s value`,
        COLOURS.replace(/\s+/g, " "),
      );
      expect(stated[1]!.toLowerCase()).toBe(written.toLowerCase());
    }
  });
});

describe("the mark docs/DESIGN.md publishes", () => {
  /**
   * The mark's own section, from its heading to the next one at that level.
   *
   * Sliced rather than searched over the whole document because the geometry table is six
   * numbers per row with no property name in it, and a pattern that loose would find the
   * first table in the file that happened to look like it.
   */
  function markSection(): string {
    const start = DESIGN_MD.indexOf("\n## The mark\n");
    const end = DESIGN_MD.indexOf("\n## ", start + 1);
    if (start < 0 || end < 0) throw new Error("docs/DESIGN.md has no section headed The mark");
    return DESIGN_MD.slice(start, end);
  }

  const MARK_MD = markSection();
  const MARK_TSX = readFileSync(join(DESIGN_DIR, "..", "components", "Mark.tsx"), "utf8");

  /**
   * Every `<rect>` in the mark, as its attributes, in source order.
   *
   * Attribute by attribute rather than as one pattern over the whole element, because the
   * element is JSX that a formatter breaks across seven lines: a pattern that assumed an
   * order or a spacing would stop matching the next time `prettier` reflowed the file,
   * which is the silent failure this whole test file is written against.
   */
  function bars(): Array<Record<string, string>> {
    return [...MARK_TSX.matchAll(/<rect\b([^>]*)\/>/g)].map(([, attributes]) => {
      const out: Record<string, string> = {};
      for (const [, name, value] of attributes!.matchAll(/([a-zA-Z-]+)="([^"]*)"/g)) {
        out[name!] = value!;
      }
      return out;
    });
  }

  /**
   * The geometry table's rows: the label, then x, y, width, height and rx.
   *
   * There was a sixth column, the rotation, until the T stood upright on 2026-11-15. No
   * rectangle in the mark carries a transform now, which the claim below asserts on the
   * drawing rather than leaving to the column's absence.
   */
  function tableRows(): Array<Record<string, string>> {
    return [
      ...MARK_MD.matchAll(
        /^\| ([^|]+?) \| `(-?[\d.]+)` \| `(-?[\d.]+)` \| `(-?[\d.]+)` \| `(-?[\d.]+)` \| `(-?[\d.]+)` \|$/gm,
      ),
    ].map(([, , x, y, width, height, rx]) => ({
      x: x!,
      y: y!,
      width: width!,
      height: height!,
      rx: rx!,
    }));
  }

  it("prints_the_tile_and_the_two_bars_at_the_numbers_the_mark_is_actually_drawn_from", () => {
    // Source order is the tile and then the two bars, which is paint order; the table
    // prints the bars first, so the tile is moved to the end before the two are compared.
    const [tile, ...barsOnly] = bars();
    const drawn = tile ? [...barsOnly, tile] : [];
    const printed = tableRows();

    // Non-vacuity in both directions: a JSX reflow that broke the attribute scan and a
    // reworded table both leave two empty lists agreeing with each other, and the mark
    // would then be free to move with the specification saying otherwise.
    expect(drawn.length, "the mark's rectangles are unreadable in Mark.tsx").toBe(3);
    expect(printed.length, "the mark's geometry table in docs/DESIGN.md is unreadable").toBe(3);

    expect(
      drawn.map((bar) => ({
        x: bar.x,
        y: bar.y,
        width: bar.width,
        height: bar.height,
        rx: bar.rx,
      })),
      `The mark's geometry and docs/DESIGN.md's table for it have parted. The numbers are ` +
        `the brand asset's, at docs/superpowers/specs/assets/tervin-mark.svg, in the order ` +
        `the table prints them: the two bars, then the tile they are drawn on.`,
    ).toEqual(printed);
    expect(
      drawn.filter((bar) => bar.transform !== undefined),
      "a rectangle of the mark is rotated, and the logo's T stands upright",
    ).toEqual([]);
  });

  it("draws_the_mark_in_the_box_the_document_says_the_geometry_is_in", () => {
    // The box is what makes the fifteen numbers above mean anything: the same rectangles in
    // a 128-unit box are a mark half the size in the corner of an empty square.
    const units = claim(/inline SVG in a \*\*(\d+)-unit\*\* box/, "the mark's viewBox", MARK_MD);
    expect(MARK_TSX).toContain(`viewBox="0 0 ${units[1]} ${units[1]}"`);
  });

  it("names_the_two_tokens_the_marks_glow_reads_and_the_values_each_chrome_writes", () => {
    // The document prints both in the non-colour table, which
    // `holds_the_three_values_applyChrome_writes_for_every_row` already compares with
    // `applyChrome`. What is checked here is the other half: that the section arguing the
    // mark names them at all, so a reader who comes to this section is not left to find
    // out from the table that the flat chromes answer zero.
    for (const token of ["--tervin-mark-glow", "--tervin-mark-glow-hover"]) {
      expect(MARK_MD, `the mark's section does not name ${token}`).toContain(token);
    }
    expect(MARK_MD).toMatch(/`0\.9` under Glow, `0` under the flat chromes/);
  });

  it("records_a_rendering_command_for_the_icons_that_names_the_tool_and_the_size", () => {
    // The icons are regenerated by hand, so the command is the whole of what makes that
    // repeatable. It is checked for the three things a reader needs and cannot guess: the
    // rasteriser, the pixel size, and the tauri command that consumes the result. Whether
    // the command still *works* is not a claim this file can make.
    expect(MARK_MD).toContain("qlmanage -t -s 1024");
    expect(MARK_MD).toContain("pnpm tauri icon");
    expect(MARK_MD, "the mark's section no longer says the tooling is macOS only").toMatch(
      /\*\*macOS only\*\*/,
    );
  });
});

describe("the keyboard table docs/DESIGN.md publishes", () => {
  /** `⌘⇧P` in the document's own notation, as the chord string `keymap.ts` stores. */
  function asChord(printed: string): string {
    const parts: string[] = [];
    let key = printed;
    for (const [glyph, name] of [
      ["⌃", "ctrl"],
      ["⌥", "alt"],
      ["⇧", "shift"],
      ["⌘", "mod"],
    ] as const) {
      if (key.includes(glyph)) {
        parts.push(name);
        key = key.replace(glyph, "");
      }
    }
    // `formatChord` is deliberately not used: it asks `navigator.platform` which
    // modifier glyphs to draw, and this suite runs under node, where the answer is
    // the Windows one. The table is written in macOS notation because macOS is the
    // only platform this project claims.
    return [...parts, key.toLowerCase()].join("+");
  }

  /** The binding a printed chord resolves to, compared the way the product compares. */
  function bindingFor(printed: string) {
    // Through `parseChord` and `sameChord` rather than by string equality, because
    // `mod+shift+p` and `shift+mod+p` are one chord and the product already owns that
    // question. A third comparison written here would be free to disagree with the
    // one `Keymap.resolve` uses, which is the disagreement `sameChord` exists to stop.
    const chord = parseChord(asChord(printed));
    if (!chord) return undefined;
    return DEFAULT_BINDINGS.find((binding) => {
      const theirs = parseChord(binding.keys);
      return theirs !== null && sameChord(chord, theirs);
    });
  }

  const ROWS = [...DESIGN_MD.matchAll(/^\| `([^`]+)` \| ([^|]+?) \|$/gm)]
    .map(([, key, action]) => ({ key: key!, action: action!.trim() }))
    // The type scale is a table too, and its first column is a size.
    .filter((row) => !/^[\d.]+px$/.test(row.key));

  it("offers_no_chord_that_ACTION_STATUS_says_nothing_dispatches", () => {
    expect(ROWS.length, "the keyboard table in docs/DESIGN.md is unreadable").toBeGreaterThan(3);

    const dead = ROWS.flatMap((row) => {
      const binding = bindingFor(row.key);
      if (!binding) return [`${row.key} (${row.action}) is bound to nothing at all`];
      const status = ACTION_STATUS[binding.id];
      return status?.where === "none" ? [`${row.key} → ${binding.id}: ${status.reason}`] : [];
    });

    expect(
      dead,
      `docs/DESIGN.md's shortcut table offers a chord that reaches no handler. It ` +
        `printed ⌘⇧A for Approve and ⇧⇥ for Cycle agent mode until spec 20.15, both ` +
        `of them where: "none" — a shortcut table in the authoritative design ` +
        `document is the first place an implementer looks for what the product does.`,
    ).toEqual([]);
  });

  it("names_the_action_each_chord_is_actually_bound_to", () => {
    // A chord that dispatches something other than what the row says is the same
    // defect one level down, and it is the one a rename produces silently.
    const mismatched = ROWS.flatMap((row) => {
      const binding = bindingFor(row.key);
      if (!binding) return [];
      // The document's label is shorter than the binding's — "Context inspector"
      // against "Toggle context inspector", "Agent profile" against "Switch agent
      // profile" — so what is asserted is that the row's words are all in the
      // binding's label, which is the difference between abbreviating an action and
      // describing a different one. ⌘. read "Stop a thread" against "Interrupt the
      // current turn", and stopping a Thread is a thing this chord does not do.
      const words = row.action.toLowerCase().split(/\s+/);
      const label = binding.label.toLowerCase();
      return words.every((word) => label.includes(word))
        ? []
        : [`${row.key}: document says "${row.action}", ${binding.id} is "${binding.label}"`];
    });

    expect(
      mismatched,
      `A chord in docs/DESIGN.md's table dispatches an action the row does not ` +
        `describe. The binding is the authority; the row is what somebody reads.`,
    ).toEqual([]);
  });
});

describe("the prose budgets docs/DESIGN.md publishes", () => {
  /** The measure a `base.css` rule caps its text at, in `ch`. */
  function measure(selector: string): number {
    const width = /^(\d+)ch$/.exec(ruleProperty(selector, "max-width"));
    if (!width) throw new Error(`${selector} no longer caps a measure in ch`);
    return Number(width[1]);
  }

  it("states_both_budgets_at_the_measures_the_elements_are_drawn_in", () => {
    // Copy is the one section of this document that had no machine-checked number in it
    // until the budgets landed, and a budget is exactly the kind of number that ages
    // badly: it is quoted in review, it is never re-derived, and the interface it governs
    // moves. Both halves are checked — the measure against the stylesheet, and the
    // character count against the arithmetic the document itself publishes.
    const surface = claim(
      /`\.surface-line` caps at \*\*(\d+)ch\*\*, and a line may run to two of them — \*\*(\d+) characters\*\*/,
      "the surface-line budget",
    );
    expect(Number(surface[1])).toBe(measure("\\.surface-line"));
    expect(Number(surface[2])).toBe(Number(surface[1]) * 2);

    const clause = claim(
      /caps its clause at \*\*(\d+)ch\*\*, and it may run to three — \*\*(\d+) characters\*\*/,
      "the settings-clause budget",
    );
    // Read from the component rather than from the stylesheet: the clause's measure is an
    // inline `maxWidth` on `SettingRow`, which is the row whose type already says "One
    // clause", so it is the declaration this budget follows.
    // `surfaces/settings/controls.tsx` since phase 2c, where it was
    // `components/SettingsPanel.tsx` until 2c's retirement task deleted that file.
    const panel = readFileSync(
      join(REPO, "ui", "src", "surfaces", "settings", "controls.tsx"),
      "utf8",
    );
    const row = panel.indexOf("export function SettingRow(");
    if (row < 0) throw new Error("controls.tsx no longer declares SettingRow");
    const width = claim(/maxWidth:\s*"(\d+)ch"/, "SettingRow's measure", panel.slice(row));

    expect(Number(clause[1])).toBe(Number(width[1]));
    expect(Number(clause[2])).toBe(Number(clause[1]) * 3);
  });

  it("publishes_the_two_numbers_prose_test_ts_actually_enforces", () => {
    // The document is where a number is read and `prose.test.ts` is where it bites, so a
    // budget stated in one and not held in the other is the failure this whole file was
    // written for: somebody builds to the document, the document is wrong, and nothing
    // anywhere fails. Read as text rather than imported, because importing a test file
    // from a test file runs its suites twice.
    const test = readFileSync(join(DESIGN_DIR, "prose.test.ts"), "utf8");
    const surfaceHeld = claim(/const SURFACE_LINE_BUDGET = (\d+);/, "the surface budget in prose.test.ts", test);
    const clauseHeld = claim(/const CLAUSE_BUDGET = (\d+);/, "the clause budget in prose.test.ts", test);

    const surfaceSaid = claim(/a line may run to two of them — \*\*(\d+) characters\*\*/, "the surface budget");
    const clauseSaid = claim(/it may run to three — \*\*(\d+) characters\*\*/, "the clause budget");

    expect(Number(surfaceSaid[1])).toBe(Number(surfaceHeld[1]));
    expect(Number(clauseSaid[1])).toBe(Number(clauseHeld[1]));
  });

  it("says_that_neither_budget_is_a_blanket_cap", () => {
    // The sentence that stops the rule being read as a cap, and it is the half a summary
    // would drop. Without it the document licenses cutting the approval sheet's facts to
    // fit a number, which is the honesty rule failing by way of the design authority.
    expect(
      /Neither is a blanket cap, and a blanket cap would make the honesty rule fail\s+the build/.test(
        DESIGN_MD,
      ),
      "docs/DESIGN.md publishes a prose budget without the sentence saying it is not a " +
        "blanket cap. A number in this document is read as a rule, and this one has " +
        "exemptions that the honesty rule requires: name them, or do not publish the " +
        "number.",
    ).toBe(true);
  });
});

describe("the reference pointer", () => {
  it("sends_nobody_to_the_superseded_build_directory_that_no_longer_exists", () => {
    // Two rules stood here: one holding the pointer paragraph to naming the v2 build and
    // calling it superseded, and one recording that the v3 build was absent. Both existed
    // because a pointer that resolves can still lead an implementer to dark-first chrome
    // with the well painted the same colour as the panel — a defect invisible to a link
    // check. `docs/reference/` is gone, so the honest guard is the opposite one: the
    // document must not send anybody to a directory that is not there.
    //
    // **The name is what this holds and not what it used to claim.** It read
    // `points_at_no_mockup_at_all_now_that_none_ships`, which was a claim about the whole
    // repository that this test never made and that the tree contradicts: two design files
    // ship, under `docs/superpowers/specs/assets/claude-design/`, and they are the pixel
    // authority the document now names. The absence checked here is one directory's.
    expect(existsSync(join(DOCS, "reference"))).toBe(false);
    expect(
      DESIGN_MD,
      `docs/DESIGN.md points at docs/reference/, which is not in the tree. If a reference ` +
        `build is being brought back, say which build it is and what about it is ` +
        `superseded — a pointer that only resolves is what this rule replaced.`,
    ).not.toContain("docs/reference/");
  });

  it("does_not_call_the_system_dark_first", () => {
    // Not the string — the document discusses the phrase — but the claim. Every
    // occurrence has to be a denial, which is what the sentence spec 20.15 replaced
    // was not: "It is dark-first, dense, quiet and keyboard-driven."
    const asserted = [...DESIGN_MD.matchAll(/dark-first/g)]
      .map((match) => DESIGN_MD.slice(Math.max(0, match.index - 4), match.index))
      .filter((before) => !before.endsWith("not "));

    expect(
      asserted,
      `docs/DESIGN.md calls itself dark-first. Three chromes ship and one of them is ` +
        `light; a rule written for a dark page is a rule that has to be argued again ` +
        `for a light one, and every value re-picked in spec 20 was re-picked for that.`,
    ).toEqual([]);
  });

  it("is_the_document_CLAUDE_md_routes_interface_work_through", () => {
    // The doc-chain half of the same defect. Every agent working here reads CLAUDE.md
    // first, so a pointer that names the mockup, or that names no design system at
    // all, is what decides which of two disagreeing authorities gets built to.
    expect(CLAUDE_MD).toContain("docs/DESIGN.md");
    expect(CLAUDE_MD).toContain("Paper Chrome");
    // It used to require a warning against building to `docs/reference/`, which held a
    // superseded mockup an agent could find first and build dark-first chrome from. That
    // directory is gone, so the warning would be a pointer to nothing — and the rule
    // becomes the one that matters now: CLAUDE.md must not send anybody there either.
    expect(
      CLAUDE_MD,
      `CLAUDE.md points at docs/reference/, which is not in the tree.`,
    ).not.toContain("docs/reference/");
  });
});
