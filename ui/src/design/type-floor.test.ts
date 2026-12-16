/**
 * No text in the interface is drawn below 12px, except the sites named here.
 *
 * Spec 048's brief sets 12px as the smallest type the interface draws. The old system's
 * floor was 10.5px, and phase 8 deleted that system without moving a pixel, so a handful of
 * sizes it drew at 10.5 and 11.5 are still on screen: the key caps, the section label and
 * the metadata line in `design/tervin/app.css`, and the same two sizes written inline in
 * `App.tsx` and `components/TerminalPane.tsx`. Each is listed below by where it is written,
 * and the list may only shrink: a new site under the floor fails, and so does an entry
 * that no longer matches anything, because a stale exemption covers whatever takes its
 * shape next.
 *
 * A source scan, because that is where the evidence is. jsdom performs no layout and
 * resolves no `var()`, so a mounted component cannot be asked what size it renders at.
 * What is read: every `font-size` and `font` shorthand in every stylesheet under `ui/src`,
 * every `fontSize` written from TypeScript, and every arbitrary `text-[…]` size in a class
 * string. What a green run does not mean: that a size above the floor is the right size,
 * or anything about the terminal, whose size belongs to the user and is exempted by name.
 * `tests/e2e/appearance.e2e.ts` reads the computed size in the real window.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(new URL("./", import.meta.url).pathname, "..");

/** The brief's floor, in pixels. */
const FLOOR = 12;

/**
 * Every site drawn under the floor today, and how many times each is written.
 *
 * Keyed by the file and the selector (CSS) or the source line (TypeScript), not by line
 * number, so inserting code above one does not turn this red and rewriting one does. The
 * count is there because several inline sites are the same text: a fourth copy of
 * `fontSize: "11.5px",` in `App.tsx` is a new site, not one of the three.
 */
const BELOW_FLOOR = new Map<string, number>([
  // The page's element rules, carried from the old sheet at the sizes they drew.
  ["design/tervin/app.css kbd { 10.5px }", 1],
  ["design/tervin/app.css .label { 10.5px }", 1],
  ["design/tervin/app.css .meta { 11.5px }", 1],
  ["design/tervin/app.css .btn-xs { 11.5px }", 1],
  ["design/tervin/app.css .well-mark { 11.5px }", 1],
  // The tab strip, the pane header's readouts and the tab marker, inline in `App.tsx`.
  ['App.tsx: fontSize: "11.5px",', 3],
  ['App.tsx: fontSize: "10.5px",', 2],
  ['App.tsx: style={{ flex: "none", fontSize: "10.5px" }}', 1],
  // Two bars on the well's edge, inline in `TerminalPane.tsx`.
  ['components/TerminalPane.tsx: fontSize: "11.5px",', 2],
]);

/**
 * Font sizes that set the terminal's type rather than Tervin's chrome, by file and value.
 *
 * The floor is a claim about the interface Tervin draws, and the terminal is not it. The
 * user picks its size from 9 up; clamping that to the chrome's floor would override a
 * setting somebody made on purpose. Keyed by the value expression rather than the line,
 * because each is an expression this scan cannot evaluate and the expression is what says
 * it is the terminal's.
 */
const TERMINAL_TEXT = new Set([
  // The keyboard's larger and smaller, which the scan reads up to the comma.
  "App.tsx: Math.min(s.appearance.fontSize + 1",
  "App.tsx: Math.max(s.appearance.fontSize - 1",
  // A duplicated pane takes its source's size; session restore clears a profile override.
  "App.tsx: source.fontSize",
  "App.tsx: undefined",
  // xterm's own cell metric, and the subscription and parameter that carry it.
  "components/TerminalPane.tsx: fontRef.current.fontSize",
  "components/TerminalPane.tsx: pane.fontSize",
  "components/TerminalPane.tsx: useWorkspace(",
  // An inline suggestion is drawn over the grid at the grid's own size (#567).
  "components/TerminalPane.tsx: `${term.options.fontSize",
  // The Appearance record's field and the resolved pair's, as type annotations.
  "components/TerminalPane.tsx: number",
  "lib/store.ts: number",
  // A pane's resolved size and a profile's override.
  "lib/store.ts: pane?.fontSize ?? appearance.fontSize",
  "lib/store.ts: profile.font_size",
  // Settings' slider and its sample, and the profile form's string while a size is typed.
  "surfaces/settings/appearance.tsx: a.fontSize",
  "surfaces/settings/appearance.tsx: Number(e.target.value)",
  "surfaces/settings/useSettings.ts: string",
  'surfaces/settings/useSettings.ts: ""',
  'surfaces/settings/useSettings.ts: profile.font_size ? String(profile.font_size) : ""',
]);

/** The terminal's size reaching CSS by a second route, written by `App.tsx` at run time. */
const RUNTIME_SIZES = new Set(["var(--font-mono-size)"]);

/** Values that name no size of their own. */
const NOT_A_SIZE = new Set(["inherit"]);

interface Occurrence {
  /** Path relative to `ui/src`. */
  file: string;
  line: number;
  /** The size expression as written. */
  raw: string;
  /** What a below-floor exemption is keyed by. */
  key: string;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.(tsx?|css)$/.test(entry.name) && !/\.test\.|\.testkit\./.test(entry.name)) {
      out.push(path);
    }
  }
  return out;
}

/** Comments blanked rather than removed, so line numbers still point at the real line. */
function blank(text: string): string {
  return text.replace(/\/\*[\s\S]*?\*\//g, (block) => block.replace(/[^\n]/g, " "));
}

const lineOf = (text: string, index: number) => text.slice(0, index).split("\n").length;

/** The selector of the rule a declaration at `index` sits in. */
function selectorAt(css: string, index: number): string {
  const open = css.lastIndexOf("{", index);
  const before = css.slice(0, open);
  const start = Math.max(before.lastIndexOf("}"), before.lastIndexOf("{"), before.lastIndexOf(";"));
  return before.slice(start + 1).trim().replace(/\s+/g, " ");
}

/**
 * Every size a file declares.
 *
 * CSS: `font-size: X` and the size inside a `font:` shorthand. TypeScript: `fontSize: X` or
 * `fontSize = X`, captured to the first comma, semicolon, newline or brace, so an
 * expression with a comma in it arrives truncated, is not a number, and has to be named
 * by a person. Class strings: `text-[Npx]` and `text-[Nrem]`.
 */
function scan(file: string, source: string): Occurrence[] {
  const out: Occurrence[] = [];
  if (file.endsWith(".css")) {
    const css = blank(source);
    for (const m of css.matchAll(/(?:^|[\s;{])(font-size|font)\s*:\s*([^;}]+)/g)) {
      const value = m[2]!.trim();
      const raw = m[1] === "font" ? (/[\d.]+px/.exec(value)?.[0] ?? value) : value;
      const at = m.index! + m[0].indexOf(m[1]!);
      out.push({ file, line: lineOf(css, at), raw, key: `${file} ${selectorAt(css, at)} { ${raw} }` });
    }
    return out;
  }
  const lines = source.split("\n");
  for (const m of source.matchAll(/fontSize\s*[:=]\s*([^,;\n}]+)/g)) {
    const line = lineOf(source, m.index!);
    out.push({ file, line, raw: m[1]!.trim(), key: `${file}: ${lines[line - 1]!.trim()}` });
  }
  for (const m of source.matchAll(/\btext-\[([\d.]+(?:px|rem))\]/g)) {
    const line = lineOf(source, m.index!);
    out.push({ file, line, raw: m[1]!, key: `${file}: ${m[0]}` });
  }
  return out;
}

/** A literal size in pixels, or null for anything that is not one. */
function px(raw: string): number | null {
  const m = /^["']?([\d.]+)(px|rem)?["']?$/.exec(raw);
  if (!m) return null;
  return Number(m[1]) * (m[2] === "rem" ? 16 : 1);
}

const FILES = walk(SRC);
const SIZES = FILES.flatMap((path) => {
  const file = path.slice(SRC.length + 1);
  return scan(file, readFileSync(path, "utf8"));
});

/** The sites under the floor, counted by their exemption key. */
function belowFloor(sizes: Occurrence[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const size of sizes) {
    const value = px(size.raw);
    if (value !== null && value < FLOOR) out.set(size.key, (out.get(size.key) ?? 0) + 1);
  }
  return out;
}

/** Sizes that are neither a number nor accounted for by name. */
function unresolved(sizes: Occurrence[]): string[] {
  return sizes
    .filter((size) => px(size.raw) === null)
    .filter((size) => !NOT_A_SIZE.has(size.raw) && !RUNTIME_SIZES.has(size.raw.replace(/"/g, "")))
    .filter((size) => !TERMINAL_TEXT.has(`${size.file}: ${size.raw}`))
    .map((size) => `${size.file}:${size.line} ${size.raw}`);
}

describe("the 12px type floor", () => {
  it("draws_no_text_below_it_but_the_sites_named_as_kept", () => {
    const found = belowFloor(SIZES);
    const unnamed = [...found].filter(([key, n]) => BELOW_FLOOR.get(key) !== n);
    expect(
      unnamed.map(([key, n]) => `${key} x${n}`),
      `Text below the ${FLOOR}px floor the brief sets, at a site not in BELOW_FLOOR or more ` +
        `times than it says. Nothing breaks, which is why this needs a test: draw it at ` +
        `12px or larger. BELOW_FLOOR is the old system's sizes kept so the screens did not ` +
        `move, and it does not take new members.`,
    ).toEqual([]);
  });

  it("keeps_no_exemption_that_has_stopped_matching", () => {
    const found = belowFloor(SIZES);
    const sizes = new Set(SIZES.map((size) => `${size.file}: ${size.raw}`));
    expect(
      [
        ...[...BELOW_FLOOR.keys()].filter((key) => !found.has(key)),
        ...[...TERMINAL_TEXT].filter((entry) => !sizes.has(entry)),
      ],
      `An exemption matches nothing in ui/src. Delete it: a stale entry covers the next ` +
        `thing to take its shape.`,
    ).toEqual([]);
  });

  it("resolves_every_size_it_finds_or_has_it_named_as_the_terminals", () => {
    // A size written as an expression is invisible to the comparison above, so it has to
    // be accounted for by a person rather than quietly skipped.
    expect(unresolved(SIZES)).toEqual([]);
  });

  it("fails_on_a_file_written_to_break_it", () => {
    const broken = [
      ...scan("x.css", ".a { font-size: 11px; } .b { font: 600 10px var(--font-sans); }"),
      ...scan("x.tsx", `<i style={{ fontSize: "11px" }} className="text-[0.6rem]" />\n<b style={{ fontSize: big ? 14 : 9 }} />`),
    ];
    expect([...belowFloor(broken).keys()]).toEqual([
      "x.css .a { 11px }",
      "x.css .b { 10px }",
      'x.tsx: <i style={{ fontSize: "11px" }} className="text-[0.6rem]" />',
      "x.tsx: text-[0.6rem]",
    ]);
    expect(unresolved(broken)).toEqual(["x.tsx:2 big ? 14 : 9"]);
  });

  it("scans_enough_of_the_interface_that_a_broken_walk_cannot_pass", () => {
    expect(FILES.length).toBeGreaterThan(100);
    expect(SIZES.filter((size) => size.file.endsWith(".css")).length).toBeGreaterThan(10);
    expect(SIZES.length).toBeGreaterThan(50);
  });
});
