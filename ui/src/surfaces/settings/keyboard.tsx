/**
 * The keyboard: the global summon chord, the custom bindings, and the table of every
 * action Tervin has.
 *
 * It is not one of the design's eight sections and it is not Appearance either: a chord
 * table is not how the window looks. It is drawn under Advanced, which is where the
 * sections that map onto none of the eight keep their home.
 */

import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import {
  ACTION_STATUS,
  DEFAULT_BINDINGS,
  KEY_CONTEXTS,
  Keymap,
  PARAMETERIZED_ACTIONS,
  PERFORMABLE_ACTIONS,
  chordFromAccelerator,
  chordFromEvent,
  customBindingLabel,
  formatChord,
  mergeBindings,
  parseChord,
  parseSequence,
  refusedAsGlobalHotkey,
  reservedByTerminal,
  sameChord,
  toAccelerator,
  type BindingOverrides,
  type CustomBinding,
  type KeyContext,
} from "../../lib/keymap";
import { ACTION_COLUMN, Group } from "./controls";

/** The action that would collide with `keys`, or nothing. */
function collidingWith(
  id: string,
  keys: string,
  overrides: BindingOverrides,
  custom: CustomBinding[],
): string[] {
  const next: BindingOverrides = { ...overrides, [id]: keys };
  // The whole map audited, rather than a lookup written here. `Keymap.conflicts()`
  // already knows that a collision is per context and per *parsed* chord, that
  // `mod+k` and `cmd+K` are one chord, and that a lone chord equal to a sequence's
  // first chord starves the sequence, and a second answer to that question would be
  // free to disagree with the one `resolve` actually uses.
  //
  // Built directly rather than through `keymapFor`, whose one-entry cache holds the
  // keymap the application is running on; a prospective set is not that.
  const groups = new Keymap(mergeBindings(next, custom).bindings)
    .conflicts()
    .filter((conflict) => conflict.ids.includes(id));
  return [...new Set(groups.flatMap((group) => group.ids.filter((other) => other !== id)))];
}

/** An action's label, for a sentence about a binding the user did not go looking for. */
function labelFor(id: string): string {
  const stock = DEFAULT_BINDINGS.find((b) => b.id === id)?.label;
  if (stock) return stock;
  // A rival can be user-authored now, and its generated id says nothing to anyone.
  const custom = useWorkspace.getState().customKeybindings.find((b) => b.id === id);
  return custom ? customBindingLabel(custom) : id;
}

/**
 * What `recordingBinding` holds while the global hotkey is being recorded.
 *
 * Not an action id (there is no binding with this id and `mergeBindings` would call it
 * an orphan) but the same field, because the reader that matters is `App`'s window
 * handler and it has one switch. Both recorders are mounted together in this section,
 * and each answers only its own value.
 */
const HOTKEY_RECORDING = "hotkey.summon";

/**
 * The system-wide chord that summons the window.
 *
 * Three things here are deliberate.
 *
 * **The host owns this setting, so this component reads it from the host.** Everything
 * else in Settings is workspace state held in the store; this one is a registration held
 * by the operating system, and the only honest source for "is it in force" is the side
 * that registered it. `hotkeyStatus` is asked on mount and every write answers with the
 * status that resulted, so nothing here infers a state it did not observe.
 *
 * **Registered is not the same as working, and the copy says so.** The system accepting
 * a registration does not prove the chord will arrive: a combination the window server
 * keeps for itself can be accepted and then swallowed before any application sees it,
 * and nothing on this side can see that happen. So the line under a registered chord
 * says what was observed and names the one check that settles it.
 *
 * **A chord that is also a binding is a warning, not a refusal.** Same doctrine as
 * `reservedByTerminal`: the user is told what they are taking, and takes it if they
 * want it.
 */
function GlobalHotkeyField() {
  const s = useWorkspace();
  const recording = s.recordingBinding === HOTKEY_RECORDING;
  const [status, setStatus] = useState<api.HotkeyStatus | null>(null);
  const [unreadable, setUnreadable] = useState<string | null>(null);
  const [note, setNote] = useState<{ tone: "refused" | "taken"; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    void api
      .hotkeyStatus()
      .then((next) => {
        if (live) setStatus(next);
      })
      .catch((e: unknown) => {
        if (live) setUnreadable(describeError(e));
      });
    return () => {
      live = false;
    };
  }, []);

  // Only ours. `KeysSection` clears its own on unmount for the same reason, which is that a
  // recording left set is a workspace whose keyboard answers nothing, and clearing
  // unconditionally here would cancel a binding recording that had just started.
  useEffect(
    () => () => {
      if (useWorkspace.getState().recordingBinding === HOTKEY_RECORDING) {
        useWorkspace.getState().setRecordingBinding(null);
      }
    },
    [],
  );

  useEffect(() => {
    if (!recording) return;
    const stop = () => useWorkspace.getState().setRecordingBinding(null);

    const capture = (event: KeyboardEvent) => {
      event.preventDefault();
      // `stopImmediatePropagation` for the reason the binding recorder gives: `App`'s
      // handler is on this same node, and `stopPropagation` does not reach a sibling.
      event.stopImmediatePropagation();

      const chord = chordFromEvent(event);
      if (chord === null) return;
      if (chord === "escape") {
        stop();
        return;
      }

      const refused = refusedAsGlobalHotkey(chord);
      if (refused) {
        setNote({ tone: "refused", text: refused });
        stop();
        return;
      }

      const accelerator = toAccelerator(chord);
      // `refusedAsGlobalHotkey` has already asked this question, so this does not
      // happen; waiting for another key is the harmless answer if it ever does.
      if (accelerator === null) return;

      stop();
      const shadowed = shadowedByGlobalHotkey(
        chord,
        useWorkspace.getState().keybindings,
        useWorkspace.getState().customKeybindings,
      );
      void api
        .hotkeySet(accelerator)
        .then((next) => {
          setStatus(next);
          setNote(
            shadowed.length === 0
              ? null
              : {
                  tone: "taken",
                  text:
                    `${formatChord(chord)} is also ${shadowed.map(labelFor).join(" and ")} ` +
                    `here. A chord the operating system holds is delivered to Tervin as the ` +
                    `hotkey wherever it is pressed, so that binding stops answering it.`,
                },
          );
        })
        .catch((e: unknown) => {
          // The chord that was already registered is untouched by a refusal, because the host
          // registers before it releases, so this is a note beside a field that still
          // says what is in force, not a state change.
          setNote({ tone: "refused", text: describeError(e) });
        });
    };

    window.addEventListener("keydown", capture, { capture: true });
    return () => window.removeEventListener("keydown", capture, { capture: true });
  }, [recording]);

  const accelerator = status?.accelerator ?? null;
  const chord = accelerator === null ? null : chordFromAccelerator(accelerator);

  return (
    <Group
      label={t("settings.label.globalHotkey")}
      // Unset until you set one, and the reason is a comment now: a hotkey chosen on
      // your behalf takes the chord from whatever already had it without asking, which
      // argues for the default rather than telling a reader anything about pressing
      // Record. "Not set" is drawn in the control's own column either way.
      hint={t("settings.hotkey.hint")}
    >
      <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap" }}>
        <span data-testid="hotkey-chord" className="row" style={{ gap: "var(--sp-2)" }}>
          {unreadable !== null ? (
            <span className="meta tone-red">The host could not be asked: {unreadable}</span>
          ) : status === null ? (
            <span className="meta">Reading the setting…</span>
          ) : accelerator === null ? (
            <span className="meta">Not set</span>
          ) : chord === null ? (
            // A stored value this build cannot read. Named rather than drawn as a
            // blank: it is a chord somebody chose, and clearing it is a decision.
            <span className="meta tone-red">
              {accelerator} is stored and this build cannot read it. Clear it, or record
              another chord.
            </span>
          ) : (
            <>
              <kbd>{formatChord(chord)}</kbd>
              {status.registered ? (
                <span className="meta">registered with the system</span>
              ) : (
                <span className="meta tone-red">
                  not registered{status.problem ? `: ${status.problem}` : ""}
                </span>
              )}
            </>
          )}
        </span>

        {unreadable === null && (
          <button
            className="btn"
            data-testid="hotkey-record"
            onClick={() => {
              const store = useWorkspace.getState();
              if (recording) {
                store.setRecordingBinding(null);
                return;
              }
              setNote(null);
              store.setRecordingBinding(HOTKEY_RECORDING);
            }}
          >
            {recording ? "Cancel" : "Record"}
          </button>
        )}

        {/* Only when there is something to clear. A greyed button beside "Not set"
            would be an invitation to press something that cannot do anything. */}
        {accelerator !== null && (
          <button
            className="btn"
            data-testid="hotkey-clear"
            onClick={() => {
              setNote(null);
              void api
                .hotkeySet(null)
                .then(setStatus)
                .catch((e: unknown) => setNote({ tone: "refused", text: describeError(e) }));
            }}
          >
            Clear
          </button>
        )}
      </div>

      {recording && (
        <div className="meta" data-testid="hotkey-recording">
          Press the chord for the global hotkey. Escape cancels.
        </div>
      )}

      {note && (
        <div
          className={`meta ${note.tone === "refused" ? "tone-red" : "tone-amber"}`}
          data-testid="hotkey-note"
          style={{ textWrap: "pretty" }}
        >
          {note.text}
        </div>
      )}

      {status?.registered && (
        <div className="meta" data-testid="hotkey-caveat" style={{ textWrap: "pretty" }}>
          {/* The caveat and the way to settle it. What went between them is the
              mechanism: a combination the system keeps for itself can be accepted and
              then swallowed before any application sees it, and Tervin cannot observe
              that. It is why the second half of this is a sentence telling the reader to
              go and press the thing, and the reader does not need it to press it. */}
          Registered means the system took the registration; it is not proof the chord
          arrives. Press it from another application once to know.
        </div>
      )}
    </Group>
  );
}

/**
 * The bindings a system-wide chord would take the chord away from.
 *
 * Not `collidingWith` above: that answers a question about two *bindings*, through
 * `mergeBindings`, which only knows action ids, and the global hotkey is not an action.
 * The comparison is still `keymap.ts`'s own, through `sameChord`, so this cannot decide
 * two chords are different when `resolve` would treat them as one.
 */
function shadowedByGlobalHotkey(
  chord: string,
  overrides: BindingOverrides,
  custom: CustomBinding[],
): string[] {
  const parsed = parseChord(chord);
  if (!parsed) return [];
  return mergeBindings(overrides, custom)
    .bindings.filter((binding) => {
      // The first chord is the one the operating system would swallow. For a sequence
      // that is its prefix, and a sequence whose prefix never arrives is dead whole,
      // so it belongs in this list as much as a plain chord does.
      const bound = parseSequence(binding.keys);
      return bound !== null && sameChord(bound[0]!, parsed);
    })
    .map((binding) => binding.id);
}

/** What a row is currently saying about the last chord that was pressed at it. */
interface RecorderNote {
  id: string;
  tone: "refused" | "taken";
  text: string;
}

/** A chord captured but not stored, because something else already answers it. */
interface PendingConflict {
  id: string;
  keys: string;
  /** Every action holding the chord. Normally one; the defaults collide with nothing. */
  rivals: string[];
  /** `reservedByTerminal`'s warning, carried through so taking the chord still shows it. */
  warning: string | null;
}

/**
 * What `recordingBinding` holds while the user-authored composer is recording. Not an
 * action id, for the reason `HOTKEY_RECORDING` is not one: the row being recorded for
 * does not exist yet. The same field, because `App`'s handler has one switch.
 */
const CUSTOM_RECORDING = "custom.keybinding";

/**
 * The stock actions a user-authored binding may dispatch. Filtered on `ACTION_STATUS`
 * for the reason the hint bar filters on it: offering `search.next` here would store a
 * binding to nothing and call it a control.
 */
const AUTHORABLE_STOCK = DEFAULT_BINDINGS.filter(
  (binding) => ACTION_STATUS[binding.id]?.where === "window",
);

/**
 * Bindings the user authors whole: an action, parameterized or stock, on a chord or
 * a two-chord sequence, optionally falling through when nothing happened.
 *
 * Three decisions worth writing down.
 *
 * **The sequence recorder is explicit, not inferred.** A recorder that waited after
 * the first chord to see whether a second was coming would be a silent timeout, and
 * the stock rows commit on the first chord by contract, so whether one or two chords
 * are recorded is a checkbox read before recording starts, and the pending first chord
 * is printed while the second is awaited.
 *
 * **The first chord answers to `reservedByTerminal`; the second may be bare.** The
 * first is consumed from the terminal like any binding's chord. The second is read
 * only while the prefix is pending, so it takes nothing from anything, except bare
 * Escape, which is the cancel here exactly as it is in the window handler, so a
 * sequence ending in it could never fire and cannot be recorded.
 *
 * **A conflict refuses rather than offering to take.** The stock recorder's "Take it"
 * unbinds the loser, a decision between two rows that both exist. Here the row does
 * not exist yet, and both honest resolutions (pick other keys, or go rebind the
 * rival) are a sentence away rather than a button.
 */
function CustomBindingsField() {
  const s = useWorkspace();
  const [action, setAction] = useState(PARAMETERIZED_ACTIONS[0]!.id);
  const [arg, setArg] = useState("");
  const [when, setWhen] = useState<KeyContext>("global");
  const [twoChord, setTwoChord] = useState(false);
  const [keys, setKeys] = useState<string | null>(null);
  const [firstChord, setFirstChord] = useState<string | null>(null);
  const [performable, setPerformable] = useState(false);
  const [note, setNote] = useState<{ tone: "refused" | "taken"; text: string } | null>(null);

  const recording = s.recordingBinding === CUSTOM_RECORDING;
  const parameterized = PARAMETERIZED_ACTIONS.find((a) => a.id === action) ?? null;
  const canFallThrough = PERFORMABLE_ACTIONS.has(action);

  // The composer's own capture, mounted only while its recording is on: the same
  // arrangement as the stock rows' recorder, `stopImmediatePropagation` included; the
  // argument lives on that capture and holds unchanged here.
  useEffect(() => {
    if (!recording) return;
    const stop = () => useWorkspace.getState().setRecordingBinding(null);

    const capture = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopImmediatePropagation();

      const chord = chordFromEvent(event);
      // A modifier held on its own is the start of a chord and not one yet.
      if (chord === null) return;
      // Bare Escape leaves, whichever half was being recorded.
      if (chord === "escape") {
        setFirstChord(null);
        stop();
        return;
      }
      const parsed = parseChord(chord);
      // `chordFromEvent` writes chords `parseChord` reads, so this does not happen;
      // waiting for another key is the harmless answer if it ever does.
      if (!parsed) return;

      if (firstChord === null) {
        const reserved = reservedByTerminal(parsed, when);
        if (reserved && "refused" in reserved) {
          setNote({ tone: "refused", text: reserved.refused });
          stop();
          return;
        }
        setNote(reserved ? { tone: "taken", text: reserved.warning } : null);
        if (!twoChord) {
          setKeys(chord);
          stop();
          return;
        }
        setFirstChord(chord);
        return;
      }

      setKeys(`${firstChord} ${chord}`);
      setFirstChord(null);
      stop();
    };

    window.addEventListener("keydown", capture, { capture: true });
    return () => window.removeEventListener("keydown", capture, { capture: true });
  }, [recording, twoChord, firstChord, when]);

  const add = () => {
    const store = useWorkspace.getState();
    if (parameterized) {
      const refusedArg = parameterized.refuseArg(arg);
      if (refusedArg) {
        setNote({ tone: "refused", text: refusedArg });
        return;
      }
    }
    if (keys === null) {
      setNote({
        tone: "refused",
        text: t("settings.binding.noChord"),
      });
      return;
    }
    // Re-judged with the scope as it stands now: the chord was judged when it was
    // recorded, and the scope select may have moved since.
    const first = parseSequence(keys)?.[0];
    const reserved = first ? reservedByTerminal(first, when) : null;
    if (reserved && "refused" in reserved) {
      setNote({ tone: "refused", text: reserved.refused });
      setKeys(null);
      return;
    }

    const candidate: CustomBinding = {
      id: crypto.randomUUID(),
      action,
      keys,
      when,
      ...(parameterized ? { arg: arg.trim() } : {}),
      ...(performable && canFallThrough ? { performable: true } : {}),
    };
    // The same audit the stock recorder runs, including the prefix kind: a lone chord
    // that equals a sequence's first chord starves the sequence, whichever of the two
    // this row is.
    const conflicts = new Keymap(
      mergeBindings(store.keybindings, [...store.customKeybindings, candidate]).bindings,
    )
      .conflicts()
      .filter((group) => group.ids.includes(candidate.id));
    if (conflicts.length > 0) {
      const rivals = [
        ...new Set(conflicts.flatMap((g) => g.ids.filter((other) => other !== candidate.id))),
      ].map(labelFor);
      const prefixKind = conflicts.some((g) => g.kind === "prefix");
      setNote({
        tone: "refused",
        text: prefixKind
          ? `${formatChord(keys)} collides with ${rivals.join(" and ")}: a lone chord answers ` +
            `before a sequence starting with it can begin, so one of the two would never ` +
            `fire. Nothing was stored. Record different keys, or rebind the other action first.`
          : `${formatChord(keys)} is already ${rivals.join(" and ")}. Two bindings on the ` +
            `same keys in one scope resolve by list order, which is not something you can ` +
            `see, so nothing was stored. Record different keys, or rebind that action first.`,
      });
      return;
    }

    store.addCustomKeybinding(candidate);
    setKeys(null);
    setArg("");
    setPerformable(false);
    setNote(null);
  };

  return (
    <Group
      label={t("settings.label.yourBindings")}
      // What a sequence does while it is half-pressed, the first chord held and shown
      // on the status rail, Escape letting go of it, a second key that completes nothing
      // going to the program, is behaviour the status rail states as it happens, which
      // is the only moment it means anything. The clause that stays is the capability
      // one: fall-through is not offered for every action, and a reader has to know that
      // before looking for the checkbox on a row that does not have it.
      hint={t("settings.customBindings.hint")}
    >
      <div className="field-list">
        {s.customKeybindings.map((binding) => (
          <div
            key={binding.id}
            className="row"
            data-testid={`keybinding-custom-${binding.id}`}
            style={{ padding: "var(--sp-2)", gap: "var(--sp-2)", alignItems: "flex-start" }}
          >
            <div className="col grow" style={{ gap: "var(--sp-0)", minWidth: 0 }}>
              <div className="row" style={{ gap: "var(--sp-2)" }}>
                <span style={{ width: ACTION_COLUMN, flex: "none" }}>
                  {customBindingLabel(binding)}
                </span>
                <kbd data-testid={`keybinding-custom-chord-${binding.id}`}>
                  {formatChord(binding.keys)}
                </kbd>
                <span className="meta">
                  {KEY_CONTEXTS.find(([id]) => id === binding.when)?.[1] ?? binding.when}
                </span>
              </div>
              {binding.performable && (
                <div className="meta">
                  Falls through to the program when there is nothing for it to do.
                </div>
              )}
              {ACTION_STATUS[binding.action]?.where !== "window" && (
                <div className="meta tone-amber" style={{ textWrap: "pretty" }}>
                  {binding.action} is not an action this build dispatches, so these keys do
                  nothing. Removing the row changes only what is stored.
                </div>
              )}
            </div>
            <button
              className="btn"
              data-testid={`keybinding-custom-remove-${binding.id}`}
              onClick={() => useWorkspace.getState().removeCustomKeybinding(binding.id)}
            >
              Remove
            </button>
          </div>
        ))}

        <div
          className="col"
          data-testid="keybinding-custom-composer"
          style={{ padding: "var(--sp-2)", gap: "var(--sp-2)" }}
        >
          <div className="row" style={{ gap: "var(--sp-2)", flexWrap: "wrap", alignItems: "center" }}>
            <select
              data-testid="keybinding-custom-action"
              aria-label={t("settings.field.action")}
              value={action}
              onChange={(e) => {
                setAction(e.target.value);
                // The flag belongs to the action that was showing when it was ticked;
                // carrying it to one that cannot answer it would store a decoration.
                setPerformable(false);
                setNote(null);
              }}
            >
              {PARAMETERIZED_ACTIONS.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
              {AUTHORABLE_STOCK.map((binding) => (
                <option key={binding.id} value={binding.id}>
                  {binding.label}
                </option>
              ))}
            </select>
            {parameterized && (
              <input
                data-testid="keybinding-custom-arg"
                aria-label={t("settings.field.argument")}
                value={arg}
                onChange={(e) => setArg(e.target.value)}
                spellCheck={false}
                style={{ width: "8ch" }}
              />
            )}
            <select
              data-testid="keybinding-custom-when"
              aria-label={t("settings.field.scope")}
              value={when}
              onChange={(e) => {
                setWhen(e.target.value as KeyContext);
                setNote(null);
              }}
            >
              {KEY_CONTEXTS.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </div>
          {parameterized && <div className="meta">{parameterized.argHint}</div>}

          <div className="row" style={{ gap: "var(--sp-3)", flexWrap: "wrap", alignItems: "center" }}>
            <label className="row" style={{ gap: "var(--sp-1)", alignItems: "center" }}>
              <input
                type="checkbox"
                data-testid="keybinding-custom-two"
                checked={twoChord}
                onChange={(e) => {
                  setTwoChord(e.target.checked);
                  // Recorded keys are one shape or the other; a chord kept across the
                  // switch would be stored as the sequence it is not.
                  setKeys(null);
                  setFirstChord(null);
                }}
              />
              Two-chord sequence
            </label>
            {canFallThrough && (
              <label className="row" style={{ gap: "var(--sp-1)", alignItems: "center" }}>
                <input
                  type="checkbox"
                  data-testid="keybinding-custom-performable"
                  checked={performable}
                  onChange={(e) => setPerformable(e.target.checked)}
                />
                Fall through when there is nothing to do
              </label>
            )}
            <button
              className="btn"
              data-testid="keybinding-custom-record"
              onClick={() => {
                const store = useWorkspace.getState();
                if (recording) {
                  setFirstChord(null);
                  store.setRecordingBinding(null);
                  return;
                }
                setNote(null);
                setKeys(null);
                setFirstChord(null);
                store.setRecordingBinding(CUSTOM_RECORDING);
              }}
            >
              {recording ? "Cancel" : twoChord ? "Record sequence" : "Record chord"}
            </button>
            {keys !== null && <kbd data-testid="keybinding-custom-keys">{formatChord(keys)}</kbd>}
            <button className="btn btn-primary" data-testid="keybinding-custom-add" onClick={add}>
              Add binding
            </button>
          </div>

          {recording && (
            <div className="meta" data-testid="keybinding-custom-recording">
              {firstChord === null
                ? twoChord
                  ? t("settings.binding.pressFirst")
                  : t("settings.binding.pressChord")
                : `${formatChord(firstChord)} pending. Press the second chord: it may be a ` +
                  `bare key, read only while the first is held. Escape cancels.`}
            </div>
          )}

          {note && (
            <div
              className={`meta ${note.tone === "refused" ? "tone-red" : "tone-amber"}`}
              data-testid="keybinding-custom-note"
              style={{ textWrap: "pretty" }}
            >
              {note.text}
            </div>
          )}
        </div>
      </div>
    </Group>
  );
}

/**
 * The keybinding editor.
 *
 * Three things here are not obvious from the markup.
 *
 * **Recording has to silence the window handler.** This panel is an overlay, and
 * `Keymap.resolve` falls back to the global bindings from any context, so a chord pressed
 * to *name* ⌘T would open a pane. `recordingBinding` lives in the store for exactly
 * that reason: `App`'s handler reads it and declines every key while it is set,
 * Escape included, so Escape cancels the recording instead of closing this panel.
 *
 * **A conflict is an audit, not a lookup.** `collidingWith` above says why.
 *
 * **A warning is not a refusal.** `reservedByTerminal` refuses a chord that would
 * swallow ordinary typing and merely warns about a Control chord readline owns. The
 * warning still commits, because `ARCHITECTURE.md`'s constraint is that a user be told
 * what they are taking from the terminal, not that they be stopped from taking it.
 *
 * **Reset deletes rather than writes.** A row reset to a literal `mod+k` would look
 * exactly the same here and would pin that user to today's chord for good, because a
 * stored chord cannot say it meant "whatever the default is". `resetKeybinding` removes
 * the entry, which is the state the merge reads as "follow the default".
 *
 * Only changes are stored, so an action left alone here keeps following the default,
 * including a default that changes in a later release.
 */
export function KeysSection() {
  const s = useWorkspace();
  const recording = s.recordingBinding;
  const [pending, setPending] = useState<PendingConflict | null>(null);
  const [note, setNote] = useState<RecorderNote | null>(null);
  const [confirmingResetAll, setConfirmingResetAll] = useState(false);

  const stored = Object.keys(s.keybindings);
  // Overrides naming an action that is no longer in the defaults. `mergeBindings`
  // hands them back rather than dropping them, and this is where they surface: a
  // chord someone chose that quietly vanished on upgrade is a decision made on their
  // behalf, and one still sitting in the settings database with nothing on screen
  // about it is worse again.
  const orphans = mergeBindings(s.keybindings).orphans;

  // A confirmation left standing over a set that has since emptied, the last row reset
  // on its own while the question was up, would come back unanswered the next time
  // something was stored, asking about a click nobody made.
  useEffect(() => {
    if (stored.length === 0) setConfirmingResetAll(false);
  }, [stored.length]);

  // `App`'s handler stays deaf while `recordingBinding` is set, and this component is
  // the only thing that can answer the key. Leaving the panel, or switching to
  // another section, mid-recording would otherwise strand the whole application with
  // no keyboard and nothing on screen saying why.
  useEffect(() => () => useWorkspace.getState().setRecordingBinding(null), []);

  useEffect(() => {
    if (recording === null) return;
    const stop = () => useWorkspace.getState().setRecordingBinding(null);

    const binding = DEFAULT_BINDINGS.find((b) => b.id === recording);
    // A recording with nothing listening for it is a workspace with no keyboard, so an
    // id nothing answers ends the recording rather than leaving it open. The global
    // hotkey field and the user-authored composer share this field: `App`'s handler
    // has one switch and all three recorders need it off, and each answers its own
    // value, so those two are left alone here.
    if (!binding) {
      if (recording !== HOTKEY_RECORDING && recording !== CUSTOM_RECORDING) stop();
      return;
    }

    const capture = (event: KeyboardEvent) => {
      event.preventDefault();
      // `stopImmediatePropagation` rather than `stopPropagation`, because `App`'s
      // handler is on this same node and `stopPropagation` does not reach a sibling
      // listener. Which of the two runs first is registration order, and `App`
      // re-registers whenever the bindings change; it declines the key by reading
      // `recordingBinding`, which the lines below clear on commit, so running second
      // would leave it resolving the chord that had just been recorded. This does not
      // depend on the order either way.
      event.stopImmediatePropagation();

      const chord = chordFromEvent(event);
      // A modifier held on its own is the start of a chord and not one yet.
      if (chord === null) return;

      // Bare Escape leaves, which is the one chord this editor cannot record. That is
      // the trade: a recorder with no keyboard way out is worse, and every Escape
      // chord carrying a modifier still records normally.
      if (chord === "escape") {
        stop();
        return;
      }

      const parsed = parseChord(chord);
      // `chordFromEvent` writes chords `parseChord` reads, so this does not happen;
      // waiting for another key is the harmless answer if it ever does.
      if (!parsed) return;

      const reserved = reservedByTerminal(parsed, binding.when);
      if (reserved && "refused" in reserved) {
        setNote({ id: binding.id, tone: "refused", text: reserved.refused });
        stop();
        return;
      }
      const warning = reserved?.warning ?? null;

      const rivals = collidingWith(
        binding.id,
        chord,
        useWorkspace.getState().keybindings,
        useWorkspace.getState().customKeybindings,
      );
      if (rivals.length > 0) {
        setNote(null);
        setPending({ id: binding.id, keys: chord, rivals, warning });
        stop();
        return;
      }

      useWorkspace.getState().setKeybinding(binding.id, chord);
      setNote(warning ? { id: binding.id, tone: "taken", text: warning } : null);
      stop();
    };

    window.addEventListener("keydown", capture, { capture: true });
    return () => window.removeEventListener("keydown", capture, { capture: true });
  }, [recording]);

  return (
    <div className="col" style={{ gap: "var(--sp-5)" }}>
      {/* First, because it is the only chord here that works when Tervin does not have
          the keyboard, and the only one whose absence is the shipped default. */}
      <GlobalHotkeyField />

      {KEY_CONTEXTS.map(([context, label, hint]) => (
        <Group key={context} label={label} hint={hint}>
          <div className="field-list">
            {DEFAULT_BINDINGS.filter((b) => b.when === context).map((binding) => {
              const override = s.keybindings[binding.id];
              const keys = override === undefined ? binding.keys : override;
              const status = ACTION_STATUS[binding.id];
              const elsewhere =
                status === undefined || status.where === "window"
                  ? null
                  : status.where === "component"
                    ? status.note
                    : status.reason;

              return (
                <div
                  key={binding.id}
                  className="row"
                  style={{
                    padding: "var(--sp-2)",
                    gap: "var(--sp-2)",
                    alignItems: "flex-start",
                  }}
                >
                  <div className="col grow" style={{ gap: "var(--sp-0)", minWidth: 0 }}>
                    <div className="row" style={{ gap: "var(--sp-2)" }}>
                      <span style={{ width: ACTION_COLUMN, flex: "none" }}>{binding.label}</span>
                      {keys === null ? (
                        <span className="meta" data-testid={`keybinding-chord-${binding.id}`}>
                          Not bound
                        </span>
                      ) : (
                        <kbd data-testid={`keybinding-chord-${binding.id}`}>
                          {formatChord(keys)}
                        </kbd>
                      )}
                      {/* What Reset returns the row to, printed rather than left for
                          the user to find out by pressing the button. A changed row is
                          the only place the default is otherwise unreadable. */}
                      {keys !== binding.keys && (
                        <span className="meta">Default {formatChord(binding.keys)}</span>
                      )}
                    </div>

                    {elsewhere && (
                      <div className="meta" style={{ textWrap: "pretty" }}>
                        {elsewhere}
                      </div>
                    )}

                    {recording === binding.id && (
                      <div className="meta" data-testid="keybinding-recording">
                        Press the chord for {binding.label}. Escape cancels.
                      </div>
                    )}

                    {note?.id === binding.id && (
                      <div
                        className={`meta ${note.tone === "refused" ? "tone-red" : "tone-amber"}`}
                        data-testid="keybinding-note"
                        style={{ textWrap: "pretty" }}
                      >
                        {note.text}
                      </div>
                    )}

                    {pending?.id === binding.id && (
                      <div
                        className="col"
                        data-testid="keybinding-conflict"
                        style={{ gap: "var(--sp-2)", marginTop: "var(--sp-1)" }}
                      >
                        <span style={{ textWrap: "pretty" }}>
                          {formatChord(pending.keys)} is{" "}
                          {pending.rivals.map(labelFor).join(" and ")}. Two actions on one
                          chord in the same scope resolve by list order, which is not
                          something you can see, so this is not stored until you answer.
                        </span>
                        <div className="row" style={{ gap: "var(--sp-2)" }}>
                          <button
                            className="btn"
                            data-testid="keybinding-conflict-retry"
                            onClick={() => {
                              setPending(null);
                              useWorkspace.getState().setRecordingBinding(binding.id);
                            }}
                          >
                            Record a different chord
                          </button>
                          <button
                            className="btn btn-primary"
                            data-testid="keybinding-conflict-take"
                            onClick={() => {
                              // The loser is unbound rather than left alone, so the
                              // collision is resolved instead of stored: with both
                              // bindings in the map, which one answered would depend on
                              // list order.
                              //
                              // One patch rather than a call per row. Two writes issued
                              // in the same tick reach the settings database in the
                              // order a thread pool decides, and the earlier one still
                              // has the rival bound, so a race lands the exact state
                              // the sentence above says is not stored until you answer.
                              const patch: BindingOverrides = { [pending.id]: pending.keys };
                              for (const rival of pending.rivals) patch[rival] = null;
                              useWorkspace.getState().setKeybindings(patch);
                              const names = pending.rivals.map(labelFor).join(" and ");
                              const lost = `${names} ${pending.rivals.length === 1 ? "is" : "are"} now unbound.`;
                              setNote({
                                id: pending.id,
                                tone: "taken",
                                text: pending.warning ? `${lost} ${pending.warning}` : lost,
                              });
                              setPending(null);
                            }}
                          >
                            Take it
                          </button>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Only on a row that has something to undo. Not a disabled control
                      on the rest: a row nobody has changed has no stored entry to
                      remove, and a greyed button on forty rows would be forty
                      invitations to press something that could not do anything. What
                      keeps its absence from being silent is the sentence at the foot
                      of the section, which says once what the missing button means. */}
                  {binding.id in s.keybindings && (
                    <button
                      className="btn"
                      data-testid={`keybinding-reset-${binding.id}`}
                      onClick={() => {
                        // The row's own note describes a chord that is about to stop
                        // being in force; a neighbour's is left alone.
                        if (note?.id === binding.id) setNote(null);
                        if (pending?.id === binding.id) setPending(null);
                        useWorkspace.getState().resetKeybinding(binding.id);
                      }}
                    >
                      Reset
                    </button>
                  )}

                  <button
                    className="btn"
                    data-testid={`keybinding-record-${binding.id}`}
                    onClick={() => {
                      const store = useWorkspace.getState();
                      if (recording === binding.id) {
                        store.setRecordingBinding(null);
                        return;
                      }
                      setNote(null);
                      setPending(null);
                      store.setRecordingBinding(binding.id);
                    }}
                  >
                    {recording === binding.id ? "Cancel" : "Record"}
                  </button>
                </div>
              );
            })}
          </div>
        </Group>
      ))}

      <CustomBindingsField />

      {orphans.length > 0 && (
        <Group
          label={t("settings.label.orphanBindings")}
          // They are here rather than discarded on upgrade because a chord you chose
          // disappearing without a word is a decision made for you. The reason this
          // field exists at all, which the field's own presence is the evidence for.
          hint={t("settings.orphanBindings.hint")}
        >
          <div className="field-list">
            {orphans.map((id) => {
              const keys = s.keybindings[id];
              return (
                <div
                  key={id}
                  className="row"
                  data-testid={`keybinding-orphan-${id}`}
                  style={{
                    padding: "var(--sp-2)",
                    gap: "var(--sp-2)",
                    alignItems: "center",
                  }}
                >
                  {/* The stored id, because there is no label to show: the table that
                      held one is the table this id has fallen out of. */}
                  <span className="mono grow" style={{ minWidth: 0 }}>
                    {id}
                  </span>
                  {keys ? <kbd>{formatChord(keys)}</kbd> : <span className="meta">Not bound</span>}
                  <button
                    className="btn"
                    data-testid={`keybinding-orphan-remove-${id}`}
                    onClick={() => useWorkspace.getState().resetKeybinding(id)}
                  >
                    Remove
                  </button>
                </div>
              );
            })}
          </div>
        </Group>
      )}

      {/* Two claims out of four sentences. What went was the pair explaining the Reset
          button's own absence: a row you have not changed has nothing to undo, and
          resetting removes the stored change rather than writing the default into it,
          which describes the buttons above rather than telling a reader anything they
          could act on. What stays is what is stored and what happens to a chord Tervin
          does not answer, the second of which is the invariant that keeps vim, emacs and
          readline usable and is not something the table itself shows. */}
      <div className="meta" style={{ maxWidth: "68ch", textWrap: "pretty" }}>
        Only the rows you change are stored; the rest follow Tervin's defaults. A chord
        Tervin does not answer reaches the program in the pane untouched.
      </div>

      {stored.length > 0 &&
        (confirmingResetAll ? (
          <div className="col" style={{ gap: "var(--sp-2)", maxWidth: "68ch" }}>
            <span style={{ textWrap: "pretty" }}>
              Remove all {stored.length} stored{" "}
              {stored.length === 1 ? "change" : "changes"} and go back to Tervin's
              defaults? There is no undo.
            </span>
            <div className="row" style={{ gap: "var(--sp-2)" }}>
              <button
                className="btn"
                data-testid="keybindings-reset-all-confirm"
                onClick={() => {
                  setNote(null);
                  setPending(null);
                  setConfirmingResetAll(false);
                  useWorkspace.getState().resetAllKeybindings();
                }}
              >
                Reset everything
              </button>
              <button
                className="btn"
                data-testid="keybindings-reset-all-cancel"
                onClick={() => setConfirmingResetAll(false)}
              >
                Keep them
              </button>
            </div>
          </div>
        ) : (
          <div className="row" style={{ gap: "var(--sp-2)", alignItems: "center" }}>
            {/* Secondary, and asked twice. `DESIGN.md` allows one primary per view and
                this is not it: the frequent thing here is recording a chord, not
                discarding every chord at once. The confirmation is for the same reason:
                a row can be recorded again in seconds and a whole table cannot. */}
            <button
              className="btn"
              data-testid="keybindings-reset-all"
              onClick={() => setConfirmingResetAll(true)}
            >
              Reset all keybindings
            </button>
            <span className="meta">
              {stored.length} stored {stored.length === 1 ? "change" : "changes"}.
            </span>
          </div>
        ))}
    </div>
  );
}
