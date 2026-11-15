/**
 * The folders the redesign (spec 048) has drawn so far.
 *
 * **Every phase that redraws a folder adds it here.** `tailwind-usage.test.ts` and
 * `motion.test.ts` hold the brief's rules over exactly these, so a folder left out is a
 * folder neither of them reads. Paths are relative to `ui/src`.
 */
export const REDRAWN_FOLDERS = ["components/ui", "design/tervin", "shell"] as const;

/**
 * The redesign's own stylesheets.
 *
 * The tests written for the old system (`chrome`, `geometry`, `motion`, `tokens`) walk
 * every `.css` under `ui/src` and hold `base.css`'s rules over what they find. These two
 * are not written to those rules and are not theirs to read: `theme.test.ts` and
 * `tailwind-usage.test.ts` hold them. `legacy.css` is not listed, because it is the old
 * sheets under a new import and the old tests should keep reading it.
 */
export const REDESIGN_SHEETS: readonly string[] = [
  "design/tailwind.css",
  "design/theme.css",
  "design/tervin/terminal.css",
  "design/tervin/cards.css",
];
