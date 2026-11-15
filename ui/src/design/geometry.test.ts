/**
 * Spec 20.7's two structural claims: there is one scrim and there is one shadow.
 *
 * `token-values.test.ts` reads the values out of `base.css` and asserts what each name
 * carries. That is necessary and it is not enough here, because both of these were
 * already single values in the stylesheet and the product ignored them: thirteen
 * dialogs mixed their own scrim inline, at three different opacities, and no one of
 * them was wrong on its own. A value can only be "the one value" if nothing else is
 * drawing the same thing beside it, and that is a claim about the call sites rather
 * than about the token — so this file scans them.
 *
 * The scrim's opacity was the smaller half of the bug. Every one of the thirteen was
 * `color-mix(in srgb, var(--tervin-bg) N%, transparent)`, which derives the wash from
 * the *chrome*; under a light chrome the page is nearly white, so all thirteen would have
 * laid a light film over the app and brightened the thing a scrim exists to push back.
 * That failure is not visible in any single call site and it is not visible in the token
 * either, which is why the third test below measures it: each chrome's scrim is compared
 * against every colour that chrome writes and has to be no lighter than any of them.
 *
 * The scrim is a chrome token since phase 2 and that measurement is what makes the change
 * safe rather than a repeat of the bug. A wash *derived* from the page follows the page; a
 * wash the chrome *states* is a value this file can hold to the same claim the literal
 * made, one chrome at a time, and a chrome that stated a light one fails here by name.
 *
 * What this cannot say. Nothing here renders: jsdom performs no layout and does not
 * resolve `var()`, so "the overlay's corner is 10 device-independent pixels" and "the
 * scrim covers the window" are both a screenshot's job, and spec 22 owns them. These
 * are claims about which declaration each surface reaches for.
 *
 * Node rather than jsdom, which costs one thing and is worth it. `chrome.test.ts`
 * measures the chromes through `applyChrome` onto a real element, so that whatever
 * that function writes is what gets checked; here the tokens are read off the objects
 * instead. Under jsdom `new URL("./", import.meta.url)` misresolves and this file
 * cannot find the stylesheet or the sources it exists to read. The coverage that buys
 * `chrome.test.ts` — a property `applyChrome` writes from outside the token set — is
 * that file's claim already, and it is asserted there for every chrome.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { REDESIGN_SHEETS, isRedrawn } from "./redrawn";
import { CHROMES } from "./themes";
import { relativeLuminance } from "./contrast";
import { LIVE_STATE_SELECTORS, withoutNegations } from "./live";

const DESIGN = new URL("./", import.meta.url).pathname;
const SRC = join(DESIGN, "..");
const BASE_CSS = readFileSync(join(DESIGN, "base.css"), "utf8");

/**
 * Every stylesheet the shape rule below applies to: all of them but the component library.
 *
 * The rule read `base.css` alone, so `components/launch.css`, `surfaces/board/board.css`,
 * `surfaces/history/history.css` and `surfaces/terminal/terminal.css` could cast anything
 * they liked. `chrome.test.ts` catches a glow *token* in those sheets and this catches a
 * shape, and neither caught the other's blind spot: a literal `rgba()` bloom on an idle
 * element was matched by nothing at all.
 *
 * `design/glow/glow.css` is excluded and is not a hole. It is the component library, it
 * draws elevation rungs 1 and 2 on purpose, and
 * `names_every_glow_rule_that_raises_a_surface_and_the_rung_it_raises_it_to` enumerates
 * every raised rule in it by name and rung — a stricter claim than this one, not a weaker.
 */
function sheetsFor(dir: string, prefix = ""): Array<{ name: string; text: string }> {
  const out: Array<{ name: string; text: string }> = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const label = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) out.push(...sheetsFor(join(dir, entry.name), label));
    else if (entry.name.endsWith(".css")) {
      out.push({ name: label, text: readFileSync(join(dir, entry.name), "utf8") });
    }
  }
  return out;
}

const SHAPE_SHEETS = sheetsFor(SRC)
  .filter((s) => s.name !== "design/glow/glow.css")
  // The two sheets spec 048 added for Tailwind are not `base.css`'s to hold; see `redrawn.ts`.
  .filter((s) => !REDESIGN_SHEETS.includes(s.name));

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

/** `file:line` for each index into a file's text, so a failure names where to look. */
function at(name: string, text: string, index: number): string {
  return `${name}:${text.slice(0, index).split("\n").length}`;
}

/**
 * The opening tag containing `index`, as source.
 *
 * Brace depth rather than the first `>`, because a JSX attribute holds arbitrary
 * expressions: `onClick={() => s.setPalette(false)}` contains both a `>` and a `}`
 * that would end the tag early under a naive scan.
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
  throw new Error("unterminated JSX tag");
}

describe("the one scrim", () => {
  it("every_modal_dialog_wears_the_shared_scrim", () => {
    // `aria-modal="true"` is the element's own claim to be a modal, which makes it the
    // right thing to enumerate: a dialog that says so to a screen reader and then
    // paints its own backdrop is exactly the drift this slice removed. Nineteen of them
    // today, and the count is not asserted — a new dialog should not have to edit this
    // file, it should have to wear the class.
    //
    // **One file puts the role on the card and the scrim on its parent, and it is named
    // here rather than let through by a looser pattern.** Every legacy dialog in this
    // product writes `role="dialog"` on the scrim element itself, so the attribute and the
    // class are on one tag. `design/glow/Modal.tsx` does not: a backdrop is not part of the
    // dialog, and the ring `lib/focustrap.ts` builds from the element carrying the role is
    // the card's contents rather than the whole window's wash. It still draws the shared
    // scrim, which is the thing this test is actually about, and the assertion under the
    // loop is what says so: an exemption for a file that stopped drawing one would be an
    // exemption for a file drawing its own backdrop.
    const CARD_CARRIES_THE_ROLE = "design/glow/Modal.tsx";
    // The redrawn dialogs are spec 048's: Base UI's `DialogContent` is the card and the
    // backdrop is `components/ui/dialog.tsx`'s overlay, which is the theme's one `--scrim`.
    // The old class is the old chrome's scrim, so a redrawn dialog wearing it would be the
    // drift; the assertion after the loop holds that the overlay reads the token.
    const REDRAWN = "components/ui/";
    const offenders: string[] = [];
    for (const { name, text } of SOURCES) {
      if (name === CARD_CARRIES_THE_ROLE) continue;
      // A file spec 048 has redrawn holds the rule in `tailwind-usage.test.ts`, and its
      // scrim is `bg-scrim`, the same token the shared overlay reads.
      if (isRedrawn(name)) continue;
      if (name.startsWith(REDRAWN) && text.includes("<DialogContent")) continue;
      // JSX only, which is `.tsx`. A `.ts` file cannot draw a dialog, so a match in one
      // is the attribute being *talked about* rather than written: `lib/focustrap.ts`
      // holds the selector that finds every modal dialog on screen, and `openingTag`
      // read the nearest earlier `<` in its prose and called the result a tag with no
      // scrim on it. Narrowing by extension rather than by blanking comments, because
      // the second match was in a CSS selector in real code, not in a comment.
      if (!name.endsWith(".tsx")) continue;
      for (const found of text.matchAll(/aria-modal="true"/g)) {
        const tag = openingTag(text, found.index!);
        if (!/className=(["'])[^"']*\boverlay-scrim\b[^"']*\1/.test(tag)) {
          offenders.push(at(name, text, found.index!));
        }
      }
    }

    expect(
      offenders,
      `A modal dialog does not carry .overlay-scrim, so it is either drawing its own ` +
        `backdrop or has none. One scrim at one value is the rule; a dialog that needs ` +
        `to sit above another sets zIndex inline, which is what the class leaves open.`,
    ).toEqual([]);

    // The exempt file's own half of the claim, so the exemption cannot outlive the
    // structure it was written for: the Glow modal draws the shared scrim and the card is
    // the first thing inside it.
    const modal = SOURCES.find((source) => source.name === CARD_CARRIES_THE_ROLE);
    expect(modal, `${CARD_CARRIES_THE_ROLE} is exempt above and is not in the tree`).toBeTruthy();
    expect(modal!.text, `${CARD_CARRIES_THE_ROLE} no longer draws the shared scrim`).toContain(
      'className="overlay-scrim"',
    );
    const overlay = SOURCES.find((source) => source.name === "components/ui/dialog.tsx");
    expect(overlay!.text, "the redrawn dialog's backdrop is not the theme's scrim").toMatch(/\bbg-scrim\b/);
  });

  it("no_surface_mixes_a_scrim_out_of_a_chrome_colour", () => {
    // The exact recipe all thirteen used. Kept as its own assertion rather than folded
    // into the one above, because the two fail for different reasons: that one catches
    // a dialog that forgot the class, and this one catches the specific thing somebody
    // reaches for when they want "a bit darker than the app" — which under a light
    // chrome is a bit *lighter* than the app.
    const offenders: string[] = [];
    for (const { name, text } of SOURCES) {
      for (const found of text.matchAll(/color-mix\([^)]*var\(--tervin-bg\)/g)) {
        offenders.push(at(name, text, found.index!));
      }
    }

    expect(
      offenders,
      `A surface is deriving a colour from --tervin-bg with color-mix. That is the ` +
        `chrome, and the chromes sit on both sides of mid-grey, so whatever this is ` +
        `meant to do it does the opposite of under at least one of them.`,
    ).toEqual([]);
  });

  it("the_scrim_darkens_the_app_under_every_chrome", () => {
    // The measurement, and it is the reason a scrim may be a token at all. Each chrome's
    // ink has to be no lighter than anything that chrome paints, or the wash lifts the
    // surface it covers instead of pushing it back, which is what a `--bg`-derived scrim
    // did under a light chrome.
    //
    // **This used to read the literal out of `.overlay-scrim` and refuse a token
    // outright**, on the argument that a scrim naming a token is a scrim that moves with
    // the chrome. That argument was about a value *derived* from what the chrome paints;
    // `--tervin-scrim` is a near-black each chrome states, and the check below is what
    // makes the difference real rather than asserted: a chrome that stated a scrim
    // lighter than its own well fails here by name. What the rule reads is checked in
    // `token-values.test.ts`, so a rule that stopped reading the token fails there.
    const reads = /\.overlay-scrim\s*\{[^}]*background:\s*([^;]+);/.exec(BASE_CSS);
    expect(reads?.[1]?.trim(), ".overlay-scrim does not read the chrome's scrim").toBe(
      "var(--tervin-scrim)",
    );

    for (const chrome of CHROMES) {
      const channels = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)$/.exec(
        chrome.tokens.scrim.replace(/\s+/g, " ").trim(),
      );
      expect(
        channels,
        `${chrome.id}'s scrim is "${chrome.tokens.scrim}", which is not a plain rgba() ` +
          `literal, so its ink cannot be measured against what the chrome paints.`,
      ).toBeTruthy();

      const [r, g, b] = [channels![1]!, channels![2]!, channels![3]!].map(Number);
      const hex = `#${[r, g, b].map((v) => v!.toString(16).padStart(2, "0")).join("")}`;
      const ink = relativeLuminance(hex);

      // The three well tokens are measured separately below, by a bound rather than by
      // this comparison, and the exception is real rather than convenient: Glow's scrim
      // ink sits one step above its alt-screen well, which is a shift of two levels out of
      // 255 and is what the bound is for. Every other surface any chrome paints is lighter
      // than that chrome's ink, which is the claim a `--bg`-derived scrim broke.
      const measured = Object.entries(chrome.tokens).filter(
        ([name, value]) =>
          /^#[0-9a-fA-F]{6}$/.test(value) &&
          name !== "well" &&
          name !== "wellLine" &&
          name !== "wellAlt",
      );
      // A chrome whose values stopped being hex would make the loop below vacuous, and
      // an empty loop is how a measurement quietly stops measuring. `chrome.test.ts`
      // asserts which of them are colours; this only has to notice that some arrived.
      expect(measured.length, `${chrome.id} exposes no hex tokens to measure`).toBeGreaterThan(15);

      for (const [name, value] of measured) {
        expect(
          ink,
          `${chrome.id}'s ${name} (${value}) is darker than its scrim (${hex}), so the ` +
            `scrim lightens it rather than dimming it.`,
        ).toBeLessThanOrEqual(relativeLuminance(value));
      }

      // And it has to be a wash rather than a blackout: what sits behind a Tervin dialog
      // is usually the terminal output the dialog is asking a question about.
      const alpha = Number(channels![4]);
      expect(alpha, `${chrome.id}'s scrim is ${alpha} opaque`).toBeGreaterThan(0.3);
      expect(alpha, `${chrome.id}'s scrim is ${alpha} opaque`).toBeLessThan(0.6);
    }
  });

  it("never_lightens_any_chromes_well_by_more_than_the_display_can_resolve", () => {
    // The case the test above cannot reach, stated as a measurement rather than excluded.
    // A dialog opened over a full-bleed terminal must not *lighten* the thing it exists to
    // push back, and the well is where that is closest to happening under every chrome:
    // the well is the darkest thing on screen, so it is the surface a near-black wash has
    // the least room over.
    //
    // **This block has recorded a small failure of that, then none, and now one again.**
    // The flat chromes' ink was once one step above Graphite's well; both their wells are
    // above it now and the lift comes back negative. Glow's scrim is `rgb(6,6,9)` and its
    // alt-screen well is `#050506`, so a scrim over `vim` under Glow composites two levels
    // *lighter* on the blue channel. Two out of 255 is under the bound and is why the
    // bound is three rather than zero: what it guards is the direction and the size, not
    // the sign of a rounding.
    //
    // Per chrome rather than one ink for all of them, which is the change: each chrome
    // states its own scrim, so each is measured against its own wells and a chrome cannot
    // be excused by a neighbour's headroom.
    for (const chrome of CHROMES) {
      const declared = /^rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)$/.exec(
        chrome.tokens.scrim.replace(/\s+/g, " ").trim(),
      )!;
      const ink = [Number(declared[1]), Number(declared[2]), Number(declared[3])];
      const alpha = Number(declared[4]);

      // All three well tokens, because any of them can be under a dialog: an approval
      // sheet can open over a pane running `vim`, and the well beneath it is the
      // alt-screen one. `wellLine` is here because the test above excuses it to this one.
      for (const well of [chrome.tokens.well, chrome.tokens.wellAlt, chrome.tokens.wellLine]) {
        const channels = [1, 3, 5].map((i) => parseInt(well.slice(i, i + 2), 16));
        const lift = channels.map((c, i) => Math.round(c + alpha * (ink[i]! - c)) - c);
        expect(
          Math.max(...lift),
          `${chrome.id}'s scrim shifts its well (${well}) by ${Math.max(...lift)}/255. A ` +
            `scrim that visibly lightens the terminal it covers is not a scrim.`,
        ).toBeLessThanOrEqual(3);
      }
    }
  });
});

describe("the one shadow", () => {
  it("elevation_is_three_tokens_and_only_an_overlay_carries_one_of_them", () => {
    // Every `box-shadow` the stylesheet declares, with the comments taken out first so
    // the prose about shadows is not read as one. Two shapes are allowed and they are
    // different things: `--shadow-overlay` is elevation, and an `inset` is a line drawn
    // with the shadow property because a border would have changed the box — the bell's
    // ring, which xterm would have read as a resize.
    //
    // **A chrome declares three elevation rungs and this stylesheet reads one.**
    // `--shadow-overlay` is `var(--tervin-elevation-3)`, the modal rung. Rungs 1 and 2 have
    // readers now and they are all in `design/glow/glow.css`, which is why the test below
    // exists and why `tokens.test.ts` no longer carries either as unread. So the claim here
    // is unchanged in force and narrower in wording: the *stylesheet* raises one thing, and
    // a rule that reached for another rung directly would fail the loop below rather than
    // pass because the vocabulary grew.
    const chrome = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
    // Kept with its selector and its sheet, because the shapes below are legal only under
    // one kind of selector and the message has to say which file to look in.
    const rules = SHAPE_SHEETS.flatMap((sheet) =>
      [
        ...sheet.text
          .replace(/\/\*[\s\S]*?\*\//g, "")
          .matchAll(/([^{}]+)\{([^}]*?)box-shadow:\s*([^;]+);/g),
      ].map((m) => ({
        sheet: sheet.name,
        selector: m[1]!.replace(/\s+/g, " ").trim(),
        value: m[3]!.replace(/\s+/g, " ").trim(),
      })),
    );

    // The corpus by name, so the scope of this rule is a claim rather than a side effect
    // of where the walker was pointed. `chrome.test.ts` pins the same list plus the
    // component library, and the two are meant to read the same tree.
    expect([...new Set(SHAPE_SHEETS.map((s) => s.name))].sort()).toEqual([
      "design/base.css",
      "design/fonts.css",
      "design/legacy.css",
      "surfaces/terminal/terminal.css",
    ]);
    expect(rules.length, "no stylesheet declares a box-shadow at all").toBeGreaterThan(0);
    for (const { sheet, selector, value } of rules) {
      // The third shape, and it is not an elevation: **a state bloom.** A Block's card
      // glows while its command runs, which DESIGN.md's *gradient and glow encode state
      // and focus only* permits and this test used to forbid by reading every `box-shadow`
      // as a claim about height. A bloom is not height: it has no offset, it is the
      // state's own colour, and it is drawn on something live. All three of those are
      // checked, because any one of them alone would license an ambient glow — which is
      // the instant reject the narrower reading was reaching for.
      //
      // A bloom is spelled two ways and both are here: composed inline with `color-mix`,
      // which is what a well colour at an alpha looks like, or taken whole from a
      // `--tervin-glow-*` token. Matching only the token was the gap that let a literal
      // through; matching only the shape would have refused the token the design uses.
      const live = LIVE_STATE_SELECTORS.some((state) =>
        withoutNegations(selector).includes(state),
      );
      const bloom =
        live &&
        (/^0 0 \d+px color-mix\(in srgb, var\(--[\w-]+\) \d+%, transparent\)$/.test(value) ||
          /^var\(--tervin-glow-[a-z]+\)$/.test(value));
      expect(
        value === "var(--shadow-overlay)" || value.startsWith("inset ") || bloom,
        `${sheet} declares "${value}" on "${selector}". The one elevation these sheets ` +
          `draw is --shadow-overlay on an overlay; anything else that casts must be an ` +
          `inset line or a zero-offset state bloom under a live-state selector, and a ` +
          `second raised surface is a decision docs/DESIGN.md forbids.`,
      ).toBe(true);
    }

    // And the rung it names, so "one elevation" cannot become "whichever rung somebody
    // pointed the alias at" without this saying so.
    const declared = /--shadow-overlay:\s*([^;]+);/.exec(chrome)?.[1]?.trim();
    expect(declared).toBe("var(--tervin-elevation-3)");

    // Two rules are raised and both are cards over the app. `.overlay-surface` is every
    // dialog; `.toast-question` is the clipboard's question floating at the foot of the
    // window, which is a dialog in everything but its shape: a program is waiting on the
    // answer, and it is drawn over the terminal rather than in the flow above it. The
    // toasts beside it take the same rung from `glow.css` and are measured by the test
    // below.
    const raised = [...chrome.matchAll(/([^{}]+)\{([^}]*box-shadow:\s*var\(--shadow-overlay\)[^}]*)\}/g)]
      .map((m) => m[1]!.trim());
    expect(raised.sort()).toEqual([".overlay-surface", ".toast-question"]);
  });

  it("names_every_glow_rule_that_raises_a_surface_and_the_rung_it_raises_it_to", () => {
    // The other half of the claim above, and it is a second test rather than a wider scan
    // for the reason the comment there gives: that one is about `base.css`, which raises
    // one thing. `glow.css` is the component sheet and it draws the two rungs `base.css`
    // never had a reader for (a card sitting off its column, the same card lifted under
    // the pointer), plus the modal rung on the one surface in this half of the library
    // that floats over everything.
    //
    // Enumerated rather than counted, because "how many surfaces are raised" is the
    // question `docs/DESIGN.md` answers with a number and "which ones, and to what" is the
    // question a reviewer actually has. A fourth entry here is a third raised surface,
    // which is a decision; a rung moving between two entries is a card that now casts a
    // modal's shadow, which is a mistake, and only this shape catches the second.
    const css = readFileSync(join(DESIGN, "glow", "glow.css"), "utf8").replace(
      /\/\*[\s\S]*?\*\//g,
      (m) => m.replace(/[^\n]/g, " "),
    );
    // The rung is looked for anywhere inside the `box-shadow` value rather than only at its
    // head, which is the difference between finding two of the readers and finding all six.
    // A running card's shadow is `0 0 0 1px color-mix(...), var(--tervin-elevation-1)`: the
    // ring comes first and the elevation is restated after it, precisely because a
    // single-value shadow would replace the card's resting one.
    const raised = [...css.matchAll(/([^{}]+)\{([^}]*?)\}/g)]
      .flatMap(([, selector, body]) => {
        const shadow = /box-shadow:[^;]*var\((--tervin-elevation-\d)\)/.exec(body!);
        return shadow ? [`${selector!.trim().replace(/\s+/g, " ")} → ${shadow[1]}`] : [];
      })
      .sort();

    expect(
      raised,
      `Which Glow rules raise a surface, or the rung one of them raises to, changed. ` +
        `Elevation is three rungs and the design spends them on a panel, a card and an ` +
        `overlay; a fourth raised surface is a decision docs/DESIGN.md has to make first.`,
    ).toEqual([
      ".glow-card → --tervin-elevation-1",
      ".glow-card.is-running → --tervin-elevation-1",
      ".glow-card.is-waiting → --tervin-elevation-1",
      ".glow-card:hover → --tervin-elevation-2",
      ".glow-kebab → --tervin-elevation-3",
      // The three the composites brought, and all three are at the overlay rung because all
      // three float over something else: the dialog over the workspace, the toast over the
      // dialog that raised it, and the select's list over the dialog it is inside. There is
      // no fourth rung for "over an overlay" and there should not be one: elevation says
      // *this has left the page*, and a scale that tried to rank three things that have all
      // left it would be measuring stacking order rather than material.
      ".glow-modal → --tervin-elevation-3",
      ".glow-panel.is-elevated-1 → --tervin-elevation-1",
      ".glow-panel.is-elevated-2 → --tervin-elevation-2",
      ".glow-panel.is-elevated-3 → --tervin-elevation-3",
      ".glow-select-list → --tervin-elevation-3",
      // The Board's stat chip, at the card's rung and for the card's reason: it is a pane
      // lying on the page, and `Tervin.dc.html` line 118 gives it `--e1` exactly as line
      // 130 gives one to a task card. Not a fourth *rung*, but a thirteenth reader of the
      // three that exist.
      ".glow-stat → --tervin-elevation-1",
      ".glow-toast → --tervin-elevation-3",
    ]);
  });

  it("the_only_shadow_a_component_writes_is_the_tab_insertion_line", () => {
    // One allowed writer, named. `insertionLine` returns an `inset` 2px accent rule on
    // the edge a dragged tab would land against; it is a border drawn with the shadow
    // property, because a real border changes the box every following tab is laid out
    // in and the strip would shuffle under the pointer.
    // By file rather than by `file:line`: a line number here would go red for any edit
    // above it in App.tsx, which trains the next person to update the number instead of
    // reading the claim. The two value assertions below are what keeps it specific.
    const writers: string[] = [];
    for (const { name, text } of SOURCES) {
      for (const _ of text.matchAll(/boxShadow/g)) writers.push(name);
    }

    expect(
      writers,
      `A component writes a box-shadow. Elevation is --shadow-overlay on .overlay-surface ` +
        `and nowhere else; if this is a line rather than a lift, say so at the site the ` +
        `way insertionLine does.`,
    ).toEqual(["App.tsx"]);

    const app = SOURCES.find((s) => s.name === "App.tsx")!.text;
    // The value it writes, so "one allowed writer" cannot quietly become a raised tab.
    expect(app).toContain("`inset 0 ${offset} 0 0 var(--tervin-accent)`");
    expect(app).toContain("`inset ${offset} 0 0 0 var(--tervin-accent)`");
  });

  it("no_component_writes_a_colour_literal", () => {
    // Spec 20.7's own exit grep, kept as an assertion because it is the one that stays
    // true by accident. Both an rgba() and a hex outside the theme swatch would put a
    // colour where no chrome can reach it.
    const literals: string[] = [];
    for (const { name, text } of SOURCES) {
      if (name.startsWith("design/")) continue;
      for (const found of text.matchAll(/rgba?\(/g)) {
        literals.push(at(name, text, found.index!));
      }
    }

    expect(
      literals,
      `A component writes an rgb/rgba literal. Colour lives in the chrome tokens; the ` +
        `one exception the design pass allows is the theme swatch, which has to show ` +
        `the chrome you are not in and is annotated as such.`,
    ).toEqual([]);
  });
});

describe("the spacing scale after the values moved", () => {
  it("the_two_pixel_rung_is_a_token_rather_than_a_literal_at_every_call_site", () => {
    // Paper Chrome's scale starts at 2 and this file's scale did not, so fifty-five
    // columns stacking a label over its value wrote `gap: 2` inline — which is what a
    // missing rung looks like from the call site, and why `--sp-0` was added at the
    // bottom rather than by renumbering the nine names above it.
    //
    // Only this rung is swept. The other bare numbers in inline styles — `gap: 0`,
    // `gap: 4`, the hand-tuned `padding: "9px 18px 11px 15px"` on a Block row — are
    // older drift that this slice did not create and does not reach; spec 20.10
    // restyles those surfaces and owns them. Saying that here is better than a sweep
    // that looks complete and is not.
    //
    // 20.10.2 took the Block row's padding. 20.10.3 took the agent surfaces' four
    // `gap: 0`, and found that all four did nothing at all: `.col` declares no gap, so
    // `gap: 0` on one cancels something that was never there. The claim below is what
    // stops them coming back to these files. 20.10.5 took the two in
    // `ProjectInstructions` on the same finding, and 20.10.6 took the last one, in
    // `ThemeEditor`. A `gap: 0` on a `.row` is a different thing: it cancels a real 8px,
    // and no sweep touches those — the tab strip and the unified diff both need theirs.
    const literals: string[] = [];
    for (const { name, text } of SOURCES) {
      for (const found of text.matchAll(/(?<![A-Za-z])gap: 2(?![0-9])/g)) {
        literals.push(at(name, text, found.index!));
      }
    }

    expect(
      literals,
      `A 2px gap is written as a literal. It is --sp-0, the bottom rung of the scale.`,
    ).toEqual([]);

    const readers = SOURCES.flatMap(({ text }) => [...text.matchAll(/var\(--sp-0\)/g)]).length;
    expect(
      readers,
      `--sp-0 has no readers left, which makes it a rung nothing draws — the thing ` +
        `base.css's note about --text-page says not to keep.`,
      // Lowered in spec 048 phase 7: each redrawn file stops reading the scale, and the
      // rung goes with `base.css` in phase 8. What is left is still a reader.
    ).toBeGreaterThan(0);
  });

  it("the_restyled_surfaces_no_longer_cancel_a_gap_that_was_never_there", () => {
    // `.col` sets no `gap`, so `style={{ gap: 0 }}` on one is a declaration with no
    // effect — written as if it were cancelling something, and read by the next person
    // as evidence that a column does have a gap. Four shipped on the agent surfaces, two
    // more on the instruction list and one in the palette editor, and all seven are gone.
    //
    // Still scoped to the files the slices own rather than swept product-wide, and the
    // scope stops growing here: `ThemeEditor` was the last one this sweep was waiting on,
    // so a `gap: 0` anywhere else is on a `.row`, where it cancels a real 8px and is a
    // decision rather than a no-op.
    //
    // Four rather than five. `AgentDeck.tsx` held one of the Deck's two, and 2c's
    // retirement task deleted the file; the Agents surface that replaced it is scanned by
    // the folder line below rather than by name, so the claim covers where the Deck's
    // markup went as well as where it was.
    const owned = SOURCES.filter(
      ({ name }) =>
        [
          "components/ThreadPanel.tsx",
          "components/ContextInspector.tsx",
          "components/ProjectInstructions.tsx",
          "components/ThemeEditor.tsx",
        ].includes(name) || name.startsWith("surfaces/agents/"),
    );
    // Seven since the fidelity pass added `PinnedAgents.tsx` to the Agents folder.
    expect(owned.length, "the restyled surfaces were not found to scan").toBe(7);

    const literals: string[] = [];
    for (const { name, text } of owned) {
      for (const found of text.matchAll(/(?<![A-Za-z])gap: 0(?![0-9.])/g)) {
        literals.push(at(name, text, found.index!));
      }
    }

    expect(
      literals,
      `A \`gap: 0\` is back on a restyled surface. On a \`.col\` it does nothing — the ` +
        `class declares no gap — and on a \`.row\` it cancels the shell's 8px, which ` +
        `is a decision that belongs in a rule rather than at a call site.`,
    ).toEqual([]);
  });
});
