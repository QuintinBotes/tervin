/**
 * What was copied or pasted through Tervin, newest first, in memory.
 *
 * WHAT THIS IS NOT, because the name invites the wrong reading. This is not the system
 * pasteboard's history. macOS keeps no such thing for an application to read — the
 * pasteboard holds one item, and every clipboard manager on the platform gets its list
 * by polling `changeCount` in the background and copying whatever it finds. Tervin does
 * not do that, and a list built that way would hold what you copied in your password
 * manager. So this holds exactly the text that crossed *this application*: a paste into a
 * pane, a copy out of one — the selection, a vi-mode yank, the context menu, a commit
 * reference, a Block's command or output, a prompt — and the clipboard write a program
 * asked for through OSC 52 and was granted. The setting and the overlay both say "what
 * you copy or paste inside Tervin", because a picker labelled "paste history" that
 * silently means something narrower is a capability claimed by its title. That sentence
 * is a rule rather than the list above, and `store.ts`'s `noteClipboardText` is where the
 * rule is kept: the list is what went out of date last time, when four sites recorded and
 * six others did not.
 *
 * WHY IT IMPORTS NOTHING. Not a stylistic preference — it is the whole of "cleared on
 * quit". A module with no imports cannot reach `./api`, so nothing here can cross the IPC
 * boundary into SQLite or onto disk, and the only copy of this list is the one in the
 * process. Quitting is what clears it, with no delete path to get wrong.
 * `pasteboard.test.ts` asserts the absence of imports rather than trusting this comment,
 * because a future edit that adds a persistence call would read as an improvement.
 *
 * The list routinely holds a password: somebody pastes one into `ssh`, or copies a token
 * out of a build log. That fact decides three things — the cap below, the switch in
 * Settings that empties it on the spot, and the Clear control in the overlay itself.
 */

/**
 * How many entries are kept.
 *
 * Twenty-five, and both directions of that number are reasoned. Upward: a picker longer
 * than one screen stops being a picker — you scroll it, read it, and would have been
 * faster copying the thing again — and twenty-five rows is about a screen at Tervin's row
 * height. Downward: the list holds credentials, so every entry past the ones anybody
 * would actually reach for is a copy of a secret kept for nothing, and the smallest
 * useful number wins.
 *
 * There is deliberately no limit on the *size* of an entry. A cap per entry could only
 * truncate or drop: truncating turns a recalled command into a different command, which
 * is the one failure a picker that types into a shell must not have, and dropping removes
 * an entry the user made with no way to know it happened. The count is the bound.
 */
export const PASTE_HISTORY_CAP = 25;

/** Newest first. Module state, which is what makes process exit the eraser. */
const ring: string[] = [];

/**
 * Note text that crossed the clipboard here.
 *
 * De-duplicated by moving an existing entry to the front rather than adding a second
 * copy: the same command pasted into four panes is one thing you pasted, and a list that
 * recorded it four times would spend a sixth of its capacity saying so.
 *
 * Empty text is not an entry — a copy of nothing is nothing to offer back. Whitespace is
 * kept: a pasted tab or a run of spaces is real text somebody had a reason for, and the
 * row says how many characters it is.
 */
export function record(text: string): void {
  if (text === "") return;
  const existing = ring.indexOf(text);
  if (existing !== -1) ring.splice(existing, 1);
  ring.unshift(text);
  if (ring.length > PASTE_HISTORY_CAP) ring.length = PASTE_HISTORY_CAP;
}

/**
 * The list, newest first.
 *
 * A copy, so a caller holding the result across a render cannot watch it change
 * underneath — and cannot write to it, which would be an edit nothing here agreed to.
 */
export function entries(): string[] {
  return [...ring];
}

/** Forget everything. The Settings switch and the overlay's Clear both end here. */
export function clear(): void {
  ring.length = 0;
}

/**
 * A row's two halves: what the entry says, and how big it is.
 *
 * The preview is the first line with anything on it rather than literally the first line,
 * because a paste copied out of a document often starts with a blank one, and a row that
 * drew it would be a blank row in a list of blank rows.
 *
 * Lines are counted the way `pasteNeedsConfirmation` counts them — a single trailing
 * newline is how a deliberate "run this" paste looks and is not a second line. The two
 * describe the same paste a few seconds apart, and a picker saying "3 lines" about the
 * text a dialog just called two would be one of them being wrong.
 *
 * Characters are JavaScript's own `length`, which is UTF-16 code units: an emoji counts
 * as two. That is a size cue beside a preview rather than a measurement anybody compares,
 * and counting codepoints properly means walking the whole string — real work per row, on
 * a multi-megabyte paste, to change a digit nobody reads. Separated by locale, matching
 * the paste dialog's own sentence about the same number.
 */
export function summarise(text: string): { preview: string; detail: string } {
  const body = text.endsWith("\n") ? text.slice(0, -1) : text;
  const lines = body.split("\n");
  const preview = lines.find((line) => line.trim() !== "")?.trim() ?? "";
  const characters = `${text.length.toLocaleString()} ${
    text.length === 1 ? "character" : "characters"
  }`;
  return {
    preview,
    detail: lines.length > 1 ? `${lines.length} lines · ${characters}` : characters,
  };
}
