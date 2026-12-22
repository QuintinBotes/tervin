/**
 * What Tailwind reads: all of `ui/src`, folder by folder (spec 048, T102).
 *
 * Each has an `@source` line in `tailwind.css`, held equal by
 * `tailwind_reads_the_redrawn_folders_and_no_other`, which also fails on a component outside
 * them: a class only an unread file uses is never emitted, and the element is drawn without it
 * and nothing says so. Paths are relative to `ui/src`.
 */
export const REDRAWN_FOLDERS = ["components", "design", "lib", "shell", "surfaces", "terminal"] as const;

/** The entries and the frame, which stand beside the folders. */
export const REDRAWN_FILES: readonly string[] = ["App.tsx", "main.tsx", "quick.tsx", "screens.tsx"];

/** Whether Tailwind reads a path relative to `ui/src`. */
export function isRedrawn(name: string): boolean {
  return REDRAWN_FILES.includes(name) || REDRAWN_FOLDERS.some((folder) => name.startsWith(`${folder}/`));
}
