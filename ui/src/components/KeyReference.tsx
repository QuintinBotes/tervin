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
  KEY_CONTEXTS,
  type KeyBinding,
} from "../lib/keymap";
import { useKeymap, useWorkspace } from "../lib/store";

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
              : (broken.get(binding.id) ??
                "Unbound in Settings, under Keyboard. Reset the row there to take the default back."),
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
              : (broken.get(custom.id) ??
                "Stored with keys this build cannot read. Settings, under Keyboard, lists it."),
          elsewhere: elsewhereFor(custom.action),
        };
      }),
    ];
  }, [keymap, customs]);

  const hits = rows.filter((row) => matches(row, query.trim()));

  return (
    <div
      className="overlay-scrim"
      role="dialog"
      aria-modal="true"
      aria-label="Keyboard reference"
      data-testid="key-reference"
      onClick={() => s.setReference(false)}
      style={{
        display: "grid",
        placeItems: "center",
        padding: "var(--sp-6)",
        // Above the palette, which is what opens it: 200 there, and a sheet drawn
        // under the surface that launched it would be invisible. `.overlay-scrim`
        // sets 100 as the floor; an inline value is how a dialog rises above another.
        zIndex: 210,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="overlay-surface col"
        // The redesign's 700, and a *fixed* height where it draws a maximum. The
        // difference is the filter, which the reference build has not got: typing "split"
        // takes fifty rows down to two, and a card sized to its content would collapse
        // under the fingers of somebody who is still typing. 80vh is the redesign's cap.
        style={{ width: "min(700px, 94vw)", height: "min(660px, 80vh)" }}
      >
        {/*
          The redesign's overlay header: a title, then one line saying what the sheet is
          for. The filter and Close sit on the same row rather than under the line,
          because the line is the sheet's one sentence and a control between it and the
          title would break the pair apart.

          `--text-section` at 18 where the redesign draws an overlay title at 19–21. 19
          is on neither of this sheet's two scales and this file may not add a rung; 18
          is the nearest, and it is the rung already worn by the one heading per panel,
          which is what this is.

          One sentence, and it is the sheet's whole argument: the rows that answer
          nothing are here, so a chord absent from this list is a chord Tervin does not
          have rather than one the document forgot.
        */}
        <div
          style={{
            flex: "none",
            padding: "var(--sp-5) var(--sp-7) var(--sp-4)",
            borderBottom: "1px solid var(--tervin-line)",
          }}
        >
          <div className="row" style={{ gap: "var(--sp-3)" }}>
            <h2
              style={{
                margin: 0,
                fontSize: "var(--text-section)",
                fontWeight: 500,
                flex: "none",
              }}
            >
              Keys
            </h2>
            <div className="grow" />
            <input
              ref={inputRef}
              data-testid="key-reference-search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter by action or keys"
              aria-label="Filter keyboard shortcuts"
              spellCheck={false}
              style={{
                border: "1px solid var(--tervin-line)",
                borderRadius: "var(--radius-panel)",
                height: "var(--h-28)",
                padding: "0 var(--sp-3)",
                fontSize: "var(--text-control)",
                background: "transparent",
                minWidth: 0,
                // Wide enough for a whole action name — "Toggle file explorer" is the
                // longest thing anybody types in here — and it gives way before the
                // title does, which is why it is `flex` rather than a fixed width.
                flex: "0 1 232px",
              }}
            />
            <button
              className="btn btn-xs"
              data-testid="key-reference-close"
              onClick={() => s.setReference(false)}
            >
              Close
            </button>
          </div>
          <div className="meta" style={{ marginTop: "var(--sp-1)", textWrap: "pretty" }}>
            Where nothing answers a keystroke, the row says why.
          </div>
        </div>

        <div
          className="grow"
          style={{ overflow: "auto", minHeight: 0, padding: "var(--sp-5) var(--sp-7) var(--sp-8)" }}
        >
          {hits.length === 0 ? (
            <div className="empty">
              No action and no chord matches “{query.trim()}”. This lists Tervin's own
              bindings; a key the shell answers is not one of them.
            </div>
          ) : (
            KEY_CONTEXTS.map(([context, heading, hint]) => {
              const group = hits.filter((row) => row.binding.when === context);
              // A scope with nothing left after filtering is dropped whole, heading and
              // all: an empty group under a search is a heading with no information in
              // it, and four of them push the matches off the screen.
              if (group.length === 0) return null;

              return (
                <section
                  key={context}
                  data-testid={`key-reference-group-${context}`}
                  style={{ marginBottom: "var(--sp-5)" }}
                >
                  {/* `.label`, so the scope reads as machine vocabulary rather than as a
                      small paragraph: the redesign draws every group heading in an
                      overlay this way, and this sheet's headings are scope names — the
                      same kind of word as `terminal` and `overlay` in the keymap. `h3`
                      is kept because the sheet's title above is the `h2`, and a heading
                      level chosen for its size is what `.label` exists to stop. */}
                  <h3 className="label" style={{ margin: 0 }}>
                    {heading}
                  </h3>
                  <div className="meta" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
                    {hint}
                  </div>

                  {/*
                    No frame and no hairlines between the rows, which is the redesign's
                    shape for a list of chords and a departure from the `.field-list` this
                    was. A rule under every row of a fifty-row document is fifty rules,
                    and the chord column already does the aligning a frame was there for.
                    What the frame did keep is written down in case anyone puts one back:
                    `.field-list` owns the corner and draws the separator on every child
                    *but the last*, so a rebuilt inline version carries the two defects
                    `components.test.ts`'s `owns_the_hairline_so_the_last_row_cannot_carry_one`
                    was written for.
                  */}
                  <div className="col" style={{ marginTop: "var(--sp-2)", gap: "var(--sp-0)" }}>
                    {group.map((row) => (
                      <div
                        key={row.binding.id}
                        className="row"
                        data-testid={`key-reference-row-${row.binding.id}`}
                        style={{
                          padding: "var(--sp-1) 0",
                          gap: "var(--sp-5)",
                          alignItems: "baseline",
                        }}
                      >
                        {/*
                          The chord first, in the accent, at a fixed width — the
                          redesign's arrangement, and the reverse of what this sheet drew.
                          It is what a reader scans: somebody arrives holding ⇧⌘I and
                          wanting the label, far more often than the other way round, and
                          a right-aligned chord column ragged against fifty labels of
                          different lengths cannot be scanned at all.

                          78px rather than the reference build's 72. The widest chord the
                          formatter can emit is ⌃⌥⇧⌘⏎ — `formatChord` puts the four
                          modifiers in that order — and five glyphs of `--font-meta` at
                          12px do not fit 72. `Not bound` is the other thing this column
                          holds and it is wider still, so it is allowed to overflow into
                          the gap rather than setting the width: it appears on a handful
                          of rows and sizing the column for it would move every chord in
                          the sheet away from its label.
                        */}
                        {row.chord === null ? (
                          <span
                            className="meta"
                            style={{ flex: "none", width: 78 }}
                            data-testid={`key-reference-chord-${row.binding.id}`}
                          >
                            Not bound
                          </span>
                        ) : (
                          <span
                            className="mono"
                            style={{
                              flex: "none",
                              width: 78,
                              color: "var(--tervin-accent)",
                              fontSize: "var(--text-secondary)",
                            }}
                            data-testid={`key-reference-chord-${row.binding.id}`}
                          >
                            {row.chord}
                          </span>
                        )}

                        <span
                          className="grow"
                          style={{
                            minWidth: 0,
                            fontSize: "var(--text-body)",
                            // Dimmed rather than hidden. The row is still the answer to
                            // "what is this chord", and the sentence beside it says that
                            // pressing it is not how the action happens.
                            color: row.elsewhere ? "var(--tervin-muted)" : "var(--tervin-ink)",
                          }}
                        >
                          {row.binding.label}
                        </span>

                        {/* Both reasons in the right-hand column, stacked, because a row
                            can carry both: an action nothing dispatches can also have
                            been unbound in Settings, and the two are different facts. 300
                            is the redesign's cap and it wraps rather than clipping —
                            these are sentences, and half a sentence about why a key does
                            nothing is worse than none. */}
                        {(row.elsewhere || row.absent) && (
                          <span
                            className="col meta"
                            style={{
                              flex: "none",
                              maxWidth: 300,
                              gap: "var(--sp-0)",
                              textWrap: "pretty",
                            }}
                          >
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

        <div
          className="row"
          style={{
            flex: "none",
            padding: "var(--sp-2) var(--sp-3)",
            borderTop: "1px solid var(--tervin-line)",
            gap: "var(--sp-2)",
          }}
        >
          {/* Two claims and nothing else. The sentence between them — where a chord is
              changed — was the button beside it saying its own label twice. */}
          <span className="meta grow" style={{ textWrap: "pretty" }}>
            The chords in force for you, defaults included. A chord Tervin does not
            answer reaches the program in the pane untouched.
          </span>
          <button
            className="btn btn-xs"
            data-testid="key-reference-settings"
            onClick={() => {
              // One overlay at a time: this closes so the panel it opens is not drawn
              // under a sheet the user then has to dismiss twice.
              s.setReference(false);
              s.setSettings(true);
            }}
          >
            Open Settings
          </button>
        </div>
      </div>
    </div>
  );
}
