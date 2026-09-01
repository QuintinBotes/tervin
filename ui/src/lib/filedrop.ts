/**
 * A file dragged in from Finder: where its path comes from, which element takes it, and
 * what stops the webview doing something worse with it first.
 *
 * ## The bug, and why it was invisible in the source
 *
 * `dragDropEnabled` was **false** in `tauri.conf.json`, and ARCHITECTURE.md explained the
 * reason at length: with it on, wry installs the platform's drag destination ahead of the
 * page and every HTML5 drag inside the window silently stops working. The cost of turning
 * it off was recorded as a feature politely not existing — "a file dragged from Finder no
 * longer raises a `tauri://drag-drop` event, and no code in this repository listens for
 * one."
 *
 * That was wrong in the way that matters. With no drag destination installed, **WKWebView
 * handles the drop itself, and its default for a dropped file is to navigate to it** — so
 * the single webview left the workspace and became a viewer for the file. No back button,
 * no reload item, and `window.rs` deliberately makes ⌘W *hide* the window rather than end
 * the process, so the key a person reaches for leaves the dead view exactly where it was
 * with every pane still running behind it. Quitting was the only way out.
 *
 * **An absent handler is not the absence of behaviour.** The platform has a default, the
 * default is what runs, and "nothing listens for this event" says nothing at all about
 * what happens when the event fires.
 *
 * ## Why the path comes from the operating system and not from the page
 *
 * The first attempt at the feature read the path off the `DataTransfer`, on the theory
 * that WebKit exposes a `file://` URL to the page. It does not, and this is what a real
 * Finder drag into a running build actually produced:
 *
 * ```text
 * types: Files
 * files: Employment_Agreement.pdf
 * text/uri-list: (empty)
 * public.file-url: (empty)
 * text/plain: (empty)
 * ```
 *
 * A name, and no location anywhere. That is not a gap to work around: a filename written
 * at a prompt names a file in whatever directory the pane happens to be sitting in, which
 * is silently the wrong file rather than none. So the page is not the source. wry reads
 * the real paths from `NSFilenamesPboardType` (`wry/src/wkwebview/drag_drop.rs`) and Tauri
 * forwards them as `tauri://drag-drop`, which is what [`FileDropRouter`] is fed from —
 * and having them at all is the entire reason `dragDropEnabled` is now **true**.
 *
 * ## What that costs, stated rather than discovered
 *
 * With the setting on, wry's drag destination sees every drag before the page and
 * `tauri-runtime-wry`'s listener ends in a hardcoded `true`, so it never falls through to
 * WebKit. **No HTML5 drag inside the window works**, including native text dragging
 * between fields. That is the trade this module is one half of; the other half is the
 * pointer-driven reordering the tab strip and the plan surface use instead.
 *
 * ## The guard is still installed, and is not redundant
 *
 * [`installDropGuard`] cancels the webview's own handling of a drag in the capture phase.
 * With the OS handler on, the page never sees a drag event and the guard sits idle — its
 * value is that it is the thing standing between a future `dragDropEnabled: false` and a
 * window nobody can recover. It cost one function and it is the only reason that setting
 * is now safe to change. `window::navigation_allowed` in `tervin-app` is the third layer
 * and the only one that survives the bundle failing to evaluate at all.
 *
 * ## Hit-testing without the API that would have done it
 *
 * A `tauri://drag-drop` carries a position in **physical** pixels and no element, so this
 * module keeps a small registry of targets and asks which one contains the point. Not
 * `document.elementFromPoint`, which is the obvious spelling: jsdom does not implement it
 * — it is not merely absent, it throws — so every test of this routing would have had to
 * be deleted or mocked into meaninglessness. Rect containment over a handful of
 * registered elements is testable, and where `elementFromPoint` *is* available it is used
 * as a second opinion so that an overlay covering a pane does not have the pane accept a
 * drop through it.
 */

/**
 * The `DataTransfer` types that mean *a location*, and so mean the webview would navigate
 * if left to itself.
 *
 * `text/plain` is deliberately absent. Plain text is what a person dragging a word from
 * one field to another carries, WebKit's default for it is to insert the text rather than
 * to go anywhere, and treating it as a location would cancel an ordinary edit.
 */
const LOCATION_FLAVOURS = ["Files", "text/uri-list", "public.file-url"] as const;

/**
 * Whether a drag is carrying a location — a file, or a URL.
 *
 * `types` is the one part of a `DataTransfer` readable during `dragover`: the payload is
 * withheld until `drop`, so a target deciding whether to accept a drag has this and
 * nothing else to decide on.
 */
export function dragHasFiles(data: DataTransfer | null | undefined): boolean {
  if (!data) return false;
  // `types` is a `DOMStringList` in some engines and an array in others; `Array.from`
  // covers both, and jsdom hands over a plain array.
  const types = Array.from(data.types ?? []);
  return types.some((type) => (LOCATION_FLAVOURS as readonly string[]).includes(type));
}

/**
 * One argument, written so that a shell reading the line back gives the argument again.
 *
 * The same rule as `session-manager`'s `shell_quote` and for the same reason, in the
 * language the pane is written from: a path holds spaces, quotes and `$` as readily as
 * any other string a person can name a file with, and `/Users/q/My Notes.md` written bare
 * at a prompt is two arguments describing two files that do not exist. Single quotes,
 * because no shell this line could be read by expands anything inside them, with the
 * usual `'\''` for a quote of its own.
 */
export function shellQuote(value: string): string {
  // The unquoted set is deliberately small: word characters and the punctuation that
  // appears in real paths. Anything else — including the empty string, which has to
  // survive as an argument that is there — is quoted.
  if (value.length > 0 && /^[A-Za-z0-9_./@%+:,-]+$/.test(value)) return value;
  return `'${value.replaceAll("'", `'\\''`)}'`;
}

/** The dropped paths as one shell line: quoted, space-separated, no line ending. */
export function shellLineForPaths(paths: string[]): string {
  return paths.map(shellQuote).join(" ");
}

/** What a registered element does with the paths dropped on it. */
export type FileDropHandler = (paths: string[]) => void;

/**
 * The elements that can take a dropped file, in registration order.
 *
 * An array of pairs rather than a `Map`, because the tie-break below wants to compare
 * candidates and an insertion-ordered list is the honest shape for that. There are never
 * more than a handful: the panes on screen, and the composer.
 */
const targets: Array<{ element: Element; onDrop: FileDropHandler }> = [];

/** The element currently wearing the hover mark, so it can be taken off exactly once. */
let marked: Element | null = null;

/**
 * The attribute that says "a drop here will land on this element".
 *
 * Written to the DOM rather than held in React state, and that is the codebase's rule
 * rather than a shortcut: this changes on every frame of a drag, and a store write per
 * frame would re-render the workspace for the length of the gesture. `base.css` draws it.
 */
const MARK = "data-file-drop";

/**
 * Offer this element as a destination for dropped files, until the returned handle runs.
 *
 * The element is held by reference, so a component that unmounts must release it — a
 * detached element still has a bounding box of zeros, which would never match a point,
 * but it would also never be collected.
 */
export function registerFileDropTarget(element: Element, onDrop: FileDropHandler): () => void {
  targets.push({ element, onDrop });
  return () => {
    const at = targets.findIndex((target) => target.element === element);
    if (at !== -1) targets.splice(at, 1);
    if (marked === element) {
      element.removeAttribute(MARK);
      marked = null;
    }
  };
}

/**
 * The registered target under a point, in CSS pixels, or null.
 *
 * **Smallest wins.** Two registered elements can contain one point — the composer sits
 * inside a panel, and a future target may nest inside a pane — and the innermost is the
 * one the user is pointing at. Area is the tie-break rather than registration order,
 * because registration order is mount order and mount order is not a claim about layout.
 *
 * `elementFromPoint` is consulted only as a veto and only where it exists. It is the
 * right answer to "what is actually on top", which rect containment cannot see: an open
 * overlay covering a pane would otherwise let a drop reach the pane behind it. jsdom does
 * not implement it — it throws rather than returning null — so its absence has to mean
 * "no opinion" instead of "nothing there".
 */
export function fileDropTargetAt(x: number, y: number): Element | null {
  let best: { element: Element; area: number; onDrop: FileDropHandler } | null = null;
  for (const target of targets) {
    const box = target.element.getBoundingClientRect();
    if (x < box.left || x >= box.right || y < box.top || y >= box.bottom) continue;
    const area = box.width * box.height;
    if (best === null || area < best.area) best = { element: target.element, area, onDrop: target.onDrop };
  }
  if (best === null) return null;

  const topmost = topElementAt(x, y);
  // A veto, not a requirement: `null` means nothing was on top *or* nobody could say.
  if (topmost && !best.element.contains(topmost) && best.element !== topmost) return null;
  return best.element;
}

/** What is visually on top at a point, or null where the engine will not say. */
function topElementAt(x: number, y: number): Element | null {
  const from = document.elementFromPoint;
  if (typeof from !== "function") return null;
  try {
    return from.call(document, x, y);
  } catch {
    return null;
  }
}

/**
 * Mark the target under the pointer and unmark whatever was marked before.
 *
 * Idempotent per frame: a drag sitting still re-reports the same element, and touching
 * the attribute again would be a style invalidation for no change.
 */
export function previewFileDropAt(x: number, y: number): Element | null {
  const next = fileDropTargetAt(x, y);
  if (next === marked) return next;
  marked?.removeAttribute(MARK);
  next?.setAttribute(MARK, "");
  marked = next;
  return next;
}

/** Take the hover mark off, however the drag ended. */
export function clearFileDropPreview(): void {
  marked?.removeAttribute(MARK);
  marked = null;
}

/**
 * Hand `paths` to whatever is registered under the point. Returns whether anything took
 * them.
 *
 * The mark comes off first and unconditionally, because every way a drag can end arrives
 * here or at [`clearFileDropPreview`], and a border left drawn on a pane is a pane that
 * looks like it is still waiting for something.
 */
export function dropFilesAt(paths: string[], x: number, y: number): boolean {
  clearFileDropPreview();
  if (paths.length === 0) return false;
  const element = fileDropTargetAt(x, y);
  if (!element) return false;
  const target = targets.find((candidate) => candidate.element === element);
  if (!target) return false;
  target.onDrop(paths);
  return true;
}

/**
 * Cancel the webview's own handling of a drag, for the lifetime of the returned handle.
 *
 * Installed before the app mounts, for the same reason `main.tsx` installs its error
 * handlers there: it protects against a failure that would leave nothing on screen to
 * recover from, so it must not depend on React having mounted.
 *
 * Idle while `dragDropEnabled` is true — the OS handler takes every drag before the page
 * sees one — and kept anyway. See the module comment: it is what makes that setting safe
 * to change back.
 *
 * Returns its own removal, which is what makes it testable, and what a test that installs
 * one must call: a listener left on a shared `window` outlives the case it was written
 * for.
 */
export function installDropGuard(target: EventTarget = window): () => void {
  const cancel = (event: Event) => {
    if (isPlainTextEdit(event as DragEvent)) return;
    event.preventDefault();
  };

  // `drop` is where the navigation would happen; the other two are what make this window
  // a drop target at all, which is a precondition for `drop` ever being delivered here.
  const events = ["dragenter", "dragover", "drop"] as const;
  for (const name of events) {
    target.addEventListener(name, cancel, { capture: true });
  }
  return () => {
    for (const name of events) {
      target.removeEventListener(name, cancel, { capture: true });
    }
  };
}

/**
 * The one drag the guard lets through: text, being dropped into a text field.
 *
 * A guard that cancels every drag is simpler to describe and gets one thing wrong —
 * dragging a word from one input into another stops working, silently, with no control
 * disabled and nothing said. A drag carrying no location cannot navigate anywhere:
 * WebKit's default for plain text over an editable element is to insert it, and over
 * everything else is to do nothing at all.
 *
 * Narrow on both axes, and each half is load-bearing. A drag with a file or a URL in it
 * is cancelled **wherever** it lands, a text field included, because `text/uri-list` over
 * a textarea is still a location the webview would rather open. And anything at all over
 * the rest of the window is cancelled, because outside a text field there is no behaviour
 * worth keeping.
 */
function isPlainTextEdit(event: DragEvent): boolean {
  if (dragHasFiles(event.dataTransfer)) return false;
  const target = event.target;
  if (!(target instanceof HTMLElement)) return false;
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) return true;
  return target.isContentEditable;
}
