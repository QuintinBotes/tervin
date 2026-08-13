/**
 * Choosing a terminal renderer, and surviving one that crashes.
 *
 * xterm.js can draw through WebGL, a 2D canvas, or the DOM. WebGL is what keeps a
 * streaming build log at frame rate, so it is the right default — but it runs
 * inside a system webview talking to a real GPU driver, and that path can fail in
 * ways JavaScript cannot catch. A `try`/`catch` around addon construction only
 * handles a *thrown* error; if the GPU process aborts, the whole web content
 * process dies and the window goes blank with no exception to catch.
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

export type RendererMode = "webgl" | "canvas" | "dom";

const ATTEMPT_KEY = "tervin.renderer.attempt";
const FORCE_KEY = "tervin.renderer.force";
const FALLBACK_KEY = "tervin.renderer.fellBack";
/**
 * The renderer that was being attempted when a run stopped responding.
 *
 * Separate from {@link FALLBACK_KEY}, which holds where it landed. Both are needed to
 * say anything useful: "stepped down to canvas" cannot be turned back into "stepped down
 * from webgl", because the step is clamped at the bottom of the ladder and a fallback
 * recorded as `dom` may have come from `canvas` or from `dom` itself. Absent in a record
 * written before this key existed, which is why every read of it is optional.
 */
const FALLBACK_FROM_KEY = "tervin.renderer.fellBackFrom";

/** Safest to fastest; a crash walks this list backwards. */
const ORDER: RendererMode[] = ["dom", "canvas", "webgl"];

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
  return value === "webgl" || value === "canvas" || value === "dom";
}

/**
 * The renderer named by an attempt marker left by a run that is not this one.
 *
 * `null` covers every way that question is answered no: no marker, a marker this run
 * wrote itself, and a marker naming something that is not a renderer.
 *
 * A marker carrying no run id is read as a previous run's. That is an install carried
 * across the update that added the stamp: the record is real and predates the format, and
 * ignoring it would silently skip the one step down it was written to cause.
 */
function crashedRun(value: string | null): RendererMode | null {
  if (value === null) return null;
  const separator = value.indexOf(" ");
  if (separator === -1) return isMode(value) ? value : null;
  if (value.slice(0, separator) === RUN_ID) return null;
  const mode = value.slice(separator + 1);
  return isMode(mode) ? mode : null;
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
      reason: `Renderer pinned to ${forced} in settings.`,
    };
  }

  const attempted = crashedRun(read(ATTEMPT_KEY));
  if (attempted) {
    // Another run set this and never cleared it, so it did not survive to paint a
    // frame. Step down rather than repeating the crash.
    const index = ORDER.indexOf(attempted);
    const next = ORDER[Math.max(index - 1, 0)]!;
    remove(ATTEMPT_KEY);
    write(FALLBACK_KEY, next);
    write(FALLBACK_FROM_KEY, attempted);
    return {
      mode: next,
      reason:
        `The previous run stopped responding while using the ${attempted} renderer, ` +
        `so Tervin has switched to ${next}. Settings → Appearance can pin a renderer.`,
    };
  }

  const fellBack = read(FALLBACK_KEY);
  if (isMode(fellBack)) {
    // Stay on the safe renderer for subsequent runs rather than re-testing the
    // one that crashed on every launch.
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
  write(ATTEMPT_KEY, `${RUN_ID} ${mode}`);
}

/**
 * Confirm the current renderer works. Called after the first painted frame.
 *
 * Until this runs, the attempt marker is what makes the next launch fall back.
 */
export function clearRendererAttempt(): void {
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
 * `from` is null for a record written before that was tracked — an install carried
 * across an update. The step is still real; only its origin is unknown, and saying so
 * is better than naming the rung above `to` and being wrong at the bottom of the ladder.
 */
export function rendererFellBack(): { from: RendererMode | null; to: RendererMode } | null {
  const to = read(FALLBACK_KEY);
  if (!isMode(to)) return null;
  const from = read(FALLBACK_FROM_KEY);
  return { from: isMode(from) ? from : null, to };
}

/** Clear the fallback record so the fast renderer is tried again. */
export function resetRendererFallback(): void {
  remove(FALLBACK_KEY);
  remove(FALLBACK_FROM_KEY);
  remove(ATTEMPT_KEY);
}
