/**
 * How much a surface and a settings row are allowed to say, read off the components.
 *
 * The interface arrived at a sweep of five agents cutting copy because every sentence in
 * it had been justified when it was written. That is not a contradiction, it is the whole
 * problem: nobody adds a paragraph to a settings panel — they add a second clause to a row
 * that already had one, and the clause is true and worth knowing. Thirty of those is a
 * document. Without a bound, the sweep buys about a release.
 *
 * So this is a claim about the interface rather than a lint over it. Two claims:
 *
 * - **A surface gets one sentence under its title.** `SurfaceHeader` already takes a
 *   `string` rather than a node so the constraint is visible at the call site, and this is
 *   the half a type cannot state: one string can hold four sentences.
 * - **A settings row gets one clause beside its control**, inside a budget that is the
 *   measure the clause is already drawn in rather than a number somebody liked.
 *
 * Neither budget is a blanket cap, and a blanket cap would make the honesty rule fail the
 * build. The approval sheet's four facts and its footer, a refusal's reason, the Plan
 * surface's refusal record, the Ledger's tamper-evident caveat, an empty state's two
 * halves and every sentence that says what a control will write are longer than a clause
 * because what they carry cannot be shortened without dropping a fact — and a product that
 * cut one of them to fit a number would be claiming a capability by omission. They are
 * exempt **by name and with the reason beside each**, in `LONG_ON_PURPOSE` and
 * `NOT_TO_BE_TRIMMED` below, and the second list is asserted the other way round: those
 * passages have to still be there. An exemption list with reasons is the honest form of
 * this test. A bare number would be the dishonest one.
 *
 * ## What it cannot check
 *
 * **Whether a sentence is worth reading.** A row can hold one flawless clause that says
 * nothing, and nothing here would notice. The budget stops the growth; it does not do the
 * editing.
 *
 * **Prose outside these two shapes.** A surface's own body — the notes under a list, the
 * paragraph a panel opens a section with — is not measured here, because there is no one
 * shape to measure it against. What is covered is the two places the redesign gave a
 * shape: the line under a surface title, and the clause beside a settings control.
 *
 * **Anything a runtime supplies.** The Plan surface's line starts with the agent's own
 * name for itself, which arrives on the wire; what is measured is the clause this
 * repository writes after it.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { readAsWritten } from "../lib/aswritten.testkit";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { STRINGS } from "../lib/strings";

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** One source file, by its path under `ui/src`. */
function source(name: string): string {
  return readAsWritten(join(SRC, name));
}

/**
 * Every shipped `.tsx` under `ui/src`, relative and sorted. Tests are not shipped.
 *
 * The surface-header scan walks these rather than reading a list of file names, which is
 * what phase 2c's retirement task changed: a list had to be edited every time a surface
 * moved directory, and the four times it was not, the surfaces it named had been deleted
 * and the scan was measuring nothing while reporting a pass.
 */
function shippedSources(): string[] {
  const out: string[] = [];
  const walk = (dir: string, prefix: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(join(dir, entry.name), rel);
      else if (entry.name.endsWith(".tsx") && !entry.name.includes(".test.")) out.push(rel);
    }
  };
  walk(SRC, "");
  return out;
}

/**
 * A string a call site holds, or the sentence the catalogue holds under it.
 *
 * The settings surfaces write their clauses as `hint={t("settings.clipboard.hint")}`, so
 * what a scan of the source finds at the prop is a key of about twenty characters. Every
 * budget in this file would pass on every row, for ever, and the panel would be reported
 * as clean while carrying whatever the catalogue said — the exact failure the scanner at
 * the top of this file throws rather than skips for. So a key is resolved to its sentence
 * before anything is counted, and `a_key_at_a_call_site_is_measured_as_its_sentence`
 * below asserts the resolution actually happens rather than quietly matching nothing.
 *
 * Anything that is not a key is itself: a literal at the call site, a `…` standing in for
 * an interpolation, and the discriminant words `spoken` returns out of a ternary all go
 * through unchanged.
 */
function resolved(text: string): string {
  return text in STRINGS ? STRINGS[text as keyof typeof STRINGS] : text;
}

/**
 * A file's text with every catalogue sentence it names appended.
 *
 * `NOT_TO_BE_TRIMMED` finds its passages by searching the file that draws them, which is
 * right — a passage moved to another surface is a passage that has to be argued about
 * again. A passage moved into the *catalogue* has not moved surface, so the search runs
 * over the file plus the sentences behind the keys that file uses. A pattern that matched
 * a line-wrapped literal still matches: the catalogue's value is one line, and `\s+` in
 * those patterns matches a single space.
 */
function spokenSource(name: string): string {
  const text = source(name);
  const said = [...text.matchAll(/\bt\("([^"]+)"/g)]
    .map((m) => m[1]!)
    .filter((key): key is keyof typeof STRINGS => key in STRINGS)
    .map((key) => STRINGS[key]);
  return said.length === 0 ? text : `${text}\n${said.join("\n")}`;
}

/** `file:line` for an index, so a failure names where to look. */
function at(name: string, text: string, index: number): string {
  return `${name}:${text.slice(0, index).split("\n").length}`;
}

/* ------------------------------------------------------------------ reading
 *
 * A small hand-rolled scanner, and the reason it is hand-rolled is the one
 * `glyphs.test.ts` gives one file over: telling a regex literal from a division needs the
 * previous significant token, which needs a JavaScript parser, which is not a dependency
 * worth taking. What is needed here is narrower than a parser — the value of one JSX
 * attribute, starting from the attribute — and that is a string scan with a brace counter.
 *
 * It throws rather than returning null on anything it does not understand. A scanner that
 * quietly skips the one prop it could not read reports a clean panel, which is the failure
 * this file exists to prevent one level up.
 */

/**
 * The text of the string literal starting at `start`, and the index just past it.
 *
 * A `${…}` inside a template stands in as one character. What is being measured is how
 * much a reader has to read, and a value substituted at runtime is one thing to read
 * whatever it turns out to be — the count of characters is what changes, not the shape of
 * the sentence.
 */
function stringAt(text: string, start: number): { text: string; end: number } {
  const quote = text[start];
  if (quote !== '"' && quote !== "'" && quote !== "`") {
    throw new Error(`no string literal at ${start}`);
  }
  let out = "";
  let i = start + 1;
  while (i < text.length) {
    const c = text[i]!;
    if (c === "\\") {
      out += text[i + 1] ?? "";
      i += 2;
      continue;
    }
    if (c === quote) return { text: out, end: i + 1 };
    if (quote === "`" && c === "$" && text[i + 1] === "{") {
      i = pastBraces(text, i + 1);
      out += "…";
      continue;
    }
    out += c;
    i += 1;
  }
  throw new Error(`unterminated string literal at ${start}`);
}

/**
 * The index just past the `}` closing the `{` at `open`, with strings skipped.
 *
 * Strings are skipped through `stringAt`, which is what makes a template literal nested
 * inside an interpolation work: `SSH hosts` in `ConnectionsPanel` is one, and a brace
 * counter that read its backtick as ordinary text would stop at the wrong place.
 */
function pastBraces(text: string, open: number): number {
  let depth = 0;
  let i = open;
  while (i < text.length) {
    const c = text[i]!;
    if (c === '"' || c === "'" || c === "`") {
      i = stringAt(text, i).end;
      continue;
    }
    if (c === "{") depth += 1;
    else if (c === "}") {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
    i += 1;
  }
  throw new Error(`unbalanced braces from ${open}`);
}

/** The source of one JSX attribute's value: the quoted string, or what is in the braces. */
function attributeValue(text: string, afterEquals: number): { expr: string; end: number } {
  const c = text[afterEquals];
  if (c === "{") {
    const end = pastBraces(text, afterEquals);
    return { expr: text.slice(afterEquals + 1, end - 1), end };
  }
  const string = stringAt(text, afterEquals);
  return { expr: text.slice(afterEquals, string.end), end: string.end };
}

/**
 * Everything an expression can put on screen, as separate strings.
 *
 * Two literals joined by `+` are one sentence written across two lines and are joined
 * back; anything else — a ternary, a table, a function body — is a set of alternatives
 * and each is measured on its own, because each is what the reader will see.
 */
function spoken(expr: string): string[] {
  const parts: string[] = [];
  let i = 0;
  while (i < expr.length) {
    const c = expr[i]!;
    if (c === '"' || c === "'" || c === "`") {
      const string = stringAt(expr, i);
      parts.push(string.text);
      i = string.end;
      continue;
    }
    i += 1;
  }
  // `S + S + S` and nothing else between them: one string, wrapped by the formatter.
  const skeleton = expr
    .replace(/`(?:[^`\\]|\\.)*`|"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, "S")
    .replace(/\s+/g, "");
  if (parts.length > 1 && /^S(\+S)+$/.test(skeleton)) return [parts.join("")];
  return parts;
}

/**
 * The number of sentences a line holds.
 *
 * A full stop that ends a word rather than a sentence — `SECURITY.md`, `.tervin/`, `/v1` —
 * is followed by a letter and not by a space, which is the whole of the rule. It is
 * deliberately not cleverer than that: an abbreviation table would be a second place for
 * this to be wrong, and the interface writes none.
 */
function sentences(line: string): number {
  return [...line.matchAll(/[.!?](?=\s|$)/g)].length;
}

/* ------------------------------------------------------------------ the budgets
 *
 * Both are the measure the element is already drawn in, times the number of lines that
 * shape can hold, and both halves are read out of the source rather than typed twice.
 *
 * A `ch` is the advance of a digit, and prose in the sans face runs narrower than a digit,
 * so a count of *characters* lands at or just inside the line count it stands for. The
 * slack is deliberate: a bound that measured the real face would move when the font stack
 * did, and a design budget that changed with a fallback is a budget nobody can plan
 * against.
 */

/**
 * The measure a surface line is drawn in, in `ch`, read off the elements that draw one.
 *
 * `.surface-line` was a rule in the old sheet until phase 8 deleted it; a surface line is
 * `data-surface-line` with a `max-w-[Nch]` utility now. Every one that caps a measure has
 * to cap the same one, and one at least has to, so a pattern that stops matching throws
 * rather than leaving the budget compared with nothing.
 */
function surfaceLineMeasure(): number {
  const found = new Set<number>();
  for (const file of shippedSources()) {
    for (const m of source(file).matchAll(/data-surface-line=""[^>]*?max-w-\[(\d+)ch\]/g)) {
      found.add(Number(m[1]));
    }
  }
  if (found.size !== 1) {
    throw new Error(`surface lines cap ${found.size} measures, not one: ${[...found].join(", ")}`);
  }
  return [...found][0]!;
}

/**
 * The measure a settings row's clause is drawn in, read from the component that sets it.
 *
 * `SettingRow` and `Field` both write it, and so do the three other files that draw their
 * own copy of the same row. It is read from `SettingRow` because that is the one whose
 * type already says "One clause", so if the two ever diverge this budget follows the
 * declaration rather than a call site.
 *
 * `surfaces/settings/controls.tsx` since phase 2c, where it was
 * `components/SettingsPanel.tsx` until 2c's retirement task deleted that file.
 */
function clauseMeasure(): number {
  const panel = source("surfaces/settings/controls.tsx");
  const start = panel.indexOf("export function SettingRow(");
  if (start < 0) throw new Error("controls.tsx no longer declares SettingRow");
  const width = /maxWidth:\s*"(\d+)ch"/.exec(panel.slice(start));
  if (!width) throw new Error("SettingRow no longer caps its clause at a measure in ch");
  return Number(width[1]);
}

/**
 * A surface line may run to two lines of the 76ch measure `.surface-line` sets: **152**.
 *
 * Two rather than one because the shortest honest sentence about some surfaces does not
 * fit in 76 characters — the Ledger's is 66 and Settings' Agents line is 121, and cutting
 * the second to fit would take out what it says about ACP. Two rather than three because
 * the line sits between a title and a row of chips, and a three-line paragraph there stops
 * being the caption of a heading and becomes the first section of the surface.
 */
const SURFACE_LINE_BUDGET = 152;

/**
 * A settings clause may run to three lines of the 68ch measure the row sets: **204**.
 *
 * Three rather than two because of the shape of the row rather than the length of the
 * prose: the clause sits under its label with the control in a fixed column *beside* both,
 * top-aligned. At `--text-meta` (11.5px) and the body's 1.45, a line is about 17px, so at
 * three lines the label-and-clause block already stands somewhere near three times the
 * height of the control it introduces. Past that the control has visibly detached from the
 * sentence that introduces it, and the reader is reading a passage with a button parked at
 * its corner rather than reading a row. That is the thing the budget is defending, and it
 * is why the number is a height in disguise rather than a word count.
 *
 * The reason is written here because a bound with no argument gets raised by the next
 * person who trips over it, and then by the one after that.
 *
 * It is not slack. On the tree this was written against, the longest clause that is not on
 * `LONG_ON_PURPOSE` — "Destinations you have answered about" — measures 201, so the row
 * nearest the line has three characters in hand. That is worth knowing before adding a
 * clause to it, and it is the wrong reason to move the number: the budget is a claim about
 * the shape of a row, and a row three characters from the edge is a row that is already
 * saying as much as the shape holds.
 */
const CLAUSE_BUDGET = 204;

/* ------------------------------------------------------------------ surfaces */

/**
 * Where a surface's line comes from, for every surface whose call site does not hold it.
 *
 * **Almost all of them, which is what phase 2c changed.** A v2 surface drew a
 * `<SurfaceHeader line="…">` with its sentence written at the call site, and this table was
 * the three exceptions. A re-composed surface has no derivation in its JSX at all: the line
 * arrives from its hook like every other word, which is the rule those surfaces are built
 * to, so the sentence is one `t(…)` in a `use<Name>.ts` and the JSX is `{agents.line}`.
 * Following the binding is not something a regular expression can do, so the table names
 * the module and the pattern instead, per surface, and the first test below fails on a
 * surface that draws a line and has no entry here.
 *
 * `in` is the module the strings live in when it is not the file that draws them, which
 * since phase 3 is every one of them: Specs was the last entry without one, and its
 * provenance moved into `useSpecs.ts` with the rest of that surface's words. It still
 * writes a v2 `<SurfaceHeader>` rather than its own markup, which is a fact about the
 * component it draws and not about where its sentence lives.
 */
const COMPUTED: Record<string, { in?: string; from: RegExp; why: string }> = {
  "surfaces/specs/SpecsSurface.tsx": {
    in: "surfaces/specs/useSpecs.ts",
    from: /const provenance = \[[\s\S]*?\]\.join/,
    why: "The agent's own name for itself, then where its edits land, or, with no Thread selected, what a Spec is and when Tervin writes one. Only this repository's half is measured: a runtime's name for itself is data.",
  },
  "surfaces/diagnostics/DebugSurface.tsx": {
    in: "surfaces/diagnostics/useDebug.ts",
    from: /\n {4}subtitle: `[^`]*`,/,
    why: "A template literal, because the cap is a constant this repository sets and writing it twice is how the sentence and the buffer come apart. The interpolation is a number, so what is measured is the words around it.",
  },
  "surfaces/settings/SettingsSurface.tsx": {
    in: "surfaces/settings/useSettings.ts",
    from: /export const SETTINGS_SECTIONS: SettingsSection\[\] = \[[\s\S]*?\n\];/,
    why: "One line per section in one table. Settings is one surface however many sections it holds, so every section's line is a surface line and every one of them is measured.",
  },
};

/**
 * Every sentence drawn under a surface title, with the file that draws it.
 *
 * Two shapes, because the product has both while Specs waits for phase 3: a
 * `<SurfaceHeader line=…>`, which is the v2 vocabulary's, and a `<p className="surface-line">`
 * written by a re-composed surface. Neither list is written here. The files are found by
 * scanning for the two shapes, so a surface that arrives with a header of its own is
 * measured without anybody remembering to add it, and one that stops drawing a line fails
 * the set equality below rather than going quiet.
 */
function surfaceLines(): { file: string; at: string; line: string }[] {
  const out: { file: string; at: string; line: string }[] = [];

  /** The strings `COMPUTED` says a file's line is built from. */
  const fromTable = (file: string, where: string) => {
    const computed = COMPUTED[file];
    if (!computed) {
      throw new Error(
        `${where} builds its surface line from an expression this file cannot read, and ` +
          `COMPUTED has no entry saying where the strings are. Add one with the reason the ` +
          `line is computed, or the surface goes unmeasured.`,
      );
    }
    const holder = computed.in ?? file;
    const text = source(holder);
    const block = computed.from.exec(text);
    if (!block) {
      throw new Error(
        `COMPUTED's pattern for ${file} no longer matches anything in ${holder}. The line ` +
          `moved or was renamed; move the pattern with it rather than leaving the surface ` +
          `measured against nothing.`,
      );
    }
    // A block holds the strings the line is built from and, in Plan's case, the two
    // words its ternary compares `placement.kind` against. A discriminant is one word and
    // every line the interface draws is a phrase, so the filter is on the space, and it can
    // hide nothing, because a single word is inside both budgets by definition. Tightening
    // the pattern instead would mean a regex per call site that has to be re-derived every
    // time the expression is reformatted.
    const found = spoken(block[0]).map(resolved).filter((line) => line.includes(" "));
    expect(found.length, `${file}: COMPUTED found a block with no lines in it`).toBeGreaterThan(0);
    for (const line of found) out.push({ file, at: at(holder, text, block.index), line });
  };

  for (const file of shippedSources()) {
    const text = source(file);

    // The v2 vocabulary's header, which one surface still draws.
    for (const opening of text.matchAll(/<SurfaceHeader\b/g)) {
      const equals = /\bline=/.exec(text.slice(opening.index));
      if (!equals) throw new Error(`${file} draws a SurfaceHeader with no line`);
      const start = opening.index + equals.index + equals[0].length;
      const { expr } = attributeValue(text, start);
      const said = spoken(expr).map(resolved);
      if (said.length > 0) {
        for (const line of said) out.push({ file, at: at(file, text, start), line });
        continue;
      }
      fromTable(file, at(file, text, start));
    }

    // A re-composed surface's own header markup. `Surface.tsx` is the component the shape
    // above draws and is skipped here: its `<p>` holds the prop rather than a sentence.
    //
    // `.review-line` is the third shape and is one surface's. Review's heading is a column
    // heading inside the surface rather than the window's own, so it takes a role of its
    // of its own at the body rung instead of `.surface-line`'s. It is still the one
    // sentence under the one title a reader arrives at, so it is budgeted with the rest;
    // measuring it against `.surface-line`'s 76ch is an approximation in Review's favour,
    // because `.review-line` caps no measure at all and its column is narrower than that.
    // `data-surface-line` is the redrawn shape (Specs, phase 7), which has no class to find.
    for (const opening of text.matchAll(/<p className="(?:surface|review)-line">|<p\s+data-surface-line=""/g)) {
      fromTable(file, at(file, text, opening.index));
    }
  }
  return out;
}

/**
 * Surface lines allowed a second sentence, with the reason each one keeps it.
 *
 * Empty since phase 2b, and it is a table rather than a deleted idea because the one
 * entry it held earns re-reading before a second is added. The Tasks surface listed
 * commands out of `.tervin/`, which arrives with `git clone` from whoever wrote the
 * repository, and its second sentence said that opening the project had run none of them
 * That was a safety sentence, exempt from the count and never from the budget. The
 * surface is retired. Nothing else in the product has made the argument.
 */
const TWO_SENTENCE_SURFACES: Record<string, string> = {};

describe("what a surface may say under its title", () => {
  it("reads a line for every surface header, so a new one cannot arrive unmeasured", () => {
    const lines = surfaceLines();

    // Spec 048 phase 6 took the two biggest readers away: Settings' nine section lines
    // (one page now, with a heading and a line per section drawn by `design/tervin`) and
    // History, Runs and the Ledger (headers drawn by `design/tervin` too). Six lines remain
    // in the old shapes. The floor stays just under them, so a scan that read nothing still
    // fails, and the next surface redrawn lowers it in the same change. Phase 7 redrew
    // Specs' header, which leaves five.
    expect(
      lines.length,
      "The surface-header scan found almost nothing, which means the scan broke rather " +
        "than that the product lost its surfaces.",
    ).toBeGreaterThan(4);

    expect(
      [...new Set(lines.map((l) => l.file))].sort(),
      "A file that draws a SurfaceHeader is missing from the list this test reads, or one " +
        "on the list has stopped drawing one. Two lists cannot disagree if there is one, " +
        "and this is the second copy of a set the components hold.",
    ).toEqual([
      // Six of the seven phase 2c re-composed, each drawing its own header markup over a
      // line its hook returns. Terminal is the seventh and is absent on purpose: it is a
      // pane canvas rather than a titled surface and draws no line at all, which is the same
      // reason the section in `docs/COMPONENTS.md` gives for the count never having been the
      // surface count. Four `components/` names used to be on this list, and they were
      // `AgentDeck.tsx`, `DebugSurface.tsx`, `LedgerSurface.tsx` and `SettingsPanel.tsx`;
      // 2c's retirement task deleted all four, and the surfaces that replaced them are here.
      //
      // Agents and Board left this list in spec 048's phase 4, and Review in phase 5: the
      // design draws each as a 56px header holding the surface's name and its actions, and
      // no line under it. Review's sentence about which tree it is reading moved under the
      // open change set's title.
      //
      // History, and the Runs and Ledger views inside it, left in phase 6: History draws the
      // design's header with its four tabs, and each view's sentence is drawn beside what it
      // is about (Runs' read boundary over its table, the Ledger's line beside the seal).
      // Diagnostics stays: its feed keeps the old header as a section of the redrawn page.
      "surfaces/diagnostics/DebugSurface.tsx",
      // Overview stood here from 2026-11-14 until spec 048 phase 2 removed the surface, and
      // Settings until phase 6 drew it as one page whose section lines are catalogue keys.
      // Specs, which draws its own header with a `data-surface-line` paragraph since
      // phase 7 took `Surface.tsx` away.
      "surfaces/specs/SpecsSurface.tsx",
    ]);
  });

  it("gives each surface one sentence of explanation and no second one", () => {
    const offenders: string[] = [];
    const used = new Set<string>();
    for (const { file, at: where, line } of surfaceLines()) {
      if (sentences(line) <= 1) continue;
      if (TWO_SENTENCE_SURFACES[file]) {
        used.add(file);
        continue;
      }
      offenders.push(`${where} — ${sentences(line)} sentences: ${line}`);
    }

    // The exemption checked the other way round, which is what keeps a list of them from
    // becoming a blanket cap written out longhand. A surface named here that has since
    // been cut to one sentence has an entry standing over nothing.
    expect(
      Object.keys(TWO_SENTENCE_SURFACES).filter((file) => !used.has(file)),
      "A surface is exempted from the one-sentence rule and no longer needs to be. Delete " +
        "the entry: an exemption is only honest while it is still doing work.",
    ).toEqual([]);

    expect(
      offenders,
      "A surface's line has grown a second sentence. The rule is that a surface needing " +
        "two sentences of explanation is a surface that is not clear, and the second " +
        "sentence is almost never the one that goes: it is the one that was added because " +
        "the first was not enough. Say the surface differently, or move the fact onto the " +
        "row it is about. If it genuinely cannot go — a safety sentence, a refusal — name " +
        "the file in TWO_SENTENCE_SURFACES with the reason beside it.",
    ).toEqual([]);
  });

  it("keeps every surface line inside two lines of the measure it is drawn in", () => {
    const offenders: string[] = [];
    for (const { at: where, line } of surfaceLines()) {
      if (line.length <= SURFACE_LINE_BUDGET) continue;
      offenders.push(`${where} — ${line.length} characters: ${line}`);
    }

    expect(
      offenders,
      `A surface line runs past ${SURFACE_LINE_BUDGET} characters, which is two lines of ` +
        `the ${surfaceLineMeasure()}ch measure a surface line is drawn in. Three lines under ` +
        `a title stops being the caption of a heading and becomes the first section of the ` +
        `surface.`,
    ).toEqual([]);
  });

  it("takes both budgets from the measures the elements are actually drawn in", () => {
    // The numbers are literals above so `design-doc.test.ts` can read them back out of
    // this file and compare them with what docs/DESIGN.md publishes. This is the other
    // half: a literal nobody checks is how a document ends up authoritative and wrong.
    expect(surfaceLineMeasure() * 2).toBe(SURFACE_LINE_BUDGET);
    expect(clauseMeasure() * 3).toBe(CLAUSE_BUDGET);
  });
});

/* ------------------------------------------------------------------ settings rows */

/**
 * Every file that draws a settings row, each with its own copy of the shape.
 *
 * The duplication is real and it is not this file's to fix: `Field`, `Group` and
 * `ColourGroup` are declared separately in the three panels that open beside Settings. It
 * is exactly why all of them are measured: a paragraph that could escape the budget by
 * moving one file sideways is not a budget.
 *
 * The Settings surface's own modules are found by walking its folder rather than named,
 * which is the shape phase 2c left: `components/SettingsPanel.tsx` was one file with every
 * row in it and 2c's retirement task deleted it, and a hand-written list of the sections
 * that replaced it would be a second list to keep in step with the folder.
 *
 * Not covered, and said here rather than discovered: `title` on a Glow `Chip` and on a Glow
 * `Row` is a different prop on a different component, a tooltip on a chip against the whole
 * of a cell the column clipped, and the surfaces that pass those are not in this list.
 */
const ROW_FILES = [
  "components/ConnectionsPanel.tsx",
  "components/ThemeEditor.tsx",
  "components/Triggers.tsx",
  ...shippedSources().filter((file) => file.startsWith("surfaces/settings/")),
];

/** Every clause a settings row carries, with the row it belongs to. */
function clauses(): { file: string; at: string; label: string; prop: string; text: string }[] {
  const out: { file: string; at: string; label: string; prop: string; text: string }[] = [];
  for (const file of ROW_FILES) {
    const text = source(file);
    for (const found of text.matchAll(/\b(hint|why|refused)=/g)) {
      const start = found.index + found[0].length;
      const { expr } = attributeValue(text, start);
      // The row's own name, for the failure message and for the exemption key. Written
      // `label` on three of the four shapes and `title` on `ColourGroup`, and it always
      // precedes the clause, so the nearest one behind is the row's.
      //
      // Both forms, because the labels are catalogue keys now and the clauses are too.
      // Reading only the literal form would not fail: it would walk further back and find
      // whichever row still spelled its label out, so every exemption would be keyed to
      // the wrong row and the four assertions below would be measuring one row while
      // naming another. The two alternatives are one pattern rather than two passes so
      // "the nearest one behind" stays true of both.
      const before = [
        ...text
          .slice(0, found.index)
          .matchAll(/\b(?:label|title)=(?:"((?:[^"\\]|\\.)*)"|\{t\("([^"]+)"\)\})/g),
      ].pop();
      const label = before ? resolved(before[1] ?? before[2]!) : "(unlabelled)";
      for (const clause of spoken(expr).map(resolved)) {
        out.push({ file, at: at(file, text, start), label, prop: found[1]!, text: clause });
      }
    }
  }
  return out;
}

/**
 * The rows whose clause runs past the budget, and what each of them is carrying.
 *
 * Every entry names a **category** as well as a reason, because "it is important" is what
 * every sentence in a settings panel would say about itself. The four categories are the
 * only ones a clause can argue from, and each is a thing the honesty rule requires a
 * control to state rather than a thing the writer wanted to explain:
 *
 * - **refusal** — Tervin will not, and why. A dim control would read as "not yet".
 * - **safety** — what turning this on writes, sends, exposes, or will not do.
 * - **caveat** — what the answer on screen cannot be relied on for.
 * - **provenance** — where a list came from, when it looks like a report and is not.
 *
 * The reason is required and the category is checked against the four, which is the shape
 * `CapabilityLevel::unsupported("")` has in the Rust: the type gives the field and does
 * not check it, and a test walks every one and fails on a blank. Same here.
 *
 * Each of these six also carries its argument in a comment at its own call site, written
 * by the sweep that trimmed the rest. This list is the second copy on purpose: a reason
 * beside the string is what a reader of that file meets, and a reason here is what stops
 * the tenth arriving without one.
 */
const CATEGORIES = ["refusal", "safety", "caveat", "provenance"] as const;

const LONG_ON_PURPOSE: {
  file: string;
  label: string;
  category: (typeof CATEGORIES)[number];
  why: string;
}[] = [
  {
    file: "surfaces/settings/agents.tsx",
    label: "External control",
    category: "safety",
    why: "The longest string in the product, and it is the sentence somebody reads before ticking a box that opens a local socket. Every clause is a bound on what the socket exposes — the verbs, the read-only properties, that text put at a prompt is typed with no Return, that a --submit passes Tervin Rules, and that anything running as your user can reach it. A disclosure is not an explanation and a trim cannot take facts out of one.",
  },
  {
    file: "surfaces/settings/rules.tsx",
    label: "Clipboard writes from programs",
    category: "refusal",
    why: "Four sentences and three of them cannot be touched: that there is deliberately no Allow, the narrower answer offered instead, and the caveat that the host is whatever the shell reported through OSC 7 — so an ssh session with no integration on the far side is remembered as this machine. A blanket answer refused, and why, is a refusal's reason.",
  },
  {
    file: "surfaces/settings/agents.tsx",
    label: "MCP server",
    category: "safety",
    why: "A consent surface. What is left after its own trim is entirely bounds on what turning it on gives away: read-only, no route from a client to a shell, no command output, no file contents, no environment, and every answer recorded as an external tool rather than as you.",
  },
  {
    file: "surfaces/settings/agents.tsx",
    label: "Project knowledge over MCP",
    category: "safety",
    why: "A consent surface, the server's own second switch. Every clause bounds what turning it on gives an agent: which server it depends on, that an agent proposes and cannot approve, that no agent reads a note a person has not, what is never sent, and whose name the Ledger puts on it.",
  },
  {
    file: "surfaces/settings/agents.tsx",
    label: "Project files over MCP",
    category: "safety",
    why: "A consent surface, and the one route file contents take out of Tervin. Every clause bounds what turning it on hands an agent: the two switches it depends on, which projects, how many passages and of what age, that it is file contents going to whichever agent runs the server, what off answers, and what the Ledger keeps.",
  },
  {
    file: "surfaces/settings/hidesecrets.tsx",
    label: "Keys and passwords on screen",
    category: "caveat",
    why: "What covering is not (#981): that the program printed the value, that it is still recorded and read as before, that a pattern can miss one, and the four places it is not drawn over. Somebody who switches this on before sharing a screen needs every one of them.",
  },
  {
    file: "surfaces/settings/terminal.tsx",
    label: "Pane supervisor",
    category: "caveat",
    why: "Three invariants that the panes cannot state for themselves at the moment they matter: that Tervin never starts a daemon, that a restore is decided per pane on that pane's own evidence, and that a pane whose supervisor went is never reported as exited. The last is the one a trim takes first and the one a pane saying a build ended when it did not is the cost of losing.",
  },
  {
    file: "surfaces/settings/appearance.tsx",
    label: "Window opacity and background blur · not offered",
    category: "refusal",
    why: "Three facts and every one of them is the refusal rather than an explanation of it: what the feature needs, why this build cannot carry it, and why the easy stand-in is not offered instead. A refusal that stated only the first would read as a gap.",
  },
  {
    file: "components/Triggers.tsx",
    label: "This project's own triggers",
    category: "provenance",
    why: "These arrive with a clone from whoever wrote the repository, and the row has to say both halves: that Tervin does not write .tervin/ so they are changed there, and that they already match this project's output because matching runs nothing. What waits on the answer about that directory is the command a trigger runs.",
  },
];

/**
 * The key an exemption is written under: the file, and the label of the row in it.
 *
 * A function rather than a template at each of the four sites, because the sites have to
 * agree exactly — an exemption keyed one way and looked up another is an exemption that
 * silently covers nothing, which fails as a pass.
 */
function rowKey(file: string, label: string): string {
  return file + " " + label;
}

/**
 * The row files that carry no clause of their own, each with the reason.
 *
 * The set equality below is what makes the scan an enumeration rather than a sample, and
 * `ROW_FILES` walks the Settings folder rather than naming its members, so three modules
 * arrive in it that write no `hint`, `why` or `refused` at all. Each is named here because
 * "this file explains nothing" is a claim: a section that stops explaining its rows would
 * otherwise land in this list and be read as one that never did.
 */
const NO_CLAUSE_OF_ITS_OWN: Record<string, string> = {
  "surfaces/settings/language.tsx":
    "One row in the design's own shape: its sentence is `SettingsRow`'s description, which wraps.",
  "surfaces/settings/SettingsSurface.tsx":
    "The page: six sections and the rows the design draws, whose sentences are catalogue " +
    "keys the section table names. The older sections' rows carry their own clauses.",
  "surfaces/settings/controls.tsx":
    "The folder's row primitives. `SettingRow` is where the clause's measure is declared " +
    "and it renders whatever its caller passes; the sentences are the call sites'.",
  "surfaces/settings/bodyparts.tsx":
    "The pieces three section files share since spec 048 phase 7 (a framed list, a " +
    "labelled input, a mark, a picker); they render what their callers pass.",
  "surfaces/settings/otherterminals.tsx":
    "Buttons and tick lists under a catalogue sentence drawn as its own line; each line's note is `fromotherterminals.ts`'s.",
  "surfaces/settings/settingssets.tsx":
    "A name field and a list under a catalogue sentence drawn as its own line, not as a row's clause.",
  "surfaces/settings/hostplugins.tsx":
    "The plugin rows draw no literal clause: each row's lines are what a host listed, and each " +
    "absence is a catalogue sentence `settings.hostplugins.dom.test.tsx` holds one by one.",
  "surfaces/settings/providers.tsx":
    "Model providers draws no literal clause: each row's sentence is composed from the " +
    "host's answer by `useProviders.ts`, where `useproviders.test.ts` holds every one, and a " +
    "scan of literals would measure nothing here.",
  "surfaces/settings/acpregistry.tsx":
    "The ACP registry's list, drawn inside Add an ACP agent, whose row in agents.tsx carries the clause.",
  "surfaces/settings/sidecars.tsx":
    "Sidecars draws no literal clause: each row's sentences (its note, why it stopped, each " +
    "unmet condition, the capability) are the host's `sidecar::list`, which `sidecars.rs` holds.",
  "surfaces/settings/extensions.tsx":
    "Extensions draws no literal clause: a row's line is a count of what the extension adds or the " +
    "host's reason it is not in use, which `settings.extensions.dom.test.tsx` holds.",
  "surfaces/settings/extension-update.tsx":
    "An update draws no literal clause: every sentence is the catalogue's, and what differs is the host's " +
    "`extension_update::changes`, which `extension_update.rs` holds.",
  "surfaces/settings/extension-program.tsx":
    "An extension's program draws no literal clause: where it stands and what is not met are the host's " +
    "`extension_program::rows`, which `extension_programs.rs` holds, and the rest are catalogue sentences.",
  "surfaces/settings/extension-catalogues.tsx":
    "Catalogues draws no literal clause: why a read was stopped is the host's `extension_catalogue.rs`, " +
    "whose tests hold each, and the rest are catalogue sentences `settings.catalogues.dom.test.tsx` holds.",
  "surfaces/settings/stack.tsx":
    "The stack section draws no literal clause: its lines are what stack-graph, stack-doctor " +
    "and stack-partner check printed, and its notes are catalogue sentences " +
    "`settings.stack.dom.test.tsx` holds.",
  "surfaces/settings/changes.tsx":
    "Change history draws no literal clause: each row is a setting's name, two values and a time, " +
    "and what the list covers and leaves out are catalogue sentences.",
  "surfaces/settings/reviewers.tsx":
    "Reviewers draws no clause: each row is a name and an argv as reviewers.toml wrote them, " +
    "and the one sentence about the file is the panel's own.",
  "surfaces/settings/macos.tsx":
    "A fixed set of notification switches whose labels are the whole fact. A clause under " +
    "\"Bell\" would be the label written twice.",
};

describe("what a settings row may say beside its control", () => {
  it("reads a clause for every row, so a panel cannot go quiet by being unreadable", () => {
    const found = clauses();
    expect(
      found.length,
      "The settings-clause scan found almost nothing, which means the scan broke rather " +
        "than that the panel lost its explanations.",
    ).toBeGreaterThan(40);
    // Both directions. A file drawing a clause that is not in `ROW_FILES` is a panel the
    // budget cannot see; a file in `ROW_FILES` drawing none is either the frame around the
    // rows or a section that went quiet, and `NO_CLAUSE_OF_ITS_OWN` is where the difference
    // is written down.
    const drawing = new Set(found.map((c) => c.file));
    expect([...drawing].sort()).toEqual(
      ROW_FILES.filter((file) => !NO_CLAUSE_OF_ITS_OWN[file]).sort(),
    );
    expect(
      Object.keys(NO_CLAUSE_OF_ITS_OWN).filter((file) => !ROW_FILES.includes(file)),
      "A file is excused from carrying a clause and is not a row file any more. Delete " +
        "the entry: an exemption is only honest while it is still doing work.",
    ).toEqual([]);
    expect(
      Object.keys(NO_CLAUSE_OF_ITS_OWN).filter((file) => drawing.has(file)),
      "A file excused from carrying a clause has started carrying one. Delete the entry.",
    ).toEqual([]);
  });

  it("a_key_at_a_call_site_is_measured_as_its_sentence", () => {
    // The half of the resolution that cannot be left to the budgets. Every clause in
    // these four files is `hint={t("…")}` now, and a `resolved` that stopped resolving —
    // a renamed catalogue, a changed import, a key spelled two ways — would hand the
    // budget a twenty-character key for every row and pass, silently, for ever. So the
    // count of clauses that came back longer than what the scan found at the prop is
    // asserted directly: it is 61 on the tree this was written against, and a floor well
    // under that catches a resolver that collapsed without freezing the panel's shape.
    //
    // Asserted against `STRINGS` by lookup rather than by a count of `t(` in the source,
    // because those are two different failures: a key at a call site that is not in the
    // catalogue is a `t()` that would throw at runtime, and TypeScript already refuses
    // it. What is checked here is that this file is reading the same catalogue.
    const keys = ROW_FILES.flatMap((file) =>
      [...readFileSync(join(SRC, file), "utf8").matchAll(/\b(?:hint|why|refused)=\{t\("([^"]+)"\)\}/g)].map((m) => m[1]!),
    );
    const missing = keys.filter((key) => !(key in STRINGS));

    expect(
      missing,
      "A settings row names a catalogue key that is not in STRINGS. The budget below " +
        "would measure the key rather than the sentence and report the row as clean.",
    ).toEqual([]);
    expect(
      keys.length,
      "Almost no settings clause resolves through the catalogue any more. Either the " +
        "clauses went back to literals — which is a decision, not a slip, and this " +
        "assertion is where it gets argued — or `resolved` has stopped finding them and " +
        "every budget in this file is passing on a twenty-character key.",
    ).toBeGreaterThan(40);
  });

  it("keeps every clause inside three lines of the measure the row sets", () => {
    const exempt = new Set(LONG_ON_PURPOSE.map((e) => rowKey(e.file, e.label)));
    const offenders: string[] = [];
    for (const clause of clauses()) {
      if (clause.text.length <= CLAUSE_BUDGET) continue;
      if (exempt.has(rowKey(clause.file, clause.label))) continue;
      offenders.push(`${clause.at} (${clause.label}, ${clause.prop}) — ${clause.text.length} characters`);
    }

    expect(
      offenders,
      `A settings row's clause has grown past ${CLAUSE_BUDGET} characters. That is three ` +
        `lines of the ${clauseMeasure()}ch measure the row itself sets, and past it the ` +
        `control is no longer beside the sentence that introduces it. Cut it, or move what ` +
        `it says to the thing it is about. If the length is carrying a refusal, a bound on ` +
        `what the control writes, a caveat on what the answer means, or where a list came ` +
        `from, add it to LONG_ON_PURPOSE with its category and its reason — never as a ` +
        `bare entry, and never by raising the number.`,
    ).toEqual([]);
  });

  it("carries a category and a reason for every clause it lets past", () => {
    const blank = LONG_ON_PURPOSE.filter(
      (entry) => entry.why.trim().length === 0 || !CATEGORIES.includes(entry.category),
    ).map((entry) => `${entry.file} — ${entry.label}`);

    expect(
      blank,
      "An exemption with no reason, or with a category outside the four, is an excuse. " +
        "The four are the things the honesty rule requires a control to state; anything " +
        "else is a sentence somebody wanted to keep.",
    ).toEqual([]);
  });

  it("holds no exemption for a clause that has since been cut", () => {
    const long = new Set(
      clauses()
        .filter((clause) => clause.text.length > CLAUSE_BUDGET)
        .map((clause) => rowKey(clause.file, clause.label)),
    );

    const stale = LONG_ON_PURPOSE.filter(
      (entry) => !long.has(rowKey(entry.file, entry.label)),
    ).map((entry) => `${entry.file} — ${entry.label}`);

    expect(
      stale,
      "A row on the exemption list is inside the budget now, or its label changed. Either " +
        "way the entry has stopped describing anything: delete it. An exemption list is " +
        "only honest while every line on it is still doing work, and a list that has " +
        "outgrown its rows is the shape a blanket cap arrives in.",
    ).toEqual([]);
  });
});

/* ------------------------------------------------------------------ what may not be cut */

/**
 * The passages a budget may not reach, asserted the other way round: they have to be there.
 *
 * This is the half that makes the exemption list honest rather than convenient. A list
 * that only said "these may be long" would be a licence; this one says "these must still
 * exist", so the next sweep to come through cutting copy fails the build if it takes one.
 * It is the shape `wording.test.ts` uses for the sentences that say what a fill sends, and
 * for the same reason: the safety property has to stay stated.
 */
const NOT_TO_BE_TRIMMED: { file: string; find: RegExp; why: string }[] = [
  {
    file: "components/ApprovalSheet.tsx",
    find: /Tervin cannot undo it\. Your answer goes to the audit log/,
    why: "The fourth of the sheet's four facts — what is true afterwards. It is the one fact on the sheet that is about the decision rather than about the request, and a sheet that asked without it would be asking about a reversible thing.",
  },
  {
    file: "components/ApprovalSheet.tsx",
    find: /Whatever you choose goes to the audit log as your decision, and Settings lists any it\s+could not write\./,
    why: "The footer's first half: what a decision here is. Not a dialog that goes away — a row somebody can read afterwards. Not a Ledger row: refusing a held request writes none, and an audit write can fail.",
  },
  {
    file: "components/ApprovalSheet.tsx",
    find: /Allowing this allows this exact action and no other: a yes to/,
    why: "The footer's second half, and the thing people get wrong about a standing grant. Allowing does not widen to the program, and the sentence is answering a fear rather than describing a mechanism.",
  },
  {
    file: "components/ApprovalSheet.tsx",
    find: /Tervin did not work this out: this request is not a command line\./,
    why: "'It reaches' when nothing measured one. An absence nothing measured, said as an absence rather than rounded off to 'nothing' — which is the summary this arm exists to refuse.",
  },
  {
    file: "surfaces/specs/SpecsSurface.tsx",
    find: /The agent was told, and a refusal travels in the briefing if this work\s+moves to another runtime\./,
    why: "The Plan surface's refusal record: what follows from a refusal, said once for the group. Both halves are shown to be true rather than intended, and the Ledger is deliberately not claimed because a refusal answered at the sheet writes an audit row and no ledger run.",
  },
  {
    file: "surfaces/specs/SpecsSurface.tsx",
    find: /the runtime stopped it; Tervin only observed/,
    why: "A refusal's authority, and the one arm that must never shorten to 'stopped'. Saying it without saying by whom would present an observation as a gate.",
  },
  {
    file: "surfaces/ledger/useLedger.ts",
    find: /Tamper-evident, not signed\. Anything that can write this database can also\s+reseal every row in it\./,
    why: "The Ledger's caveat, and the one claim the surface may not make is that the ledger is proof. Two sentences because the second is what makes the first mean anything. It is the hook's since phase 2c, because the surface holds no words of its own.",
  },
  {
    file: "surfaces/settings/agents.tsx",
    find: /Deliberately absent\. A one-click way to disable every check cannot be reconciled/,
    why: "A refusal that has to read as a decision rather than as a gap. A greyed control beside bypassPermissions would say Tervin could not; this says Tervin will not. It is `settings.bypass.refused` in the catalogue now, which `spokenSource` follows from the section that names the key.",
  },
];

/**
 * The two exemptions this file names and does not check, and who checks them.
 *
 * Pointing at the owner rather than re-asserting, because a second enumeration of sixty
 * empty states would fall a member behind the first — which is the exact defect
 * `CLAUDE.md` records about the surface list. What is asserted here is that the owner is
 * still on disk, so the pointer cannot quietly dangle.
 */
const OWNED_ELSEWHERE: { file: string; why: string }[] = [
  {
    file: "components/empty.dom.test.tsx",
    why: "Empty states, which need both halves — what is absent and what to do about it — and are therefore never one sentence. That test enumerates every site in the product and fails on an unrecorded one.",
  },
  {
    file: "design/wording.test.ts",
    why: "The sentences saying that a picker types at a prompt and sends no Return with it. That test asserts each is still present, per file, after the label rewording that prompted it, and that none promises what the shell will do with the text.",
  },
];

describe("the passages a budget may not reach", () => {
  it("still carries every long passage the honesty rule requires", () => {
    const missing: string[] = [];
    for (const entry of NOT_TO_BE_TRIMMED) {
      if (entry.why.trim().length === 0) {
        missing.push(`${entry.file} — an entry with no reason beside it`);
        continue;
      }
      if (!entry.find.test(spokenSource(entry.file))) {
        missing.push(`${entry.file} — ${entry.why}`);
      }
    }

    expect(
      missing,
      "A passage that may not be shortened is gone or reworded. If it was reworded, move " +
        "the pattern; if it was cut, put it back. These are the strings a length budget " +
        "would take first and the ones the product cannot say less than — every one of " +
        "them is a fact about what Tervin will do, will not do, or could not observe.",
    ).toEqual([]);
  });

  it("points at the tests that own the two exemptions it does not check itself", () => {
    const dangling = OWNED_ELSEWHERE.filter(
      (entry) => entry.why.trim().length === 0 || !existsSync(join(SRC, entry.file)),
    ).map((entry) => entry.file);

    expect(
      dangling,
      "This file names an exemption and hands it to a test that is no longer there, which " +
        "leaves the exemption standing with nothing behind it. Either the check moved — " +
        "point at where — or it went, and the exemption has to be argued here instead.",
    ).toEqual([]);
  });
});
