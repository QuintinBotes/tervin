/**
 * Every non-ASCII character the interface draws, measured against the faces it ships.
 *
 * `fonts.test.ts` proves the families named in the chrome stacks are families this
 * repository bundles. That is a claim about *names*. This is the claim one level
 * down, about *characters*: CSS font matching runs per codepoint, so a stack whose
 * first family is present and loaded still falls through to the next entry for every
 * character that family happens not to have. Nothing reports it. The symptom is two
 * typefaces inside one string — different cap heights, different advances — which is
 * the dependency `docs/v1/specs/20-design-pass.md` rules out: "the mono face is
 * user-selectable, so never rely on a specific advance width". (Spec 22 attributes
 * that sentence to docs/DESIGN.md, which does not contain it. It is cited here where
 * it actually is, because a rule nobody can find is not a rule.)
 *
 * It is not hypothetical. `kbd` was moved onto `--font-meta`, and the bundled IBM
 * Plex Mono latin subset has 229 codepoints and none of ⌘ ⇧ ⌥ ⌃ ↵ ← → ⇥ ⌫ ⌦ — so
 * `<kbd>⇧⌘P</kbd>` drew the P out of Plex Mono and the modifiers out of whatever the
 * platform supplied. Every test in the suite stayed green, because none of them read
 * a codepoint. This file is the one that does.
 *
 * The measurement is of the exact `.woff2` `fonts.css` names, decoded here rather
 * than assumed: WOFF2 header, table directory, brotli stream, `cmap`. No font library
 * is added for it — a coverage claim taken from a package's own metadata rather than
 * from the bytes that ship is the same shape of mistake as the one above.
 *
 * What this cannot check, and must not be read as: which face the WebView actually
 * picks. A codepoint absent from the bundled file lands somewhere in the platform's
 * fallback chain, and that chain is the operating system's, not this repository's.
 * The entries below say what was measured on macOS with `fontTools` at the time they
 * were written; the assertions are only ever about the bundled files.
 */

import { describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { DEFAULT_BINDINGS, formatChord } from "../lib/keymap";
import { STRINGS } from "../lib/strings";

const DESIGN = new URL("./", import.meta.url).pathname;
const SRC = join(DESIGN, "..");

const BASE_CSS = readFileSync(join(DESIGN, "base.css"), "utf8");
const FONTS_CSS = readFileSync(join(DESIGN, "fonts.css"), "utf8");

const require_ = createRequire(join(DESIGN, "glyphs.test.ts"));

/* ------------------------------------------------------------------ woff2 */

/**
 * The 63 table tags a WOFF2 directory can refer to by index instead of by name,
 * in the order the specification fixes. Only `cmap` is read here; the rest have to
 * be walked past, and `glyf` and `loca` have to be recognised because they are the
 * two tables whose transform flag means the opposite of everyone else's.
 */
const KNOWN_TAGS = [
  "cmap", "head", "hhea", "hmtx", "maxp", "name", "OS/2", "post", "cvt ", "fpgm",
  "glyf", "loca", "prep", "CFF ", "VORG", "EBDT", "EBLC", "gasp", "hdmx", "kern",
  "LTSH", "PCLT", "VDMX", "vhea", "vmtx", "BASE", "GDEF", "GPOS", "GSUB", "EBSC",
  "JSTF", "MATH", "CBDT", "CBLC", "COLR", "CPAL", "SVG ", "sbix", "acnt", "avar",
  "bdat", "bloc", "bsln", "cvar", "fdsc", "feat", "fmtx", "fvar", "gvar", "hsty",
  "just", "lcar", "mort", "morx", "opbd", "prop", "trak", "Zapf", "Silf", "Glat",
  "Gloc", "Feat", "Sill",
];

/** WOFF2's variable-length integer: seven bits a byte, high bit continues. */
function uintBase128(buf: Buffer, at: number): [value: number, next: number] {
  let value = 0;
  // Five bytes is the specification's own ceiling, and it is what makes a corrupt
  // stream fail here rather than spin.
  for (let i = 0; i < 5; i++) {
    const byte = buf[at + i]!;
    value = (value << 7) | (byte & 0x7f);
    if (!(byte & 0x80)) return [value >>> 0, at + i + 1];
  }
  throw new Error("malformed UIntBase128 in the WOFF2 table directory");
}

/**
 * The raw sfnt `cmap` table out of a `.woff2`.
 *
 * `cmap` is never one of WOFF2's transformed tables, so once the brotli stream is
 * out the bytes are an ordinary character map and nothing has to be reconstructed.
 * The directory still has to be walked in full: table data is concatenated in
 * directory order with no padding and no offsets, so the position of `cmap` is the
 * sum of every stored length before it.
 */
function cmapTable(file: string): Buffer {
  const buf = readFileSync(file);
  if (buf.toString("latin1", 0, 4) !== "wOF2") {
    throw new Error(`${file} is not a WOFF2 file`);
  }

  const numTables = buf.readUInt16BE(12);
  const compressedLength = buf.readUInt32BE(20);
  // The WOFF2 header is a fixed 48 bytes; the directory starts immediately after.
  let at = 48;
  const directory: { tag: string; length: number }[] = [];

  for (let i = 0; i < numTables; i++) {
    const flags = buf[at++]!;
    const index = flags & 0x3f;
    const transformVersion = flags >> 6;

    let tag: string;
    if (index === 63) {
      tag = buf.toString("latin1", at, at + 4);
      at += 4;
    } else {
      tag = KNOWN_TAGS[index]!;
    }

    let length: number;
    [length, at] = uintBase128(buf, at);

    // glyf and loca invert the convention: for those two, version 0 *is* the
    // transform and version 3 is the null one. Get this backwards and every table
    // after them is read at the wrong offset.
    const transformed = tag === "glyf" || tag === "loca"
      ? transformVersion === 0
      : transformVersion !== 0;
    if (transformed) [length, at] = uintBase128(buf, at);

    directory.push({ tag, length });
  }

  const data = brotliDecompressSync(buf.subarray(at, at + compressedLength));
  let offset = 0;
  for (const table of directory) {
    if (table.tag === "cmap") return data.subarray(offset, offset + table.length);
    offset += table.length;
  }
  throw new Error(`${file} has no cmap table`);
}

/**
 * Every codepoint a `cmap` maps to a real glyph.
 *
 * Glyph 0 is `.notdef`, the empty box, so a codepoint that maps to it is not
 * covered — counting it would report the exact failure this file exists to find as
 * a success. Formats 0, 4, 6 and 12 are the four a subsetter emits; an unknown
 * format is skipped rather than guessed at, and the subtable count assertion below
 * is what stops a font made entirely of unknown formats reading as empty coverage.
 */
function codepoints(cmap: Buffer): Set<number> {
  const covered = new Set<number>();
  const subtables = cmap.readUInt16BE(2);

  for (let i = 0; i < subtables; i++) {
    const offset = cmap.readUInt32BE(4 + i * 8 + 4);
    const format = cmap.readUInt16BE(offset);

    if (format === 0) {
      for (let code = 0; code < 256; code++) {
        if (cmap[offset + 6 + code]) covered.add(code);
      }
    } else if (format === 4) {
      const segCountX2 = cmap.readUInt16BE(offset + 6);
      const endCodes = offset + 14;
      // The `reservedPad` between the end and start arrays is why this is +2.
      const startCodes = endCodes + segCountX2 + 2;
      const deltas = startCodes + segCountX2;
      const rangeOffsets = deltas + segCountX2;

      for (let seg = 0; seg < segCountX2 / 2; seg++) {
        const end = cmap.readUInt16BE(endCodes + seg * 2);
        const start = cmap.readUInt16BE(startCodes + seg * 2);
        const delta = cmap.readInt16BE(deltas + seg * 2);
        const rangeOffset = cmap.readUInt16BE(rangeOffsets + seg * 2);
        if (start > end) continue;

        for (let code = start; code <= end; code++) {
          let glyph: number;
          if (rangeOffset === 0) {
            glyph = (code + delta) & 0xffff;
          } else {
            const at = rangeOffsets + seg * 2 + rangeOffset + (code - start) * 2;
            if (at + 1 >= cmap.length) continue;
            glyph = cmap.readUInt16BE(at);
            if (glyph) glyph = (glyph + delta) & 0xffff;
          }
          if (glyph) covered.add(code);
        }
      }
    } else if (format === 6) {
      const first = cmap.readUInt16BE(offset + 6);
      const count = cmap.readUInt16BE(offset + 8);
      for (let k = 0; k < count; k++) {
        if (cmap.readUInt16BE(offset + 10 + k * 2)) covered.add(first + k);
      }
    } else if (format === 12) {
      const groups = cmap.readUInt32BE(offset + 12);
      for (let g = 0; g < groups; g++) {
        const at = offset + 16 + g * 12;
        const start = cmap.readUInt32BE(at);
        const end = cmap.readUInt32BE(at + 4);
        const startGlyph = cmap.readUInt32BE(at + 8);
        for (let code = start; code <= end; code++) {
          if (startGlyph + (code - start)) covered.add(code);
        }
      }
    }
  }

  return covered;
}

/** The bundled faces, keyed by the family name their `@font-face` declares. */
function bundledFaces(): Map<string, Set<number>> {
  const css = FONTS_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
  const faces = new Map<string, Set<number>>();
  for (const [, body] of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const family = /font-family\s*:\s*"([^"]+)"/.exec(body!)?.[1];
    const src = /url\(\s*"([^"]+)"\s*\)/.exec(body!)?.[1];
    if (!family || !src) throw new Error("an @font-face in fonts.css has no family or url");
    // One weight per family is bundled today, so the coverage of a family is the
    // coverage of its file. If a second weight is ever added, this unions them —
    // which would be wrong, and the assertion below on the file count is what makes
    // that a failure rather than a quietly optimistic answer.
    const merged = faces.get(family) ?? new Set<number>();
    for (const code of codepoints(cmapTable(require_.resolve(src)))) merged.add(code);
    faces.set(family, merged);
  }
  return faces;
}

const FACES = bundledFaces();
const GEIST_MONO = FACES.get("Geist Mono")!;
const GEIST_SANS = FACES.get("Geist")!;

/* ----------------------------------------------------------------- the UI */

/** Every source file that can put a character on the screen. */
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

/**
 * Character to the `file:line` list it is written at — comments included.
 *
 * Deliberately, and this is the one design decision in the file worth arguing with.
 * Most of these characters appear in prose as well as on screen; this repository's
 * comments carry em dashes and arrows by the hundred. The first version of this scan
 * blanked comments out with a small state machine, and that machine was wrong: a
 * regex literal in `lib/links.ts` contains `"` and `'` inside a character class, the
 * scanner read the first as a string opening and stayed in it for fifty-eight lines,
 * and every comment in between came back as rendered text.
 *
 * A scanner that gets it wrong the other way is worse than useless here — it drops a
 * rendered character silently, which is precisely the class of failure this file
 * exists to catch. Telling a regex literal from a division needs the previous
 * significant token, which needs a JavaScript parser, which is not a dependency worth
 * taking to save a few INVENTORY lines.
 *
 * So the scan is over-inclusive on purpose: a character written only in a comment
 * still needs an entry, and its entry says so. The cost is one line of prose; the
 * alternative cost is a character on screen that nothing measured.
 */
function presentCharacters(): Map<string, string[]> {
  const found = new Map<string, string[]>();

  for (const file of walk(SRC)) {
    const short = file.slice(SRC.length + 1);
    readFileSync(file, "utf8")
      .split("\n")
      .forEach((line, index) => {
        for (const character of line) {
          if (character.codePointAt(0)! < 0x80) continue;
          const sites = found.get(character) ?? [];
          sites.push(`${short}:${index + 1}`);
          found.set(character, sites);
        }
      });
  }

  return found;
}

const PRESENT = presentCharacters();

/**
 * Every non-ASCII character written anywhere in `ui/src`, and where its glyph comes
 * from when it is drawn.
 *
 * `bundled: true` says the character is in the latin subsets `fonts.css` ships, so a
 * surface that names Plex draws it in Plex. `bundled: false` says neither bundled
 * face has it and the platform supplies it — which is a fact about the character,
 * not a defect, and the note is where the decision about it is written down. The
 * flag is asserted against the real `cmap` below, so a note cannot go stale while
 * still reading as authoritative.
 *
 * The rule for adding one: say what draws it and, if it is not bundled, why that is
 * acceptable here. "It looked fine" is not a reason; the whole point of the file is
 * that a fallback looks fine right up until the face beside it changes. A character
 * that turns out to be written only in comments says that instead, and is done.
 *
 * One class of character can never be added, and this list is not where that is
 * decided. Two emoji were once listed here — a pin and a rocket — with notes saying
 * each was a design decision somebody else would have to make. Spec 20.2 made it: both
 * are gone and `emoji.test.ts` refuses the class outright, by presentation rather than
 * by the pictographic property, so ✓ ✕ ❯ ▾ ▸ above keep passing. This file still owns
 * every other non-ASCII character, including the text-presentation pictographs that
 * rule deliberately lets through.
 */
const INVENTORY: Record<string, { bundled: boolean; note: string }> = {
  // ---- punctuation and typography, all present in both bundled faces
  "·": { bundled: true, note: "Separator between a label and its shortcut, and between Block metadata. 34 sites, the most-used non-ASCII character in the product." },
  "×": { bundled: true, note: "Multiplication sign as a use count — `×3` on a history row — not a close button." },
  "–": { bundled: true, note: "En dash. Written twice and drawn never — a numeric range in a comment in lib/links.ts and another in base.css. Listed because the scan does not read comments out, and because it is bundled either way." },
  "—": { bundled: true, note: "Em dash, the interface's own punctuation. 39 sites." },
  "“": { bundled: true, note: "Opening quote around a user's search term in six empty states, and around an invalid chord in the keymap's own error." },
  "”": { bundled: true, note: "Closing quote, the same seven." },
  "…": { bundled: true, note: "Ellipsis for truncation and for in-progress labels." },
  "−": { bundled: true, note: "Minus sign, not a hyphen, on removed-line counts in the Review surface so it aligns with the plus beside it." },
  "•": { bundled: true, note: "Bullet, and it is a mask rather than a list marker: the Glow Field's resolved note reads `resolves to sk-ant-••••4f2a`, which is the design's own way of showing which key is in play without showing the key. The string arrives already masked from the call site, so this character is what a reader sees and not what the component computes; Field.tsx writes it only in the example in its own docblock." },
  "§": { bundled: true, note: "Section sign. Drawn never: every one of them is a comment citing a section of a document, and there are over a hundred. The note used to say \"written once\" and name the single comment it came from, which stopped being true long before anyone looked. Listed because the scan does not read comments out, and because it is bundled either way." },
  "↑": { bundled: true, note: "Ahead-of-upstream count and a keyboard hint. One of only two arrows Plex has." },
  "↓": { bundled: true, note: "Behind-upstream count and a keyboard hint." },

  // ---- key caps: absent from both bundled faces, and the reason --font-keycap exists
  "⌘": { bundled: false, note: "Command. Drawn by the system mono face via --font-keycap; see base.css. No bundled face has any modifier symbol, which is why a key cap names none." },
  "⇧": { bundled: false, note: "Shift. Same face and same reason as Command." },
  "⌥": { bundled: false, note: "Option. In formatChord's table, and rendered by the two tab-move chords — ⌥⌘← and ⌥⌘→ — which are the only bindings that use it." },
  "⌃": { bundled: false, note: "Control. In formatChord's table; rendered for a ctrl-only chord." },
  "↵": { bundled: false, note: "Return, from formatChord alone. The palette used to write ⇧⌘↵ beside Zoom pane as a literal; every hint it shows is a keysFor lookup now, so this reaches the screen only through the table below." },
  "⇥": { bundled: false, note: "Tab, from formatChord. Absent from SF Mono as well, so it falls to Menlo — recorded in base.css rather than left to be discovered." },
  "⌫": { bundled: false, note: "Backspace, from formatChord and from lib/editing.ts's key names." },
  "⌦": { bundled: false, note: "Forward delete, from formatChord." },
  "←": { bundled: false, note: "Left arrow, from formatChord. Plex has up and down but neither horizontal arrow." },
  "→": { bundled: false, note: "Right arrow: formatChord, and the `old → new` in rename and diff summaries." },
  "⏎": { bundled: false, note: "Return again, written as a literal in hint strings in SearchOverlay, the Settings surface and ThreadPanel rather than coming from formatChord, which spells the same key ↵. Two glyphs for one key is a real inconsistency; it is a copy decision rather than a font one, so it is recorded here instead of being settled quietly. A fourth site was declined on that ground: CommandPalette quotes the mockup's ⌘⏎ empty-state line in a comment, and the empty state it actually draws says Return as a word." },

  // ---- marks and rules the chrome draws itself
  "▾": { bundled: false, note: "Disclosure triangle, open. Falls to the system face, where it measures 5.05px against a reserved 10px column — the column is reserved precisely so the fallback's advance cannot move anything." },
  "▸": { bundled: false, note: "Disclosure triangle, closed. Same column, same reason." },
  "✓": { bundled: false, note: "The selected agent profile, alone in its span; and a tab's activity marker, where it says the last command in that tab succeeded. The marker's span is a fixed 3ch box for exactly the reason ✕ below gets a fixed 14px one — this character and ✗ fall to the system face, and a slot that sized itself to them would move the tab's label whenever a command finished." },
  "✗": { bundled: false, note: "A tab's activity marker for a command that failed, and the only place it is written. ✕ was the alternative and is refused here: it is the close affordance at the other end of the same tab, so one row would have carried two meanings of one glyph." },
  "✕": { bundled: false, note: "Close: the search overlay's button, where it is alone, and each tab's close affordance, where it sits after a title in the same line. The title is Plex Mono and this is not, so the two are measured together — it is given a fixed 14px slot so the fallback's advance cannot move the tab beside it." },
  "⋮": { bundled: false, note: "The kebab, in design/glow/icons.tsx. The design draws the overflow affordance twice, as this character on the task card and as three SVG circles on the Threads row's button, and the card's is the one that ships, because Components.dc.html is the pixel authority for components. Being absent from both bundled faces is why `.glow-glyph-kebab` gives it a fixed 14px slot: the same treatment ✕ gets above, for the same reason, since the glyph sits at the end of a card's title row and a fallback advance would move the title beside it." },
  "─": { bundled: false, note: "Written into xterm as a session-restore rule, so it is terminal content in the user's own mono face and never touches a bundled one." },
  "❯": { bundled: false, note: "Prompt caret in the theme swatch, a miniature of a terminal, drawn in .mono — the user's face, not a bundled one." },

  // ---- the font specimen, which exists to be rendered in a face this repo does not ship
  "日": { bundled: false, note: "Specimen text in the appearance preview. It is rendered in the font the user picked, deliberately, so they can see what it covers." },
  "本": { bundled: false, note: "Specimen, as above." },
  "語": { bundled: false, note: "Specimen, as above." },
  "": { bundled: false, note: "U+E0B0, powerline separator. Private-use, so no face is required to have it — the specimen exists so the user can tell whether theirs does." },
  "": { bundled: false, note: "U+F015, Nerd Font home. Private use, same purpose." },
  "": { bundled: false, note: "U+F09B, Nerd Font git. Private use, same purpose." },
  "": { bundled: false, note: "U+F126, Nerd Font branch. Private use, same purpose." },
};

/* ---------------------------------------------------------------- the CSS */

/** The declared value of a `:root` custom property, `var()`s not followed. */
function declared(name: string): string {
  const found = new RegExp(`^\\s*${name}\\s*:\\s*([^;]+);`, "m").exec(
    BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, ""),
  );
  if (!found) throw new Error(`${name} is not declared in base.css`);
  return found[1]!.replace(/\s+/g, " ").trim();
}

/** A declaration from a type or class rule, comments stripped. */
function ruleProperty(selector: string, property: string): string {
  const chrome = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
  const rule = new RegExp(`(^|\\n)${selector}\\s*\\{([^}]*)\\}`).exec(chrome);
  if (!rule) throw new Error(`${selector} has no rule in base.css`);
  const found = new RegExp(`${property}\\s*:\\s*([^;]+);`).exec(rule[2]!);
  if (!found) throw new Error(`${selector} declares no ${property}`);
  return found[1]!.replace(/\s+/g, " ").trim();
}

/** A font stack with its `var()`s expanded, and the tokens it went through. */
function resolveStack(value: string): { stack: string; tokens: string[] } {
  const tokens: string[] = [];
  let stack = value;
  // A font stack in this repository is two levels deep at most; the bound is here
  // so a token that ever refers to itself fails instead of hanging the suite.
  for (let depth = 0; depth < 8 && /var\(/.test(stack); depth++) {
    stack = stack.replace(/var\(\s*(--[A-Za-z0-9_-]+)\s*\)/g, (_, name: string) => {
      tokens.push(name);
      return declared(name);
    });
  }
  return { stack, tokens };
}

/** The quoted entries of a stack — the specific typefaces, not the generics. */
function namedFamilies(stack: string): string[] {
  return [...stack.matchAll(/"([^"]+)"/g)].map(([, name]) => name!);
}

/* --------------------------------------------------------------- key caps */

/**
 * Every character a key cap can contain, taken from the code that builds one.
 *
 * `formatChord` is run for real rather than re-implemented — over every default
 * binding, and over one chord per named key in its table, so a key that nothing is
 * bound to yet is still accounted for. `isApple()` reads `navigator.platform`, and
 * macOS is the branch that produces symbols at all, so the test states that platform
 * rather than inheriting whatever the test runner's global happens to report.
 */
function keyCapCharacters(): Set<string> {
  vi.stubGlobal("navigator", { platform: "MacIntel" });

  const unbound = [
    "ctrl+alt+shift+mod+a",
    "mod+enter",
    "mod+escape",
    "mod+tab",
    "mod+backspace",
    "mod+delete",
    "mod+up",
    "mod+down",
    "mod+left",
    "mod+right",
  ];

  const caps = new Set<string>();
  for (const chord of [...DEFAULT_BINDINGS.map((b) => b.keys), ...unbound]) {
    for (const character of formatChord(chord)) caps.add(character);
  }
  return caps;
}

/* ----------------------------------------------------------------- claims */

describe("the cmap this test reads out of the bundled files", () => {
  it("decodes the woff2 the build ships rather than trusting the package's metadata", () => {
    // The parser's own soundness check. Every assertion below is a membership test,
    // and a parser that returned an empty set would make the alarming half of them
    // pass. So: both faces have to come back with a latin subset's worth of
    // codepoints and with characters that are certainly in a text face.
    for (const [family, covered] of FACES) {
      expect(covered.size, `${family} decoded to ${covered.size} codepoints`)
        .toBeGreaterThan(180);
      for (const character of "AZaz09 .,:;-_/()") {
        expect(covered.has(character.codePointAt(0)!), `${family} has no ${character}`)
          .toBe(true);
      }
      // `.notdef` is glyph 0 and must never be reported as coverage. U+FFFF is in
      // format 4's mandatory final segment and maps there in both files.
      expect(covered.has(0xffff), `${family} reports U+FFFF as covered`).toBe(false);
    }

    // Four since spec 048 bundled Inter and JetBrains Mono. The inventory below still says
    // which of the two Geist faces draws each character, because the old chrome is what
    // draws them today; what Inter's latin subset lacks (the key-cap modifiers, as with
    // Geist) is a question for the first phase that sets a key cap in it. JetBrains Mono
    // draws only the terminal, whose characters come from programs and not from this
    // source, and the Nerd Fonts behind it in the default stack draw prompt glyphs.
    expect(FACES.size, "fonts.css bundles a family this test does not know about")
      .toBe(4);
  });
});

describe("the characters the interface can draw", () => {
  it("accounts for every non-ASCII character in the source, with nothing unlisted", () => {
    const listed = new Set(Object.keys(INVENTORY));
    const unlisted = [...PRESENT.entries()]
      .filter(([character]) => !listed.has(character))
      .map(([character, sites]) => {
        const code = character.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0");
        return `U+${code} ${character} — ${[...new Set(sites)].slice(0, 4).join(" ")}`;
      })
      .sort();

    expect(
      unlisted,
      `A non-ASCII character reached the interface without a coverage decision. ` +
        `Add it to INVENTORY with the face that draws it. If the bundled face does ` +
        `not have it, the fallback is a second typeface inside whatever string it ` +
        `sits in, and that is a choice someone has to make rather than inherit.`,
    ).toEqual([]);

    const stale = [...listed].filter((character) => !PRESENT.has(character)).sort();
    expect(
      stale,
      `INVENTORY lists a character no longer written anywhere in ui/src. An entry ` +
        `with no site is a coverage decision about nothing, and it makes the list ` +
        `read as larger evidence than it is.`,
    ).toEqual([]);

    // Guards the walk itself: a broken path would compare two empty sets and report
    // that the interface contains no characters at all.
    expect(PRESENT.size).toBeGreaterThan(30);
  });

  it("records each character's coverage as the bundled files actually measure it", () => {
    const wrong = Object.entries(INVENTORY)
      .filter(([character, entry]) => {
        const code = character.codePointAt(0)!;
        return entry.bundled !== (GEIST_MONO.has(code) && GEIST_SANS.has(code));
      })
      .map(([character, entry]) => {
        const code = character.codePointAt(0)!;
        return `${character} claims bundled: ${entry.bundled}, measured mono: ` +
          `${GEIST_MONO.has(code)}, sans: ${GEIST_SANS.has(code)}`;
      })
      .sort();

    expect(
      wrong,
      `An INVENTORY entry disagrees with the font file. The notes beside these ` +
        `flags are the record of which characters were accepted as fallbacks and ` +
        `why, so a flag that no longer matches the bytes makes the reasons beside ` +
        `it untrue as well.`,
    ).toEqual([]);
  });
});

describe("the key caps", () => {
  it("draws a whole cap in one face, because no bundled face can draw a modifier", () => {
    const caps = keyCapCharacters();

    // The premise, asserted rather than assumed. If Plex Mono ever gains the
    // modifier symbols this test would otherwise keep enforcing a rule whose reason
    // had gone, and the fix then is to move key caps back onto the bundled face.
    const absent = [...caps].filter(
      (character) => !GEIST_MONO.has(character.codePointAt(0)!),
    );
    expect(
      absent.length,
      `Every character a key cap can contain is now in the bundled Plex Mono. The ` +
        `reason --font-keycap exists has gone: point kbd back at --font-meta and ` +
        `delete the token.`,
    ).toBeGreaterThan(0);

    const { stack, tokens } = resolveStack(ruleProperty("kbd", "font-family"));
    const bundledNamed = namedFamilies(stack).filter((family) => FACES.has(family));

    for (const family of bundledNamed) {
      const face = FACES.get(family)!;
      const missing = [...caps]
        .filter((character) => !face.has(character.codePointAt(0)!))
        .sort();
      expect(
        missing,
        `The key-cap stack names ${family}, which has none of these. Font matching ` +
          `is per character, so <kbd>⇧⌘P</kbd> would draw the P in ${family} and ` +
          `the modifiers in whatever the platform supplies — two cap heights and ` +
          `two advances inside one three-glyph cap. Either bundle a face that has ` +
          `them or leave the stack to the system, which is what --font-keycap does.`,
      ).toEqual([]);
    }

    // The other half of the decision. A key cap must not follow the appearance
    // setting either: --font-mono is rewritten from it on every change, and a cap
    // that changes shape when someone changes their terminal font is the coupling
    // --font-meta was introduced to remove.
    expect(
      tokens,
      `The key-cap stack reaches --font-mono, so key caps now follow the terminal ` +
        `font setting.`,
    ).not.toContain("--font-mono");
  });

  it("spells a shortcut in Settings with the same symbols formatChord emits", () => {
    // Settings writes its shortcut table as literals rather than reading the keymap,
    // so the two can drift. This does not check that the *chords* agree — that is a
    // keymap question — only that the symbols do, because those are what the face
    // has to cover and Settings' caps take the same rule.
    const caps = keyCapCharacters();
    // The Settings folder since phase 2c, where it was `components/SettingsPanel.tsx` until
    // 2c's retirement task deleted that file. Every module, concatenated: the table moved
    // into `keyboard.tsx` and the specimen into `appearance.tsx`, and a scan of one of them
    // would report the other's symbols as gone.
    const dir = join(SRC, "surfaces", "settings");
    const settings = readdirSync(dir)
      .filter((name) => name.endsWith(".tsx") && !name.includes(".test."))
      .sort()
      .map((name) => readFileSync(join(dir, name), "utf8"))
      .join("\n");
    const stray = new Set<string>();

    // U+2190 to U+23FF: arrows, and the technical block the modifier symbols live
    // in. Narrower than "non-ASCII" on purpose — the same file carries the font
    // specimen, whose whole point is characters no keyboard hint would use.
    // Comments are scanned too, as everywhere else here: a keyboard symbol written
    // into a comment in this file is describing the table beside it.
    for (const character of settings) {
      if (/[←-⏿]/.test(character) && !caps.has(character)) stray.add(character);
    }

    expect(
      [...stray].sort(),
      `Settings writes a keyboard symbol formatChord never emits. Either the keymap ` +
        `should be the source of that table, or the symbol needs an INVENTORY entry ` +
        `explaining which face draws it.`,
    ).toEqual(["⏎"]);
  });
});

/**
 * `{t("workspace.tag.enabled")}` → `enabled`, and anything else through unchanged.
 *
 * The whole key, with nothing beside it and no second argument: a call taking variables
 * interpolates something this file cannot see, and a fragment that is part of a larger
 * expression is not a fixed string either. Both are left as they were found, so the
 * caller's `includes("{")` check reports them.
 *
 * A key with no entry behind it is also left alone rather than resolved to `undefined`
 * — the catalogue is typed, so that is a compile error at the call site rather than a
 * missing glyph, and swallowing it here would hide it in whichever direction it broke.
 */
function resolveCatalogueKey(body: string): string {
  const key = /^\{t\("([\w.]+)"\)\}$/.exec(body)?.[1];
  if (!key) return body;
  const value = (STRINGS as Record<string, string>)[key];
  return value ?? body;
}

describe("the event tags", () => {
  it("renders nothing the bundled meta face lacks, so a tag is one face throughout", () => {
    // `.tag` is the other reader of --font-meta, and unlike a key cap its content is
    // literal: fifteen elements, fifteen fixed strings. That is what makes the claim
    // checkable at all — a tag whose text came from a runtime event name could not
    // be measured here, and the count below is what turns one appearing into a
    // failure rather than a silent hole.
    //
    // Ten of the fifteen are the `.tervin/` listing's status column: three on the
    // file rows, whose separator is the one non-ASCII character any tag draws and is
    // bundled in both faces, and seven on the rows a committed `triggers.toml` adds —
    // whether the file switched a trigger off, whether a `start_thread` asks for the
    // matched output, and whether the two actions that leave the pane are covered by
    // the answer. Every one of those is a fixed phrase; the trigger's own *name* and
    // its pattern are drawn beside them and never inside one, which is what keeps
    // this checkable. Another is the word a Block's annotation wears when a trigger
    // wrote it, for the same reason.
    //
    // **Six of them now arrive as `{t("workspace.tag.…")}` and are still fixed strings.**
    // The i18n catalogue moved the `.tervin/` listing's status words into `lib/strings.ts`
    // and this scan stopped being able to read them — which is the hole the catalogue's own
    // header predicts for `.label` one file over, arriving here first. A key is not a
    // runtime value: `STRINGS` is a literal object in this repository, so the characters a
    // key stands for are as measurable as the ones it replaced, and resolving it keeps the
    // claim exactly as strong. What is *not* resolved is anything else — a key built from
    // a variable, a ternary, a value off the wire — and the filter below still fails on it.
    const tags: string[] = [];
    for (const file of walk(SRC)) {
      const text = readFileSync(file, "utf8");
      for (const [, body] of text.matchAll(/className="tag[^"]*"[^>]*>([^<]*)</g)) {
        tags.push(resolveCatalogueKey(body!.trim()));
      }
    }

    // None left: spec 048 phase 7 redrew all fifteen (the `.tervin/` listing, the trigger
    // rows and the Block annotation) as stock badges in the interface face, which is not
    // `--font-meta`, and `tailwind-usage.test.ts` holds what those files may draw. Kept at
    // zero, so a `.tag` coming back is measured again rather than slipping past.
    expect(tags.length, "the number of .tag elements changed").toBe(0);
    expect(
      tags.filter((text) => text.includes("{") || text === ""),
      `A .tag element no longer has literal text. Its characters cannot be measured ` +
        `against the bundled face from here, so whoever made it dynamic has to say ` +
        `what the runtime can put in it. A bare \`t("some.key")\` is resolved through ` +
        `the catalogue and is not what this is reporting.`,
    ).toEqual([]);

    const { stack } = resolveStack(ruleProperty("\\.tag", "font-family"));
    for (const family of namedFamilies(stack).filter((f) => FACES.has(f))) {
      const face = FACES.get(family)!;
      const missing = tags
        .flatMap((text) => [...text])
        .filter((character) => !face.has(character.codePointAt(0)!));
      expect(
        [...new Set(missing)].sort(),
        `A .tag draws a character ${family} does not have, so the tag renders in ` +
          `two typefaces. Tags are uppercase machine vocabulary sitting in a row ` +
          `with other tags; a mismatched advance is visible as soon as two of them ` +
          `are beside each other.`,
      ).toEqual([]);
    }
  });
});
