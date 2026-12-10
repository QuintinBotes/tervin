/**
 * Eleven pixels holds the widest change marker in the chrome's meta face.
 * The inspector reserves the same width; design/columns.test.ts measures both.
 */
export const MARKER_COLUMN = 11;

const PATH_LABEL_SIZE = {
  meta: "text-xs",
  control: "text-sm",
} as const;

const CLIP = "min-w-0 overflow-hidden text-ellipsis whitespace-nowrap";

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
      className={`flex min-w-0 flex-1 items-center font-mono ${PATH_LABEL_SIZE[size]}${className ? ` ${className}` : ""}`}
    >
      {dir && <span className={`flex-[0_999_auto] text-muted-foreground ${CLIP}`}>{dir}</span>}
      <span className={`flex-[0_1_auto] ${CLIP}`}>{name}</span>
    </span>
  );
}
