/**
 * `theme.css` in a jsdom document, for tests that read what xterm.js was handed.
 *
 * jsdom applies no stylesheet a component imports, so the `--terminal` tokens
 * `toXtermTheme` reads off the root are empty unless something puts the sheet there.
 * Read from the working directory: under jsdom `import.meta.url` is a served path, and
 * Vitest hands a stylesheet imported with `?raw` back empty.
 */

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const THEME_PATH = [join("ui", "src", "design", "theme.css"), join("src", "design", "theme.css")]
  .map((path) => join(process.cwd(), path))
  .find((path) => existsSync(path));
if (!THEME_PATH) throw new Error("theme.css is not under the working directory");

export const THEME_CSS = readFileSync(THEME_PATH, "utf8");

/** Idempotent, so it can run before every test. */
export function installThemeSheet(): void {
  if (document.head.querySelector("style[data-theme-sheet]")) return;
  const style = document.createElement("style");
  style.dataset.themeSheet = "";
  style.textContent = THEME_CSS;
  document.head.append(style);
}

/** The `--terminal` the root's theme selects now, as jsdom reports a painted colour. */
export function terminalPainted(): string {
  const hex = getComputedStyle(document.documentElement).getPropertyValue("--terminal").trim();
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
}
