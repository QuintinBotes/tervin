/**
 * Every language file, held to the English it was made from (#1039).
 *
 * `scripts/languages.mjs` prints the same facts with every key named. This file fails only on
 * what would show a person something wrong: a broken line, and a safety sentence whose English
 * has moved on. A missing line, and any other stale one, shows a little English or a little
 * old Dutch, which is what a translation always looks like between two sittings.
 */

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { LANGUAGES } from "../language";
import { STRINGS, type StringKey } from "../strings";
import { drift, mark, problems } from "./check.testkit";
import { isSafety } from "./safety";

const HERE = new URL("./", import.meta.url).pathname;
const SRC = join(HERE, "../..");
const tags = Object.keys(LANGUAGES) as (keyof typeof LANGUAGES)[];

describe("a language file", () => {
  it("every_language_file_is_offered_and_every_language_offered_has_one", () => {
    const files = readdirSync(HERE).flatMap((name) => /^([a-z]{2,3}(?:-[A-Za-z]+)?)\.ts$/.exec(name)?.[1] ?? []);
    expect(files.sort()).toEqual([...tags].sort());
    for (const tag of tags) expect(Intl.PluralRules.supportedLocalesOf(tag), tag).toHaveLength(1);
  });

  it("settings_toml_takes_exactly_the_languages_there_are", () => {
    const rust = readFileSync(join(SRC, "../../crates/tervin-app/src/settings_file.rs"), "utf8");
    const listed = /\(\s*"language",\s*Kind::OneOf\(&\[([^\]]*)\]\)/.exec(rust)?.[1];
    expect(listed?.match(/[\w-]+/g)).toEqual(["system", "en", ...tags]);
  });

  it.each(tags)("%s_says_what_the_english_says_with_the_same_variables_signs_and_commands", async (tag) => {
    const { LINES } = await LANGUAGES[tag].load();
    expect(problems(tag, STRINGS, LINES)).toEqual([]);
  });

  it.each(tags)("no_safety_sentence_in_%s_outlives_its_english_and_no_mark_of_a_reader_outlives_either", async (tag) => {
    const { LINES, READ } = await LANGUAGES[tag].load();
    const from = JSON.parse(readFileSync(join(HERE, `${tag}.english.json`), "utf8")) as Record<string, string>;
    const stale = drift(STRINGS, LINES, from).stale.filter((key) => isSafety(key as StringKey));
    const unsaid = Object.entries(READ).filter(([key, seen]) => seen !== mark(STRINGS[key as StringKey], LINES[key as StringKey] ?? "")).map(([key]) => key);
    expect([...stale, ...unsaid], `run: node scripts/languages.mjs drop ${tag}, which shows English there until it is translated again`).toEqual([]);
  });
});

describe("the check itself", () => {
  const wrong = (english: string, line: string, tag = "nl") => problems(tag, { k: english }, { k: line });

  it("a_line_that_would_mislead_is_named", () => {
    expect(wrong("Ran {n} on {host}", "{n} op {gast}")).toHaveLength(1);
    expect(wrong("{n, plural, one {# file} other {# files}}", "{n} bestanden")).toEqual([]);
    expect(wrong("{n, plural, one {# file} other {# files}}", "{n, plural, one {# bestand}}")).toHaveLength(1);
    expect(wrong("{n, plural, one {# file} other {# files}}", "{n, plural, one {# bestand} other {# bestanden}")).not.toEqual([]);
    expect(wrong("Send", "")).toHaveLength(1);
    expect(wrong("Send", "<b>Stuur</b>").join()).toContain("<b>");
    expect(wrong("Press ⌘K…", "Druk op ⌘P…")).toHaveLength(1);
    expect(wrong("Press ⌘K…", "Druk op K")).toHaveLength(1);
    expect(wrong("Run `git push` with --force", "Voer `git duw` uit met --dwang")).toHaveLength(1);
    expect(wrong(" · {n} hidden", "{n} verborgen")).toHaveLength(2);
    expect(problems("nl", {}, { gone: "weg" })).toHaveLength(1);
  });

  it("each_language_writes_the_plural_arms_it_has", () => {
    const english = "{n, plural, one {# file} other {# files}}";
    expect(wrong(english, "{n, plural, one {# plik} other {# pliku}}", "pl")).toHaveLength(2);
    expect(wrong(english, "{n, plural, one {# plik} few {# pliki} many {# plików} other {# pliku}}", "pl")).toEqual([]);
    expect(wrong(english, "{n, plural, other {# 个文件}}", "zh")).toEqual([]);
    expect(wrong(english, "{n, plural, one {# 个文件} other {# 个文件}}", "zh")).toHaveLength(1);
    // A million is `many` in French, and a count of files is not one.
    expect(wrong(english, "{n, plural, one {# fichier} other {# fichiers}}", "fr")).toEqual([]);
  });

  it("a_changed_english_sentence_is_stale_and_a_new_one_is_missing", () => {
    expect(drift({ a: "Send now", b: "New" }, { a: "Stuur", gone: "Weg" }, { a: mark("Send"), gone: mark("Gone") })).toEqual({
      missing: ["b"],
      stale: ["a", "gone"],
    });
  });

  it("a_sentence_about_an_approval_a_secret_or_what_is_sent_is_a_safety_sentence", () => {
    for (const key of ["approval.allowOnce", "approval.heading.observed", "settings.secretAddress.hint", "judge.sends", "settings.rules.effect.deny"] as const)
      expect(isSafety(key), key).toBe(true);
    expect(isSafety("app.history")).toBe(false);
  });
});

/** `t(` in the body of a module, where it runs once and keeps the language of the launch. */
function saidAtImport(path: string): string[] {
  const text = readFileSync(path, "utf8");
  if (!/\bt\(/.test(text)) return [];
  const source = ts.createSourceFile(path, text, ts.ScriptTarget.ES2022, true, path.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const found: string[] = [];
  const walk = (node: ts.Node) => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === "t")
      found.push(`${path.slice(SRC.length)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
    node.forEachChild(walk);
  };
  walk(source);
  return found;
}

it("no_module_says_a_sentence_while_it_loads_since_that_one_would_keep_the_first_language", () => {
  const files = readdirSync(SRC, { recursive: true, encoding: "utf8" }).filter((name) => /\.tsx?$/.test(name) && !/\.(test|testkit)\.tsx?$/.test(name));
  expect(files.length).toBeGreaterThan(300);
  expect(files.flatMap((name) => saidAtImport(join(SRC, name)))).toEqual([]);
}, 60_000);
