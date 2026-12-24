/**
 * Every value exported from `ui/src/lib` must be reachable from outside its own module.
 *
 * This is the test for the class of bug rather than an instance of it, and it is the
 * sibling of `components/reachable.test.ts` — same shape, one level down. A component
 * nobody imports is dead; a function nobody calls is dead in exactly the same way and is
 * harder to see, because it sits in a file full of live code and reads as part of a set.
 *
 * That is how it happened here. `api.ts` carried fourteen typed wrappers — `blockGet`,
 * `gitBranches`, `rulesAdd`, `threadStop`, `pathIndexRebuild` and nine more — each with a
 * registered Tauri command behind it and no caller anywhere. Every one type-checked, and
 * `ipc.registered.test.ts` was green because that test asks whether an invoked command
 * exists, never whether an existing wrapper is invoked. A survey of the codebase read the
 * file and concluded the features were built. Separately, `renderer.ts` exported
 * `forceRenderer`, `rendererFellBack` and `resetRendererFallback`, which is the entire way
 * back up the renderer fallback ladder, and nothing in the interface called any of them —
 * so a machine that crashed once stayed on the slow renderer for good.
 *
 * THE RULE, and why it is not the one the spec asked for. Spec 01.8 says "no exported
 * symbol in `ui/src/lib` is unreferenced". Taken literally that demands the deletion of
 * `parseChord`, `evenSizes`, `paneCount`, `wordStart`, `SESSION_VERSION` and a dozen more
 * that are referenced only by their own tests — which is exactly what pure logic split out
 * of a component is *for*, and deleting them would push that logic back into the
 * components where it cannot be tested at all. So the rule encoded here is:
 *
 *   an exported value must be referenced by another shipping file, or by a test.
 *
 * That catches everything the literal rule would and nothing it should not. A symbol
 * referenced only inside its own module is caught too: the function is alive, but its
 * `export` is dead, and dropping the keyword is the fix.
 *
 * WHAT THIS DOES NOT CHECK, stated rather than left to be discovered: type-only exports —
 * `export type`, `export interface`. `api.ts` is a deliberate mirror of the `serde` shapes
 * on the Rust side, and 32 of its 84 types are named by no TypeScript call site today.
 * Deciding which of those document a boundary and which are debris is a judgement per
 * entry rather than a rule, and it is not this test's. A type carries no code, so it
 * cannot be the "built and unreachable" bug this exists for — it can only be stale
 * documentation, which is a different problem with a different fix.
 *
 * HOW A REFERENCE IS FOUND. A file counts as referring to a symbol when it imports the
 * declaring module *and* contains the symbol as a whole word. Both halves are needed. The
 * import alone is not enough — thirty-three files import `api`. The word alone is not
 * enough either — it would count a comment in an unrelated file. Whole-word rather than a
 * parsed call site because this tree reaches these symbols three different ways:
 * `api.ptyClose(...)`, `api\n  .pathComplete(...)` across a line break, and
 * `vi.spyOn(api, "ptySpawn")` through a string. A scan that understood only the first
 * would have reported `ptySpawn` dead.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const LIB = new URL("./", import.meta.url).pathname;
const UI_SRC = join(LIB, "..");

/**
 * `export function|const|class|let|var NAME`, at the start of a line.
 *
 * Anchored, so a `const` inside a function body cannot be mistaken for a module export.
 * Every export in this directory is a declaration in this form today, and the last test
 * below fails if a form this cannot see is introduced — an export the scan does not know
 * about is not a symbol that passes, it is a symbol nobody checked.
 */
const DECLARATION =
  /^export\s+(?:async\s+)?(?:function|const|class|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/gm;

/** Any module specifier: `import … from "x"`, `export … from "x"`, `import("x")`. */
const SPECIFIER = /(?:from|import)\s*\(?\s*["']([^"']+)["']/g;

/** Every `.ts`/`.tsx` under `ui/src`, tests included — a test is a legitimate referrer. */
function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...sourceFiles(path));
    } else if (/\.tsx?$/.test(entry.name)) {
      out.push(path);
    }
  }
  return out;
}

/** The modules under test: every non-test `.ts` or `.tsx` directly in `lib/`. */
function libModules(): string[] {
  return readdirSync(LIB)
    .filter((name) => /\.tsx?$/.test(name))
    .filter((name) => !name.includes(".test."))
    .sort();
}

const files = sourceFiles(UI_SRC);
// Read once: the walk covers the whole UI tree and the assertions run per symbol.
const contents = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));

/**
 * Files that import `modulePath`, resolved rather than pattern-matched.
 *
 * `./api`, `../lib/api` and `../../lib/api` all name the same module from three depths,
 * and a basename match would also catch a different `api.ts` added elsewhere later.
 */
function importersOf(modulePath: string): string[] {
  const target = modulePath.replace(/\.tsx?$/, "");
  const out: string[] = [];
  for (const [file, text] of contents) {
    if (file === modulePath) continue;
    for (const m of text.matchAll(SPECIFIER)) {
      const spec = m[1]!;
      // `@/` is `ui/src`, the alias the shadcn components are written with
      // (`vite.config.ts`, `tsconfig.json`); a module named through it is still named.
      const aliased = spec.startsWith("@/");
      if (!spec.startsWith(".") && !aliased) continue;
      const named = aliased ? join(UI_SRC, spec.slice(2)) : resolve(dirname(file), spec);
      if (named.replace(/\.tsx?$/, "") === target) {
        out.push(file);
        break;
      }
    }
  }
  return out;
}

describe("every exported value in lib is reachable", () => {
  for (const module of libModules()) {
    const modulePath = join(LIB, module);
    const symbols = [...contents.get(modulePath)!.matchAll(DECLARATION)].map((m) => m[1]!);
    const importers = importersOf(modulePath);

    for (const symbol of symbols) {
      it(`${module} :: ${symbol} is referenced somewhere else`, () => {
        const word = new RegExp(`\\b${symbol}\\b`);
        const referrers = importers.filter((f) => word.test(contents.get(f)!));

        expect(
          referrers.length,
          `${module} exports ${symbol} and nothing outside ${module} names it.\n` +
            `Either call it from a surface, cover it with a test, or delete it. If it is ` +
            `used only inside ${module}, drop the "export" keyword — the function is ` +
            `alive, the export is not.\n` +
            `An unreferenced export is untested by construction, and a file full of them ` +
            `reads to the next person as a feature that exists.`,
        ).toBeGreaterThan(0);
      });
    }
  }

  it("a_broken_scan_cannot_report_success", () => {
    // Without these, a path mistake or a regex that stopped matching makes the loop above
    // iterate zero times and the whole file reports success while checking nothing at all.
    // The floors sit well under the counts at the time of writing — 10 modules, 117
    // exported values, 34 importers of `api.ts` alone — and exist to catch a scan that
    // collapsed, not to freeze the surface.
    const modules = libModules();
    expect(modules.length).toBeGreaterThan(6);

    const symbols = modules.flatMap((m) => [
      ...contents.get(join(LIB, m))!.matchAll(DECLARATION),
    ]);
    expect(symbols.length).toBeGreaterThan(80);

    expect(importersOf(join(LIB, "api.ts")).length).toBeGreaterThan(20);
  });

  it("no_export_is_written_in_a_form_this_scan_cannot_see", () => {
    // `DECLARATION` only matches `export function|const|class|let|var NAME`. An
    // `export { … }` list, an `export * from`, or an `export default` would carry a
    // symbol straight past the loop above — silently, since a symbol that is never
    // enumerated produces no test and therefore no failure. Failing here instead makes
    // the omission arrive as a decision rather than as a gap.
    const offenders: string[] = [];
    for (const module of libModules()) {
      for (const [index, line] of contents.get(join(LIB, module))!.split("\n").entries()) {
        if (/^export\s*(\{|\*|default\b)/.test(line)) {
          offenders.push(`${module}:${index + 1}  ${line.trim()}`);
        }
      }
    }

    expect(
      offenders,
      `These exports are in a form exports.reachable.test.ts does not enumerate, so ` +
        `nothing checks whether they are reachable:\n${offenders.join("\n")}\n` +
        `Either write them as plain declarations, or teach DECLARATION to read them.`,
    ).toEqual([]);
  });

  it("a_symbol_used_only_inside_its_own_module_does_not_count_as_referenced", () => {
    // The half of the rule that has no example in the tree right now, because the two that
    // did — `panes.ts::normalise` and `store.ts::summarise` — were unexported in the same
    // change. Asserted directly so it cannot quietly stop holding: a module that names its
    // own symbol must not thereby satisfy its own export.
    const self = join(LIB, "api.ts");
    expect(importersOf(self)).not.toContain(self);
  });
});
