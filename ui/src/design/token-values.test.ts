/**
 * The values the token repair settled, read back out of the stylesheet.
 *
 * `tokens.test.ts` proves every name a surface reads is defined somewhere. It says
 * nothing about what the name carries, and for this slice the two claims came apart:
 * `--radius-lg` pointed at `--radius-panel` for a while, which resolved cleanly, passed
 * that test, and quietly erased the 10px overlay corner the design specifies. A name
 * that resolves to the wrong number is invisible in exactly the same way an undefined
 * one is.
 *
 * This file follows each `var()` chain through the `:root` block by hand and asserts the
 * literal at the end of it. That is the declared value, not the painted one: jsdom does
 * not resolve `var()` in `getComputedStyle`, and no headless browser is wired up here, so
 * nothing in this repository can assert that an overlay's corner is 10 device-independent
 * pixels on screen. That half is a screenshot's job, and spec 22 says so explicitly.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const BASE_CSS = readFileSync(
  join(new URL("./", import.meta.url).pathname, "base.css"),
  "utf8",
);

/**
 * Every custom property declared in the single `:root` block, comments stripped first
 * so prose naming a token is not mistaken for a declaration.
 */
function rootDeclarations(): Map<string, string> {
  const open = BASE_CSS.indexOf(":root {");
  // The block is the only one at column zero, so its close is the first `\n}`.
  const close = BASE_CSS.indexOf("\n}", open);
  if (open < 0 || close < 0) throw new Error("base.css has no :root block to read");

  const body = BASE_CSS.slice(open, close).replace(/\/\*[\s\S]*?\*\//g, "");
  const out = new Map<string, string>();
  for (const [, name, value] of body.matchAll(/(--[A-Za-z0-9_-]+)\s*:\s*([^;]+);/g)) {
    out.set(name!, value!.trim());
  }
  return out;
}

const DECLARATIONS = rootDeclarations();

/** The literal a name ends at, with every `var()` on the way substituted. */
function resolve(name: string, seen: string[] = []): string {
  if (seen.includes(name)) throw new Error(`${name} resolves through itself: ${seen.join(" → ")}`);
  const declared = DECLARATIONS.get(name);
  if (declared === undefined) throw new Error(`${name} is not declared in :root`);

  return declared
    .replace(/var\(\s*(--[A-Za-z0-9_-]+)\s*\)/g, (_, ref: string) =>
      resolve(ref, [...seen, name]),
    )
    .replace(/\s+/g, " ")
    .trim();
}

describe("the radius vocabulary the overlays read", () => {
  it("draws an overlay with an inline radius at 10px", () => {
    // App.tsx, CommandPalette, ApprovalSheet, SettingsPanel, DirectoryJump,
    // CommandHistory and SavedCommands all write `borderRadius: var(--radius-lg)`.
    expect(resolve("--radius-lg")).toBe("10px");
  });

  it("leaves .overlay-surface on its own 8px corner rather than following it", () => {
    // Two overlay radii exist on purpose until spec 20 merges the vocabularies. If a
    // later change aliases one to the other, it decides that question silently — which
    // is what this assertion is here to stop.
    expect(resolve("--radius-panel")).toBe("8px");
    expect(resolve("--radius-lg")).not.toBe(resolve("--radius-panel"));
  });

  it("puts an inner card at 6px and a control at 5px", () => {
    expect(resolve("--radius-md")).toBe("6px");
    // Through `--radius-control`, so a chain that stopped resolving would fail here
    // rather than pass by comparing two unresolved strings.
    expect(resolve("--radius-sm")).toBe("5px");
  });
});

describe("the type rungs the newer surfaces read", () => {
  it("sets a surface title at 16px", () => {
    expect(resolve("--text-title")).toBe("16px");
  });

  it("keeps a heading one step below it, on the 14px subsection rung", () => {
    expect(resolve("--text-heading")).toBe("14px");
    expect(resolve("--text-heading")).toBe(resolve("--text-subsection"));
  });
});

describe("the rung the palette's category column was measured at", () => {
  it("keeps meta text at 11.5px, which is what that column's width was chosen from", () => {
    // `components/palette.ranking.dom.test.tsx` carries a measured width for every
    // category the command palette can draw — summed glyph advances from the shipped
    // Plex Sans at this size — and `CATEGORY_COLUMN` is the widest of them rounded up.
    // Nothing clips that column, so a rung that moved without the measurement being
    // retaken would put a category name across the label beside it. It lives here
    // because vitest stubs a CSS import to an empty string, and this file reads the
    // stylesheet off disk.
    expect(resolve("--text-meta")).toBe("11.5px");
  });
});

describe("the sticky command header's face", () => {
  it("follows whatever mono face the appearance setting resolves", () => {
    // The header is painted over the terminal, so a literal of its own would draw
    // `$ command` in a different face from the output directly beneath it.
    expect(resolve("--tervin-font-mono")).toBe(resolve("--font-mono"));
    expect(resolve("--tervin-font-mono")).toContain("monospace");
  });
});

describe("the reader of this file", () => {
  it("parsed the whole :root block, so no assertion above passed vacuously", () => {
    // A parse that found nothing would make `resolve` throw, but a parse that found a
    // handful would not — and every assertion above would still be true of a stylesheet
    // that had lost most of its scale.
    expect(DECLARATIONS.size).toBeGreaterThan(30);
    expect(DECLARATIONS.get("--sp-1")).toBe("4px");
  });
});
