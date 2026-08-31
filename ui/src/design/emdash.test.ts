/**
 * No em dash reaches a reader.
 *
 * The owner's rule, and it is a rule about the product rather than about the source: the
 * character is banned from anything drawn on screen and allowed anywhere a comment
 * explains why a line exists. 153 of them were in user-facing strings when this was
 * written, in 31 files, and `ui/src/lib/strings.ts` alone held 67. Removing them once is
 * a commit; keeping them out is this file.
 *
 * **The scan is an AST walk and not a state machine, and that is the whole design.**
 * `glyphs.test.ts` records what happened to the last scan in this repository that tried
 * to tell code from comments by hand: "that machine was wrong ... and every comment in
 * between came back as rendered text." It solved the problem by refusing to strip
 * comments at all and being over-inclusive on purpose, which is right for a census of
 * every glyph and useless for a rule that has to be exact about which side of the line a
 * character is on. So this file asks TypeScript, which already has to answer the same
 * question to compile the file. A template literal spanning three lines with a nested
 * ternary inside `${}` is a case a regular expression gets wrong and the parser gets
 * right by construction.
 *
 * **What counts as reaching a reader.** String and template literals, and JSX text. Not
 * comments of any kind. Not identifiers. Not a `data-testid`, a class name or a chord id,
 * which are strings that no reader sees, and which are excluded by path rather than by
 * guessing at the meaning of a string's contents.
 *
 * **What this cannot check.** Whether a string is drawn at all. A literal in an unused
 * branch is scanned like any other, which is the conservative direction: the cost is a
 * developer rewording something nobody reads, and the alternative is a rule that lets the
 * character back in wherever the reachability analysis is uncertain.
 *
 * Rust is not covered here and carried 105 of these in user-facing strings. `crates/` has
 * no equivalent parser to hand in this suite, and a second scan that was merely
 * approximate would be the thing this file's own header argues against.
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

/** `ui/`, two levels up from `ui/src/design/`, so the walk below starts at `ui/src`. */
const UI = join(new URL("./", import.meta.url).pathname, "..", "..");

/** The character itself, written once, by codepoint so this file does not contain it. */
const EM_DASH = String.fromCharCode(0x2014);

/**
 * Files whose strings no reader sees.
 *
 * By path, because the alternative is a rule that inspects a string and decides whether
 * it looks user-facing, which is a guess. A test file's strings are assertions and
 * fixtures: they *quote* the product, so they hold whatever the product holds and are the
 * wrong place to enforce this. When a product string loses its dash the assertion
 * quoting it moves in the same commit, which is what makes the exclusion safe rather than
 * a hole.
 */
function scanned(): string[] {
  const walk = (dir: string): string[] =>
    readdirSync(join(UI, dir), { withFileTypes: true }).flatMap((entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return walk(path);
      if (!/\.tsx?$/.test(entry.name)) return [];
      if (/\.test\.tsx?$/.test(entry.name)) return [];
      return [path];
    });
  return walk("src").sort();
}

interface Site {
  readonly file: string;
  readonly line: number;
  readonly text: string;
}

/** Every literal and JSX text node in one file that contains the character. */
function offences(file: string): Site[] {
  const source = readFileSync(join(UI, file), "utf8");
  if (!source.includes(EM_DASH)) return [];

  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: Site[] = [];

  const record = (node: ts.Node, raw: string): void => {
    if (!raw.includes(EM_DASH)) return;
    const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
    found.push({ file, line: line + 1, text: raw.replace(/\s+/g, " ").trim().slice(0, 100) });
  };

  const visit = (node: ts.Node): void => {
    if (
      ts.isStringLiteral(node) ||
      ts.isNoSubstitutionTemplateLiteral(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node)
    ) {
      record(node, node.text);
    }
    ts.forEachChild(node, visit);
  };

  visit(tree);
  return found;
}

describe("the em dash", () => {
  const FILES = scanned();

  it("reaches_no_reader_from_a_string_literal_or_jsx_text", () => {
    const found = FILES.flatMap(offences);

    expect(
      found.map((s) => `${s.file}:${s.line}  ${s.text}`),
      `A string the interface draws contains an em dash. The owner's rule is that the ` +
        `character never reaches a reader: replace it with a comma, a colon, a full stop ` +
        `or parentheses, and rewrite the clause where none of those reads well. It stays ` +
        `allowed in comments, which is why this scan is an AST walk rather than a search.`,
    ).toEqual([]);
  });

  it("reads_enough_of_the_tree_that_an_empty_walk_cannot_pass", () => {
    // Every assertion above compares against an empty array, and a walk that found no
    // files at all would agree with it. `glyphs.test.ts` is the cautionary tale this
    // file is written against and it makes the same check for the same reason.
    expect(FILES.length, "the walk found no source files").toBeGreaterThan(80);
    expect(FILES, "the walk is reading its own directory").toContain("src/design/themes.ts");
    expect(FILES, "the walk is reading the string catalogue").toContain("src/lib/strings.ts");
    expect(
      FILES.filter((f) => /\.test\.tsx?$/.test(f)),
      "a test file entered the scan, and its strings quote the product rather than being it",
    ).toEqual([]);
  });

  it("finds_the_character_when_it_is_put_back", () => {
    // The positive control. Without it a parser change that stopped visiting string
    // literals would turn this file green while measuring nothing, which is the exact
    // failure the header describes in the scan that came before it.
    const probe = [
      "const comment = 1;",
      `// A comment ${EM_DASH} allowed, and this must not be found.`,
      `/* A block comment ${EM_DASH} also allowed. */`,
      `const plain = "a string ${EM_DASH} found";`,
      "const tpl = `a template ${comment} " + EM_DASH + " found`;",
      `const jsx = <div>jsx text ${EM_DASH} found</div>;`,
    ].join("\n");

    const tree = ts.createSourceFile("probe.tsx", probe, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const hits: string[] = [];
    const visit = (node: ts.Node): void => {
      if (
        ts.isStringLiteral(node) ||
        ts.isNoSubstitutionTemplateLiteral(node) ||
        ts.isTemplateHead(node) ||
        ts.isTemplateMiddle(node) ||
        ts.isTemplateTail(node) ||
        ts.isJsxText(node)
      ) {
        if (node.text.includes(EM_DASH)) hits.push(node.text.trim());
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);

    expect(hits.length, `the walk found ${hits.length} of the three literals it should`).toBe(3);
    expect(
      hits.some((h) => h.includes("comment")),
      "a comment was reported, so the walk is not distinguishing code from prose about it",
    ).toBe(false);
  });
});
