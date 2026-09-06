/**
 * The Tervin mark: the two-bar italic T, from the brand asset.
 *
 * Inline SVG rather than an image file so it takes the chrome's own tokens and stays crisp
 * at any size. The geometry is `docs/superpowers/specs/assets/tervin-mark.svg` exactly, in
 * that file's own 64-unit box, and `docs/DESIGN.md`'s *The mark* section prints the six
 * numbers each bar carries; `design/design-doc.test.ts` reads them back out of this file,
 * so the document and the drawing cannot part.
 *
 * **This is the third mark, and both replacements are worth keeping.** The first was two
 * tapered halves around a seam, drawn for the retired Paper Chrome palette with a teal
 * accent, a colour this product no longer has, so the shipped mark and the running
 * application disagreed about the brand. The second was a prompt chevron with a block caret
 * after it, which fixed exactly that: `❯` is the character every run row in the workspace
 * already opens with, so the mark said the same word as the interface. What a chevron
 * cannot say is *which* product it is, because it is the glyph on every terminal ever
 * shipped. Section 15 of the v3 specification chose an identity instead.
 *
 * **The stem is drawn before the bar**, which is the asset's own order and is what makes
 * two rounded rectangles read as one letter: the bar is the crossing stroke and has to be
 * on top where they meet.
 *
 * **The fill is a `<linearGradient>` of two chrome tokens and not `--tervin-gradient`.** An
 * SVG `fill` cannot take a CSS gradient string, so the blend has to be declared here, and
 * the two stops are the colours the design's own gradient runs between:
 * `--tervin-role-coder`, which is the design's cyan under every chrome and is read through
 * the Coder role because no chrome token carries that hue alone, and `--tervin-accent`,
 * which is Glow's violet and each flat chrome's own accent. No colour literal is written in
 * this file, which is what lets the mark take the chrome without ever asking which it is.
 *
 * **The glow is a blurred copy of the same two bars, always in the SVG, and what decides
 * whether it shows is a token.** A component never branches on the chrome, so the group is
 * drawn under all three and `.tervin-mark-glow` in `base.css` reads `--tervin-mark-glow`
 * for its opacity: 0.9 under Glow, 0 under the flat chromes, because a flat chrome never
 * glows. The hover state lives beside it in the same rule for the same reason, and reads a
 * second token rather than a literal `1`, which would light a glow under a chrome that has
 * none. The rest state is a stylesheet rule rather than an attribute because a state and
 * its hover belong in one place, and CSS is where a hover can be written at all.
 *
 * The bars are declared once and drawn twice through `<use>`: the blurred copy and the
 * crisp one are the same geometry by construction rather than by a reviewer noticing that
 * four rectangles hold two sets of numbers. The ids are fixed rather than per-instance,
 * because two marks on a page would share one gradient and one filter, which is what
 * identical per-instance definitions would have given them anyway.
 */
export function Mark({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      // Decorative, where this used to name itself "Tervin". The one place it is drawn is
      // the identity menu's footer in `shell/Identity.tsx`, beside the build version, and
      // the sentence on that line already says the product's name: a screen reader
      // announcing a logo before a version number reads a picture as a fact. The top bar's
      // lockup is the wordmark image alone, which carries the same glyph inside it, so the
      // mark is not drawn there at all. A call site that ever draws the mark on its own has
      // to give it a name, because this does not.
      aria-hidden="true"
      className="tervin-mark"
      style={{ flex: "none", display: "block" }}
    >
      <defs>
        <linearGradient id="tervin-mark-fill" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="var(--tervin-role-coder)" />
          <stop offset="1" stopColor="var(--tervin-accent)" />
        </linearGradient>
        {/* The asset's own filter: a 3-unit blur of the bars, held at half alpha by the
            matrix so the bloom is light under the crisp copy rather than a second mark. */}
        <filter id="tervin-mark-bloom" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur stdDeviation="3" result="b" />
          <feColorMatrix
            in="b"
            type="matrix"
            values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 0 0 0.5 0"
          />
        </filter>
        <g id="tervin-mark-bars">
          <rect
            x="27"
            y="19"
            width="11"
            height="36"
            rx="5.5"
            fill="url(#tervin-mark-fill)"
            transform="rotate(19 32.5 37)"
          />
          <rect
            x="12"
            y="12"
            width="42"
            height="11"
            rx="5.5"
            fill="url(#tervin-mark-fill)"
            transform="rotate(-7 33 17.5)"
          />
        </g>
      </defs>
      <g className="tervin-mark-glow" filter="url(#tervin-mark-bloom)">
        <use href="#tervin-mark-bars" />
      </g>
      <use href="#tervin-mark-bars" />
    </svg>
  );
}

/**
 * The magnifier in the bar's search field.
 *
 * Here rather than in `App.tsx` because it is the second mark this product draws and the
 * first one lives here — and inline, rather than from an icon set, for the reason
 * `Mark` is inline: an artifact loads no external asset, and a glyph that is one circle
 * and one line does not need a dependency to draw it.
 *
 * `currentColor` and not a token, so it takes the colour of whatever it sits in. The
 * field dims it with the placeholder beside it, and the two must not drift apart.
 */
export function SearchGlyph({ size = 13 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 16 16"
      fill="none"
      // Decorative: the button it sits in is named, and a screen reader announcing
      // "search image" before "Search or run anything" reads the same word twice.
      aria-hidden="true"
      style={{ flex: "none" }}
    >
      <circle cx="7" cy="7" r="4.5" stroke="currentColor" strokeWidth="1.4" />
      <path d="M10.5 10.5 L14 14" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" />
    </svg>
  );
}
