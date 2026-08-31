/**
 * @vitest-environment jsdom
 *
 * The clipboard write, and the answer it gives when it did not happen.
 *
 * Reported from the running app: right-click in a pane, press Copy, nothing is copied,
 * and ⌘C on the same selection works. The two are different paths. ⌘C is deliberately
 * unbound so it falls through to WebKit, which copies the document's selection natively.
 * The menu has no document selection to copy, only a string xterm handed over, so it has
 * to write the clipboard itself, and `navigator.clipboard.writeText` is refused more
 * often than its documentation suggests.
 *
 * The failure was silent, which is the part worth a test file. The call was written as
 * `void navigator.clipboard.writeText(x)` with no rejection handler, so a refusal was an
 * unhandled rejection and the menu closed looking exactly as it does on success. Eight
 * other sites in this product wrote the same call with `.catch(() => {})`.
 *
 * So the assertions here are about the answer as much as the write: `false` has to be
 * reachable and has to be returned rather than thrown, because a caller that cannot tell
 * is a caller that will claim the text was copied.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { writeClipboard } from "./clipboard";

/** Install a `navigator.clipboard` that behaves as told, or none at all. */
function clipboard(writeText: ((text: string) => Promise<void>) | null): void {
  Object.defineProperty(navigator, "clipboard", {
    value: writeText ? { writeText } : undefined,
    configurable: true,
    writable: true,
  });
}

/** Stand in for `document.execCommand`, which jsdom does not implement. */
function execCommand(result: boolean | (() => boolean)) {
  const fn = vi.fn(() => (typeof result === "function" ? result() : result));
  Object.defineProperty(document, "execCommand", { value: fn, configurable: true, writable: true });
  return fn;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("writing to the clipboard", () => {
  it("uses_the_async_api_when_it_works", async () => {
    const writeText = vi.fn(async () => {});
    clipboard(writeText);
    const fallback = execCommand(false);

    expect(await writeClipboard("hello")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("hello");
    // And did not also do it the other way, which would put a textarea in the document
    // and move the reader's selection for no reason.
    expect(fallback).not.toHaveBeenCalled();
  });

  it("falls_back_to_a_synchronous_write_when_the_async_api_is_refused", async () => {
    // The reported case. WebKit rejects when the user gesture has been lost, and the
    // synchronous route still works because it happens inside the gesture rather than
    // after a promise.
    clipboard(async () => {
      throw new Error("NotAllowedError: Write permission denied.");
    });
    const fallback = execCommand(true);

    expect(await writeClipboard("hello")).toBe(true);
    expect(fallback).toHaveBeenCalledWith("copy");
  });

  it("falls_back_when_there_is_no_async_api_at_all", async () => {
    // Every non-secure context, and some WebViews.
    clipboard(null);
    const fallback = execCommand(true);

    expect(await writeClipboard("hello")).toBe(true);
    expect(fallback).toHaveBeenCalledWith("copy");
  });

  it("answers_false_when_both_routes_are_refused_rather_than_throwing", async () => {
    // The claim the whole file is for. A caller has to be able to tell, because the one
    // thing it must not do is say the text was copied.
    clipboard(async () => {
      throw new Error("refused");
    });
    execCommand(false);

    await expect(writeClipboard("hello")).resolves.toBe(false);
  });

  it("answers_false_rather_than_throwing_when_the_fallback_itself_throws", async () => {
    // Older engines throw from `execCommand` instead of returning false.
    clipboard(null);
    execCommand(() => {
      throw new Error("execCommand is not supported");
    });

    await expect(writeClipboard("hello")).resolves.toBe(false);
  });

  it("writes_nothing_for_empty_text_and_still_answers_true", async () => {
    // Copying nothing is not the same as clearing the clipboard, and a caller asking to
    // copy an empty selection did not ask for the second.
    const writeText = vi.fn(async () => {});
    clipboard(writeText);
    const fallback = execCommand(true);

    expect(await writeClipboard("")).toBe(true);
    expect(writeText).not.toHaveBeenCalled();
    expect(fallback).not.toHaveBeenCalled();
  });

  it("leaves_the_document_as_it_found_it_after_the_fallback", async () => {
    // The textarea is removed and the reader's own selection is put back. Copying is not
    // a gesture that should move a selection, and this one moves it to an element that
    // stops existing.
    document.body.innerHTML = "<p id='prose'>some text a reader had selected</p>";
    const prose = document.getElementById("prose")!;
    const range = document.createRange();
    range.selectNodeContents(prose);
    const selection = document.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);

    clipboard(null);
    execCommand(true);
    await writeClipboard("hello");

    expect(document.querySelectorAll("textarea")).toHaveLength(0);
    expect(document.getSelection()!.rangeCount).toBe(1);
    expect(document.getSelection()!.getRangeAt(0).startContainer).toBe(prose);
  });
});
