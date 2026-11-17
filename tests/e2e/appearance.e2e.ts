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
 * does, so the theme is switched through the real picker and the same crop is required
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
 * Each is run under both themes, because a claim about what is on screen is a claim
 * about the theme that painted it, and the well one is only interesting under two.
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
 * **Spec 048 moved every subject here, and the claims with them.** The three chromes are
 * gone and two themes, dark and light, are what a frame is pinned to; the top bar and the
 * status rail are gone and the sidebar and the pane header are the two bands photographed;
 * the overlays are the stock dialog, whose corner is `rounded-xl` on `--radius` and which casts a ring
 * rather than a shadow; the alternate-screen well is gone, so the floor is the terminal
 * itself and holds only under the dark theme. Each scenario says what it asks now and why.
 * The negative controls above were run against the old subjects and none has been re-run
 * against the new ones.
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
import { openScratchPane, paneIds, runInNamedPane } from "./pane";
import {
  BASELINE_CSS_HEIGHT,
  BASELINE_CSS_WIDTH,
  capture,
  describeDifference,
  describeFill,
  measureSurfaces,
  pinTheme,
  pinTheWindow,
  readOverlayCorners,
  readRenderedTypeSizes,
  setCssWidth,
  settle,
  type OverlayCorners,
  type SurfaceFill,
  type SurfaceSpec,
  type ThemeId,
} from "./visual";

/**
 * The two zones a frame at this size is pinned to.
 *
 * Neither has anything time-dependent in it: the sidebar holds the mark, the waiting slot,
 * the four places, Search and More, and the pane header holds the directory, the branch
 * and the pane's two buttons, all of which move only when something happens. They replace
 * the top bar and the status rail, which spec 048 removed. The terminal's grid is
 * deliberately not here: a caret has a blink phase, and a region whose correct appearance
 * depends on when you looked at it belongs in an ignore rect with a written reason rather
 * than in the first crop this harness ever takes.
 */
const SIDEBAR = '[data-testid="sidebar"]';
const PANE_HEADER = '[data-testid="pane-head"]';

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
    const shot = await capture(SIDEBAR);

    // What `element.saveScreenshot()` would have produced here is the whole webview, and
    // it would have been indistinguishable from a correct capture until something else on
    // screen moved. A column the width of the sidebar out of a 1440-point window is not.
    expect(shot.image.width).toBe(shot.rect.width);
    expect(shot.image.height).toBe(shot.rect.height);
    expect(shot.rect.height).toBe(shot.frame.height);
    expect(shot.rect.width).toBeLessThan(shot.frame.width);

    // The frame is the viewport at the device pixel ratio, which is the assumption every
    // rect in `image.ts` rests on. `capture` refuses when it stops holding; this says so
    // out loud, because a reader of this spec should not have to go and find that out.
    expect(shot.frame.width).toBe(BASELINE_CSS_WIDTH * shot.viewport.devicePixelRatio);
  });

  it("finds no differing pixel between two photographs of the same crop", async () => {
    for (const selector of [SIDEBAR, PANE_HEADER]) {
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

  it("sees a theme change inside the crop it just called identical", async () => {
    const dark = await capture(SIDEBAR);

    const light = await pinTheme("light");
    expect(light.appearance).toBe("light");
    await settle();
    const repainted = await capture(SIDEBAR);

    expect(repainted.rect).toEqual(dark.rect);

    // `maxDifferingFraction: 1` because the question here is how much moved, not whether
    // it stayed inside a budget; the assertion below is the bound that matters.
    const difference = compare(dark.image, repainted.image, {
      colourThreshold: 0,
      maxDifferingFraction: 1,
    });
    console.log(`[e2e] dark against light across ${SIDEBAR}: ${describeDifference(difference)}`);

    // Nine tenths, because `--sidebar` is behind the whole column, so a theme change
    // repaints every pixel of this crop that is not already ink. A comparison that could
    // only see a tenth of that would still pass a much smaller change than the radius
    // token spec 23.7 names, and this scenario exists to say that it can see one at all.
    expect(difference.fraction).toBeGreaterThan(0.9);

    const back = await pinTheme("dark");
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
        await capture(SIDEBAR);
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
      const shot = await capture(SIDEBAR);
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
  /** The card's testid selector: `CommandDialog` puts the testid on the popup itself. */
  readonly selector: string;
  /** The chord that opens it, with a pane holding the keyboard. */
  readonly keys: readonly string[];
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
 * `selector` is the card itself since spec 048: the stock dialog puts the testid on its
 * popup, and the scrim is a sibling (`dialog-overlay` in `components/ui/dialog.tsx`), so
 * no walk from a scrim to the card it wraps is needed or made.
 *
 * **All three are chords now.** The palette was opened by a button in the top bar while
 * ⌘K was Clear terminal inside a pane; spec 048 phase 2 moved Clear terminal to ⌘⇧K so
 * that ⌘K reaches the palette from anywhere, and removed the top bar, so the chord is the
 * route a person with a pane focused takes. ⌘, and ⌘/ have no terminal-scoped binding to
 * shadow them either.
 */
const OVERLAYS: readonly OverlayRoute[] = [
  {
    what: "the command palette",
    how: "⌘K",
    keys: [Key.Command, "k"],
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
 * The two themes, in the order they are pinned.
 *
 * Dark last on purpose: `pinTheWindow` pins it and the specs after this file run under
 * it, and a spec that left the window in the other theme would be the reason a later one
 * changed without ever appearing in its failure. They were the chromes Paper and Graphite
 * until spec 048 left two themes.
 */
const PINNED_THEMES: readonly ThemeId[] = ["light", "dark"];

/**
 * The smallest type the interface draws, in CSS pixels.
 *
 * Since spec 048 the floor is 12px with named exceptions, and `ui/src/design/type-floor.
 * test.ts` holds that list and fails on a new one and a stale one. The smallest of the
 * exceptions is 10.5 (`kbd` and `.label`, `seen.md`'s phase 8), so this is the line no
 * rendered text may cross whatever the list holds, restated rather than read out of the
 * test so a reader of this file knows what is claimed without leaving it. Holding the
 * frame to 12 would need the exception list here too, and a second copy of a list is
 * what the one in `type-floor.test.ts` exists not to be.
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
  await browser.keys([...overlay.keys]);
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
 * ⌘1 survives a pane holding the keyboard, which is the property this file cares about.
 * `surface.terminal` is bound `when: "global"` in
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
 * Everything at least as dark as the terminal, named — which on a correct window under the
 * dark theme is nothing.
 *
 * **This was a comparison with the alternate-screen well and is a comparison with the
 * terminal again.** The v3 design had two wells and a darker one for a program owning the
 * alternate screen, and asked that nothing reach that floor. Spec 048 has one terminal
 * colour, `--terminal`, which `theme.css` calls "always the darkest surface" under the dark
 * theme and `theme.test.ts`'s `the_terminal_is_the_darkest_colour_the_dark_theme_writes`
 * holds over the token table. This is the same claim about a rendered frame, so the floor
 * is the well's own measured colour and the well is left out of the list it is held to.
 *
 * A sentence rather than a comparison, for the reason the determinism scenario gives
 * about its own: `expect(0.0061).toBeLessThan(0.0064)` says a number moved, and the two
 * things a reader needs are which surface and which colour.
 */
function reachesTheFloor(
  fills: readonly SurfaceFill[],
  floorName: string,
): { actual: string; expected: string } {
  const floor = fills.find((fill) => fill.what === floorName);
  if (floor === undefined) {
    return { actual: `${floorName} was not measured at all`, expected: `${floorName} was measured` };
  }
  const expected = `nothing else the window paints is as dark as ${named(floor)}`;
  const asDark = fills.filter((fill) => fill !== floor && fill.luminance <= floor.luminance);
  return {
    actual: asDark.length === 0 ? expected : `as dark as ${floor.hex}: ${asDark.map(named).join(", ")}`,
    expected,
  };
}

/**
 * Everything painting one named surface's own colour, named, which on a correct window
 * is nothing.
 *
 * A well is identified by being a bounded surface with its own ink; a zone behind it
 * painting the same value leaves the terminal a patch of the page, with nothing but a
 * one-pixel border between them. True under both themes and in both directions, because it
 * is about *distinctness* rather than about which way the step goes: under the light theme
 * the terminal is `#f8fafd`, between the sidebar and the page.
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

describe("Four claims a token file cannot make", () => {
  let asFound: { x: number; y: number; width: number; height: number };

  before(async () => {
    asFound = await pinTheWindow();
  });

  after(async () => {
    // Dark and the window's own size put back, for the reason the other describe's
    // teardown gives: every spec after this one runs under both.
    await pinTheme("dark");
    await browser.setWindowRect(asFound.x, asFound.y, asFound.width, asFound.height);
  });

  it("an_overlay_draws_the_corner_its_token_specifies", async () => {
    for (const theme of PINNED_THEMES) {
      await pinTheme(theme);

      // The two that draw the card. Settings is opened by the other two scenarios and not
      // by this one: a surface fills the window, and asking it for a modal's corner would
      // be this file asserting a shape the design does not draw there. `card` on the table
      // above is where that is decided, so the filter is one word rather than a name.
      for (const overlay of OVERLAYS.filter((route) => route.card)) {
        await openOverlay(overlay);
        const reading = await readOverlayCorners([{ what: overlay.what, selector: overlay.selector }]);
        // Closed before the assertions, so a red scenario does not hand the next one a
        // window with a dialog holding the keyboard.
        await closeOverlays();

        const card = reading.cards[0]!;
        console.log(
          `[e2e] ${theme}: ${card.what} is ${Math.round(card.width)}x` +
            `${Math.round(card.height)} and draws ${cornerOf(card)}; .rounded-xl declares ` +
            `${reading.declared ?? "(unreadable)"}, which resolves to ${reading.token || "(nothing)"}`,
        );

        // The link that makes the pixel measurement below a claim about the *token*
        // rather than about the number 14: the shared class reads the one radius. Tailwind
        // writes `--radius-xl` into the rule inline, so the rule says
        // `calc(var(--radius) * 1.4)` and `--radius` is the token it reads. Out of the
        // CSSOM, so this is the stylesheet the browser parsed rather than a file on disk.
        const declared = reading.declared ?? "(unreadable)";
        expect(`.rounded-xl ${declared.includes("var(--radius)") ? "reads" : "does not read"} --radius`).toBe(
          ".rounded-xl reads --radius",
        );

        // A declaration that resolves to no length would leave every card square and every
        // card agreeing with it, so that is ruled out before the two are compared.
        expect(`.rounded-xl resolves to ${reading.token === "" ? "no length" : "a length"}`).toBe(
          ".rounded-xl resolves to a length",
        );

        // A card measured while closed would be a measurement of nothing, and a zero-
        // sized one would pass for ever. Both are ruled out before the corner is read.
        expect(`${card.what} is ${card.width > 0 && card.height > 0 ? "drawn" : "not drawn"}`).toBe(
          `${card.what} is drawn`,
        );

        expect(`${card.what} draws ${cornerOf(card)} and .rounded-xl is ${reading.token}`).toBe(
          `${card.what} draws ${reading.token} and .rounded-xl is ${reading.token}`,
        );
      }
    }
  });

  it("the_well_is_a_surface_of_its_own_and_under_the_dark_theme_nothing_is_darker", async () => {
    const WELL_NAME = "the well";

    for (const theme of PINNED_THEMES) {
      const pinned = await pinTheme(theme);

      // The bare window first. `surface-area` has the well subtracted from it, because
      // the well fills most of it: without that, the surface area would report the well's
      // own colour under a second name and the comparison would be with itself. What is
      // left is the tab strip and the composer around the pane.
      const bare: SurfaceSpec[] = [
        { what: WELL_NAME, selector: WELL },
        { what: "the sidebar", selector: SIDEBAR },
        { what: "the page around the well", selector: SURFACE_AREA, minus: [{ selector: WELL }] },
      ];
      const onABareWindow = await measureSurfaces(bare);
      console.log(
        `[e2e] ${theme} (${pinned.appearance}), nothing open: ` +
          onABareWindow.map(describeFill).join("; "),
      );
      // The floor under the dark theme only, and the omission is the design rather than a
      // gap: the light theme's terminal is `#f8fafd`, lighter than the sidebar and darker
      // than the page, and no rule says it is the darkest of anything.
      if (theme === "dark") {
        const bareFloor = reachesTheFloor(onABareWindow, WELL_NAME);
        expect(bareFloor.actual).toBe(bareFloor.expected);
      }
      const bareDistinct = paintsAColourNothingElseDoes(onABareWindow, WELL_NAME);
      expect(bareDistinct.actual).toBe(bareDistinct.expected);

      // And with a card floating over it, which is the case the claim is easiest to
      // break: the scrim composites over every zone, and the card is the one surface in
      // the product deliberately lighter than what it covers. The card is subtracted from
      // everything behind it, so each zone is measured on the pixels it still owns.
      //
      // **The well is one of those zones again**, and the geometry is why. Under the v3
      // shell the well was 608x419 CSS pixels and the palette's card covered all of it but
      // a band inside the card's shadow, so the well was located rather than measured here.
      // The redesign gives a single pane most of the window (about 1184 CSS pixels wide at
      // the pinned 1440) and the card is 600, so most of the well is outside it, and the
      // card casts a ring rather than a shadow, so nothing grades the pixels beside it.
      //
      // The floor is not asserted under the card, for the reason it never was: every zone
      // here is the scrim composited over a token, and the margin left between them is the
      // third decimal place of an alpha composite. A uniform composite over every pixel is
      // monotonic per channel, so it cannot reorder two surfaces, and distinctness is what
      // this frame is uniquely able to say.
      const palette = OVERLAYS[0]!;
      await openOverlay(palette);
      const card = { selector: palette.selector } as const;
      const cardName = `${palette.what}'s card`;
      const withACardOpen: SurfaceSpec[] = [
        { what: WELL_NAME, selector: WELL, minus: [card] },
        { what: "the sidebar", selector: SIDEBAR, minus: [card] },
        {
          what: "the page around the well",
          selector: SURFACE_AREA,
          minus: [{ selector: WELL }, card],
        },
        { what: cardName, ...card },
      ];
      const underACard = await measureSurfaces(withACardOpen);
      await closeOverlays();

      console.log(
        `[e2e] ${theme} (${pinned.appearance}), ${palette.what} open: ` +
          underACard.map(describeFill).join("; "),
      );
      for (const surface of [cardName, WELL_NAME]) {
        const distinct = paintsAColourNothingElseDoes(underACard, surface);
        expect(distinct.actual).toBe(distinct.expected);
      }
    }
  });

  /**
   * The one part of the well the scenario above cannot see, and the defect that lived in it.
   *
   * `measureSurfaces` answers with the most common colour across a region, which is the
   * right instrument for "what is this surface painted" and the wrong one for a strip. The
   * band below the grid is a few rows' worth of pixels against a well hundreds tall, so a
   * band painted anything at all leaves the well's mode untouched and the floor claim
   * green. It was pure black once, under all three of the old chromes and at both stored
   * widths, from a `background-color: #000` in `@xterm/xterm/css/xterm.css` that nothing
   * had overridden since xterm.js 6.0.0 stopped writing `theme.background` onto the same
   * element.
   *
   * So the band is measured on its own rather than as part of the well, by subtracting the
   * grid from the box xterm was given. What is left is that strip plus the column beside
   * the slider, and the claim is that it reads the same colour the well does. Equality with
   * the *measured* well rather than with a token: a design system that moves the terminal
   * colour moves this with it.
   *
   * If the grid ever fills its box exactly there is no band to read, and `measureSurfaces`
   * says so in those words rather than passing on an empty region. That is the honest
   * failure for this claim: a band nobody can photograph is not a band nobody can get wrong.
   */
  it("the_band_the_grid_leaves_below_it_is_the_well_and_not_a_ground_of_xterms", async () => {
    const WELL_NAME = "the well";
    const BAND_NAME = "the part of the grid's box no row fills";

    for (const theme of PINNED_THEMES) {
      const pinned = await pinTheme(theme);
      const fills = await measureSurfaces([
        { what: WELL_NAME, selector: WELL },
        { what: BAND_NAME, selector: GRID_BOX, minus: [{ selector: GRID_ROWS }] },
      ]);
      console.log(`[e2e] ${theme} (${pinned.appearance}): ${fills.map(describeFill).join("; ")}`);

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
    for (const theme of PINNED_THEMES) {
      await pinTheme(theme);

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
          `[e2e] ${theme}, ${where}: ${judged} pieces of chrome text out of ` +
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
