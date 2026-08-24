/**
 * The chord for an action, drawn as a key cap inside a sentence.
 *
 * Written once because an empty state is required to offer the shortcut that performs
 * the action it describes, and there are eleven of them. Every one of those sentences
 * had the same two problems to solve, and solving them eleven times is how they drift:
 *
 * 1. **The chord is the user's, not this file's.** `keysFor` reads the merged bindings,
 *    so a rebound ⌘T prints as whatever it was rebound to. A literal would have gone
 *    stale the first time anybody opened Settings → Keyboard, and it would have done it
 *    silently — the sentence still reads correctly, it just names the wrong key.
 *
 * 2. **A chord can be absent, and then the sentence still has to say where the action
 *    is.** `mergeBindings` lets an action be unbound, and `keysFor` returns null for it.
 *    An empty state that answered "press nothing" would be the dead end this component
 *    exists to remove, so `otherwise` is required rather than optional: the call site
 *    has to have decided what the sentence says when the key is gone.
 *
 * And one the honesty rule adds: **a chord nothing dispatches is worse than no chord.**
 * Three ids in `ACTION_STATUS` are `where: "none"` — they are in the table, they are
 * rebindable, and pressing them does nothing at all. Printing one in a key cap would be
 * Tervin claiming a capability it does not have, in the one place a reader has no way to
 * check. So the status is consulted and `otherwise` wins for those, exactly as if the
 * user had unbound it.
 *
 * `otherwise` is a **noun phrase**, not a clause, because it stands in the subject or
 * object slot the cap would have taken: "⌘T opens a shell" and "New pane in the command
 * palette opens a shell" are the same sentence with one word swapped. A call site that
 * writes a clause there produces a sentence that only parses on one of the two paths,
 * and only the path nobody testing on a stock keymap will see.
 */

import { ACTION_STATUS } from "../lib/keymap";
import { useKeymap } from "../lib/store";

export function Shortcut({ action, otherwise }: { action: string; otherwise: string }) {
  const chord = useKeymap().keysFor(action);
  const dispatched = ACTION_STATUS[action]?.where !== "none";
  // `<kbd>` rather than a styled span: the element rule in `base.css` gives all four
  // key caps in the product one face and one size, and a fifth spelling of a key cap is
  // exactly what spec 20 is removing everywhere else.
  return chord && dispatched ? <kbd>{chord}</kbd> : <>{otherwise}</>;
}
