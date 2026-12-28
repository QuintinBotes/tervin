/**
 * The surfaces load when they are opened, and the first chunk is what a launch needs.
 *
 * `docs/PERFORMANCE.md` measured bundle evaluation at 158 ms and named this as the fix it
 * pointed at: one chunk of 2.2 MB is evaluated before React's first render, and most of it
 * draws a surface nobody has opened. The split is `React.lazy` per surface module, and this
 * file is what stops it being undone by an ordinary-looking static import.
 *
 * Read against `App.tsx`'s source rather than against a render, because what is being
 * asserted is a property of the module graph and a render cannot see one. The two manifest
 * arms at the bottom check the same claim against a real build, and return early when there
 * is no build to read: a green suite must not require somebody to have run `pnpm build`
 * first. `app.codesplit.dom.test.tsx` beside this file holds the two claims that are about
 * behaviour rather than about the graph.
 *
 * ## The exceptions, and how they leave
 *
 * `STATIC` and `PENDING` below are what stays in the first chunk, each with the phrase from
 * `App.tsx` that argues for it, checked against the lines around that module's own import
 * rather than against the file. `PENDING` is the list with an end date: phase 2c's Agents
 * task moves that surface into `ui/src/surfaces/agents/`, and it landed on `v3-phase-2` at
 * `761eef9` after this branch was cut. **At the rebase over it, both `PENDING` rows were
 * deleted and `./surfaces/agents/AgentsSurface` was added to `LAZY`**, with a marker in
 * `LAZY_MARKERS` for the built-chunk census, so `PENDING` is empty and stays as the place
 * the next exception with an end date goes. An exception with no reason beside it is the
 * thing this file exists to refuse.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SRC = new URL("./", import.meta.url).pathname;
const APP = readFileSync(join(SRC, "App.tsx"), "utf8");

/** Vite's `build.outDir`, relative to the repository root, and what is inside it. */
const DIST = join(SRC, "..", "..", "ui-dist");
const MANIFEST = join(DIST, ".vite", "manifest.json");

/**
 * The surface modules that may not be in the first chunk.
 *
 * Keyed by the path from `ui/src`, which is how the manifest names a chunk. Six are
 * fetched by `App.tsx`, as surfaces. Three were surfaces until spec 048 phase 2 and are
 * views now, fetched by the surface that holds them: Specs by Board, Runs and the Ledger
 * by History. `from` is the file that writes the `import()` and `as` the specifier it
 * writes there, which are the two things a reader has to keep in step.
 */
const LAZY: { module: string; from: string; as: string }[] = [
  ...[
    "./surfaces/review/ReviewSurface",
    "./surfaces/history/HistorySurface",
    "./surfaces/diagnostics/DebugSurface",
    "./surfaces/usage/UsageSurface",
    "./surfaces/settings/SettingsSurface",
    "./surfaces/agents/AgentsSurface",
    "./surfaces/graph/GraphSurface",
  ].map((module) => ({ module, from: "App.tsx", as: module })),
  { module: "./surfaces/specs/SpecsSurface", from: "surfaces/board/BoardSurface.tsx", as: "../specs/SpecsSurface" },
  { module: "./surfaces/runs/RunsSurface", from: "surfaces/history/HistorySurface.tsx", as: "../runs/RunsSurface" },
  { module: "./surfaces/ledger/LedgerSurface", from: "surfaces/history/HistorySurface.tsx", as: "../ledger/LedgerSurface" },
];

/**
 * One string per lazy module that the built chunk carries and the entry must not.
 *
 * A `data-testid` each, because a string literal survives minification with its bytes
 * intact where an identifier does not, and because these particular literals are already
 * load-bearing: a test queries every one of them. The census below is what turns "the
 * manifest gave it a chunk" into "the entry does not also contain it", which are different
 * claims: a module can be duplicated into two chunks and the manifest still names one.
 */
const LAZY_MARKERS: Record<string, string> = {
  "./surfaces/specs/SpecsSurface": "plan-save-file",
  "./surfaces/review/ReviewSurface": "review-leftovers",
  "./surfaces/ledger/LedgerSurface": "ledger-unread",
  "./surfaces/runs/RunsSurface": "runs-surface",
  "./surfaces/history/HistorySurface": "history-count",
  "./surfaces/diagnostics/DebugSurface": "debug-surface",
  "./surfaces/usage/UsageSurface": "usage-surface",
  "./surfaces/settings/SettingsSurface": "settings-surface",
  "./surfaces/agents/AgentsSurface": "agents-search",
  // On `GraphSurface`'s root and never on `Graph.tsx`, which the Terminal's preview draws
  // from the entry chunk.
  "./surfaces/graph/GraphSurface": "graph-surface",
};

/**
 * The same, for the one surface that has to be *in* the entry chunk.
 *
 * `board-surface` is the `data-testid` on `BoardSurface`'s root. Board was the surface a
 * fresh workspace opened on, which is how it came to be static; a launch opens on the
 * Terminal now and Board has stayed in the entry because the split has not been measured
 * without it. So this is the claim that the arrangement `App.tsx` describes is the one
 * that was built, and no longer a claim about the first frame.
 *
 * It was `unbuilt-`, the prefix `UnbuiltSurface` builds per surface, for as long as Board
 * was one of the four that component drew. Phase 3's task 8 built the Board, which made
 * that marker a claim about the wrong module: the entry chunk would still have contained
 * it, and Board would have been in a chunk of its own with nothing failing.
 */
const BOARD_MARKER = "board-surface";

/** What stays in the first chunk, and the sentence in `App.tsx` that says why. */
const STATIC: { module: string; because: string }[] = [
  {
    module: "./surfaces/board/BoardSurface",
    because: "kept in the first chunk",
  },
  {
    module: "./surfaces/terminal/TerminalSurface",
    because: "never unmounted",
  },
];

/** Static for now, with the task that moves it and the reason it has not moved yet. */
const PENDING: { module: string; because: string }[] = [];

/** Escaped for use inside a `RegExp`, which every module specifier here needs. */
function quoted(module: string): string {
  return module.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** A static `import … from "<module>"`, which is what the split removes. */
function staticImport(module: string): RegExp {
  return new RegExp(`import[^;]*from\\s+"${quoted(module)}"`);
}

/** `lazy(() => import("<module>"))`, allowing the `.then` a named export needs. */
function dynamicImport(module: string): RegExp {
  return new RegExp(`import\\(\\s*"${quoted(module)}"\\s*\\)`);
}

/**
 * The lines around a module's static import, which is where its reason has to be.
 *
 * Twenty before and two after. A reason is written as a comment above the import it
 * justifies, and the widest of the three here runs to eleven lines; the window is generous
 * rather than tight because the failure worth catching is a phrase that moved to another
 * part of the file entirely, not one that gained a sentence. Searching the whole file was
 * the first spelling of this check and it was worth almost nothing: `App.tsx` is four
 * thousand lines, and "never unmounted" appears in it for reasons that have nothing to do
 * with which chunk the Terminal is in.
 */
function importContext(module: string): string {
  const lines = APP.split("\n");
  const at = lines.findIndex((line) => staticImport(module).test(line));
  if (at < 0) return "";
  return lines.slice(Math.max(0, at - 20), at + 3).join("\n");
}

/** The built entry chunk's own text, or null when nothing has been built. */
function entryChunkText(): string | null {
  if (!existsSync(MANIFEST)) return null;
  const manifest = JSON.parse(readFileSync(MANIFEST, "utf8")) as Record<
    string,
    { file: string; isEntry?: boolean }
  >;
  // The workspace's entry by name: `quick.html` is a second entry, for the quick terminal.
  const entry = manifest["index.html"];
  if (!entry) throw new Error("the manifest names no entry chunk");
  return readFileSync(join(DIST, entry.file), "utf8");
}

describe("the surfaces load when opened", () => {
  it("every_surface_the_switch_can_reach_is_behind_a_dynamic_import", () => {
    for (const { module, from, as } of LAZY) {
      const importer = from === "App.tsx" ? APP : readFileSync(join(SRC, from), "utf8");
      expect(
        dynamicImport(as).test(importer),
        `${module} is not behind an import() in ${from}, so it evaluates before the ` +
          `first frame whether or not anybody opens that surface.`,
      ).toBe(true);
      expect(
        staticImport(as).test(importer),
        `${module} is imported both statically and dynamically by ${from}. The static ` +
          `one wins: Rollup puts the module in the first chunk and the import() buys nothing.`,
      ).toBe(false);
      // And `App.tsx` may not reach a view around the surface that holds it.
      expect(staticImport(module).test(APP), `${module} is imported statically by App.tsx`).toBe(false);
    }
  });

  it("the_first_chunk_keeps_the_board_the_terminal_and_the_absences_and_says_why", () => {
    for (const { module, because } of [...STATIC, ...PENDING]) {
      expect(
        staticImport(module).test(APP),
        `${module} is no longer statically imported. If that is deliberate, move it into ` +
          `LAZY in this file so the claim moves with the code.`,
      ).toBe(true);
      expect(
        importContext(module).includes(because),
        `${module} stays in the first chunk and the lines around its import in App.tsx ` +
          `no longer say why. The phrase this test looks for, beside that import rather ` +
          `than anywhere in the file, is "${because}".`,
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
    // left alone, which `a_suspended_boundary_hides_its_siblings_and_keeps_their_effects`
    // in `app.codesplit.dom.test.tsx` is the reading of. So a `TerminalPane` inside the
    // boundary would keep its PTY and lose its screen, blank for as long as the first
    // fetch of whatever surface was opened.
    //
    // Asserted as "not between the tags" rather than as "before the opening tag", because
    // either side is outside and only the inside is the defect. An arrangement that put
    // the Terminal after the boundary would be unusual and would still be correct, and a
    // test that failed on it would be asserting a preference.
    const terminal = APP.indexOf("<TerminalSurface");
    const opens = APP.indexOf("<Suspense");
    const closes = APP.indexOf("</Suspense>");
    expect(terminal, "App.tsx renders no TerminalSurface").toBeGreaterThan(-1);
    expect(opens, "App.tsx has no Suspense boundary").toBeGreaterThan(-1);
    expect(closes, "App.tsx has no closing Suspense tag").toBeGreaterThan(opens);
    expect(
      terminal > opens && terminal < closes,
      "TerminalSurface is inside the Suspense boundary. See " +
        "keeps_the_panes_mounted_while_another_surface_is_in_front.",
    ).toBe(false);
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
    const entry = manifest["index.html"];
    expect(entry, "the manifest names no entry chunk").toBeDefined();

    for (const { module } of LAZY) {
      // The manifest is keyed by the module's path from the Vite root, which is `ui/`.
      const key = `src/${module.replace("./", "")}.tsx`;
      const chunk = manifest[key];
      expect(chunk, `${key} is in no chunk of its own; the manifest has no row for it`)
        .toBeDefined();
      expect(chunk!.isDynamicEntry, `${key} is not a dynamic entry`).toBe(true);
      expect(chunk!.file, `${key} was merged into the entry chunk`).not.toBe(entry!.file);
    }
  });

  it("the_built_entry_chunk_holds_the_board_and_none_of_the_lazy_ones", () => {
    // The other half of the arm above, and the half a manifest cannot answer. A manifest
    // names the chunk a module was *given*; it says nothing about a module having been
    // copied into the entry as well, which is what a stray static import somewhere else in
    // the tree would cause. So this reads the entry chunk itself, and looks for one string
    // literal per module: minification renames every identifier and keeps every literal.
    const text = entryChunkText();
    if (text === null) return;

    expect(
      text.includes(BOARD_MARKER),
      `The entry chunk does not contain BoardSurface, which App.tsx imports statically ` +
        `and says is kept in the first chunk.`,
    ).toBe(true);

    for (const { module } of LAZY) {
      const marker = LAZY_MARKERS[module];
      expect(marker, `${module} has no marker in LAZY_MARKERS`).toBeDefined();
      expect(
        text.includes(marker!),
        `The entry chunk contains "${marker}", which belongs to ${module}. The import() ` +
          `in App.tsx is not the only route to it: something else in the graph imports ` +
          `the module statically, so it is in the first chunk as well as its own.`,
      ).toBe(false);
    }
  });

  it("mermaid_is_fetched_only_where_a_diagram_is_drawn_and_is_in_no_first_load_chunk", () => {
    const naming = readdirSync(SRC, { recursive: true, encoding: "utf8" })
      .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
      .filter((file) => /(from|import|import\(|require\()\s*["']mermaid/.test(readFileSync(join(SRC, file), "utf8")));
    expect(naming).toEqual(["lib/diagram.ts"]);
    const diagram = readFileSync(join(SRC, naming[0]!), "utf8");
    expect(dynamicImport("mermaid").test(diagram)).toBe(true);
    expect(staticImport("mermaid").test(diagram)).toBe(false);

    if (!existsSync(MANIFEST)) return;
    const manifest = JSON.parse(readFileSync(MANIFEST, "utf8")) as Record<
      string,
      { file: string; isDynamicEntry?: boolean; isEntry?: boolean; imports?: string[] }
    >;
    // Everything a window loads before anybody opens anything: each entry and its static imports.
    const first = new Set<string>();
    const load = (key: string) => {
      if (first.has(key)) return;
      first.add(key);
      manifest[key]!.imports?.forEach(load);
    };
    Object.keys(manifest).filter((key) => manifest[key]!.isEntry).forEach(load);
    const library = Object.keys(manifest).filter((key) => key.includes("mermaid"));
    expect(library.length, "the build has no chunk for mermaid").toBeGreaterThan(0);
    for (const key of first) {
      // A sentence of its own that survives minification, beside the chunk's name.
      const text = readFileSync(join(DIST, manifest[key]!.file), "utf8");
      expect(library.includes(key) || text.includes("sequenceDiagram"), key).toBe(false);
    }
  });

  it("a_translation_is_fetched_when_it_is_in_force_and_is_in_no_first_load_chunk", () => {
    // #1039: the first chunk must not grow by a language, and an English launch fetches none.
    const files = readdirSync(join(SRC, "lib/languages")).filter((file) => /^[a-z]{2,3}(-[A-Za-z]+)?\.ts$/.test(file));
    expect(files).toContain("nl.ts");
    for (const file of [...files, "safety.ts"]) {
      const module = file.replace(/\.ts$/, "");
      const naming = readdirSync(SRC, { recursive: true, encoding: "utf8" })
        .filter((from) => /\.tsx?$/.test(from) && !/\.(test|testkit)\.tsx?$/.test(from))
        .filter((from) => new RegExp(`["'][^"']*languages/${module}["']`).test(readFileSync(join(SRC, from), "utf8")));
      expect(naming, module).toEqual(["lib/language.ts"]);
      const text = readFileSync(join(SRC, "lib/language.ts"), "utf8");
      expect(dynamicImport(`./languages/${module}`).test(text), module).toBe(true);
      expect(staticImport(`./languages/${module}`).test(text), module).toBe(false);
    }

    if (!existsSync(MANIFEST)) return;
    const manifest = JSON.parse(readFileSync(MANIFEST, "utf8")) as Record<string, { file: string; isEntry?: boolean; imports?: string[] }>;
    const first = new Set<string>();
    const load = (key: string) => {
      if (first.has(key)) return;
      first.add(key);
      manifest[key]!.imports?.forEach(load);
    };
    Object.keys(manifest).filter((key) => manifest[key]!.isEntry).forEach(load);
    expect(first.has("src/lib/languages/nl.ts")).toBe(false);
    for (const key of first) {
      expect(readFileSync(join(DIST, manifest[key]!.file), "utf8").includes("Verandert meteen; wat al gezegd is"), key).toBe(false);
    }
  });
});
