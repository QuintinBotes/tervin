/**
 * The Tervin mark: the logo's upright T of two bars, on the logo's own tile.
 *
 * Inline SVG rather than an image file so the bars take the chrome's own tokens and stay
 * crisp at any size. The geometry is `docs/superpowers/specs/assets/tervin-mark.svg`
 * exactly, in that file's own 512-unit box, and `docs/DESIGN.md`'s *The mark* section prints
 * the five numbers each rectangle carries; `design/design-doc.test.ts` reads them back out
 * of this file and `mark.dom.test.tsx` holds what is rendered against the asset, so the
 * document, the drawing and the logo cannot part.
 *
 * **This is the fourth mark, and every replacement is worth keeping.** The first was two
 * tapered halves around a seam, drawn for the retired Paper Chrome palette with a teal
 * accent, a colour this product no longer has. The second was a prompt chevron with a block
 * caret after it, which said the same word as the interface and could not say *which*
 * product it was, because a chevron is on every terminal ever shipped. The third was an
 * italic T, the same two bars tilted and crossing. The logo of 2026-11-15 stands them
 * upright and apart on a rounded near-black tile, which is what the app icon is, so the
 * window, the Dock and the menu bar draw one letter.
 *
 * **The tile is the only colour literal here, and it is the logo's rather than a
 * chrome's.** The design's light lockup sets the same near-black tile on a white page, so
 * the tile is the ground the logo brings with it under every chrome, where a chrome token
 * would turn it into whatever that chrome calls dark. `design/accent.test.ts` pins the two
 * values, a fill and a hairline, and fails on a third.
 *
 * **The bars' fill is a `<linearGradient>` of two chrome tokens and not `--tervin-gradient`,
 * and not the logo's three stops.** An SVG `fill` cannot take a CSS gradient string, so the
 * blend has to be declared here, and the two stops are the colours the design system's own
 * gradient runs between: `--tervin-role-coder`, which is cyan under every chrome and is
 * read through the Coder role because no chrome token carries that hue alone, and
 * `--tervin-accent`, which is Glow's violet and each flat chrome's own accent. The logo
 * file passes through a blue between them that no chrome token carries, so it is not drawn:
 * the shape is the logo's and the colours are the chrome's. The line the blend runs along
 * is the asset's, in the box's own units, which is what makes the crossbar and the stem one
 * gradient rather than two.
 *
 * **The glow is a blurred copy of the same two bars, always in the SVG, and what decides
 * whether it shows is a token.** A component never branches on the chrome, so the group is
 * drawn under all three and `.tervin-mark-glow` in `base.css` reads `--tervin-mark-glow`
 * for its opacity: 0.9 under Glow, 0 under the flat chromes, because a flat chrome never
 * glows. The hover state lives beside it in the same rule for the same reason, and reads a
 * second token rather than a literal `1`, which would light a glow under a chrome that has
 * none. The blurred copy is held at the asset's own 0.6 inside the group, so the token
 * scales the logo's glow and can never exceed it.
 *
 * The bars are declared once and drawn twice through `<use>`: the blurred copy and the
 * crisp one are the same geometry by construction rather than by a reviewer noticing that
 * four rectangles hold two sets of numbers. The ids are fixed rather than per-instance,
 * because two marks on a page share one gradient and one filter, which is what identical
 * per-instance definitions would have given them anyway.
 */
export function Mark({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 512 512"
      // Decorative, at both places it is drawn. In the identity menu's footer the sentence
      // beside it says the product's name, and in the top bar's lockup the word beside it
      // *is* the name and the button's whole text, so a label here would announce the
      // product twice. A call site that ever draws the mark on its own has to give it a
      // name, because this does not.
      aria-hidden="true"
      className="tervin-mark"
      style={{ flex: "none", display: "block" }}
    >
      <defs>
        <linearGradient
          id="tervin-mark-fill"
          x1="136"
          y1="150"
          x2="376"
          y2="372"
          gradientUnits="userSpaceOnUse"
        >
          <stop offset="0" stopColor="var(--tervin-role-coder)" />
          <stop offset="1" stopColor="var(--tervin-accent)" />
        </linearGradient>
        <filter id="tervin-mark-bloom" x="-50%" y="-50%" width="200%" height="200%">
          <feGaussianBlur stdDeviation="16" />
        </filter>
        <g id="tervin-mark-bars">
          <rect x="136" y="150" width="240" height="44" rx="22" fill="url(#tervin-mark-fill)" />
          <rect x="220" y="222" width="72" height="150" rx="16" fill="url(#tervin-mark-fill)" />
        </g>
      </defs>
      {/* One rectangle where the asset draws two: its hairline is inset by one unit so the
          stroke's outer edge is the fill's, and this is that rectangle with both paints. */}
      <rect
        className="tervin-mark-tile"
        x="51"
        y="51"
        width="410"
        height="410"
        rx="93"
        fill="#060911"
        stroke="#1c2740"
        strokeWidth="2"
      />
      <g className="tervin-mark-glow" filter="url(#tervin-mark-bloom)">
        <use href="#tervin-mark-bars" opacity=".6" />
      </g>
      <use href="#tervin-mark-bars" />
    </svg>
  );
}
