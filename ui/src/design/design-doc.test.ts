/**
 * `docs/DESIGN.md` says what shipped, read back out of what shipped.
 *
 * The document is the reference `CLAUDE.md` routes every interface change through, so a
 * number in it that the code does not hold is worse than no number at all: the next person
 * builds to the document, the document is wrong, and nothing anywhere fails. Before spec
 * 20.15 it published a spacing scale four rungs out of date and two keyboard shortcuts that
 * dispatched nothing; this file exists against that.
 *
 * Spec 048 phase 8 rewrote the document for the system that replaced the old one, and this
 * file with it. Every token, size, width, duration, chord and measure the document prints is
 * parsed out of it and compared with `theme.css`, `tailwind.css`, `tervin/app.css`,
 * `keymap.ts`, `App.tsx`, `tauri.conf.json` or the component that draws it. The parse is the
 * load-bearing part: each pattern is required to match, so a rewording that puts a claim out
 * of reach throws rather than passing over a claim it can no longer find.
 *
 * **What it cannot check is the prose.** Whether the argument for a number is still the
 * right argument is a reading job. And nothing here renders: a width read out of a class
 * string is the width asked for, and the window is `specs/048-redesign-shadcn/seen.md`'s.
 */

import { describe, expect, it } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { contrastRatio } from "./contrast";
import { ACTION_STATUS, DEFAULT_BINDINGS, parseChord, sameChord } from "../lib/keymap";
import { DEFAULT_APPEARANCE } from "../lib/store";

const DESIGN_DIR = new URL("./", import.meta.url).pathname;
const SRC = join(DESIGN_DIR, "..");
const REPO = join(SRC, "..", "..");
const DOCS = join(REPO, "docs");

const DESIGN_MD = readFileSync(join(DOCS, "DESIGN.md"), "utf8");
const CLAUDE_MD = readFileSync(join(REPO, "CLAUDE.md"), "utf8");
const source = (path: string) => readFileSync(join(SRC, path), "utf8");
const stripComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, "");

const THEME_CSS = stripComments(source("design/theme.css"));
const APP_CSS = stripComments(source("design/tervin/app.css"));

/**
 * The document with every run of whitespace collapsed, so a claim and its number may land
 * on different lines of the 100-column wrap without the assertion caring where it broke.
 */
const FLOW = DESIGN_MD.replace(/\s+/g, " ");

/** One capture, or a failure naming what went missing. Every parse goes through here. */
function claim(pattern: RegExp, what: string, text: string = FLOW): RegExpExecArray {
  const found = pattern.exec(text);
  if (!found) {
    throw new Error(
      `${what} is no longer stated in a form this file can read. Either the claim was ` +
        `reworded, in which case move the pattern, or it was deleted, in which case the value ` +
        `it pinned is now unchecked.`,
    );
  }
  return found;
}

/** The declarations of the one block a stylesheet opens with `selector {`. */
function block(css: string, selector: string): Map<string, string> {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const found = [...css.matchAll(new RegExp(`(?:^|\\n)${escaped}\\s*\\{([^}]*)\\}`, "g"))];
  if (found.length !== 1) throw new Error(`expected one \`${selector}\` block, found ${found.length}`);
  const out = new Map<string, string>();
  for (const [, name, value] of found[0]![1]!.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    out.set(name!, value!.replace(/\s+/g, " ").trim());
  }
  return out;
}

const LIGHT = block(THEME_CSS, ":root");
const DARK = block(THEME_CSS, ".dark");

/** A declaration inside one rule of a stylesheet. */
function ruleProperty(css: string, selector: string, property: string): string {
  const rule = new RegExp(`(?:^|[}\\n])\\s*${selector}\\s*\\{([^}]*)\\}`).exec(css);
  if (!rule) throw new Error(`no ${selector} rule`);
  const declared = new RegExp(`(?:^|;|\\{|\\s)${property}\\s*:\\s*([^;]+)`).exec(rule[1]!);
  if (!declared) throw new Error(`${selector} declares no ${property}`);
  return declared[1]!.trim();
}

/** A section of the document, from its `## ` heading to the next. */
function section(heading: string): string {
  const start = DESIGN_MD.indexOf(`\n## ${heading}`);
  if (start < 0) throw new Error(`docs/DESIGN.md has no section headed ${heading}`);
  const end = DESIGN_MD.indexOf("\n## ", start + 1);
  return DESIGN_MD.slice(start, end < 0 ? undefined : end);
}

describe("the token table docs/DESIGN.md publishes", () => {
  const ROWS = [...DESIGN_MD.matchAll(/^\| `(--[\w-]+)` \| `([^`]+)` \| (?:`([^`]+)`|inherited) \|$/gm)].map(
    ([, name, light, dark]) => ({ name: name!, light: light!, dark: dark ?? null }),
  );

  it("prints_every_token_at_the_value_theme_css_gives_it_in_each_theme", () => {
    expect(ROWS.length, "the token table in docs/DESIGN.md is unreadable").toBeGreaterThan(40);
    const wrong = ROWS.flatMap((row) => {
      const out: string[] = [];
      if (LIGHT.get(row.name) !== row.light) out.push(`${row.name} light: ${row.light} / ${LIGHT.get(row.name)}`);
      const dark = DARK.get(row.name) ?? null;
      if (dark !== row.dark) out.push(`${row.name} dark: ${row.dark} / ${dark}`);
      return out;
    });
    expect(wrong, "a value in docs/DESIGN.md's token table is not theme.css's").toEqual([]);
  });

  it("accounts_for_every_token_theme_css_declares_and_no_other", () => {
    // Both directions: a token added to theme.css with no row is a colour the reference does
    // not know about, and a row for a token that left is a colour nothing draws.
    expect(ROWS.map((row) => row.name).sort()).toEqual(
      [...new Set([...LIGHT.keys(), ...DARK.keys()])].sort(),
    );
  });

  it("names_the_terminal_as_the_dark_themes_darkest_colour_at_the_value_it_holds", () => {
    const stated = claim(/`--terminal` is the darkest colour the theme writes\.\*\* It is `(#[0-9a-f]{6})`/, "the terminal's value");
    expect(stated[1]).toBe(DARK.get("--terminal"));
  });

  it("names_the_default_theme_store_ts_opens_a_workspace_in", () => {
    claim(/A new workspace opens in the dark theme, which is `DEFAULT_APPEARANCE\.theme`/, "the default theme");
    expect(DEFAULT_APPEARANCE.theme).toBe("dark");
  });

  it("lists_exactly_the_files_tailwind_usage_lets_read_the_attention_colour", () => {
    // The list a reader acts on and the list the test enforces are one list, read from both.
    const test = source("design/tailwind-usage.test.ts");
    const set = claim(/const MAY_READ_ATTENTION = new Set\(\[([\s\S]*?)\]\);/, "MAY_READ_ATTENTION", test)[1]!;
    const enforced = [...stripComments(set).replace(/\/\/[^\n]*/g, "").matchAll(/"([^"]+)"/g)].map(([, f]) => f!);
    enforced.push("design/theme.css"); // `THEME_FILE`, named by constant in the set.
    const attention = section("The attention colour");
    const printed = [...attention.matchAll(/^- `([^`]+)`/gm)].map(([, f]) => f!);
    expect(printed.length, "the attention section's list is unreadable").toBeGreaterThan(3);
    expect(printed.sort()).toEqual([...new Set(enforced)].sort());
  });

  it("states_the_two_kept_colours_contrast_at_the_ratios_the_tokens_measure", () => {
    const path = claim(/`--path` on the light theme's `--terminal` measures (\d+\.\d+)/, "--path's ratio");
    expect(path[1]).toBe(contrastRatio(LIGHT.get("--path")!, LIGHT.get("--terminal")!).toFixed(2));
    const dark = claim(/On the dark terminal it measures (\d+\.\d+)/, "--path's dark ratio");
    expect(dark[1]).toBe(contrastRatio(DARK.get("--path")!, DARK.get("--terminal")!).toFixed(2));
    const activity = claim(/`--activity` on the dark theme's `--background` measures (\d+\.\d+)/, "--activity's ratio");
    expect(activity[1]).toBe(contrastRatio(DARK.get("--activity")!, DARK.get("--background")!).toFixed(2));
    const narrowest = claim(/label on `--primary`, at (\d+\.\d+)/, "the narrowest passing pair");
    expect(narrowest[1]).toBe(contrastRatio(LIGHT.get("--primary-foreground")!, LIGHT.get("--primary")!).toFixed(2));
  });
});

describe("the type docs/DESIGN.md publishes", () => {
  it("names_the_interface_size_both_rules_set", () => {
    const size = claim(/The interface is set in \*\*Inter\*\* at (\d+)px with a line height of (\d+(?:\.\d+)?)/, "the interface size");
    expect(ruleProperty(APP_CSS, "body", "font-size")).toBe(`${size[1]}px`);
    expect(ruleProperty(APP_CSS, "body", "line-height")).toBe(size[2]);
    const tv = /\.tv \{([^}]*)\}/.exec(source("design/tailwind.css"))![1]!;
    expect(tv).toContain(`font-size: ${size[1]}px;`);
    expect(tv).toContain(`line-height: ${size[2]};`);
  });

  it("names_the_floor_type_floor_enforces_and_the_two_sizes_it_still_lets_through", () => {
    const test = source("design/type-floor.test.ts");
    const floor = claim(/const FLOOR = (\d+);/, "the floor in type-floor.test.ts", test)[1];
    claim(new RegExp(`No text is drawn below ${floor}px, except the sites named in`), "the floor");
    const kept = [...new Set([...test.matchAll(/(\d+\.\d+)px/g)].map(([, n]) => n!))].sort();
    expect(kept).toEqual(["10.5", "11.5"]);
    for (const size of kept) expect(section("Type"), `${size}px is not named`).toContain(`${size}px`);
  });

  it("names_the_terminal_default_the_store_opens_with", () => {
    const stated = claim(/\*\*JetBrains Mono\*\* at (\d+)px with a line height of (\d+(?:\.\d+)?)/, "the terminal default");
    expect(Number(stated[1])).toBe(DEFAULT_APPEARANCE.fontSize);
    expect(Number(stated[2])).toBe(DEFAULT_APPEARANCE.lineHeight);
  });
});

describe("the geometry docs/DESIGN.md publishes", () => {
  it("prints_the_one_radius_and_every_rung_at_the_length_it_resolves_to", () => {
    const radius = claim(/one radius, `--radius`, at `([\d.]+)rem`, which is (\d+)px/, "the radius");
    expect(LIGHT.get("--radius")).toBe(`${radius[1]}rem`);
    const px = Number(radius[1]) * 16;
    expect(px).toBe(Number(radius[2]));

    const inline = block(THEME_CSS, "@theme inline");
    const rungs = [...inline].filter(([name]) => name.startsWith("--radius-"));
    expect(rungs.length).toBeGreaterThan(3);
    for (const [name, value] of rungs) {
      const factor = /\*\s*([\d.]+)\)/.exec(value)?.[1] ?? "1";
      const stated = claim(new RegExp(`\`${name}\` (\\d+)px`), `${name}'s length`);
      expect(Number(stated[1]), name).toBe(Math.round(px * Number(factor)));
    }
  });

  it("prints_the_button_heights_the_vendored_button_draws", () => {
    const button = source("components/ui/button.tsx");
    const height = (size: string) =>
      Number(claim(new RegExp(`\\b${size}: "h-(\\d+)`), `the ${size} button`, button.replace(/\s+/g, " "))[1]) * 4;
    const stated = claim(/A `Button` is (\d+)px at `xs`, (\d+)px at `sm`, (\d+)px by default and (\d+)px at `lg`/, "the button heights");
    expect(stated.slice(1, 5).map(Number)).toEqual(["xs", "sm", "default", "lg"].map(height));
  });
});

describe("the layout docs/DESIGN.md publishes", () => {
  const APP = source("App.tsx");
  const tw = (n: string) => Number(n) * 4;

  it("names_the_sidebars_two_widths_and_its_breakpoint_at_the_values_app_tsx_declares", () => {
    const widths = claim(/export const SIDEBAR_W = \{ rail: (\d+), full: (\d+) \} as const;/, "SIDEBAR_W", APP);
    const below = claim(/export const RAIL_BELOW = (\d+);/, "RAIL_BELOW", APP);
    const stated = claim(/The sidebar is \*\*(\d+)\*\* wide, and \*\*(\d+)\*\* as the icon rail/, "the sidebar's widths");
    expect([stated[1], stated[2]]).toEqual([widths[2], widths[1]]);
    expect(claim(/It is the rail below \*\*(\d+)\*\* of window width/, "the breakpoint")[1]).toBe(below[1]);
  });

  it("names_the_window_minimum_the_config_holds_and_no_collapse_threshold", () => {
    const stated = claim(/The minimum window is \*\*(\d+) by (\d+)\*\*/, "the window minimum");
    const conf = readFileSync(join(REPO, "crates", "tervin-app", "tauri.conf.json"), "utf8");
    expect([stated[1], stated[2]]).toEqual([
      claim(/"minWidth"\s*:\s*(\d+)/, "minWidth", conf)[1],
      claim(/"minHeight"\s*:\s*(\d+)/, "minHeight", conf)[1],
    ]);
    expect(/const NARROW = \d+;/.test(APP), "App.tsx declares a collapse threshold again").toBe(false);
  });

  it("names_each_band_and_column_at_the_size_its_component_draws", () => {
    const terminalCss = stripComments(source("design/tervin/terminal.css"));
    const pairs: Array<[string, RegExp, number]> = [
      ["tab strip", /The tab strip is \*\*(\d+)\*\* tall/, Number.parseFloat(ruleProperty(terminalCss, "\\.terminal-band", "height"))],
      ["pane header", /pane header \*\*(\d+)\*\* tall/, Number(claim(/\bh-\[(\d+)px\]/, "PaneHeader's height", source("design/tervin/PaneHeader.tsx"))[1])],
      ["page header", /page header \*\*(\d+)\*\* tall/, tw(claim(/"flex h-(\d+) flex-none/, "PageHeader's height", source("design/tervin/PageHeader.tsx"))[1]!)],
      ["pinned panel", /pinned Agents panel beside the Terminal is \*\*(\d+)\*\* wide/, tw(claim(/"tv flex w-(\d+) flex-none/, "the pinned panel's width", source("design/tervin/Agents.tsx"))[1]!)],
      ["settings column", /Settings is one column at most \*\*(\d+)\*\* wide/, Number(claim(/max-w-\[(\d+)px\]/, "the settings column", source("design/tervin/Settings.tsx"))[1])],
      ["palette", /The command palette is \*\*(\d+)\*\* wide/, Number(claim(/\bw-\[(\d+)px\]/, "the palette's width", source("components/ui/command.tsx"))[1])],
      ["inspector", /The context inspector is (\d+) wide/, Number.parseFloat(LIGHT.get("--inspector-w")!)],
    ];
    expect(pairs.map(([label, pattern]) => `${label} ${claim(pattern, label)[1]}`)).toEqual(
      pairs.map(([label, , drawn]) => `${label} ${drawn}`),
    );
  });

  it("offers_no_collapse_mechanism_the_product_does_not_have", () => {
    // The glyph is built from its codepoint so the scan does not find this file.
    const ELLIPSIS = String.fromCodePoint(0x22ef);
    const sources: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.tsx?$/.test(entry.name)) sources.push(path);
      }
    };
    walk(SRC);
    expect(sources.length, "the source walk found nothing").toBeGreaterThan(50);
    expect(sources.filter((path) => readFileSync(path, "utf8").includes(ELLIPSIS))).toEqual([]);
  });
});

describe("the motion docs/DESIGN.md publishes", () => {
  const MOTION = source("design/motion.test.ts");
  const constant = (name: string) => Number(claim(new RegExp(`const ${name} = (\\d+);`), name, MOTION)[1]);
  const TABLE = claim(/This table is all of the motion the interface declares:\n\n(\| Interaction[\s\S]*?)\n\n/, "the motion table", DESIGN_MD)[1]!
    .split("\n")
    .slice(2)
    .map((line) => line.split("|").map((cell) => cell.trim()))
    .map((cells) => ({ interaction: cells[1]!, duration: cells[2]!, where: cells[3]!, notes: cells[4]! }));

  it("states_the_ceiling_and_the_loop_band_motion_test_enforces", () => {
    expect(Number(claim(/\*\*No motion that runs once exceeds (\d+)ms\.\*\*/, "the ceiling")[1])).toBe(constant("CEILING_MS"));
    const band = claim(/No loop is faster than (\d+)s or slower than (\d+)s/, "the loop band");
    expect([Number(band[1]) * 1000, Number(band[2]) * 1000]).toEqual([constant("LOOP_FLOOR_MS"), constant("LOOP_CEILING_MS")]);
  });

  it("prints_no_one_shot_duration_the_code_does_not_carry_and_none_over_the_ceiling", () => {
    expect(TABLE.length, "the motion table is unreadable").toBeGreaterThan(5);
    // Every millisecond figure is written somewhere in the shipped sheets or as a
    // `duration-N` class; the table invents none.
    const corpus = [
      APP_CSS,
      source("components/ui/dialog.tsx"),
      source("components/ui/dropdown-menu.tsx"),
      source("components/ui/select.tsx"),
      source("components/ui/tooltip.tsx"),
      source("design/tervin/Board.tsx"),
      source("design/tervin/Toast.tsx"),
    ].join("\n");
    const invented = TABLE.flatMap((row) =>
      [...row.duration.matchAll(/(\d+)ms/g)]
        .map(([, ms]) => ms!)
        .filter((ms) => !new RegExp(`\\b${ms}ms\\b|\\bduration-${ms}\\b`).test(corpus))
        .map((ms) => `${row.interaction}: ${ms}ms`),
    );
    expect(invented).toEqual([]);
    const over = TABLE.flatMap((row) => [...row.duration.matchAll(/(\d+)ms/g)].map(([, ms]) => Number(ms)))
      .filter((ms) => ms > constant("CEILING_MS"));
    expect(over).toEqual([]);
  });

  it("prints_each_loop_at_the_period_its_class_or_tailwind_gives_it", () => {
    const tailwind = readFileSync(
      join(REPO, "node_modules", "tailwindcss", "theme.css"),
      "utf8",
    );
    const period = (name: string) => claim(new RegExp(`--animate-${name}: \\w+ ([\\d.]+)s`), name, tailwind)[1];
    const loop = (where: string) => claim(/([\d.]+)s loop/, where, TABLE.find((row) => row.where.includes(where))?.duration ?? "")[1];
    expect(loop("animate-spin")).toBe(period("spin"));
    expect(loop("animate-pulse")).toBe(period("pulse"));
    const graph = source("design/tervin/Graph.tsx");
    expect(loop("edge-flow")).toBe(claim(/animate-\[edge-flow_([\d.]+)s_linear_infinite\]/, "the edge's period", graph)[1]);

    // The edge's dash and gap, and the keyframe offset that is two whole periods of both.
    const dash = claim(/dash-offset, (\d+)px dash, (\d+)px gap/, "the edge's dash pattern");
    expect(graph).toContain(`[stroke-dasharray:${dash[1]}_${dash[2]}]`);
    const offset = claim(/@keyframes edge-flow \{\s*to \{\s*stroke-dashoffset:\s*(-?\d+)/, "edge-flow's offset", APP_CSS);
    expect(Number(offset[1])).toBe(-2 * (Number(dash[1]) + Number(dash[2])));
    expect(Number(claim(/two whole periods of dash and gap, (-\d+)/, "the offset in prose")[1])).toBe(Number(offset[1]));
  });

  it("names_the_reduced_motion_rule_theme_css_writes", () => {
    claim(/`theme\.css` sets `animation: none` on every element whose class names an animation/, "the reduced-motion rule");
    expect(THEME_CSS).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\[class\*="animate-"\] \{\s*animation: none;/);
  });
});

describe("the focus and disabled rules docs/DESIGN.md publishes", () => {
  it("draws_the_focus_ring_and_the_disabled_state_at_the_values_the_rules_hold", () => {
    const ring = claim(/Focus is `outline: (\d+)px solid` the ring at `outline-offset: (\d+)px`/, "the focus ring");
    expect(ruleProperty(APP_CSS, ":focus-visible", "outline")).toBe(`${ring[1]}px solid var(--ring)`);
    expect(ruleProperty(APP_CSS, ":focus-visible", "outline-offset")).toBe(`${ring[2]}px`);

    const disabled = claim(/The page's `:disabled` rule is (\d+)% opacity/, "the page's disabled rule");
    expect(ruleProperty(APP_CSS, ":disabled", "opacity")).toBe(String(Number(disabled[1]) / 100));
    const stock = claim(/A stock `Button` is (\d+)% opacity and takes no pointer events/, "the stock button's disabled rule");
    const button = source("components/ui/button.tsx");
    expect(button).toContain(`disabled:opacity-${stock[1]}`);
    expect(button).toContain("disabled:pointer-events-none");
  });
});

describe("the mark docs/DESIGN.md publishes", () => {
  const MARK_MD = section("The mark");
  const MARK_TSX = source("components/Mark.tsx");

  /** Every `<rect>` in the mark, attribute by attribute, in source order. */
  function rects(): Array<Record<string, string>> {
    return [...MARK_TSX.matchAll(/<rect\b([^>]*)\/>/g)].map(([, attributes]) => {
      const out: Record<string, string> = {};
      for (const [, name, value] of attributes!.matchAll(/([a-zA-Z-]+)="([^"]*)"/g)) out[name!] = value!;
      return out;
    });
  }

  it("prints_the_tile_and_the_two_bars_at_the_numbers_the_mark_is_actually_drawn_from", () => {
    // Source order is the tile, then the bars; the table prints the bars first.
    const [tile, ...bars] = rects();
    const drawn = tile ? [...bars, tile] : [];
    const printed = [
      ...MARK_MD.matchAll(/^\| ([^|]+?) \| `(-?[\d.]+)` \| `(-?[\d.]+)` \| `(-?[\d.]+)` \| `(-?[\d.]+)` \| `(-?[\d.]+)` \|$/gm),
    ].map(([, , x, y, width, height, rx]) => ({ x, y, width, height, rx }));
    expect(drawn.length, "the mark's rectangles are unreadable in Mark.tsx").toBe(3);
    expect(printed.length, "the mark's table in docs/DESIGN.md is unreadable").toBe(3);
    expect(drawn.map(({ x, y, width, height, rx }) => ({ x, y, width, height, rx }))).toEqual(printed);
    expect(drawn.filter((r) => r.transform !== undefined), "a rectangle of the mark is rotated").toEqual([]);
  });

  it("draws_the_mark_in_the_box_the_document_says_the_geometry_is_in", () => {
    const units = claim(/inline SVG in a \*\*(\d+)-unit\*\* box/, "the mark's viewBox", MARK_MD.replace(/\s+/g, " "));
    expect(MARK_TSX).toContain(`viewBox="0 0 ${units[1]} ${units[1]}"`);
  });

  it("paints_the_mark_only_in_the_theme_tokens_the_document_names_and_draws_no_glow", () => {
    const code = MARK_TSX.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\{\/\*[\s\S]*?\*\/\}/g, "");
    const painted = [...code.matchAll(/(?:fill|stroke|stopColor)="var\((--[\w-]+)\)"/g)].map(([, t]) => t!);
    expect(painted.length).toBeGreaterThan(2);
    for (const token of new Set(painted)) expect(MARK_MD, `the mark's section does not name ${token}`).toContain(`\`${token}\``);
    expect(code, "the mark writes a colour literal").not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(code, "the mark draws a filter, which is a glow").not.toMatch(/<filter|filter=/);
  });

  it("draws_the_mark_in_the_sidebar_at_the_two_sizes_the_document_names", () => {
    const sidebar = source("shell/Sidebar.tsx");
    const sizes = [...sidebar.matchAll(/<Mark size=\{(\d+)\} \/>/g)].map(([, n]) => Number(n)).sort((a, b) => a - b);
    const stated = claim(/at \*\*(\d+)\*\* beside the word "Tervin" .*? and at \*\*(\d+)\*\* alone/, "the mark's sizes", MARK_MD.replace(/\s+/g, " "));
    expect(sizes).toEqual([Number(stated[1]), Number(stated[2])].sort((a, b) => a - b));
  });

  it("records_a_rendering_command_for_the_icons_that_names_the_tool_and_the_size", () => {
    expect(MARK_MD).toContain("qlmanage -t -s 1024");
    expect(MARK_MD).toContain("pnpm tauri icon");
    expect(MARK_MD).toMatch(/\*\*macOS only\*\*/);
  });
});

describe("the keyboard table docs/DESIGN.md publishes", () => {
  /** `⇧⌘P` in the document's notation, as the chord string `keymap.ts` stores. */
  function asChord(printed: string): string {
    const parts: string[] = [];
    let key = printed;
    for (const [glyph, name] of [
      ["⌃", "ctrl"],
      ["⌥", "alt"],
      ["⇧", "shift"],
      ["⌘", "mod"],
    ] as const) {
      if (key.includes(glyph)) {
        parts.push(name);
        key = key.replace(glyph, "");
      }
    }
    return [...parts, key.toLowerCase()].join("+");
  }

  /** The binding a printed chord resolves to, compared the way the product compares. */
  function bindingFor(printed: string) {
    const chord = parseChord(asChord(printed));
    if (!chord) return undefined;
    return DEFAULT_BINDINGS.find((binding) => {
      const theirs = parseChord(binding.keys);
      return theirs !== null && sameChord(chord, theirs);
    });
  }

  const ROWS = [...DESIGN_MD.matchAll(/^\| `([^`]+)` \| ([^|]+?) \|$/gm)].map(([, key, action]) => ({
    key: key!,
    action: action!.trim(),
  }));

  it("offers_no_chord_that_ACTION_STATUS_says_nothing_dispatches", () => {
    expect(ROWS.length, "the keyboard table in docs/DESIGN.md is unreadable").toBeGreaterThan(3);
    const dead = ROWS.flatMap((row) => {
      const binding = bindingFor(row.key);
      if (!binding) return [`${row.key} (${row.action}) is bound to nothing at all`];
      const status = ACTION_STATUS[binding.id];
      return status?.where === "none" ? [`${row.key} → ${binding.id}: ${status.reason}`] : [];
    });
    expect(dead).toEqual([]);
  });

  it("names_the_action_each_chord_is_actually_bound_to", () => {
    // The row's words are all in the binding's label: an abbreviation, not another action.
    const mismatched = ROWS.flatMap((row) => {
      const binding = bindingFor(row.key);
      if (!binding) return [];
      const label = binding.label.toLowerCase();
      return row.action.toLowerCase().split(/\s+/).every((word) => label.includes(word))
        ? []
        : [`${row.key}: document says "${row.action}", ${binding.id} is "${binding.label}"`];
    });
    expect(mismatched).toEqual([]);
  });
});

describe("the prose budgets docs/DESIGN.md publishes", () => {
  const PROSE = source("design/prose.test.ts");

  it("states_both_budgets_at_the_measures_the_elements_are_drawn_in", () => {
    const surface = claim(/caps at \*\*(\d+)ch\*\*, and a line may run to two of them, \*\*(\d+) characters\*\*/, "the surface-line budget");
    const measures = new Set<string>();
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.tsx$/.test(entry.name) && !entry.name.includes(".test.")) {
          for (const m of readFileSync(path, "utf8").matchAll(/data-surface-line=""[^>]*?max-w-\[(\d+)ch\]/g)) measures.add(m[1]!);
        }
      }
    };
    walk(SRC);
    expect([...measures]).toEqual([surface[1]]);
    expect(Number(surface[2])).toBe(Number(surface[1]) * 2);

    const clause = claim(/caps its clause at \*\*(\d+)ch\*\*, and it may run to three, \*\*(\d+) characters\*\*/, "the clause budget");
    const controls = source("surfaces/settings/controls.tsx");
    const row = controls.slice(controls.indexOf("export function SettingRow("));
    expect(claim(/maxWidth:\s*"(\d+)ch"/, "SettingRow's measure", row)[1]).toBe(clause[1]);
    expect(Number(clause[2])).toBe(Number(clause[1]) * 3);

    expect(Number(surface[2])).toBe(Number(claim(/const SURFACE_LINE_BUDGET = (\d+);/, "the surface budget", PROSE)[1]));
    expect(Number(clause[2])).toBe(Number(claim(/const CLAUSE_BUDGET = (\d+);/, "the clause budget", PROSE)[1]));
  });

  it("says_that_neither_budget_is_a_blanket_cap", () => {
    expect(DESIGN_MD).toMatch(/Neither is a blanket cap, and a blanket cap would make the honesty rule fail\s+the build/);
  });
});

describe("the reference pointer", () => {
  it("sends_nobody_to_a_directory_that_is_not_in_the_tree", () => {
    expect(existsSync(join(DOCS, "reference"))).toBe(false);
    expect(DESIGN_MD).not.toContain("docs/reference/");
    expect(CLAUDE_MD).not.toContain("docs/reference/");
  });

  it("names_the_design_pack_as_the_pixel_authority_and_the_pack_is_there", () => {
    const pack = claim(/\[`(specs\/048-redesign-shadcn\/design\/)`\]/, "the design pack's path")[1]!;
    for (const file of ["PROMPT.md", "tervin-theme.css", "tervin-logo.svg"]) {
      expect(existsSync(join(REPO, pack, file)), `${pack}${file}`).toBe(true);
    }
  });

  it("is_the_document_CLAUDE_md_routes_interface_work_through_and_no_old_system_is_named_as_current", () => {
    expect(CLAUDE_MD).toContain("docs/DESIGN.md");
    // The old system's names may appear as history; neither document may route a reader to them.
    for (const [name, text] of [["DESIGN.md", DESIGN_MD], ["CLAUDE.md", CLAUDE_MD]] as const) {
      expect(text, `${name} names the deleted stylesheet`).not.toMatch(/design\/base\.css|design\/glow\//);
      expect(text, `${name} names an old token`).not.toMatch(/--tervin-[a-z]/);
    }
  });
});
