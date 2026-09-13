/**
 * Evidence that the buffer's first line was trimmed away, for both forms of the well.
 *
 * A card follows xterm's own markers, and a marker that disposes itself is the only
 * notice either form gets that the row under it has gone. What the notice does not carry
 * is *why*, and the two reasons want opposite answers: a row trimmed off the front of the
 * scrollback leaves the rest of the Block at the top of the buffer, so the card moves down
 * to absolute line 0 and says it began before the scrollback; a row erased or deleted out
 * of the middle of the grid leaves absolute line 0 holding whatever it held before, which
 * belongs to other commands, so the card goes instead.
 *
 * **"The buffer holds every row it can" is not that evidence, and this module exists
 * because it was used as it.** A trim does leave the buffer full, so the test never said
 * anything false about a trim; it says nothing at all about the other killers. Two
 * ordinary sequences pass it:
 *
 * - `\x1b[2J`, which is what `clear` writes and what a full-screen program writes as it
 *   starts. xterm blanks each row on the grid through `_resetBufferLine`, which calls
 *   `Buffer.clearMarkers` on the row it blanks. No line is added or removed, so the buffer
 *   holds every row it can before the sequence and after it.
 * - `CSI M`, a line deletion. xterm disposes the markers inside the deleted range and
 *   inserts a blank line at the bottom of the scroll region, so the length is one short of
 *   full for the length of the disposal and back at full by the next frame. That is why
 *   this one reached form A, whose re-anchor runs a frame later, and not form B, whose
 *   classifier runs inside the disposal.
 *
 * **What is used instead is a sentinel marker on the buffer's first line.** A front trim
 * is the one event that must dispose it: `Buffer.addMarker` subtracts the trimmed amount
 * from every marker's line and disposes the ones that go below zero, and line 0 goes below
 * zero on any trim at all. A deletion disposes a marker only inside its own range, and an
 * erase only on the row it blanks, and neither of those is the buffer's first line while
 * there is a scrollback to be on the far side of.
 *
 * **Two readings, because the disposal order is not ours to choose.** Marker handlers run
 * in registration order, so a card's marker may be older than the sentinel or newer than
 * it, and in one of those orders the sentinel's own disposal has not run yet when the
 * card's does. So what is captured at the disposal is a pair, whether the sentinel had
 * already gone and how many trims had been counted, and the verdict is taken from both:
 * the sentinel was already gone, or the count moved between the capture and the reading.
 * Every reading is taken after the parse run that killed the row, which is what makes the
 * second half of that disjunction meaningful.
 *
 * **What this cannot see, written down rather than argued away.**
 *
 * - A run that trims the front *and* erases or deletes the card's row is read as a trim.
 *   The evidence is per parse run rather than per row, and nothing in xterm's public
 *   surface says which of the two killed a particular marker.
 * - A deletion whose range starts at the buffer's own first line disposes the sentinel
 *   like a trim. That needs `baseY` to be zero, which means the buffer is not full, and
 *   `full` below is still required for exactly this reason: fullness remains necessary,
 *   the sentinel is what makes it sufficient.
 * - `term.clear()` disposes every marker in the buffer, the sentinel included, *before* it
 *   shortens the buffer, so it is read as a trim here. `clearPane` is the only caller and
 *   it lets both forms' markers go before it clears, which is where that case is answered.
 */

import type { IMarker, Terminal } from "@xterm/xterm";

/** What was observable about a front trim at the moment a row's marker was disposed. */
export interface FrontTrimEvidence {
  /**
   * The buffer held every row it can, and the normal buffer was the one on.
   *
   * Necessary rather than sufficient: a trim happens only on a push into a full
   * `CircularList`, so a buffer short of full has not trimmed, and the alternate screen
   * trims nothing at all into a scrollback it does not have.
   */
  full: boolean;
  /** The sentinel on the buffer's first line had already been disposed. */
  gone: boolean;
  /** Front trims counted on this terminal when the row died. */
  trims: number;
}

interface Watch {
  /** The marker on the buffer's first line, or null between a trim and the re-arm. */
  sentinel: IMarker | null;
  /**
   * Parse runs in which the buffer's first line was trimmed away.
   *
   * Occasions rather than lines: the sentinel is replaced from a microtask, so every
   * further trim in the same run finds no sentinel to dispose and is not counted. That is
   * deliberate and it is what keeps the cost at one marker registration per run that
   * trimmed rather than one per trimmed line, on a path that a fast command runs through
   * thousands of times a second. Nothing here asks how many.
   */
  trims: number;
  /** A re-arm is already queued, so a second trim in the same run queues no other. */
  rearming: boolean;
}

const watches = new WeakMap<Terminal, Watch>();

/**
 * Put the sentinel back on the buffer's first line.
 *
 * Only on the normal buffer: a marker registered while a full-screen program holds the
 * grid is disposed wholesale by `BufferSet.activateNormalBuffer` when the program exits,
 * and that disposal would be counted here as a trim that never happened. A watch left
 * unarmed is re-armed by the `onBufferChange` below when the screen comes back.
 */
function arm(term: Terminal, watch: Watch): void {
  if (watch.sentinel) return;
  const buffer = term.buffer.active;
  if (buffer.type !== "normal") return;
  let sentinel: IMarker | null = null;
  try {
    // `registerMarker` counts from the terminal's own cursor rather than from the top of
    // the buffer, so absolute line 0 is the distance between the two, negated. The same
    // arithmetic `blockcards`'s `markerAt` and the vi-mode cursor do, and the same reason:
    // there is no API that takes a line.
    sentinel = term.registerMarker(-(buffer.baseY + buffer.cursorY)) ?? null;
  } catch {
    // A terminal disposed between the trim and this microtask has no buffer to mark. The
    // watch stays unarmed and answers "no trim", which is the honest answer for a terminal
    // nothing is drawing on any more.
    sentinel = null;
  }
  watch.sentinel = sentinel;
  sentinel?.onDispose(() => {
    if (watch.sentinel !== sentinel) return;
    watch.sentinel = null;
    watch.trims += 1;
    if (watch.rearming) return;
    watch.rearming = true;
    // A microtask rather than the disposal itself, so that `gone` is still true for every
    // other marker disposed in this same parse run. Re-arming here would hide the trim
    // from a card whose own marker is disposed a handler later.
    queueMicrotask(() => {
      watch.rearming = false;
      arm(term, watch);
    });
  });
}

function watchOf(term: Terminal): Watch {
  const held = watches.get(term);
  if (held) return held;
  const watch: Watch = { sentinel: null, trims: 0, rearming: false };
  watches.set(term, watch);
  arm(term, watch);
  // The one event that can leave a watch unarmed for longer than a microtask: a program
  // took the grid before the re-arm ran, or before the first card was ever opened.
  term.buffer.onBufferChange(() => {
    if (!watch.rearming) arm(term, watch);
  });
  return watch;
}

/**
 * Start watching this terminal for front trims.
 *
 * Called where the first marker anything cares about is registered, so the sentinel is on
 * the buffer's first line before any row that might die. Idempotent, and reading the
 * evidence arms it too: this exists so that the arming is not an accident of who asked
 * first.
 */
export function watchFrontTrims(term: Terminal): void {
  watchOf(term);
}

/**
 * The buffer holds every row it can, which is the only state xterm trims a line in.
 *
 * `?? 1000` is xterm's own default for a terminal opened without the option, which
 * `TerminalPane` never is.
 */
function bufferIsFull(term: Terminal): boolean {
  return term.buffer.active.length >= term.rows + (term.options.scrollback ?? 1000);
}

/**
 * What can be seen about a front trim right now.
 *
 * Read inside the marker's own `onDispose`, which is the only moment the buffer is in the
 * state that killed it: a line deletion is one short of full for the length of that
 * handler and full again by the next frame, and a scrollback erased with `\x1b[3J` is
 * shorter at the disposal and back at full after the output that follows it.
 */
export function frontTrimEvidence(term: Terminal): FrontTrimEvidence {
  const watch = watchOf(term);
  return {
    full: term.buffer.active.type === "normal" && bufferIsFull(term),
    gone: watch.sentinel === null,
    trims: watch.trims,
  };
}

/**
 * Whether the evidence captured at a disposal is a front trim.
 *
 * Read after the parse run that killed the row, which both callers do: form A from the
 * frame its re-anchor is deferred to, form B from a microtask. Reading it inside the
 * disposal would answer with half the disjunction and would be wrong whenever the
 * sentinel is the newer marker of the two.
 */
export function frontTrimmed(term: Terminal, at: FrontTrimEvidence): boolean {
  return at.full && (at.gone || watchOf(term).trims > at.trims);
}
