/**
 * Writing to the clipboard, and saying so when it did not happen.
 *
 * Reported from the running app: right-click in a pane, press **Copy**, and nothing is
 * copied, while ⌘C on the same selection works. The two are different paths and only one
 * of them was ever going to be reliable.
 *
 * ⌘C is not bound at all. `App.tsx` answers `null` for it on purpose so it falls through
 * to the platform, and WebKit copies the selection natively. The menu cannot do that:
 * there is no selection in the document to copy, only a string xterm handed over, so it
 * has to write the clipboard itself.
 *
 * `navigator.clipboard.writeText` is the modern way and it is refused more often than its
 * documentation suggests: WebKit wants a live user gesture on the same task, and a menu
 * item that awaits anything before writing has already lost it. When it refuses, it
 * rejects. **Nine call sites in this product wrote it as `void navigator.clipboard
 * .writeText(x)` or `.catch(() => {})`**, so a refusal was an unhandled rejection or
 * nothing at all, and the interface carried on as though the text had been copied. That
 * is the honesty rule broken in the quietest possible way: the product claiming a
 * capability at the exact moment it does not have it.
 *
 * So this does three things in order, and the third is the one that matters:
 *
 * 1. `navigator.clipboard.writeText`, which is right when it works.
 * 2. A hidden `<textarea>` and `document.execCommand("copy")` when it does not.
 *    Deprecated, and still the only synchronous write a WebView reliably allows, because
 *    it happens inside the gesture rather than after a promise.
 * 3. Answers whether the text is on the clipboard, so a caller can say so if it is not.
 *
 * **What is deliberately not here.** No notice is pushed from this module. Where a
 * failure should be said and in whose words is the caller's question: the file explorer
 * already has a sentence for it, and a pane has a rail. A helper that pushed its own
 * would put the same sentence in two voices.
 */

/**
 * The synchronous fallback, which is the whole reason this file exists.
 *
 * A textarea rather than a `contenteditable`, because `execCommand("copy")` copies the
 * document's selection and a textarea is the one element whose whole value can be
 * selected without disturbing what the user had selected elsewhere: the previous
 * selection is captured and restored around it.
 *
 * `position: fixed` with `opacity: 0` rather than `display: none` or a negative offset.
 * A hidden element cannot be focused, so it cannot be selected, so nothing is copied;
 * and scrolling the page to a far-off element is what the negative-offset version of
 * this trick is famous for.
 */
function writeThroughSelection(text: string): boolean {
  const field = document.createElement("textarea");
  field.value = text;
  field.setAttribute("readonly", "");
  field.setAttribute("aria-hidden", "true");
  field.style.position = "fixed";
  field.style.top = "0";
  field.style.left = "0";
  field.style.opacity = "0";
  // Not zero-sized: a zero-height textarea is not focusable in every engine.
  field.style.width = "1px";
  field.style.height = "1px";
  field.style.padding = "0";
  field.style.border = "none";

  const selection = document.getSelection();
  const held = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null;

  document.body.append(field);
  try {
    field.select();
    field.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    // Put back whatever the reader had selected. Copying is not a gesture that should
    // move a selection, and this one moved it to an element that no longer exists.
    if (held && selection) {
      selection.removeAllRanges();
      selection.addRange(held);
    }
  }
}

/**
 * Put `text` on the clipboard, and answer whether it is there.
 *
 * `false` is a real answer and callers are expected to act on it. It means both routes
 * were refused, which on this platform means the write was attempted outside a user
 * gesture or the WebView declined the permission.
 *
 * Empty text answers `true` without writing: there is nothing to put on the clipboard,
 * and clearing it is not what a caller asking to copy nothing meant.
 */
export async function writeClipboard(text: string): Promise<boolean> {
  if (text === "") return true;

  // The fallback first when there is no async API at all, which is every non-secure
  // context and some test environments. Asking for `navigator.clipboard` there throws
  // rather than returning undefined in a few engines, so it is read defensively.
  const api = typeof navigator === "undefined" ? undefined : navigator.clipboard;
  if (api?.writeText) {
    try {
      await api.writeText(text);
      return true;
    } catch {
      // Fall through. The refusal is the case this file was written for, and it is not
      // an error to report on its own: there is another way to try.
    }
  }

  try {
    return writeThroughSelection(text);
  } catch {
    return false;
  }
}
