/**
 * The shell is never wider than the window, and below 1000px the sidebar is a rail.
 *
 * Both claims are about pixels in a real window, which is why they are here rather than in
 * `ui/src/design/columns.test.ts`: jsdom performs no layout, so that file measures glyph
 * advances against declared widths and can say nothing about what a box resolved to. This
 * spec asks the running WebKit.
 *
 * **What it was written for.** The first rendered picture of the v3 redesign showed the
 * wordmark and the surface rail cut off on the left and the identity chip cut off on the
 * right: the shell's one column could not go below its items' min-content, and `html`,
 * `body` and `#root` are `overflow: hidden`, so nothing was visibly overflowing. What made it
 * visible was focus: clicking into the right-hand pane of a split scrolled `#root` by 153px,
 * because a browser scrolls the nearest scrollable ancestor to reveal what has just been
 * focused, and an `overflow: hidden` box is still programmatically scrollable. Spec 048
 * replaced that bar with one sidebar, and the claim outlived the bar.
 *
 * That is why the scroll offsets are asserted at all three of `body`, `documentElement` and
 * `#root`. Only the third of them ever moved: `#root` is where the clip is.
 *
 * **The widths.** 900 is `minWidth` in `crates/tervin-app/tauri.conf.json`, where the sidebar
 * is the 64px rail whatever was chosen. 1000 is `RAIL_BELOW` in `App.tsx`, the first width the
 * person's choice applies at. 1280 was the old minimum, and 1600 is the design's wide screen.
 *
 * Local only: the throwaway profile, one window, no network.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Key } from "webdriverio";
import { waitForWorkspace } from "./ipc";
import { openTerminalSurface, paneIds } from "./pane";
import { clearNoticeRail, focusAPane, setCssWidth, readViewport, settle, tryCssWidth } from "./visual";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The narrowest window `tauri.conf.json` permits. */
const MINIMUM = 900;

/** The width the window opens at, and the design's primary target. */
const STANDARD = 1440;

/** The four widths T035 of spec 048 names, narrowest first. */
const WIDTHS = [MINIMUM, 1000, 1280, 1600] as const;

/** The height every measurement is taken at. */
const HEIGHT = 900;

/** `App.tsx` source, read rather than imported: importing it would pull React into Node. */
const APP = readFileSync(path.join(REPO, "ui", "src", "App.tsx"), "utf8");

/** The sidebar's two widths and the breakpoint, out of `App.tsx`. */
function sidebarWidths(): { rail: number; full: number; railBelow: number } {
  const widths = /SIDEBAR_W = \{ rail: (\d+), full: (\d+) \}/.exec(APP);
  const below = /const RAIL_BELOW = (\d+);/.exec(APP);
  if (!widths || !below) throw new Error("App.tsx no longer declares SIDEBAR_W and RAIL_BELOW");
  return { rail: Number(widths[1]), full: Number(widths[2]), railBelow: Number(below[1]) };
}

/**
 * The surfaces a person can reach, from the list every rendering is drawn from, less any
 * marked `hidden`. A copy here would be the second list `SURFACES`' own docblock is about,
 * and so would a count: this read 8 after spec 010 made the list nine with Graph.
 */
function reachableSurfaces(): { label: string; primary: boolean }[] {
  const block = /export const SURFACES[\s\S]*?\n\];/.exec(APP);
  if (!block) throw new Error("App.tsx declares no SURFACES list");
  const rows = [...block[0].matchAll(/\{ id: "[^"]+", label: "([^"]+)", primary: (true|false)(, hidden: true)? \}/g)];
  // Against the members declared, so a row whose shape this pattern no longer reads is lost
  // loudly rather than silently left out of the walk.
  const declared = block[0].match(/\{ id: "/g)?.length ?? 0;
  if (rows.length === 0 || rows.length !== declared) {
    throw new Error(`the surface list read as ${rows.length} rows of the ${declared} it declares`);
  }
  return rows.filter((row) => !row[3]).map(([, label, primary]) => ({ label: label!, primary: primary === "true" }));
}

/**
 * Assert, with the sentence that says what was measured and why it matters.
 *
 * `expect` in this suite is expect-webdriverio, which takes no message argument, so a failed
 * `toBe` prints two numbers and nothing about what they are. Every claim below is a number
 * against another number, and "expected 507.88 to be 475.97" is not a finding. Thrown rather
 * than expected for the reason `permission-gate.e2e.ts` throws: mocha reports the message.
 */
function claim(held: boolean, why: string): void {
  if (!held) throw new Error(why);
}

/** One box, in CSS pixels, as the page reports it. */
interface Box {
  readonly width: number;
  readonly left: number;
  readonly right: number;
  readonly scrollWidth: number;
  readonly clientWidth: number;
}

/** Everything one reading of the window has to answer, taken in a single round trip. */
interface Reading {
  readonly innerWidth: number;
  readonly shell: Box;
  readonly sidebar: Box;
  /** The three boxes that can be scrolled sideways without anybody seeing it happen. */
  readonly scrollLeft: { readonly body: number; readonly documentElement: number; readonly root: number };
  readonly surfaceArea: Box;
  /** The waiting slot: its accessible name, whether it says something is waiting, its text. */
  readonly waiting: { readonly name: string; readonly waiting: boolean; readonly text: string };
  /** The dock, the first box outside the run timeline's track; null where it is not drawn. */
  readonly dock: Box | null;
  /** Whether the run timeline's playhead is at the present, which is its worst case. */
  readonly scrubber: string;
}

/**
 * Read the window, in one `browser.execute`.
 *
 * One round trip because these numbers only mean something together: a viewport width from
 * one reading and a box from another describe two layouts.
 */
function readTheWindow(): Reading {
  const round = (value: number) => Math.round(value * 100) / 100;
  const boxOrNull = (selector: string): Box | null => {
    const element = document.querySelector(selector) as HTMLElement | null;
    if (element === null) return null;
    const rect = element.getBoundingClientRect();
    return {
      width: round(rect.width),
      left: round(rect.left),
      right: round(rect.right),
      scrollWidth: element.scrollWidth,
      clientWidth: element.clientWidth,
    };
  };
  const box = (selector: string): Box => {
    const found = boxOrNull(selector);
    if (found === null) throw new Error(`nothing matches ${selector}`);
    return found;
  };
  const root = document.querySelector("#root") as HTMLElement;
  const slot = document.querySelector('[data-testid="waiting-slot"]') as HTMLElement;
  return {
    innerWidth: window.innerWidth,
    shell: box('[data-testid="shell"]'),
    sidebar: box('[data-testid="sidebar"]'),
    scrollLeft: {
      body: document.body.scrollLeft,
      documentElement: document.documentElement.scrollLeft,
      root: root.scrollLeft,
    },
    surfaceArea: box('[data-testid="surface-area"]'),
    waiting: {
      name: slot.getAttribute("aria-label") ?? "",
      waiting: slot.hasAttribute("data-waiting"),
      text: slot.textContent ?? "",
    },
    dock: boxOrNull('[data-testid="dock"]'),
    scrubber: (document.querySelector("[data-slot=\"timeline-live\"]") as HTMLElement | null)?.textContent ?? "",
  };
}

/**
 * Run one palette row by its label, and wait for the palette to close.
 *
 * ⌘K, which reaches the palette with a pane holding the keyboard since spec 048 moved Clear
 * terminal to ⌘⇧K. The row is required to be the only one left before Return is pressed,
 * because the palette runs whichever row is highlighted: `selectAgentProfile` in
 * `agents.ts` makes the same check for the same reason.
 */
async function fromThePalette(label: string): Promise<void> {
  await browser.keys([Key.Command, "k"]);
  const input = $('[data-testid="palette-input"]');
  await input.waitForDisplayed({ timeout: 20_000, timeoutMsg: "⌘K did not open the palette" });
  await input.setValue(label);
  let rows: string[] = [];
  await browser
    .waitUntil(
      async () => {
        rows = await browser.execute(() =>
          Array.from(document.querySelectorAll('[data-testid="palette-result"]')).map(
            (row) => row.textContent ?? "",
          ),
        );
        return rows.length === 1 && rows[0]!.includes(label);
      },
      { timeout: 10_000 },
    )
    .catch(() => {
      throw new Error(`the palette did not narrow to "${label}" alone; it showed: ${rows.join(" | ")}`);
    });
  await browser.keys([Key.Enter]);
  await input.waitForDisplayed({ reverse: true, timeoutMsg: "the palette stayed open" });
}

/** Put the window at a width and read it once it has settled there. */
async function readAt(cssWidth: number): Promise<Reading> {
  await setCssWidth(cssWidth, HEIGHT);
  await settle();
  return await browser.execute(readTheWindow);
}

/** Everything this spec asserts about every window it looks at. */
function theShellIsInsideItsWindow(reading: Reading, where: string): void {
  claim(
    reading.shell.clientWidth === reading.innerWidth,
    `${where}: the shell's box is ${reading.shell.clientWidth}px in a ` +
      `${reading.innerWidth}px window`,
  );
  claim(
    reading.shell.scrollWidth === reading.shell.clientWidth,
    `${where}: the shell's box is ${reading.shell.clientWidth}px and its scrolling area is ` +
      `${reading.shell.scrollWidth}px, so something inside it is laid out past the window ` +
      `and can be scrolled to. A surface that overflows has to do it inside its own box.`,
  );
  claim(
    reading.sidebar.left >= 0,
    `${where}: the sidebar starts at ${reading.sidebar.left}, off the left of the window`,
  );
  claim(
    reading.surfaceArea.right <= reading.innerWidth,
    `${where}: the surface area ends at ${reading.surfaceArea.right} in a ` +
      `${reading.innerWidth}px window, so a surface is being laid out past the right edge.`,
  );
  claim(
    reading.scrollLeft.body === 0 &&
      reading.scrollLeft.documentElement === 0 &&
      reading.scrollLeft.root === 0,
    `${where}: something scrolled sideways (body ${reading.scrollLeft.body}, ` +
      `documentElement ${reading.scrollLeft.documentElement}, #root ` +
      `${reading.scrollLeft.root}). \`overflow: hidden\` hides an overflow and does not ` +
      `stop a scroll to it.`,
  );
}

describe("The shell, in a window it may not be wider than", () => {
  /** The pane this spec opened, so it can close it again. See `after`. */
  let split: string | null = null;
  /** Set when this display cannot hold the window at all, and nothing here was measured. */
  let displayTooShort = false;

  before(async function (this: Mocha.Context) {
    await waitForWorkspace();
    // macOS lets a window run past the display's edges sideways and not downwards, so it is
    // the height that a display can refuse: the hosted runner's 1024x768 gave 900x760 for
    // every width (#329). That is a fact about the display rather than the shell, so it skips
    // with the refusal said; a refusal on a display tall enough is still a failure below.
    const found = await readViewport();
    const attempt = await tryCssWidth(MINIMUM, HEIGHT);
    if (attempt.refusal && attempt.display.height <= HEIGHT) {
      console.log(`[e2e] the shell-width scenarios did not run: ${attempt.refusal}`);
      displayTooShort = true;
      // Put back as found, for the specs that share this window after this one.
      await tryCssWidth(found.cssWidth, found.cssHeight);
      this.skip();
    }
    // The terminal surface for the same reason `pinTheWindow` chooses it: Tervin restores
    // the surface it was last on, so a measurement taken without choosing one is a
    // measurement of whatever the profile happened to hold. Not `pinTheWindow` itself,
    // which pins a chrome through the Settings panel as well, and the chrome cannot move a
    // number here.
    await openTerminalSurface();
    const cleared = await clearNoticeRail();
    if (cleared.length > 0) console.log(`[e2e] dismissed before measuring: ${cleared.join(" | ")}`);
    await focusAPane();
  });

  after(async () => {
    if (displayTooShort) return;
    // The window is one long-lived application shared with every other spec, so the pane
    // this one opened is closed again and the width is put back where the suite found it.
    if (split !== null) {
      const before = await paneIds();
      await browser.keys([Key.Command, "w"]);
      await browser.waitUntil(async () => (await paneIds()).length < before.length, {
        timeout: 20_000,
        timeoutMsg: "the pane this spec split off would not close",
      });
      split = null;
    }
    await setCssWidth(STANDARD, HEIGHT);
    await openTerminalSurface();
  });

  it("is exactly as wide as its window, at every width and with the window split", async () => {
    for (const width of WIDTHS) {
      theShellIsInsideItsWindow(await readAt(width), `one pane at ${width}`);
    }

    // A split, and then the keyboard into the right-hand pane, which is the gesture that
    // made the defect visible: focus scrolls the nearest scrollable ancestor to reveal what
    // was focused.
    await setCssWidth(STANDARD, HEIGHT);
    const before = await paneIds();
    await browser.keys([Key.Command, "d"]);
    let after = before;
    await browser.waitUntil(
      async () => {
        after = await paneIds();
        return after.length === before.length + 1;
      },
      { timeout: 20_000, timeoutMsg: "⌘D did not split the pane" },
    );
    split = after.find((id) => !before.includes(id))!;

    const textarea = await $(`[data-pane="${split}"] .xterm-helper-textarea`);
    await textarea.waitForExist({ timeout: 20_000, timeoutMsg: "the split pane has no terminal" });
    await textarea.click();
    await settle();

    for (const width of WIDTHS) {
      theShellIsInsideItsWindow(await readAt(width), `a split, right-hand pane focused, at ${width}`);
    }
  });

  it("at_nine_hundred_the_sidebar_is_a_rail_and_nothing_scrolls_sideways", async () => {
    const { rail, full, railBelow } = sidebarWidths();
    const narrow = await readAt(MINIMUM);
    claim(
      narrow.sidebar.width === rail,
      `at ${MINIMUM} the sidebar is ${narrow.sidebar.width}px; below ${railBelow} it is the ` +
        `${rail}px rail whatever the person chose`,
    );
    theShellIsInsideItsWindow(narrow, `the rail at ${MINIMUM}`);

    // At and above the breakpoint the person's choice applies, and it is the same choice at
    // every width: a narrow window does not overwrite it.
    const atBreakpoint = await readAt(railBelow);
    claim(
      atBreakpoint.sidebar.width === rail || atBreakpoint.sidebar.width === full,
      `at ${railBelow} the sidebar is ${atBreakpoint.sidebar.width}px, neither width it has`,
    );
    for (const width of [1280, 1600]) {
      const reading = await readAt(width);
      claim(
        reading.sidebar.width === atBreakpoint.sidebar.width,
        `the sidebar is ${reading.sidebar.width}px at ${width} and ` +
          `${atBreakpoint.sidebar.width}px at ${railBelow}; above the breakpoint only the ` +
          `person's choice may change it`,
      );
    }
  });

  it("the_waiting_square_shows_the_count_and_has_the_sentence_as_its_name", async () => {
    const reading = await readAt(MINIMUM);
    // Whatever this profile has waiting, the slot is drawn and named by a sentence. With
    // nothing waiting it is the quiet sentence; with something waiting the square's text is
    // the count and its name is the sentence the live region speaks.
    if (reading.waiting.waiting) {
      claim(
        /^\d+$/.test(reading.waiting.text),
        `at ${MINIMUM} the waiting square draws "${reading.waiting.text}", not a count`,
      );
      claim(
        reading.waiting.name.startsWith(reading.waiting.text) && / waiting on you$/.test(reading.waiting.name),
        `at ${MINIMUM} the waiting square is named "${reading.waiting.name}", not the sentence ` +
          `for ${reading.waiting.text}`,
      );
    } else {
      claim(
        reading.waiting.name === "Nothing is waiting on you",
        `at ${MINIMUM} the quiet slot is named "${reading.waiting.name}"`,
      );
    }
  });

  it("keeps the run timeline's playhead layer out of every box outside the track", async () => {
    await openTerminalSurface();
    // The dock is closed when the Terminal opens since spec 048 (seen.md, T054), and the
    // palette row is its one route in. The choice is remembered, so it is put back below:
    // every spec after this one measures a window without it.
    const opened = !(await $('[data-testid="dock"]').isExisting());
    if (opened) await fromThePalette("Show the agent graph dock");
    let reading: Reading;
    try {
      reading = await readAt(STANDARD);
    } finally {
      if (opened) await fromThePalette("Hide the agent graph dock");
    }

    claim(
      reading.dock !== null,
      "the terminal surface is not drawing its dock, so the run timeline is not on screen " +
        "and this scenario measured nothing",
    );
    // At Live, which is where the playhead is worst: the carriage is translated by a whole
    // track width, so it is entirely to the right of the track it belongs to.
    claim(
      reading.scrubber === "Live",
      `the timeline's scrubber says "${reading.scrubber}", so the playhead is not at the ` +
        `present and the layer is not as far right as it goes`,
    );
    claim(
      reading.dock!.scrollWidth === reading.dock!.clientWidth,
      `the dock's box is ${reading.dock!.clientWidth}px and its scrolling area is ` +
        `${reading.dock!.scrollWidth}px. The playhead's carriage is as wide as the track and ` +
        `is translated by a track width at Live, so without the track's clip it is a second ` +
        `track's worth of scrollable area in a column 360px wide.`,
    );
    theShellIsInsideItsWindow(reading, `the timeline at Live at ${STANDARD}`);
  });

  it("every_surface_lays_out_at_the_minimum_width", async () => {
    const surfaces = reachableSurfaces();
    await setCssWidth(MINIMUM, HEIGHT);

    for (const { label, primary } of surfaces) {
      // The four by their own rows; the rest through More, which is a menu Base UI portals
      // out of the sidebar. By name, because in the rail the name is the row's only text.
      await browser.execute(
        (name: string, isPrimary: boolean) => {
          const buttons = [...document.querySelectorAll<HTMLElement>('[data-testid="sidebar"] button')];
          const named = (prefix: string) =>
            buttons.find((b) => (b.getAttribute("aria-label") ?? b.textContent ?? "").startsWith(prefix));
          if (isPrimary) named(name)?.click();
          else named("More")?.click();
        },
        label,
        primary,
      );
      if (!primary) {
        await settle();
        await browser.execute((name: string) => {
          [...document.querySelectorAll<HTMLElement>('[data-testid="more-place"]')]
            .find((item) => (item.textContent ?? "").startsWith(name))
            ?.click();
        }, label);
      }
      await settle();

      // Any `aria-current`, not only "page": a row is the page, and More marks a place
      // under it with "true", because the trigger is not the page (`MoreMenu.tsx`).
      const current = await browser.execute(() => {
        const marked = document.querySelector<HTMLElement>('[data-testid="sidebar"] [aria-current]');
        return marked?.getAttribute("aria-label") ?? marked?.textContent ?? "";
      });
      // A place under More marks More, and says which: "More, on History".
      claim(
        primary ? current.startsWith(label) : current === `More, on ${label}`,
        `"${label}" was chosen and the sidebar marks "${current}"`,
      );

      theShellIsInsideItsWindow(await browser.execute(readTheWindow), `${label} at ${MINIMUM}`);
    }
  });
});
