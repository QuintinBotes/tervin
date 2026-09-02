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
 * status rail, the keyboard hint bar's per-hint budget and the terminal well against the
 * narrowest window `tauri.conf.json` permits — 720px — because that is the width at
 * which the type change costs something, and none of those four had ever been measured
 * against any face at all.
 *
 * What this cannot say. Nothing here renders anything: jsdom performs no layout, so the
 * claim is about the advances in the font file rather than about pixels on a screen.
 * And the diff gutter is drawn in the user's own mono face, which Tervin does not ship
 * — the bundled Plex Mono is measured as a representative of that class and the
 * assertion says so rather than pretending to cover a face nobody here has.
 */

import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { brotliDecompressSync } from "node:zlib";
import { STRINGS } from "../lib/strings";

const DESIGN = new URL("./", import.meta.url).pathname;
const SRC = join(DESIGN, "..");
const REPO = join(SRC, "..", "..");

const FONTS_CSS = readFileSync(join(DESIGN, "fonts.css"), "utf8");
const BASE_CSS = readFileSync(join(DESIGN, "base.css"), "utf8");

const require_ = createRequire(join(DESIGN, "columns.test.ts"));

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

describe("the Deck's columns", () => {
  it("keeps the runtime's reserved width above every agent name Tervin ships", () => {
    const column = constant("components/AgentDeck.tsx", "RUNTIME_COLUMN");
    const longest = widest(SANS, AGENT_NAMES, META);

    // The redesign stopped drawing this as a column — the runtime shares a line under the
    // title now — and the number is still worth holding to the face for two reasons. It
    // is a term in `TASK_TITLE_WIDTH`, so shrinking it here narrows the task title
    // somewhere else in the file; and it is the width the runtime goes back to if it ever
    // takes a column again, which should not be a width nobody measured.
    expect(
      longest.px,
      `"${longest.text}" is ${longest.px.toFixed(2)}px in Geist at ${META}px and ` +
        `RUNTIME_COLUMN is ${column}px. Nothing clips against it today, so this is not a ` +
        `truncation you would see — it is the reservation going under the measurement it ` +
        `was set from. Widen RUNTIME_COLUMN, and TASK_TITLE_WIDTH follows it.`,
    ).toBeLessThanOrEqual(column);
  });

  it("writes a task's title width as the sum it is derived from rather than as a literal", () => {
    // The one real defect this file was extended for. `TASK_TITLE_WIDTH` was the literal
    // 276 with a comment giving its derivation: the title column, plus the gap, plus the
    // runtime column, "the gap (`--sp-2`, 8)". Spec 20.7 moved the spacing scale and
    // `--sp-2` became 6, so from that commit the task rows' state column sat two pixels
    // right of the Thread rows' — the same failure as the timeline's copied indent, and
    // invisible for the same reason: a number in a comment is not a number a compiler or
    // a diff can check. The sum is the assertion now, and the gap is read from the sheet.
    //
    // **This was "lines a task's state up with a Thread's", and the redesign took that
    // half of the claim away rather than breaking it.** A Thread row's identity is one
    // fluid column now and its three answers — state, stoppable, cost — are right-aligned
    // at the row's trailing edge, so a task's state edge and a Thread's are no longer the
    // same edge and no assertion here can pretend otherwise. What survives is the half
    // that caught the defect: a width derived from other widths is written as the
    // arithmetic, so it follows them. Renamed rather than deleted, because a test whose
    // name states a layout the product no longer has is the same species of stale number
    // as the comment that started this.
    const source = readFileSync(join(SRC, "components/AgentDeck.tsx"), "utf8");

    expect(
      source,
      `The Deck's task title is not the sum of the columns it has to line up with.`,
    ).toContain("const TASK_TITLE_WIDTH = TITLE_COLUMN + ROW_GAP + RUNTIME_COLUMN;");

    // `ROW_GAP` is the second copy of `--sp-2` in TypeScript — `ThreadPanel` has the
    // other — and it exists for the same reason: the row's gap is CSS and this width is
    // arithmetic. Both copies are checked against the stylesheet rather than trusted.
    const gap = constant("components/AgentDeck.tsx", "ROW_GAP");
    expect(gap, "the Deck's copy of --sp-2 has drifted from the stylesheet").toBe(rung("--sp-2"));
    expect(source, "the Deck's rows no longer lay out with the gap the task title sums")
      .toContain('gap: "var(--sp-2)"');

    // `TITLE_COLUMN` is still a width something draws: the rename field, which opens over
    // a row and has to be held against a flex row that would otherwise shrink it to the
    // name being typed.
    expect(source, "the Deck no longer draws TITLE_COLUMN anywhere")
      .toContain('width: TITLE_COLUMN, flex: "none"');

    // `RUNTIME_COLUMN` draws nothing, and that absence is asserted rather than left to be
    // noticed. The redesign moved the runtime onto a second line under the title, so the
    // only job this number has left is being a term in the sum above. A row that applied
    // it as a width again would be a fixed column that came back without the measurement
    // above it moving with it — which is how the runtime got a width nobody had checked
    // against the shipped face in the first place.
    expect(
      /(?:min)?[Ww]idth: RUNTIME_COLUMN/.test(source),
      `RUNTIME_COLUMN is being drawn as a width again. It is a term in TASK_TITLE_WIDTH ` +
        `and nothing else since the runtime moved under the title; a row that wants it ` +
        `back as a column needs the measurement above re-argued for where it now sits.`,
    ).toBe(false);
  });

  it("truncates the two places a name the user chose is drawn rather than sizing for them", () => {
    // Neither string is Tervin's to bound: a profile is named by whoever created it and
    // a runtime id can be an ACP agent somebody registered under any id at all. So no
    // measurement makes these safe, and the answer is an ellipsis and the whole string
    // in a `title`. The runtime had neither until spec 20.10.3 — a fixed width with no
    // `overflow` rule does not clip, it paints the tail of the name across the state
    // column, which is the column the Deck is read down.
    //
    // The redesign changed where both are drawn and changed neither of those facts. The
    // runtime shares one line with the placement and the working directory instead of
    // holding a column of its own, and the title is the fluid column above it instead of
    // a fixed one beside it — so what is asserted is `truncate` plus a `title` on each,
    // and not the widths, which are no longer what stops either from overrunning.
    const source = readFileSync(join(SRC, "components/AgentDeck.tsx"), "utf8");

    // The runtime line. Its `title` is built from the runtime, the placement claim and
    // the working directory, so it is matched as a list containing the runtime rather
    // than as one expression — the whole line clips and the whole line is in the tooltip.
    const runtime =
      /className="meta dim truncate"\s*\n\s*data-testid="deck-thread-runtime"\s*\n\s*title=\{\[\s*\n\s*profile\?\.name \?\? row\.runtimeId,/.test(
        source,
      );
    expect(
      runtime,
      `The Deck's runtime line no longer truncates, or no longer carries the whole name ` +
        `in its title. A user-chosen name on a line with neither paints across the ` +
        `columns beside it.`,
    ).toBe(true);

    // The title. `col grow` and not a width: a Thread's title is a sentence, and the two
    // fixed columns it used to be squeezed into are what left every one of them reading
    // "Preserve the scroll regi…" with a fifth of the row empty.
    // The `title` is matched as "an expression naming the row's own title" rather than
    // as one written form of it: the string moved into the catalogue, so the attribute is
    // a `t(…)` call now and the sentence it draws is `deck.title.why`. What is being
    // asserted is unchanged — the column clips, and the whole title is in the tooltip.
    const title =
      /<span className="col grow"[\s\S]{0,1200}?className="truncate"\s*\n\s*title=\{[^\n]*row\.title/.test(
        source,
      );
    expect(
      title,
      `The Deck's title no longer truncates, or no longer carries the whole title in its ` +
        `title attribute. It is the fluid column now, which bounds it against its ` +
        `neighbours and not against its contents.`,
    ).toBe(true);
  });

  it("keeps the state column a floor, so a marker widens the row instead of overrunning it", () => {
    // The one column here that is deliberately not fixed. `waiting for permission ·
    // observed` is longer than any width worth reserving for every row, and the marker
    // is the half of the state a reader cannot infer from anything else — so this column
    // grows and takes the width from the summary beside it. A floor cannot clip, which
    // is why it is asserted as a shape rather than measured against a string.
    const source = readFileSync(join(SRC, "components/AgentDeck.tsx"), "utf8");
    expect(source.match(/minWidth: STATE_COLUMN, flex: "none"/g), "a Deck state column is not a floor")
      .toHaveLength(2);
    expect(/width: STATE_COLUMN/.test(source.replace(/minWidth: STATE_COLUMN/g, "")))
      .toBe(false);
  });
});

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

    // The eight characters `markerFor` maps to, read out of the component rather than
    // written here: a ninth arriving with a new `git status` code is the change this
    // assertion exists to see. The `?? "M"` fallback is one of them already.
    const source = readFileSync(join(SRC, "components/ContextInspector.tsx"), "utf8");
    const table = /const map: Record<string, string> = \{([^}]*)\}/s.exec(source)![1]!;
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

describe("the unified diff's line-number gutter", () => {
  it("holds a five-digit line number in the one mono face this repository ships", () => {
    const gutter = constant("components/ReviewPanel.tsx", "GUTTER");
    const padding = constant("components/ReviewPanel.tsx", "GUTTER_PADDING");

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
    const gutter = constant("components/ReviewPanel.tsx", "GUTTER");
    const padding = constant("components/ReviewPanel.tsx", "GUTTER_PADDING");
    const sign = constant("components/ReviewPanel.tsx", "SIGN_COLUMN");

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
    // picker offers, and Plex Mono — the one that can be opened here — is well under
    // it. A face above the ceiling would be one whose characters are wider than they
    // are tall at 11.5px, which is not a monospaced text face.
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
    const column = constant("components/ReviewPanel.tsx", "SIGN_COLUMN");
    const source = readFileSync(join(SRC, "components/ReviewPanel.tsx"), "utf8");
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
    const review = constant("components/ReviewPanel.tsx", "MARKER_COLUMN");
    expect(review).toBe(inspector);

    // The eight markers `markerFor` maps to, read out of the component that owns the
    // vocabulary. `GitPanel` used to derive its own by uppercasing the first character
    // of the change kind, which drew `U` for both `untracked` and `unmerged`; it calls
    // this function now, so this list is what all three surfaces draw.
    const source = readFileSync(join(SRC, "components/ReviewPanel.tsx"), "utf8");
    const table = /const map: Record<string, string> = \{([^}]*)\}/s.exec(source)![1]!;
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
    const column = constant("components/PlanSurface.tsx", "STEP_COLUMN");
    const source = readFileSync(join(SRC, "components/PlanSurface.tsx"), "utf8");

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

/** The panel's source, read once per assertion so a failure quotes what ships. */
function settings(): string {
  return readFileSync(join(SRC, "components/SettingsPanel.tsx"), "utf8");
}

/** `file:line` for an index into a file's text, so a failure names where to look. */
function where(text: string, index: number): string {
  return `components/SettingsPanel.tsx:${text.slice(0, index).split("\n").length}`;
}

describe("Settings' section rail", () => {
  it("holds the longest section name in the box the rail leaves a label", () => {
    const source = settings();
    const rail = constant("components/SettingsPanel.tsx", "NAV_COLUMN");
    const table = /const SECTIONS: \[Section, string\]\[\] = \[([\s\S]*?)\n\];/.exec(source);
    expect(table, "SettingsPanel no longer declares a SECTIONS table").not.toBeNull();
    const labels = [...table![1]!.matchAll(/"[a-z]+", "([^"]+)"/g)].map(([, l]) => l!);
    // Twelve since the rail became five pages and gained a Ledger section. Five of these
    // names are drawn in the rail and seven on the row that opens a section inside its
    // page — a wider column — so measuring all twelve against the rail is a bound that
    // holds for both, and the count is what says the table was read rather than missed.
    expect(labels.length, "SettingsPanel's SECTIONS table was not readable").toBe(12);

    // The rail's own `--sp-2` on each side, the item's `--sp-2` on each side (`.nav-item`
    // sets `padding: 0 var(--sp-2)`), and the 2px selection edge `.nav-col > .nav-item`
    // reserves. Every term is read rather than written here, so narrowing the rail or
    // widening the item's inset fails this instead of clipping a section name.
    const inset = rung("--sp-2");
    const box = rail - inset * 2 - inset * 2 - 2;
    const longest = widest(SANS, labels, rung("--text-secondary"));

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
    const column = constant("components/SettingsPanel.tsx", "NAME_COLUMN");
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
    const source = settings();
    const uses = [...source.matchAll(/width: NAME_COLUMN/g)].map((m) => where(source, m.index!));
    expect(uses.length, "the name column lost its call sites").toBe(11);
    for (const use of uses) {
      const line = Number(use.split(":")[1]);
      const around = source.split("\n").slice(line - 6, line + 1).join("\n");
      // Two of the eleven are the width of an input rather than of a text column: a
      // field scrolls its own content and cannot paint outside itself.
      if (/<input/.test(around)) continue;
      expect(around, `${use} reserves the name column and does not truncate`).toMatch(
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
    expect(labels.length, "the settings row labels were not readable").toBe(4);
    const label = widest(SANS, labels, META);
    const labelColumn = constant("components/SettingsPanel.tsx", "ROW_LABEL_COLUMN");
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
    const shellColumn = constant("components/SettingsPanel.tsx", "SHELL_COLUMN");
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
    const ruleColumn = constant("components/SettingsPanel.tsx", "RULE_COLUMN");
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
    const column = constant("components/SettingsPanel.tsx", "ACTION_COLUMN");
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
    const column = constant("components/SettingsPanel.tsx", "AUDIT_TIME_COLUMN");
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
    const column = constant("components/SettingsPanel.tsx", "AUDIT_ACTOR_COLUMN");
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
      constant("components/SettingsPanel.tsx", "AUDIT_PHASE_COLUMN"),
    );
    const decision = widest(SANS, ["allowed", "denied", "asked", "deferred"], META);
    expect(decision.px).toBeLessThanOrEqual(
      constant("components/SettingsPanel.tsx", "AUDIT_DECISION_COLUMN"),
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
 * The seven surface labels, from the list the nav is drawn from.
 *
 * A copy here would be the second list `SURFACES`' own docblock is about — it exists
 * because the palette had one, and History was the surface no search could find.
 */
function surfaceOrder(): string[] {
  const block = /export const SURFACES[\s\S]*?\n\];/.exec(APP);
  if (!block) throw new Error("App.tsx declares no SURFACES list");
  return [...block[0].matchAll(/id:\s*"([^"]+)"/g)].map(([, id]) => id!);
}

function surfaceLabels(): string[] {
  const block = /export const SURFACES[\s\S]*?\n\];/.exec(APP);
  if (!block) throw new Error("App.tsx declares no SURFACES list");
  const labels = [...block[0].matchAll(/label:\s*"([^"]+)"/g)].map(([, l]) => l!);
  expect(labels.length, "the surface list is unreadable").toBe(12);
  return labels;
}

/**
 * The room at the two ends of the top bar that no control can use.
 *
 * Read off the bar's own inline `padding`, because the left half is not a spacing rung
 * and never can be: 84px is where macOS puts the traffic lights under an overlay title
 * bar, so it is a fact about the platform rather than a decision this design system
 * makes.
 */
function topBarOuterPadding(): number {
  // The left inset is a literal — 84, the traffic lights plus the design's own 16 — and
  // the right is a rung. Read as one declaration rather than two lookups so a change to
  // either side fails here.
  const found = /padding: "0 var\((--[a-z0-9-]+)\) 0 (\d+)px"/.exec(APP);
  if (!found) throw new Error("App.tsx no longer declares the top bar's own padding");
  return rung(found[1]!) + Number(found[2]);
}

/**
 * The top bar's own width, in the state where nothing in it can give way.
 *
 * **The bar this measures has changed shape, and the measurement is what allowed it.**
 * It used to hold the surface navigation, and this function is where the arithmetic for
 * that lived: seven labels were 344.10px against 626px of usable bar, which is what put
 * the `NARROW` collapse in, cost the badges at small widths, and shortened the waiting
 * chip's sentence to a count. The nav is the footer dock now. Nothing in this bar
 * collapses any more and nothing in it changes with the window, so the floor below is
 * simply what the bar costs — and the test on it is that a 720px window holds it.
 *
 * One control gives way and the rest are rigid. `.ctl`, `.chip-waiting`, `.searchfield`
 * and `.lockup` are all `flex: 0 0 auto`, each for a reason written beside its rule; the
 * repo chip carries `flex: 0 1 auto` so that its `minWidth: 0` can do something. So this
 * sum is what the bar costs *after* the repository's name and its branch have elided to
 * nothing, which is the narrowest the bar can be made.
 */
function narrowTopBarFloor(): number {
  const ctlBox = boxOf(".ctl");
  const chipBox = boxOf(".chip-waiting");
  const control = rung("--text-control");
  const secondary = rung("--text-secondary");
  const gap = rung("--dc-4");

  // The lockup: a 20px mark, the design's own 9px gap, and the wordmark. No border and
  // no padding — it is a mark rather than a control, which is `.lockup`'s whole argument.
  // 17px at weight 500, which is the one call site in the product for that face.
  const lockup = 20 + rung("--dc-3") + width(SANS, "tervin", 17);

  // The repo chip, elided: its own padding and border, the 1px divider, and the amber
  // dirty count — a 5px dot, a 3px gap and up to four digits of `tabular` figures. Both
  // `.truncate` spans count as zero *only while the chip is allowed to shrink*, which is
  // read out of the source rather than assumed: a `.ctl` is `flex: 0 0 auto`, and one
  // that has not overridden it sits at its content width with each span at its `maxWidth`
  // cap whatever the window is.
  const shrinkable = /data-testid="identity-branch"[\s\S]{0,3000}?flex: "0 1 auto"/.test(APP);
  const caps = [...APP.matchAll(/<span className="mono truncate(?: dim)?" style=\{\{ maxWidth: (\d+) \}\}/g)]
    .map((m) => Number(m[1]))
    .slice(0, 2);
  const names = shrinkable ? 0 : caps.reduce((a, b) => a + b, 0);
  const repo = ctlBox + 1 + names + 5 + 3 + width(SANS, "8888", control) + sp(3) * 3;

  // The waiting chip, whole, with its dot and its key cap. Two digits, because a
  // workspace with a hundred agents waiting has a different problem. It used to shorten
  // to `88 waiting` below `NARROW`; the nav's departure is what bought the room.
  const chip =
    chipBox + 5 + width(SANS, "88 agents waiting on you", secondary) + kbdBox("⌘2") + sp(2) * 2;

  // The model chip, elided: dot, runtime id, divider, truncated name, caret.
  const model = ctlBox + 5 + 1 + width(SANS, "▾", control) + sp(3) * 4;

  // The search field at its floor, which is the one give in this bar. It is `0 1 224px`
  // with a `min-width`, so 224 is where it starts and the `min-width` is what it costs
  // when the window is at the narrowest the config permits.
  const search = Number(/\.searchfield \{[\s\S]*?min-width:\s*(\d+)px/.exec(BASE_CSS)![1]);

  // Five items with the design's 11px between them. The live region between the spacer
  // and the chip is `position: absolute` and out of flow, so it opens no gap.
  return lockup + repo + chip + model + search + gap * 4;
}

/**
 * A key cap's width, which is its glyphs and nothing else.
 *
 * `kbd` declares a face, a size and a colour — no padding and no border — so there is no
 * box to add. Measured in `MONO` rather than in the system mono `--font-keycap` names:
 * the two are not the same face, and Geist Mono is the widest advance this repository
 * can actually measure. An over-estimate is the safe direction for a floor.
 */
function kbdBox(keys: string): number {
  return width(MONO, keys, rung("--text-chip"));
}

/**
 * The switcher's drawn width: every surface's row, then the application menu.
 *
 * A function rather than a block inside one test because two claims are made about it —
 * that it fits the narrowest window, and that the status slots beside it do not — and two
 * copies of an arithmetic this long would drift on the first row added.
 */
function switcherWidth(): number {
  const dockBox = boxOf(".dock-item");
  const size = rung("--text-control");
  const labels = surfaceLabels();

  // Each item is its label and then either a badge or a chord — never both, because a
  // badged item draws no cap. The badge is the wider, so it is what a floor is measured
  // with; the chord is measured on the rest.
  //
  // **Which items can badge is read out of `badgeFor` rather than assumed**, and that is
  // the difference between a floor and a guess. Four surfaces can carry one — Specs,
  // Agents, Review and Debug — and the other eight never do; a measurement that badged
  // every item over-counted and reported a switcher that fits as one that does not. A
  // fifth arm added to `badgeFor` moves this number here, which is the point of reading
  // it.
  const gapIn = (selector: string) =>
    rung(new RegExp(`\\${selector} \\{[\\s\\S]*?gap:\\s*var\\((--[a-z0-9-]+)\\)`).exec(BASE_CSS)![1]!);
  const itemGap = gapIn(".dock-item");
  const badgeable = new Set(
    [...APP.matchAll(/if \(surface === "([a-z]+)" && counts\./g)].map(([, id]) => id!),
  );
  expect(badgeable.size, "badgeFor's arms are unreadable").toBe(4);
  const badge = 16 + itemGap;
  // The widest chord an unbadged item draws: `⇧⌘9`, in the keycap face at the chip rung.
  // Two of the twelve are shifted, and measuring the unshifted `⌘8` would under-count
  // every row by a glyph.
  const chord = kbdBox("⇧⌘9") + itemGap;
  const surfaceIds = surfaceOrder();
  const items = labels.reduce(
    (total, label, i) =>
      total +
      dockBox +
      width(SANS, label, size) +
      (badgeable.has(surfaceIds[i]!) ? badge : chord),
    0,
  );
  // The application menu, past the divider and the same shape: a `.dock-item` with a
  // label and neither a badge nor a chord. Its label is read out of the catalogue rather
  // than written here, because it is the product's own name and this file is not a second
  // place to keep that. Settings is no longer measured beside it — it became a surface in
  // phase 2b and is one of the labels above.
  const appMenu = dockBox + width(SANS, STRINGS["menu.heading"], size);
  const divider = 1 + sp(1) * 2;
  // The row's own frame: 1px of border and 3px of padding on each edge, and 2px between
  // each pair of items.
  const frame = 2 + rung("--dc-1") * 2 - 4;
  // `labels.length + 1` gaps, because the menu is the last item in the row.
  return items + appMenu + divider + frame + 2 * (labels.length + 1);
}

describe("the top bar, at the narrowest window the config permits", () => {
  it("fits with an agent waiting, which is the state that used to push Settings off the edge", () => {
    const usable = MIN_WINDOW - topBarOuterPadding();
    const floor = narrowTopBarFloor();

    expect(
      floor,
      `the top bar's rigid content is ${floor.toFixed(2)}px and a ${MIN_WINDOW}px ` +
        `window leaves it ${usable}px. Nothing in this bar wraps, so the overflow is ` +
        `drawn past the window's right edge, and the last control in it is Settings.`,
    ).toBeLessThanOrEqual(usable);
  });

  it("is one shrinkable control among rigid ones, which is what makes the floor a floor", () => {
    // The claim the measurement above rests on. `.ctl` and `.chip-waiting` are
    // `flex: 0 0 auto` — a label that wrapped inside a 32px control would be worse than
    // a bar that overflows — so a `minWidth: 0` on a `.ctl` does nothing on its own,
    // which is what the identity carried for thirteen specs.
    for (const selector of [".ctl", ".chip-waiting", ".lockup"]) {
      expect(ruleOf(selector), `${selector} no longer refuses to shrink`).toMatch(
        /flex:\s*0 0 auto/,
      );
    }
    expect(
      APP,
      "the repo chip no longer declares the flex that lets it give way",
    ).toMatch(/style=\{\{ minWidth: 0, flex: "0 1 auto" \}\}/);
    // And the field, which is the other half: it may shrink and it may not grow, so the
    // `1` in the middle is the one that has to stay zero.
    expect(ruleOf(".searchfield"), "the search field can now grow into the bar").toMatch(
      /flex:\s*0 1 224px/,
    );
  });

  it("cannot fit twelve surface labels at the narrowest window, which is what the rail is for", () => {
    // **A failure, named rather than summarised, in the direction it fails** — the same
    // shape as the well's two columns further down, and for the same reason: the numbers
    // belong in the tree rather than in a document, and the commit that fixes it turns
    // this red.
    //
    // Seven labels fitted. Twelve do not, and no arrangement of this row makes them: the
    // switcher is the one thing in the footer that cannot truncate, so the overflow is
    // drawn past the window's right edge and the last surfaces in the row are the ones
    // that go. What answers it is phase 2b's second task, which replaces this row with
    // the design's collapsible rail and takes `tauri.conf.json`'s minimum to 1280 by 760
    // — the width the design is drawn at. `MIN_WINDOW` is read from that file, so the
    // day the minimum moves this assertion fails and is rewritten in the other direction
    // rather than quietly continuing to pass.
    //
    // The list of twelve had to land before the rail could draw it, and the two could not
    // be one commit: the list is the vocabulary every document and every chord in this
    // commit is written against, and the rail is a frame built out of it.
    const dock = switcherWidth();
    const usable = MIN_WINDOW - sp(6) * 2;
    expect(
      dock,
      `the switcher is ${dock.toFixed(2)}px and a ${MIN_WINDOW}px window leaves the ` +
        `footer ${usable}px. If this now fits, the rail landed or the minimum moved: ` +
        `reverse the assertion rather than deleting it.`,
    ).toBeGreaterThan(usable);

    // And no collapse came back to paper over it. `surface-collapsed` was the button the
    // old bar's arithmetic forced, and re-adding one here would hide surfaces behind a
    // control instead of moving them to the rail that is coming.
    expect(APP, "a surface collapse is back").not.toMatch(/data-testid="surface-collapsed"/);
  });

  it("says the whole waiting sentence at the narrowest window, now that the nav collapses", () => {
    // The chip is the one piece of copy in this bar that used to change with the window,
    // and it changed because the bar overflowed. It does not overflow any more: the
    // collapse above is worth 274.92px and the sentence costs 77.76px more than the
    // count, so the reason for the shortening is gone and the shortening went with it.
    // Measured rather than asserted from the source alone, because "there is room" is
    // the whole claim.
    const chipBox = boxOf(".chip-waiting");
    const secondary = rung("--text-secondary");
    const counted = chipBox + width(SANS, "88 waiting", secondary);
    const whole = chipBox + width(SANS, "88 agents waiting on you", secondary);
    const usable = MIN_WINDOW - topBarOuterPadding();

    expect(
      narrowTopBarFloor(),
      `the sentence form is ${whole.toFixed(2)}px against the count's ` +
        `${counted.toFixed(2)}px, and ${usable}px of bar has to hold the difference`,
    ).toBeLessThanOrEqual(usable);
    expect(APP, "the chip shortens with the window again").not.toMatch(
      /narrow \? `\$\{waitingCount\} waiting`/,
    );
    // And the sentence is one derivation, still — the chip, the live region and the
    // tooltip cannot disagree about the product's most consequential number.
    expect(APP, "the chip no longer draws the shared phrase").toMatch(
      /\{waitingPhrase\(waitingCount\)\}/,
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

describe("the status rail, at the narrowest window the config permits", () => {
  /**
   * What the rail says about an ordinary workspace with one agent running: where the
   * shell is, what the branch is, how the agents stand, which disclosure level is in
   * force, the session's mode and model, what the Thread is doing, and what it has
   * cost. Every one of these is drawn from a real field; none is a worst case.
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
  ];

  it("cannot hold an ordinary running workspace, which is why every slot truncates", () => {
    const gap = sp(7);
    const padding = sp(6) * 2;
    const toggle = boxOf(".btn") + width(SANS, "show inspector", rung("--text-meta"));
    const slots = BUSY.reduce((total, slot) => total + width(SANS, slot, META), 0);
    const rail = padding + slots + gap * BUSY.length + toggle;

    // Not a failure to fix by widening something: the rail is a line of facts and the
    // window is 720px. What matters is that it gives way as an ellipsis rather than as
    // a second line — this box is `height: var(--statusrail-h)`, so a `<span>` that
    // wrapped to its longest word painted over the terminal above it.
    expect(
      rail,
      `an ordinary running workspace measures ${rail.toFixed(2)}px of rail into a ` +
        `${MIN_WINDOW}px window. If this ever stops being true the truncation below is ` +
        `no longer load-bearing and the argument for it should be re-read, not deleted.`,
    ).toBeGreaterThan(MIN_WINDOW);
  });

  it("truncates every slot it draws, and every truncated slot says the whole thing somewhere", () => {
    // Found by test id, because that is what each slot is identified by and a slot
    // added without one is invisible to the rail's own tests too. The `title` half is
    // the honesty half: an ellipsis is only a fair signal where the value is reachable.
    const rail = /export function StatusRail\(\)[\s\S]*?\n}\n/.exec(APP);
    expect(rail, "App.tsx declares no StatusRail").not.toBeNull();

    const slots = [...rail![0].matchAll(/data-testid="(rail-[a-z-]+)"/g)].map(([, id]) => id!);
    expect(slots.length, "the rail's slots are unreadable").toBeGreaterThan(8);

    for (const id of slots) {
      // The toggle is a control rather than a slot: `.btn` is rigid on purpose, so the
      // text around it gives way and the one thing that can be pressed does not.
      if (id === "rail-inspector") continue;
      const tag = openingTag(rail![0], id);
      expect(tag.startsWith("<span"), `${id} is not a span`).toBe(true);
      expect(tag, `${id} does not truncate`).toMatch(/truncate/);
      expect(tag, `${id} truncates with no title to read the whole value from`).toMatch(
        /title=/,
      );
      // And a title that is *sometimes* absent is the same defect in the state that
      // matters: `title={x ?? undefined}` draws no tooltip exactly when the value is
      // the unusual one. Four slots shipped that way and each has a fallback now — the
      // mode's own name, the state's phrase, the figures, the project root.
      expect(
        tag,
        `${id}'s title falls through to undefined, so the slot is truncated with no ` +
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
  { inspector = false, explorer = 0, verticalTabs = false, fontSize = 13 } = {},
): number {
  // Zone 2's padding, and one more of it for the gap when the inspector is the second
  // flex item in that row.
  const surface = rung("--surface-pad") * (inspector ? 3 : 2);
  // The pane's own inset, the two 1px well borders and xterm's 15px scrollbar gutter.
  const pane = sp(3) * 2 + 2 + 15;
  const tabs = verticalTabs ? constant("App.tsx", "TAB_STRIP_W") : 0;
  const perColumn = cellWidthPerFontPx() * fontSize;
  const well =
    windowWidth - surface - pane - tabs - explorer - (inspector ? rung("--inspector-w") : 0);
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

  it("does not, with the file explorer or a vertical tab strip taking width from it", () => {
    // **A failure, named rather than summarised.** The inspector force-closes below the
    // width where the well would drop under 80 columns, and `inspectorMinWidth` counts
    // the explorer and the tab strip when it does — but nothing measures those two on
    // their own, so at the minimum window either of them squeezes the well and neither
    // collapses. Both are switches in Settings rather than something a chord opens,
    // which is the whole of why this was not caught with the inspector; it is not a
    // reason the well is any wider.
    //
    // Asserted in the direction it fails so the numbers are in the tree rather than in
    // a document, and so that building the collapse turns this red.
    const explorer = 180 + 6; // `ExplorerColumn`'s own clamp floor, plus its rule and handle.
    expect(wellColumns(MIN_WINDOW, { explorer })).toBeLessThan(80);
    expect(wellColumns(MIN_WINDOW, { verticalTabs: true })).toBeLessThan(80);
    expect(wellColumns(MIN_WINDOW, { explorer, verticalTabs: true })).toBeLessThan(80);
  });

  it("agrees with the threshold App.tsx computes from, so neither can drift alone", () => {
    // `INSPECTOR_FIXED_CHROME` is a literal whose comment is the sum. If a token moves
    // and the literal does not, the inspector closes at the wrong width and nothing
    // else in the suite can see it.
    const stated = constant("App.tsx", "INSPECTOR_FIXED_CHROME");
    const derived =
      rung("--inspector-w") + rung("--surface-pad") * 3 + sp(3) * 2 + 2 + 15;
    expect(
      derived,
      `App.tsx reserves ${stated}px of fixed chrome beside the well; the tokens it ` +
        `names sum to ${derived}px`,
    ).toBe(stated);
  });
});
