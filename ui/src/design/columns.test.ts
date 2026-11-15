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
 * ellipsis, and nothing that reports the collision. Spec 20.14 measured the top bar, the
 * band under the terminal well, the keyboard hint bar's per-hint budget and the well
 * itself against the narrowest window `tauri.conf.json` permits, because that is the width
 * at which the type change costs something. That minimum was 720, then 1280, and is 900 by
 * 760 since spec 048, which also deleted the top bar and replaced the rail with one
 * sidebar. The first of the four sections is therefore about the sidebar and the tab band
 * that took the bar's two chips, and the well's claims are restated against 900: where an
 * arrangement no longer holds eighty columns the assertion states the measured figure
 * instead of a bound it does not meet.
 *
 * **The sidebar is the one place measured in Inter.** It is the first region redrawn on
 * the new chrome, whose face is Inter, bundled by the same `fonts.css` and read by the
 * same parser. Every other column here is still drawn by the old chrome in Geist.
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
function bundled(wanted = 400): Map<string, Face> {
  const css = FONTS_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
  const faces = new Map<string, Face>();
  for (const [, body] of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const family = /font-family\s*:\s*"([^"]+)"/.exec(body!)?.[1];
    const weight = Number(/font-weight\s*:\s*(\d+)/.exec(body!)?.[1]);
    const src = /url\(\s*"([^"]+)"\s*\)/.exec(body!)?.[1];
    if (!family || !src) throw new Error("an @font-face in fonts.css has no family or url");
    // One weight of each family and no other, the upright 400 unless a caller names the
    // weight a string is drawn at. A second weight merged into one set of advances would
    // silently widen every measurement.
    if (weight !== wanted) continue;
    faces.set(family, face(family, require_.resolve(src)));
  }
  return faces;
}

const FACES = bundled();
const SANS = FACES.get("Geist")!;
const MONO = FACES.get("Geist Mono")!;

/**
 * Inter, at the three weights the sidebar draws.
 *
 * 400 is the quiet waiting sentence, 500 is a row's label, its count and a key cap
 * (`font-medium`), 600 is the waiting sentence with a count in it (`font-semibold`). A
 * heavier weight has wider advances, so a label measured at 400 would be an under-estimate,
 * which is the unsafe direction for a "does it fit" claim.
 */
const INTER = FACES.get("Inter")!;
const INTER_MEDIUM = bundled(500).get("Inter")!;
const INTER_SEMIBOLD = bundled(600).get("Inter")!;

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
    // Three since spec 048 bundled Inter beside Geist and Geist Mono. The sidebar is
    // measured in Inter since phase 2 redrew it; every other column in this file is still
    // drawn by the old chrome in the two Geist faces, and moves with its surface.
    expect(FACES.size, "fonts.css bundles a family this file does not know about").toBe(3);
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
 * number somebody can change, and has: 720, then 1280, and 900 since spec 048. A
 * measurement taken against one of those while the window opened at another would be a
 * measurement of nothing.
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
 * The sidebar is a column, so it is the height that decides whether its rows fit without
 * it having to scroll, which is a question the width has never had to answer about
 * anything in this file before.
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

const APP = readFileSync(join(SRC, "App.tsx"), "utf8");

/**
 * The eight surfaces, from the list every rendering is drawn from.
 *
 * A copy here would be the second list `SURFACES`' own docblock is about: it exists
 * because the palette had one, and History was the surface no search could find. Twelve
 * until spec 048, which kept eight: four `primary` rows in the sidebar, three under More
 * and one hidden until it is built.
 */
function surfaces(): { label: string; primary: boolean; hidden: boolean }[] {
  const block = /export const SURFACES[\s\S]*?\n\];/.exec(APP);
  if (!block) throw new Error("App.tsx declares no SURFACES list");
  const rows = [
    ...block[0].matchAll(/label:\s*"([^"]+)",\s*primary:\s*(true|false)(,\s*hidden:\s*true)?/g),
  ].map(([, label, primary, hidden]) => ({
    label: label!,
    primary: primary === "true",
    hidden: hidden !== undefined,
  }));
  expect(rows.length, "the surface list is unreadable").toBe(8);
  return rows;
}

/**
 * The sidebar's two widths and the window width that decides between them, from the one
 * place they are written.
 *
 * `App.tsx` exports the pair and `shell/Sidebar.tsx` imports it, so there is no stylesheet
 * copy to hold it against any more: `.glow-rail` in `glow.css` is drawn by nothing.
 */
function sidebarWidths(): { rail: number; full: number; railBelow: number } {
  const pair = /export const SIDEBAR_W = \{ rail: (\d+), full: (\d+) \} as const;/.exec(APP);
  if (!pair) throw new Error("App.tsx declares no SIDEBAR_W pair");
  const below = /export const RAIL_BELOW = (\d+);/.exec(APP);
  if (!below) throw new Error("App.tsx declares no RAIL_BELOW");
  return { rail: Number(pair[1]), full: Number(pair[2]), railBelow: Number(below[1]) };
}

const SIDEBAR_W = sidebarWidths();

/**
 * The Glow stylesheet, as text.
 *
 * The old chrome's sheet. The top bar it styled was deleted by spec 048 and its rules are
 * still here until a later phase removes the sheet; the ones this file reads are the caps
 * the tab band's two chips still wear, the band button's box, and the diff's columns.
 * Comments stripped once: a padding written in prose is not a padding.
 */
const GLOW_CSS = readFileSync(join(DESIGN, "glow", "glow.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/** The sidebar and the pieces it is drawn from, as text, for the classes they declare. */
const SIDEBAR = readFileSync(join(SRC, "shell", "Sidebar.tsx"), "utf8");
const WAITING_BLOCK = readFileSync(join(SRC, "design", "tervin", "WaitingBlock.tsx"), "utf8");
const SIDEBAR_KIT = readFileSync(join(SRC, "components", "ui", "sidebar.tsx"), "utf8");
const KBD = readFileSync(join(SRC, "components", "ui", "kbd.tsx"), "utf8");
const TAILWIND_CSS = readFileSync(join(DESIGN, "tailwind.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);

/**
 * The Terminal surface's tab band and the two chips it took from the top bar.
 *
 * Read rather than restated, for the reason the whole file reads: a cap widened in the
 * component and copied here is a floor that agrees with the product until somebody moves
 * one of the two. Both chips were `shell/`'s until spec 048 deleted the bar they sat in.
 */
const TERMINAL_SURFACE = readFileSync(join(SRC, "surfaces", "terminal", "TerminalSurface.tsx"), "utf8");
const TERMINAL_CSS = readFileSync(join(SRC, "surfaces", "terminal", "terminal.css"), "utf8").replace(
  /\/\*[\s\S]*?\*\//g,
  "",
);
const BAND_AGENT_CHIP = readFileSync(join(SRC, "surfaces", "terminal", "DefaultAgentChip.tsx"), "utf8");
const BAND_GIT_CHIP = readFileSync(join(SRC, "surfaces", "terminal", "GitChip.tsx"), "utf8");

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

/**
 * The horizontal box a `glow.css` rule adds around its text.
 *
 * It has to understand `padding: 0 14px 0 var(…)`, which was the top bar's asymmetric
 * inset.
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

/* ------------------------------------------------------- Tailwind, as pixels */

/**
 * A length out of the theme Tailwind ships, in pixels.
 *
 * The sidebar is the first region whose geometry is utility classes, so its numbers are
 * steps of a scale declared in a dependency: `--spacing` is one step of `px-2` or `h-8`,
 * `--text-sm` is a row's size. Read out of the installed `theme.css` for the reason the
 * scrollbar gutter is read out of the fit addon: it can move in an upgrade with nothing in
 * this repository failing.
 *
 * In rem there, and 16px to the rem here. That is the user agent's root size, and it holds
 * because `base.css` sets a size on `body` and `tailwind.css` on `.tv`, neither on the
 * root; `reads_the_sidebar_in_the_scale_tailwind_ships` asserts the theme is not
 * redeclared by a sheet of this repository's own.
 */
const TAILWIND_THEME = readFileSync(require_.resolve("tailwindcss/theme.css"), "utf8");

function themePx(name: string): number {
  const found = new RegExp(`${name}:\\s*([\\d.]+)rem;`).exec(TAILWIND_THEME);
  if (!found) throw new Error(`tailwindcss/theme.css declares no ${name} in rem`);
  return Number(found[1]) * 16;
}

/**
 * A spacing utility's pixels, out of a class list: `px-2`, `h-8`, `gap-0.5`.
 *
 * Throws on a class list that does not carry the utility, because a zero for a padding
 * nobody found would make every "it fits" claim below pass.
 */
function tw(classes: string, utility: string): number {
  const found = new RegExp(`(?:^|\\s)${utility}-(\\d+(?:\\.\\d+)?)(?=\\s|$)`).exec(classes);
  if (!found) throw new Error(`no ${utility}-<n> in "${classes}"`);
  return Number(found[1]) * themePx("--spacing");
}

/** The first capture of a pattern in a source, or a failure that names what went missing. */
function classesOf(source: string, pattern: RegExp, what: string): string {
  const found = pattern.exec(source);
  if (!found) throw new Error(`${what} is no longer written the way this file reads it`);
  return found[1]!;
}

/**
 * The sidebar's geometry at its two widths, from the classes that draw it.
 *
 * Every term is read out of `Sidebar.tsx`, `WaitingBlock.tsx`, the vendored `sidebar.tsx`
 * or `kbd.tsx`. `base.css` sets `box-sizing: border-box` on everything, so a border and a
 * padding come out of the width a box declares and are subtracted here, never added.
 */
function sidebarGeometry() {
  const frame = classesOf(SIDEBAR, /className=\{cn\("(tv [^"]+)", rail && "[^"]+"\)\}/, "the sidebar's frame");
  const railFrame = classesOf(SIDEBAR, /className=\{cn\("tv [^"]+", rail && "([^"]+)"\)\}/, "the rail's frame");
  const row = classesOf(SIDEBAR, /const ROW =\s*"([^"]+)";/, "ROW");
  const railRow = classesOf(SIDEBAR, /const RAIL_ROW = "([^"]+)";/, "RAIL_ROW");
  const head = classesOf(SIDEBAR, /rail \? "flex-col pt-\d+" : "(h-\d+ px-[\d.]+)"/, "the head");
  const railHead = classesOf(SIDEBAR, /rail \? "(flex-col pt-\d+)" : "h-\d+ px-[\d.]+"/, "the rail's head");
  const railMark = Number(classesOf(SIDEBAR, /\{rail \? \([\s\S]*?<Mark size=\{(\d+)\} \/>/, "the rail's mark"));
  const menus = [...SIDEBAR.matchAll(/<SidebarMenu className="([^"]+)">/g)].map(([, c]) => c!);
  // Two menus, the places and the foot, and both space their rows the same way. A third,
  // or one with a gap of its own, is a stack this sum has not been told about.
  expect(menus, "the sidebar's two menus no longer share one row gap").toEqual([menus[0], menus[0]]);

  const quiet = classesOf(WAITING_BLOCK, /rail \? "h-\d+ w-\d+ justify-center" : "([^"]+)"/, "the quiet slot");
  const quietRail = classesOf(WAITING_BLOCK, /rail \? "(h-\d+ w-\d+ justify-center)" : "[^"]+"/, "the rail's quiet slot");
  const quietBox = classesOf(WAITING_BLOCK, /"(flex flex-none items-center gap-[\d.]+ rounded-md border text-muted-foreground)"/, "the quiet slot's box");
  const glyph = classesOf(WAITING_BLOCK, /<Check aria-hidden className="(size-\d+) shrink-0" \/>/, "the quiet slot's glyph");
  const counted = classesOf(WAITING_BLOCK, /className="(flex flex-none flex-col gap-[\d.]+ rounded-md bg-attention px-[\d.]+ [^"]+)"/, "the waiting block");
  const sentenceRow = classesOf(WAITING_BLOCK, /className="(flex items-center gap-[\d.]+ px-[\d.]+ pb-[\d.]+ font-semibold)"/, "the waiting sentence's row");

  const icon = Number(classesOf(SIDEBAR_KIT, /\[&_svg\]:size-(\d+)/, "the row's icon size")) * themePx("--spacing");
  // The size a row's label is set in: the kit's `text-sm`, which the sidebar's own classes
  // do not override. The quiet sentence is outside a row and takes `.tv`'s size.
  expect(SIDEBAR_KIT, "a sidebar row is no longer set at text-sm").toMatch(/default: "h-8 text-sm"/);
  expect(row, "a sidebar row is no longer set at the medium weight").toMatch(/\bfont-medium\b/);
  const tv = /\.tv\s*\{[^}]*?font-size:\s*(\d+)px;\s*line-height:\s*([\d.]+);/.exec(TAILWIND_CSS);
  if (!tv) throw new Error("tailwind.css no longer sets .tv's size and line height");

  const kbd = classesOf(KBD, /"(pointer-events-none inline-flex h-\d+ w-fit min-w-\d+ [^"]+)"/, "the key cap");
  expect(kbd, "a key cap is no longer 12px at the medium weight").toMatch(/\btext-xs font-medium\b/);

  // The right border is the frame's, `border-r`, at the 1px a bare `border` utility draws.
  expect(frame, "the sidebar no longer rules itself off on the right").toMatch(/\bborder-r\b/);
  const content = SIDEBAR_W.full - 1 - tw(frame, "px") * 2;

  return {
    /** Inside the frame's padding and border, at 256: what a row or the slot is as wide as. */
    content,
    /** What a row leaves its label and whatever trails it, beside the icon. */
    rowRoom: content - tw(row, "px") * 2 - icon - tw(row, "gap"),
    rowGap: tw(row, "gap"),
    rowHeight: tw(row, "h"),
    labelPx: themePx("--text-sm"),
    smallPx: themePx("--text-xs"),
    kbd: { min: tw(kbd, "min-w"), padding: tw(kbd, "px") * 2 },
    /** What the quiet slot leaves its sentence: border and padding both sides, glyph, gap. */
    quietRoom: content - 2 - tw(quiet, "px") * 2 - tw(glyph, "size") - tw(quietBox, "gap"),
    quietHeight: 2 + tw(quiet, "py") * 2 + Number(tv[1]) * Number(tv[2]),
    /** The same for the sentence with a count: the block's padding, the row's, glyph, gap. */
    countedRoom:
      content - tw(counted, "px") * 2 - tw(sentenceRow, "px") * 2 - tw(glyph, "size") - tw(sentenceRow, "gap"),
    bodyPx: Number(tv[1]),
    /** Top to bottom at each width, with nothing waiting and nothing wrong. */
    stack: {
      // Five blocks, so four gaps: the head, the slot, the places, the spacer that pushes
      // the foot down, the foot. The spacer is zero tall and still has a gap either side.
      full:
        tw(head, "h") + tw(frame, "gap") * 4 + (2 + tw(quiet, "py") * 2 + Number(tv[1]) * Number(tv[2])) +
        4 * tw(row, "h") + 3 * tw(menus[0]!, "gap") +
        2 * tw(row, "h") + tw(menus[0]!, "gap") + tw(frame, "pb"),
      rail:
        tw(railHead, "pt") + railMark + tw(railFrame, "gap") * 4 + tw(quietRail, "h") +
        4 * tw(railRow, "h") + 3 * tw(menus[0]!, "gap") +
        2 * tw(railRow, "h") + tw(menus[0]!, "gap") + tw(frame, "pb"),
    },
  };
}

describe("the sidebar, at the two widths it is drawn at", () => {
  it("reads_the_sidebar_in_the_scale_tailwind_ships", () => {
    // The soundness check for every sum below. A step is 4px, a row's text is 14px and a
    // count's is 12px only while the theme says so and nothing here says otherwise.
    expect([themePx("--spacing"), themePx("--text-sm"), themePx("--text-xs")]).toEqual([4, 14, 12]);
    const own = TAILWIND_CSS + readFileSync(join(DESIGN, "theme.css"), "utf8");
    expect(own, "a sheet of this repository's own redeclares Tailwind's scale").not.toMatch(
      /--spacing\s*:|--text-sm\s*:|--text-xs\s*:/,
    );
    expect(BASE_CSS, "base.css no longer sizes every box by its border").toMatch(
      /box-sizing:\s*border-box/,
    );
    // And the face: the redrawn chrome is Inter first, which is the file measured here.
    expect(readFileSync(join(DESIGN, "theme.css"), "utf8")).toMatch(/--font-sans:\s*"Inter",/);
  });

  it("fits_the_four_places_and_more_across_the_sidebar_at_256_and_every_row_down_the_minimum_height", () => {
    // **The successor of "fits twelve surface labels down a rail rather than across a
    // bar".** Twelve labels did not fit a row, which is why they went down a rail; spec 048
    // kept eight surfaces and draws four of them as rows, with Search and More at the foot,
    // so the claim is now about six rows in a 256px sidebar and in a 760px window.
    const g = sidebarGeometry();
    const places = surfaces().filter((surface) => surface.primary).map((surface) => surface.label);
    expect(places, "the sidebar's four places changed").toHaveLength(4);

    // Across. A count is drawn beside Review today (`badgeFor`), and every place is
    // measured with a two-digit one beside it so a second badge cannot arrive unmeasured.
    const count = g.rowGap + width(INTER_MEDIUM, "99", g.smallPx);
    const longest = widest(INTER_MEDIUM, [...places, t("nav.more")], g.labelPx);
    expect(
      longest.px + count,
      `"${longest.text}" is ${longest.px.toFixed(2)}px in Inter 500 at ${g.labelPx}px and a ` +
        `two-digit count with its gap is ${count.toFixed(2)}px; a row at ${SIDEBAR_W.full}px ` +
        `leaves ${g.rowRoom}px beside its icon. The label is the row's last span only where ` +
        `nothing trails it, so beside a count it does not truncate: it pushes the count out.`,
    ).toBeLessThanOrEqual(g.rowRoom);

    // And down, at both widths, in the shortest window the config permits. This is the
    // sidebar with nothing waiting and nothing wrong: the waiting block grows by a row per
    // agent and the problem row and the readouts are extra, none of which has a bound this
    // file can read, so the slack is stated and the claim is only about the quiet stack.
    const minHeight = minimumWindowHeight();
    for (const [name, stack] of Object.entries(g.stack)) {
      expect(
        stack,
        `the ${name} sidebar's head, quiet waiting slot, four places, Search and More are ` +
          `${stack.toFixed(2)}px of a ${minHeight}px window`,
      ).toBeLessThanOrEqual(minHeight);
    }

    // And no collapse came back to paper over it. `surface-collapsed` was the button the
    // old bar's arithmetic forced, and re-adding one would hide surfaces behind a control
    // instead of drawing them.
    expect(APP + SIDEBAR, "a surface collapse is back").not.toMatch(
      /data-testid="surface-collapsed"/,
    );
  });

  it("holds_search_and_its_chord_cap_in_one_sidebar_row_at_256", () => {
    // **The successor of "leaves the palette pill enough room to say its own name and show
    // its chord".** The pill went with the top bar and the palette is reached from this
    // row, which says the same two things: the name, and the chord in a key cap.
    const g = sidebarGeometry();
    expect(
      readFileSync(join(SRC, "lib", "keymap.ts"), "utf8"),
      "the palette's default chord is no longer mod+k",
    ).toMatch(/\{ id: "palette\.open", label: "[^"]+", keys: "mod\+k", when: "global" \}/);

    // **The command sign cannot be measured from the bundled file, and is not.** Inter's
    // latin subset has no U+2318, so the WebView draws it from a system face this
    // repository does not ship. What is measured is everything else in the row, and what
    // is asserted is how wide that one glyph may be before the cap pushes into the label.
    expect(INTER_MEDIUM.glyphs.has(0x2318), "Inter now carries the command sign: measure it").toBe(false);
    const name = width(INTER_MEDIUM, t("nav.search"), g.labelPx);
    const letter = width(INTER_MEDIUM, "K", g.smallPx);
    const forTheSign = g.rowRoom - name - g.rowGap - g.kbd.padding - letter;
    const ceiling = forTheSign / g.smallPx;
    expect(
      ceiling,
      `"${t("nav.search")}" is ${name.toFixed(2)}px and the cap's K and padding are ` +
        `${(letter + g.kbd.padding).toFixed(2)}px, which leaves ${forTheSign.toFixed(2)}px ` +
        `of a ${g.rowRoom}px row for the command sign: ${ceiling.toFixed(2)}em at ${g.smallPx}px.`,
      // Two em, where a glyph in a text face is at most about one: the margin is for the
      // face nobody here has opened, and the message carries the real figure.
    ).toBeGreaterThanOrEqual(2);
    // The cap is never narrower than its floor, so the floor has to fit too.
    expect(name + g.rowGap + g.kbd.min).toBeLessThanOrEqual(g.rowRoom);
  });

  it("says_the_waiting_sentence_on_one_line_at_256_and_in_one_derivation", () => {
    // **The successor of "says the whole waiting sentence at every width, because it is no
    // longer in the bar".** The sentence left the bar for a live region then, and spec 048
    // put it on screen again, in the slot at the top of the sidebar. A slot is a box with
    // a width, so the question the old test retired is back: does it fit.
    const g = sidebarGeometry();
    const quiet = width(INTER, t("waiting.none"), g.bodyPx);
    expect(
      quiet,
      `"${t("waiting.none")}" is ${quiet.toFixed(2)}px in Inter 400 at ${g.bodyPx}px and the ` +
        `quiet slot leaves ${g.quietRoom}px beside its glyph. The span does not truncate, ` +
        `so a longer sentence wraps and the slot grows a line.`,
    ).toBeLessThanOrEqual(g.quietRoom);

    // With a count in it, at the semibold it is drawn in. **Stated as the measured
    // figures, because the sentence does not fit at every count.** By the advances it stays
    // on one line through nineteen agents and through one held command; the twentieth agent
    // is the first count over the room, and from two commands every count is over. The advances ignore kerning, so each is an upper bound: the counts
    // that fit do fit, and the ones over may be drawn a little narrower than this says.
    // Over is a second line and a taller block, never text across its neighbour, since the
    // span wraps. Shortening the sentence or widening the slot is product code.
    const fitsThrough = (key: "waiting.agents" | "waiting.commands"): number => {
      let n = 0;
      while (n < 99 && width(INTER_SEMIBOLD, t(key, { n: n + 1 }), g.bodyPx) <= g.countedRoom) n++;
      return n;
    };
    expect(
      { agents: fitsThrough("waiting.agents"), commands: fitsThrough("waiting.commands") },
      `the waiting block leaves its sentence ${g.countedRoom}px beside the glyph at ` +
        `${SIDEBAR_W.full}px, in Inter 600 at ${g.bodyPx}px`,
    ).toEqual({ agents: 19, commands: 1 });
    expect(WAITING_BLOCK, "the waiting sentence no longer wraps where it does not fit").toContain(
      '<span data-testid="waiting-sentence">{says}</span>',
    );

    // In the rail there is no room for a sentence, and a count stands in for it there by
    // design: what keeps that honest is that the sentence is the control's name.
    expect(WAITING_BLOCK, "the rail's count is no longer named by the sentence").toMatch(
      /data-waiting=""\s*\n\s*aria-label=\{says\}/,
    );
    // And the sentence is one derivation, still: the slot and the live region cannot
    // disagree about the product's most consequential number.
    expect(WAITING_BLOCK, "the slot no longer draws the shared phrase").toMatch(
      /if \(agents > 0\) return waitingPhrase\(agents\);/,
    );
    expect(WAITING_BLOCK, "the live region no longer speaks the sentence the slot draws").toMatch(
      /role="status" aria-live="polite" style=\{OFF_SCREEN\}>\s*\{says\}/,
    );
  });
});

/**
 * The widest the tab band's rigid content gets, with every name at its floor.
 *
 * **This is the top bar's `topBarAtLabelFloors`, cut down to what survived the bar.** The
 * lockup, the pill, the sparkline, the health dot, the bell and the identity were deleted
 * or moved to the sidebar; the default-agent chip and the git chip moved into the Terminal
 * surface's tab band, between the tab strip and the dock chevron, until phase 3's pane
 * header draws both per pane. The arithmetic for those two is the bar's, re-pointed.
 *
 * Both chips draw nothing when they have nothing to say, so this is the *widest* the floor
 * gets and not what it usually is. A floor has to be measured against the worst case.
 */
function tabBandAtLabelFloors(): number {
  const control = rung("--text-control");
  // A Glow band control's own box. The padding is on `.glow-button.is-band` and the 1px
  // border is on `.glow-button`, which `glowBoxOf` does not reach, so it is added here.
  const bandBox = glowBoxOf(".glow-button.is-band") + 2;
  const bandGap = glowGap(".glow-button");

  // The hairline between two facts inside one control, from the rule that draws it rather
  // than as the 1 it happens to be.
  const hairline = Number(/\n\.ctl-split\s*\{[^}]*?width:\s*(\d+)px/.exec(BASE_CSS)![1]);

  const glyphIn = (source: string, icon: string): number => {
    const found = new RegExp(`<${icon} size=\\{(\\d+)\\}`).exec(source);
    if (!found) throw new Error(`${icon} is not drawn at a size this file can read`);
    return Number(found[1]);
  };

  // The two chevrons, one at each end: a band control holding the library's chevron at
  // the box the icon module draws it in when no size is passed.
  const chevronBox = Number(
    /const CHROME_BOX = (\d+);/.exec(readFileSync(join(SRC, "design", "glow", "icons.tsx"), "utf8"))![1],
  );
  expect(TERMINAL_SURFACE.match(/<IconChevron\n/g), "a band chevron is drawn at a size of its own").toHaveLength(2);
  const chevrons = (bandBox + chevronBox) * 2;

  // The default agent and model chip: the box, the sensitive marker, two hairlines between
  // its three facts, and the gaps. The display name keeps its cap even at this floor.
  // Five gaps where the bar's sum had four: the button is a grid of six tracks when a
  // model is named, and a track at zero width still has a gap on each side of it.
  const marker = Number(/\n\.dot \{[^}]*?width:\s*(\d+)px/.exec(BASE_CSS)![1]);
  const nameCap = Number(/max-width:\s*(\d+)px/.exec(glowRule(".glow-topbar-agent-name"))![1]);
  const agentChip = bandBox + marker + hairline * 2 + bandGap * 5 + nameCap;

  // The git chip: the branch glyph and the dirty mark, neither of which can elide.
  const gitChip =
    bandBox + glyphIn(BAND_GIT_CHIP, "IconBranch") + width(MONO, "[!?]", control) + bandGap * 2;

  // `.terminal-band` declares no gap, so the five children abut.
  expect(/\bgap:/.test(/\n\.terminal-band\s*\{([^}]*)\}/.exec(TERMINAL_CSS)![1]!)).toBe(false);
  return chevrons + agentChip + gitChip;
}

describe("the tab band's two chips, which the top bar handed down", () => {
  /** The last declaration of each property a `glow.css` selector carries. */
  const declarations = (selector: string): Record<string, string> => Object.fromEntries(
    glowRule(selector).split(";").filter((part) => part.includes(":")).map((part) => {
      const colon = part.indexOf(":");
      return [part.slice(0, colon).trim(), part.slice(colon + 1).trim()];
    }),
  );

  it("caps_the_three_names_the_band_chips_draw_and_lets_the_runtime_and_the_branch_reach_zero", () => {
    // **The successor of `spends_the_project_then_the_runtime_then_the_branch_without_
    // proportional_shrinking`.** That order ran across the bar's right cluster: the
    // identity first, then the runtime, then the branch. The identity is deleted and the
    // `.glow-topbar-facts` and `.glow-topbar-launch` wrappers that staged the order are
    // drawn by nothing, so the order has no subject. What is still drawn is the three
    // labels and their caps, on the files that wear the classes now.
    //
    // The caps bound names Tervin does not choose: an adapter id from configuration, a
    // profile's display name, a model, a branch. No width makes those safe, so each clips.
    expect(declarations(".glow-topbar-runtime")).toMatchObject({ "max-width": "96px", "min-width": "0" });
    expect(declarations(".glow-topbar-agent-name")["max-width"]).toBe("130px");
    expect(declarations(".glow-topbar-model")["max-width"]).toBe("130px");
    expect(declarations(".glow-topbar-branch")).toMatchObject({ "max-width": "130px", "min-width": "0" });

    // A cap on a span that does not truncate is a width the text paints across.
    for (const [source, label] of [
      [BAND_AGENT_CHIP, "glow-topbar-runtime"],
      [BAND_AGENT_CHIP, "glow-topbar-agent-name"],
      [BAND_AGENT_CHIP, "glow-topbar-model"],
      [BAND_GIT_CHIP, "glow-topbar-branch"],
    ] as const) {
      expect(source, `${label} is no longer worn by a span that truncates`).toMatch(
        new RegExp(`className="(?:[a-z-]+ )*truncate ${label}"`),
      );
    }

    // The agent chip still carries its own wrapper, so its half of the order is intact:
    // the runtime and the model are the tracks that reach zero and the name keeps its cap.
    expect(BAND_AGENT_CHIP).toContain('<div className="glow-topbar-agent"');
    expect(declarations(".glow-topbar-agent")).toMatchObject({
      flex: "1 1 0px", "min-width": "min-content", "max-width": "max-content",
    });
    // An auto basis here restores proportional loss even if the factor remains 1.
    // Longhands must not quietly override the shorthand above either.
    expect(declarations(".glow-topbar-agent")).not.toHaveProperty("flex-basis");
    expect(declarations(".glow-topbar-agent")).not.toHaveProperty("flex-shrink");
    expect(declarations(".glow-topbar-agent > .glow-button:has(.glow-topbar-runtime)")).toMatchObject({
      display: "grid", "grid-auto-flow": "column", "grid-auto-columns": "max-content",
      "grid-template-columns": "max-content minmax(0, max-content)", "min-width": "min-content",
    });
    expect(declarations(
      ".glow-topbar-agent > .glow-button:has(.glow-topbar-model)",
    )["grid-template-columns"]).toBe(
      "max-content minmax(0, max-content) max-content max-content max-content minmax(0, max-content)",
    );

    // The git chip lost its wrapper with the bar, and with it the grid that let only the
    // branch reach zero: nothing in the tree draws `.glow-topbar-launch` any more. What
    // lets the branch give way now is the button's own exception and the label's zero
    // floor. Stated so that the sheet's dead rule is not read as the live one.
    for (const wrapper of ["glow-topbar-launch", "glow-topbar-facts"]) {
      expect(TERMINAL_SURFACE + BAND_AGENT_CHIP + BAND_GIT_CHIP).not.toContain(wrapper);
    }
    expect(declarations(".glow-button.is-shrinkable")).toMatchObject({ flex: "0 1 auto", "min-width": "0" });
  });

  it("gives_the_tab_strip_what_the_chevrons_and_the_chips_leave_and_lets_only_the_names_give_way", () => {
    // **The successor of "gives way in the design's order, which is what the bar's three
    // tracks say".** The bar was a grid of three tracks and the pill was the flexible one.
    // The band is a flex row and the tab strip is the flexible one; the claim is the same
    // shape, on the rules that produce it now.
    //
    // Every Glow band control is `flex: 0 0 auto`: a label that wrapped inside a 28px
    // control would be worse than a row that overflows. The two chips are the exception
    // and ask for it by name.
    expect(glowRule(".glow-button"), "a band control no longer refuses to shrink").toMatch(
      /flex:\s*0 0 auto/,
    );
    const shrinks = (source: string) => /\n\s*shrink\n/.test(source);
    expect(shrinks(BAND_AGENT_CHIP), "the agent chip no longer gives way").toBe(true);
    expect(shrinks(BAND_GIT_CHIP), "the git chip no longer gives way").toBe(true);

    // The strip takes what is left and can go to nothing, and the band can be narrower
    // than its content, which is what lets the column it is in be narrower than the tabs.
    const strip = /\n\.terminal-band-strip\s*\{([^}]*)\}/.exec(TERMINAL_CSS)![1]!;
    expect(strip, "the tab strip no longer takes what the band's controls leave").toMatch(/flex:\s*1 1 0;/);
    expect(strip).toMatch(/min-width:\s*0;/);
    expect(/\n\.terminal-band\s*\{([^}]*)\}/.exec(TERMINAL_CSS)![1]!).toMatch(/min-width:\s*0;/);

    // The order the band draws them in: a chevron, the strip, the two chips, a chevron.
    expect(
      /\{threadsToggle\}[\s\S]*?className="terminal-band-strip"[\s\S]*?<DefaultAgentChip keymap=\{keymap\} \/>\s*<GitChip \/>\s*\{dockToggle\}/.test(
        TERMINAL_SURFACE,
      ),
      "the tab band no longer draws a chevron, the strip, the two chips and a chevron",
    ).toBe(true);
  });

  it("leaves_the_tab_strip_room_at_the_minimum_window_only_while_the_two_terminal_columns_are_closed", () => {
    // What the band's rigid content leaves the tabs, in the centre column of the narrowest
    // window: the window less the sidebar's rail and the surface's own inset.
    const floor = tabBandAtLabelFloors();
    const centre = MIN_WINDOW - SIDEBAR_W.rail - rung("--surface-pad") * 2;
    expect(
      floor,
      `the band's chevrons and chips at their label floors are ${floor.toFixed(2)}px and a ` +
        `${MIN_WINDOW}px window leaves the centre column ${centre}px`,
    ).toBeLessThanOrEqual(centre);

    // **A measured figure and not a bound that is met.** The Terminal surface opens with a
    // Threads column and a dock beside the well, both fixed widths, and `store.ts` opens
    // both. Beside them the centre column at the minimum window is narrower than the
    // band's rigid content, with both chips drawn and a model named: the chips cannot go
    // below this floor, so the band is wider than its column and the strip has nothing.
    // Asserted in the direction it measures so the number is in the tree. Fitting it is a
    // decision about product code, which this file does not make.
    const columns = terminalColumns();
    const beside = centre - columns.threads - columns.dock;
    expect(
      floor,
      `beside the Threads column (${columns.threads}px) and the dock (${columns.dock}px) the ` +
        `centre column is ${beside}px at ${MIN_WINDOW}px and the band's floor is ` +
        `${floor.toFixed(2)}px. If this now fits, restate the claim as one that holds.`,
    ).toBeGreaterThan(beside);
    expect(floor).toBeLessThanOrEqual(centre - columns.threads);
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

  const STATUS_BAR = readFileSync(join(SRC, "surfaces", "terminal", "StatusBar.tsx"), "utf8");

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
    //
    // **Re-read a third time for spec 048, and this time one half does not hold.** The
    // minimum is 900 and the sidebar there is the 64px rail, so a bare window leaves the
    // band 808px: the prose truncates sooner, which is the argument above again, and the
    // rigid fields are 537.64px and still fit. They do not fit beside the explorer at the
    // 320px it opens at, which leaves 482px. So the claim is split the way the well's
    // eighty-column claims are: the rigid fields fit beside the explorer at its 180px floor,
    // and beside the explorer as it opens they are over by an exact, stated figure. That is
    // a finding, not a layout this phase defends: it needs quiet chrome switched off, the
    // explorer switched on and the narrowest window together, and phase 3 (T053) moves
    // every one of these fields out of the band into the pane header. `seen.md` names it.
    const gap = sp(7);
    const padding = sp(5) * 2;
    // The sidebar, which at the minimum window is the rail whatever was chosen. It was the
    // old rail's width out of `glow.css` until spec 048 replaced the rail.
    const rail = SIDEBAR_W.rail;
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
    const withExplorerAtItsFloor = bare - (180 + 6);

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
    // is asked to be by the columns this sum counts. The Terminal surface's own Threads
    // column and dock stand beside it too and are measured in the well's section.
    expect(
      rigid,
      `the fields that cannot shrink measure ${rigid.toFixed(2)}px, and the band is only ` +
        `${withExplorerAtItsFloor.toFixed(2)}px wide with the file explorer at its floor — a ` +
        `rigid field in a band too small for it overlaps rather than truncating`,
    ).toBeLessThanOrEqual(withExplorerAtItsFloor);
    expect(
      Number((rigid - withExplorer).toFixed(2)),
      "how far the rigid fields are over the band beside the explorer as it opens, at 900",
    ).toBe(55.64);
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
    // component's own `Math.max(1, …)` puts under it. The bar is drawn in the column beside
    // the sidebar, so what it has is the window less the rail. `KeyHintBar` itself divides
    // the whole window's width, which this file reports and does not correct.
    const reserved = constant("App.tsx", "KEY_HINT_RESERVED");
    const bar = MIN_WINDOW - SIDEBAR_W.rail;
    expect(
      Math.floor((bar - reserved) / estimate),
      `a ${MIN_WINDOW}px window has ${bar - reserved}px for hints`,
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

/**
 * The two columns the Terminal surface draws beside the well, and whether it opens on them.
 *
 * The Threads column and the dock are fixed widths in `useTerminalSurface.ts` and both are
 * open in `store.ts`'s initial state. Neither is in `App.tsx`'s `inspectorMinWidth` and
 * neither was in this file's arithmetic before spec 048, so every well count here is of a
 * well with both closed unless it says otherwise.
 */
function terminalColumns(): { threads: number; dock: number } {
  const hook = readFileSync(join(SRC, "surfaces", "terminal", "useTerminalSurface.ts"), "utf8");
  const threads = /export const THREADS_WIDTH = (\d+);/.exec(hook);
  const dock = /export const DOCK_WIDTH = (\d+);/.exec(hook);
  if (!threads || !dock) throw new Error("useTerminalSurface.ts declares no column widths");
  const store = readFileSync(join(SRC, "lib", "store.ts"), "utf8");
  expect(store, "the Terminal surface no longer opens on its Threads column").toMatch(
    /\n {2}threadsColumnOpen: true,/,
  );
  expect(store, "the Terminal surface no longer opens on its dock").toMatch(
    /\n {2}graphDockOpen: true,/,
  );
  return { threads: Number(threads[1]), dock: Number(dock[1]) };
}

function wellColumns(
  windowWidth: number,
  {
    inspector = false,
    explorer = 0,
    verticalTabs = false,
    fontSize = 13,
    sidebar = "rail" as "rail" | "full",
    threads = false,
    dock = false,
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
  // The sidebar, which stands between the window edge and every surface and is the only
  // one of these that is always drawn. `App.tsx`'s `SIDEBAR_W` is the one place its two
  // widths are written; the caller says which, because below `RAIL_BELOW` it is the rail
  // whatever was chosen and this function does not decide that.
  const beside = terminalColumns();
  const perColumn = cellWidthPerFontPx() * fontSize;
  const well =
    windowWidth -
    surface -
    pane -
    tabs -
    SIDEBAR_W[sidebar] -
    explorer -
    (threads ? beside.threads : 0) -
    (dock ? beside.dock : 0) -
    (inspector ? rung("--inspector-w") : 0);
  return Math.floor(well / perColumn);
}

describe("the terminal well at the narrowest window the config permits", () => {
  it("still holds eighty columns with the sidebar's rail and nothing else beside it", () => {
    // The owner's criterion for the 900 minimum: at 900px the terminal still holds 80
    // columns at the default font. 80 is what `git log`, `cargo` output and almost every
    // `--help` page assume, and below it the well wraps the thing being read.
    //
    // "Nothing else" is the arrangement the Appearance settings default to, explorer
    // hidden and tabs on top, with the Terminal surface's own two columns closed. Those
    // two open by default and are measured in a claim of their own below.
    const columns = wellColumns(MIN_WINDOW);
    expect(
      columns,
      `a ${MIN_WINDOW}px window leaves the well ${columns} columns at the default ` +
        `terminal size`,
    ).toBeGreaterThanOrEqual(80);
  });

  it("drops_under_eighty_at_the_minimum_once_the_explorer_or_a_vertical_tab_strip_is_switched_on", () => {
    // **Reversed a second time, in the direction it measures.** At a 720px minimum the
    // explorer or a vertical tab strip squeezed the well under 80 and the assertion said
    // so; the 1280 minimum made every combination hold and the assertion was turned round
    // to say that. Spec 048 set the minimum to 900, and at 900 neither optional column
    // holds eighty, alone or together. That is the person's choice of two switches in
    // Settings and not a layout the product opens on, so what is asserted is each measured
    // figure, exactly: a token that moves one of them fails here and is read again.
    //
    // The sidebar is in every line and is the rail, because below `RAIL_BELOW` it always is.
    const explorer = 180 + 6; // `ExplorerColumn`'s own clamp floor, plus its rule and handle.
    const listColumn = Number(
      /listColumnWidth: (\d+),/.exec(readFileSync(join(SRC, "lib", "store.ts"), "utf8"))![1],
    );
    const opensAt = listColumn + 6;
    expect({
      explorerAtItsFloor: wellColumns(MIN_WINDOW, { explorer }),
      explorerAsItOpens: wellColumns(MIN_WINDOW, { explorer: opensAt }),
      verticalTabs: wellColumns(MIN_WINDOW, { verticalTabs: true }),
      bothAtTheFloor: wellColumns(MIN_WINDOW, { explorer, verticalTabs: true }),
      bothAsTheyOpen: wellColumns(MIN_WINDOW, { explorer: opensAt, verticalTabs: true }),
    }).toEqual({
      explorerAtItsFloor: 73,
      explorerAsItOpens: 55,
      verticalTabs: 75,
      bothAtTheFloor: 52,
      bothAsTheyOpen: 35,
    });
  });

  it("opens_on_a_threads_column_and_a_dock_that_take_the_well_under_eighty_at_the_minimum_and_at_the_default_window", () => {
    // **A finding stated as a measurement, not a claim that the layout is right.** The
    // Terminal surface opens with a Threads column and a dock beside the well, and this
    // file's arithmetic has never counted either: at the 1280 minimum the same sum already
    // came out under eighty with both open and nothing here said so. The eighty-column
    // claim above is therefore about a well with both closed, and this is what the
    // product draws before anybody has closed anything.
    //
    // Exact figures for the reason the test above gives. If the columns learn to close
    // below a width, this is the assertion to turn round.
    const opensAt = Number(/"width"\s*:\s*(\d+)/.exec(
      readFileSync(join(REPO, "crates", "tervin-app", "tauri.conf.json"), "utf8"),
    )![1]);
    expect({
      minimumWithThreads: wellColumns(MIN_WINDOW, { threads: true }),
      minimumWithBoth: wellColumns(MIN_WINDOW, { threads: true, dock: true }),
      defaultWindowWithBoth: wellColumns(opensAt, { sidebar: "full", threads: true, dock: true }),
      defaultWindowWithBothAndTheRail: wellColumns(opensAt, { threads: true, dock: true }),
    }).toEqual({
      minimumWithThreads: 61,
      minimumWithBoth: 16,
      defaultWindowWithBoth: 60,
      defaultWindowWithBothAndTheRail: 84,
    });
  });

  it("draws_the_rail_at_the_minimum_window_and_the_full_sidebar_at_the_width_the_app_opens_at", () => {
    // **The successor of "funds the design's whole 480 pill at 1440".** The pill is
    // deleted. What the standard window buys now is the sidebar with its labels, and what
    // the minimum costs is those labels: one constant decides, and this holds it between
    // the two window sizes the config names.
    const opensAt = Number(/"width"\s*:\s*(\d+)/.exec(
      readFileSync(join(REPO, "crates", "tervin-app", "tauri.conf.json"), "utf8"),
    )![1]);
    expect(MIN_WINDOW, "the minimum window is wide enough for the full sidebar to be drawn in it")
      .toBeLessThan(SIDEBAR_W.railBelow);
    expect(opensAt, "the window opens too narrow for the sidebar's labels").toBeGreaterThanOrEqual(
      SIDEBAR_W.railBelow,
    );
    expect(APP, "the window no longer forces the rail below RAIL_BELOW").toContain(
      "return windowWidth < RAIL_BELOW || !railExpanded;",
    );
    expect(
      readFileSync(join(SRC, "lib", "store.ts"), "utf8"),
      "a new workspace no longer starts on the full sidebar",
    ).toMatch(/\n {2}railExpanded: true,/);

    // And the reason the threshold is where it is, which `RAIL_BELOW`'s own comment gives:
    // the full sidebar at the minimum window would leave the well under eighty columns,
    // and at the threshold it does not.
    expect(wellColumns(MIN_WINDOW, { sidebar: "full" })).toBeLessThan(80);
    expect(wellColumns(SIDEBAR_W.railBelow, { sidebar: "full" })).toBeGreaterThanOrEqual(80);
  });

  it("writes_the_sidebar_s_two_widths_once_and_counts_the_same_pair_in_the_inspector_s_threshold", () => {
    // **The successor of "counts the rail in the threshold App.tsx computes from, at the
    // widths glow.css declares".** `RAIL_W` was TypeScript's copy of two CSS widths and
    // this held the copy to the sheet. There is no copy now: `Sidebar.tsx` imports
    // `SIDEBAR_W` and sets the width from it, so the claim is that it writes no width of
    // its own and that the inspector's arithmetic adds the same constant.
    expect(SIDEBAR, "the sidebar no longer reads its widths from App.tsx").toMatch(
      /import \{[^}]*\bSIDEBAR_W\b[^}]*\bsidebarIsRail\b[^}]*\} from "@\/App";/,
    );
    expect(SIDEBAR, "the sidebar no longer draws the width App.tsx counts").toContain(
      'style={{ "--sidebar-width": `${rail ? SIDEBAR_W.rail : SIDEBAR_W.full}px` } as React.CSSProperties}',
    );
    expect(SIDEBAR, "the sidebar decides rail or full by a rule of its own").toContain(
      "const rail = sidebarIsRail(width, s.railExpanded);",
    );
    expect(SIDEBAR_KIT, "the kit no longer sizes an uncollapsible sidebar by the variable").toMatch(
      /collapsible === "none"[\s\S]*?"flex h-full w-\(--sidebar-width\) flex-col/,
    );
    // No width utility and no pixel literal for a width anywhere in the frame's own
    // classes. The rail's rows are 44px and the head reserves 68 for the window buttons;
    // both are inside the frame and neither is the frame's width.
    const frame = /<SidebarFrame[\s\S]*?>\n/.exec(SIDEBAR)![0];
    expect(frame, "the sidebar's frame writes a width of its own").not.toMatch(
      /\b(?:min-|max-)?w-(?:\d|\[)|width:/,
    );

    expect(APP, "the inspector's threshold no longer adds the sidebar").toContain(
      "const sidebar = rail ? SIDEBAR_W.rail : SIDEBAR_W.full;",
    );
    expect(APP).toContain(
      "return Math.ceil(INSPECTOR_FIXED_CHROME + well + tabs + explorer + sidebar);",
    );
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
