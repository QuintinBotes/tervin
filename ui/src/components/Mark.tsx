/**
 * The Tervin mark: the logo's upright T of two bars, on a rounded tile.
 *
 * Inline SVG rather than an image file so the tile and the bars take the theme's own tokens
 * and stay crisp at any size. The geometry is `docs/superpowers/specs/assets/tervin-mark.svg`
 * exactly, in that file's own 512-unit box, and `docs/DESIGN.md`'s *The mark* section prints
 * the numbers each rectangle carries; `design/design-doc.test.ts` reads them back out of
 * this file and `mark.dom.test.tsx` holds what is rendered against the asset, so the
 * document, the drawing and the logo cannot part.
 *
 * **The tile is the terminal's ground and the bars blend from the primary colour to the
 * terminal's ink.** Every colour is a theme token, because the redesigned interface writes
 * colour in one file only. The tile follows `--terminal`, so under the dark theme it is the
 * near-black the logo is drawn on, and the far end of the blend follows
 * `--terminal-foreground`, so the letter stays legible on whichever ground the tile has. The
 * brand asset's three-stop cyan to violet blend is not drawn: this blend has two stops, and
 * `mark.dom.test.tsx` holds the line it runs along, which is what makes the crossbar and the
 * stem one gradient rather than two.
 *
 * **There is no glow.** The asset draws a blurred copy of the bars behind the letter, and
 * the redesign allows a glow on something running and nowhere else. A mark is idle, so the
 * blurred copy was removed rather than hidden: a rule that sets its opacity to zero is still
 * a glow waiting for a token to say otherwise.
 *
 * The two bars are drawn once, with the one gradient, so they cannot hold different numbers.
 * The ids are fixed rather than per-instance, because two marks on a page share one
 * gradient, which is what identical per-instance definitions would have given them anyway.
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
      data-slot="mark"
      className="block flex-none"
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
          <stop offset="0" stopColor="var(--primary)" />
          <stop offset="1" stopColor="var(--terminal-foreground)" />
        </linearGradient>
      </defs>
      {/* One rectangle where the asset draws two: its hairline is inset by one unit so the
          stroke's outer edge is the fill's, and this is that rectangle with both paints. */}
      <rect
        data-slot="mark-tile"
        x="51"
        y="51"
        width="410"
        height="410"
        rx="93"
        fill="var(--terminal)"
        stroke="var(--terminal-border)"
        strokeWidth="2"
      />
      <g data-slot="mark-bars">
        <rect x="136" y="150" width="240" height="44" rx="22" fill="url(#tervin-mark-fill)" />
        <rect x="220" y="222" width="72" height="150" rx="16" fill="url(#tervin-mark-fill)" />
      </g>
    </svg>
  );
}
