/**
 * Keeping Tab inside the dialog that says it is modal.
 *
 * Twenty elements in this product carry `role="dialog"` with `aria-modal="true"`. That
 * attribute is a claim: *the rest of the window is inert*. A screen reader believes it
 * and stops offering the workspace behind — and nothing in a browser makes it true for
 * the keyboard, which walks straight out of the card, past the scrim, and into the
 * terminal underneath. From there the sheet still covers the window, so the keyboard is
 * somewhere the user cannot see, answering to a shell rather than to the question on
 * screen. `ApprovalSheet` was the one dialog that contained Tab, and it contained it
 * with a handler of its own; the other nineteen made the claim and did not keep it.
 *
 * That is the honesty rule pointed at markup. `aria-modal` is a capability assertion in
 * an attribute, and a product that writes it owes the behaviour or owes the attribute's
 * removal. This is the behaviour, in one place, so a twenty-first dialog inherits it
 * rather than having to remember it.
 *
 * **Why the topmost dialog is found in the DOM rather than read off the store.**
 * `overlayOpen` names the flags that mute the terminal, and it is deliberately not the
 * same set: `profileMenuOpen` is in it and draws no dialog, and `TerminalPane` draws two
 * dialogs that no flag in that list covers. What has to be contained is what is *drawn*,
 * so the question is asked of the document.
 */

/**
 * Everything inside `dialog` the keyboard can land on, in the order Tab walks them.
 *
 * Disabled controls are out of the browser's tab order and are out of this one: every
 * decision in an approval sheet goes disabled together while one is being recorded, and
 * a ring that still held them would park the keyboard on a control that cannot answer.
 * `[tabindex]` is in the selector for the negative case as much as the positive — an
 * element carrying `tabindex="-1"` is a focus *holder* rather than a stop, and the
 * `tabIndex >= 0` filter is what tells the two apart.
 *
 * **`contenteditable` is in the list because the file editor is one.** CodeMirror's
 * `contentDOM` is a `contenteditable="true"` with `role="textbox"` and *no* `tabindex`,
 * so it is in the browser's tab order and matches none of the element selectors above it.
 * Left out, the one control in the document viewer that holds a whole file was not in the
 * ring — and the keyboard leaving it went to the browser's default, which is out of the
 * dialog. `:not([contenteditable="false"])` because that spelling is how CodeMirror says
 * read-only, and a read-only editor is still a place the keyboard goes.
 *
 * `hidden` and an `aria-hidden` ancestor are excluded because a browser excludes them:
 * a control in a collapsed disclosure is not somewhere Tab goes, and a ring that
 * included it would send the keyboard somewhere with nothing on screen. `display: none`
 * is not checked and cannot be here — jsdom lays nothing out, so a check that consulted
 * the cascade would measure the test environment rather than the product.
 */
function focusableWithin(dialog: HTMLElement): HTMLElement[] {
  return Array.from(
    dialog.querySelectorAll<HTMLElement>(
      "button, textarea, input, select, a[href], [tabindex]," +
        ' [contenteditable]:not([contenteditable="false"])',
    ),
  ).filter((el) => {
    if (el.hasAttribute("disabled") || el.hasAttribute("hidden")) return false;
    if (el.closest('[aria-hidden="true"]') !== null) return false;
    // An editing host with no `tabindex` is tabbable, and the `tabIndex` property cannot
    // say so here: jsdom's default-focusable list is the classic elements and does not
    // include one, so a `contenteditable` with no attribute answers `-1` in this lane and
    // `0` in a browser. The attribute is the thing that decides it — and it is read
    // rather than `isContentEditable`, which jsdom does not implement.
    if (!el.hasAttribute("tabindex") && el.hasAttribute("contenteditable")) return true;
    return el.tabIndex >= 0;
  });
}

/**
 * The modal dialog on top, or `null` when none is drawn.
 *
 * Document order, last one wins. Every dialog in this product is rendered by `App` as a
 * sibling of `<main>` or by `TerminalPane` inside it, so the later of two open at once
 * is the one drawn over the other — the same rule the `z-index`es already follow, read
 * off the tree instead of off a number nobody keeps in sync.
 */
function topmostModal(root: Document | HTMLElement): HTMLElement | null {
  const all = root.querySelectorAll<HTMLElement>('[role="dialog"][aria-modal="true"]');
  return all.length === 0 ? null : all[all.length - 1]!;
}

/**
 * Answer a Tab keystroke on behalf of the modal dialog on screen.
 *
 * Returns whether the keystroke was claimed, which is the same contract `runAction`
 * follows for the terminal: only a handled key is consumed, and a Tab from the middle of
 * the ring is the browser's to move. Three cases are claimed and nothing else is.
 *
 *  - **Focus is outside the dialog.** It walks in, at whichever end it is heading for.
 *    This is not only the wrap-around case: several dialogs open without taking the
 *    keyboard at all, and from `document.body` the first Tab would otherwise land on
 *    whatever the chrome behind happens to have first.
 *  - **Focus is on the dialog element itself.** Several dialogs hold the keyboard on a
 *    scrim with `tabindex="-1"` so that Return has somewhere to be answered; that
 *    element is a holder rather than a stop, so Tab leaves it for the ring.
 *  - **Focus is at an end of the ring and heading out of it.** It wraps.
 */
export function containTab(
  event: Pick<KeyboardEvent, "key" | "shiftKey">,
  root: Document | HTMLElement = document,
): boolean {
  if (event.key !== "Tab") return false;
  const dialog = topmostModal(root);
  if (!dialog) return false;

  const ring = focusableWithin(dialog);
  // A dialog with nothing focusable in it: the keyboard stays on the dialog itself,
  // which is where the effect that opened it put it. Claimed rather than declined —
  // falling through would walk the keyboard into the chrome behind, which is the exact
  // outcome this exists to prevent, and a dialog with no controls is still a dialog
  // holding the window.
  if (ring.length === 0) {
    dialog.focus();
    return true;
  }

  const first = ring[0]!;
  const last = ring[ring.length - 1]!;
  const active = (root instanceof Document ? root : root.ownerDocument).activeElement;
  const inside = active instanceof HTMLElement && dialog.contains(active);

  if (!inside || active === dialog) {
    (event.shiftKey ? last : first).focus();
    return true;
  }
  if (!event.shiftKey && active === last) {
    first.focus();
    return true;
  }
  if (event.shiftKey && active === first) {
    last.focus();
    return true;
  }
  return false;
}
