/**
 * No English glued onto a translated sentence.
 *
 * The parity test sees that every key has its line in every language, and it cannot see a
 * word the code adds beside one: a plural "s", " and " between two names, "checking" handed
 * to a sentence as its value. Those read right in English and wrong in every other language.
 * So this reads the sources for the forms it took: English beside `t(...)` in a template, a
 * sum, a choice, a list or markup, an English word as a value of `t(...)`, a list joined with
 * an English word, and a word given its "s" by hand.
 *
 * What it cannot see: a word that reaches `t(...)` through a variable or a function. The
 * second half reads some sentences that took theirs that way, in Dutch.
 */
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { LINES } from "./languages/nl";
import { describeStepRun, type StepRun } from "./steprunner";
import { describeBroadcast } from "./store";
import { listed, speak } from "./strings";
import { withNodes } from "./withnodes";

const SRC = join(new URL("./", import.meta.url).pathname, "..");
const WORD = /\p{L}{2,}/u;

/** Words that are the same in every language: a name, a file, a command. Keyed `file: words`. */
const NAMES = new Set([
  "components/ApprovalSheet.tsx: rm -rf ./build",
  "components/ApprovalSheet.tsx: rm -rf /",
  "components/ProjectInstructions.tsx: CLAUDE.md",
  "components/TabTemplates.tsx: {{name}}",
  "components/TerminalPane.tsx: tmux -CC",
  "components/UniversalSearch.tsx: cd",
  "lib/attach.ts: PNG | JPEG",
  "lib/reviewvoice.ts: review-voice:",
  "surfaces/agents/Assistant.tsx: Thread",
  "surfaces/board/ScfView.tsx: scf-cli",
  "surfaces/board/StartScf.tsx: scf-cli",
  "surfaces/review/useCheck.ts: Ponytail",
]);

function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "languages" ? [] : sources(path);
    return /\.tsx?$/.test(entry.name) && !/\.(test|testkit|d)\.tsx?$/.test(entry.name) ? [path] : [];
  });
}

const isT = (node: ts.Node): node is ts.CallExpression =>
  ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "t";

/** Whether a `t(...)` is part of what this puts on the screen as one text. */
function translated(node: ts.Node): boolean {
  if (isT(node)) return true;
  if (ts.isFunctionLike(node) || ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) return false;
  return ts.forEachChild(node, (child) => translated(child) || undefined) ?? false;
}

/** The literal pieces an expression can come to. */
function literals(node: ts.Node): string[] {
  if (ts.isParenthesizedExpression(node) || ts.isSpreadElement(node)) return literals(node.expression);
  if (ts.isConditionalExpression(node)) return [...literals(node.whenTrue), ...literals(node.whenFalse)];
  if (ts.isArrayLiteralExpression(node)) return node.elements.flatMap(literals);
  if (ts.isStringLiteralLike(node)) return [node.text];
  if (ts.isTemplateExpression(node)) {
    return [node.head.text, ...node.templateSpans.flatMap((span) => [...literals(span.expression), span.literal.text])];
  }
  if (ts.isBinaryExpression(node)) {
    const by = node.operatorToken.kind;
    if (by === ts.SyntaxKind.AmpersandAmpersandToken) return literals(node.right);
    if ([ts.SyntaxKind.PlusToken, ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken].includes(by)) {
      return [...literals(node.left), ...literals(node.right)];
    }
  }
  return [];
}

function glued(name: string, text: string): string[] {
  const src = ts.createSourceFile(name, text, ts.ScriptTarget.ES2022, true, name.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found = new Set<string>();
  const report = (pieces: string[]) => {
    const words = pieces.map((piece) => piece.trim()).filter((piece) => WORD.test(piece));
    if (words.length > 0) found.add(`${name}: ${words.join(" | ")}`);
  };
  const visit = (node: ts.Node): void => {
    if (ts.isTemplateExpression(node) || ts.isConditionalExpression(node)
      || (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken)
      || (ts.isArrayLiteralExpression(node) && ts.isPropertyAccessExpression(node.parent) && node.parent.name.text === "join")) {
      if (translated(node)) report(literals(node));
    }
    if (ts.isJsxElement(node) || ts.isJsxFragment(node)) {
      const said = node.children.flatMap((child) => ts.isJsxExpression(child) && child.expression ? [child.expression] : []);
      if (said.some(translated)) report(node.children.flatMap((child) => ts.isJsxText(child) ? [child.text.replace(/&\w+;/g, "")] : ts.isJsxExpression(child) && child.expression ? literals(child.expression) : []));
    }
    if (isT(node) && node.arguments[1] && ts.isObjectLiteralExpression(node.arguments[1])) {
      for (const value of node.arguments[1].properties) if (ts.isPropertyAssignment(value)) report(literals(value.initializer));
    }
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === "join"
      && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) report([node.arguments[0].text]);
    if (ts.isConditionalExpression(node) && ts.isStringLiteralLike(node.whenTrue) && ts.isStringLiteralLike(node.whenFalse)) {
      const [one, many] = [node.whenTrue.text, node.whenFalse.text];
      if (`${one}s` === many || `${many}s` === one) found.add(`${name}: ${one || many} by hand`);
    }
    ts.forEachChild(node, visit);
  };
  visit(src);
  return [...found];
}

describe("English beside a translated sentence", () => {
  it("no_file_glues_an_english_word_onto_a_translated_sentence", () => {
    const found = sources(SRC).flatMap((path) => glued(relative(SRC, path), readFileSync(path, "utf8")));
    expect(found.filter((line) => !NAMES.has(line)), "write one whole sentence in strings.ts, with an ICU plural for a count and `listed` for a list; only a name goes in NAMES").toEqual([]);
    expect([...NAMES].filter((line) => !found.includes(line)), "an exception for nothing").toEqual([]);
  });

  it("finds_each_form_the_glue_took", () => {
    for (const [form, source] of Object.entries({
      template: "const a = `${t('a.b')} names ${x}`;",
      sum: "const a = t('a.b') + ' files';",
      choice: "const a = x ? t('a.b') : 'running';",
      list: "const a = [t('a.b'), 'names'].join(' ');",
      markup: "const a = <p>{t('a.b')} files</p>;",
      value: "const a = t('a.b', { word: x ? 'rebase' : 'merge' });",
      joined: "const a = names.join(' and ');",
      plural: "const a = `${n} ${n === 1 ? 'file' : 'files'}`;",
      suffix: "const a = `file${n === 1 ? '' : 's'}`;",
    })) expect(glued("a.tsx", source), form).toHaveLength(1);
    expect(glued("a.tsx", "const a = <p>{t('a.b', { n })}: {name}</p>;")).toEqual([]);
  });
});

describe("a sentence with a count, a list or a word in it", () => {
  const run = (phase: StepRun["phase"]) =>
    ({ name: "Bouw", at: 0, phase, steps: [{ command: "make" }], outcome: null } as unknown as StepRun);

  it("reads_as_it_did_in_english", () => {
    expect(listed(["a", "b", "c"])).toBe("a, b and c");
    expect(describeBroadcast(3, 0, 0)).toBe("Broadcast · 3 panes");
    expect(describeBroadcast(1, 0, 0)).toBe("Broadcast · 1 pane");
  });

  describe("in Dutch", () => {
    beforeAll(() => speak({ tag: "nl", lines: LINES, unread: () => false }));
    afterAll(() => speak(null));

    it("joins_a_list_with_its_own_word", () => expect(listed(["a", "b", "c"])).toBe("a, b en c"));

    it("counts_the_panes_a_broadcast_reaches", () => {
      expect(describeBroadcast(3, 0, 0)).toMatch(/3 panelen/);
      expect(describeBroadcast(3, 1, 0)).not.toMatch(/\b(of|panes|exited)\b/);
    });

    it("says_what_a_run_is_doing", () => {
      expect(describeStepRun(run("gating"))).toMatch(/controleert/);
      expect(describeStepRun(run("running"))).not.toMatch(/checking|running|step/);
    });
  });

  it("puts_a_control_where_the_sentence_has_it", () => {
    const drawn = (sentence: string) => renderToStaticMarkup(createElement("p", null, ...withNodes(sentence, { "{file}": createElement("code", null, "a.md") })));
    expect(drawn("Read {file} first.")).toBe("<p>Read <code>a.md</code> first.</p>");
    expect(drawn("{file} eerst lezen.")).toBe("<p><code>a.md</code> eerst lezen.</p>");
  });
});
