/** The icons Settings offers (#1020) are what `scripts/app-icons.mjs` draws from the logo now. */

import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";
import { expect, it } from "vitest";

const REPO = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const KEPT = join(REPO, "crates/tervin-app/icons/choices");

it("every_icon_to_choose_is_the_logo_as_it_is_drawn_now", () => {
  const dir = mkdtempSync(join(tmpdir(), "tervin-app-icons-"));
  try {
    execFileSync(process.execPath, [join(REPO, "scripts/app-icons.mjs"), dir]);
    expect(readdirSync(KEPT).sort()).toEqual(readdirSync(dir).sort());
    for (const file of readdirSync(dir)) {
      // The pixels and not the bytes, which a newer zlib may pack otherwise.
      const pixels = (at: string) => PNG.sync.read(readFileSync(join(at, file))).data;
      expect(pixels(KEPT).equals(pixels(dir)), file).toBe(true);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
