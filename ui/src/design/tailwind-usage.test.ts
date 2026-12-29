/**
 * The brief's rules, held over the code the redesign adds.
 *
 * Spec 048 keeps the rules the old design system had tests for (no glass, glow only on
 * something running, no text under 12px, no bar with an invented end) and adds one: the
 * attention colour is for "waiting on you" and nothing else. The old system's tests retired
 * with it in phase 8, and these read every source file under `ui/src`.
 *
 * Source scans, all of them: a class string is text, and what a class does is decided by
 * Tailwind at build time, so the claim is "nothing here asks for it" and not "nothing is
 * drawn". What the window draws is for `specs/048-redesign-shadcn/seen.md`.
 */

import { describe, expect, it } from "vitest";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createRequire } from "node:module";
import { REDRAWN_FILES, REDRAWN_FOLDERS, isRedrawn } from "./redrawn";

const SRC = join(new URL("./", import.meta.url).pathname, "..");

/** The one file allowed to write a colour, and so exempt from the colour scan. */
const THEME_FILE = "design/theme.css";

/** The one module that draws a picture (#995); `terminalimage.dom.test.tsx` holds where. */
const PICTURE_FILE = "lib/terminalimage.ts";

/** Files whose colours are data and not the interface's paint. */
const COLOUR_DATA = new Set([
  // The terminal palettes a person picks from, and xterm's 256-colour table.
  "design/themes.ts",
  // Black and white, which a colour is moved toward until it can be read.
  "design/ground.ts",
  "terminal/wellc.ts",
  // A contact sheet and a measurement page. Neither is in the app's build.
  "design/themesheet.testkit.ts",
  "terminal/spike049-harness.ts",
]);

/**
 * Who may read the attention colour: the waiting slot, the approval card, the glyph that
 * draws a waiting state, the pane header's badge and the tab's waiting glyph.
 */
const MAY_READ_ATTENTION = new Set([
  THEME_FILE,
  "design/tervin/WaitingBlock.tsx",
  "design/tervin/ApprovalCard.tsx",
  // The modal approval sheet: the same card as the inline one, for a request no pane draws.
  "components/ApprovalSheet.tsx",
  "design/tervin/StateGlyph.tsx",
  // The pane header's "Waiting for approval" badge, and the tab's pause glyph (phase 3).
  "design/tervin/PaneHeader.tsx",
  // And the dashed ring on a pane that wants you.
  "design/tervin/terminal.css",
  // The Agents surface's waiting cards and the glyph on their group's heading (phase 4).
  "design/tervin/Agents.tsx",
]);

interface Source {
  /** Path relative to `ui/src`. */
  name: string;
  text: string;
}

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, out);
    else if (/\.(tsx?|css)$/.test(entry.name) && !entry.name.includes(".test.")) out.push(path);
  }
  return out;
}

const read = (path: string): Source => ({
  name: path.slice(SRC.length + 1),
  // Comments are prose about the rules and name the things the rules forbid.
  text: readFileSync(path, "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, ""),
});

const EVERYTHING = walk(SRC).map(read);

/** Every match of `pattern` in a file, as "file: match". */
function hits(file: Source, pattern: RegExp): string[] {
  return [...file.text.matchAll(pattern)].map((match) => `${file.name}: ${match[0].trim()}`);
}

/**
 * Every class name the page's own sheets already mean something by: the selectors of the
 * sheets `app.css` imports, xterm.js's own sheet included.
 *
 * A Tailwind utility outranks the `app` layer, and a utility is emitted for the whole
 * page, not for the component that wrote it. So `shadow` or `invisible` would land on
 * xterm's scrollbar, which uses both words as class names. That happened in the spike.
 */
const OLD_SHEETS = [...readFileSync(join(SRC, "design", "app.css"), "utf8").matchAll(
  /@import\s+"([^"]+)"\s+layer\(app\)/g,
)].map(([, spec]) =>
  spec!.startsWith(".")
    ? join(SRC, "design", spec!)
    : createRequire(join(SRC, "design", "app.css")).resolve(spec!),
);

const OLD_CLASS_NAMES = new Set(
  OLD_SHEETS.flatMap((path) =>
    [
      ...readFileSync(path, "utf8")
        .replace(/\/\*[\s\S]*?\*\//g, "")
        // Declarations out, so a `.5` in a value is not read as a class.
        .replace(/\{[^{}]*\}/g, "{}")
        .matchAll(/\.([a-zA-Z_][\w-]*)/g),
    ].map(([, name]) => name!),
  ),
);

/**
 * The string literals inside every `className` attribute: `"a b"`, a template's static
 * parts, and the literals of a `cn()` call or a ternary within the braces. A class held in
 * a constant elsewhere is not seen; the build test above still catches it when the name is
 * also a utility.
 */
function classLiterals(text: string): string[] {
  const out: string[] = [];
  for (const match of text.matchAll(/className=(["{])/g)) {
    let i = match.index! + match[0].length;
    if (match[1] === '"') {
      out.push(text.slice(i, text.indexOf('"', i)));
      continue;
    }
    // To the brace that closes the attribute, collecting literals on the way.
    for (let depth = 1; i < text.length && depth > 0; i++) {
      const c = text[i]!;
      if (c === "{") depth++;
      else if (c === "}") depth--;
      else if (c === '"' || c === "'" || c === "`") {
        const end = text.indexOf(c, i + 1);
        out.push(text.slice(i + 1, end).replace(/\$\{[^}]*\}/g, " "));
        i = end;
      }
    }
  }
  return out;
}

/** The old system's tokens: `--tervin-*`, the control-height rungs and its two faces. */
const OLD_TOKEN = /--tervin-[\w-]+|var\(--h-\d+|--font-(?:ui|meta)\b/g;

const GLOW_IMPORT = /from\s+["'][^"']*design\/glow\b[^"']*["']/g;

/** A CSS gradient, a Tailwind one, or an SVG one. */
const GRADIENT = /bg-gradient|bg-(?:linear|radial|conic)\b|(?:linear|radial|conic)-gradient|<(?:linear|radial)Gradient\b/g;

/**
 * The logo, the one gradient there is: drawn inline by `Mark.tsx` so its stops are theme
 * tokens, and shipped as `assets/tervin-logo.svg`, which no scan here walks.
 */
const LOGO = new Set(["components/Mark.tsx"]);

/** Every file under a folder, of any kind, so a sheet by a forbidden name is found too. */
function walkAll(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walkAll(path, out);
    else out.push(path);
  }
  return out;
}

const PALETTE =
  "black|white|slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose";
const PAINTS = "bg|text|border|ring|outline|fill|stroke|shadow|decoration|divide|caret|accent|from|via|to";

const RULES: Record<string, { scan: (file: Source) => string[]; breaks: Source }> = {
  no_colour_is_written_outside_the_theme_file: {
    scan: (file) =>
      file.name === THEME_FILE || COLOUR_DATA.has(file.name)
        ? []
        : [
            // A literal, in a stylesheet, a style object or an arbitrary class (`bg-[#fff]`).
            ...hits(file, /#[0-9a-fA-F]{3,8}\b(?![\w-])/g),
            ...hits(file, /\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(/g),
            // Tailwind's own palette is a hardcoded colour with a name.
            ...hits(file, new RegExp(`\\b(?:${PAINTS})-(?:${PALETTE})(?:-\\d{2,3})?\\b`, "g")),
          ],
    breaks: { name: "components/ui/x.tsx", text: `<i className="bg-[#ff5fc4] text-white" />` },
  },

  no_class_sets_text_below_twelve_pixels: {
    scan: (file) =>
      [
        ...file.text.matchAll(/\btext-\[([\d.]+)(px|rem|em)\]|font-?[sS]ize["']?\s*:\s*["']?([\d.]+)(px|rem|em)?/g),
      ]
        .filter(([, a, unitA, b, unitB]) => {
          const unit = unitA ?? unitB ?? "px";
          // `em` is relative to a parent this scan cannot see, so it is read as `rem`: the
          // smallest parent the new interface sets is the 12px floor itself.
          return Number(a ?? b) * (unit === "px" ? 1 : 16) < 12;
        })
        .map((match) => `${file.name}: ${match[0]}`),
    breaks: { name: "components/ui/x.tsx", text: `<i className="text-[11px] text-[0.6rem]" />` },
  },

  the_attention_colour_is_read_by_the_waiting_components_and_no_other_file: {
    scan: (file) =>
      MAY_READ_ATTENTION.has(file.name)
        ? []
        : hits(file, new RegExp(`var\\(--attention|\\b(?:${PAINTS})-attention\\b`, "g")),
    breaks: { name: "components/ui/badge.tsx", text: `<i className="bg-attention" />` },
  },

  the_live_tokens_are_read_only_under_a_live_selector: {
    scan: (file) => {
      if (file.name === THEME_FILE) return [];
      if (file.name.endsWith(".css")) {
        return [...file.text.matchAll(/([^{}]+)\{([^{}]*--live-(?:border|glow|filter)[^{}]*)\}/g)]
          .filter(([, selector]) => !/\[data-live\]|\.spin\b/.test(selector!))
          .map(([, selector]) => `${file.name}: ${selector!.trim()}`);
      }
      // A class at a time: the variant that makes it conditional is part of the class.
      return file.text
        .split(/[\s"'`]+/)
        .filter((token) => /live-(?:border|glow|filter)/.test(token))
        .filter((token) => !/(?:^|:)data-\[live\]:/.test(token))
        .map((token) => `${file.name}: ${token}`);
    },
    breaks: {
      name: "design/tervin/x.tsx",
      text: `<i className="border-live-border [box-shadow:var(--live-glow)]" />`,
    },
  },

  nothing_blurs_a_backdrop_and_nothing_draws_a_gradient_but_the_logo: {
    // The logo is an SVG and is not walked at all; it is the one gradient there is.
    scan: (file) =>
      hits(file, /backdrop-blur|backdrop-filter|bg-gradient|bg-(?:linear|radial|conic)\b|(?:linear|radial|conic)-gradient/g),
    breaks: {
      name: "components/ui/x.tsx",
      text: `<i className="backdrop-blur-xs bg-linear-to-r" style={{ background: "linear-gradient(red, blue)" }} />`,
    },
  },

  // The owner's exception (#995): one picture, behind the terminal's grid, sharp and dimmed.
  a_picture_is_drawn_behind_the_terminal_and_on_no_other_surface: {
    scan: (file) =>
      file.name === PICTURE_FILE
        ? []
        : // A font's file and an SVG's own `url(#id)` are not pictures.
          hits(
            file,
            /\bbackgroundImage\b|\bbackground-image\b|\bbg-\[url|\burl\((?!["']?[^)"']*\.(?:woff2?|ttf)|#)|\bdrawPicture\b/g,
          ).filter((hit) => hit !== "components/TerminalPane.tsx: drawPicture"),
    breaks: { name: "surfaces/board/x.tsx", text: `<i style={{ backgroundImage: "url(a.png)" }} className="bg-[url(a.png)]" />` },
  },

  nothing_is_blurred: {
    // `.blur()` on an element is about the keyboard.
    scan: (file) => [
      ...hits(file, /(?<![.\w])blur\(/g),
      ...classLiterals(file.text)
        .flatMap((literal) => literal.split(/\s+/))
        .filter((name) => /(?:^|:)blur(?:-|$)/.test(name))
        .map((name) => `${file.name}: class ${name}`),
    ],
    breaks: { name: "lib/x.tsx", text: `<i className="hover:blur" />` },
  },

  no_component_asks_for_a_class_the_pages_own_sheets_define: {
    // The page's own sheets are `tervin/app.css`, which defines none, and xterm's, whose
    // elements a utility of the same name would restyle. The old tokens and the Glow imports are `nothing_of_the_old_system_remains`'s,
    // over every file.
    scan: (file) =>
      classLiterals(file.text)
        .flatMap((literal) => literal.split(/\s+/))
        .filter((name) => OLD_CLASS_NAMES.has(name))
        .map((name) => `${file.name}: class ${name}`),
    breaks: { name: "components/X.tsx", text: `<i className={cn("invisible", ok && "flex")} />` },
  },

  nothing_draws_a_progress_bar: {
    scan: (file) => hits(file, /role=["']progressbar["']|<progress\b|<Progress\b/g),
    breaks: { name: "components/ui/x.tsx", text: `<div role="progressbar" aria-valuemax={100} />` },
  },
};

describe("what the interface is allowed to ask Tailwind for", () => {
  for (const [name, rule] of Object.entries(RULES)) {
    it(name, () => {
      expect(EVERYTHING.flatMap(rule.scan)).toEqual([]);
    });
  }

  it("the_same_scans_fail_on_a_file_written_to_break_each_rule", () => {
    for (const [name, rule] of Object.entries(RULES)) {
      expect(rule.scan(rule.breaks).length, `${name} passes a file written to break it`)
        .toBeGreaterThan(0);
    }
  });

  it("nothing_of_the_old_system_remains", () => {
    // Phase 8's done condition (T114), over every source file in `ui/src`: no old token read or written, no Glow import, no blur and no gradient
    // but the logo's, and neither of the two sheets on disk. Comments are prose and are
    // stripped by `read`; several still tell the history these names belong to.
    const ALL = walkAll(SRC);
    // This file's own fixture below writes the import it forbids, so it is not its own subject.
    const TESTS = ALL.filter((path) => /\.tsx?$/.test(path) && /\.test\./.test(path))
      .map(read)
      .filter((file) => file.name !== "design/tailwind-usage.test.ts");
    const found = [
      ...EVERYTHING.flatMap((file) => hits(file, OLD_TOKEN)),
      ...[...EVERYTHING, ...TESTS].flatMap((file) => hits(file, GLOW_IMPORT)),
      ...EVERYTHING.flatMap((file) => hits(file, /backdrop-blur|backdrop-filter/g)),
      ...EVERYTHING.filter((file) => !LOGO.has(file.name)).flatMap((file) => hits(file, GRADIENT)),
      ...ALL.filter((path) => /(?:^|\/)(?:base|glow)\.css$/.test(path)).map((path) => path.slice(SRC.length + 1)),
    ];
    expect(found, "the old design system is still in ui/src").toEqual([]);
    expect(existsSync(join(SRC, "design", "glow")), "design/glow is still on disk").toBe(false);

    // The scans fail on a file written to break them, and the logo's own file holds the
    // gradient the exemption is for.
    const broken: Source = {
      name: "components/X.tsx",
      text:
        `import { Pill } from "../design/glow/Pill";\n` +
        `<i style={{ color: "var(--tervin-ink)", height: "var(--h-28)", backdropFilter: "blur(4px)" }} />\n` +
        `<svg><linearGradient id="g" /></svg>`,
    };
    expect([OLD_TOKEN, GLOW_IMPORT, GRADIENT].map((pattern) => hits(broken, pattern).length)).toEqual([2, 1, 1]);
    for (const logo of LOGO) {
      expect(hits(read(join(SRC, logo)), GRADIENT).length, `${logo} draws no gradient`).toBeGreaterThan(0);
    }
  });

  it("tailwind_reads_the_redrawn_folders_and_no_other", () => {
    const entry = readFileSync(join(SRC, "design", "tailwind.css"), "utf8");
    expect(entry).toMatch(/^@import "tailwindcss\/utilities\.css" layer\(utilities\) source\(none\);$/m);
    // By line, and not after stripping comments: `/**/` inside a glob is not one.
    const read = [...entry.matchAll(/^@source\s+"([^"]+)";$/gm)].map(([, glob]) =>
      // Relative to `ui/src/design`, down to the folder a glob starts in, or the one file.
      join("design", glob!.includes("/**") ? glob!.slice(0, glob!.indexOf("/**")) : glob!),
    );
    expect(read.sort()).toEqual([...REDRAWN_FOLDERS, ...REDRAWN_FILES].sort());
    // A component left out is drawn without any class only it uses, and nothing says so: six
    // were, while the list was of files.
    const unread = EVERYTHING.map((file) => file.name).filter((name) => name.endsWith(".tsx") && !isRedrawn(name));
    // The tests' own mount, which draws nothing.
    expect(unread).toEqual(["app.harness.tsx"]);
  });

  it("no_utility_the_build_emits_is_a_class_the_old_interface_already_uses", async () => {
    // Read off a real build, because only Tailwind knows which words in a file it took
    // for a utility. A variant makes a different class (`hover:shadow` is not `.shadow`),
    // so what is compared is exactly the selectors that reach the page.
    const { build } = await import("vite");
    const dir = mkdtempSync(join(tmpdir(), "tervin-tailwind-"));
    try {
      await build({
        configFile: join(SRC, "..", "..", "vite.config.ts"),
        root: join(SRC, ".."),
        logLevel: "silent",
        build: { outDir: dir, emptyOutDir: true },
      });
      const css = readdirSync(join(dir, "assets"))
        .filter((name) => name.endsWith(".css"))
        .map((name) => readFileSync(join(dir, "assets", name), "utf8"))
        .join("\n");
      const start = css.indexOf("@layer utilities{");
      expect(start, "the build has no utilities layer").toBeGreaterThan(-1);
      // To the brace that closes the layer: what follows it in the file is unlayered.
      let depth = 0;
      let end = start;
      for (; end < css.length; end++) {
        if (css[end] === "{") depth++;
        else if (css[end] === "}" && --depth === 0) break;
      }
      const utilities = css.slice(start, end);
      const emitted = new Set(
        [...utilities.matchAll(/\.((?:\\.|[\w-])+)/g)].map(([, name]) => name!.replace(/\\/g, "")),
      );

      expect(emitted.size, "the utilities layer parsed to nothing").toBeGreaterThan(100);
      expect(emitted.has("inline-flex")).toBe(true);
      // xterm's sheet alone since spec 048's T102: about forty.
      expect(OLD_CLASS_NAMES.size, "the page's sheets parsed to no class names").toBeGreaterThan(20);
      expect(OLD_CLASS_NAMES.has("shadow") && OLD_CLASS_NAMES.has("invisible")).toBe(true);

      expect(
        [...emitted].filter((name) => OLD_CLASS_NAMES.has(name)).sort(),
        `A component uses a Tailwind class whose name xterm's sheet already uses. The ` +
          `utility outranks it and restyles xterm's element. Write it another way.`,
      ).toEqual([]);

      // Keyframes are one namespace for the whole page, layers or not: a second
      // `@keyframes spin` would replace the first for the old sheets as well.
      const keyframes = [...css.matchAll(/@keyframes ([\w-]+)/g)].map(([, name]) => name!);
      expect(keyframes.filter((name, i) => keyframes.indexOf(name) !== i)).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 120_000);

  it("reads_the_files_it_names_so_an_empty_walk_cannot_pass", () => {
    const names = new Set(EVERYTHING.map((file) => file.name));
    for (const file of [...MAY_READ_ATTENTION, ...COLOUR_DATA, ...LOGO, PICTURE_FILE, "App.tsx", "components/TerminalPane.tsx"]) {
      expect(names.has(file), `${file} is not a source file`).toBe(true);
    }
  });
});
