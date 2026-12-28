/**
 * The keys of a sequence that came to nothing, given back to what they were typed in (#1004).
 *
 * `App` holds each key of a sequence while a longer one is still possible. A key that ends it
 * without completing any goes to the program, and the ones held go before it, as in Ghostty: a
 * Ctrl-A that starts a sequence is still the shell's when no sequence follows.
 */

import type { Terminal } from "@xterm/xterm";

/** `term` is the pane's with the keyboard. A key held somewhere else is not typed here. */
export function giveBack(target: EventTarget | null, term: Terminal | null, keys: KeyboardEvent[]): void {
  for (const key of keys) {
    if (!target || key.target !== target) continue;
    const text = [...key.key].length === 1 && !key.ctrlKey && !key.metaKey ? key.key : null;
    if (target !== term?.textarea) {
      // A field: only a character is put back. What Return or an arrow would have done is not redone.
      if (text !== null) document.execCommand?.("insertText", false, text);
      continue;
    }
    let sent = false;
    const listening = term.onData(() => (sent = true));
    // The same event, so xterm and the pane's own handler encode it as they would have.
    // shortcut: with Option as Meta on one side only, an Option let go of by now sends its
    // character and not ESC; keep the side with the key if a person meets it.
    target.dispatchEvent(key);
    listening.dispose();
    // Some characters xterm leaves to the `keypress` that follows a real press and not this one.
    if (!sent && text !== null) term.input(text);
  }
}
