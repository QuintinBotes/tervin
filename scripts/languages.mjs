#!/usr/bin/env node
/**
 * What each language of the interface still needs, and the three edits its files get by
 * machine. `ui/src/lib/languages/README.md` says how a language is made; this is the tool it names.
 *
 *   node scripts/languages.mjs                  what is missing, stale and wrong, per language
 *   node scripts/languages.mjs todo <tag>       every missing or stale key with its English, as JSON
 *   node scripts/languages.mjs put <tag> <file> lay a JSON of key to sentence over the language
 *   node scripts/languages.mjs drop <tag>       take out every stale line, so English shows
 *   node scripts/languages.mjs unread <tag>     the safety sentences no speaker has read, as JSON
 *   node scripts/languages.mjs read <tag> <key…>  a speaker read these: take their mark away
 *
 * It sends nothing anywhere. Node reads the TypeScript itself (22.18 and later).
 */

import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { registerHooks } from "node:module";

// `safety.ts` imports "../strings" the way the bundler resolves it.
registerHooks({
  resolve: (what, context, next) => next(/^\.\.?\/.*\/?[a-z]+$/.test(what) && context.parentURL?.endsWith(".ts") ? `${what}.ts` : what, context),
});

const DIR = new URL("../ui/src/lib/languages/", import.meta.url);
const { STRINGS } = await import(new URL("../strings.ts", DIR));
const { isSafety } = await import(new URL("safety.ts", DIR));
const { drift, mark, problems } = await import(new URL("check.testkit.ts", DIR));

const [command = "status", wanted, ...rest] = process.argv.slice(2);
const tags = readdirSync(DIR).flatMap((file) => /^([a-z]{2,3}(?:-[A-Za-z]+)?)\.ts$/.exec(file)?.[1] ?? []);

const read = async (tag) => {
  const { LINES, READ } = await import(new URL(`${tag}.ts`, DIR));
  let from = {};
  try {
    from = JSON.parse(readFileSync(new URL(`${tag}.english.json`, DIR), "utf8"));
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
  }
  return { lines: { ...LINES }, seen: { ...READ }, from };
};

const row = (key, value) => {
  const one = `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`;
  return one.length <= 110 ? one : `  ${JSON.stringify(key)}:\n    ${JSON.stringify(value)},`;
};
/** In the order of `strings.ts`, so that two branches adding keys meet in the same place. */
const ordered = (record) => Object.keys(STRINGS).filter((key) => record[key] !== undefined);

function write(tag, { lines, seen, from }) {
  const body = (record) => ordered(record).map((key) => `${row(key, record[key])}\n`).join("");
  const object = (record) => (ordered(record).length === 0 ? "{}" : `{\n${body(record)}}`);
  writeFileSync(
    new URL(`${tag}.ts`, DIR),
    `// Written by scripts/languages.mjs. The words may be edited by hand; ui/src/lib/languages/README.md says how.\n` +
      `import type { LanguageFile } from "../language";\n\nexport const LINES: LanguageFile["LINES"] = ${object(lines)};\n\n` +
      `export const READ: LanguageFile["READ"] = ${object(seen)};\n`,
  );
  const hashes = ordered(lines).map((key) => `  ${JSON.stringify(key)}: ${JSON.stringify(from[key])}`).join(",\n");
  writeFileSync(new URL(`${tag}.english.json`, DIR), `{\n${hashes}\n}\n`);
}

/** A mark of what was read holds for that English and that translation only. */
const unread = ({ lines, seen }) =>
  Object.keys(lines).filter((key) => STRINGS[key] !== undefined && isSafety(key) && seen[key] !== mark(STRINGS[key], lines[key]));

if (command === "status") {
  for (const tag of tags) {
    const file = await read(tag);
    const { missing, stale } = drift(STRINGS, file.lines, file.from);
    const wrong = problems(tag, STRINGS, file.lines);
    console.log(`${tag}: ${Object.keys(file.lines).length} of ${Object.keys(STRINGS).length} keys, ${unread(file).length} safety sentences unread`);
    for (const [what, keys] of [["missing", missing], ["English changed since", stale], ["wrong", wrong]]) for (const key of keys) console.log(`  ${what}: ${key}`);
    if (wrong.length > 0) process.exitCode = 1;
  }
} else {
  if (!/^[a-z]{2,3}(-[A-Za-z]+)?$/.test(wanted ?? "")) throw new Error("Name a language, such as nl.");
  const file = tags.includes(wanted) ? await read(wanted) : { lines: {}, seen: {}, from: {} };
  const { missing, stale } = drift(STRINGS, file.lines, file.from);
  const show = (keys) => console.log(JSON.stringify(Object.fromEntries(keys.map((key) => [key, { en: STRINGS[key], now: file.lines[key] }])), null, 1));
  if (command === "todo") show([...missing, ...stale.filter((key) => STRINGS[key] !== undefined)]);
  else if (command === "unread") show(unread(file));
  else if (command === "put") {
    const added = JSON.parse(readFileSync(rest[0], "utf8"));
    const wrong = problems(wanted, STRINGS, added);
    if (wrong.length > 0) throw new Error(`Nothing was written.\n${wrong.join("\n")}`);
    for (const [key, line] of Object.entries(added)) {
      if (file.lines[key] !== line) delete file.seen[key];
      file.lines[key] = line;
      file.from[key] = mark(STRINGS[key]);
    }
    write(wanted, file);
    console.log(`${Object.keys(added).length} written`);
  } else if (command === "drop") {
    for (const key of stale) for (const record of [file.lines, file.seen, file.from]) delete record[key];
    write(wanted, file);
    console.log(`${stale.length} taken out; English shows there until they are translated again`);
  } else if (command === "read") {
    for (const key of rest) {
      if (file.lines[key] === undefined) throw new Error(`${wanted} has no line for ${key}`);
      file.seen[key] = mark(STRINGS[key], file.lines[key]);
    }
    write(wanted, file);
    console.log(`${rest.length} marked as read`);
  } else throw new Error(`There is no "${command}".`);
}
