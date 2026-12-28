/**
 * A source file with its sentences back in place, for the tests that read sources as text.
 *
 * Those tests find what a surface says by reading the literal in the file that draws it: the
 * empty states, a header's one line, the text of a column. The sentences are in `strings.ts`
 * since #1039 and the files hold a key, so this puts each key's English where `t` names it,
 * in the shape a hand would have written it: bare text between tags, a string in an
 * attribute, a template where there is a value. A plural is written in its `other` arm. What
 * a test asserts about a file is then still asserted about what that file says.
 */

import { readFileSync } from "node:fs";
import { STRINGS } from "./strings";

const PLURAL = /\{(\w+),\s*plural,(?:\s*\w+\s*\{[^{}]*\})*?\s*other\s*\{([^{}]*)\}\s*\}/g;

/** Past the string that opens at `at`, whatever quotes it. */
function pastString(text: string, at: number): number {
  let i = at + 1;
  for (; i < text.length && text[i] !== text[at]; i++) {
    if (text[i] === "\\") i++;
    else if (text[at] === "`" && text.startsWith("${", i)) i = pastBraces(text, i + 1) - 1;
  }
  return i + 1;
}

/** Past the bracket that closes the one at `at`. */
function pastBraces(text: string, at: number): number {
  let depth = 0;
  for (let i = at; i < text.length; i++) {
    const c = text[i]!;
    if (c === '"' || c === "'" || c === "`") i = pastString(text, i) - 1;
    else if ("{([".includes(c)) depth++;
    else if ("})]".includes(c) && --depth === 0) return i + 1;
  }
  throw new Error(`no closing bracket for the one at ${at}`);
}

/** `{ a, b: f(x) }` as name and expression. */
function named(object: string): Map<string, string> {
  const vars = new Map<string, string>();
  let from = 1;
  for (let i = 1; i < object.length; i++) {
    const c = object[i]!;
    if (c === '"' || c === "'" || c === "`") i = pastString(object, i) - 1;
    else if ("{([".includes(c)) i = pastBraces(object, i) - 1;
    else if (c === "," || i === object.length - 1) {
      const [, name, value] = /^\s*(\w+)(?:\s*:\s*([\s\S]*?))?\s*$/.exec(object.slice(from, i)) ?? [];
      if (name) vars.set(name, value ?? name);
      from = i + 1;
    }
  }
  return vars;
}

function asWritten(source: string): string {
  let out = "";
  let at = 0;
  for (const call of source.matchAll(/(?<![\w.])(?:t|say)\(\s*"([^"]+)"/g)) {
    const key = call[1]!;
    if (call.index < at || !Object.hasOwn(STRINGS, key)) continue;
    const end = pastBraces(source, source.indexOf("(", call.index));
    const open = source.indexOf("{", call.index + call[0].length);
    const vars = open !== -1 && open < end ? named(asWritten(source.slice(open, pastBraces(source, open)))) : new Map<string, string>();
    const before = source.slice(at, call.index);
    const child = /(^|[^=$(:,?])\{\s*$/.test(before) && /^\s*\}/.test(source.slice(end));
    const inTemplate = before.endsWith("${") && source[end] === "}";
    const attribute = /=\{\s*$/.test(before) && /^\s*\}/.test(source.slice(end));
    const hole = (name: string) => (vars.has(name) ? `${child ? "" : "$"}{${vars.get(name)}}` : `{${name}}`);
    const english = STRINGS[key as keyof typeof STRINGS]
      .replace(PLURAL, (_, name: string, other: string) => other.replace(/#/g, hole(name)))
      .replace(/(?<!\$)\{(\w+)\}/g, (whole, name: string) => (vars.has(name) ? hole(name) : whole));
    const lines = "\n".repeat(source.slice(call.index, end).split("\n").length - 1);
    const quoted = vars.size > 0 ? `\`${english}\`` : JSON.stringify(english);
    const wrapped = child || inTemplate || (attribute && vars.size === 0);
    out += wrapped ? before.replace(/\$?\{\s*$/, "") : before;
    out += (child || inTemplate ? english : quoted) + lines;
    at = wrapped ? source.indexOf("}", end) + 1 : end;
  }
  return (out + source.slice(at))
    .replace(/\bget (\w+|"[^"]+")\(\)(?:: [^{]+)? \{ return (.*); \}/g, "$1: $2")
    .replace(/\{" "\}/g, " ");
}

/** The file at `path`, with every sentence where its key is. */
export const readAsWritten = (path: string): string => asWritten(readFileSync(path, "utf8"));
