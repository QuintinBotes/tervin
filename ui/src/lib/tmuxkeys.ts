/**
 * tmux's default keys behind Ctrl-b, for a person whose hands know them (#986). Off by default.
 *
 * Rows of the ordinary keymap and nothing else: the prefix is the sequence every
 * other binding uses, so the status bar shows it pending and Escape lets go of it. They are laid
 * under the person's own bindings, as a Ghostty config's are, so a chord somebody chose answers
 * first; a binding on Ctrl-b alone therefore ends the whole set.
 *
 * Two things differ from tmux and cannot be helped here. A second key this table does not have
 * goes to the program with the Ctrl-b before it, which is the keymap's rule for every sequence,
 * where tmux drops both. And tabs count from 1, so tmux's `0` has no tab.
 */

import { TMUX_ROW, type CustomBinding } from "./keymap";

/** tmux's key after the prefix, as `parseChord` reads it, and the action that answers it. */
const KEYS: [keys: string, action: string, arg?: string][] = [
  // Ctrl-b itself, which is the one byte the prefix takes from a shell, vim and a tmux in the pane.
  ["ctrl+b", "terminal.sendText", "\\x02"],
  // shortcut: a character typed with Shift is written with it, so on a layout that types `%` or
  // `"` with another modifier that row does not answer; match on the character alone if asked for.
  ["shift+%", "pane.split.right"],
  ['shift+"', "pane.split.down"],
  ["c", "tab.new"],
  ["n", "tab.next"],
  ["p", "tab.prev"],
  ...Array.from({ length: 9 }, (_, i): [string, string, string] => [`${i + 1}`, "tab.goto", `${i + 1}`]),
  ["shift+&", "tab.close"],
  ["o", "pane.focus.next"],
  ["left", "pane.focus.left"],
  ["right", "pane.focus.right"],
  ["up", "pane.focus.up"],
  ["down", "pane.focus.down"],
  ["ctrl+left", "pane.resize.left"],
  ["ctrl+right", "pane.resize.right"],
  ["ctrl+up", "pane.resize.up"],
  ["ctrl+down", "pane.resize.down"],
  ["x", "pane.close"],
  ["z", "pane.zoom"],
  ["shift+}", "pane.swap"],
  ["shift+!", "pane.detach"],
  ["shift+e", "pane.equalize"],
  ["[", "scrollback.vi"],
  ["=", "paste.history"],
  ["shift+:", "palette.open"],
  ["shift+?", "keybindings.reference"],
];

/** The keys as rows of the keymap, in a terminal pane only: Ctrl-b means nothing elsewhere. */
export const TMUX_KEYS: CustomBinding[] = KEYS.map(([keys, action, arg]) => ({
  id: `${TMUX_ROW}${keys}`,
  action,
  ...(arg ? { arg } : {}),
  keys: `ctrl+b ${keys}`,
  when: "terminal",
}));

/**
 * The keys of tmux 3.8's prefix table that Tervin has no action for, as tmux writes them, so
 * Settings can say which do nothing rather than leave a person to find out.
 */
export const TMUX_KEYS_ABSENT: readonly string[] = [
  "0", "Space", "Tab", "BTab", "#", "$", "'", "(", ")", "*", ",", "-", ".", "/", ";", "<", ">", "@",
  "C", "D", "L", "M", "T", "]", "d", "f", "g", "i", "l", "m", "q", "r", "s", "t", "w", "{", "~",
  "DC", "PPage", "C-o", "C-z", "S-Up", "S-Down", "S-Left", "S-Right",
  "M-1", "M-2", "M-3", "M-4", "M-5", "M-6", "M-7", "M-n", "M-o", "M-p", "M-Up", "M-Down", "M-Left", "M-Right",
];
