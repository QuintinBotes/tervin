/**
 * Measuring a terminal in a face that arrived after it opened.
 *
 * xterm.js measures its cell once, when the font option is set, and keeps that size. A
 * pane opened before a bundled face has loaded is measured in the fallback, so its grid
 * stays the fallback's width after the real face starts drawing into it. Setting the same
 * font again does nothing, because xterm ignores an option set to the value it already
 * holds; setting a different string and then the original makes it measure again.
 *
 * The glyphs need clearing separately. The WebGL renderer shares one glyph atlas between
 * every terminal with the same options, so a pane that comes back to its font is handed
 * the atlas the other early panes filled with fallback glyphs.
 */

/** What this needs of an xterm `Terminal`. */
interface Measurable {
  options: { fontFamily?: string };
  clearTextureAtlas(): void;
}

/** What this needs of `document.fonts`. */
type FontLoader = Pick<FontFaceSet, "check" | "load">;

/**
 * Resolves `true` once the terminal has been measured again in a face that was still
 * loading when this was called, and `false` when nothing had to wait.
 *
 * `check` answers true for a stack that names no face still to load, which covers a
 * system font, so a pane in a font somebody installed is never measured twice.
 * `live` is asked after the wait, because the pane can close while the face loads.
 */
export async function measureOnceLoaded(
  term: Measurable,
  live: () => boolean,
  // jsdom has no `document.fonts`.
  fonts: FontLoader | undefined = globalThis.document?.fonts,
): Promise<boolean> {
  const family = term.options.fontFamily;
  if (!fonts || !family) return false;
  // The size selects no face, so any size will do. Bold as well as regular, because xterm
  // draws bold cells into the same atlas and would cache them in the fallback.
  const faces = [`13px ${family}`, `bold 13px ${family}`];
  if (faces.every((font) => fonts.check(font))) return false;
  await Promise.all(faces.map((font) => fonts.load(font)));
  // A font chosen while this one loaded has been measured by its own call.
  if (!live() || term.options.fontFamily !== family) return false;
  term.options.fontFamily = `${family}, monospace`;
  term.options.fontFamily = family;
  term.clearTextureAtlas();
  return true;
}
