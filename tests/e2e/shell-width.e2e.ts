/**
 * The shell is never wider than the window, and the top bar gives way in the design's order.
 *
 * Both claims are about pixels in a real window, which is why they are here rather than in
 * `ui/src/design/columns.test.ts`: jsdom performs no layout, so that file measures glyph
 * advances against declared widths and can say nothing about what a track resolved to. This
 * spec asks the running WebKit.
 *
 * **What it was written for.** The first rendered picture of the v3 redesign showed the
 * wordmark and the surface rail cut off on the left and the identity chip cut off on the
 * right. The shell's one column was an implicit `auto` grid track, which cannot go below its
 * items' min-content, and the bar's min-content was 1620: the shell measured 1620px wide in a
 * 1440 window and in a 1280 one alike. `html`, `body` and `#root` are `overflow: hidden`, so
 * nothing was visibly overflowing, and nothing was reported either. What made it visible was
 * focus: clicking into the right-hand pane of a split scrolled `#root` by 153px, because a
 * browser scrolls the nearest scrollable ancestor to reveal what has just been focused, and
 * an `overflow: hidden` box is still programmatically scrollable.
 *
 * That is why the scroll offsets are asserted at all three of `body`, `documentElement` and
 * `#root`. Only the third of them ever moved: `#root` is where the clip is, so it is the box
 * that has a scrolling area to move, and a spec that asked `document.body.scrollLeft` alone
 * would have read 0 against the defect it was written for.
 *
 * **The widths.** 1280 is `minWidth` in `crates/tervin-app/tauri.conf.json` and 1440 is the
 * width the window opens at, which is the pair `tests/e2e/visual.ts` photographs at. 1800 is
 * neither: it is only ever used to read what the right-hand cluster's natural width is, so
 * the ordering claim can say the cluster did not give way at 1440.
 *
 * Local only: the throwaway profile, one window, no network.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Key } from "webdriverio";
import { waitForWorkspace } from "./ipc";
import { openTerminalSurface, paneIds } from "./pane";
import { clearNoticeRail, focusAPane, setCssWidth, settle } from "./visual";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The narrowest window `tauri.conf.json` permits. */
const MINIMUM = 1280;

/** The width the window opens at, and the design's primary target. */
const STANDARD = 1440;

/**
 * A window wider than the bar's contents need, for one purpose.
 *
 * The ordering claim below has to know what the right-hand cluster is when nothing is
 * squeezing it, and the only honest way to know that is to give it more room than it can use
 * and read what it came out as. Not a width anything is designed for: no picture is stored
 * here and nothing branches on it.
 */
const WIDER_THAN_ANYTHING_NEEDS = 1800;

/** The height every measurement is taken at, from the same two lines of `tauri.conf.json`. */
const HEIGHT = 900;

/**
 * A `const NAME = 123;` out of a component, read rather than imported.
 *
 * `ui/src/design/columns.test.ts` reads its numbers the same way and for the same reason:
 * importing a component would pull React, the store and the Tauri bridge into this process
 * to reach one number. A rename fails here loudly instead of leaving the assertion measuring
 * a default nobody chose.
 */
function constant(file: string, name: string): number {
  const source = readFileSync(path.join(REPO, "ui", "src", file), "utf8");
  const found = new RegExp(`\\bconst ${name} = (\\d+(?:\\.\\d+)?);`).exec(source);
  if (!found) throw new Error(`${file} declares no \`const ${name} = <number>;\``);
  return Number(found[1]);
}

/**
 * The twelve surface labels, from the list both renderings are drawn from.
 *
 * The rail is walked by name below, so this is what proves the walk covers the one list
 * rather than however many buttons happen to be in the nav. A copy here would be the second
 * list `SURFACES`' own docblock is about.
 */
function surfaceLabels(): string[] {
  const source = readFileSync(path.join(REPO, "ui", "src", "App.tsx"), "utf8");
  const block = /export const SURFACES[\s\S]*?\n\];/.exec(source);
  if (!block) throw new Error("App.tsx declares no SURFACES list");
  const labels = [...block[0].matchAll(/label:\s*"([^"]+)"/g)].map(([, label]) => label!);
  if (labels.length !== 12) throw new Error(`the surface list read as ${labels.length} rows`);
  return labels;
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
  /** What the shell's one grid column resolved to, which is the defect in one string. */
  readonly shellTrack: string;
  /** The three boxes that can be scrolled sideways without anybody seeing it happen. */
  readonly scrollLeft: { readonly body: number; readonly documentElement: number; readonly root: number };
  readonly surfaceArea: Box;
  readonly pill: Box;
  readonly cluster: Box;
  /** The suffix owns the ellipsis; the project initial remains outside its clip. */
  readonly projectSuffix: Box;
  /** Absent when the workspace has no repository or no selected agent profile. */
  readonly branch: Box | null;
  readonly runtime: Box | null;
  readonly agentName: Box | null;
  /**
   * The dock, which is the first box outside the run timeline's track.
   *
   * The track's own `scrollWidth` is not the measurement: WebKit keeps a clipped element's
   * own scrolling area, so `.glow-timeline` reports 652 in a 326px box whether it clips or
   * not. What `overflow: clip` changes is that the region stops being anybody else's, and
   * the dock is where that becomes visible.
   *
   * Null on the eleven surfaces that do not draw one, which is why it is read as an absence
   * rather than as a selector that has to match.
   */
  readonly dock: Box | null;
  /** Whether the run timeline's playhead is at the present, which is its worst case. */
  readonly scrubber: string;
  /** The pill's placeholder, so an elided name is a measurement rather than a guess. */
  readonly placeholder: { readonly scrollWidth: number; readonly clientWidth: number };
  /** The chord cap's right edge, which is the half of the pill that goes first. */
  readonly chordRight: number;
}

/**
 * Read the window, in one `browser.execute`.
 *
 * One round trip because these numbers only mean something together: a viewport width from
 * one reading and a track from another describe two layouts, and this spec's whole subject is
 * whether they agree.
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
  const shell = document.querySelector('[data-testid="shell"]') as HTMLElement;
  const root = document.querySelector("#root") as HTMLElement;
  const placeholder = document.querySelector(".searchfield span") as HTMLElement;
  const chord = document.querySelector(".searchfield kbd") as HTMLElement;
  return {
    innerWidth: window.innerWidth,
    shell: box('[data-testid="shell"]'),
    shellTrack: getComputedStyle(shell).gridTemplateColumns,
    scrollLeft: {
      body: document.body.scrollLeft,
      documentElement: document.documentElement.scrollLeft,
      root: root.scrollLeft,
    },
    surfaceArea: box('[data-testid="surface-area"]'),
    pill: box(".searchfield"),
    cluster: box(".glow-topbar-right"),
    projectSuffix: box('.glow-topbar-project > .truncate'),
    branch: boxOrNull('[data-testid="git-chip-branch"]'),
    runtime: boxOrNull('[data-testid="default-agent-runtime"]'),
    agentName: boxOrNull('[data-testid="default-agent-name"]'),
    dock: boxOrNull('[data-testid="dock"]'),
    scrubber: (document.querySelector(".glow-timeline-live") as HTMLElement | null)?.textContent ?? "",
    placeholder: { scrollWidth: placeholder.scrollWidth, clientWidth: placeholder.clientWidth },
    chordRight: Math.round(chord.getBoundingClientRect().right * 100) / 100,
  };
}

/** Put the window at a width and read it once it has settled there. */
async function readAt(cssWidth: number): Promise<Reading> {
  await setCssWidth(cssWidth, HEIGHT);
  await settle();
  return await browser.execute(readTheWindow);
}

/**
 * Everything this spec asserts about every window it looks at.
 *
 * A function rather than four copies, because it is applied at two widths, before and after a
 * split, and again once per surface: twenty-eight readings, and a claim written out
 * twenty-eight times is a claim that drifts.
 */
function theShellIsInsideItsWindow(reading: Reading, where: string): void {
  claim(
    reading.shellTrack === `${reading.innerWidth}px`,
    `${where}: the shell's column resolved to ${reading.shellTrack} in a ` +
      `${reading.innerWidth}px window. An implicit or \`1fr\` track carries the bar's ` +
      `min-content as its floor, which is what made this 1619.89px at every width.`,
  );
  claim(
    reading.shell.clientWidth === reading.innerWidth,
    `${where}: the shell's box is ${reading.shell.clientWidth}px in a ` +
      `${reading.innerWidth}px window`,
  );
  claim(
    reading.shell.scrollWidth === reading.shell.clientWidth,
    `${where}: the shell's box is ${reading.shell.clientWidth}px and its scrolling area is ` +
      `${reading.shell.scrollWidth}px, so something inside it is drawn or laid out past the ` +
      `window and can be scrolled to. A surface that overflows has to do it inside its own ` +
      `box.`,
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
      `stop a scroll to it, so this is the shell being wider than the window and something ` +
      `asking to be revealed.`,
  );
}

describe("The shell, in a window it may not be wider than", () => {
  /** The pane this spec opened, so it can close it again. See `after`. */
  let split: string | null = null;

  before(async () => {
    await waitForWorkspace();
    // The terminal surface for the same reason `pinTheWindow` chooses it: Tervin restores
    // the surface it was last on, so a measurement taken without choosing one is a
    // measurement of whatever the profile happened to hold. Not `pinTheWindow` itself,
    // which pins a chrome through the Settings panel as well: the three chromes share one
    // geometry, so which is on cannot move a number here, and pinning one would make this
    // spec fail for a reason about the chrome picker.
    await openTerminalSurface();
    const cleared = await clearNoticeRail();
    if (cleared.length > 0) console.log(`[e2e] dismissed before measuring: ${cleared.join(" | ")}`);
    await focusAPane();
  });

  after(async () => {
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

  it("is exactly as wide as its window, at both widths and with the window split", async () => {
    for (const width of [STANDARD, MINIMUM]) {
      theShellIsInsideItsWindow(await readAt(width), `one pane at ${width}`);
    }

    // A split, and then the keyboard into the right-hand pane, which is the gesture that
    // made the defect visible: focus scrolls the nearest scrollable ancestor to reveal what
    // was focused, and `#root` had 180px of hidden overflow to scroll into.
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

    // By name and by click rather than by ⌘D's own focus move: `tests/e2e/pane.ts` records
    // that this window reaches states where two terminals carry xterm's focus class, and
    // which pane the keyboard lands in is not this spec's claim. What is, is that reaching
    // for it does not move the shell.
    const textarea = await $(`[data-pane="${split}"] .xterm-helper-textarea`);
    await textarea.waitForExist({ timeout: 20_000, timeoutMsg: "the split pane has no terminal" });
    await textarea.click();
    await settle();

    for (const width of [STANDARD, MINIMUM]) {
      theShellIsInsideItsWindow(await readAt(width), `a split, right-hand pane focused, at ${width}`);
    }
  });

  it("still says the palette's own name and shows its chord at the narrowest window", async () => {
    const reading = await readAt(MINIMUM);

    claim(
      reading.placeholder.scrollWidth <= reading.placeholder.clientWidth,
      `at ${MINIMUM} the palette pill's placeholder is ${reading.placeholder.scrollWidth}px ` +
        `of text in ${reading.placeholder.clientWidth}px of box, so it has elided. The pill ` +
        `gives way first and this is where it stops: a field that has elided its own name is ` +
        `a magnifier beside a key cap.`,
    );
    claim(
      reading.chordRight <= reading.pill.right,
      `at ${MINIMUM} the pill's chord cap ends at ${reading.chordRight} and the pill ends at ` +
        `${reading.pill.right}`,
    );
    claim(
      reading.pill.right <= reading.innerWidth,
      `at ${MINIMUM} the pill ends at ${reading.pill.right}, past the window's right edge`,
    );
    // And it has not been painted over: the cluster is the next thing along the bar, and a
    // cluster sized to its own content rather than to its track overflows leftwards across
    // exactly this edge.
    claim(
      reading.pill.right <= reading.cluster.left,
      `at ${MINIMUM} the pill ends at ${reading.pill.right} and the cluster starts at ` +
        `${reading.cluster.left}, so they overlap`,
    );
  });

  it("takes the width out of the pill before it takes any out of the cluster", async () => {
    const cap = constant("shell/TopBar.tsx", "PALETTE_PILL");
    const wide = await readAt(WIDER_THAN_ANYTHING_NEEDS);
    const standard = await readAt(STANDARD);
    const narrow = await readAt(MINIMUM);

    // The cap, at a width where nothing is competing for the room.
    claim(
      wide.pill.width === cap,
      `at ${WIDER_THAN_ANYTHING_NEEDS} the pill is ${wide.pill.width}px and the design caps ` +
        `it at ${cap}`,
    );

    // The pill is what gives way, and it gives way twice before anything else does.
    claim(
      standard.pill.width < wide.pill.width,
      `the pill is ${standard.pill.width}px at ${STANDARD} and ${wide.pill.width}px at ` +
        `${WIDER_THAN_ANYTHING_NEEDS}, so it did not give way at the standard width`,
    );
    claim(
      narrow.pill.width < standard.pill.width,
      `the pill is ${narrow.pill.width}px at ${MINIMUM} and ${standard.pill.width}px at ` +
        `${STANDARD}, so it did not give way at the narrowest width`,
    );
    // Above its floor at 1440, which is what makes the next claim about the cluster mean
    // something: the cluster may only give way once the pill has nothing left to give.
    claim(
      standard.placeholder.scrollWidth <= standard.placeholder.clientWidth,
      `at ${STANDARD} the pill has already elided its own name, so it is at its floor and ` +
        `the cluster is entitled to give way`,
    );

    // And the cluster is whole until then. Its natural width is read at a window wide enough
    // that nothing can be squeezing it, rather than assumed from the numbers in the design.
    claim(
      standard.cluster.width === wide.cluster.width,
      `the cluster is ${standard.cluster.width}px at ${STANDARD} and ${wide.cluster.width}px ` +
        `at ${WIDER_THAN_ANYTHING_NEEDS}, so it gave up labels while the pill still had ` +
        `${standard.pill.width}px to give. The order is the pill first, then the cluster's ` +
        `labels.`,
    );
    claim(
      narrow.cluster.width < wide.cluster.width,
      `the cluster is still ${narrow.cluster.width}px at ${MINIMUM}, where the pill is at its ` +
        `floor: something else in the bar is giving way instead, or the bar is overflowing`,
    );
  });

  it("gives up project text before runtime text and keeps the branch whole from 1440 to 1280", async () => {
    const standard = await readAt(STANDARD);
    const narrow = await readAt(MINIMUM);

    for (const [where, reading] of [[STANDARD, standard], [MINIMUM, narrow]] as const) {
      claim(
        reading.branch !== null && reading.runtime !== null && reading.agentName !== null,
        `at ${where} the fixture must draw a branch and a selected agent; an absent label ` +
          `cannot prove the cluster's order`,
      );
      claim(
        reading.branch!.scrollWidth <= reading.branch!.clientWidth,
        `at ${where} the branch needs ${reading.branch!.scrollWidth}px but has ` +
          `${reading.branch!.clientWidth}px; when the branch has no news this chip is the ` +
          `only place naming it, and it has elided before project and runtime gave up room`,
      );
      claim(
        reading.runtime!.scrollWidth <= reading.runtime!.clientWidth &&
          reading.agentName!.scrollWidth <= reading.agentName!.clientWidth,
        `at ${where} the runtime or display name has elided while the project should ` +
          `be paying this fixture's shortfall`,
      );
      theShellIsInsideItsWindow(reading, `ordered cluster at ${where}`);
    }
    claim(
      standard.projectSuffix.scrollWidth <= standard.projectSuffix.clientWidth,
      `at ${STANDARD} the project is already elided, so this is no longer the fixture ` +
        `whose cluster is whole before the window narrows`,
    );
    claim(
      narrow.projectSuffix.scrollWidth > narrow.projectSuffix.clientWidth &&
        narrow.projectSuffix.width < standard.projectSuffix.width,
      `the project suffix is ${standard.projectSuffix.width}px at ${STANDARD} and ` +
        `${narrow.projectSuffix.width}px at ${MINIMUM}, with ${narrow.projectSuffix.scrollWidth}px ` +
        `of text in ${narrow.projectSuffix.clientWidth}px; project text must give way first`,
    );
    claim(
      narrow.branch!.width === standard.branch!.width &&
        narrow.runtime!.width === standard.runtime!.width &&
        narrow.agentName!.width === standard.agentName!.width,
      `narrowing from ${STANDARD} to ${MINIMUM} changed the branch, runtime or display ` +
        `name width before the project exhausted its suffix`,
    );
  });

  it("keeps the run timeline's playhead layer out of every box outside the track", async () => {
    await openTerminalSurface();
    const reading = await readAt(STANDARD);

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

  it("lays every one of the twelve surfaces out inside the narrowest window", async () => {
    const labels = surfaceLabels();
    await setCssWidth(MINIMUM, HEIGHT);

    // The folded six are drawn only while More is open, and whether it is open is a
    // remembered preference, so it is opened here if it is not rather than assumed.
    await browser.execute(() => {
      const more = document.querySelector<HTMLElement>(".glow-rail-more");
      if (more?.getAttribute("aria-expanded") === "false") more.click();
    });
    await settle();

    const drawn = await $$(".glow-rail-item:not(.glow-rail-more)").length;
    claim(
      drawn === labels.length,
      `the surface rail draws ${drawn} items and App.tsx lists ${labels.length} surfaces`,
    );

    for (let index = 0; index < labels.length; index++) {
      const label = labels[index]!;
      // Through the rail rather than through each surface's chord: the rail is the one
      // rendering that has all twelve, and what is being measured is the surface rather than
      // the keymap. Clicked by name rather than by index, because the rail draws the
      // primary six and then the folded six, which is not the order `SURFACES` holds. A
      // prefix for the reason the read-back below is one.
      await browser.execute((name: string) => {
        [...document.querySelectorAll<HTMLElement>(".glow-rail-item:not(.glow-rail-more)")]
          .find((item) => (item.getAttribute("aria-label") ?? "").startsWith(name))
          ?.click();
      }, label);
      await settle();

      const current = await browser.execute(() => {
        let name = "";
        document.querySelectorAll<HTMLElement>(".glow-rail-item").forEach((item) => {
          if (item.getAttribute("aria-current") === "page") {
            name = item.getAttribute("aria-label") ?? "";
          }
        });
        return name;
      });
      // A prefix, because a surface with something waiting on it carries the count in its
      // accessible name: "Review, 1 changed file".
      claim(
        current.startsWith(label),
        `the rail's item named "${label}" was pressed and the surface that opened ` +
          `is "${current}"`,
      );

      theShellIsInsideItsWindow(await browser.execute(readTheWindow), `${label} at ${MINIMUM}`);
    }
  });
});
