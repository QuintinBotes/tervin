/**
 * Every custom property the interface reads has to resolve.
 *
 * This is a test for a failure mode CSS gives no error channel for. A declaration
 * whose value contains an undefined `var()` is dropped at parse time: no console
 * warning, no exception, and no visible difference from a property that was never
 * written. The palette, the approval sheet, Settings and directory jump all asked
 * for `--radius-lg`, nothing defined it, and all four rendered with square corners
 * for as long as nobody looked closely. Three list overlays asked for
 * `--tervin-hover` and their selected row lost its fill entirely, leaving a 2px
 * teal left border as the only mark of which row Enter would act on.
 *
 * Like `reachable.test.ts` this is the test for the class rather than an instance,
 * and it is static because that is where the evidence is: the name is written in a
 * source file and defined in a source file, and matching the two sets needs no DOM.
 *
 * What it cannot check is whether a resolved value is the *right* value. No headless
 * browser is wired up in this project, so nothing here verifies that an overlay's
 * corner is 8px rather than 40px. That remains a screenshot's job.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = join(new URL("./", import.meta.url).pathname, "..");

/**
 * A `var(--name)` read. The optional second group catches an interpolated name —
 * `var(--tervin-${tone})` — which the plain match cannot resolve.
 */
const REFERENCE = /var\(\s*(--[A-Za-z0-9_-]+)(\$\{)?/g;

/**
 * The same read taken apart: the literal prefix, the expression, and any literal
 * suffix. Everything the expression can expand to is resolved below and audited
 * exactly like a name that was written out in full.
 */
const INTERPOLATED =
  /var\(\s*(--[A-Za-z0-9_-]*)\$\{([^{}]*)\}([A-Za-z0-9_-]*)\s*\)/g;

/** A custom property declared in a stylesheet. */
const CSS_DEFINITION = /^\s*(--[A-Za-z0-9_-]+)\s*:/gm;

/**
 * A custom property written from TypeScript, either through `setProperty` directly
 * or through the one-word `set` helper `applyTheme` uses for its twenty tokens.
 */
const TS_DEFINITION = /(?:setProperty|\bset)\(\s*["'](--[A-Za-z0-9_-]+)["']/g;

interface Audit {
  /** Property name to the files that read it. */
  used: Map<string, Set<string>>;
  defined: Set<string>;
  /** `file: name` for every name a template literal can assemble at runtime. */
  interpolated: string[];
  fileCount: number;
}

/**
 * Every value a template interpolation inside a `var()` can expand to.
 *
 * The names in question are not written anywhere, so nothing else in this file can
 * see them: `var(--tervin-${tone === "muted" ? "line" : tone})` reads three or four
 * properties depending on a value, and an undefined one among them drops the whole
 * declaration in exactly the silent way the docblock describes. Recording the call
 * site instead — which this test did — proves only that a person once looked at it,
 * and goes on passing after the expression is changed to name something that does
 * not exist.
 *
 * Conditions are not evaluated, only the branches, so the result is a superset: a
 * ternary whose test can never be true still contributes its arm. That is the safe
 * direction — every name it yields has to be defined, and an unreachable one being
 * defined costs nothing.
 *
 * Anything that is not a string, a ternary or a `const` in the same file throws. A
 * resolver that quietly returned nothing for a shape it did not know would put the
 * hole back where it was, one level further down.
 */
function expansions(expression: string, source: string, seen = new Set<string>()): string[] {
  const text = expression.trim();

  // No quote inside, so `"a" + "b"` is not read as one string containing `" + "`.
  const literal = /^(["'])([^"']*)\1$/.exec(text);
  if (literal) return [literal[2]!];

  const branch = ternary(text);
  if (branch) {
    // A copy per branch. `seen` guards against a const defined in terms of itself,
    // and that is a property of one path down the expression — sharing the set would
    // make `x ? a : a` look like a cycle because the second arm had been here before.
    return [
      ...expansions(branch.consequent, source, new Set(seen)),
      ...expansions(branch.alternate, source, new Set(seen)),
    ];
  }

  if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(text)) {
    if (seen.has(text)) throw new Error(`\`${text}\` is defined in terms of itself`);
    seen.add(text);
    const binding = new RegExp(`\\bconst\\s+${text}\\s*=\\s*([^;]+);`).exec(source);
    if (!binding) {
      throw new Error(
        `\`${text}\` is interpolated into a var() but is not a \`const\` in the same ` +
          `file, so its values cannot be read from here. Write the names out, or ` +
          `teach this resolver the shape.`,
      );
    }
    return expansions(binding[1]!, source, seen);
  }

  throw new Error(
    `\`${text}\` is interpolated into a var() and is neither a string, a ternary, ` +
      `nor a local const. Every name it can produce has to be checked against the ` +
      `defined set, so either simplify the expression or widen this resolver.`,
  );
}

/** Split `a ? b : c` at its own `?` and `:`, ignoring nested and unrelated ones. */
function ternary(text: string): { consequent: string; alternate: string } | null {
  let depth = 0;
  let quote = "";
  let question = -1;

  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
    if ("([{".includes(c)) { depth++; continue; }
    if (")]}".includes(c)) { depth--; continue; }
    if (depth !== 0) continue;
    // `?.` is optional chaining and `??` is a default; neither opens a ternary.
    if (c === "?" && text[i + 1] !== "." && text[i + 1] !== "?" && text[i - 1] !== "?") {
      question = i;
      break;
    }
  }
  if (question < 0) return null;

  // The matching colon is the first at depth zero with no unclosed `?` before it.
  let pending = 0;
  quote = "";
  depth = 0;
  for (let i = question + 1; i < text.length; i++) {
    const c = text[i]!;
    if (quote) {
      if (c === "\\") i++;
      else if (c === quote) quote = "";
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
    if ("([{".includes(c)) { depth++; continue; }
    if (")]}".includes(c)) { depth--; continue; }
    if (depth !== 0) continue;
    if (c === "?" && text[i + 1] !== "." && text[i + 1] !== "?") { pending++; continue; }
    if (c === ":") {
      if (pending === 0) {
        return {
          consequent: text.slice(question + 1, i),
          alternate: text.slice(i + 1),
        };
      }
      pending--;
    }
  }
  throw new Error(`\`${text}\` opens a ternary with no matching \`:\``);
}

/**
 * Every source file that can read or define a custom property.
 *
 * Test files are excluded, this one included: a test names properties in prose and
 * in the patterns it matches with, none of which any browser ever parses.
 */
function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.(tsx?|css)$/.test(entry.name) && !entry.name.includes(".test.")) {
      out.push(path);
    }
  }
  return out;
}

function audit(): Audit {
  const used = new Map<string, Set<string>>();
  const defined = new Set<string>();
  const interpolated: string[] = [];
  const files = walk(SRC);

  for (const file of files) {
    const text = readFileSync(file, "utf8");
    const short = file.slice(SRC.length + 1);

    const read = (name: string) => {
      const readers = used.get(name) ?? new Set<string>();
      readers.add(short);
      used.set(name, readers);
    };

    let dynamicReads = 0;
    for (const [, name, dynamic] of text.matchAll(REFERENCE)) {
      if (dynamic) dynamicReads++;
      else read(name!);
    }

    // Resolved reads join `used`, so an expansion that names nothing fails the same
    // assertion a name written out in full would. The count is checked against the
    // detection above: an interpolation whose expression contains a brace does not
    // match `INTERPOLATED`, and without this it would vanish rather than fail.
    let resolvedReads = 0;
    for (const [, prefix, expression, suffix] of text.matchAll(INTERPOLATED)) {
      resolvedReads++;
      for (const value of expansions(expression!, text)) {
        const name = `${prefix}${value}${suffix}`;
        read(name);
        interpolated.push(`${short}: ${name}`);
      }
    }

    if (resolvedReads !== dynamicReads) {
      throw new Error(
        `${short} has ${dynamicReads} interpolated var() reads but only ` +
          `${resolvedReads} could be taken apart. The unhandled one is invisible to ` +
          `every assertion in this file.`,
      );
    }

    if (file.endsWith(".css")) {
      for (const [, name] of text.matchAll(CSS_DEFINITION)) defined.add(name!);
    } else {
      for (const [, name] of text.matchAll(TS_DEFINITION)) defined.add(name!);
    }
  }

  return { used, defined, interpolated, fileCount: files.length };
}

describe("the design tokens the interface reads", () => {
  const { used, defined, interpolated, fileCount } = audit();

  it("resolves every property name a surface reads", () => {
    const undefinedNames = [...used.entries()]
      .filter(([name]) => !defined.has(name))
      .map(([name, readers]) => `${name} — read by ${[...readers].sort().join(", ")}`)
      .sort();

    expect(
      undefinedNames,
      `These names are read but never defined. CSS drops the whole declaration when a ` +
        `var() is unresolved, so each one is a control silently rendering without the ` +
        `radius, colour or size it asked for. Define it in design/base.css, or in ` +
        `applyTheme if it is a colour.`,
    ).toEqual([]);
  });

  it("expands a property name assembled at runtime into the names it can produce", () => {
    // The record of what the resolver got, so a change to the expression is visible
    // as a change to this list rather than as a silent difference in what is checked.
    // Each of these is also in `used`, so the assertion above is the one that fails if
    // an expansion names nothing — proved by pointing the sheet's border at a token
    // that does not exist and watching that test, not this one, go red.
    //
    // `--tervin-muted` is here and is not reachable: the expression takes the "line"
    // arm precisely when `tone` is `"muted"`. The resolver reads branches and not
    // conditions, so it over-collects, which costs a defined token and no accuracy
    // anywhere it matters.
    //
    // The inspector's permission card is the same four names from the same expression,
    // and that is the point rather than a duplication to remove: it is the second
    // rendering of one request, so it borders itself from the same risk level with the
    // same tokens. Two lists that could drift would be two answers to "what does a
    // critical request look like".
    expect(
      interpolated.sort(),
      `The names an interpolated custom property can expand to changed.`,
    ).toEqual([
      "components/ApprovalSheet.tsx: --tervin-amber",
      "components/ApprovalSheet.tsx: --tervin-line",
      "components/ApprovalSheet.tsx: --tervin-muted",
      "components/ApprovalSheet.tsx: --tervin-red",
      "components/ContextInspector.tsx: --tervin-amber",
      "components/ContextInspector.tsx: --tervin-line",
      "components/ContextInspector.tsx: --tervin-muted",
      "components/ContextInspector.tsx: --tervin-red",
    ]);
  });

  it("accounts for every defined property name that no surface reads", () => {
    const unread = [...defined].filter((name) => !used.has(name)).sort();

    // Drift in the other direction, and the only half of it that is not a bug: an
    // unread token renders nothing wrong, it just sits there. So this is a report
    // rather than a defect check — but it is still an assertion, not a warning, for
    // the same reason the interpolated list above is. A name joining this set needs
    // the line explaining why it survives written by whoever added it, and a name
    // leaving it has either found a reader or become dead. Both want a person.
    expect(
      unread,
      `The set of defined-but-unread custom properties changed. Nothing is rendering ` +
        `wrong — no declaration is dropped by this — but every unread token needs a ` +
        `reason to stay. Add the name here with its line, or delete the token.`,
    ).toEqual([
      // The 24px control rung. 22, 26 and 28 are each read by base.css; 24 is the
      // one gap, kept so the height scale is defined whole rather than grown a rung
      // at a time. Spec 22 records it as belonging to the surfaces specs 20 and 21
      // build — which is that spec's claim about work not done yet, not an
      // observation, and nothing here can confirm it.
      "--h-24",
      // 180ms and 220ms. Every transition in the product today is `--motion-fast`,
      // so neither of these has ever timed anything. Same reasoning as `--h-24`:
      // the scale is complete, its upper rungs are undrawn.
      "--motion-base",
      "--motion-slow",
      // 12px. Spec 22 names this the macOS notification's corner, deliberately
      // foreign to Tervin's own radius scale (4 / 5 / 6 / 8 / 10) because a native
      // surface has to match the system it sits on rather than this product. That
      // is why it must not be folded into the scale to make this list shorter — the
      // separation is the point of the token.
      "--radius-system",
      // 18px, the top of the spacing scale. Nothing is spaced that far apart yet.
      "--sp-8",
      //
      // The three below are a different category from everything above. They are not
      // future surfaces — they are a second channel. `applyTheme` writes all four
      // terminal colours as custom properties, but only `--tervin-terminal-bg` is
      // read back through CSS (SettingsPanel.tsx:196, TerminalPane.tsx:663,685).
      // The cursor, selection and foreground reach xterm.js through `toXtermTheme`,
      // which reads `Theme.surface` directly and never touches the DOM. So these
      // three are live values with a working consumer and no CSS reader at all.
      //
      // The honest statement is that `applyTheme` writes custom properties no
      // stylesheet reads. Deleting the three writes would change nothing visible
      // today; keeping them means a stylesheet that wants the cursor colour can have
      // it without importing the theme module. That is a spec 20 call, not this
      // slice's, and either way this list must not read as "pending surface work".
      "--tervin-cursor",
      "--tervin-selection",
      "--tervin-terminal-fg",
      // 27px and 18px, the two rungs above `--text-title`. The largest type the
      // product renders is 16px, so the top of the scale has never been drawn.
      "--text-page",
      "--text-section",
    ]);
  });

  it("scans enough of the interface that a broken walk cannot pass silently", () => {
    // Without this, a path mistake makes every assertion above compare two empty sets
    // and the file reports success while checking nothing.
    expect(fileCount).toBeGreaterThan(20);
    expect(used.size).toBeGreaterThan(40);
    expect(defined.size).toBeGreaterThan(40);
  });
});
