import type { ChangeKind } from "./api";

// One vocabulary keeps a conflict distinguishable from a file nobody has added.
// `?` follows git's untracked mark; `!` says stop, while the row's title names the conflict.
const MARKERS: Record<ChangeKind, string> = {
  added: "A",
  modified: "M",
  deleted: "D",
  renamed: "R",
  copied: "C",
  type_changed: "T",
  untracked: "?",
  unmerged: "!",
};

/** A shared change marker prevents Review, Git and the inspector from disagreeing. */
export function markerFor(kind: ChangeKind): string {
  return MARKERS[kind] ?? "M";
}
