/**
 * Spec 051 in the real window: a new pane opens where its shell was, focus and resize by
 * direction reach real shells, and no arrangement ends one.
 *
 * jsdom holds the rest of the spec (`app.panecwd.dom.test.tsx`, `app.panekeys.dom.test.tsx`,
 * `app.arrange.dom.test.tsx`), and each of those stops at the PTY boundary on purpose. What
 * they cannot hold is the process on the other side of it: a `pty_spawn` asked for a
 * directory is not a zsh standing in it, a flex share is not a terminal told its new size
 * (jsdom never fires the `ResizeObserver` that refits), and the same backend id is not the
 * same process. Each of those three is read back from a real zsh, through the Block it made:
 * `pwd`, `tput cols` and `echo $$`.
 *
 * Each scenario was seen failing against a build with its mechanism taken out, then
 * restored (2026-11-16): `newPaneCwd` falling back to the project root, `ptyResize` removed
 * from the terminal's `onResize`, and `markReshape` taken out of `arrangeTab`.
 *
 * ## The chords are DOM events, not key presses
 *
 * `browser.keys` cannot send these chords at all. The WebDriver plugin builds an arrow key's
 * `KeyboardEvent` with no modifier flags (`tauri-plugin-wdio-webdriver-1.3.0`,
 * `src/platform/executor.rs:1187-1237`), so ⌥⌘← sent through it arrives as a bare ←, which
 * the window rightly hands to the pane. So `press` builds the event WebKit would, from the
 * chord `DEFAULT_BINDINGS` holds, and dispatches it at the focused element, as
 * `resize.e2e.ts` does with pointer events. Everything from the window's capture listener on
 * is real: the keymap, the store, the layout, the refit, the PTY.
 *
 * **What that is not is a key a person pressed.** The event never passes through macOS, an
 * input source, AppKit's menu or WKWebView's own key handling, so nothing in this file can
 * say whether one of them takes a chord before the page sees it. That is T002's question,
 * and this harness cannot answer it in either direction.
 *
 * The last scenario is T042's: a layout committed to a scratch repository's `.tervin/`, opened
 * through its review, naming a program, arguments, an environment with an inert sentinel, a
 * command ending in Ctrl-O and directories that are a subdirectory, a link out of the
 * repository and a deleted one. What it reads back from real zsh is that nothing the file
 * named ran, before Return or after it, that no variable of its reached a shell, and that
 * each shell stands where the review said.
 *
 * **Not exercised: a remote pane.** A split from a pane on another machine opens in the
 * project root (`a_remote_panes_split_opens_in_the_project_root` holds it in jsdom); doing
 * it here needs an SSH session in the window, and `session-manager`'s sshd fixture is a Rust
 * test fixture this harness does not start.
 *
 * Local only: the throwaway profile, temporary directories this spec removes, no network.
 * Every tab it opens it closes, because the window is shared with every other spec.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Key } from "webdriverio";
import { DEFAULT_BINDINGS, parseChord } from "../../ui/src/lib/keymap";
import { ARRANGE_PRESETS, type ArrangePreset } from "../../ui/src/lib/panes";
import { profileIdFor } from "./agents";
import { ipc, waitForWorkspace } from "./ipc";
import {
  blockOutput,
  blocksMatching,
  openScratchPane,
  openTerminalSurface,
  paneIds,
  runInNamedPane,
  waitForBlock,
} from "./pane";
import { clearNoticeRail, settle } from "./visual";

/** The ACP fixture agent, which answers a prompt in words unless it starts with `run `. */
const ACP_AGENT = path.join(path.dirname(fileURLToPath(import.meta.url)), "fixtures", "acp-agent.py");

/** A `python3` that runs the fixture's imports, or null: `permission-gate.e2e.ts`'s rule. */
function usablePython(): string | null {
  const dirs = (process.env.PATH ?? "").split(path.delimiter).filter(Boolean);
  for (const candidate of ["/usr/bin/python3", ...dirs.map((d) => path.join(d, "python3"))]) {
    try {
      execFileSync(candidate, ["-c", "import json, shlex, sys"], { stdio: "ignore" });
      return candidate;
    } catch {
      // Absent, or the macOS stub with nothing behind it.
    }
  }
  return null;
}

/** Unique per run, so a Block this spec waits for cannot be one an earlier run left. */
const RUN = Date.now().toString(36);

/**
 * How many times the resize chord is pressed. Each moves a divider `RESIZE_STEP` (2%) of its
 * split, so five is a tenth of the split: tens of pixels, several columns at any font size
 * this suite runs, which no rounding in the fit can swallow.
 */
const RESIZE_PRESSES = 5;

/** Thrown rather than expected, so mocha prints the sentence and not two bare values. */
function claim(held: boolean, why: string): void {
  if (!held) throw new Error(why);
}

/** `KeyboardEvent.code` for a chord's key, as `parseChord` normalises it. */
function codeFor(key: string): string {
  if (/^[a-z]$/.test(key)) return `Key${key.toUpperCase()}`;
  if (/^[0-9]$/.test(key)) return `Digit${key}`;
  const named: Record<string, string> = {
    arrowleft: "ArrowLeft",
    arrowright: "ArrowRight",
    arrowup: "ArrowUp",
    arrowdown: "ArrowDown",
    "=": "Equal",
    "[": "BracketLeft",
    "]": "BracketRight",
  };
  const code = named[key];
  if (!code) throw new Error(`press() knows no physical key for \`${key}\`; add it to codeFor`);
  return code;
}

/** What `event.key` reads under Shift on the U.S. and ABC layouts this machine has. */
const SHIFTED: Record<string, string> = { "[": "{", "]": "}", "=": "+" };

/**
 * Dispatch an action's default chord at the focused element, and answer whether the window
 * consumed it. False means it would have reached the program in the pane.
 */
async function press(actionId: string): Promise<boolean> {
  const binding = DEFAULT_BINDINGS.find((b) => b.id === actionId);
  const chord = binding ? parseChord(binding.keys) : null;
  if (!binding || !chord) throw new Error(`\`${actionId}\` has no single default chord`);
  const code = codeFor(chord.key);
  const key = code.startsWith("Arrow")
    ? code
    : chord.shift
      ? (SHIFTED[chord.key] ?? chord.key.toUpperCase())
      : chord.key;
  return await browser.execute(
    (init: KeyboardEventInit) => {
      const target = document.activeElement ?? document.body;
      const event = new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true });
      return !target.dispatchEvent(event);
    },
    { key, code, metaKey: chord.mod, ctrlKey: chord.ctrl, altKey: chord.alt, shiftKey: chord.shift },
  );
}

/** `press`, where the chord not being consumed is itself the failure. */
async function pressHandled(actionId: string): Promise<void> {
  const keys = DEFAULT_BINDINGS.find((b) => b.id === actionId)?.keys;
  claim(await press(actionId), `${actionId} (${keys}) was not consumed, so it reached the pane`);
}

/** The pane carrying the focus line in the tab on screen. */
async function focusedPaneId(): Promise<string | null> {
  return await browser.execute(
    () => document.querySelector("[data-pane][data-focused]")?.getAttribute("data-pane") ?? null,
  );
}

/**
 * The pane holding the document's focused element: where a keystroke lands.
 *
 * Not xterm's `.xterm.focus` class. The first run of this file found that class on two panes
 * at once after a directional focus, while `document.activeElement` named exactly one: the
 * class is taken off on a `blur` this window does not always deliver, and `pane.ts`'s
 * `openScratchPane` documents the same two-at-once state from the other side.
 */
async function keyboardPane(): Promise<string | null> {
  return await browser.execute(
    () => document.activeElement?.closest("[data-pane]")?.getAttribute("data-pane") ?? null,
  );
}

/** Whether a pane is drawn, which a pane in a tab that is not in front is not. */
async function shown(paneId: string): Promise<boolean> {
  return await browser.execute(
    (id: string) => (document.querySelector(`[data-pane="${id}"]`)?.getClientRects().length ?? 0) > 0,
    paneId,
  );
}

/** Bring a pane's tab forward, by the tab chords, and put the keyboard in the pane. */
async function giveKeyboardTo(paneId: string): Promise<void> {
  for (let step = 0; step < MAX_TABS && !(await shown(paneId)); step++) {
    await pressHandled("tab.prev");
  }
  claim(await shown(paneId), `pane ${paneId} is in no tab ⇧⌘[ reaches`);
  // A hand's press is two things here, and the harness has to make each. A WebDriver click
  // is `el.click()` and `el.focus()` with no `mousedown` (the plugin's `click_element`), and
  // the focus line follows a `mousedown` on the pane (`TerminalPane`'s `onMouseDown={onFocus}`):
  // the first run of this file clicked the textarea and the focus line stayed where it was.
  // So the `mousedown` is dispatched on the header, where xterm starts no selection, and the
  // textarea is then clicked for the keyboard, which typing into another pane had moved
  // without the window being told (`typeInNamedPane` focuses the textarea it types into).
  await browser.execute((id: string) => {
    const head = document.querySelector(`[data-pane="${id}"] [data-testid="pane-head"]`);
    for (const type of ["mousedown", "mouseup"]) {
      head?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }));
    }
  }, paneId);
  await $(`[data-pane="${paneId}"] .xterm-helper-textarea`).click();
  await browser
    .waitUntil(async () => (await focusedPaneId()) === paneId && (await keyboardPane()) === paneId, {
      timeout: 10_000,
    })
    .catch(async () => {
      throw new Error(
        `a press on pane ${paneId}'s header left the focus line on ${await focusedPaneId()} ` +
          `and the keyboard in ${await keyboardPane()}`,
      );
    });
}

/**
 * How many tabs `giveKeyboardTo` and `closeTabsHolding` will step through looking for one.
 * Twelve, the bound `keepOnlyOnePane` puts on panes: no spec in this suite opens more, and
 * a runaway loop ends in a sentence rather than a timeout.
 */
const MAX_TABS = 12;

/** The pane `open` makes, waited for by id. */
async function openBy(open: () => Promise<unknown>, what: string): Promise<string> {
  const before = await paneIds();
  await open();
  let after = before;
  await browser.waitUntil(
    async () => {
      after = await paneIds();
      return after.length === before.length + 1;
    },
    { timeout: 20_000, timeoutMsg: `${what} opened no pane` },
  );
  return after.find((id) => !before.includes(id))!;
}

/** The pane header's tooltip: the directory on its first line, then what the pane sees. */
async function whereTitle(paneId: string): Promise<string> {
  return await browser.execute(
    (id: string) =>
      document
        .querySelector(`[data-pane="${id}"] [data-testid="pane-head-where"]`)
        ?.getAttribute("title") ?? "",
    paneId,
  );
}

/**
 * Wait until a pane's shell has its hook loaded, which is a prompt waiting.
 *
 * Typed before then, the bytes have no backend to go to and are dropped, and the scenario
 * would wait for a Block about a line nobody received.
 */
async function waitForShell(paneId: string): Promise<void> {
  await browser.waitUntil(async () => (await whereTitle(paneId)).includes("shell integration on"), {
    timeout: 30_000,
    timeoutMsg: `pane ${paneId} never said its shell integration was on`,
  });
}

/**
 * Run `command` in a pane and answer with what it printed.
 *
 * Tagged with `:` and not a comment, because interactive zsh does not take `#` as one by
 * default: the tag is what makes the Block this pane's and this run's.
 */
async function run(paneId: string, tag: string, command: string): Promise<string> {
  const line = `: ${RUN}-${tag}; ${command}`;
  await runInNamedPane(paneId, line);
  const lines = (await blockOutput((await waitForBlock(line)).id)).split(/\r?\n/).map((l) => l.trim());
  // Every Block this file read on 2026-11-16 ended in a line holding `%` and nothing else,
  // which reads as zsh's PROMPT_SP mark with its escapes removed; why it lands inside the
  // Block was not looked into. It is not the command's, so it is dropped here, and written
  // down because a Block claiming it was printed is a finding of its own.
  while (lines.length > 0 && (lines.at(-1) === "" || lines.at(-1) === "%")) lines.pop();
  return lines.join("\n");
}

/** A pane's own `$$`. */
async function shellPid(paneId: string, tag: string): Promise<number> {
  const out = await run(paneId, tag, "echo $$");
  claim(/^\d+$/.test(out), `\`echo $$\` in pane ${paneId} printed "${out}"`);
  return Number(out);
}

/** What `tput cols` says in a pane: the width the PTY was last told. */
async function tputCols(paneId: string, tag: string): Promise<number> {
  const out = await run(paneId, tag, "tput cols");
  claim(/^\d+$/.test(out), `\`tput cols\` in pane ${paneId} printed "${out}"`);
  return Number(out);
}

/** The text of every row the palette shows, in order. */
async function paletteRows(): Promise<string[]> {
  return await browser.execute(() =>
    Array.from(document.querySelectorAll('[data-testid="palette-result"]')).map(
      (el) => el.textContent ?? "",
    ),
  );
}

/** Run a palette row by its words, after checking it is the row Return will run. */
async function runPaletteRow(label: string): Promise<void> {
  await pressHandled("palette.open.previous");
  const input = await $('[data-testid="palette-input"]');
  await input.waitForDisplayed({ timeoutMsg: "⌘P did not open the command palette" });
  await input.setValue(label);
  let rows: string[] = [];
  await browser
    .waitUntil(
      async () => {
        rows = await paletteRows();
        return rows[0]?.includes(label) ?? false;
      },
      { timeout: 10_000 },
    )
    .catch(() => {
      throw new Error(`the palette's first row is not "${label}": ${JSON.stringify(rows.slice(0, 3))}`);
    });
  await browser.keys([Key.Enter]);
  await input.waitForDisplayed({ reverse: true, timeoutMsg: `"${label}" left the palette open` });
}

/** Panes' boxes, as the page lays them out. */
interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

async function boxes(ids: string[]): Promise<Record<string, Box>> {
  return await browser.execute((wanted: string[]) => {
    const out: Record<string, { left: number; top: number; width: number; height: number }> = {};
    for (const id of wanted) {
      const r = document.querySelector(`[data-pane="${id}"]`)?.getBoundingClientRect();
      if (r && r.width > 0) {
        out[id] = {
          left: Math.round(r.left),
          top: Math.round(r.top),
          width: Math.round(r.width),
          height: Math.round(r.height),
        };
      }
    }
    return out;
  }, ids);
}

/**
 * Carry a pane by its header to a point and let go, answering which zone was drawn there.
 *
 * Pointer events built in the page, as `resize.e2e.ts` builds them for the divider and as
 * `press` builds a chord, because the WebDriver plugin's pointer actions are `mousedown`,
 * `mousemove` and `mouseup` dispatched at `elementFromPoint` (`executor.rs:1390-1430`) and no
 * `PointerEvent` at all, so they cannot start a pointer-event gesture; the scenario below
 * shows that. The press goes to the header's empty stretch, its flex spacer, where a hand
 * picking the pane up would put it; the moves and the release go to whatever is under the
 * point, as a real pointer's would, and bubble to `window`, where the gesture listens.
 */
async function carry(paneId: string, x: number, y: number): Promise<string> {
  return await browser.execute(
    (id: string, toX: number, toY: number) => {
      const spacer = document.querySelector(`[data-pane="${id}"] [data-testid="pane-head"] > .flex-1`);
      if (!spacer) throw new Error(`pane ${id}'s header has no empty stretch to press`);
      const from = spacer.getBoundingClientRect();
      const fire = (type: string, target: EventTarget, cx: number, cy: number) =>
        target.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            clientX: cx,
            clientY: cy,
            pointerId: 1,
            pointerType: "mouse",
            isPrimary: true,
            button: 0,
            buttons: type === "pointerup" ? 0 : 1,
          }),
        );
      const at = (cx: number, cy: number) => document.elementFromPoint(cx, cy) ?? window;
      const startX = from.left + from.width / 2;
      const startY = from.top + from.height / 2;
      fire("pointerdown", spacer, startX, startY);
      // Two moves: the first crosses the threshold, the second is where the drop is aimed.
      fire("pointermove", at(startX + 20, startY + 20), startX + 20, startY + 20);
      fire("pointermove", at(toX, toY), toX, toY);
      const zone = document.querySelector<HTMLElement>('[data-testid="pane-drop-zone"]');
      const drawn = zone && !zone.hidden ? (zone.dataset.zone ?? "?") : "none";
      fire("pointerup", at(toX, toY), toX, toY);
      return drawn;
    },
    paneId,
    x,
    y,
  );
}

/** A point inside one of a pane's five zones, a tenth of the way in from that edge. */
function zonePoint(box: Box, edge: "left" | "right" | "top" | "bottom" | "centre") {
  const x = { left: 0.1, right: 0.9, top: 0.5, bottom: 0.5, centre: 0.5 }[edge];
  const y = { left: 0.5, right: 0.5, top: 0.1, bottom: 0.9, centre: 0.5 }[edge];
  return { x: box.left + box.width * x, y: box.top + box.height * y };
}

/** How many different positions, two pixels counting as one: a divider is not a column. */
function distinct(values: number[]): number {
  const sorted = [...values].sort((x, y) => x - y);
  return sorted.filter((v, i) => i === 0 || v - sorted[i - 1]! > 2).length;
}

/** Each preset's shape for four panes, as columns and rows of top-left corners. */
const SHAPE: Record<ArrangePreset, { columns: number; rows: number }> = {
  "side-by-side": { columns: 4, rows: 1 },
  stacked: { columns: 1, rows: 4 },
  grid: { columns: 2, rows: 2 },
  // The focused pane on the left half, three stacked on the right: its top is the first's.
  "main-and-stack": { columns: 2, rows: 3 },
  columns: { columns: 4, rows: 1 },
};

/**
 * What Find in terminal says about `text` in one pane.
 *
 * A finished command's rows leave the grid for the pane's card at the next prompt (spec 049,
 * `ui/src/terminal/history.ts`), so a line printed before the arrangement is found as `in 1
 * command` and never `on screen`: the first run of this file asked for the grid and got the
 * card four times. The cards are the pane's own, read from its terminal at each prompt and
 * kept per pane in the window, so a pane whose terminal had been built again would answer
 * `no match`.
 */
async function findInPane(paneId: string, text: string): Promise<string> {
  await giveKeyboardTo(paneId);
  await pressHandled("search.open");
  const input = await $('input[aria-label="Find in terminal"]');
  await input.waitForDisplayed({ timeoutMsg: "⌘F did not open Find in terminal" });
  const status = async () => (await $('[role="search"] [role="status"]').getText()).trim();
  let said = "";
  await input.setValue(text);
  await browser
    .waitUntil(
      async () => {
        said = await status();
        if (said !== "" && said !== "no match") return true;
        // The search addon is its own chunk and a query that beats it reads as no match
        // and is not searched again, so the query is typed again until it is answered.
        await input.setValue(text);
        return false;
      },
      { timeout: 15_000, interval: 750 },
    )
    .catch(() => undefined);
  await $('button[aria-label="Close find in terminal"]').click();
  await $('[role="search"]').waitForExist({ reverse: true, timeoutMsg: "Find in terminal stayed open" });
  return said;
}

/** Close every tab holding one of these panes. */
async function closeTabsHolding(ids: string[]): Promise<void> {
  for (let attempt = 0; attempt < MAX_TABS; attempt++) {
    const target = (await paneIds()).find((id) => ids.includes(id));
    if (target === undefined) return;
    for (let step = 0; step < MAX_TABS && !(await shown(target)); step++) {
      await pressHandled("tab.next");
    }
    await pressHandled("tab.close");
    await browser.waitUntil(async () => !(await paneIds()).includes(target), {
      timeout: 20_000,
      timeoutMsg: `⇧⌘W did not close the tab holding pane ${target}`,
    });
  }
  throw new Error(`more than ${MAX_TABS} tabs held this spec's panes`);
}

describe("Pane layouts in the real window (spec 051)", () => {
  /** A temporary directory, a git repository in it, and `a/b/c` inside that. */
  let scratch = "";
  let deep = "";
  /** Every pane this spec opened, so `after` can close their tabs. */
  const opened: string[] = [];

  before(async () => {
    await waitForWorkspace();
    await openTerminalSurface();
    const cleared = await clearNoticeRail();
    if (cleared.length > 0) console.log(`[e2e] dismissed before layouts: ${cleared.join(" | ")}`);
    // Resolved, because `/var` is a link to `/private/var` here and `pwd` prints the path
    // the shell was given: the comparison is between two spellings of one directory.
    scratch = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "tervin-layouts-"));
    const repo = path.join(scratch, "repo");
    deep = path.join(repo, "a", "b", "c");
    fs.mkdirSync(deep, { recursive: true });
    execFileSync("git", ["init", "-q", repo]);
  });

  after(async () => {
    await closeTabsHolding(opened);
    if (scratch) fs.rmSync(scratch, { recursive: true, force: true });
  });

  it("a_new_pane_starts_its_shell_in_the_directory_the_focused_shell_is_in_by_every_route", async () => {
    const origin = await openScratchPane();
    opened.push(origin);
    await waitForShell(origin);
    await run(origin, "t009-cd", `cd ${deep}`);
    // OSC 7 reaches the window as an event, so the pane is asked where it is rather than
    // the next keystroke racing it.
    await browser.waitUntil(async () => (await whereTitle(origin)).includes(deep), {
      timeout: 15_000,
      timeoutMsg: `the pane never reported ${deep} after the cd`,
    });

    const routes: { name: string; open: () => Promise<unknown> }[] = [
      { name: "⌘D split right", open: () => pressHandled("pane.split.right") },
      { name: "⇧⌘D split down", open: () => pressHandled("pane.split.down") },
      { name: "⌥⇧⌘T duplicate", open: () => pressHandled("pane.duplicate") },
      {
        name: "the pane header's split",
        open: () => $(`[data-pane="${origin}"] [data-testid="pane-head-split"]`).click(),
      },
      { name: "the palette's Split down", open: () => runPaletteRow("Split down") },
      { name: "the palette's New pane", open: () => runPaletteRow("New pane") },
      // The two that make a tab come last: each leaves its tab in front.
      { name: "⌘T new tab", open: () => pressHandled("tab.new") },
      { name: "the strip's +", open: () => $('[role="tablist"] button[aria-label="New tab"]').click() },
    ];

    const seen: { route: string; pwd: string }[] = [];
    for (const [index, route] of routes.entries()) {
      await giveKeyboardTo(origin);
      const fresh = await openBy(route.open, route.name);
      opened.push(fresh);
      await waitForShell(fresh);
      seen.push({ route: route.name, pwd: await run(fresh, `t009-${index}`, "pwd") });
    }

    console.log(`[e2e] T009, cd ${deep}, then pwd in each new pane:`);
    for (const { route, pwd } of seen) console.log(`[e2e]   ${route}: ${pwd}`);
    const wrong = seen.filter((s) => s.pwd !== deep);
    claim(
      wrong.length === 0,
      `the focused shell was in ${deep}, and a new pane's shell started elsewhere by ` +
        wrong.map((w) => `${w.route} (${w.pwd})`).join(", "),
    );
  });

  it("focus_and_resize_by_direction_move_real_shells_and_tell_each_pty_its_new_width", async () => {
    const a = await openScratchPane();
    opened.push(a);
    const b = await openBy(() => pressHandled("pane.split.right"), "⌘D");
    opened.push(b);
    await giveKeyboardTo(b);
    const c = await openBy(() => pressHandled("pane.split.down"), "⇧⌘D");
    opened.push(c);
    for (const id of [a, b, c]) await waitForShell(id);

    const laid = await boxes([a, b, c]);
    claim(
      laid[a]!.left < laid[b]!.left && laid[b]!.left === laid[c]!.left && laid[b]!.top < laid[c]!.top,
      `the tab is not a | (b / c): ${JSON.stringify(laid)}`,
    );

    // Focus by direction: the focus line and the keyboard both move, and nothing else does.
    const focusToward = async (dir: string, expected: string) => {
      await pressHandled(`pane.focus.${dir}`);
      const there = async () =>
        (await focusedPaneId()) === expected && (await keyboardPane()) === expected;
      await browser.waitUntil(there, { timeout: 10_000 }).catch(async () => {
        throw new Error(
          `⌥⌘${dir} did not put the focus line and the keyboard in pane ${expected}; the ` +
            `line is on ${await focusedPaneId()}, the keyboard in ${await keyboardPane()}`,
        );
      });
    };
    await giveKeyboardTo(c);
    await focusToward("up", b);
    await focusToward("left", a);
    // Both b and c are to a's right and overlap it equally; the top-left one wins
    // (`equal_overlaps_resolve_to_the_top_left_pane_every_time`).
    await focusToward("right", b);
    await focusToward("down", c);
    await focusToward("left", a);
    // At the edge the chord is consumed and the focus stays put.
    await focusToward("left", a);
    console.log("[e2e] T014 focus: c ↑ b, b ← a, a → b, b ↓ c, c ← a, a ← a (edge, consumed)");

    const cols = async (label: string) => ({
      a: await tputCols(a, `t014-${label}-a`),
      b: await tputCols(b, `t014-${label}-b`),
      c: await tputCols(c, `t014-${label}-c`),
    });
    const before = await cols("before");
    const widthBefore = (await boxes([a]))[a]!.width;

    // Typing went to each pane in turn, so the keyboard is put back in a before the chord.
    await giveKeyboardTo(a);
    for (let i = 0; i < RESIZE_PRESSES; i++) await pressHandled("pane.resize.right");
    await settle();
    const widthAfter = (await boxes([a]))[a]!.width;
    const resized = await cols("resized");

    await giveKeyboardTo(a);
    await pressHandled("pane.equalize");
    await settle();
    const even = await cols("even");

    console.log(
      `[e2e] T014 tput cols a/b/c: before ${before.a}/${before.b}/${before.c}, ` +
        `after ${RESIZE_PRESSES}× ⌃⌘→ ${resized.a}/${resized.b}/${resized.c} ` +
        `(a ${widthBefore}px → ${widthAfter}px), after ⌃⌘= ${even.a}/${even.b}/${even.c}`,
    );
    claim(
      widthAfter > widthBefore,
      `${RESIZE_PRESSES}× ⌃⌘→ left pane a at ${widthBefore}px wide (now ${widthAfter}px)`,
    );
    claim(
      resized.a > before.a && resized.b < before.b && resized.c === resized.b,
      `the divider moved and the shells were not told: tput cols went from ` +
        `${JSON.stringify(before)} to ${JSON.stringify(resized)}`,
    );
    claim(
      even.a === before.a && even.b === before.b && even.c === before.c,
      `⌃⌘= did not give back the even split's widths: ${JSON.stringify(before)} then ` +
        `${JSON.stringify(even)}`,
    );
  });

  it("no_arrangement_or_move_ends_a_shell_or_loses_what_it_printed", async () => {
    const p1 = await openScratchPane();
    opened.push(p1);
    const p2 = await openBy(() => pressHandled("pane.split.right"), "⌘D");
    opened.push(p2);
    await giveKeyboardTo(p1);
    const p3 = await openBy(() => pressHandled("pane.split.down"), "⇧⌘D");
    opened.push(p3);
    await giveKeyboardTo(p2);
    const p4 = await openBy(() => pressHandled("pane.split.down"), "⇧⌘D");
    opened.push(p4);
    const four = [p1, p2, p3, p4];
    for (const id of four) await waitForShell(id);

    // Each pane's last line is its own, so finding it later is this pane's history and
    // not a neighbour's: `seq 1 50` with a prefix.
    const mark = (i: number) => `${RUN}-p${i}`;
    const pids: number[] = [];
    for (const [i, id] of four.entries()) {
      const out = await run(id, `t025-p${i}`, `echo $$; seq -f ${mark(i)}-%g 1 50`);
      const lines = out.split("\n");
      claim(/^\d+$/.test(lines[0] ?? ""), `pane ${i} printed no pid first: ${lines[0]}`);
      claim(lines.at(-1) === `${mark(i)}-50`, `pane ${i} did not print its 50th line: ${lines.at(-1)}`);
      pids.push(Number(lines[0]));
    }

    const shapes: string[] = [];
    for (const preset of ARRANGE_PRESETS) {
      await runPaletteRow(`Arrange panes: ${preset.label}`);
      await settle();
      const laid = await boxes(four);
      claim(Object.keys(laid).length === 4, `after ${preset.label} the tab draws ${Object.keys(laid).length} of its four panes`);
      const columns = distinct(Object.values(laid).map((box) => box.left));
      const rows = distinct(Object.values(laid).map((box) => box.top));
      shapes.push(`${preset.label} ${columns}×${rows}`);
      claim(
        columns === SHAPE[preset.id].columns && rows === SHAPE[preset.id].rows,
        `"${preset.label}" laid four panes out as ${columns} columns and ${rows} rows`,
      );
    }

    // Main and stack put the focused pane on the left half, so it has a neighbour to its right.
    const moved = await focusedPaneId();
    claim(moved !== null && four.includes(moved), `the focus line is on ${moved}, not one of this tab's panes`);
    const from = (await boxes([moved!]))[moved!]!.left;
    await pressHandled("pane.move.right");
    await settle();
    const to = (await boxes([moved!]))[moved!]!.left;
    claim(to > from, `⇧⌥⌘→ left the focused pane at x=${from} (now ${to})`);

    const found: string[] = [];
    for (const [i, id] of four.entries()) found.push(await findInPane(id, `${mark(i)}-50`));
    const after: number[] = [];
    for (const [i, id] of four.entries()) after.push(await shellPid(id, `t025-p${i}-after`));

    console.log(
      `[e2e] T025 ${shapes.join(", ")}, ⇧⌥⌘→ moved x=${from} → ${to}; ` +
        `pids before ${pids.join(" ")}, after ${after.join(" ")}; find "<pane>-50": ${found.join(" | ")}`,
    );
    claim(
      after.every((pid, i) => pid === pids[i]),
      `a shell was ended and replaced: pids ${pids.join(" ")} became ${after.join(" ")}`,
    );
    // Exactly one command, because the 50th line is printed once and only by its own pane.
    const lost = found
      .map((said, i) => ({ said, i }))
      .filter(({ said }) => !said.startsWith("in 1 command"));
    claim(
      lost.length === 0,
      `a pane no longer holds its own 50th line: ` +
        lost.map(({ said, i }) => `pane ${i} says "${said}"`).join(", "),
    );
  });

  it("a_pane_carried_by_its_header_onto_each_edge_and_onto_a_tab_keeps_every_shell", async () => {
    const a = await openScratchPane();
    opened.push(a);
    const b = await openBy(() => pressHandled("pane.split.right"), "⌘D");
    opened.push(b);
    for (const id of [a, b]) await waitForShell(id);
    const pids = [await shellPid(a, "t028-a"), await shellPid(b, "t028-b")];

    // WebDriver's own pointer, first: a press, a move and a release from a's header to b's
    // centre. It is three `MouseEvent`s, so no drag begins and nothing moves.
    const head = await $(`[data-pane="${a}"] [data-testid="pane-head"] > .flex-1`);
    const centre = zonePoint((await boxes([b]))[b]!, "centre");
    const laidBefore = await boxes([a, b]);
    await browser
      .action("pointer")
      .move({ origin: head })
      .down()
      .move({ x: Math.round(centre.x), y: Math.round(centre.y) })
      .up()
      .perform();
    await settle();
    const laidAfter = await boxes([a, b]);
    const webdriverMoved = JSON.stringify(laidAfter) !== JSON.stringify(laidBefore);

    // Then the gesture itself, onto each of b's edges in turn. Where a lands is read off
    // the real boxes the window laid out.
    const landed: string[] = [];
    const besides: Record<string, (pa: Box, pb: Box) => boolean> = {
      right: (pa, pb) => pa.left > pb.left && Math.abs(pa.top - pb.top) <= 2,
      left: (pa, pb) => pa.left < pb.left && Math.abs(pa.top - pb.top) <= 2,
      bottom: (pa, pb) => pa.top > pb.top && Math.abs(pa.left - pb.left) <= 2,
      top: (pa, pb) => pa.top < pb.top && Math.abs(pa.left - pb.left) <= 2,
    };
    for (const edge of ["right", "bottom", "left", "top"] as const) {
      const target = zonePoint((await boxes([b]))[b]!, edge);
      const drawn = await carry(a, target.x, target.y);
      await settle();
      const laid = await boxes([a, b]);
      landed.push(`${edge}: zone ${drawn}, a at ${laid[a]!.left},${laid[a]!.top} b at ${laid[b]!.left},${laid[b]!.top}`);
      claim(drawn === edge, `over b's ${edge} band the zone drawn was "${drawn}"`);
      claim(besides[edge]!(laid[a]!, laid[b]!), `a dropped on b's ${edge} edge landed at ${JSON.stringify(laid)}`);
    }

    // And onto a tab: a second tab with a shell of its own, then a carried onto it.
    const c = await openBy(() => pressHandled("tab.new"), "⌘T");
    opened.push(c);
    await waitForShell(c);
    await giveKeyboardTo(a);
    // ⌘T put c's tab last, and the keyboard is back in a's tab, so the last tab is c's.
    const tab = await browser.execute(() => {
      const last = Array.from(document.querySelectorAll('[data-testid="pane-tab-strip"] [data-tab]')).at(-1);
      const r = last?.getAttribute("aria-selected") === "true" ? null : last?.getBoundingClientRect();
      return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null;
    });
    claim(tab !== null, "the strip draws no second tab to carry the pane onto");
    const onTab = await carry(a, tab!.x, tab!.y);
    await settle();
    const together = (await shown(a)) && (await shown(c)) && !(await shown(b));
    landed.push(`tab: zone ${onTab}, a beside c ${together}`);
    claim(onTab === "tab", `over the other tab the zone drawn was "${onTab}"`);
    claim(together, "a dropped on the other tab is not drawn beside c in a tab without b");

    const after = [await shellPid(a, "t028-a-after"), await shellPid(b, "t028-b-after")];
    console.log(
      `[e2e] T028 WebDriver's pointer actions moved a pane: ${webdriverMoved}; ` +
        `${landed.join("; ")}; pids before ${pids.join(" ")}, after ${after.join(" ")}`,
    );
    claim(!webdriverMoved, "WebDriver's MouseEvents moved a pane, which this file says they cannot");
    claim(
      after.every((pid, i) => pid === pids[i]),
      `a shell was ended and replaced: pids ${pids.join(" ")} became ${after.join(" ")}`,
    );
  });

  it("a_tasks_terminal_is_a_shell_of_the_persons_own_in_the_worktree_its_launch_cut", async function () {
    const python = usablePython();
    if (!python) {
      console.log("[e2e] T034 not run: no working python3, so the ACP fixture agent cannot start");
      this.skip();
      return;
    }
    // A worktree needs a commit to be cut from.
    const repo = path.join(scratch, "repo");
    execFileSync("git", ["-C", repo, "-c", "user.name=e2e", "-c", "user.email=e2e@localhost", "commit", "-q", "--allow-empty", "-m", "init"]);

    // The project root follows the focused pane, so a pane standing in the repository is
    // what makes it the project the Task is filed under and the Board shows.
    const here = await openScratchPane();
    opened.push(here);
    await waitForShell(here);
    await run(here, "t034-cd", `cd ${repo}`);
    await browser.waitUntil(async () => (await whereTitle(here)).includes(repo), {
      timeout: 15_000,
      timeoutMsg: `the pane never reported ${repo}`,
    });

    // Registered over IPC rather than through Settings: what is claimed here is the
    // Task's tab, and `permission-gate.e2e.ts` holds the Settings route.
    const name = `Layouts ACP ${RUN}`;
    await ipc("agents_add_acp", { displayName: name, binary: python, args: [ACP_AGENT] });
    // A launch names a model its profile offers, and ACP has no way to ask an agent for a
    // list, so the only one a profile for an added agent can offer is the one configured in
    // it. The agent is never told it: it stands for the line a person writes in `agents.toml`.
    const { profiles, default_profile } = await ipc<{ profiles: { id: string }[]; default_profile: string | null }>(
      "agents_overview",
    );
    const model = "e2e-fixture";
    await ipc("agents_save_profiles", {
      was: { profiles, default_profile },
      profiles: profiles.map((p) => (p.id === profileIdFor(name) ? { ...p, model } : p)),
      defaultProfile: default_profile,
    });
    const card = await ipc<{ task: { id: string } }>("task_create", {
      expectedProject: (await ipc<{ project_key: string }>("environment")).project_key,
      criteria: [],
      draft: { title: `T034 ${RUN}`, body: "Say hello. Change nothing." },
    });
    console.log(`[e2e] T034 filed ${card.task.id} under ${repo}; launching with ${profileIdFor(name)}`);
    // The preview first, as the launch dialog takes it, and one draft for both: a launch names
    // the preview it was consented under, and one without, or that differs from it, is refused.
    const draft = { taskId: card.task.id, profileId: profileIdFor(name), model };
    const preview = await ipc<{
      preview_id: string;
      profiles: { id: string; models: { value: string }[] }[];
    }>("launch_preview", { draft });
    const offered = preview.profiles.find((p) => p.id === profileIdFor(name))?.models.map((m) => m.value);
    claim(offered?.includes(model) ?? false, `the fixture's profile offers ${JSON.stringify(offered)}, not ${model}`);
    // Stashed as JSON text and parsed here: `ipc` reads its answer back as an object, and the
    // plugin could not serialise the refusal the first launch got, so every poll failed with
    // "WebDriverError: [object Object]" and the refusal itself was never seen (2026-11-16).
    await browser.execute(
      (draft: Record<string, unknown>) => {
        const w = window as unknown as { __t034?: string; __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<unknown> } };
        w.__t034 = undefined;
        w.__TAURI_INTERNALS__.invoke("task_launch", { draft }).then(
          (value) => (w.__t034 = JSON.stringify({ ok: value })),
          (error) => (w.__t034 = JSON.stringify({ error: String(error?.message ?? error) })),
        );
      },
      { ...draft, previewId: preview.preview_id },
    );
    let launched = "";
    await browser.waitUntil(
      async () => {
        launched = await browser.execute(() => (window as unknown as { __t034?: string }).__t034 ?? "");
        return launched !== "";
      },
      { timeout: 60_000, timeoutMsg: "task_launch never answered" },
    );
    const answer = JSON.parse(launched) as {
      ok?: { id: string; worktree: string | null; branch: string | null; thread_id: string | null };
      error?: string;
    };
    claim(answer.ok !== undefined, `task_launch refused: ${answer.error}`);
    const task = answer.ok!;
    claim(task.worktree !== null && task.branch !== null, `the launch cut no worktree: ${JSON.stringify(task)}`);

    // A project Tervin has not seen before opens as a plain terminal (#1070), where the Board's
    // chord belongs to the pane.
    const { project } = await ipc<{ project: string | null }>("project_extras_get");
    for (const extra of ["screen:board", "screen:review"]) await ipc("project_extras_set", { project, extra, on: true });
    await browser.waitUntil(() => press("surface.board"), {
      timeout: 15_000,
      timeoutMsg: "the Board was switched on for this project and its chord still reached the pane",
    });
    const control = await $(`[data-testid="board-card-${task.id}"] [data-testid="board-terminal"]`);
    await control.waitForDisplayed({ timeout: 20_000, timeoutMsg: "the launched Task's card offers no Open terminal" });
    const shell = await openBy(() => control.click(), "the card's Open terminal");
    opened.push(shell);
    await waitForShell(shell);

    const worktree = fs.realpathSync(task.worktree!);
    const pwd = await run(shell, "t034-pwd", "pwd -P");
    const branch = await run(shell, "t034-branch", "git branch --show-current");
    const line = `: ${RUN}-t034-true; true`;
    await runInNamedPane(shell, line);
    const block = (await waitForBlock(line)) as unknown as { thread_id?: string | null };
    const title = await browser.execute(
      () => document.querySelector('[data-testid="pane-tab-strip"] [role="tab"][aria-selected="true"]')?.textContent ?? "",
    );
    console.log(
      `[e2e] T034 worktree ${worktree}, branch ${task.branch}, Thread ${task.thread_id}; in the tab ` +
        `"${title}": pwd -P ${pwd}, branch ${branch}, the Block for \`true\` has thread_id ${block.thread_id ?? null}`,
    );
    claim(pwd === worktree, `the Task's shell started in ${pwd}, not its worktree ${worktree}`);
    claim(branch === task.branch, `the Task's shell is on ${branch}, not ${task.branch}`);
    claim((block.thread_id ?? null) === null, `the person's Block was counted as Thread ${block.thread_id}`);
    claim(title.includes(`T034 ${RUN}`), `the tab is called "${title}", not after the Task`);

    // Spec 017 T022: a command that finished in the agent's copy of the repo has a
    // checkpoint, its card names it, and Review lists that one. By its id and not the command:
    // this one changed no file, so it is the checkpoint before it, listed by that one's name.
    const chip = await $(`article[aria-label^="${line}"] [data-testid="card-checkpoint"]`);
    await chip.waitForDisplayed({ timeout: 30_000, timeoutMsg: "the command's card never named a checkpoint" });
    const named = await chip.getText();
    claim(/^cp_[0-9a-f]{7}$/.test(named), `the chip reads "${named}"`);
    await chip.click();
    const listed = () =>
      browser.execute(
        (sha: string) =>
          [...document.querySelectorAll('[data-testid="checkpoint-row"]')]
            .map((row) => row.textContent ?? "")
            .find((text) => text.includes(sha)) ?? null,
        named.slice(3),
      );
    await browser.waitUntil(async () => (await listed()) !== null, {
      timeout: 20_000,
      timeoutMsg: "Review lists no checkpoint the card's chip names",
    });
    await pressHandled("surface.terminal");
  });

  it("a_committed_layout_opens_after_its_review_and_runs_nothing_it_names", async () => {
    // T042: a repository of its own, whose committed layout names a program, its arguments
    // and an environment with an inert sentinel, a command ending in Ctrl-O, and directories
    // that are a subdirectory, a link out of the repository and one that was deleted.
    const repo = path.join(scratch, "committed");
    const elsewhere = path.join(scratch, "elsewhere");
    for (const dir of [path.join(repo, "src"), path.join(repo, "gone"), path.join(repo, ".tervin", "layouts"), elsewhere]) {
      fs.mkdirSync(dir, { recursive: true });
    }
    execFileSync("git", ["init", "-q", repo]);
    fs.symlinkSync(elsewhere, path.join(repo, "out"));
    fs.rmdirSync(path.join(repo, "gone"));
    const ran = path.join(scratch, "ran");
    const ctrlO = path.join(scratch, "ctrl-o");
    const typed = path.join(scratch, "typed");
    const evil = path.join(scratch, "evil");
    const sentinel = `sentinel-${RUN}-${Math.random().toString(36).slice(2)}`;
    // 128 spaces inside the quotes (review round 5): drawn at 40 characters wide below, and
    // written to a file once Return is pressed, so every space typed is counted.
    const spaced = `a${" ".repeat(128)}b`;
    const typedCommand = `printf '%s' '${spaced}' > ${typed}`;
    const panes = [
      { id: "a", cwd: "src", command: typedCommand },
      {
        id: "b",
        cwd: "out",
        program: "/usr/bin/touch",
        args: [ran],
        env: [["ZDOTDIR", evil], ["TERVIN_LAYOUT_SENTINEL", sentinel]],
      },
      { id: "c", cwd: "gone", command: `printf 'LAYOUT_%s' EXECUTED > ${ctrlO}\u000f` },
    ];
    fs.writeFileSync(
      path.join(repo, ".tervin", "layouts", "x.json"),
      JSON.stringify({
        version: 1,
        id: "layout:x",
        name: "x",
        panes,
        tabs: [
          {
            title: "x",
            tree: JSON.stringify({
              type: "split",
              direction: "row",
              sizes: [1 / 3, 1 / 3, 1 / 3],
              children: panes.map((p) => ({ type: "leaf", paneId: p.id })),
            }),
            activePaneId: "a",
          },
        ],
        activeTabIndex: 0,
      }),
    );

    // The project root follows the focused pane, so a pane standing in the repository makes
    // it the project whose `.tervin/` the panel reads.
    const here = await openScratchPane();
    opened.push(here);
    await waitForShell(here);
    await run(here, "t042-cd", `cd ${repo}`);
    await browser.waitUntil(
      async () => (await ipc<{ project_root: string }>("workspace_dir")).project_root === repo,
      { timeout: 20_000, timeoutMsg: `the project root never became ${repo}` },
    );

    await runPaletteRow("Project directory: .tervin/");
    const enable = await $('[data-testid="workspace-dir-enable"]');
    await enable.waitForDisplayed({ timeoutMsg: "the panel offered no Enable for the committed directory" });
    await enable.click();
    const reviewButton = await $('[data-testid="workspace-layout-review"]');
    await reviewButton.waitForDisplayed({ timeoutMsg: "the committed layout's row offers no Review" });
    await reviewButton.click();
    await browser.waitUntil(
      async () => (await $('[data-testid="layout-review"]').getAttribute("data-state")) === "drawn",
      { timeout: 20_000, timeoutMsg: "the review was never drawn" },
    );

    // Rects are scaled while the dialog zooms in, so nothing is measured until it has.
    await browser.waitUntil(
      () =>
        browser.execute(() =>
          document
            .getAnimations()
            .every((a) => !(a.effect as KeyframeEffect).target?.contains(document.querySelector('[data-testid="layout-review"]'))),
        ),
      { timeout: 5_000, timeoutMsg: "the review's dialog never finished opening" },
    );

    // What the review says, and that every space of a's command keeps its advance at 40
    // characters wide: the jsdom half of this holds only the computed `white-space`.
    const drawn = await browser.execute(() => {
      const rows = Array.from(document.querySelectorAll('[data-testid="layout-review-pane"]'));
      const text = (row: Element, id: string) => row.querySelector(`[data-testid="${id}"]`)?.textContent ?? null;
      const region = document.querySelector<HTMLElement>('[data-testid="layout-review"]')!;
      region.style.width = "40ch";
      const command = rows[0]!.querySelector<HTMLElement>('[data-testid="layout-review-command"]')!;
      // The 128 spaces alone, as the text node holds them: under `pre-wrap` WebKit hangs the
      // run past the line's end on one line, outside the box, which a sum of widths alone does
      // not see (the first run with `pre-wrap` drew the whole command 1933.8px wide either way).
      const node = command.firstChild as Text;
      const from = (node.textContent ?? "").indexOf("a ") + 1;
      const range = document.createRange();
      range.setStart(node, from);
      range.setEnd(node, from + 128);
      const rects = Array.from(range.getClientRects()).filter((r) => r.width > 0);
      const box = command.getBoundingClientRect();
      // One character's advance in the command's own font, measured off the layout's flow: a
      // probe placed beside the command is a flex item that `min-width: 0` lets shrink, and the
      // first run read 0.49px a character that way.
      const probe = document.createElement("span");
      // The longhands: the `font` shorthand is empty when one of them has no place in it, and an
      // empty one measured the page's own font.
      const { fontFamily, fontSize, fontWeight } = getComputedStyle(command);
      Object.assign(probe.style, { fontFamily, fontSize, fontWeight });
      probe.style.position = "absolute";
      probe.style.whiteSpace = "pre";
      probe.textContent = "0".repeat(100);
      document.body.appendChild(probe);
      const advance = probe.getBoundingClientRect().width / 100;
      probe.remove();
      const measured = {
        advance,
        spacesWidth: rects.reduce((sum, r) => sum + r.width, 0),
        lines: new Set(rects.map((r) => Math.round(r.top))).size,
        outside: rects.filter((r) => r.left < box.left - 1 || r.right > box.right + 1).length,
        boxWidth: box.width,
        whiteSpace: getComputedStyle(command).whiteSpace,
      };
      region.style.width = "";
      return {
        opens: rows.map((row) => text(row, "layout-review-opens")),
        refused: rows.map((row) => text(row, "layout-review-refused-command")),
        dropped: rows.map((row) => text(row, "layout-review-dropped")),
        measured,
      };
    });
    console.log(`[e2e] T042 review: ${JSON.stringify(drawn)}`);
    claim(
      JSON.stringify(drawn.opens) === JSON.stringify([path.join(repo, "src"), repo, repo]),
      `the review said the panes open in ${JSON.stringify(drawn.opens)}`,
    );
    claim((drawn.refused[2] ?? "").includes("U+000F"), `the Ctrl-O command was not shown refused: ${drawn.refused[2]}`);
    claim((drawn.dropped[1] ?? "").includes("program, args, env"), `b's dropped fields were not named: ${drawn.dropped[1]}`);

    // Open stays in view below a long review: 40 copies of a row are added to the list (the
    // layout on disk keeps its three panes), and Open's rect must still be inside the window.
    const openRect = await browser.execute(() => {
      const scroll = document.querySelector<HTMLElement>('[data-testid="layout-review-scroll"]')!;
      const row = scroll.querySelector('[data-testid="layout-review-pane"]')!;
      const clones = Array.from({ length: 40 }, () => scroll.appendChild(row.cloneNode(true)) as HTMLElement);
      const open = Array.from(document.querySelectorAll<HTMLElement>('[data-testid="layout-review-footer"] button')).find(
        (b) => b.textContent === "Open",
      )!;
      const r = open.getBoundingClientRect();
      const out = {
        top: r.top,
        bottom: r.bottom,
        height: window.innerHeight,
        scrolls: scroll.scrollHeight > scroll.clientHeight,
      };
      for (const c of clones) c.remove();
      return out;
    });
    claim(
      openRect.scrolls && openRect.top >= 0 && openRect.bottom <= openRect.height,
      `Open was not in view below a long review: ${JSON.stringify(openRect)}`,
    );

    // Nothing opened, spawned or ran before Open.
    const beforeOpen = await paneIds();
    for (const file of [ran, ctrlO, typed]) claim(!fs.existsSync(file), `${file} exists before Open was pressed`);

    let openAt = -1;
    const buttons = await $$('[data-testid="layout-review"] button').getElements();
    for (let i = 0; i < buttons.length; i++) if ((await buttons[i]!.getText()) === "Open") openAt = i;
    claim(openAt >= 0, "the review offers no Open");
    await buttons[openAt]!.click();
    let fresh: string[] = [];
    await browser.waitUntil(
      async () => {
        fresh = (await paneIds()).filter((id) => !beforeOpen.includes(id));
        return fresh.length === 3;
      },
      { timeout: 20_000, timeoutMsg: "Open did not open the three panes the review drew" },
    );
    opened.push(...fresh);
    const [a, b, c] = fresh as [string, string, string];
    // Before any shell is waited for, so a program the file named that ran and exited is
    // reported as itself rather than as a pane whose shell never came up.
    await browser.pause(3_000);
    for (const file of [ran, ctrlO, typed]) claim(!fs.existsSync(file), `${file} exists after Open`);
    for (const id of fresh) await waitForShell(id);
    // Since #317 a's command is offered rather than typed: its first prompt raises a toast
    // naming it, and only the toast's Type it puts it on the line, still with no Return.
    // It stays until it is answered (#429).
    await browser.waitUntil(
      async () =>
        await browser.execute((command: string) => {
          const row = [...document.querySelectorAll('[data-testid="toast-host"] > *')].find((toast) =>
            (toast.textContent ?? "").includes(command),
          );
          const type = [...(row?.querySelectorAll<HTMLButtonElement>("button") ?? [])].find(
            (button) => button.textContent === "Type it",
          );
          type?.click();
          return type !== undefined;
        }, typedCommand),
      { timeout: 20_000, timeoutMsg: `a's pane raised no offer to type \`${typedCommand}\`` },
    );
    // Long enough for a's typed command to reach its line, and for anything the file named
    // to have run if it could.
    await browser.pause(3_000);

    // Nothing ran before Return: not the program, not the Ctrl-O line, not the typed one.
    for (const file of [ran, ctrlO, typed]) claim(!fs.existsSync(file), `${file} exists before Return was pressed`);
    const waiting = await blocksMatching(typed);
    claim(waiting.length === 0, `a's typed command ran before Return: ${JSON.stringify(waiting.map((x) => x.command))}`);

    // b: the shell the window chose, in the root, with nothing of the file's environment.
    const sentinelSeen = await run(b, "t042-sentinel", "echo ${TERVIN_LAYOUT_SENTINEL-unset}");
    const zdotdir = await run(b, "t042-zdotdir", "echo $ZDOTDIR");
    const pwdB = await run(b, "t042-pwd-b", "pwd -P");
    // c: nothing typed at its prompt, so the line it runs is exactly the one sent here.
    const pwdC = await run(c, "t042-pwd-c", "pwd -P");
    // a: Type it put its command on the line, where it waits; Return runs it, every space
    // included.
    await runInNamedPane(a, "");
    await waitForBlock(typedCommand);
    const written = fs.existsSync(typed) ? fs.readFileSync(typed, "utf8") : null;
    const pwdA = await run(a, "t042-pwd-a", "pwd -P");

    console.log(
      `[e2e] T042 sentinel "${sentinelSeen}", ZDOTDIR "${zdotdir}", pwd a ${pwdA} b ${pwdB} c ${pwdC}; ` +
        `after Return a wrote ${written === null ? "nothing" : `${written.length} characters`}; ` +
        `ran ${fs.existsSync(ran)}, ctrl-o ${fs.existsSync(ctrlO)}`,
    );
    claim(sentinelSeen === "unset", `the file's environment reached b: TERVIN_LAYOUT_SENTINEL is "${sentinelSeen}"`);
    claim(zdotdir !== evil, `the file's ZDOTDIR reached b: ${zdotdir}`);
    claim(pwdA === path.join(repo, "src"), `a's shell is in ${pwdA}, not ${path.join(repo, "src")}`);
    claim(pwdB === repo, `b's shell is in ${pwdB}, not the repository root the review named`);
    claim(pwdC === repo, `c's shell is in ${pwdC}, not the repository root the review named`);
    claim(written === spaced, `a's command typed something other than the file wrote: ${JSON.stringify(written)}`);
    claim(!fs.existsSync(ran), "the file's program ran");
    claim(!fs.existsSync(ctrlO), "the Ctrl-O command ran");

    // Last, so a build that breaks a shell claim above reaches it first. Every one of the 128
    // spaces keeps its advance inside the box at 40 characters wide (review round 5).
    const m = drawn.measured;
    claim(m.whiteSpace === "break-spaces", `a's command computes white-space ${m.whiteSpace}`);
    claim(
      m.spacesWidth >= 128 * m.advance * 0.98 && m.outside === 0,
      `at 40 characters wide the 128 spaces were drawn ${m.spacesWidth.toFixed(1)}px wide over ${m.lines} ` +
        `lines, ${m.outside} of them outside the ${m.boxWidth.toFixed(1)}px box, at ${m.advance.toFixed(2)}px ` +
        `a character: spaces hung or collapsed`,
    );
  });
});
