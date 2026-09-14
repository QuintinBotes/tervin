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

/** `status.rs` with its line comments removed, so a `//` never looks like data. */
function source(): string {
  return readFileSync(STATUS_RS, "utf8").replace(/\/\/[^\n]*/g, "");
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
    // The one comment-stripped read the guard has to make: `//` inside a string literal
    // would be removed with the comment around it and would corrupt a reason.
    expect(text).not.toContain("//");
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
    const text = source();
    const words = wireWords(text);
    const rust = new Map<TaskStatus, TaskStatus[]>();
    for (const entry of entries(constBody(text, "TASK_STATUS_TRANSITIONS"))) {
      const variants = [...entry.matchAll(/TaskStatus::(\w+)/g)].map((m) => {
        const word = words.get(m[1]!);
        expect(word, `${m[1]} has no word in as_str`).toBeDefined();
        return word!;
      });
      const [src, ...targets] = variants;
      expect(src, `an entry of TASK_STATUS_TRANSITIONS named no status: ${entry}`).toBeDefined();
      rust.set(src!, targets);
    }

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
