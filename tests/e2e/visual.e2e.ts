/**
 * Three surfaces at two widths, twelve committed pictures, and the rules that decide
 * whether this machine is allowed to compare against them.
 *
 * This is the half of `docs/v1/specs/23-e2e-verification.md` §23.7 that measurement
 * cannot reach. `appearance.e2e.ts` asserts everything the design system can *state* —
 * a corner is `--radius-modal`, the well is a surface of its own, no chrome text is under
 * 10.5px — and that is the whole of what a token file can be held to. What it cannot see
 * is the defect `ui/src/design/overlays.test.ts` was written for and says in its own
 * header it cannot reach, being "a text scan … never about pixels": the shadow, and the
 * card lifting off the page. No token states the correct answer to "does this card look
 * like it is floating". The only instrument for it is a picture somebody looked at once.
 *
 * So the claims here are of a different kind, and it is worth being plain about which.
 * A scenario above says *the interface obeys its own rule*. A scenario here says *the
 * interface looks like it did when somebody last approved it* — which is weaker, because
 * it inherits whatever was wrong with the window on the day the picture was taken, and
 * stronger, because it notices things nobody thought to write a rule about.
 *
 * **What is stored, and why so little.** Three surfaces at two widths under two themes:
 * see `BASELINED_SURFACES` and `BASELINE_WIDTHS`. Every baseline is a picture somebody
 * has to look at when it changes, and a suite of thirty is one whose diffs are approved
 * by reflex — the failure mode §23.7 names, and worse than having no baselines at all.
 * The two widths are 900 and 1440: the narrowest window `tauri.conf.json` permits and the
 * one it opens at. Since spec 048 they are two arrangements of the shell again, because
 * below 1000 the sidebar is its 64px rail; the surfaces are the sidebar, a pane header and
 * the keyboard reference, which replaced the top bar and the status bar spec 048 removed.
 *
 * **What is not stored is 2560**, the third width the design pass names. Not because it
 * cannot be photographed — it can, on a display narrower than it, and that surprised the
 * survey this slice was written from — but because it was photographed once and both
 * bands turned out to be the 1440 arrangement with a wider gap. See
 * `WIDEST_WIDTH_THE_DESIGN_PASS_NAMES`. The width is still asked for on every run and the
 * answer read back, by the scenario at the bottom of this file.
 *
 * **What is never stored.** A pane. It draws the developer's own `user@host` prompt and
 * this run's temporary profile path, which is both non-deterministic and a person's
 * identity in a committed file. `NEVER_IN_A_BASELINE` is that rule as a mechanism, and
 * the third scenario here drives it by making the one-word mistake it exists to catch.
 *
 * **Regenerating.** A red run leaves the diff, both frames and a record of this run's
 * conditions in `artifacts/e2e/visual/`, and `pnpm e2e:baseline` is what accepts one: it
 * prints every pending diff with how many of its pixels are marked, and then writes
 * nothing unless the surface is named. `TERVIN_E2E_UPDATE_BASELINES=1 pnpm e2e:spec --
 * tests/e2e/visual.e2e.ts` still rewrites every picture this file reaches and goes **red**
 * doing it — a single command that regenerates a baseline and reports success is the blind
 * regeneration §23.7 exists to prevent — and what is left for it is the two jobs that leave
 * no diff to look at: a surface with no committed picture, and a machine whose conditions
 * the stored one refuses. See `tests/e2e/baselines/README.md`.
 *
 * **This spec runs early**, by name in `wdio.conf.ts` beside `appearance.e2e.ts`, for the
 * same reason that one does: every other spec leaves something on screen, and a frame
 * taken after them is a picture of the suite rather than of Tervin.
 *
 * Local only: a throwaway profile, one pane running a shell, and no network.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { compare } from "./image";
import { paneCount } from "./pane";
import {
  BASELINED_SURFACES,
  BASELINE_COLOUR_THRESHOLD,
  BASELINE_CSS_HEIGHT,
  BASELINE_CSS_WIDTH,
  BASELINE_UPDATE_ENV,
  BASELINE_WIDTHS,
  WIDEST_WIDTH_THE_DESIGN_PASS_NAMES,
  capture,
  clearNoticeRail,
  describeDifference,
  describeWidthAttempt,
  expectSurfaceMatchesBaseline,
  focusAPane,
  ignoredRectsIn,
  ignoredRegionsFor,
  observedConditions,
  pinTheme,
  pinTheWindow,
  setCssWidth,
  settle,
  surfaceRoute,
  tryCssWidth,
  verifyAgainstBaseline,
  type BaselineSubject,
  type ThemeId,
} from "./visual";

/**
 * The two themes, in the order they are pinned.
 *
 * Dark last on purpose, matching `appearance.e2e.ts`: `pinTheWindow` pins it and the specs
 * after this file run under it, and a spec that left the window in the other theme would
 * be the reason a later one changed without ever appearing in its failure. They were the
 * chromes Paper and Graphite until spec 048 left two themes.
 */
const THEMES: readonly ThemeId[] = ["light", "dark"];

/**
 * The one overlay a picture is stored of, and the chord that opens it.
 *
 * The keyboard reference rather than the command palette, and that was decided by
 * looking at a captured frame rather than by preference. The palette's `Open a different
 * project` row draws the project's directory as its hint, which under this harness is
 * the run's own temporary profile — a fresh `mkdtemp` every time, and a path off
 * somebody's machine. The keyboard reference draws the keymap and nothing else, in a
 * box that is `min(720px, 96vw) x min(660px, 88vh)` whatever is in it. See
 * `BASELINED_SURFACES`.
 *
 * ⌘/ is a chord and not a click for the reason `appearance.e2e.ts` gives about the
 * palette needing one: these frames are taken with a pane holding the keyboard, and only
 * a chord with no terminal-scoped binding to shadow it survives that. ⌘/ has none.
 */
const OVERLAY = {
  name: "key-reference",
  chord: ["Meta", "/"],
  dialog: '[data-testid="key-reference"]',
} as const;

/**
 * The surface the overlay's picture is taken over, and it is not the terminal.
 *
 * This was forced by running it, and the run was right. The card's picture is padded so
 * the shadow is in it, and its corners are rounded — so on the terminal surface both the
 * margin and the four corners show the pane behind the card, which is the developer's own
 * prompt and this run's temporary profile path. `NEVER_IN_A_BASELINE` refused it, which
 * is the guard doing its job rather than an obstacle to work around.
 *
 * Specs, because it is the emptiest surface in the product with no Thread selected: one
 * paragraph of static prose on the page, no timestamps, nothing from the fixture and
 * nothing that arrives asynchronously. The terminal surface is `display: none` rather
 * than unmounted while it is up — unmounting a `TerminalPane` closes its PTY — so the
 * well is still in the document with a zero-sized box, and the guard sees it correctly
 * as not being in this picture.
 *
 * **The label and the chord both moved once, and the surface did not.** It is drawn by the
 * same `PlanSurface` until phase 3; what changed is that the switcher stopped naming a
 * component, because a row reading "Plan" names a component rather than a place. This file
 * held "Plan" and ⌘2, no rail item carries that name, ⌘2 is Board, and `goToSurface` waited
 * its twenty seconds out. Neither is written here any more: `surfaceRoute` reads the name
 * and the keys off the action the product dispatches, so the next move cannot go stale
 * quietly. Its own comment says why the name comes from the keymap rather than from
 * `SURFACES`, and which product test holds the two together.
 */
// Board since spec 048, which made Specs a view of it.
const OVERLAY_SURFACE = surfaceRoute("surface.board");

/** The terminal surface, which every other picture in this file is taken over. */
const TERMINAL_SURFACE = surfaceRoute("surface.terminal");

/** `App.tsx` source, read rather than imported: importing it would pull React into Node. */
const APP = fs.readFileSync(
  path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "ui", "src", "App.tsx"),
  "utf8",
);

/** The sidebar, which is where the shell branches on width since spec 048. */
const SIDEBAR = '[data-testid="sidebar"]';

/**
 * Every control in the sidebar and the box it was drawn in, in CSS pixels.
 *
 * Buttons rather than "the column's children", because buttons are the things that can be
 * pressed and they do not nest here: the four places, Search and More, and the waiting
 * slot's own rows when something is waiting. Two of those sharing a pixel is one control
 * drawn over another, which is the failure `ui/src/app.density.dom.test.tsx` says in its
 * own header it cannot see — "jsdom lays nothing out. It cannot tell you that two boxes
 * overlap".
 *
 * More's menu is not in the count, and nothing has to be subtracted for it: it is a Base UI
 * popup portalled out of the sidebar, so its rows are not the column's while it is up.
 *
 * Named by testid where there is one, and by accessible name or text otherwise, because
 * the rail draws its rows as icons whose only words are their names.
 */
function probeForSidebarControls() {
  const bar = document.querySelector('[data-testid="sidebar"]');
  return {
    cssWidth: window.innerWidth,
    controls: Array.from(bar?.querySelectorAll("button") ?? []).map((el) => {
      const box = el.getBoundingClientRect();
      const testid = el.getAttribute("data-testid");
      return {
        what: testid !== null
          ? `[data-testid="${testid}"]`
          : (el.getAttribute("aria-label") ?? el.textContent ?? "").replace(/\s+/g, " ").trim() ||
            "(no label)",
        left: box.left,
        right: box.right,
        top: box.top,
        bottom: box.bottom,
      };
    }),
  };
}

/**
 * Every pair of controls that share a pixel, named, with how much they share.
 *
 * The *pair* is the claim and the size is the diagnosis, which is why they are separated:
 * how far one control reaches under another moves with the length of a label, and an
 * assertion on that number would go red for a wording change while saying "the sidebar
 * overlaps" — a true sentence about the wrong thing.
 */
function overlappingControls(
  controls: ReturnType<typeof probeForSidebarControls>["controls"],
): { readonly pair: string; readonly by: string }[] {
  const found: { pair: string; by: string }[] = [];
  for (let i = 0; i < controls.length; i++) {
    for (let j = i + 1; j < controls.length; j++) {
      const a = controls[i]!;
      const b = controls[j]!;
      const across = Math.min(a.right, b.right) - Math.max(a.left, b.left);
      const down = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
      // A whole pixel, so two controls whose boxes touch at a subpixel boundary are not
      // reported as drawn over each other.
      if (across >= 1 && down >= 1) {
        found.push({
          pair: `${a.what} and ${b.what}`,
          by: `${Math.round(across)}x${Math.round(down)}px`,
        });
      }
    }
  }
  return found;
}

/**
 * What the shell is drawing at a width, read in one pass over the page.
 *
 * A top-level function because `browser.execute` serialises it: it closes over nothing,
 * and everything it hands back has to survive JSON.
 *
 * `Search` is found by its accessible name or its text rather than by a testid because it
 * has none, and giving it one to be measured would be adding a hook for a test rather than
 * for a user. In the rail its name is its `aria-label`; in the column it is its words.
 */
function probeForTheShell() {
  const bar = document.querySelector('[data-testid="sidebar"]');
  const slot = document.querySelector('[data-testid="waiting-slot"]');
  return {
    cssWidth: window.innerWidth,
    sidebarWidth: bar === null ? 0 : Math.round(bar.getBoundingClientRect().width),
    searchInTheSidebar:
      bar === null
        ? false
        : Array.from(bar.querySelectorAll("button")).some((b) =>
            (b.getAttribute("aria-label") ?? b.textContent ?? "").trim().startsWith("Search"),
          ),
    // Read for the same reason the bell's badge was: the day a waiting agent reaches this
    // scenario the sentence says what appeared instead of an absence quietly turning untrue.
    waiting: slot !== null && slot.hasAttribute("data-waiting"),
  };
}

/**
 * Set the viewport width and wait until the shell has answered the resize.
 *
 * `setCssWidth` proves the *page* is that wide: it reads `window.innerWidth` back. That is
 * not the same as the shell having noticed, and on this window a `resize` arrives late,
 * measured, not supposed: with a fixed quarter-second pause after the resize, about one run
 * in four read the previous arrangement, in both directions. It has one cause: WebKit treats
 * this webview as not visible and runs no rendering update to deliver it, which is why
 * `tryCssWidth` now dispatches the event itself once the page reports the new size.
 *
 * What is waited on is the page reporting the width and the sidebar still holding the
 * control that must be there at both widths, Search: an arrangement that failed to arrive
 * fails here, naming the width.
 */
async function pinWidth(cssWidth: number): Promise<void> {
  await setCssWidth(cssWidth, BASELINE_CSS_HEIGHT);
  const from = Date.now();
  await browser.waitUntil(
    async () => {
      const shell = await browser.execute(probeForTheShell);
      return shell.cssWidth === cssWidth && shell.searchInTheSidebar;
    },
    {
      timeout: 15_000,
      interval: 100,
      timeoutMsg:
        `at ${cssWidth} CSS pixels the sidebar never reached an arrangement with Search in ` +
        `it, 15s after the window became that wide. Either the sidebar stopped drawing it ` +
        `or the shell stopped answering resize.`,
    },
  );
  const waited = Date.now() - from;
  if (waited > 500) console.log(`[e2e] ${cssWidth} took ${waited}ms to reach the shell`);
  await settle();
}

/** Open the overlay over the surface its picture is taken on. */
async function openOverlay(): Promise<void> {
  await browser.keys([...OVERLAY.chord]);
  await $(OVERLAY.dialog).waitForDisplayed({
    timeout: 20_000,
    timeoutMsg: "⌘/ did not open the keyboard reference",
  });
  // The rows are the card's content, and they come out of the keymap rather than off
  // disk — but the wait is still on a row rather than on the dialog, because a card
  // photographed between mounting and its first render is a picture of an empty box.
  await $('[data-testid^="key-reference-group-"]').waitForDisplayed({
    timeout: 20_000,
    timeoutMsg: "the keyboard reference listed no bindings, so there is no card to store",
  });
  await settle();
}

/** Escape, and the overlay confirmed gone before anything else is photographed. */
async function closeOverlay(): Promise<void> {
  await browser.keys(["Escape"]);
  await $(OVERLAY.dialog).waitForDisplayed({
    reverse: true,
    timeout: 20_000,
    timeoutMsg: "Escape did not close the keyboard reference",
  });
  await settle();
}

/**
 * What the sidebar currently says it is showing, in either arrangement.
 *
 * A top-level function because `browser.execute` serialises it, and one round trip because
 * the question is one: which surface does the shell say is on screen. The sidebar marks it
 * with `aria-current`, and it is the only place that says: "page" on one of the four rows,
 * or "true" on More for a place under it, named "More, on History" (`MoreMenu.tsx`).
 *
 * The accessible name where there is one and the text otherwise: in the rail a row's name
 * is its `aria-label`, and in the 256px column it is its words. An item with a badge is
 * named "Review, 1 changed file", so the caller matches on the leading label.
 *
 * `null` is "the sidebar says nothing yet", which is a wait rather than an answer.
 */
function probeForTheSurfaceOnScreen(): string | null {
  const showing = document.querySelector('[data-testid="sidebar"] [aria-current]');
  const name = showing?.getAttribute("aria-label") ?? showing?.textContent ?? "";
  return name.replace(/\s+/g, " ").trim() || null;
}

/**
 * Move to one surface and wait until the switcher says it is the one on screen.
 *
 * Read out of the nav rather than assumed from the chord, and the wait matters more than
 * it looks: the next thing done here is open an overlay over this surface, and a card
 * photographed while the surface behind it was still swapping is a picture of a moment
 * rather than of a state.
 *
 * There was a second arrangement of the nav, a single collapsed button below `NARROW`,
 * and this helper had to read both, because watching only `aria-current` cost three
 * scenarios in one run: ⌘2 and ⌘4 had both worked, the surface had changed, and the only
 * thing that could not see it was this helper. The collapse is gone with its threshold, so
 * `aria-current` on the rail is the one answer again.
 */
async function goToSurface(surface: { label: string; chord: readonly string[] }): Promise<void> {
  await browser.keys([...surface.chord]);
  await browser.waitUntil(
    async () => {
      const showing = await browser.execute(probeForTheSurfaceOnScreen);
      // `startsWith` rather than equality: a surface's nav item carries a badge count
      // beside its label, and Review has one whenever the fixture's tree is dirty.
      return showing !== null && showing.startsWith(surface.label);
    },
    {
      timeout: 20_000,
      timeoutMsg:
        `the sidebar never reached ${surface.label}: no item in it carries ` +
        `aria-current with that name`,
    },
  );
  await settle();
}

/** Put the window into the state each subject is photographed in. */
async function stage(subject: BaselineSubject): Promise<void> {
  if (subject.name !== OVERLAY.name) return;
  await goToSurface(OVERLAY_SURFACE);
  await openOverlay();
}

/** And out of it again: the overlay closed, and the terminal surface back. */
async function unstage(subject: BaselineSubject): Promise<void> {
  if (subject.name !== OVERLAY.name) return;
  await closeOverlay();
  await goToSurface(TERMINAL_SURFACE);
}

/**
 * The keyframes an injected loop uses, and they move nothing.
 *
 * `opacity: 1` at both ends: the animation has to be real enough that `finish()` throws on
 * it — which needs an infinite iteration count and nothing else — while changing no pixel
 * of the element it is attached to. A loop that dimmed something would make the capture it
 * is meant to leave alone a picture of a different window.
 */
const INJECTED_LOOP = "tervin-e2e-loop";

/**
 * Attach an endless animation to the first element matching `selector`, and say whether
 * there was one.
 *
 * The stylesheet is written into the document rather than into `ui/src`, because this is a
 * question about the harness's rule and not about the product: nothing in Tervin loops, and
 * adding something that did in order to test the check for it would be the one change this
 * whole lane exists to catch.
 */
async function loopOn(selector: string): Promise<boolean> {
  return await browser.execute(
    (target: string, name: string) => {
      if (document.getElementById(name) === null) {
        const style = document.createElement("style");
        style.id = name;
        style.textContent = `@keyframes ${name} { from { opacity: 1 } to { opacity: 1 } }`;
        document.head.appendChild(style);
      }
      const el = document.querySelector(target);
      if (el === null) return false;
      (el as HTMLElement).style.animation = `${name} 1s step-end infinite`;
      return true;
    },
    selector,
    INJECTED_LOOP,
  );
}

/** Take it off again, and take the stylesheet with it once nothing is using it. */
async function stopLooping(selector: string): Promise<void> {
  await browser.execute(
    (target: string, name: string) => {
      const el = document.querySelector(target);
      if (el !== null) (el as HTMLElement).style.animation = "";
      if (document.querySelectorAll(`[style*="${name}"]`).length === 0) {
        document.getElementById(name)?.remove();
      }
    },
    selector,
    INJECTED_LOOP,
  );
}

describe("The pictures committed beside this suite", () => {
  /** The window as the run found it, so the specs after this one get it back. */
  let asFound: { x: number; y: number; width: number; height: number };

  before(async () => {
    asFound = await pinTheWindow();
  });

  after(async () => {
    // Dark and the window's own size put back, for the reason `appearance.e2e.ts` gives in
    // its teardown: every spec after this one runs under both.
    await pinTheme("dark");
    await browser.setWindowRect(asFound.x, asFound.y, asFound.width, asFound.height);
  });

  it("every_baselined_surface_matches_the_picture_committed_beside_it", async () => {
    const rewriting = process.env[BASELINE_UPDATE_ENV] === "1";
    // Collected rather than thrown one at a time. A regeneration wants every picture in
    // one pass, and a genuine regression usually moves more than one surface — twelve
    // failures reported one run at a time is twelve runs.
    const failures: string[] = [];

    // Width outermost, because it is the expensive pin and the one a failure is hardest
    // to read without: a resize is a round trip through the compositor, and a theme that
    // was pinned at the wrong width would produce six plausible diffs of the other
    // arrangement. The narrow width first and the wide one last, so the window is left at
    // `BASELINE_CSS_WIDTH` for every scenario and every spec after this one.
    for (const width of BASELINE_WIDTHS) {
      await pinWidth(width.cssWidth);
      console.log(`[e2e] at ${width.cssWidth} CSS pixels — ${width.what}`);

      for (const theme of THEMES) {
        await pinTheme(theme);

        for (const subject of BASELINED_SURFACES) {
          await stage(subject);
          try {
            console.log(`[e2e] ${await expectSurfaceMatchesBaseline(subject, theme)}`);
          } catch (e) {
            failures.push((e as Error).message);
          } finally {
            // In a `finally`, so a red surface does not hand the next one a window with a
            // dialog still holding the keyboard.
            await unstage(subject);
          }
        }
      }
    }

    // Asserted through a sentence rather than through `failures.length`, so the failure
    // prints what went wrong instead of "expected 2 to be 0". The rewrite case is named
    // separately because it is not a regression and reads nothing like one.
    const summary = failures.length === 0 ? "every baseline matched" : failures.join("\n\n");
    expect(summary).toBe(
      rewriting
        ? `every baseline matched (${BASELINE_UPDATE_ENV} is set, so nothing was compared)`
        : "every baseline matched",
    );
  });

  it("a_baseline_recorded_on_another_display_refuses_to_compare_rather_than_diffing", async () => {
    // A real frame of the real window, and a sidecar doctored to say it was taken on a
    // display this one is not. Doctoring the record rather than the picture is the whole
    // point: the frame is genuine, so a run that compared anyway would produce a real
    // diff of a real difference that is about the display and not about Tervin — which
    // is exactly the red run this refusal exists to prevent.
    await pinTheme("dark");
    const subject = BASELINED_SURFACES[0]!;
    const shot = await capture(subject.selector);
    const observed = observedConditions("dark", shot.viewport);

    const root = fs.mkdtempSync(path.join(os.tmpdir(), "tervin-visual-scale-"));
    const baselineRoot = path.join(root, "baselines");
    const artefactRoot = path.join(root, "artifacts");
    fs.mkdirSync(path.join(baselineRoot, "dark"), { recursive: true });
    // Written through the module's own rewrite path, so this baseline is stored exactly
    // the way a committed one is rather than by a second writer that could drift from it.
    verifyAgainstBaseline({
      name: subject.name,
      image: shot.image,
      conditions: { ...observed, scaleFactor: observed.scaleFactor + 1 },
      crop: shot.rect,
      baselineRoot,
      artefactRoot,
      rewrite: true,
    });

    const verdict = verifyAgainstBaseline({
      name: subject.name,
      image: shot.image,
      conditions: observed,
      crop: shot.rect,
      baselineRoot,
      artefactRoot,
    });

    // The exit criterion, in the two halves it is written in: it fails with the refusal,
    // and it does not fail with a diff. The frames here are byte-identical, so a suite
    // that compared instead of refusing would have gone green — which is why the message
    // is asserted rather than the outcome alone.
    expect(`${verdict.outcome}: ${verdict.message}`).toContain(
      `scale factor of ${observed.scaleFactor + 1} and this display reports ` +
        `${observed.scaleFactor}`,
    );
    expect(verdict.outcome).toBe("refused");
    expect(verdict.message).not.toContain("pixels differ");
    expect(verdict.artefacts).toEqual([]);

    fs.rmSync(root, { recursive: true, force: true });
  });

  it("a_surface_holding_a_pane_is_refused_before_any_picture_is_taken", async () => {
    await pinTheme("dark");

    // Split first, and that is the half of this scenario worth explaining. The guard's
    // way of failing is not "it did not see the well" — one well is easy — it is "it did
    // not see the *second* one": `TerminalPane` renders one `pane-well` per pane, and a
    // probe reading `querySelector` inspects whichever the document orders first, so a
    // crop overlapping only the other pane is found clean and photographed. Under
    // `TERVIN_E2E_UPDATE_BASELINES=1` that picture is then written into
    // `tests/e2e/baselines/` carrying somebody's `user@host` prompt, which is the single
    // outcome this guard exists to prevent. Two wells is the state that tells a probe
    // that resolves all matches from one that resolves the first.
    const alone = await paneCount();
    // Said here rather than discovered three assertions later. The count below is the
    // window's, not this scenario's: a spec that leaked a pane makes it three, the
    // refusal names three, and the failure reads as the guard having changed its mind
    // about how many wells it can see. It has not — somebody else left a pane open.
    expect(`the window holds ${alone} pane(s) before this scenario splits it`).toBe(
      "the window holds 1 pane(s) before this scenario splits it",
    );
    await browser.keys(["Meta", "d"]);
    await browser.waitUntil(async () => (await paneCount()) === alone + 1, {
      timeout: 20_000,
      timeoutMsg: "⌘D did not split the workspace, so this scenario has only one well",
    });
    // A second pane attaches a second renderer, and on a run that has stepped down that
    // says so in the notice rail — which `capture` refuses before it reaches the guard.
    // Cleared here so a failure in this scenario is about the guard.
    const cleared = await clearNoticeRail();
    if (cleared.length > 0) console.log(`[e2e] dismissed after splitting: ${cleared.join(" | ")}`);

    // Deliberately on the terminal surface, which is where the run left it: this is the
    // case the guard exists for.
    await openOverlay();

    // The mistake `NEVER_IN_A_BASELINE` exists to catch, made on purpose: the scrim named
    // instead of the card, so this photographs the whole viewport, with the terminal behind
    // it drawing the developer's own prompt and this run's temporary profile path. It was
    // a one-word mistake while the scrim carried the card's testid; since spec 048 the scrim
    // is the stock dialog's own sibling (`dialog-overlay`), and naming it is the mistake.
    const scrim: BaselineSubject = {
      name: OVERLAY.name,
      what: "the keyboard reference's scrim",
      selector: '[data-slot="dialog-overlay"]',
    };

    let refusal: Error | null = null;
    try {
      await expectSurfaceMatchesBaseline(scrim, "dark");
    } catch (e) {
      refusal = e as Error;
    } finally {
      await closeOverlay();
    }

    try {
      expect(refusal).not.toBeNull();
      // Both grids, by count, so this scenario fails if the guard goes back to inspecting
      // the first match. A message naming one while two are on screen is the state that
      // lets the wrong crop through.
      expect(refusal!.message).toContain('[data-testid="pane-well"] .xterm (2 of them)');
      expect(refusal!.message).toContain("in which case photograph the card");
      // Refused before the shutter, let alone before the comparison: nothing was read
      // from disk and no frame of a pane was taken at all, which is the point of the
      // guard. That ordering is also what keeps this scenario deterministic — see
      // `locateBeforePhotographing`, where waiting for a scrim over a live pane to stop
      // repainting used to answer with the wrong refusal on a window holding key focus,
      // because a terminal cursor blinks there.
      expect(refusal!.message).not.toContain("pixels differ");
      expect(refusal!.message).not.toContain("still repainting");
    } finally {
      // Put the workspace back, and in a `finally` because the nine scenarios after this
      // one share this window: a second pane left open is a different arrangement for all
      // of them, and an assertion above going red is exactly when that happens.
      await browser.keys(["Meta", "w"]);
      await browser.waitUntil(async () => (await paneCount()) === alone, {
        timeout: 20_000,
        timeoutMsg: "⌘W did not close the pane this scenario opened",
      });
      await focusAPane();
    }
  });

  it("a_loop_in_the_chrome_stops_the_shutter_and_the_terminals_own_does_not", async () => {
    // The rule `settleAnimations` enforces, and the exemption it had to grow, both driven
    // against the running window. The animation is *put* there rather than waited for, and
    // that is the honest way round: the one this exists for is xterm's DOM-renderer cursor
    // blink, which took out every picture in this suite on 2026-08-17 and could not be
    // provoked afterwards — three runs on the DOM renderer produced no live animation
    // inside `.xterm` at all, very likely because the timeline is suspended for a webview
    // nobody is looking at (see `waitUntilStill`). Waiting for it would be waiting for
    // weather. What is injected is a real infinite CSS animation on a real element, the
    // same `1s step-end infinite` shape xterm applies to the cursor; the only invention is
    // which element it runs on. Its keyframes hold `opacity` at 1, so nothing it is
    // attached to changes by a pixel and a passing capture is a capture of the ordinary
    // window.
    await pinTheme("dark");
    const TERMINAL_PART = ".xterm-screen";
    const CHROME_PART = SIDEBAR;

    try {
      expect(await loopOn(TERMINAL_PART)).toBe(true);
      // The claim: a picture is still taken. `capture` reaches `settleAnimations` first,
      // and an animation that cannot be finished is refused there — so this returning at
      // all is the exemption working.
      const shot = await capture(CHROME_PART);
      expect(`${shot.image.width}x${shot.image.height}`).toBe(
        `${shot.rect.width}x${shot.rect.height}`,
      );
      await stopLooping(TERMINAL_PART);

      expect(await loopOn(CHROME_PART)).toBe(true);
      let refusal: Error | null = null;
      try {
        await capture(CHROME_PART);
      } catch (e) {
        refusal = e as Error;
      }

      // And the same animation on a piece of chrome is still a failure, with a message
      // that sends the reader to find out which of the two it is rather than telling them
      // it is Tervin's.
      expect(refusal?.message ?? "no refusal").toContain("refused to be finished");
      expect(refusal!.message).toContain("Animations inside xterm's own element are exempt");
      expect(refusal!.message).toContain("search ui/src for the name above");
    } finally {
      // In a `finally` and for both: an animation left on the top bar is one every
      // scenario after this refuses to photograph.
      await stopLooping(TERMINAL_PART);
      await stopLooping(CHROME_PART);
    }

    // The window is photographable again, which is the half a cleanup usually forgets to
    // prove: a scenario that tidied up incorrectly would otherwise fail the next one.
    await capture(CHROME_PART);
  });

  it("the_ignore_list_covers_every_region_that_moves_between_two_frames_of_one_window", async () => {
    // The ignore-list checked against the window rather than argued for in a comment.
    // Two frames of each surface a settle apart, compared with **nothing** ignored: what
    // differs is what is genuinely not a fact about the design system, and every pixel
    // of it has to be inside a rect this suite already declines to look at. A list with
    // an entry for something that does not move is as wrong as one missing an entry for
    // something that does, and only this scenario can tell either.
    //
    // At both stored widths, because the list is per surface and not per width: a region
    // that only moves at the narrow end: a field that starts ellipsizing, a pill that has
    // given way further: would be invisible to a sweep taken at 1440 alone, and its entry
    // would then be missing from the list every narrow picture is compared under.
    await pinTheme("dark");

    for (const width of BASELINE_WIDTHS) {
      await pinWidth(width.cssWidth);

      for (const subject of BASELINED_SURFACES) {
        await stage(subject);
        const regions = ignoredRegionsFor(subject.name);
        const how = {
          card: subject.card,
          pad: subject.pad,
          locate: regions.map((region) => region.selector),
          settlesApartFrom: regions,
        };
        const first = await capture(subject.selector, how);
        await settle();
        const second = await capture(subject.selector, how);
        await unstage(subject);

        expect(second.rect).toEqual(first.rect);

        // The same rectangles the committed-picture comparison uses, through the same
        // function: two callers computing "what the list covers" separately could
        // disagree, and the disagreement would read here as the sweep finding a region
        // the comparison had missed.
        const ignore = ignoredRectsIn(first, regions);
        const bare = compare(first.image, second.image, {
          colourThreshold: BASELINE_COLOUR_THRESHOLD,
          maxDifferingFraction: 1,
        });
        const covered = compare(first.image, second.image, {
          colourThreshold: BASELINE_COLOUR_THRESHOLD,
          ignore,
        });
        console.log(
          `[e2e] two frames of ${subject.what} at ${width.cssWidth}, nothing ignored: ` +
            `${describeDifference(bare)}; with the ignore list applied: ` +
            `${describeDifference(covered)}`,
        );

        // The claim, as a sentence so a failure names the surface, the width and the box
        // rather than printing two numbers: whatever moved is inside a region this suite
        // already declines to compare, and there is nothing left over.
        const what = `${subject.what} at ${width.cssWidth}`;
        expect(`${what}, outside the ignore list: ${describeDifference(covered)}`).toBe(
          `${what}, outside the ignore list: 0 of ${covered.comparable} comparable ` +
            `pixels differ (${covered.ignored} ignored)`,
        );
      }
    }
  });

  it("draws_the_rail_at_the_narrow_width_and_the_same_column_back_at_the_wide_one", async () => {
    // **The reversal of the reversal.** This asserted, under the v3 shell, that the two
    // stored widths were one arrangement: nothing in that shell branched on width. Spec 048
    // put a branch back, at `RAIL_BELOW` (1000) in `App.tsx`: below it the sidebar is its
    // 64px rail whatever the person chose, and at and above it their choice applies. So the
    // claim is what a pair of pictures still cannot make about that branch: each width is
    // reached from the other, the narrow one draws the rail, the wide one draws the same
    // column it drew before the window was ever narrowed, and Search is in the sidebar at
    // both. `shell-width.e2e.ts` holds the widths from cold; this is the crossing.
    const rail = Number(/SIDEBAR_W = \{ rail: (\d+)/.exec(APP)?.[1]);
    if (!Number.isInteger(rail)) throw new Error("App.tsx no longer declares SIDEBAR_W");
    await pinWidth(BASELINE_CSS_WIDTH);
    const cold = (await browser.execute(probeForTheShell)).sidebarWidth;

    const seen: string[] = [];
    // Each width is reached from the other, which is the crossing a person makes by
    // dragging an edge. That makes the claim harder rather than tidier: the shell has to
    // still be right after a change rather than only from cold.
    for (const [from, cssWidth] of [
      [BASELINE_CSS_WIDTH, BASELINE_WIDTHS[0]!.cssWidth],
      [BASELINE_WIDTHS[0]!.cssWidth, BASELINE_CSS_WIDTH],
    ] as const) {
      await pinWidth(from);
      await pinWidth(cssWidth);
      const shell = await browser.execute(probeForTheShell);
      seen.push(
        `${shell.cssWidth}: the sidebar is ${shell.sidebarWidth}px and has ` +
          `${shell.searchInTheSidebar ? "a" : "no"} Search button` +
          // In the sentence rather than in a separate assertion, so the day a waiting agent
          // does reach this scenario the failure says what appeared instead of the absence
          // quietly becoming untrue.
          `; the waiting slot is ${shell.waiting ? "waiting" : "quiet"}`,
      );
    }

    await setCssWidth(BASELINE_CSS_WIDTH, BASELINE_CSS_HEIGHT);
    console.log(`[e2e] ${cold}px from cold at ${BASELINE_CSS_WIDTH} | ${seen.join(" | ")}`);

    expect(seen).toEqual([
      `${BASELINE_WIDTHS[0]!.cssWidth}: the sidebar is ${rail}px and has a Search button; ` +
        `the waiting slot is quiet`,
      `${BASELINE_CSS_WIDTH}: the sidebar is ${cold}px and has a Search button; ` +
        `the waiting slot is quiet`,
    ]);
  });

  it("the_sidebar_draws_no_control_over_another_at_either_stored_width", async () => {
    // This scenario was the top bar's, written in the direction it failed: `top-bar@720.png`
    // showed the nav's `History` label drawn underneath the agent profile button, and no
    // test in this repository could see it, because `app.density.dom.test.tsx` says in its
    // own header that jsdom "cannot tell you that two boxes overlap". Spec 048 removed the
    // bar and put every control it held that survived into the sidebar, which is the one
    // band at both widths now and the one that changes shape between them, so the same
    // claim is made of it.
    const seen: string[] = [];
    for (const width of BASELINE_WIDTHS) {
      await pinWidth(width.cssWidth);
      const bar = await browser.execute(probeForSidebarControls);
      // A column with nothing in it would report no overlap and pass, which is the one way
      // this could be green about nothing. Six at both widths, from the composition in
      // `ui/src/shell/Sidebar.tsx`: the four places, Search and More. The quiet waiting slot
      // is not a button, and the problem row is drawn only while something is wrong, so a
      // run that reaches this with a problem standing counts seven and says so.
      expect(`${width.cssWidth}: ${bar.controls.length} controls`).toBe(
        `${width.cssWidth}: 6 controls`,
      );
      const overlaps = overlappingControls(bar.controls);
      console.log(
        `[e2e] the sidebar at ${bar.cssWidth}: ` +
          `${overlaps.map((o) => `${o.pair} share ${o.by}`).join("; ") || "nothing overlaps"}`,
      );
      seen.push(
        `${bar.cssWidth}: ` +
          `${overlaps.map((o) => o.pair).join("; ") || "no control is drawn over another"}`,
      );
    }
    await setCssWidth(BASELINE_CSS_WIDTH, BASELINE_CSS_HEIGHT);

    expect(seen).toEqual(
      BASELINE_WIDTHS.map((width) => `${width.cssWidth}: no control is drawn over another`),
    );
  });

  it("asking_for_the_width_no_picture_is_stored_at_reports_what_the_window_actually_became", async () => {
    // The third width `app.density.dom.test.tsx` is written against, asked for on every
    // run precisely because it is the one this suite
    // does not store a picture at. A width nobody asks for is an absence that has to be
    // remembered; a width asked for and answered is one in the log.
    //
    // This was written expecting a refusal and does not get one. The display here is 1728
    // CSS pixels wide and the window manager grants a 2560 viewport anyway — the window
    // hangs off the screen and the frame still comes back whole, because it is a
    // `WKWebView` snapshot rather than a picture of the display. Why there is no baseline
    // at this width anyway is in `WIDEST_WIDTH_THE_DESIGN_PASS_NAMES`. Both branches are
    // asserted, because the day a machine does refuse the size, the thing that must not
    // happen is a frame filed under a width nobody got.
    const attempt = await tryCssWidth(WIDEST_WIDTH_THE_DESIGN_PASS_NAMES, BASELINE_CSS_HEIGHT);
    const said = describeWidthAttempt(attempt);
    console.log(`[e2e] ${said}`);
    // Put back before any assertion, so a red line here does not hand the next scenario a
    // window at whatever size the display happened to allow.
    await setCssWidth(BASELINE_CSS_WIDTH, BASELINE_CSS_HEIGHT);

    // The sentence carries all three numbers whichever way it went. Two of them are the
    // reason it exists: without the width that *arrived*, "2560 was refused" reads as a
    // harness fault, and without the display it is a number nobody can act on or compare
    // against another machine's run.
    expect(said).toContain(`${WIDEST_WIDTH_THE_DESIGN_PASS_NAMES}x${BASELINE_CSS_HEIGHT}`);
    expect(said).toContain(`${attempt.achieved.cssWidth}x${attempt.achieved.cssHeight}`);
    expect(said).toContain(`${attempt.display.width}x${attempt.display.height} CSS-pixel display`);

    // Read back rather than assumed, in both directions: a refusal is exactly a viewport
    // that is not the one asked for. A harness that reported a refusal for a window it
    // actually got, or silently accepted one it did not, would be the two ways this
    // scenario could be green about nothing.
    expect(attempt.refusal === null).toBe(
      attempt.achieved.cssWidth === WIDEST_WIDTH_THE_DESIGN_PASS_NAMES &&
        attempt.achieved.cssHeight === BASELINE_CSS_HEIGHT,
    );

    // And whichever way it went, nothing is stored here — on a display that can give the
    // width as much as on one that cannot. The six pictures were taken once, looked at,
    // and deleted rather than committed; the reasoning is beside the constant.
    expect(BASELINE_WIDTHS.map((width) => width.cssWidth)).not.toContain(
      WIDEST_WIDTH_THE_DESIGN_PASS_NAMES,
    );
  });
});
