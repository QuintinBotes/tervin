/**
 * The chord translation the global hotkey crosses a language boundary on.
 *
 * A chord recorded here becomes an accelerator, is stored by the host, and is parsed by
 * `global-hotkey` when it is registered. Nothing in this file can see that parser —
 * `crates/tervin-app/tests/global_hotkey.rs` reads the key table out of `keymap.ts` and
 * puts every accelerator it can produce through the real one. What is checked here is
 * the half that lives in TypeScript: that the translation is total in both directions
 * for the chords the recorder can actually produce, and that it answers null rather than
 * guessing for the ones it cannot.
 */

import { describe, expect, it, vi } from "vitest";
import {
  chordFromAccelerator,
  chordFromEvent,
  parseChord,
  refusedAsGlobalHotkey,
  sameChord,
  toAccelerator,
} from "./keymap";

/** The tests assume macOS, where `mod` is Command and Control is its own modifier. */
function onApple() {
  vi.stubGlobal("navigator", { platform: "MacIntel" });
}

/** A KeyboardEvent-shaped object, as `chordFromEvent` reads one. */
function press(
  code: string,
  mods: { meta?: boolean; ctrl?: boolean; shift?: boolean; alt?: boolean } = {},
): KeyboardEvent {
  return {
    key: "Unused",
    code,
    metaKey: mods.meta ?? false,
    ctrlKey: mods.ctrl ?? false,
    shiftKey: mods.shift ?? false,
    altKey: mods.alt ?? false,
  } as KeyboardEvent;
}

/** Every combination of the four modifier flags, as `chordFromEvent` would write them. */
const MODIFIER_SETS: { meta?: boolean; ctrl?: boolean; shift?: boolean; alt?: boolean }[] = [];
for (const meta of [false, true]) {
  for (const ctrl of [false, true]) {
    for (const alt of [false, true]) {
      for (const shift of [false, true]) {
        MODIFIER_SETS.push({ meta, ctrl, alt, shift });
      }
    }
  }
}

/**
 * One physical key of every kind the recorder can name.
 *
 * A `code` from each branch of `chordFromEvent`'s key resolution — the derived letter,
 * digit and function-key forms, and one entry from each shape in the named table,
 * including the two that do not survive a naive inversion: `Space`, whose chord spelling
 * is not the character it produces, and `ArrowUp`, which `parseChord` normalises.
 */
const CODES = [
  "KeyT",
  "Digit1",
  "F5",
  "Escape",
  "Enter",
  "Tab",
  "Space",
  "Backspace",
  "Delete",
  "Home",
  "PageDown",
  "ArrowUp",
  "ArrowLeft",
  "Minus",
  "Equal",
  "BracketLeft",
  "Backslash",
  "Semicolon",
  "Quote",
  "Comma",
  "Period",
  "Slash",
  "Backquote",
];

describe("toAccelerator", () => {
  it("every_chord_the_recorder_produces_round_trips_through_an_accelerator", () => {
    onApple();
    let checked = 0;
    for (const code of CODES) {
      for (const mods of MODIFIER_SETS) {
        const chord = chordFromEvent(press(code, mods));
        expect(chord, `${code} with ${JSON.stringify(mods)} produced no chord`).not.toBeNull();

        const accelerator = toAccelerator(chord!);
        expect(accelerator, `${chord} has no accelerator`).not.toBeNull();

        const back = chordFromAccelerator(accelerator!);
        expect(back, `${accelerator} could not be read back`).not.toBeNull();

        // Compared as chords rather than as strings: `mod+up` and `mod+arrowup` are one
        // chord written two ways, and `parseChord` is what decides that everywhere else.
        const before = parseChord(chord!);
        const after = parseChord(back!);
        expect(before, `${chord} does not parse`).not.toBeNull();
        expect(after, `${back} does not parse`).not.toBeNull();
        expect(
          sameChord(before!, after!),
          `${chord} became ${accelerator} and came back as ${back}`,
        ).toBe(true);
        checked += 1;
      }
    }
    // A loop that stopped generating would pass every assertion inside it.
    expect(checked).toBe(CODES.length * MODIFIER_SETS.length);
  });

  it("writes_the_portable_modifier_so_one_setting_means_command_or_control", () => {
    onApple();
    // `CommandOrControl` and not `Command`: the stored setting has to mean Command on
    // macOS and Control elsewhere, exactly as `mod` does inside Tervin.
    expect(toAccelerator("mod+shift+t")).toBe("CommandOrControl+Shift+KeyT");
    expect(toAccelerator("mod+alt+space")).toBe("CommandOrControl+Alt+Space");
    expect(toAccelerator("mod+ctrl+alt+shift+1")).toBe(
      "CommandOrControl+Control+Alt+Shift+Digit1",
    );
  });

  it("returns_null_for_a_chord_of_modifiers_with_no_key", () => {
    onApple();
    // What a recorder is holding while the user is still pressing. Storing something
    // for it would store a chord that can never fire.
    expect(toAccelerator("mod+shift")).toBeNull();
    expect(toAccelerator("mod")).toBeNull();
    expect(toAccelerator("")).toBeNull();
  });

  it("returns_null_for_a_key_the_operating_system_cannot_be_told_about", () => {
    onApple();
    // Beyond `F1`–`F24`, which is where the host's parser stops. Guessing `F25` would
    // store a chord that is refused out of sight of whoever pressed it.
    expect(toAccelerator("mod+f24")).toBe("CommandOrControl+F24");
    expect(toAccelerator("mod+f25")).toBeNull();
    expect(toAccelerator("mod+dead")).toBeNull();
  });
});

describe("chordFromAccelerator", () => {
  it("reads_the_spellings_a_hand_edited_setting_can_hold", () => {
    onApple();
    // The settings row is a value in a database a user can open. These are the other
    // names the host's own parser accepts for the same chord.
    expect(chordFromAccelerator("CmdOrCtrl+Alt+Space")).toBe("mod+alt+space");
    expect(chordFromAccelerator("cmdorcontrol+alt+space")).toBe("mod+alt+space");
    expect(chordFromAccelerator("Super+KeyT")).toBe("mod+t");
    expect(chordFromAccelerator("Option+F5")).toBe("alt+f5");
  });

  it("refuses_a_stored_value_it_cannot_read_rather_than_guessing", () => {
    onApple();
    expect(chordFromAccelerator("CommandOrControl+Nonsense")).toBeNull();
    // Two keys is not a chord the host would register either.
    expect(chordFromAccelerator("CommandOrControl+KeyT+KeyU")).toBeNull();
    // Modifiers with nothing to modify.
    expect(chordFromAccelerator("CommandOrControl+Shift")).toBeNull();
    expect(chordFromAccelerator("")).toBeNull();
  });
});

describe("refusedAsGlobalHotkey", () => {
  it("refuses_a_chord_with_no_modifier_because_it_would_be_taken_from_every_application", () => {
    onApple();
    const refused = refusedAsGlobalHotkey("t");
    expect(refused).not.toBeNull();
    // The reason is what makes this different from `reservedByTerminal`: the cost is
    // not a key the pane stops receiving, it is a key nothing on the machine receives.
    expect(refused).toContain("every");
    expect(refused).toContain("Add Command, Control, or Option.");

    // Shift is not a modifier for this purpose: ⇧Y is a capital Y.
    expect(refusedAsGlobalHotkey("shift+y")).not.toBeNull();
  });

  it("allows_a_chord_that_carries_a_real_modifier", () => {
    onApple();
    expect(refusedAsGlobalHotkey("mod+alt+space")).toBeNull();
    expect(refusedAsGlobalHotkey("ctrl+`")).toBeNull();
    expect(refusedAsGlobalHotkey("alt+f5")).toBeNull();
  });

  it("names_a_key_it_cannot_translate_rather_than_storing_it", () => {
    onApple();
    const refused = refusedAsGlobalHotkey("mod+f25");
    expect(refused).toContain("cannot name that key");
  });
});
