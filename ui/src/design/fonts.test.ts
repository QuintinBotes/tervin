/**
 * The typefaces the interface says it has.
 *
 * `--font-ui` named `"Geist", "Inter"` for the whole life of this repository and
 * neither font was ever in it. Nothing failed: an unavailable family is skipped
 * silently, the next entry in the chain renders, and the only symptom is that the
 * app does not look the way the design system says it looks. That is the same class
 * of silent failure `tokens.test.ts` covers for `var()`, one level up — there the
 * name did not resolve, here the name resolved to a face nobody shipped.
 *
 * So the claim under test is not "fonts work". It is: **every family the chrome
 * names is a family this repository actually bundles, and every file it bundles is
 * served from inside the application.** The first half is checked against source,
 * the second against a real production build driven through Vite's own API — the
 * emitted stylesheet is the artifact that ships, and it is the only place the
 * rewritten `url()`s can be read.
 *
 * The last describe extends that claim to `docs/DESIGN.md`, which carried the Geist
 * sentence for the whole time Geist was absent and pointed at a `fonts.css` that did
 * not exist. A design document naming a face nobody bundles fails in the same silent
 * way the stack did, and takes longer to notice, because a document has nothing to
 * render.
 *
 * What is *not* checked here, and must not be read out of a green run: whether the
 * first frame is drawn in Geist. jsdom has no font stack, no headless browser is
 * wired up in this project, and `document.fonts` in the test environment is not the
 * WebView's. That half is a screenshot with the network off, and nobody has taken it,
 * which is the honest status rather than an omission.
 *
 * Nor is coverage checked here. "Every family named is bundled" says nothing about
 * whether a bundled family has the characters a surface asks it to draw, and a
 * per-codepoint fallback is invisible to every assertion below. `glyphs.test.ts`
 * decodes the shipped `woff2` and makes that claim separately.
 */

import { describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  statSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DESIGN = new URL("./", import.meta.url).pathname;
const SRC = join(DESIGN, "..");
const REPO = join(SRC, "..", "..");

const FONTS_CSS = readFileSync(join(DESIGN, "fonts.css"), "utf8");
const BASE_CSS = readFileSync(join(DESIGN, "base.css"), "utf8");
const THEME_CSS = readFileSync(join(DESIGN, "theme.css"), "utf8");

const require_ = createRequire(join(DESIGN, "fonts.test.ts"));

/** One `@font-face` block, comments stripped so prose naming a face is not counted. */
interface Face {
  family: string;
  weight: number;
  style: string;
  /** The bare package specifier inside `url(…)`, exactly as written. */
  src: string;
}

function declaredFaces(): Face[] {
  const css = FONTS_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
  const out: Face[] = [];
  for (const [, body] of css.matchAll(/@font-face\s*\{([^}]*)\}/g)) {
    const field = (name: string): string => {
      const found = new RegExp(`${name}\\s*:\\s*([^;]+);`).exec(body!);
      if (!found) throw new Error(`an @font-face in fonts.css declares no ${name}`);
      return found[1]!.trim();
    };
    const url = /url\(\s*"([^"]+)"\s*\)/.exec(body!);
    if (!url) throw new Error("an @font-face in fonts.css has no quoted url()");
    out.push({
      family: field("font-family").replace(/^"|"$/g, ""),
      weight: Number(field("font-weight")),
      style: field("font-style"),
      src: url[1]!,
    });
  }
  return out;
}

const FACES = declaredFaces();

/** The declared value of a `:root` custom property, without following its `var()`s. */
function declared(name: string): string {
  const found = new RegExp(`^\\s*${name}\\s*:\\s*([^;]+);`, "m").exec(
    BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, ""),
  );
  if (!found) throw new Error(`${name} is not declared in base.css`);
  return found[1]!.replace(/\s+/g, " ").trim();
}

/**
 * The quoted entries of a font stack.
 *
 * Quoting is the distinction that matters. `system-ui`, `-apple-system` and
 * `sans-serif` are generic families the platform is required to provide, so naming
 * one claims nothing about this repository. A quoted family name is a specific
 * typeface, and the app either ships it or it does not.
 */
function namedFamilies(stack: string): string[] {
  return [...stack.matchAll(/"([^"]+)"/g)].map(([, name]) => name!);
}

/** Every source file that can carry a font weight. */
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

describe("the typefaces the chrome names", () => {
  it("names no typeface this repository does not bundle", () => {
    // The Geist regression, stated as a rule rather than as a case. Both chrome
    // stacks are checked; `--font-mono` deliberately is not, and that exclusion is
    // written here rather than left implicit. It is the terminal's face, overwritten
    // at runtime from the appearance setting, and its default chain names Nerd Fonts
    // the user may have installed after the bundled JetBrains Mono. Those are a
    // preference resolved against the system, a different kind of sentence from the one
    // that broke. The default's first entry is held below, in its own test.
    const bundled = new Set(FACES.map((face) => face.family));
    // `--font-sans` is the redrawn interface's stack (spec 048), declared in `theme.css`
    // for Tailwind. It is held to the same rule from the day it was written.
    const sans = /--font-sans\s*:\s*([^;]+);/.exec(THEME_CSS.replace(/\/\*[\s\S]*?\*\//g, ""));
    expect(sans, "theme.css declares no --font-sans").not.toBeNull();
    expect(namedFamilies(sans![1]!)[0]).toBe("Inter");

    const claimed = [
      ...namedFamilies(sans![1]!),
      ...namedFamilies(declared("--font-ui")),
      ...namedFamilies(declared("--font-meta")),
      // `--font-keycap` names only generics today, on purpose — see base.css. It is
      // checked anyway, because the tempting fix for a mixed-face key cap is to write
      // a specific face into it, and any face specific enough to be worth naming is
      // one this repository would then have to ship.
      ...namedFamilies(declared("--font-keycap")),
    ];

    expect(claimed.length).toBeGreaterThan(0);
    expect(
      claimed.filter((family) => !bundled.has(family)),
      `A chrome font stack names a typeface with no @font-face in design/fonts.css. ` +
        `An unavailable family is skipped without any error, so this renders as the ` +
        `next entry in the chain and looks like nothing is wrong. Bundle the face, or ` +
        `take its name out of the stack.`,
    ).toEqual([]);
  });

  it("puts each bundled face first, ahead of the fallbacks that stand in for it", () => {
    // A bundled face listed second is a face that never renders while the entry above
    // it resolves, which is indistinguishable from not bundling it at all.
    expect(namedFamilies(declared("--font-ui"))[0]).toBe("Geist");
    expect(namedFamilies(declared("--font-meta"))[0]).toBe("Geist Mono");
  });

  it("keeps the terminal's face out of the chrome token", () => {
    // `--font-meta` must not become an alias of `--font-mono`, in either direction.
    // App.tsx rewrites `--font-mono` from the appearance setting on every change; if
    // the two were one token, bundling Geist Mono would silently overwrite a face the
    // user chose so that powerlevel10k and starship glyphs render.
    expect(declared("--font-meta")).toContain("var(--font-mono)");
    expect(declared("--font-mono")).not.toContain("Geist");
    expect(declared("--tervin-font-mono")).toBe("var(--font-mono)");
  });
});

describe("the font files this repository bundles", () => {
  it("resolves every src to a file that exists, and to no scheme at all", () => {
    for (const face of FACES) {
      expect(
        /^[a-z][a-z0-9+.-]*:/i.test(face.src),
        `${face.src} carries a URL scheme. A font must come out of the bundle: the ` +
          `app has to draw its first frame with no network, and font-src is 'self'.`,
      ).toBe(false);

      // The latin subset and no other, which is what docs/DESIGN.md says ships. The
      // packages' own `index.css` pulls latin-ext, cyrillic, greek and vietnamese
      // too; importing it instead would quietly multiply the emitted woff2 count and
      // leave the document describing a smaller bundle than the one that ships.
      expect(face.src, `${face.src} is not a latin subset file`).toContain("-latin-");

      // Node resolution, honouring the package's own exports map — the same file the
      // bundler will find. A typo'd subset name fails here rather than becoming a
      // build warning and a missing face.
      const path = require_.resolve(face.src);
      expect(statSync(path).size).toBeGreaterThan(0);

      // woff2's magic number. A `.woff2` that is not one would be accepted by the
      // build, emitted, and then rejected by the WebView at paint time.
      //
      // This says the file is a woff2 and not that it is Geist: the family name
      // lives in the sfnt name table behind woff2's brotli stream, and reading it
      // would mean a font toolchain this project does not have. The identity of the
      // bytes rests on the exact version pinned in package.json.
      expect(readFileSync(path).subarray(0, 4).toString("latin1")).toBe("wOF2");
    }
  });

  it("bundles a face for each weight the interface renders, and for no other", () => {
    // fonts.css is excluded from its own evidence. Its `@font-face` blocks write
    // `font-weight: 700`, and counting that as a weight the interface renders would
    // make the comparison below circular: every bundled weight would prove itself
    // and a face nothing asks for could never be found. The scan is of what asks.
    const files = walk(SRC).filter((file) => !file.endsWith("design/fonts.css"));
    const rendered = new Set<number>();
    const relative: string[] = [];

    for (const file of files) {
      const text = readFileSync(file, "utf8");
      const short = file.slice(SRC.length + 1);

      // The expression is captured whole and every three-digit run taken out of it,
      // so a conditional weight — `marks.has(index) ? 600 : 400` in PathComplete —
      // contributes both of its branches instead of neither.
      //
      // The scan is deliberately over-inclusive: it counts a weight wherever it is
      // written, including the two in main.tsx's fatal overlay, which pins its own
      // `ui-monospace` stack and so never reaches this face at all. Over-inclusive
      // is the safe side of the assertion that matters — a weight that renders
      // without a face is silent, a face bundled for a weight that never lands on it
      // is only bytes. Both are 600 today, so nothing turns on it; if a weight ever
      // appears in that overlay and nowhere else, the exclusion goes here.
      for (const [, expression] of text.matchAll(
        /(?:font-weight|fontWeight)\s*:\s*([^;,}\n]+)/g,
      )) {
        for (const [digits] of expression!.matchAll(/\b[1-9]00\b/g)) {
          rendered.add(Number(digits));
        }
        if (/\b(bold|bolder|lighter|normal)\b/.test(expression!)) relative.push(short);
      }

      // `<strong>` has no weight written anywhere in this repository. Its weight is
      // the user agent's `bolder`, which against the body's 400 computes to 700. Miss
      // this and the eleven of them render in the 600 file with nothing to show for
      // it but slightly thinner text.
      if (/<strong[\s>]/.test(text)) rendered.add(700);
    }

    expect(
      relative.sort(),
      `A font weight is written as a keyword. \`bolder\` and \`lighter\` are relative ` +
        `to the inherited weight, which this scan cannot compute, so the face they ` +
        `land on has to be worked out by a person and the result written down here.`,
    ).toEqual([]);

    const sans = FACES.filter((face) => face.family === "Geist")
      .map((face) => face.weight)
      .sort();

    expect(
      sans,
      `The weights bundled for the interface face no longer match the weights the ` +
        `interface renders. A weight that is rendered but not bundled is drawn in the ` +
        `nearest face that is, silently. A weight that is bundled but not rendered is ` +
        `bytes shipped for a face nothing asks for. Neither is visible without this.`,
    ).toEqual([...rendered].sort());
  });

  // Inter is the redrawn interface's face and JetBrains Mono the terminal's (spec 048).
  // Their weights cannot be derived the way Geist's are above, because a Tailwind class
  // (`font-medium`) is not a `font-weight` declaration this scan can read. The authority
  // is the design pack: the weights its screens load are the weights the screens were
  // drawn with.
  const PACK_SCREEN = join(REPO, "specs", "048-redesign-shadcn", "design", "screens", "Main.html");
  function packWeights(family: string): number[] {
    const query = family.replace(/ /g, "\\+");
    const asked = new RegExp(`family=${query}:wght@([\\d;]+)`).exec(readFileSync(PACK_SCREEN, "utf8"));
    if (!asked) throw new Error(`the design pack's Main.html no longer says which ${family} weights it loads`);
    return asked[1]!.split(";").map(Number).sort();
  }
  const bundledWeights = (family: string) =>
    FACES.filter((face) => face.family === family).map((face) => face.weight).sort();

  it("bundles_the_inter_weights_the_design_pack_draws_with_and_no_other", () => {
    expect(bundledWeights("Inter")).toEqual(packWeights("Inter"));
  });

  it("bundles_the_jetbrains_mono_weights_the_design_pack_draws_with_and_no_other", () => {
    expect(bundledWeights("JetBrains Mono")).toEqual(packWeights("JetBrains Mono"));
  });

  it("bundles one weight of the meta face, because both its readers ask for one", () => {
    const mono = FACES.filter((face) => face.family === "Geist Mono");
    expect(mono.map((face) => face.weight)).toEqual([400]);

    // `.tag` and `.label` are the whole readership of `--font-meta` — the second
    // arrived with spec 20.6, which put the section-label role on the chrome's mono
    // face — and neither sets a weight, so both inherit the body's 400. Half of that
    // claim is checked here; the other half, that no ancestor bolds them, was read at
    // the call sites and cannot be checked statically. If a bold meta element ever
    // appears it will render in the 400 file.
    //
    // `kbd` used to be the second reader and is not any more: no bundled face has a
    // modifier symbol, so a key cap on this token rendered in two typefaces at once.
    // It takes `--font-keycap` now, which names nothing this repository ships, and
    // `glyphs.test.ts` is what measures that claim against the font file rather than
    // against the family name.
    const chrome = BASE_CSS.replace(/\/\*[\s\S]*?\*\//g, "");
    const tag = /(^|\n)\.tag\s*\{([^}]*)\}/.exec(chrome);
    expect(tag, ".tag has no rule in base.css").not.toBeNull();
    expect(tag![2]).toContain("var(--font-meta)");
    expect(tag![2]).not.toContain("font-weight");

    const label = /(^|\n)\.label\s*\{([^}]*)\}/.exec(chrome);
    expect(label, ".label has no rule in base.css").not.toBeNull();
    expect(label![2]).toContain("var(--font-meta)");
    expect(label![2]).not.toContain("font-weight");

    const kbd = /(^|\n)kbd\s*\{([^}]*)\}/.exec(chrome);
    expect(kbd, "kbd has no rule in base.css").not.toBeNull();
    expect(kbd![2]).toContain("var(--font-keycap)");
    expect(kbd![2]).not.toContain("font-weight");
  });

  it("declares no italic face, so the three italic call sites get a synthetic one", () => {
    // Written down rather than left as an absence. FileExplorer slants a symlinked
    // entry and HistorySurface has two `<em>`; all three get the WebView's oblique.
    // If an italic face is ever bundled, this fails and whoever bundled it decides
    // whether `font-synthesis` should still be left alone.
    //
    // Spec 20.10.5 restyled the surface holding two of the three and kept them, which
    // is the decision this comment used to leave open. The symmetric argument would
    // have bundled one — spec 20.6 refused Plex Sans 500 for having no call site and
    // bundled 700 because eleven `<strong>` drew it, and italic has three — but three
    // words in the whole product do not buy a fourth file at first paint, and
    // `font-display` makes a late-arriving face a reflow rather than a repaint. Both
    // marks are load-bearing where they are ("command text *and* output", "what you
    // *asked*"), so the alternative on the table was dropping the stress, not moving
    // it to a weight: `<strong>` already means something else in that same paragraph.
    expect(FACES.every((face) => face.style === "normal")).toBe(true);
    // Declarations only — the comment above the faces explains the choice by name.
    expect(FONTS_CSS.replace(/\/\*[\s\S]*?\*\//g, "")).not.toContain("font-synthesis");
  });
});

const DESIGN_MD = readFileSync(join(REPO, "docs", "DESIGN.md"), "utf8");
const DOCS = join(REPO, "docs");

/**
 * The body of one `## …` section of DESIGN.md, its heading excluded.
 *
 * Split rather than matched: `[\s\S]*?` up to a `$` under the `m` flag stops at the
 * end of the heading's *following line*, which silently returns a one-line section
 * and passes an emptier check than the one intended.
 */
function section(heading: string): string {
  const chunk = DESIGN_MD.split(/\n## /).find((part) => part.startsWith(`${heading}\n`));
  if (!chunk) throw new Error(`docs/DESIGN.md has no "## ${heading}" section`);
  return chunk.slice(heading.length + 1);
}

const TYPE = section("Type");
const FONTS = section("Fonts in the desktop app");

describe("the claim docs/DESIGN.md makes about them", () => {
  it("presents no typeface as the app's that fonts.css does not bundle", () => {
    // Bold in these two sections is reserved for a typeface name, which is what
    // makes the claim extractable at all — prose cannot be parsed for whether it is
    // asserting something. If a future edit bolds anything else in either section,
    // this fails, and the fix is to unbold it rather than to loosen the rule.
    //
    // Both directions are asserted. A name here that is not bundled is the Geist
    // defect verbatim; a bundled face named nowhere means the document has stopped
    // describing a typeface the app draws every frame in.
    const claimed = [...`${TYPE}\n${FONTS}`.matchAll(/\*\*([^*]+)\*\*/g)].map(([, name]) =>
      // A bold span wraps across lines at this document's 80-column width.
      name!.replace(/\s+/g, " ").trim(),
    );

    expect(
      [...new Set(claimed)].sort(),
      `The typefaces docs/DESIGN.md names and the typefaces design/fonts.css ` +
        `bundles have diverged. This document declared Geist for the whole time ` +
        `Geist was absent from the repository: a face named in a specification and ` +
        `shipped by nobody renders as the fallback, and reads as correct until ` +
        `someone compares the two by eye.`,
    ).toEqual([...new Set(FACES.map((face) => face.family))].sort());

    // The section also states how many rules there are, and two families at the
    // right weights can still be more rules than that — a second Mono weight would
    // satisfy both sets above and make the count wrong. The sentence is read in the
    // shape it is written in; if it is reworded, this throws rather than passing
    // over a claim it can no longer find.
    const spelled = [
      "no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten",
      "eleven",
    ];
    const counted = /\b(\w+) `@font-face` rules\b/.exec(FONTS);
    expect(counted, "the fonts section no longer states an @font-face rule count")
      .not.toBeNull();
    expect(counted![1]).toBe(spelled[FACES.length]);
  });

  it("states the weight set fonts.css declares, and no other", () => {
    // The section says which weights ship. Ties that sentence to the CSS so a weight
    // added or dropped there cannot leave the document describing the old set.
    // Any three-digit hundred in the section is read as a weight; there is nothing
    // else in it that takes that shape, and if there ever is, it belongs in prose
    // that spells the number out.
    const stated = [...FONTS.matchAll(/\b[1-9]00\b/g)].map(([digits]) => Number(digits));

    expect(
      [...new Set(stated)].sort(),
      `The weights docs/DESIGN.md states are not the weights design/fonts.css ` +
        `declares. A stated weight with no face is drawn in the nearest one that ` +
        `exists, so the document is the only place the difference is visible.`,
    ).toEqual([...new Set(FACES.map((face) => face.weight))].sort());
  });

  it("names_inter_and_jetbrains_mono_only_because_they_are_bundled", () => {
    // This used to read "names Inter and JetBrains Mono nowhere at all", and the rule has
    // not changed, only what it permits. The two were forbidden because the document once
    // claimed them for the app while the app had neither; Geist came off the same list the
    // day it was bundled. Spec 048 sets the redrawn interface in Inter and the terminal in
    // JetBrains Mono, so each name is allowed from the commit that bundles its face and
    // not one commit earlier.
    //
    // The rule this encodes is the one worth keeping either way: a face named in a
    // specification and shipped by nobody renders as the fallback and reads as correct
    // until somebody compares the two by eye.
    const bundled = new Set(FACES.map((face) => face.family));
    const unbacked = ["Inter", "JetBrains Mono"].filter(
      (family) => new RegExp(`\\b${family}\\b`).test(DESIGN_MD) && !bundled.has(family),
    );

    expect(
      unbacked,
      `docs/DESIGN.md names a typeface design/fonts.css does not bundle. Bundle it first: ` +
        `the standard is that the claim follows the thing working, not the other way round.`,
    ).toEqual([]);
  });

  it("links only files that exist", () => {
    // The other half of the same defect: the fonts paragraph linked
    // ui/src/design/fonts.css for as long as that file did not exist. Relative
    // targets only — an http link is not checkable without a network, and this
    // suite does not take one.
    const missing = [...DESIGN_MD.matchAll(/\]\((\.[^)#]*)[^)]*\)/g)]
      .map(([, target]) => target!)
      .filter((target) => !existsSync(join(DOCS, target)));

    expect(
      missing,
      `docs/DESIGN.md links a path that is not in the tree. A link to a file that ` +
        `does not exist reads as evidence for the sentence it sits in.`,
    ).toEqual([]);
  });
});

describe("the production bundle", () => {
  /**
   * Vite's own API against the repository's own config, with only the output
   * directory moved. Nothing about the font pipeline is reproduced here: the
   * `url()` rewriting, the asset hashing and the emitted stylesheet are the real
   * ones, because the rewritten paths are the claim and they exist nowhere else.
   */
  async function buildToTemp(): Promise<{ css: string; everyCss: string; dir: string }> {
    const { build } = await import("vite");
    const dir = mkdtempSync(join(tmpdir(), "tervin-fonts-"));
    await build({
      configFile: join(REPO, "vite.config.ts"),
      root: join(REPO, "ui"),
      logLevel: "silent",
      build: { outDir: dir, emptyOutDir: true },
    });
    const assets = join(dir, "assets");
    const sheets = readdirSync(assets).filter((name) => name.endsWith(".css"));
    if (sheets.length === 0) throw new Error("the build emitted no stylesheet");
    // Which sheet the first frame paints with, read from the manifest rather than
    // guessed at by name. The build emits one stylesheet per chunk that carries CSS, so
    // since the surfaces were split there are several of them; `readdirSync().find()`
    // used to answer this and quietly started answering with a lazy surface's sheet,
    // which fetches nothing and declares no face.
    const manifest = JSON.parse(
      readFileSync(join(dir, ".vite", "manifest.json"), "utf8"),
    ) as Record<string, { isEntry?: boolean; css?: string[]; imports?: string[] }>;
    // `index.html` by name, and every sheet its static imports carry as well. The quick
    // terminal's page is a second entry, so the CSS both pages import (`fonts.css` and
    // `base.css`) is emitted once in a shared chunk that `index.html` links beside its own.
    const entrySheets: string[] = [];
    const visit = (key: string, seen: Set<string>) => {
      if (seen.has(key)) return;
      seen.add(key);
      // Imports first, which is the order the built page links them in and so the
      // cascade order the check below on `:root` is about.
      for (const imported of manifest[key]?.imports ?? []) visit(imported, seen);
      entrySheets.push(...(manifest[key]?.css ?? []));
    };
    visit("index.html", new Set());
    if (entrySheets.length === 0) throw new Error("the manifest names no stylesheet for the entry");
    return {
      css: entrySheets.map((sheet) => readFileSync(join(dir, sheet), "utf8")).join("\n"),
      // Every sheet the build wrote. A `url()` in a lazily loaded one is still a fetch
      // from CSS, so the census below is over all of them and not only the entry's.
      everyCss: sheets.map((name) => readFileSync(join(assets, name), "utf8")).join("\n"),
      dir,
    };
  }

  it("serves every font it ships from inside the application", async () => {
    const { css, everyCss, dir } = await buildToTemp();
    try {
      const urls = [...everyCss.matchAll(/url\(([^)]*)\)/g)].map(([, url]) =>
        url!.replace(/^["']|["']$/g, ""),
      );

      // Not "no https anywhere in ui-dist" — that string is already in the shipped
      // JavaScript today, because React embeds https://react.dev/errors/ in its
      // minified messages and the sourcemap carries far more. The claim is about the
      // stylesheet's own fetches, which is where a font would be reached for.
      expect(
        urls.length,
        `The built stylesheet fetches a different number of things than fonts.css ` +
          `declares. Nothing but the faces should be fetched from CSS here, and a ` +
          `count of zero would make the assertion below pass over an empty list.`,
      ).toBe(FACES.length);
      expect(
        urls.filter((url) => !url.startsWith("/assets/")),
        `The shipped stylesheet fetches something that is not a bundled asset. The ` +
          `first frame has to draw with no network, and tauri.conf.json sets ` +
          `font-src 'self' data: — a remote URL here renders nothing and reports it ` +
          `nowhere except the WebView console.`,
      ).toEqual([]);

      for (const face of FACES) {
        const rule = new RegExp(
          `@font-face\\{[^}]*font-family:${face.family}[^}]*font-weight:${face.weight}[^}]*\\}`,
        ).exec(css);
        expect(rule, `${face.family} ${face.weight} is missing from the built CSS`)
          .not.toBeNull();

        const url = /url\(([^)]*)\)/.exec(rule![0])![1]!;
        const file = join(dir, url.replace(/^\//, ""));
        // The rule can name a file the build never wrote — a rewritten path is not
        // evidence that anything was emitted at it.
        expect(readFileSync(file).subarray(0, 4).toString("latin1")).toBe("wOF2");
      }

      // The faces have to be declared before the rules that name them, or the first
      // frame paints in the fallback and swaps afterwards. main.tsx imports
      // design/fonts.css above design/base.css to get this, and nothing else in the
      // build preserves that order.
      expect(
        css.indexOf("@font-face"),
        `The built stylesheet declares :root before the @font-face rules. Swap the ` +
          `two stylesheet imports in main.tsx back: a face declared after the rule ` +
          `that names it means the first frame paints in the fallback and swaps.`,
      ).toBeLessThan(css.indexOf(":root"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
    // A real production build of the whole app. It takes roughly half a second on
    // this machine; the ceiling is for a cold machine, not for the expected cost.
  }, 120_000);
});
