/**
 * @vitest-environment jsdom
 *
 * What happens to a file dragged into the window: the guard that stops the webview
 * opening it, and the routing that decides which element takes the path.
 *
 * ## The measurement that shaped this module, recorded rather than remembered
 *
 * The first version read the path off the page's `DataTransfer`. A real Finder drag into
 * a running build produced this, and it is the whole reason the paths now come from the
 * operating system instead:
 *
 * ```text
 * types: Files
 * files: Employment_Agreement.pdf
 * text/uri-list: (empty)
 * public.file-url: (empty)
 * text/plain: (empty)
 * ```
 *
 * A name and no location. There is nothing to parse, so there are no parsing tests here
 * any more — they asserted the behaviour of a payload WebKit does not send.
 *
 * ## What these tests cannot claim, said plainly
 *
 * jsdom has no navigation, so nothing here observes WebKit actually declining to open a
 * dropped file. What is asserted is the one thing that decides whether it does — that the
 * event leaves the window `defaultPrevented` under every arrangement of in-page handlers
 * that could take that away. That the cancelled default is then honoured was checked by
 * hand with a real drag, and no automated test covers it: a real drag is a pasteboard and
 * a window server, and WebDriver's actions cannot synthesise one.
 *
 * jsdom also implements no `DragEvent`, so these use a `MouseEvent` named `drop` with a
 * `dataTransfer` defined onto it — the same substitution `app.tabreorder.dom.test.tsx`
 * makes, and what React's own drag plugin reads anyway. And it implements no
 * `elementFromPoint` at all, which is why the routing below is rect containment with that
 * call as an optional veto: a design decision this file is the reason for.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  clearFileDropPreview,
  dragHasFiles,
  dropFilesAt,
  fileDropTargetAt,
  installDropGuard,
  previewFileDropAt,
  registerFileDropTarget,
  shellLineForPaths,
  shellQuote,
} from "./filedrop";

/**
 * A drag event carrying the flavours a real one would.
 *
 * `cancelable` is not decoration: `preventDefault` on an uncancelable event is a no-op
 * that sets nothing, so every assertion about the guard would pass against a guard that
 * did nothing at all.
 */
function drag(type: string, types: string[]): Event {
  const event = new MouseEvent(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, "dataTransfer", {
    configurable: true,
    value: { types, files: [], dropEffect: "none", getData: () => "" },
  });
  return event;
}

/** A drag of one file, as the `Files` marker every engine sets. */
function fileDrag(type: string): Event {
  return drag(type, ["Files"]);
}

describe("the guard on the window", () => {
  let release: (() => void) | null = null;

  beforeEach(() => {
    release = installDropGuard(window);
  });

  afterEach(() => {
    release?.();
    release = null;
    document.body.innerHTML = "";
  });

  it("a_dropped_file_that_no_element_claims_is_cancelled_rather_than_opened", () => {
    const event = fileDrag("drop");
    document.body.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("a_handler_that_stops_propagation_cannot_take_the_cancellation_away", () => {
    // The reason the listeners are in the capture phase. A bubble-phase guard is reached
    // only if nothing on the way up stopped the event, and a component that grew such a
    // handler would restore the navigation silently, from a file that never mentions
    // drops.
    const child = document.createElement("div");
    document.body.append(child);
    child.addEventListener("drop", (event) => event.stopPropagation());

    const event = fileDrag("drop");
    child.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("an_element_that_wants_the_drop_still_receives_it", () => {
    // The guard cancels the default and nothing else. If it stopped propagation, nothing
    // downstream could ever handle a drop.
    const child = document.createElement("div");
    document.body.append(child);
    const seen = vi.fn();
    child.addEventListener("drop", seen);

    child.dispatchEvent(fileDrag("drop"));
    expect(seen).toHaveBeenCalledTimes(1);
  });

  it("a_dragged_web_link_is_cancelled_too_because_it_navigates_just_as_far", () => {
    const event = drag("drop", ["text/uri-list"]);
    document.body.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("text_dragged_into_a_text_field_is_left_to_the_field", () => {
    // The single exemption. A drag with no location in it cannot navigate anywhere, and
    // cancelling it would remove an ordinary edit with nothing said.
    const field = document.createElement("textarea");
    document.body.append(field);

    const event = drag("drop", ["text/plain"]);
    field.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });

  it("a_file_dragged_onto_a_text_field_is_cancelled_like_anywhere_else", () => {
    // The exemption is about the payload as much as the target.
    const field = document.createElement("textarea");
    document.body.append(field);

    const event = fileDrag("drop");
    field.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  it("releasing_the_guard_leaves_no_listener_on_the_window", () => {
    release?.();
    release = null;

    const event = fileDrag("drop");
    document.body.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
  });
});

describe("what a drag says it is carrying", () => {
  it("a_file_drag_is_recognised_by_the_marker_every_engine_sets", () => {
    expect(dragHasFiles({ types: ["Files"] } as unknown as DataTransfer)).toBe(true);
  });

  it("a_drag_of_plain_text_is_not_a_file_drag", () => {
    // Load-bearing rather than pedantic: this is what keeps the guard's exemption from
    // swallowing every ordinary text edit.
    expect(dragHasFiles({ types: ["text/plain"] } as unknown as DataTransfer)).toBe(false);
  });

  it("nothing_at_all_is_not_a_file_drag", () => {
    expect(dragHasFiles(null)).toBe(false);
  });
});

/** Give an element a box, since jsdom measures everything as zero. */
function boxed(element: Element, left: number, top: number, width: number, height: number): void {
  element.getBoundingClientRect = () =>
    ({
      x: left,
      y: top,
      left,
      top,
      width,
      height,
      right: left + width,
      bottom: top + height,
      toJSON: () => ({}),
    }) as DOMRect;
}

describe("which element a dropped file lands on", () => {
  const released: Array<() => void> = [];

  afterEach(() => {
    for (const release of released.splice(0)) release();
    clearFileDropPreview();
    document.body.innerHTML = "";
  });

  /** A registered target with a box, released when the test ends. */
  function target(left: number, top: number, width: number, height: number) {
    const element = document.createElement("div");
    document.body.append(element);
    boxed(element, left, top, width, height);
    const onDrop = vi.fn();
    released.push(registerFileDropTarget(element, onDrop));
    return { element, onDrop };
  }

  it("a_point_inside_a_pane_finds_that_pane", () => {
    const pane = target(0, 0, 100, 100);
    expect(fileDropTargetAt(50, 50)).toBe(pane.element);
  });

  it("a_point_outside_every_target_finds_nothing_rather_than_the_nearest", () => {
    target(0, 0, 100, 100);
    expect(fileDropTargetAt(500, 500)).toBe(null);
  });

  it("the_right_edge_belongs_to_the_next_pane_rather_than_to_both", () => {
    // Half-open on both axes, so two panes sharing an edge cannot both claim the column
    // of pixels between them.
    const left = target(0, 0, 100, 100);
    const right = target(100, 0, 100, 100);
    expect(fileDropTargetAt(99, 50)).toBe(left.element);
    expect(fileDropTargetAt(100, 50)).toBe(right.element);
  });

  it("the_innermost_target_wins_when_one_sits_inside_another", () => {
    // The composer sits inside a panel. Registration order is mount order, which is not
    // a claim about layout, so the smaller box is what decides.
    target(0, 0, 400, 400);
    const composer = target(100, 300, 200, 40);
    expect(fileDropTargetAt(150, 310)).toBe(composer.element);
  });

  it("a_target_that_unregisters_stops_taking_drops", () => {
    const pane = target(0, 0, 100, 100);
    released.splice(0).forEach((release) => release());
    expect(fileDropTargetAt(50, 50)).toBe(null);
    expect(pane.onDrop).not.toHaveBeenCalled();
  });
});

describe("marking the pane a drop would land on", () => {
  const released: Array<() => void> = [];

  afterEach(() => {
    for (const release of released.splice(0)) release();
    clearFileDropPreview();
    document.body.innerHTML = "";
  });

  function target(left: number, top: number, width: number, height: number) {
    const element = document.createElement("div");
    document.body.append(element);
    boxed(element, left, top, width, height);
    const onDrop = vi.fn();
    released.push(registerFileDropTarget(element, onDrop));
    return { element, onDrop };
  }

  it("the_pane_under_the_pointer_is_the_one_that_is_marked", () => {
    const pane = target(0, 0, 100, 100);
    previewFileDropAt(50, 50);
    expect(pane.element.hasAttribute("data-file-drop")).toBe(true);
  });

  it("moving_to_a_second_pane_takes_the_mark_off_the_first", () => {
    // Two panes wearing the ring at once would say a drop lands in both.
    const first = target(0, 0, 100, 100);
    const second = target(100, 0, 100, 100);
    previewFileDropAt(50, 50);
    previewFileDropAt(150, 50);
    expect(first.element.hasAttribute("data-file-drop")).toBe(false);
    expect(second.element.hasAttribute("data-file-drop")).toBe(true);
  });

  it("a_drag_leaving_the_window_takes_the_mark_with_it", () => {
    // Every way a drag can end has to reach this, or a pane is left drawn as though it
    // were still waiting for something.
    const pane = target(0, 0, 100, 100);
    previewFileDropAt(50, 50);
    clearFileDropPreview();
    expect(pane.element.hasAttribute("data-file-drop")).toBe(false);
  });

  it("a_target_that_unmounts_while_marked_does_not_keep_the_mark", () => {
    const pane = target(0, 0, 100, 100);
    previewFileDropAt(50, 50);
    released.splice(0).forEach((release) => release());
    expect(pane.element.hasAttribute("data-file-drop")).toBe(false);
  });

  it("dropping_clears_the_mark_whether_or_not_anything_took_the_paths", () => {
    const pane = target(0, 0, 100, 100);
    previewFileDropAt(50, 50);
    dropFilesAt(["/Users/q/a.md"], 500, 500);
    expect(pane.element.hasAttribute("data-file-drop")).toBe(false);
  });
});

describe("handing the paths over", () => {
  const released: Array<() => void> = [];

  afterEach(() => {
    for (const release of released.splice(0)) release();
    clearFileDropPreview();
    document.body.innerHTML = "";
  });

  function target(left: number, top: number, width: number, height: number) {
    const element = document.createElement("div");
    document.body.append(element);
    boxed(element, left, top, width, height);
    const onDrop = vi.fn();
    released.push(registerFileDropTarget(element, onDrop));
    return { element, onDrop };
  }

  it("the_pane_under_the_pointer_is_given_every_path_that_was_dropped", () => {
    const pane = target(0, 0, 100, 100);
    expect(dropFilesAt(["/Users/q/a.md", "/Users/q/b.md"], 50, 50)).toBe(true);
    expect(pane.onDrop).toHaveBeenCalledWith(["/Users/q/a.md", "/Users/q/b.md"]);
  });

  it("a_drop_on_nothing_reaches_no_handler_and_says_so", () => {
    const pane = target(0, 0, 100, 100);
    expect(dropFilesAt(["/Users/q/a.md"], 500, 500)).toBe(false);
    expect(pane.onDrop).not.toHaveBeenCalled();
  });

  it("a_drop_carrying_no_paths_is_not_an_empty_command_line", () => {
    // The OS sends a drop with no paths for a drag that was never a file. Passing it on
    // would write a trailing space into somebody's prompt for no reason.
    const pane = target(0, 0, 100, 100);
    expect(dropFilesAt([], 50, 50)).toBe(false);
    expect(pane.onDrop).not.toHaveBeenCalled();
  });

  it("only_the_target_under_the_pointer_is_given_them", () => {
    const first = target(0, 0, 100, 100);
    const second = target(100, 0, 100, 100);
    dropFilesAt(["/Users/q/a.md"], 150, 50);
    expect(first.onDrop).not.toHaveBeenCalled();
    expect(second.onDrop).toHaveBeenCalledTimes(1);
  });
});

describe("writing a path a shell reads back as one argument", () => {
  it("an_ordinary_path_is_left_unquoted", () => {
    expect(shellQuote("/Users/q/notes.md")).toBe("/Users/q/notes.md");
  });

  it("a_path_with_a_space_survives_as_one_argument", () => {
    expect(shellQuote("/Users/q/My Notes.md")).toBe("'/Users/q/My Notes.md'");
  });

  it("a_quote_in_a_filename_survives", () => {
    expect(shellQuote("/Users/q/it's.md")).toBe(`'/Users/q/it'\\''s.md'`);
  });

  it("a_dollar_sign_is_not_left_for_the_shell_to_expand", () => {
    expect(shellQuote("/Users/q/$HOME.md")).toBe("'/Users/q/$HOME.md'");
  });

  it("two_files_are_two_arguments_on_one_line_and_no_line_ending", () => {
    // No line ending anywhere in this module: what makes a drop safe is reading the line
    // at your prompt before pressing Return, which is the rule every picker in this
    // product already follows.
    const line = shellLineForPaths(["/Users/q/a.md", "/Users/q/My Notes.md"]);
    expect(line).toBe("/Users/q/a.md '/Users/q/My Notes.md'");
    expect(line).not.toContain("\n");
    expect(line).not.toContain("\r");
  });
});
