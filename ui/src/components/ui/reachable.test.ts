/**
 * Every stock component in this folder is reachable from something that runs.
 *
 * `design/glow/reachable.test.ts` makes the same claim about the old library and gives
 * the bug it exists for: a component that was complete, imported nowhere, and broke the
 * window the first time it mounted. These files are copied in by the shadcn CLI, which
 * makes the same accident easier: `shadcn add` writes whatever a component depends on,
 * and a dependency whose reader was later deleted stays behind looking like part of the
 * product. Phase 1 deleted two that way (`sheet.tsx`, `skeleton.tsx`).
 *
 * Reachable means imported by a file outside this folder's own modules, or by a module
 * here that is. A test is a reader, as it is for Glow: these are vendored ahead of the
 * surfaces that will draw them, and `ui.dom.test.tsx` is where they are mounted until then.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const UI = new URL("./", import.meta.url).pathname.replace(/\/$/, "");
const SRC = join(UI, "..", "..");

function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(path, out);
    else if (/\.tsx?$/.test(entry.name)) out.push(path);
  }
  return out;
}

/** The modules a file imports, as paths without an extension. `@/` is `ui/src`. */
function imports(file: string): string[] {
  return [...readFileSync(file, "utf8").matchAll(/(?:from|import)\s*\(?\s*["']([^"']+)["']/g)]
    .map(([, spec]) => spec!)
    .filter((spec) => spec.startsWith(".") || spec.startsWith("@/"))
    .map((spec) => (spec.startsWith("@/") ? join(SRC, spec.slice(2)) : resolve(dirname(file), spec)));
}

const isModuleHere = (file: string) => dirname(file) === UI && !file.includes(".test.");
const MODULES = sourceFiles(UI).filter(isModuleHere);

describe("every stock component is reachable", () => {
  it("each_file_is_imported_from_outside_or_by_one_that_is", () => {
    const reached = new Set<string>();
    let frontier = sourceFiles(SRC).filter((file) => !isModuleHere(file));
    while (frontier.length > 0) {
      const next: string[] = [];
      for (const target of frontier.flatMap(imports)) {
        const module = MODULES.find((file) => file.replace(/\.tsx?$/, "") === target);
        if (module && !reached.has(module)) {
          reached.add(module);
          next.push(module);
        }
      }
      frontier = next;
    }

    expect(
      MODULES.filter((file) => !reached.has(file)).map((file) => file.slice(UI.length + 1)),
      `A file in components/ui is imported by nothing that runs. Delete it, or mount it ` +
        `in ui.dom.test.tsx until a surface draws it.`,
    ).toEqual([]);
  });

  it("finds_the_folder_so_an_empty_walk_cannot_pass", () => {
    expect(MODULES.length).toBeGreaterThanOrEqual(15);
  });
});
