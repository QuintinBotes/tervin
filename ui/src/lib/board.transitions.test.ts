/**
 * The transition table is one table, and this is what stops the two copies drifting.
 *
 * `crates/tervin-work/src/status.rs` is the original and `ui/src/lib/board.ts` is the
 * copy, for the reason that module's header gives: a drag has to know which columns will
 * take the card under the pointer while the pointer is still moving, and asking the host
 * is a round trip per frame. So the data exists twice, and the whole of the argument for
 * that is that a test reads both.
 *
 * **Three things can drift, not one.** The edges are the obvious one; the other two were
 * found on the Rust side by crossing them, and each is here because it is the same shape
 * of defect one level up:
 *
 * 1. the transition edges,
 * 2. each column's title, the statuses it draws, and its single drop status per R4,
 * 3. `REFUSED_DROPS`, the complete set of drops the board offers and refuses.
 *
 * The third is what `the_drops_a_board_refuses_are_pinned_with_the_reason_for_each` holds
 * on the Rust side, and it is the one with a history: `COLUMNS` offered a drop the
 * transition table forbade and nothing bound the two, which is how R3's third edge was
 * found. The interface is the next place that pair can disagree, and this file is the
 * binding.
 *
 * **The Rust is read as text and the TypeScript is imported as code.** Parsing both would
 * be two scanners that can each be wrong in the same way; importing the module means the
 * values compared are the values the product actually uses, including anything a later
 * edit derives rather than writes out. Every scan below is guarded: a regex that stopped
 * matching would otherwise make each comparison trivially true and report success while
 * reading nothing, which is exactly the failure this file exists to prevent one level
 * down.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  COLUMNS,
  REFUSED_DROPS,
  TASK_STATUSES,
  TASK_STATUS_TRANSITIONS,
  canTransition,
  columnFor,
  dropTargets,
  isTerminal,
  legalTargets,
  type TaskStatus,
} from "./board";

const LIB = new URL("./", import.meta.url).pathname;
const STATUS_RS = join(LIB, "..", "..", "..", "crates", "tervin-work", "src", "status.rs");

/** `status.rs` exactly as it is on disk. */
function raw(): string {
  return readFileSync(STATUS_RS, "utf8");
}

/**
 * Rust with its comments removed, so a comment can never look like data.
 *
 * **A character walk rather than two regexes, and a review is why.** The first version of
 * this stripped `//` only, and a target commented out as `/* TaskStatus::Ready, *\/` was
 * still read as an edge: the Rust table lost the move, the mirror kept it, and all eight
 * comparisons passed. That is the one failure this file exists to prevent, arriving
 * through the one door the guards do not cover, so it has a regression of its own below.
 *
 * Three things the walk has to get right and a regex cannot:
 *
 * - **Block comments nest in Rust.** `/* /* *\/ *\/` is one comment, and a non-greedy
 *   match ends it at the first `*\/` and leaves the rest of it looking like code. Depth
 *   counted.
 * - **A `//` inside a block comment is not a line comment**, and a `/*` inside a line
 *   comment does not open one.
 * - **A comment marker inside a string literal is text.** Every reason in `REFUSED_DROPS`
 *   is a string, and stripping one would change what this compares.
 *
 * - **A raw string is a string.** `r"…"` and `r##"…"##` take no escapes and end only at a
 *   quote followed by the same number of hashes, and a review planted a complete decoy
 *   table inside one to see whether it could stand in for the real constant. It cannot, and
 *   the case below pins that.
 */
function stripped(text: string): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const two = text.slice(i, i + 2);
    if (two === "//") {
      while (i < text.length && text[i] !== "\n") i += 1;
      continue;
    }
    if (two === "/*") {
      let depth = 0;
      while (i < text.length) {
        const pair = text.slice(i, i + 2);
        if (pair === "/*") {
          depth += 1;
          i += 2;
        } else if (pair === "*/") {
          depth -= 1;
          i += 2;
          if (depth === 0) break;
        } else {
          i += 1;
        }
      }
      continue;
    }
    // A raw string: `r`, some number of hashes, a quote. It ends at a quote followed by
    // the same number of hashes, and nothing inside it escapes anything.
    const rawOpen = /^r(#*)"/.exec(text.slice(i, i + 34));
    if (rawOpen) {
      const close = `"${rawOpen[1]!}`;
      const end = text.indexOf(close, i + rawOpen[0].length);
      i = end < 0 ? text.length : end + close.length;
      continue;
    }
    if (text[i] === '"') {
      out += text[i];
      i += 1;
      while (i < text.length) {
        if (text[i] === "\\") {
          out += text.slice(i, i + 2);
          i += 2;
          continue;
        }
        out += text[i];
        i += 1;
        if (text[i - 1] === '"') break;
      }
      continue;
    }
    out += text[i];
    i += 1;
  }
  return out;
}

/** `status.rs` with its comments removed. */
function source(): string {
  return stripped(raw());
}

/**
 * The body of `pub const NAME: … = &[ … ];`, from the opening `&[` to the `];` that
 * closes it.
 *
 * Depth-counted rather than matched with a lazy regex, because every one of these consts
 * holds nested `&[ … ]` and a non-greedy `\]` closes on the first inner one.
 *
 * Found from the `=` rather than from the name, which is the whole of the difference
 * between reading the value and reading the type: every one of these is annotated
 * `&[(TaskStatus, …)]`, so the first `&[` after the name is the type's.
 */
function constBody(text: string, name: string): string {
  const at = text.indexOf(`pub const ${name}`);
  if (at < 0) return "";
  const assign = text.indexOf("= &[", at);
  if (assign < 0) return "";
  const open = assign + 2;
  let depth = 0;
  for (let i = open + 1; i < text.length; i += 1) {
    if (text[i] === "[") depth += 1;
    else if (text[i] === "]") {
      depth -= 1;
      if (depth === 0) return text.slice(open + 2, i);
    }
  }
  return "";
}

/**
 * Split a const body into its top-level entries.
 *
 * Depth again, and both bracket kinds: a `Column { … }` entry and a `( … )` tuple entry
 * are both one entry, and a comma inside either is not a separator.
 */
function entries(body: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < body.length; i += 1) {
    const c = body[i]!;
    if (c === "(" || c === "[" || c === "{") depth += 1;
    else if (c === ")" || c === "]" || c === "}") depth -= 1;
    else if (c === "," && depth === 0) {
      const piece = body.slice(start, i).trim();
      if (piece) out.push(piece);
      start = i + 1;
    }
  }
  const last = body.slice(start).trim();
  if (last) out.push(last);
  return out;
}

/**
 * `TaskStatus::ReadyForAgent` to `ready_for_agent`, read out of `as_str` rather than
 * converted.
 *
 * The mapping is stated in Rust and this reads the statement, so a variant renamed without
 * its word moving is caught here rather than silently translated into the word this file
 * would have guessed.
 */
function wireWords(text: string): Map<string, TaskStatus> {
  const arm = /TaskStatus::(\w+)\s*=>\s*"([a-z_]+)"/g;
  const found = new Map<string, TaskStatus>();
  for (const m of text.matchAll(arm)) found.set(m[1]!, m[2]! as TaskStatus);
  return found;
}

/**
 * The transition table as `status.rs` states it, keyed by wire word.
 *
 * Takes the *raw* source and strips it here rather than taking stripped text, so the
 * mutation regression below can hand it a mutated file and exercise the stripper as well
 * as the parser.
 */
function rustEdges(text: string): Map<TaskStatus, TaskStatus[]> {
  const clean = stripped(text);
  const words = wireWords(clean);
  const rust = new Map<TaskStatus, TaskStatus[]>();
  for (const entry of entries(constBody(clean, "TASK_STATUS_TRANSITIONS"))) {
    const variants = [...entry.matchAll(/TaskStatus::(\w+)/g)].map((m) => {
      const word = words.get(m[1]!);
      expect(word, `${m[1]} has no word in as_str`).toBeDefined();
      return word!;
    });
    const [src, ...targets] = variants;
    expect(src, `an entry of TASK_STATUS_TRANSITIONS named no status: ${entry}`).toBeDefined();
    rust.set(src!, targets);
  }
  return rust;
}

/**
 * Every edge the two tables disagree about, as sentences.
 *
 * The comparison the first test makes, pulled out so the mutation regression can ask it of
 * a source file it has changed. Empty means the two tables agree.
 */
function edgeDisagreements(text: string): string[] {
  const rust = rustEdges(text);
  const out: string[] = [];
  for (const src of TASK_STATUSES) {
    for (const dst of TASK_STATUSES) {
      const inRust = src === dst || (rust.get(src) ?? []).includes(dst);
      if (canTransition(src, dst) !== inRust) out.push(`${src} to ${dst}`);
    }
  }
  return out;
}

/**
 * `ColumnId::InProgress` to `in_progress`.
 *
 * Converted rather than read, because `ColumnId` states its mapping as
 * `#[serde(rename_all = "snake_case")]` rather than as a table, and this is that
 * attribute's own rule. It is not a second source of truth: the test below runs the same
 * conversion over every `TaskStatus` variant and checks it reproduces the word `as_str`
 * gives, so a converter that is wrong fails there rather than translating quietly here.
 */
function snakeFromVariant(variant: string): string {
  return variant.replace(/(?<!^)([A-Z])/g, "_$1").toLowerCase();
}

describe("the board's transition table, read from both sides", () => {
  it("a_broken_scan_of_the_rust_cannot_report_success", () => {
    const text = source();
    expect(text.length, `${STATUS_RS} is empty or unreadable`).toBeGreaterThan(1000);
    expect(
      wireWords(text).size,
      "the as_str scan found no status words, so every comparison below is vacuous",
    ).toBe(8);
    for (const name of ["TASK_STATUS_TRANSITIONS", "COLUMNS", "REFUSED_DROPS"]) {
      expect(constBody(text, name).length, `the scan of ${name} found nothing`).toBeGreaterThan(
        40,
      );
    }
    expect(entries(constBody(text, "TASK_STATUS_TRANSITIONS")).length).toBe(8);
    expect(entries(constBody(text, "COLUMNS")).length).toBe(3);
    // Both comment forms are gone, which is what makes a token in either of them
    // invisible to the parser. A `//` or a `/*` surviving here is a comment the stripper
    // walked past.
    expect(text).not.toContain("//");
    expect(text).not.toContain("/*");
  });

  it("the_snake_case_converter_agrees_with_the_words_rust_writes_out", () => {
    // The converter is used for `ColumnId`, whose mapping is a serde attribute rather
    // than a table. `TaskStatus` states both, so it is where the converter is checked.
    const words = wireWords(source());
    expect(words.size).toBe(8);
    for (const [variant, word] of words) {
      expect(snakeFromVariant(variant), `${variant} converts wrongly`).toBe(word);
    }
  });

  it("every_status_rust_knows_is_a_status_the_interface_knows", () => {
    const words = [...wireWords(source()).values()];
    expect([...TASK_STATUSES].sort()).toEqual([...words].sort());
    // And in the same order, because both sides call it "the order Forge writes them" and
    // a column reads its statuses in it.
    expect([...TASK_STATUSES]).toEqual(words);
  });

  it("every_edge_in_one_table_is_an_edge_in_the_other", () => {
    const rust = rustEdges(raw());

    expect(rust.size, "the Rust table was not read").toBe(8);

    // Set equality per row and then the rows themselves, so a failure says which status
    // and which direction rather than printing two tables.
    for (const [src, targets] of rust) {
      expect(
        [...legalTargets(src)].sort(),
        `the row for ${src} differs. Rust allows ${targets.join(", ")}; ` +
          `ui/src/lib/board.ts allows ${legalTargets(src).join(", ")}.`,
      ).toEqual([...targets].sort());
    }
    expect(Object.keys(TASK_STATUS_TRANSITIONS).sort()).toEqual([...rust.keys()].sort());

    // The other direction, stated as the pair that matters: every one of the 64 ordered
    // pairs answers the same way on both sides. A row present in one table and absent
    // from the other is caught above; this catches a row that exists on both and is a
    // superset on one.
    for (const src of TASK_STATUSES) {
      for (const dst of TASK_STATUSES) {
        const inRust = src === dst || (rust.get(src) ?? []).includes(dst);
        expect(canTransition(src, dst), `${src} to ${dst} disagrees`).toBe(inRust);
      }
    }
  });

  it("an_edge_removed_by_deletion_by_a_line_comment_or_by_a_block_comment_is_seen_as_removed", () => {
    // **The guarantee, and it is this test rather than the scanner.** The comparison above
    // is only worth what the scanner is worth, and a scanner that silently degrades reads
    // exactly like two tables that agree. The first version of this file stripped `//` and
    // not `/* */`, so a review commented one target out and the Rust table lost an edge
    // while all eight comparisons passed.
    //
    // So the removal is made three ways, against the real file, and each has to be seen.
    // The fourth is the nesting case: Rust block comments nest, so `/* /* *\/ *\/` is one
    // comment and a non-greedy match would end it early and leave the token visible.
    const text = raw();
    const body = constBody(text, "TASK_STATUS_TRANSITIONS");
    const at = text.indexOf(body);
    expect(at, "the transition table was not found in the raw source").toBeGreaterThan(-1);

    // `in_review` to `ready_for_agent` is R3's first added edge and it is written once.
    const target = "TaskStatus::ReadyForAgent,";
    const within = body.lastIndexOf(target);
    expect(within, `${target} is no longer in the table`).toBeGreaterThan(-1);
    const start = at + within;
    const rest = text.slice(start + target.length);

    const removals: [string, string][] = [
      ["deleted outright", ""],
      ["commented out with a line comment", `// ${target}`],
      ["commented out with a block comment", `/* ${target} */`],
      ["commented out with a nested block comment", `/* /* */ ${target} */`],
    ];

    // The unmutated file first, so a comparison that had stopped comparing would fail
    // here instead of passing every case below for the wrong reason.
    expect(edgeDisagreements(text), "the two tables disagree before any mutation").toEqual([]);

    for (const [how, replacement] of removals) {
      const mutated = text.slice(0, start) + replacement + rest;
      expect(
        mutated.length,
        `the ${how} mutation changed nothing`,
      ).not.toBe(text.length);
      expect(
        edgeDisagreements(mutated),
        `an edge ${how} was not seen as removed. The scanner read the Rust table as still ` +
          `carrying it, which is the failure this file exists to prevent.`,
      ).not.toEqual([]);
    }
  });

  it("a_table_that_is_not_the_table_cannot_stand_in_for_it", () => {
    // **A decoy, and the one place it could hide.** A review asked whether a complete
    // eight-row copy of the transition table, planted inside a raw string immediately
    // before the real constant, could be read as the real one while an edge was removed
    // from the real `in_review` row. Raw strings take no escapes and end only at a quote
    // followed by the same number of hashes, so a stripper that did not lex them left the
    // decoy looking like code, and `constBody` takes the first match.
    //
    // **Against the stripper as it was, this construction hid the removal**, which is
    // worth writing down because the argument that a decoy cannot matter is only true of
    // some decoys: the regression above mutates the real file and demands the comparison
    // notice, and a decoy that makes the comparison read a *different* table defeats it
    // exactly as it defeats the comparison. So the answer is not "the regression bites
    // anyway", it is that a raw string is now lexed like every other string and the decoy
    // is not there to be read at all. Both halves are asserted: the decoy alone changes
    // nothing, and the decoy plus a removal is still a removal.
    const text = raw();
    const at = text.indexOf("pub const TASK_STATUS_TRANSITIONS");
    expect(at, "the transition table was not found in the raw source").toBeGreaterThan(-1);

    // A complete and internally consistent copy, so nothing but its position marks it out.
    const decoyTable = [
      "pub const TASK_STATUS_TRANSITIONS: &[(TaskStatus, &[TaskStatus])] = &[",
      "    (TaskStatus::Backlog, &[TaskStatus::Ready, TaskStatus::ReadyForAgent,",
      "        TaskStatus::Blocked, TaskStatus::Cancelled, TaskStatus::InProgress]),",
      "    (TaskStatus::Ready, &[TaskStatus::ReadyForAgent, TaskStatus::InProgress,",
      "        TaskStatus::Backlog, TaskStatus::Blocked, TaskStatus::Cancelled]),",
      "    (TaskStatus::ReadyForAgent, &[TaskStatus::InProgress, TaskStatus::Ready,",
      "        TaskStatus::Blocked, TaskStatus::Cancelled]),",
      "    (TaskStatus::InProgress, &[TaskStatus::InReview, TaskStatus::Blocked,",
      "        TaskStatus::Ready, TaskStatus::Done, TaskStatus::Cancelled,",
      "        TaskStatus::ReadyForAgent]),",
      "    (TaskStatus::InReview, &[TaskStatus::Done, TaskStatus::InProgress,",
      "        TaskStatus::Blocked, TaskStatus::Cancelled, TaskStatus::ReadyForAgent]),",
      "    (TaskStatus::Blocked, &[TaskStatus::Ready, TaskStatus::ReadyForAgent,",
      "        TaskStatus::InProgress, TaskStatus::Backlog, TaskStatus::Cancelled]),",
      "    (TaskStatus::Done, &[TaskStatus::InProgress]),",
      "    (TaskStatus::Cancelled, &[TaskStatus::Backlog]),",
      "];",
    ].join("\n");
    const decoy = `const DECOY: &str = r##"\n${decoyTable}\n"##;\n`;

    // **The decoy has to be able to pose the question, and the two checks below are what
    // say it still can.** A decoy of the wrong size is caught by
    // `a_broken_scan_of_the_rust_cannot_report_success` on the row count, and one whose
    // edges have drifted is caught by the comparison on its own content; either way the
    // suite goes red for a reason that has nothing to do with redirection, this test goes
    // on passing, and it has quietly stopped exercising the thing it is named for. That is
    // not hypothetical: a review reported this defence holding against a decoy that parsed
    // to *nine* rows, read "three tests failed" as the defence working, and never saw that
    // the message said `expected 9 to be 8`.
    //
    // Read as though it were the table: the file's own `as_str` block is appended because
    // a fragment states nowhere which variant means which wire word, and `constBody` takes
    // the first match, which is the decoy's.
    const asIfItWereTheTable = `${decoyTable}\n${text}`;
    const decoyRows = entries(
      constBody(stripped(asIfItWereTheTable), "TASK_STATUS_TRANSITIONS"),
    );
    expect(
      decoyRows.length,
      `The decoy written above parses to ${decoyRows.length} rows and the real table has ` +
        `${TASK_STATUSES.length}. It has to be the same size to be a decoy at all: a table ` +
        `of the wrong size is caught by a_broken_scan_of_the_rust_cannot_report_success on ` +
        `the row count, so this test would keep passing while testing nothing it is named ` +
        `for. Fix the decoy above, not this assertion.`,
    ).toBe(TASK_STATUSES.length);

    const drifted = edgeDisagreements(asIfItWereTheTable);
    expect(
      drifted,
      `The decoy written above is no longer a faithful copy of the real table: read as the ` +
        `table it disagrees about ${drifted.join(", ") || "nothing"}. A copy the comparison ` +
        `would reject on its own content is not testing whether it can be read *instead of* ` +
        `the table, which is what this test is named for. Either an edge was changed in the ` +
        `decoy, or the real table gained or lost one and the decoy was not moved with it. ` +
        `Fix the decoy above, not this assertion.`,
    ).toEqual([]);

    // The decoy alone changes nothing: the real table is still the table.
    const planted = text.slice(0, at) + decoy + text.slice(at);
    expect(
      edgeDisagreements(planted),
      "a decoy inside a raw string was read as the transition table",
    ).toEqual([]);

    // And with an edge removed from the *real* `in_review` row, the removal is still seen
    // even though a complete and correct copy of the table is sitting in front of it.
    const body = constBody(text, "TASK_STATUS_TRANSITIONS");
    const target = "TaskStatus::ReadyForAgent,";
    const within = body.lastIndexOf(target);
    expect(within, `${target} is no longer in the table`).toBeGreaterThan(-1);
    const start = text.indexOf(body) + within;
    const removed = text.slice(0, start) + text.slice(start + target.length);
    const both = removed.slice(0, at) + decoy + removed.slice(at);
    expect(
      edgeDisagreements(both),
      "a decoy hid an edge removed from the real table, which is the whole of what a " +
        "decoy would be for",
    ).not.toEqual([]);
  });

  it("every_column_draws_the_same_statuses_and_accepts_the_same_single_drop", () => {
    // Ruling R4. The drop status is the half a mirror gets wrong quietly: a column that
    // drew the right statuses and dropped into a different one would look correct until a
    // card landed somewhere nobody chose.
    const text = source();
    const words = wireWords(text);
    const rust = entries(constBody(text, "COLUMNS")).map((entry) => {
      const id = /id:\s*ColumnId::(\w+)/.exec(entry);
      const title = /title:\s*"([^"]*)"/.exec(entry);
      const statuses = /statuses:\s*&\[([^\]]*)\]/.exec(entry);
      const drop = /drop_status:\s*TaskStatus::(\w+)/.exec(entry);
      expect(id, `a Column entry named no id: ${entry}`).not.toBeNull();
      expect(title, `a Column entry named no title: ${entry}`).not.toBeNull();
      expect(statuses, `a Column entry named no statuses: ${entry}`).not.toBeNull();
      expect(drop, `a Column entry named no drop_status: ${entry}`).not.toBeNull();
      return {
        id: snakeFromVariant(id![1]!),
        title: title![1]!,
        statuses: [...statuses![1]!.matchAll(/TaskStatus::(\w+)/g)].map(
          (m) => words.get(m[1]!)!,
        ),
        dropStatus: words.get(drop![1]!)!,
      };
    });

    expect(rust.length, "the Rust columns were not read").toBe(3);
    expect(COLUMNS.map((column) => ({ ...column, statuses: [...column.statuses] }))).toEqual(
      rust,
    );

    // And the rule R4 states, asserted here as well as on the Rust side, because a mirror
    // that gave a column two drop statuses would be a mirror this file could still read.
    for (const column of COLUMNS) {
      expect(column.statuses).toContain(column.dropStatus);
      expect(columnFor(column.dropStatus)).toEqual(column);
    }
    expect(new Set(COLUMNS.map((column) => column.dropStatus)).size).toBe(COLUMNS.length);
    for (const status of TASK_STATUSES) {
      expect(columnFor(status) === null, `${status} is drawn in a column`).toBe(
        isTerminal(status),
      );
    }
  });

  it("the_drops_the_board_refuses_are_the_same_drops_with_the_same_reasons", () => {
    // The list with a history. It is pinned in both directions on the Rust side, so the
    // interface holding a different set is either offering a gesture the host will reject
    // or refusing one it would accept, and both are silent.
    const text = source();
    const words = wireWords(text);
    const rust = entries(constBody(text, "REFUSED_DROPS")).map((entry) => {
      const status = /TaskStatus::(\w+)/.exec(entry);
      const column = /ColumnId::(\w+)/.exec(entry);
      // The last string literal in the entry, because a Rust string may be broken across
      // lines with a trailing backslash and a `$`-anchored match would have to know where
      // the tuple's own `)` falls. Joining the continuation on whitespace is what the
      // compiler does with it.
      const quoted = [...entry.matchAll(/"((?:[^"\\]|\\[\s\S])*)"/g)];
      const reason = quoted.at(-1) ?? null;
      expect(status, `a REFUSED_DROPS entry named no status: ${entry}`).not.toBeNull();
      expect(column, `a REFUSED_DROPS entry named no column: ${entry}`).not.toBeNull();
      expect(reason, `a REFUSED_DROPS entry carried no reason: ${entry}`).not.toBeNull();
      return {
        status: words.get(status![1]!)!,
        column: snakeFromVariant(column![1]!),
        reason: reason![1]!.replace(/\\\s+/g, "").replace(/\s+/g, " ").trim(),
      };
    });

    expect(rust.length, "the Rust refusals were not read").toBeGreaterThan(0);
    expect(REFUSED_DROPS.map((drop) => ({ ...drop }))).toEqual(rust);

    // Every reason is a sentence somebody wrote. R9 draws it, so an empty one would be a
    // refused drop with nothing to say.
    for (const drop of REFUSED_DROPS) {
      expect(drop.reason.length, `${drop.status} into ${drop.column} has no reason`)
        .toBeGreaterThan(10);
    }
  });

  it("the_refusals_are_exactly_the_drops_the_two_tables_together_forbid", () => {
    // The crossing itself, run over the interface's own copies. `REFUSED_DROPS` agreeing
    // with Rust and `COLUMNS` agreeing with Rust would both hold if this file's three
    // tables were internally inconsistent in the same way the Rust ones were; this is the
    // check that made the missing edge visible over there.
    const refused: { status: TaskStatus; column: string }[] = [];
    for (const column of COLUMNS) {
      for (const status of column.statuses) {
        for (const target of COLUMNS) {
          if (!canTransition(status, target.dropStatus)) {
            refused.push({ status, column: target.id });
          }
        }
      }
    }
    expect(refused).toEqual(
      REFUSED_DROPS.map((drop) => ({ status: drop.status, column: drop.column })),
    );
  });

  it("a_drag_is_offered_every_legal_column_and_told_why_the_others_are_not", () => {
    // What the drag actually calls. Every refusal it reports carries a recorded reason,
    // which is the fallback sentence in `dropTargets` never being reached while the
    // crossing above holds.
    const held = dropTargets("ready");
    expect(held.accepted).toEqual(["backlog", "in_progress"]);
    expect(held.refused.map((drop) => drop.column)).toEqual(["review"]);
    expect(held.refused[0]!.reason).toBe(
      "a held card has not been worked on, so there is no result to judge",
    );

    // A card in a column is still offered its own column: dropping one back where it came
    // from is the commonest gesture there is.
    for (const column of COLUMNS) {
      for (const status of column.statuses) {
        expect(
          dropTargets(status).accepted,
          `${status} cannot be dropped back on ${column.id}`,
        ).toContain(column.id);
      }
    }

    // Only the statuses a column draws. A card in a terminal status is not on the board,
    // so the board never offers it a drop and `REFUSED_DROPS` correctly has no entry for
    // one: asking about it here would be asking for a reason nobody owes.
    for (const status of TASK_STATUSES.filter((s) => columnFor(s) !== null)) {
      const { accepted, refused } = dropTargets(status);
      expect(accepted.length + refused.length).toBe(COLUMNS.length);
      for (const drop of refused) {
        expect(
          drop.reason,
          `${status} into ${drop.column} is refused with no recorded reason`,
        ).not.toContain("no reason is recorded");
      }
    }
  });
});
