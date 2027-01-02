/**
 * Choosing a terminal renderer, and surviving one that crashes.
 *
 * xterm.js draws through WebGL or through the DOM. WebGL is what keeps a streaming
 * build log at frame rate, so it is the right default, but it runs inside a system
 * webview talking to a real GPU driver, and that path can fail in ways JavaScript
 * cannot catch. A `try`/`catch` around addon construction only handles a *thrown*
 * error; if the GPU process aborts, the whole web content process dies and the
 * window goes blank with no exception to catch.
 *
 * **There were three rungs until xterm.js 6.0.0, and the middle one was a 2D canvas.**
 * `@xterm/addon-canvas` published nothing from the 6.0.0 tag: its last release, 0.7.0,
 * carries the git head of the 5.5.0 tag and declares `@xterm/xterm@^5.0.0` as a peer,
 * and installing it beside 6.0.0 is a peer conflict rather than a slower renderer. So
 * the rung is gone because upstream removed it, not because it was judged unnecessary.
 *
 * The mechanism below is unchanged by that, and this is the reason it survives the
 * loss: what a crash record needs is a rung *below* the one that died, not a count of
 * how many there are. `webgl` still steps to `dom`, `dom` is still the floor, and the
 * one thing that genuinely changed is that a machine whose driver cannot survive WebGL
 * now lands on xterm's built-in renderer in one step instead of two.
 *
 * So the choice is made durable instead of hopeful:
 *
 *  1. Before creating a renderer, record which one is being attempted, stamped
 *     with the id of the run attempting it.
 *  2. Once the app has mounted and painted a frame, clear the record.
 *  3. A record stamped with *another* run's id means that run died while using
 *     that renderer — so drop to the next-safest one and say so.
 *
 * This is the only mechanism available that survives a native crash, because it
 * is the only state that outlives the process.
 *
 * The run id is what makes step 3 answerable at any moment rather than only at
 * startup. The marker used to hold the renderer name alone, so the only thing
 * distinguishing "a dead run left this" from "a pane one commit ago left this"
 * was the promise that nobody would read it twice — and panes do. Two of them
 * mount in a single React commit when a tab is split, and the second read the
 * first's marker as a dead run, recorded a step down, and left Settings
 * reporting a GPU crash that never happened.
 *
 * All three records — the attempt, the pin, the fallback — are shown and editable in
 * Settings → Appearance. That is not decoration: a step down is invisible from the
 * inside, since a slow terminal looks the same whichever renderer drew it, so without a
 * control the ladder only ever goes one way.
 */

import { t } from "./strings";

export type RendererMode = "webgl" | "dom";

const ATTEMPT_KEY = "tervin.renderer.attempt";
const FORCE_KEY = "tervin.renderer.force";
const FALLBACK_KEY = "tervin.renderer.fellBack";
/**
 * The renderer that was being attempted when a run stopped responding.
 *
 * Separate from {@link FALLBACK_KEY}, which holds where it landed. Both are needed to
 * say anything useful: "stepped down to dom" cannot be turned back into "stepped down
 * from webgl", because the step is clamped at the bottom of the ladder and a fallback
 * recorded as `dom` may have come from `webgl` or from `dom` itself. Absent in a record
 * written before this key existed, which is why every read of it is optional.
 *
 * Two rungs did not make this key redundant, and the paragraph above is why: the clamp
 * is what loses the origin, and the clamp is still there at the bottom.
 */
const FALLBACK_FROM_KEY = "tervin.renderer.fellBackFrom";

/** Safest to fastest; a crash walks this list backwards. */
const ORDER: RendererMode[] = ["dom", "webgl"];

/**
 * Identifies this run inside the attempt marker.
 *
 * A crash record is only meaningful as "some *other* run wrote this", and nothing in
 * `localStorage` says which run wrote what, so the writer stamps itself. Generated once
 * at module load, which is once per web content process — the same lifetime as the thing
 * the marker is making a claim about.
 *
 * `crypto.randomUUID` rather than a timestamp: the store already relies on it for
 * clipboard request ids, and two runs starting in the same millisecond would collide.
 */
const RUN_ID = crypto.randomUUID();

/** `localStorage` can throw in a locked-down webview, so every access is guarded. */
function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Without storage there is no crash recovery, only the default. Acceptable:
    // the alternative is refusing to start.
  }
}

function remove(key: string): void {
  try {
    localStorage.removeItem(key);
  } catch {
    // As above.
  }
}

function isMode(value: string | null): value is RendererMode {
  return value === "webgl" || value === "dom";
}

/**
 * A rung this build no longer has, still legible in a record it wrote.
 *
 * `canvas` sat between the two above until xterm.js 6.0.0, and `localStorage` outlives an
 * upgrade: a machine whose driver took a run down last week is carrying that word in one
 * of these keys right now. The three keys do not answer alike, and the split is between
 * an instruction and a record rather than between one key and the others.
 *
 * An *instruction* naming it is refused, because this build cannot follow one: a pin
 * falls through to automatic, which is the honest reading of "draw with something that
 * does not exist here".
 *
 * A *record* naming it is read, and read as the floor. There are two of those, not one,
 * and missing the second is a defect this module has already had: the attempt marker is
 * consumed by the launch that steps down, so within one launch of the crash the only
 * thing left saying anything is {@link FALLBACK_KEY}, and `canvas` in *that* key is the
 * common state rather than the rare one. Read as no record it puts a machine that has
 * already crashed on WebGL straight back onto WebGL, which is the blank window this whole
 * module exists to spend once and never again.
 */
const RETIRED_RUNGS = ["canvas"];

/** Whether a stored word names a rung, whether or not this build still has it. */
function isRung(value: string): boolean {
  return isMode(value) || RETIRED_RUNGS.includes(value);
}

/**
 * A stored rung as a rung of *this* ladder, or null when the word names none.
 *
 * A retired rung resolves to the floor, which is the same answer the attempt path
 * reaches by arithmetic: everything this build still has above the floor is faster than
 * the rung the record names, so the floor is the only landing that cannot repeat the
 * crash. `ORDER[0]` rather than the literal, because the floor is the bottom of the
 * ladder and there is one declaration of what that is.
 *
 * Not applied to {@link FORCE_KEY}. A pin is the user's instruction for the future and
 * resolving it would silently move somebody's setting; a record is a statement about the
 * past, and reading it on this build's ladder is translation rather than substitution.
 */
function asMode(value: string | null): RendererMode | null {
  if (value === null) return null;
  if (isMode(value)) return value;
  return RETIRED_RUNGS.includes(value) ? ORDER[0]! : null;
}

/**
 * The renderer named by an attempt marker left by a run that is not this one.
 *
 * `null` covers every way that question is answered no: no marker, a marker this run
 * wrote itself, and a marker naming something that is not a rung.
 *
 * A marker carrying no run id is read as a previous run's. That is an install carried
 * across the update that added the stamp: the record is real and predates the format, and
 * ignoring it would silently skip the one step down it was written to cause.
 *
 * The answer is a `string` rather than a `RendererMode` because a record can name a rung
 * this build retired, and `RETIRED_RUNGS` above says why that is still an answer.
 */
function crashedRun(value: string | null): string | null {
  if (value === null) return null;
  const separator = value.indexOf(" ");
  if (separator === -1) return isRung(value) ? value : null;
  if (value.slice(0, separator) === RUN_ID) return null;
  const mode = value.slice(separator + 1);
  return isRung(mode) ? mode : null;
}

/**
 * Decide which renderer this run should use.
 *
 * Called by every pane, as often as it likes: a marker this run wrote is not a crash
 * record, so asking twice cannot manufacture one. That is the whole reason the marker
 * carries a run id — see the docblock above.
 */
export function chooseRenderer(): { mode: RendererMode; reason: string | null } {
  const forced = read(FORCE_KEY);
  if (isMode(forced)) {
    return {
      mode: forced,
      reason: t("renderer.rendererPinnedToInSettings", { forced }),
    };
  }

  const attempted = crashedRun(read(ATTEMPT_KEY));
  if (attempted) {
    // Another run set this and never cleared it, so it did not survive to paint a
    // frame. Step down rather than repeating the crash.
    //
    // A retired rung is not in `ORDER`, so `indexOf` answers -1 and the clamp lands on
    // the floor. That is arithmetic rather than a special case, and it is the right
    // answer for the same reason `RETIRED_RUNGS` gives: everything this build still has
    // above the floor is faster than the rung that just failed.
    const index = ORDER.indexOf(attempted as RendererMode);
    const next = ORDER[Math.max(index - 1, 0)]!;
    remove(ATTEMPT_KEY);
    write(FALLBACK_KEY, next);
    // Only when this build can name it. A retired rung written here would come back out
    // of `rendererFellBack` as an origin it cannot spell, and "unknown" is the answer
    // that field already has for a record it cannot read.
    if (isMode(attempted)) write(FALLBACK_FROM_KEY, attempted);
    else remove(FALLBACK_FROM_KEY);
    return {
      mode: next,
      reason:
        t("renderer.thePreviousRunStoppedResponding", { attempted, next }),
    };
  }

  const fellBack = asMode(read(FALLBACK_KEY));
  if (fellBack) {
    // Stay on the safe renderer for subsequent runs rather than re-testing the
    // one that crashed on every launch.
    //
    // `asMode` and not `isMode`: a record naming a retired rung is a machine that has
    // already stepped down once, and this is the branch it reaches on every launch after
    // the one that wrote it. See `RETIRED_RUNGS`.
    //
    // The stale word is left in storage rather than rewritten. This function is called by
    // every pane on every launch, so normalising here would be a write per pane for a
    // read that is already idempotent, and both controls that touch this record clear it
    // outright.
    return {
      mode: fellBack,
      reason: null,
    };
  }

  return { mode: "webgl", reason: null };
}

/**
 * Record that a renderer is being attempted. Called before construction.
 *
 * Stamped with this run's id, so the mark is legible as this run's own to anything that
 * reads it before the frame lands — which is every other pane in the same commit.
 */
export function markRendererAttempt(mode: RendererMode): void {
  attempting = mode;
  write(ATTEMPT_KEY, `${RUN_ID} ${mode}`);
  // Still marked while the renderer is built, which a hidden page does at once and can die of.
  if (document.hidden) setTimeout(followVisibility);
}

/** The attempt whose first frame has not been seen. */
let attempting: RendererMode | null = null;

/**
 * A hidden page is given no frames, so one that is still owed says nothing of the renderer: a pane
 * opened behind another window or a locked screen, and quit unseen, put every later launch on the
 * slow one. The mark is off while the page is hidden and on again before the frame that shows it.
 */
function followVisibility(): void {
  if (attempting === null) return;
  if (document.hidden) remove(ATTEMPT_KEY);
  else write(ATTEMPT_KEY, `${RUN_ID} ${attempting}`);
}
globalThis.document?.addEventListener("visibilitychange", followVisibility);

/**
 * Confirm the current renderer works. Called after the first painted frame.
 *
 * Until this runs, the attempt marker is what makes the next launch fall back.
 */
export function clearRendererAttempt(): void {
  attempting = null;
  remove(ATTEMPT_KEY);
}

/**
 * Pin a renderer, or return the choice to automatic with `null`.
 *
 * Clearing the pin also clears the crash record: "work it out again" is what automatic
 * means, and leaving the record would silently keep the pinned-away-from renderer off.
 */
export function forceRenderer(mode: RendererMode | null): void {
  if (mode) {
    write(FORCE_KEY, mode);
  } else {
    remove(FORCE_KEY);
    remove(FALLBACK_KEY);
    remove(FALLBACK_FROM_KEY);
  }
}

/** The renderer pinned in Settings, or null when the choice is automatic. */
export function pinnedRenderer(): RendererMode | null {
  const value = read(FORCE_KEY);
  return isMode(value) ? value : null;
}

/**
 * Whether Tervin previously stepped down from a faster renderer, and between which two.
 *
 * `from` is null for a record written before that was tracked, which is an install
 * carried across an update, and for one naming a rung this build retired. The step is
 * still real; only its origin is unknown, and saying so is better than naming the rung
 * above `to` and being wrong at the bottom of the ladder.
 *
 * `to` is read through `asMode`, so a record naming a retired rung is reported rather
 * than swallowed: that machine did step down, Settings has to say so, and the rung it
 * landed on is the floor on this build's ladder. Reporting nothing would leave the panel
 * silent about the one machine the row exists for.
 */
export function rendererFellBack(): { from: RendererMode | null; to: RendererMode } | null {
  const to = asMode(read(FALLBACK_KEY));
  if (to === null) return null;
  const from = read(FALLBACK_FROM_KEY);
  return { from: isMode(from) ? from : null, to };
}

/** Clear the fallback record so the fast renderer is tried again. */
export function resetRendererFallback(): void {
  remove(FALLBACK_KEY);
  remove(FALLBACK_FROM_KEY);
  remove(ATTEMPT_KEY);
}
