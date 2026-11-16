/**
 * What a baseline is allowed to photograph, and everything pinned before the shutter
 * opens.
 *
 * A baseline is a claim that two runs of the same application produced the same picture.
 * Anything that can differ between two runs therefore has to be fixed *before* the first
 * frame, because afterwards there is nothing to do with the difference except argue about
 * it — and a visual suite whose failures are argued with is one that gets ignored and
 * then deleted. Each pin below is a fact about this harness, this window config or this
 * design system, and none of them is guessable from the outside, which is why they are
 * written here once instead of in each scenario.
 *
 * **Cropping is ours, and it has to be.** `element.saveScreenshot()` cannot be used
 * against this plugin. `take_element_screenshot` scrolls the element into view, evaluates
 * a script that returns its bounding rect, throws the rect away, and returns
 * `take_screenshot()` — the whole webview (`tauri-plugin-wdio-webdriver-1.3.0`,
 * `src/platform/macos.rs`). A per-element baseline taken that way is silently a
 * full-window one: it passes, it looks right, and it goes red the first time anything
 * *else* on screen moves. So `capture` reads the rect itself and crops with `image.ts`.
 *
 * **The window API speaks physical pixels; the layout speaks CSS pixels.** The plugin's
 * `set_window_rect` calls `set_size(PhysicalSize::new(…))` and `get_window_rect` answers
 * with `outer_size()` (`src/platform/executor.rs`), so on a 2x display
 * `setWindowRect(null, null, 1440, 900)` produces a **720**-CSS-pixel viewport — the
 * `minWidth` in `tauri.conf.json`, which is to say the narrow layout, under a baseline
 * whose filename says 1440. `setCssWidth` multiplies by the page's own
 * `devicePixelRatio` and then reads `window.innerWidth` back rather than trusting either
 * the call or the ratio.
 *
 * **Nothing else may be on screen.** The notice rail sits between the top bar and the
 * surface area and moves everything below it, so a run with an unanswered clipboard
 * request or a leftover notice photographs a different arrangement of the same window.
 * `capture` refuses and names what was in the rail, because "these two frames differ" is
 * a much worse thing to read than "there was a notice on screen".
 *
 * **And nothing may be moving,** which turned out to be a question this harness cannot
 * answer the obvious way. See `waitUntilStill`: the document timeline is suspended on the
 * window this suite drives, so `playState` says "running" for ever about transitions that
 * are not going anywhere. Stillness is observed by reading twice instead — and, because a
 * frozen transition is still at the value it *started* from rather than the one it ends
 * on, `settleAnimations` seeks every animation to its end first. That is what makes a
 * picture at a width independent of the route the window took to get there.
 *
 * **The second half of this module is measurement rather than photography**, and it is
 * here for one reason: a real WebView resolves `var()` in `getComputedStyle` and jsdom
 * does not. `design/overlays.test.ts`, `design/well.test.ts` and `design/type-floor.
 * test.ts` each say so in their own headers — they are text scans over sources, because
 * `vitest.config.ts` leaves CSS off and jsdom performs no layout — so three claims the
 * design system makes about *pixels* have until now been asserted about *declarations*.
 * `measureSurfaces`, `readOverlayCorners` and `readRenderedTypeSizes` ask the running
 * window instead. Luminance comes from `ui/src/design/contrast.ts` by import rather than
 * by a copy of the formula, so this measures what the interface measures.
 *
 * **The third half is the stored picture**, which is what makes any of the above a
 * regression suite rather than a self-consistency check. It is at the bottom of this
 * file under `------ baselines`: where a committed frame lives, the conditions recorded
 * beside it, the two rules §23.7 makes non-negotiable — one threshold and one
 * ignore-list, each as data carrying its own reason — and the refusal that fires when
 * the machine taking the picture is not the machine the picture was taken on.
 *
 * **A width is one of those conditions**, and there are two of them: `BASELINE_WIDTHS`,
 * 1280 and 1440, the narrowest window the config permits and the one it opens at. There
 * is a third width the design pass names and this suite does not photograph, for a reason
 * about the hardware rather than about the product — `WIDEST_WIDTH_THE_DESIGN_PASS_NAMES`
 * — and a window that failed to become the size it was told to is refused rather than
 * filed under the size that was asked for.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Key } from "webdriverio";
import { relativeLuminance } from "../../ui/src/design/contrast";
import { DEFAULT_BINDINGS } from "../../ui/src/lib/keymap";
import { chordFor } from "./agents";
import { artifactDir } from "./app";
import { waitForWorkspace } from "./ipc";
import { openTerminalSurface } from "./pane";
import {
  compare,
  crop,
  decode,
  encode,
  type Comparison,
  type DeviceRect,
  type Image,
} from "./image";

/**
 * One surface as a route: the name the rail draws for it, and the keys that reach it.
 *
 * Both derived, because both went stale in this lane once already. `visual.e2e.ts` held
 * `{ label: "Plan", chord: ["Meta", "2"] }` for a surface the switcher had renamed to
 * Specs and moved to ⌘4, and what that cost was twenty seconds of waiting for an
 * `aria-current` no item was ever going to carry. `agents.ts` carries the same scar above
 * `chordFor`, which is exported for exactly this.
 *
 * **`SURFACES` is not imported, and that is a limit of the harness rather than a
 * preference.** The one list lives in `App.tsx`, and `wdio` loads a spec by executing it,
 * so an import of that module would pull React, xterm, the stylesheets and the Tauri
 * bindings into a Node process before the first `describe` ran. The name therefore comes
 * from the keymap's own label for the surface's action with " surface" taken off the end,
 * and what makes that sound is a product test rather than an assumption:
 * `every_surface_binding_is_labelled_for_the_surface_the_one_list_names` in
 * `ui/src/app.keybindings.dom.test.tsx` reads `SURFACES` and `DEFAULT_BINDINGS` together
 * and fails the moment the two stop agreeing about a name.
 *
 * The suffix is checked here too. A keymap that stopped writing it would otherwise leave
 * this looking for a rail item called "Specs surface", which is the same silent staleness
 * one word further on.
 */
export function surfaceRoute(actionId: string): { label: string; chord: string[] } {
  const binding = DEFAULT_BINDINGS.find((b) => b.id === actionId);
  if (!binding) {
    throw new Error(
      `\`${actionId}\` is not in DEFAULT_BINDINGS, so this spec is asking for a surface ` +
        "that no longer exists. Look for the rename in ui/src/lib/keymap.ts.",
    );
  }
  const label = binding.label.replace(/ surface$/, "");
  if (label === binding.label) {
    throw new Error(
      `\`${actionId}\` is labelled "${binding.label}", which does not end in " surface", ` +
        "so the name the rail draws cannot be read off the keymap any more. See " +
        "every_surface_binding_is_labelled_for_the_surface_the_one_list_names.",
    );
  }
  return { label, chord: chordFor(actionId) };
}

/**
 * Every surface `visual.e2e.ts` presses its way to, named once.
 *
 * Here rather than in the spec, so the fast suite can resolve all three without importing
 * a file whose `describe` blocks would register against a framework that is not running.
 * `visual.test.ts` is what reads it, and the reason it has to is `agents.test.ts`'s:
 * derivation stops a binding that *moved*, and only a test stops one that was *renamed*.
 * Otherwise the rename is reported from inside a desktop run that has already built the
 * UI, built the binary and opened a window.
 */
export const SURFACES_THE_PICTURES_ARE_TAKEN_ON = [
  "surface.terminal",
  "surface.board",
  "surface.review",
] as const;

/**
 * The viewport a frame was taken through, in both units at once.
 *
 * Both, because every mistake this module exists to prevent is a confusion between them.
 */
export interface Viewport {
  /** `window.innerWidth`: the unit the layout branches on. */
  readonly cssWidth: number;
  /** `window.innerHeight`. */
  readonly cssHeight: number;
  /** What one CSS pixel is worth in the captured frame. */
  readonly devicePixelRatio: number;
}

/** A crop, where it came from, and the frame it was taken out of. */
export interface Capture {
  /** The selector asked for, carried so a failure message can name it. */
  readonly selector: string;
  /** The crop itself. */
  readonly image: Image;
  /** Where in the frame it was taken from, in device pixels. */
  readonly rect: DeviceRect;
  /** The whole webview frame, in device pixels. */
  readonly frame: { readonly width: number; readonly height: number };
  /** The viewport at the moment of capture. */
  readonly viewport: Viewport;
  /** Which renderer was drawing the terminal. See `BaselineRecord.renderer`. */
  readonly renderer: string;
  /**
   * The regions asked for by `CaptureOptions.locate`, relative to the crop.
   *
   * Re-based here rather than by the caller because the numbers only mean one thing at
   * the moment they were read: an absolute rect and a crop origin from two different
   * round trips describe two different layouts, and re-basing across that gap is the
   * mistake that produces an ignore rect covering the wrong part of the picture without
   * ever saying so.
   */
  readonly located: readonly LocatedRegion[];
}

/** One region a capture was asked to find, and where it turned out to be. */
export interface LocatedRegion {
  /** The selector it was asked for by. */
  readonly selector: string;
  /** Whether anything in the document matches it at all. */
  readonly present: boolean;
  /**
   * The box of every match that overlaps the crop, in device pixels relative to the
   * crop's own top left. Empty when nothing matched, and empty when what matched is
   * outside the crop.
   *
   * The two empties are told apart by `present`, and they mean opposite things: an
   * ignore rect that matched nothing has stopped suppressing what it was written for,
   * while a forbidden region that matched nothing inside the crop is the outcome
   * wanted.
   *
   * **Every match and not the first**, which is the same correction
   * `probeForSurfaceRegions` already carries for occluders and for the same reason: a
   * workspace split into two panes has two `pane-well`s, and a guard that asked only
   * about the first would let a crop overlapping the second through. That crop is then
   * written into `tests/e2e/baselines/` under `TERVIN_E2E_UPDATE_BASELINES=1` carrying
   * somebody's shell prompt, which is the single outcome `NEVER_IN_A_BASELINE` exists
   * to prevent.
   */
  readonly within: readonly DeviceRect[];
}

/** What `capture` should photograph, beyond the selector itself. */
export interface CaptureOptions {
  /**
   * Photograph the one element the match *wraps* rather than the match itself.
   *
   * The same walk `SurfaceRef.card` makes, and load-bearing for the same reason plus
   * one that only matters here: a dialog's scrim is the whole viewport, so a baseline
   * taken of the scrim is a baseline of the terminal behind it — which draws the
   * developer's `user@host` prompt and the run's temporary profile path. See
   * `NEVER_IN_A_BASELINE`.
   */
  readonly card?: boolean;
  /**
   * Grow the crop by this many **CSS** pixels on every side, clipped to the frame.
   *
   * There is exactly one thing this is for, and it is the reason a picture of an overlay
   * is worth storing at all: `--shadow-overlay` is drawn *outside* the card's border
   * box, so a crop of the element is a crop that cannot see the shadow. A card that
   * stopped lifting off the page would match its baseline pixel for pixel.
   *
   * It is CSS pixels because the token it is sized against is (`0 24px 60px`), and
   * because a caller who wrote it in device pixels would get half the margin they meant
   * on a 2x display and all of it on a 1x one.
   */
  readonly pad?: number;
  /**
   * Selectors whose boxes are read in the same round trip as the crop.
   *
   * Used for both kinds of region a baseline has to know about — the ones it must not
   * look at and the ones it must not contain — because both are questions about *this*
   * layout, and asking them in a second round trip is asking them about another one.
   */
  readonly locate?: readonly string[];
  /**
   * The subset of `locate` whose regions are allowed to differ between two frames of the
   * same window.
   *
   * `capture` answers only when two frames a settle apart are identical, and until this
   * existed that comparison looked at every pixel of the crop — including the ones the
   * ignore-list already says are not facts about the design system. The error it threw
   * said so in its own text: "this check does not honour that list, so the first entry
   * added there has to be taught to it as well". This is that teaching, and the first
   * entry is what forced it. A caret blinks; no number of extra frames will make two of
   * them agree, so the surface simply stopped being photographable on a machine where the
   * window holds key focus.
   *
   * Deliberately not "everything in `locate`". `NEVER_IN_A_BASELINE` goes through the
   * same option, and those regions are the ones a frame must not *contain* — a crop that
   * has a pane in it is refused whether or not the pane is still.
   */
  readonly settlesApartFrom?: readonly { readonly selector: string; readonly pad?: number }[];
}

/**
 * The width the window is pinned to at the start of a spec, in CSS pixels.
 *
 * 1440 because it is the width `tauri.conf.json` opens the window at, and it is written
 * there in the same unit — Tauri's `width` is logical. A frame at the size the
 * application actually opens is a picture of what a user sees rather than of a size only
 * the test harness ever produces. It is also the wider of the two widths pictures are
 * stored at; the narrower one is asked for by name, rather than being arrived at by
 * accident, which is exactly what a physical-pixel `setWindowRect(…, 1440, …)` hands you
 * on a 2x display. See `BASELINE_WIDTHS`.
 */
export const BASELINE_CSS_WIDTH = 1440;

/** The height that goes with it, from the same two lines of `tauri.conf.json`. */
export const BASELINE_CSS_HEIGHT = 900;

/** One width every stored surface is photographed at, and why it is in the list. */
export interface BaselineWidth {
  /** CSS pixels: the unit the layout branches on, and the unit in the filename. */
  readonly cssWidth: number;
  /** What this width is, in the words a log line or a failure should use. */
  readonly what: string;
}

/**
 * The widths a picture is stored at: the narrowest window the config permits, and the one
 * it opens at.
 *
 * §23.7 asks for baselines "at the widths spec 09 defines", and there is no such set under
 * that name: spec 09 is terminal profiles and appearance, and defines no window width at
 * all. Both of these come from `tauri.conf.json`, which defines the *window*: `minWidth`
 * 1280 and an opening `width` of 1440.
 *
 * **They were 720 and 1440, one on each side of a threshold, and the threshold is gone.**
 * `NARROW` in `App.tsx` was 860, below which every two-column surface dropped its
 * supporting column and the top bar dropped its second route to the palette, so the pair
 * was two *arrangements* of the shell rather than two sizes of one. The v3 window minimum
 * is the design's 1280 by 760, which put 860 out of reach, and the branch went with it. So
 * the second width is now the narrowest a person can actually make the window, and what it
 * photographs is the same arrangement with less room in it.
 *
 * That is a weaker reason for a second six pictures than the one it replaces, and it is
 * still the right pair: the bar is the one band whose contents are measured to the pixel
 * against the minimum (`ui/src/design/columns.test.ts`), and the picture at 1280 is the
 * only thing in this repository that would show the palette pill having given way further
 * than the measurement allows.
 *
 * Twelve committed pictures is a ceiling rather than a step towards more: every baseline is
 * a picture somebody has to look at when it changes, and a suite of thirty is one whose
 * diffs get approved by reflex.
 *
 * **The width that is missing is 2560**, and it is missing because it was looked at
 * rather than because it could not be. See `WIDEST_WIDTH_THE_DESIGN_PASS_NAMES`.
 */
export const BASELINE_WIDTHS: readonly BaselineWidth[] = [
  {
    // 900 since spec 048 phase 2, where the sidebar is its 64px rail. The committed
    // pictures are still the old interface's at 1280 and are retaken in that spec's phase 8.
    cssWidth: 900,
    what: "minWidth in tauri.conf.json: the narrowest window a person can make",
  },
  {
    cssWidth: BASELINE_CSS_WIDTH,
    what: "the width in tauri.conf.json: the size the window opens at",
  },
];

/**
 * The third width the design pass names, and the one nothing here photographs.
 *
 * 2560 is a 27" display, and it is one of the three sizes
 * `ui/src/app.density.dom.test.tsx` is written against.
 *
 * **It was expected to be impossible here and is not**, which is worth writing down
 * because the opposite was assumed. This machine reports a 1728x1117 CSS-pixel display,
 * and `set_window_rect` grants a 2560x900 viewport on it anyway: the window simply extends
 * past the screen, and the frame is a `WKWebView` snapshot rather than a capture of what
 * the display is showing, so it comes back whole — `photograph` checks the frame is the
 * viewport at the device pixel ratio and it is, 5120x1800. So the reason there is no
 * picture at this width is not that one cannot be taken.
 *
 * **The reason is that it was taken once and said nothing.** Both bands at 2560 are the
 * 1440 arrangement with a wider gap in the middle: nothing in this shell branches on width
 * at all, no control stretches, nothing bands, and the one overlay card is
 * `min(720px, 96vw)` and therefore the same 720 CSS pixels it is at 1440. Six more
 * committed pictures would restate the 1440 pair at a different size, and a stored frame
 * is worst at saying anything about exactly that. The claim `app.density.dom.test.tsx`
 * makes at 2560 — that no surface caps its own width — is a claim about declarations and
 * is checked there.
 *
 * So the width is still asked for on every run, and the answer is read back and printed
 * with the display that produced it:
 * `asking_for_the_width_no_picture_is_stored_at…` in `visual.e2e.ts`. That is not
 * ceremony. The day a machine *does* refuse the size — a smaller display, a window
 * manager that clamps — the alternative to reading the answer back is a frame filed under
 * a width nobody got, which is why `verifyAgainstBaseline` refuses a width that is not in
 * `BASELINE_WIDTHS` at all.
 *
 * The claim this suite makes about how Tervin looks at 2560 is none, and that is written
 * here and in `tests/e2e/baselines/README.md`.
 */
export const WIDEST_WIDTH_THE_DESIGN_PASS_NAMES = 2560;

/**
 * How long a window is left alone before a frame is taken.
 *
 * Longer than anything the design system lets run once. The longest one-shot in the two
 * stylesheets is `--motion-node` at 320ms, the graph node's enter spring in `glow.css`,
 * and the motion table's ceiling is 400ms, which
 * `nothing_that_runs_once_is_timed_longer_than_the_ceiling` holds over every duration and
 * every delay in `base.css` and `glow.css`. This takes the ceiling rather than 320 plus a
 * margin, so retiming a rung underneath it does not move this constant.
 *
 * It was 250 while `--motion-fast` was the only transition the product had, and 250 sat
 * under the spring from the moment one was written. It is also the gap `capture` leaves
 * between the two readings that decide whether the crop is still, so it has to be long
 * enough that a transition which is running has visibly moved between them.
 */
const SETTLE_MS = 400;

/**
 * How long the window manager is given to grant a size.
 *
 * A resize is a round trip through the compositor and the webview's own layout, both of
 * which happen off the WebDriver thread. Ten seconds is far past the tens of milliseconds
 * this takes when it works, and short enough that a size the display cannot grant fails
 * inside a scenario rather than at the mocha timeout, where the reason would be lost.
 */
const RESIZE_TIMEOUT_MS = 10_000;

/**
 * The two chromes this suite photographs. Three ship, and Glow is the default; it has no
 * baseline because nobody has captured one. See `ui/src/design/themes.ts`.
 */
export type ChromeId = "paper" | "graphite";

/** What the chrome pin observed, rather than what it asked for. */
export interface PinnedChrome {
  readonly chromeId: ChromeId;
  /**
   * What `applyChrome` wrote onto the document root — `"light"` or `"dark"`.
   *
   * Read back rather than derived from `chromeId`, so this is evidence that the document
   * repainted rather than a restatement of the request. A caller comparing two chromes
   * asserts on this instead of on a table of ids kept in the test harness, which would go
   * stale silently the day a third chrome arrived.
   */
  readonly appearance: string;
}

/** Wait out `SETTLE_MS`. See the constant for why there is nothing better to wait for. */
export async function settle(): Promise<void> {
  await browser.pause(SETTLE_MS);
}

/**
 * Remove every key `ui/src/lib/renderer.ts` writes to localStorage: the force pin, the
 * crash-in-progress marker, and the two that record a fallback once one has happened.
 *
 * All four, always, rather than only the one a given caller happens to have written
 * itself. WKWebView keeps a page's localStorage for `tauri://localhost` under the
 * developer's own `~/Library/WebKit/tervin/...`, not under whatever HOME a harness or a
 * pipeline sets (see `wdio.conf.ts`'s own note on that path), so this store is one thing
 * shared by every build carrying the `tervin` identifier, the owner's own ordinary launch
 * included.
 *
 * A stop before the first painted frame is why clearing less than all four is not enough.
 * `chooseRenderer` clears `tervin.renderer.attempt` once a frame lands, so the marker
 * survives only a run that never reached that point, which is what SIGTERM produces when
 * it lands mid launch, and both this harness and `scripts/warden.mjs` stop the app with
 * signals. Reading that marker later cannot tell a stop from a crash, so the ladder steps
 * down, writes `fellBack` and `fellBackFrom`, and the next launch shows the switch notice
 * even though nothing crashed. A cleanup that removes only the pin it set leaves those two
 * behind for the next launch, on this suite or on a person's own Tervin, to find.
 *
 * So every caller uses this rather than removing keys by hand: the suite's own `before`
 * hook, and `renderer-comparison.e2e.ts`'s pin and unpin.
 */
export async function clearRendererState(): Promise<void> {
  await browser.execute(() => {
    localStorage.removeItem("tervin.renderer.force");
    localStorage.removeItem("tervin.renderer.fellBack");
    localStorage.removeItem("tervin.renderer.fellBackFrom");
    localStorage.removeItem("tervin.renderer.attempt");
  });
}

/**
 * How many notices a pin will dismiss before it decides the stack is refilling.
 *
 * The toast host scrolls rather than growing past a quarter of the window, which is about
 * six rows at its own line height (`.toast-host`'s `max-height` in `base.css`), and
 * `pushNotice` drops a repeat. Twelve is double the number the host will show at once, so
 * reaching it means something is raising sentences faster than this can dismiss them, which
 * is a finding rather than a reason to keep pressing a button.
 *
 * The bound is the notice rail's own, moved: the rail was a band above the surface at the
 * same `25vh`, and the host is anchored on the bottom edge instead, which is what makes the
 * bound load-bearing rather than tidy. Unbounded it grows upward and the oldest rows leave
 * the top of the window where nothing can reach them.
 */
const MAX_NOTICES_TO_DISMISS = 12;

/**
 * Empty the notice rail by dismissing what is in it, and answer with what was dismissed.
 *
 * A run reaches the first frame with a rail that is not always empty, and one of those
 * notices is not incidental: the renderer step-down. Tervin writes a marker before it
 * builds a WebGL context and clears it only once a frame has painted, so an application
 * this harness ends with `SIGTERM` leaves the marker behind, and the next launch steps
 * down and says so. That sentence is correct, and it is 35px of rail between the top bar
 * and everything under it.
 *
 * **Notices only.** A notice is Tervin saying what it did, and dismissing one is reading
 * it. A clipboard request is a *question* with a program waiting on the answer, and a
 * harness that answered questions to tidy the screen would be deciding something on a
 * person's behalf to get a nicer photograph. Anything left in the rail is reported here
 * and refused by `capture`.
 *
 * The return value is not decoration: what was cleared has to be printable, or a run
 * quietly sweeps away the notice that was the most interesting thing on screen.
 */
export async function clearNoticeRail(): Promise<string[]> {
  const dismissed: string[] = [];
  for (let i = 0; i < MAX_NOTICES_TO_DISMISS; i++) {
    const standing = await $$('[data-testid="notice"]').length;
    if (standing === 0) break;

    const row = await $('[data-testid="notice"]');
    const text = (await row.getText()).replace(/\s+/g, " ").replace(/ Dismiss$/, "").trim();
    await row.$('[data-testid="notice-dismiss"]').click();
    // Waited for rather than assumed: the next turn of this loop asks how many rows are
    // left, and would count the one just dismissed if it asked too early.
    await browser.waitUntil(
      async () => (await $$('[data-testid="notice"]').length) < standing,
      { timeout: 5_000, timeoutMsg: `Dismiss did not remove the notice "${text}"` },
    );
    dismissed.push(text);
  }
  return dismissed;
}

/** The viewport as the page reports it. */
export async function readViewport(): Promise<Viewport> {
  return await browser.execute(function () {
    return {
      cssWidth: window.innerWidth,
      cssHeight: window.innerHeight,
      devicePixelRatio: window.devicePixelRatio,
    };
  });
}

/** The display this window is on, as the page reports it. */
export interface Display {
  /** `screen.width` in CSS pixels: the whole display, menu bar and Dock included. */
  readonly width: number;
  /** `screen.height`, same unit. */
  readonly height: number;
  /** `screen.availWidth`: what is left for a window once the Dock is out of the way. */
  readonly availWidth: number;
  /** `screen.availHeight`, which is the one the menu bar takes from. */
  readonly availHeight: number;
  /** The backing scale, so a display and a viewport can be read in the same unit. */
  readonly devicePixelRatio: number;
}

/**
 * What display this window is on, in the same unit the layout branches on.
 *
 * `screen.width` is CSS pixels on macOS — the "looks like" size rather than the panel's —
 * which is what makes it comparable with a viewport width at all. Read at the moment of a
 * resize rather than once at start-up, because a window dragged between two displays
 * mid-run changes this and `devicePixelRatio` together.
 */
export async function readDisplay(): Promise<Display> {
  return await browser.execute(function () {
    return {
      width: window.screen.width,
      height: window.screen.height,
      availWidth: window.screen.availWidth,
      availHeight: window.screen.availHeight,
      devicePixelRatio: window.devicePixelRatio,
    };
  });
}

/** One request for a viewport size, and everything the window answered it with. */
export interface WidthAttempt {
  /** What was asked for, in CSS pixels. */
  readonly asked: { readonly cssWidth: number; readonly cssHeight: number };
  /** What the page reports now, which is the answer rather than the request. */
  readonly achieved: Viewport;
  /** The display it is on, read after the resize rather than before it. */
  readonly display: Display;
  /** `devicePixelRatio` before the resize, so a window that changed display is visible. */
  readonly ratioBefore: number;
  /** Why the window is not the size it was asked for, or null when it is. */
  readonly refusal: string | null;
}

/**
 * Why a window is not the size it was told to be, or null when it is.
 *
 * Pure, and separate from both callers, for the reason `refuseUnlessComparable` is
 * separate from its throw: the decision is the thing worth asserting, and `visual.test.ts`
 * asserts it without a window.
 *
 * The message carries all three diagnoses because they are told apart by arithmetic a
 * reader should not have to do. A page that came back at exactly 1/`scale` of the request
 * means the physical-pixel multiplication was skipped. One short by a few points means
 * the window manager trimmed the size. One that stopped at the display's own width means
 * this machine cannot show a window that wide at all, which is not a defect in anything
 * and is the case `WIDEST_WIDTH_THE_DESIGN_PASS_NAMES` exists for.
 */
export function whyTheWindowIsNotThatSize(
  asked: { cssWidth: number; cssHeight: number },
  achieved: Viewport,
  display: Display,
  scale: number,
): string | null {
  if (achieved.cssWidth === asked.cssWidth && achieved.cssHeight === asked.cssHeight) {
    return null;
  }
  return (
    `asked for a ${asked.cssWidth}x${asked.cssHeight} CSS-pixel viewport and the page ` +
    `reports ${achieved.cssWidth}x${achieved.cssHeight} at devicePixelRatio ` +
    `${achieved.devicePixelRatio}. The window API takes physical pixels, so that viewport ` +
    `needs a ${Math.round(asked.cssWidth * scale)}x${Math.round(asked.cssHeight * scale)} ` +
    `window, and this display is ${display.width}x${display.height} CSS pixels ` +
    `(${display.availWidth}x${display.availHeight} once the menu bar and the Dock are out) ` +
    `at devicePixelRatio ${display.devicePixelRatio}. A page that came back at 1/${scale} ` +
    `of what was asked for means the ratio was not applied; one short by a few points ` +
    `means the display refused the size; and one that stops at the display's own width ` +
    `means this machine cannot show a window that wide at all.`
  );
}

/**
 * Ask for a viewport size and answer with what the window did, without throwing.
 *
 * Two callers want opposite things from the same act. `setCssWidth` is pinning a frame
 * and a size it did not get is the end of that frame, so it throws. The scenario that
 * asks for `WIDEST_WIDTH_THE_DESIGN_PASS_NAMES` is asking a *question* — can this display
 * give a window that wide — to which "no" is an answer and not an error, and the answer
 * has to carry the display that produced it or it is a number nobody can act on.
 *
 * The wait is the same either way, and it is a real wait even when the answer will be no:
 * a window manager that would have granted the size on the second frame and was given no
 * chance to is a refusal about this harness rather than about the display.
 */
export async function tryCssWidth(
  cssWidth: number,
  cssHeight: number = BASELINE_CSS_HEIGHT,
): Promise<WidthAttempt> {
  const before = await readViewport();
  const scale = before.devicePixelRatio;
  await browser.setWindowRect(
    null,
    null,
    Math.round(cssWidth * scale),
    Math.round(cssHeight * scale),
  );

  let achieved = before;
  try {
    await browser.waitUntil(
      async () => {
        achieved = await readViewport();
        return achieved.cssWidth === cssWidth && achieved.cssHeight === cssHeight;
      },
      { timeout: RESIZE_TIMEOUT_MS, interval: 100 },
    );
  } catch {
    // The last reading stands, and `refusal` is what says what it means. Swallowed rather
    // than rethrown because this function's whole job is to report the answer.
  }
  // The `resize` the page is owed, delivered now. WebKit fires it at its next rendering
  // update, and this webview is hidden and runs none on its own (`well.e2e.ts` counts 0
  // frames in an idle second), so the event arrives late or not before the next reading.
  // Since spec 048 the sidebar reads the width on that event (`Sidebar.tsx`), and a 900px
  // window was measured still drawing its 256px column. The width itself is the one read
  // back above: this tells the page about a size it already has, and invents none.
  await browser.execute(() => window.dispatchEvent(new Event("resize")));
  const asked = { cssWidth, cssHeight };
  const display = await readDisplay();
  return {
    asked,
    achieved,
    display,
    ratioBefore: scale,
    refusal: whyTheWindowIsNotThatSize(asked, achieved, display, scale),
  };
}

/** One sentence naming what was asked for, what arrived, and the display it arrived on. */
export function describeWidthAttempt(attempt: WidthAttempt): string {
  const { asked, achieved, display } = attempt;
  const where =
    `on a ${display.width}x${display.height} CSS-pixel display ` +
    `(${display.availWidth}x${display.availHeight} available) at devicePixelRatio ` +
    `${display.devicePixelRatio}`;
  // The granted sentence carries the display too, and that is deliberate: a log line that
  // only says where it is when something went wrong is one nobody can compare across two
  // machines, which is the comparison this whole record exists for.
  return attempt.refusal === null
    ? `${asked.cssWidth}x${asked.cssHeight} was granted: the viewport is ` +
        `${achieved.cssWidth}x${achieved.cssHeight} ${where}`
    : `${asked.cssWidth}x${asked.cssHeight} was refused: the viewport is ` +
        `${achieved.cssWidth}x${achieved.cssHeight} ${where}. ${attempt.refusal}`;
}

/**
 * Size the window so the *page* is `cssWidth` x `cssHeight`, and prove that it is.
 *
 * The multiplication is the whole function, and the read-back is what stops it being a
 * hope: `devicePixelRatio` is a property of the display the window is currently on, and a
 * window dragged between a 2x and a 1x display mid-run would otherwise produce two
 * baselines at two sizes under one name. Asking the page afterwards is the only answer
 * that is about the thing the layout used.
 *
 * Height is required as strictly as width. A display that cannot give the window 900
 * points is a display this baseline cannot be taken on, and saying so with both numbers
 * in the message is better than a frame that is short by the height of a menu bar and
 * differs from every other machine's.
 */
export async function setCssWidth(
  cssWidth: number,
  cssHeight: number = BASELINE_CSS_HEIGHT,
): Promise<Viewport> {
  const attempt = await tryCssWidth(cssWidth, cssHeight);
  if (attempt.refusal !== null) throw new Error(attempt.refusal);

  if (attempt.achieved.devicePixelRatio !== attempt.ratioBefore) {
    throw new Error(
      `the window changed devicePixelRatio from ${attempt.ratioBefore} to ` +
        `${attempt.achieved.devicePixelRatio} while being resized, which means it moved to ` +
        `a display with another scale factor. A frame taken now would not be the same ` +
        `picture as one taken before.`,
    );
  }
  return attempt.achieved;
}

/**
 * Put the window into `chromeId` through the control a user would use, and confirm it.
 *
 * Through the Settings panel rather than by writing the store, because the claim a
 * baseline rests on is that *this chrome is what the application paints* — and the store
 * is upstream of the two places that can disagree with each other, the picker's own idea
 * of which chrome is in force and the tokens actually on the document root.
 *
 * "Follow the system light/dark setting" is asserted off rather than switched off. While
 * it is on, the three chrome buttons are `disabled` (see `ChromeChoice` in
 * `ui/src/surfaces/settings/appearance.tsx`), so pressing one does nothing at all, and a pin that quietly
 * pressed a dead control would leave the chrome coming from the machine's own appearance
 * setting, which is precisely the thing that differs between two developers' runs.
 */
export async function pinChrome(chromeId: ChromeId): Promise<PinnedChrome> {
  await openSettingsAppearance();

  const sync = await $('[data-testid="theme-sync"]');
  // Absent when the host could not report its appearance at all, in which case following
  // it is not on offer and the buttons are live; see `theme-sync-unavailable`.
  if ((await sync.isExisting()) && (await sync.isSelected())) {
    throw new Error(
      `"Follow the system light/dark setting" is on, so the chrome is whatever this ` +
        `machine's appearance setting says and the two chrome buttons are disabled. A ` +
        `baseline cannot be pinned to ${chromeId} from here.`,
    );
  }

  const button = await $(`[data-testid="chrome-${chromeId}"]`);
  await button.waitForDisplayed({
    timeoutMsg: `the Settings panel has no chrome-${chromeId} button`,
  });
  await button.click();
  await browser.waitUntil(async () => (await button.getAttribute("aria-pressed")) === "true", {
    timeout: 10_000,
    timeoutMsg: `the ${chromeId} chrome button never reported itself as the one in force`,
  });

  await closeSettings();

  const appearance = await browser.execute(function () {
    return document.documentElement.dataset.appearance ?? "";
  });
  if (appearance !== "light" && appearance !== "dark") {
    throw new Error(
      `the document root carries no appearance after choosing the ${chromeId} chrome, so ` +
        `nothing here can say the chrome was applied rather than merely selected.`,
    );
  }
  return { chromeId, appearance };
}

/**
 * Photograph one element, having first refused every reason the frame would not be a
 * baseline.
 *
 * One `browser.execute` for everything read out of the page — the rect, the viewport,
 * what is in the notice rail and what is still animating — because those four have to
 * describe the *same* moment. Read in four round trips, a notice could arrive between the
 * question and the answer and the frame would be taken anyway.
 *
 * The refusals come before the screenshot rather than after it, so a scenario that cannot
 * be photographed says why instead of producing a picture nobody should compare.
 *
 * **The frame is taken more than once**, and the crop is only answered with when two of
 * them a settle apart are identical. See `MAX_PAINT_ATTEMPTS`: a window that has just been
 * resized paints its text twice, and nothing in the page says so.
 */
export async function capture(selector: string, options: CaptureOptions = {}): Promise<Capture> {
  let previous: Capture | null = null;
  let difference: Comparison | null = null;

  for (let attempt = 1; attempt <= MAX_PAINT_ATTEMPTS; attempt++) {
    const shot = await cropOnce(selector, options);
    if (
      previous !== null &&
      previous.image.width === shot.image.width &&
      previous.image.height === shot.image.height
    ) {
      // Read off *this* frame rather than the one before it, for the reason
      // `Capture.located` gives: a rect and the crop it is relative to only mean one
      // thing together, and this shot is the one the numbers below are about.
      const moves = (options.settlesApartFrom ?? []).flatMap((region) => {
        const found = shot.located.find((it) => it.selector === region.selector);
        return found === undefined ? [] : grown(found.within, region.pad ?? 0, shot);
      });
      difference = compare(previous.image, shot.image, {
        colourThreshold: 0,
        maxDifferingFraction: 1,
        ignore: moves,
      });
      if (difference.differing === 0) {
        if (attempt > 2) console.log(`[e2e] ${selector} settled on attempt ${attempt}`);
        return shot;
      }
    }
    previous = shot;
    await settle();
  }

  throw new Error(
    `${selector} was still repainting after ${MAX_PAINT_ATTEMPTS} frames a settle apart: ` +
      `${difference === null ? "its crop changed size every time" : describeDifference(difference)}. ` +
      `Nothing was animating, so this is either a window that has not finished painting or a ` +
      `region that genuinely moves. If it is the second, it belongs in IGNORED_REGIONS, ` +
      `which this check does honour — so what is left here is something that moves and is ` +
      `not on that list yet.`,
  );
}

/**
 * How many frames a crop is given to stop repainting.
 *
 * Six, which is a second and a quarter at `SETTLE_MS`, and it is a budget rather than a
 * measurement of how long this takes: in practice a crop agrees with its predecessor on
 * the second frame. It exists because of what a resize does to this window. `capture` used
 * to take one screenshot, and after a `setWindowRect` that frame was intermittently the
 * text as it was rasterised for the *old* layer size — a few thousand glyph-edge pixels
 * across every control in the bar, appearing in perhaps one run in three and never in the
 * same place twice. Nothing was animating, so `waitUntilStill` had nothing to see.
 *
 * The generosity is deliberately asymmetric. Exhausting this budget costs a red run with
 * the box printed; not having it costs a committed picture of a window mid-repaint, which
 * is the kind of baseline that goes red for somebody else on a machine that is fine.
 */
const MAX_PAINT_ATTEMPTS = 6;

/** One crop, from one screenshot: the whole of `capture` except the settling. */
async function cropOnce(selector: string, options: CaptureOptions = {}): Promise<Capture> {
  const { probe, frame } = await photograph(selector, options);
  const rect = padded(
    deviceRect(probe.rect, probe.devicePixelRatio),
    Math.round((options.pad ?? 0) * probe.devicePixelRatio),
    frame,
  );
  return {
    selector,
    image: crop(frame, rect),
    rect,
    frame: { width: frame.width, height: frame.height },
    viewport: {
      cssWidth: probe.cssWidth,
      cssHeight: probe.cssHeight,
      devicePixelRatio: probe.devicePixelRatio,
    },
    renderer: probe.renderer,
    located: locatedWithin(probe, rect),
  };
}

/**
 * The probe's regions, re-based onto a crop taken out of the same reading.
 *
 * One function because two callers need the answer from the *same* probe: the crop
 * itself, and the pre-flight below that refuses a forbidden region before any picture is
 * taken. `Capture.located` says why re-basing across two readings is the mistake this
 * shape prevents.
 */
function locatedWithin(probe: CaptureProbe, rect: DeviceRect): LocatedRegion[] {
  return probe.located.map((found) => ({
    selector: found.selector,
    present: found.rects.length > 0,
    within: found.rects
      .map((box) => rectWithin(rect, deviceRect(box, probe.devicePixelRatio)))
      .filter((overlap): overlap is DeviceRect => overlap !== null),
  }));
}

/**
 * Where the located regions are, read without taking a picture at all.
 *
 * One `browser.execute` and no screenshot, which is the whole point: it answers the
 * question "does this crop contain a pane" *before* `capture` starts photographing the
 * window six times to watch it settle. Two things follow from that ordering, and both
 * were paid for before it existed. A crop that must never be stored is no longer
 * photographed at all, which is what the guard's own sentence has always claimed. And a
 * scrim over a live pane stopped racing: a pane's terminal cursor blinks on a window
 * that holds key focus, so the settle budget ran out first and the refusal that came
 * back was "this is still repainting" instead of "there is a pane in this picture" —
 * true, useless, and different from run to run.
 *
 * It answers an empty list when the crop is not there to be measured. That is not a
 * judgement: `capture` refuses a missing or zero-sized subject in a sentence of its own,
 * and duplicating that here would be two messages for one fault.
 */
async function locateBeforePhotographing(
  selector: string,
  options: CaptureOptions,
): Promise<readonly LocatedRegion[]> {
  const probe = await browser.execute(probeForCapture, selector, options.card === true, [
    ...(options.locate ?? []),
  ]);
  if (!probe.found || probe.rect.width === 0 || probe.rect.height === 0) return [];
  const frame = {
    width: Math.round(probe.cssWidth * probe.devicePixelRatio),
    height: Math.round(probe.cssHeight * probe.devicePixelRatio),
  };
  const rect = padded(
    deviceRect(probe.rect, probe.devicePixelRatio),
    Math.round((options.pad ?? 0) * probe.devicePixelRatio),
    frame,
  );
  return locatedWithin(probe, rect);
}

/**
 * Everything `capture` refuses, and then the whole frame rather than a crop of it.
 *
 * Split out because the measuring half of this module reads several surfaces out of one
 * picture — the well against the bars around it — and cropping each of them would take a
 * separate screenshot per surface, which is a separate *moment* per surface. Two moments
 * are exactly what a claim about one screen may not be assembled from.
 *
 * `selector` is still required, and is what stillness is judged inside. A caller that
 * wants the whole window passes `APP_ROOT`.
 */
async function photograph(
  selector: string,
  options: CaptureOptions = {},
): Promise<{ probe: CaptureProbe; frame: Image }> {
  // Once here for the whole document, because a card is photographed with a margin around
  // it and the scrim behind that margin is in the picture while being outside the crop's
  // own element — which is all `waitUntilStill`'s probe can see.
  if ((await settleAnimations()) > 0) await settle();
  const probe = await waitUntilStill(selector, options);

  if (!probe.found) {
    throw new Error(
      options.card === true
        ? `nothing matches ${selector}, or the match wraps nothing, so there is no card to ` +
          `photograph`
        : `nothing matches ${selector}, so there is nothing to photograph`,
    );
  }
  if (probe.rect.width === 0 || probe.rect.height === 0) {
    throw new Error(
      `${selector} is ${probe.rect.width}x${probe.rect.height} CSS pixels, so it is on the ` +
        `page and draws nothing. A zero-sized baseline would pass for ever.`,
    );
  }
  if (!probe.railPresent) {
    throw new Error(
      `[data-testid="toast-host"] is not in the document, so this capture cannot tell ` +
        `whether anything was raised over the window it is about to photograph. The host ` +
        `is mounted whether or not it has a sentence in it (see shell/ToastHost.tsx), so ` +
        `its absence is a change to the shell rather than an empty host.`,
    );
  }
  if (probe.railHeight > 0 || probe.railRows.length > 0) {
    throw new Error(
      `the notice rail is ${Math.round(probe.railHeight)}px tall and holds ` +
        `${probe.railRows.length} row(s), which moves everything below it: ` +
        `${probe.railRows.join(" | ") || "(no text)"}. Answer or dismiss it before ` +
        `photographing this window.`,
    );
  }
  const frame = decode(Buffer.from(await browser.takeScreenshot(), "base64"));

  // The assumption every rect in `image.ts` rests on, checked at every capture rather
  // than reasoned about once: the frame is the viewport at the device pixel ratio. The
  // plugin snapshots the WKWebView with a default `WKSnapshotConfiguration`, which is
  // where that comes from, and a WebKit that ever answered at a different scale would
  // otherwise move every crop to the wrong quarter of the window without saying so.
  const expected = {
    width: Math.round(probe.cssWidth * probe.devicePixelRatio),
    height: Math.round(probe.cssHeight * probe.devicePixelRatio),
  };
  if (frame.width !== expected.width || frame.height !== expected.height) {
    throw new Error(
      `the screenshot is ${frame.width}x${frame.height} device pixels and a ` +
        `${probe.cssWidth}x${probe.cssHeight} CSS-pixel viewport at devicePixelRatio ` +
        `${probe.devicePixelRatio} should have produced ${expected.width}x${expected.height}. ` +
        `Cropping in device pixels is only correct while those agree.`,
    );
  }
  return { probe, frame };
}

/**
 * Put every animation on the page at the value it ends on, and say what was moved.
 *
 * This is the fix for the limitation `waitUntilStill` records and could not do anything
 * about, and the second width is what made it stop being theoretical. WebKit suspends the
 * document timeline for a webview it treats as not visible — `document.timeline.
 * currentTime` read 86 four and a half seconds apart — so a transition that starts on this
 * window never advances and never ends. It is *still*, which is what `waitUntilStill`
 * asks, and it is still at the value it started from rather than the one it settles on.
 *
 * Nothing found that until a picture was taken at the narrow width and then at 1440. The
 * bar mounted its `Search` button when the window widened past a threshold, `.btn` transitions
 * `color` and `border-color`, and the frame showed the button drawn in the faded colour it
 * begins the fade at — a control that looks disabled, in a committed picture, for ever.
 * 919 of the top bar's 253440 pixels, under both chromes, and every one of them a
 * statement about the harness rather than about Tervin.
 *
 * So the animations are finished rather than waited out. `finish()` seeks each one to its
 * effect end, which is the value a window somebody is looking at reaches inside the
 * motion table's 400ms ceiling; a hover is still `--motion-fast`'s 120ms, and that is now
 * the shortest of eight rungs rather than the only one. That is the state a
 * baseline is supposed to be a picture of, and it is what makes these pictures independent
 * of the *route* the window took to a width: photographed without it, 1440 after 720 is a
 * different picture from 1440 from cold, and only one of them is what the product looks
 * like.
 *
 * **An animation that refuses to finish is a failure, not a shrug.** `finish()` throws on
 * an animation with no end, meaning an infinite iteration count. That used to be read as
 * a design violation on sight, because a looping animation was an instant reject flat.
 * The rule is narrower now and the test that holds it is
 * `a_loop_runs_only_on_something_live`: a loop under one of `design/live.ts`'s eight
 * live-state selectors is legal, and it is exactly as unfinishable as an illegal one. So
 * the throw says a loop reached this crop, and whether that is the interface breaking the
 * table or a live element sitting inside a committed picture has to be established rather
 * than assumed.
 *
 * **Except inside the terminal, and that exemption was forced by a measurement.** On
 * 2026-08-17 every capture in both visual specs failed here with `blink_block_1 (The
 * object is in an invalid state.)`, and that animation is not Tervin's: xterm's DOM
 * renderer injects `@keyframes blink_block_${terminalClass}` at `1s step-end infinite` for
 * the cursor, one per terminal instance, and this application had stepped down to that
 * renderer — which is what `SIGTERM` teardown does over enough runs, as `clearNoticeRail`
 * records. The WebGL renderer paints the cursor and injects nothing. So the
 * throw was accusing Tervin's interface of a design violation belonging to a dependency,
 * on a machine state this harness produces routinely, and it took every picture in the
 * suite with it — the failure §23.7 says gets a visual suite deleted, arriving from the
 * rule the suite was enforcing.
 *
 * **So `.xterm` is exempt, and nothing else is.** The rule is about Tervin's chrome: a
 * blinking cursor is a program's cursor, `cursorBlink` is a setting somebody turns on, and
 * `probeForRenderedText` already exempts the same subtree by element for the same reason.
 * The exemption is xterm's own element rather than the pane that holds it, so a `@keyframes`
 * Tervin drew over a pane is still caught. And it cannot hide a loop from a *picture*:
 * `NEVER_IN_A_BASELINE` refuses a crop that overlaps a well at all, so no committed frame
 * can contain a pixel this exemption applies to.
 *
 * **What this does not repair.** The timeline is still suspended, so `waitUntilStill`'s
 * observation of stillness remains nearly vacuous on this window: nothing can advance
 * between two readings whether or not it was finished first. It is kept because it is the
 * check that would catch something this function could not settle, and because a window
 * driven in front of somebody would have a live timeline and a real answer.
 */
async function settleAnimations(): Promise<number> {
  const settled = await browser.execute(finishTheAnimations);
  if (settled.refused.length > 0) {
    throw new Error(
      `${settled.refused.length} animation(s) refused to be finished before this frame: ` +
        `${settled.refused.map((a) => `${a.name} (${a.why})`).join(", ")}. finish() throws ` +
        `only on an animation with no end. Animations inside xterm's own element are ` +
        `exempt and are not in that list, so this is either something in ui/src that ` +
        `loops, which the motion table allows only on a live element, or a second dependency ` +
        `that animates the way xterm's DOM-renderer cursor does. Which one it is, is the ` +
        `first thing to establish: search ui/src for the name above before reading it as a ` +
        `design violation.`,
    );
  }
  if (settled.exempted.length > 0) {
    console.log(`[e2e] left running, xterm's own: ${settled.exempted.join(", ")}`);
  }
  if (settled.finished.length > 0) {
    console.log(
      `[e2e] finished before the shutter: ${settled.finished
        .map((a) => `${a.name} (was ${a.state})`)
        .join(", ")}`,
    );
  }
  return settled.finished.length;
}

/**
 * Seek every unfinished animation to its end, inside the page.
 *
 * A top-level function because `browser.execute` serialises it. `document.getAnimations()`
 * rather than one element's subtree: an overlay card is photographed with a margin around
 * it, so the scrim behind that margin is in the picture while being outside the crop's
 * element entirely.
 *
 * `insideTheTerminal` is copied rather than shared with `probeForCapture`, which asks the
 * same question of the same elements: a serialised function can close over nothing, so a
 * helper at module scope would arrive in the page undefined.
 */
function finishTheAnimations() {
  /**
   * Whether an animation belongs to xterm rather than to Tervin.
   *
   * By the element it runs on and not by its name, because the name is generated —
   * `blink_block_1`, `blink_block_2`, one per terminal instance — and a check written
   * against today's names would stop matching the moment a cursor shape changed.
   */
  function insideTheTerminal(animation: Animation): boolean {
    const target = (animation.effect as KeyframeEffect | null)?.target ?? null;
    return target !== null && target.closest(".xterm") !== null;
  }

  const finished: Array<{ name: string; state: string }> = [];
  const refused: Array<{ name: string; why: string }> = [];
  // What the exemption actually skipped, so the caller can print it. An exemption nobody
  // can see the effect of is one that quietly stops applying — or one that was never
  // needed — and both of those are worth knowing from a log rather than from an argument.
  const exempted: string[] = [];
  for (const animation of document.getAnimations()) {
    if (animation.playState === "finished" || animation.playState === "idle") continue;
    const named = animation as unknown as {
      animationName?: string;
      transitionProperty?: string;
    };
    const name = named.animationName || named.transitionProperty || animation.id || "unnamed";
    const state = animation.playState;
    if (insideTheTerminal(animation)) {
      exempted.push(name);
      continue;
    }
    try {
      animation.finish();
      finished.push({ name, state });
    } catch (e) {
      refused.push({ name, why: String((e as Error)?.message ?? e) });
    }
  }
  return { finished, refused, exempted };
}

/**
 * How many settles a crop is given to stop moving.
 *
 * Four, which is 1.6 seconds at `SETTLE_MS` and four times the motion table's ceiling.
 * Anything still advancing after that is looping, and the table allows a loop only under
 * a live-state selector, so failing here reports either a loop where the table forbids
 * one or a live element inside a committed crop. Neither is impatience.
 */
const MAX_STILLNESS_ATTEMPTS = 4;

/**
 * Wait until nothing inside the crop is advancing, and answer with the last reading.
 *
 * Stillness is observed rather than inferred from `playState`, and that distinction was
 * forced by a measurement. On the window this harness drives, `document.timeline.
 * currentTime` does not advance at all — it read 86 four and a half seconds apart — and
 * every CSS transition on the shell's buttons sits at `playState: "running"`,
 * `startTime: null`, `currentTime: 0` for ever. WebKit suspends the document timeline
 * for a webview it considers not visible, and this window is behind the terminal that
 * launched it. Refusing on `playState` alone therefore refused every frame, while
 * refusing on nothing at all would photograph a real transition mid-flight on a window
 * somebody is looking at. Comparing two readings answers the question that was actually
 * being asked: is anything changing?
 *
 * **What this could not do anything about is now done before it runs.** A suspended
 * timeline means a transition that started never advances, so the crop showed the value it
 * started from — stable, and stable at the *wrong* end. `settleAnimations` seeks every
 * animation to its end before the shutter, which is the value a live window reaches in
 * 120ms, so this function is now asking its question of a page that has already settled.
 * It is kept for the case it would still catch — something that keeps moving after being
 * finished — and because a window driven in front of somebody has a live timeline and
 * gives this a real answer.
 */
async function waitUntilStill(
  selector: string,
  options: CaptureOptions = {},
): Promise<CaptureProbe> {
  const card = options.card === true;
  const locate = [...(options.locate ?? [])];
  let reading = await browser.execute(probeForCapture, selector, card, locate);
  for (let attempt = 0; attempt < MAX_STILLNESS_ATTEMPTS; attempt++) {
    if (reading.animating.length === 0) return reading;
    // Finished rather than waited out, and inside the loop rather than only before it.
    // Measured: a transition can start *after* `photograph`'s first sweep, because the
    // style change that begins it is not resolved until something forces layout — and
    // this probe's `getBoundingClientRect` is what forces it. Sweeping only once left the
    // frame at the start of a fade that the *next* capture then finished, which showed up
    // as two frames of one unchanged window differing by 2017 pixels.
    await settleAnimations();
    await settle();
    const again = await browser.execute(probeForCapture, selector, card, locate);
    if (again.animating.length === 0) return again;
    if (motionOf(again) === motionOf(reading)) {
      throw new Error(
        `${again.animating.length} animation(s) inside ${selector} are still reported as ` +
          `running after being finished (${motionOf(again)}), and nothing moved between two ` +
          `readings a settle apart. finish() seeks an animation to its end, so one that ` +
          `survives it is being restarted by something on every frame.`,
      );
    }
    reading = again;
  }
  throw new Error(
    `${reading.animating.length} animation(s) inside ${selector} were still advancing after ` +
      `${(MAX_STILLNESS_ATTEMPTS * SETTLE_MS) / 1000}s (${motionOf(reading)}), so this frame ` +
      `is a moment in a transition rather than a state. Nothing in this interface may loop.`,
  );
}

/** Two readings with the same motion string had nothing move between them. */
function motionOf(probe: CaptureProbe): string {
  return probe.animating.map((a) => `${a.name}@${a.at}`).join(", ");
}

/** What `probeForCapture` hands back. Named so the stillness loop can carry one. */
type CaptureProbe = Awaited<ReturnType<typeof probeForCapture>>;

/**
 * A sentence naming how far apart two frames came out, for a failure message.
 *
 * The box matters more than the count. "1,240 pixels differ" says a comparison failed;
 * "1,240 pixels differ, all inside a 96x18 box at (212, 11)" says which control moved,
 * and that is usually the whole diagnosis — a change confined to four small arcs at a
 * card's corners is a radius, and one spread across a band is a fill. It is the first
 * line of every baseline failure, printed before the three paths, because it is often
 * the answer without anybody having to open a picture.
 */
export function describeDifference(comparison: Comparison): string {
  const counted =
    `${comparison.differing} of ${comparison.comparable} comparable pixels differ ` +
    `(${comparison.ignored} ignored)`;
  if (comparison.differing === 0) return counted;

  const box = differingBounds(comparison.diff);
  // A count with no marked pixel is pixelmatch and this function disagreeing about what
  // was counted, which is worth saying rather than printing an empty box.
  return box
    ? `${counted}, all inside a ${box.width}x${box.height} box at (${box.x}, ${box.y}) of the crop`
    : `${counted}, none of which are marked in the diff image`;
}

/**
 * The smallest box containing every pixel pixelmatch marked as differing, or null.
 *
 * Exact red is the predicate, matching `image.test.ts`: pixelmatch paints a differing
 * pixel `[255, 0, 0]`, and that is every pixel it counts. There is no second colour to
 * look for — `image.ts` passes `includeAA: true`, so nothing is set aside as
 * anti-aliasing and painted yellow. While it was, this box was drawn from whichever few
 * per cent of a change survived that test, and a radius that moved a whole corner
 * reported a box a few pixels across.
 */
function differingBounds(diff: Image): DeviceRect | null {
  let left = diff.width;
  let top = diff.height;
  let right = -1;
  let bottom = -1;
  for (let y = 0; y < diff.height; y++) {
    for (let x = 0; x < diff.width; x++) {
      const at = (y * diff.width + x) * 4;
      if (diff.data[at] !== 255 || diff.data[at + 1] !== 0 || diff.data[at + 2] !== 0) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) return null;
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}

/**
 * A rect in CSS pixels, as device pixels.
 *
 * Both edges are rounded and the size is the difference, rather than the size being
 * rounded on its own. Rounding the size lets an element flush with the window's right
 * edge land one pixel past the frame — which `image.ts` refuses outright, correctly, and
 * which would then read as a bug in the crop rather than in the arithmetic that produced
 * it. Rounding edges also makes two adjacent crops tile with no seam and no overlap.
 */
/**
 * A rect grown by `by` device pixels on every side, clipped to the frame.
 *
 * Clipped rather than refused, unlike `image.ts` and for the reason `rectWithin` gives:
 * a margin that runs off the window is a fact about where a surface sits, not a mistake
 * about units. The clip is visible in the outcome rather than silent — the crop's size
 * is recorded beside every baseline, so a surface that moved near an edge and lost half
 * its margin comes back as a size mismatch with both numbers in the message.
 */
function padded(
  rect: DeviceRect,
  by: number,
  frame: { width: number; height: number },
): DeviceRect {
  if (by <= 0) return rect;
  const left = Math.max(0, rect.x - by);
  const top = Math.max(0, rect.y - by);
  const right = Math.min(frame.width, rect.x + rect.width + by);
  const bottom = Math.min(frame.height, rect.y + rect.height + by);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

function deviceRect(
  rect: { x: number; y: number; width: number; height: number },
  scale: number,
): DeviceRect {
  const left = Math.round(rect.x * scale);
  const top = Math.round(rect.y * scale);
  const right = Math.round((rect.x + rect.width) * scale);
  const bottom = Math.round((rect.y + rect.height) * scale);
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * Everything `capture` needs to know about the page, read in one go.
 *
 * A top-level function because `browser.execute` serialises it and sends it to the
 * webview: it can close over nothing, and every value it hands back has to survive JSON.
 */
function probeForCapture(selector: string, card: boolean, locate: string[]) {
  /**
   * Whether an animation belongs to xterm rather than to Tervin. See
   * `finishTheAnimations`, which holds the reasoning and the same three lines — a
   * serialised function can close over nothing, so this cannot be shared with it.
   *
   * It has to agree with that one exactly. An animation `settleAnimations` leaves alone
   * and this one reports as moving is an animation nothing can ever settle, and
   * `waitUntilStill` would spend its whole budget on it and then blame the interface.
   */
  function insideTheTerminal(animation: Animation): boolean {
    const target = (animation.effect as KeyframeEffect | null)?.target ?? null;
    return target !== null && target.closest(".xterm") !== null;
  }

  /**
   * Which renderer drew the terminal, as far as the document can say. See
   * `BaselineRecord.renderer` for what this is recorded for and what it is not.
   *
   * Read off the document rather than out of the application's own state, which would
   * need a hook into `ui/src` that exists only for this. xterm's DOM renderer names
   * itself: it adds `xterm-dom-renderer-owner-<n>` to the terminal element and draws
   * rows of spans. WebGL paints into a canvas and puts nothing else in the document.
   *
   * The canvas answer used to be ambiguous, because a 2D canvas renderer sat between the
   * two and left the same mark. xterm.js 6.0.0 published no canvas addon, so a canvas
   * under `.xterm-screen` now has exactly one author.
   */
  function whichRendererDrewTheTerminal(): string {
    if (document.querySelector(".xterm") === null) return "no terminal on screen";
    if (document.querySelector('[class*="xterm-dom-renderer-owner-"]') !== null) return "dom";
    if (document.querySelector(".xterm-screen canvas") !== null) return "webgl";
    return "unrecognised: a terminal is mounted and neither renderer's mark is on it";
  }

  const host = document.querySelector(selector);
  const el = host === null ? null : card ? host.firstElementChild : host;
  const box = el?.getBoundingClientRect();
  const rail = document.querySelector('[data-testid="toast-host"]');
  return {
    found: el !== null,
    // Located in the same round trip as the crop, and against the same layout. An
    // absent one comes back as an empty list rather than being dropped: an ignore rect
    // that has stopped matching anything is a rect that has silently stopped suppressing
    // what it was written for, which is the one way that list fails without a message.
    //
    // Every match, not the first — see `LocatedRegion.within`. A split workspace has one
    // `pane-well` per pane, and the guard that keeps a person's shell out of a committed
    // picture is only as good as the number of wells it looked at.
    located: locate.map((within) => ({
      selector: within,
      rects: Array.from(document.querySelectorAll(within)).map((found) => {
        const rect = found.getBoundingClientRect();
        return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
      }),
    })),
    rect: {
      x: box?.x ?? 0,
      y: box?.y ?? 0,
      width: box?.width ?? 0,
      height: box?.height ?? 0,
    },
    cssWidth: window.innerWidth,
    cssHeight: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio,
    renderer: whichRendererDrewTheTerminal(),
    railPresent: rail !== null,
    railHeight: rail ? rail.getBoundingClientRect().height : 0,
    railRows: rail
      ? Array.from(rail.children).map((row) =>
          (row.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 200),
        )
      : [],
    // Every animation that is not already finished or cancelled, with the position it is
    // at. The position is the whole point — see `waitUntilStill`: what says a frame is
    // still is two readings agreeing, not a `playState` this harness cannot trust.
    // xterm's are left out for the reason `settleAnimations` gives, and they reach here
    // whenever the crop is `APP_ROOT`, which is what `measureSurfaces` photographs.
    animating: el
      ? el
          .getAnimations({ subtree: true })
          .filter(
            (a) => a.playState !== "finished" && a.playState !== "idle" && !insideTheTerminal(a),
          )
          .map((animation) => {
            const named = animation as unknown as {
              animationName?: string;
              transitionProperty?: string;
            };
            return {
              name: named.animationName || named.transitionProperty || animation.id || "unnamed",
              at: Number(animation.currentTime ?? -1),
              state: animation.playState,
            };
          })
      : [],
  };
}

/**
 * Put the keyboard back into a pane, and wait until one has it.
 *
 * A pane takes focus by itself when it becomes the active one and nothing is layered
 * over the workspace, and gives it up when something is (`TerminalPane.tsx`). What that
 * effect cannot recover from is focus moving to a control that then goes away: pressing
 * Dismiss on a notice leaves the keyboard on a button which unmounts a moment later, and
 * neither `active` nor `blocked` has changed, so nothing re-runs and no pane has it.
 * Measured rather than reasoned — closing the Settings panel restores the pane's focus
 * correctly, and clearing the rail is what does not.
 *
 * Through the helper textarea rather than the pane's box, for the reason `pane.ts` gives
 * at length: this plugin's click is `el.click()` followed by `el.focus()` and never a
 * `mousedown`, so clicking the pane's `<div>` reaches xterm's mouse handler not at all
 * and focuses nothing. The textarea is where a real click would have put the caret.
 */
export async function focusAPane(): Promise<void> {
  const target = await $(".xterm-helper-textarea");
  await target.waitForExist({ timeout: 30_000, timeoutMsg: "the workspace has no pane" });
  if ((await $$(".xterm.focus").length) !== 1) await target.click();
  await browser.waitUntil(async () => (await $$(".xterm.focus").length) === 1, {
    timeout: 20_000,
    timeoutMsg: "no pane took the keyboard after the notice rail was cleared",
  });
}

/**
 * Everything a frame has to be pinned to before it is photographed, and the window's
 * own rect as it was found so a spec can put it back.
 *
 * Here rather than in one of the two specs that need it, because they need the *same*
 * window: `appearance.e2e.ts` measures it and `visual.e2e.ts` compares it against a
 * committed picture, and a pin that drifted between the two would make the stored frame
 * a picture of a window the measuring scenarios never saw.
 */
export async function pinTheWindow(): Promise<{
  x: number;
  y: number;
  width: number;
  height: number;
}> {
  await waitForWorkspace();

  // The surface is pinned like everything else. Tervin restores the surface it was last
  // on, so a frame taken without choosing one is a picture of whatever the profile
  // happened to hold — which is the first thing to differ between a fresh checkout and
  // a machine that has run this suite before.
  await openTerminalSurface();

  // A crop of text photographed before the bundled faces arrive is a picture of the
  // fallback, and the two are the same size in this design system, so the difference is
  // exactly the kind that shows up as a few hundred differing pixels and no explanation.
  await browser.waitUntil(
    async () => await browser.execute(() => document.fonts.status === "loaded"),
    { timeout: 30_000, timeoutMsg: "the bundled typefaces never finished loading" },
  );

  const asFound = await browser.getWindowRect();
  await setCssWidth(BASELINE_CSS_WIDTH, BASELINE_CSS_HEIGHT);
  await pinChrome("graphite");

  // Printed rather than swept quietly. A run reaches here with the renderer step-down
  // notice on screen more often than not — this harness ends the application with
  // `SIGTERM`, which leaves the marker Tervin writes before it builds a renderer, so
  // the next launch steps down and says so — and clearing that without saying it was
  // there would hide the one line on screen that describes the machine the picture was
  // taken on. It also means these crops are of the chrome and not of the well: a
  // stepped-down renderer draws the terminal differently, and nothing here photographs
  // the terminal.
  const cleared = await clearNoticeRail();
  if (cleared.length > 0) console.log(`[e2e] dismissed before capturing: ${cleared.join(" | ")}`);

  // Which pane holds the keyboard is part of the frame — an unfocused pane draws a
  // hollow cursor and wears the inactive dim layer — so it is pinned like the width and
  // the chrome rather than left to whatever the Settings panel gave back.
  await focusAPane();
  await settle();
  return asFound;
}

/** ⌘, and the Appearance section, which is where the chrome pin is set. */
async function openSettingsAppearance(): Promise<void> {
  await browser.keys([Key.Command, ","]);
  await $('[data-testid="settings-surface"]').waitForDisplayed({
    timeoutMsg: "⌘, did not open the Settings surface",
  });
  await $('[data-testid="settings-nav-appearance"]').click();
}

/**
 * Leave Settings and wait for it to be gone.
 *
 * Waited for rather than fired and forgotten, because the next thing a caller does is
 * photograph the window this surface is filling. ⌘1 rather than a Close button: Settings
 * is a surface since phase 2b and the way out of one is another one.
 */
async function closeSettings(): Promise<void> {
  await browser.keys([Key.Command, "1"]);
  await $('[data-testid="settings-surface"]').waitForDisplayed({
    reverse: true,
    timeoutMsg: "the Settings surface stayed on screen after ⌘1",
  });
}

/* ------------------------------------------------------- measuring a rendered frame */

/** The element the shell mounts into. `ui/index.html`. */
export const APP_ROOT = "#root";

/**
 * How a surface is pointed at.
 *
 * A `data-testid`, because a scenario may not select by class: a class is paint, and a
 * stylesheet tidy that renames one has no way of knowing a measurement depended on it.
 */
export interface SurfaceRef {
  /** A `[data-testid="…"]` selector. The first match is the one measured. */
  readonly selector: string;
  /**
   * Measure the one element the match *wraps* rather than the match itself.
   *
   * Every dialog in the product is a card inside a full-window scrim, and it is the
   * scrim that carries the testid, so `[data-testid="palette-dialog"]` is the whole
   * viewport and the thing worth measuring is its only child. This is the same walk
   * `components/overlays.dom.test.tsx` makes for the same reason, and it is why a card
   * needs no testid of its own: it is found through the dialog that owns it.
   */
  readonly card?: boolean;
}

/** One surface to measure, named in the words a failure message should use. */
export interface SurfaceSpec extends SurfaceRef {
  /** What this surface *is*, for a message: "the well", "the status rail". */
  readonly what: string;
  /**
   * Surfaces drawn on top of this one, whose pixels are therefore not its own.
   *
   * Required rather than inferred, because the two cases that matter here cannot be
   * told apart by geometry: the well fills the surface area, so measuring the surface
   * area without subtracting the well measures the well twice under two names, and an
   * open dialog covers the middle of whatever is behind it. Naming the occluders at the
   * call site keeps a wrong measurement impossible to get silently — a surface that is
   * entirely covered has nothing left to count and says so.
   */
  readonly minus?: readonly SurfaceRef[];
}

/**
 * One surface to locate, named in the words a failure message should use.
 *
 * `SurfaceRef` plus `what` and nothing else, `readSurfaceBoxes`'s input rather than
 * `SurfaceSpec`, because `readSurfaceBoxes` reads one box and has nowhere to subtract a
 * `minus` list from. A caller passing `SurfaceSpec` values that carry occluders meant for
 * `measureSurfaces` would have that field read and dropped without a sign it happened;
 * leaving it off this type turns that omission into a compile error instead.
 */
export interface SurfaceLocation extends SurfaceRef {
  /** What this surface *is*, for a message: "the well", "the palette's card". */
  readonly what: string;
}

/** What one surface was measured to be painted, and how sure that reading is. */
export interface SurfaceFill {
  readonly what: string;
  /** `#rrggbb`, the most common colour in the part of the surface that is on screen. */
  readonly hex: string;
  /** WCAG 2.1 relative luminance of `hex`, from `ui/src/design/contrast.ts`. */
  readonly luminance: number;
  /** How much of the counted area is that one colour, 0–1. */
  readonly share: number;
  /** Pixels counted: the surface's device-pixel area, less anything drawn over it. */
  readonly counted: number;
  /** Where it was read, in device pixels, so a failure can be looked at. */
  readonly rect: DeviceRect;
}

/**
 * How much of a surface has to be one colour before that colour is called its fill.
 *
 * A half, which is the point below which "the colour of this surface" stops being a fact
 * about the surface and becomes a guess between two of them — and a measurement that
 * guessed would report the wrong token with full confidence. Under it, `measureSurfaces`
 * refuses and prints the share rather than answering.
 *
 * Not tuned to what was measured, but well clear of it, which is the check worth having.
 * On the bare frame, across both chromes, the well reads 93.1–93.8% of its 1,019,008
 * pixels, the top bar 76.1%, the status rail 88.0–88.1% and the page in the gutter 81.5%.
 * With the command palette open, the well is no longer one of the surfaces this bound is
 * checked against: its box is entirely under the card or the shadow the card casts, so
 * that frame has `readSurfaceBoxes` locate it and `coversTheSurface` assert the geometry,
 * instead of asking `measureSurfaces` for a colour that would be a gradient graded by the
 * shadow rather than a fill. What is measured there instead is the card, at 88.7–88.8% of
 * its 1,713,600 pixels, and the same top bar, status rail and gutter with the card
 * subtracted, at 76.1–76.2%, 88.0–88.1% and 72.7–82.2%. The lowest of all of it, 72.7%
 * (the gutter, under Paper, with the card open), is still comfortably over the bound, so
 * 0.5 holds for every surface this file still asks `measureSurfaces` to answer for.
 */
const MIN_FILL_SHARE = 0.5;

/**
 * Read the colour each named surface is painted, out of one frame of the real window.
 *
 * The mode of a region rather than the pixel at a point, and that is the whole design.
 * A point has to be argued for — the centre of the top bar is a button, the centre of
 * the well is wherever the shell last drew a glyph — and an argument that has to be
 * re-made every time the layout moves is one that will eventually be wrong without
 * anybody noticing. The most common colour across a whole surface is the colour it is
 * painted, by definition, and text on it is ink drawn over that colour rather than a
 * competing answer.
 *
 * One screenshot for all of them, for the reason `photograph` exists: "the well is
 * darker than the status rail" is a claim about one screen.
 */
export async function measureSurfaces(specs: readonly SurfaceSpec[]): Promise<SurfaceFill[]> {
  const { probe, frame } = await photograph(APP_ROOT);
  const reading = await browser.execute(
    probeForSurfaceRegions,
    specs.map((spec) => ({
      what: spec.what,
      selector: spec.selector,
      card: spec.card === true,
      minus: (spec.minus ?? []).map((ref) => ({
        selector: ref.selector,
        card: ref.card === true,
      })),
    })),
  );

  // The rects and the frame are two round trips, so this is what says they describe one
  // layout. A window resized between them would put every rect in the wrong place, and
  // the resulting colours would be perfectly plausible and about the wrong surfaces.
  if (
    reading.cssWidth !== probe.cssWidth ||
    reading.cssHeight !== probe.cssHeight ||
    reading.devicePixelRatio !== probe.devicePixelRatio
  ) {
    throw new Error(
      `the window was ${probe.cssWidth}x${probe.cssHeight} at ${probe.devicePixelRatio}x ` +
        `when the frame was taken and ${reading.cssWidth}x${reading.cssHeight} at ` +
        `${reading.devicePixelRatio}x when the surfaces were located, so these rects are ` +
        `not about this picture.`,
    );
  }

  return reading.surfaces.map((surface) => {
    if (surface.rect === null) {
      throw new Error(
        `${surface.what} was asked for as ${surface.selector}${surface.card ? " (its card)" : ""} ` +
          `and ${surface.matches === 0 ? "nothing matches it" : "the match wraps nothing"}, so ` +
          `there is no surface to measure.`,
      );
    }
    if (surface.matches > 1) {
      throw new Error(
        `${surface.matches} elements match ${surface.selector}, and ${surface.what} is one ` +
          `surface. Measuring the first would be a reading about whichever one the document ` +
          `happens to order first, which is not something a failure could be acted on.`,
      );
    }

    const rect = deviceRect(surface.rect, probe.devicePixelRatio);
    const minus = surface.minus.map((box) => deviceRect(box, probe.devicePixelRatio));
    const fill = modalColour(frame, rect, minus);
    if (fill === null) {
      throw new Error(
        `${surface.what} has no pixel of its own left: its ${rect.width}x${rect.height} box ` +
          `is entirely covered by the ${minus.length} surface(s) drawn over it.`,
      );
    }
    if (fill.share < MIN_FILL_SHARE) {
      throw new Error(
        `${surface.what} is ${(fill.share * 100).toFixed(1)}% ${fill.hex} across the ` +
          `${fill.counted} pixels of it that are on screen, which is under the ` +
          `${MIN_FILL_SHARE * 100}% this treats as "painted that colour". Something is drawn ` +
          `over it that was not named, or it is two surfaces rather than one.`,
      );
    }
    return {
      what: surface.what,
      hex: fill.hex,
      luminance: relativeLuminance(fill.hex),
      share: fill.share,
      counted: fill.counted,
      rect,
    };
  });
}

/** A box in CSS pixels, as `getBoundingClientRect` reports it. */
export interface CssBox {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

/** The one `box-shadow` an element draws, in the four lengths the computed value gives. */
export interface CastShadow {
  readonly offsetX: number;
  readonly offsetY: number;
  readonly blur: number;
  readonly spread: number;
  /** The computed string, so a failure can print what the WebView actually resolved. */
  readonly raw: string;
}

/** Where one named surface is, and what it casts onto whatever is behind it. */
export interface SurfaceBox {
  readonly what: string;
  readonly rect: CssBox;
  /** `null` when the element draws no shadow, or when its value cannot be parsed. */
  readonly shadow: CastShadow | null;
}

/**
 * Where each named surface is, without photographing anything.
 *
 * The companion to `measureSurfaces` for the questions that are about geometry rather
 * than about paint, and it exists because there is now one of those: an overlay card
 * under the v3 shell is larger than a pane's well, so "what colour is the well with a
 * card over it" has no answer, and "does the card cover the well" is the question that
 * replaced it. Asking that of a photograph would be asking it of the pixels the card
 * left, which is the reading that stopped meaning anything.
 *
 * One round trip for every surface, for the reason `measureSurfaces` takes one frame for
 * all of them: two boxes read across a resize describe two layouts, and a containment
 * computed across that gap is arithmetic about a window that never existed.
 *
 * The shadow comes back with the box because an occluder's reach is the union of the two.
 * `--shadow-overlay` is drawn outside the card's border box, so a card that covered a
 * surface exactly would still leave no pixel of it unlit, and a claim that looked only at
 * the border box would call those pixels readable.
 */
export async function readSurfaceBoxes(specs: readonly SurfaceLocation[]): Promise<SurfaceBox[]> {
  const reading = await browser.execute(
    probeForSurfaceBoxes,
    specs.map((spec) => ({
      what: spec.what,
      selector: spec.selector,
      card: spec.card === true,
    })),
  );
  return reading.map((surface) => {
    if (surface.rect === null) {
      throw new Error(
        `${surface.what} was asked for as ${surface.selector}${surface.card ? " (its card)" : ""} ` +
          `and ${surface.matches === 0 ? "nothing matches it" : "the match wraps nothing"}, so ` +
          `there is no surface to locate.`,
      );
    }
    if (surface.matches > 1) {
      throw new Error(
        `${surface.matches} elements match ${surface.selector}, and ${surface.what} is one ` +
          `surface. Locating the first would be a reading about whichever one the document ` +
          `happens to order first, which is not something a failure could be acted on.`,
      );
    }
    return { what: surface.what, rect: surface.rect, shadow: parseShadow(surface.shadow) };
  });
}

/**
 * The four lengths of a computed `box-shadow`, or `null` for an element that casts none.
 *
 * The colour is stripped before the lengths are matched, and that is not tidiness: the
 * computed form leads with `rgba(4, 4, 6, 0.28)`, whose four numbers would otherwise be
 * taken for the offsets. An unparseable value comes back as `null` rather than as zeros,
 * because a caller growing a box by a shadow it could not read should be told the reach
 * is unknown instead of being handed a reach of nothing.
 *
 * Only the first shadow of a list, which is what the one caller needs and all the product
 * writes; a second layer would be a wider claim than this is able to make.
 */
function parseShadow(raw: string): CastShadow | null {
  if (raw === "" || raw === "none") return null;
  const lengths = raw
    .replace(/rgba?\([^)]*\)/g, "")
    .split(",")[0]!
    .match(/-?\d*\.?\d+px/g);
  if (lengths === null || lengths.length < 3) return null;
  const px = lengths.map((value) => Number.parseFloat(value));
  return { offsetX: px[0]!, offsetY: px[1]!, blur: px[2]!, spread: px[3] ?? 0, raw };
}

/**
 * Locate every named surface and read the shadow it casts, in one pass over the page.
 *
 * A top-level function for the reason `probeForSurfaceRegions` gives: `browser.execute`
 * serialises it, so it closes over nothing and its helpers are nested rather than shared
 * with the other probes in this file.
 */
function probeForSurfaceBoxes(specs: Array<{ what: string; selector: string; card: boolean }>) {
  return specs.map((spec) => {
    const hosts = document.querySelectorAll(spec.selector);
    const host = hosts[0] ?? null;
    const el = host === null ? null : spec.card ? host.firstElementChild : host;
    const rect = el === null ? null : el.getBoundingClientRect();
    return {
      what: spec.what,
      selector: spec.selector,
      card: spec.card,
      matches: hosts.length,
      rect: rect === null ? null : { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
      shadow: el === null ? "" : window.getComputedStyle(el).boxShadow,
    };
  });
}

/** A sentence naming what a surface was painted, for a log line or a failure. */
export function describeFill(fill: SurfaceFill): string {
  return `${fill.what} is ${fill.hex} (luminance ${fill.luminance.toFixed(4)}, ${(
    fill.share * 100
  ).toFixed(1)}% of ${fill.counted} px)`;
}

/**
 * The most common colour in a region, ignoring anything drawn over it.
 *
 * Exact rather than sampled. A stride would be cheaper and would answer a different
 * question — "the most common colour in every fourth pixel" — and the difference is not
 * academic on a surface carrying a hairline or a one-pixel border, which is most of them
 * here. The cost is one pass over the region, which for the well at 1440x900 on a 2x
 * display is about four million integer keys into a `Map`, and that is tens of
 * milliseconds.
 *
 * Alpha is dropped: a screenshot of a window is opaque, and carrying a channel that is
 * 255 everywhere into the key would only make the key wider.
 */
function modalColour(
  frame: Image,
  rect: DeviceRect,
  minus: readonly DeviceRect[],
): { hex: string; share: number; counted: number } | null {
  const left = Math.max(0, rect.x);
  const top = Math.max(0, rect.y);
  const right = Math.min(frame.width, rect.x + rect.width);
  const bottom = Math.min(frame.height, rect.y + rect.height);

  const counts = new Map<number, number>();
  let counted = 0;
  for (let y = top; y < bottom; y++) {
    pixel: for (let x = left; x < right; x++) {
      for (const box of minus) {
        if (x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height) {
          continue pixel;
        }
      }
      const at = (y * frame.width + x) * 4;
      const key = (frame.data[at]! << 16) | (frame.data[at + 1]! << 8) | frame.data[at + 2]!;
      counts.set(key, (counts.get(key) ?? 0) + 1);
      counted++;
    }
  }
  if (counted === 0) return null;

  let best = 0;
  let bestCount = -1;
  for (const [key, count] of counts) {
    if (count > bestCount) {
      best = key;
      bestCount = count;
    }
  }
  const hex = `#${best.toString(16).padStart(6, "0")}`;
  return { hex, share: bestCount / counted, counted };
}

/**
 * Locate every named surface and everything drawn over it, in one pass over the page.
 *
 * A top-level function because `browser.execute` serialises it: it closes over nothing,
 * and the helpers it needs are nested inside it rather than shared with the other probes
 * in this file, which cannot be sent along.
 */
function probeForSurfaceRegions(
  specs: Array<{
    what: string;
    selector: string;
    card: boolean;
    minus: Array<{ selector: string; card: boolean }>;
  }>,
) {
  function box(el: Element) {
    const r = el.getBoundingClientRect();
    return { x: r.x, y: r.y, width: r.width, height: r.height };
  }
  /**
   * Every element a ref names, in document order.
   *
   * All of them and not the first, because an occluder is subtracted rather than
   * measured: a workspace split into two panes has two wells over one surface area, and
   * subtracting only the first would leave the second one's pixels in the surface area's
   * reading — a wrong answer with a perfectly plausible colour. A *measured* surface is
   * held to exactly one match by the caller, which is a different question and is asked
   * there.
   */
  function resolve(selector: string, card: boolean): Element[] {
    const out: Element[] = [];
    for (const host of Array.from(document.querySelectorAll(selector))) {
      const el = card ? host.firstElementChild : host;
      if (el !== null) out.push(el);
    }
    return out;
  }
  return {
    cssWidth: window.innerWidth,
    cssHeight: window.innerHeight,
    devicePixelRatio: window.devicePixelRatio,
    surfaces: specs.map((spec) => {
      // The host count rather than the resolved one, so a scrim that wraps nothing is
      // reported as a match that produced no card instead of as no match at all.
      const hosts = document.querySelectorAll(spec.selector).length;
      const el = resolve(spec.selector, spec.card)[0] ?? null;
      return {
        what: spec.what,
        selector: spec.selector,
        card: spec.card,
        matches: hosts,
        rect: el === null ? null : box(el),
        minus:
          el === null
            ? []
            : spec.minus
                .flatMap((ref) => resolve(ref.selector, ref.card))
                .filter((other) => other !== el)
                .map(box),
      };
    }),
  };
}

/** What one overlay card draws for a corner, as the WebView resolved it. */
export interface OverlayCorners {
  readonly what: string;
  /** `border-top-left-radius` and the other three, in px, computed. */
  readonly radii: readonly number[];
  /** The raw computed strings, so a failure can print what was actually there. */
  readonly raw: readonly string[];
  readonly width: number;
  readonly height: number;
}

/** The corner every overlay is supposed to draw, and what each one drew. */
export interface CornerReading {
  /** `--radius-modal` as the document root resolves it: the string, not a guess at it. */
  readonly token: string;
  /**
   * What `.overlay-surface`'s own rule declares for `border-radius`, out of the CSSOM.
   *
   * Null when no such rule was reachable, which is a finding rather than a pass: it
   * means either the class stopped being the one overlay card or the stylesheet is not
   * readable from script, and both are worth a message rather than an assumption.
   */
  readonly declared: string | null;
  readonly cards: readonly OverlayCorners[];
}

/**
 * Read the corner each named overlay actually draws, and the token it is supposed to be.
 *
 * The token is read off the running document rather than restated as 10 here, so a
 * deliberate change to the design system moves the expectation with the product instead
 * of turning this red — `design/token-values.test.ts` is where the *value* is pinned
 * against `docs/DESIGN.md`, and duplicating that number here would only mean two files
 * to change and one of them forgotten.
 *
 * What this catches that the static scans cannot: a card whose corner disagrees with the
 * token at the moment it is drawn. That covers a dialog that beat the shared rule with
 * an inline radius, and it covers a token that is no longer a length the browser can
 * use: `--radius-modal: 4` without a unit makes `border-radius: var(--radius-modal)` invalid
 * at computed-value time, so every card silently falls back to a square corner while the
 * custom property still reads back as "4". jsdom expands no `var()`, so neither failure
 * is visible to `design/overlays.test.ts`, which says as much in its own header.
 *
 * **`token` is the token's text and not a length**, because a custom property is not
 * resolved by `getComputedStyle`: whatever was written is what comes back. A caller
 * comparing it against a computed corner is therefore comparing `"10px"` with `"10px"`,
 * and a design system that moved the same corner to `0.625rem` would read as a
 * disagreement. That is a limit rather than a defect — the message says exactly what it
 * saw on both sides, and a person deciding whether two units are the same length is a
 * better outcome than a comparison that quietly decides for them.
 */
export async function readOverlayCorners(
  refs: readonly (SurfaceRef & { what: string })[],
): Promise<CornerReading> {
  const reading = await browser.execute(
    probeForOverlayCorners,
    refs.map((ref) => ({ what: ref.what, selector: ref.selector, card: ref.card === true })),
  );

  for (const card of reading.cards) {
    if (card.radii.length !== 4) {
      throw new Error(
        `${card.what} was asked for and ${card.radii.length === 0 ? "not found" : "found broken"}: ` +
          `${card.raw.join(", ") || "(nothing)"}. An overlay that is not on screen cannot be ` +
          `measured, and a card measured while closed is a measurement of nothing.`,
      );
    }
  }
  return reading;
}

/** The token, the rule and every card's four corners, read in one pass. */
function probeForOverlayCorners(
  refs: Array<{ what: string; selector: string; card: boolean }>,
) {
  const token = getComputedStyle(document.documentElement).getPropertyValue("--radius-modal").trim();

  // What the shared rule says, out of the stylesheet the browser parsed rather than out
  // of the file on disk. A cross-origin sheet throws on `cssRules`; there is none here,
  // but a `try` is cheaper than a run that fails for a reason nobody expected.
  let declared: string | null = null;
  for (const sheet of Array.from(document.styleSheets)) {
    try {
      for (const rule of Array.from(sheet.cssRules)) {
        const styled = rule as CSSStyleRule;
        if (styled.selectorText === ".overlay-surface") {
          declared = styled.style.getPropertyValue("border-radius").trim() || null;
        }
      }
    } catch {
      // Unreadable sheet. Left as null and reported as such by the caller.
    }
  }

  const cards = refs.map((ref) => {
    const host = document.querySelectorAll(ref.selector)[0] ?? null;
    const el = host === null ? null : ref.card ? host.firstElementChild : host;
    if (el === null) return { what: ref.what, radii: [], raw: [], width: 0, height: 0 };
    const style = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const raw = [
      style.borderTopLeftRadius,
      style.borderTopRightRadius,
      style.borderBottomRightRadius,
      style.borderBottomLeftRadius,
    ];
    return {
      what: ref.what,
      // Parsed here rather than in the caller so both sides of the comparison are read
      // through the same stylesheet engine in the same moment.
      radii: raw.map((value) => parseFloat(value)),
      raw,
      width: rect.width,
      height: rect.height,
    };
  });

  return { token, declared, cards };
}

/** One element that renders text, and the size it renders it at. */
export interface RenderedText {
  /** Where it is, named by the nearest testid or by a short tag-and-class path. */
  readonly what: string;
  /** `font-size` as the WebView computed it, in px. */
  readonly px: number;
  /** The first of its text, so a failure names the words on screen and not just a box. */
  readonly text: string;
}

/** What a walk of the rendered chrome found. */
export interface TypeFloorReading {
  /** Elements visited under `#root`. */
  readonly walked: number;
  /** Of those, the ones drawing text of their own, which are the ones judged. */
  readonly withText: number;
  /** Of those, the ones skipped because the text is the terminal's rather than Tervin's. */
  readonly exempted: number;
  /** The smallest text found, whether or not it is under the floor. */
  readonly smallest: RenderedText | null;
  /** Everything under the floor, smallest first. */
  readonly below: readonly RenderedText[];
}

/**
 * Every piece of text the window is drawing, at the size it is actually drawing it.
 *
 * `design/type-floor.test.ts` scans the sources for a number below the floor and says in
 * its own header what that cannot establish: "that the WebView draws what it parsed".
 * This is that half. A size arriving through three `var()` hops, a rung the stylesheet
 * resolves differently under one media query, a `font-size: smaller` compounding down a
 * nested list — none of those is a literal in a source file, and all of them are a
 * number in `getComputedStyle` here.
 *
 * **Text, not elements.** Only an element with a text node of its own is judged, because
 * `font-size` is inherited and every one of the several thousand elements under `#root`
 * therefore has one. A wrapper reporting 10px while drawing nothing is not text rendered
 * below the floor, and counting it would bury the one row that is.
 *
 * **The terminal is exempt, by element.** Everything inside xterm's own subtree draws at
 * the size the user chose, and the range Settings offers starts at 9. That is the same
 * exemption `design/type-floor.test.ts` writes by source line, for the reason it gives
 * there: 9px terminal text is a preference, and clamping it up to the chrome's floor
 * would be Tervin overriding a setting somebody made deliberately.
 */
export async function readRenderedTypeSizes(floorPx: number): Promise<TypeFloorReading> {
  return await browser.execute(probeForRenderedText, floorPx);
}

/** The walk itself, run inside the page. */
function probeForRenderedText(floorPx: number) {
  /** A short path to an element, preferring the nearest testid. */
  function describe(el: Element): string {
    const parts: string[] = [];
    for (let node: Element | null = el; node !== null; node = node.parentElement) {
      const testid = node.getAttribute("data-testid");
      if (testid !== null) {
        parts.unshift(`[data-testid="${testid}"]`);
        break;
      }
      const classes =
        typeof node.className === "string" && node.className.trim() !== ""
          ? `.${node.className.trim().split(/\s+/).join(".")}`
          : "";
      parts.unshift(`${node.tagName.toLowerCase()}${classes}`);
      if (parts.length >= 3) break;
    }
    return parts.join(" > ");
  }

  /** The element's own words: text nodes it holds directly, not a child's. */
  function ownText(el: Element): string {
    let out = "";
    for (const node of Array.from(el.childNodes)) {
      if (node.nodeType === Node.TEXT_NODE) out += node.textContent ?? "";
    }
    return out.replace(/\s+/g, " ").trim();
  }

  const root = document.getElementById("root");
  const all = root === null ? [] : Array.from(root.querySelectorAll("*"));

  let withText = 0;
  let exempted = 0;
  let smallest: { what: string; px: number; text: string } | null = null;
  const below: Array<{ what: string; px: number; text: string }> = [];

  for (const el of all) {
    const text = ownText(el);
    if (text === "") continue;

    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) continue;
    const style = getComputedStyle(el);
    if (style.visibility === "hidden" || style.display === "none" || style.opacity === "0") {
      continue;
    }

    withText++;
    // xterm's own DOM: the rows it draws text into, the hidden helper textarea it reads
    // keystrokes through, and the character measurer. All of them are the terminal.
    if (el.closest(".xterm") !== null) {
      exempted++;
      continue;
    }

    const found = { what: describe(el), px: parseFloat(style.fontSize), text: text.slice(0, 60) };
    if (smallest === null || found.px < smallest.px) smallest = found;
    if (found.px < floorPx) below.push(found);
  }

  below.sort((a, b) => a.px - b.px);
  return { walked: all.length, withText, exempted, smallest, below };
}

/* --------------------------------------------------------------------- baselines */

/**
 * A committed picture of one surface, and everything that has to be true before this
 * run is allowed to compare a frame against it.
 *
 * The measuring half above answers questions the design system can state — a corner is
 * `--radius-modal`, the well is a surface of its own, no chrome text is under
 * 10.5px. What it cannot see is the defect `ui/src/design/overlays.test.ts` was written
 * for and says in its own header it cannot reach: a shadow that stopped being drawn, a
 * card that no longer lifts off the page. Nothing states the correct answer to that. The
 * only instrument for it is a picture somebody looked at once, stored, and compared
 * against — which is what this section is.
 *
 * It is also the part of a visual suite that goes wrong, so the two rules §23.7 makes
 * non-negotiable are here as *data with a reason per entry* rather than as one number
 * somebody picked: `BASELINE_COLOUR_THRESHOLD` and `IGNORED_REGIONS`. A tolerance
 * written inline by whoever added the newest surface is how six surfaces end up with
 * six tolerances none of which anybody can defend.
 *
 * **A baseline carries the conditions it was taken under, and a run that does not match
 * them refuses to compare.** The frame is a `WKWebView` snapshot at the display's
 * backing scale — the artefacts in this checkout are 2880x1800 for a 1440x900 window —
 * so the same interface on a 1x display is a different picture in every pixel, and text
 * rasterisation moves with the operating system. Reporting that as a diff would be a red
 * run that says "everything changed" about a machine, and the second time somebody sees
 * one of those they stop reading the first. So the conditions are stored beside each
 * picture in a sibling `.json`, and a mismatch is a refusal that names the condition.
 *
 * **A refusal is a failure, never a skip.** It goes into the scenario ledger as a
 * scenario that ran and went red, for the reason `scenarios.ts` gives about a run that
 * executed nothing: a check which is green because it declined to look is worse than no
 * check, because it is believed.
 */

/** This file's own directory, which is where the committed pictures sit. */
const moduleDir = path.dirname(fileURLToPath(import.meta.url));

/**
 * Where a committed baseline lives: `tests/e2e/baselines/<chrome>/<name>@<width>.png`.
 *
 * Under `tests/` and therefore committed — `.gitignore` covers `/artifacts`, and only
 * that. A baseline that is not in the repository is not a baseline; it is a file on one
 * developer's disk that turns green for them and red for everybody else.
 */
export const BASELINE_ROOT = path.join(moduleDir, "baselines");

/** Where a mismatch leaves its three pictures. Under `/artifacts`, so git-ignored. */
export const VISUAL_ARTEFACT_ROOT = path.join(artifactDir, "visual");

/**
 * The environment variable that rewrites a baseline instead of comparing against it.
 *
 * A run with this set **still fails**, and that is the whole design rather than an
 * oversight. §23.7 asks for "a documented way to regenerate baselines that requires the
 * diff to be looked at, because a one-command blind regeneration is how a visual suite
 * stops being one" — and a single command that rewrites the pictures and goes green *is*
 * that blind regeneration. So the rewrite run writes the new picture, writes the diff
 * against the old one, prints all three paths, and then goes red; the green comes from
 * the next ordinary run, against the picture that is now committed.
 *
 * **This is no longer the ordinary way to accept a change, and should not be.** It
 * rewrites every baseline the run reaches, including the eleven nobody was looking at, and
 * it needs the application to launch again to do it. `scripts/e2e-baseline.mjs` —
 * `pnpm e2e:baseline` — accepts one surface the last run already produced a diff for,
 * takes no picture of its own, and refuses to accept anything nobody named. What is left
 * for this variable is the two jobs that command cannot do, because neither has a diff to
 * look at: capturing a surface that has no committed picture at all, and moving a
 * baseline to a machine whose conditions the stored one refuses (see
 * `refuseUnlessComparable`, which fails before any comparison and therefore writes
 * nothing for `e2e:baseline` to find).
 *
 * What neither can do is make anybody open the diff. They make the diff exist, name the
 * surface, and survive the run that produced it, and they make "I regenerated the
 * baselines" something somebody has to mean. That is the whole of the claim.
 */
export const BASELINE_UPDATE_ENV = "TERVIN_E2E_UPDATE_BASELINES";

/**
 * The conditions a picture was taken under, stored beside it.
 *
 * Every field here is something that changes the picture without anything about Tervin
 * changing, which is the test for whether a field belongs in this record at all.
 */
export interface CaptureConditions {
  /** Which chrome painted it. Also in the path, and checked against it. */
  readonly chrome: ChromeId;
  /** The viewport width the layout branched on, in CSS pixels. */
  readonly cssWidth: number;
  /** The viewport height, same unit. */
  readonly cssHeight: number;
  /** `devicePixelRatio`: what one CSS pixel is worth in the stored frame. */
  readonly scaleFactor: number;
  /** `sw_vers -productVersion`, whole. Compared by major; see `refuseUnlessComparable`. */
  readonly macos: string;
}

/** A baseline's sidecar: the conditions, and where the surface sat when it was taken. */
export interface BaselineRecord {
  readonly conditions: CaptureConditions;
  /**
   * The surface's box in the frame, in device pixels.
   *
   * Not a condition — a surface that moved is a finding about Tervin rather than about
   * the machine — but recorded because it is the first thing worth knowing when a
   * comparison goes red: a crop that is the same size at a different origin is a layout
   * shift, and the pixel count alone reads as a repaint.
   */
  readonly crop: DeviceRect;
  /**
   * Which renderer was drawing the terminal, in the words `probeForCapture` reads off
   * the document: `dom`, `webgl`, or that no terminal was on screen.
   *
   * **Recorded and deliberately not compared**, which is the opposite of every field in
   * `CaptureConditions` and needs the argument stated. The renderer is exactly the kind
   * of thing that belongs in the conditions — it changes the picture without Tervin
   * changing — except that it cannot change *these* pictures: it paints inside the
   * terminal and nowhere else, and `NEVER_IN_A_BASELINE` refuses a crop that overlaps a
   * well by a single pixel, so no committed frame can hold one it drew. Refusing on it
   * would refuse every comparison on a machine that has stepped down after a GPU crash —
   * which `SIGTERM` teardown produces routinely here — over a difference that provably
   * is not in the frame.
   *
   * It is recorded because that argument is worth being able to check, and because the
   * question was asked once and had no answer: when the cursor-blink failure took out the
   * whole lane, nobody could say which renderer the twelve committed pictures were taken
   * under. Optional because they still cannot — the pictures predate this field, and
   * absent means *not recorded* rather than *no renderer*. Nothing back-fills it, because
   * a value nobody observed is worse than a gap that says so.
   */
  readonly renderer?: string;
}

/**
 * Per-pixel colour tolerance for a stored comparison: none.
 *
 * Zero rather than `image.ts`'s `DEFAULT_COLOUR_THRESHOLD` of 0.02, and the difference
 * between the two is the difference between the questions they answer. That default is
 * sized for a *renderer generation changing under the same string*, the WebGL to DOM
 * step-down after a GPU crash, which repaints the terminal. Nothing in this
 * lane photographs the terminal (see `NEVER_IN_A_BASELINE`), and the chrome around it is
 * drawn by the webview's own compositor, which two runs of the same build on the same
 * display do identically.
 *
 * Measured rather than assumed, which is why this number is allowed to be zero: with the
 * conditions pinned, the three surfaces this suite stores reproduce their committed
 * frames with no differing pixel at all — the run that captured them and every run after
 * it report `0 of N comparable pixels differ`. The moment that stops being true, the
 * honest move is to name what moved in `IGNORED_REGIONS` rather than to raise this,
 * because 0.02 is also the bound that cannot separate `#171918` from `#181A19` — two
 * surface tokens one unit apart, both in `themes.ts` — and "a fill changed by one level"
 * is precisely what a stored picture is the only instrument for.
 *
 * The other bound, the share of pixels allowed to differ, is left at `image.ts`'s
 * `DEFAULT_MAX_DIFFERING_FRACTION` of zero and is not restated here. Its reasoning is
 * written there and applies unchanged: a budget loose enough to absorb noise nobody has
 * named is orders of magnitude above the radius token §23.7 names as its exit criterion.
 */
export const BASELINE_COLOUR_THRESHOLD = 0;

/**
 * A region inside a baselined surface that is genuinely not a fact about the design
 * system, and is therefore not compared.
 *
 * By selector rather than by rectangle, deliberately. `image.ts` warns that a rect
 * written against the wrong frame "lies comfortably inside it and is accepted, having
 * quietly moved to the wrong quarter of the window" — and a hard-coded rect written
 * against today's layout does exactly that the first time a control moves four pixels.
 * A selector is re-read against the layout being photographed, and `capture` refuses a
 * selector that has stopped matching, so this list cannot rot into one that suppresses
 * nothing.
 */
export interface IgnoredRegion {
  /** The baseline it applies to, by name. */
  readonly baseline: string;
  /** A `[data-testid="…"]` selector for the box not to compare. */
  readonly selector: string;
  /**
   * Grow the box by this many **CSS** pixels on every side before ignoring it.
   *
   * Zero unless a reason is written down, and there is exactly one reason so far: an
   * `outline` is painted *outside* the border box and `getBoundingClientRect` does not
   * report it, so the focus ring around a field lies beyond the rect the field's own
   * selector produces. `base.css` draws `:focus-visible` as `2px solid` at
   * `outline-offset: 2px`, which is four pixels past the box on every side.
   *
   * The alternative was to name a wrapping element instead, and it is worse: the only
   * wrapper here is the card's header row, and ignoring that would stop the picture
   * saying anything about the `Close` button beside the field.
   */
  readonly pad?: number;
  /** Why this region is not a fact about the design system, and what ignoring it costs. */
  readonly why: string;
}

/**
 * The located boxes, grown by a region's pad and clipped to the crop they sit in.
 *
 * Clipped rather than allowed to overhang, because `image.ts` refuses an ignore
 * rectangle that is not wholly inside the frame — and a field at the very edge of a
 * card is exactly where a four-pixel ring runs off it.
 */
function grown(
  within: readonly DeviceRect[],
  padCss: number,
  shot: { readonly image: Image; readonly viewport: Viewport },
): DeviceRect[] {
  const by = Math.round(padCss * shot.viewport.devicePixelRatio);
  const frame = { width: shot.image.width, height: shot.image.height };
  return within.map((rect) => padded(rect, by, frame));
}

/**
 * Every rectangle an ignore-list entry covers in this crop, refusing an entry that
 * covers nothing.
 *
 * Shared by the two scenarios that apply the list, so "what the ignore list covers" is
 * one answer: the comparison against the committed picture, and the sweep that proves
 * the list is neither short nor long. Two lists computed by two callers could disagree,
 * and the disagreement would read as the sweep finding a region the comparison missed.
 */
export function ignoredRectsIn(shot: Capture, regions: readonly IgnoredRegion[]): DeviceRect[] {
  const rects: DeviceRect[] = [];
  for (const region of regions) {
    const located = shot.located.find((found) => found.selector === region.selector);
    if (located === undefined || !located.present) {
      throw new Error(
        `the ignore-list entry for ${region.baseline} names ${region.selector}, which matches ` +
          `nothing on screen. An ignore rect that has stopped matching suppresses nothing ` +
          `while still reading as a suppression, so it is a failure rather than a no-op. ` +
          `Its reason was: ${region.why}`,
      );
    }
    if (located.within.length === 0) {
      throw new Error(
        `the ignore-list entry for ${region.baseline} names ${region.selector}, which is on ` +
          `screen but outside this crop, so it suppresses nothing here. Its reason was: ` +
          `${region.why}`,
      );
    }
    // Every match that lands in the crop, for the reason `LocatedRegion.within` gives:
    // a selector matching two elements describes two regions, and suppressing one of
    // them would leave the other differing under a list that says it was covered.
    rects.push(...grown(located.within, region.pad ?? 0, shot));
  }
  return rects;
}

/**
 * Everything this suite declines to compare, each entry with the reason it is here.
 *
 * **It is empty, and that is a measurement rather than an omission.** §23.7 asks for an
 * ignore-list for "genuinely non-deterministic regions", and the honest way to build one
 * is to find out which regions those are rather than to guess. Two candidates were
 * expected and neither survived being looked for:
 *
 * - **A clock in the status rail.** There is none. `App.tsx`'s rail draws the shell and
 *   directory, the branch, the disclosure level, the mode, and counters that move when
 *   something happens; no slot in it is a wall clock. An entry for it would have been a
 *   rect suppressing a region that does not exist.
 * - **A focused field's caret phase.** This was the second, it was written down as
 *   unknown rather than absent, and the unknown resolved: on 2026-08-17 both cards that
 *   open focused — the palette's query box and the keyboard reference's filter — were
 *   photographed with no caret in the frame at all, and the note here said **nobody has
 *   photographed this window while it held key focus**, so whether one appears there is
 *   unknown. It does. See the one entry below.
 *
 * The mechanism is tested against real frames in `visual.test.ts`. What this list must
 * not become is a place to put a region somebody has not measured: a rect with "flaky"
 * for a reason is one no later reader can argue with, which is why the type demands a
 * sentence and the tests require one long enough to disagree with.
 */
export const IGNORED_REGIONS: readonly IgnoredRegion[] = [
  {
    baseline: "key-reference",
    selector: '[data-testid="key-reference-search"]',
    // Four, because `base.css` draws `:focus-visible` as `2px solid` at
    // `outline-offset: 2px` and an outline is painted outside the box
    // `getBoundingClientRect` reports.
    pad: 4,
    why:
      "The card takes the keyboard when it opens and its filter field is what holds it " +
      "(`KeyReference.tsx`), so on a window that holds key focus this field draws a " +
      "blinking caret and a `:focus-visible` ring, and on one that does not it draws " +
      "neither — WebKit stops painting both when the page loses focus. Which of the two " +
      "a run gets is a fact about what else is on the developer's desktop, and the " +
      "harness deliberately does not manage it: `pinWindow` turns the driver's " +
      "per-command focus recovery off. The caret is the half that cannot be waited out " +
      "either; it blinks, so no number of settle frames makes two agree, and until this " +
      "entry existed the surface simply could not be photographed on a machine where the " +
      "window was active. What it costs is stated rather than hidden: no committed " +
      "picture says anything about this field — not its placeholder, not its baseline, " +
      "not the ring. `Close` beside it is still compared, which is why this names the " +
      "field and not the header row it sits in.",
  },
];

/** The ignore-list entries that apply to one baseline. */
export function ignoredRegionsFor(baseline: string): readonly IgnoredRegion[] {
  return IGNORED_REGIONS.filter((region) => region.baseline === baseline);
}

/**
 * Regions no baseline may contain, whatever it was asked to photograph.
 *
 * The well is a person's identity in a committed file. A pane draws the developer's own
 * `user@host` prompt and this run's temporary profile path — visible in the frames under
 * `artifacts/e2e/screenshots/` as `quintinbotes@Quintins-MacBook-Pro … /var/folders/…` —
 * so a picture of it is both non-deterministic and something no repository should carry.
 * It is a mechanism rather than a rule in a comment because the way it would be broken is
 * a scrim: every dialog in the product is a card inside a full-window overlay, so
 * photographing `[data-testid="palette-dialog"]` instead of the card it wraps is a
 * one-word mistake that produces a picture of the terminal.
 *
 * **The test is geometric overlap, which is deliberately stricter than "the pane's pixels
 * are visible".** An opaque card drawn over a pane hides it everywhere except its rounded
 * corners and, once a margin is added for the shadow, everywhere except that margin — and
 * a check that reasoned about which of those cases is safe would be a check that decides
 * for itself when a person's shell may be photographed. Refusing overlap outright costs
 * one thing: an overlay's picture has to be taken over a surface that draws no pane,
 * which `visual.e2e.ts` does and says why.
 */
export const NEVER_IN_A_BASELINE: readonly string[] = ['[data-testid="pane-well"]'];

/**
 * The intersection of `region` with `crop`, re-based onto the crop's own origin.
 *
 * Null when they do not overlap, which the callers read two ways: for an ignore rect it
 * is a finding — the thing it was written to suppress is not inside this picture — and
 * for a forbidden region it is the answer wanted.
 *
 * Clipped rather than refused, which is the opposite of what `image.ts` does with a rect
 * that runs past its frame, and for a reason that only applies here: this rect was not
 * written by a person against a frame, it was measured off the live layout, so a box
 * that hangs over the edge of the crop is an ordinary fact about a control near a border
 * rather than a mistake about units. What `image.ts` refuses is a hand-written rect,
 * and this function is what stops one ever reaching it.
 */
export function rectWithin(crop: DeviceRect, region: DeviceRect): DeviceRect | null {
  const left = Math.max(crop.x, region.x);
  const top = Math.max(crop.y, region.y);
  const right = Math.min(crop.x + crop.width, region.x + region.width);
  const bottom = Math.min(crop.y + crop.height, region.y + region.height);
  if (right <= left || bottom <= top) return null;
  return { x: left - crop.x, y: top - crop.y, width: right - left, height: bottom - top };
}

/** `sw_vers -productVersion`, e.g. `26.0.1`. */
export function macosProductVersion(): string {
  return execFileSync("/usr/bin/sw_vers", ["-productVersion"], { encoding: "utf8" }).trim();
}

/**
 * The major component of a macOS version string, which is the granularity conditions are
 * compared at.
 *
 * Major rather than whole, and this is a judgement rather than a measurement, so it is
 * labelled as one. A major release is the granularity at which Apple has shipped a new
 * system typeface and a new text rasteriser, and those move every glyph edge in the
 * chrome. A patch release has not been observed to — nobody here has compared a frame
 * across two of them — and refusing on one would make this suite red for an update that
 * changed nothing, which is how a refusal turns into a reflex to regenerate. If a patch
 * release ever does move text, this is the line that has to tighten, and the frames that
 * proved it belong in the same commit.
 */
export function macosMajor(version: string): string {
  return version.split(".")[0] ?? version;
}

/**
 * Why a frame taken now cannot be compared against a picture taken then, or null.
 *
 * Pure, and separate from the throw, for the reason `whyThisRunProvesNothing` is: the
 * decision is the thing worth asserting directly, and `visual.test.ts` does.
 */
export function refuseUnlessComparable(
  recorded: CaptureConditions,
  observed: CaptureConditions,
): string | null {
  if (recorded.scaleFactor !== observed.scaleFactor) {
    return (
      `the baseline was taken at a scale factor of ${recorded.scaleFactor} and this display ` +
      `reports ${observed.scaleFactor}. The frame is a WKWebView snapshot at the display's ` +
      `backing scale, so the same window photographs at a different size and with different ` +
      `text rasterisation on a 1x display than on a 2x one — comparing them would report a ` +
      `difference in nearly every pixel, none of it about Tervin.`
    );
  }
  if (recorded.cssWidth !== observed.cssWidth || recorded.cssHeight !== observed.cssHeight) {
    return (
      `the baseline was taken through a ${recorded.cssWidth}x${recorded.cssHeight} CSS-pixel ` +
      `viewport and this one is ${observed.cssWidth}x${observed.cssHeight}. The layout ` +
      `branches on width, so these are pictures of two arrangements of the same interface.`
    );
  }
  if (recorded.chrome !== observed.chrome) {
    return (
      `the baseline is the ${recorded.chrome} chrome and this frame is ${observed.chrome}. ` +
      `The path a baseline is read from carries the chrome, so this is a wire crossed in the ` +
      `harness rather than anything about the window.`
    );
  }
  if (macosMajor(recorded.macos) !== macosMajor(observed.macos)) {
    return (
      `the baseline was taken on macOS ${recorded.macos} and this is macOS ${observed.macos}. ` +
      `Text rendering is a system feature and moves with a major release, so every glyph edge ` +
      `in this picture would differ for a reason that is not a change to Tervin. Patch ` +
      `releases are not compared; see macosMajor.`
    );
  }
  return null;
}

/** Where the committed picture and its conditions live, for one surface. */
export function baselineFiles(
  chrome: ChromeId,
  name: string,
  cssWidth: number,
  root: string = BASELINE_ROOT,
): { readonly png: string; readonly json: string } {
  const stem = path.join(root, chrome, `${name}@${cssWidth}`);
  return { png: `${stem}.png`, json: `${stem}.json` };
}

/**
 * Where a mismatch leaves its three pictures, and the record beside them.
 *
 * All three pictures, because two of them are useless alone: a diff says where and the
 * pair says what, and a person deciding whether a change is wanted needs to look at the
 * new frame next to the old one. The chrome is in the filename rather than in a directory
 * so an `ls` after a red run lists both chromes' versions of one surface next to each
 * other.
 *
 * `record` is the sidecar this run's frame would need if it became the baseline, in
 * exactly the shape a committed picture's `.json` has. That is deliberate and it is the
 * whole reason `scripts/e2e-baseline.mjs` can be trusted: accepting a difference is a copy
 * of two files that were written together, so a baseline can never end up carrying the
 * conditions of the picture it replaced. The alternative — promoting the frame and leaving
 * the old sidecar in place — is silently wrong exactly when it matters, because a surface
 * that moved has a new `crop` and nothing in the picture says so.
 */
export function visualArtefactFiles(
  chrome: ChromeId,
  name: string,
  cssWidth: number,
  root: string = VISUAL_ARTEFACT_ROOT,
): {
  readonly actual: string;
  readonly baseline: string;
  readonly diff: string;
  readonly record: string;
} {
  const stem = path.join(root, `${chrome}--${name}@${cssWidth}`);
  return {
    actual: `${stem}.actual.png`,
    baseline: `${stem}.baseline.png`,
    diff: `${stem}.diff.png`,
    record: `${stem}.json`,
  };
}

/** How a frame ended up against the picture stored for it. */
export type BaselineOutcome = "matched" | "absent" | "refused" | "differed" | "rewritten";

/** The verdict, and everything a failure message or a log line needs to say. */
export interface BaselineVerdict {
  readonly outcome: BaselineOutcome;
  /** The sentence this run prints, or fails with. */
  readonly message: string;
  /** The files written, in the order a reader should open them. Empty when none were. */
  readonly artefacts: readonly string[];
}

/** One frame, with everything needed to decide it against the picture stored for it. */
export interface BaselineRequest {
  /** The surface's name in the filesystem: `top-bar`, `status-rail`, `key-reference`. */
  readonly name: string;
  /** The frame itself, already cropped to the surface. */
  readonly image: Image;
  /** What was true when it was taken. */
  readonly conditions: CaptureConditions;
  /** Where the surface sat in the frame, device pixels. */
  readonly crop: DeviceRect;
  /** Which renderer drew the terminal. Recorded, never compared; see `BaselineRecord`. */
  readonly renderer?: string;
  /** Regions not to compare, relative to the crop, already resolved against the layout. */
  readonly ignore?: readonly DeviceRect[];
  /** Overridable so `visual.test.ts` drives this against a directory it wrote. */
  readonly baselineRoot?: string;
  /** Same, for the three pictures a mismatch leaves. */
  readonly artefactRoot?: string;
  /** Rewrite the stored picture rather than compare against it. See `BASELINE_UPDATE_ENV`. */
  readonly rewrite?: boolean;
}

/**
 * Decide one frame against the picture committed for it, and leave what a person needs.
 *
 * No `browser` and no `expect`: this is the whole of the baseline decision as a function
 * of bytes and a directory, which is what lets `visual.test.ts` drive every branch of it
 * against real PNGs in a temporary directory rather than against a running window. The
 * scenario above it is then only a capture and a throw.
 */
export function verifyAgainstBaseline(request: BaselineRequest): BaselineVerdict {
  const { chrome, cssWidth } = request.conditions;
  const files = baselineFiles(chrome, request.name, cssWidth, request.baselineRoot);
  const artefacts = visualArtefactFiles(chrome, request.name, cssWidth, request.artefactRoot);
  const stored = readBaselineRecord(files);
  const where = `${chrome}/${request.name}@${cssWidth}`;

  // Before the rewrite branch, so this refuses the *writing* of a picture as well as the
  // reading of one. A frame is filed under the width the page reported rather than under
  // the width the run asked for — see `observedConditions` — so a window that did not
  // become the size it was told to would otherwise store a picture of one arrangement
  // under a name saying another, and the name is the only thing a later reader has.
  if (!BASELINE_WIDTHS.some((width) => width.cssWidth === cssWidth)) {
    return {
      outcome: "refused",
      message:
        `refusing to compare or store ${where}: ${cssWidth} CSS pixels is not one of the ` +
        `widths this suite keeps pictures at (${BASELINE_WIDTHS.map((w) => `${w.cssWidth} — ` +
          `${w.what}`).join("; ")}). The width in that name is the one the page reported, ` +
        `not the one the run asked for, so this is a window that did not become the size ` +
        `it was told to — most often a display that cannot give it. See BASELINE_WIDTHS ` +
        `and WIDEST_WIDTH_THE_DESIGN_PASS_NAMES.`,
      artefacts: [],
    };
  }

  if (request.rewrite === true) {
    // The old picture is written out beside the new one before it is replaced, so the
    // pair a reviewer needs survives the act of replacing it. Nothing is written when
    // there was no old picture: an "expected" frame that is a copy of the actual one
    // would be a diff of nothing, presented as a comparison.
    const written: string[] = [];
    if (stored !== null) {
      written.push(
        writePng(artefacts.baseline, stored.image),
        writePng(artefacts.actual, request.image),
      );
      if (
        stored.image.width === request.image.width &&
        stored.image.height === request.image.height
      ) {
        const difference = compareToBaseline(stored.image, request.image, request.ignore);
        written.push(writePng(artefacts.diff, difference.diff));
      }
    }
    writeBaseline(files, request.image, {
      conditions: request.conditions,
      crop: request.crop,
      renderer: request.renderer,
    });
    return {
      outcome: "rewritten",
      message:
        `${where} was rewritten, so this run verified nothing about it. ` +
        `${BASELINE_UPDATE_ENV} replaces the stored picture and then fails on purpose: a ` +
        `single command that regenerates a baseline and goes green is the blind ` +
        `regeneration docs/v1/specs/23-e2e-verification.md §23.7 exists to prevent. Look at ` +
        `what changed, commit ${path.relative(process.cwd(), files.png)} and its .json, and ` +
        `run again without ${BASELINE_UPDATE_ENV}.` +
        (written.length > 0 ? ` What it replaced: ${written.join(", ")}` : ""),
      artefacts: written,
    };
  }

  if (stored === null) {
    return {
      outcome: "absent",
      message:
        `there is no baseline at ${files.png}, so there is nothing to compare this frame ` +
        `against. A missing picture is a failure rather than a skip, for the reason ` +
        `scenarios.ts gives about a run that executed nothing: a check that is green because ` +
        `it declined to look is worse than no check. Capture it with ` +
        `${BASELINE_UPDATE_ENV}=1, look at what it wrote, and commit it.`,
      artefacts: [],
    };
  }

  const refusal = refuseUnlessComparable(stored.record.conditions, request.conditions);
  if (refusal !== null) {
    return {
      outcome: "refused",
      // Nothing is written here, deliberately. A refusal is not a comparison, and three
      // PNGs beside a message saying no comparison happened is an invitation to open
      // them and read a difference that means nothing.
      message:
        `refusing to compare ${where}: ${refusal} Nothing was compared and no diff was ` +
        `written. Either take this picture on the machine the baseline records, or ` +
        `regenerate it here with ${BASELINE_UPDATE_ENV}=1 — which changes what every other ` +
        `machine will then refuse.`,
      artefacts: [],
    };
  }

  const moved =
    stored.record.crop.x !== request.crop.x || stored.record.crop.y !== request.crop.y
      ? ` The surface was at (${stored.record.crop.x}, ${stored.record.crop.y}) when the ` +
        `baseline was taken and is at (${request.crop.x}, ${request.crop.y}) now, so this is ` +
        `a layout shift rather than a repaint.`
      : "";

  // Said before anybody starts reading pixels, because it is the first thing somebody
  // will suspect and it is almost certainly not the answer: the renderer paints inside
  // the terminal, and no baselined crop may contain one. See `BaselineRecord.renderer`.
  const drewWith =
    request.renderer !== undefined && stored.record.renderer !== request.renderer
      ? ` The terminal was drawing through ${request.renderer} for this frame and the ` +
        `baseline records ${stored.record.renderer ?? "none"}. That is recorded and not ` +
        `compared, and it does not explain a difference in this crop.`
      : "";

  if (
    stored.image.width !== request.image.width ||
    stored.image.height !== request.image.height
  ) {
    const written = [
      writePng(artefacts.baseline, stored.image),
      writePng(artefacts.actual, request.image),
    ];
    recordBesideTheFrame(artefacts.record, request);
    return {
      outcome: "differed",
      message:
        `${where} is ${request.image.width}x${request.image.height} device pixels and its ` +
        `baseline is ${stored.image.width}x${stored.image.height}, so the surface changed ` +
        `size and there is no pixel comparison to make.${moved}${drewWith} Look at ` +
        `${written.join(" and ")}.` +
        ` ${acceptWith(chrome, request.name, cssWidth)}`,
      artefacts: written,
    };
  }

  const difference = compareToBaseline(stored.image, request.image, request.ignore);
  if (difference.withinTolerance) {
    return {
      outcome: "matched",
      // The renderer is on the green line and not only on the red one, because the
      // question it answers is one a red run cannot: nobody could say what the twelve
      // committed pictures were taken under, and a log line per match is what makes that
      // answerable next time. See `BaselineRecord.renderer`.
      message:
        `${where}: ${describeDifference(difference)}` +
        `${request.renderer === undefined ? "" : `, terminal on ${request.renderer}`}`,
      artefacts: [],
    };
  }

  const written = [
    writePng(artefacts.diff, difference.diff),
    writePng(artefacts.actual, request.image),
    writePng(artefacts.baseline, stored.image),
  ];
  recordBesideTheFrame(artefacts.record, request);
  return {
    outcome: "differed",
    message:
      `${where} does not match the picture committed for it: ` +
      `${describeDifference(difference)}.${moved}${drewWith} The diff is ${written[0]}, this run's ` +
      `frame is ${written[1]}, and the committed one is ${written[2]}. ` +
      `${acceptWith(chrome, request.name, cssWidth)}`,
    artefacts: written,
  };
}

/**
 * Write the conditions this frame was taken under beside it, in a baseline's own shape.
 *
 * Not in the verdict's `artefacts`, which is the list of files a reader should *open*, in
 * the order to open them. This one is not for reading: it is what makes accepting the
 * difference a copy of two files rather than a promotion of one. See `visualArtefactFiles`.
 */
function recordBesideTheFrame(file: string, request: BaselineRequest): void {
  writeRecord(file, {
    conditions: request.conditions,
    crop: request.crop,
    renderer: request.renderer,
  });
}

/**
 * The sentence that sends a red run at the command which can accept its frame.
 *
 * It names the exact token, because the alternative is somebody reaching for
 * `${BASELINE_UPDATE_ENV}=1` — which rewrites *every* baseline in the run, including eleven
 * nobody looked at, and needs the application to launch again. Naming the token here does
 * not weaken the gate: `scripts/e2e-baseline.mjs` prints this diff and its marked-pixel
 * count on the accepting run too, and refuses to accept anything nobody named.
 */
function acceptWith(chrome: ChromeId, name: string, cssWidth: number): string {
  return (
    `If the change is wanted, look at the diff and then accept it by name: ` +
    `pnpm e2e:baseline -- ${chrome}--${name}@${cssWidth}`
  );
}

/** One comparison, at this lane's threshold rather than at `image.ts`'s defaults. */
function compareToBaseline(
  baseline: Image,
  actual: Image,
  ignore: readonly DeviceRect[] | undefined,
): Comparison {
  return compare(baseline, actual, {
    colourThreshold: BASELINE_COLOUR_THRESHOLD,
    ignore,
  });
}

/** The stored picture and its conditions, or null when either is missing. */
function readBaselineRecord(files: {
  png: string;
  json: string;
}): { image: Image; record: BaselineRecord } | null {
  let png: Buffer;
  let json: string;
  try {
    png = fs.readFileSync(files.png);
    json = fs.readFileSync(files.json, "utf8");
  } catch {
    // Either half missing is no baseline at all. A picture with no conditions beside it
    // cannot be compared safely — the whole point of the sidecar is that a frame does
    // not carry the display it was taken on — and conditions with no picture describe
    // nothing.
    return null;
  }
  return { image: decode(png), record: JSON.parse(json) as BaselineRecord };
}

/** Write a picture and its conditions together. */
function writeBaseline(
  files: { png: string; json: string },
  image: Image,
  record: BaselineRecord,
): void {
  fs.mkdirSync(path.dirname(files.png), { recursive: true });
  fs.writeFileSync(files.png, encode(image));
  writeRecord(files.json, record);
}

/** Write one sidecar, making its directory. */
function writeRecord(file: string, record: BaselineRecord): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  // Two-space JSON with a trailing newline: this file is reviewed by eye in a diff, and
  // one key per line is what makes a changed scale factor visible there.
  fs.writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`);
}

/** Write one PNG, making its directory, and answer with the path. */
function writePng(file: string, image: Image): string {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, encode(image));
  return file;
}

/** What the conditions are, right now, for a frame taken through `viewport`. */
export function observedConditions(chrome: ChromeId, viewport: Viewport): CaptureConditions {
  return {
    chrome,
    cssWidth: viewport.cssWidth,
    cssHeight: viewport.cssHeight,
    scaleFactor: viewport.devicePixelRatio,
    macos: macosProductVersion(),
  };
}

/** One surface a baseline is stored for. */
export interface BaselineSubject {
  /** The name in the filesystem, and in every message about it. */
  readonly name: string;
  /** What to photograph. */
  readonly selector: string;
  /** Photograph the one element the match wraps. See `CaptureOptions.card`. */
  readonly card?: boolean;
  /** Margin around it, in CSS pixels. See `CaptureOptions.pad`. */
  readonly pad?: number;
  /** What it is, in the words a failure message should use. */
  readonly what: string;
}

/**
 * The margin photographed around an overlay card, in CSS pixels.
 *
 * Sized against the token it exists to see. `--shadow-overlay` is
 * `0 24px 60px rgba(20, 21, 20, 0.28)`: no spread, a 24px downward offset, and a 60px
 * blur, which reaches roughly half the blur beyond the box — so about 54px below the
 * card, 30px to each side, and 6px above it. 60 clears the largest of those, and it is
 * the blur's own number, which is the one figure in the token a reader can check against
 * `docs/DESIGN.md` without doing arithmetic.
 */
const OVERLAY_SHADOW_PAD = 60;

/**
 * The surfaces this suite stores a picture of, and deliberately only these.
 *
 * Three, at the two widths in `BASELINE_WIDTHS`, under two chromes: twelve committed
 * PNGs. Small on purpose, because every baseline is a picture somebody has to look at
 * when it changes, and a suite of thirty is one whose diffs get approved by reflex —
 * which is the failure mode §23.7 names, and it is worse than having no baselines at all.
 * The second width is six more pictures and it buys the one thing a second *size* of the
 * same arrangement would not: the collapsed shell, which no other frame anywhere shows.
 *
 * Why these three. The top bar and the status rail are the two full-bleed bands that
 * frame every surface in the product, so a shell-wide regression — a rule that stopped
 * being drawn, a control that lost its outline, a band that changed height — lands in
 * one of them whichever surface you were looking at. The keyboard reference is one
 * overlay card, photographed with a margin so that `--shadow-overlay` is inside the
 * picture: a card lifting off the page is the claim `ui/src/design/overlays.test.ts`
 * says in its own header it cannot make, being "a text scan … never about pixels", and
 * a shadow is exactly what nothing but a picture can see.
 *
 * **The command palette was the obvious third and was rejected by looking at the frame.**
 * It is the overlay everything else about this suite reaches for, and its first capture
 * showed why it cannot be committed: the `Open a different project` row draws the
 * project's own directory as its hint, which under this harness is the run's temporary
 * profile — `/var/folders/vm/844606fx7qn7bkxvhms…`. That is a fresh `mkdtemp` on every
 * run, so the baseline would be red on the second one, and it is a path off somebody's
 * machine in a committed file. The keyboard reference draws the keymap and nothing else:
 * no path, no fixture, no clock, and a fixed `min(720px, 96vw) x min(660px, 88vh)` box
 * rather than one as tall as a list that arrives asynchronously.
 *
 * What is not here and will not be: the terminal well. See `NEVER_IN_A_BASELINE`.
 */
export const BASELINED_SURFACES: readonly BaselineSubject[] = [
  // The band is a Glow primitive and carries no test id of its own. `role="banner"` is a
  // better handle than the class it wears: it is the landmark the rotor lists, so a
  // selector written against it cannot be broken by a rename that leaves the shell working.
  { name: "top-bar", what: "the top bar", selector: 'header[role="banner"]' },
  // The band under the terminal well, which replaced the status rail along the bottom of
  // the window. It is drawn on the Terminal surface only, which is the surface every
  // picture in this file is taken over.
  { name: "status-bar", what: "the status bar", selector: '[data-testid="statusbar"]' },
  {
    name: "key-reference",
    what: "the keyboard reference's card and the shadow it casts",
    // The scrim carries the testid and the card is the one element it wraps. Taking the
    // scrim would photograph the whole viewport, terminal included, which
    // `expectSurfaceMatchesBaseline` refuses — but the refusal is the second line of
    // defence and this is the first.
    selector: '[data-testid="key-reference"]',
    card: true,
    // The margin is what makes this baseline worth storing rather than a picture of a
    // rectangle of text: the shadow is outside the border box, so a card that stopped
    // lifting off the page matches an unpadded crop of itself exactly.
    pad: OVERLAY_SHADOW_PAD,
  },
];

/**
 * Photograph one surface and require it to match the picture committed for it.
 *
 * Throws on anything other than a match, including a refusal — see the note at the top
 * of this section for why a refusal is not a skip. Answers with the sentence a green run
 * prints, which carries the pixel counts, so a passing run still says what it compared
 * and how much of it it was allowed to look at.
 */
export async function expectSurfaceMatchesBaseline(
  subject: BaselineSubject,
  chrome: ChromeId,
): Promise<string> {
  const regions = ignoredRegionsFor(subject.name);
  const how: CaptureOptions = {
    card: subject.card,
    pad: subject.pad,
    locate: [...regions.map((region) => region.selector), ...NEVER_IN_A_BASELINE],
    settlesApartFrom: regions,
  };

  /** The refusal, given whatever reading found a forbidden region inside the crop. */
  const refuse = (forbidden: readonly LocatedRegion[]): never => {
    throw new Error(
      `${subject.name} was asked for as ${subject.selector}${subject.card ? " (its card)" : ""}` +
        `${subject.pad ? ` with a ${subject.pad}px margin` : ""} and the crop overlaps ` +
        `${forbidden
          .map((r) => `${r.selector}${r.within.length > 1 ? ` (${r.within.length} of them)` : ""}`)
          .join(", ")}, which no committed picture may hold: ` +
        `a pane draws the developer's own prompt and this run's temporary profile path. Two ` +
        `things produce this. A dialog photographed by its scrim rather than by the card it ` +
        `wraps, in which case photograph the card. Or a card photographed over the terminal ` +
        `surface, where its margin — and its rounded corners — show the pane behind it: take ` +
        `that picture on a surface that draws no pane.`,
    );
  };
  const holdsAPane = (located: readonly LocatedRegion[]): readonly LocatedRegion[] =>
    located.filter(
      (region) => NEVER_IN_A_BASELINE.includes(region.selector) && region.within.length > 0,
    );

  // Before the shutter, not after it. See `locateBeforePhotographing`: this is the
  // reading that costs one round trip and no screenshot, and asking it first is what
  // makes "refused before any picture is taken" true of the code as well as of the
  // sentence.
  const beforehand = holdsAPane(await locateBeforePhotographing(subject.selector, how));
  if (beforehand.length > 0) refuse(beforehand);

  const shot = await capture(subject.selector, how);

  // And again on the frame that was actually taken, because the pre-flight is an
  // optimisation of *when* the refusal happens and not a replacement for it: the layout
  // can move between the two readings, and the frame is the thing that would be stored.
  const forbidden = holdsAPane(shot.located);
  if (forbidden.length > 0) refuse(forbidden);

  const ignore = ignoredRectsIn(shot, regions);

  const verdict = verifyAgainstBaseline({
    name: subject.name,
    image: shot.image,
    conditions: observedConditions(chrome, shot.viewport),
    crop: shot.rect,
    renderer: shot.renderer,
    ignore,
    rewrite: process.env[BASELINE_UPDATE_ENV] === "1",
  });
  if (verdict.outcome !== "matched") throw new Error(verdict.message);
  return verdict.message;
}
