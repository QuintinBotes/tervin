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
 * Re-verified as spec 20.3's baseline. The six names its table lists as used in
 * production and defined nowhere — `--radius-lg`, `--radius-md`, `--radius-sm`,
 * `--text-title`, `--text-heading`, `--tervin-font-mono` — all resolve, and to the
 * values that slice names: overlays 10, inner cards 6, controls 5, the surface title
 * on a 16px rung. `--radius-panel` is the seventh, the "panels and well 8" of the same
 * sentence, and it is asserted here too; the slice's prose counts seven names against
 * a table of six, and this is the only reading that reconciles the two. Weight and
 * tracking are absent because they are not tokens — a custom property carries one
 * value, and the title role's 16/600/-0.01em lands with the type pass in 20.6.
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

const BASE_CSS = readFileSync(
  join(new URL("./", import.meta.url).pathname, "base.css"),
  "utf8",
);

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

/** The literal a name ends at, with every `var()` on the way substituted. */
function resolve(name: string, seen: string[] = []): string {
  if (seen.includes(name)) throw new Error(`${name} resolves through itself: ${seen.join(" → ")}`);
  const declared = DECLARATIONS.get(name);
  if (declared === undefined) throw new Error(`${name} is not declared in :root`);

  return declared
    .replace(/var\(\s*(--[A-Za-z0-9_-]+)\s*\)/g, (_, ref: string) =>
      resolve(ref, [...seen, name]),
    )
    .replace(/\s+/g, " ")
    .trim();
}

describe("the radius vocabulary the overlays read", () => {
  it("draws an overlay at 10px", () => {
    // Seven dialogs used to write `borderRadius: var(--radius-lg)` inline — App.tsx,
    // CommandPalette, ApprovalSheet, SettingsPanel, DirectoryJump, CommandHistory and
    // SavedCommands. Spec 20.10.1 moved all of them onto `.overlay-surface`, so the
    // token now has exactly one reader and `design/overlays.test.ts` is what keeps it
    // that way. The value is still pinned here, because the rule below reads it.
    expect(resolve("--radius-lg")).toBe("10px");
  });

  it("puts .overlay-surface on that same 10px corner, which is spec 20.7's merge", () => {
    // This assertion used to say the opposite, and the difference is the slice.
    //
    // The product carried two overlay radii: thirteen `.overlay-surface` users on
    // `--radius-panel` at 8, and seven dialogs writing `var(--radius-lg)` at 10 inline.
    // Neither call site could tell you which was meant. What stood here said the two
    // names must not be pointed at each other until spec 20 decided, because an alias
    // would have settled the question silently and in the wrong direction.
    //
    // 20.7 decided, and it moved the *rule* rather than either token: an overlay is 10.
    // So the two names survive and are still not aliases, because after the merge they
    // name two different things instead of one thing twice — 10 is what floats over the
    // app, 8 is what is part of it. `[data-pane]` is the other reader of the 8, and the
    // well taking an overlay's corner is exactly the confusion an alias would create.
    expect(property(".overlay-surface", "border-radius")).toBe("var(--radius-lg)");
    expect(resolve("--radius-panel")).toBe("8px");
    expect(property("\\[data-pane\\]", "border-radius")).toBe("var(--radius-panel)");
    // Distinct values, asserted from the other end: an alias would now be a change to
    // what a panel is rather than to what an overlay is, and it would still be silent.
    expect(resolve("--radius-lg")).not.toBe(resolve("--radius-panel"));
  });

  it("puts an inner card at 6px and a control at 5px", () => {
    expect(resolve("--radius-md")).toBe("6px");
    // Through `--radius-control`, so a chain that stopped resolving would fail here
    // rather than pass by comparing two unresolved strings.
    expect(resolve("--radius-sm")).toBe("5px");
  });

  it("adds no radius rung the design pass has not been measured against", () => {
    // The baseline half of spec 20.3. The assertions above pin what each name holds;
    // this pins the *set*, because the restyle in 20.10 touches every overlay and
    // panel in the product and an eighth rung arriving during it is how a scale turns
    // back into a list. `tokens.test.ts` cannot see that happen — its list is of
    // tokens nothing reads, and a new radius would arrive with its call sites.
    //
    // Seven names carrying six values, and the two ends are the ones no other line in
    // this file claims: `--radius-chip` is the 4px chip corner, and `--radius-system`
    // is the macOS notification's 12, deliberately outside Tervin's scale because at
    // that point the OS is speaking rather than this product.
    //
    // Spec 20.7 landed and this list did not move, which is the interesting part. The
    // overlay merge changed which name `.overlay-surface` reads and left the vocabulary
    // alone — the alternative, folding 8 into 10, would have taken the well's corner
    // with it. `--radius-chip` is the rung Paper Chrome's four-value sentence omits and
    // it stays, because 20.9 pins the state chip at 20/4/11 precisely to keep it a
    // different control from the 26/5/12 waiting chip.
    const scale = [...DECLARATIONS.keys()]
      .filter((name) => name.startsWith("--radius-"))
      .sort()
      .map((name) => `${name}: ${resolve(name)}`);

    expect(
      scale,
      `The radius vocabulary changed. Every value here is one spec 20 is measured ` +
        `against, so a rung added or removed needs the reason written beside it.`,
    ).toEqual([
      "--radius-chip: 4px",
      "--radius-control: 5px",
      "--radius-lg: 10px",
      "--radius-md: 6px",
      "--radius-panel: 8px",
      "--radius-sm: 5px",
      "--radius-system: 12px",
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
  it("raises an overlay at Paper Chrome's value and nothing else at all", () => {
    // `0 22px 56px rgba(0, 0, 0, 0.55)` was authored when there was one chrome and it
    // was dark. Over half-opaque black reads as a lift on `#141514` and as a grey halo
    // the size of the dialog on Paper's `#F2EFE8`, because the page under the overlay
    // is lighter than the shadow by far more than the shadow is dark.
    //
    // `rgb(20, 21, 20)` is not a near-black picked to look right: it is Paper's well,
    // the darkest colour either chrome paints, and the same ink `.overlay-scrim` is
    // drawn from — so one overlay casts one material at two alphas rather than two
    // greys that happen to sit together. `design/geometry.test.ts` measures that
    // relationship against the chromes; this pins the value.
    expect(resolve("--shadow-overlay")).toBe("0 24px 60px rgba(20, 21, 20, 0.28)");
    expect(property(".overlay-surface", "box-shadow")).toBe("var(--shadow-overlay)");
  });

  it("draws the scrim from the same ink, and from no token at all", () => {
    // Deliberately a literal rather than a custom property. Thirteen dialogs used to
    // mix their own out of `color-mix(in srgb, var(--tervin-bg) N%, transparent)`, and
    // the opacity drift — 60, 70 and 72 — was the smaller half of that bug: a scrim
    // derived from `--bg` is derived from the chrome, and under Paper it would have
    // laid a *light* film over the app and brightened what it exists to push back. A
    // token here would be a scrim that moves with the chrome, which is the same defect
    // with one level of indirection in front of it.
    expect(property(".overlay-scrim", "background")).toBe("rgba(20, 21, 20, 0.42)");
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

  it("puts a section one step above it, on the 18px rung the type table publishes", () => {
    // This used to assert `--text-heading`, an alias of the 14px subsection rung. Spec
    // 20.10.6 deleted the alias: all three of its call sites were the section heading in
    // Settings and in Onboarding, drawn at 14 *above* `Field` labels at 16, and they are
    // `.section-title` at 18 now. The rung it aliased is untouched and still read by the
    // document viewer; what left is the second name for it.
    expect(resolve("--text-section")).toBe("18px");
    expect(resolve("--text-subsection")).toBe("14px");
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
    // was a second name for the 14px subsection rung, and every surface written against
    // it was a section heading that has since moved to 18. Nine names now, eight values.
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
      "--text-body: 13px",
      "--text-chip: 10.5px",
      "--text-control: 12.5px",
      "--text-meta: 11.5px",
      "--text-secondary: 12px",
      "--text-section: 18px",
      "--text-subsection: 14px",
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
