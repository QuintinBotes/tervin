import { describe, expect, it, vi } from "vitest";
import {
  ACTION_STATUS,
  DEFAULT_BINDINGS,
  Keymap,
  PARAMETERIZED_ACTIONS,
  PERFORMABLE_ACTIONS,
  chordFromEvent,
  formatChord,
  matchesChord,
  mergeBindings,
  parseChord,
  parseSendText,
  parseSequence,
  reservedByTerminal,
  toAccelerator,
  type CustomBinding,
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

/**
 * The default rows that have a chord, which is what a merge with no overrides yields.
 *
 * A row with `keys: ""` is an action with no default chord: it is in `DEFAULT_BINDINGS` so
 * Settings can list it as "Not bound" and a user can give it one, and `mergeBindings`
 * leaves it out of the keymap until they do. A function rather than a constant because one
 * test below pushes onto the table and pops it again.
 */
function chorded(): KeyBinding[] {
  return DEFAULT_BINDINGS.filter((b) => b.keys !== "");
}

/**
 * The actions with no default chord: the five places under More, which have no digit
 * (spec 048 left three, spec 010 added Graph, spec 011 built Usage), New pane and Swap pane
 * with next, whose chords spec 051 gave to New tab and Next tab, and the two of #978 that a
 * pane's menu already offers. The three docks (#930) are a drag too, and the three for tabs in a
 * split (#1030) are in the palette. The Git worktree tab (#982)
 * asks before it opens, and New tab can be set to it.
 */
const NO_DEFAULT_CHORD = [
  "pane.dock.bottom",
  "pane.dock.left",
  "pane.dock.right",
  "pane.new",
  "pane.swap",
  "pane.tab.join",
  "pane.tab.leave",
  "pane.tab.new",
  "pane.window",
  "surface.diagnostics",
  "surface.graph",
  "surface.history",
  "surface.settings",
  "surface.usage",
  "tab.window",
  "tab.worktree",
  "tabstrip.toggle",
  "terminal.copyJoined",
  "terminal.mouse",
  "terminal.showCovered",
];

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

  it("a_sequence_handed_to_the_chord_parser_is_refused_rather_than_read_as_its_last_chord", () => {
    // `mod+k mod+b` split on `+` puts "k mod" in the middle, which reads as a modifier
    // list containing `mod` — so without the guard the whole sequence parses as the
    // single chord `mod+b`, and a stored sequence fires on a chord nobody wrote.
    expect(parseChord("mod+k mod+b")).toBeNull();
  });
});

describe("parseSequence", () => {
  it("two_space_separated_chords_parse_in_order", () => {
    const chords = parseSequence("mod+k mod+b")!;
    expect(chords).toHaveLength(2);
    expect(chords[0]).toEqual({ key: "k", mod: true, shift: false, alt: false, ctrl: false });
    expect(chords[1]).toEqual({ key: "b", mod: true, shift: false, alt: false, ctrl: false });
  });

  it("a_single_chord_is_a_sequence_of_one", () => {
    expect(parseSequence("mod+k")).toEqual([parseChord("mod+k")]);
  });

  it("a_sequence_is_as_long_as_it_is_written_and_never_truncated", () => {
    // Truncation would fire a binding on two thirds of what the user wrote.
    expect(parseSequence("mod+k mod+b c d")).toHaveLength(4);
    expect(parseSequence("mod+k mod+b mod")).toBeNull();
  });

  it("a_sequence_with_a_broken_half_is_refused_whole", () => {
    expect(parseSequence("mod+k mod+")).toBeNull();
    expect(parseSequence("")).toBeNull();
    expect(parseSequence("   ")).toBeNull();
  });

  it("the_second_chord_of_a_sequence_may_be_bare", () => {
    // It is read only while the first chord is pending, so it takes nothing from the
    // terminal — which is what makes ⌘K-then-B a usable shape at all.
    const chords = parseSequence("mod+k b")!;
    expect(chords).toHaveLength(2);
    expect(chords[1]).toEqual({ key: "b", mod: false, shift: false, alt: false, ctrl: false });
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
    // ⌘P is the palette's previous chord, kept under an id of its own so a rebind of one
    // does not move the other. Both are global and both open the palette.
    expect(map.resolve(key("p", { meta: true }), "global")).toBe("palette.open.previous");
  });

  it("lets a context binding shadow a global one", () => {
    // Built rather than taken from the defaults, and it stays built. ⌘K was this pair
    // in the shipped keymap twice, `terminal.clear` in a pane and `palette.open`
    // everywhere else, and it has been away twice, the second time in spec 048 when
    // `terminal.clear` moved to ⇧⌘K. A test reading the defaults would now be asserting
    // that nothing shadows anything, which is a fact about a binding decision rather than
    // about resolution. The mechanism is what has to keep working, so the pair is
    // constructed here and cannot be taken away by the next one.
    onApple();
    const map = new Keymap([
      { id: "test.global", label: "Global", keys: "mod+k", when: "global" },
      { id: "test.terminal", label: "In a pane", keys: "mod+k", when: "terminal" },
    ]);
    expect(map.resolve(key("k", { meta: true }), "terminal")).toBe("test.terminal");
    expect(map.resolve(key("k", { meta: true }), "composer")).toBe("test.global");
  });

  // Was `mod_k_is_the_one_chord_bound_twice_and_every_other_one_is_bound_once`. The sweep
  // and the enumerated exceptions are the same; what changed is that the list is empty.
  it("no_chord_is_bound_twice_and_the_actions_with_no_default_chord_are_listed", () => {
    // The fact the test above stopped depending on, asserted on its own so that it is
    // recorded rather than merely true. A chord that does one thing in a pane and
    // another everywhere else is a decision worth making deliberately, so the whole
    // table is swept and the exceptions are enumerated.
    //
    // There are none since spec 048. ⌘K was the one: the pane cleared on it and the
    // palette opened on it everywhere else, and the redrawn sidebar's Search row names ⌘K
    // from inside the Terminal surface, where that promise was false. `terminal.clear`
    // moved to ⇧⌘K and ⌘K opens the palette in every context.
    //
    // ⌘. is one, decided with the owner (spec 048 T039): in a pane drawing an approval it
    // denies that request, and everywhere else it interrupts the turn.
    //
    // Escape is the other (spec 048 T052): in an open overlay it closes it, and in the native
    // composer it interrupts the turn. The two contexts never hold the keyboard at once.
    const DELIBERATE: Record<string, string[]> = {
      "mod+.": ["agent.stop", "approval.deny"],
      escape: ["agent.interrupt", "overlay.close"],
    };
    const byChord = new Map<string, string[]>();
    const unbound: string[] = [];
    for (const binding of DEFAULT_BINDINGS) {
      // An empty `keys` is not a chord, so the rows sharing it share nothing. They are
      // enumerated rather than skipped, because a tenth is an action nobody can reach
      // from the keyboard and should be a decision too.
      if (binding.keys === "") {
        unbound.push(binding.id);
        continue;
      }
      byChord.set(binding.keys, [...(byChord.get(binding.keys) ?? []), binding.id]);
    }
    const twice = [...byChord].filter(([, ids]) => ids.length > 1);
    expect(Object.fromEntries(twice.map(([keys, ids]) => [keys, ids.sort()]))).toEqual(
      DELIBERATE,
    );
    expect(unbound.sort()).toEqual(NO_DEFAULT_CHORD);
  });

  it("only applies an overlay binding while an overlay is open", () => {
    // Escape is a real keystroke that terminal programs depend on.
    onApple();
    const map = new Keymap();
    const escape = key("Escape", { code: "Escape" });
    expect(map.resolve(escape, "overlay")).toBe("overlay.close");
    expect(map.resolve(escape, "terminal")).toBeNull();
  });

  it("a_pane_drawing_an_approval_keeps_the_terminals_keys_and_adds_only_the_denial", () => {
    onApple();
    const map = new Keymap([
      { id: "deny", label: "Deny", keys: "mod+.", when: "approval" },
      { id: "stop", label: "Stop", keys: "mod+.", when: "global" },
      { id: "clear", label: "Clear", keys: "mod+shift+k", when: "terminal" },
      { id: "seq", label: "Seq", keys: "mod+a b", when: "approval" },
      { id: "all", label: "All", keys: "mod+a", when: "terminal" },
    ]);
    const period = key(".", { meta: true });
    expect(map.resolve(period, "approval")).toBe("deny");
    expect(map.resolve(period, "terminal")).toBe("stop");
    expect(map.resolve(key("k", { meta: true, shift: true }), "approval")).toBe("clear");
    expect(map.activeIn("approval").map((b) => b.id)).toEqual(["deny", "seq", "clear", "all"]);
    // A terminal chord and an approval sequence starting with it meet in the pane.
    expect(map.conflicts()).toContainEqual(
      expect.objectContaining({ ids: ["all", "seq"], kind: "prefix" }),
    );
  });

  it("a_terminal_chord_rebound_onto_the_denial_is_reported_as_a_conflict", () => {
    const map = new Keymap([
      { id: "deny", label: "Deny", keys: "mod+.", when: "approval" },
      { id: "clear", label: "Clear", keys: "mod+.", when: "terminal" },
      { id: "stop", label: "Stop", keys: "mod+.", when: "global" },
    ]);
    expect(map.conflicts()).toEqual([
      expect.objectContaining({ ids: ["deny", "clear"], kind: "chord" }),
    ]);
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

  it("moves a tab on the control-shift arrows and leaves the bare ones to the shell", () => {
    // ⌘← and ⌘→ are line-start and line-end in every readline shell, which is why the
    // move chords carry more than ⌘: taking the bare pair would break the two keys most
    // used inside a command being edited, and the resolver would swallow them silently.
    // ⌥⌘ and the arrows were the move until spec 051 gave them to focus by direction.
    onApple();
    const map = new Keymap();
    expect(map.keysFor("tab.move.prev")).toBe("⌃⇧⌘←");
    expect(map.keysFor("tab.move.next")).toBe("⌃⇧⌘→");

    const bare = key("ArrowLeft", { meta: true, code: "ArrowLeft" });
    expect(map.resolve(bare, "terminal")).toBeNull();
    expect(map.resolve(bare, "global")).toBeNull();

    const arrow = (mods: { alt?: boolean; ctrl?: boolean; shift?: boolean }) =>
      map.resolve(key("ArrowRight", { meta: true, code: "ArrowRight", ...mods }), "terminal");
    expect(arrow({ ctrl: true, shift: true })).toBe("tab.move.next");
    // The three ⌘-arrow families are three actions, told apart by the second modifier.
    expect(arrow({ alt: true })).toBe("pane.focus.right");
    expect(arrow({ ctrl: true })).toBe("pane.resize.right");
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

  it("drops_a_global_whose_chord_the_context_has_taken", () => {
    // What the hint bar draws, and the reason it asks rather than filtering the table
    // itself: a list built by hand would print both bindings on one chord, which is an
    // instruction to press a key that does something else, in the place a user is most
    // likely to trust it.
    //
    // Constructed rather than read off the defaults, for the reason given at
    // `lets_a_context_binding_shadow_a_global_one`: ⌘K was the product's only doubly
    // bound chord and the palette moving to ⌘P retired it, so the shipped keymap can no
    // longer demonstrate a shadow. What must keep working is `activeIn`, not the fact
    // that some particular pair of bindings collide this month.
    onApple();
    const shadowed = new Keymap([
      { id: "test.global", label: "Global", keys: "mod+k", when: "global" },
      { id: "test.terminal", label: "In a pane", keys: "mod+k", when: "terminal" },
      { id: "test.untaken", label: "Untaken", keys: "mod+8", when: "global" },
    ]);
    const shadowedIds = shadowed.activeIn("terminal").map((b) => b.id);
    expect(shadowedIds).toContain("test.terminal");
    expect(shadowedIds).not.toContain("test.global");
    // The global nothing took is still there, which is what makes the absence above a
    // shadow rather than the whole global list being dropped.
    expect(shadowedIds).toContain("test.untaken");
  });

  it("lists a context's own bindings ahead of the globals it kept", () => {
    onApple();
    const map = new Keymap();
    const inPane = map.activeIn("terminal");
    const ids = inPane.map((b) => b.id);

    expect(ids).toContain("terminal.clear");
    // ⇧⌘K since spec 048. The pane used to take ⌘K, which made `palette.open` the global
    // this list dropped; nothing in a pane takes ⌘K now, so the palette is listed there
    // under both of its chords and the hint bar may print either, because either works.
    expect(map.resolve(key("k", { meta: true, shift: true }), "terminal")).toBe("terminal.clear");
    expect(map.resolve(key("k", { meta: true }), "terminal")).toBe("palette.open");
    expect(ids).toContain("palette.open");
    expect(ids).toContain("palette.open.previous");
    expect(map.resolve(key("p", { meta: true }), "terminal")).toBe("palette.open.previous");

    // The globals that nothing in the pane has taken are still there, which is what
    // makes the absence above a shadow rather than the whole global list being dropped.
    expect(ids).toContain("pane.split.right");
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

describe("two-chord sequences in the keymap", () => {
  const table: KeyBinding[] = [
    { id: "seq.action", label: "Sequence", keys: "mod+y mod+p", when: "global" },
    { id: "plain", label: "Plain", keys: "mod+j", when: "global" },
  ];

  it("a_sequence_does_not_fire_on_its_first_chord_alone", () => {
    // Firing on half of itself is what would make sequences unusable: the prefix is a
    // question, and `resolve` answering it would spend the keystroke twice.
    onApple();
    const map = new Keymap(table);
    expect(map.resolve(key("y", { meta: true }), "global")).toBeNull();
    expect(map.resolveBinding(key("y", { meta: true }), "global")).toBeNull();
    expect(map.invalid).toEqual([]);
  });

  it("the_first_chord_is_answered_as_a_prefix_and_the_second_completes_the_binding", () => {
    onApple();
    const map = new Keymap(table);
    expect(map.prefixFor(key("y", { meta: true }), "global")).toBe("mod+y");
    const completed = map.resolveWithPrefix("mod+y", key("p", { meta: true }), "global");
    expect(completed?.id).toBe("seq.action");
  });

  it("a_second_key_that_completes_nothing_answers_null_rather_than_a_guess", () => {
    onApple();
    const map = new Keymap(table);
    expect(map.resolveWithPrefix("mod+y", key("x", { meta: true }), "global")).toBeNull();
    // And a plain binding's chord is not a prefix at all.
    expect(map.prefixFor(key("j", { meta: true }), "global")).toBeNull();
  });

  it("a_sequence_of_three_goes_on_from_the_keys_held_and_a_shorter_one_on_its_way_is_reported", () => {
    onApple();
    const long = { id: "long", label: "L", keys: "mod+y b c", when: "global" as const };
    const map = new Keymap([...table, long]);
    expect(map.invalid).toEqual([]);
    const b = key("b", {});
    expect(map.prefixFor(key("y", { meta: true }), "global")).toBe("mod+y");
    expect(map.resolveWithPrefix("mod+y", b, "global")).toBeNull();
    expect(map.prefixFor(b, "global", "mod+y")).toBe("mod+y b");
    expect(map.prefixFor(key("x", {}), "global", "mod+y")).toBeNull();
    expect(map.resolveWithPrefix("mod+y b", key("c", {}), "global")?.id).toBe("long");
    expect(map.conflicts()).toEqual([]);
    const short = { id: "short", label: "S", keys: "mod+y b", when: "terminal" as const };
    expect(new Keymap([long, short]).conflicts()).toMatchObject([{ ids: ["short", "long"], kind: "prefix" }]);
  });

  it("a_scoped_sequence_shadows_a_global_one_on_the_same_keys", () => {
    // The same precedence `resolve` gives lone chords, so a sequence behaves like the
    // binding it is rather than a special case.
    onApple();
    const map = new Keymap([
      { id: "seq.global", label: "G", keys: "mod+y mod+p", when: "global" },
      { id: "seq.terminal", label: "T", keys: "mod+y mod+p", when: "terminal" },
    ]);
    expect(map.resolveWithPrefix("mod+y", key("p", { meta: true }), "terminal")?.id).toBe(
      "seq.terminal",
    );
    expect(map.resolveWithPrefix("mod+y", key("p", { meta: true }), "composer")?.id).toBe(
      "seq.global",
    );
  });

  it("a_lone_chord_equal_to_a_sequence_prefix_is_reported_as_a_prefix_conflict", () => {
    // The dispatcher answers lone chords first, so the sequence can never start where
    // both apply — and which one wins must not be decided in silence.
    const map = new Keymap([
      { id: "lone", label: "Lone", keys: "mod+k", when: "global" },
      { id: "seq", label: "Seq", keys: "mod+k mod+b", when: "terminal" },
    ]);
    const prefix = map.conflicts().filter((c) => c.kind === "prefix");
    expect(prefix).toHaveLength(1);
    expect(prefix[0]!.ids.sort()).toEqual(["lone", "seq"]);
    // Reported where the two meet: the sequence is terminal-scoped, so that is where
    // it is starved.
    expect(prefix[0]!.context).toBe("terminal");
    expect(prefix[0]!.keys).toBe("mod+k mod+b");
  });

  it("two_sequences_sharing_a_prefix_are_not_a_conflict", () => {
    // Sharing a prefix is what a prefix is for: ⌘K ⌘B and ⌘K ⌘T are a key table.
    const map = new Keymap([
      { id: "a", label: "A", keys: "mod+k mod+b", when: "global" },
      { id: "b", label: "B", keys: "mod+k mod+t", when: "global" },
    ]);
    expect(map.conflicts()).toEqual([]);
  });

  it("identical_sequences_in_one_context_are_an_ordinary_chord_conflict", () => {
    const map = new Keymap([
      { id: "a", label: "A", keys: "mod+k mod+b", when: "global" },
      { id: "b", label: "B", keys: "mod+k mod+b", when: "global" },
    ]);
    const chord = map.conflicts().filter((c) => c.kind === "chord");
    expect(chord).toHaveLength(1);
    expect(chord[0]!.ids).toEqual(["a", "b"]);
  });

  it("a_lone_chord_and_a_sequence_in_scopes_that_never_meet_are_left_alone", () => {
    // Overlay and terminal are never in force together, so nothing is starved.
    const map = new Keymap([
      { id: "lone", label: "L", keys: "mod+k", when: "overlay" },
      { id: "seq", label: "S", keys: "mod+k mod+b", when: "terminal" },
    ]);
    expect(map.conflicts()).toEqual([]);
  });

  it("no_default_chord_is_the_prefix_of_any_default_binding", () => {
    // The shipped table has no sequences, so any prefix conflict here means a default
    // gained one without this file hearing about it.
    expect(new Keymap().conflicts()).toEqual([]);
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

  it("renders_a_sequence_as_its_chords_in_the_order_they_are_pressed", () => {
    onApple();
    expect(formatChord("mod+k mod+b")).toBe("⌘K ⌘B");
    // A bare second chord is a bare key cap.
    expect(formatChord("mod+y p")).toBe("⌘Y P");
    // Unreadable sequences pass through unchanged, like unreadable chords.
    expect(formatChord("mod+k mod+b mod")).toBe("mod+k mod+b mod");
  });
});

describe("what a sequence cannot be", () => {
  it("a_sequence_is_refused_as_a_global_hotkey_because_an_os_hotkey_is_one_accelerator", () => {
    // The operating system registers a single accelerator; there is no second chord to
    // hand it. A best-guess registration of the prefix would be a hotkey nobody chose.
    expect(toAccelerator("mod+k mod+b")).toBeNull();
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
    // "Everything else" is every default that has a chord: a row with none is not in a
    // merge until an override names one.
    for (const original of chorded()) {
      if (original.id === "palette.open") continue;
      expect(bindings.find((b) => b.id === original.id)).toEqual(original);
    }
    expect(bindings).toHaveLength(chorded().length);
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

    // The defaults that have a chord, in table order. This read `toEqual(DEFAULT_BINDINGS)`
    // until spec 048 put three rows in the table with no chord, for the places under More.
    expect(bindings).toEqual(chorded());
    expect(orphans).toEqual([]);
    expect(new Keymap(bindings).conflicts()).toEqual([]);
    // Left out rather than carried with an empty chord, which `parseSequence` would
    // refuse and Settings would then report as three typos nobody made.
    expect(new Keymap(bindings).invalid).toEqual([]);
    expect(new Keymap().invalid).toEqual([]);
  });

  it("an_action_with_no_default_chord_is_absent_until_an_override_gives_it_one", () => {
    onApple();
    const stock = mergeBindings({}).bindings;
    for (const id of NO_DEFAULT_CHORD) {
      expect(DEFAULT_BINDINGS.find((b) => b.id === id)?.keys, id).toBe("");
      expect(stock.some((b) => b.id === id), id).toBe(false);
      expect(new Keymap(stock).keysFor(id), id).toBeNull();
    }

    const { bindings, orphans } = mergeBindings({ "surface.history": "mod+shift+y" });
    const map = new Keymap(bindings);
    expect(orphans).toEqual([]);
    expect(map.resolve(key("y", { meta: true, shift: true }), "global")).toBe("surface.history");
    expect(bindings).toHaveLength(chorded().length + 1);
  });

  it("an_override_that_collides_with_another_binding_is_reported_as_a_conflict", () => {
    // Not refused here: `conflicts()` is what settings shows, and refusing silently
    // inside the merge would hide the collision from the person who caused it.
    // ⌘P, which is global, so an override onto it from another global action is same
    // keys *in the same context* and a real collision. It was chosen over ⌘K while ⌘K
    // was `palette.open` globally against `terminal.clear` in a pane, a shadow rather
    // than a collision; that pair is gone since spec 048 and ⌘P is still the right key.
    const { bindings } = mergeBindings({ "search.open": "mod+p" });
    const conflicts = new Keymap(bindings).conflicts();

    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]!.ids.sort()).toEqual(["palette.open.previous", "search.open"]);
  });

  it("a_user_authored_binding_joins_the_merge_without_touching_the_stock_table", () => {
    const custom: CustomBinding = {
      id: "custom-1",
      action: "tab.goto",
      arg: "3",
      keys: "mod+alt+3",
      when: "global",
    };
    const { bindings, orphans } = mergeBindings({}, [custom]);

    const row = bindings.find((b) => b.id === "custom-1")!;
    // The action travels apart from the id, which is the whole reason the second list
    // exists: `runAction` has no case for a generated id.
    expect(row.action).toBe("tab.goto");
    expect(row.arg).toBe("3");
    // The label carries the argument, so a list of bindings reads as what each does.
    expect(row.label).toBe("Go to tab 3");
    // Not an orphan: orphans are stock overrides whose action left the table.
    expect(orphans).toEqual([]);
    // Counted against the defaults that have a chord, which is what a merge yields.
    expect(bindings).toHaveLength(chorded().length + 1);
    for (const original of chorded()) {
      expect(bindings.find((b) => b.id === original.id)).toEqual(original);
    }
  });

  it("a_stock_override_may_hold_a_sequence_and_the_keymap_reads_it", () => {
    // `BindingOverrides` stayed a map of strings on purpose, and a sequence is a
    // string: a hand-edited settings row is a first-class way to get one.
    onApple();
    const { bindings } = mergeBindings({ "palette.open": "mod+y mod+p" });
    const map = new Keymap(bindings);

    expect(map.invalid).toEqual([]);
    expect(map.resolve(key("y", { meta: true }), "global")).toBeNull();
    expect(map.resolveWithPrefix("mod+y", key("p", { meta: true }), "global")?.id).toBe(
      "palette.open",
    );
    expect(map.keysFor("palette.open")).toBe("⌘Y ⌘P");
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
    const noChord: string[] = [];
    for (const binding of DEFAULT_BINDINGS) {
      // No chord is nothing the terminal could need, so there is nothing to ask the rule.
      // Named rather than skipped, so a default that lost its chord by accident is seen.
      if (binding.keys === "") {
        noChord.push(binding.id);
        continue;
      }
      const chord = parseChord(binding.keys)!;
      expect(reservedByTerminal(chord, binding.when), `${binding.id} (${binding.keys})`)
        .toBeNull();
    }
    expect(noChord.sort()).toEqual(NO_DEFAULT_CHORD);
  });
});

/**
 * The one reading of a `terminal.sendText` argument.
 *
 * These are claims about the enumeration: each listed escape becomes exactly its
 * character, and everything outside the list is a refusal in words rather than a
 * guess or a pass-through. What the resulting text does at a pane is
 * `app.sendtext.dom.test.tsx`'s claim, made at the `ptyWrite` boundary.
 */
describe("parseSendText", () => {
  it("each_enumerated_escape_becomes_exactly_its_character_and_nothing_is_appended", () => {
    expect(parseSendText("echo hi")).toEqual({ text: "echo hi" });
    // A carriage return lands only where the author wrote one, and only there.
    expect(parseSendText("echo hi\\r")).toEqual({ text: "echo hi\r" });
    expect(parseSendText("\\x1b[A")).toEqual({ text: "\x1b[A" });
    expect(parseSendText("a\\\\b\\n\\t\\u00e9")).toEqual({ text: "a\\b\n\té" });
    // `\x` at the top of its range, beside the same value written as `\u`.
    expect(parseSendText("\\x7f\\u007f")).toEqual({ text: "\x7f\x7f" });
  });

  it("an_escape_outside_the_enumeration_is_refused_in_words_not_guessed_at", () => {
    for (const arg of ["echo \\q", "half \\x1", "\\xg7", "trail\\", "\\u12e", "\\ud800"]) {
      expect(parseSendText(arg), arg).toHaveProperty("refusal");
    }
    // The refusal names the escape it is about, so the fix is in the sentence.
    const unknown = parseSendText("echo \\q") as { refusal: string };
    expect(unknown.refusal).toContain("\\q");
  });

  it("a_byte_the_row_could_not_show_is_refused_toward_its_visible_spelling", () => {
    // The binding is listed under a label quoting the argument, so every accepted
    // byte needs a spelling that survives being read there.
    expect(parseSendText("")).toHaveProperty("refusal");
    expect(parseSendText(" ls")).toHaveProperty("refusal");
    expect(parseSendText("ls ")).toHaveProperty("refusal");
    expect(parseSendText("a\tb")).toHaveProperty("refusal");
    // `\x85` in a JS string is a code point, and its UTF-8 is the two bytes C2 85 —
    // more bytes than the one the argument shows, which is why the range stops at 7F.
    expect(parseSendText("\\x85")).toHaveProperty("refusal");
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
    // Parameterized actions count as bound — no default row carries them, but a
    // user-authored binding can, which is exactly as pressable.
    const bound = new Set([
      ...DEFAULT_BINDINGS.map((b) => b.id),
      ...PARAMETERIZED_ACTIONS.map((a) => a.id),
    ]);
    expect(Object.keys(ACTION_STATUS).filter((id) => !bound.has(id))).toEqual([]);
  });

  it("every_parameterized_action_has_a_status_and_every_performable_action_is_dispatched", () => {
    // A catalog entry with no status would be drawn by the composer with nothing said
    // about it, which is the silence this map exists to end.
    for (const action of PARAMETERIZED_ACTIONS) {
      expect(ACTION_STATUS[action.id], `${action.id} has no ACTION_STATUS entry`).toBeDefined();
    }
    // The performable set is a claim that dispatch answers "did anything happen",
    // which only an action the window handler dispatches can answer at all.
    for (const id of PERFORMABLE_ACTIONS) {
      expect(ACTION_STATUS[id]?.where, `${id} is performable but not dispatched`).toBe("window");
    }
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
