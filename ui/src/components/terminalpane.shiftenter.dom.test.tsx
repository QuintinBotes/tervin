/**
 * @vitest-environment jsdom
 *
 * ⇧Enter in a terminal pane: a newline, not a submitted line.
 *
 * The claim is about bytes. xterm gives Enter and ⇧Enter the same `\r`, so every
 * program in a pane sees one keystroke where the user pressed two different ones — and
 * in an agent CLI that is a prompt sent halfway through being written. `ESC CR` is what
 * those CLIs read as a newline, what zsh's `self-insert-unmeta` binding turns into a
 * real newline in the line buffer, and what bash's readline ignores. None of the three
 * submits, which is the property that makes sending it unconditionally safe.
 *
 * `newlineWithoutSubmitting` is asserted rather than the handler around it: the handler
 * is three lines of xterm plumbing, and what can actually be got wrong is which
 * keystrokes are claimed. A chord this answers `null` for goes to the program in the
 * pane untouched, which is the invariant every unbound key in Tervin relies on.
 */

import { describe, expect, it } from "vitest";
import { newlineWithoutSubmitting } from "./TerminalPane";

/** A keydown as the DOM delivers it, with every modifier off unless named. */
function keydown(init: Partial<KeyboardEvent> & { key: string }): KeyboardEvent {
  return {
    type: "keydown",
    shiftKey: false,
    metaKey: false,
    ctrlKey: false,
    altKey: false,
    ...init,
  } as KeyboardEvent;
}

describe("⇧Enter", () => {
  it("sends the escape sequence an agent CLI reads as a newline", () => {
    expect(newlineWithoutSubmitting(keydown({ key: "Enter", shiftKey: true }))).toBe("\x1b\r");
  });

  it("leaves plain Enter alone, so a line that submitted still submits", () => {
    // The regression this must never become. Enter is how every command in every pane
    // is run, and a newline here would break the terminal rather than fix the agent.
    expect(newlineWithoutSubmitting(keydown({ key: "Enter" }))).toBeNull();
  });

  it("declines the chords that already mean something else", () => {
    // ⌘⇧Enter is `pane.zoom` and is resolved before a keystroke reaches the terminal at
    // all; ⌃Return and ⌥Return are sequences a program may be listening for, and
    // claiming them would be Tervin deciding what they mean inside vim.
    for (const modifier of ["metaKey", "ctrlKey", "altKey"] as const) {
      expect(
        newlineWithoutSubmitting(keydown({ key: "Enter", shiftKey: true, [modifier]: true })),
      ).toBeNull();
    }
  });

  it("claims nothing that is not a Return being pressed", () => {
    // keyup as well as keydown: xterm offers the handler both, and answering the second
    // half of one press would send the sequence twice.
    expect(newlineWithoutSubmitting(keydown({ key: "a", shiftKey: true }))).toBeNull();
    expect(
      newlineWithoutSubmitting(keydown({ key: "Enter", shiftKey: true, type: "keyup" })),
    ).toBeNull();
  });
});
