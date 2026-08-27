/**
 * The Tervin mark.
 *
 * Inline SVG rather than an image file so it inherits the current colour and
 * stays crisp at any size. The geometry is the authoritative asset from the
 * brand system, unmodified: two tapered halves facing a narrow teal seam.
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
      <path d="M39 22h20v84H39l11-42z" fill="var(--tervin-ink)" />
      <path d="M89 22H69v84h20L78 64z" fill="var(--tervin-muted)" />
      <path d="M61 22h6v84h-6z" fill="var(--tervin-accent)" />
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
