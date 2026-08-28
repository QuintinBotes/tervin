/**
 * Sixteen ANSI colours derived from an image, the way Warp generates a theme from one.
 *
 * The shape of the problem is fixed before any pixel is read: a terminal palette is not
 * "the image's sixteen most common colours". Programs pick a *slot*, not a colour — a
 * prompt asks for red and green by number — so slot 1 has to be recognisably red
 * whatever the image is, and a photograph of the sea has no red worth the name. What an
 * image can honestly contribute is its *rendering* of each hue: how saturated its reds
 * are, exactly which green its greens lean toward, what its shadows are tinted with.
 * So the generator is quantization by hue role: each of the six chromatic slots takes
 * the image's own centre within that slot's band of the hue wheel, and where the image
 * has nothing in a band, the slot falls back to the band's canonical hue wearing the
 * image's overall saturation — a stated fallback, not a guess dressed as a sample.
 *
 * Only the sixteen are generated. The well and the chrome stay chrome-owned — the same
 * line `session_manager::palette` draws for imports — and the foreground and cursor
 * stay the draft's, because the sixteen are what a prompt framework draws itself from
 * and the rest has no counterpart in an image.
 *
 * The second half is legibility, and it is a floor rather than a taste: every slot a
 * program can pick is raised in lightness until it clears WCAG AA-large (3:1) against
 * *both* chromes' wells, measured by the same `contrastRatio` the shipped palettes are
 * measured by in `contrast.test.ts`. Unlike an import — the user's own colours, not
 * Tervin's to correct — a generated colour is Tervin's proposal, so proposing one that
 * cannot be read on the well it will be drawn on would be shipping a defect and calling
 * it the image's fault. `black` is the one slot exempt (it is a fill, near-invisible
 * against any dark well in every palette ever shipped); what it must not be is
 * *identical* to either well, which would make a `setab 0` block invisible.
 */

import { CHROMES } from "./themes";
import type { AnsiPalette } from "./themes";
import { WCAG, contrastRatio } from "./contrast";

/** Decoded pixels, in the layout `ImageData` already has: RGBA, row-major. */
export interface ImagePixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

/**
 * The six chromatic slots, at the hue every terminal user expects the slot to be.
 *
 * The degrees are the sRGB primaries and secondaries on the HSL wheel — red at 0,
 * yellow at 60, and so on — which is what makes them roles rather than choices. The image moves
 * a slot *within* its band; it never moves red toward orange enough to be yellow,
 * because a prompt that asked for red and got amber is drawing the wrong colour.
 */
const HUE_ROLES: { slot: ChromaticSlot; hue: number }[] = [
  { slot: "red", hue: 0 },
  { slot: "yellow", hue: 60 },
  { slot: "green", hue: 120 },
  { slot: "cyan", hue: 180 },
  { slot: "blue", hue: 240 },
  { slot: "magenta", hue: 300 },
];

type ChromaticSlot = "red" | "yellow" | "green" | "cyan" | "blue" | "magenta";

/**
 * Half the width of a role's slice of the hue wheel, in degrees.
 *
 * 30, because six roles spanning 30 either side tile the wheel exactly: every
 * chromatic pixel counts toward exactly one slot, and no pixel is torn between two. A
 * wider band would make the bands overlap and a narrower one would leave orphan hues
 * no slot could learn from.
 */
const HUE_BAND = 30;

/**
 * Below this saturation a pixel teaches nothing about a hue.
 *
 * 0.15, because near the grey axis the hue channel is mostly sensor noise — a
 * photograph's concrete and cloud pixels carry hue values that are arithmetic
 * accidents, and averaging them in would drag every slot toward the same muddy centre.
 * Those pixels still count, but toward the neutrals below, which is what they are.
 */
const CHROMATIC_FLOOR = 0.15;

/**
 * The saturation a slot falls back to when the image has no pixels in its band.
 *
 * 0.45: saturated enough that the slot is recognisably its colour beside the slots the
 * image did fill, and low enough not to outshine them. The fallback hue is the role's
 * own, so a sea photograph gets a calm, believable red rather than a firetruck — or
 * nothing.
 */
const FALLBACK_SATURATION = 0.45;

/**
 * Lightness targets for the two rows.
 *
 * 0.55 for the normal eight and 0.7 for the bright, before the contrast floor moves
 * them: the pair keeps bright variants visibly brighter than their normals — the whole
 * meaning of the second row — while starting close to where terminal palettes actually
 * sit. Both are starting points, never outcomes; the floor below is the outcome.
 */
const NORMAL_LIGHTNESS = 0.55;
const BRIGHT_LIGHTNESS = 0.7;

/**
 * The step the contrast loop raises lightness by.
 *
 * 0.01 is under one 8-bit channel step at these lightness levels, so the loop stops at
 * most one visible shade above the floor rather than overshooting past the image's own
 * colour.
 */
const LIGHTNESS_STEP = 0.01;

/** One pixel in ~this many is sampled; a 4000×3000 photo reads ~47k pixels, not 12M. */
const SAMPLE_TARGET = 50_000;

/** h in degrees 0–360, s and l in 0–1. */
interface Hsl {
  h: number;
  s: number;
  l: number;
}

function rgbToHsl(r: number, g: number, b: number): Hsl {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let h: number;
  if (max === r) h = ((g - b) / d + (g < b ? 6 : 0)) * 60;
  else if (max === g) h = ((b - r) / d + 2) * 60;
  else h = ((r - g) / d + 4) * 60;
  return { h, s, l };
}

function hslToHex(h: number, s: number, l: number): string {
  const hue = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = l - c / 2;
  const [r, g, b] =
    hue < 60
      ? [c, x, 0]
      : hue < 120
        ? [x, c, 0]
        : hue < 180
          ? [0, c, x]
          : hue < 240
            ? [0, x, c]
            : hue < 300
              ? [x, 0, c]
              : [c, 0, x];
  const byte = (v: number) =>
    Math.round((v + m) * 255)
      .toString(16)
      .padStart(2, "0");
  return `#${byte(r)}${byte(g)}${byte(b)}`;
}

/** Degrees from a hue to a role's centre, the short way round the wheel. */
function hueDistance(h: number, centre: number): number {
  const d = Math.abs(h - centre) % 360;
  return d > 180 ? 360 - d : d;
}

/** One band's accumulation: circular hue sums, so red's 350 and 10 average to 0, not 180. */
interface BandSum {
  weight: number;
  sin: number;
  cos: number;
  saturation: number;
}

/**
 * Derive the sixteen ANSI colours from decoded pixels.
 *
 * Deterministic — same pixels, same palette — because the result lands in the theme
 * editor's draft where the user tunes and saves it, and a Generate button that answers
 * differently twice for one image is a control nobody can undo one press of.
 */
export function ansiFromImage(image: ImagePixels): AnsiPalette {
  const { data } = image;
  const pixels = Math.floor(data.length / 4);
  const stride = Math.max(1, Math.floor(pixels / SAMPLE_TARGET));

  const bands = new Map<ChromaticSlot, BandSum>(
    HUE_ROLES.map(({ slot }) => [slot, { weight: 0, sin: 0, cos: 0, saturation: 0 }]),
  );
  let saturationSum = 0;
  let neutralHueSin = 0;
  let neutralHueCos = 0;
  let samples = 0;

  for (let i = 0; i < pixels; i += stride) {
    const at = i * 4;
    // A transparent pixel is not a colour the image shows.
    if ((data[at + 3] ?? 255) < 128) continue;
    const { h, s, l } = rgbToHsl(data[at]! / 255, data[at + 1]! / 255, data[at + 2]! / 255);
    samples += 1;
    saturationSum += s;
    const radians = (h * Math.PI) / 180;
    // Every pixel, however grey, votes on the tint the neutrals carry — that is where
    // a photograph's warm shadows or cold haze survive into the palette.
    neutralHueSin += Math.sin(radians) * s;
    neutralHueCos += Math.cos(radians) * s;
    if (s < CHROMATIC_FLOOR || l < 0.05 || l > 0.95) continue;
    for (const { slot, hue } of HUE_ROLES) {
      if (hueDistance(h, hue) > HUE_BAND) continue;
      const band = bands.get(slot)!;
      // Saturation-weighted: a vivid pixel says more about where the image's red is
      // than a washed-out one.
      band.weight += s;
      band.sin += Math.sin(radians) * s;
      band.cos += Math.cos(radians) * s;
      band.saturation += s * s;
      break;
    }
  }

  const meanSaturation = samples > 0 ? saturationSum / samples : 0;
  const neutralHue = (Math.atan2(neutralHueSin, neutralHueCos) * 180) / Math.PI;

  /** The hue and saturation a chromatic slot ends up with, image first, role second. */
  const chroma = (slot: ChromaticSlot, roleHue: number): { h: number; s: number } => {
    const band = bands.get(slot)!;
    if (band.weight === 0) {
      // Nothing in the band. The canonical hue with the image's own overall
      // saturation (floored so the slot stays recognisable) is the stated fallback.
      return { h: roleHue, s: Math.max(FALLBACK_SATURATION, meanSaturation) };
    }
    const h = (Math.atan2(band.sin / band.weight, band.cos / band.weight) * 180) / Math.PI;
    return { h, s: Math.min(0.9, Math.max(0.25, band.saturation / band.weight)) };
  };

  // The ordinary well of each chrome, and deliberately not the alt-screen one: that is
  // darker, so every slot measures *better* on it, and a floor taken there would be the
  // easy case. A generated palette has to be readable at a prompt for the whole of a
  // session, which is the ground `tokens.well` names.
  const wells = CHROMES.map((c) => c.tokens.well);

  /**
   * Raise lightness until the colour clears the floor on both chromes' wells. Terminates:
   * at l = 0.97 every hue is a near-white far past 3:1 against either dark well.
   */
  const legible = (h: number, s: number, startL: number): string => {
    let l = startL;
    let hex = hslToHex(h, s, l);
    while (l < 0.97 && wells.some((well) => contrastRatio(hex, well) < WCAG.aaLarge)) {
      l += LIGHTNESS_STEP;
      hex = hslToHex(h, s, l);
    }
    return hex;
  };

  const palette = {} as AnsiPalette;
  for (const { slot, hue } of HUE_ROLES) {
    const { h, s } = chroma(slot, hue);
    palette[slot] = legible(h, s, NORMAL_LIGHTNESS);
    const bright = `bright${slot[0]!.toUpperCase()}${slot.slice(1)}` as keyof AnsiPalette;
    // More light and slightly less saturation, which is what "bright" looks like on
    // every terminal palette anyone ships; the floor then holds for it too.
    palette[bright] = legible(h, Math.max(0.2, s * 0.9), BRIGHT_LIGHTNESS);
  }

  // The neutrals: greys tinted with the image's overall cast, at fixed lightness
  // rungs. white/brightWhite go through the same floor as the chromatic slots;
  // black stays dark because it is a fill, and only its identity with the wells is
  // corrected — a black exactly equal to the well paints nothing.
  const tint = Math.min(0.12, meanSaturation / 2);
  let black = hslToHex(neutralHue, tint, 0.12);
  if (wells.some((well) => well.toLowerCase() === black.toLowerCase())) {
    black = hslToHex(neutralHue, tint, 0.14);
  }
  palette.black = black;
  palette.brightBlack = legible(neutralHue, tint, 0.35);
  palette.white = legible(neutralHue, tint, 0.78);
  palette.brightWhite = legible(neutralHue, Math.min(0.06, tint), 0.92);

  return palette;
}
