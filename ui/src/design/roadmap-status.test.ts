/**
 * The roadmap says what the code does, and the handoff describes the branch it is on.
 *
 * `docs/COMPETITIVE-SPEC.md` is the document this project points people at to find out
 * what Tervin lacks. A roadmap's worth of specs landed against it and each one updated the
 * section it touched, so §3 and §4 came to mark status in three different places and five
 * of them not at all: §3.8 and §4.2 said so in the header, §3.2 said so in the middle, and
 * §3.3, §3.5, §3.6, §4.1 and §4.4 shipped and said nothing. §1 still listed CLI flag completion among
 * the things that are not present, months after the completion driver shipped. §6 was an
 * ordered plan of which most was already history.
 *
 * A specification that is behind the code is worse than one that is absent: absence sends
 * a reader to the source, and a stale marker sends them to build something twice.
 *
 * So this reads the two documents and asserts properties of them.
 *
 * - Every §3 and §4 subsection carries its status **on the priority line**, in a fixed
 *   vocabulary, so the reader finds it in the same place every time.
 * - A section claiming something is built names a file that exists, and every path any of
 *   them names resolves. Evidence, not assertion, is the rule this repository is built on.
 * - §1 lists no absence the tree has a driver for, and names every capability whose module
 *   is in the tree. Both halves: the list was wrong in one item *and* silent about a dozen.
 * - §6 does not order work that is finished.
 * - `docs/HANDOFF.md` asks for nothing the tree already has.
 * - `docs/v1/RESUME.md` names the specs that are left and publishes no progress count.
 *   It is the mid-run note, `HANDOFF.md` points a new reader at it, and it went on
 *   saying "Spec 11 was mid-flight" and "Specs 12–25 are queued" long after both stopped
 *   being true — an instruction to redo thirteen landed specs, in the first document
 *   somebody resuming is told to open.
 *
 * **Every rule is anchored on a file, never on prose agreeing with prose.** Two documents
 * can be consistent and both wrong; a document and `crates/block-engine/src/trigger.rs`
 * cannot. The pattern of `test-counts.test.ts` and `docs-consistency.test.ts` beside this
 * file: read the Markdown, assert a property of it, and write the failure message as the
 * instruction.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";

/** The repository root, walked up from wherever the suite was started. */
function repoRoot(): string {
  let dir = process.cwd();
  // Six is well past the deepest directory the suite is ever run from and shallow
  // enough that a wrong answer is a thrown error rather than a scan of the filesystem.
  for (let up = 0; up < 6; up += 1) {
    if (existsSync(join(dir, "docs", "COMPETITIVE-SPEC.md"))) return dir;
    dir = dirname(dir);
  }
  throw new Error(`no repository root above ${process.cwd()}`);
}

const ROOT = repoRoot();

function read(file: string): string {
  return readFileSync(join(ROOT, ...file.split("/")), "utf8");
}

function exists(path: string): boolean {
  return existsSync(join(ROOT, ...path.replace(/\/$/, "").split("/")));
}

const SPEC = "docs/COMPETITIVE-SPEC.md";
const HANDOFF = "docs/HANDOFF.md";
const RESUME = "docs/v1/RESUME.md";

// ------------------------------------------------------------------ the roadmap

/**
 * The five words a status line may open with.
 *
 * Deliberately short. A vocabulary of five keeps the marker scannable down a page of
 * seventeen sections, and every qualification a section needs goes after it — "Built, and
 * never run against a real host" is one of the five plus the thing a reader has to know.
 * `Declined` is here for a section that is refused outright; none is today, and leaving it
 * out would mean the next refusal has to change this file to say so.
 */
const STATUS = /^`P[1-9]\. (Built|Not built|Partly built|Deferred|Declined)\b/;

/** A status that claims something exists, and therefore owes evidence. */
const CLAIMS_SOMETHING = /^`P[1-9]\. (Built|Partly built)\b/;

interface Item {
  /** `3.2`, `4.7`. */
  number: string;
  /** The whole heading line, for a failure message somebody can search for. */
  heading: string;
  /** The line the status has to be on: the first non-empty line under the heading. */
  status: string;
  /** Status line plus the paragraph it opens, which is where the evidence goes. */
  opening: string;
}

/** Every `### 3.x` and `### 4.x` subsection of the roadmap, in document order. */
function items(): Item[] {
  const lines = read(SPEC).split("\n");
  const found: Item[] = [];
  for (let at = 0; at < lines.length; at += 1) {
    const heading = /^###\s+([34]\.\d+)\s+(.*)$/.exec(lines[at]!);
    if (!heading) continue;
    let first = at + 1;
    while (first < lines.length && lines[first]!.trim() === "") first += 1;
    // The opening paragraph, which ends at the first blank line after the status.
    const paragraph: string[] = [];
    for (let line = first; line < lines.length && lines[line]!.trim() !== ""; line += 1) {
      paragraph.push(lines[line]!);
    }
    found.push({
      number: heading[1]!,
      heading: lines[at]!,
      status: lines[first] ?? "",
      opening: paragraph.join(" "),
    });
  }
  return found;
}

const ITEMS = items();

/** Status by section number, for the rules that read §6 and §1. */
const STATUS_OF = new Map(ITEMS.map((item) => [item.number, item.status]));

/**
 * A repository path written in backticks: at least one `/`, rooted in a directory of ours.
 *
 * Rooted, because these documents name paths that belong to other projects and to the
 * user's machine — `.github/copilot-instructions.md` is a file *another* tool writes into
 * a repository, `.tervin/triggers.toml` is a file a project may commit, `~/tervin-testbed`
 * is a scratch checkout. None of those is ours to resolve, and a rule that tried would
 * have to grow an exception list longer than itself.
 */
const REPO_PATH = /`((?:crates|ui|tests|scripts|docs|packaging)\/[A-Za-z0-9_.\-/]*)`/g;

function pathsIn(text: string): string[] {
  return [...text.matchAll(REPO_PATH)].map((match) => match[1]!);
}

describe("the roadmap's status markers", () => {
  it("every_item_in_sections_three_and_four_carries_its_status_on_the_priority_line", () => {
    const silent = ITEMS.filter((item) => !STATUS.test(item.status)).map(
      (item) => `${item.heading}\n      is: ${item.status.slice(0, 80)}`,
    );

    expect(
      silent,
      `These roadmap items do not say where they stand, or say it somewhere a reader has ` +
        `to hunt for:\n\n  ${silent.join("\n  ")}\n\n` +
        `The status goes on the priority line, in the code span, as \`P<n>. <status>.\` ` +
        `where status is one of: Built, Not built, Partly built, Deferred, Declined. ` +
        `Anything else the item needs follows it in the same sentence. Five of these ` +
        `shipped and said nothing at all, which is how a reader comes to build a thing ` +
        `that is already there.`,
    ).toEqual([]);
  });

  it("an_item_that_says_it_is_built_names_a_file_that_exists", () => {
    const unevidenced = ITEMS.filter(
      (item) => CLAIMS_SOMETHING.test(item.status) && pathsIn(item.opening).length === 0,
    ).map((item) => item.heading);

    expect(
      unevidenced,
      `These roadmap items claim something is built and name nothing:\n\n  ` +
        `${unevidenced.join("\n  ")}\n\n` +
        `A capability is upgraded by evidence, never by a marker. Name the module, the ` +
        `test, or the commit that makes the claim true, in the paragraph the status ` +
        `opens — that is where the next reader will look for it.`,
    ).toEqual([]);
  });

  it("every_path_the_two_documents_name_still_resolves", () => {
    const dangling: string[] = [];
    for (const file of [SPEC, HANDOFF]) {
      for (const path of new Set(pathsIn(read(file)))) {
        if (!exists(path)) dangling.push(`${file} → ${path}`);
      }
    }

    expect(
      dangling.sort(),
      `A document names a path that is not there:\n\n  ${dangling.join("\n  ")}\n\n` +
        `A rename is the usual cause and the document is what to fix. A reader who ` +
        `cannot open the file named beside a claim has been given the claim on its own.`,
    ).toEqual([]);
  });

  it("reads_enough_of_the_document_that_a_broken_scan_cannot_pass_as_a_clean_one", () => {
    // Without this, a heading style change would give every rule above an empty list to
    // agree with. The roadmap runs §3.1 to §3.10 and §4.1 to §4.7 today; the floor is
    // below that on purpose, so adding a section is not a test change.
    expect(ITEMS.length).toBeGreaterThanOrEqual(15);
    expect(ITEMS.filter((item) => CLAIMS_SOMETHING.test(item.status)).length).toBeGreaterThan(5);
    expect(pathsIn(read(SPEC)).length).toBeGreaterThan(20);
    expect(STATUS_OF.get("3.2")).toMatch(STATUS);
  });
});

// ------------------------------------------------------------------ the baseline

/**
 * A capability, the file in the tree that proves Tervin has it, and how §1 must read.
 *
 * `absence` is the sentence pattern that would be a lie while `proof` exists — §1's "Not
 * present, and worth saying" list carried "no CLI flag completion" for months after
 * `completion.rs` shipped. `named` is the other half of the same defect: the baseline is
 * what a reader takes as the product, so a capability that exists and is missing from it
 * is an *under*-claim, and this document is the one place that is not allowed either.
 *
 * `named` is the capability's own chord or its own noun rather than a word from the
 * sentence around it. "triggers" appears in §1's list of what a `.tervin/` may hold, so a
 * rule looking for that word would have gone on passing after the paragraph describing
 * them was deleted — which is the failure this half exists to catch.
 */
const SHIPPED = [
  {
    what: "completion driven from the user's own shell",
    proof: "crates/shell-integration/src/completion.rs",
    absence: /no CLI flag\s+completion/i,
    named: /⌘E/,
  },
  {
    what: "triggers over a pane's output",
    proof: "crates/block-engine/src/trigger.rs",
    absence: /no triggers/i,
    named: /`RegexSet`/,
  },
  {
    what: "a supervisor that outlives the window",
    proof: "crates/terminal-core/src/daemon",
    absence: /no (?:daemon|detach)/i,
    named: /tervin daemon start/,
  },
  {
    what: "a project's own .tervin/",
    proof: "crates/block-engine/src/workspace_dir.rs",
    absence: /no committed workspace/i,
    named: /A project's own `\.tervin\/`/,
  },
  {
    what: "universal search",
    proof: "ui/src/components/UniversalSearch.tsx",
    absence: /no universal search/i,
    named: /⇧⌘F/,
  },
  {
    what: "Threads in parallel, each in a worktree",
    proof: "crates/agent-runtime/tests/parallel_threads.rs",
    absence: /one (?:Thread|agent) at a time/i,
    named: /own git worktree/,
  },
  {
    what: "macOS integration",
    proof: "crates/tervin-app/src/macos.rs",
    absence: /no macOS integration/i,
    named: /Notification Center/,
  },
];

/** §1, from its heading to §2's. */
function baseline(): string {
  const text = read(SPEC);
  const from = text.indexOf("\n## 1. The honest baseline");
  const to = text.indexOf("\n## 2.", from);
  expect(from, `${SPEC} no longer has a section headed "1. The honest baseline"`).toBeGreaterThan(
    -1,
  );
  return text.slice(from, to).replace(/\s+/g, " ");
}

describe("the honest baseline", () => {
  it("the_proof_files_this_guard_is_anchored_on_are_all_present", () => {
    // The two rules below are only as good as their anchors: a mistyped path would make
    // every capability read as absent, and both rules would pass by not applying.
    const missing = SHIPPED.filter((cap) => !exists(cap.proof)).map((cap) => cap.proof);
    expect(missing, `Anchors this guard reads no longer exist: ${missing.join(", ")}`).toEqual([]);
  });

  it("the_baseline_lists_no_absence_the_tree_has_a_driver_for", () => {
    const text = baseline();
    const wrong = SHIPPED.filter((cap) => cap.absence.test(text)).map(
      (cap) => `${cap.what} — ${cap.proof} is in the tree`,
    );

    expect(
      wrong,
      `§1 says Tervin does not have something it has:\n\n  ${wrong.join("\n  ")}\n\n` +
        `The "Not present, and worth saying" list is the sentence a reader trusts most ` +
        `in this document. Take the item out and, if something narrower is genuinely ` +
        `absent, say that instead — "no curated spec corpus" rather than "no completion".`,
    ).toEqual([]);
  });

  it("the_baseline_names_every_capability_whose_module_is_in_the_tree", () => {
    const text = baseline();
    const silent = SHIPPED.filter((cap) => !cap.named.test(text)).map(
      (cap) => `${cap.what} — built in ${cap.proof}, and §1 does not mention it`,
    );

    expect(
      silent,
      `§1 is the baseline a reader takes as the product, and it is missing things the ` +
        `product has:\n\n  ${silent.join("\n  ")}\n\n` +
        `Each slice updated the section it touched and nobody updated this one, which is ` +
        `the same drift that left a shipped capability on the not-present list. Add it in ` +
        `this document's register, the way README.md was brought up to date in 7b6aeac.`,
    ).toEqual([]);
  });
});

// ------------------------------------------------------------------ the ordered plan

/** Words that mark a sentence as a record of what happened rather than an instruction. */
const PAST = new RegExp(
  `\\b(?:${[
    "built",
    "done",
    "landed",
    "shipped",
    "met",
    "closed",
    "declined",
    "deferred",
    "refused",
    "unfinished",
    "unobserved",
    "never",
    "happened",
  ].join("|")})\\b`,
  "i",
);

/**
 * §6 split into the smallest units that carry one thought: paragraphs and list items.
 *
 * A list is one block between blank lines, so splitting on blank lines alone would let a
 * single "built" three items away satisfy every reference in it. Splitting at a bullet or
 * a number as well keeps each item answerable on its own.
 */
function plannedBlocks(): string[] {
  const text = read(SPEC);
  const from = text.indexOf("\n## 6. Ordered plan");
  expect(from, `${SPEC} no longer has a section headed "6. Ordered plan"`).toBeGreaterThan(-1);
  const to = text.indexOf("\n## Sources", from);
  const blocks: string[] = [];
  let current: string[] = [];
  for (const line of text.slice(from, to).split("\n")) {
    const starts = line.trim() === "" || /^\s*(?:\d+\.|[-*])\s/.test(line);
    if (starts && current.length > 0) {
      blocks.push(current.join(" "));
      current = [];
    }
    if (line.trim() !== "") current.push(line);
  }
  if (current.length > 0) blocks.push(current.join(" "));
  return blocks;
}

describe("the ordered plan", () => {
  it("the_plan_does_not_order_work_that_is_already_done", () => {
    const offences: string[] = [];
    for (const block of plannedBlocks()) {
      const referenced = [...block.matchAll(/§\s*([34]\.\d+)/g)].map((m) => m[1]!);
      const finished = referenced.filter((n) => CLAIMS_SOMETHING.test(STATUS_OF.get(n) ?? ""));
      if (finished.length > 0 && !PAST.test(block)) {
        offences.push(`§${finished.join(", §")} in: ${block.slice(0, 110)}…`);
      }
    }

    expect(
      offences,
      `§6 tells the reader to do something §3 or §4 records as built:\n\n  ` +
        `${offences.join("\n  ")}\n\n` +
        `"Now: credibility" listed three items of which two were built and one was ` +
        `deferred, and it read as current for months. Either write what is left, or say ` +
        `in the same sentence what happened to it — both are honest, a stale imperative ` +
        `is not.`,
    ).toEqual([]);
  });

  it("the_plan_still_refers_to_the_sections_this_rule_reads", () => {
    // Without this, rewriting §6 to name no section at all would turn the rule above off
    // in silence, and a plan that references nothing is also a plan nobody can follow.
    const referenced = plannedBlocks().flatMap((block) => [
      ...block.matchAll(/§\s*([34]\.\d+)/g),
    ]);
    expect(referenced.length).toBeGreaterThan(8);
    expect(plannedBlocks().length).toBeGreaterThan(5);
  });
});

// ------------------------------------------------------------------ the handoff

/**
 * Something `docs/HANDOFF.md` used to ask for, and the file that says it is done.
 *
 * The document described `main` before this branch: it recorded the completion driver as
 * in progress, asked for the undrivable-shell notice and the busy-agent indication, and
 * carried an npm entry the release workflow had already overtaken. Every one of those was
 * true when written, which is exactly why prose cannot be the anchor.
 */
const OVERTAKEN = [
  {
    asked: /completion-driver[^|\n]*in progress/i,
    proof: "crates/shell-integration/src/completion.rs",
    now: "the completion driver shipped on this branch",
  },
  {
    asked: /Say once that a shell cannot be driven/i,
    proof: "crates/tervin-app/src/state.rs",
    holds: /undrivable\.notice\(\)/,
    now: "UndrivableShell::notice() has production callers and Settings › Bridge draws it",
  },
  {
    asked: /Say when the agent is busy/i,
    proof: "ui/src/components/ThreadPanel.tsx",
    holds: /thread-queued-prompt/,
    now: "a prompt sent into a busy runtime is held on screen with that runtime's reason",
  },
  {
    asked: /Surface unmodelled runtime messages/i,
    proof: "crates/block-engine/src/store.rs",
    holds: /fn unclassified_counts/,
    now: "runtime.unclassified is a timeline row and Settings › Bridge counts it in SQL",
  },
  {
    asked: /requires 2FA for writes|delete `NPM_TOKEN`/i,
    proof: ".github/workflows/release.yml",
    holds: /id-token: write/,
    now: "the release workflow publishes over OIDC, so the block is order not credentials",
  },
];

describe("the handoff describes this branch", () => {
  it("the_handoff_asks_for_nothing_the_tree_already_has", () => {
    const text = read(HANDOFF)
      .split("\n")
      .map((line) => line.replace(/^\s*(?:>\s?)+/, ""))
      .join(" ")
      .replace(/\s+/g, " ");

    const stale = OVERTAKEN.filter((entry) => {
      const source = read(entry.proof);
      const built = entry.holds ? entry.holds.test(source) : source.length > 0;
      return built && entry.asked.test(text);
    }).map((entry) => `${entry.asked.source} — ${entry.now} (${entry.proof})`);

    expect(
      stale,
      `docs/HANDOFF.md asks the next person to do something that is done:\n\n  ` +
        `${stale.join("\n  ")}\n\n` +
        `Delete the entry rather than striking it through. CHANGELOG.md is the record of ` +
        `what happened; a to-do list that opens with finished work is one people stop ` +
        `reading, and the next item down is the one that mattered.`,
    ).toEqual([]);
  });

  it("the_anchors_behind_that_rule_are_all_still_in_the_tree", () => {
    // Each `holds` pattern is the thing that makes its entry finished. If one stops
    // matching, the rule above silently permits the stale entry back into the document —
    // and that would be the right answer only if the feature had genuinely been removed.
    for (const entry of OVERTAKEN) {
      expect(exists(entry.proof), `${entry.proof} is gone; ${entry.now} may no longer hold`).toBe(
        true,
      );
      if (entry.holds) {
        expect(
          read(entry.proof),
          `${entry.proof} no longer matches ${entry.holds.source}, so "${entry.now}" is ` +
            `not something docs/HANDOFF.md can rely on.`,
        ).toMatch(entry.holds);
      }
    }
  });

  it("the_resume_note_sends_the_next_person_to_the_specs_that_have_not_run", () => {
    // `docs/HANDOFF.md` points here — "still how the runner is driven" — so this file is
    // read as an instruction by whoever picks the work up, and it is the one document
    // written *during* the run rather than after it. It said "Spec 11 was mid-flight",
    // "Specs 12–25 are queued" and "if the tree is dirty and the suite is red, discard
    // rather than repair" for weeks after spec 11 landed: an instruction to redo thirteen
    // specs and throw away finished work, in the document a reader was sent to first.
    //
    // Anchored on ORDER.json rather than on HANDOFF.md agreeing with it, for the reason
    // the rest of this file is: two documents can be consistent and both wrong.
    const order = JSON.parse(read("docs/v1/ORDER.json")) as { n: number; file: string }[];
    const remaining = order.slice(-2).map((entry) => entry.file);
    const text = read(RESUME);

    expect(remaining.length).toBe(2);
    for (const file of remaining) {
      expect(
        text,
        `docs/v1/RESUME.md does not mention ${file}, which ORDER.json puts at the end of ` +
          `the run. HANDOFF.md sends the next person to this file to find out what to do; ` +
          `what is left to do is those two specs, and a resume note that names neither is ` +
          `how someone comes to restart in the middle of work that has landed.`,
      ).toContain(file);
    }
  });

  it("the_resume_note_publishes_no_progress_count_for_the_next_reader_to_believe", () => {
    // "11 of 25 specs landed" and "12 commits ahead of the last released tag" were both
    // true when typed and neither had any way of staying true. The file already makes this
    // argument about the test totals — "a number typed into this paragraph is stale by the
    // next commit and reads as current anyway" — and then carried two of its own; this is
    // that sentence applied to the document that wrote it. ORDER.json, HANDOFF.md and
    // `git rev-list` are the answers, and none of them goes stale in a paragraph.
    const drifting = [
      { pattern: /\b\d+\s+of\s+\d+\s+specs\b/i, instead: "point at ORDER.json and HANDOFF.md" },
      {
        pattern: /\b\d+\s+commits?\s+ahead\b/i,
        instead: "quote `git rev-list --count v0.1.0..HEAD` instead of its answer",
      },
      { pattern: /\bspecs?\s+\d+[–-]\d+\s+are\s+queued\b/i, instead: "name the tail of ORDER.json" },
    ];
    const found = drifting
      .filter((rule) => rule.pattern.test(read(RESUME)))
      .map((rule) => `${rule.pattern.source} — ${rule.instead}`);

    expect(
      found,
      `docs/v1/RESUME.md states progress as a number that nothing updates:\n\n  ` +
        `${found.join("\n  ")}\n\n` +
        `Every one of these was accurate on the afternoon it was written. The document is ` +
        `read months later and says nothing about which afternoon that was.`,
    ).toEqual([]);
  });

  it("the_handoff_names_the_specs_that_have_not_run", () => {
    // The roadmap is committed and unfinished, and the two entries at the end of
    // ORDER.json are the reason docs/v1/ is still in the repository. A handoff that does
    // not name them sends the next person to look for work that is written down already.
    const order = JSON.parse(read("docs/v1/ORDER.json")) as { n: number; file: string }[];
    const remaining = order.slice(-2).map((entry) => entry.file);
    const text = read(HANDOFF);

    expect(remaining.length).toBe(2);
    for (const file of remaining) {
      expect(
        text,
        `docs/HANDOFF.md does not mention ${file}, which ORDER.json puts at the end of ` +
          `the run. Those are the specs nobody has done; naming them is most of what ` +
          `"next steps" means here.`,
      ).toContain(file);
    }
  });
});
