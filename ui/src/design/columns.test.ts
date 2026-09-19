/**
 * The fixed-width columns, measured against the typeface that actually draws them.
 *
 * Several places in the interface reserve a number of pixels for a string and clip
 * nothing: the Thread timeline's clock and event-kind columns, the indent under them,
 * the Deck's four, the inspector's change marker, and the unified diff's line-number
 * gutter. A string wider than its column paints across whatever is beside it — those
 * spans have no `overflow`, so there is no ellipsis and no scrollbar, just two pieces
 * of text on top of each other. That is a failure with no mechanical symptom: it
 * renders, it lays out, and it is only visible to somebody who happens to open a Thread
 * with the long event in it.
 *
 * **Two of the Deck's columns hold strings Tervin does not choose** — a profile is
 * named by whoever created it, a runtime id can be an ACP agent somebody registered —
 * so no width makes them safe and both truncate instead. What is measured for those is
 * the vocabulary Tervin ships: the claim is that the built-in names fit *without* the
 * ellipsis, so truncation is the exception rather than the normal reading of the Deck.
 * Spec 20.10.3 added the truncation; before it the runtime column drew a name of any
 * length across the state beside it, which is the column the Deck is read down.
 *
 * These numbers were chosen when the app rendered in `system-ui`, because for the whole
 * life of the product `--font-ui` named a face the repository did not bundle. Spec 20.6
 * is the first pass under Geist, so every column that was eyeballed against San
 * Francisco is being measured for the first time here.
 *
 * **The measurement is taken from the shipped file, not from a table.** This reads the
 * `hmtx` advances out of the same `woff2` `fonts.css` names, sums them per character
 * and divides by `unitsPerEm`. Kerning is ignored, which makes every number an upper
 * bound — the browser can only draw the string narrower — and that is the safe
 * direction for a "does it fit" claim. `components/palette.ranking.dom.test.tsx`
 * carries widths taken by hand with the same method, and one of them is asserted below
 * as this file's own soundness check: a parser returning nonsense would make every
 * "fits" assertion pass, so it has to reproduce a number somebody else measured.
 *
 * **The last four sections are rows rather than columns**, and they are here because
 * they are the same defect at ninety degrees: a box with a fixed size, a string with no
 * ellipsis, and nothing that reports the collision. Spec 20.14 measures the top bar, the
 * band under the terminal well, the keyboard hint bar's per-hint budget and the well
 * itself against the narrowest window `tauri.conf.json` permits, because that is the width
 * at which the type change costs something, and none of those four had ever been measured
 * against any face at all. That minimum was 720 and is the design's 1280 by 760; two of the
 * four assertions were written in the direction they failed against the old number and are
 * reversed here rather than deleted, which is what those notes asked for.
 *
 * What this cannot say. Nothing here renders anything: jsdom performs no layout, so the
 * claim is about the advances in the font file rather than about pixels on a screen.
 * And the diff gutter is drawn in the user's own mono face, which Tervin does not ship
 * — the bundled Plex Mono is measured as a representative of that class and the
 * assertion says so rather than pretending to cover a face nobody here has.
 */

import { describe, expect, it } from "vitest";
import { t, type StringKey } from "../lib/strings";
import { createRequire } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";

const DESIGN = new URL("./", import.meta.url).pathname;
const SRC = join(DESIGN, "..");
const REPO = join(SRC, "..", "..");

const FONTS_CSS = readFileSync(join(DESIGN, "fonts.css"), "utf8");
const BASE_CSS = readFileSync(join(DESIGN, "base.css"), "utf8");

const require_ = createRequire(join(DESIGN, "columns.test.ts"));

/**
 * The scrollbar gutter `FitAddon` reserves before it divides the well by the cell.
 *
 * Read out of the addon rather than written here, because since xterm.js 6.0.0 it is a
 * *constant in a dependency*: 5.5's fit addon subtracted the `Viewport`'s measured
 * `scrollBarWidth`, and 0.11.0 subtracts `overviewRuler.width || 14` with no measurement
 * and no `Viewport` to ask. A number of that shape moves in a patch release with nothing
 * in this repository failing, and this one decides how many columns every well has and
 * the width at which the context inspector force-closes.
 *
 * From the built `lib/addon-fit.js`, the same way the advances below come from the font
 * file: what the product runs against is the file, not a version in `package.json`. It is
 * a literal in the addon's own arithmetic, so a regex over the source is the only reader
 * available; the addon exports no option and no constant carrying it.
 *
 * `App.tsx` still writes 14 by hand, because a constant in a comment cannot import this,
 * and the two are held together by the two assertions below.
 */
const FIT_SCROLLBAR_GUTTER = ((): number => {
  const source = readFileSync(require_.resolve("@xterm/addon-fit"), "utf8");
  const found = /overviewRuler\?\.width\s*\|\|\s*(\d+)/.exec(source);
  if (!found) {
    throw new Error(
      "`FitAddon.proposeDimensions` no longer reserves `overviewRuler.width || <n>`. " +
        "Read what it reserves now and move App.tsx's INSPECTOR_FIXED_CHROME with it.",
    );
  }
  return Number(found[1]);
})();

/* ------------------------------------------------------------------ woff2 */

/**
 * The 63 table tags a WOFF2 directory can refer to by index instead of by name.
 *
 * The same list `glyphs.test.ts` walks, and deliberately a second copy rather than an
 * export from a test file: that one reads `cmap` to answer which characters exist, this
 * one reads `head`, `hhea`, `maxp` and `hmtx` to answer how wide they are. Sharing the
 * table would mean one of the two files importing the other's test module to get at a
 * constant from the WOFF2 specification, which cannot change.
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

interface Table {
  data: Buffer;
  /** Whether WOFF2 stored this table in its transformed form. `hmtx` is the one here
      where the answer changes how the bytes are read. */
  transformed: boolean;
}

/**
 * Every sfnt table out of a `.woff2`, by tag.
 *
 * Table data is concatenated in directory order with no padding and no offsets, so a
 * table's position is the sum of every stored length before it and the whole directory
 * has to be walked whichever table is wanted.
 */
function tables(file: string): Map<string, Table> {
  const buf = readFileSync(file);
  if (buf.toString("latin1", 0, 4) !== "wOF2") {
    throw new Error(`${file} is not a WOFF2 file`);
  }

  const numTables = buf.readUInt16BE(12);
  const compressedLength = buf.readUInt32BE(20);
  // The WOFF2 header is a fixed 48 bytes; the directory starts immediately after.
  let at = 48;
  const directory: { tag: string; length: number; transformed: boolean }[] = [];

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

    // glyf and loca invert the convention: for those two, version 0 *is* the transform
    // and version 3 is the null one. Get this backwards and every table after them is
    // read at the wrong offset.
    const transformed = tag === "glyf" || tag === "loca"
      ? transformVersion === 0
      : transformVersion !== 0;
    // A transformed table stores its original length as well; the stored bytes are the
    // transformed ones, so it is the second number that has to be skipped past.
    if (transformed) [length, at] = uintBase128(buf, at);

    directory.push({ tag, length, transformed });
  }

  const data = brotliDecompressSync(buf.subarray(at, at + compressedLength));
  const out = new Map<string, Table>();
  let offset = 0;
  for (const table of directory) {
    out.set(table.tag, {
      data: data.subarray(offset, offset + table.length),
      transformed: table.transformed,
    });
    offset += table.length;
  }
  return out;
}

/** Codepoint to glyph index, out of a `cmap`. Formats 0, 4, 6 and 12 — a subsetter
    emits no others, and an unknown one is skipped rather than guessed at. */
function glyphIndex(cmap: Buffer): Map<number, number> {
  const map = new Map<number, number>();
  const subtables = cmap.readUInt16BE(2);

  for (let i = 0; i < subtables; i++) {
    const offset = cmap.readUInt32BE(4 + i * 8 + 4);
    const format = cmap.readUInt16BE(offset);

    if (format === 0) {
      for (let code = 0; code < 256; code++) {
        const glyph = cmap[offset + 6 + code]!;
        if (glyph) map.set(code, glyph);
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

        for (let code = start; code <= end && code !== 0xffff; code++) {
          let glyph: number;
          if (rangeOffset === 0) {
            glyph = (code + delta) & 0xffff;
          } else {
            const at = rangeOffsets + seg * 2 + rangeOffset + (code - start) * 2;
            if (at + 1 >= cmap.length) continue;
            glyph = cmap.readUInt16BE(at);
            if (glyph !== 0) glyph = (glyph + delta) & 0xffff;
          }
          if (glyph) map.set(code, glyph);
        }
      }
    } else if (format === 6) {
      const first = cmap.readUInt16BE(offset + 6);
      const count = cmap.readUInt16BE(offset + 8);
      for (let k = 0; k < count; k++) {
        const glyph = cmap.readUInt16BE(offset + 10 + k * 2);
        if (glyph) map.set(first + k, glyph);
      }
    } else if (format === 12) {
      const groups = cmap.readUInt32BE(offset + 12);
      for (let g = 0; g < groups; g++) {
        const at = offset + 16 + g * 12;
        const start = cmap.readUInt32BE(at);
        const end = cmap.readUInt32BE(at + 4);
        const startGlyph = cmap.readUInt32BE(at + 8);
        for (let code = start; code <= end; code++) {
          const glyph = startGlyph + (code - start);
          if (glyph) map.set(code, glyph);
        }
      }
    }
  }

  return map;
}

interface Face {
  family: string;
  unitsPerEm: number;
  /** Advance width per glyph, in font units. */
  advances: number[];
  glyphs: Map<number, number>;
}

/**
 * The advance widths of a bundled face.
 *
 * `hmtx` is one of the three tables WOFF2 may store transformed, and the transform
 * drops the left-side-bearing arrays behind a leading flags byte. The advances survive
 * either way and sit in the same place once that byte is accounted for, which is the
 * only difference this reader has to care about.
 */
function face(family: string, file: string): Face {
  const found = tables(file);
  const head = found.get("head")!.data;
  const hhea = found.get("hhea")!.data;
  const maxp = found.get("maxp")!.data;
  const hmtx = found.get("hmtx")!;

  const unitsPerEm = head.readUInt16BE(18);
  const numberOfHMetrics = hhea.readUInt16BE(34);
  const numGlyphs = maxp.readUInt16BE(4);

  const start = hmtx.transformed ? 1 : 0;
  const stride = hmtx.transformed ? 2 : 4;
  const advances: number[] = [];
  for (let i = 0; i < numberOfHMetrics; i++) {
    advances.push(hmtx.data.readUInt16BE(start + i * stride));
  }
  // Every glyph past `numberOfHMetrics` repeats the last advance — the convention that
  // lets a monospaced face store one metric for a thousand glyphs.
  const last = advances[advances.length - 1]!;
  while (advances.length < numGlyphs) advances.push(last);

  return {
    family,
    unitsPerEm,
    advances,
    glyphs: glyphIndex(found.get("cmap")!.data),
  };
}

/** The faces `fonts.css` bundles, keyed by the family its `@font-face` declares. */
function bundled(): Map<string, Face> {
  const css = FONTS_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
  const faces = new Map<string, Face>();
  for (const [, body] of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const family = /font-family\s*:\s*"([^"]+)"/.exec(body!)?.[1];
    const weight = Number(/font-weight\s*:\s*(\d+)/.exec(body!)?.[1]);
    const src = /url\(\s*"([^"]+)"\s*\)/.exec(body!)?.[1];
    if (!family || !src) throw new Error("an @font-face in fonts.css has no family or url");
    // The upright 400 of each family and no other. Every string measured here is body
    // text or a label; nothing in a fixed-width column is bold, and a second weight
    // merged into one set of advances would silently widen every measurement.
    if (weight !== 400) continue;
    faces.set(family, face(family, require_.resolve(src)));
  }
  return faces;
}

const FACES = bundled();
const SANS = FACES.get("Geist")!;
const MONO = FACES.get("Geist Mono")!;

/**
 * The width of a string at a size, in pixels, with kerning ignored.
 *
 * A character the face does not have counts as zero rather than throwing: this is a
 * measurement of the bundled file, and `glyphs.test.ts` is what owns the question of
 * whether a missing character is acceptable. Throwing here would answer that question
 * from the wrong file.
 */
function width(f: Face, text: string, px: number): number {
  let units = 0;
  for (const character of text) {
    const glyph = f.glyphs.get(character.codePointAt(0)!);
    if (glyph !== undefined) units += f.advances[glyph] ?? 0;
  }
  return (units / f.unitsPerEm) * px;
}

/** The widest string in a list, with the string, so a failure names it. */
function widest(f: Face, strings: string[], px: number): { text: string; px: number } {
  let out = { text: "", px: 0 };
  for (const text of strings) {
    const measured = width(f, text, px);
    if (measured > out.px) out = { text, px: measured };
  }
  return out;
}

/* --------------------------------------------------------- what is measured */

/**
 * A `const NAME = 123;` read out of a component.
 *
 * Read rather than imported: this file runs in the node environment, and importing a
 * component would pull React, the store and the Tauri bridge in behind it to reach one
 * number. A rename fails here loudly instead of leaving the assertion measuring a
 * default nobody chose.
 */
function constant(file: string, name: string): number {
  const source = readFileSync(join(SRC, file), "utf8");
  const found = new RegExp(`\\bconst ${name} = (\\d+(?:\\.\\d+)?);`).exec(source);
  if (!found) throw new Error(`${file} declares no \`const ${name} = <number>;\``);
  return Number(found[1]);
}

/**
 * A PNG's own pixel dimensions, out of its header.
 *
 * The one image this file has to measure is the wordmark, and what decides how much of the
 * top bar it takes is the file's aspect rather than anything written in the stylesheet:
 * `.wordmark` pins a height and leaves the width to `auto` precisely so that a re-export at
 * a different aspect is not squashed. So the aspect is read from the file.
 *
 * IHDR is required to be a PNG's first chunk, and its width and height are the two
 * big-endian 32-bit integers at byte 16. The signature is checked because a file that is
 * not a PNG would otherwise be read as two enormous numbers and produce a bar the
 * assertions below could never satisfy, with no clue why.
 */
function pngSize(path: string): { width: number; height: number } {
  const bytes = readFileSync(path);
  if (bytes.subarray(1, 4).toString("latin1") !== "PNG") throw new Error(`${path} is not a PNG`);
  return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
}

/** The `--text-meta` rung, read off the stylesheet rather than written twice. */
function rung(name: string): number {
  const found = new RegExp(`^\\s*${name}:\\s*([\\d.]+)px;`, "m").exec(
    BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, ""),
  );
  if (!found) throw new Error(`base.css declares no ${name}`);
  return Number(found[1]);
}

const META = rung("--text-meta");

/**
 * Every event kind a Thread can carry, from the vocabulary itself.
 *
 * `crates/tervin-core/src/events.rs` is the one place the names exist; the UI receives
 * them as strings and enumerates them nowhere. A copy in this file would be a list that
 * agrees with the product until somebody adds a kind, which is precisely the event this
 * assertion exists to catch — the longest name in the vocabulary is the one that has to
 * fit, so the list has to grow when the vocabulary does.
 */
function eventKinds(): string[] {
  const rust = readFileSync(join(REPO, "crates", "tervin-core", "src", "events.rs"), "utf8");
  const renamed = [...rust.matchAll(/#\[serde\(rename = "([a-z]+\.[a-z_]+)"\)\]/g)]
    .map(([, kind]) => kind!);
  const arms = [...rust.matchAll(/=> "([a-z]+\.[a-z_]+)",/g)].map(([, kind]) => kind!);

  // The serde attribute is what goes on the wire and the match arm is what `kind()`
  // returns; they are two spellings of one vocabulary and the file is only readable at
  // all if they agree. Comparing them also means a regex that silently stopped matching
  // fails here rather than reporting a short vocabulary that trivially fits.
  expect([...renamed].sort(), "events.rs disagrees with itself about the kind names")
    .toEqual([...arms].sort());
  expect(renamed.length, "the event vocabulary in events.rs is unreadable")
    .toBeGreaterThan(20);
  return renamed;
}

const KINDS = eventKinds();

/**
 * Every agent name Tervin ships, from the adapters that declare them.
 *
 * The Deck's runtime column draws `profile.name ?? runtimeId`, and both of those can be
 * a string the user chose — so the column truncates and nothing here can claim it holds
 * everything. What it can claim is that the vocabulary Tervin ships fits *without*
 * truncating, which is what makes the ellipsis an exception rather than the way the
 * Deck normally reads. That vocabulary is the `display_name` and `runtime_id` of every
 * built-in adapter, generic agent, ACP spec and local endpoint, and the default profile
 * built from each takes its name straight from one of them.
 *
 * Read out of the Rust rather than copied here, for the reason `eventKinds` is: a list
 * that agrees with the product until somebody adds an adapter is exactly the change
 * this exists to catch. Each file is cut at its `#[cfg(test)]`, because the fixtures
 * below it are names no user can ever see — `"Test ACP agent"` is not something the
 * Deck has to fit.
 */
function agentNames(): { names: string[]; ids: string[] } {
  const dir = join(REPO, "crates", "agent-runtime", "src");
  const names = new Set<string>();
  const ids = new Set<string>();

  const walk = (at: string): void => {
    for (const entry of readdirSync(at, { withFileTypes: true })) {
      const path = join(at, entry.name);
      if (entry.isDirectory()) {
        walk(path);
        continue;
      }
      if (!entry.name.endsWith(".rs")) continue;
      const rust = readFileSync(path, "utf8");
      const shipped = rust.split("#[cfg(test)]")[0]!;
      for (const [, field, name] of shipped.matchAll(
        /\b(display_name|runtime_id)\s*:\s*"([^"]+)"/g,
      )) {
        names.add(name!);
        if (field === "runtime_id") ids.add(name!);
      }
    }
  };
  walk(dir);

  // A vocabulary this small would be a regex that had quietly stopped matching. The
  // floor is the four adapters plus the five generic agents, well under the real count.
  expect(names.size, "no agent names were found in crates/agent-runtime").toBeGreaterThan(12);
  // Which field a literal came from is kept rather than inferred back out of the
  // spelling. It was inferred, with `/^[a-z0-9-]+$/` standing in for "this is an id",
  // and `display_name: "text-generation-webui"` walked straight through it: a product
  // name in the actor column's measurement, where only a runtime id can ever appear.
  // The reader is the parser, so it can just say which field it read.
  expect(ids.size, "no runtime ids were found in crates/agent-runtime").toBeGreaterThan(8);
  return { names: [...names], ids: [...ids] };
}

const { names: AGENT_NAMES, ids: AGENT_RUNTIME_IDS } = agentNames();

/* ------------------------------------------------------------- the columns */

describe("the reader these measurements come out of", () => {
  it("reproduces a width somebody else measured by hand from the same file", () => {
    // `components/palette.ranking.dom.test.tsx` records "Terminal profiles" at 91.25px
    // in Geist at 11.5px, summed from the same `hmtx` and taken independently of
    // this parser. Every other assertion in this file is a "fits" check, which a parser
    // returning zeros would pass; this is the one that fails if the bytes are being
    // read wrong.
    expect(width(SANS, "Terminal profiles", 11.5)).toBeCloseTo(91.25, 1);
  });

  it("decodes both bundled faces rather than trusting the package metadata", () => {
    expect(FACES.size, "fonts.css bundles a family this file does not know about").toBe(2);
    for (const f of FACES.values()) {
      // 1000 for a PostScript-flavoured face, 2048 for a TrueType one. Anything else
      // means the `head` table is being read at the wrong offset.
      expect([1000, 2048], `${f.family} reports ${f.unitsPerEm} units per em`)
        .toContain(f.unitsPerEm);
      expect(f.advances.length, `${f.family} decoded ${f.advances.length} advances`)
        .toBeGreaterThan(180);
      expect(width(f, "M", 100), `${f.family} draws a zero-width M`).toBeGreaterThan(10);
    }

    // The two faces disagree about width per character, which is the whole reason a
    // column measured against one of them cannot be reused for the other.
    expect(width(MONO, "iiii", 12)).toBeGreaterThan(width(SANS, "iiii", 12));
  });

  it("measures a monospaced face as monospaced", () => {
    // Plex Mono's advances are what the diff gutter's claim rests on. If this stopped
    // being true the file being read would not be the face it says it is.
    const i = width(MONO, "i", 100);
    for (const character of "0123456789Mw.:") {
      expect(width(MONO, character, 100), `Plex Mono draws ${character} off the grid`)
        .toBeCloseTo(i, 4);
    }
  });
});

describe("the Thread timeline's fixed columns", () => {
  it("holds the longest event kind the runtime can send, at the width reserved for it", () => {
    const column = constant("components/ThreadPanel.tsx", "KIND_COLUMN");
    const longest = widest(SANS, KINDS, META);

    expect(
      longest.px,
      `"${longest.text}" is ${longest.px.toFixed(2)}px in Geist at ${META}px ` +
        `and the column reserved for it is ${column}px. The span has no overflow rule, ` +
        `so the name does not truncate: it paints across the summary beside it. Widen ` +
        `KIND_COLUMN, and DETAIL_INDENT with it.`,
    ).toBeLessThanOrEqual(column);
  });

  it("holds a 24-hour clock in the column beside it", () => {
    const column = constant("components/ThreadPanel.tsx", "TIME_COLUMN");
    // `toLocaleTimeString([], { hour12: false })` in the locales this ships to is two
    // digits, a separator, two digits, a separator, two digits. The widest digit is
    // taken for all six rather than a nominal `0`, because the row asks for tabular
    // figures and a tabular set is as wide as its widest member.
    // The premise of taking one digit for all six: the row asks for tabular figures,
    // where every digit has the advance of the widest. Without the class the width
    // would depend on the time of day, which is a column that changes width once a
    // second — so the class is asserted rather than assumed.
    const source = readFileSync(join(SRC, "components/ThreadPanel.tsx"), "utf8");
    expect(source).toContain('<span className="meta tabular" style={{ flex: "none", width: TIME_COLUMN }}>');

    const digit = widest(SANS, [..."0123456789"], META);
    const clock = digit.px * 6 + width(SANS, "::", META);
    expect(
      clock,
      `A 24-hour clock is ${clock.toFixed(2)}px in Geist at ${META}px and the ` +
        `column reserved for it is ${column}px. Nothing clips it: the time would paint ` +
        `across the event kind beside it.`,
    ).toBeLessThanOrEqual(column);
  });

  it("indents a detail line by the two columns rather than by a number of its own", () => {
    // The detail under an event lines up with the summary above it, and it was written
    // as `paddingLeft: 172` — a sum of two columns and two gaps, arrived at once and
    // unable to follow either of them. Widening KIND_COLUMN above would have left both
    // detail lines pointing into the middle of a word, which nothing on screen and
    // nothing in a diff would have said.
    const source = readFileSync(join(SRC, "components/ThreadPanel.tsx"), "utf8");

    expect(
      source,
      `The Thread timeline's detail indent is not the sum of the columns above it.`,
    ).toContain("const DETAIL_INDENT = TIME_COLUMN + KIND_COLUMN + ROW_GAP * 2;");
    expect(source.match(/paddingLeft: DETAIL_INDENT/g)).toHaveLength(2);
    expect(/paddingLeft: \d/.test(source), "a timeline indent is a literal again")
      .toBe(false);

    // `ROW_GAP` is `--sp-2` copied into TypeScript, because the row sets its gap in CSS
    // and the indent is arithmetic. The copy is checked against the stylesheet rather
    // than trusted, and the row is checked against the copy.
    expect(rung("--sp-2")).toBe(constant("components/ThreadPanel.tsx", "ROW_GAP"));
    expect(source, "the timeline row no longer lays out with the gap it indents by")
      .toContain('gap: "var(--sp-2)", alignItems: "flex-start"');
  });
});

/*
 * The Deck's four fixed columns are not measured here, because they are gone.
 *
 * `RUNTIME_COLUMN`, `TITLE_COLUMN`, `TASK_TITLE_WIDTH` and `STATE_COLUMN` were
 * `AgentDeck.tsx`'s, and 2c's retirement task deleted the file: the agents table is a Glow
 * `Table` now, a real `<table>` whose columns the browser sizes from their content, so
 * there is no reserved width left to hold against the shipped face. Three of the four
 * claims went with the layout they described. The fourth did not, because it was never
 * about a width: a name Tervin does not choose has to clip and keep the whole of itself in
 * a tooltip, and that is asserted mounted, in
 * `surfaces/agents/agents.table.dom.test.tsx`'s
 * `keeps_the_whole_of_a_name_nobody_measured_in_reach_of_the_cell_that_clips_it`.
 */

describe("History's host column", () => {
  /**
   * The two host names Tervin writes itself, from the files that write them.
   *
   * `local` is the builder's, recorded when OSC 7 never said otherwise; `unknown` is the
   * label `BlocksPanel` draws for a Block whose host was never reported. Every other name
   * in this column belongs to somebody's network and no measurement can cover it, so
   * these two are the whole of what this column can claim to hold — and they are read out
   * of the sources for the reason `agentNames` gives, since a copy here would still agree
   * with the product after somebody renamed one.
   */
  function ownHostNames(): string[] {
    const rust = readFileSync(join(REPO, "crates", "block-engine", "src", "builder.rs"), "utf8");
    const local = /const LOCAL_HOST: &str = "([^"]+)";/.exec(rust)?.[1];
    const panel = readFileSync(join(SRC, "components/BlocksPanel.tsx"), "utf8");
    const unreported = /host === "" \? "([^"]+)"/.exec(panel)?.[1];

    expect(local, "block-engine no longer declares LOCAL_HOST").toBeDefined();
    expect(unreported, "BlocksPanel's hostLabel no longer names the unreported case")
      .toBeDefined();
    return [local!, unreported!];
  }

  it("holds the two names Tervin writes itself, in the mono face that draws them", () => {
    const column = constant("components/BlocksPanel.tsx", "HOST_COLUMN");
    const longest = widest(MONO, ownHostNames(), META);

    expect(
      longest.px,
      `"${longest.text}" is ${longest.px.toFixed(2)}px in Geist Mono at ${META}px and ` +
        `History's host column is ${column}px. The column truncates, so this does not ` +
        `paint across the timings beside it — but a name Tervin writes itself arriving ` +
        `with an ellipsis is a word the reader has to guess at: "unkno…" beside a ` +
        `command is worse than no column at all.`,
    ).toBeLessThanOrEqual(column);
  });

  it("truncates and keeps the whole name, because a hostname is not Tervin's to bound", () => {
    // The Deck's answer to the same problem, for the same reason: `build-07.eu-west-1`
    // is a name somebody's network chose and no width makes it safe. A fixed width with
    // no `overflow` does not clip — it paints the tail of the name over the duration and
    // the clock, which is the part of the row a failure is read from.
    const source = readFileSync(join(SRC, "components/BlocksPanel.tsx"), "utf8");

    const cell =
      /className=\{`mono meta truncate\$\{[^`]*`\}\s*\n\s*data-testid="block-host"\s*\n\s*style=\{\{ width: HOST_COLUMN, flex: "none" \}\}\s*\n\s*title=\{/.test(
        source,
      );
    expect(
      cell,
      `History's host column no longer truncates at a fixed width, or no longer carries ` +
        `the whole name in its title.`,
    ).toBe(true);
  });
});

describe("the inspector's change marker", () => {
  it("holds every marker git status can produce, in the column reserved for it", () => {
    const column = constant("components/ContextInspector.tsx", "MARKER_COLUMN");

    // The eight characters `markerFor` maps to, read out of the shared module rather than
    // written here: a ninth arriving with a new `git status` code is the change this
    // assertion exists to see. The `?? "M"` fallback is one of them already.
    const source = readFileSync(join(SRC, "lib/changekind.ts"), "utf8");
    const table = /const MARKERS: Record<ChangeKind, string> = \{([^}]*)\}/s.exec(source)![1]!;
    const markers = [...table.matchAll(/:\s*"([^"]+)"/g)].map(([, m]) => m!);
    expect(markers.length, "the change-marker table was not readable").toBe(8);

    const longest = widest(SANS, markers, META);
    expect(
      longest.px,
      `The widest change marker is "${longest.text}" at ${longest.px.toFixed(2)}px in ` +
        `Geist at ${META}px, and the column reserved for it is ${column}px. ` +
        `Nothing clips it: it paints into the gap before the path beside it, and the ` +
        `paths stop starting on one edge.`,
    ).toBeLessThanOrEqual(column);
  });
});

describe("the fact list's key column", () => {
  it("holds every key this product draws, at the one width the component pins", () => {
    // Spec 20.9 found this drawn at three widths in the reference build — 118, 150, 168
    // — and asks for one. 118 is the pick, and it is the narrowest of the three because
    // the choice is measurable rather than a taste: a key column wider than its longest
    // key is a gap between a label and the thing it labels, and these lists are four
    // rows of two words. The `dt` has no `overflow` rule, so a key too wide for the
    // column does not truncate — it paints across the value beside it.
    const column = Number(
      /\.fact-list dt\s*\{[^}]*?\bwidth:\s*(\d+)px/s.exec(
        BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, ""),
      )![1],
    );

    // The keys as the product writes them, read out of the sources rather than copied
    // here — a list that agrees with the product until somebody adds a fact is exactly
    // the event this assertion exists to catch.
    const keys: string[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.tsx$/.test(entry.name) && !entry.name.includes(".test.")) {
          for (const m of readFileSync(path, "utf8").matchAll(/<dt>([^<{]+)<\/dt>/g)) {
            keys.push(m[1]!);
          }
        }
      }
    };
    walk(SRC);
    expect(keys.length, "no fact list was found to measure").toBeGreaterThan(0);

    const longest = widest(SANS, keys, META);
    expect(
      longest.px,
      `"${longest.text}" is ${longest.px.toFixed(2)}px in Geist at ${META}px and ` +
        `the fact list's key column is ${column}px. Nothing clips it: the key would paint ` +
        `across its own value. Widen the dt rule in base.css and say so in ` +
        `docs/COMPONENTS.md, or shorten the key.`,
    ).toBeLessThanOrEqual(column);
  });
});

/**
 * A pixel width declared on a rule in `glow.css`.
 *
 * The diff's three columns were TypeScript constants written inline over the rule that
 * declared them, so the sheet said one number and the component drew another; 2c's
 * retirement task put all three in the sheet, and this is what reads them back. Throws
 * rather than returning a default, for the reason `design-doc.test.ts` gives about its own
 * parses: a pattern that stops matching leaves the assertion comparing nothing.
 */
function glowWidth(selector: string, property = "width"): number {
  const rule = new RegExp(`(?:^|\\})\\s*${selector.replace(".", "\\.")}\\s*\\{([^}]*)\\}`, "m").exec(
    GLOW_CSS,
  );
  if (!rule) throw new Error(`glow.css has no ${selector} rule`);
  const value = new RegExp(`(?<![-a-z])${property}\\s*:\\s*(\\d+(?:\\.\\d+)?)px`).exec(rule[1]!);
  if (!value) throw new Error(`${selector} declares no ${property} in px`);
  return Number(value[1]);
}

describe("the unified diff's line-number gutter", () => {
  it("holds a five-digit line number in the one mono face this repository ships", () => {
    const gutter = glowWidth(".glow-diff-gutter");
    const padding = glowWidth(".glow-diff-gutter", "padding-right");

    // The gutter is drawn in `--font-mono`, which is the user's terminal face and not
    // Tervin's to bundle — so this is a measurement of Plex Mono standing in for that
    // class rather than a claim about the face on any particular machine. What makes
    // the stand-in reasonable is the assertion above that Plex Mono is on a grid: a
    // monospaced face has one advance, and the ones the picker offers sit between
    // 0.55em and 0.63em, so a column that holds five digits of a 0.6em face holds four
    // of anything anyone would call monospace.
    const five = width(MONO, "88888", META) + padding;
    expect(
      five,
      `Five digits and ${padding}px of padding are ${five.toFixed(2)}px in IBM Plex ` +
        `Mono at ${META}px, and the gutter is ${gutter}px. A line number wider than ` +
        `the gutter paints over the change marker beside it.`,
    ).toBeLessThanOrEqual(gutter);
  });

  it("states the widest advance either mono column can take, since the face is the user's", () => {
    const gutter = glowWidth(".glow-diff-gutter");
    const padding = glowWidth(".glow-diff-gutter", "padding-right");
    const sign = glowWidth(".glow-diff-sign");

    // The exit criterion for spec 20.10.4 is that a unified diff clips no column under
    // each mono face the picker offers, and eight of the nine are faces this repository
    // does not ship and cannot measure. What *is* provable is the ceiling: a monospaced
    // face has one advance, so five digits fit whenever that advance is at most a fifth
    // of the gutter less its padding, and a sign fits whenever it is at most the sign
    // column. Expressed in em, that is a number any face can be checked against by
    // anyone who has one — which is a claim about the design of monospaced type rather
    // than about eight files nobody here has opened.
    const gutterCeiling = (gutter - padding) / 5 / META;
    const signCeiling = sign / META;
    expect(gutterCeiling).toBeGreaterThanOrEqual(0.63);
    expect(signCeiling).toBeGreaterThanOrEqual(0.63);

    // 0.63em is the top of the range the gutter's own note gives for the faces the
    // picker offers, and Plex Mono, the one that can be opened here, is well under it. A
    // face above the ceiling would be one whose characters are wider than they are tall at
    // 11.5px, which is not a monospaced text face.
    const advance = width(MONO, "8", META) / META;
    expect(
      advance,
      `Geist Mono's advance is ${advance.toFixed(3)}em and the columns tolerate ` +
        `${Math.min(gutterCeiling, signCeiling).toFixed(3)}em.`,
    ).toBeLessThanOrEqual(Math.min(gutterCeiling, signCeiling));
  });
});

describe("the unified diff's sign column", () => {
  it("holds every sign the diff can draw beside the numbers it is measured with", () => {
    const column = glowWidth(".glow-diff-sign");
    const source = readFileSync(join(SRC, "surfaces/review/useChanges.ts"), "utf8");
    const body = /function signFor\(kind: api\.DiffLineKind\): string \{([\s\S]*?)\n\}/.exec(
      source,
    )![1]!;

    // The four one-character strings the function can return, read out of it rather
    // than written here. The kind names in the same expression are quoted too, so the
    // filter is length: a sign is one character and every `DiffLineKind` is more.
    const signs = [...body.matchAll(/"((?:[^"\\]|\\.)*)"/g)]
      .map(([, escaped]) => JSON.parse(`"${escaped!}"`) as string)
      .filter((s) => [...s].length === 1);
    expect(signs.sort(), "the sign table was not readable").toEqual([" ", "+", "\\", "−"]);

    // Drawn in the terminal's mono face at the meta rung, beside the gutters and for
    // the same reason: these are the diff's furniture. The column used to inherit
    // `--font-mono-size`, which `⌘=` moves between 9 and 32 — so past about 19px the
    // sign painted into the first character of the line it belongs to, on a surface
    // where the first character is often the indentation that says what the line is.
    const longest = widest(MONO, signs, META);
    expect(
      longest.px,
      `"${longest.text}" is ${longest.px.toFixed(2)}px in Geist Mono at ${META}px and ` +
        `the sign column is ${column}px. Nothing clips it: the sign paints into the ` +
        `code beside it.`,
    ).toBeLessThanOrEqual(column);
  });
});

describe("the change marker, which three surfaces draw", () => {
  it("reserves one width for it wherever a changed file is listed", () => {
    // The inspector's footer, Review's tree and the repository panel all draw one
    // letter for what happened to a file, and the first two are the same list read in
    // two places — a row in the inspector crosses to the tree with that file selected.
    // Two widths would be two lists that do not line up when a reader looks from one to
    // the other, and the repository panel is beside the tree on the same surface.
    const inspector = constant("components/ContextInspector.tsx", "MARKER_COLUMN");
    const review = constant("lib/pathlabel.tsx", "MARKER_COLUMN");
    expect(review).toBe(inspector);

    // The eight markers `markerFor` maps to, read out of the shared module that owns the
    // vocabulary. `GitPanel` used to derive its own by uppercasing the first character
    // of the change kind, which drew `U` for both `untracked` and `unmerged`; it calls
    // this function now, so this list is what all three surfaces draw.
    const source = readFileSync(join(SRC, "lib/changekind.ts"), "utf8");
    const table = /const MARKERS: Record<ChangeKind, string> = \{([^}]*)\}/s.exec(source)![1]!;
    const markers = [...table.matchAll(/:\s*"([^"]+)"/g)].map(([, m]) => m!);
    expect(markers.length, "the change-marker table was not readable").toBe(8);

    // Sans, not mono: `.meta` sets a size and a colour and names no face, and these
    // spans are not inside a `.mono` container, so the terminal's font cannot move this
    // column the way it moves the two above.
    const longest = widest(SANS, markers, META);
    expect(
      longest.px,
      `The widest change marker is "${longest.text}" at ${longest.px.toFixed(2)}px in ` +
        `Geist at ${META}px, and the column reserved for it is ${review}px.`,
    ).toBeLessThanOrEqual(review);
  });
});

/**
 * The section label, at the size and in the face spec 20.6 gave it.
 *
 * `.label` was 11px in the interface face and became 10.5px uppercase `--font-meta`
 * with 0.08em of tracking, which is Plex Mono — one of the two files this parser can
 * open. Forty-one call sites inherited that without one of them being measured, and
 * spec 20.10.5 is where it is judged: eleven of the forty-one are on the three surfaces
 * it restyles.
 *
 * The measurement is what the rule change makes newly necessary. Caps in a monospaced
 * face are wider per character than the mixed-case sans they replaced — every character
 * takes the same advance as an `M` — and the tracking adds 0.08em per character on top,
 * so a label is roughly forty per cent wider than the string it was before. Two shipped
 * labels turned out to be sentences: 271px and 228px of tracked capitals, which is not
 * a heading anybody reads, it is a heading anybody spells out.
 */
describe("the section label, in the mono face that draws it", () => {
  /**
   * Every literal `.label` string in the product, with the file it is in.
   *
   * Literal only: `.label` is also worn by `{key}` and `{section.heading}`, which are a
   * custom palette's own colour names and a search section's: strings this file cannot
   * see and, in the first case, cannot bound. What is measured is the vocabulary Tervin
   * writes, which is the vocabulary a design decision can be made about.
   */
  function sectionLabels(): { where: string; text: string }[] {
    const found: { where: string; text: string }[] = [];
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.tsx$/.test(entry.name) && !entry.name.includes(".test.")) {
          for (const m of readFileSync(path, "utf8").matchAll(
            /className="(?:[^"]*\s)?label(?:\s[^"]*)?"[^>]*>\s*([^<>{}]+?)\s*</g,
          )) {
            found.push({ where: entry.name, text: m[1]! });
          }
        }
      }
    };
    walk(SRC);
    // A regex that had quietly stopped matching would leave every claim below passing
    // against an empty list, so this is a floor on the scan rather than a count of the
    // labels: it moved down with the tree when the Tasks surface was retired and took
    // six literals with it, and it is well under what the tree holds so that a surface
    // leaving is not a failure here while a broken regex still is.
    expect(found.length, "no section label was found to measure").toBeGreaterThan(15);
    return found;
  }

  /** A label's drawn width: uppercase, at `--text-chip`, with `.label`'s tracking. */
  function labelWidth(text: string): number {
    const size = rung("--text-chip");
    const rule = /(^|\n)\.label\s*\{([^}]*)\}/.exec(BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, ""))![2]!;
    const tracking = Number(/letter-spacing:\s*([\d.]+)em/.exec(rule)![1]) * size;
    // `text-transform: uppercase` is what the glyphs are, so it is what is measured.
    // CSS applies letter-spacing after every character, the last one included.
    const upper = text.toUpperCase();
    return width(MONO, upper, size) + [...upper].length * tracking;
  }

  it("draws every section label inside the narrowest header the product can produce", () => {
    // The narrowest region a label is ever drawn in: a `TwoColumn` left column dragged
    // to its floor, less the panel padding on both sides. Both numbers are read rather
    // than written here, so a column that gets narrower or a panel that gets a wider
    // inset fails this instead of quietly clipping a heading.
    const source = readFileSync(join(SRC, "App.tsx"), "utf8");
    const found = /width: leftWidth,\s*minWidth: (\d+),/.exec(source);
    expect(found, "TwoColumn's list column no longer declares a floor").not.toBeNull();
    const column = Number(found![1]);
    const inset = rung("--sp-6");
    const interior = column - inset * 2;

    // `.label` declares no `overflow` and no `flex`, so a label wider than this does not
    // truncate and does not shrink: it takes the whole header and pushes the explanation
    // beside it out of the row, and past the full width it overflows the panel. This is
    // therefore a ceiling rather than a target — a label at the ceiling has already left
    // nothing for the sentence that usually sits next to it.
    const over = sectionLabels()
      .map(({ where, text }) => ({ where, text, px: labelWidth(text) }))
      .filter((l) => l.px > interior)
      .sort((a, b) => b.px - a.px);

    expect(
      over.map((l) => `${l.where}: "${l.text}" at ${l.px.toFixed(2)}px`),
      `A section label is wider than the ${interior}px a panel header has at the ` +
        `narrowest the list column goes (${column}px less ${inset}px of padding each ` +
        `side). At 10.5px in Geist Mono, uppercased and tracked, a label is about ` +
        `7.1px per character — so this is a length limit of roughly twenty-seven ` +
        `characters, and a string past it is a sentence rather than a heading. Name ` +
        `the region in the label and put the qualification in the explanation beside ` +
        `it, which is what a panel header's second half is for.`,
    ).toEqual([]);
  });

  it("keeps the two labels that were sentences short enough to be recognised", () => {
    // The two spec 20.10.5 found and what they are now, pinned by name. A ceiling alone
    // would let either come back at twenty-six characters, which is inside the limit and
    // still a sentence; these two are the ones somebody already wrote that way.
    //
    // Against the drawn labels rather than the file text, because both call sites carry
    // the old string in the comment explaining why it moved — a file scan would fail on
    // its own documentation.
    const drawn = sectionLabels().map(({ text }) => text);
    expect(drawn, "History's retention heading is a sentence again")
      .not.toContain("The two histories are kept differently");
    expect(drawn, "the MCP heading is a sentence again")
      .not.toContain("MCP servers configured elsewhere");
    expect(drawn).toContain("Retention");
    expect(drawn).toContain("MCP servers");

    // And the fact each one used to carry is still on screen, in the half of the header
    // that can hold a sentence — a shorter heading that dropped a fact would be a worse
    // trade than the long one.
    expect(
      readFileSync(join(SRC, "components/ProjectInstructions.tsx"), "utf8"),
      "the MCP header no longer says where those servers are configured",
    ).toContain("Configured in other tools' files.");
  });
});

describe("the plan's step ordinal", () => {
  it("holds three digits in the interface face, in the column reserved for it", () => {
    const column = constant("surfaces/specs/SpecsSurface.tsx", "STEP_COLUMN");
    const source = readFileSync(join(SRC, "surfaces/specs/SpecsSurface.tsx"), "utf8");

    // Sans and not mono, which is the half of this that is a claim about the product
    // rather than about a number: the ordinal used to be a `.mono` span, drawn in the
    // *terminal's* face, and a column measured against a face the user picks in
    // Settings is a column no measurement settles. `.meta` sets a size and a colour and
    // names no family, so this measurement is of the face that actually draws it.
    // Matched without pinning the indentation. What this asserts is the class list on
    // the ordinal's own span; nesting the rows inside the `role="listbox"` wrapper that
    // makes their `aria-selected` mean anything moved every line of the list two columns
    // to the right and changed no face, and a column count is not the claim.
    expect(
      source,
      `The plan's step ordinal is drawn in the terminal's own face again.`,
    ).toMatch(/<span\n\s+className="meta dim tabular"/);
    expect(source, "the step ordinal's column is a fixed width rather than a floor")
      .toContain('style={{ minWidth: STEP_COLUMN, flex: "none", textAlign: "right" }}');

    // Tabular figures, so one digit stands for all three: a tabular set is as wide as
    // its widest member, and without the class the column's width would depend on which
    // steps a plan happens to have.
    const digit = widest(SANS, [..."0123456789"], META);
    const three = digit.px * 3;
    expect(
      three,
      `Three tabular digits are ${three.toFixed(2)}px in Geist at ${META}px and ` +
        `the step column is ${column}px. The column is a floor, so a longer ordinal ` +
        `widens its row rather than painting over the marker beside it — but a plan ` +
        `whose ordinals do not all fit is a list whose descriptions no longer start on ` +
        `one edge.`,
    ).toBeLessThanOrEqual(column);
  });
});

describe("the instruction list's kind column", () => {
  it("holds every file kind and config source Tervin names, in a face it does not ship", () => {
    const column = constant("components/ProjectInstructions.tsx", "KIND_COLUMN");
    const source = readFileSync(join(SRC, "components/ProjectInstructions.tsx"), "utf8");
    const BODY = rung("--text-body");

    // Both tables, read out of the component. A ninth instruction kind or a fifth MCP
    // config source arrives here as a new label, which is the change this measurement
    // exists to see.
    const labels = ["KIND_LABEL", "MCP_LABEL"].flatMap((table) => {
      const body = new RegExp(`const ${table}[^=]*= \\{([^}]*)\\}`, "s").exec(source)![1]!;
      return [...body.matchAll(/:\s*"([^"]+)"/g)].map(([, label]) => label!);
    });
    expect(labels.length, "the instruction label tables were not readable").toBe(12);

    const longest = widest(MONO, labels, BODY);
    expect(
      longest.px,
      `"${longest.text}" is ${longest.px.toFixed(2)}px in Geist Mono at ${BODY}px and ` +
        `the kind column is ${column}px. It is a floor, so nothing clips — the row with ` +
        `the long label pushes its own description right and the list stops lining up.`,
    ).toBeLessThanOrEqual(column);

    // The face is the user's, so the honest form of the claim is a ceiling anyone with
    // one of the other eight faces can check: a monospaced face has a single advance,
    // so every label fits whenever that advance is at most the column divided by the
    // longest label's character count. Same argument the diff gutter's ceiling makes.
    const characters = Math.max(...labels.map((l) => [...l].length));
    const ceiling = column / characters / BODY;
    expect(ceiling, `the kind column tolerates ${ceiling.toFixed(3)}em per character`)
      .toBeGreaterThanOrEqual(0.63);

    const advance = width(MONO, "8", BODY) / BODY;
    expect(advance, `Geist Mono's advance is ${advance.toFixed(3)}em`)
      .toBeLessThanOrEqual(ceiling);
  });
});


/* ------------------------------------------------------------------ settings
 *
 * Spec 20.10.6's half, and it is the largest set of fixed widths in one file: a nav
 * rail, a name column drawn by five lists, a leading label drawn by four rows, the
 * keybinding editor's action column, the policy rule's name, and the audit log's four.
 * None of them had ever been measured, and two were too narrow — a runtime id this
 * product ships and a timestamp in the reader's own locale, both painting across the
 * column beside them because a `<span>` with a `width` and no `overflow` neither clips
 * nor ellipsises.
 *
 * The columns holding a string Tervin chooses are measured against the whole
 * vocabulary, read out of the source that declares it. The ones holding a string the
 * user chose truncate, and what is asserted there is the truncation.
 */

/**
 * The Settings surface's shipping modules, read once per assertion so a failure quotes
 * what ships.
 *
 * A list rather than one file, because Settings is a folder since phase 2c: the widths are
 * declared once in `controls.tsx` and read by the section modules beside it, so a scan
 * that opened one of them would measure a fraction of the call sites and report the rest
 * as gone. `components/SettingsPanel.tsx` was the single file this read, and 2c's
 * retirement task deleted it.
 */
function settingsModules(): { name: string; text: string }[] {
  const dir = join(SRC, "surfaces/settings");
  return readdirSync(dir)
    .filter((name) => name.endsWith(".tsx") && !name.includes(".test."))
    .sort()
    .map((name) => ({
      name: `surfaces/settings/${name}`,
      text: readFileSync(join(dir, name), "utf8"),
    }));
}

/** Every settings module concatenated, for a scan that does not care which one answered. */
function settings(): string {
  return settingsModules().map((module) => module.text).join("\n");
}

/** `file:line` for an index into one module's text, so a failure names where to look. */
function where(name: string, text: string, index: number): string {
  return `${name}:${text.slice(0, index).split("\n").length}`;
}

describe("Settings' section rail", () => {
  it("holds the longest section name in the box the rail leaves a label", () => {
    // The surface Settings is since phase 2c, rather than the component it replaced.
    // `SettingsPanel.tsx` drew a rail nobody could reach for the length of that phase, and
    // 2c's retirement task deleted it.
    const rail = constant("surfaces/settings/controls.tsx", "NAV_COLUMN");
    const model = readFileSync(join(SRC, "surfaces/settings/useSettings.ts"), "utf8");
    const table = /export const SETTINGS_SECTIONS: SettingsSection\[\] = \[([\s\S]*?)\n\];/.exec(
      model,
    );
    expect(table, "useSettings.ts no longer declares a SETTINGS_SECTIONS table").not.toBeNull();
    // The names arrive as catalogue keys, so the key is read out of the table and
    // resolved through `t` before it is measured. `prose.test.ts` does the same, for the
    // same reason: a twenty-character key measured where a sentence should have been is a
    // measurement of nothing.
    const labels = [...table![1]!.matchAll(/name: t\("(settings\.nav\.[a-z]+)"\)/g)].map(
      ([, key]) => t(key as StringKey),
    );
    // Nine: the design's eight sections and Advanced beside them. Every one of them is
    // drawn in the rail, and the count is what says the table was read rather than
    // missed.
    expect(labels.length, "the section table was not readable").toBe(9);

    // The rail's own `--sp-2` on each side, the item's `--sp-2` on each side (`.nav-item`
    // sets `padding: 0 var(--sp-2)`), and the 2px selection edge `.nav-col > .nav-item`
    // reserves. Every term is read rather than written here, so narrowing the rail or
    // widening the item's inset fails this instead of clipping a section name.
    const inset = rung("--sp-2");
    const box = rail - inset * 2 - inset * 2 - 2;
    const longest = widest(SANS, labels, rung("--text-secondary"));

    // Non-vacuity, and the one name that decides this: "Isolation defaults" is the
    // longest of the nine, so a table read as empty or as one row would pass the bound
    // below on a measurement of nothing.
    expect(labels).toContain("Isolation defaults");

    expect(
      longest.px,
      `"${longest.text}" is ${longest.px.toFixed(2)}px in Geist at ` +
        `${rung("--text-secondary")}px and the rail leaves ${box}px for it. The item ` +
        `declares no overflow, so a longer name does not truncate — it widens the ` +
        `button past the rail and paints over the section beside it.`,
    ).toBeLessThanOrEqual(box);
  });
});

describe("Settings' name column", () => {
  it("holds every runtime Tervin ships, and truncates because four of five lists do not", () => {
    const column = constant("surfaces/settings/controls.tsx", "NAME_COLUMN");
    const longest = widest(SANS, AGENT_NAMES, rung("--text-body"));
    expect(
      longest.px,
      `"${longest.text}" is ${longest.px.toFixed(2)}px in Geist at ` +
        `${rung("--text-body")}px and the name column is ${column}px.`,
    ).toBeLessThanOrEqual(column);

    // The claim that makes the measurement an upper bound rather than a guarantee: a
    // terminal profile, an agent profile, an imported candidate, an alias, an ACP agent
    // somebody registered, and — since the Bridge tab — a Thread's title and an MCP
    // server named by whoever wrote the config a session read, are all named by somebody
    // other than Tervin. No width is safe for any of them, so each of those call sites
    // clips. Spec 20.10.3 gave the Deck's runtime column the same answer for the same
    // reason.
    const uses: { at: string; around: string }[] = [];
    for (const { name, text } of settingsModules()) {
      for (const m of text.matchAll(/width: NAME_COLUMN/g)) {
        const line = Number(where(name, text, m.index!).split(":")[1]);
        uses.push({
          at: where(name, text, m.index!),
          around: text.split("\n").slice(line - 6, line + 1).join("\n"),
        });
      }
    }
    // Twelve since the Roles section landed with the `role_*` commands: a Role's name is
    // the same kind of value as a profile's — somebody else's words in a column beside a
    // control — so it reserves the same width and truncates for the same reason.
    expect(uses.length, "the name column lost its call sites").toBe(12);
    for (const use of uses) {
      // Two of the twelve are the width of a field rather than of a text column: an input
      // scrolls its own content and cannot paint outside itself. Both are Glow `Field`s
      // since phase 2c, where they were bare `<input>` elements before, so the exemption
      // names the component as well as the element.
      if (/<input|<Field/.test(use.around)) continue;
      expect(use.around, `${use.at} reserves the name column and does not truncate`).toMatch(
        /truncate/,
      );
    }
  });
});

describe("Settings' leading columns", () => {
  it("holds the row labels, the shell names and a policy rule's name", () => {
    const source = settings();

    const labels = [...source.matchAll(/width: ROW_LABEL_COLUMN[^>]*>\s*([^<{]+?)\s*</g)].map(
      ([, text]) => text!,
    );
    // Four, which is what it was before phase 2d added the well-form row and what it is
    // again since that prototype was deleted. The count is an equality rather than a floor
    // for the reason the widest() below exists: a label that arrived without being measured
    // is one that could be wider than the column reserves.
    expect(labels.length, "the settings row labels were not readable").toBe(4);
    const label = widest(SANS, labels, META);
    const labelColumn = constant("surfaces/settings/controls.tsx", "ROW_LABEL_COLUMN");
    expect(
      label.px,
      `"${label.text}" is ${label.px.toFixed(2)}px at the metadata rung and the leading ` +
        `label column is ${labelColumn}px.`,
    ).toBeLessThanOrEqual(labelColumn);

    // The shells Tervin has a driver for, plus the two words the supervisor row draws in
    // the same column deliberately — it is the same table read one field down — plus the
    // two names `UndrivableShell::shell` can hold, because the Bridge tab's completion
    // row draws that in this column rather than inventing a second width for it.
    const shells = [
      "zsh",
      "bash",
      "fish",
      "pwsh",
      "nushell",
      "PowerShell",
      "This window",
      "Daemon",
    ];
    const shell = widest(SANS, shells, rung("--text-body"));
    const shellColumn = constant("surfaces/settings/controls.tsx", "SHELL_COLUMN");
    expect(
      shell.px,
      `"${shell.text}" is ${shell.px.toFixed(2)}px and the shell column is ${shellColumn}px.`,
    ).toBeLessThanOrEqual(shellColumn);

    // Every rule the engine ships, read out of the Rust that declares them: a seventh
    // default rule arrives here as a new name, which is the change this exists to see.
    const rust = readFileSync(join(REPO, "crates/rules-engine/src/policy.rs"), "utf8");
    const names = [...rust.matchAll(/\bask\(\n\s+"([^"]+)"/g)].map(([, n]) => n!);
    expect(names.length, "rules-engine's default_rules() was not readable").toBeGreaterThan(4);
    const ruleName = widest(SANS, names, rung("--text-body"));
    const ruleColumn = constant("surfaces/settings/controls.tsx", "RULE_COLUMN");
    expect(
      ruleName.px,
      `"${ruleName.text}" is ${ruleName.px.toFixed(2)}px and the rule column is ${ruleColumn}px.`,
    ).toBeLessThanOrEqual(ruleColumn);
  });

  it("holds the longest action name the keybinding editor can draw", () => {
    const km = readFileSync(join(SRC, "lib/keymap.ts"), "utf8");
    const labels = [...km.matchAll(/label: "([^"]+)"/g)].map(([, l]) => l!);
    expect(labels.length, "the default bindings were not readable").toBeGreaterThan(40);
    const longest = widest(SANS, labels, rung("--text-body"));
    const column = constant("surfaces/settings/controls.tsx", "ACTION_COLUMN");
    expect(
      longest.px,
      `"${longest.text}" is ${longest.px.toFixed(2)}px in Geist at ` +
        `${rung("--text-body")}px and the action column is ${column}px. The span carries ` +
        `\`flex: "none"\` and no overflow, so a longer label paints over the chord ` +
        `beside it — which is the one thing on that row somebody came to read.`,
    ).toBeLessThanOrEqual(column);
  });
});

describe("the audit log's columns", () => {
  it("holds a 12-hour timestamp, which is what a US machine draws", () => {
    const column = constant("surfaces/settings/controls.tsx", "AUDIT_TIME_COLUMN");
    // `toLocaleString()` follows the reader's locale, so the string is not one this file
    // chooses. Two forms are measurable from here and the wider is the 12-hour one: at
    // 132 — the width this column shipped at — its seconds and its meridiem painted
    // across the actor beside it, on every machine set to a 12-hour clock.
    const twelve = "31/12/2026, 11:59:59 PM";
    const measured = width(SANS, twelve, META);
    expect(
      measured,
      `"${twelve}" is ${measured.toFixed(2)}px at the metadata rung and the timestamp ` +
        `column is ${column}px. Locales this repository cannot enumerate are handled by ` +
        `the ellipsis, with the whole stamp in the row's \`title\`.`,
    ).toBeLessThanOrEqual(column);
    expect(settings(), "the timestamp no longer truncates").toMatch(
      /className="tabular truncate"/,
    );
  });

  it("holds the longest runtime id this product ships, in the actor column", () => {
    const column = constant("surfaces/settings/controls.tsx", "AUDIT_ACTOR_COLUMN");
    // The actor is a runtime id, `tervin` or `user`. `claude-code-acp` is 87.55px, which
    // is why this column was wrong at 80: a shipped adapter's own id did not fit. It is
    // also whatever id a user gave an agent they registered, so this is a floor under
    // the shipped vocabulary rather than a guarantee, and the column truncates.
    //
    // The ids, and not every literal that is spelled like one: `text-generation-webui`
    // is a `display_name` whose runtime id is `local-5000`, and it can no more reach
    // this column than "Claude Code" can.
    const longest = widest(SANS, [...AGENT_RUNTIME_IDS, "tervin", "user"], META);
    expect(
      longest.px,
      `"${longest.text}" is ${longest.px.toFixed(2)}px at the metadata rung and the ` +
        `actor column is ${column}px.`,
    ).toBeLessThanOrEqual(column);
  });

  it("holds every phase and every decision the engine writes", () => {
    // Both vocabularies are short and closed: the phase is what `append_audit` is called
    // with, the decision is what a `Decision` resolves to. Measured together because
    // they are two columns of one row and either one overrunning hides the other.
    const phase = widest(SANS, ["requested", "decided", "pre_exec", "post_exec"], META);
    expect(phase.px).toBeLessThanOrEqual(
      constant("surfaces/settings/controls.tsx", "AUDIT_PHASE_COLUMN"),
    );
    const decision = widest(SANS, ["allowed", "denied", "asked", "deferred"], META);
    expect(decision.px).toBeLessThanOrEqual(
      constant("surfaces/settings/controls.tsx", "AUDIT_DECISION_COLUMN"),
    );
  });
});

/* ------------------------------- the rows, against the narrowest window */

/**
 * The narrowest window the product permits, from the window config rather than a
 * literal here.
 *
 * `minWidth` in `tauri.conf.json` is the only place the number exists, and it is a
 * number somebody can change: a measurement taken against 720 while the window opened
 * at 640 would be a measurement of nothing.
 */
function minimumWindowWidth(): number {
  const conf = readFileSync(
    join(REPO, "crates", "tervin-app", "tauri.conf.json"),
    "utf8",
  );
  const found = /"minWidth"\s*:\s*(\d+)/.exec(conf);
  if (!found) throw new Error("tauri.conf.json declares no window minWidth");
  return Number(found[1]);
}

const MIN_WINDOW = minimumWindowWidth();

/**
 * The shortest window the product permits, from the same file for the same reason.
 *
 * The rail is a column, so it is the height that decides whether twelve surfaces fit
 * without it having to scroll, which is a question the width has never had to answer
 * about anything in this file before.
 */
function minimumWindowHeight(): number {
  const conf = readFileSync(join(REPO, "crates", "tervin-app", "tauri.conf.json"), "utf8");
  const found = /"minHeight"\s*:\s*(\d+)/.exec(conf);
  if (!found) throw new Error("tauri.conf.json declares no window minHeight");
  return Number(found[1]);
}

/** A spacing rung, by number, off the stylesheet. */
function sp(n: number): number {
  return rung(`--sp-${n}`);
}

/**
 * The horizontal box a class rule adds around its text: padding both sides plus border
 * both sides, read out of the rule rather than restated.
 *
 * Only the shorthand forms this stylesheet actually writes are understood — `padding: 0
 * 11px` and `padding: 0 var(--sp-4)` — and anything else throws rather than being
 * guessed at, because a silently-zero box would make every "it fits" claim below pass.
 */
function ruleOf(selector: string): string {
  const found = new RegExp(
    `\\n${selector.replace(/[.]/g, "\\.")}\\s*\\{([^}]*)\\}`,
  ).exec(BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, ""));
  if (!found) throw new Error(`base.css declares no ${selector}`);
  return found[1]!;
}

function boxOf(selector: string): number {
  const rule = ruleOf(selector);
  const padding = /padding:\s*[^;]*?\s(?:var\((--[a-z0-9-]+)\)|(\d+)px)\s*;/.exec(rule);
  if (!padding) throw new Error(`${selector} declares no two-value horizontal padding`);
  const inset = padding[1] ? rung(padding[1]) : Number(padding[2]);
  const border = /border:\s*(\d+)px/.exec(rule);
  return inset * 2 + (border ? Number(border[1]) * 2 : 0);
}

const APP = readFileSync(join(SRC, "App.tsx"), "utf8");

/**
 * The twelve surface labels, from the list both renderings are drawn from.
 *
 * A copy here would be the second list `SURFACES`' own docblock is about — it exists
 * because the palette had one, and History was the surface no search could find.
 */
function surfaceLabels(): string[] {
  const block = /export const SURFACES[\s\S]*?\n\];/.exec(APP);
  if (!block) throw new Error("App.tsx declares no SURFACES list");
  const labels = [...block[0].matchAll(/label:\s*"([^"]+)"/g)].map(([, l]) => l!);
  expect(labels.length, "the surface list is unreadable").toBe(12);
  return labels;
}

/**
 * The Glow stylesheet, as text.
 *
 * The shell's two bands are Glow primitives now: the top bar is `.glow-topbar` and the tab
 * row is `.glow-tab`, so the boxes this file measures them against are declared there
 * rather than in `base.css`. Comments stripped once, for the reason `ruleOf` strips them:
 * a padding written in prose is not a padding.
 */
const GLOW_CSS = readFileSync(join(DESIGN, "glow", "glow.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/** The shell's own top bar, as text, for the two literals it declares. */
const SHELL_TOPBAR = readFileSync(join(SRC, "shell", "TopBar.tsx"), "utf8");

/**
 * The three controls in the right cluster that declare a width of their own.
 *
 * Read rather than restated, for the reason the whole file reads: a cap widened in the
 * component and copied here is a floor that agrees with the product until somebody moves
 * one of the two.
 */
const SHELL_AGENT_CHIP = readFileSync(join(SRC, "shell", "DefaultAgentChip.tsx"), "utf8");
const SHELL_GIT_CHIP = readFileSync(join(SRC, "shell", "GitChip.tsx"), "utf8");
const SHELL_SPARKLINE = readFileSync(join(SRC, "shell", "TokenSparkline.tsx"), "utf8");
const SHELL_BELL = readFileSync(join(SRC, "shell", "Bell.tsx"), "utf8");

/**
 * What `glow.css` declares for one selector unconditionally, as text.
 *
 * **Every matching rule and not the first, and a grouped prelude is read by all of its
 * names.** `.glow-topbar-left` and `.glow-topbar-right` share a rule for what they have in
 * common and the cluster has a second rule of its own; a reader that stopped at the first
 * match answered a question about the wrong rule while looking exactly like it had worked,
 * which is how a `min-width: 0` assertion on the cluster passed against the shared rule.
 *
 * **And only rules that apply to everybody.** A rule nested in an at-rule is a rule under a
 * condition, and concatenating one into this answer would let a positive assertion be
 * satisfied by a declaration that only exists for a reader who asked for less motion: the
 * `prefers-reduced-motion` block at the foot of the file is exactly that shape, five
 * selectors and one declaration. So the walk counts braces and takes a body only where the
 * opening brace is the first one open, which is the depth at-rules put their contents below.
 *
 * Failing by name is the point: a silently empty body would make every box below zero and
 * every "it fits" claim pass.
 */
function glowRule(selector: string): string {
  const bodies: string[] = [];
  let depth = 0;
  let preludeAt = 0;
  let bodyAt = 0;
  let wanted = false;

  for (let at = 0; at < GLOW_CSS.length; at++) {
    const character = GLOW_CSS[at];
    if (character === "{") {
      depth++;
      if (depth === 1) {
        const prelude = GLOW_CSS.slice(preludeAt, at);
        // An at-rule's own prelude is never a selector, and its body is at depth 1, so its
        // nested rules open their braces at depth 2 and are skipped by the check above.
        wanted =
          !prelude.trimStart().startsWith("@") &&
          prelude.split(",").map((name) => name.trim()).includes(selector);
        bodyAt = at + 1;
      }
    } else if (character === "}") {
      depth--;
      if (depth === 0) {
        if (wanted) bodies.push(GLOW_CSS.slice(bodyAt, at));
        wanted = false;
        preludeAt = at + 1;
      }
    }
  }

  if (bodies.length === 0) throw new Error(`glow.css declares no unconditional ${selector}`);
  return bodies.join("");
}

/** A custom property declared in `glow.css`'s own `:root` block. */
function glowRung(name: string): number {
  const found = new RegExp(`^\\s*${name}:\\s*([\\d.]+)px;`, "m").exec(GLOW_CSS);
  if (!found) throw new Error(`glow.css declares no ${name}`);
  return Number(found[1]);
}

/**
 * The horizontal box a `glow.css` rule adds around its text.
 *
 * `boxOf` one level up does this for `base.css`; the two are separate because they read
 * different files and because only this one has to understand `padding: 0 14px 0 var(…)`,
 * which is the top bar's asymmetric inset.
 */
function glowBoxOf(selector: string): number {
  const rule = glowRule(selector);
  const two = /padding:\s*0\s+(?:var\((--[a-z0-9-]+)\)|(\d+)px)\s*;/.exec(rule);
  if (two) return (two[1] ? rung(two[1]) : Number(two[2])) * 2;
  const four = /padding:\s*0\s+(?:var\((--[a-z0-9-]+)\)|(\d+)px)\s+0\s+(?:var\((--[a-z0-9-]+)\)|(\d+)px)\s*;/.exec(
    rule,
  );
  if (!four) throw new Error(`${selector} declares no horizontal padding this file can read`);
  const right = four[1] ? rung(four[1]) : Number(four[2]);
  const left = four[3] ? rung(four[3]) : Number(four[4]);
  return right + left;
}

/** A `gap` out of a `glow.css` rule, which may be a rung or a literal. */
function glowGap(selector: string): number {
  const found = /gap:\s*(?:var\((--[a-z0-9-]+)\)|(\d+)px)\s*;/.exec(glowRule(selector));
  if (!found) throw new Error(`${selector} declares no gap`);
  return found[1] ? rung(found[1]) : Number(found[2]);
}

/**
 * The room at the two ends of the top bar that no control can use.
 *
 * The band's own padding plus the three macOS traffic lights, which the left cluster
 * reserves with a spacer of its own. The lights are a fact about the platform rather than a
 * decision this design system makes, which is why 84 is not a rung and why the spacer is
 * the difference between 84 and the band's own inset.
 */
function topBarOuterPadding(): number {
  const found = /const TRAFFIC_LIGHTS = (\d+);/.exec(SHELL_TOPBAR);
  if (!found) throw new Error("shell/TopBar.tsx declares no TRAFFIC_LIGHTS spacer");
  return glowBoxOf(".glow-topbar") + Number(found[1]);
}

/**
 * A key cap's width, which is its glyphs and nothing else.
 *
 * `kbd` declares a face, a size and a colour, no padding and no border, so there is no
 * box to add. Measured in `MONO` rather than in the system mono `--font-keycap` names: the
 * two are not the same face, and Geist Mono is the widest advance this repository can
 * actually measure. An over-estimate is the safe direction for a floor.
 */
function kbdBox(keys: string): number {
  return width(MONO, keys, rung("--text-chip"));
}

/**
 * The tab row's drawn width: five labels, their insets, and the strip's own gaps.
 *
 * The five are read out of `SURFACES` through the `tab` flag rather than written here, for
 * the reason the whole list is read rather than copied: a sixth tabbed surface has to move
 * this number, and a literal five here would be the copy that does not.
 */
function tabRowWidth(): number {
  const box = glowBoxOf(".glow-tab");
  const size = rung("--text-body");
  const labels = tabbedSurfaceLabels();
  const gap = Number(/gap:\s*(\d+)px/.exec(glowRule(".glow-tabs"))![1]);
  return (
    labels.reduce((total, label) => total + box + width(SANS, label, size), 0) +
    gap * (labels.length - 1)
  );
}

/** The labels of the surfaces carrying `tab: true`, from the one list. */
function tabbedSurfaceLabels(): string[] {
  const block = /export const SURFACES[\s\S]*?\n\];/.exec(APP);
  if (!block) throw new Error("App.tsx declares no SURFACES list");
  const rows = [...block[0].matchAll(/label: "([^"]+)", tab: (true|false)/g)];
  expect(rows.length, "the surface list is unreadable").toBe(12);
  const tabbed = rows.filter(([, , flag]) => flag === "true").map(([, label]) => label!);
  expect(tabbed.length, "the tab row is no longer five of the twelve").toBe(5);
  return tabbed;
}

/**
 * The top bar with the right cluster at its label floors, its last resort.
 *
 * **The bar this measures has changed shape three times and the measurement is what allowed
 * each.** It held the surface navigation once, and this function is where the arithmetic
 * for that lived: seven labels were 344.10px against 626px of usable bar, which is what
 * put the `NARROW` collapse in, cost the badges at small widths, and shortened the waiting
 * chip's sentence to a count. That navigation went to a footer dock, the dock went to the
 * v3 rail, and the cluster of pre-v3 controls that followed it into the bar has now been
 * replaced by the design's own six.
 *
 * **Two things give way, in an order, and this is the state after both.** The pill gives
 * way first, down to its own min-content, which is the width at which it still says its
 * name and shows its chord; then the cluster's labels elide, because the centre track's
 * min-content base is what the grid honours before the cluster's `max-content` limit. The
 * tab row never gives way, since a tab reading `Setti…` is a place nobody can find, and
 * `.lockup` and every Glow band control are `flex: 0 0 auto` for reasons written beside
 * their own rules. This sum keeps the capped display name and the project initial while
 * the branch, runtime, model and person's name are gone. At 1440 the product draws the
 * whole cluster and a 300px pill, which `tests/e2e/shell-width.e2e.ts` measures in a real window
 * because nothing in this file can know how long somebody's branch name is.
 *
 * Every control in the cluster draws nothing when it has nothing to say: no git status, no
 * profile, no tokens reported, no environment yet. So this is the *widest* that last resort
 * gets rather than what it usually is. A floor has to be measured against the worst case.
 */
function topBarAtLabelFloors(): number {
  const control = rung("--text-control");
  // The band's own gap between its three slots, and the gap inside each cluster.
  const slotGap = glowGap(".glow-topbar");
  const clusterGap = glowGap(".glow-topbar-left");

  // The lockup, which is one image and nothing else. No border and no padding, it is a mark
  // rather than a control, which is `.lockup`'s whole argument.
  //
  // **It was three terms and it is one, and both losses are the same decision.** The mark
  // was 20px and the design's own 9px gap sat between it and the word; the wordmark image
  // already contains the T, which is why the design's header draws the image alone, so
  // there is no glyph beside it and nothing to space. The word itself was `tervin` at 17px
  // and this line used to advance it through the sans face; what is left is the image,
  // drawn at `--wordmark-h` with `width: auto`, so what it takes across is the file's own
  // aspect times that height. Both numbers come from the file rather than from a literal
  // here: a logo re-exported at a different aspect changes the bar's rigid content, and a
  // number written down would go on agreeing with the old one.
  const logo = pngSize(join(SRC, "assets", "tervin-logo.png"));
  const lockup = (logo.width / logo.height) * rung("--wordmark-h");

  // A Glow band control's own box. The padding is on `.glow-button.is-band` and the 1px
  // border is on `.glow-button`, which `glowBoxOf` does not reach, so it is added here.
  const bandBox = glowBoxOf(".glow-button.is-band") + 2;
  const bandGap = glowGap(".glow-button");

  // **The two chips that hold names give way, and that is what makes this a floor.** Each
  // declares `shrink`; the ordered tracks below keep the display name while the other
  // labels reach zero. The box, hairlines, glyph and dirty mark cannot elide either.
  // "gives way in the design's order" below asserts the `shrink` is really there,
  // because without it every cap below would be a width rather than a ceiling.
  const shrinks = (source: string) => /\n\s*shrink\n/.test(source);
  expect(shrinks(SHELL_AGENT_CHIP), "the agent chip no longer gives way").toBe(true);
  expect(shrinks(SHELL_GIT_CHIP), "the git chip no longer gives way").toBe(true);

  // The hairline between two facts inside one control, from the rule that draws it rather
  // than as the 1 it happens to be: `.ctl-split` is a width, and a width in this file is
  // read out of the stylesheet like every other one.
  const hairline = Number(/\n\.ctl-split\s*\{[^}]*?width:\s*(\d+)px/.exec(BASE_CSS)![1]);

  /**
   * The box a glyph takes in a band control, from the call site that asks for it.
   *
   * `IconBranch` and `IconBell` are square and take their side from the `size` the caller
   * passes, so the number to read is the one in the component rather than the icon's own
   * default. Written as a reader because these were literals here first, and a literal is
   * the copy that goes on agreeing with the product until somebody resizes the glyph.
   */
  const glyphIn = (source: string, icon: string): number => {
    const found = new RegExp(`<${icon} size=\\{(\\d+)\\}`).exec(source);
    if (!found) throw new Error(`${icon} is not drawn at a size this file can read`);
    return Number(found[1]);
  };

  // The default agent and model chip: the box, the sensitive marker, two hairlines between
  // its three facts, and the gaps. The display name keeps its cap even at this floor.
  const marker = Number(/\n\.dot \{[^}]*?width:\s*(\d+)px/.exec(BASE_CSS)![1]);
  const nameCap = Number(
    /max-width:\s*(\d+)px/.exec(glowRule('.glow-topbar-agent-name'))![1],
  );
  const agentChip = bandBox + marker + hairline * 2 + bandGap * 4 + nameCap;

  // The git chip: the branch glyph and the dirty mark, neither of which can elide.
  const gitChip =
    bandBox + glyphIn(SHELL_GIT_CHIP, "IconBranch") + width(MONO, "[!?]", control) + bandGap * 2;

  // The sparkline's own box, from the component that declares it.
  const spark = Number(/const WIDTH = (\d+);/.exec(SHELL_SPARKLINE)![1]);

  // The health dot, which is `.dot` and nothing else, at the same width the marker inside
  // the agent chip is: one rule, read once.
  const dot = marker;

  // The bell: a band control holding one glyph. Its badge is `position: absolute` and
  // opens no width of its own.
  const bell = bandBox + glyphIn(SHELL_BELL, "IconBell");

  // The identity keeps its disc, gap and one mono project initial. A person's name
  // shares the shrinking column rather than holding it wider than the project floor.
  const identityGap = glowGap(".glow-kebab-trigger.is-custom");
  const identity = rung("--h-28") + identityGap + width(MONO, "0", META);

  const left = lockup + tabRowWidth() + clusterGap;
  const right =
    agentChip + gitChip + spark + dot + bell + identity + clusterGap * 5;
  // Two gaps between the three slots. The live regions in the right cluster are
  // `position: absolute` and out of flow, so they open none of their own.
  return left + right + slotGap * 2;
}

describe("the top bar, at the narrowest window the config permits", () => {
  it("spends_the_project_then_the_runtime_then_the_branch_without_proportional_shrinking", () => {
    // Read the last declaration of each property so a later flex or minimum cannot leave
    // this green merely because the earlier, correct declaration is still in the file.
    const declarations = (selector: string): Record<string, string> => Object.fromEntries(
      glowRule(selector).split(";").filter((part) => part.includes(":")).map((part) => {
        const colon = part.indexOf(":");
        return [part.slice(0, colon).trim(), part.slice(colon + 1).trim()];
      }),
    );

    for (const selector of [".glow-topbar-facts", ".glow-topbar-launch"]) {
      expect(declarations(selector), selector).toMatchObject({
        display: "flex", flex: "0 1 auto", "min-width": "min-content",
      });
    }
    for (const selector of [".glow-topbar-right > .glow-kebab-wrap", ".glow-topbar-agent"]) {
      expect(declarations(selector), selector).toMatchObject({
        flex: "1 1 0px", "min-width": "min-content", "max-width": "max-content",
      });
      // An auto basis here restores the original proportional loss even if the factor
      // remains 1. Longhands must not quietly override the shorthand above either.
      expect(declarations(selector)).not.toHaveProperty("flex-basis");
      expect(declarations(selector)).not.toHaveProperty("flex-shrink");
    }
    // 1ch and not min-content: every label in the cluster is `.truncate`, which is nowrap,
    // so its min-content is the whole label, and a min-content floor held the identity at
    // its full width at 1280 while the runtime gave way first (measured in WebKit). 1ch is
    // the initial's advance only in the face the initial is drawn in, so the row carries
    // that face and the disc and the person's name take the interface face back.
    expect(declarations('.glow-topbar-right > .glow-kebab-wrap > .glow-kebab-trigger.is-custom > .row')).toMatchObject({
      display: "grid", "grid-template-columns": "max-content minmax(1ch, max-content)",
      "font-family": "var(--font-meta)", "font-size": "var(--text-meta)",
    });
    for (const selector of [".glow-topbar-identity-disc", ".glow-topbar-identity-name"]) {
      expect(declarations(selector)["font-family"], selector).toBe("var(--font-ui)");
    }
    expect(declarations(".glow-topbar-project > :first-child").flex).toBe("none");

    for (const selector of [
      '.glow-topbar-agent > .glow-button:has(.glow-topbar-runtime)',
      '.glow-topbar-launch > .glow-button',
    ]) {
      expect(declarations(selector), selector).toMatchObject({
        display: "grid", "grid-auto-flow": "column", "grid-auto-columns": "max-content",
        "grid-template-columns": "max-content minmax(0, max-content)", "min-width": "min-content",
      });
    }
    expect(declarations(
      '.glow-topbar-agent > .glow-button:has(.glow-topbar-model)',
    )["grid-template-columns"]).toBe(
      "max-content minmax(0, max-content) max-content max-content max-content minmax(0, max-content)",
    );
    for (const label of [".glow-topbar-runtime", ".glow-topbar-branch"]) {
      expect(declarations(label)["min-width"], label).toBe("0");
    }
  });

  it("leaves the palette pill enough room to say its own name and show its chord", () => {
    const usable = MIN_WINDOW - topBarOuterPadding();
    const rigid = topBarAtLabelFloors();
    const forThePill = usable - rigid;

    // What the pill has to hold: the chord cap, the placeholder, the one gap between them
    // and the field's own inset. Below this it would elide its own placeholder, which is a
    // control that stops saying what it is.
    //
    // **Two children and one gap, where this was three and two.** The magnifier left with
    // the design pass: `Tervin.dc.html` line 65 draws the cap, then the placeholder, and no
    // glyph at all, so the 14px this used to add for one is gone with it.
    const pillBox = boxOf(".searchfield");
    const gap = Number(/\.searchfield \{[\s\S]*?gap:\s*(\d+)px/.exec(BASE_CSS)![1]);
    const contents =
      pillBox + width(SANS, "Search commands", rung("--text-secondary")) + kbdBox("⌘P") + gap;

    expect(
      forThePill,
      `the top bar's content at its label floors is ${rigid.toFixed(2)}px and a ` +
        `${MIN_WINDOW}px window leaves it ${usable}px, so the palette pill has ` +
        `${forThePill.toFixed(2)}px and needs ${contents.toFixed(2)}px to say "Search ` +
        `commands" with its chord beside it. The pill's floor is the last thing this bar ` +
        `gives up, so a shortfall here is a bar that cannot be drawn inside the window at ` +
        `all rather than one that elides something else first.`,
    ).toBeGreaterThanOrEqual(contents);
  });

  it("funds the design's whole 480 pill at 1440 once the retained display name and initial are counted back", () => {
    // Adding back the retained display name and project initial must recover the former
    // budget, so unrelated growth cannot hide behind the cost of preserving them. The
    // shortfall itself is not asserted: a smaller cluster is an improvement and must
    // not fail this claim merely because it can fund the whole pill again.
    const declared = Number(/const PALETTE_PILL = (\d+);/.exec(SHELL_TOPBAR)![1]);
    expect(declared).toBe(480);

    // 1440 is the design's standard window; this is arithmetic, not a breakpoint.
    const standard = 1440;
    const room = standard - topBarOuterPadding() - topBarAtLabelFloors();
    const retainedName = Number(
      /max-width:\s*(\d+)px/.exec(glowRule('.glow-topbar-agent-name'))![1],
    );
    expect(room + retainedName + width(MONO, "0", META)).toBeGreaterThanOrEqual(declared);
  });

  it("gives way in the design's order, which is what the bar's three tracks say", () => {
    // The claim the measurements above rest on, as the rules that produce it. `.lockup` is
    // `flex: 0 0 auto` and so is every Glow band control: a label that wrapped inside a
    // 28px control would be worse than a bar that overflows, so a `minWidth: 0` on one of
    // them does nothing on its own, which is what the identity carried for thirteen specs.
    expect(ruleOf(".lockup"), ".lockup no longer refuses to shrink").toMatch(
      /flex:\s*0 0 auto/,
    );
    expect(
      glowRule(".glow-button"),
      "a band control no longer refuses to shrink",
    ).toMatch(/flex:\s*0 0 auto/);

    // The band is a grid, and the three tracks are the order. The left slot is rigid at
    // `max-content`; the centre takes what the two clusters leave and cannot go below its
    // own min-content, which is the pill saying its name with its chord; the right slot's
    // `max-content` limit is fed by grid's maximise step *before* the flexible centre is
    // expanded, so the cluster keeps its labels until the pill is at that floor and gives
    // them up afterwards. A flex row with shrink factors can only approximate that order,
    // which is why this is a grid.
    expect(glowRule(".glow-topbar"), "the band is no longer a grid").toMatch(
      /display:\s*grid/,
    );
    expect(
      glowRule(".glow-topbar"),
      "the band's three tracks are no longer the design's order",
    ).toMatch(
      /grid-template-columns:\s*max-content minmax\(min-content, 1fr\) minmax\(0, max-content\)/,
    );

    // The centre slot fills its track and centres the pill in it. `margin: 0 auto` here is
    // what it used to be and is now wrong in a way nothing would have said: an auto margin
    // on a grid item makes the item shrink-to-fit, which drew the pill at its 172px floor
    // at every width including 1800. Measured through the e2e harness before the rule was
    // written.
    expect(glowRule(".glow-topbar-centre"), "the centre slot cannot give way").toMatch(
      /min-width:\s*0/,
    );
    expect(
      glowRule(".glow-topbar-centre"),
      "the centre slot no longer centres the pill in its track",
    ).toMatch(/justify-content:\s*center/);
    expect(
      /margin:\s*0 auto/.test(glowRule(".glow-topbar-centre")),
      "the centre slot is a shrink-to-fit grid item again, which pins the pill at its floor",
    ).toBe(false);

    // The right slot fills its track too, so the chips that carry `shrink` are squeezed by
    // it. `justify-self: end` and `margin-left: auto` both size the item to fit-content
    // instead, and a cluster sized to its own content does not squeeze anything: it
    // overflows its track leftwards and paints across the pill. Measured at 1280: a 507.88
    // cluster in a 451.96 track, over the pill's last 20px.
    expect(glowRule(".glow-topbar-right"), "the cluster cannot be squeezed").toMatch(
      /min-width:\s*0/,
    );
    expect(
      glowRule(".glow-topbar-right"),
      "the cluster no longer sits at the end of its track",
    ).toMatch(/justify-content:\s*flex-end/);
    expect(
      /margin-left:\s*auto|justify-self:\s*end/.test(glowRule(".glow-topbar-right")),
      "the cluster is sized to its own content again, so nothing in it gives way",
    ).toBe(false);

    // And the pill: the design's 480 is a cap and not a width, and its floor is its own
    // min-content rather than a number. `min-width` on `.searchfield` would be that number,
    // and the one it carried was 140, which is under the 172 the placeholder and the chord
    // need between them.
    expect(SHELL_TOPBAR, "the pill no longer fills the track it is in").toMatch(
      /width: "100%", maxWidth: PALETTE_PILL/,
    );
    expect(
      /min-width:/.test(ruleOf(".searchfield")),
      "the pill has a floor of its own again, which is a number the placeholder cannot argue with",
    ).toBe(false);
    expect(ruleOf(".searchfield"), "the pill no longer follows its slot").toMatch(
      /flex:\s*1 1 auto/,
    );
  });

  it("fits twelve surface labels down a rail rather than across a bar", () => {
    // **The reversal this file asked for, in the direction it said.** Seven labels fitted
    // in a footer dock. Twelve did not, and no arrangement of a row makes them: the
    // switcher was the one thing in that band that cannot truncate, so the overflow was
    // drawn past the window's right edge and the last surfaces in the row were the ones
    // that went. The assertion then read "this is greater than the footer" and said to
    // reverse it rather than delete it when the rail landed.
    //
    // A rail is a column, so what has to fit is one label across 220px less the item's own
    // lead and the badge beside it, and what has to fit vertically is twelve 48px items in
    // a 760px window under a 56px bar. Both are measured, because "the rail is what the
    // twelve are for" is the claim.
    const railWidth = Number(
      /\n\.glow-rail\.is-expanded\s*\{[^}]*?width:\s*(\d+)px/.exec(GLOW_CSS)![1],
    );
    const lead = Number(
      /\n\.glow-rail\.is-expanded \.glow-rail-item\s*\{[^}]*?padding-left:\s*(\d+)px/.exec(
        GLOW_CSS,
      )![1],
    );
    const icon = 24 + glowGap(".glow-rail-item");
    // The badge, at its own minimum plus the margin that holds it off the rail's edge.
    const badge = rung("--h-20") + rung("--sp-5");
    const room = railWidth - lead - icon - badge;
    const longest = widest(SANS, surfaceLabels(), rung("--text-control"));

    expect(
      longest.px,
      `"${longest.text}" is ${longest.px.toFixed(2)}px in Geist at the control rung and ` +
        `the expanded rail leaves a label ${room.toFixed(2)}px beside its icon and its ` +
        `badge. `.trim(),
    ).toBeLessThanOrEqual(room);

    // And down: twelve items and the chevron's own foot inside the shortest window the
    // config permits. The rail scrolls rather than clipping, so this is about whether it
    // has to.
    const minHeight = minimumWindowHeight();
    const item = glowRung("--glow-row-h") + rung("--sp-1");
    const foot = rung("--h-32") + rung("--sp-3") * 2 + 1;
    const stack = surfaceLabels().length * item + foot + rung("--sp-2");
    expect(
      stack,
      `twelve rail items and the chevron are ${stack.toFixed(2)}px into the ` +
        `${minHeight - 56}px a ${minHeight}px window leaves under the bar`,
    ).toBeLessThanOrEqual(minHeight - 56);

    // And no collapse came back to paper over it. `surface-collapsed` was the button the
    // old bar's arithmetic forced, and re-adding one would hide surfaces behind a control
    // instead of drawing them.
    expect(APP + SHELL_TOPBAR, "a surface collapse is back").not.toMatch(
      /data-testid="surface-collapsed"/,
    );
  });

  it("says the whole waiting sentence at every width, because it is no longer in the bar", () => {
    // **The claim survived the control it was written about.** The waiting chip was the one
    // piece of copy in this bar that changed with the window, shortening to a count when
    // the bar overflowed, and the v3 cluster replaced it with the bell's badge, which is a
    // number at every width. What used to change with the window is the *sentence*, and the
    // sentence is now the live region, which is `position: absolute` and out of flow: it has
    // no width to run out of, so nothing can shorten it again.
    //
    // The measurement is kept because the arithmetic behind it is what stops the bar
    // overflowing at all: the content left after every label has elided still has to fit
    // the narrowest window the config permits, with the pill at its own floor beside it.
    const usable = MIN_WINDOW - topBarOuterPadding();
    expect(
      topBarAtLabelFloors(),
      `the bar at its label floors has to fit ${usable}px with the pill's floor beside it`,
    ).toBeLessThanOrEqual(usable);
    expect(SHELL_TOPBAR, "a count stands in for the sentence again").not.toMatch(
      /`\$\{waitingCount\} waiting`/,
    );
    // And the sentence is one derivation, still: the live region and the tooltip cannot
    // disagree about the product's most consequential number.
    expect(SHELL_TOPBAR, "the bar no longer draws the shared phrase").toMatch(
      /\{waitingCount > 0 \? waitingPhrase\(waitingCount\) : ""\}/,
    );
  });
});

/**
 * The JSX opening tag a `data-testid` sits in, from `<` to the `>` that closes it.
 *
 * Brace-aware rather than "the next `>`": an attribute here holds a template literal
 * with a ternary in it, and an arrow function in an `onClick` would end the tag at its
 * own `=>`. Depth is counted over `{}` so a `>` inside an expression is not the end of
 * anything.
 */
function openingTag(source: string, testid: string): string {
  const at = source.indexOf(`data-testid="${testid}"`);
  if (at < 0) throw new Error(`no data-testid="${testid}" in the source given`);
  const open = source.lastIndexOf("<", at);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    const c = source[i];
    if (c === "{") depth++;
    else if (c === "}") depth--;
    else if (c === ">" && depth === 0) return source.slice(open, i);
  }
  throw new Error(`the tag holding ${testid} is never closed`);
}

describe("the status bar under the well, at the narrowest window the config permits", () => {
  /**
   * What the band says about an ordinary workspace with one agent running: where the shell
   * is, what the branch is, how the agents stand, which disclosure level is in force, the
   * session's mode and model, what the Thread is doing, and what it has cost. Every one of
   * these is drawn from a real field; none is a worst case.
   */
  const BUSY = [
    "zsh · ~/Projects/tervin",
    "main ↑2 ↓1",
    "3 running · 2 waiting",
    "Guided",
    "default",
    "claude-sonnet-4-5",
    "waiting for approval",
    "12.4k tok · $0.42",
    // **The three the band gained on 2026-09-19, and the reason this list is a liability.**
    // It is a hand-written picture of what the strip draws, and the strip is a component —
    // so a field added there and not here leaves this attesting that the band fits at the
    // minimum window while measuring a band the product stopped drawing. It did exactly
    // that for the hour between `system_load` landing and this line.
    //
    // `node` and `pnpm` are the toolchain readout and the isolation tier is the composer's
    // consequence moved here, which is where `Tervin.dc.html:638` puts it. The versions are
    // the widest settled form rather than the narrowest, because a band that fits only a
    // short answer does not fit.
    "node v22.11.0",
    "pnpm 10.32.1",
    "Project directory",
  ];

  /**
   * The fields that cannot shrink, which is the set that decides whether anything overlaps.
   *
   * A measurement ellipsed is not a shortened measurement — `CPU 5…` is five per cent and
   * fifty per cent written the same way — so the figures and the versions hold their width
   * and the prose beside them gives way. That rule is `statusbar.dom.test.tsx`'s
   * `a_resting_figure_holds_its_width_so_a_measurement_is_never_ellipsed` and the same
   * argument at the toolchain fields.
   *
   * **It is also the set that produced a real overlap.** While the load figures were rigid
   * inside a wrapper that was not, `RAM 65%` was drawn 13.8px under the inspector button.
   * Rigid children in a shrinking parent is the shape of that defect, and this list is what
   * a future one would be caught by.
   */
  const RIGID = ["node v22.11.0", "pnpm 10.32.1", "CPU 34%", "RAM 41%"];

  const STATUS_BAR = readFileSync(join(SRC, "shell", "StatusBar.tsx"), "utf8");

  it("truncates its prose from the minimum window up and never squeezes a field that cannot shrink", () => {
    // **The claim the rail changed, and the re-reading it asked for.** The rail's
    // predecessor was a footer running the whole width of the window, and the assertion
    // there was that an ordinary workspace *cannot* fit at the minimum: 927.95px of slots
    // into 720. The minimum is 1280 now, so the same eight fields fit with room to spare,
    // and the note on that assertion said to re-read the argument rather than delete it if
    // it ever stopped being true.
    //
    // Re-read, it is this. The band is under the *centre column* rather than across the
    // window, so what it has is the window less the rail, less the surface's own inset, and
    // less whatever else stands between the window edge and the well: the file explorer
    // and a vertical tab strip, both switches in Settings. With neither it fits. With the
    // explorer open at the width it opens at it does not, and that is one checkbox away
    // from the default.
    //
    // So the truncation is still load-bearing and the reason has moved: it is not that the
    // window is small, it is that the band shares its width with the two columns beside the
    // well. The box is `height: var(--h-28)`, so a `<span>` that wrapped to its longest
    // word would paint over the terminal above it.
    //
    // **Re-read a second time on 2026-09-19, because it stopped being true again.** The band
    // gained `node`, `pnpm` and the isolation tier, and an ordinary busy workspace is now
    // 1196.88px into the 1188.00px a bare minimum window leaves. It no longer fits *even
    // with nothing beside the well*.
    //
    // That is not a regression to undo, and the note above is why: the argument was always
    // that truncation carries this band, and what changed is only how early it starts. What
    // has to hold instead — and is the claim that actually prevents a defect — is that the
    // fields which *cannot* shrink still fit, because a rigid field in a band too small for
    // it does not truncate, it overlaps its neighbour. That already happened once.
    const gap = sp(7);
    const padding = sp(5) * 2;
    const rail = Number(/\n\.glow-rail\s*\{[^}]*?width:\s*(\d+)px/.exec(GLOW_CSS)![1]);
    const toggle = glowBoxOf(".glow-button.is-band") + width(SANS, "show inspector", META);
    const slots = BUSY.reduce((total, slot) => total + width(SANS, slot, META), 0);
    const band = padding + slots + gap * BUSY.length + toggle;
    const bare = MIN_WINDOW - rail - rung("--surface-pad") * 2;
    // The explorer at the width it opens at, `listColumnWidth`'s own default, read out of
    // the store rather than written here: plus its 1px rule and the 5px handle. The floor
    // it can be dragged to is 180 and the band fits beside that; what decides this is the
    // width somebody actually gets when they switch the column on.
    const listColumn = Number(
      /listColumnWidth: (\d+),/.exec(readFileSync(join(SRC, "lib", "store.ts"), "utf8"))![1],
    );
    const withExplorer = bare - (listColumn + 6);

    const rigid =
      padding + toggle + RIGID.reduce((t, slot) => t + width(SANS, slot, META), 0) + gap * BUSY.length;

    expect(
      band,
      `an ordinary running workspace measures ${band.toFixed(2)}px of band into the ` +
        `${bare.toFixed(2)}px a ${MIN_WINDOW}px window leaves beside the rail, so the ` +
        `prose in it truncates from the minimum window up rather than only once a column ` +
        `opens`,
    ).toBeGreaterThan(bare);

    // The claim that stops a rigid field being drawn over its neighbour: everything that
    // cannot shrink fits with the explorer open as well, which is the narrowest the band
    // is ever asked to be.
    expect(
      rigid,
      `the fields that cannot shrink measure ${rigid.toFixed(2)}px, and the band is only ` +
        `${withExplorer.toFixed(2)}px wide with the file explorer open — a rigid field in ` +
        `a band too small for it overlaps rather than truncating`,
    ).toBeLessThanOrEqual(withExplorer);
    expect(
      band,
      `and ${withExplorer.toFixed(2)}px once the file explorer is open at the ` +
        `${listColumn}px it opens at, which is why every field below truncates`,
    ).toBeGreaterThan(withExplorer);
  });

  it("truncates every field it draws, and every truncated field says the whole thing somewhere", () => {
    // Found by test id, because that is what each field is identified by and one added
    // without one is invisible to the band's own tests too. The `title` half is the honesty
    // half: an ellipsis is only a fair signal where the value is reachable.
    const slots = [...STATUS_BAR.matchAll(/data-testid="(bar-[a-z-]+)"/g)].map(([, id]) => id!);
    expect(slots.length, "the band's fields are unreadable").toBeGreaterThan(8);

    for (const id of slots) {
      // The two controls rather than fields: the toggle and the way back are `flex: 0 0
      // auto` on purpose, so the text around them gives way and the things that can be
      // pressed do not. The refusal is a sentence that appears after a press and wraps.
      if (id === "bar-inspector" || id === "bar-inspector-refusal" || id === "bar-return") {
        continue;
      }
      const tag = openingTag(STATUS_BAR, id);
      expect(tag, `${id} does not truncate`).toMatch(/truncate/);
      expect(tag, `${id} truncates with no title to read the whole value from`).toMatch(
        /title=/,
      );
      // And a title that is *sometimes* absent is the same defect in the state that
      // matters: `title={x ?? undefined}` draws no tooltip exactly when the value is the
      // unusual one.
      expect(
        tag,
        `${id}'s title falls through to undefined, so the field is truncated with no ` +
          `tooltip in whichever state that is`,
      ).not.toMatch(/title=\{[^}]*undefined/);
    }
  });
});

describe("the keyboard hint bar's per-hint estimate, in the face that now draws it", () => {
  it("is generous rather than mean, which is the direction its own comment calls safe", () => {
    // `KEY_HINT_WIDTH` was estimated when `--font-ui` named a face this repository did
    // not bundle: its comment reasons from "labels run 8 to 19 characters and average
    // 14, which at `--text-meta` in the interface face is around 90px". That sentence
    // can be measured now. Too generous means `room` is small and the bar names one
    // fewer binding than it could have, which the count at the end of the row already
    // says; too mean means the last hint is clipped mid-word.
    const keymap = readFileSync(join(SRC, "lib", "keymap.ts"), "utf8");
    const labels = [...keymap.matchAll(/label:\s*"([^"]+)"/g)].map(([, l]) => l!);
    expect(labels.length, "no binding labels were found").toBeGreaterThan(30);

    const average = labels.reduce((total, l) => total + width(SANS, l, META), 0) / labels.length;
    const estimate = constant("App.tsx", "KEY_HINT_WIDTH");
    expect(
      average,
      `the average label measures ${average.toFixed(2)}px in Geist against the ` +
        `${estimate}px this reserves for a cap, a gap and a label`,
    ).toBeLessThan(estimate);

    // And the bar still names something at the narrowest window, which is the floor the
    // component's own `Math.max(1, …)` puts under it.
    const reserved = constant("App.tsx", "KEY_HINT_RESERVED");
    expect(
      Math.floor((MIN_WINDOW - reserved) / estimate),
      `a ${MIN_WINDOW}px window has ${MIN_WINDOW - reserved}px for hints`,
    ).toBeGreaterThanOrEqual(1);
  });
});

/**
 * The well's column count at a window width, from the tokens the chrome around it is
 * built from.
 *
 * `App.tsx` carries this arithmetic once, as `INSPECTOR_FIXED_CHROME`, and carries it as
 * a literal with the sum written in the comment above it. This recomputes it from the
 * stylesheet so that moving `--inspector-w`, `--surface-pad` or `--sp-3` fails here
 * rather than leaving the threshold quietly measuring a layout that no longer exists.
 */
/**
 * One terminal cell's advance as a fraction of the font size, from the measurement
 * `App.tsx` records rather than from a second guess at it.
 *
 * Written there as a division — `8.0361 / 13` — because the numerator is the one number
 * that was actually measured, in WKWebView at `fontSize: 13`. `constant` reads plain
 * numbers, so this reads the expression.
 */
function cellWidthPerFontPx(): number {
  const found = /const CELL_W_PER_FONT_PX = ([\d.]+) \/ (\d+);/.exec(APP);
  if (!found) throw new Error("App.tsx declares no CELL_W_PER_FONT_PX division");
  return Number(found[1]) / Number(found[2]);
}

function wellColumns(
  windowWidth: number,
  {
    inspector = false,
    explorer = 0,
    verticalTabs = false,
    fontSize = 13,
    railExpanded = false,
  } = {},
): number {
  // The surface area's padding, and one more of it for the gap when the inspector is the
  // second flex item in that row.
  const surface = rung("--surface-pad") * (inspector ? 3 : 2);
  // The pane's own inset, the two 1px well borders and xterm's scrollbar gutter, which is
  // 14 and is read out of the addon rather than written here. It was 15 until xterm.js
  // 6.0.0: `FitAddon` reserves a constant now, where it used to subtract a
  // `Viewport.scrollBarWidth` whose zero-measurement fallback was 15 and which macOS
  // overlay scrollbars made the answer every time.
  const pane = sp(3) * 2 + 2 + FIT_SCROLLBAR_GUTTER;
  const tabs = verticalTabs ? constant("App.tsx", "TAB_STRIP_W") : 0;
  // The surface rail, which stands between the window edge and every surface and is the
  // only one of these that is always drawn. Read out of `glow.css`, which is where the two
  // widths are declared; `App.tsx`'s `RAIL_W` is the arithmetic's copy of the same pair and
  // the assertion below holds the two together.
  const rail = Number(
    new RegExp(
      railExpanded
        ? "\\n\\.glow-rail\\.is-expanded\\s*\\{[^}]*?width:\\s*(\\d+)px"
        : "\\n\\.glow-rail\\s*\\{[^}]*?width:\\s*(\\d+)px",
    ).exec(GLOW_CSS)![1],
  );
  const perColumn = cellWidthPerFontPx() * fontSize;
  const well =
    windowWidth -
    surface -
    pane -
    tabs -
    rail -
    explorer -
    (inspector ? rung("--inspector-w") : 0);
  return Math.floor(well / perColumn);
}

describe("the terminal well at the narrowest window the config permits", () => {
  it("still holds eighty columns with nothing else beside it", () => {
    // The reason 720 is the minimum. 80 columns is what `git log`, `cargo` output and
    // almost every `--help` page assume, and below it the well wraps the thing being
    // read.
    const columns = wellColumns(MIN_WINDOW);
    expect(
      columns,
      `a ${MIN_WINDOW}px window leaves the well ${columns} columns at the default ` +
        `terminal size`,
    ).toBeGreaterThanOrEqual(80);
  });

  it("still does, with the explorer, a vertical tab strip and the rail expanded all at once", () => {
    // **The reversal the previous assertion asked for.** It was written in the direction it
    // failed: at a 720px minimum the file explorer or a vertical tab strip squeezed the
    // well under 80 columns and neither collapsed, and the note said the numbers belonged
    // in the tree rather than in a document. The design's 1280 by 760 is what fixed it, and
    // it is worth stating what that buys rather than deleting the claim: every combination
    // of the two columns holds, and so does the worst case, which is both of them with the
    // rail expanded as well.
    //
    // The rail is the new term and it is the only one always drawn, so it is in every line
    // below rather than an extra case at the end.
    const explorer = 180 + 6; // `ExplorerColumn`'s own clamp floor, plus its rule and handle.
    expect(wellColumns(MIN_WINDOW, { explorer })).toBeGreaterThanOrEqual(80);
    expect(wellColumns(MIN_WINDOW, { verticalTabs: true })).toBeGreaterThanOrEqual(80);
    expect(wellColumns(MIN_WINDOW, { explorer, verticalTabs: true })).toBeGreaterThanOrEqual(80);

    const worst = wellColumns(MIN_WINDOW, { explorer, verticalTabs: true, railExpanded: true });
    expect(
      worst,
      `a ${MIN_WINDOW}px window with the explorer at its floor, the tabs vertical and the ` +
        `rail expanded leaves the well ${worst} columns. This is the tightest arrangement ` +
        `the product permits and it has no slack: a widening of any of the three costs a ` +
        `column here.`,
    ).toBeGreaterThanOrEqual(80);
  });

  it("counts the rail in the threshold App.tsx computes from, at the widths glow.css declares", () => {
    // `RAIL_W` in `App.tsx` is the arithmetic's copy of `.glow-rail`'s two widths, because
    // there is no way for TypeScript to read a CSS declaration. A copy is acceptable where
    // something holds the two together, and this is that something: a rail that got wider
    // without this would take the extra out of the well and the inspector would go on
    // thinking it fitted.
    const found = /const RAIL_W = \{ collapsed: (\d+), expanded: (\d+) \}/.exec(APP);
    if (!found) throw new Error("App.tsx declares no RAIL_W pair");
    const collapsed = Number(
      /\n\.glow-rail\s*\{[^}]*?width:\s*(\d+)px/.exec(GLOW_CSS)![1],
    );
    const expanded = Number(
      /\n\.glow-rail\.is-expanded\s*\{[^}]*?width:\s*(\d+)px/.exec(GLOW_CSS)![1],
    );
    expect([Number(found[1]), Number(found[2])]).toEqual([collapsed, expanded]);
  });

  it("agrees with the threshold App.tsx computes from, so neither can drift alone", () => {
    // `INSPECTOR_FIXED_CHROME` is a literal whose comment is the sum. If a token moves
    // and the literal does not, the inspector closes at the wrong width and nothing
    // else in the suite can see it.
    const stated = constant("App.tsx", "INSPECTOR_FIXED_CHROME");
    const derived =
      rung("--inspector-w") + rung("--surface-pad") * 3 + sp(3) * 2 + 2 + FIT_SCROLLBAR_GUTTER;
    expect(
      derived,
      `App.tsx reserves ${stated}px of fixed chrome beside the well; the tokens it ` +
        `names sum to ${derived}px`,
    ).toBe(stated);
  });

  it("reads_the_scrollbar_gutter_out_of_the_fit_addon_rather_than_trusting_the_number", () => {
    // The one term in the arithmetic above that belongs to a dependency rather than to
    // this repository, and the only one that can move without a commit here. The case
    // above holds App.tsx against whatever this reader answers, so a gutter that moved
    // would turn *that* red with a message about tokens, which is the wrong sentence for
    // a dependency having changed. This is the right sentence, and it is why both exist.
    //
    // 14 is asserted flat because it is a claim about the installed addon, not a claim
    // derived from it: a reader that only checked "App.tsx matches whatever the file
    // says" would let the well silently gain or lose a column on an upgrade.
    expect(
      FIT_SCROLLBAR_GUTTER,
      "`@xterm/addon-fit` reserves a different scrollbar gutter than it did at 0.11.0; " +
        "every well is a different width, and `App.tsx`'s INSPECTOR_FIXED_CHROME has to " +
        "move with it",
    ).toBe(14);
  });
});
