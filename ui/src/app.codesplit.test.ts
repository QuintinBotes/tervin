/**
 * The surfaces load when they are opened, and the first chunk is what a launch needs.
 *
 * `docs/PERFORMANCE.md` measured bundle evaluation at 158 ms and named this as the fix it
 * pointed at: one chunk of 2.2 MB is evaluated before React's first render, and most of it
 * draws a surface nobody has opened. The split is `React.lazy` per surface module, and this
 * file is what stops it being undone by an ordinary-looking static import.
 *
 * Read against `App.tsx`'s source rather than against a render, because what is being
 * asserted is a property of the module graph and a render cannot see one. The manifest arm
 * at the bottom checks the same claim against a real build, and returns early when there is
 * no build to read: a green suite must not require somebody to have run `pnpm build` first.
 *
 * ## The two exceptions, and how they leave
 *
 * `STATIC` and `PENDING` below are the surfaces that stay in the first chunk, each with the
 * phrase from `App.tsx` that argues for it. `PENDING` is the one with an end date: phase
 * 2c's Agents task moves that surface into `ui/src/surfaces/agents/`, and the line that
 * follows it is to move `./surfaces/agents/AgentsSurface` out of `PENDING` and into `LAZY`.
 * An exception with no reason beside it is the thing this file exists to refuse.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = new URL("./", import.meta.url).pathname;
const APP = readFileSync(join(SRC, "App.tsx"), "utf8");

/** Vite's `build.outDir`, relative to the repository root, and the manifest inside it. */
const MANIFEST = join(SRC, "..", "..", "ui-dist", ".vite", "manifest.json");

/**
 * The surface modules that may not be in the first chunk.
 *
 * Keyed by the specifier `App.tsx` writes, because that is the string both the static form
 * and the dynamic one contain and the only thing a reader has to keep in step.
 */
const LAZY = [
  "./components/PlanSurface",
  "./surfaces/review/ReviewSurface",
  "./surfaces/ledger/LedgerSurface",
  "./surfaces/history/HistorySurface",
  "./surfaces/debug/DebugSurface",
  "./surfaces/settings/SettingsSurface",
  "./surfaces/agents/AgentsSurface",
];

/** What stays in the first chunk, and the sentence in `App.tsx` that says why. */
const STATIC: { module: string; because: string }[] = [
  {
    module: "./components/UnbuiltSurface",
    because: "the first chunk's home surface",
  },
  {
    module: "./surfaces/terminal/TerminalSurface",
    because: "never unmounted",
  },
];

/** Static for now, with the task that moves it and the reason it has not moved yet. */
const PENDING: { module: string; because: string }[] = [];

/** A static `import … from "<module>"`, which is what the split removes. */
function staticImport(module: string): RegExp {
  return new RegExp(`import[^;]*from\\s+"${module.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`);
}

/** `lazy(() => import("<module>"))`, allowing the `.then` a named export needs. */
function dynamicImport(module: string): RegExp {
  return new RegExp(`import\\(\\s*"${module.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"\\s*\\)`);
}

describe("the surfaces load when opened", () => {
  it("every_surface_the_switch_can_reach_is_behind_a_dynamic_import", () => {
    for (const module of LAZY) {
      expect(
        dynamicImport(module).test(APP),
        `${module} is not behind an import() in App.tsx, so it evaluates before the ` +
          `first frame whether or not anybody opens that surface.`,
      ).toBe(true);
      expect(
        staticImport(module).test(APP),
        `${module} is imported both statically and dynamically. The static one wins: ` +
          `Rollup puts the module in the first chunk and the import() buys nothing.`,
      ).toBe(false);
    }
  });

  it("the_first_chunk_keeps_the_terminal_and_the_unbuilt_surfaces_and_says_why", () => {
    for (const { module, because } of [...STATIC, ...PENDING]) {
      expect(
        staticImport(module).test(APP),
        `${module} is no longer statically imported. If that is deliberate, move it into ` +
          `LAZY in this file so the claim moves with the code.`,
      ).toBe(true);
      expect(
        APP.includes(because),
        `${module} stays in the first chunk and App.tsx no longer says why. The phrase ` +
          `this test looks for is "${because}".`,
      ).toBe(true);
    }
  });

  it("the_switch_has_one_suspense_boundary_and_its_fallback_draws_nothing", () => {
    // A spinner claims a duration nobody measured. A blank surface for one frame is an
    // honest absence, and it is what the reader gets on the first open of a surface only.
    expect(APP.match(/<Suspense\b/g) ?? []).toHaveLength(1);
    expect(APP.match(/<\/Suspense>/g) ?? []).toHaveLength(1);
    expect(/<Suspense\s+fallback=\{null\}>/.test(APP)).toBe(true);
  });

  it("the_terminal_sits_outside_the_boundary_so_no_loading_surface_can_hide_its_panes", () => {
    // React hides a suspended boundary's existing children rather than leaving them on
    // screen: `display: none` on each, with the fallback beside them, and their effects
    // left alone. So a `TerminalPane` inside the boundary would keep its PTY and lose its
    // screen, blank for as long as the first fetch of whatever surface was opened. The
    // Terminal is therefore a sibling of the boundary and not a child of it.
    const terminal = APP.indexOf("<TerminalSurface");
    const boundary = APP.indexOf("<Suspense");
    expect(terminal).toBeGreaterThan(-1);
    expect(boundary).toBeGreaterThan(-1);
    expect(
      terminal < boundary,
      "TerminalSurface is inside the Suspense boundary. See " +
        "keeps_the_panes_mounted_while_another_surface_is_in_front.",
    ).toBe(true);
  });

  it("the_built_manifest_gives_each_lazy_surface_a_chunk_that_is_not_the_entry", () => {
    // Returns early rather than failing when nothing has been built: `ui-dist/` is not in
    // the repository, and a suite that needs a prior `pnpm build` is a suite that is red
    // on a fresh clone. `build.manifest` in vite.config.ts is what writes this file.
    if (!existsSync(MANIFEST)) return;
    const manifest = JSON.parse(readFileSync(MANIFEST, "utf8")) as Record<
      string,
      { file: string; isEntry?: boolean; isDynamicEntry?: boolean }
    >;
    const entry = Object.values(manifest).find((chunk) => chunk.isEntry);
    expect(entry, "the manifest names no entry chunk").toBeDefined();

    for (const module of LAZY) {
      // The manifest is keyed by the module's path from the Vite root, which is `ui/`.
      const key = `src/${module.replace("./", "")}.tsx`;
      const chunk = manifest[key];
      expect(chunk, `${key} is in no chunk of its own; the manifest has no row for it`).toBeDefined();
      expect(chunk!.isDynamicEntry, `${key} is not a dynamic entry`).toBe(true);
      expect(chunk!.file, `${key} was merged into the entry chunk`).not.toBe(entry!.file);
    }
  });
});
