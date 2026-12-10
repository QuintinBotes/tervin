/**
 * Spec 039 in the real window: a program's own status report (OSC 7501), printed by a real
 * zsh, drawn on its pane and its tab as the program's claim, marking the pane as wanting you
 * when the program says it is blocked, and gone when the claim stops standing.
 *
 * jsdom holds the drawing (`app.programstatus.dom.test.tsx`, `app.attention.dom.test.tsx`)
 * and `terminal-core` holds the parse through a real PTY. What neither holds is the one line
 * between them, the host's `emit` of `pane://program-status`, which has no test of its own.
 * Every claim here crosses it: the bytes are printed by a shell in a pane, using the grammar
 * `specs/039-program-status/research.md` quotes, and read back off the window.
 *
 * Seen failing first (2026-11-16) against an e2e build with that `emit` taken out of
 * `crates/tervin-app/src/commands.rs`, then restored and rebuilt.
 *
 * **"Marks the pane" and not "rings" it, because the ring was seen not to paint.** What is
 * asserted is `data-wants-you`, the state `base.css` draws the ring from, and the `[>]` mark
 * and sentence on the tab, which do paint. On 2026-11-16, with the attribute set, a photograph
 * of the window showed no ring: the ring is the pane's inset `outline`, and the pane's
 * `.terminal-surface` is positioned and opaque, so WebKit paints it over its parent's outline.
 * With the surface made static in the page the dashed amber ring appeared. Recorded in
 * `docs/superpowers/TODO.md`; it is spec 036's drawing, and the focus hairline is drawn the
 * same way. Also seen there: at a 1440px window with both side panels open, the pane head's
 * label is elided to `[>] b…`, so the provenance words are whole on the tab and in the spoken
 * name and not on the head. The log line says `(elided on screen)` when that holds.
 *
 * The chords are dispatched as `KeyboardEvent`s in the page, built from `DEFAULT_BINDINGS`, as
 * `layouts.e2e.ts` on the spec 051 branch does, so ⌥ and ⇧ arrive with the flags the keymap
 * reads. Everything from the window's capture listener on is real; nothing passes through
 * macOS, so whether something takes ⌥⌘U before the page sees it is not answered here.
 *
 * **Every sequence is printed by this file, not by a program that speaks the protocol.** The
 * vim scenario is the nearest: vim writes the bytes itself through `echoraw()` while it holds
 * the alternate screen. Not exercised: a pane over `ssh` (no `sshd` answers on this machine
 * without a prompt, written in `docs/superpowers/TODO.md`), and the daemon on PATH, which the
 * window here does not use.
 *
 * Local only: the throwaway profile, a temporary directory this spec removes, no network.
 * Every tab it opens it closes, because the window is shared with every other spec.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_BINDINGS, parseChord } from "../../ui/src/lib/keymap";
import { waitForWorkspace } from "./ipc";
import {
  blocksMatching,
  openTerminalSurface,
  paneIds,
  runInNamedPane,
  typeInNamedPane,
} from "./pane";
import { clearNoticeRail } from "./visual";

/** Unique per run, so a Block this spec waits for cannot be one an earlier run left. */
const RUN = Date.now().toString(36);

/**
 * Written out rather than imported from `ui/src/lib/strings.ts`, for the reason
 * `reattach.e2e.ts` gives for its banners: a shared constant would move with the code and the
 * claim would go with it.
 */
const PROVENANCE = "reported by the program";
const TAB_SENTENCE = "A program in this tab says it is waiting for input";
const PANE_SENTENCE = "a program here says it is waiting for input";

/**
 * One report per state the protocol defines, as a shell prints it. `working` is the example on
 * kitty's own page, byte for byte, so the keys this build ignores travel too; `idle` ends in BEL
 * rather than ESC \, the other terminator the specification allows.
 */
const REPORTS: { state: string; bytes: string; survivesPrompt: boolean }[] = [
  { state: "idle", bytes: String.raw`printf '\e]7501;state=idle\a'`, survivesPrompt: false },
  {
    state: "working",
    bytes: String.raw`printf '\e]7501;state=working:app=rsync:progress=40\e\\'`,
    survivesPrompt: false,
  },
  { state: "blocked", bytes: String.raw`printf '\e]7501;state=blocked\e\\'`, survivesPrompt: false },
  // "done and error survive both events" (the process exiting and the next prompt).
  { state: "done", bytes: String.raw`printf '\e]7501;state=done\e\\'`, survivesPrompt: true },
  { state: "error", bytes: String.raw`printf '\e]7501;state=error\e\\'`, survivesPrompt: true },
];

/** The same report, written by vim from inside its alternate screen. */
const fromVim = (state: string) =>
  String.raw`:call echoraw("\<Esc>]7501;state=` + state + String.raw`\<Esc>\\")` + "\n";

/** Thrown rather than expected, so mocha prints the sentence and not two bare values. */
function claim(held: boolean, why: string): void {
  if (!held) throw new Error(why);
}

/**
 * Dispatch an action's default chord at the focused element, and answer whether the window
 * consumed it. Letters only, which is every chord this file presses.
 */
async function press(actionId: string): Promise<boolean> {
  const keys = DEFAULT_BINDINGS.find((b) => b.id === actionId)?.keys;
  const chord = keys ? parseChord(keys) : null;
  if (!chord || !/^[a-z]$/.test(chord.key)) throw new Error(`\`${actionId}\` has no letter chord`);
  return await browser.execute(
    (init: KeyboardEventInit) => {
      const target = document.activeElement ?? document.body;
      const event = new KeyboardEvent("keydown", { ...init, bubbles: true, cancelable: true });
      return !target.dispatchEvent(event);
    },
    {
      key: chord.shift ? chord.key.toUpperCase() : chord.key,
      code: `Key${chord.key.toUpperCase()}`,
      metaKey: chord.mod,
      ctrlKey: chord.ctrl,
      altKey: chord.alt,
      shiftKey: chord.shift,
    },
  );
}

async function pressHandled(actionId: string): Promise<void> {
  claim(await press(actionId), `${actionId} was not consumed, so it reached the pane`);
}

/** Everything the window says about one pane and the tab in front, read in one pass. */
interface Seen {
  /** The status label on the pane's head. */
  head: string;
  /** The head's label is cut short with an ellipsis: in the DOM, and not all on screen. */
  headElided: boolean;
  /** The status label on the selected tab. */
  tab: string;
  /** The pane's accessible name, resolved from `aria-labelledby`. */
  spoken: string;
  wantsYou: boolean;
  /**
   * What the pane's head says Tervin can see: `alternate screen`, `session ended`, … Read off
   * the directory's tooltip, the one place the head still states it since spec 048 removed the
   * `pane-head-facts` line; reading that line made every pane look as if no shell came up.
   */
  facts: string;
  /** The selected tab's activity mark and its sentence. */
  mark: string;
  markSays: string;
}

async function seen(paneId: string): Promise<Seen> {
  return await browser.execute((id: string) => {
    const pane = document.querySelector(`[data-pane="${id}"]`);
    const tab = document.querySelector('[role="tab"][data-tab][aria-selected="true"]');
    const mark = tab?.querySelector("[data-tab-activity]");
    const label = pane?.querySelector('[data-testid="pane-head-status"]');
    return {
      head: label?.textContent ?? "",
      headElided: label ? label.scrollWidth > label.clientWidth : false,
      tab: tab?.querySelector("[data-program-status]")?.textContent ?? "",
      spoken: (pane?.getAttribute("aria-labelledby") ?? "")
        .split(" ")
        .map((name) => document.getElementById(name)?.textContent ?? "")
        .join(" | "),
      wantsYou: pane?.hasAttribute("data-wants-you") ?? false,
      facts: pane?.querySelector('[data-testid="pane-head-where"]')?.getAttribute("title") ?? "",
      mark: mark?.textContent ?? "",
      markSays: mark?.getAttribute("aria-label") ?? "",
    };
  }, paneId);
}

/** Wait for `holds`, or throw `why` with what the window last said about the pane. */
async function until(paneId: string, holds: (s: Seen) => boolean, why: string): Promise<Seen> {
  let last = await seen(paneId);
  await browser
    .waitUntil(
      async () => {
        last = await seen(paneId);
        return holds(last);
      },
      { timeout: 20_000 },
    )
    .catch(() => {
      throw new Error(`${why}; the window says ${JSON.stringify(last)}`);
    });
  return last;
}

/** The state is drawn on the pane's head, on its tab and in its spoken name, as the program's. */
const labelled = (state: string) => (s: Seen) =>
  [s.head, s.tab, s.spoken].every((place) => place.includes(`${state} · ${PROVENANCE}`));

const unlabelled = (s: Seen) => s.head === "" && s.tab === "" && !s.spoken.includes(PROVENANCE);

/** The pane carrying the focus line. */
async function focusedPaneId(): Promise<string | null> {
  return await browser.execute(
    () => document.querySelector("[data-pane][data-focused]")?.getAttribute("data-pane") ?? null,
  );
}

/** The pane holding the document's focused element: where a keystroke lands. */
async function keyboardPane(): Promise<string | null> {
  return await browser.execute(
    () => document.activeElement?.closest("[data-pane]")?.getAttribute("data-pane") ?? null,
  );
}

async function focusLineAndKeyboardIn(paneId: string, why: string): Promise<void> {
  await browser
    .waitUntil(async () => (await focusedPaneId()) === paneId && (await keyboardPane()) === paneId, {
      timeout: 10_000,
    })
    .catch(async () => {
      throw new Error(
        `${why}: the focus line is on ${await focusedPaneId()} and the keyboard in ` +
          `${await keyboardPane()}, not pane ${paneId}`,
      );
    });
}

/**
 * Put the focus line and the keyboard in a pane, as a hand's press on its header does. A
 * WebDriver click sends no `mousedown`, which is what moves the focus line, so that is
 * dispatched on the header and the textarea is then clicked for the keyboard.
 */
async function giveKeyboardTo(paneId: string): Promise<void> {
  await browser.execute((id: string) => {
    const head = document.querySelector(`[data-pane="${id}"] [data-testid="pane-head"]`);
    for (const type of ["mousedown", "mouseup"]) {
      head?.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }));
    }
  }, paneId);
  await $(`[data-pane="${paneId}"] .xterm-helper-textarea`).click();
  await focusLineAndKeyboardIn(paneId, "a press on the pane's header");
}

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

/** The shell's hook is loaded, which is a prompt waiting: bytes typed before it are dropped. */
async function waitForShell(paneId: string): Promise<void> {
  await until(paneId, (s) => s.facts.includes("shell integration on"), `pane ${paneId}'s shell never came up`);
}

/** Wait until the command tagged `tag` has finished, as its Block records it. */
async function finished(tag: string): Promise<void> {
  const marker = `${RUN}-${tag}`;
  await browser.waitUntil(
    async () => (await blocksMatching(marker)).some((b) => b.exit_code !== null),
    { timeout: 30_000, timeoutMsg: `no finished Block for \`${marker}\`` },
  );
}

/**
 * Run a tagged line in a pane. Tagged with `:` and not a comment, because interactive zsh does
 * not take `#` as one by default.
 */
async function run(paneId: string, tag: string, command: string): Promise<void> {
  await runInNamedPane(paneId, `: ${RUN}-${tag}; ${command}`);
}

/**
 * Run a second, empty command and wait for it to finish, so the prompt after the line before
 * it has been drawn, and its event delivered, before anything is said to have survived it.
 */
async function pastAPrompt(paneId: string, tag: string): Promise<void> {
  await run(paneId, tag, "true");
  await finished(tag);
}

function onPath(binary: string): boolean {
  try {
    execFileSync("/bin/sh", ["-c", `command -v ${binary}`], { stdio: "ignore" });
    return true;
  } catch {
    return false;
  }
}

/** The tab in front, by its id. */
async function selectedTab(): Promise<string> {
  return await browser.execute(
    () =>
      document.querySelector('[role="tab"][data-tab][aria-selected="true"]')?.getAttribute("data-tab") ??
      "",
  );
}

describe("A program's own status report in the real window (spec 039)", () => {
  let scratch = "";
  /** Every tab this spec opened, so `after` can close them. */
  const tabs: string[] = [];

  /** A tab of this spec's own, split in two so each pane draws its head. */
  async function openSplitTab(): Promise<[string, string]> {
    const a = await openBy(() => pressHandled("tab.new"), "⇧⌘N");
    tabs.push(await selectedTab());
    const b = await openBy(() => pressHandled("pane.split.right"), "⌘D");
    for (const id of [a, b]) await waitForShell(id);
    const before = await seen(b);
    claim(unlabelled(before), `a fresh pane already carries a status: ${JSON.stringify(before)}`);
    return [a, b];
  }

  before(async () => {
    await waitForWorkspace();
    await openTerminalSurface();
    const cleared = await clearNoticeRail();
    if (cleared.length > 0) console.log(`[e2e] dismissed before program status: ${cleared.join(" | ")}`);
    scratch = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), "tervin-progstatus-"));
  });

  after(async () => {
    for (const id of tabs) {
      const tab = await $(`[data-tab="${id}"]`);
      if (!(await tab.isExisting())) continue;
      await tab.click();
      await browser.waitUntil(async () => (await selectedTab()) === id, {
        timeoutMsg: `tab ${id} would not come to the front to be closed`,
      });
      await pressHandled("tab.close");
      // A scenario that failed midway leaves `read` or vim running in its tab, and the window
      // asks before ending a running program. These are this spec's own throwaway programs.
      const confirm = await $('[data-testid="close-confirm"]');
      await browser.waitUntil(async () => (await confirm.isExisting()) || !(await tab.isExisting()), {
        timeoutMsg: `⇧⌘W neither closed tab ${id} nor asked about it`,
      });
      if (await confirm.isExisting()) await confirm.click();
      await tab.waitForExist({ reverse: true, timeoutMsg: `⇧⌘W did not close tab ${id}` });
    }
    if (scratch) fs.rmSync(scratch, { recursive: true, force: true });
  });

  it("each_state_a_shell_prints_is_drawn_as_the_programs_claim_and_goes_when_the_claim_ends", async () => {
    const [, b] = await openSplitTab();
    await giveKeyboardTo(b);
    const log: string[] = [];

    for (const { state, bytes, survivesPrompt } of REPORTS) {
      // `read` holds the program open, so a state the next prompt ends is on screen meanwhile.
      await run(b, state, `${bytes}; read -r line`);
      const shown = await until(b, labelled(state), `\`${state}\` was printed and is not drawn as the program's`);
      log.push(
        `${state}: head "${shown.head}"${shown.headElided ? " (elided on screen)" : ""}, tab "${shown.tab}"`,
      );

      await typeInNamedPane(b, "\n");
      await finished(state);
      if (survivesPrompt) {
        await pastAPrompt(b, `${state}-after`);
        const after = await seen(b);
        claim(labelled(state)(after), `\`${state}\` should survive the prompt and is gone: ${JSON.stringify(after)}`);
        log.push(`${state}: still drawn after the prompt`);
      } else {
        await until(b, unlabelled, `\`${state}\` should end at the next prompt and is still drawn`);
        log.push(`${state}: gone at the prompt`);
      }
    }

    // `error` stands, and the shell's own exit is what ends it.
    await runInNamedPane(b, "exit");
    const ended = await until(
      b,
      (s) => unlabelled(s) && s.facts.includes("session ended"),
      "the shell exited and the program's `error` is still drawn",
    );
    log.push(`exit: head "${ended.head}", tab "${ended.tab}", facts "${ended.facts}"`);
    for (const line of log) console.log(`[e2e] 039 ${line}`);
  });

  it("a_program_blocked_in_a_pane_you_are_not_in_marks_it_as_wanting_you_and_the_chord_takes_you_there", async () => {
    const [a, b] = await openSplitTab();
    // The report waits for a file this test writes once the keyboard is in the other pane, so
    // it is made while the pane is unfocused and not merely seen after a visit.
    const go = path.join(scratch, `go-${RUN}`);
    await giveKeyboardTo(b);
    await run(
      b,
      "ring",
      String.raw`while [ ! -e ${go} ]; do sleep 0.1; done; printf '\e]7501;state=blocked\e\\'; read -r line`,
    );
    await giveKeyboardTo(a);
    const quiet = await seen(b);
    claim(unlabelled(quiet) && !quiet.wantsYou, `pane b changed before its program reported: ${JSON.stringify(quiet)}`);

    fs.writeFileSync(go, "");
    const marked = await until(b, (s) => s.wantsYou && labelled("blocked")(s), "the blocked report did not mark pane b as wanting you");
    claim(
      marked.mark === "[>]" && marked.markSays === TAB_SENTENCE,
      `the tab says "${marked.mark}" / "${marked.markSays}", not the program's own sentence`,
    );
    claim(marked.spoken.includes(PANE_SENTENCE), `pane b's spoken name does not say so: ${marked.spoken}`);
    claim(!(await seen(a)).wantsYou, "pane a, whose program reported nothing, is marked as wanting you");

    await pressHandled("pane.focus.waiting");
    await focusLineAndKeyboardIn(b, "⌥⌘U");
    const visited = await seen(b);
    claim(!visited.wantsYou, "the pane with the keyboard is still marked as wanting you");

    // Answered: the program ends, the prompt ends its claim, and the mark goes with it.
    await typeInNamedPane(b, "\n");
    await finished("ring");
    await until(b, unlabelled, "the prompt after the answer did not end the blocked report");
    await giveKeyboardTo(a);
    const left = await seen(b);
    claim(!left.wantsYou && left.mark !== "[>]", `pane b is still marked after its program ended: ${JSON.stringify(left)}`);
    console.log(
      `[e2e] 039 unfocused blocked: data-wants-you ${marked.wantsYou}, mark ${marked.mark} "${marked.markSays}"; ` +
        `⌥⌘U reached b; after the answer: data-wants-you ${left.wantsYou}, mark ${left.mark}`,
    );
  });

  it("inside_vims_alternate_screen_a_report_is_drawn_marks_the_pane_and_is_reached_the_same_way", async () => {
    if (!onPath("vim")) {
      console.log("[e2e] 039 vim is not on PATH; the alternate-screen scenario did not run");
      return;
    }
    const [a, b] = await openSplitTab();
    await giveKeyboardTo(b);
    // No vimrc, so nothing of this machine's decides what vim does with the keys below.
    await run(b, "vim", "vim -u NONE -N");
    await until(b, (s) => s.facts.includes("alternate screen"), "vim never took the alternate screen");

    await typeInNamedPane(b, fromVim("blocked"));
    const blocked = await until(b, labelled("blocked"), "vim's blocked report is not drawn");
    claim(blocked.facts.includes("alternate screen"), `vim left the alternate screen: ${blocked.facts}`);

    await giveKeyboardTo(a);
    await until(b, (s) => s.wantsYou && s.mark === "[>]", "pane b, left with vim blocked, is not marked as wanting you");
    await pressHandled("pane.focus.waiting");
    await focusLineAndKeyboardIn(b, "⌥⌘U, with vim blocked");

    await typeInNamedPane(b, fromVim("done"));
    await until(b, labelled("done"), "vim's done report did not replace its blocked one");
    await typeInNamedPane(b, ":q!\n");
    await until(b, (s) => s.facts.includes("shell integration on"), "vim did not give the grid back");
    await pastAPrompt(b, "vim-after");
    const afterVim = await seen(b);
    claim(labelled("done")(afterVim), `\`done\` did not survive vim and the prompt: ${JSON.stringify(afterVim)}`);

    await runInNamedPane(b, "exit");
    await until(
      b,
      (s) => unlabelled(s) && s.facts.includes("session ended"),
      "the shell exited and vim's `done` is still drawn",
    );
    console.log(
      `[e2e] 039 vim: blocked drawn in the alternate screen ("${blocked.head}"), marked once left, ` +
        `⌥⌘U reached it, done survived :q! and the prompt, exit ended it`,
    );
  });
});
