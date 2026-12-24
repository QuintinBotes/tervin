/**
 * The page's own sheets as text, for tests that read a computed style in jsdom.
 *
 * Vitest leaves `css` off, so an imported sheet reaches jsdom as nothing. These are the
 * sheets `main.tsx` loads that jsdom can parse, in the order the cascade layers them: the
 * tokens, the element rules (`app`), then the cards and the terminal's furniture
 * (`components`). jsdom drops what is inside a `@layer` block, so the blocks are opened here;
 * their order is the layers'. Tailwind's utilities are absent because they exist only after a
 * build. Read from the working directory: under jsdom `import.meta.url` is a served path.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const DESIGN = [join("ui", "src", "design"), join("src", "design")]
  .map((path) => join(process.cwd(), path))
  .find((path) => existsSync(path));
if (!DESIGN) throw new Error("ui/src/design is not under the working directory");

export const PAGE_SHEETS = ["theme.css", "tervin/app.css", "tervin/cards.css", "tervin/terminal.css"];

export const PAGE_CSS = PAGE_SHEETS.map((name) => readFileSync(join(DESIGN, name), "utf8"))
  .join("\n")
  .replace(/^@layer components \{\n([\s\S]*?)^\}$/gm, "$1");
