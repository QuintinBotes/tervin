/**
 * Every Glow component is reachable from something that runs.
 *
 * `components/reachable.test.ts` one directory over makes the same claim about the
 * surface vocabulary, and the bug it exists for is worth restating rather than
 * cross-referenced: `BlocksPanel` was complete, correct on inspection, and imported
 * nowhere, so no code path reached it and no test exercised it. The first time it mounted
 * it killed the WebKit content process.
 *
 * **The rule here is one word looser and that is deliberate.** A component in
 * `ui/src/components/` has to be imported by the *product*, because it is a surface and a
 * surface nobody routes to is a feature that was never wired up. A component in this
 * directory is a primitive built ahead of its readers on purpose: the library lands in one
 * commit and the surfaces are re-composed from it over the tasks after this one. So a
 * primitive may be reached by its own test and nothing else for now, and what this file
 * refuses is the thing that is a defect either way: a component nothing imports at all,
 * which is untested by construction.
 *
 * The looseness has a floor under it, and the floor is the second assertion: every
 * component is re-exported from `index.ts`, which is the module the surfaces will import.
 * A primitive missing from there is one a call site cannot find, and it is the failure a
 * "reached by its own test" rule would otherwise let through unnoticed.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const GLOW = new URL("./", import.meta.url).pathname;
const SRC = join(GLOW, "..", "..");

/** Every module in this directory that is not a test: the components and their helpers. */
function modules(): string[] {
  return readdirSync(GLOW)
    .filter((name) => /\.tsx?$/.test(name))
    .filter((name) => !name.includes(".test."))
    .filter((name) => name !== "index.ts");
}

/** Every source file under `ui/src`, tests included: a test is a reader too. */
function sourceFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(path, out);
    else if (/\.tsx?$/.test(entry.name)) out.push(path);
  }
  return out;
}

describe("every Glow primitive is reachable", () => {
  const files = sourceFiles(SRC);
  // Read once: this walks the whole UI tree and the assertion runs per module.
  const contents = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));

  for (const module of modules()) {
    const name = module.replace(/\.tsx?$/, "");

    it(`${name} is imported somewhere`, () => {
      const importers = [...contents.entries()].filter(([file, text]) => {
        // A file importing itself proves nothing.
        if (file.endsWith(`/glow/${module}`)) return false;
        // Matches `./Name`, `../design/glow/Name`, and `design/glow/Name`, with or
        // without an extension.
        return new RegExp(`from\\s+["'][^"']*\\b${name}(\\.tsx?)?["']`).test(text);
      });

      expect(
        importers.length,
        `${module} is imported by nothing at all. A primitive may be reached by its own ` +
          `test while the surfaces that will use it are still being written, but a module ` +
          `nothing imports is untested by construction.`,
      ).toBeGreaterThan(0);
    });

    it(`${name} is re-exported from index.ts`, () => {
      const index = readFileSync(join(GLOW, "index.ts"), "utf8");
      expect(
        new RegExp(`from\\s+"\\./${name}"`).test(index),
        `${module} is not re-exported from design/glow/index.ts, which is the module a ` +
          `surface imports. A primitive that is only reachable by its own relative path ` +
          `is one a call site has to know the layout of this directory to find.`,
      ).toBe(true);
    });
  }

  it("finds_a_plausible_number_of_primitives_so_a_broken_glob_cannot_pass_silently", () => {
    // Without this, a path mistake makes the loops above iterate zero times and the whole
    // file reports success while checking nothing. Twenty-five today: twenty-one
    // components, the icon set, the sparkline's path function, the graph's dagre wrapper
    // and the two mirrored exit durations. It was twenty-eight until spec 048 phase 2
    // deleted `Rail` and `TopBar` with the rail and the bar they drew, and phase 5 moved
    // `DiffView` to `design/tervin`.
    expect(modules().length).toBeGreaterThanOrEqual(25);
  });
});
