import { describe, expect, it, vi } from "vitest";
import {
  ACTION_STATUS,
  DEFAULT_BINDINGS,
  Keymap,
  chordFromEvent,
  formatChord,
  matchesChord,
  mergeBindings,
  parseChord,
  reservedByTerminal,
  type KeyBinding,
} from "./keymap";

/** Build a KeyboardEvent-shaped object without needing a DOM. */
function key(
  k: string,
  mods: { meta?: boolean; ctrl?: boolean; shift?: boolean; alt?: boolean; code?: string } = {},
): KeyboardEvent {
  return {
    key: k,
    code: mods.code ?? `Key${k.toUpperCase()}`,
    metaKey: mods.meta ?? false,
    ctrlKey: mods.ctrl ?? false,
    shiftKey: mods.shift ?? false,
    altKey: mods.alt ?? false,
  } as KeyboardEvent;
}

/** The tests assume macOS, where `mod` is Command. */
function onApple() {
  vi.stubGlobal("navigator", { platform: "MacIntel" });
}

describe("parseChord", () => {
  it("parses modifiers and a key", () => {
    expect(parseChord("mod+shift+p")).toEqual({
      key: "p",
      mod: true,
      shift: true,
      alt: false,
      ctrl: false,
    });
  });

  it("normalises aliases so one binding covers every spelling", () => {
    expect(parseChord("esc")!.key).toBe("escape");
    expect(parseChord("Escape")!.key).toBe("escape");
    expect(parseChord("return")!.key).toBe("enter");
    expect(parseChord("mod+up")!.key).toBe("arrowup");
  });

  it("accepts cmd and option as aliases", () => {
    expect(parseChord("cmd+k")!.mod).toBe(true);
    expect(parseChord("option+x")!.alt).toBe(true);
  });

  it("rejects a chord that is only modifiers", () => {
    // It could never fire, and would otherwise swallow every modifier press.
    expect(parseChord("mod+shift")).toBeNull();
    expect(parseChord("mod")).toBeNull();
  });

  it("rejects empty input rather than throwing", () => {
    expect(parseChord("")).toBeNull();
    expect(parseChord("   ")).toBeNull();
  });
});

describe("matchesChord", () => {
  it("matches an exact chord", () => {
    onApple();
    const chord = parseChord("mod+k")!;
    expect(matchesChord(key("k", { meta: true }), chord)).toBe(true);
  });

  it("does not match when an extra modifier is held", () => {
    // ⇧⌘K must not fire a ⌘K binding.
    onApple();
    const chord = parseChord("mod+k")!;
    expect(matchesChord(key("k", { meta: true, shift: true }), chord)).toBe(false);
  });

  it("does not match when a required modifier is missing", () => {
    onApple();
    const chord = parseChord("mod+k")!;
    expect(matchesChord(key("k"), chord)).toBe(false);
  });

  it("matches punctuation keys via the physical code", () => {
    // On layouts where `=` requires shift, `event.key` is not `=`.
    onApple();
    const chord = parseChord("mod+=")!;
    expect(matchesChord(key("+", { meta: true, code: "Equal" }), chord)).toBe(true);
  });

  it("distinguishes bracket keys", () => {
    onApple();
    expect(
      matchesChord(key("]", { meta: true, code: "BracketRight" }), parseChord("mod+]")!),
    ).toBe(true);
    expect(
      matchesChord(key("[", { meta: true, code: "BracketLeft" }), parseChord("mod+]")!),
    ).toBe(false);
  });

  it("matches the slash key by code, like the rest of the punctuation", () => {
    // `/` is where the reference sheet's chord lives, and it is not where it is
    // printed on every layout — AZERTY puts `:` there and needs shift for `/`.
    onApple();
    const chord = parseChord("mod+/")!;
    expect(matchesChord(key(":", { meta: true, code: "Slash" }), chord)).toBe(true);
    expect(matchesChord(key(":", { meta: true, code: "Semicolon" }), chord)).toBe(false);
  });
});

describe("Keymap", () => {
  it("resolves a global binding", () => {
    onApple();
    const map = new Keymap();
    expect(map.resolve(key("k", { meta: true }), "global")).toBe("palette.open");
  });

  it("lets a context binding shadow a global one", () => {
    // ⌘K clears the terminal when a pane has focus, and opens the palette
    // everywhere else. Both are real bindings; context decides.
    onApple();
    const map = new Keymap();
    expect(map.resolve(key("k", { meta: true }), "terminal")).toBe("terminal.clear");
    expect(map.resolve(key("k", { meta: true }), "composer")).toBe("palette.open");
  });

  it("only applies an overlay binding while an overlay is open", () => {
    // Escape is a real keystroke that terminal programs depend on.
    onApple();
    const map = new Keymap();
    const escape = key("Escape", { code: "Escape" });
    expect(map.resolve(escape, "overlay")).toBe("overlay.close");
    expect(map.resolve(escape, "terminal")).toBeNull();
  });

  it("returns null for an unbound chord", () => {
    onApple();
    expect(new Keymap().resolve(key("q", { meta: true, alt: true }), "global")).toBeNull();
  });

  it("reports an invalid binding instead of failing to load", () => {
    const map = new Keymap([
      { id: "broken", label: "Broken", keys: "mod+", when: "global" },
      { id: "fine", label: "Fine", keys: "mod+j", when: "global" },
    ]);
    expect(map.invalid).toHaveLength(1);
    expect(map.invalid[0]!.binding.id).toBe("broken");
    // The valid binding still works.
    expect(map.all().map((b) => b.id)).toEqual(["fine"]);
  });

  it("detects conflicting bindings in the same context", () => {
    const map = new Keymap([
      { id: "a", label: "A", keys: "mod+j", when: "global" },
      { id: "b", label: "B", keys: "mod+j", when: "global" },
    ]);
    const conflicts = map.conflicts();
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]!.ids).toEqual(["a", "b"]);
  });

  it("does not report the same chord in different contexts as a conflict", () => {
    // That is the shadowing mechanism, not a mistake.
    const map = new Keymap([
      { id: "a", label: "A", keys: "mod+k", when: "global" },
      { id: "b", label: "B", keys: "mod+k", when: "terminal" },
    ]);
    expect(map.conflicts()).toHaveLength(0);
  });

  it("ships defaults with no accidental conflicts", () => {
    expect(new Keymap().conflicts()).toEqual([]);
  });

  it("keeps closing a pane and closing its tab on different chords", () => {
    // ⌘W closes one pane, and a single-pane tab goes with it because a tab with no
    // panes is not a tab. ⇧⌘W closes the tab itself, panes and all. Two chords rather
    // than one: a second global ⌘W would be a conflict the resolver settles by list
    // order, which a user cannot see, and the destructive one should not be the chord
    // already in everyone's fingers for the smaller thing.
    onApple();
    const map = new Keymap();
    expect(map.keysFor("pane.close")).toBe("⌘W");
    expect(map.keysFor("tab.close")).toBe("⇧⌘W");
    expect(map.conflicts()).toEqual([]);
  });

  it("moves a tab on the option arrows and leaves the bare ones to the shell", () => {
    // ⌘← and ⌘→ are line-start and line-end in every readline shell, which is why the
    // move chords carry ⌥: taking the bare pair would break the two keys most used
    // inside a command being edited, and the resolver would swallow them silently.
    onApple();
    const map = new Keymap();
    expect(map.keysFor("tab.move.prev")).toBe("⌥⌘←");
    expect(map.keysFor("tab.move.next")).toBe("⌥⌘→");

    const bare = key("ArrowLeft", { meta: true, code: "ArrowLeft" });
    expect(map.resolve(bare, "terminal")).toBeNull();
    expect(map.resolve(bare, "global")).toBeNull();

    expect(
      map.resolve(key("ArrowRight", { meta: true, alt: true, code: "ArrowRight" }), "terminal"),
    ).toBe("tab.move.next");
    // ⌥ is used by nothing else, so this is the claim that adding it took nothing away.
    expect(map.conflicts()).toEqual([]);
  });

  it("ships defaults that all parse", () => {
    expect(new Keymap().invalid).toEqual([]);
  });

  it("covers every essential action named in the spec", () => {
    // Keyboard-first is not real if an essential action is mouse-only.
    const ids = new Set(DEFAULT_BINDINGS.map((b) => b.id));
    for (const required of [
      "pane.new",
      "pane.split.right",
      "pane.focus.next",
      "pane.zoom",
      "palette.open",
      "search.open",
      // ⌘B. The activity rail's own toggle was listed beside it until the rail was
      // deleted; an id in this list is a promise that the action exists, so it left
      // when the thing it named did.
      "inspector.toggle",
      "block.next",
      "block.prev",
      "agent.profile",
      "agent.approve",
      "agent.stop",
      "agent.mode",
    ]) {
      expect(ids, `missing binding: ${required}`).toContain(required);
    }
  });

  it("exposes the chord for an action so menus can show a hint", () => {
    onApple();
    expect(new Keymap().keysFor("palette.open")).toBe("⌘K");
    expect(new Keymap().keysFor("nope")).toBeNull();
  });

  it("lists a context's bindings without the globals that context has taken", () => {
    // What the hint bar draws, and the reason it asks rather than filtering the table
    // itself: ⌘K in a pane is Clear terminal, and `resolve` agrees below. A list built
    // by hand would carry Command palette on the same chord — an instruction, printed
    // where a user is most likely to trust it, to press a key that does something else.
    onApple();
    const map = new Keymap();
    const inPane = map.activeIn("terminal");
    const ids = inPane.map((b) => b.id);

    expect(ids).toContain("terminal.clear");
    expect(ids).not.toContain("palette.open");
    expect(map.resolve(key("k", { meta: true }), "terminal")).toBe("terminal.clear");

    // The globals that nothing in the pane has taken are still there, which is what
    // makes the absence above a shadow rather than the whole global list being dropped.
    expect(ids).toContain("pane.new");
    // Scoped first, then globals, each in table order: the pane's own four come before
    // anything global, so the bar's truncation cuts the general before the specific.
    const firstGlobal = inPane.findIndex((b) => b.when === "global");
    expect(inPane.slice(0, firstGlobal).every((b) => b.when === "terminal")).toBe(true);
    expect(inPane.slice(firstGlobal).every((b) => b.when === "global")).toBe(true);
  });

  it("does not list a global binding twice in global context", () => {
    // The one context where the scoped list and the fallback list are the same list.
    const map = new Keymap();
    const ids = map.activeIn("global").map((b) => b.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids).toContain("palette.open");
    // And a binding belonging to another context is not offered here.
    expect(ids).not.toContain("overlay.close");
  });
});

describe("formatChord", () => {
  it("renders macOS symbols in the conventional order", () => {
    onApple();
    expect(formatChord("mod+shift+p")).toBe("⇧⌘P");
    expect(formatChord("mod+k")).toBe("⌘K");
    expect(formatChord("escape")).toBe("Esc");
    expect(formatChord("mod+arrowup")).toBe("⌘↑");
  });

  it("renders words on other platforms", () => {
    vi.stubGlobal("navigator", { platform: "Win32" });
    expect(formatChord("mod+shift+p")).toBe("Shift+Ctrl+P");
  });

  it("passes an unparseable chord through unchanged", () => {
    expect(formatChord("mod+")).toBe("mod+");
  });
});

/**
 * The three operations a settings editor needs, named as the claims a user would
 * make about them. They are here, pure and alone, before anything reads or writes
 * an override: the storage and the editor are later slices, and neither can be
 * trusted with a merge nobody has tested.
 */
describe("mergeBindings", () => {
  it("an_override_replaces_only_the_binding_it_names", () => {
    const { bindings } = mergeBindings({ "palette.open": "mod+shift+k" });

    expect(bindings.find((b) => b.id === "palette.open")!.keys).toBe("mod+shift+k");
    // Everything else arrives untouched, label and context included.
    for (const original of DEFAULT_BINDINGS) {
      if (original.id === "palette.open") continue;
      expect(bindings.find((b) => b.id === original.id)).toEqual(original);
    }
    expect(bindings).toHaveLength(DEFAULT_BINDINGS.length);
  });

  it("a_binding_added_to_the_defaults_reaches_a_user_who_customised_something_else", () => {
    // Added to the real table, temporarily, because the claim is about a *later*
    // release: only merging over the defaults as they are at call time can show
    // that a stored override does not freeze a user at the table they customised
    // on. Restored in `finally` so the rest of the file sees the shipped defaults.
    const later: KeyBinding = {
      id: "later.release",
      label: "Added after the user customised something",
      keys: "mod+shift+y",
      when: "global",
    };
    DEFAULT_BINDINGS.push(later);
    try {
      const { bindings } = mergeBindings({ "pane.new": "mod+shift+u" });
      expect(bindings.find((b) => b.id === "later.release")).toEqual(later);
      expect(bindings.find((b) => b.id === "pane.new")!.keys).toBe("mod+shift+u");
    } finally {
      DEFAULT_BINDINGS.pop();
    }
    expect(DEFAULT_BINDINGS.some((b) => b.id === "later.release")).toBe(false);
  });

  it("an_override_for_an_action_that_no_longer_exists_is_reported_rather_than_dropped", () => {
    const { bindings, orphans } = mergeBindings({
      "pane.new": "mod+shift+u",
      "pane.teleport": "mod+shift+q",
    });

    expect(orphans).toEqual(["pane.teleport"]);
    // The orphan is reported, not resurrected: it is not a binding.
    expect(bindings.some((b) => b.id === "pane.teleport")).toBe(false);
    expect(bindings.find((b) => b.id === "pane.new")!.keys).toBe("mod+shift+u");
  });

  it("an_action_overridden_to_null_is_unbound_rather_than_invalid", () => {
    onApple();
    const { bindings } = mergeBindings({ "palette.open": null });
    const map = new Keymap(bindings);

    // Gone from the list, so the chord resolves to nothing and ⌘K reaches the pane
    // it was pressed in — which is what "unbound" has to mean.
    expect(bindings.some((b) => b.id === "palette.open")).toBe(false);
    expect(map.resolve(key("k", { meta: true }), "global")).toBeNull();
    expect(map.keysFor("palette.open")).toBeNull();
    // And it is not reported as a typo, which is the whole reason null exists.
    expect(map.invalid).toEqual([]);
  });

  it("the_defaults_merged_with_no_overrides_are_the_defaults", () => {
    const { bindings, orphans } = mergeBindings({});

    expect(bindings).toEqual(DEFAULT_BINDINGS);
    expect(orphans).toEqual([]);
    expect(new Keymap(bindings).conflicts()).toEqual([]);
    expect(new Keymap(bindings).invalid).toEqual([]);
  });

  it("an_override_that_collides_with_another_binding_is_reported_as_a_conflict", () => {
    // Not refused here: `conflicts()` is what settings shows, and refusing silently
    // inside the merge would hide the collision from the person who caused it.
    const { bindings } = mergeBindings({ "search.open": "mod+k" });
    const conflicts = new Keymap(bindings).conflicts();

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]!.ids.sort()).toEqual(["palette.open", "search.open"]);
  });
});

describe("chordFromEvent", () => {
  it("a_recorded_option_chord_survives_the_round_trip", () => {
    onApple();
    // ⌥⌘T is `pane.detach`, and on macOS the Option layer replaces the character:
    // the event says "†" and only `event.code` says which key was struck. A recorder
    // reading `event.key` could not reproduce this binding at all.
    const press = key("†", { meta: true, alt: true, code: "KeyT" });

    const recorded = chordFromEvent(press);
    expect(recorded).toBe("mod+alt+t");
    expect(parseChord(recorded!)).toEqual({
      key: "t",
      mod: true,
      shift: false,
      alt: true,
      ctrl: false,
    });
    // The round trip is only worth anything if the result fires on the same press.
    expect(matchesChord(press, parseChord(recorded!)!)).toBe(true);
    // And it is character-for-character the chord already shipped for that action.
    expect(DEFAULT_BINDINGS.find((b) => b.id === "pane.detach")!.keys).toBe(recorded);
  });

  it("a_modifier_pressed_on_its_own_records_nothing", () => {
    onApple();
    // Otherwise holding ⌘ to type the chord would store ⌘ as the chord.
    expect(chordFromEvent(key("Meta", { meta: true, code: "MetaLeft" }))).toBeNull();
    expect(chordFromEvent(key("Shift", { shift: true, code: "ShiftLeft" }))).toBeNull();
    expect(chordFromEvent(key("Alt", { alt: true, code: "AltLeft" }))).toBeNull();
    expect(chordFromEvent(key("Control", { ctrl: true, code: "ControlLeft" }))).toBeNull();
  });

  it("a_dead_key_and_an_unnamed_key_record_nothing_rather_than_a_chord_that_cannot_fire", () => {
    onApple();
    expect(chordFromEvent(key("Dead", { alt: true, code: "KeyE" }))).toBeNull();
    // No name for the physical key means no chord `parseChord` would read back.
    expect(chordFromEvent(key("1", { meta: true, code: "Numpad1" }))).toBeNull();
  });

  it("a_recorded_space_is_the_word_space_because_a_chord_is_split_on_plus", () => {
    onApple();
    const recorded = chordFromEvent(key(" ", { meta: true, shift: true, code: "Space" }));

    expect(recorded).toBe("mod+shift+space");
    // A literal space would not survive being joined and split again; `parseChord`
    // maps the word back to the key the event carries.
    expect(parseChord(recorded!)!.key).toBe(" ");
    const press = key(" ", { meta: true, shift: true, code: "Space" });
    expect(matchesChord(press, parseChord(recorded!)!)).toBe(true);
  });

  it("a_recorded_chord_names_control_separately_from_the_primary_modifier", () => {
    onApple();
    // On macOS `mod` is Command, so Control has to be recorded as itself or ⌃⌘K
    // would come back as ⌘K.
    expect(chordFromEvent(key("k", { meta: true, ctrl: true }))).toBe("mod+ctrl+k");
    expect(chordFromEvent(key("k", { ctrl: true }))).toBe("ctrl+k");

    // Elsewhere `mod` *is* Control, and recording both would double-count it.
    vi.stubGlobal("navigator", { platform: "Win32" });
    expect(chordFromEvent(key("k", { ctrl: true }))).toBe("mod+k");
  });

  it("a_recorded_chord_fires_for_every_key_shape_the_defaults_use", () => {
    onApple();
    // Punctuation, digits, arrows and named keys all take a different route through
    // `matchesChord`; a recorder that only worked for letters would look fine.
    const presses: KeyboardEvent[] = [
      key("]", { meta: true, code: "BracketRight" }),
      key("=", { meta: true, code: "Equal" }),
      key(",", { meta: true, code: "Comma" }),
      key("/", { meta: true, code: "Slash" }),
      key("1", { meta: true, code: "Digit1" }),
      key("ArrowRight", { meta: true, alt: true, code: "ArrowRight" }),
      key("Enter", { meta: true, shift: true, code: "Enter" }),
      key("Escape", { code: "Escape" }),
    ];

    for (const press of presses) {
      const recorded = chordFromEvent(press);
      expect(recorded, `${press.code} recorded nothing`).not.toBeNull();
      const chord = parseChord(recorded!);
      expect(chord, `${recorded} did not parse`).not.toBeNull();
      expect(matchesChord(press, chord!), `${recorded} did not match its own press`)
        .toBe(true);
    }
  });
});

describe("reservedByTerminal", () => {
  it("a_chord_with_no_modifier_is_refused_with_the_reason", () => {
    onApple();
    // `resolve` falls back to global bindings inside a pane, so a bare letter bound
    // globally is a letter the shell never receives.
    const bare = reservedByTerminal(parseChord("y")!, "global");

    expect(bare).not.toBeNull();
    expect(bare).toHaveProperty("refused");
    expect((bare as { refused: string }).refused).toBe(
      "A chord with no modifier is ordinary typing, and the terminal would never " +
        "receive the key. Add Command, Control, or Option.",
    );
    // Shift is not a modifier for this purpose: ⇧Y is a capital Y.
    expect(reservedByTerminal(parseChord("shift+y")!, "terminal")).toHaveProperty("refused");
  });

  it("a_refusal_names_the_key_when_the_terminal_has_a_use_for_it", () => {
    onApple();
    const tab = reservedByTerminal(parseChord("tab")!, "terminal") as { refused: string };

    expect(tab.refused).toContain("Tab completes a word in zsh and fish.");
    expect(tab.refused).toContain("Add Command, Control, or Option.");
  });

  it("a_ctrl_chord_is_allowed_and_says_what_it_takes", () => {
    onApple();
    // The spec's constraint is that a user be told what they are taking, not that
    // they be stopped: this returns a warning and not a refusal.
    const ctrlK = reservedByTerminal(parseChord("ctrl+k")!, "terminal");

    expect(ctrlK).toEqual({
      warning:
        "Ctrl-K kills to the end of the line at a shell prompt. " +
        "Binding it here takes that from the terminal.",
    });
    const rest = ["ctrl+a", "ctrl+c", "ctrl+d", "ctrl+e", "ctrl+r", "ctrl+u", "ctrl+w", "ctrl+z"];
    for (const chord of rest) {
      expect(reservedByTerminal(parseChord(chord)!, "global"), chord).toHaveProperty("warning");
    }
    // Command never reaches the tty, so ⌃⌘K takes nothing from the shell.
    expect(reservedByTerminal(parseChord("mod+ctrl+k")!, "terminal")).toBeNull();
  });

  it("an_overlay_or_composer_binding_may_be_a_bare_named_key", () => {
    onApple();
    // Those contexts have the keyboard already. `escape` closing an overlay and the
    // ⇧⇥ bound in a composer are both shipped defaults — what ⇧⇥ then reaches is a
    // separate question, and `ACTION_STATUS` is where it is answered.
    expect(reservedByTerminal(parseChord("escape")!, "overlay")).toBeNull();
    expect(reservedByTerminal(parseChord("shift+tab")!, "composer")).toBeNull();
    // A named key is not a character, whichever scope it is in.
    expect(reservedByTerminal(parseChord("f5")!, "overlay")).toBeNull();
    expect(reservedByTerminal(parseChord("enter")!, "composer")).toBeNull();
  });

  it("a_bare_character_is_refused_in_an_overlay_and_in_a_composer", () => {
    onApple();
    // The exemption was the whole scope, and it was too wide by exactly the thing these
    // scopes are made of. `keyContextFor` answers `overlay` for a keystroke aimed at the
    // palette's own filter as much as for one aimed past it, so a `q` on Close overlay
    // was stored with no note and then shut the palette rather than typing a letter.
    const overlay = reservedByTerminal(parseChord("q")!, "overlay") as { refused: string };
    expect(overlay.refused).toContain("no modifier is ordinary typing");
    expect(overlay.refused).toContain("an overlay is a field with a list under it");
    expect(overlay.refused).toContain("Add Command, Control, or Option.");

    const composer = reservedByTerminal(parseChord("shift+q")!, "composer") as {
      refused: string;
    };
    // Shift is not a modifier for this purpose in any scope: ⇧Q is a capital Q.
    expect(composer.refused).toContain("the composer is a box you type a prompt into");

    // The space bar, which `parseChord` writes as a one-character key and which is the
    // most ordinary typing there is.
    expect(reservedByTerminal(parseChord("space")!, "overlay")).toHaveProperty("refused");
    // And a modifier is still the way to take one: the refusal is about the shape of the
    // chord, not about the scope being closed to letters.
    expect(reservedByTerminal(parseChord("mod+q")!, "overlay")).toBeNull();
  });

  it("no_default_binding_is_one_the_terminal_needs", () => {
    onApple();
    // The rule the editor will enforce, applied to the table it starts from: if a
    // default were refused, either the default or the rule would be wrong.
    for (const binding of DEFAULT_BINDINGS) {
      const chord = parseChord(binding.keys)!;
      expect(reservedByTerminal(chord, binding.when), `${binding.id} (${binding.keys})`)
        .toBeNull();
    }
  });
});

/**
 * The map that stops a list of chords from reading as a list of features.
 *
 * These are the structural claims — that the map and the table describe the same set
 * of actions, and that nothing says "this does nothing" without saying what happens
 * instead. Whether an entry is *true* is not knowable from here: it is a claim about
 * `runAction`, which lives in `App.tsx` and is reached by pressing a key.
 * `app.keybindings.dom.test.tsx` makes that one, by pressing every chord.
 */
describe("ACTION_STATUS", () => {
  it("every_default_binding_has_a_status", () => {
    // The guard that matters when the next binding is added: a row with no entry
    // would be drawn by an editor or a reference sheet with nothing said about it,
    // which is the same silence this map exists to end.
    for (const binding of DEFAULT_BINDINGS) {
      expect(
        ACTION_STATUS[binding.id],
        `${binding.id} is bound to ${binding.keys} and has no entry in ACTION_STATUS`,
      ).toBeDefined();
    }
  });

  it("a_status_for_an_action_that_is_no_longer_bound_is_reported_rather_than_left_behind", () => {
    // The other direction. A stale entry is not harmless: it is the record of a
    // decision about an action nobody can press, and it will be read as current.
    const bound = new Set(DEFAULT_BINDINGS.map((b) => b.id));
    expect(Object.keys(ACTION_STATUS).filter((id) => !bound.has(id))).toEqual([]);
  });

  it("an_action_that_reaches_nothing_carries_the_sentence_a_row_shows_instead_of_a_chord", () => {
    // The type demands a `reason` and a `note`, and `""` satisfies the type. A blank
    // one would render as an empty cell beside a chord that does nothing, which is
    // the failure the map was written to prevent rather than a smaller version of it.
    for (const [id, status] of Object.entries(ACTION_STATUS)) {
      const text =
        status.where === "none"
          ? status.reason
          : status.where === "component"
            ? status.note
            : null;
      if (text === null) continue;
      expect(text.trim(), `${id} says it is not dispatched here and does not say why`)
        .not.toBe("");
      // "Not supported" is the sentence CLAUDE.md rules out: a row has to say what
      // pressing the chord does, or where the action lives instead.
      expect(text.toLowerCase(), id).not.toBe("not supported");
    }
  });
});
