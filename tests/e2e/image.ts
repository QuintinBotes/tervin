/**
 * Reading a PNG, and saying how two of them differ.
 *
 * Nothing in this repository could read an image before this file existed —
 * `docs/TESTING.md` cited that absence as its evidence that the screenshots are
 * captured and never compared. This is the primitive that the baseline suite is built
 * on, and only that: it knows nothing about baselines, conditions or where a picture
 * lives. `tests/e2e/visual.ts` is what stores a frame and decides one against another;
 * everything here is a function of two buffers.
 *
 * It is a module rather than three imports in each scenario because the bounds below are
 * the whole argument. A visual suite that cries wolf gets ignored and then deleted, and a
 * threshold typed inline by whoever wrote the newest scenario is how that starts — six
 * scenarios end up with six tolerances, none of which anybody can defend. Both numbers
 * live here once, with the reasoning that produced them, and `image.test.ts` asserts the
 * reasoning still holds.
 *
 * **There was a third bound nobody chose, and it is now off.** pixelmatch classifies a
 * changed pixel as anti-aliasing by looking at its neighbourhood, and by default does not
 * count one it so classifies (`includeAA: false`). That is a tolerance the size of every
 * glyph edge in a frame, and it was silently in force under two constants arguing there
 * must be none: measured against `baselines/paper/status-rail@1440.png`, brightening one
 * ink pixel by 40 units per channel was reported as `0 of 149760 comparable pixels differ`
 * for 128 of 400 evenly spaced ink pixels. `compare` passes `includeAA: true`, so a pixel
 * that differs is counted wherever it sits, and the only tolerances are the two named
 * below.
 *
 * **Every rectangle in this file is device pixels.** A WebDriver screenshot of a
 * 1400x900 window on a 2x display is 2800x1800, so a rect written in CSS pixels
 * covers a quarter of what its author meant — and an ignore rect that lands a quarter
 * over the caret it was written for fails silently, by not suppressing anything. The
 * type is named for the unit and every rect is bounds-checked against the frame it is
 * applied to, so that mistake is an error rather than a quiet pass.
 */
import pixelmatch from "pixelmatch";
import { PNG } from "pngjs";

/** A decoded frame: 8-bit RGBA, four bytes per pixel, row-major, no padding. */
export interface Image {
  readonly width: number;
  readonly height: number;
  readonly data: Buffer;
}

/** A region of a frame, in device pixels. See the note at the top of this file. */
export interface DeviceRect {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Default per-pixel colour tolerance, as pixelmatch's YIQ-distance fraction.
 *
 * Measured rather than picked. At 0.02 a uniform drift of five units per channel out
 * of 255 is not counted and six is; `image.test.ts` asserts that boundary so the
 * number written here cannot quietly stop being true. Five units is the size of the
 * drift subpixel text antialiasing produces along a glyph edge when the same string
 * is painted by a different renderer generation — which this app does on purpose, as
 * the WebGL renderer steps down to canvas and then to DOM after a GPU crash.
 *
 * It is meant to absorb that and nothing else, and the cost of it is worth stating:
 * Tervin's palette holds surface tokens a single unit apart — `#171918` and `#181A19`
 * are both in `themes.ts` — so this bound cannot tell one of those from the other. A
 * comparison whose claim is *which* token painted a surface passes `colourThreshold:
 * 0` and accepts the noise that comes with it.
 */
export const DEFAULT_COLOUR_THRESHOLD = 0.02;

/**
 * Default share of comparable pixels allowed to differ: none.
 *
 * A budget large enough to absorb noise nobody has named is also large enough to hide
 * the smallest thing this lane exists to catch. Spec 23.7's own exit criterion is a
 * radius token changing, and a corner going from 4px to 6px differs in something like
 * twenty pixels across four corners — about one part in seventy thousand of a 1400x900
 * frame, and a quarter of that again once the frame is captured at 2x. Any fraction
 * loose enough to be useful against unattributed noise sits orders of magnitude above
 * that and would pass the regression the criterion names.
 *
 * So noise is named instead of budgeted for. A region that genuinely moves between
 * runs — a caret's blink phase, a clock, a PTY's first frame — goes in `ignore` with
 * a written reason, which a later reader can disagree with. A caller may still raise
 * this, and then the reason it was raised is in the diff of the file that raised it,
 * which is the point.
 */
export const DEFAULT_MAX_DIFFERING_FRACTION = 0;

/** What `compare` was allowed to tolerate, and where it was told not to look. */
export interface CompareOptions {
  /** Per-pixel colour tolerance; defaults to `DEFAULT_COLOUR_THRESHOLD`. */
  readonly colourThreshold?: number;
  /** Share of comparable pixels allowed to differ; defaults to `DEFAULT_MAX_DIFFERING_FRACTION`. */
  readonly maxDifferingFraction?: number;
  /** Regions excluded from the comparison, in device pixels. */
  readonly ignore?: readonly DeviceRect[];
}

/** What two frames turned out to be, and the picture of where they parted. */
export interface Comparison {
  /** Pixels that differed by more than the colour threshold, outside the ignored regions. */
  readonly differing: number;
  /** Pixels in the frame. */
  readonly total: number;
  /** Pixels covered by an ignore rectangle, counted once where rectangles overlap. */
  readonly ignored: number;
  /** `total - ignored`: the pixels this comparison actually had an opinion about. */
  readonly comparable: number;
  /** `differing / comparable`, or 0 when nothing was comparable. */
  readonly fraction: number;
  /** Whether `fraction` came in at or under `maxDifferingFraction`. */
  readonly withinTolerance: boolean;
  /**
   * The differing pixels in red over a faded copy of the first frame. An ignored
   * region is drawn like any other unchanged one, so the diff still reads as a picture
   * of the surface rather than as a page with holes punched in it.
   */
  readonly diff: Image;
}

/** Decode PNG bytes to 8-bit RGBA, whatever bit depth or colour type they arrived in. */
export function decode(png: Buffer): Image {
  const read = PNG.sync.read(png);
  return { width: read.width, height: read.height, data: read.data };
}

/** Encode a frame back to PNG bytes. */
export function encode(image: Image): Buffer {
  requireWellFormed(image);
  const png = new PNG({ width: image.width, height: image.height });
  image.data.copy(png.data);
  return PNG.sync.write(png);
}

/** Copy out one region of a frame. `rect` is device pixels. */
export function crop(image: Image, rect: DeviceRect): Image {
  requireWellFormed(image);
  requireInside(image, rect, "A crop");

  // Zeroed rather than `allocUnsafe`. Both loops in this file do write every byte they
  // allocate, but the buffers become PNG files a person opens, and an off-by-one that
  // left a gap would put whatever the heap last held into one of them.
  const out = Buffer.alloc(rect.width * rect.height * BYTES_PER_PIXEL);
  const sourceStride = image.width * BYTES_PER_PIXEL;
  const targetStride = rect.width * BYTES_PER_PIXEL;
  for (let row = 0; row < rect.height; row++) {
    const from = (rect.y + row) * sourceStride + rect.x * BYTES_PER_PIXEL;
    image.data.copy(out, row * targetStride, from, from + targetStride);
  }
  return { width: rect.width, height: rect.height, data: out };
}

/**
 * Compare two frames of the same size.
 *
 * Ignored regions are handled by copying `a`'s pixels into a private copy of `b`
 * before the comparison, rather than by filtering afterwards: pixelmatch answers with
 * a count and not with a map, so there is nothing to filter. It also decides the
 * question for the diff image at the same time — an ignored region comes out looking
 * like any other unchanged one instead of like a hole.
 */
export function compare(a: Image, b: Image, options: CompareOptions = {}): Comparison {
  requireWellFormed(a);
  requireWellFormed(b);
  if (a.width !== b.width || a.height !== b.height) {
    throw new Error(
      `Cannot compare a ${a.width}x${a.height} frame with a ${b.width}x${b.height} one. ` +
        `Frame sizes are device pixels, so a window that opened at a different size — or ` +
        `on a display with a different scale factor — produces this rather than a diff.`,
    );
  }

  const colourThreshold = options.colourThreshold ?? DEFAULT_COLOUR_THRESHOLD;
  const maxDifferingFraction = options.maxDifferingFraction ?? DEFAULT_MAX_DIFFERING_FRACTION;

  const compared = Buffer.from(b.data);
  const stride = a.width * BYTES_PER_PIXEL;
  // Counted through a mask rather than by summing areas, because two ignore rectangles
  // that overlap would otherwise count their shared pixels twice and inflate `ignored`
  // past the frame.
  const ignoredMask = new Uint8Array(a.width * a.height);
  let ignored = 0;
  for (const rect of options.ignore ?? []) {
    requireInside(a, rect, "An ignore rectangle");
    for (let row = 0; row < rect.height; row++) {
      const y = rect.y + row;
      const from = y * stride + rect.x * BYTES_PER_PIXEL;
      a.data.copy(compared, from, from, from + rect.width * BYTES_PER_PIXEL);
      for (let column = 0; column < rect.width; column++) {
        const index = y * a.width + rect.x + column;
        if (ignoredMask[index] !== 1) {
          ignoredMask[index] = 1;
          ignored++;
        }
      }
    }
  }

  const diff = Buffer.alloc(a.data.length);
  const differing = pixelmatch(a.data, compared, diff, a.width, a.height, {
    threshold: colourThreshold,
    // Anti-aliasing detection off, which is pixelmatch's non-default and is the only way
    // `Comparison.differing` can mean what it says. Left at its default, a changed pixel
    // whose *neighbourhood* looks like an edge is painted yellow and not counted — and
    // every surface this suite photographs is text on a fill, so most of a real change
    // lands on exactly those pixels. See the note at the top of this file for the
    // measurement; `image.test.ts` holds it.
    includeAA: true,
  });

  const total = a.width * a.height;
  const comparable = total - ignored;
  // An entirely ignored frame has no opinion to give. Reporting 0/0 as a difference
  // would turn "you told me not to look" into "they are the same".
  const fraction = comparable === 0 ? 0 : differing / comparable;

  return {
    differing,
    total,
    ignored,
    comparable,
    fraction,
    withinTolerance: fraction <= maxDifferingFraction,
    diff: { width: a.width, height: a.height, data: diff },
  };
}

/** RGBA. Named because the arithmetic below is unreadable with a bare 4 in it. */
const BYTES_PER_PIXEL = 4;

function requireWellFormed(image: Image): void {
  const expected = image.width * image.height * BYTES_PER_PIXEL;
  if (image.data.length !== expected) {
    throw new Error(
      `A ${image.width}x${image.height} frame is ${expected} bytes of RGBA; this one has ` +
        `${image.data.length}.`,
    );
  }
}

/**
 * Refuse a rectangle that does not lie wholly inside the frame.
 *
 * Clamping would be friendlier and worse. A rect that runs past the frame was written
 * against a different frame — another window size, or the other scale factor — and a
 * clamped version of it covers a region nobody chose without ever saying so.
 *
 * What this cannot catch is worth knowing: a rect written in CSS pixels against a 2x
 * frame lies comfortably inside it and is accepted, having quietly moved to the wrong
 * quarter of the window. Only a rect that carries its own reason catches that one,
 * which is why `ignore` entries are expected to.
 */
function requireInside(image: Image, rect: DeviceRect, subject: string): void {
  const inside =
    Number.isInteger(rect.x) &&
    Number.isInteger(rect.y) &&
    Number.isInteger(rect.width) &&
    Number.isInteger(rect.height) &&
    rect.x >= 0 &&
    rect.y >= 0 &&
    rect.width > 0 &&
    rect.height > 0 &&
    rect.x + rect.width <= image.width &&
    rect.y + rect.height <= image.height;
  if (!inside) {
    throw new Error(
      `${subject} of ${rect.width}x${rect.height} at (${rect.x}, ${rect.y}) does not lie ` +
        `inside a ${image.width}x${image.height} frame. Rectangles here are device pixels: ` +
        `a 1400x900 window on a 2x display is 2800x1800.`,
    );
  }
}
