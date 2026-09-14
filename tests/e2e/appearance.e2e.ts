/**
 * The frame a baseline would be taken from, pinned and then photographed twice — and the
 * four claims the design system could only make about its own source files.
 *
 * This spec stores no picture and reads none; `visual.e2e.ts` is the one that does, and
 * it rests on everything the first half of this file establishes. What that half proves
 * is what has to be true *before* a baseline is worth storing: that the window can be put
 * into a known state, that a named region of it can be photographed without dragging the
 * rest of the window along, and that photographing the same region twice produces the
 * same pixels. A baseline suite built on a harness that fails any of those does not fail
 * loudly — it produces diffs nobody can explain, which is how a visual suite earns the
 * reputation that gets it deleted.
 *
 * So the determinism scenario is the point of that half: two captures of one crop, zero
 * differing pixels, with the colour threshold at 0 rather than at the default. The
 * default tolerance exists to absorb a renderer generation changing under the same
 * string; two frames taken 250ms apart from one window have no such excuse, and a bound
 * that would forgive one here would forgive it in a baseline too.
 *
 * The scenario next to it is what makes that one mean anything. A comparison that cannot
 * see a change reports zero differing pixels just as happily as a deterministic window
 * does, so the chrome is switched through the real picker and the same crop is required
 * to come back different.
 *
 * ## The second half: four claims, measured off a rendered frame
 *
 * `docs/v1/specs/23-e2e-verification.md` §23.7 asks for the claim spec 02 could not make
 * to "finally become mechanical": overlays have the corners their tokens specify, the
 * well is the darkest surface on screen, and no text renders below 10.5px — "each
 * asserted against a rendered frame rather than a token file".
 *
 * The middle one is not the claim any more, and the change is written here rather than
 * left for a reader to infer from a renamed scenario. The redesign gives the product two
 * wells — an ordinary one and a darker one a program claiming the alternate screen drops
 * the pane to — and the ordinary one is now *lighter* than the page under Graphite on
 * purpose. What the frame asserts instead is the two things the old sentence was
 * protecting: nothing the window paints reaches the alt-screen well, and no zone behind
 * the well paints the well's own colour. Both are made on the bare frame; what the frame
 * with a card over it can say has changed again under the v3 shell, and the scenario
 * carries the measurement that settled it. Each of those three is
 * already asserted in `ui/src/design`, and each of those three files says in its own
 * header what it cannot reach: `overlays.test.ts` is "a text scan over the shipped
 * sources and the stylesheet … never about pixels", `type-floor.test.ts` is static
 * because "jsdom performs no layout and resolves no `var()`", and `well.test.ts` reads
 * `base.css` as text because `vitest.config.ts` leaves CSS off. A real WebView has none
 * of those limits, and these three scenarios are what that buys.
 *
 * **The fourth claim is not one of §23.7's**, and it is here because a frame is the only
 * instrument that could have found it. §23.7 asks what each surface is painted, and the
 * mode of a region is the honest answer to that; a strip too small to move the mode is
 * invisible to it, and a strip is what the well had. So the band the grid leaves below
 * itself is measured on its own, and the scenario says where it came from.
 *
 * Each is run under both chromes, because a claim about what is on screen is a claim
 * about the chrome that painted it, and the well one is only interesting under two.
 *
 * **The negative controls, all four run rather than reasoned about.** A scenario that
 * cannot fail is decoration, so each was made to fail on purpose and the message it
 * produced is recorded beside it:
 *
 * - `--radius-modal: 4` (the unit dropped, which is the way this token realistically
 *   breaks): every card falls back to a square corner while the property still reads
 *   back as `4`, and the corner scenario goes red with `the command palette draws 0px
 *   and --radius-modal is 4`. Note what does *not* turn it red, deliberately: changing the
 *   token to a different **length**. The token is read off the running document rather
 *   than restated here, so a design system that moves its overlay corner moves this
 *   expectation with it — `design/token-values.test.ts` is where the value is pinned
 *   against `docs/DESIGN.md`. What this scenario is for is a card that disagrees with
 *   the token, which the second control below covers.
 * - an inline `borderRadius: 4` on one card: red naming that one surface, with the other
 *   two still at the token.
 * - `well: "#FFFFFF"` in `themes.ts`: the well scenario goes red listing every surface
 *   that is now as dark as it, with both colours and both luminances. That control was
 *   run against the old comparison, and the honest note is that it has *not* been re-run
 *   against the two that replaced it: `wellAlt: "#FFFFFF"` is what would exercise the
 *   floor half now, and nothing here has watched it fail.
 * - a `fontSize: 9` on one label: the type-floor scenario goes red naming the element,
 *   the 9 and the 10.5.
 * - the shadow's reach dropped to zero in `coversTheSurface`, which is the way that claim
 *   realistically goes wrong: it stops accounting for the paint outside the card's border
 *   box and starts calling shadowed pixels readable. Run on 2026-09-07, red with `the well
 *   shows 9px above the command palette's card, past the rgba(4, 4, 6, 0.28) 0px 24px 60px
 *   0px it casts`. That is the whole path, the two boxes and the edge that came back into
 *   view. A card that shrank below the well would produce the same message, and that
 *   message is the signal to put the well back into the measured list.
 * - the `.terminal-surface .xterm-viewport` rule taken back out of `base.css`, which is
 *   the defect the band scenario was written for and so the only control worth running on
 *   it: the vendored `#000` comes back and nothing else moves. Run on 2026-09-13, red with
 *   `the part of the grid's box no row fills is #000000 and the well is #0a0a0c` against an
 *   expected `#0a0a0c` for both, with the floor scenario beside it still green, which is
 *   the whole reason the band is measured separately.
 *
 * **This spec runs first**, by name in `wdio.conf.ts` rather than by sorting first in the
 * directory. Every other spec leaves something on screen — `failure-modes.e2e.ts` ends
 * with a pane whose shell was killed, and the notice rail carries whatever the run has
 * raised — and a frame taken after them is a picture of the suite rather than of Tervin.
 *
 * Local only: a throwaway profile, one pane running `printf`, and no network.
 */
import { Key } from "webdriverio";
import { compare } from "./image";
// The chrome table itself, for the one value this scenario cannot read off a pixel: the
// alt-screen well is what a pane drops to while a program owns the grid, and no frame
// taken here has a pane in that state. `visual.ts` already imports from `ui/src/design`
// for `relativeLuminance`, so this crosses no boundary that was not already crossed.
import { findChrome } from "../../ui/src/design/themes";
import { relativeLuminance } from "../../ui/src/design/contrast";
import { openScratchPane, paneIds, runInNamedPane } from "./pane";
import {
  BASELINE_CSS_HEIGHT,
  BASELINE_CSS_WIDTH,
  capture,
  describeDifference,
  describeFill,
  measureSurfaces,
  pinChrome,
  pinTheWindow,
  readOverlayCorners,
  readRenderedTypeSizes,
  readSurfaceBoxes,
  setCssWidth,
  settle,
  type ChromeId,
  type OverlayCorners,
  type SurfaceBox,
  type SurfaceFill,
  type SurfaceSpec,
} from "./visual";

/**
 * The two zones a frame at this size is pinned to.
 *
 * Neither has anything time-dependent in it: the top bar holds the mark, the tab row, the
 * palette pill and the cluster on its right, and the status bar under the terminal well
 * holds facts that only move when something happens. The terminal well is deliberately not here: a caret has a
 * blink phase, and a region whose correct appearance depends on when you looked at it
 * belongs in an ignore rect with a written reason rather than in the first crop this
 * harness ever takes.
 */
const TOP_BAR = 'header[role="banner"]';
const STATUS_RAIL = '[data-testid="statusbar"]';

/**
 * "Tervin baseline", base64-encoded, as a program would send it through OSC 52.
 *
 * Fifteen bytes of ASCII so the row the rail raises is short enough to read whole in a
 * failure message, and distinctive enough that finding it there is not a coincidence.
 */
const CLIPBOARD_PAYLOAD = "VGVydmluIGJhc2VsaW5l";

describe("A frame a baseline could be taken from", () => {
  /** The window as the run found it, so the specs after this one get it back. */
  let asFound: { x: number; y: number; width: number; height: number };

  before(async () => {
    asFound = await pinTheWindow();
  });

  after(async () => {
    // Put back rather than left. The suite shares one long-lived window, and every spec
    // after this one has always run at the size the application opens at; changing that
    // here would make this spec the reason another one moved, which is the worst kind of
    // failure to read.
    await browser.setWindowRect(asFound.x, asFound.y, asFound.width, asFound.height);
  });

  it("pins the viewport in CSS pixels and not in the physical pixels the window API takes", async () => {
    // Asked for a second time, deliberately: a pin that gives a different answer when it
    // is applied twice is not a pin, and this is also the assertion that fails if the
    // ratio ever stops being applied — the window API would take 1440 as physical and the
    // page would report 720 back.
    const viewport = await setCssWidth(BASELINE_CSS_WIDTH, BASELINE_CSS_HEIGHT);

    expect(viewport.cssWidth).toBe(BASELINE_CSS_WIDTH);
    expect(viewport.cssHeight).toBe(BASELINE_CSS_HEIGHT);

    // The other half of the same claim, from the other side of the boundary: the window
    // is physically twice the size the page reports on a 2x display. Read through
    // `getWindowRect`, which is `outer_size()` in the plugin, so this is the number the
    // WebDriver call actually operates in.
    const outer = await browser.getWindowRect();
    expect(outer.width).toBe(BASELINE_CSS_WIDTH * viewport.devicePixelRatio);
    expect(outer.height).toBe(BASELINE_CSS_HEIGHT * viewport.devicePixelRatio);
  });

  it("photographs the element it was asked for rather than the whole window", async () => {
    const shot = await capture(TOP_BAR);

    // What `element.saveScreenshot()` would have produced here is the whole webview, and
    // it would have been indistinguishable from a correct capture until something else on
    // screen moved. A band the height of the top bar out of a 900-point window is not.
    expect(shot.image.width).toBe(shot.rect.width);
    expect(shot.image.height).toBe(shot.rect.height);
    expect(shot.rect.width).toBe(shot.frame.width);
    expect(shot.rect.height).toBeLessThan(shot.frame.height);

    // The frame is the viewport at the device pixel ratio, which is the assumption every
    // rect in `image.ts` rests on. `capture` refuses when it stops holding; this says so
    // out loud, because a reader of this spec should not have to go and find that out.
    expect(shot.frame.width).toBe(BASELINE_CSS_WIDTH * shot.viewport.devicePixelRatio);
  });

  it("finds no differing pixel between two photographs of the same crop", async () => {
    for (const selector of [TOP_BAR, STATUS_RAIL]) {
      const first = await capture(selector);
      await settle();
      const second = await capture(selector);

      // Before the pixels: the same region of the same window. A crop that moved between
      // the two captures would be a layout change reported as a rendering one.
      expect(second.rect).toEqual(first.rect);

      // `colourThreshold: 0` rather than the module default. See the note at the top.
      const difference = compare(first.image, second.image, { colourThreshold: 0 });
      const report = describeDifference(difference);
      console.log(`[e2e] two photographs of ${selector}: ${report}`);

      // Asserted through the sentence rather than through the count, so a failure prints
      // the box the differences fell in — "expected 1240 to be 0" does not say where.
      expect(report).toBe(`0 of ${difference.comparable} comparable pixels differ (0 ignored)`);
    }
  });

  it("sees a chrome change inside the crop it just called identical", async () => {
    const graphite = await capture(TOP_BAR);

    const paper = await pinChrome("paper");
    expect(paper.appearance).toBe("light");
    await settle();
    const repainted = await capture(TOP_BAR);

    expect(repainted.rect).toEqual(graphite.rect);

    // `maxDifferingFraction: 1` because the question here is how much moved, not whether
    // it stayed inside a budget; the assertion below is the bound that matters.
    const difference = compare(graphite.image, repainted.image, {
      colourThreshold: 0,
      maxDifferingFraction: 1,
    });
    console.log(`[e2e] graphite against paper across ${TOP_BAR}: ${describeDifference(difference)}`);

    // Nine tenths, because `--tervin-bg` is behind the whole band: `.glow-topbar` is a rule
    // along its bottom edge and no fill of its own, so a chrome change repaints every
    // pixel of this crop that is not already ink. A comparison that could only see a
    // tenth of that would still pass a much smaller change than the radius token spec
    // 23.7 names, and this scenario exists to say that it can see one at all.
    expect(difference.fraction).toBeGreaterThan(0.9);

    const back = await pinChrome("graphite");
    expect(back.appearance).toBe("dark");
  });

  it("refuses to photograph a window with an unanswered question in the notice rail", async () => {
    // In a pane of its own, which is then closed. The line below leaves a `printf` in
    // the scrollback of whatever pane runs it, and `persistence.e2e.ts` later asserts on
    // the scrollback a restarted window brings back — the first version of this scenario
    // used the pane that was already open and turned that spec red.
    const scratch = await openScratchPane();

    // A real program writing a real OSC 52 through a real pseudo-terminal, which is the
    // only route to this row that is not the test harness reaching into the store. Tervin
    // answers a clipboard *write* with a question, so what lands in the rail is a row
    // waiting for a person — the exact condition a baseline must never photograph,
    // because it moves everything below the top bar down by the height of the row.
    // In a `try` whose `finally` closes the pane, and that is not tidiness: the last
    // `capture` below is deliberately unguarded, so any failure from here on leaves this
    // scenario before its own ⌘W. What that cost was `visual.e2e.ts` photographing a
    // window with two wells in it and refusing — a second spec red for a reason nothing
    // in its own file mentions. A scenario's mess is its own to clear whether it passed
    // or not.
    try {
      await runInNamedPane(scratch, `printf '\\033]52;c;${CLIPBOARD_PAYLOAD}\\007'`);
      await $('[data-testid="clipboard-request"]').waitForDisplayed({
        timeout: 30_000,
        timeoutMsg: "an OSC 52 clipboard write never raised a question in the notice rail",
      });

      let refusal: Error | null = null;
      try {
        await capture(TOP_BAR);
      } catch (e) {
        refusal = e as Error;
      }

      // The message has to name what was in the rail. "Two frames differ" sends a reader
      // looking for a rendering bug; "there is a clipboard question on screen" is the
      // whole answer, and it is one they can act on.
      expect(refusal).not.toBeNull();
      expect(refusal!.message).toContain("notice rail");
      expect(refusal!.message).toContain("asked to write 15 bytes to the clipboard");

      // Denied rather than allowed: this run has no business putting anything on the
      // developer's pasteboard, and a denial is the answer that leaves nothing behind —
      // `answerClipboardRequest` is silent when it refuses.
      await $('[data-testid="clipboard-deny"]').click();
      await $('[data-testid="clipboard-request"]').waitForDisplayed({
        reverse: true,
        timeoutMsg: "the clipboard question stayed in the rail after Deny",
      });

      // And the same capture goes through once the rail is empty, which is what makes the
      // refusal above a guard rather than a capture that cannot work.
      const shot = await capture(TOP_BAR);
      expect(shot.image.width).toBe(shot.rect.width);
    } finally {
      await browser.keys([Key.Command, "w"]);
      await browser.waitUntil(async () => !(await paneIds()).includes(scratch), {
        timeout: 20_000,
        timeoutMsg: "⌘W did not close the pane this scenario opened",
      });
    }
  });
});

/** The well: the recess a pane's terminal is drawn in. `TerminalPane.tsx`. */
const WELL = '[data-testid="pane-well"]';

/** The band the well sits in, whose own pixels are the gutter around it. */
const SURFACE_AREA = '[data-testid="surface-area"]';

/**
 * The box xterm sizes to the pane, and the grid of whole rows it draws inside that box.
 *
 * Two selectors rather than one because the interesting region is the difference between
 * them. A terminal is a whole number of rows and columns, so the grid is a cell multiple
 * and the box is whatever the pane gave it: what is left over is an L along the bottom and
 * the right, and nothing xterm draws reaches it. Scoped through `WELL` so both are read
 * inside the pane rather than anywhere a terminal happens to be mounted, which is also
 * what makes "one match" the right expectation for each.
 */
const GRID_BOX = `${WELL} .xterm-viewport`;
const GRID_ROWS = `${WELL} .xterm-screen`;

/** One overlay, and the route that opens it. */
interface OverlayRoute {
  /** What it is, in the words a failure message should use. */
  readonly what: string;
  /** How it was opened, so a message names the route rather than the outcome. */
  readonly how: string;
  /** The scrim's testid selector. The card is the one element it wraps. */
  readonly selector: string;
  /** A control to press, for an overlay whose chord does not survive a focused pane. */
  readonly click?: string;
  /** A chord to send, for the ones that do. */
  readonly keys?: readonly string[];
  /**
   * Whether this route puts the shared `.overlay-surface` card over the window.
   *
   * False for exactly one of the three, and it is a fact about the product rather than an
   * exemption: Settings has been a surface since phase 2b, so it fills the window like
   * Terminal or Review does and has no modal corner to draw. It stays in this table
   * because the other two scenarios want it. The type walk below reads a surface with
   * twelve sections of small type, and the close route has to know that Escape leaves it
   * where it is; only the corner scenario leaves it out.
   */
  readonly card: boolean;
}

/**
 * The three things these scenarios open, each by a route a person would take.
 *
 * Three rather than one because the claim is about the shared card and not about a
 * dialog: `.overlay-surface` was introduced by spec 20.7 precisely because thirteen
 * dialogs had each written their own, and a scenario that opened one of them would go
 * green on a product where the other eighteen had drifted. These three are the ones any
 * user reaches without a project, an agent or a task in flight, which is why they are the
 * three a first frame can open.
 *
 * **Two of them are overlays and the third is a surface**, which `card` below says and
 * which the file's own name for this list no longer quite does. ⌘, went from opening a
 * dialog to switching surface at phase 2b, and the two places that assumed otherwise both
 * failed in the first end-to-end run under the v3 shell: this file waited for Escape to
 * close Settings, and asked a surface filling the window for a modal's corner.
 *
 * `selector` is the scrim, which is what carries the testid; the card is the one element
 * it wraps. See `SurfaceRef.card` in `visual.ts` for why that walk is the honest way to
 * find a dialog's card.
 *
 * **The palette is opened by its button and not by ⌘K, and that is not a workaround.**
 * These frames are taken with a pane holding the keyboard, and in that context ⌘K is
 * Clear terminal: `keyContextFor` answers `terminal` for a keystroke inside
 * `.terminal-surface`, and `Keymap.resolve` checks context-scoped bindings before global
 * ones, so `terminal.clear` shadows `palette.open` exactly as `keymap.ts` says it does.
 * A scenario that pressed ⌘K here would be pressing the wrong chord and reporting it as a
 * palette that would not open. The button in the top bar is the other documented route to
 * the same overlay — `App.tsx`'s identity control, whose whole `onClick` is
 * `setPalette(true)` — and it is what a person with a pane focused actually presses.
 * ⌘, and ⌘/ have no terminal-scoped binding to shadow them, so those stay chords.
 */
const OVERLAYS: readonly OverlayRoute[] = [
  {
    what: "the command palette",
    how: "the identity button in the top bar",
    click: '[data-testid="lockup"]',
    selector: '[data-testid="palette-dialog"]',
    card: true,
  },
  {
    what: "Settings",
    how: "⌘,",
    keys: [Key.Command, ","],
    selector: '[data-testid="settings-surface"]',
    card: false,
  },
  {
    what: "the keyboard reference",
    how: "⌘/",
    keys: [Key.Command, "/"],
    selector: '[data-testid="key-reference"]',
    card: true,
  },
];

/**
 * The two chromes, in the order they are pinned.
 *
 * Graphite last on purpose: the specs after this file have always run under it, and a
 * spec that left the window in the other chrome would be the reason a later one changed
 * without ever appearing in its failure.
 */
const PINNED_CHROMES: readonly ChromeId[] = ["paper", "graphite"];

/**
 * The smallest type the interface permits, in CSS pixels.
 *
 * `docs/DESIGN.md` line 67, restated here rather than read out of the document, because
 * `ui/src/design/type-floor.test.ts` already asserts this number against that document
 * and a second reader of the same line would only be a second thing to keep in step. The
 * number is here so a reader of this file knows what is being claimed without leaving it.
 */
const TYPE_FLOOR_PX = 10.5;

/**
 * How little rendered text makes a walk of the window worth nothing.
 *
 * Twelve. The workspace draws far more than that before a pane has been touched — the
 * project, the branch, seven surface names, the rail's slots — and each overlay adds its
 * own rows on top. The bound is not a measurement of any of those; it is the line under
 * which "nothing renders below the floor" has stopped being a finding about the interface
 * and become a finding about a walk that found nothing, which is the way a sweep like
 * this fails silently.
 */
const MIN_TEXT_ELEMENTS = 12;

/** Open one overlay by its own route and wait for it to be on screen. */
async function openOverlay(overlay: OverlayRoute): Promise<void> {
  if (overlay.click !== undefined) await $(overlay.click).click();
  else await browser.keys([...overlay.keys!]);
  await $(overlay.selector).waitForDisplayed({
    timeout: 20_000,
    timeoutMsg: `${overlay.how} did not open ${overlay.what}`,
  });
  await settle();
}

/**
 * Escape, then back to the terminal, and then every card this file opens confirmed gone.
 *
 * All three checked rather than the one just opened, because `overlay.close` closes every
 * overlay at once (see `App.tsx`) and what this needs to be true afterwards is that the
 * window is bare — the next thing done to it is a measurement of what it is painted.
 *
 * **Two of the three are dismissed and the third is left behind, which is correct.**
 * Settings stopped being a dialog at phase 2b: it is a surface with a tab in the bar and an
 * item in the rail, ⌘, switches to it rather than putting a card over the window, and
 * Escape then has nothing to close. This helper asserted the opposite and reported it as
 * "Escape did not close Settings", which reads as a keyboard defect and is a stale
 * expectation. The way out of a surface is another surface, so ⌘1 follows the Escape, and
 * it is what `visual.ts`'s `closeSettings` and `settings-font.e2e.ts` already do.
 *
 * Both keys are sent before anything is waited for, in that order. Escape on a window with
 * no overlay up does nothing, so the pair is one route rather than a branch on what happens
 * to be open, and it costs one keystroke.
 *
 * ⌘1 survives a pane holding the keyboard, which is the property this file cares about and
 * is why ⌘K is a click three paragraphs up. `surface.terminal` is bound `when: "global"` in
 * `DEFAULT_BINDINGS` and there is no terminal-scoped binding on that chord for
 * `Keymap.resolve` to prefer, so nothing shadows it the way `terminal.clear` shadows the
 * palette's. (`where: "window"` in `ACTION_STATUS` is a different axis and says who handles
 * the key, not where a binding applies; a binding's scope is `when`.)
 */
async function closeOverlays(): Promise<void> {
  await browser.keys([Key.Escape]);
  await browser.keys([Key.Command, "1"]);
  for (const overlay of OVERLAYS) {
    await $(overlay.selector).waitForDisplayed({
      reverse: true,
      timeout: 20_000,
      timeoutMsg: `${overlay.what} was still on screen after Escape and ⌘1`,
    });
  }
  await settle();
}

/** One card's four corners as a phrase, collapsed when they agree. */
function cornerOf(card: OverlayCorners): string {
  const [first] = card.raw;
  return card.raw.every((value) => value === first)
    ? String(first)
    : card.raw.join(" / ") + " clockwise from the top left";
}

/** One measured fill, written the way a failure message needs to read. */
function named(fill: SurfaceFill): string {
  return `${fill.what} at ${fill.hex} (luminance ${fill.luminance.toFixed(4)})`;
}

/**
 * Everything as dark as the alt-screen well, named — which on a correct window is nothing.
 *
 * **This used to compare against the well itself and no longer can.** The redesign gives
 * the product two wells: an ordinary one a shell draws into and a darker one that takes
 * the pane while a program owns the alternate screen. Tervin painted the darker value all
 * the time, so it had nowhere to go; lifting the ordinary well to `#101014` under Graphite
 * puts the page at `#08080A` *below* it, deliberately. The floor moved down one surface
 * rather than away — `ui/src/design/chrome.test.ts` holds it over the token table with no
 * exceptions at all, where the old rule needed two.
 *
 * A sentence rather than a comparison, for the reason the determinism scenario gives
 * about its own: `expect(0.0061).toBeLessThan(0.0064)` says a number moved, and the two
 * things a reader needs are which surface and which colour. `expect` here takes one
 * argument and drops a second, so the message has to be inside the value — which is why
 * this hands back both halves of the comparison rather than only the measured one.
 */
function reachesTheFloor(
  fills: readonly SurfaceFill[],
  floor: string,
): { actual: string; expected: string } {
  const floorLuminance = relativeLuminance(floor);
  const expected = `nothing the window paints reaches the alt-screen well at ${floor}`;
  const asDark = fills.filter((fill) => fill.luminance <= floorLuminance);
  return {
    actual: asDark.length === 0 ? expected : `as dark as ${floor}: ${asDark.map(named).join(", ")}`,
    expected,
  };
}

/**
 * Everything painting one named surface's own colour, named, which on a correct window
 * is nothing.
 *
 * The half of the old claim that survived intact, and the half it was really protecting.
 * A well is identified by being a bounded surface with its own ink; a zone behind it
 * painting the same value leaves the terminal a patch of the page, with nothing but a
 * one-pixel border between them and that border a token somebody could point elsewhere.
 * True under both chromes and in both directions — under Graphite the well is now lighter
 * than the page and under Paper it is far darker — because it is about *distinctness*
 * rather than about which way the step goes.
 *
 * Named for the property rather than for the well, because the well is no longer the only
 * surface asked: an overlay card is the one surface in the product deliberately lighter
 * than the panel it covers, and under the v3 shell it is the only surface in that frame
 * whose colour the frame can still read. See the card scenario for why.
 */
function paintsAColourNothingElseDoes(
  fills: readonly SurfaceFill[],
  what: string,
): { actual: string; expected: string } {
  const subject = fills.find((fill) => fill.what === what);
  if (subject === undefined) {
    return { actual: `${what} was not measured at all`, expected: `${what} was measured` };
  }
  const expected = `nothing else paints ${named(subject)}`;
  const same = fills.filter(
    (fill) => fill !== subject && fill.hex.toLowerCase() === subject.hex.toLowerCase(),
  );
  return {
    actual:
      same.length === 0 ? expected : `also painting ${subject.hex}: ${same.map(named).join(", ")}`,
    expected,
  };
}

/**
 * Whether an open card leaves the surface behind it any pixel its own paint reaches.
 *
 * The claim that replaced measuring the well with a card over it, and the reason it had
 * to is geometry rather than paint. At the pinned 1440x900 the v3 shell gives a single
 * pane a well of 608x419 CSS pixels, with the Threads column and the dock taking the rest
 * of the band; the command palette's card is 680x630 and centred, so it is wider than the
 * well and its box swallows every row of it but the nine above its own top edge. Those
 * nine are inside `--shadow-overlay`, which is `0 24px 60px` and so reaches thirty-six
 * pixels above the card. Nothing of the well is left to read.
 *
 * The union of the card and its shadow rather than the card's border box, because the
 * shadow is drawn outside that box and a pixel under it is not a reading of the surface
 * underneath: `measureSurfaces` refused this frame with "44.3% #0b0a0e", which is a
 * gradient across nine pixels and not a colour anything is painted.
 *
 * Read off the running document rather than restated here, the way the corner scenario
 * reads `--radius-modal`: a design that shrinks the card or moves the well moves this
 * with it, and the failure then says which edge came back into view. A layout that gives
 * the well pixels of its own again turns this red, and that is the signal to put the well
 * back in the measured list above.
 */
function coversTheSurface(
  boxes: readonly SurfaceBox[],
  coveredName: string,
  cardName: string,
): { actual: string; expected: string } {
  const expected = `${cardName} leaves ${coveredName} no pixel outside its own shadow`;
  const covered = boxes.find((box) => box.what === coveredName);
  const card = boxes.find((box) => box.what === cardName);
  if (covered === undefined || card === undefined) {
    return { actual: `${coveredName} and ${cardName} were not both located`, expected };
  }
  if (card.shadow === null) {
    return { actual: `${cardName} draws no shadow this could read`, expected };
  }
  // The card's own box unioned with where its shadow falls. `spread` is in the union
  // because it grows the shadow's rectangle before the blur is applied to it, and `blur`
  // because the whole of that radius is where the shadow is still being drawn; both grow
  // the covered area rather than shrink it, so a band where the shadow's alpha has
  // already fallen to nothing is still counted as covered. That is the cost of the
  // over-estimate: the claim this function makes is "the well is under the card or
  // inside the box its shadow could reach", not "the well is unreadable".
  const { offsetX, offsetY, blur, spread } = card.shadow;
  const grown = blur + spread;
  const lit = {
    left: Math.min(card.rect.x, card.rect.x + offsetX - grown),
    top: Math.min(card.rect.y, card.rect.y + offsetY - grown),
    right: Math.max(card.rect.x + card.rect.width, card.rect.x + card.rect.width + offsetX + grown),
    bottom: Math.max(
      card.rect.y + card.rect.height,
      card.rect.y + card.rect.height + offsetY + grown,
    ),
  };
  const showing = [
    { edge: "above", px: lit.top - covered.rect.y },
    { edge: "below", px: covered.rect.y + covered.rect.height - lit.bottom },
    { edge: "left of", px: lit.left - covered.rect.x },
    { edge: "right of", px: covered.rect.x + covered.rect.width - lit.right },
  ].filter((band) => band.px > 0);
  return {
    actual:
      showing.length === 0
        ? expected
        : `${coveredName} shows ${showing
            .map((band) => `${Math.round(band.px)}px ${band.edge} ${cardName}`)
            .join(" and ")}, past the ${card.shadow.raw} it casts`,
    expected,
  };
}

describe("Four claims a token file cannot make", () => {
  let asFound: { x: number; y: number; width: number; height: number };

  before(async () => {
    asFound = await pinTheWindow();
  });

  after(async () => {
    // Graphite and the window's own size put back, for the reason the other describe's
    // teardown gives: every spec after this one has always run under both.
    await pinChrome("graphite");
    await browser.setWindowRect(asFound.x, asFound.y, asFound.width, asFound.height);
  });

  it("an_overlay_draws_the_corner_its_token_specifies", async () => {
    for (const chromeId of PINNED_CHROMES) {
      await pinChrome(chromeId);

      // The two that draw the card. Settings is opened by the other two scenarios and not
      // by this one: a surface fills the window, and asking it for a modal's corner would
      // be this file asserting a shape the design does not draw there. `card` on the table
      // above is where that is decided, so the filter is one word rather than a name.
      for (const overlay of OVERLAYS.filter((route) => route.card)) {
        await openOverlay(overlay);
        const reading = await readOverlayCorners([
          { what: overlay.what, selector: overlay.selector, card: true },
        ]);
        // Closed before the assertions, so a red scenario does not hand the next one a
        // window with a dialog holding the keyboard.
        await closeOverlays();

        const card = reading.cards[0]!;
        console.log(
          `[e2e] ${chromeId}: ${card.what} is ${Math.round(card.width)}x` +
            `${Math.round(card.height)} and draws ${cornerOf(card)}; --radius-modal is ` +
            `${reading.token}; .overlay-surface declares ${reading.declared ?? "(unreadable)"}`,
        );

        // The link that makes the pixel measurement below a claim about the *token*
        // rather than about the number 10: the shared rule reads the token. Out of the
        // CSSOM, so this is the stylesheet the browser parsed rather than the file on
        // disk that `design/overlays.test.ts` scans.
        expect(`.overlay-surface declares ${reading.declared ?? "(unreadable)"}`).toBe(
          ".overlay-surface declares var(--radius-modal)",
        );

        // A card measured while closed would be a measurement of nothing, and a zero-
        // sized one would pass for ever. Both are ruled out before the corner is read.
        expect(`${card.what} is ${card.width > 0 && card.height > 0 ? "drawn" : "not drawn"}`).toBe(
          `${card.what} is drawn`,
        );

        expect(`${card.what} draws ${cornerOf(card)} and --radius-modal is ${reading.token}`).toBe(
          `${card.what} draws ${reading.token} and --radius-modal is ${reading.token}`,
        );
      }
    }
  });

  it("the_well_is_a_surface_of_its_own_and_nothing_the_window_paints_reaches_the_floor", async () => {
    const WELL_NAME = "the well";

    for (const chromeId of PINNED_CHROMES) {
      const pinned = await pinChrome(chromeId);
      // The floor read out of the chrome the window is actually on, not restated here,
      // for the same reason the corner scenario reads `--radius-modal` off the running
      // document: a design system that moves its alt-screen well moves this expectation
      // with it, and a scenario carrying its own copy would go on asserting a colour the
      // product no longer paints.
      const floor = findChrome(chromeId).tokens.wellAlt;

      // The bare window first. `surface-area` has the well subtracted from it, because
      // the well fills it — without that, the surface area would report the well's own
      // colour under a second name and the comparison would be with itself. What is left
      // is the `--surface-pad` gutter, which is the page showing through.
      const bare: SurfaceSpec[] = [
        { what: WELL_NAME, selector: WELL },
        { what: "the top bar", selector: TOP_BAR },
        { what: "the status rail", selector: STATUS_RAIL },
        { what: "the page around the well", selector: SURFACE_AREA, minus: [{ selector: WELL }] },
      ];
      const onABareWindow = await measureSurfaces(bare);
      console.log(
        `[e2e] ${chromeId} (${pinned.appearance}), nothing open: ` +
          onABareWindow.map(describeFill).join("; "),
      );
      // Both claims on the bare frame, where every pixel is a token value and nothing is
      // composited over anything.
      const bareFloor = reachesTheFloor(onABareWindow, floor);
      expect(bareFloor.actual).toBe(bareFloor.expected);
      const bareDistinct = paintsAColourNothingElseDoes(onABareWindow, WELL_NAME);
      expect(bareDistinct.actual).toBe(bareDistinct.expected);

      // And with a card floating over it, which is the case the claim is easiest to
      // break: an overlay is the one surface in the product deliberately lighter than
      // the panel it covers, and under Paper `--tervin-overlay` is four levels off the
      // page. The card is subtracted from everything behind it, so each zone is measured
      // on the pixels it still owns.
      //
      // **The well is not one of those zones any more, and that is the v3 shell rather
      // than a weakened claim.** Measured on this window: the well is 608x419 CSS pixels
      // at the pinned 1440x900, because the Threads column and the dock take the rest of
      // the band, and the palette's card is 680x630 and centred. The card is the wider of
      // the two and its box covers every row of the well but the nine above its own top
      // edge, which is 2.1% of the well and all of it inside the `0 24px 60px`
      // `--shadow-overlay` the card casts thirty-six pixels upward. What that band reads
      // is the scrim over the well graded by the shadow, and under Graphite it came back
      // 44.3% #0b0a0e against 32.9% #0b0a0d and two more within a unit per channel, which
      // is a gradient and not a fill: `measureSurfaces` refused it, correctly.
      //
      // It went green under Paper, and that is the part worth writing down. The same band
      // there quantises to one value, #08080a at 98.9%, so the frame reported a fill and
      // the distinctness claim was asserted on it. #08080a is not Paper's well, which is
      // `#0A0A0C`; it is the scrim and the shadow over it. A passing assertion about the
      // wrong pixels is the failure mode a threshold cannot catch, and raising the bound
      // to accommodate the gradient would have kept both.
      //
      // So the well is located rather than measured here, and `coversTheSurface` asserts
      // the geometry that took it out of the list. `paintsAColourNothingElseDoes` moves
      // to the card, which is the surface this frame can still read and the one the
      // paragraph above says the claim is hardest on.
      //
      // The wash is in this frame, and that had to be re-measured rather than reasoned
      // about: this comment used to record that it was not. `.overlay-scrim` is
      // `rgba(20,21,20,0.42)` reached by a 120ms fade from alpha 0, and on this window
      // the timeline is suspended so the fade never advances on its own — which is what
      // was seen and written down. `settleAnimations` then arrived in `visual.ts` and
      // seeks every animation to its end before the shutter, `overlay-scrim-in` included,
      // so the observation stopped being true the day it shipped.
      //
      // What the window measures now, under Paper with the palette open: the top bar and
      // the page read #94948f where they read #f2efe8 bare, and the status rail #92908a
      // where it read #ede9e0 — which is exactly rgba(20,21,20,0.42) composited over each
      // of them. Under Graphite the same surfaces read #141514 both ways, and that is the
      // wash rather than the absence of one: the scrim's ink *is* `--tervin-page` there,
      // so 42% of it over itself is itself.
      //
      // None of which weakens the claim: a uniform composite over every pixel is
      // monotonic per channel, so it cannot reorder two surfaces by luminance.
      const palette = OVERLAYS[0]!;
      await openOverlay(palette);
      const card = { selector: palette.selector, card: true } as const;
      const cardName = `${palette.what}'s card`;
      const withACardOpen: SurfaceSpec[] = [
        { what: "the top bar", selector: TOP_BAR, minus: [card] },
        { what: "the status rail", selector: STATUS_RAIL, minus: [card] },
        {
          what: "the page around the well",
          selector: SURFACE_AREA,
          minus: [{ selector: WELL }, card],
        },
        { what: cardName, ...card },
      ];
      const underACard = await measureSurfaces(withACardOpen);
      // The two boxes read while the card is still up, and in one round trip, for the
      // reason `readSurfaceBoxes` gives: a containment computed from boxes taken either
      // side of a layout change is arithmetic about a window nobody saw.
      const boxes = await readSurfaceBoxes([
        { what: WELL_NAME, selector: WELL },
        { what: cardName, ...card },
      ]);
      await closeOverlays();

      const wellBox = boxes.find((box) => box.what === WELL_NAME)!.rect;
      console.log(
        `[e2e] ${chromeId} (${pinned.appearance}), ${palette.what} open: ` +
          underACard.map(describeFill).join("; ") +
          `; the well is ${Math.round(wellBox.width)}x${Math.round(wellBox.height)} CSS px and ` +
          `not measured (see the comment above)`,
      );
      // The geometry that took the well out of the list, asserted rather than assumed.
      const covered = coversTheSurface(boxes, WELL_NAME, cardName);
      expect(covered.actual).toBe(covered.expected);

      // Distinctness only under the card, and the omission is deliberate rather than an
      // oversight. Every surface in this frame is the scrim composited over a token, and
      // the scrim's ink sits *below* the alt-screen well by design — `rgb(4,4,6)` against
      // `#050506` — so at 42% over Graphite's page the result lands a little above the
      // floor and the margin is a few thousandths of a luminance unit. A claim whose truth
      // turns on the third decimal place of an alpha composite is a claim that will go red
      // for a rounding change and teach a reader nothing. The floor is asserted on the
      // bare frame above, over the token table in `ui/src/design/chrome.test.ts`, and over
      // the mounted stack in `ui/src/app.well.dom.test.tsx`; what this frame is uniquely
      // able to say is that the card is its own surface over everything it covers.
      const underACardDistinct = paintsAColourNothingElseDoes(underACard, cardName);
      expect(underACardDistinct.actual).toBe(underACardDistinct.expected);
    }
  });

  /**
   * The one part of the well the scenario above cannot see, and the defect that lived in it.
   *
   * `measureSurfaces` answers with the most common colour across a region, which is the
   * right instrument for "what is this surface painted" and the wrong one for a strip. On
   * the pinned window the band below the grid is 590x20 CSS pixels against a well of
   * 608x419: under five per cent of it, so a band painted anything at all leaves the well's
   * mode untouched and the floor claim green. It was pure black there, under all three
   * chromes and at both stored widths, from a `background-color: #000` in
   * `@xterm/xterm/css/xterm.css` that nothing had overridden since xterm.js 6.0.0 stopped
   * writing `theme.background` onto the same element. `base.css` carries the whole account
   * beside the rule that fixes it.
   *
   * So the band is measured on its own rather than as part of the well, by subtracting the
   * grid from the box xterm was given. What is left is that strip plus the column beside
   * the slider, and the claim is that it reads the same colour the well does. Equality with
   * the *measured* well rather than with a token, for the reason the floor scenario reads
   * `wellAlt` off the chrome: a design system that moves the well moves this with it, and a
   * scenario carrying its own copy would go on asserting a colour nothing paints.
   *
   * If the grid ever fills its box exactly there is no band to read, and `measureSurfaces`
   * says so in those words rather than passing on an empty region. That is the honest
   * failure for this claim: a band nobody can photograph is not a band nobody can get wrong.
   */
  it("the_band_the_grid_leaves_below_it_is_the_well_and_not_a_ground_of_xterms", async () => {
    const WELL_NAME = "the well";
    const BAND_NAME = "the part of the grid's box no row fills";

    for (const chromeId of PINNED_CHROMES) {
      const pinned = await pinChrome(chromeId);
      const fills = await measureSurfaces([
        { what: WELL_NAME, selector: WELL },
        { what: BAND_NAME, selector: GRID_BOX, minus: [{ selector: GRID_ROWS }] },
      ]);
      console.log(`[e2e] ${chromeId} (${pinned.appearance}): ${fills.map(describeFill).join("; ")}`);

      const well = fills.find((fill) => fill.what === WELL_NAME)!;
      const band = fills.find((fill) => fill.what === BAND_NAME)!;
      // Both halves inside the value, for the reason `reachesTheFloor` gives: `expect`
      // takes one argument here and drops the second, so a message that names only the
      // measured colour says a number moved and not which two were compared.
      expect(`${BAND_NAME} is ${band.hex} and ${WELL_NAME} is ${well.hex}`).toBe(
        `${BAND_NAME} is ${well.hex} and ${WELL_NAME} is ${well.hex}`,
      );
    }
  });

  it("no_text_in_the_chrome_renders_below_the_floor", async () => {
    for (const chromeId of PINNED_CHROMES) {
      await pinChrome(chromeId);

      // The bare workspace and then each overlay over it. An overlay is where the small
      // type lives — a footer hint, a chord, a section caption — so a walk that only ever
      // saw the shell would miss the rungs most likely to be written by hand.
      for (const stage of [null, ...OVERLAYS]) {
        if (stage !== null) await openOverlay(stage);
        const reading = await readRenderedTypeSizes(TYPE_FLOOR_PX);
        if (stage !== null) await closeOverlays();

        const where = stage === null ? "the bare workspace" : stage.what;
        const judged = reading.withText - reading.exempted;
        console.log(
          `[e2e] ${chromeId}, ${where}: ${judged} pieces of chrome text out of ` +
            `${reading.walked} elements (${reading.exempted} the terminal's own); smallest ` +
            `${reading.smallest === null ? "none" : `${reading.smallest.px}px at ${reading.smallest.what}`}`,
        );

        // The guard that stops this passing by finding nothing. A selector change or an
        // overlay that failed to open would otherwise report zero pieces of text below
        // the floor, which is exactly what a correct window reports.
        expect(
          `${where} drew ${judged >= MIN_TEXT_ELEMENTS ? `at least ${MIN_TEXT_ELEMENTS}` : judged} ` +
            `pieces of chrome text`,
        ).toBe(`${where} drew at least ${MIN_TEXT_ELEMENTS} pieces of chrome text`);

        const under = reading.below
          .map((text) => `${text.what} at ${text.px}px ("${text.text}")`)
          .join("; ");
        expect(`under ${TYPE_FLOOR_PX}px in ${where}: ${under === "" ? "nothing" : under}`).toBe(
          `under ${TYPE_FLOOR_PX}px in ${where}: nothing`,
        );
      }
    }
  });
});
