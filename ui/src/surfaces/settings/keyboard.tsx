/**
 * The keyboard: the global summon chord, the custom bindings, and the table of every
 * action Tervin has.
 *
 * It is not one of the design's eight sections and it is not Appearance either: a chord
 * table is not how the window looks. It is drawn under Advanced, which is where the
 * sections that map onto none of the eight keep their home.
 */

import { useEffect, useState } from "react";
import { ghosttyLayer } from "../../lib/ghostty";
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
  toAccelerator,
  type BindingOverrides,
  type CustomBinding,
  type KeyContext,
} from "../../lib/keymap";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { GroupedSelect, ITEM, LIST, LabelledInput, NOTE } from "./bodyparts";
import { ACTION_COLUMN, ChoiceRow, Group, SwitchRow } from "./controls";
import { FromGhostty } from "./ghostty";
import { QuickTerminalLook } from "./quickterminal";
import { loadIgnoredSuggestions, setSuggestionIgnored, useIgnoredSuggestions } from "../../lib/ignoredsuggestions";
import type { OptionAsMeta } from "../../lib/optionmeta";
import { TMUX_KEYS_ABSENT } from "../../lib/tmuxkeys";
import { collidingWith, labelFor, shadowedByGlobalHotkey } from "./useSettings";

/** The commands the person said not to suggest again, each with the way back (#972). */
function IgnoredSuggestions() {
  const ignored = useIgnoredSuggestions();
  useEffect(loadIgnoredSuggestions, []);
  if (!ignored || ignored.size === 0) return null;
  return (
    <div>
      <div className={NOTE}>Commands you stopped Tervin suggesting, in every project.</div>
      <ul className={LIST} aria-label="Commands not suggested" data-testid="ignored-suggestions">
        {[...ignored].map((command) => (
          <li key={command} className={ITEM}>
            <code className="min-w-0 flex-1 font-mono text-xs [overflow-wrap:anywhere]">{command}</code>
            <Button
              size="sm"
              variant="outline"
              aria-label={`Suggest ${command} again`}
              onClick={() => void setSuggestionIgnored(command, false)}
            >
              Suggest again
            </Button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** What each Option choice does, said under the row. */
const OPTION_AS_META_WHY: Record<OptionAsMeta, string> = {
  both: "Either Option key sends Meta, so ⌥B moves back a word in the shell.",
  left: "Left Option sends Meta; right Option types the character your layout puts there.",
  right: "Right Option sends Meta; left Option types the character your layout puts there.",
  none: "Option types the character your layout puts there; no key sends Meta.",
};

/**
 * What `recordingBinding` holds while the global hotkey is being recorded.
 *
 * Not an action id (there is no binding with this id and `mergeBindings` would call it
 * an orphan) but the same field, because the reader that matters is `App`'s window
 * handler and it has one switch. Both recorders are mounted together in this section,
 * and each answers only its own value.
 */
const HOTKEY_RECORDING = "hotkey.summon";

/** One of the host's two chord slots, and everything this field needs to draw it. */
interface ChordSlot {
  /** What `recordingBinding` holds while this slot is being recorded. */
  recording: string;
  /** The prefix of every test id the field draws, so the two fields never share one. */
  testId: string;
  label: string;
  hint: string;
  /** What a recording asks for, named so two recorders on one page cannot be confused. */
  prompt: string;
  status: () => Promise<api.HotkeyStatus>;
  set: (accelerator: string | null) => Promise<api.HotkeyStatus>;
}

const SUMMON_SLOT: ChordSlot = {
  recording: HOTKEY_RECORDING,
  testId: "hotkey",
  label: t("settings.label.globalHotkey"),
  hint: t("settings.hotkey.hint"),
  prompt: "Press the chord for the global hotkey. Escape cancels.",
  status: () => api.hotkeyStatus(),
  set: (accelerator) => api.hotkeySet(accelerator),
};

/**
 * The quick terminal's chord. A second slot rather than a second kind of field: the host
 * holds both the same way, and each draws its own status, so a refusal of one is never
 * read as the state of the other. The host refuses the summon chord's own chord here with
 * a sentence, and this field shows that sentence like any other refusal.
 */
const QUICK_SLOT: ChordSlot = {
  recording: "hotkey.quick",
  testId: "quick-hotkey",
  label: t("settings.label.quickTerminalHotkey"),
  hint: t("settings.quickHotkey.hint"),
  prompt: "Press the chord for the quick terminal. Escape cancels.",
  status: () => api.quickTerminalStatus(),
  set: (accelerator) => api.quickTerminalSetChord(accelerator),
};

const CHORD_SLOTS = [SUMMON_SLOT, QUICK_SLOT];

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
function GlobalHotkeyField({ slot }: { slot: ChordSlot }) {
  const s = useWorkspace();
  const recording = s.recordingBinding === slot.recording;
  const [status, setStatus] = useState<api.HotkeyStatus | null>(null);
  const [unreadable, setUnreadable] = useState<string | null>(null);
  const [note, setNote] = useState<{ tone: "refused" | "taken"; text: string } | null>(null);

  useEffect(() => {
    let live = true;
    void slot
      .status()
      .then((next) => {
        if (live) setStatus(next);
      })
      .catch((e: unknown) => {
        if (live) setUnreadable(describeError(e));
      });
    return () => {
      live = false;
    };
  }, [slot]);

  // Only ours. `KeysSection` clears its own on unmount for the same reason, which is that a
  // recording left set is a workspace whose keyboard answers nothing, and clearing
  // unconditionally here would cancel a binding recording that had just started.
  useEffect(
    () => () => {
      if (useWorkspace.getState().recordingBinding === slot.recording) {
        useWorkspace.getState().setRecordingBinding(null);
      }
    },
    [slot],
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
      void slot
        .set(accelerator)
        .then((next) => {
          setStatus(next);
          setNote(
            shadowed.length === 0
              ? null
              : {
                  tone: "taken",
                  text:
                    `${formatChord(chord)} is also ${shadowed.map((id) => labelFor(id, useWorkspace.getState().customKeybindings)).join(" and ")} ` +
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
  }, [recording, slot]);

  const accelerator = status?.accelerator ?? null;
  const chord = accelerator === null ? null : chordFromAccelerator(accelerator);

  return (
    <Group
      label={slot.label}
      // Unset until you set one, and the reason is a comment now: a hotkey chosen on
      // your behalf takes the chord from whatever already had it without asking, which
      // argues for the default rather than telling a reader anything about pressing
      // Record. "Not set" is drawn in the control's own column either way.
      hint={slot.hint}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <span data-testid={`${slot.testId}-chord`} className="flex min-w-0 items-center gap-2">
          {unreadable !== null ? (
            <span className="text-xs text-destructive">The host could not be asked: {unreadable}</span>
          ) : status === null ? (
            <span className={NOTE}>Reading the setting…</span>
          ) : accelerator === null ? (
            <span className={NOTE}>Not set</span>
          ) : chord === null ? (
            // A stored value this build cannot read. Named rather than drawn as a
            // blank: it is a chord somebody chose, and clearing it is a decision.
            <span className="text-xs text-destructive">
              {accelerator} is stored and this build cannot read it. Clear it, or record
              another chord.
            </span>
          ) : (
            <>
              <Kbd>{formatChord(chord)}</Kbd>
              {status.registered ? (
                <span className={NOTE}>registered with the system</span>
              ) : (
                <span className="text-xs text-destructive">
                  not registered{status.problem ? `: ${status.problem}` : ""}
                </span>
              )}
            </>
          )}
        </span>

        {unreadable === null && (
          <Button
            variant="outline"
            size="sm"
            data-testid={`${slot.testId}-record`}
            onClick={() => {
              const store = useWorkspace.getState();
              if (recording) {
                store.setRecordingBinding(null);
                return;
              }
              setNote(null);
              store.setRecordingBinding(slot.recording);
            }}
          >
            {recording ? "Cancel" : "Record"}
          </Button>
        )}

        {/* Only when there is something to clear. A greyed button beside "Not set"
            would be an invitation to press something that cannot do anything. */}
        {accelerator !== null && (
          <Button
            variant="ghost"
            size="sm"
            data-testid={`${slot.testId}-clear`}
            onClick={() => {
              setNote(null);
              void slot
                .set(null)
                .then(setStatus)
                .catch((e: unknown) => setNote({ tone: "refused", text: describeError(e) }));
            }}
          >
            Clear
          </Button>
        )}
      </div>

      {recording && (
        <div className={NOTE} data-testid={`${slot.testId}-recording`}>
          {slot.prompt}
        </div>
      )}

      {note && (
        <div
          className={note.tone === "refused" ? "text-xs text-destructive" : "text-xs text-foreground"}
          data-testid={`${slot.testId}-note`}
        >
          {note.text}
        </div>
      )}

      {status?.registered && (
        <div className={NOTE} data-testid={`${slot.testId}-caveat`}>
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
      ].map((id) => labelFor(id, useWorkspace.getState().customKeybindings));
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
      <div className={LIST}>
        {s.customKeybindings.map((binding) => (
          <div
            key={binding.id}
            data-testid={`keybinding-custom-${binding.id}`}
            className={`${ITEM} items-start`}
          >
            <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex min-w-0 items-center gap-2">
                <span style={{ width: ACTION_COLUMN }} className="flex-none">
                  {customBindingLabel(binding)}
                </span>
                <Kbd data-testid={`keybinding-custom-chord-${binding.id}`}>
                  {formatChord(binding.keys)}
                </Kbd>
                <span className={NOTE}>
                  {KEY_CONTEXTS.find(([id]) => id === binding.when)?.[1] ?? binding.when}
                </span>
              </div>
              {binding.performable && (
                <div className={NOTE}>
                  Falls through to the program when there is nothing for it to do.
                </div>
              )}
              {ACTION_STATUS[binding.action]?.where !== "window" && (
                <div className="text-xs text-foreground">
                  {binding.action} is not an action this build dispatches, so these keys do
                  nothing. Removing the row changes only what is stored.
                </div>
              )}
            </div>
            <Button
              variant="ghost"
              size="sm"
              data-testid={`keybinding-custom-remove-${binding.id}`}
              onClick={() => useWorkspace.getState().removeCustomKeybinding(binding.id)}
            >
              Remove
            </Button>
          </div>
        ))}

        <div data-testid="keybinding-custom-composer" className="flex min-w-0 flex-col gap-2 px-3 py-2">
          <div className="flex min-w-0 flex-wrap items-end gap-2">
            {/* Two groups, which is what the native select drew as two runs of options
                with nothing between them: an action that takes an argument, and an action
                that does not. Glow's `Select` gives the division a heading, so the reader
                is told what the argument field beside it is for before they have to
                discover it by picking a row. */}
            <div data-testid="keybinding-custom-action">
              <GroupedSelect
                label={t("settings.field.action")}
                placeholder={t("settings.field.action")}
                value={action}
                onChange={(id) => {
                  setAction(id);
                  // The flag belongs to the action that was showing when it was ticked;
                  // carrying it to one that cannot answer it would store a decoration.
                  setPerformable(false);
                  setNote(null);
                }}
                groups={[
                  {
                    label: "Takes an argument",
                    rows: PARAMETERIZED_ACTIONS.map((entry) => ({ id: entry.id, label: entry.name })),
                  },
                  {
                    label: "Stock actions",
                    rows: AUTHORABLE_STOCK.map((binding) => ({ id: binding.id, label: binding.label })),
                  },
                ]}
              />
            </div>
            {parameterized && (
              <LabelledInput
                label={t("settings.field.argument")}
                className="w-[16ch]"
                testId="keybinding-custom-arg"
                value={arg}
                onChange={setArg}
              />
            )}
            <div data-testid="keybinding-custom-when">
              <GroupedSelect
                label={t("settings.field.scope")}
                placeholder={t("settings.field.scope")}
                value={when}
                onChange={(id) => {
                  setWhen(id as KeyContext);
                  setNote(null);
                }}
                groups={[
                  {
                    label: "Scope",
                    rows: KEY_CONTEXTS.map(([id, name]) => ({ id, label: name })),
                  },
                ]}
              />
            </div>
          </div>
          {parameterized && <div className={NOTE}>{parameterized.argHint}</div>}

          <div className="flex min-w-0 flex-wrap items-center gap-3">
            {/* Both are switches rather than form checkboxes: each is a two-position
                answer that takes effect on the composer as it is pressed, which is what
                Glow's `Toggle` is, and the row beside it draws the name. */}
            <SwitchRow
              on={twoChord}
              label="Two-chord sequence"
              testId="keybinding-custom-two"
              onChange={(next) => {
                setTwoChord(next);
                // Recorded keys are one shape or the other; a chord kept across the
                // switch would be stored as the sequence it is not.
                setKeys(null);
                setFirstChord(null);
              }}
            />
            {canFallThrough && (
              <SwitchRow
                on={performable}
                label="Fall through when there is nothing to do"
                testId="keybinding-custom-performable"
                onChange={setPerformable}
              />
            )}
            <Button
              variant="outline"
              size="sm"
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
            </Button>
            {keys !== null && <Kbd data-testid="keybinding-custom-keys">{formatChord(keys)}</Kbd>}
            <Button data-testid="keybinding-custom-add" onClick={add}>
              Add binding
            </Button>
          </div>

          {recording && (
            <div className={NOTE} data-testid="keybinding-custom-recording">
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
              className={note.tone === "refused" ? "text-xs text-destructive" : "text-xs text-foreground"}
              data-testid="keybinding-custom-note"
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
  const { taken } = ghosttyLayer(s.ghostty.read?.keys ?? [], s.keybindings, s.customKeybindings);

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
      if (!CHORD_SLOTS.some((slot) => slot.recording === recording) && recording !== CUSTOM_RECORDING)
        stop();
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
    <div className="flex min-w-0 flex-col gap-5">
      {/* First, because it is the only chord here that works when Tervin does not have
          the keyboard, and the only one whose absence is the shipped default. */}
      <GlobalHotkeyField slot={SUMMON_SLOT} />
      <GlobalHotkeyField slot={QUICK_SLOT} />
      <QuickTerminalLook />

      <Group label="Option as Meta">
        <ChoiceRow
          label="Option as Meta"
          options={[
            { id: "both" as const, label: "Both" },
            { id: "left" as const, label: "Left" },
            { id: "right" as const, label: "Right" },
            { id: "none" as const, label: "Neither" },
          ]}
          value={s.appearance.optionAsMeta}
          onChange={(optionAsMeta) => s.setAppearance({ optionAsMeta })}
          why={OPTION_AS_META_WHY[s.appearance.optionAsMeta]}
        />
        <FromGhostty field="optionAsMeta" />
      </Group>

      <Group label="Completions" hint={t("settings.completions.where")}>
        <ChoiceRow
          label="Show completions"
          options={[
            { id: "key" as const, label: "⌘E only" },
            { id: "tab" as const, label: "On Tab" },
            { id: "typing" as const, label: "While typing" },
          ]}
          value={s.appearance.completions}
          onChange={(completions) => s.setAppearance({ completions })}
          why={t(`settings.completions.${s.appearance.completions}`)}
        />
      </Group>

      <Group label={t("settings.label.tmuxKeys")}>
        <SwitchRow
          on={s.appearance.tmuxKeys}
          onChange={(tmuxKeys) => s.setAppearance({ tmuxKeys })}
          label={t("settings.tmuxKeys.switch")}
          hint={t("settings.tmuxKeys.hint")}
          testId="tmux-keys"
        />
        {s.appearance.tmuxKeys && (
          <p className={NOTE} data-testid="tmux-keys-absent">
            {t("settings.tmuxKeys.absent", { keys: TMUX_KEYS_ABSENT.join("  ") })}
          </p>
        )}
      </Group>

      {/* #567. Here rather than in the tables below because the accept key is a bare key,
          which the binding editor refuses in a pane: it is taken only while a suggestion is
          drawn, at the end of the line, where it would otherwise move nothing. */}
      <Group label="Inline suggestions">
        <SwitchRow
          on={s.appearance.inlineSuggestions}
          onChange={(inlineSuggestions) => s.setAppearance({ inlineSuggestions })}
          label="Suggest from this project's history"
          hint="Draws the rest of a command run in this project, dim after the cursor at a prompt the shell marked. Nothing is typed until you press the accept key, and nothing from another project is offered."
          testId="inline-suggestions"
        />
        <ChoiceRow
          label="Accept a suggestion with"
          options={[
            { id: "right" as const, label: "→" },
            { id: "end" as const, label: "End" },
            { id: "ctrl+f" as const, label: "⌃F" },
          ]}
          value={s.appearance.suggestionAcceptKey}
          onChange={(suggestionAcceptKey) => s.setAppearance({ suggestionAcceptKey })}
          why="The key types the suggestion only while one is drawn; otherwise it reaches the shell as always. The chords that take one word and stop a suggestion are under In a terminal pane, below."
        />
        <SwitchRow
          on={s.appearance.shellSuggestions}
          onChange={(shellSuggestions) => s.setAppearance({ shellSuggestions })}
          label="Ask your shell when history has nothing"
          hint="At a pause, Tervin asks a shell it starts in this folder what completes the word, with no network. Your completion scripts run without a key press, and can run programs there. Never for another machine."
          testId="shell-suggestions"
          {...(s.appearance.inlineSuggestions
            ? { disabled: false as const }
            : { disabled: true as const, disabledReason: "Needs the suggestions above to be on." })}
        />
        <IgnoredSuggestions />
      </Group>

      {KEY_CONTEXTS.map(([context, label, hint]) => (
        <Group key={context} label={label} hint={hint}>
          <div className={LIST}>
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
                <div key={binding.id} className={`${ITEM} items-start`}>
                  <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex min-w-0 items-center gap-2">
                      <span style={{ width: ACTION_COLUMN }} className="flex-none">
                        {binding.label}
                      </span>
                      {/* Empty is a default with no chord of its own, which reads the same
                          as one unbound here: there is no key to draw. */}
                      {keys === null || keys === "" ? (
                        <span className={NOTE} data-testid={`keybinding-chord-${binding.id}`}>
                          Not bound
                        </span>
                      ) : (
                        <Kbd data-testid={`keybinding-chord-${binding.id}`}>
                          {formatChord(keys)}
                        </Kbd>
                      )}
                      {/* What Reset returns the row to, printed rather than left for
                          the user to find out by pressing the button. A changed row is
                          the only place the default is otherwise unreadable. */}
                      {keys !== binding.keys && (
                        <span className={NOTE}>
                          {binding.keys === "" ? "No default" : `Default ${formatChord(binding.keys)}`}
                        </span>
                      )}
                    </div>

                    {taken[binding.id] && (
                      <div className={NOTE} data-testid={`keybinding-ghostty-${binding.id}`}>
                        {t("settings.ghostty.keyTaken", { name: taken[binding.id]! })}
                      </div>
                    )}

                    {elsewhere && (
                      <div className={NOTE}>
                        {elsewhere}
                      </div>
                    )}

                    {recording === binding.id && (
                      <div className={NOTE} data-testid="keybinding-recording">
                        Press the chord for {binding.label}. Escape cancels.
                      </div>
                    )}

                    {note?.id === binding.id && (
                      <div
                        className={
                          note.tone === "refused" ? "text-xs text-destructive" : "text-xs text-foreground"
                        }
                        data-testid="keybinding-note"
                      >
                        {note.text}
                      </div>
                    )}

                    {pending?.id === binding.id && (
                      <div data-testid="keybinding-conflict" className="mt-1 flex min-w-0 flex-col gap-2">
                        <span>
                          {formatChord(pending.keys)} is{" "}
                          {pending.rivals.map((id) => labelFor(id, useWorkspace.getState().customKeybindings)).join(" and ")}. Two actions on one
                          chord in the same scope resolve by list order, which is not
                          something you can see, so this is not stored until you answer.
                        </span>
                        <div className="flex min-w-0 items-center gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            data-testid="keybinding-conflict-retry"
                            onClick={() => {
                              setPending(null);
                              useWorkspace.getState().setRecordingBinding(binding.id);
                            }}
                          >
                            Record a different chord
                          </Button>
                          <Button
                            size="sm"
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
                              const names = pending.rivals.map((id) => labelFor(id, useWorkspace.getState().customKeybindings)).join(" and ");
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
                          </Button>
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
                    <Button
                      variant="ghost"
                      size="sm"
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
                    </Button>
                  )}

                  <Button
                    variant="outline"
                    size="sm"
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
                  </Button>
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
          <div className={LIST}>
            {orphans.map((id) => {
              const keys = s.keybindings[id];
              return (
                <div key={id} data-testid={`keybinding-orphan-${id}`} className={ITEM}>
                  {/* The stored id, because there is no label to show: the table that
                      held one is the table this id has fallen out of. */}
                  <span className="min-h-0 min-w-0 flex-1 font-mono text-xs">{id}</span>
                  {keys ? <Kbd>{formatChord(keys)}</Kbd> : <span className={NOTE}>Not bound</span>}
                  <Button
                    variant="ghost"
                    size="sm"
                    data-testid={`keybinding-orphan-remove-${id}`}
                    onClick={() => useWorkspace.getState().resetKeybinding(id)}
                  >
                    Remove
                  </Button>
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
      <div className={`${NOTE} max-w-[68ch]`}>
        Only the rows you change are stored; the rest follow Tervin's defaults. A chord
        Tervin does not answer reaches the program in the pane untouched.
      </div>

      {stored.length > 0 &&
        (confirmingResetAll ? (
          <div className="flex min-w-0 max-w-[68ch] flex-col gap-2">
            <span>
              Remove all {stored.length} stored{" "}
              {stored.length === 1 ? "change" : "changes"} and go back to Tervin's
              defaults? Nothing puts them all back at once; Change history, in Advanced,
              puts back one at a time.
            </span>
            <div className="flex min-w-0 items-center gap-2">
              <Button
                variant="destructive"
                size="sm"
                data-testid="keybindings-reset-all-confirm"
                onClick={() => {
                  setNote(null);
                  setPending(null);
                  setConfirmingResetAll(false);
                  useWorkspace.getState().resetAllKeybindings();
                }}
              >
                Reset everything
              </Button>
              <Button
                variant="outline"
                size="sm"
                data-testid="keybindings-reset-all-cancel"
                onClick={() => setConfirmingResetAll(false)}
              >
                Keep them
              </Button>
            </div>
          </div>
        ) : (
          <div className="flex min-w-0 items-center gap-2">
            {/* Secondary, and asked twice. `DESIGN.md` allows one primary per view and
                this is not it: the frequent thing here is recording a chord, not
                discarding every chord at once. The confirmation is for the same reason:
                a row can be recorded again in seconds and a whole table cannot. */}
            <Button
              variant="outline"
              size="sm"
              data-testid="keybindings-reset-all"
              onClick={() => setConfirmingResetAll(true)}
            >
              Reset all keybindings
            </Button>
            <span className={NOTE}>
              {stored.length} stored {stored.length === 1 ? "change" : "changes"}.
            </span>
          </div>
        ))}
    </div>
  );
}
