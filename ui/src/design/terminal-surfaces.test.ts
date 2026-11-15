/**
 * The geometry of zone 3, read out of the stylesheet and the sources.
 *
 * Spec 20.10.2 restyles everything around the well: the pane's own bars, the marks
 * stacked on the well's edges, the Block row, the tab strip's rename field and the
 * completion list. Every one of them had drifted the same way — a value that was a
 * decision when it was written, copied to a second call site, and then left behind when
 * the thing it was derived from moved. `9px 18px 11px 15px` on a Block row, `3px` above
 * a 16px line box in four strips, `66px` under a 44px column with an 8px gap after it,
 * `18` on one pane bar and a padding on the other.
 *
 * So the claims here are arithmetic rather than taste, and they are made against the
 * shipped `base.css` with its `var()` chains resolved: a derived value has to equal the
 * thing it is derived from, or the derivation is decoration. Read as text for the reason
 * `well.test.ts` gives — `vitest.config.ts` leaves `css` off, so jsdom applies none and
 * a class-borne padding is invisible to a DOM test. The companion file
 * `components/terminal-surfaces.dom.test.tsx` mounts the surfaces and reads the same
 * rules back through the cascade, which is the half a text scan cannot do.
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { CHROMES, applyChrome } from "./themes";

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE_CSS = readFileSync(join(HERE, "base.css"), "utf8");

/** `base.css` with every comment blanked, so a rule's prose cannot be read as a rule. */
const CSS = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));

/** The six sources this slice restyles. */
const SOURCES = [
  "components/TerminalPane.tsx",
  "components/PaneTree.tsx",
  "components/BlocksPanel.tsx",
  "components/PathComplete.tsx",
  "components/PromptHistory.tsx",
  "App.tsx",
].map((name) => ({
  name,
  text: readFileSync(join(HERE, "..", name), "utf8"),
}));

/**
 * The tab strip alone, out of `App.tsx`.
 *
 * `App.tsx` holds zones 1, 3 and 5, and this slice owns one of them. Scanning the whole
 * file for spacing literals would put the top bar's identity button and the status
 * rail's own values in front of a slice that is not entitled to move them — spec 20.8
 * owns the zones and looked at them there. `TabStrip` is the tab row, which is zone 3's,
 * and the scan below reads exactly that function.
 */
const TAB_STRIP = (() => {
  const app = SOURCES.find((s) => s.name === "App.tsx")!.text;
  // The declaration rather than the call, and without its parameter list: `TabStrip`
  // took an optional `trailing` entry when the Debug surface needed a log tab in this
  // row, so a finder written against `function TabStrip()` was matching a signature
  // rather than a function.
  const start = app.indexOf("export function TabStrip(");
  if (start === -1) throw new Error("TabStrip is gone or renamed in App.tsx");
  // Its successor in the file, which is where the function ends. Named rather than
  // brace-matched: a mis-matched brace would silently shorten the scanned region.
  const end = app.indexOf("\nfunction ", start + 1);
  if (end === -1) throw new Error("nothing follows TabStrip in App.tsx");
  return { name: "App.tsx (TabStrip)", text: app.slice(start, end), offset: start };
})();

/** The regions a spacing or radius literal is not allowed to appear in. */
const SCANNED = [...SOURCES.filter((s) => s.name !== "App.tsx"), TAB_STRIP];

/**
 * A rule's left inset in pixels, however it is written.
 *
 * `.block-line` states `padding` and then overrides `padding-left`, because the left
 * side has to subtract the marker border and the other three do not. Reading only the
 * longhand would make this file crash rather than measure the moment somebody deleted
 * it — which is exactly the mutation the alignment claim exists to catch, so the crash
 * would be a failure that diagnoses nothing.
 */
function insetLeft(declarations: Map<string, string>): number {
  const longhand = declarations.get("padding-left");
  if (longhand !== undefined) return px(longhand);
  const shorthand = declarations.get("padding");
  if (shorthand === undefined) throw new Error("the rule declares no padding at all");
  return sides(shorthand).left;
}

/** `name:line` for a match, counted in the whole file even for an excerpt. */
function at(source: { name: string; text: string; offset?: number }, index: number): string {
  const app = SOURCES.find((s) => s.name === "App.tsx")!.text;
  const text = source.offset === undefined ? source.text : app;
  const absolute = (source.offset ?? 0) + index;
  return `${source.name}:${text.slice(0, absolute).split("\n").length}`;
}

/** Every declaration in one rule, by selector, as name → value. */
function rule(selector: string): Map<string, string> {
  const escaped = selector.replace(/[.[\]"^$*+?()|{}\\]/g, "\\$&");
  const found = CSS.match(new RegExp(`(^|[,}])\\s*${escaped}\\s*\\{([^}]*)\\}`, "m"));
  if (found === null) throw new Error(`no rule for ${selector} in base.css`);
  const out = new Map<string, string>();
  for (const line of found[2]!.split(";")) {
    const at = line.indexOf(":");
    if (at === -1) continue;
    out.set(line.slice(0, at).trim(), line.slice(at + 1).trim());
  }
  return out;
}

/** Every custom property declared on `:root`. */
const ROOT = rule(":root");

/**
 * The `--tervin-*` properties every chrome writes at one value, recorded off the shipped
 * `applyChrome`.
 *
 * The radius scale leaves `base.css` in phase 2: `--radius-panel` is
 * `var(--tervin-radius-panel)`, so a chain that stopped at `:root` would throw on the one
 * corner this file measures. Agreement is the condition rather than a convenience: the
 * geometry is global, and a corner the chromes disagreed on would make the rung set below
 * a set only one chrome has. A property they disagree on is absent, so `px` reports it as
 * undeclared rather than taking the first chrome's answer.
 */
const CHROME_ROOT = ((): Map<string, string> => {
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

/**
 * A CSS length in pixels, with `var()` chains followed and `calc()` evaluated.
 *
 * Deliberately narrow: this understands `px`, `+`, `-` and `var()`, which is every
 * expression the rules below are made of, and throws on anything else rather than
 * guessing. A resolver that quietly returned 0 for a form it did not understand would
 * turn every assertion in this file into a comparison of two zeroes.
 */
function px(expression: string): number {
  let text = expression.trim();
  // Chains are shallow here — two links at most — but a bound is cheaper than trusting
  // that, and a cycle in a stylesheet would otherwise hang the run.
  for (let depth = 0; depth < 8 && text.includes("var("); depth++) {
    text = text.replace(/var\(\s*(--[A-Za-z0-9_-]+)\s*(?:,[^)]*)?\)/g, (_, name: string) => {
      const value = ROOT.get(name) ?? CHROME_ROOT.get(name);
      if (value === undefined) {
        throw new Error(`${name} is neither declared on :root nor written by every chrome`);
      }
      return value;
    });
  }
  text = text.replace(/calc\(/g, "(");
  if (!/^[\d\s.()+*/-]|px/.test(text)) throw new Error(`cannot measure "${expression}"`);
  const arithmetic = text.replace(/px/g, "");
  if (/[^\d\s.()+*/-]/.test(arithmetic)) throw new Error(`cannot measure "${expression}"`);
   
  // stylesheet, already narrowed to digits and arithmetic by the guard above.
  const value = Number(new Function(`return (${arithmetic})`)());
  if (!Number.isFinite(value)) throw new Error(`"${expression}" is not a length`);
  return value;
}

/** The four sides of a `padding` or `margin` shorthand, in pixels. */
function sides(shorthand: string): { top: number; right: number; bottom: number; left: number } {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of shorthand.trim()) {
    if (char === "(") depth++;
    if (char === ")") depth--;
    if (/\s/.test(char) && depth === 0) {
      if (current) parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  if (current) parts.push(current);
  const [a, b, c, d] = parts.map(px);
  return {
    top: a!,
    right: b ?? a!,
    bottom: c ?? a!,
    left: d ?? b ?? a!,
  };
}

/**
 * Every corner one `borderRadius:` can put on screen.
 *
 * Usually one: the value written at the call site. The tab strip's is a name — the
 * selected tab's corner depends on which edge of the strip faces the well, and three
 * branches do not fit on the line the scan reads. A name with nothing behind it would
 * walk straight past this scan, so the name is *followed*: the `const` that declares it
 * is found in the same file and every string literal in its initialiser is returned.
 *
 * Deliberately shallow. It resolves one hop and throws if it cannot, rather than
 * returning the name and letting `Number("tabCorner")` be a NaN nobody notices — a scan
 * that silently skips what it cannot read is the failure this whole describe exists to
 * prevent one level up.
 */
function corners(value: string, source: string): string[] {
  if (!/^[A-Za-z_$][\w$]*$/.test(value)) return [value];
  const declaration = source.match(
    new RegExp(`const ${value}\\s*=([\\s\\S]*?);\\n`),
  );
  if (declaration === null) {
    throw new Error(`borderRadius reads ${value}, which is declared nowhere in this file`);
  }
  // Every string in the initialiser that could be a corner, which is every string with a
  // length in it. A branch condition — `position === "bottom"` — is a string in the same
  // expression and is not one of the values the property can take, so a scan that read it
  // as a corner would report `bottom` as a radius off the scale.
  const literals = [...declaration[1]!.matchAll(/"([^"]*)"/g)]
    .map((m) => m[1]!)
    .filter((literal) => /\d|var\(/.test(literal));
  if (literals.length === 0) {
    throw new Error(`${value} holds no corner this scan can read`);
  }
  return literals;
}

describe("the Block row and the lines written under it", () => {
  it("a_block_row_starts_on_the_same_left_edge_as_the_panel_header_above_it", () => {
    // `.block-row` carries a 2px left border — transparent at rest, `--tervin-line` on
    // hover — and a border sits outside the padding box. So the row's content edge is
    // the border plus the padding, and the number that has to match the header is the
    // sum rather than either half. The old `padding-left: 15px` put it at 17 against a
    // header at 13, which is a list indented two pixels from the word naming it.
    const line = rule(".block-line");
    const contentEdge = 2 + insetLeft(line);
    const header = sides(rule(".panel-header").get("padding")!);

    expect(
      contentEdge,
      `A Block's first column starts at ${contentEdge}px and the panel header's label ` +
        `at ${header.left}px. The 2px marker border is outside the padding, so ` +
        `.block-line subtracts it; a plain --sp-6 here puts the list out by two pixels.`,
    ).toBe(header.left);
  });

  it("a_line_written_about_a_block_starts_where_that_blocks_command_starts", () => {
    // Three terms, each read from the rule that declares it rather than from this file.
    // That is the whole point of the token: the note used to carry a copied 26 against a
    // command at 32, and the copy is what nobody could check.
    const rowInset = insetLeft(rule(".block-line"));
    const dot = px(rule(".dot").get("width")!);
    const gap = px(rule(".row").get("gap")!);
    const command = rowInset + dot + gap;

    expect(
      px(ROOT.get("--block-detail-indent")!),
      `--block-detail-indent must equal the row's inset (${rowInset}) plus the status ` +
        `dot (${dot}) plus the gap after it (${gap}). If any of the three moved, this ` +
        `is the assertion that says the indent did not move with it.`,
    ).toBe(command);

    // The note takes the indent directly.
    expect(sides(rule(".block-detail").get("padding")!).left).toBe(command);

    // The explanation puts its *text* there, which for a line with a rule down its side
    // means walking the margin back by the border and the padding after it.
    const explain = rule(".block-explain");
    const explainText =
      sides(explain.get("margin")!).left + 2 + px(explain.get("padding-left")!);
    expect(
      explainText,
      `Guided mode's sentence lands at ${explainText}px and the command it explains at ` +
        `${command}px. Its 2px border is meant to sit in the gutter left of the text, ` +
        `not to push the text right of the command.`,
    ).toBe(command);
  });

  it("the_guided_explanation_rule_has_a_renderer_rather_than_only_a_comment", () => {
    // `.block-explain` was defined in `base.css` and drawn by nothing: `BlocksPanel`
    // wrote a fifth inline geometry and named the class only in a comment. A rule
    // nobody renders is a decision nobody is following, and it is invisible to
    // `tokens.test.ts`, which tracks tokens and not classes.
    const renderers = SOURCES.filter(({ text }) =>
      /className=["'`][^"'`]*\bblock-explain\b/.test(text),
    ).map(({ name }) => name);

    expect(renderers).toEqual(["components/BlocksPanel.tsx"]);
  });
});

describe("the bars on the well's edge", () => {
  it("every_bar_on_the_wells_edge_is_the_one_height_the_stacking_arithmetic_assumes", () => {
    // `BROADCAST_STRIP_H` is TypeScript and `--h-28` is CSS, and the sticky header is
    // positioned by adding the constant up while the bars above it are sized by the
    // rung. Nothing but a test can hold two languages to one number, and the failure it
    // guards against is silent: a rung that moved would leave the header overlapping
    // the mark above it by the difference.
    const height = px(rule(".well-mark").get("height")!);
    const source = SOURCES.find((s) => s.name === "components/TerminalPane.tsx")!.text;
    const declared = source.match(/const BROADCAST_STRIP_H = (\d+)/);

    expect(declared, "BROADCAST_STRIP_H is gone or renamed").not.toBeNull();
    expect(
      Number(declared![1]),
      `.well-mark is ${height}px and TerminalPane offsets its stacked bars by ` +
        `${declared![1]}px. The sticky header is positioned by summing that constant, ` +
        `so a difference here is one strip drawn over another.`,
    ).toBe(height);
    expect(height).toBe(px(ROOT.get("--h-28")!));
  });

  it("the_pane_header_is_the_wells_own_rung_plus_the_hairline_it_rules_itself_off_with", () => {
    // **This claim was `…_and_the_tab_above_it_are_the_two_ends_of_one_shape`, and R3
    // overturned it.** That test asserted `--pane-head-h === --tabstrip-h`, on the
    // argument that the active tab is painted in the well's own fill and the header is
    // the first line inside the well, so a pixel between them puts a step in the side of
    // one shape. Two things ended it: the header is drawn only in a split now, so under a
    // single pane there is nothing for the tab to meet, and the strip took the design's
    // 36 (`Tervin.dc.html:201`) the moment it was free to. The equality was a decision
    // about how two shapes meet, and the two shapes no longer meet.
    //
    // What is left is the header's own arithmetic, and it is checkable rather than
    // asserted: `border-box` is universal in this sheet, so a 29px band with a 1px
    // `border-bottom` is a 28px line over a rule — `--h-28`, which is the rung the four
    // `.well-mark` bars on this same edge take and which `BROADCAST_STRIP_H` is in
    // TypeScript one test above.
    const header = px(rule(".pane-head").get("height")!);
    expect(header).toBe(px(ROOT.get("--pane-head-h")!));

    const hairline = rule(".pane-head").get("border-bottom")!;
    expect(hairline, "the pane header no longer rules itself off").toContain("1px");
    expect(
      header - 1,
      `The pane header is ${header}px and is meant to be --h-28 plus the hairline it ` +
        `draws under itself. Either the rung moved, or the band stopped being a line ` +
        `with a rule under it and is now a number nobody chose.`,
    ).toBe(px(ROOT.get("--h-28")!));

    // And the TypeScript half. `TerminalPane` sizes the band by this constant, the same
    // arithmetic `BROADCAST_STRIP_H` is in one test above — so a rung that moved here
    // without moving there would leave the header a pixel off the bars that stack under
    // it.
    const source = SOURCES.find((s) => s.name === "components/TerminalPane.tsx")!.text;
    const declared = source.match(/const PANE_HEAD_H = (\d+)/);
    expect(declared, "PANE_HEAD_H is gone or renamed").not.toBeNull();
    expect(Number(declared![1])).toBe(header);
  });

  it("the_pane_header_is_drawn_out_of_the_pane_tree_rather_than_on_every_pane", () => {
    // R3 in the source, beside the number the test above reads. The band answers "which
    // of these is pane 2", so it is drawn when there is more than one of these and not
    // otherwise — and `listPanes` over the *tab's own tree* is what makes a zoomed pane
    // keep it, because a zoom hides the siblings without removing them.
    //
    // Asserted as text rather than through the DOM because this file is the text half of
    // the pair; `app.panehead.dom.test.tsx` mounts the surface and reads the band back
    // under one pane, under two and under a zoom. What a text scan adds is that the
    // condition is the tree's length and not some second derivation of "am I alone" that
    // a zoom or a pane mid-move would answer differently.
    const source = SOURCES.find((s) => s.name === "components/TerminalPane.tsx")!.text;
    expect(
      /listPanes\(tab\.root\)\.length > 1/.test(source),
      `The pane header's condition is no longer the length of the tab's pane tree. If ` +
        `it moved, move this with it; if it went, a single pane is drawing 29px of band ` +
        `the design does not draw.`,
    ).toBe(true);
  });

  it("no_bar_on_the_well_assembles_its_height_out_of_a_padding_and_a_line_height", () => {
    // The four marks each wrote `padding: 3px var(--sp-3)` and `line-height: 16px`,
    // which is 22 by accumulation. Both literals are off every scale this sheet
    // defines, and neither is a number anyone chose — the rung is.
    const offending: string[] = [];
    for (const { name, text } of SOURCES) {
      for (const found of text.matchAll(/padding: "3px |lineHeight: "16px"/g)) {
        const line = text.slice(0, found.index!).split("\n").length;
        offending.push(`${name}:${line}`);
      }
    }

    expect(
      offending,
      `A bar in the well is building its height out of a padding and a line box. ` +
        `.well-mark is --h-28 and centres its line; that is the rung, and 3 + 16 + 3 ` +
        `is the same number by accident.`,
    ).toEqual([]);
    expect(rule(".well-mark").get("align-items")).toBe("center");
  });

  it("no_bar_on_the_well_makes_a_second_colour_out_of_an_opacity", () => {
    // Two of them did. The sticky header's `$` was `--tervin-well-ink` at 0.6 and the
    // vi-mode legend was `--tervin-well-ink-2` at 0.75, both reaching for a quieter
    // register the well interior already has a token for.
    //
    // This is a contrast claim rather than a tidiness one. `design/well.test.ts` holds
    // `--tervin-well-ink-2` above a floor measured against `--tervin-well-raised` at
    // full strength; three quarters of that colour is a value nothing has measured and
    // that no test can find, because the opacity is on the element and the token is in
    // the sheet.
    const pane = SOURCES.find((s) => s.name === "components/TerminalPane.tsx")!.text;
    const opacities: string[] = [];
    for (const found of pane.matchAll(/opacity: (0\.\d+)/g)) {
      opacities.push(`${at({ name: "TerminalPane.tsx", text: pane }, found.index!)} ${found[1]}`);
    }

    expect(
      opacities,
      `A bar in the well is dimming a token instead of naming a quieter one. The well ` +
        `interior has --tervin-well-ink and --tervin-well-ink-2, and .well-strip .meta ` +
        `is how the second one is reached.`,
    ).toEqual([]);
  });

  it("the_bars_that_sit_on_the_grid_take_the_grids_own_face", () => {
    // `--tervin-font-mono` is the pane's terminal font, published per pane by
    // `TerminalPane`. `--font-mono` is the workspace one. A bar drawn over the grid has
    // to follow the grid, and on a pane with a terminal profile of its own those two
    // are different values — which is the case the alias could not reach while it was
    // only ever declared on `:root`.
    expect(rule(".well-mark").get("font-family")).toBe("var(--tervin-font-mono, monospace)");
    expect(rule(".well-mark").get("font-size")).toBe("var(--text-meta)");

    const pane = SOURCES.find((s) => s.name === "components/TerminalPane.tsx")!.text;
    expect(
      pane,
      `TerminalPane no longer publishes the pane's own face. Without it the bars fall ` +
        `back to the workspace font and a pane with a profile font draws its sticky ` +
        `header in one face above the same command in another.`,
    ).toContain('"--tervin-font-mono": fontFamily');
  });
});

describe("the pane's own chrome", () => {
  it("the_two_bars_framing_a_pane_name_one_fill_between_them", () => {
    // The remote label and the exit notice are the two bars in a pane's box, and they
    // painted `--tervin-raised` and `--tervin-panel`. Under Paper that is `#EDE9E0` on
    // one edge and `#F8F6F1` on the other: two greys where the box has one. The
    // measurement that they were genuinely different colours is in the DOM companion,
    // which has the chrome tables; this is the claim that neither call site paints at
    // all any more.
    const tree = SOURCES.find((s) => s.name === "components/PaneTree.tsx")!.text;
    const fills = [...tree.matchAll(/background: "var\((--[a-z-]+)\)"/g)].map((m) => m[1]!);

    expect(
      fills,
      `PaneTree paints a background. The two bars are .pane-bar, which owns the fill; ` +
        `the one background left here is the inactive-pane dim layer, which is the ` +
        `well's own colour and not a surface.`,
    ).toEqual(["--tervin-well"]);
    expect(rule(".pane-bar").get("background")).toBe("var(--tervin-raised)");
  });

  it("a_pane_bar_holds_one_rung_and_still_grows_for_a_sentence_that_wraps", () => {
    const bar = rule(".pane-bar");
    // `min-height` and not `height`: "Process exited. ⌘W closes this pane." wraps in a
    // pane narrow enough, and a fixed rung would clip the second line rather than
    // showing it.
    expect(bar.has("height")).toBe(false);
    expect(px(bar.get("min-height")!)).toBe(px(ROOT.get("--h-20")!));
    // The line box fills the rung, so one line is exactly the rung tall and two lines
    // are exactly twice it — the arithmetic a `min-height` needs to stay legible.
    expect(px(bar.get("line-height")!)).toBe(px(ROOT.get("--h-20")!));
  });
});

describe("what the restyled surfaces are no longer allowed to write", () => {
  it("no_terminal_surface_writes_a_spacing_literal_off_the_scale", () => {
    // The scale, read from `:root` rather than listed here, so a rung added or removed
    // moves this test with it.
    const scale = new Set<number>();
    for (const [name, value] of ROOT) {
      if (/^--sp-\d+$/.test(name) || name === "--surface-pad") scale.add(px(value));
    }

    const offending: string[] = [];
    for (const source of SCANNED) {
      // Inline style values only: `padding: "9px 18px 11px 15px"`, `gap: 9`. A bare
      // number in a `width` or a `top` is a position rather than a spacing rung and is
      // not this rule's business.
      for (const found of source.text.matchAll(
        /(?<![A-Za-z])(padding|margin|gap|padding[A-Z][a-z]+|margin[A-Z][a-z]+): "?([^",\n]+)/g,
      )) {
        const value = found[2]!;
        if (value.includes("var(") || value.includes("${")) continue;
        for (const number of value.matchAll(/(?<![\w.])(\d+)(?:px)?(?![\w.%])/g)) {
          const measure = Number(number[1]);
          if (measure === 0 || scale.has(measure)) continue;
          offending.push(`${at(source, found.index!)} ${found[1]}: ${value.trim()}`);
        }
      }
    }

    expect(
      offending,
      `A terminal surface writes a spacing value that is on no rung. The scale is ` +
        `${[...scale].sort((a, b) => a - b).join(", ")}; if a surface needs a value ` +
        `outside it, the value is a named layout constant with its reasoning, the way ` +
        `--block-detail-indent and --surface-pad are.`,
    ).toEqual([]);
  });

  it("the_completion_list_takes_a_row_geometry_the_stylesheet_defines", () => {
    // `.palette-row` is written out in `base.css` with the argument for exactly this
    // control: a block of candidates under a query, one of which is always current, so
    // the mark is the fill and a 2px accent border has nothing left to add.
    // `PathComplete` drew a fourth geometry inline — the fill *and* the border, which
    // is the palette's answer and the panel list's answer at once.
    const complete = SOURCES.find((s) => s.name === "components/PathComplete.tsx")!.text;

    expect(complete).toContain('className="palette-row"');
    expect(
      [...complete.matchAll(/background:|borderLeft:/g)].length,
      `PathComplete is painting its own row. Selection in this control is .palette-row's ` +
        `fill; a row that draws both a fill and an accent border is two answers to one ` +
        `question.`,
    ).toBe(0);
  });

  it("no_restyled_surface_writes_a_corner_off_the_radius_scale", () => {
    // The tab strip's rename field wrote `borderRadius: 2`, a rung this product does
    // not have, and it was overriding `input`'s own corner to get there.
    const rungs = new Set<number>();
    for (const [name, value] of ROOT) {
      if (name.startsWith("--radius-")) rungs.add(px(value));
    }

    const offending: string[] = [];
    for (const source of SCANNED) {
      for (const found of source.text.matchAll(/borderRadius: "?([^",\n]+)/g)) {
        const value = found[1]!.trim();
        for (const corner of corners(value, source.text)) {
          if (corner.includes("var(")) continue;
          const measure = Number(corner.replace(/px|"/g, ""));
          if (measure === 0 || rungs.has(measure)) continue;
          offending.push(`${at(source, found.index!)} borderRadius: ${corner}`);
        }
      }
    }

    expect(
      offending,
      `A corner is written at a value the radius scale does not carry ` +
        `(${[...rungs].sort((a, b) => a - b).join(", ")}).`,
    ).toEqual([]);
  });

  it("every_bar_drawn_over_the_grid_belongs_to_its_pane_rather_than_to_the_window", () => {
    // `docs/DESIGN.md` refuses a fixed-position element over terminal output, and this
    // slice moved seven of the things the rule applies to. The distinction is not
    // decorative: `absolute` inside `.terminal-surface` means the bar is clipped by the
    // well, moves when the split is dragged, and goes when the pane goes. `fixed` is
    // positioned against the viewport and survives all three, so a pane closing under
    // one leaves it drawn over whatever took its place.
    //
    // Every `.well-strip` and `.pane-bar` call site is checked for the positioning it
    // declares rather than for the absence of a word, because a bar that simply stopped
    // declaring one would inherit `static` and fall out of the pane's stack entirely.
    const pane = SOURCES.find((s) => s.name === "components/TerminalPane.tsx")!.text;
    const bars = [...pane.matchAll(/className="(?:row )?well-strip(?: well-mark)?"/g)];
    // Seven from the slice that moved them, plus the control-mode-ended strip tmux
    // control mode added — a pane-scoped claim like the rest, and positioned like them —
    // plus the two the alternate screen brought: the accent bar saying Block capture has
    // stopped, and the row under it saying what brings it back. Two bars rather than one
    // because they make two claims, and the redesign draws them as two rungs.
    expect(bars.length, "the well's bars have been renamed or removed").toBe(10);
    for (const bar of bars) {
      // The style object opens within a few lines of the class in every one of them.
      const following = pane.slice(bar.index!, bar.index! + 700);
      expect(following, `a bar at ${at({ name: "TerminalPane.tsx", text: pane }, bar.index!)} ` +
        `does not position itself inside the pane`).toContain('position: "absolute"');
    }

    // The one fixed-position element the pane draws, enumerated rather than excluded.
    // The context menu is anchored to the pointer in viewport coordinates and closes on
    // the next click anywhere — it is a transient answer to a click, not chrome standing
    // over the output. A second entry here is a decision somebody makes in this file.
    const fixed: string[] = [];
    for (const source of SCANNED) {
      for (const found of source.text.matchAll(/position: "fixed"/g)) {
        fixed.push(at(source, found.index!));
      }
    }
    expect(fixed.length, `a terminal surface has taken a second fixed position`).toBe(1);
    expect(pane.slice(0, pane.indexOf('position: "fixed"'))).toContain("role=\"menu\"");
  });

  it("the_restyled_surfaces_are_the_files_this_slice_names", () => {
    // A floor under every scan above: a renamed or split component would otherwise turn
    // all of them into walks over a shorter list, silently.
    const present = new Set(readdirSync(join(HERE, "..", "components")));
    for (const { name, text } of SOURCES) {
      const file = name.replace("components/", "");
      expect(name === "App.tsx" || present.has(file), `${name} is gone`).toBe(true);
      expect(text.length).toBeGreaterThan(1000);
    }
    expect(SOURCES.length).toBe(6);
  });
});

/**
 * The Block card, which is the one thing drawn on the well that is not a bar.
 *
 * Every other surface in this file is an element Tervin lays over the grid and positions
 * itself. A card's header is an element **xterm** made, for a decoration, over a row of a
 * real terminal that the user can still select, copy and search. That is what makes the
 * pointer-events claim worth holding here rather than as a detail of the component: the
 * design draws the whole header as one collapse control, and a full-width control on a live
 * prompt row would mean a drag that began there selected nothing.
 *
 * **The card had exactly one control until 2026-09-20 and now has none.** R17 in
 * `.superpowers/sdd/2026-09-19-design-fidelity/rulings.md` deleted the collapse: a
 * decoration cannot take a row's height away, so the chevron's fold was a curtain over rows
 * that kept theirs and reclaimed no space at all. The census below is unchanged in shape and
 * stronger in what it asserts — the answer is the empty list.
 */
describe("the Block card's header, over a row somebody can still select", () => {
  it("takes_the_pointer_nowhere_in_the_row_because_nothing_in_it_is_a_control", () => {
    // The element xterm hands over. `pointer-events: none` on it is what lets a press pass
    // through to the terminal underneath, which is where a selection starts.
    expect(rule(".block-card-header-slot").get("pointer-events")).toBe("none");

    // And nothing inside it takes them back. Asserted over the sheet rather than over the
    // rule above, so a `.block-card-*` rule that quietly took the pointer is a failure here
    // rather than a selection that stops working on the prompt row.
    const takers: string[] = [];
    for (const [, selector, body] of CSS.matchAll(/([^{}]*)\{([^{}]*)\}/g)) {
      const name = selector!.trim();
      if (!name.includes(".block-card")) continue;
      const declared = /(?:^|[;\s])pointer-events:\s*([^;]+)/.exec(body!)?.[1]?.trim();
      if (declared === "auto") takers.push(name);
    }
    expect(
      takers,
      `A rule in the Block card takes the pointer. Nothing in that row may: every element ` +
        `in it is drawn over a live terminal row, and a drag that begins on one has to ` +
        `reach the grid. The collapse chevron was the one exception and R17 deleted it.`,
    ).toEqual([]);
  });

  it("draws_the_accent_bar_where_no_pointer_can_reach_it_either", () => {
    // The element that covers rows rather than sitting on one. `none`, so a selection that
    // runs down a card's body reaches the grid exactly as it does beside the card.
    expect(rule(".block-card-accent-slot").get("pointer-events")).toBe("none");
  });
});
