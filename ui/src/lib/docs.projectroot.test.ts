/**
 * The project-root decision in `docs/ARCHITECTURE.md` is checked against the code that
 * enforces it, not against itself.
 *
 * Spec 36 exists because four surfaces disagreed about which project was open and a
 * Thread edited the repository the user was not looking at. The decision that came out
 * of it — the root follows the focused pane, except in the cases listed — is now
 * written down, and a written decision is the one artefact in this repository that can
 * go wrong with nothing failing. A grep for the sentence would only prove the document
 * agrees with itself, which is exactly the state the window was in when it was wrong:
 * every surface confidently saying the same startup answer.
 *
 * So each clause of the "What does not move it" list carries a citation — the guard
 * that refuses the case, the function that guard is in, and the test that is the claim
 * — and this reads all three back:
 *
 * - the guard has to appear **inside the body** of the named function, so deleting the
 *   refusal from the code reddens the document that promises it;
 * - the test has to be a real `#[test]` or `it(…)` somewhere in the source, so renaming
 *   it reddens too;
 * - and `project_root_for` is read in the other direction, so a refusal added to the
 *   code and never written down here fails as well. That direction only makes sense for
 *   that one function, because refusing is the whole of its job. `followFocusedPane` is
 *   full of early returns that are bookkeeping rather than policy — a stale answer, a
 *   directory that has not changed — and a rule that made the document explain those
 *   would be asking it to describe internals instead of decisions.
 *
 * What it cannot claim is that a clause is *true*: that `pane.remote` refuses a remote
 * pane is proved by the test named beside it, not from here. What it proves is that the
 * document, the guard and the test are three descriptions of one thing rather than
 * three things that were once written on the same afternoon.
 *
 * `docs.evidence.test.ts` beside this one already checks that a backticked
 * `snake_case_name_of_four_words_or_more` in any document resolves to something in the
 * source. The overlap is deliberate and small: that test knows a name exists, and this
 * one knows *which clause* is relying on it, which is the half that catches a clause
 * with nothing behind it.
 *
 * It lives under `ui/` because that is vitest's root, not because it is about the UI —
 * the same reason `docs.cratemap.test.ts` and `docs.references.test.ts` sit beside it.
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { extname, join, relative } from "node:path";

const REPO = join(new URL("./", import.meta.url).pathname, "..", "..", "..");

/** Build output and dependencies; nothing under them is source this repository wrote. */
const SKIP = new Set(["node_modules", "target", "ui-dist", "dist", "artifacts"]);

type Lang = "rust" | "ts";

interface Source {
  /** Repository-relative, for failure messages that can be acted on. */
  path: string;
  lang: Lang;
  text: string;
}

function walk(dir: string, extensions: string[], found: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name.startsWith(".") || SKIP.has(entry.name)) continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, extensions, found);
    else if (extensions.includes(extname(entry.name))) found.push(path);
  }
  return found;
}

/**
 * Every file a guard or a test could be defined in.
 *
 * The two roots are the two sides of this decision: the host answers which project a
 * directory belongs to, and the window decides when to ask. Nothing else is scanned,
 * which also keeps the whole-repository copies under `.claude/worktrees` out — a
 * definition found in one of those is the same definition read twice.
 */
const SOURCES: Source[] = [
  ...walk(join(REPO, "crates"), [".rs"]).map((path) => ({
    path: relative(REPO, path),
    lang: "rust" as const,
    text: readFileSync(path, "utf8"),
  })),
  ...walk(join(REPO, "ui", "src"), [".ts", ".tsx"]).map((path) => ({
    path: relative(REPO, path),
    lang: "ts" as const,
    text: readFileSync(path, "utf8"),
  })),
];

// ------------------------------------------------------------------ the document

const DOC = "docs/ARCHITECTURE.md";
const HEADING = "### The project root follows the focused pane";

/** The section, from its heading to the next heading of the same level or higher. */
function section(): string {
  const text = readFileSync(join(REPO, DOC), "utf8");
  const start = text.indexOf(`\n${HEADING}`);
  expect(start, `${DOC} no longer has a section headed "${HEADING}"`).toBeGreaterThan(-1);
  const after = text.slice(start + 1 + HEADING.length);
  const next = /\n#{1,3} /.exec(after);
  return after.slice(0, next ? next.index : undefined);
}

const SECTION = section();

/** Every `` `backticked` `` fragment in a string, in order, without the backticks. */
function backticked(text: string): string[] {
  return [...text.matchAll(/`([^`]+)`/g)].map((m) => m[1]!);
}

interface Clause {
  /** The bullet as written, for a failure message that can be searched for. */
  text: string;
  /** The code that does the refusing, verbatim. */
  guards: string[];
  /** The function those fragments have to be inside. */
  fn: string;
  /** The tests that are the claim. */
  tests: string[];
}

/**
 * The trailing citation of a bullet: ``(`guard`, `guard` in `fn`; `test`)``.
 *
 * Found by walking back from the final `)` rather than by a regex, because a guard is a
 * fragment of real code and `cwd.parent().is_none()` has brackets of its own. Depth
 * counting from the end is exact for anything balanced, which code is.
 *
 * The bullet is flattened first. A citation is prose and wraps like prose, so where the
 * line break in it fell is the document's own business and not a claim about anything.
 */
function citation(bullet: string): Clause | null {
  const trimmed = bullet.replace(/\s+/g, " ").trimEnd();
  if (!trimmed.endsWith(")")) return null;
  let depth = 0;
  let open = -1;
  for (let i = trimmed.length - 1; i >= 0; i--) {
    if (trimmed[i] === ")") depth++;
    else if (trimmed[i] === "(") {
      depth--;
      if (depth === 0) {
        open = i;
        break;
      }
    }
  }
  if (open < 0) return null;

  const inside = trimmed.slice(open + 1, trimmed.length - 1);
  const split = inside.indexOf(";");
  if (split < 0) return null;
  const left = inside.slice(0, split);
  const right = inside.slice(split + 1);
  if (!/ in `[^`]+`\s*$/.test(left)) return null;

  const named = backticked(left);
  const tests = backticked(right);
  if (named.length < 2 || tests.length === 0) return null;
  return { text: bullet.trim(), guards: named.slice(0, -1), fn: named.at(-1)!, tests };
}

/**
 * The bullets of one of the section's lists, one string each.
 *
 * `ends` bounds the list where another begins, which only the earlier list needs: the
 * last one in the section runs to the end of it.
 */
function bulletsUnder(marker: string, ends?: string): string[] {
  const start = SECTION.indexOf(marker);
  expect(start, `${DOC}'s project-root section no longer has a "${marker}" list`).toBeGreaterThan(
    -1,
  );
  const stop = ends ? SECTION.indexOf(ends, start) : -1;
  const list = SECTION.slice(start, stop < 0 ? undefined : stop);
  // A bullet runs to the next one or to the end of the list; continuation lines are
  // indented, which is what tells the two apart.
  return list
    .split(/\n(?=- )/)
    .slice(1)
    .map((item) => item.split(/\n(?!\s)/)[0]!)
    .filter((item) => item.startsWith("- "));
}

const REFUSALS = "**What does not move it.**";
const CLAUSES = bulletsUnder(REFUSALS);
const MOVES = bulletsUnder("**What moves it.**", REFUSALS);

// -------------------------------------------------------------------- the source

/**
 * The body of a function, braces excluded, or null.
 *
 * Written as a scanner rather than a regex because the answer has to be the *body*: a
 * guard cited from a document is worth nothing if the check would also pass on a
 * parameter list, a doc comment above the function, or a call somewhere else in the
 * file. Comments and string literals are skipped for the same reason — a refusal
 * deleted from the code but still described in the comment above it must fail.
 *
 * A `;` reached before the opening brace means this was a declaration and not a
 * definition, which is how the `adoptProject: (root: string) => Promise<void>` line in
 * the store's interface is told apart from the body two thousand lines below it.
 */
function bodyAt(text: string, from: number, lang: Lang): string | null {
  let parens = 0;
  let depth = 0;
  let start = -1;
  for (let i = from; i < text.length; i++) {
    const c = text[i]!;
    if (c === "/" && text[i + 1] === "/") {
      const eol = text.indexOf("\n", i);
      if (eol < 0) return null;
      i = eol;
      continue;
    }
    if (c === "/" && text[i + 1] === "*") {
      const close = text.indexOf("*/", i + 2);
      if (close < 0) return null;
      i = close + 1;
      continue;
    }
    // Rust's `'` is a lifetime far more often than a character literal, so only `"` is
    // a delimiter there; in TypeScript all three are.
    if (c === '"' || (lang === "ts" && (c === "'" || c === "`"))) {
      let j = i + 1;
      while (j < text.length && text[j] !== c) j += text[j] === "\\" ? 2 : 1;
      if (j >= text.length) return null;
      i = j;
      continue;
    }
    if (c === "(") parens++;
    else if (c === ")") parens--;
    else if (parens === 0) {
      if (c === ";" && start < 0) return null;
      if (c === "{") {
        if (start < 0) start = i;
        depth++;
      } else if (c === "}" && --depth === 0) return text.slice(start + 1, i);
    }
  }
  return null;
}

/** Whether the match at `index` is inside a comment line rather than in code. */
function commented(text: string, index: number): boolean {
  const line = text.slice(text.lastIndexOf("\n", index) + 1, index);
  return /^\s*(\/\/|\/\*|\*)/.test(line);
}

interface Definition {
  path: string;
  body: string;
}

/** Every definition of `name`, as a function in Rust or a bound arrow in TypeScript. */
function definitions(name: string): Definition[] {
  const found: Definition[] = [];
  for (const source of SOURCES) {
    const pattern =
      source.lang === "rust"
        ? new RegExp(`\\bfn\\s+${name}\\b`, "g")
        : new RegExp(`(?:\\bfunction\\s+${name}\\b|\\b${name}\\s*[:=])`, "g");
    for (const match of source.text.matchAll(pattern)) {
      if (commented(source.text, match.index)) continue;
      const body = bodyAt(source.text, match.index + match[0].length, source.lang);
      if (body !== null) found.push({ path: source.path, body });
    }
  }
  return found;
}

/**
 * Every name defined as a test: a Rust `#[test]` and a vitest or WebdriverIO `it`.
 *
 * Narrower than `docs.evidence.test.ts`'s equivalent on purpose. That one asks whether
 * a cited name exists at all, across the whole repository; a clause here is promising
 * something *ran*, so citing an ordinary function would be the honesty rule's own
 * failure — evidence claimed from something that never asserted anything.
 */
const TESTS: ReadonlySet<string> = new Set(
  SOURCES.flatMap((source) =>
    source.lang === "rust"
      ? [
          ...source.text.matchAll(
            /#\[(?:[a-z_]+::)?[a-z_]*test[^\]]*\]\s*(?:#\[[^\]]*\]\s*)*(?:async\s+)?fn\s+([a-z_][a-z0-9_]*)/g,
          ),
        ].map((m) => m[1]!)
      : [...source.text.matchAll(/\bit\(\s*["'`]([^"'`]+)["'`]/g)].map((m) => m[1]!.trim()),
  ),
);

// ------------------------------------------------------------------------- claims

describe("the project-root decision in ARCHITECTURE.md", () => {
  it("states_what_the_root_is_what_moves_it_and_what_does_not", () => {
    // The three lists are the decision. A section that kept the argument and lost one
    // of them would read as complete and answer a different question than it was
    // written for — "what moves it" without "what does not" is the shipped bug.
    const lists = ["**What the root is.**", "**What moves it.**", "**What does not move it.**"];
    for (const list of lists) {
      expect(SECTION, `${DOC}'s project-root section no longer has a "${list}" list`).toContain(
        list,
      );
    }
  });

  it("names_a_guard_a_function_and_a_test_for_every_case_it_refuses", () => {
    const uncited = CLAUSES.filter((bullet) => citation(bullet) === null);
    // The whole list is the point, so an unparseable citation is reported with the
    // clause it is in rather than as a count.
    expect(uncited).toEqual([]);
  });

  it("still_lists_every_case_the_decision_refused_on_the_day_it_was_taken", () => {
    // Seven: a `cd` deeper in, an unfocused pane, a remote pane, a Thread's worktree,
    // `/` and home together, a directory that has been deleted, and a Thread already
    // running. The list may grow — this is a floor, not a count — but it may not
    // shrink without somebody changing this number on purpose, which is the only way a
    // refusal can leave the document without leaving the code.
    expect(CLAUSES.length).toBeGreaterThanOrEqual(7);
  });

  it("finds_each_guard_it_names_inside_the_function_it_names", () => {
    for (const bullet of CLAUSES) {
      const clause = citation(bullet);
      if (!clause) continue; // Reported by the parse test above; not twice.
      const defined = definitions(clause.fn);
      expect(
        defined.length,
        `${DOC} cites \`${clause.fn}\`, which the source defines ${defined.length} times`,
      ).toBe(1);
      for (const guard of clause.guards) {
        expect(
          defined[0]!.body,
          `${DOC} says \`${guard}\` refuses this, and ${clause.fn} in ${defined[0]!.path}` +
            ` no longer contains it:\n${clause.text}`,
        ).toContain(guard);
      }
    }
  });

  it("names_the_code_and_a_test_for_every_route_that_moves_the_root", () => {
    // The other half of the section, and the half that was passing unexamined. The
    // exit criterion this file was written against is that the sources agree with the
    // *decision* rather than with each other — and the refusals were the only list
    // being read back. "What moves it" said "moving focus to a pane that is in one"
    // moves the root while the code moved it for a click and for nothing else, so
    // `mod+]`, `mod+[`, a tab switch and a pane close each left every project surface
    // naming the repository the window had left. A document promising behaviour the
    // code does not have is the exact failure this test exists for, and reading only
    // the refusals let it through.
    expect(MOVES.length, `${DOC} lists fewer routes than the decision has`).toBeGreaterThanOrEqual(
      3,
    );
    for (const bullet of MOVES) {
      const clause = citation(bullet);
      expect(clause, `${DOC} states a route with no citation:\n${bullet.trim()}`).not.toBeNull();
      if (!clause) continue;
      const defined = definitions(clause.fn);
      expect(
        defined.length,
        `${DOC} cites \`${clause.fn}\`, which the source defines ${defined.length} times`,
      ).toBe(1);
      for (const guard of clause.guards) {
        expect(
          defined[0]!.body,
          `${DOC} says \`${guard}\` is what moves it, and ${clause.fn} in ${defined[0]!.path}` +
            ` no longer contains it:\n${clause.text}`,
        ).toContain(guard);
      }
      for (const name of clause.tests) {
        expect(
          TESTS.has(name),
          `${DOC} offers \`${name}\` as the claim, and nothing in the source defines a test` +
            ` by that name:\n${clause.text}`,
        ).toBe(true);
      }
    }
  });

  it("names_a_test_that_exists_for_every_case_it_refuses", () => {
    for (const bullet of CLAUSES) {
      const clause = citation(bullet);
      if (!clause) continue;
      for (const name of clause.tests) {
        expect(
          TESTS.has(name),
          `${DOC} offers \`${name}\` as the claim, and nothing in the source defines a test` +
            ` by that name:\n${clause.text}`,
        ).toBe(true);
      }
    }
  });

  it("accounts_for_every_refusal_project_root_for_actually_makes", () => {
    // The other direction, and the one a document cannot be trusted to do for itself: a
    // refusal added to the host and not written down here is a window that quietly
    // stops following for a reason nobody can look up.
    const defined = definitions("project_root_for");
    expect(defined.length).toBe(1);
    const body = defined[0]!.body;
    const cited = CLAUSES.flatMap((bullet) => {
      const clause = citation(bullet);
      return clause?.fn === "project_root_for" ? clause.guards : [];
    });

    // Every refusal in that function takes one of two shapes: an early `return None`
    // under a condition, or the trailing `then_some` that answers `None` for a root
    // that is not a directory. Both are read, and the counts are compared so a third
    // shape fails here rather than passing unexamined.
    const refusals = [...body.matchAll(/\breturn None\b/g)];
    const guarded = [...body.matchAll(/\bif\s+([^{]*?)\s*\{\s*return None\b/g)];
    expect(
      guarded.length,
      `${defined[0]!.path}'s project_root_for answers None in a shape this check cannot read`,
    ).toBe(refusals.length);

    const conditions = [
      ...guarded.map((m) => m[1]!),
      ...body.split("\n").filter((line) => line.includes("then_some")),
    ];
    for (const condition of conditions) {
      expect(
        cited.some((guard) => condition.includes(guard)),
        `project_root_for refuses on \`${condition.trim()}\`, and ${DOC} does not say why`,
      ).toBe(true);
    }
  });
});
