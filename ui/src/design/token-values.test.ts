/**
 * The values the token repair settled, read back out of the stylesheet.
 *
 * `tokens.test.ts` proves every name a surface reads is defined somewhere. It says
 * nothing about what the name carries, and for this slice the two claims came apart:
 * `--radius-lg` pointed at `--radius-panel` for a while, which resolved cleanly, passed
 * that test, and quietly erased the 10px overlay corner the design specifies. A name
 * that resolves to the wrong number is invisible in exactly the same way an undefined
 * one is.
 *
 * This file follows each `var()` chain through the `:root` block by hand and asserts the
 * literal at the end of it. That is the declared value, not the painted one: jsdom does
 * not resolve `var()` in `getComputedStyle`, and no headless browser is wired up here, so
 * nothing in this repository can assert that an overlay's corner is 10 device-independent
 * pixels on screen. That half is a screenshot's job, and spec 22 says so explicitly.
 *
 * Spec 20.6 added the type half. A rung is the same kind of claim as a radius and
 * fails the same way — silently, and everywhere at once — so the scale is pinned as a
 * set rather than one name at a time, and the three roles that are rules rather than
 * tokens are read back out of the stylesheet beside it. A role is a size and a weight
 * and a tracking together; a custom property carries one value; so `.title`, `.label`
 * and `.meta` are where those roles live and this is where they are checked.
 *
 * Re-verified as spec 20.3's baseline, when six names its table listed as used in
 * production and defined nowhere all turned out to resolve. Four of those six were the
 * size-named radii, large, medium, small and a control's, and phase 2 deleted them:
 * the design gives five corners by *role* instead, and the chrome writes them, so the
 * chain a radius resolves through now leaves this stylesheet. Following it across that
 * boundary is what `CHROME_TOKENS` below is for. Weight and tracking are still absent
 * from the token set because they are not tokens: a custom property carries one value,
 * and a role that is a size and a weight together lives in a rule, checked further down.
 *
 * Spec 20.7 added the geometry half, and it is the slice this file was built for: the
 * spacing scale, the elevation and the scrim are three sets of numbers that move
 * everywhere at once and are visible nowhere in particular. One assertion here was
 * *rewritten* rather than extended — the overlay-radius merge, which used to be held
 * open with a note saying spec 20 owned it and an alias would settle it silently. It
 * is settled now, and the note that replaced it says which radius survived. Deleting
 * that assertion instead would have been the silent settlement it was guarding against.
 *
 * What this file still cannot say, and 20.7 is where it starts to matter: `.overlay-scrim`
 * carrying the right rgba does not mean thirteen dialogs stopped painting their own.
 * That is a claim about call sites rather than about a stylesheet, and it lives in
 * `design/geometry.test.ts`, which scans them.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CHROMES, applyChrome } from "./themes";

const BASE_CSS = readFileSync(
  join(new URL("./", import.meta.url).pathname, "base.css"),
  "utf8",
);

/**
 * What every chrome writes for a `--tervin-*` property, kept only where all three agree.
 *
 * The radius scale left `base.css` in phase 2: `--radius-panel` is
 * `var(--tervin-radius-panel)` now, and the literal at the end of that chain is written by
 * `applyChrome` rather than declared in `:root`. Following the chain by hand is what this
 * file does, so it has to follow it across that boundary or every radius assertion below
 * becomes a comparison of two unresolved strings.
 *
 * Agreement is the condition rather than a convenience. Geometry is global: one layout
 * and one radius scale for the three chromes, so a corner that differed between them
 * would make every number here a value only one chrome holds. A property the chromes
 * disagree on is therefore absent from this map, and `resolve` says so by name instead of
 * silently taking the first chrome's answer. The elevation and the scrim are exactly that
 * case, which is why they are asserted as the token they name rather than as a value.
 *
 * Through the shipped `applyChrome` onto a recorder, the idiom `design-doc.test.ts` uses:
 * the mapping from a design field to a CSS property lives in that function's body, so
 * anything that restated it here would be a second copy able to drift.
 */
const CHROME_TOKENS = ((): Map<string, string | null> => {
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

  const shared = new Map<string, string | null>();
  for (const [name, value] of written[0]!) {
    // `null` is "written by every chrome and not at one value", which `resolve` reports
    // differently from a name no chrome writes at all.
    shared.set(name, written.every((w) => w.get(name) === value) ? value : null);
  }
  return shared;
})();

/**
 * Every custom property declared in the single `:root` block, comments stripped first
 * so prose naming a token is not mistaken for a declaration.
 */
function rootDeclarations(): Map<string, string> {
  const open = BASE_CSS.indexOf(":root {");
  // The block is the only one at column zero, so its close is the first `\n}`.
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

/** One chrome-written property, or a failure naming which of the two ways it is absent. */
function chromeValue(name: string): string | undefined {
  if (!CHROME_TOKENS.has(name)) return undefined;
  const value = CHROME_TOKENS.get(name);
  if (value === null) {
    throw new Error(
      `${name} is written at a different value by each chrome, so it has no single ` +
        `literal to resolve to. Geometry is global; a token that varies is a material, ` +
        `and a material is asserted as the name a rule reads rather than as a value.`,
    );
  }
  return value;
}

/** The literal a name ends at, with every `var()` on the way substituted. */
function resolve(name: string, seen: string[] = []): string {
  if (seen.includes(name)) throw new Error(`${name} resolves through itself: ${seen.join(" → ")}`);
  const declared = DECLARATIONS.get(name) ?? chromeValue(name);
  if (declared === undefined) throw new Error(`${name} is not declared in :root`);

  return declared
    .replace(/var\(\s*(--[A-Za-z0-9_-]+)\s*\)/g, (_, ref: string) =>
      resolve(ref, [...seen, name]),
    )
    .replace(/\s+/g, " ")
    .trim();
}

describe("the radius vocabulary the overlays read", () => {
  it("draws an overlay at 16px, which is the chrome's own modal corner", () => {
    // The five corners are the chrome's now: `applyChrome` writes `--tervin-radius-*`
    // under every chrome at one set of values, and `base.css` names them by role on top.
    // That is one indirection more than this file used to follow and it buys the thing
    // phase 2 is built on: a component asks for a role, the role resolves through the
    // chrome, and no component ever asks which chrome it is in.
    //
    // 16 from 12, which is the largest single move in this scale. The design draws a modal
    // as a card that has plainly left the page, and 12 is what a *panel* is now, so an
    // overlay at 12 would be the same corner as the panel behind it.
    expect(resolve("--radius-modal")).toBe("16px");
    expect(property(".overlay-surface", "border-radius")).toBe("var(--radius-modal)");
  });

  it("keeps the five roles at the five values the chromes write", () => {
    // Each name once, so a chain that stopped resolving fails here rather than passing by
    // comparing two unresolved strings. The roles are the design's own and they are not
    // sizes: a panel is part of the app, a card sits inside a panel, a chip is a label, a
    // modal floats over everything, and a button is pressed.
    expect(resolve("--radius-panel")).toBe("12px");
    expect(resolve("--radius-card")).toBe("10px");
    expect(resolve("--radius-chip")).toBe("6px");
    expect(resolve("--radius-button")).toBe("8px");
    // There is no sixth. `--radius-well` was an alias of the card's 10 under a name of its
    // own and it left with the pane's corner: the v3 design draws the well as the section
    // that is the centre column, with no border and no radius at all.
    expect(DECLARATIONS.has("--radius-well")).toBe(false);
  });

  it("keeps the overlay and the panel two names, and the pane no corner at all", () => {
    // The claim this test has always made, at three new numbers. An overlay and a panel
    // cannot share a corner: one floats over the app and one is part of it, and a single
    // token for both would make a change to either a change to the other.
    expect(resolve("--radius-panel")).toBe("12px");
    expect(resolve("--radius-modal")).not.toBe(resolve("--radius-panel"));

    // **The well was why the separation was worth writing down, and the well has no corner
    // now.** The argument was good and it was paid twice — the pane stayed at 10 while the
    // overlay went 10 → 12 → 16 and the panel went 8 → 12 underneath it — and what ended it
    // is not a token moving but a photograph: the v3 design draws the well as the
    // `<section>` that is the centre column (`Tervin.dc.html:199`), no border and no radius,
    // and the product was drawing a rounded bordered panel floating inside that column. So
    // `[data-pane]` declares no corner, because the thing it was following has none.
    expect(
      /(^|\n)\[data-pane\]\s*\{/.test(BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "")),
      "[data-pane] has a rule of its own again; the corner it carried is the well's and " +
        "the well has none",
    ).toBe(false);
    // `[data-split] ` in front of it: the ring marks which of two or four panes has the
    // keyboard, and a window with one pane has nothing for it to distinguish. The rule's
    // own note in `base.css` carries the argument.
    expect(property("\\[data-split\\] \\[data-pane\\]\\[data-focused\\]", "outline")).toBe(
      "1.5px solid var(--tervin-well-accent)",
    );
  });

  it("adds no radius rung the design pass has not been measured against", () => {
    // The baseline half of spec 20.3. The assertions above pin what each name holds;
    // this pins the *set*, because the restyle in 20.10 touches every overlay and
    // panel in the product and an eighth rung arriving during it is how a scale turns
    // back into a list. `tokens.test.ts` cannot see that happen — its list is of
    // tokens nothing reads, and a new radius would arrive with its call sites.
    //
    // **Nine names at six values became seven names at five, and the five are the
    // chrome's.** `--radius-lg`, `--radius-md`, `--radius-sm`, `--radius-control` and
    // `--radius-system` are gone: the first four were size names: large, medium, small,
    // and a control's, which is the shape a scale takes when nobody can say what a rung
    // is *for*, and the design replaced them with five roles. Their readers moved with
    // them rather than being kept beside the new names, so "five corners and no others" is
    // true from the commit that wrote this list instead of after a later sweep.
    //
    // `--radius-system` left differently and it is worth saying how, because its argument
    // was good: it was Apple's corner on a native notification, deliberately outside
    // Tervin's scale so that a surface the OS is speaking through matches the OS. What
    // ended it is that nothing read it: `tokens.test.ts` carried it as the one unread
    // token in the product for four specs, and an unread name is a decision with no
    // consequence. If a native notification is ever drawn from this stylesheet the corner
    // comes back with its call site, which is the only way it can be checked against
    // anything.
    //
    // **Two survived the v3 shell and neither survives the v3 well.** `--radius-frame` went
    // first, at 14, with the rounded accented rectangle the terminal was drawn inside: the
    // well is the surface rather than a thing placed on a page, so there was nothing left
    // for it to round. `--radius-well` went second and for the same sentence read one level
    // further in. It was an alias of `--radius-card` under a name of its own, on the
    // argument that overlays would move and the well must not travel with them, and the
    // argument was paid twice — the pane held 10 while the overlay went 10 → 12 → 16. What
    // ended it is a photograph rather than a token: the design draws the well as the
    // `<section>` that is the centre column (`Tervin.dc.html:199`), and the product was
    // drawing a radius-10 bordered panel floating inside that column with 50px of page
    // either side. A corner with nothing left to round is a rung somebody reaches for by
    // accident, which is the whole of why `--radius-system` left too.
    //
    // So: five names, five values, and every one of them the chrome's.
    const scale = [...DECLARATIONS.keys()]
      .filter((name) => name.startsWith("--radius-"))
      .sort()
      .map((name) => `${name}: ${resolve(name)}`);

    expect(
      scale,
      `The radius vocabulary changed. All five resolve through the chrome's own ` +
        `--tervin-radius-* and are the design's five roles, so a rung added or removed ` +
        `needs the reason written beside it here and in themes.ts.`,
    ).toEqual([
      "--radius-button: 8px",
      "--radius-card: 10px",
      "--radius-chip: 6px",
      "--radius-modal: 16px",
      "--radius-panel: 12px",
    ]);
  });
});

describe("the spacing scale spec 20.7 moved", () => {
  it("holds Paper Chrome's rungs under the names that were already there", () => {
    // The shape of this change is that the values moved and the names did not, and it
    // is worth being exact about why, because the obvious alternative looks tidier.
    //
    // The old scale was 4, 6, 8, 9, 11, 13, 16, 18, 22. Paper Chrome's is 2, 4, 6, 8,
    // 10, 12, 14, 16, 20, 26, so four rungs had to go. Renumbering `--sp-N` so the
    // index lined up with the new scale would have moved every one of roughly two
    // hundred declarations by a rung — `--sp-4` and `--sp-5` alone are the padding of
    // every input and every list row in base.css — and it would have done it in a diff
    // that touched nine lines. Nothing would have looked wrong in review and every
    // padding in the product would have been a step off.
    //
    // Two deliberate deviations from Paper Chrome's list, both of them named:
    //
    //   - 13 is here and is not on it. Spec 20.7 keeps it by name as the panel padding,
    //     which is `--sp-6`'s whole job.
    //   - 14 is on it and is not here. It is `--surface-pad`, because the one thing the
    //     product spaces by 14 is zone 2's inset, and spec 15.8 measures the width at
    //     which the inspector force-closes from that token. A rung is a value somebody
    //     may re-decide for how a row breathes; that one decides a layout threshold.
    const scale = [...DECLARATIONS.keys()]
      .filter((name) => /^--sp-\d+$/.test(name))
      .sort()
      .map((name) => `${name}: ${resolve(name)}`);

    expect(
      scale,
      `The spacing scale changed. The names are load-bearing: renumbering moves ~200 ` +
        `paddings and shows nine lines in the diff, so a rung added or removed needs ` +
        `the reason written beside it in base.css and in docs/DESIGN.md.`,
    ).toEqual([
      "--sp-0: 2px",
      "--sp-1: 4px",
      "--sp-2: 6px",
      "--sp-3: 8px",
      "--sp-4: 10px",
      "--sp-5: 12px",
      "--sp-6: 13px",
      "--sp-7: 16px",
      "--sp-8: 20px",
      "--sp-9: 26px",
    ]);
  });

  it("leaves the Thread timeline's indent arithmetic on a rung that did not move", () => {
    // `ThreadPanel` copies `--sp-2` into TypeScript as `ROW_GAP` because the row sets
    // its gap in CSS and computes its detail indent from it. `design/columns.test.ts`
    // asserts the two agree; this asserts the rung itself survived a pass that moved
    // four of its neighbours, which is the way that pair breaks without either file
    // noticing — the copy would still equal the token and both would be wrong.
    expect(resolve("--sp-2")).toBe("6px");
  });
});

describe("the one elevation and the one scrim", () => {
  it("raises an overlay on the chrome's top elevation rung and nothing else at all", () => {
    // `--shadow-overlay` was a literal for the whole life of the two-chrome split:
    // `0 24px 60px rgba(4, 4, 6, 0.28)`, one shadow both a dark and a light chrome could
    // carry, with `rgb(4, 4, 6)` chosen to sit below the alt-screen well and to be the
    // same ink the scrim is drawn from.
    //
    // It is a chrome token now, and the flat chromes still write exactly that value, so
    // nothing moved under Paper or Graphite, and Glow gets the deeper shadow a near-black
    // glass page needs without either of them following it. What the name keeps is its
    // role: `--shadow-overlay` is the *third* rung of a three-rung scale, the one a modal
    // casts, and it is the only rung with a reader in this stylesheet. Rungs 1 and 2 are
    // for the Glow components of phase 2's later tasks and `tokens.test.ts` carries them
    // as unread until then.
    expect(DECLARATIONS.get("--shadow-overlay")).toBe("var(--tervin-elevation-3)");
    expect(property(".overlay-surface", "box-shadow")).toBe("var(--shadow-overlay)");
    // Asserted as a name rather than a value on purpose: the three chromes write three
    // different shadows here, which is what `resolve` refuses to collapse and what
    // `design/geometry.test.ts` measures one chrome at a time.
    expect(() => resolve("--shadow-overlay")).toThrow(/different value by each chrome/);
  });

  it("draws the scrim from the chrome that casts it, at one name in one rule", () => {
    // This assertion used to say the opposite and the difference is worth being exact
    // about, because the argument it replaces is still right about what it was refusing.
    //
    // Thirteen dialogs each mixed their own out of
    // `color-mix(in srgb, var(--tervin-bg) N%, transparent)`, at three opacities. The
    // opacity drift was the smaller half: a scrim derived from `--bg` is derived from the
    // *page*, so under a light chrome it laid a light film over the app and brightened
    // what a scrim exists to push back. The fix was a literal, and the note here said a
    // token would be the same defect with one indirection in front of it.
    //
    // What makes `--tervin-scrim` a different thing is the direction of the dependency. It
    // is not mixed from anything the chrome paints; it is a value the chrome *states*, and
    // all three state a near-black. `design/geometry.test.ts` is what holds that to a
    // measurement rather than to a promise: every chrome's scrim has to be no lighter than
    // anything that chrome paints, which is exactly the claim a `--bg`-derived scrim broke
    // and which a literal could only make for the chromes that existed when it was written.
    expect(property(".overlay-scrim", "background")).toBe("var(--tervin-scrim)");
    expect(property(".overlay-scrim", "position")).toBe("fixed");
    expect(property(".overlay-scrim", "inset")).toBe("0");
    // A floor, not a placement: a dialog opened by another surface raises itself inline
    // — the keyboard reference at 210 over the palette at 200 — and an inline value
    // beats a class, which is what makes one rule serve nineteen dialogs.
    expect(property(".overlay-scrim", "z-index")).toBe("100");
  });
});

/** The declarations of a class rule, comments stripped so prose is not read as CSS. */
function rule(selector: string): string {
  const chrome = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
  const found = new RegExp(`(^|\\n)${selector}\\s*\\{([^}]*)\\}`).exec(chrome);
  if (!found) throw new Error(`${selector} has no rule in base.css`);
  return found[2]!;
}

/** One property out of a rule, or null when the rule does not set it. */
function property(selector: string, name: string): string | null {
  const found = new RegExp(`(^|;|\\{)\\s*${name}\\s*:\\s*([^;]+);`).exec(rule(selector));
  return found ? found[2]!.replace(/\s+/g, " ").trim() : null;
}

describe("the type rungs the newer surfaces read", () => {
  it("sets a surface title at 16px", () => {
    expect(resolve("--text-title")).toBe("16px");
  });

  it("puts a section one step above it, on the 17px rung the type table publishes", () => {
    // This used to assert `--text-heading`, an alias of the subsection rung. Spec
    // 20.10.6 deleted the alias: all three of its call sites were the section heading in
    // Settings and in Onboarding, drawn *under* `Field` labels one rung larger, and they
    // are `.section-title` now. The rung it aliased is untouched; what left is the second
    // name for it.
    //
    // 18 → 17 and 14 → 15 with the Glow scale, which closes the gap this pair used to
    // straddle: the section and its subsection are now two pixels apart rather than four,
    // and `--text-title` sits between them at 16. That is three rungs in three pixels and
    // it is the one uncomfortable stretch of this scale; the note on the set below says
    // which of the three the design does not name and what is waiting to settle it.
    expect(resolve("--text-section")).toBe("17px");
    expect(resolve("--text-subsection")).toBe("15px");
    expect(DECLARATIONS.has("--text-heading"), "the heading alias is back").toBe(false);
  });

  it("adds no type rung the roles have not been assigned to, and keeps none unread", () => {
    // The same shape as the radius set above and for the same reason: spec 20.6 moved
    // the scale, and a rung arriving or leaving during the rest of spec 20 is invisible
    // to `tokens.test.ts` — its list is of tokens nothing reads, and a new rung arrives
    // with its call sites. Nine names, eight values.
    //
    // The two that left are here as an absence rather than as a comment somewhere else.
    // `--text-page` was 27px, the top of the scale, and nothing had rendered at 27 since
    // the document viewer put its `# H1` on the section rung; Paper Chrome has no role
    // above the 16px title. `--text-label` was 11px with one reader, `.label`, which is
    // the section-label role at 10.5px now. A rung nothing reads is a rung that comes
    // back with the wrong call site attached — which is exactly the history of
    // `--text-tag`, and why it is an alias here rather than a tenth name.
    //
    // A third left with spec 20.10.6 and the reason is the same one: `--text-heading`
    // was a second name for the subsection rung, and every surface written against it was
    // a section heading that has since moved up.
    //
    // One arrived with the redesign, and it is the first rung this scale has gained
    // rather than lost. `--text-surface` is drawn once per surface by `.surface-title` and
    // nowhere else. It is deliberately not `--text-title` moved up: that rung's readers
    // are a dialog's heading and two pickers' query lines, and one rung serving both would
    // set a Settings dialog's heading at the size of the surface behind it.
    //
    // **Four rungs moved with the Glow scale and none was added or deleted.** Body 13 → 14,
    // surface 23 → 22, section 18 → 17, subsection 14 → 15. The bottom four: 12.5, 12,
    // 11.5 and 10.5: are the same values the design names, so they did not have to move,
    // which is the whole reason the chrome-side text of the product looks unchanged below
    // the headings.
    //
    // **`--text-title` at 16 is the one rung the Glow scale does not name, and it stays.**
    // Its readers are a dialog's heading, the command palette's query line and Universal
    // Search's, and the design's own table has nothing between 15 and 17 to put them on.
    // Moving them to either neighbour now would be choosing for surfaces phase 2c
    // re-composes, and choosing it in the one place, a token, where nothing on screen
    // would say it had been chosen. So it is here, named as unsettled rather than left to
    // look settled. Ten names, nine values.
    const scale = [...DECLARATIONS.keys()]
      .filter((name) => name.startsWith("--text-"))
      .sort()
      .map((name) => `${name}: ${resolve(name)}`);

    expect(
      scale,
      `The type scale changed. Every rung here is one the roles in base.css and the ` +
        `table in docs/DESIGN.md are written against, so a rung added or removed needs ` +
        `the reason beside it in both.`,
    ).toEqual([
      "--text-body: 14px",
      "--text-chip: 10.5px",
      "--text-control: 12.5px",
      "--text-meta: 11.5px",
      "--text-secondary: 12px",
      "--text-section: 17px",
      "--text-subsection: 15px",
      "--text-surface: 22px",
      "--text-tag: 10.5px",
      "--text-title: 16px",
    ]);
  });
});

describe("the roles that are rules, because a role is more than one value", () => {
  it("draws a surface title at 16px, 600 and -0.01em, in one place", () => {
    // Eight call sites read `--text-title`; six of them are titles and take this rule.
    // Written at each of them the weight had already drifted — four wrote it, and the
    // two `<strong>` headings took the user agent's `bolder`, which is 700 against the
    // body's 400 and draws out of a heavier bundled file than the role asks for.
    expect(property(".title", "font-size")).toBe("var(--text-title)");
    expect(property(".title", "font-weight")).toBe("600");
    expect(property(".title", "letter-spacing")).toBe("-0.01em");
  });

  it("draws a section label at the 10.5px floor, uppercase, in the chrome's mono face", () => {
    // Paper Chrome's section-label role. The face is what separates a label from a
    // sentence at a glance, and `--font-meta` rather than `--font-mono` is what keeps a
    // heading in Tervin's chrome from changing shape when somebody changes their
    // terminal font.
    expect(property(".label", "font-family")).toBe("var(--font-meta)");
    expect(resolve("--text-chip")).toBe("10.5px");
    expect(property(".label", "font-size")).toBe("var(--text-chip)");
    expect(property(".label", "letter-spacing")).toBe("0.08em");
    expect(property(".label", "text-transform")).toBe("uppercase");
  });

  it("leaves metadata a size and a colour, so the columns measured in it stay measured", () => {
    // Load-bearing, not tidiness. `components/palette.ranking.dom.test.tsx` and
    // `design/columns.test.ts` carry widths summed from the shipped Plex Sans at this
    // rung: the palette's category column, the Thread timeline's clock and event kind.
    // A `font-family` here redraws every one of them in a different face, which changes
    // no assertion in either file and moves the pixels under all of them. The design
    // document's scale used to print "mono" against this rung, which is where the
    // temptation comes from; that claim is about what a string *is* rather than how big
    // it is, and the call sites that are machine text add `.mono` themselves.
    expect(property(".meta", "font-family")).toBeNull();
    expect(property(".meta", "font-size")).toBe("var(--text-meta)");
  });
});

describe("the rung the palette's category column was measured at", () => {
  it("keeps meta text at 11.5px, which is what that column's width was chosen from", () => {
    // `components/palette.ranking.dom.test.tsx` carries a measured width for every
    // category the command palette can draw — summed glyph advances from the shipped
    // Plex Sans at this size — and `CATEGORY_COLUMN` is the widest of them rounded up.
    // Nothing clips that column, so a rung that moved without the measurement being
    // retaken would put a category name across the label beside it. It lives here
    // because vitest stubs a CSS import to an empty string, and this file reads the
    // stylesheet off disk.
    expect(resolve("--text-meta")).toBe("11.5px");
  });
});

describe("the sticky command header's face", () => {
  it("follows whatever mono face the appearance setting resolves", () => {
    // The header is painted over the terminal, so a literal of its own would draw
    // `$ command` in a different face from the output directly beneath it.
    expect(resolve("--tervin-font-mono")).toBe(resolve("--font-mono"));
    expect(resolve("--tervin-font-mono")).toContain("monospace");
  });
});

describe("the reader of this file", () => {
  it("parsed the whole :root block, so no assertion above passed vacuously", () => {
    // A parse that found nothing would make `resolve` throw, but a parse that found a
    // handful would not — and every assertion above would still be true of a stylesheet
    // that had lost most of its scale.
    expect(DECLARATIONS.size).toBeGreaterThan(30);
    expect(DECLARATIONS.get("--sp-1")).toBe("4px");
  });
});
