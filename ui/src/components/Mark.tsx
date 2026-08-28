/**
 * The Tervin mark.
 *
 * Inline SVG rather than an image file so it inherits the current colour and
 * stays crisp at any size. The geometry is the authoritative asset from the
 * brand system: a prompt chevron and the block caret after it.
 *
 * **This replaced two tapered halves around a seam.** The seam said nothing a reader
 * could name; the chevron is the character every run row in the workspace already opens
 * with, so the mark now says the same word as the interface.
 *
 * The chevron is stroked rather than filled because 15px in the top bar is the size that
 * decides a mark, and a filled outline closes up there. `stroke-linejoin: miter` for the
 * same reason — a round join at that size reads as a blob where the two arms meet.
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
          hairline seam because a caret is what sits after a prompt, and because a
          6-unit bar beside a 13-unit stroke reads as a rendering artefact rather
          than as a second element. `accent.test.ts` bounds it. */}
      <rect x="76" y="76" width="20" height="14" fill="var(--tervin-accent)" />
    </svg>
  );
}
