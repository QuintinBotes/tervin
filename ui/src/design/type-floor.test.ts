/**
 * No text in the interface is drawn below 10.5px.
 *
 * The design system lost an argument with itself and the implementation took the
 * losing side. `docs/DESIGN.md` sets 10.5px as the smallest size anywhere, then
 * specified a 10px event tag four screens later, and `--text-tag` shipped at 10px
 * for the whole life of the token. Underneath that, three sizes had gone in inline
 * without passing through the scale at all: a 9px disclosure triangle in the file
 * tree, a 10px `remote` badge on a pane header, a 10px theme caption in Settings.
 * A number written straight into a `style` prop is read by no stylesheet and
 * reviewed against no scale.
 *
 * This is a failure with no mechanical symptom. Sub-floor text renders, lays out,
 * and passes every other test in this suite; the only consequence is that the
 * smallest type in the product is smaller than the smallest type the product
 * permits, which nobody sees on the display it was written on and everybody sees on
 * a laptop in daylight. Like `tokens.test.ts` and `components/reachable.test.ts`,
 * this is the test for the class rather than for the three instances.
 *
 * Static, because that is where the evidence is. jsdom performs no layout and
 * resolves no `var()`, so a mounted component cannot be asked what size it renders
 * at — and two of the three call sites above live in components
 * `surfaces.dom.test.tsx` never mounts, so for those a source scan is the only proof
 * available. What a source scan can establish is that no number below the floor is
 * written anywhere, which is the whole of the claim.
 *
 * What a green run here does not mean: that a size above the floor is the right
 * size, or anything whatsoever about the terminal, whose size belongs to the user
 * and is exempted below by name.
 *
 * "That the WebView draws what it parsed" was on that list until spec 23.7.3 and is
 * not any more. `tests/e2e/appearance.e2e.ts`'s
 * `no_text_in_the_chrome_renders_below_the_floor` walks every element under `#root`
 * in the real window — bare and with each of three overlays open, under both
 * chromes — and reads `font-size` as the browser computed it, which catches a size
 * arriving through a `var()` this file cannot resolve. It exempts the terminal by
 * element rather than by source line; the two exemptions are the same decision
 * written for the two things each file can see.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DESIGN = new URL("./", import.meta.url).pathname;
const SRC = join(DESIGN, "..");
const REPO = join(SRC, "..", "..");

/** docs/DESIGN.md line 67. Asserted against the document itself further down. */
const FLOOR = 10.5;

/**
 * Font sizes in `ui/src` that set the terminal's type rather than Tervin's chrome.
 *
 * The floor is a claim about the interface Tervin draws, and the terminal is not it.
 * Settings owns `appearance.fontSize`, App.tsx pushes that into `--font-mono-size`
 * and TerminalPane pushes it into xterm's own options, and the range the user is
 * offered runs from 9. Clamping their choice up to the chrome floor would be Tervin
 * overriding a setting somebody made deliberately — 9px terminal text is a
 * preference, not a design defect — so these are exempted rather than raised.
 *
 * Keyed by the source line and not by line number: inserting code above one of these
 * must not turn this red, and rewriting one must. Every entry is required to match
 * something, asserted below, because an exemption that has stopped matching silently
 * covers whatever moves in underneath it.
 */
const TERMINAL_TEXT = new Set([
  // The three keyboard actions on the terminal size: larger, smaller, reset to the
  // default. 9 is the bottom of the range the user is allowed, written here rather
  // than derived from FLOOR precisely because the two numbers are unrelated.
  "App.tsx: s.setAppearance({ fontSize: Math.min(s.appearance.fontSize + 1, 32) });",
  "App.tsx: s.setAppearance({ fontSize: Math.max(s.appearance.fontSize - 1, 9) });",
  "App.tsx: s.setAppearance({ fontSize: 13 });",
  // Copied from one pane to its duplicate, along with the rest of what makes that
  // pane what it is. Still the terminal's own size, one pane over.
  "App.tsx: fontSize: source.fontSize,",
  // Session restore clearing the default profile's override off a restored pane before
  // that pane's own profile is applied over the top. An absent size is not a size: it
  // is what `paneAppearance` reads as "follow the workspace".
  "App.tsx: fontSize: undefined,",
  // The Settings slider that writes the value, and the live sample drawn beside it,
  // which has to render at the size being chosen or it is not a sample.
  "components/SettingsPanel.tsx: onChange={(e) => s.setAppearance({ fontSize: Number(e.target.value) })}",
  "components/SettingsPanel.tsx: fontSize: a.fontSize,",
  // xterm's own option, at construction and on every appearance change. This one is
  // not CSS at all: it is the cell metric the renderer measures the grid from. Both
  // now read a resolved pair rather than the record, because a terminal profile can
  // override the size on one pane; the value is still the terminal's own.
  "components/TerminalPane.tsx: fontSize: fontRef.current.fontSize,",
  "components/TerminalPane.tsx: term.options.fontSize = pane.fontSize;",
  // The subscription that resolves it, and the parameter it arrives on. Neither is a
  // size: one is a selector and one is a type annotation.
  "components/TerminalPane.tsx: const fontSize = useWorkspace(",
  "components/TerminalPane.tsx: pane: { paletteId: string; chromeId: string; fontFamily: string; fontSize: number },",
  // The field on the Appearance record and its default. `fontSize: number;` is a
  // type annotation rather than a size, and is listed for the same reason as the
  // rest: this scan reads the shape, not the meaning, so the exemption has to say
  // which of the two it is.
  "lib/store.ts: fontSize: number;",
  "lib/store.ts: fontSize: 13,",
  // Where a terminal profile's size override is merged and where it is copied onto a
  // pane. Both are the terminal's size taking a second route, and the range a profile
  // may ask for is the one the slider offers — `FONT_SIZE_RANGE` in
  // `session-manager`, which is what refuses anything outside it.
  "lib/store.ts: ): { paletteId: string; chromeId: string; fontFamily: string; fontSize: number } {",
  "lib/store.ts: fontSize: pane?.fontSize ?? appearance.fontSize,",
  "lib/store.ts: ...(profile.font_size ? { fontSize: profile.font_size } : {}),",
  // The profile editor in Settings. Every one of these is the *string* a form holds
  // while a size is being typed, including the empty string that means "leave it to
  // the workspace" — none of them is a size this file could measure.
  "components/SettingsPanel.tsx: fontSize: string;",
  'components/SettingsPanel.tsx: fontSize: "",',
  'components/SettingsPanel.tsx: fontSize: profile.font_size ? String(profile.font_size) : "",',
  "components/SettingsPanel.tsx: onChange={(e) => setDraft({ ...draft, fontSize: e.target.value })}",
  // The same six, one directory over, now that Settings is a surface composed from the
  // Glow library: the slider that writes the terminal's size and the sample drawn at it,
  // and the four in the profile editor that are the *string* a form holds while a size is
  // being typed. `SettingsPanel.tsx`'s entries above stay until 2c retires the file, and
  // both are required to match, so a stale pair fails rather than covering what moves in.
  "surfaces/settings/appearance.tsx: fontSize: a.fontSize,",
  "surfaces/settings/appearance.tsx: onChange={(e) => s.setAppearance({ fontSize: Number(e.target.value) })}",
  // The profile form's three, which moved out of the section that draws them and into
  // `useSettings.ts` with the rest of the derivations the surfaces template keeps out of a
  // component. Each is still the *string* a form holds while a size is being typed.
  "surfaces/settings/useSettings.ts: fontSize: string;",
  'surfaces/settings/useSettings.ts: fontSize: "",',
  'surfaces/settings/useSettings.ts: fontSize: profile.font_size ? String(profile.font_size) : "",',
  "surfaces/settings/terminal.tsx: onChange={(e) => setDraft({ ...draft, fontSize: e.target.value })}",
]);

/**
 * Custom properties read as a font size that no stylesheet defines, with the reason
 * each is a size this file must not judge.
 *
 * `tokens.test.ts` already proves every name resolves to something; this is the
 * narrower question of what the something is. A property written from TypeScript
 * carries a value no static scan can see, so the choice is between exempting it by
 * name with a reason and having the scan quietly skip it.
 */
const RUNTIME_SIZES = new Map([
  [
    "--font-mono-size",
    "the terminal's size, written by App.tsx:92 from appearance.fontSize — the same " +
      "user setting the exemptions above cover, reaching CSS by a second route",
  ],
]);

/** A `font-size` declaration, value captured up to the terminator. */
const CSS_SIZE = /font-size\s*:\s*([^;}]+)/g;

/**
 * A font size written from TypeScript, as an inline style or as an xterm option.
 *
 * The value is captured up to the first comma, semicolon, newline or closing brace,
 * which truncates an expression containing a comma — `Math.max(…, 9)` arrives here
 * as `Math.max(…`. That is deliberate: a truncated expression is not a number, so it
 * lands in the unresolved report and gets accounted for by a person, which is the
 * right outcome for an expression too complicated for a regex to evaluate.
 */
const TS_SIZE = /fontSize\s*[:=]\s*([^,;\n}]+)/g;

/** `12`, `"12px"`, `10.5`, `"10.5px"`. */
const NUMBER = /^"?(\d+(?:\.\d+)?)(?:px)?"?$/;

/** `var(--text-chip)`, quoted or not. */
const TOKEN = /^"?var\(\s*(--[A-Za-z0-9_-]+)\s*\)"?$/;

/** A `:root` custom property declaration, with its value. */
const CSS_DECLARATION = /^[ \t]*(--[A-Za-z0-9_-]+)\s*:\s*([^;]+);/gm;

/**
 * Comments blanked instead of removed, so every line number this file reports still
 * points at the line the reader will open.
 *
 * Done for CSS and not for TypeScript, and the asymmetry is on purpose. A CSS
 * comment quoting a declaration is normal in `base.css`, where nearly every token
 * carries a paragraph. A TypeScript comment containing `fontSize:` would be read as
 * a call site and fail this test — a false alarm, but a loud one whose fix is to
 * reword a sentence. Stripping `//` comments to avoid it would mean cutting at a
 * `//` inside a string literal, and a URL in the wrong place would take a real call
 * site out of the scan with nothing to show for it. Loud beats silent.
 */
function withoutComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "));
}

const BASE_CSS = withoutComments(readFileSync(join(DESIGN, "base.css"), "utf8"));

function lineOf(text: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index; i += 1) if (text[i] === "\n") line += 1;
  return line;
}

interface Declaration {
  value: string;
  line: number;
}

/** Every custom property `base.css` declares, in declaration order. */
function baseDeclarations(): Map<string, Declaration> {
  const out = new Map<string, Declaration>();
  for (const match of BASE_CSS.matchAll(CSS_DECLARATION)) {
    out.set(match[1]!, { value: match[2]!.trim(), line: lineOf(BASE_CSS, match.index) });
  }
  return out;
}

const DECLARED = baseDeclarations();

/**
 * The pixel value a token holds, following aliases.
 *
 * `--text-tag` is `var(--text-chip)` is `10.5px`, and the scale is written that way
 * on purpose — two literals holding one value drift apart, which is the drift this
 * file exists because of. Returns null for anything that is not a length: a stack, a
 * colour, or a chain ending at a property written from TypeScript.
 */
function resolvePx(value: string, depth = 0): number | null {
  if (depth > 8) return null;
  const trimmed = value.trim();
  const literal = NUMBER.exec(trimmed);
  if (literal) return Number(literal[1]);
  const alias = TOKEN.exec(trimmed);
  if (!alias) return null;
  const next = DECLARED.get(alias[1]!);
  return next ? resolvePx(next.value, depth + 1) : null;
}

/** Every source file that can carry a font size. */
function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.(tsx?|css)$/.test(entry.name) && !entry.name.includes(".test.")) {
      out.push(path);
    }
  }
  return out;
}

interface Occurrence {
  /** Path relative to `ui/src`. */
  file: string;
  line: number;
  /** The captured value expression, trimmed. */
  raw: string;
  /** The whole source line, trimmed — the key the exemptions are written against. */
  source: string;
}

function occurrences(): { sizes: Occurrence[]; fileCount: number } {
  const sizes: Occurrence[] = [];
  const files = walk(SRC);

  for (const file of files) {
    const isCss = file.endsWith(".css");
    const text = isCss ? withoutComments(readFileSync(file, "utf8")) : readFileSync(file, "utf8");
    const lines = text.split("\n");
    const short = file.slice(SRC.length + 1);

    for (const match of text.matchAll(isCss ? CSS_SIZE : TS_SIZE)) {
      const line = lineOf(text, match.index);
      sizes.push({
        file: short,
        line,
        raw: match[1]!.trim(),
        source: lines[line - 1]!.trim(),
      });
    }
  }

  return { sizes, fileCount: files.length };
}

const { sizes, fileCount } = occurrences();

/** An occurrence the exemption list covers, and which entry covered it. */
function exemption(size: Occurrence): string {
  return `${size.file}: ${size.source}`;
}

const CHROME = sizes.filter((size) => !TERMINAL_TEXT.has(exemption(size)));

describe("the 10.5px type floor", () => {
  it("draws no interface text below it", () => {
    const below: string[] = [];

    // Call sites carrying a literal. A call site reading a token is not measured
    // here — the token is measured once, below, where the value is actually
    // written. Checking both would report every reader of a bad token as its own
    // violation and bury the one line that has to change.
    for (const size of CHROME) {
      const literal = NUMBER.exec(size.raw);
      if (literal && Number(literal[1]) < FLOOR) {
        below.push(`${size.file}:${size.line} — ${literal[1]}px`);
      }
    }

    // The scale itself. Every rung, whether or not anything reads it today: a rung
    // below the floor is a violation waiting for its first call site, and
    // `--text-tag` sat at 10px through four surfaces being built against it.
    for (const [name, declaration] of DECLARED) {
      if (!name.startsWith("--text-")) continue;
      const px = resolvePx(declaration.value);
      if (px !== null && px < FLOOR) {
        below.push(`design/base.css:${declaration.line} — ${name}: ${px}px`);
      }
    }

    expect(
      below.sort(),
      `Text below the ${FLOOR}px floor docs/DESIGN.md sets. Nothing breaks — it ` +
        `renders and lays out — which is why this needs a test rather than an eye: ` +
        `the smallest type in the product ends up smaller than the smallest type ` +
        `the product allows. Use a --text-* token; if the size is the terminal's ` +
        `rather than the interface's, exempt it in TERMINAL_TEXT with the reason.`,
    ).toEqual([]);
  });

  it("resolves every font size it finds, or has it named as the terminal's", () => {
    // The blind spot this closes: a size written as an expression cannot be compared
    // to anything, so without this it would pass the assertion above by being
    // invisible to it. Same shape as the interpolated-token report in tokens.test.ts
    // — a list a person has to edit rather than a check that quietly skips.
    const unresolved = CHROME.filter((size) => {
      if (NUMBER.test(size.raw)) return false;
      const token = TOKEN.exec(size.raw);
      if (!token) return true;
      // A token with a value in base.css is measured by the assertion above. One
      // without has to be a runtime property, named with its reason.
      return !DECLARED.has(token[1]!) && !RUNTIME_SIZES.has(token[1]!);
    }).map((size) => `${size.file}:${size.line} — ${size.raw}`);

    expect(
      unresolved.sort(),
      `A font size this scan cannot evaluate. It is not measured against the floor ` +
        `by anything, so it has to be resolved by a person: point it at a --text-* ` +
        `token, or add it to TERMINAL_TEXT or RUNTIME_SIZES with the reason it is ` +
        `not interface text.`,
    ).toEqual([]);
  });

  it("keeps no exemption that has stopped matching a line of source", () => {
    // An exemption outlives the line it was written for — the call site moves, or is
    // rewritten, or goes away — and then it covers whatever takes that shape next.
    // This is what stops the two lists above from becoming a place to put things.
    const matched = new Set(sizes.map(exemption));
    const stale = [...TERMINAL_TEXT].filter((entry) => !matched.has(entry));

    const readTokens = new Set(
      sizes.flatMap((size) => {
        const token = TOKEN.exec(size.raw);
        return token ? [token[1]!] : [];
      }),
    );
    const unusedRuntime = [...RUNTIME_SIZES.keys()].filter((name) => !readTokens.has(name));

    expect(
      stale,
      `An entry in TERMINAL_TEXT matches no line in ui/src. Either the line was ` +
        `rewritten, in which case update the entry, or the terminal stopped setting ` +
        `its size there, in which case delete it — a stale exemption covers the next ` +
        `thing to take that shape.`,
    ).toEqual([]);
    expect(
      unusedRuntime,
      `A property in RUNTIME_SIZES is read as a font size by nothing. It was ` +
        `exempted from the floor because no stylesheet holds its value; with no ` +
        `reader, the exemption is only a hole.`,
    ).toEqual([]);
  });

  it("holds the floor docs/DESIGN.md publishes, and finds none contradicting it", () => {
    // The floor is the document's, not this file's, so the constant is checked
    // against the sentence that sets it. The contradiction this slice removed was a
    // component paragraph specifying 10px in a document whose type section forbids
    // it, and the token following the paragraph rather than the rule.
    const design = readFileSync(join(REPO, "docs", "DESIGN.md"), "utf8");

    const stated = /Never below ([\d.]+)px anywhere/.exec(design);
    expect(stated, "docs/DESIGN.md no longer states a type floor").not.toBeNull();
    expect(
      Number(stated![1]),
      `The floor in docs/DESIGN.md and the floor this file enforces have diverged. ` +
        `The document is the authority; move FLOOR to match it, and expect call ` +
        `sites to fail.`,
    ).toBe(FLOOR);

    // The published scale.
    const rungs = [...design.matchAll(/^\| ([\d.]+)px \|/gm)].map(([, px]) => Number(px));
    expect(rungs.length, "the type scale table in docs/DESIGN.md is unreadable")
      .toBeGreaterThan(6);
    expect(rungs.filter((px) => px < FLOOR)).toEqual([]);

    // Sizes stated outside the table, in the component descriptions. Only a size
    // written next to its casing or its typeface is matched — "10.5px uppercase
    // monospace", "12.5px mono" — because a bare `9px` in that half of the document
    // is as likely to be padding as type, and a scan that cannot tell them apart
    // would have to be loosened until it caught nothing. So this covers the shape
    // the contradiction was written in, and a bare size in a component paragraph
    // stays a reading job.
    const qualified = [...design.matchAll(/([\d.]+)px\s+(?:uppercase|monospace|mono\b|bold|italic)/g)]
      .map(([whole, px]) => ({ whole, px: Number(px) }))
      .filter((size) => size.px < FLOOR);

    expect(rungs.length + qualified.length, "the component sizes are unreadable")
      .toBeGreaterThan(6);
    expect(
      qualified.map((size) => size.whole),
      `docs/DESIGN.md specifies type below the floor it sets in the same document. ` +
        `That contradiction is how --text-tag came to ship at 10px: the token ` +
        `followed the component paragraph rather than the rule.`,
    ).toEqual([]);
  });

  it("scans enough of the interface that a broken walk cannot pass silently", () => {
    // Without this, a path mistake makes every assertion above compare two empty
    // lists and the file reports success while reading nothing at all.
    expect(fileCount).toBeGreaterThan(20);
    expect(sizes.length).toBeGreaterThan(40);
    expect([...DECLARED.keys()].filter((name) => name.startsWith("--text-")).length)
      .toBeGreaterThan(8);
  });
});
