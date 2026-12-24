/**
 * The design pack's digest, written in `docs/DESIGN.md` (spec 016 F2). The pack is the pixel
 * authority; a change to its tokens or to a screen's mockup moves this digest, and the line in
 * DESIGN.md has to move with it, so a redrawn screen cannot go unremarked.
 */
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = new URL("../../../", import.meta.url).pathname;
const PACK = join(ROOT, "specs/048-redesign-shadcn/design");

function digest(): string {
  const files = [
    "tervin-theme.css",
    ...readdirSync(join(PACK, "screens")).filter((name) => name.endsWith(".html")).sort().map((name) => `screens/${name}`),
  ];
  const hash = createHash("sha256");
  for (const file of files) hash.update(`${file}\0`).update(readFileSync(join(PACK, file))).update("\0");
  return hash.digest("hex").slice(0, 12);
}

describe("the design pack", () => {
  it("the_design_pack_digest_matches_the_line_in_design_md", () => {
    const design = readFileSync(join(ROOT, "docs/DESIGN.md"), "utf8");
    expect(design).toContain(`design pack at ${digest()}`);
  });
});
