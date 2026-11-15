/**
 * Every status dot says which kind of thing it is.
 *
 * `docs/DESIGN.md`'s rule is that colour never carries a state by itself and the state's
 * word is always beside it. Most of the product keeps it. A `.dot` is a 6px disc with no
 * text, so whether a given one obeys the rule is a question about the row around it, and
 * `docs/ACCESSIBILITY.md` records that the audit behind the current answer **was done by
 * hand**, with two source scans abandoned:
 *
 * > Two attempts at a source scan for "every dot declares itself" both matched prose
 * > inside comments and both missed a ternary that spelled its two classes out; a scan
 * > wrong in both directions is worse than an audit that says plainly how it was done.
 *
 * Both failures are failures of searching text, and both go away by asking the compiler
 * instead. An AST walk cannot match a comment, because a comment is not a node; and it
 * cannot miss a ternary, because it visits both branches. `emdash.test.ts` is the same
 * argument in this repository already.
 *
 * **What is checked is a declaration, not an outcome.** No test can read a row and decide
 * whether the word beside a dot is really the state. What it can do is require the author
 * to have said which of the two situations this is:
 *
 * - `aria-hidden="true"` means *decorative*: the state is written next to me in words, and
 *   I am the colour on it. This is the common and correct case.
 * - `role="img"` with a name means *I am the statement*: nothing else here says this, so
 *   I carry it. `docs/ACCESSIBILITY.md` lists the dots in this class.
 *
 * A dot with neither has not been considered. That is the only thing this file calls a
 * failure, and it is worth calling one because a bare `<span>` is not in the
 * accessibility tree at all, so a forgotten dot is not a weak announcement, it is silence.
 *
 * The 29 sites this found on its first run were all in that third state. None of them
 * were wrong, most were beside their own word already, and the attribute is what turns
 * "somebody looked at this" from a paragraph in a document into something a ninth dot has
 * to answer.
 */

import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";

/** `ui/src`, two levels up from `ui/src/design/`. */
const SRC = join(new URL("./", import.meta.url).pathname, "..");

/** Every component file, test files excluded: their markup quotes the product. */
function components(): string[] {
  const walk = (dir: string): string[] =>
    readdirSync(join(SRC, dir), { withFileTypes: true }).flatMap((entry) => {
      const path = `${dir}/${entry.name}`;
      if (entry.isDirectory()) return walk(path);
      if (!/\.tsx$/.test(entry.name)) return [];
      if (/\.test\.tsx$/.test(entry.name)) return [];
      return [path];
    });
  return walk(".").sort();
}

interface Dot {
  readonly file: string;
  readonly line: number;
  readonly declared: boolean;
  readonly classes: string;
}

/** The JSX attribute of that name on an element, opening or self-closing. */
function attribute(element: ts.JsxSelfClosingElement | ts.JsxElement, name: string) {
  const attributes = ts.isJsxSelfClosingElement(element)
    ? element.attributes
    : element.openingElement.attributes;
  return attributes.properties.find(
    (property) => ts.isJsxAttribute(property) && property.name.getText() === name,
  ) as ts.JsxAttribute | undefined;
}

/** Whatever the attribute's value reads as, literal or expression, as source text. */
function valueOf(attribute: ts.JsxAttribute | undefined, tree: ts.SourceFile): string {
  const initializer = attribute?.initializer;
  if (!initializer) return "";
  if (ts.isStringLiteral(initializer)) return initializer.text;
  if (ts.isJsxExpression(initializer) && initializer.expression) {
    return initializer.expression.getText(tree);
  }
  return "";
}

/** Every element in one file whose `className` can produce a `dot` class. */
function dotsIn(file: string): Dot[] {
  const source = readFileSync(join(SRC, file), "utf8");
  if (!source.includes("dot")) return [];

  const tree = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const found: Dot[] = [];

  const visit = (node: ts.Node): void => {
    if (ts.isJsxSelfClosingElement(node) || ts.isJsxElement(node)) {
      const classes = valueOf(attribute(node, "className"), tree);
      // The bare class and the toned ones. `dot-${tone}` is caught by the second half,
      // which is the shape a text scan gets wrong in the easy direction.
      if (/(^|[^\w-])dot([^\w-]|$)/.test(classes) || /\bdot-/.test(classes)) {
        const hidden = valueOf(attribute(node, "aria-hidden"), tree);
        const role = valueOf(attribute(node, "role"), tree);
        const named =
          attribute(node, "aria-label") !== undefined ||
          attribute(node, "aria-labelledby") !== undefined;
        const { line } = tree.getLineAndCharacterOfPosition(node.getStart(tree));
        found.push({
          file,
          line: line + 1,
          // `role` is read as text rather than compared to "img", because several sites
          // compute it: `role={activity ? "img" : undefined}` is a dot that is the
          // statement only sometimes, and it carries its name the same way.
          declared: hidden !== "" || (role.includes("img") && named),
          classes: classes.replace(/\s+/g, " ").trim().slice(0, 70),
        });
      }
    }
    ts.forEachChild(node, visit);
  };

  visit(tree);
  return found;
}

describe("the status dots", () => {
  const FILES = components();
  const DOTS = FILES.flatMap(dotsIn);

  it("every_dot_says_whether_it_is_the_state_or_only_the_colour_on_it", () => {
    const undeclared = DOTS.filter((d) => !d.declared);

    expect(
      undeclared.map((d) => `${d.file}:${d.line}  ${d.classes}`),
      `A dot carries neither \`aria-hidden="true"\` nor \`role="img"\` with a name, so ` +
        `nothing says which it is. Add \`aria-hidden="true"\` when the state is written ` +
        `in words beside it, which is the common case and the design's own rule. Add ` +
        `\`role="img"\` and a name when the dot is the whole statement, and list it in ` +
        `docs/ACCESSIBILITY.md. A bare span is not in the accessibility tree at all, so ` +
        `a dot nobody decided about is silence rather than a weak announcement.`,
    ).toEqual([]);
  });

  it("reads_enough_of_the_tree_that_an_empty_walk_cannot_pass", () => {
    // The assertion above compares against an empty array and a walk that found nothing
    // would agree with it. This is the same guard `emdash.test.ts` and `glyphs.test.ts`
    // carry, and it is the one that matters most here: the two scans this file replaces
    // failed by measuring the wrong thing rather than by measuring nothing, and a third
    // that measured nothing would look identical to a clean result.
    expect(FILES.length, "the walk found no component files").toBeGreaterThan(40);
    // Spec 048 phase 7 redrew most dots as a glyph and a word, which leaves nine; the
    // floor stays under them so a walk that read nothing still fails.
    expect(DOTS.length, "the walk found no dots at all").toBeGreaterThan(5);
    expect(
      FILES.filter((f) => /\.test\.tsx$/.test(f)),
      "a test file entered the scan, and its markup quotes the product rather than being it",
    ).toEqual([]);

    // And the walk reaches the Glow library, which is a second directory rather than a
    // second component. A walk that stopped recursing would go on passing every assertion
    // above, because a scan that reads nothing agrees with an empty list, so the files are
    // named, with the *answer* each of them gives beside it.
    //
    // Four dots and both answers are represented, which is what makes this more than a path
    // check. The pill's, the toast's and the diff badge's are decorative: each has its state
    // written in words immediately beside it, so announcing the dot would say the same thing
    // twice in a less useful way. The timeline's is the rarer answer, `role="img"` with a
    // name, and it has to be: an event on a 48px track has no word beside it at all, so the
    // dot is the whole statement and its kind would otherwise be carried by colour alone.
    expect(
      DOTS.filter((d) => d.file.startsWith("./design/glow/")).map((d) => {
        // The first two class names and the answer. `classes` holds the whole expression,
        // which for the timeline is a template literal with a ternary in it, and comparing
        // that would make this assertion fail for a whitespace change inside the component.
        const named = d.classes.replace(/[`"']/g, "").trim().split(/\s+/).slice(0, 2).join(" ");
        return `${d.file.slice("./design/glow/".length)} ${named} ${
          d.declared ? "declared" : "silent"
        }`;
      }),
      "the walk no longer reaches every Glow component that draws a dot",
    ).toEqual([
      "Pill.tsx dot glow-pill-dot declared",
      // `Timeline.tsx` was the third and the `role="img"` answer; phase 7 moved it to
      // `design/tervin/Timeline.tsx`, so only the decorative answer is represented here.
      "Toast.tsx dot glow-toast-dot declared",
    ]);
  });

  it("finds_a_dot_written_as_a_ternary_and_ignores_one_written_in_a_comment", () => {
    // The positive control, and it is the two failures `docs/ACCESSIBILITY.md` describes,
    // written as a probe. A scan that regressed to matching text would fail one of these
    // in each direction rather than quietly reporting a clean tree.
    const probe = [
      "const x = true;",
      '// A comment mentioning className="dot dot-amber" which must not be found.',
      '/* Another: <span className="dot dot-red" /> in prose. */',
      'const a = <span className="dot dot-amber" aria-hidden="true" />;',
      'const b = <span className={`dot ${x ? "dot-green" : "dot-muted"}`} />;',
      'const c = <span className={`dot dot-${x}`} />;',
      'const d = <span className="row" />;',
    ].join("\n");

    const tree = ts.createSourceFile("probe.tsx", probe, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    const hits: string[] = [];
    const visit = (node: ts.Node): void => {
      if (ts.isJsxSelfClosingElement(node) || ts.isJsxElement(node)) {
        const classes = valueOf(attribute(node, "className"), tree);
        if (/(^|[^\w-])dot([^\w-]|$)/.test(classes) || /\bdot-/.test(classes)) hits.push(classes);
      }
      ts.forEachChild(node, visit);
    };
    visit(tree);

    // Three: the plain one, the ternary, and the computed tone. Not the two in comments,
    // and not the `row`.
    expect(hits).toHaveLength(3);
    expect(hits.some((h) => h.includes("?")), "the ternary form was missed").toBe(true);
    expect(hits.some((h) => h.includes("${x}")), "the computed tone was missed").toBe(true);
  });
});
