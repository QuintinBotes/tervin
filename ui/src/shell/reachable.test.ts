/**
 * Every module of the shell is reachable from the app.
 *
 * `components/reachable.test.ts` makes this claim about the surfaces and
 * `design/glow/reachable.test.ts` makes a looser one about the primitives; the bug all
 * three exist for is worth restating rather than cross-referenced. `BlocksPanel` was
 * complete, correct on inspection, and imported nowhere, so no code path reached it and
 * no test exercised it. The first time it mounted it killed the WebKit content process.
 *
 * **The rule here is the strict one, and that is deliberate.** A component under
 * `design/glow/` may be reached by its own test alone, because the library was built one
 * commit ahead of the surfaces that compose it. Nothing in this directory is ahead of
 * anything: the shell is the furniture the window draws around whatever surface is up, so
 * a band that no shipping file mounts is a band nobody will ever see, and a test that
 * mounted it would be proving the geometry of something that is not in the product.
 *
 * A static check rather than a runtime one, for the reason `components/reachable.test.ts`
 * gives: it needs no DOM, it runs in milliseconds, and it catches the problem at the
 * moment the wiring is forgotten rather than whenever somebody happens to open the right
 * surface.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SHELL = new URL("./", import.meta.url).pathname;
const SRC = join(SHELL, "..");

/** Every module in this directory that is not a test. */
function modules(): string[] {
  return readdirSync(SHELL)
    .filter((name) => /\.tsx?$/.test(name))
    .filter((name) => !name.includes(".test."));
}

/** Every shipping source file under `ui/src`: a test is not a reader here. */
function shippingFiles(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) shippingFiles(path, out);
    else if (/\.tsx?$/.test(entry.name) && !entry.name.includes(".test.")) out.push(path);
  }
  return out;
}

describe("every module of the shell is mounted by the product", () => {
  const files = shippingFiles(SRC);
  // Read once: this walks the whole UI tree and the assertion runs per module.
  const contents = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));

  for (const module of modules()) {
    const name = module.replace(/\.tsx?$/, "");

    it(`${name} is imported by something that ships`, () => {
      const importers = [...contents.entries()].filter(([file, text]) => {
        // A file importing itself proves nothing.
        if (file.endsWith(`/shell/${module}`)) return false;
        // Matches `./Name`, `../shell/Name` and `shell/Name`, with or without an
        // extension.
        return new RegExp(`from\\s+["'][^"']*\\b${name}(\\.tsx?)?["']`).test(text);
      });

      expect(
        importers.length,
        `${module} is imported by no shipping file. Either mount it or delete it: a band ` +
          `the window never draws is untested by construction, whatever its own test says.`,
      ).toBeGreaterThan(0);
    });
  }

  it("finds_a_plausible_number_of_modules_so_a_broken_glob_cannot_pass_silently", () => {
    // Without this, a path mistake makes the loop above iterate zero times and the whole
    // file reports success while checking nothing. One today, and the tab row, the rail
    // and the top bar arrive in the tasks either side of this one.
    expect(modules().length).toBeGreaterThanOrEqual(1);
    expect(files.length).toBeGreaterThan(40);
  });
});
