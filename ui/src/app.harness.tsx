/**
 * Mounting the real workspace in jsdom, with nothing behind the IPC boundary.
 *
 * This is the second verification lane, and it is deliberately narrower than the
 * one first sketched for it. "Vite dev server, a browser driver, no Tauri" cannot
 * boot this app: `main.tsx` puts up a full-page failure after eight seconds saying
 * `tauri bridge: MISSING`, and the seventy-odd `invoke` call sites behind it have
 * no browser path. Giving them one would mean shipping a browser mode that draws a
 * workspace with no terminal in it — a capability Tervin does not have, presented
 * as one it does.
 *
 * So the app is mounted here instead, and the backend is simply absent. Nothing is
 * stubbed to make that happen: `@tauri-apps/api` reaches through
 * `window.__TAURI_INTERNALS__`, jsdom has no such thing, and every call rejects on
 * its own. A backend that does not answer is a real state rather than a fake of
 * one, and it is not the thing under test — the claims made through this harness
 * are about keyboard scoping and layout, neither of which crosses IPC. Anything
 * that needs a Block, a Thread or a PTY belongs in the desktop lane under
 * `tests/e2e`, which drives the assembled application.
 */

import { act, render, type RenderResult } from "@testing-library/react";
import App from "./App";
import { vi } from "vitest";
import * as api from "./lib/api";
import { DEFAULT_APPEARANCE, useWorkspace } from "./lib/store";
import { DEFAULT_DISCLOSURE } from "./lib/disclosure";
import { GHOSTTY_OFF } from "./lib/ghostty";

/**
 * One terminal cell, for a document that lays nothing out.
 *
 * xterm measures a cell by putting thirty-two `W`s in a span and reading its
 * `offsetWidth` and `offsetHeight`. jsdom answers 0 to both, and **since xterm.js 6.0.0
 * a zero-sized cell is a terminal that cannot scroll at all**: every scroll now goes
 * through the viewport's scrollable element, which multiplies a line count by the cell
 * height before it moves anything, so `scrollLines`, `scrollToLine` and Shift-PageUp
 * alike become silent no-ops. Under 5.5 the keyboard and API paths reached the buffer
 * directly and no measurement was involved, which is why this gap is new rather than
 * newly noticed.
 *
 * 8 by 15 is the advance and line box of the shipped mono stack at the appearance
 * default. The width is `App.tsx`'s own `CELL_W_PER_FONT_PX` reading rounded to the
 * integer `offsetWidth` returns; the height is the one number here nobody has measured,
 * and nothing asserts on it. What the tests need of the pair is only that it is positive
 * and stable, because a distance in lines is `Math.round(scrollTop / cell)` and that is
 * exact for any positive height.
 *
 * Scoped to the element xterm measures with. Everything else keeps jsdom's 0, which is
 * the honest answer for a document with no layout.
 */
export function installMeasuredCell(): void {
  const CELL_W = 8;
  const CELL_H = 15;
  Object.defineProperty(HTMLElement.prototype, "offsetWidth", {
    configurable: true,
    get(this: HTMLElement) {
      if (!this.classList?.contains("xterm-char-measure-element")) return 0;
      // Per character: xterm divides by the length of the string it put there.
      return CELL_W * (this.textContent?.length || 1);
    },
  });
  Object.defineProperty(HTMLElement.prototype, "offsetHeight", {
    configurable: true,
    get(this: HTMLElement) {
      return this.classList?.contains("xterm-char-measure-element") ? CELL_H : 0;
    },
  });
}

/**
 * The five things standing between jsdom and a mounted workspace.
 *
 * Every one of them is about the environment rather than about Tervin: two APIs jsdom
 * does not implement, one measurement it cannot take, and two choices, renderer and
 * platform, that the product already makes for itself and that jsdom would otherwise
 * decide wrongly. Nothing here changes what the app does, only what it is running inside.
 */
export function installBrowserGaps(): void {
  installMeasuredCell();

  // `TerminalPane` observes its own box, because a pane also changes size when a
  // sibling moves. jsdom implements no ResizeObserver at all, and constructing one
  // throws inside the effect. It never fires here — nothing lays out — so the pane
  // comes up through the frame-callback path instead, which is the intended one.
  (globalThis as unknown as { ResizeObserver: unknown }).ResizeObserver = class {
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  };

  // CodeMirror measures text in a frame callback, so without this the throw lands in whichever test is running.
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;

  // xterm's CoreBrowserService watches the device pixel ratio through a media
  // query and registers with the deprecated `addListener`. jsdom has no
  // `matchMedia` whatsoever, so this is the whole of it rather than a patch.
  (window as unknown as { matchMedia: unknown }).matchMedia = (media: string) => ({
    media,
    matches: false,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  });

  // jsdom has no GPU and no 2D canvas, so `webgl` and `canvas` both fail on
  // construction. `dom` is not a test-only mode: it is the renderer Tervin ships as the
  // last step of its own fallback ladder, and this is the exact key Settings →
  // Appearance → "Terminal renderer" writes when a renderer is pinned there. Pinning it
  // here runs a path the product has rather than inventing one for the test.
  localStorage.setItem("tervin.renderer.force", "dom");

  // The first-run page, as closed on an earlier launch. A window that opened on it would
  // hold the keyboard in every test that mounts `App`; `welcome.dom.test.tsx` clears it.
  localStorage.setItem("tervin.welcomed", "1");

  // `matchesChord` branches on the platform, and jsdom reports an empty
  // `navigator.platform` — the branch where the primary modifier is Control.
  // macOS is the only platform Tervin claims, so the tests are written in ⌘ and
  // the platform is pinned to match; otherwise they would exercise a chord
  // resolution that no shipped build performs.
  Object.defineProperty(window.navigator, "platform", {
    value: "MacIntel",
    configurable: true,
  });
}

/**
 * A known starting state.
 *
 * Zustand's store is module state, so it outlives a `cleanup()` and one test's
 * leftovers would otherwise decide what the next one mounts into — `App` skips
 * both session restore and its first pane when tabs already exist.
 */
export function resetWorkspace(): void {
  useWorkspace.setState({
    // Terminal, which is also the shipped default and is written here anyway: the well
    // is what most of these tests mount to look at, and a harness that followed the
    // default would move a hundred tests the day the default moved, as it did when a
    // launch opened on Board.
    surface: "terminal",
    // The views inside Board and History, and the sidebar's width: each is store state a
    // test can move, and the next test would otherwise open where the last one left it.
    boardView: "tasks",
    historyView: "commands",
    reviewView: "changes",
    reviewAt: { root: null, path: null },
    wantedRun: null,
    // The Graph surface's view and the code maps read on it (spec 053 T009): a map left by
    // one test would be drawn in the next, under a root that test never read.
    graphView: "agents",
    codeMaps: {},
    codeMapShown: null,
    railExpanded: true,
    // The Terminal's two side columns, closed as the product opens them (spec 048, T054).
    threadsColumnOpen: false,
    agentsPanelPinned: false,
    agentsPanelForceClosed: false,
    graphDockOpen: false,
    handoffWindow: null,
    sessionUnread: false,
    tabs: [],
    panes: {},
    activeTabId: null,
    spaces: [],
    fronts: {},
    pendingClose: null,
    blocks: [],
    // The diagnostics dock's cache. Left behind by one test it would draw rows in the
    // next one's dock, from a Block that test never listed — and the cache is keyed by
    // Block id, so a fixture reusing an id would be served the previous test's answer.
    blockDiagnostics: {},
    runningBlocks: {},
    finishedBlocks: {},
    clipboardRequests: [],
    clipboardAllowedHosts: [],
    clipboardReads: [],
    clipboardReadHosts: [],
    // An override left behind by one test would decide which chords the next one
    // resolves, and it would do it from a file the next test never mentions.
    keybindings: {},
    // The user-authored list, for the same reason as the overrides above it.
    customKeybindings: [],
    // A prefix left pending would hand the next test's first keystroke to the
    // sequence machinery instead of the keymap, and it would do it from a chord that
    // test never pressed.
    pendingKeyPrefix: null,
    // A recording left open swallows every key `App` would otherwise resolve, so one
    // escaping a test would make the next test's chords do nothing at all.
    recordingBinding: null,
    threads: {},
    activeThreadId: null,
    // Background work left behind by one test would draw a group in the next one's
    // Deck and a slot in its rail, from a host neither test spoke to.
    tasks: [],
    appearance: DEFAULT_APPEARANCE,
    ghostty: GHOSTTY_OFF,
    // A level left behind by one test would name itself in the next one's status rail,
    // from a settings row that test never wrote.
    disclosure: DEFAULT_DISCLOSURE,
    // An observation left behind by one test would decide which half of a theme pair
    // the next one paints with, from a system setting the next test never mentions.
    systemAppearance: null,
    agents: null,
    notices: [],
    // Every mount here raises one, because no Thread feed can subscribe with no backend, and
    // it outlives the test that raised it by five seconds (#419).
    toasts: [],
    // A dismissal left behind by one test would suppress the notice the next one is
    // asserting, and it would do it silently — the rail simply never draws the line.
    dismissedNotices: [],
    // The Debug surface's feed, and the badge counting what arrived while it was not on
    // screen. A line left behind by one test would be a row in the next one's log and a
    // count in its top bar, from an event that test never sent.
    logLines: [],
    // Reset with the feed, because it is the clock the well counts arrivals against: a
    // count carried over would make the first draw of the next test's log see thousands
    // of lines arrive at once.
    logAppended: 0,
    unseenLogErrors: 0,
    // When each trigger last matched. A time left behind by one test would be drawn on
    // the next one's trigger row, for a match that test never sent — and the row's whole
    // claim is that the time is one this window saw.
    triggerFires: {},
    pendingApprovals: [],
    // The last answer given, which `steprunner`'s `watchApprovals` port hands to a new
    // subscriber before anything else. Left behind by one test it is the first thing the
    // next one's run hears, from a decision nobody in that test took — and now that the
    // notification banner writes this field too, a test that never mounted a sheet can
    // still leave one here.
    lastApprovalAnswer: null,
    // A request one test moved into the inspector would keep the next test's approval
    // sheet off the screen, and the sheet's absence is exactly what several of them
    // assert about.
    deferredApprovalId: null,
    // Zone 4, and the subject it is frozen on. Left open by one test it would be a
    // column beside the next one's surface, and a pin would decide which Thread that
    // test's inspector was about from a store the test never mentions.
    inspectorOpen: false,
    // The layout's half of the same question. `App` recomputes it at mount, so this
    // only matters for a test that sets store state without mounting — but left over
    // from a narrow test it would make the next one's `⌘B` refuse for a window width
    // that test never mentions.
    inspectorForceClosed: false,
    inspectorPin: null,
    reviewFile: null,
    paletteOpen: false,
    searchOpen: false,
    universalSearchOpen: false,
    connectionsOpen: false,
    savedCommandsOpen: false,
    savedPromptsOpen: false,
    webPageOpen: false,
    keptSignIns: null,
    hostText: null,
    // A listing left behind by one test would describe the next test's project, and
    // the panel it opens into is the one that says what a repository may do.
    workspaceDir: null,
    workspaceDirOpen: false,
    // The two panels that reach a prompt with a committed command line. Left open by one
    // test they would hold the keyboard through the next one, and a focus left behind
    // would open the next test's panel on a file that test never named.
    workflowsOpen: false,
    workflowFocus: null,
    notebooksOpen: false,
    notebookFocus: null,
    commandHistoryOpen: false,
    describeCommandOpen: false,
    commandFile: null,
    tabTemplate: null,
    settingsPage: null,
    directoryJumpOpen: false,
    pasteHistoryOpen: false,
    // The file viewer, the one overlay this list did not close. It draws a modal
    // dialog, so one left open by a test is a second dialog over the next test's own,
    // which the sweeps that only count `.overlay-surface` cards never noticed, and
    // which `tab_does_not_walk_out_of_directory_jump` found the moment a test asked
    // how many dialogs were on screen at once.
    markdownFile: null,
    completionMenu: null,
    referenceOpen: false,
    welcomeOpen: false,
    profileMenuOpen: false,
    // Startup's own flag, and it is reset here for the same reason as everything above:
    // a test that mounted `App` and let it finish bootstrapping would otherwise leave the
    // next one — which sets store state by hand and never mounts — free to write a
    // session it never opened.
    bootstrapped: false,
    gitStatus: null,
    environment: undefined,
    listColumnWidth: 320,
  });
}

/**
 * The window width the app opens at.
 *
 * `App` reads `window.innerWidth` once for its initial state and then listens for
 * `resize`, so a width has to be in place before the first render to test the
 * first of those and be changed through a real event to test the second.
 */
export function setWindowWidth(width: number): void {
  Object.defineProperty(window, "innerWidth", { value: width, configurable: true });
}

/**
 * The style sheets a torn-down terminal leaves behind in `document.styleSheets`.
 *
 * xterm's DOM renderer — the one `installBrowserGaps` pins above, and the one Tervin's
 * own fallback ladder ends at — writes two `<style>` elements into `.xterm-screen`: one
 * rule for the cell box, and **790 for the 256-colour palette**. `Terminal.dispose()`
 * and `cleanup()` between them take that DOM out of the document, and jsdom does not
 * notice: the sheets stay in `document.styleSheets` with an `ownerNode` that is no
 * longer connected. jsdom's own rule for a disconnected `<style>` is that it declares
 * nothing — `HTMLStyleElement-impl._updateAStyleBlock` returns before building a sheet
 * when `isConnected` is false — so this restores a semantic jsdom already has rather
 * than inventing one for the tests.
 *
 * It costs nothing in a browser and it is not free here. `getComputedStyle` in jsdom
 * cascades over every rule of every sheet in that list, per element, and
 * `queryAllByRole` calls it on each candidate and on each of its ancestors. So the
 * price of a lookup grows with how many times the file has already mounted, which is
 * the one thing a test cannot see about itself: measured on
 * `accessibility.dom.test.tsx`, the character-picker walk sat at 45 sheets and ~17,600
 * rules, 96% of them belonging to terminals disposed several tests earlier, and paid
 * 3.1 seconds where the same walk over one live terminal pays 0.8.
 *
 * Emptying the element is what drops the sheet, and the indirection is jsdom's: setting
 * text re-runs "update a style block", which removes the old sheet and then returns
 * without building a replacement because the element is not connected. `remove()`
 * cannot do it — there is no parent left to be removed from.
 */
function releaseSheetsOfTornDownTerminals(): void {
  for (const sheet of [...document.styleSheets]) {
    const owner = sheet.ownerNode;
    if (owner instanceof HTMLStyleElement && !owner.isConnected) owner.textContent = "";
  }
}

/** `api.textSearch` over a project whose files hold none of it: Search everywhere always asks. */
export const noTextMatches: typeof api.textSearch = () => ({
  done: Promise.resolve({
    files: 0,
    matches: 0,
    stopped: null,
    too_large: 0,
    not_text: 0,
    unreadable: 0,
    long_lines: 0,
    cut_files: 0,
    too_deep: 0,
  }),
  stop: () => {},
});

/**
 * Mount `App` and wait for startup to finish.
 *
 * The startup effect awaits a run of backend calls, every one of which rejects here.
 * They are each caught inside the store, and the observable end of the sequence is a
 * tab existing — either a restored one or the fresh one `ensureFirstPane` opens.
 * Polled rather than slept against, so a slower machine does not turn into a flaky
 * suite.
 */
export async function mountApp(): Promise<RenderResult> {
  // Before the render rather than after the teardown, because this is the single door
  // every mounting test goes through and there is no teardown hook here to hang it on.
  // A test sweeping its own workspace is then cascading over that workspace's sheets
  // and no others, whether it is the first mount in the file or the sixtieth.
  releaseSheetsOfTornDownTerminals();
  // No host here has a saved session, and a read that fails is tried again and then said. A test
  // about that read has its own.
  if (!vi.isMockFunction(api.workspaceLoad)) {
    const load = api.workspaceLoad;
    vi.spyOn(api, "workspaceLoad").mockImplementation((id) => load(id).catch(() => null));
  }
  const view = render(<App />);
  await act(async () => {
    // A 50ms ceiling, which is two orders of magnitude more than the handful of
    // microtask ticks a chain of rejected promises actually costs. It is a deadline
    // rather than an expected duration, and passing it is not silent: the test then
    // fails on a workspace with nothing in it, naming what is missing.
    for (let i = 0; i < 50 && useWorkspace.getState().tabs.length === 0; i++) {
      await new Promise((resolve) => setTimeout(resolve, 1));
    }
  });
  return view;
}

/**
 * Send a key the way the window handler sees one.
 *
 * Dispatched on an element rather than on `window`, because the handler decides
 * its context from `event.target` — a key aimed at `window` is inside no pane and
 * would resolve globally whatever is on screen.
 *
 * What comes back is whether the keystroke *reached the element it was aimed at*,
 * which is the invariant's own language: an unhandled key reaches the program in
 * the pane. It is read from a listener on the target itself, so it is measured
 * after `App`'s capture-phase handler has run and before anything the component
 * does with the event. `defaultPrevented` is not used for this: `App` handles a key
 * by calling `preventDefault` and `stopPropagation` together, so a consumed key
 * never arrives — while a key it declines can still be marked handled afterwards by
 * xterm or by the composer, which is the correct outcome and would read as
 * "consumed" if the flag alone were believed.
 */
export function pressKey(
  target: Element,
  key: string,
  // Command, Shift, Option and Control. Control is the one the terminal's own keys are
  // made of — Ctrl-A, Ctrl-E, Ctrl-K, Ctrl-W are readline, not Tervin — so a claim
  // about which keys the terminal keeps cannot be made without it, and `matchesChord`
  // treats it as a modifier of its own on macOS rather than as the primary one.
  // `repeat` is not a modifier but belongs with them: it is the other thing the
  // browser says about *how* a key was pressed rather than about which one. The OS
  // sets it on every keydown a held key produces after its repeat delay, and a
  // handler that reads a held key as a second press is a real defect — a pending
  // chord prefix used to be spent on one.
  mods: {
    meta?: boolean;
    shift?: boolean;
    alt?: boolean;
    ctrl?: boolean;
    repeat?: boolean;
  } = {},
): { reachedTarget: boolean } {
  const event = new KeyboardEvent("keydown", {
    key,
    // `matchesChord` falls back to `code` for layouts where the printed
    // character differs from the physical key, so a realistic one is supplied.
    code: /^[a-z]$/.test(key) ? `Key${key.toUpperCase()}` : key,
    metaKey: mods.meta ?? false,
    shiftKey: mods.shift ?? false,
    altKey: mods.alt ?? false,
    ctrlKey: mods.ctrl ?? false,
    repeat: mods.repeat ?? false,
    bubbles: true,
    cancelable: true,
  });

  let reachedTarget = false;
  const observe = () => {
    reachedTarget = true;
  };
  target.addEventListener("keydown", observe);
  act(() => {
    target.dispatchEvent(event);
  });
  target.removeEventListener("keydown", observe);

  return { reachedTarget };
}
