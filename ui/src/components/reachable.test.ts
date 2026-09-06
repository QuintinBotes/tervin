/**
 * Every component must be reachable from the app.
 *
 * This is the test for the class of bug rather than an instance of it. `BlocksPanel` was
 * complete, correct on inspection, and imported nowhere — so no code path reached it, no
 * test exercised it, and it looked finished on every review. The first time it mounted it
 * killed the WebKit content process.
 *
 * A component nobody imports is either dead code or a feature that was never wired up.
 * Both are worth failing a build over, and neither is visible in a diff.
 *
 * Deliberately a static check rather than a runtime one: it needs no DOM, runs in
 * milliseconds, and catches the problem at the moment the wiring is forgotten instead of
 * whenever someone happens to click the right tab.
 */

import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const COMPONENTS = new URL("./", import.meta.url).pathname;
const SRC = join(COMPONENTS, "..");

/** Every `.tsx` component, excluding test files. */
function componentFiles(): string[] {
  return readdirSync(COMPONENTS)
    .filter((name) => name.endsWith(".tsx"))
    .filter((name) => !name.includes(".test."));
}

/** Every source file that could import one, including the components themselves. */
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

/**
 * The components nothing imports, each with the reason and the task that deletes it.
 *
 * An exemption here is a promise rather than a shrug: the entry says which task removes
 * the file, and `keeps_no_exemption_for_a_component_that_is_gone` below fails when the
 * file goes, so the list cannot outlive what it covers.
 */
const UNREAD: Record<string, string> = {
  "SettingsPanel.tsx":
    "Replaced by `ui/src/surfaces/settings/`, which phase 2c composed from the Glow " +
    "library. It stays on disk unread until 2c's retirement task deletes it with the " +
    "rest of the vocabulary the surfaces stopped reading, and it is not dead code in " +
    "the sense this file is about: every claim it carried moved with the tests that " +
    "made it, which are in the new folder and mount the new surface.",
  "ApprovalInbox.tsx":
    "Replaced by `ui/src/surfaces/agents/`, whose inbox draws the same held decisions as " +
    "amber-edged Cards over `useAgents()`. It stays on disk unread until 2c's retirement " +
    "task deletes it with the rest of the vocabulary the surfaces stopped reading; every " +
    "claim it carried moved with `inbox.dom.test.tsx`, which mounts the new surface.",
  "DebugSurface.tsx":
    "Replaced by `ui/src/surfaces/debug/DebugSurface.tsx`, and unread since that folder " +
    "landed. It was not exempted then because the check below matches a module *name* " +
    "rather than a path, so `App.tsx` importing the new surface answered for the old " +
    "one as well. The code split made the new import dynamic, the coincidence went with " +
    "the `from`, and what was left is what had been true for days. Deleted by 2c's " +
    "retirement task, with the rest of the vocabulary the surfaces stopped reading.",
};

describe("every component is reachable", () => {
  const files = sourceFiles(SRC);
  // Read once: this walks the whole UI tree and the assertion runs per component.
  const contents = new Map(files.map((f) => [f, readFileSync(f, "utf8")]));

  for (const component of componentFiles()) {
    if (component === "ReviewPanel.tsx") {
      it("ReviewPanel is retained for retirement and no source imports it", () => {
        const importers = [...contents.values()].filter((text) =>
          /from\s+["'][^"']*\bReviewPanel(?:\.tsx)?["']/.test(text),
        );
        expect(importers).toEqual([]);
        // The surface that replaced it, named as `App.tsx` now writes it: an `import()`
        // rather than a `from`, because the Review surface is fetched when somebody opens
        // it. The claim is unchanged, that something still draws Review; only the spelling
        // moved, and `app.codesplit.test.ts` is what holds the split itself.
        expect(readFileSync(join(SRC, "App.tsx"), "utf8")).toContain(
          'import("./surfaces/review/ReviewSurface")',
        );
      });
      continue;
    }
    const moduleName = component.replace(/\.tsx$/, "");

    it(`${moduleName} is imported somewhere`, () => {
      if (UNREAD[component]) return;
      const importers = [...contents.entries()].filter(([file, text]) => {
        // A file importing itself proves nothing.
        if (file.endsWith(`/components/${component}`)) return false;
        // Matches `./Name`, `../components/Name`, and `components/Name`, with or
        // without an extension.
        return new RegExp(`from\\s+["'][^"']*\\b${moduleName}(\\.tsx)?["']`).test(text);
      });

      expect(
        importers.length,
        `${component} is imported by nothing. Either wire it into a surface or delete it — ` +
          `an unreachable component is untested by construction, which is how the History ` +
          `crash shipped.`,
      ).toBeGreaterThan(0);
    });
  }

  it("keeps_no_exemption_for_a_component_that_is_gone", () => {
    // An exemption outlives the file it was written for, and then it is permission for
    // whatever takes that name next. Both halves: the file is still here, and it is still
    // imported by nothing, so an exemption for a component that got a reader back fails
    // as loudly as one for a component that left.
    const files = new Set(componentFiles());
    for (const [component, reason] of Object.entries(UNREAD)) {
      expect(files.has(component), `${component} is exempted and is not on disk`).toBe(true);
      expect(reason.length, `${component} is exempted with no reason`).toBeGreaterThan(40);
      const importers = [...contents.entries()].filter(([file, text]) => {
        if (file.endsWith(`/components/${component}`)) return false;
        const moduleName = component.replace(/\.tsx$/, "");
        return new RegExp(`from\\s+["'][^"']*\\b${moduleName}(\\.tsx)?["']`).test(text);
      });
      expect(
        importers.map(([file]) => file),
        `${component} is exempted from this file and something imports it again. ` +
          `Delete the exemption rather than the import.`,
      ).toEqual([]);
    }
  });

  it("finds a plausible number of components, so a broken glob cannot pass silently", () => {
    // Without this, a path mistake makes the loop above iterate zero times and the whole
    // file reports success while checking nothing.
    expect(componentFiles().length).toBeGreaterThan(8);
  });
});
