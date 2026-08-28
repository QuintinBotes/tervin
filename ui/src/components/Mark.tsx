/**
 * The Tervin mark: a prompt chevron and the block caret after it.
 *
 * Inline SVG rather than an image file so it inherits the current colour and
 * stays crisp at any size. The geometry is the authoritative asset from the brand
 * system: a prompt chevron and the block caret after it.
 *
 * **This replaced the two tapered halves around a seam, and the reason is worth
 * keeping.** That mark was drawn for the retired Paper Chrome palette and its
 * accent was teal — a colour this product no longer has — so the shipped mark and
 * the running application disagreed about the brand. Redrawing it in indigo was an
 * option and was rejected: the seam said nothing a reader could name, while the
 * chevron is the character every run row in the workspace already opens with. The
 * mark now says the same word as the interface.
 *
 * The chevron is stroked rather than filled because it has to survive being drawn
 * at 15px in the top bar, which is the size that decides a mark. A filled outline
 * at that size closes up; a 13-unit stroke in a 128-unit box stays open.
 * `stroke-linejoin: miter` for the same reason — a round join at 15px reads as a
 * blob where the two arms meet.
 */
export function Mark({ size = 20, plate = false }: { size?: number; plate?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 128 128"
      role="img"
      aria-label="Tervin"
      style={{ flex: "none", display: "block" }}
    >
      {/* The plate is only for the application icon; in-app the mark sits on the
          surface directly, with clear space rather than a container. */}
      {plate && <rect width="128" height="128" rx="24" fill="var(--tervin-bg)" />}
      <path
        d="M38 38 L66 64 L38 90"
        fill="none"
        stroke="var(--tervin-ink)"
        strokeWidth="13"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
      {/* The caret, and the only accent in the mark. A block rather than the old
          hairline seam because a caret is what sits after a prompt and because a
          6-unit bar beside a 13-unit stroke reads as a rendering artefact rather
          than as a second element. `accent.test.ts` bounds it. */}
      <rect x="76" y="76" width="20" height="14" fill="var(--tervin-accent)" />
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
