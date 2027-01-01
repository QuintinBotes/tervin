/**
 * Every binding, in one place, as it stands for this user.
 *
 * The keymap has been data since it was written, and until now nothing read it back out
 * whole: chords reached the screen one control at a time, as a tooltip or a palette
 * hint, so the only way to find out what a key did was to press it. This is the list —
 * grouped by the scope that decides where a chord applies, filtered by a box, and read
 * out of the keymap the window handler resolves against rather than out of
 * `DEFAULT_BINDINGS`. A sheet that showed the defaults to somebody who had rebound half
 * of them would be a printed instruction to press the wrong keys.
 *
 * ## What a row is allowed to claim
 *
 * A chord beside a label is a promise that pressing it does the thing, and five of the
 * ids in the table cannot keep that promise: `ACTION_STATUS` records, per action,
 * whether the window handler dispatches it, whether a component answers the keystroke
 * itself, or whether nothing implements it at all. Those rows carry the sentence rather
 * than being dropped — an action missing from a document that says it lists every
 * binding is a worse answer than one that says what its chord actually does — and they
 * are drawn dimmed so the eye can skip them.
 *
 * Rows are enumerated from `DEFAULT_BINDINGS` and their chords looked up in the keymap,
 * which is the only arrangement that can tell the two kinds of chordless row apart. An
 * action deliberately unbound in Settings is absent from the keymap entirely, and so is
 * one whose stored chord does not parse; enumerating the keymap would silently drop
 * both, and the user would be looking for a row that is not there.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ACTION_STATUS,
  customBindingLabel,
  DEFAULT_BINDINGS,
  isLaidUnder,
  KEY_CONTEXTS,
  type KeyBinding,
} from "../lib/keymap";
import { isOff, useExtras } from "../lib/extras";
import { t } from "../lib/strings";
import { useKeymap, useWorkspace } from "../lib/store";
import { Button } from "./ui/button";
import { CommandDialog } from "./ui/command";
import { Input } from "./ui/input";
import { Kbd } from "./ui/kbd";

/** A row: the binding, the chord in force, and what the chord actually reaches. */
interface Row {
  binding: KeyBinding;
  /**
   * The chord in force, written the way a binding is written, or null when this action
   * has none.
   *
   * Not `binding.keys`: `binding` is the row's entry in `DEFAULT_BINDINGS`, and this is
   * what the user's overrides made of it. The filter reads this one, so an action that
   * has been rebound is found by the chord it has now.
   */
  keys: string | null;
  /** The chord as it would be drawn, or null when this action has none. */
  chord: string | null;
  /** Why there is no chord, when there is none. */
  absent: string | null;
  /** `ACTION_STATUS`'s sentence, for an action this keymap does not carry out. */
  elsewhere: string | null;
}

/**
 * Whether a row answers what was typed.
 *
 * Label and chord both, because both are things somebody arrives here holding: "what
 * opens the palette" is a label search, and "what is ⌘J" is a chord search. The chord is
 * matched in the form it is *drawn* as well as the form it is written in — a user reads
 * ⇧⌘K off the screen and has no way to type it, so `mod+shift+k`, `shift`, and `k` all
 * have to find it too.
 *
 * Both forms are the chord *in force*. Matching the default as well would answer
 * "what is ⌘K" with Command palette for a user who moved the palette to ⇧⌘K and now
 * clears the terminal with ⌘K — the printed instruction to press the wrong key that
 * this sheet exists to replace, one search box further in.
 */
function matches(row: Row, query: string): boolean {
  if (!query) return true;
  const haystack = [
    row.binding.label,
    row.keys ?? "",
    row.chord ?? "",
    // Included so a search for the reason an action does nothing finds the row that
    // says so, rather than the row appearing to have been filtered out for having no
    // chord at all.
    row.elsewhere ?? "",
    row.absent ?? "",
  ]
    .join(" ")
    .toLowerCase();
  return haystack.includes(query.toLowerCase());
}

export function KeyReference() {
  const s = useWorkspace();
  // The instance `App` resolves keystrokes against — `keymapFor` caches on the
  // overrides, so this is the same object rather than a second copy that could be
  // built from a different set.
  const keymap = useKeymap();
  const extras = useExtras((e) => e.now);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  // Takes the keyboard on open, like every other overlay: `overlayOpen` has already
  // stopped the pane underneath from resolving keys, and without this the field would
  // be a box nothing typed into.
  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const customs = s.customKeybindings;
  const rows = useMemo<Row[]>(() => {
    // A stored chord that does not parse is in `Keymap.invalid` rather than compiled,
    // so `keysFor` answers null for it exactly as it does for a deliberately unbound
    // action. The two mean opposite things to whoever is reading, and this is what
    // keeps them apart.
    const broken = new Map(keymap.invalid.map((entry) => [entry.binding.id, entry.reason]));
    // The chords as the keymap holds them, before `formatChord` turns them into symbols
    // nobody can type. A rebound action is absent from neither map: it is in both, under
    // the chord it has now.
    const inForce = new Map(keymap.all().map((binding) => [binding.id, binding.keys]));

    /** What `ACTION_STATUS` says a row's action reaches, or null for a working one. */
    const elsewhereFor = (action: string): string | null => {
      if (isOff(action, extras)) return t("extras.off");
      const status = ACTION_STATUS[action];
      return status === undefined || status.where === "window"
        ? null
        : status.where === "component"
          ? status.note
          : status.reason;
    };

    return [
      ...DEFAULT_BINDINGS.map((binding) => {
        const chord = keymap.keysFor(binding.id);
        return {
          binding,
          keys: inForce.get(binding.id) ?? null,
          chord,
          absent:
            chord !== null
              ? null
              : (broken.get(binding.id) ?? t("keys.unbound")),
          elsewhere: elsewhereFor(binding.id),
        };
      }),
      // Bindings the user authored whole, in the scope group they belong to: the sheet
      // claims to list every binding in force, and a row someone made is the one they
      // are most likely to come looking for. Chords — sequences included — go through
      // the same `keysFor`, so the formatting cannot disagree with the stock rows'.
      ...customs.map((custom) => {
        const chord = keymap.keysFor(custom.id);
        return {
          binding: {
            id: custom.id,
            label: customBindingLabel(custom),
            keys: custom.keys,
            when: custom.when,
          },
          keys: inForce.get(custom.id) ?? null,
          chord,
          absent:
            chord !== null
              ? null
              : (broken.get(custom.id) ?? t("keys.unreadable")),
          elsewhere: elsewhereFor(custom.action),
        };
      }),
      // And the Ghostty config's and tmux's, which are in the keymap and in no list of the person's.
      ...keymap
        .all()
        .filter((binding) => isLaidUnder(binding.id) && keymap.reaches(binding.id))
        .map((binding) => ({
          binding,
          keys: binding.keys,
          chord: keymap.keysFor(binding.id),
          absent: null,
          elsewhere: elsewhereFor(binding.action ?? binding.id),
        })),
    ];
  }, [keymap, customs, extras]);

  const hits = rows.filter((row) => matches(row, query.trim()));

  return (
    // A fixed height where the old sheet drew a maximum. The difference is the filter:
    // typing "split" takes fifty rows down to two, and a card sized to its content would
    // collapse under the fingers of somebody who is still typing.
    <CommandDialog
      label={t("keys.label")}
      onClose={() => s.setReference(false)}
      data-testid="key-reference"
      className="h-[min(660px,80vh)] max-h-[80vh] w-[700px]"
    >
      {/*
        A title, then one line saying what the sheet is for. The filter and Close sit on
        the title's row rather than under the line, because the line is the sheet's one
        sentence and a control between it and the title would break the pair apart.

        The sentence is the sheet's whole argument: the rows that answer nothing are
        here, so a chord absent from this list is a chord Tervin does not have rather
        than one the document forgot.
      */}
      <div className="flex-none border-b px-6 pt-4 pb-3">
        <div className="flex min-w-0 items-center gap-3">
          <h2 className="flex-none text-[15px] font-semibold">{t("keys.title")}</h2>
          <div className="min-w-0 flex-1" />
          <Input
            ref={inputRef}
            data-testid="key-reference-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("keys.filter")}
            aria-label={t("keys.filter.label")}
            spellCheck={false}
            // Wide enough for a whole action name — "Toggle file explorer" is the
            // longest thing anybody types in here — and it gives way before the title
            // does, which is why it is a basis and not a width.
            className="h-8 min-w-0 flex-[0_1_232px] text-sm"
          />
          <Button variant="outline" size="sm" data-testid="key-reference-close" onClick={() => s.setReference(false)}>
            {t("keys.close")}
          </Button>
        </div>
        <p className="mt-1 text-xs text-muted-foreground text-pretty">{t("keys.line")}</p>
      </div>

      <div className="min-h-0 flex-1 overflow-auto px-6 pt-4 pb-6">
        {hits.length === 0 ? (
          <div data-slot="empty" className="max-w-[62ch] p-4 text-sm text-muted-foreground">{t("keyReference.noActionAndNoChord", { query: query.trim() })}</div>
        ) : (
          KEY_CONTEXTS().map(([context, heading, hint]) => {
            const group = hits.filter((row) => row.binding.when === context);
            // A scope with nothing left after filtering is dropped whole, heading and
            // all: an empty group under a search is a heading with no information in
            // it, and four of them push the matches off the screen.
            if (group.length === 0) return null;

            return (
              <section key={context} data-testid={`key-reference-group-${context}`} className="mb-4">
                {/* `h3` is kept because the sheet's title above is the `h2`; the heading
                    level is chosen for the outline and the look for the design. */}
                <h3 className="text-xs font-medium text-muted-foreground">{heading}</h3>
                <div className="max-w-[68ch] text-xs text-muted-foreground text-pretty">{hint}</div>

                {/* No frame and no hairlines between the rows: a rule under every row of
                    a fifty-row document is fifty rules, and the chord column already does
                    the aligning a frame was there for. */}
                <div className="mt-2 flex min-w-0 flex-col">
                  {group.map((row) => (
                    <div
                      key={row.binding.id}
                      className="flex min-w-0 items-baseline gap-4 py-1"
                      data-testid={`key-reference-row-${row.binding.id}`}
                    >
                      {/* The chord first, at a fixed width. It is what a reader scans:
                          somebody arrives holding ⇧⌘I and wanting the label, far more
                          often than the other way round. 78px holds the widest chord the
                          formatter can emit, ⌃⌥⇧⌘⏎. `Not bound` is wider still, so it is
                          allowed to overflow into the gap rather than setting the width:
                          sizing the column for it would move every chord in the sheet
                          away from its label. */}
                      {row.chord === null ? (
                        <span
                          className="w-[78px] flex-none text-xs text-muted-foreground"
                          data-testid={`key-reference-chord-${row.binding.id}`}
                        >
                          {t("keys.notBound")}
                        </span>
                      ) : (
                        <span className="w-[78px] flex-none">
                          <Kbd data-testid={`key-reference-chord-${row.binding.id}`}>{row.chord}</Kbd>
                        </span>
                      )}

                      {/* Dimmed rather than hidden. The row is still the answer to "what
                          is this chord", and the sentence beside it says that pressing it
                          is not how the action happens. */}
                      <span
                        className={
                          row.elsewhere
                            ? "min-w-0 flex-1 text-sm text-muted-foreground"
                            : "min-w-0 flex-1 text-sm text-foreground"
                        }
                      >
                        {row.binding.label}
                      </span>

                      {/* Both reasons, stacked, because a row can carry both: an action
                          nothing dispatches can also have been unbound in Settings, and
                          the two are different facts. They wrap rather than clip: half a
                          sentence about why a key does nothing is worse than none. */}
                      {(row.elsewhere || row.absent) && (
                        <span className="flex max-w-[300px] flex-none flex-col text-xs text-muted-foreground text-pretty">
                          {row.elsewhere && <span>{row.elsewhere}</span>}
                          {row.absent && <span>{row.absent}</span>}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              </section>
            );
          })
        )}
      </div>

      <div className="flex flex-none items-center gap-2 border-t px-3 py-2">
        {/* Two claims and nothing else. */}
        <span className="min-w-0 flex-1 text-xs text-muted-foreground text-pretty">{t("keys.footer")}</span>
        <Button
          variant="outline"
          size="sm"
          data-testid="key-reference-settings"
          onClick={() => {
            // This closes, because the surface it moves to would otherwise be drawn
            // under a sheet the user then has to dismiss to reach it.
            s.setReference(false);
            s.setSurface("settings");
          }}
        >
          {t("keys.settings")}
        </Button>
      </div>
    </CommandDialog>
  );
}
