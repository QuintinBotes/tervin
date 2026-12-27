/**
 * Inline suggestions from history (#567): the rest of a command this project has run, for
 * the line typed at the prompt so far.
 *
 * Pure, so the choice is testable without a terminal. The pane draws the rest dim after the
 * cursor and types it only when the person presses the accept key; nothing here writes.
 */

/** C0, DEL and C1, and so line breaks: a recorded command holding one is never offered. */
const CONTROL_CHARACTER = /[\x00-\x1f\x7f-\x9f]/;

/**
 * The text to add after `line`, from the first of `commands` that extends it, or null.
 *
 * `commands` is in the order to prefer, which is the history's frecency order. A blank
 * line suggests nothing: every command extends it, and a suggestion at an empty prompt is a
 * guess about what to do next rather than a completion of what was started. A command
 * holding a control character is skipped rather than offered, because the pane types only
 * a single line of printable text. One in `ignored` is a command the person said not to
 * suggest again (#972).
 */
export function inlineSuggestion(
  line: string,
  commands: readonly string[],
  ignored: ReadonlySet<string> = new Set(),
): string | null {
  if (line.trim() === "") return null;
  for (const command of commands) {
    if (command.length <= line.length || !command.startsWith(line)) continue;
    if (CONTROL_CHARACTER.test(command) || ignored.has(command)) continue;
    return command.slice(line.length);
  }
  return null;
}

/** The next word of a suggestion, with the blank before it: what the word key types (#972). */
export function nextWord(rest: string): string {
  return /^\s*\S+/.exec(rest)?.[0] ?? rest;
}

/** The accept keys a person can choose, and whether a keydown is the chosen one. */
export type SuggestionAcceptKey = "right" | "end" | "ctrl+f";

export function isAcceptKey(
  event: Pick<KeyboardEvent, "type" | "key" | "metaKey" | "altKey" | "shiftKey" | "ctrlKey">,
  key: SuggestionAcceptKey,
): boolean {
  if (event.type !== "keydown" || event.metaKey || event.altKey || event.shiftKey) return false;
  switch (key) {
    case "right":
      return event.key === "ArrowRight" && !event.ctrlKey;
    case "end":
      return event.key === "End" && !event.ctrlKey;
    case "ctrl+f":
      return event.ctrlKey && event.key.toLowerCase() === "f";
  }
}
