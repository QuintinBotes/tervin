/**
 * @vitest-environment jsdom
 *
 * Which keys the workspace takes, and which it has to let go of.
 *
 * `keymap.test.ts` already proves the resolver: a chord parses, a scoped binding
 * shadows a global one, an overlay binding only matches while an overlay is open.
 * What has never been tested is the twenty lines in `App.tsx` that decide *which
 * context a real keystroke is in* and *what happens when nothing implements it* —
 * and that is where the invariant lives:
 *
 * > `runAction` returns a bool, and only a handled action calls `preventDefault`.
 * > This is what keeps `vim` and `emacs` usable.
 *
 * A resolver that answers correctly is worth nothing if its caller consumes the key
 * anyway, so every test below asserts on whether the keystroke *arrived* at the
 * element it was aimed at, rather than on which branch ran.
 *
 * These mount the whole application, and a key aimed at a pane is aimed at xterm's
 * own `.xterm-helper-textarea` — the element a real keystroke in Tervin lands on.
 * That is not a detail: it is a `TEXTAREA` inside `.terminal-surface`, so the order
 * of the two checks in `App` is what stops every key in the terminal being treated
 * as composer input. Nothing here crosses IPC; see `app.harness.tsx` for why the
 * backend is absent rather than mocked.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import { useWorkspace, type Pane } from "./lib/store";

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that no surface collapses; the width claims are made elsewhere.
  setWindowWidth(1400);
});

beforeEach(resetWorkspace);

// Unmounting matters more than usual here: `App` registers its keydown listener on
// `window` with capture, so a surviving instance would answer the next test's keys
// as well as its own.
afterEach(cleanup);

/**
 * Where a keystroke in a pane actually lands.
 *
 * xterm puts a hidden textarea inside the surface and reads the terminal's input
 * from it, so this is the real target rather than a stand-in for one.
 */
function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal context to test");
  return input;
}

describe("the context a keystroke is resolved in", () => {
  it("reads the terminal from the element the key came from", async () => {
    // ⇧⌘K is `terminal.clear`, bound in a pane and nowhere else. Whether it fires is
    // decided by `target.closest(".terminal-surface")`, so this is the assertion that
    // the pane element is what makes the difference.
    //
    // This was ⌘K, which was bound twice: Clear terminal in a pane and the palette
    // everywhere else. Spec 048 gave ⌘K to the palette in every context and moved
    // clearing to ⇧⌘K, so no chord resolves two ways any more and the same decision is
    // read off one that resolves in a pane and not at all outside it.
    const { container } = await mountApp();

    const { reachedTarget } = pressKey(paneInput(container), "k", { meta: true, shift: true });

    expect(reachedTarget).toBe(false);
    expect(useWorkspace.getState().paletteOpen).toBe(false);
    // The same chord from outside the pane is nobody's, and is let go of.
    expect(pressKey(document.body, "k", { meta: true, shift: true }).reachedTarget).toBe(true);
  });

  it("resolves a global chord as global when it came from outside a pane", async () => {
    // The other half. Without it the test above would still pass on a build where
    // every key resolved as `terminal`, which would silently disable every global
    // binding.
    //
    // ⌘P, the palette's previous chord, which is global and has never meant anything
    // else. ⌘K would not do: it opens the palette from inside a pane as well since spec
    // 048, so it cannot show which side of the target decision a key landed on.
    const { container } = await mountApp();
    // Prove the pane exists, so this is a decision about the target rather than
    // about a workspace that happens to have no terminal in it.
    paneInput(container);

    const { reachedTarget } = pressKey(document.body, "p", { meta: true });

    expect(reachedTarget).toBe(false);
    expect(useWorkspace.getState().paletteOpen).toBe(true);
  });

  it("treats the pane's own textarea as a terminal rather than as a composer", async () => {
    // `inTerminal` is checked before `tagName === "TEXTAREA"`, and it has to be:
    // every keystroke in a terminal arrives at a textarea. Reversed, the terminal
    // would resolve as `composer`, where no pane binding applies: ⇧⌘K, which is Clear
    // terminal since spec 048 moved it off ⌘K, would resolve to nothing and go
    // unconsumed, which is what this press would then report.
    const { container } = await mountApp();
    const input = paneInput(container);
    expect(input.tagName).toBe("TEXTAREA");

    expect(pressKey(input, "k", { meta: true, shift: true }).reachedTarget).toBe(false);
    expect(useWorkspace.getState().paletteOpen).toBe(false);
  });

  it("gives an open overlay the keyboard even while a pane holds focus", async () => {
    // The single guard `overlayOpen()` exists for. A pane that keeps the keyboard
    // under a dialog means Return in an approval sheet runs a command instead of
    // answering a question about running one.
    const { container } = await mountApp();
    useWorkspace.getState().setPalette(true);

    const { reachedTarget } = pressKey(paneInput(container), "Escape");

    expect(reachedTarget).toBe(false);
    expect(useWorkspace.getState().paletteOpen).toBe(false);
  });

  it("leaves Escape to the pane when no overlay is open", async () => {
    // Escape is bound in overlay context alone precisely so that this holds. It is
    // a real keystroke programs depend on, and a terminal that swallows it cannot
    // run vim.
    const { container } = await mountApp();

    expect(pressKey(paneInput(container), "Escape").reachedTarget).toBe(true);
  });
});

describe("keys the workspace refuses to consume", () => {
  it("does not swallow a chord it resolves but does not implement", async () => {
    // ⌘G resolves to `search.next`, which `runAction` has no case for. The bool it
    // returns is the whole mechanism: an action nobody implemented has to reach the
    // program in the pane rather than disappearing into a matched binding.
    const { container } = await mountApp();

    expect(pressKey(paneInput(container), "g", { meta: true }).reachedTarget).toBe(true);
  });

  it("does not fire a binding for a chord carrying an extra modifier", async () => {
    // ⌥⌘K is bound to nothing. ⌘K opens the palette, and a resolver that ignored the
    // extra modifier would open it here, so this is the ordinary case of a keystroke
    // Tervin has no opinion about, which is most of them, and every one of them has to
    // reach the program in the pane. It was ⇧⌘K until spec 048 bound that to Clear
    // terminal; Option is the modifier still free beside ⌘K.
    const { container } = await mountApp();

    const { reachedTarget } = pressKey(paneInput(container), "k", {
      meta: true,
      alt: true,
    });

    expect(reachedTarget).toBe(true);
    expect(useWorkspace.getState().paletteOpen).toBe(false);
  });

  it("leaves a selectionless copy alone, so it can still interrupt", async () => {
    // ⌘C with nothing selected is the shell's interrupt. Intercepting it would make
    // the most-used key in a terminal do nothing.
    const { container } = await mountApp();

    expect(pressKey(paneInput(container), "c", { meta: true }).reachedTarget).toBe(true);
  });

  it("leaves paste to the platform, which is where bracketed paste is decided", async () => {
    // `TerminalPane` intercepts the resulting `paste` event, not the chord: the
    // clipboard contents are what the safety check needs, and they exist only once
    // the platform has produced them.
    const { container } = await mountApp();

    expect(pressKey(paneInput(container), "v", { meta: true }).reachedTarget).toBe(true);
  });

  it("checks_the_paste_the_platform_delivers_rather_than_the_chord", async () => {
    // The other half of the test above, and the reason handing ⌘V back is safe rather
    // than merely convenient. A multi-line paste with bracketed paste off runs every
    // line the instant it lands, so a route that reached the shell unchecked would be
    // the most dangerous thing in the pane. The event is dispatched at the element the
    // webview delivers a real paste to, which is where the guard is installed.
    const { container } = await mountApp();
    const event = new Event("paste", { bubbles: true, cancelable: true });
    Object.defineProperty(event, "clipboardData", {
      value: { getData: () => "git status\nrm -rf build\n" },
    });

    act(() => {
      paneInput(container).dispatchEvent(event);
    });

    // Held, not sent: xterm never sees the event, and the question is on screen.
    expect(event.defaultPrevented).toBe(true);
    expect(container.querySelector('[aria-label="Confirm paste"]')).not.toBeNull();
  });

  it("leaves the composer's send chord to the composer", async () => {
    // ⌘⏎ is bound in composer context and implemented in `ThreadPanel`, which needs
    // the event to reach its textarea. The window handler resolving it and
    // consuming it would leave the only way to send a prompt doing nothing.
    useWorkspace.setState({ surface: "agents" });
    const { container } = await mountApp();
    const composer = container.querySelector("textarea");
    expect(composer).not.toBeNull();

    expect(pressKey(composer!, "Enter", { meta: true }).reachedTarget).toBe(true);
  });

  it("closes the whole tab on ⇧⌘W, not just the pane the key came from", async () => {
    // The gap ⌘W could not fill: it removes one pane, so a tab with a split in it
    // survives the chord. ⇧⌘W is the tab, panes and all. Nothing here is running and
    // no shell answered — `pty_spawn` has no backend in this lane — so there is
    // nothing to ask about and the tab goes straight away.
    const { container } = await mountApp();
    await act(async () => {
      const store = useWorkspace.getState();
      store.splitFocusedPane("row", {
        id: "pane-sibling",
        title: "Shell",
        cwd: ".",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
      });
    });
    expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(2);

    const { reachedTarget } = pressKey(paneInput(container), "w", {
      meta: true,
      shift: true,
    });

    expect(reachedTarget).toBe(false);
    expect(useWorkspace.getState().tabs).toEqual([]);
    expect(useWorkspace.getState().panes).toEqual({});
    // The workspace is still usable rather than in a state with a selected tab that
    // does not exist, and it says what to press.
    expect(container.textContent).toContain("No panes open");
  });

  it("still closes one pane on ⌘W, and the tab only because it was its last", async () => {
    // The control for the test above. ⇧⌘W would have passed it by being ⌘W, and the
    // binding that was already there has to keep meaning what it meant.
    const { container } = await mountApp();
    await act(async () => {
      useWorkspace.getState().splitFocusedPane("row", {
        id: "pane-sibling",
        title: "Shell",
        cwd: ".",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
      });
    });

    expect(pressKey(paneInput(container), "w", { meta: true }).reachedTarget).toBe(false);

    expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(1);
    expect(useWorkspace.getState().tabs).toHaveLength(1);

    expect(pressKey(paneInput(container), "w", { meta: true }).reachedTarget).toBe(false);

    expect(useWorkspace.getState().panes).toEqual({});
    expect(useWorkspace.getState().tabs).toEqual([]);
  });

  it("consumes a chord it does implement, and does the thing", async () => {
    // The control for all of the above: a handler that consumed nothing would pass
    // every test in this block and leave the product with no shortcuts at all.
    const { container } = await mountApp();
    const before = Object.keys(useWorkspace.getState().panes).length;

    const { reachedTarget } = pressKey(paneInput(container), "t", { meta: true });

    expect(reachedTarget).toBe(false);
    expect(Object.keys(useWorkspace.getState().panes).length).toBe(before + 1);
  });
});

/**
 * ⌥⇧⌘T, which has to produce the pane it says it produces.
 *
 * These are the only tests in this file that assert on what a chord *made*, rather
 * than on where the keystroke went. They belong here anyway: the chord is the only
 * route to `pane.duplicate` — the palette does not dispatch keymap actions — so the
 * key press is the product's own path to it rather than a way of reaching a function.
 */
describe("duplicating a pane", () => {
  /** Give the pane ⌥⇧⌘T will act on the profile it is supposed to carry. */
  function seedActivePane(fields: Partial<Pane>): string {
    const paneId = useWorkspace.getState().tabs[0]?.activePaneId;
    if (!paneId) throw new Error("mountApp left no pane, so there is none to duplicate");
    act(() => {
      useWorkspace.setState((s) => ({
        panes: { ...s.panes, [paneId]: { ...s.panes[paneId]!, ...fields } },
      }));
    });
    return paneId;
  }

  /** The pane the split just made, which is the one it left focused. */
  function duplicate(sourceId: string): Pane {
    const s = useWorkspace.getState();
    const activeId = s.tabs[0]?.activePaneId;
    expect(Object.keys(s.panes)).toHaveLength(2);
    expect(activeId).not.toBe(sourceId);
    return s.panes[activeId!]!;
  }

  it("opens nothing for a pane on a host this window has no command to reach", async () => {
    const { container } = await mountApp();
    seedActivePane({ title: "build-box", cwd: "/srv/app", remote: true, tmuxCc: { connectionId: "cc_1" } });
    pressKey(paneInput(container), "t", { meta: true, alt: true, shift: true });
    expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(1);
    expect(useWorkspace.getState().notices.join(" ")).toContain("Nothing was duplicated");
  });

  it("opens another ssh session, rather than a local shell wearing its name", async () => {
    // The defect this covers, in full: duplicate built its pane with `makePane`, which
    // sets id, title, cwd and nothing else. `program`, `args`, `env` and `remote` are
    // the entire difference between an `ssh prod` pane and a login shell, so ⌥⇧⌘T on a
    // remote pane opened a local one called "Shell" and said nothing about it.
    const { container } = await mountApp();
    const sourceId = seedActivePane({
      title: "prod",
      cwd: "/srv/app",
      program: "ssh",
      args: ["prod"],
      env: [["LC_ALL", "C"]],
      remote: true,
      threadId: "thread-under-way",
      oscTitle: "vim README.md",
      bell: true,
      exited: true,
      exitCode: 130,
      restoreKey: "pane_from_the_last_run",
    });

    const { reachedTarget } = pressKey(paneInput(container), "t", {
      meta: true,
      alt: true,
      shift: true,
    });
    expect(reachedTarget).toBe(false);

    const copy = duplicate(sourceId);
    expect(copy.program).toBe("ssh");
    expect(copy.args).toEqual(["prod"]);
    expect(copy.env).toEqual([["LC_ALL", "C"]]);
    expect(copy.cwd).toBe("/srv/app");
    expect(copy.remote).toBe(true);
    expect(copy.title).toBe("prod");

    // A Thread is one agent session. Attributing a second pane to it would have both
    // panes' Blocks counted against it by `builder.set_thread`.
    expect(copy.threadId).toBeNull();
    // Saved output belongs to the pane it was recorded for; a shared key would have
    // this pane print scrollback no process of its own ever wrote.
    expect(copy.restoreKey).toBeUndefined();
    // And everything describing a process this pane does not have yet.
    expect(copy.oscTitle).toBeUndefined();
    expect(copy.bell).toBe(false);
    expect(copy.exited).toBe(false);
    expect(copy.exitCode).toBeNull();

    // The pane it copied is untouched — this is a duplicate, not a move.
    const source = useWorkspace.getState().panes[sourceId]!;
    expect(source.threadId).toBe("thread-under-way");
    expect(source.program).toBe("ssh");
  });

  it("still opens a plain shell when the pane it duplicates is a plain shell", async () => {
    // The control. Copying the source record wholesale would pass the test above while
    // dragging a `program` onto every ordinary duplicate, and the common case is a
    // pane that has none: absent means "the user's login shell", and a copy that
    // invented a value here would launch something the original never ran.
    const { container } = await mountApp();
    const sourceId = seedActivePane({ cwd: "/work/tervin" });

    pressKey(paneInput(container), "t", { meta: true, alt: true, shift: true });

    const copy = duplicate(sourceId);
    expect(copy.title).toBe("Shell");
    expect(copy.cwd).toBe("/work/tervin");
    expect(copy.program).toBeUndefined();
    expect(copy.args).toBeUndefined();
    expect(copy.env).toBeUndefined();
    expect(copy.remote).toBeUndefined();
    expect(copy.threadId).toBeNull();
  });

  it("declines the chord when there is no pane to duplicate", async () => {
    // ⌘W until the workspace is empty, which is a state the product reaches — it draws
    // "No panes open" there. Duplicate has no source then, and the tempting fallback of
    // opening a fresh shell in the project root would be ⌘T answering another chord's
    // name. Declining leaves the workspace as it was rather than adding a pane no tab
    // owns, which is what splitting with no active tab produces.
    const { container } = await mountApp();
    pressKey(paneInput(container), "w", { meta: true });
    expect(useWorkspace.getState().panes).toEqual({});

    const { reachedTarget } = pressKey(document.body, "t", { meta: true, alt: true, shift: true });

    expect(reachedTarget).toBe(true);
    expect(useWorkspace.getState().panes).toEqual({});
    expect(useWorkspace.getState().tabs).toEqual([]);
    expect(container.textContent).toContain("No panes open");
  });
});

/**
 * ⇧⌘I, which has to arrive somewhere the composer is.
 *
 * `thread.new` used to end in two calls — `setSurface("agents")` and a second one
 * through `setInspectorTab("thread")`, a leftover of the rail-and-inspector model
 * that resolved to the same surface. Deleting the leftover leaves the first call
 * carrying the whole behaviour on its own, so this is the test that says what the
 * chord is for rather than which function it happened to reach: a Thread is
 * deselected *and* the surface holding the composer is on screen. Either half alone
 * is a chord that looks like it worked and did not.
 */
describe("starting a Thread from the keyboard", () => {
  it("deselects_the_running_thread_and_shows_the_surface_with_the_composer", async () => {
    const { container } = await mountApp();
    // A Thread already selected, which is the case the chord exists for: a second
    // Thread could not be started at all while the first held the composer.
    act(() => {
      useWorkspace.setState({
        surface: "terminal",
        activeThreadId: "thr_running",
        threads: {
          thr_running: {
            id: "thr_running",
            profileId: "p1",
            runtimeId: "claude-code",
            title: "a Thread already running",
            state: "executing",
            events: [],
            capabilities: null,
            permissions: null,
            paneId: null,
            info: null,
          },
        },
      });
    });

    const { reachedTarget } = pressKey(paneInput(container), "i", {
      meta: true,
      shift: true,
    });

    // Consumed, because it is implemented — an unhandled ⇧⌘I would go to the shell.
    expect(reachedTarget).toBe(false);
    expect(useWorkspace.getState().activeThreadId).toBeNull();
    expect(useWorkspace.getState().surface).toBe("agents");
  });
});
/**
 * ⇧⌘E, which is what makes the explorer column chrome rather than a Settings row.
 *
 * Like the ⇧⌘T block above, these assert on what the chord *made*. The column has
 * existed since the first commit, defaulted off, and was reachable only through
 * Settings → Appearance — a mouse route to a piece of workspace chrome, in a product
 * whose own keymap comment says a keyboard-first product where some action is
 * mouse-only is not keyboard-first. The claim is the whole route: the keystroke is
 * consumed, the column is on screen, and the same chord puts it away.
 */
describe("the explorer column from the keyboard", () => {
  it("the_explorer_column_is_reachable_from_the_keyboard", async () => {
    const { container } = await mountApp();
    expect(useWorkspace.getState().appearance.explorerVisible).toBe(false);
    expect(container.querySelector('[data-testid="explorer-column"]')).toBeNull();

    // From inside a pane, which is where the keyboard usually is: a global chord is
    // resolved there too when no terminal binding matches it.
    const shown = pressKey(paneInput(container), "e", { meta: true, shift: true });

    expect(shown.reachedTarget).toBe(false);
    expect(useWorkspace.getState().appearance.explorerVisible).toBe(true);
    expect(container.querySelector('[data-testid="explorer-column"]')).toBeTruthy();

    // A toggle rather than a one-shot: the second press is the way back.
    const hidden = pressKey(paneInput(container), "e", { meta: true, shift: true });

    expect(hidden.reachedTarget).toBe(false);
    expect(useWorkspace.getState().appearance.explorerVisible).toBe(false);
    expect(container.querySelector('[data-testid="explorer-column"]')).toBeNull();
  });

  it("showing_the_column_from_another_surface_puts_the_terminal_surface_on_screen", async () => {
    // The column is drawn inside the terminal surface, so a reveal from anywhere else
    // would otherwise flip a setting and show nothing — the silent control
    // `docs/DESIGN.md` rejects, reached by keyboard. Hiding is asymmetric the way
    // switching broadcast off is: the preference flips wherever you are, and there is
    // no arrival to show, so nobody is yanked off the surface they were reading.
    const { container } = await mountApp();
    act(() => useWorkspace.getState().setSurface("agents"));

    const shown = pressKey(document.body, "e", { meta: true, shift: true });

    expect(shown.reachedTarget).toBe(false);
    expect(useWorkspace.getState().surface).toBe("terminal");
    expect(useWorkspace.getState().appearance.explorerVisible).toBe(true);
    expect(container.querySelector('[data-testid="explorer-column"]')).toBeTruthy();

    act(() => useWorkspace.getState().setSurface("agents"));
    const hidden = pressKey(document.body, "e", { meta: true, shift: true });

    expect(hidden.reachedTarget).toBe(false);
    expect(useWorkspace.getState().appearance.explorerVisible).toBe(false);
    expect(useWorkspace.getState().surface).toBe("agents");
  });
});
