/**
 * What a language file has to hold, read by its test and by `scripts/languages.mjs` (#1039).
 *
 * Pure, and importing nothing, because the script runs it under Node without a bundler.
 */

type Lines = { readonly [key: string]: string | undefined };

const PLURAL = /\{(\w+),\s*plural,((?:\s*\w+\s*\{[^{}]*\})+)\s*\}/g;
const ARM = /(\w+)\s*\{([^{}]*)\}/g;

/**
 * A short name for a text: FNV-1a over its UTF-16 units. Not a safeguard against anybody, only
 * a way to see that a sentence is not the one that was translated, or read, any more.
 */
export function mark(...texts: string[]): string {
  let hash = 0x811c9dc5;
  for (const unit of texts.join("\0")) hash = Math.imul(hash ^ unit.codePointAt(0)!, 0x01000193) >>> 0;
  return hash.toString(36);
}

/** The plural arms a language needs for the counts an interface shows; `other` always. */
function armsOf(tag: string): { has: Set<string>; needs: Set<string> } {
  const rules = new Intl.PluralRules(tag);
  // French and Spanish have `many` for a million and up only, which nothing here counts to.
  const needs = new Set<string>(Array.from({ length: 201 }, (_, n) => rules.select(n)));
  return { has: new Set(rules.resolvedOptions().pluralCategories), needs: needs.add("other") };
}

const sorted = (all: Iterable<string>) => [...all].sort().join(" ");
const names = (text: string) => {
  const plurals = [...text.matchAll(PLURAL)].map((m) => m[1]!);
  // An arm's own words are braces too, so the plurals go first and their arms are read alone.
  const rest = text.replace(PLURAL, (_, _name, arms: string) => [...arms.matchAll(ARM)].map((a) => a[2]).join(" "));
  return { all: sorted(new Set([...plurals, ...[...rest.matchAll(/\{(\w+)\}/g)].map((m) => m[1]!)])), rest };
};
/** The braces left when every variable is read: an unfinished plural, or English's own `{{name}}`. */
const loose = (text: string) => names(text).rest.replace(/\{\w+\}/g, "").replace(/[^{}]/g, "");
const all = (text: string, what: RegExp) => sorted([...text.matchAll(what)].map((m) => m[0]));

/** A chord with its key, arrows, dots and every other sign that is no letter, number or punctuation. */
const SIGNS = /[⌘⇧⌥⌃]+[A-Za-z0-9.,]?|[\p{S}…·•]/gu;
/** What is typed as it stands: anything between backticks, and an option. */
const TYPED = /`[^`]*`|(?<![\w-])--[a-z][\w-]*/g;

/** What is wrong with one language's lines, a sentence each. Empty is right. */
export function problems(tag: string, english: Lines, lines: Lines): string[] {
  const arms = armsOf(tag);
  const wrong: string[] = [];
  for (const [key, line] of Object.entries(lines)) {
    const source = english[key];
    const say = (what: string) => wrong.push(`${key}: ${what}`);
    if (source === undefined) {
      say("there is no such key");
      continue;
    }
    if (line === undefined || (line.trim() === "" && source.trim() !== "")) {
      say("is empty; leave the key out to show English");
      continue;
    }
    if (names(line).all !== names(source).all) say(`has {${names(line).all}} where English has {${names(source).all}}`);
    if (loose(line) !== loose(source)) say("has a brace that closes nothing");
    if (/^\s*/.exec(line)![0] !== /^\s*/.exec(source)![0] || /\s*$/.exec(line)![0] !== /\s*$/.exec(source)![0])
      say("begins or ends with another space than English");
    if (all(line, SIGNS) !== all(source, SIGNS)) say(`has the signs "${all(line, SIGNS)}" where English has "${all(source, SIGNS)}"`);
    if (all(line, TYPED) !== all(source, TYPED)) say("changes something that is typed as it stands");
    for (const tagged of line.match(/<\/?[a-z][^>]*>/gi) ?? []) if (!source.includes(tagged)) say(`has ${tagged}, which English has not`);
    for (const [, name, written] of line.matchAll(PLURAL)) {
      const here = new Set([...written!.matchAll(ARM)].map((arm) => arm[1]!));
      for (const arm of arms.needs) if (!here.has(arm)) say(`{${name}} has no "${arm}" arm`);
      for (const arm of here) if (!arms.has.has(arm)) say(`{${name}} has an arm "${arm}", which this language never uses`);
    }
  }
  return wrong;
}

/** The keys with no line, and those whose English is not the one that was translated. */
export function drift(english: Lines, lines: Lines, translatedFrom: Lines): { missing: string[]; stale: string[] } {
  return {
    missing: Object.keys(english).filter((key) => lines[key] === undefined),
    stale: Object.keys(lines).filter((key) => english[key] === undefined || translatedFrom[key] !== mark(english[key])),
  };
}
