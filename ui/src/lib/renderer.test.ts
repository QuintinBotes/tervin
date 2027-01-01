/**
 * @vitest-environment jsdom
 *
 * The renderer ladder, and the way back up it.
 *
 * The downward half has always worked: a run that dies before painting leaves an attempt
 * marker, and the next launch reads that marker and steps down a rung. What had no caller
 * anywhere was the upward half — `rendererFellBack` to say a step happened,
 * `resetRendererFallback` to undo it, `forceRenderer` to pin — so a machine that crashed
 * once stayed on the slow renderer for good, with nothing on screen saying why.
 *
 * jsdom rather than node, because the module's entire state is `localStorage`. That is not
 * an incidental choice on its part: a native crash takes the process with it, and storage
 * is the only thing that outlives one.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  chooseRenderer,
  clearRendererAttempt,
  forceRenderer,
  markRendererAttempt,
  pinnedRenderer,
  rendererFellBack,
  resetRendererFallback,
} from "./renderer";

const ATTEMPT = "tervin.renderer.attempt";
const FORCE = "tervin.renderer.force";
const FELL_BACK = "tervin.renderer.fellBack";
const FELL_BACK_FROM = "tervin.renderer.fellBackFrom";

/**
 * The marker a run that died before painting leaves behind.
 *
 * Written by hand rather than through `markRendererAttempt`, which stamps *this* run and
 * would therefore stage the one thing a dead run's marker is not. The id is another run's
 * because that is the entire claim the record makes.
 */
function markerFromADeadRun(mode: string): void {
  localStorage.setItem(ATTEMPT, `${crypto.randomUUID()} ${mode}`);
}

beforeEach(() => {
  localStorage.clear();
});

describe("choosing a renderer", () => {
  it("starts on webgl, because that is what holds a build log at frame rate", () => {
    expect(chooseRenderer()).toEqual({ mode: "webgl", reason: null });
  });

  it("a_run_that_never_painted_steps_the_next_launch_down_one_rung", () => {
    // The whole mechanism in three lines: mark, die without clearing, relaunch.
    markerFromADeadRun("webgl");
    const next = chooseRenderer();

    expect(next.mode).toBe("dom");
    expect(next.reason).toContain("stopped responding");
    // The marker is consumed, or the step would repeat on every launch from here on.
    expect(localStorage.getItem(ATTEMPT)).toBeNull();
  });

  it("a_marker_from_a_build_that_did_not_stamp_the_run_is_still_read_as_a_crash", () => {
    // An install carried across the update that added the run id. The record is real and
    // predates the format; discarding it would skip the step down it was written to cause.
    localStorage.setItem(ATTEMPT, "webgl");

    expect(chooseRenderer().mode).toBe("dom");
  });

  it("a_pane_does_not_read_the_marker_another_pane_just_wrote_as_a_crash", () => {
    // Two panes mount in one React commit when a tab is split, and each asks which
    // renderer to use. With an unstamped marker the second read the first's as a dead
    // run's, stepped down, and recorded a fallback nothing had gone wrong with, after
    // which every launch drew with the slow renderer and Settings reported a GPU crash
    // that never happened.
    markRendererAttempt("webgl");

    expect(chooseRenderer()).toEqual({ mode: "webgl", reason: null });
    expect(rendererFellBack()).toBeNull();
    // And the mark is still standing, so a crash before the frame lands is still caught.
    expect(localStorage.getItem(ATTEMPT)).not.toBeNull();
  });

  it("a_run_that_painted_leaves_nothing_for_the_next_launch_to_step_down_from", () => {
    markRendererAttempt("webgl");
    clearRendererAttempt();

    expect(chooseRenderer()).toEqual({ mode: "webgl", reason: null });
    expect(rendererFellBack()).toBeNull();
  });

  it("a_hidden_page_that_was_quit_before_it_was_seen_is_not_read_as_a_crash", async () => {
    const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
    markRendererAttempt("webgl");
    // While the renderer is built the mark stands, because that can take the page down hidden or not.
    expect(localStorage.getItem(ATTEMPT)).not.toBeNull();
    await new Promise((done) => setTimeout(done));
    expect(localStorage.getItem(ATTEMPT)).toBeNull();

    // Shown: the frame that is drawn now can be the one it dies of.
    hidden.mockReturnValue(false);
    document.dispatchEvent(new Event("visibilitychange"));
    expect(localStorage.getItem(ATTEMPT)).toContain("webgl");
    clearRendererAttempt();

    // Painted once, so nothing is marked again by hiding and showing.
    document.dispatchEvent(new Event("visibilitychange"));
    expect(localStorage.getItem(ATTEMPT)).toBeNull();
    hidden.mockRestore();
  });

  it("stays on the safe renderer afterwards rather than re-testing the one that crashed", () => {
    markerFromADeadRun("webgl");
    chooseRenderer();

    // Silently, on this second launch: the reason was said once, at the moment it
    // happened. Settings is where it stays visible.
    expect(chooseRenderer()).toEqual({ mode: "dom", reason: null });
  });

  it("cannot step below the DOM renderer, which needs nothing of the GPU", () => {
    markerFromADeadRun("dom");
    expect(chooseRenderer().mode).toBe("dom");
  });

  it("ignores a value that is not a renderer, rather than trusting storage", () => {
    // `localStorage` is shared with anything else running in the webview and survives
    // across versions, so a key holding a mode this build has never heard of is a real
    // state and not a defensive one.
    localStorage.setItem(FORCE, "vulkan");
    localStorage.setItem(ATTEMPT, "metal");
    expect(chooseRenderer()).toEqual({ mode: "webgl", reason: null });
  });

  it("an_install_that_pinned_canvas_before_the_rung_went_starts_over_on_webgl", () => {
    // Not a defensive case: `canvas` is a value this product itself wrote into this key,
    // from a Settings row that offered it, and `localStorage` outlives the upgrade that
    // took the rung away. What a pin must not do is keep a machine on a renderer no build
    // can construct any more, silently, with a setting the panel would have to draw as a
    // fourth option that is not there. A pin is an instruction for the future, and an
    // instruction this build cannot follow is unreadable; the fall-through below is
    // where an unreadable pin lands.
    //
    // The *records* are the opposite reading and have their own two cases beneath this
    // one. Nothing is staged in them here, so the fall-through under test is the pin's.
    localStorage.setItem(FORCE, "canvas");

    expect(pinnedRenderer()).toBeNull();
    expect(chooseRenderer()).toEqual({ mode: "webgl", reason: null });
  });

  it("a_run_that_died_on_canvas_still_steps_down_rather_than_being_read_as_nothing", () => {
    // The attempt marker, which is the first of the two records. A marker naming a rung
    // this build does not have is still a run that stopped responding, so the answer is
    // the floor rather than the default: reading it as "no marker" would put the next
    // launch back on the renderer above the one whose crash wrote it.
    markerFromADeadRun("canvas");

    const next = chooseRenderer();
    expect(next.mode).toBe("dom");
    expect(next.reason).toContain("stopped responding");
  });

  it("a_machine_that_already_stepped_down_to_canvas_is_not_put_back_on_webgl", () => {
    // The second record, and the one that is actually on disk. `chooseRenderer` consumes
    // the attempt marker on the launch that steps down, so from the *next* launch onwards
    // the only thing saying anything is the fallback record, and on a machine that
    // crashed under 5.5 that record says `canvas`. This is therefore the common stale
    // state rather than a rare one.
    //
    // Read as no record it would send a machine whose driver has already taken a run down
    // straight back to WebGL, on every launch, which is the blank window the whole module
    // exists to spend once. The floor is the only landing that cannot repeat the crash.
    localStorage.setItem(FELL_BACK, "canvas");
    localStorage.setItem(FELL_BACK_FROM, "webgl");

    expect(chooseRenderer()).toEqual({ mode: "dom", reason: null });
    // And Settings is told, rather than shown a panel that has gone quiet about the one
    // machine the row exists for. `from` survives because `webgl` is a rung this build
    // still has; the landing is named on this ladder rather than in the words the old one
    // used, because `canvas` is not a rung anything here can draw with.
    expect(rendererFellBack()).toEqual({ from: "webgl", to: "dom" });
  });

  it("a_step_down_recorded_by_a_build_older_than_the_origin_key_still_reads_as_one", () => {
    // The same record without the companion key, which is the install carried across two
    // updates rather than one. The step is still real and the panel still has to say so;
    // only the rung it left is unknown.
    localStorage.setItem(FELL_BACK, "canvas");

    expect(chooseRenderer()).toEqual({ mode: "dom", reason: null });
    expect(rendererFellBack()).toEqual({ from: null, to: "dom" });
  });
});

describe("the record of a step down", () => {
  it("names_both_the_renderer_it_left_and_the_one_it_landed_on", () => {
    // The pair is the point, and two rungs did not make it one. "Stepped down to dom"
    // cannot be turned back into "stepped down from webgl", because the step is clamped
    // at the bottom of the ladder: a fallback recorded as `dom` may have come from
    // `webgl`, from `dom` itself, or from a rung this build has retired.
    markerFromADeadRun("webgl");
    chooseRenderer();

    expect(rendererFellBack()).toEqual({ from: "webgl", to: "dom" });
  });

  it("says the origin is unknown rather than inferring one from the rung below", () => {
    // A record written by an install carried across an update, before the origin was
    // written down. The step is still real; naming a guess would not be.
    localStorage.setItem(FELL_BACK, "dom");

    expect(rendererFellBack()).toEqual({ from: null, to: "dom" });
  });

  it("trying_the_fast_renderer_again_puts_the_next_launch_back_on_webgl", () => {
    markerFromADeadRun("webgl");
    chooseRenderer();
    expect(chooseRenderer().mode).toBe("dom");

    resetRendererFallback();

    expect(rendererFellBack()).toBeNull();
    expect(chooseRenderer()).toEqual({ mode: "webgl", reason: null });
    // Both keys, not just the visible one: an attempt marker left behind would make the
    // very next launch step down again and the button would look like it did nothing.
    expect(localStorage.getItem(FELL_BACK)).toBeNull();
    expect(localStorage.getItem(FELL_BACK_FROM)).toBeNull();
    expect(localStorage.getItem(ATTEMPT)).toBeNull();
  });
});

describe("pinning a renderer", () => {
  it("a_pin_outranks_a_crash_record_and_says_so", () => {
    markerFromADeadRun("webgl");
    chooseRenderer();
    forceRenderer("webgl");

    const chosen = chooseRenderer();
    expect(chosen.mode).toBe("webgl");
    expect(chosen.reason).toContain("pinned");
    expect(pinnedRenderer()).toBe("webgl");
  });

  it("returning_to_automatic_also_forgets_the_step_down", () => {
    // Otherwise "Automatic" would silently keep the crashed-away-from renderer off, and
    // the control would read as doing nothing.
    markerFromADeadRun("webgl");
    chooseRenderer();
    forceRenderer("dom");

    forceRenderer(null);

    expect(pinnedRenderer()).toBeNull();
    expect(rendererFellBack()).toBeNull();
    expect(chooseRenderer()).toEqual({ mode: "webgl", reason: null });
  });

  it("a pinned renderer is still recorded as attempted, so pinning cannot lock a crash in", () => {
    // Pinning webgl on hardware that cannot survive it must not become an unrecoverable
    // blank window: the marker is written either way, and the step down happens under it.
    forceRenderer("webgl");
    markRendererAttempt(chooseRenderer().mode);

    // The stamp in front of it is this run's id; the claim is about the renderer named.
    expect(localStorage.getItem(ATTEMPT)).toMatch(/ webgl$/);
  });
});
