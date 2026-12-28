/**
 * The app icons a person can choose in Settings (#1020), drawn from the logo's own rectangles.
 *
 *   node scripts/app-icons.mjs [another directory]
 *
 * Only the colours differ from one to the next: the geometry and the line the blend runs along are
 * read out of `ui/src/assets/tervin-logo.svg`, so a changed logo changes these by running this
 * again. The built icon is not made here (docs/DESIGN.md, "The mark"). `appicons.test.ts` holds the
 * committed files to what this draws.
 *
 * Drawn here rather than by a rasteriser because macOS ships none that keeps a clear corner, and
 * three rounded rectangles need only the distance to their edge.
 */

import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PNG } from "pngjs";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOGO = join(ROOT, "ui/src/assets/tervin-logo.svg");
const OUT = process.argv[2] ?? join(ROOT, "crates/tervin-app/icons/choices");

/** The logo's box is 512 units, and the Dock draws at most 256 points at two pixels each. */
const SIZE = 512;

/** `bars` is the blend's first and last colour. One twice is a flat colour. */
const ICONS = {
  light: { tile: "#e9edf3", edge: "#c9d1dc", bars: ["#3f83a8", "#5f63a6"] },
  grey: { tile: "#1a1c20", edge: "#30343b", bars: ["#9da3ad", "#9da3ad"] },
  mono: { tile: "#000000", edge: "#333333", bars: ["#ffffff", "#ffffff"] },
};

const rgb = (hex) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

function geometry() {
  const svg = readFileSync(LOGO, "utf8").replace(/<g filter[\s\S]*?<\/g>/, "");
  const numbers = (tag, names) => names.map((n) => Number(new RegExp(`\\s${n}="([^"]+)"`).exec(tag)[1]));
  const rects = [...svg.matchAll(/<rect[^>]*>/g)].map(([tag]) => numbers(tag, ["x", "y", "width", "height", "rx"]));
  if (rects.length !== 4) throw new Error(`the logo has ${rects.length} rectangles beside its glow, not 4`);
  const [tile, , ...bars] = rects;
  return { tile, bars, line: numbers(/<linearGradient[^>]*>/.exec(svg)[0], ["x1", "y1", "x2", "y2"]) };
}

/** How far a point is outside a rounded rectangle; inside is negative. */
function outside([x, y, w, h, r], px, py) {
  const dx = Math.abs(px - (x + w / 2)) - (w / 2 - r);
  const dy = Math.abs(py - (y + h / 2)) - (h / 2 - r);
  return Math.hypot(Math.max(dx, 0), Math.max(dy, 0)) + Math.min(Math.max(dx, dy), 0) - r;
}
/** The share of a pixel a shape covers, from its centre's distance to the edge. */
const covered = (distance) => Math.min(1, Math.max(0, 0.5 - distance));

function draw({ tile, edge, bars }) {
  const shape = geometry();
  const [x1, y1, x2, y2] = shape.line;
  const length = (x2 - x1) ** 2 + (y2 - y1) ** 2;
  const [ground, rim, from, to] = [tile, edge, ...bars].map(rgb);
  const png = new PNG({ width: SIZE, height: SIZE });
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const [px, py] = [x + 0.5, y + 0.5];
      const plate = outside(shape.tile, px, py);
      const alpha = covered(plate);
      if (alpha === 0) continue;
      const along = Math.min(1, Math.max(0, ((px - x1) * (x2 - x1) + (py - y1) * (y2 - y1)) / length));
      // The logo's hairline is two units wide, just inside the plate's edge.
      const hairline = covered(plate + 2);
      const bar = Math.max(...shape.bars.map((each) => covered(outside(each, px, py))));
      const colour = [0, 1, 2].map((c) => {
        const under = ground[c] * hairline + rim[c] * (1 - hairline);
        return Math.round(under * (1 - bar) + (from[c] + (to[c] - from[c]) * along) * bar);
      });
      png.data.set([...colour, Math.round(alpha * 255)], (y * SIZE + x) * 4);
    }
  }
  return png;
}

mkdirSync(OUT, { recursive: true });
for (const [name, colours] of Object.entries(ICONS)) {
  writeFileSync(join(OUT, `${name}.png`), PNG.sync.write(draw(colours), { deflateLevel: 9 }));
}
