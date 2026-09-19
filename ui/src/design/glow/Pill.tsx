/**
 * The status pill: the word, and the colour on it.
 *
 * `docs/DESIGN.md`'s first component rule is that a state reads as a word (`waiting`,
 * `running`, `done`, `failed`, `paused`) with the colour reinforcing it and never
 * replacing it. So the label is a required prop and there is no code path that draws a
 * pill without one. The dot is `aria-hidden` for the same reason from the other side: it
 * is the colour *on* the word, so announcing it would say the state twice.
 *
 * **The label is the caller's rather than derived from the state**, and that is the one
 * design decision here worth arguing. A table from state to word would make "waiting on
 * you" the only sentence a waiting pill can say, and the Threads list needs "waiting on
 * Alex" without an eleventh state existing. The state chooses the colour; the caller writes
 * the sentence.
 *
 * **`data-live` is what makes three of the ten legible to the design scans.** Running,
 * waiting on you and a spec that is executing glow and pulse; the other eight are still.
 * `design/live.ts` closes the list of selectors a glow or a loop may be read from, and
 * `.is-executing` is not one of them, so a rule keyed on the state class alone would be a
 * glow the scan cannot see is live. The attribute is on that list, it is written here for
 * exactly those three, and `base.css`'s reduced-motion block already stops it.
 *
 * **The state alone was not enough, and the `live` prop is what the shortfall cost.** The
 * word a pill carries is the caller's, so a caller can put a word on `running` that names a
 * mode rather than an activity, and the dock did: its two "Live" pills mean the playhead is
 * on the present, which is true of an empty fleet. The first end-to-end run under the v3
 * shell caught it as two loops beside "No agents running". `design/motion.test.ts` could
 * not: it reads the stylesheet, where the rule is correctly written under `[data-live]`,
 * and nothing there says which elements a component hands the attribute to.
 */

/**
 * The ten words a pill can carry.
 *
 * `Components.dc.html`'s `V.pills` has eleven rows and this union has ten members, which is
 * not a state missing: `done` is in that table twice, once as a task's state and once as a
 * spec's, and both rows draw the same word in the same green. Eleven rows, ten states.
 */
export type PillState =
  | "running"
  | "waiting"
  | "done"
  | "failed"
  | "paused"
  | "held"
  | "draft"
  | "clarifying"
  | "approved"
  | "executing";

/**
 * The three states that are the statement rather than a record of one.
 *
 * Something is happening *now* in each: an agent is working, a person is being waited on, a
 * spec is running. `done`, `failed` and `paused` describe a thing that has stopped, and
 * `held`, `draft`, `clarifying` and `approved` describe a position rather than an activity.
 * A loop on any of those would be motion beside text somebody is reading with nothing
 * behind it.
 *
 * `approved` is the near miss worth naming: it takes running's cyan and does not glow,
 * because a spec that has been approved is waiting to start rather than started.
 */
const LIVE: ReadonlySet<PillState> = new Set<PillState>(["running", "waiting", "executing"]);

/**
 * Which of the design's two type registers the word is set in.
 *
 * `sentence` is the component sheet's and is the default: the interface face at 11.5px,
 * sentence case, with the state colour tinting the ground under it. `machine` is the
 * artboard's: the chrome's mono at 10.5px, uppercase, tracked, and no fill.
 *
 * **Both are the design's and neither is a correction of the other.** `Components.dc.html`
 * and `Tervin.dc.html`'s Board card draw the first; the Threads card, the Block header,
 * the Agents row and the dock's two Live pills draw the second. A union rather than a
 * boolean because that is what it is — two registers, each named — and because
 * `machine={false}` would read as a claim that the word is not machine vocabulary rather
 * than as a choice about type.
 */
export type PillRegister = "sentence" | "machine";

export interface PillProps {
  state: PillState;
  /** The word the reader sees. Required: a pill without one is a colour with no meaning. */
  label: string;
  /**
   * The type register. Omitted, the component sheet's, which is what every pill in this
   * product was drawn in before the artboard's second one was read out.
   */
  register?: PillRegister;
  /**
   * Whether the thing this word names is happening now, for a caller whose word is a mode.
   *
   * Omitted, the state answers, which is right for the ten states themselves. Passing
   * `false` takes the glow and the pulse off a pill whose state says running while nothing
   * is: the dock's two "Live" pills are that case, and each is a fact about the playhead
   * rather than about the fleet.
   *
   * It only ever narrows. `true` on `done` would be a loop beside a word saying the work
   * stopped, and the check below is `!== false` rather than a default so no caller can
   * light one up: the state remains the whole of what may glow, and this decides whether
   * one of the three actually is.
   */
  live?: boolean;
}

export function Pill({ state, label, live, register = "sentence" }: PillProps) {
  return (
    <span
      className={`glow-pill is-${state}${register === "machine" ? " is-machine" : ""}`}
      data-live={LIVE.has(state) && live !== false ? "" : undefined}
    >
      {/* `dot` as well as the Glow class: wearing the shared one puts this inside
          `design/dots.test.ts`'s walk, which requires every dot in the product to declare
          whether it is the state or only the colour on it. This one is the colour. */}
      <span className="dot glow-pill-dot" aria-hidden="true" />
      {label}
    </span>
  );
}
