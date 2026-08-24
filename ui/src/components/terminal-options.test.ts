/**
 * What the xterm constructor is allowed to be handed.
 *
 * `node` rather than `jsdom` on purpose: this reads source files, and under jsdom
 * vite rewrites `import.meta.url` to a served path with no filesystem behind it.
 * `design/glyphs.test.ts` reads its fonts the same way, for the same reason.
 *
 * The defect this guards against is not the misspelled option, it is the cast that
 * accepted it. `TerminalPane` built its `Terminal` with
 * `as ConstructorParameters<typeof Terminal>[0]`, which is a blanket assertion that
 * whatever the object literal contains is a valid option set — so `fontLigatures`,
 * which xterm 5.5 does not have (zero occurrences in `@xterm/xterm/lib/xterm.js`,
 * absent from the typings), compiled cleanly and was read by nobody. Deleting the
 * property alone would leave the cast ready to swallow the next one, and the
 * compiler cannot warn about a silencer that is working as written.
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const COMPONENTS = new URL("./", import.meta.url).pathname;
const REPO = join(COMPONENTS, "..", "..", "..");

describe("the terminal's construction", () => {
  it("names no option xterm does not have, and needs no cast to say so", () => {
    const source = readFileSync(join(COMPONENTS, "TerminalPane.tsx"), "utf8");

    expect(source).not.toContain("fontLigatures");
    expect(source).not.toContain("ConstructorParameters");
  });

  it("declares no xterm addon the app never imports", () => {
    const pkg = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const declared = { ...pkg.dependencies, ...pkg.devDependencies };

    // Superseded by the link provider in `TerminalPane`, and imported nowhere in
    // `ui/` — a dependency that ships bytes and implements nothing.
    expect(declared).not.toHaveProperty("@xterm/addon-web-links");

    // The addon that would make the ligature setting reach the grid. It is not a
    // missing nicety, it is unusable here: it resolves fonts through `font-finder`,
    // which reads font files off disk with node's `fs`. There is no `fs` in a
    // WebView, so adding it would fail at runtime rather than add the feature.
    expect(declared).not.toHaveProperty("@xterm/addon-ligatures");
  });
});
