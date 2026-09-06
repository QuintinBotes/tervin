/**
 * Eleven pixels holds the widest change marker in the chrome's meta face.
 * The inspector reserves the same width; design/columns.test.ts measures both.
 */
export const MARKER_COLUMN = 11;

const PATH_LABEL_SIZE = {
  meta: { fontSize: "var(--text-meta)" },
  control: { fontSize: "var(--text-control)" },
} as const;

/** The directory gives way before the filename; the separator stays with its directory. */
export function PathLabel({
  path,
  className,
  size = "meta",
}: {
  path: string;
  className?: string;
  size?: keyof typeof PATH_LABEL_SIZE;
}) {
  const cut = path.lastIndexOf("/");
  const dir = cut < 0 ? "" : path.slice(0, cut + 1);
  const name = cut < 0 ? path : path.slice(cut + 1);

  return (
    <span
      className={`path-label mono grow${className ? ` ${className}` : ""}`}
      style={PATH_LABEL_SIZE[size]}
    >
      {dir && <span className="path-dir truncate">{dir}</span>}
      <span className="path-name truncate">{name}</span>
    </span>
  );
}
