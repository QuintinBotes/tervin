/**
 * One overlay card, read back out of every surface that draws one.
 *
 * Spec 20.7 gave the product one scrim. It did not give it one *card*: nineteen
 * dialogs open over that scrim and thirteen of them wrote the card themselves —
 * `background` + `border` + `borderRadius` + `overflow` in a `style={{ … }}`, four
 * lines that look like layout and are actually a surface definition. Three fills were
 * in use across those thirteen (`--tervin-panel` nine times, `--tervin-raised` three,
 * `--tervin-overlay` in the six that used the class), and not one of the thirteen had
 * the shadow, because a shadow is the one part of the recipe nobody remembers to
 * copy.
 *
 * Under Graphite that reads as a slightly inconsistent set of dark cards. Under Paper
 * it is a real defect and it points two ways at once: `--tervin-panel` is `#F8F6F1`
 * against a `#F2EFE8` page — four levels of separation and no shadow, so the dialog
 * barely lifts off what it is covering — while `--tervin-raised` is `#EDE9E0`, which
 * is *darker* than the page, so the palette and the approval sheet sank into it while
 * the other nine floated. Two of nineteen overlays behaving differently from the rest,
 * under one chrome only, is exactly the class of thing a component's own copy of a
 * surface produces and nothing catches.
 *
 * So the card is `.overlay-surface`, the geometry stays at the call site, and this
 * file is the mechanism: a fourteenth dialog written with its own four lines fails
 * here naming its file and line, rather than looking right to whoever wrote it.
 *
 * **What this cannot say.** Nothing renders here. jsdom is not even loaded: this is a
 * text scan over the shipped sources and the stylesheet, so it is a claim about which
 * declaration a dialog reaches for and what the stylesheet gives it — never about
 * pixels. `components/overlays.dom.test.tsx` makes the same claim against a mounted
 * DOM, where the card is found by walking the scrim rather than by reading text.
 *
 * The corner, at least, is no longer only a declaration.
 * `tests/e2e/appearance.e2e.ts`'s `an_overlay_draws_the_corner_its_token_specifies`
 * opens the palette, Settings and the keyboard reference in the real window and reads
 * the computed `border-radius` off each card, against `--radius-modal` as that same
 * document resolves it. That is the half neither this file nor jsdom can reach, since
 * neither expands a `var()`; what it costs is a desktop run, which is why the scan here
 * stays as the fast check that a fourteenth dialog has not written its own four lines.
 *
 * And the shadow — the one claim in this file that no declaration can settle, because
 * "the card lifts off the page" is not a value anything can be compared against — is
 * now a committed picture. `tests/e2e/baselines/<chrome>/key-reference@1440.png` is one
 * card photographed with a 60px margin so `--shadow-overlay` is inside the frame, and
 * `tests/e2e/visual.e2e.ts` requires it to match on every desktop run. One card, not
 * nineteen: that picture is what says the shared rule still paints a shadow, and this
 * file is what says the other eighteen still use the shared rule.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DESIGN = new URL("./", import.meta.url).pathname;
const SRC = join(DESIGN, "..");

/**
 * Comments blanked rather than removed, so every line number below still points at
 * the real file.
 *
 * Blanking matters more here than in most scans: the prose in this repository quotes
 * the very declarations it is explaining — `.overlay-surface`'s own comment names
 * `--radius-panel`, and the note beside `--radius-modal` names both tokens, so a scan
 * that read comments would fail the stylesheet against its own documentation.
 */
function blankComments(text: string, lineComments: boolean): string {
  let out = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
  if (lineComments) out = out.replace(/\/\/[^\n]*/g, (m) => " ".repeat(m.length));
  return out;
}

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
  text: blankComments(readFileSync(path, "utf8"), true),
}));

const CSS = blankComments(readFileSync(join(DESIGN, "base.css"), "utf8"), false);

/**
 * The Glow component sheet, read for the second overlay card the product now has.
 *
 * A separate constant rather than concatenating the two, because every assertion above is
 * about `base.css` and a rule found in the wrong file would be a failure nobody could
 * locate from the message.
 */
const GLOW_CSS = blankComments(
  readFileSync(join(DESIGN, "glow", "glow.css"), "utf8"),
  false,
);

/** `file:line` for an index into a file's text, so a failure names where to look. */
function at(name: string, text: string, index: number): string {
  return `${name}:${text.slice(0, index).split("\n").length}`;
}

/**
 * Read a balanced `{ … }` starting at `open`, which must be the index of the `{`.
 *
 * A brace walk rather than a regex, because a JSX style object holds arrow functions
 * and template literals and a lazy `\{[^}]*\}` stops at the first inner brace — which
 * in practice is `var(--tervin-${tone})` and would silently truncate the one attribute
 * this file most needs to read in full.
 */
function balanced(text: string, open: number): string {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return text.slice(open, i + 1);
  }
  return text.slice(open);
}

/** An attribute value written either `="…"` or `={…}`, read from just after the `=`. */
function attributeValue(text: string, after: number): { value: string; end: number } {
  if (text[after] === '"') {
    const close = text.indexOf('"', after + 1);
    return { value: text.slice(after + 1, close), end: close + 1 };
  }
  const body = balanced(text, after);
  return { value: body, end: after + body.length };
}

/**
 * Every overlay card in the product: the first classed element inside a scrim.
 *
 * The card is found by taking the next `className=` after each
 * `className="overlay-scrim"`, which is the structure all nineteen dialogs share — a
 * fixed full-window scrim wrapping exactly one box. A dialog that nests differently
 * fails the assertions below rather than being skipped by them, which is the right
 * way round: a card that this cannot find is a card nothing is holding to the recipe,
 * and the fix is to say so here rather than to loosen the walk.
 */
type Card = { where: string; file: string; className: string; style: string };

function cards(): Card[] {
  const out: Card[] = [];
  for (const { name, text } of SOURCES) {
    const scrim = /className="overlay-scrim"/g;
    for (let m = scrim.exec(text); m !== null; m = scrim.exec(text)) {
      const marker = "className=";
      const classAt = text.indexOf(marker, m.index + 1);
      if (classAt === -1) {
        out.push({ where: at(name, text, m.index), file: name, className: "", style: "" });
        continue;
      }
      const cls = attributeValue(text, classAt + marker.length);

      // The card's own `style`, if it has one. Bounded by the next `<`, which opens a
      // child element — a `style={{ … }}` past that point belongs to the child. The
      // attributes that legitimately sit between them (`onClick`, `role`, `tabIndex`)
      // contain no `<`; an arrow function's `=>` is the only near miss and it is a `>`.
      const styleAt = text.indexOf("style={{", cls.end);
      const childAt = text.indexOf("<", cls.end);
      const style =
        styleAt !== -1 && (childAt === -1 || styleAt < childAt)
          ? balanced(text, styleAt + "style=".length)
          : "";

      out.push({ where: at(name, text, classAt), file: name, className: cls.value, style });
    }
  }
  return out;
}

const CARDS = cards();

/**
 * The property names a JSX style object declares, with string literals removed first.
 *
 * Values carry colons of their own — `"var(--tervin-line)"` does not, but a
 * `background: "url(…)"` or a template literal easily could — so the strings go before
 * the property names are read out, which leaves a false positive impossible and a
 * false negative confined to a property whose name was itself computed.
 */
function declares(style: string): string[] {
  const bare = style.replace(/"[^"]*"|'[^']*'|`[^`]*`/g, '""');
  return [...bare.matchAll(/(?:^|[{,\s])([A-Za-z][A-Za-z0-9]*)\s*:/g)].map((m) => m[1]!);
}

/** A declaration's value in a `base.css` rule, whitespace collapsed. */
function property(selector: string, name: string): string | null {
  return declared(CSS, selector, name);
}

/** The same, in the Glow component sheet. */
function glowProperty(selector: string, name: string): string | null {
  return declared(GLOW_CSS, selector, name);
}

/** One declaration in one rule of one sheet, whitespace collapsed. */
function declared(css: string, selector: string, name: string): string | null {
  const rule = new RegExp(`(?:^|\\})[^{}]*${selector}\\s*\\{([^}]*)\\}`, "m").exec(css);
  if (rule === null) return null;
  const found = new RegExp(`(?:^|;)\\s*${name}\\s*:([^;]*)`).exec(rule[1]!);
  return found === null ? null : found[1]!.replace(/\s+/g, " ").trim();
}

describe("the one overlay card", () => {
  it("finds_every_dialog_the_product_opens_so_the_scan_cannot_pass_by_finding_none", () => {
    // A scan whose corpus quietly went empty passes everything. Sixteen is what the tree
    // holds today, one fewer than before Settings became a surface and two fewer than
    // before the Unicode picker went; the assertion is a floor rather than a count,
    // because adding a dialog is a normal thing to do and removing most of them is not.
    //
    // Fifteen since spec 048 phase 2: the command palette left this census for the stock
    // Dialog (`components/ui/command.tsx`), whose card is held by the new system's own
    // tests. It is a dialog leaving the old recipe, not a scan that stopped finding it.
    // Phase 7 moves the rest onto the new system one file at a time (the approval sheet is
    // held by `tailwind-usage.test.ts` now), so the floor is what still wears the old card.
    expect(CARDS.length).toBeGreaterThanOrEqual(5);
    expect(CARDS.map((c) => c.file)).not.toContain("components/CommandPalette.tsx");

    // Spec 20.10.1's own list, by file, so a failure below has somewhere to start and
    // so a surface being renamed out of this scan is visible rather than silent.
    // `SettingsPanel.tsx` left it in phase 2b: it draws a surface now rather than a card
    // over one, which is a dialog leaving the census rather than a scan that stopped
    // finding it.
    const files = new Set(CARDS.map((c) => c.file));
    expect([...files].sort()).toEqual(
      expect.arrayContaining([
        "App.tsx",
        // CommandHistory, DirectoryJump and SavedCommands left in phase 7: they are on the
        // stock Dialog now and `tailwind-usage.test.ts` holds them.
      ]),
    );
  });

  it("draws_every_one_of_them_on_one_of_the_two_cards_this_product_has", () => {
    // **Two recipes, and this test says so rather than counting one.** `.overlay-surface`
    // is the card thirteen dialogs each used to write for themselves; `.glow-modal` is the
    // Glow library's, and the two stand side by side for as long as the transition lasts,
    // because a vocabulary that replaces another cannot be finished by deleting anything
    // until the last reader of the old one has moved. When the last legacy dialog is
    // re-composed, `.overlay-surface` goes and this list is one name again.
    //
    // What has not been relaxed is the thing the file exists for: a dialog still may not
    // write its own fill, edge, corner and shadow. Two named classes is two recipes each
    // held in a stylesheet and each asserted below; a fourteenth dialog with four inline
    // declarations still fails here naming its file and line.
    const CARDS_IN_USE = ["overlay-surface", "glow-modal"];
    const rogue = CARDS.filter(
      (c) => !CARDS_IN_USE.some((known) => c.className.includes(known)),
    ).map((c) => `${c.where} ${JSON.stringify(c.className)}`);
    expect(
      rogue,
      `A dialog opened over the scrim wearing neither ${CARDS_IN_USE.join(" nor ")}, so ` +
        `it has a fill, an edge, a corner and a shadow of its own. Thirteen did, in three ` +
        `different fills and with the shadow on none of them, and under Paper that ` +
        `left two of nineteen overlays darker than the page they float over.`,
    ).toEqual([]);

    // Both recipes are in use, so neither name is permission nothing exercises. The Glow
    // one is a single card today and it is the one the surfaces are being re-composed onto.
    for (const known of CARDS_IN_USE) {
      expect(
        CARDS.some((c) => c.className.includes(known)),
        `no dialog wears .${known} any more; delete it from CARDS_IN_USE and from the ` +
          `stylesheet, or restore the dialog it was written for`,
      ).toBe(true);
    }
  });

  it("leaves_the_fill_the_edge_the_corner_and_the_shadow_to_the_stylesheet", () => {
    // Geometry stays at the call site — a dialog's width and height are its own — and
    // the material does not. This is the same split spec 20.5 made for `.well-strip`
    // and 20.8 made for `.zone-bar`: the class owns colour, the call site owns shape.
    const OWNED = ["background", "backgroundColor", "border", "borderRadius", "boxShadow"];
    const overridden = CARDS.flatMap((c) =>
      declares(c.style)
        .filter((prop) => OWNED.includes(prop))
        .map((prop) => `${c.where} ${prop}`),
    );
    expect(
      overridden,
      `An overlay card redeclared part of .overlay-surface inline. The four values are ` +
        `one recipe in one place; a card that writes its own is how the product ended ` +
        `up with three overlay fills and a shadow on none of them.`,
    ).toEqual([]);
  });

  it("permits_no_old_card_to_recolour_its_edge", () => {
    // `borderColor` is deliberately not on the list above. The one card that recoloured
    // its edge was the approval sheet, and it left this census in phase 7: its attention
    // frame is now the new system's, and `tailwind-usage.test.ts` allows `--attention`
    // only in the waiting components. A card here doing it would be decoration.
    const recoloured = CARDS.filter((c) => declares(c.style).includes("borderColor")).map(
      (c) => c.file,
    );
    expect(recoloured).toEqual([]);
  });

  it("writes_the_overlay_corner_and_the_one_shadow_in_the_stylesheet_and_nowhere_else", () => {
    // The complement of the assertion above, over the whole tree rather than over the
    // cards: `--radius-modal` and `--shadow-overlay` name an overlay, so a component
    // reading either is a component drawing an overlay somewhere this scan does not
    // walk. Both were live in production before this slice: seven dialogs wrote the
    // overlay corner inline, which is how the product carried two overlay corners at once
    // until spec 20.7 merged them.
    const reached = SOURCES.flatMap(({ name, text }) =>
      [...text.matchAll(/--(?:radius-modal|shadow-overlay)/g)].map((m) => at(name, text, m.index)),
    );
    expect(
      reached,
      `A component named an overlay-only token. The corner and the shadow belong to ` +
        `.overlay-surface; a call site that reaches for either is drawing a second ` +
        `overlay the stylesheet does not know about.`,
    ).toEqual([]);
  });

  it("pins_the_material_the_card_is_made_of_under_every_chrome", () => {
    // The values themselves, so that "every dialog reads one rule" and "the rule says
    // the right thing" are two failures rather than one. The fill is `--tervin-overlay`
    // and not `--tervin-panel`: `overlay` is the token every chrome declares *for* this
    // surface, and under Paper it sits between the page and the panel, which is what
    // makes a floating card read as floating rather than as a brighter panel.
    //
    // The shadow is the chrome's third elevation rung, and the flat chromes still write
    // the exact `0 24px 60px rgba(4, 4, 6, 0.28)` this line used to pin: `rgb(4, 4, 6)`
    // sits below the alt-screen well and is the same ink their scrim is drawn from, so an
    // overlay's wash and its edge are one material at two alphas. Glow states a deeper one
    // because a card has to lift off a near-black glass page, and a literal here would
    // have forced one answer on three chromes that do not have the same page.
    //
    // So the name is asserted rather than the value. `design/token-values.test.ts` holds
    // which rung `--shadow-overlay` points at, `design/geometry.test.ts` holds that this
    // is the only rule in the stylesheet raised at all, and `docs/DESIGN.md`'s token table
    // carries the three values.
    expect(property(".overlay-surface", "background")).toBe("var(--tervin-overlay)");
    expect(property(".overlay-surface", "border")).toBe("1px solid var(--tervin-line)");
    expect(property(".overlay-surface", "box-shadow")).toBe("var(--shadow-overlay)");
    expect(property(":root", "--shadow-overlay")).toBe("var(--tervin-elevation-3)");
    // The corner is pinned in `token-values.test.ts`, which owns the radius vocabulary
    // and records why the modal's corner and the panel's survive as two names. Asserted
    // here only as the link between the two files, not as a second copy of the number.
    expect(property(".overlay-surface", "border-radius")).toBe("var(--radius-modal)");
  });

  it("pins_the_glow_card_to_the_same_corner_and_the_same_rung_from_its_own_sheet", () => {
    // The second recipe, held to the same four questions as the first: what is it made of,
    // where does its corner come from, and how far off the page does it sit. The values are
    // deliberately the *same names* rather than the same numbers, `--radius-modal` and
    // `--tervin-elevation-3`, because a second card at a second corner would be the drift
    // this file exists to catch arriving as a whole vocabulary rather than as one dialog.
    //
    // What differs from `.overlay-surface`, and differs on purpose, is the edge: the Glow
    // dialog is outlined in the accent at 35%, which is `Tervin.dc.html`'s own
    // `1px solid rgba(139,92,246,.35)`. A modal is the one surface in the product that has
    // taken the whole window, and the accent on its edge is what says so.
    expect(glowProperty(".glow-modal", "border-radius")).toBe("var(--radius-modal)");
    expect(glowProperty(".glow-modal", "box-shadow")).toBe("var(--tervin-elevation-3)");
    expect(glowProperty(".glow-modal", "background")).toBe("var(--tervin-overlay)");
    expect(glowProperty(".glow-modal", "border")).toBe(
      "1px solid color-mix(in srgb, var(--tervin-accent) 35%, transparent)",
    );
    // And the wash under it is `base.css`'s, at one value, with one fade on it. This is the
    // half that makes two cards a transition rather than a second overlay system.
    expect(property(".overlay-scrim", "background")).toBe("var(--tervin-scrim)");
  });
});

describe("a dialog's heading", () => {
  it("wears_the_title_role_rather_than_a_bold_with_a_size_written_on_it", () => {
    // Four dialog headings in the product and, before this slice, two treatments:
    // `<strong className="title">` on the approval sheet, and `<strong style={{
    // fontSize: "var(--text-subsection)" }}>` on the three confirmations, which are
    // close-a-tab, paste-many-lines and open-a-path-outside-the-project. The second is
    // 14px at the user agent's `bolder`, which against this product's 400 body is
    // **700**, and there is no 700 file bundled: it was drawn synthetically or out of
    // the 600 face, at a size no role declares. Spec 20.6 moved six titles onto `.title`
    // for exactly this reason and left these three, because their size differed; the
    // size differing was the defect.
    //
    // Scanned over every `<strong>` rather than over headings only, because "a bold
    // element with a size written on it" is the shape of the mistake and a scan that
    // knew which ones were headings would have to be told, which is the thing that
    // goes out of date.
    //
    // **One heading problem inside an overlay is deliberately left standing, and it is
    // recorded here rather than left to be found.** Settings draws two section
    // headings — "macOS" and "Tervin" — as a `<div>` at `--text-heading` and 600, which
    // is 14px, while the forty `Field` labels *underneath* them are `.title` at 16px.
    // That is a section named smaller than the groups inside it. Neither half is
    // obviously the one to move: `Field`'s 16/600 predates spec 20 and 20.6 pinned it
    // as `.title` deliberately, and forty call sites in one dialog is not a change to
    // make in a slice about the card. Spec 20.10.6 owns Settings and owns this.
    const sized = SOURCES.flatMap(({ name, text }) =>
      [...text.matchAll(/<strong[^>]*\bfontSize\b/g)].map((m) => at(name, text, m.index)),
    );
    expect(
      sized,
      `A bold element carries its own font size. A heading is a role — .title is 16px ` +
        `at 600 with -0.01em — and a <strong> with a size on it is that role written ` +
        `at one call site, in a weight nothing declares.`,
    ).toEqual([]);

    // The complement: `MarkdownView` sets `fontWeight: 600` on the `<strong>` a
    // document's own `**bold**` renders to, which is allowed and is not this defect —
    // it corrects the user agent's 700 down to the one weight of Plex Sans that ships,
    // and it sets no size, because a rendered document keeps its own scale.
    // Redrawn, `MarkdownView` writes that weight as `font-semibold` on the `<strong>`, so
    // no source carries an inline `fontWeight` there any more and the list is empty.
    const weighted = SOURCES.filter(({ text }) => /<strong[^>]*\bfontWeight\b/.test(text)).map(
      (s) => s.name,
    );
    expect(weighted).toEqual([]);
  });
});
