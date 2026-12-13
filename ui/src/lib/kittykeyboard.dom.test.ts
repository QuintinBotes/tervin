/**
 * @vitest-environment jsdom
 *
 * The kitty keyboard protocol (#331), at the level of bytes: which keys a program that
 * pushed flags gets as escape codes, and that one which never asked gets what it always got.
 */

import { describe, expect, it } from "vitest";
import { Terminal } from "@xterm/xterm";
import {
  BUILT_FLAGS,
  DISAMBIGUATE,
  REPORT_ALL,
  REPORT_ALTERNATES,
  REPORT_EVENTS,
  REPORT_TEXT,
  attachKittyKeyboard,
  encodeKey,
  type KeyInput,
} from "./kittykeyboard";

/** A key event with every modifier off unless named. */
function key(k: string, code: string, init: Partial<KeyInput> = {}): KeyInput {
  return {
    type: "keydown",
    key: k,
    code,
    location: 0,
    repeat: false,
    shiftKey: false,
    ctrlKey: false,
    altKey: false,
    metaKey: false,
    isComposing: false,
    ...init,
  };
}

const ESC = "\x1b";

/** A spread of keys covering text, chords, functional, keypad, modifier and release. */
const EVERY_KIND: KeyInput[] = [
  key("a", "KeyA"),
  key("A", "KeyA", { shiftKey: true }),
  key("a", "KeyA", { ctrlKey: true }),
  key("å", "KeyA", { altKey: true }),
  key("i", "KeyI", { ctrlKey: true }),
  key("Tab", "Tab"),
  key("Tab", "Tab", { shiftKey: true }),
  key("Enter", "Enter"),
  key("Enter", "Enter", { shiftKey: true }),
  key("Escape", "Escape"),
  key("Backspace", "Backspace", { ctrlKey: true }),
  key("ArrowUp", "ArrowUp", { ctrlKey: true }),
  key("F3", "F3"),
  key("Enter", "NumpadEnter", { location: 3 }),
  key("Shift", "ShiftLeft", { shiftKey: true }),
  key("a", "KeyA", { type: "keyup" }),
  key("c", "KeyC", { metaKey: true }),
];

describe("a program that never asks", () => {
  it("gets xterm's legacy bytes for every key, because nothing is claimed", () => {
    for (const ev of EVERY_KIND) {
      expect(encodeKey(ev, 0, true), `${ev.type} ${ev.key}`).toBeNull();
      expect(encodeKey(ev, 0, false), `${ev.type} ${ev.key}`).toBeNull();
    }
  });
});

describe("disambiguate (flag 1)", () => {
  const f = DISAMBIGUATE;

  it("tells ⌃I from Tab and ⌃[ from Escape", () => {
    expect(encodeKey(key("i", "KeyI", { ctrlKey: true }), f, true)).toBe(`${ESC}[105;5u`);
    expect(encodeKey(key("Tab", "Tab"), f, true)).toBeNull();
    expect(encodeKey(key("[", "BracketLeft", { ctrlKey: true }), f, true)).toBe(`${ESC}[91;5u`);
    expect(encodeKey(key("Escape", "Escape"), f, true)).toBe(`${ESC}[27u`);
  });

  it("gives modified Enter, Tab and Backspace their own codes and leaves them bare otherwise", () => {
    expect(encodeKey(key("Enter", "Enter", { shiftKey: true }), f, true)).toBe(`${ESC}[13;2u`);
    expect(encodeKey(key("Enter", "Enter", { ctrlKey: true }), f, true)).toBe(`${ESC}[13;5u`);
    expect(encodeKey(key("Tab", "Tab", { shiftKey: true }), f, true)).toBe(`${ESC}[9;2u`);
    expect(encodeKey(key("Backspace", "Backspace", { altKey: true }), f, true)).toBe(
      `${ESC}[127;3u`,
    );
    // Bare, so `reset` can be typed after a program dies with the flags pushed.
    expect(encodeKey(key("Enter", "Enter"), f, true)).toBeNull();
    expect(encodeKey(key("Backspace", "Backspace"), f, true)).toBeNull();
  });

  it("leaves text, shifted text and the legacy CSI keys to xterm", () => {
    expect(encodeKey(key("a", "KeyA"), f, true)).toBeNull();
    expect(encodeKey(key("A", "KeyA", { shiftKey: true }), f, true)).toBeNull();
    expect(encodeKey(key("ArrowUp", "ArrowUp", { ctrlKey: true }), f, true)).toBeNull();
    expect(encodeKey(key("F1", "F1"), f, true)).toBeNull();
  });

  it("names a Meta chord by the key, not by what Option would have typed", () => {
    expect(encodeKey(key("å", "KeyA", { altKey: true }), f, true)).toBe(`${ESC}[97;3u`);
    expect(encodeKey(key("A", "KeyA", { ctrlKey: true, shiftKey: true }), f, true)).toBe(
      `${ESC}[97;6u`,
    );
  });

  it("lets an Option that is not Meta type its character", () => {
    expect(encodeKey(key("å", "KeyA", { altKey: true }), f, false)).toBeNull();
  });

  it("reports the keypad's Enter as its own key", () => {
    expect(encodeKey(key("Enter", "NumpadEnter", { location: 3 }), f, true)).toBe(
      `${ESC}[57414u`,
    );
  });

  it("never claims ⌘, which is Tervin's and the system's", () => {
    expect(encodeKey(key("c", "KeyC", { metaKey: true }), BUILT_FLAGS, true)).toBeNull();
  });

  it("leaves the IME alone", () => {
    expect(encodeKey(key("a", "KeyA", { ctrlKey: true, isComposing: true }), f, true)).toBeNull();
    expect(encodeKey(key("Dead", "KeyE", { altKey: true }), f, false)).toBeNull();
  });
});

describe("report event types (flag 2)", () => {
  const f = DISAMBIGUATE | REPORT_EVENTS;

  it("reports release and repeat", () => {
    expect(encodeKey(key("a", "KeyA", { type: "keyup" }), f, true)).toBe(`${ESC}[97;1:3u`);
    expect(encodeKey(key("a", "KeyA", { ctrlKey: true, repeat: true }), f, true)).toBe(
      `${ESC}[97;5:2u`,
    );
    expect(encodeKey(key("ArrowUp", "ArrowUp", { type: "keyup" }), f, true)).toBe(
      `${ESC}[1;1:3A`,
    );
    expect(encodeKey(key("ArrowUp", "ArrowUp", { repeat: true }), f, true)).toBe(
      `${ESC}[1;1:2A`,
    );
  });

  it("does not report Enter's release unless every key is reported", () => {
    expect(encodeKey(key("Enter", "Enter", { type: "keyup" }), f, true)).toBeNull();
    expect(
      encodeKey(key("Enter", "Enter", { type: "keyup" }), f | REPORT_ALL, true),
    ).toBe(`${ESC}[13;1:3u`);
  });

  it("reports nothing on release without the flag", () => {
    expect(encodeKey(key("a", "KeyA", { type: "keyup" }), DISAMBIGUATE, true)).toBeNull();
  });
});

describe("report all keys (flag 8), alternates (flag 4) and text (flag 16)", () => {
  it("encodes text keys, Enter and the modifiers themselves", () => {
    const f = REPORT_ALL;
    expect(encodeKey(key("a", "KeyA"), f, true)).toBe(`${ESC}[97u`);
    expect(encodeKey(key("A", "KeyA", { shiftKey: true }), f, true)).toBe(`${ESC}[97;2u`);
    expect(encodeKey(key("Enter", "Enter"), f, true)).toBe(`${ESC}[13u`);
    expect(encodeKey(key("ArrowUp", "ArrowUp"), f, true)).toBe(`${ESC}[A`);
    expect(encodeKey(key("ArrowUp", "ArrowUp", { shiftKey: true }), f, true)).toBe(
      `${ESC}[1;2A`,
    );
    expect(encodeKey(key("F5", "F5"), f, true)).toBe(`${ESC}[15~`);
    expect(encodeKey(key("Shift", "ShiftLeft", { shiftKey: true }), f, true)).toBe(
      `${ESC}[57441;2u`,
    );
    expect(encodeKey(key("1", "Numpad1", { location: 3 }), f, true)).toBe(`${ESC}[57400u`);
  });

  it("adds the shifted key and the US-layout key", () => {
    const f = REPORT_ALL | REPORT_ALTERNATES;
    expect(encodeKey(key("A", "KeyA", { shiftKey: true }), f, true)).toBe(`${ESC}[97:65;2u`);
    expect(encodeKey(key("!", "Digit1", { shiftKey: true }), f, true)).toBe(`${ESC}[49:33;2u`);
    // A Cyrillic layout: the key is `ф`, and on a US layout it is `a`.
    expect(encodeKey(key("ф", "KeyA"), f, true)).toBe(`${ESC}[1092::97u`);
  });

  it("adds the text a key types", () => {
    const f = REPORT_ALL | REPORT_TEXT;
    expect(encodeKey(key("a", "KeyA"), f, true)).toBe(`${ESC}[97;;97u`);
    expect(encodeKey(key("A", "KeyA", { shiftKey: true }), f, true)).toBe(`${ESC}[97;2;65u`);
    expect(encodeKey(key("a", "KeyA", { ctrlKey: true }), f, true)).toBe(`${ESC}[97;5u`);
    // Option that is not Meta types `å`, and that is the key and its text.
    expect(encodeKey(key("å", "KeyA", { altKey: true }), f, false)).toBe(`${ESC}[229;;229u`);
  });
});

describe("the flags a program pushes, pops, sets and asks for", () => {
  function terminal() {
    const term = new Terminal({ allowProposedApi: true });
    const sent: string[] = [];
    term.onData((d) => sent.push(d));
    const { flags } = attachKittyKeyboard(term);
    const write = (data: string) => new Promise<void>((done) => term.write(data, done));
    return { term, flags, sent, write };
  }

  it("pushes and pops a stack, and answers a query with the flags in force", async () => {
    const { flags, sent, write } = terminal();
    await write(`${ESC}[?u`);
    await write(`${ESC}[>1u${ESC}[>11u`);
    expect(flags.current).toBe(11);
    await write(`${ESC}[?u`);
    await write(`${ESC}[<u`);
    expect(flags.current).toBe(1);
    await write(`${ESC}[<5u`);
    expect(flags.current).toBe(0);
    expect(sent).toEqual([`${ESC}[?0u`, `${ESC}[?11u`]);
  });

  it("sets, adds and removes bits, and never claims a flag it does not build", async () => {
    const { flags, write } = terminal();
    await write(`${ESC}[=1u`);
    expect(flags.current).toBe(1);
    await write(`${ESC}[=8;2u`);
    expect(flags.current).toBe(9);
    await write(`${ESC}[=1;3u`);
    expect(flags.current).toBe(8);
    await write(`${ESC}[>255u`);
    expect(flags.current).toBe(BUILT_FLAGS);
  });

  it("keeps the alternate screen's stack apart from the main one's", async () => {
    const { flags, write } = terminal();
    await write(`${ESC}[>1u`);
    await write(`${ESC}[?1049h`);
    expect(flags.current).toBe(0);
    await write(`${ESC}[>31u`);
    expect(flags.current).toBe(31);
    await write(`${ESC}[?1049l`);
    expect(flags.current).toBe(1);
  });

  it("forgets every flag on a full reset", async () => {
    const { flags, write } = terminal();
    await write(`${ESC}[>1u`);
    await write(`${ESC}c`);
    expect(flags.current).toBe(0);
  });

  it("leaves a plain `CSI u` to xterm, which restores the cursor with it", async () => {
    const { term, flags, write } = terminal();
    await write(`ab${ESC}[s`);
    await write(`cd${ESC}[u`);
    expect(term.buffer.active.cursorX).toBe(2);
    expect(flags.current).toBe(0);
  });
});
