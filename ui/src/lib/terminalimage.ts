/**
 * The picture behind the terminal (#995): loaded, measured and drawn. Off until a person
 * chooses one, and drawn on a pane's grid only. `docs/DESIGN.md`, "The one picture", has the
 * limits this module keeps.
 */

import { useEffect } from "react";
import { create } from "zustand";
import { WCAG, contrastRatio } from "../design/contrast";
import * as api from "./api";
import { describeError, type Appearance } from "./store";
import { LOOK_BOUNDS } from "./terminallook";
import { t } from "./strings";

/** Longest side in pixels, enough for a pane across a 2560-point window. */
const LONGEST = 2560;

/** The least and the most each of red, green and blue has anywhere in the picture. */
export interface Extremes {
  low: readonly [number, number, number];
  high: readonly [number, number, number];
}

export type Picture =
  | { status: "none" | "loading" }
  | { status: "ready"; url: string; extremes: Extremes }
  | { status: "failed"; why: string };

const NONE: Picture = { status: "none" };

/** One for the window, so ten panes hold one picture. */
const usePicture = create<{ picture: Picture }>(() => ({ picture: NONE }));

export const terminalPicture = (): Picture => usePicture.getState().picture;

function put(picture: Picture): void {
  const before = terminalPicture();
  usePicture.setState({ picture });
  // Later, because the panes leave the old one in an effect of their own.
  if (before.status === "ready") setTimeout(() => URL.revokeObjectURL(before.url), 1000);
}

let latest = 0;

export function forgetTerminalPicture(): void {
  // A read still under way is then too late to bring it back.
  latest++;
  put(NONE);
}

/** Read Tervin's copy again. */
export async function loadTerminalPicture(): Promise<void> {
  const mine = ++latest;
  put({ status: "loading" });
  const next = await api
    .terminalImageRead()
    .then(drawn)
    .catch((e): Picture => ({ status: "failed", why: describeError(e) }));
  if (mine === latest) put(next);
  else if (next.status === "ready") URL.revokeObjectURL(next.url);
}

/** Ask for a picture and use it, once this window has drawn it. False when none was chosen. */
export async function chooseTerminalPicture(): Promise<boolean> {
  const bytes = await api.terminalImageChoose();
  if (bytes.byteLength === 0) return false;
  let next: Picture;
  try {
    next = await drawn(bytes);
  } catch (e) {
    await api.terminalImageKeep(false);
    throw e;
  }
  await api.terminalImageKeep(true);
  latest++;
  put(next);
  return true;
}

/** Another window's change of the copy is heard here, once for the window. */
let hearing = false;

/** The picture while the setting is on, asked for once by the first caller. */
export function useTerminalPicture(on: boolean): Picture {
  const picture = usePicture((s) => s.picture);
  useEffect(() => {
    if (!on) return;
    if (!hearing) {
      hearing = true;
      void api.on("terminal-image://changed", () => void loadTerminalPicture()).catch(() => (hearing = false));
    }
    if (terminalPicture().status === "none") void loadTerminalPicture();
  }, [on]);
  return on ? picture : NONE;
}

/**
 * Drawn once on a canvas, and that canvas is what goes behind the terminal: what was measured
 * is what is shown, an animated file is one still frame, and a camera's pixels are scaled once.
 */
async function drawn(bytes: ArrayBuffer): Promise<Picture> {
  const original = URL.createObjectURL(new Blob([bytes]));
  try {
    const image = new Image();
    image.src = original;
    await image.decode().catch(() => {
      throw new Error(t("terminalimage.thePictureIsDamagedAnd"));
    });
    const scale = Math.min(1, LONGEST / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const pen = canvas.getContext("2d", { willReadFrequently: true });
    if (!pen) throw new Error(t("terminalimage.thisWindowCouldNotDraw"));
    pen.drawImage(image, 0, 0, canvas.width, canvas.height);
    const extremes = extremesOf(pen.getImageData(0, 0, canvas.width, canvas.height).data);
    const still = await new Promise<Blob | null>((done) => canvas.toBlob(done));
    if (!still) throw new Error(t("terminalimage.thisWindowCouldNotDraw"));
    return { status: "ready", url: URL.createObjectURL(still), extremes };
  } finally {
    URL.revokeObjectURL(original);
  }
}

/** From RGBA bytes. A pixel nothing shows of is left out. */
export function extremesOf(pixels: ArrayLike<number>): Extremes {
  const low: [number, number, number] = [255, 255, 255];
  const high: [number, number, number] = [0, 0, 0];
  for (let at = 0; at < pixels.length; at += 4) {
    if (pixels[at + 3] === 0) continue;
    for (let c = 0; c < 3; c++) {
      const value = pixels[at + c]!;
      if (value < low[c]!) low[c] = value;
      if (value > high[c]!) high[c] = value;
    }
  }
  return { low, high };
}

/** `ground` with this much of a picture's colour over it, rounded away from the ground. */
function over(ground: string, colour: Extremes["low"], share: number, round: (n: number) => number) {
  const mixed = colour.map((c, i) => {
    const under = parseInt(ground.slice(1 + 2 * i, 3 + 2 * i), 16);
    return round(share * c + (1 - share) * under).toString(16).padStart(2, "0");
  });
  return `#${mixed.join("")}`;
}

/**
 * The strongest a picture may be drawn under these colours, in percent, 0 where it may not be.
 *
 * `theme` is what xterm is given. Its two inks stay at 4.5:1, which is what the theme promises
 * them. A palette slot that clears 3:1, where output stops being readable, still does; one that
 * does not clear it on the plain ground is held to nothing. Both ends are measured, because the
 * brightest part is what takes light text away and the darkest part what takes dark text away.
 */
export function strongestPicture(theme: Record<string, string>, { low, high }: Extremes): number {
  const { background: ground, foreground, selectionBackground: muted, cursor, cursorAccent, ...slots } = theme;
  // `low` above `high` is a picture with nothing in it to see.
  if (!ground || !foreground || !muted || low[0] > high[0]) return 0;
  const held = [
    [foreground, WCAG.aa] as const,
    [muted, WCAG.aa] as const,
    ...Object.values(slots)
      .filter((slot) => contrastRatio(slot, ground) >= WCAG.aaLarge)
      .map((slot) => [slot, WCAG.aaLarge] as const),
  ];
  let percent = 0;
  while (percent < LOOK_BOUNDS.terminalImageStrength[1]) {
    const share = (percent + 1) / 100;
    const ends = [over(ground, low, share, Math.floor), over(ground, high, share, Math.ceil)];
    if (!held.every(([ink, least]) => ends.every((end) => contrastRatio(ink, end) >= least))) break;
    percent++;
  }
  return percent;
}

/** What is drawn: never past the limit, whatever a file or an older picture left in the setting. */
function drawnStrength(theme: Record<string, string>, a: Appearance): number {
  const picture = terminalPicture();
  if (!a.terminalImage || picture.status !== "ready") return 0;
  return Math.min(a.terminalImageStrength, strongestPicture(theme, picture.extremes));
}

/**
 * xterm's options for its ground. Clear over a picture and opaque otherwise, because a clear
 * canvas can cost output speed (`docs/PERFORMANCE.md`).
 */
export function terminalGround(theme: Record<string, string>, a: Appearance) {
  const clear = drawnStrength(theme, a) > 0;
  return {
    allowTransparency: clear,
    theme: clear ? { ...theme, background: `${theme.background}00` } : theme,
  };
}

/** Draw it in the pane's own layer, under the grid, or take it away. */
export function drawPicture(layer: HTMLElement, theme: Record<string, string>, a: Appearance): void {
  const strength = drawnStrength(theme, a);
  const picture = terminalPicture();
  layer.hidden = strength === 0;
  // The ground fades from one theme to the next while xterm's ink changes at once. The limit is
  // for either theme and not for the greys between, so over a picture the ground changes at once.
  const surface = layer.closest<HTMLElement>(".terminal-surface");
  if (surface) surface.style.transition = strength > 0 ? "none" : "";
  layer.style.opacity = String(strength / 100);
  layer.style.backgroundImage = strength > 0 && picture.status === "ready" ? `url("${picture.url}")` : "";
}
