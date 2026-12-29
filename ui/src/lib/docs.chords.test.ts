/**
 * Every document prints a chord the way the product prints it.
 *
 * `formatChord` pushes the modifiers in one order — ⌃, ⌥, ⇧, ⌘ — so the file explorer's
 * chord is drawn `⇧⌘E` on the reference sheet, in the palette, in the hint bar and in
 * Settings, and is drawn that way nowhere else in the product because there is nowhere
 * else. Twenty-three chords in the documentation were written the other way round. A
 * reader holding down ⌘ and ⇧ gets the same overlay either way, so nothing breaks; what
 * goes wrong is smaller and worse. The authoritative design document publishes a
 * keyboard table in a notation the interface does not use, and on 2026-08-19 a *new* row
 * was added to it in that notation, copied from the rows above.
 *
 * **Why nothing caught it, which is the half worth reading.** `docs/DESIGN.md`'s table
 * has been machine-checked since spec 20: `design-doc.test.ts` resolves every chord in
 * it to a binding and fails when one dispatches nothing. It reads the chord through an
 * `asChord` that strips ⌃, ⌥, ⇧ and ⌘ in a fixed order *regardless of the order they
 * were written in* — which it must, because it is answering "does this chord exist" and
 * `mod+shift+p` and `shift+mod+p` are one chord. So the guard normalises away the one
 * thing that is wrong. A check that parses a chord cannot catch its spelling, and every
 * document but `README.md` had no check at all.
 *
 * So the rules below compare the printed string against `formatChord`'s own output for
 * the same chord, through `doc-chords.ts`, which `docs.readme.test.ts` now reads too:
 * the README's own rule is the one implementation aimed at one file, not a second copy
 * of these.
 *
 * **What this cannot check.** Whether the chord is the *right* one for what the sentence
 * says it does. `⌘K` for "Command palette" and `⌘K` for "Clear terminal" are both real
 * bindings and the words around them are prose. `design-doc.test.ts` holds that claim
 * for the one table written in a shape a machine can read; everywhere else it is review's
 * job, and this file's failure messages say which of the two questions they answered.
 *
 * It lives under `ui/` because that is vitest's root, not because it is about the UI —
 * the same reason `docs.references.test.ts` beside it reads every Markdown file in the
 * repository.
 */

import { describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { asTheProductPrints, boundChords, chordsPrinted } from "./doc-chords";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");

/**
 * The survey of this very defect, skipped by name.
 *
 * `docs/v1/research/docs-drift.md`'s D-24 tabulates the reversed spelling beside the
 * shipped one, twenty-three rows of it. A survey of a spelling defect necessarily
 * contains the wrong spelling, so scanning it would report the finding as the defect and
 * the only way to a green run would be to falsify the record. Named here rather than
 * matched by a directory rule, because `docs/v1/research/competitive-review.md` beside it
 * is ordinary prose and is scanned.
 */
const NOT_SCANNED = ["docs/v1/research/docs-drift.md"];

/**
 * Two directories of documents about what is not built yet, skipped as directories.
 *
 * `docs/superpowers/` holds specifications, and a specification's whole purpose is to
 * name the chord it asks to be bound before the binding exists: the v3 specification puts
 * five surfaces on ⌘6 to ⌘0 and two on ⇧⌘8 and ⇧⌘9, and the commit that binds them is
 * the one that would turn this scan green, which is backwards. `docs/research/` holds
 * notes that quote other products' bindings by design. Neither is a document a user of
 * the shipped product reads for what to press, which is the claim this file holds.
 */
const NOT_SHIPPED_DOCUMENTS = ["docs/superpowers/", "docs/research/"];

/**
 * Every document the product ships, as repository-relative paths.
 *
 * `docs/` in full — including `docs/v1/specs/`, where two specifications wrote Tervin's
 * own chords backwards — plus the Markdown at the repository root, which is where
 * `CHANGELOG.md` lives and where four more of D-24's twenty-three were. Deliberately not
 * `.github/`, `.claude/`, `packaging/` or the test fixtures: those are machinery rather
 * than documents, and a fixture is supposed to contain whatever it is a fixture of.
 */
function documents(): string[] {
  const walk = (dir: string): string[] =>
    readdirSync(join(REPO, dir), { withFileTypes: true }).flatMap((entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return walk(path);
      return entry.name.endsWith(".md") ? [path] : [];
    });

  const root = readdirSync(REPO, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => entry.name);

  return [...root, ...walk("docs")]
    .filter((path) => !NOT_SCANNED.includes(path))
    .filter((path) => !NOT_SHIPPED_DOCUMENTS.some((dir) => path.startsWith(dir)))
    .sort();
}

/**
 * A chord a document prints that is deliberately not one of Tervin's, with the reason.
 *
 * Keyed by file and then by the chord *as that file spells it*, because a blanket
 * exemption is how a guard gets loosened until it catches nothing. `⌘P` excused
 * everywhere would excuse a sentence telling a Tervin user to press ⌘P for the palette,
 * which is ⌘K; excused in the two files that quote another product, it excuses only what
 * was argued for. The pair also has to still be there — the rule below removes an entry
 * that has stopped applying, so a stale excuse cannot sit here waiting to cover the next
 * defect.
 *
 * Three kinds appear, and the reason says which: a chord belonging to another program, a
 * chord belonging to macOS or to the shell, and a chord a *user* binds — which is not a
 * default and must not be, or the box that tests overrides would be testing a default.
 */
const NOT_TERVINS: Record<string, Record<string, string>> = {
  "CHANGELOG.md": {
    "⌘←":
      "readline's line-start. The entry names it as the reason the reorder chords " +
      "carry ⌥, which is the same reason `keymap.ts` gives for leaving it to the shell.",
    "⌘→": "readline's line-end, the other half of that sentence.",
    "⌘Q": "Quit in the browser preview's own menu, a separate process macOS answers it in.",
    "⌘L": "the way back to Tervin in the menu of a page in a pane, the same separate process.",
  },
  "SECURITY.md": {
    "⌘Q": "the preview's Quit again, in the sentence saying a page may keep the key.",
  },
};

/**
 * A chord that *is* Tervin's, is spelled Tervin's way, and reaches no handler — printed
 * by a document whose subject is that fact.
 *
 * Separate from `NOT_TERVINS` rather than folded into it, and the difference is not
 * bookkeeping. An entry there turns off both rules below, which is right for a chord
 * belonging to Ghostty or to macOS: the product has no opinion on how those are spelled.
 * These four are the product's own, so their spelling is still checked, and only the
 * question "does pressing it do anything" is answered here — with the answer no, said on
 * purpose.
 *
 * The passage has to be *about* the absence. `docs/DESIGN.md`'s is: it records that two
 * rows left the shortcut table in spec 20.15 because `ACTION_STATUS` says nothing
 * dispatches them, which is a document doing the honesty rule rather than breaking it.
 * A sentence telling a reader to press one of these belongs in neither table.
 */
const NOTHING_DISPATCHES_IT: Record<string, Record<string, string>> = {
  "CHANGELOG.md": {
    "⇧⌘U":
      "the 1.0.0 entry announcing the Unicode picker's arrival, which spec 12 has this " +
      "phase remove along with `unicode-table.ts`. The line is a record of what 1.0.0 " +
      "shipped, not an instruction to press anything now that the picker is gone, and " +
      "the chord has to stay in the sentence for the record to say which feature the " +
      "release added.",
    "⌘7":
      "the 1.0.0 entry listing the seven surfaces that release shipped on ⌘1 to ⌘7. Spec " +
      "048 phase 2 left four places on ⌘1 to ⌘4 and unbound the rest; the entry is the " +
      "record of what was bound then.",
  },
  "ROADMAP.md": {
    "⌘5":
      "a quotation of the redesign prototype's own dock, `plan ⌘5`, made to correct a " +
      "misreading of it. It is a record of what a mock-up drew, and spec 048 phase 2 " +
      "unbound ⌘5 to ⌘0.",
    "⌘6": "`tasks ⌘6` in the same quotation.",
    "⌘7": "`debug ⌘7` in the same quotation.",
    "⌘8":
      "the dated record that the Ledger surface was built on ⌘8 and that History stayed " +
      "there. Neither is a surface chord since spec 048 phase 2, where the Ledger became " +
      "a view of History and History went under More with no default chord.",
  },
  "docs/specs/UI-UX-2026-08.md": {
    "⇧⌘N":
      "the dated finding that ⇧⌘N, labelled New tab, made a pane. Fixed then, and unbound by " +
      "spec 051, which put New tab on ⌘T; the passage is the record of the defect.",
    "⌘6":
      "an implementation spec dated 2026-08-29 recording that ⌘6 was a hole in the run " +
      "and offering two ways to close it. Phase 2b bound it to Overview and spec 048 " +
      "phase 2 unbound it again with the surface; the passage is the record of the " +
      "question, not an instruction to press the key.",
    "⌘7": "the renumbering that passage offered as its second option, `⌘6` and `⌘7`.",
  },
  "docs/DESIGN.md": {
    "⇧⌘A":
      "named as a row that was *removed* from the shortcut table, and later from the " +
      "keymap, because nothing dispatched `agent.approve`. The paragraph is the record of " +
      "the removal; the chord has to appear in it for the record to say which row went.",
    "⇧⇥": "the other removed row, `agent.mode`, in the same sentence.",
    "⌘5":
      "named as the first of the eight surface chords spec 048 phase 2 unbound, in the " +
      "paragraph that records which chords left the table and what each opened. The " +
      "range has to be printed for the record to say which keys now reach the pane.",
    "⌘0":
      "the end of that range, and the chord Reset font size was on before the Ledger " +
      "took it, in the same paragraph.",
    "⇧⌘8": "History's chord until that phase, in the same sentence.",
    "⇧⌘9": "Debug's chord until that phase, in the same sentence.",
  },
  // The `ROADMAP.md` and `docs/specs/UI-UX-2026-08.md` entries above are back for the
  // reason they once left. Both stood here for ⌘6 while it was unbound, and went when
  // phase 2b bound it to Overview; spec 048 phase 2 removed Overview and unbound ⌘5 to
  // ⌘0, so the same dated passages print dead chords again and are excused as the records
  // they are.
};

describe("the chords the documentation prints", () => {
  /**
   * Every chord every document prints, with its file, read once.
   *
   * The platform stub is what makes `formatChord` answer in the notation the documents
   * are written in. macOS is the only platform this project claims, so it is the only
   * notation a document has to be right about.
   */
  const scanned = (() => {
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    const rows = documents().flatMap((file) =>
      chordsPrinted(readFileSync(join(REPO, file), "utf8")).map((printed) => ({
        file,
        ...printed,
      })),
    );
    const bound = boundChords();
    const product = new Map(rows.map((row) => [row.chord, asTheProductPrints(row.chord)]));
    vi.unstubAllGlobals();
    return { rows, bound, product };
  })();

  /** Whether this file is allowed to print this chord without it being Tervin's. */
  function excused(file: string, chord: string): boolean {
    return NOT_TERVINS[file]?.[chord] !== undefined;
  }

  /** Whether this file is allowed to print this chord knowing nothing answers it. */
  function excusedDead(file: string, chord: string): boolean {
    return excused(file, chord) || NOTHING_DISPATCHES_IT[file]?.[chord] !== undefined;
  }

  it("spells_every_chord_the_way_formatChord_spells_it", () => {
    const misspelled = scanned.rows
      .filter((row) => !excused(row.file, row.chord))
      .filter((row) => scanned.product.get(row.chord) !== row.chord)
      .map(
        (row) =>
          `${row.file}:${row.line} — ${row.chord}, which the product prints ` +
          `${scanned.product.get(row.chord)}`,
      );

    expect(
      [...new Set(misspelled)],
      `A document spells a chord in an order the interface never draws. Nobody presses ` +
        `the wrong keys because of it — the modifiers are the same modifiers — but the ` +
        `document has stopped being a picture of the product, and a reader comparing ` +
        `the two finds a chord that appears on screen in neither the reference sheet ` +
        `nor the palette in the form the page gave them. Fix the prose: ` +
        `\`ui/src/lib/keymap.ts\`'s order is ⌃, ⌥, ⇧, ⌘ and it is Apple's.`,
    ).toEqual([]);
  });

  it("prints_no_chord_that_names_a_binding_the_product_does_not_have", () => {
    const dead = scanned.rows
      .filter((row) => !excusedDead(row.file, row.chord))
      .filter((row) => !scanned.bound.has(scanned.product.get(row.chord)!))
      .map((row) => `${row.file}:${row.line} — ${row.chord}`);

    expect(
      [...new Set(dead)],
      `A document tells a reader to press a chord nothing answers. This is the more ` +
        `serious of the two failures here and it is not a spelling problem: the keys do ` +
        `nothing, which is indistinguishable from a feature that is missing. Being in ` +
        `DEFAULT_BINDINGS is not enough — four defaults are \`where: "none"\` and reach ` +
        `no handler, which is why \`boundChords\` leaves them out. So either the prose is ` +
        `wrong, or the chord belongs to macOS, to the shell or to another product — say ` +
        `so in NOT_TERVINS, per file, with the reason — or the passage is *about* a ` +
        `Tervin chord that does nothing, which is NOTHING_DISPATCHES_IT.`,
    ).toEqual([]);
  });

  it("excuses_no_chord_that_is_no_longer_printed_where_it_was_excused", () => {
    // Without this the table only ever grows, and an entry whose sentence was rewritten
    // years ago sits here excusing the chord for whatever is written next. An excuse is
    // an argument about one passage; when the passage goes, so does the argument.
    const printed = new Set(scanned.rows.map((row) => `${row.file} ${row.chord}`));
    // Both tables, because both are excuses and both rot the same way.
    const stale = [NOT_TERVINS, NOTHING_DISPATCHES_IT].flatMap((table) =>
      Object.entries(table).flatMap(([file, chords]) =>
        Object.keys(chords)
          .filter((chord) => !printed.has(`${file} ${chord}`))
          .map((chord) => `${file} no longer prints ${chord}`),
      ),
    );

    expect(
      stale,
      `An excuse table covers a chord a document has stopped printing. Delete the entry: ` +
        `the reason beside it argued about a passage that is not there any more, and ` +
        `what it covers now is whatever gets written next.`,
    ).toEqual([]);
  });

  it("reads_enough_documents_that_an_empty_scan_cannot_pass_as_a_clean_one", () => {
    // Three assertions above compare lists, and two empty lists agree. A renamed
    // directory or a regex that stopped matching would report a clean bill of health for
    // a scan that read nothing, which is the failure mode a coverage floor exists for.
    // The floors are well under what the tree holds, so they bound a broken scan rather
    // than pinning how many chords the documentation is allowed to print.
    // The floors moved with the tree, not with an opinion: the specifications, the
    // research and the two long checklists are no longer in the repository, and most of
    // the chords the documentation printed were in them. What a floor still has to do is
    // fail on a scan that read nothing.
    const files = documents();
    expect(files.length).toBeGreaterThanOrEqual(10);
    expect(scanned.rows.length).toBeGreaterThanOrEqual(40);

    // One per shape the walk has to reach: the repository root and `docs/` itself. The
    // third — a directory two levels down, where two specifications wrote Tervin's own
    // chords backwards and where nothing was looking — has no example left to name.
    expect(files).toContain("README.md");
    expect(files).toContain("docs/DESIGN.md");

    // And the documents with the most chords in them are actually being read, which a
    // file list alone does not prove: `documents()` could return them while the scan
    // returned nothing for each.
    for (const file of ["README.md", "docs/DESIGN.md"]) {
      expect(
        scanned.rows.filter((row) => row.file === file).length,
        `the scan found no chords at all in ${file}`,
      ).toBeGreaterThan(0);
    }
  });
});
