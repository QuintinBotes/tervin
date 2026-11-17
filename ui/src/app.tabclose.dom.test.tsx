/**
 * @vitest-environment jsdom
 *
 * Closing a tab, and what Tervin is allowed to say about what was in it.
 *
 * A tab used to disappear only as a side effect: `removePane` drops a tab whose last
 * pane has gone, so ⌘W ended a single-pane tab and a tab holding a split had no way to
 * be closed at all. ⇧⌘W and the ✕ in the strip are the explicit route, and both go
 * through one function so the question below is asked the same way whichever was used.
 *
 * The question is the part worth testing. Tervin has no foreground-process knowledge —
 * no process table, no `tcgetpgrp` — so "is something running in this tab" is not a
 * question it can answer. What it has is the running-Block registry: commands a shell
 * with Tervin's hook installed reported starting and has not reported ending. That
 * makes three states rather than two, and the dialog has to keep them apart:
 *
 *   - a command seen start and not seen end — named, exactly, as it was recorded;
 *   - a shell running without the hook — reported as *not observed*, which is not the
 *     same as observed to be idle, and is the case where a silent close would be a
 *     claim Tervin cannot support;
 *   - no shell at all — nothing to ask about, and the tab closes without a dialog.
 *
 * The registry is fed here through the same `block://started` subscription the product
 * uses, delivered to whatever actually subscribed, so a handler that stopped filtering
 * or filtered on the wrong id fails here rather than passing on a fixture. `pty_spawn`
 * has no Rust behind it in this lane and answers in the shape the backend defines; the
 * arrangement is `app.background.dom.test.tsx`'s, for the reason given there.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent } from "@testing-library/react";
import * as api from "./lib/api";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import { useWorkspace, type Pane } from "./lib/store";
import { leaf } from "./lib/panes";

/** Every handler currently subscribed, by event name. */
let listeners: Map<string, Set<(payload: unknown) => void>>;
/** The directory each spawned pane was opened in, in spawn order. */
let spawnedIn: string[];
/** Backend pane ids `pty_close` was called with. */
let closed: string[];

/** The directory `App`'s own `makePane` gives a fresh pane when nothing is known. */
const FIRST_PANE = ".";
/** A second tab's pane, somewhere else so its spawn and its shell are identifiable. */
const SECOND_TAB_PANE = "/second";
/**
 * A pane whose shell Tervin has no hook for.
 *
 * The directory is the switch because it is the only thing `pty_spawn` is given that
 * the test controls; the product does not decide integration by path.
 */
const HOOKLESS_PANE = "/hookless";

/** What the backend says about a shell it could not inject into. */
const HOOKLESS_NOTE =
  "Commands in this pane will not be captured as Blocks: Tervin has no shell hook for csh.";

function backend(): void {
  listeners = new Map();
  spawnedIn = [];
  closed = [];

  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const set = listeners.get(event) ?? new Set();
    set.add(handler as (payload: unknown) => void);
    listeners.set(event, set);
    return Promise.resolve(() => {
      set.delete(handler as (payload: unknown) => void);
    });
  });

  vi.spyOn(api, "ptySpawn").mockImplementation(async (request) => {
    const key = request.cwd ?? "";
    spawnedIn.push(key);
    const hookless = key === HOOKLESS_PANE;
    return {
      pane_id: `backend-${key}`,
      shell: hookless ? "csh" : "zsh",
      integration_installed: !hookless,
      integration_note: hookless ? HOOKLESS_NOTE : null,
    };
  });

  vi.spyOn(api, "ptyClose").mockImplementation(async (paneId) => {
    closed.push(paneId);
  });

  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
}

/** Deliver a backend event to everything listening for it. */
async function emit(event: string, payload: unknown): Promise<void> {
  await act(async () => {
    for (const handler of listeners.get(event) ?? []) handler(payload);
  });
  await settle();
}

/**
 * Let the browser catch up.
 *
 * The pane starts its shell from a pair of frame callbacks, so this drains the timer
 * queue rather than waiting a duration. A ceiling, not an expectation.
 */
async function settle(ticks = 4): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

/** Wait until `count` panes have spawned, or fail saying how far it got. */
async function panesReady(count: number): Promise<void> {
  for (let i = 0; i < 60 && spawnedIn.length < count; i++) await settle(1);
  if (spawnedIn.length < count) {
    throw new Error(`only ${spawnedIn.length} of ${count} panes called pty_spawn`);
  }
  // One more round for the `.then` that records the backend's pane id and the note.
  await settle();
}

/** A `block://started` payload, in the shape the pane filters on. */
function started(over: Partial<api.BlockSummary> = {}): api.BlockSummary {
  return {
    id: "blk_sleep",
    pane_id: `backend-${FIRST_PANE}`,
    thread_id: null,
    command: "sleep 30",
    cwd: "/proj",
    host: "local",
    project: "proj",
    started_at: new Date().toISOString(),
    duration_ms: null,
    exit_code: null,
    status: "running",
    bookmarked: false,
    tags: [],
    note: null,
    output_total: 0,
    output_truncated: false,
    git_branch: "main",
    error_count: 0,
    warning_count: 0,
    tests: null,
    ports: [],
    preview: "",
    ...over,
  };
}

/** Open a tab with one pane in the named directory, and hand back its tab id. */
async function tabWithPane(cwd: string, paneId: string): Promise<string> {
  const pane: Pane = {
    id: paneId,
    title: "Shell",
    cwd,
    threadId: null,
    exited: false,
    exitCode: null,
    bell: false,
  };
  // Read before the act, not after: by the time it returns the new pane may already
  // have spawned, and waiting for one more than that would wait for a pane nobody asked
  // for and fail on the timeout.
  const before = spawnedIn.length;
  let tabId = "";
  await act(async () => {
    const store = useWorkspace.getState();
    tabId = store.addTab();
    store.addPane(pane, tabId);
  });
  await panesReady(before + 1);
  return tabId;
}

/** The close question, or null when nothing is asking. */
function dialog(container: HTMLElement): HTMLElement | null {
  return container.querySelector<HTMLElement>('[aria-label="Confirm closing a tab"]');
}

/** A button inside the dialog, by its exact label. */
function dialogButton(container: HTMLElement, label: string): HTMLElement {
  const found = [...(dialog(container)?.querySelectorAll("button") ?? [])].find(
    (b) => b.textContent === label,
  );
  if (!found) throw new Error(`the dialog has no “${label}” button`);
  return found;
}

/** Where a keystroke in a pane actually lands: xterm's own hidden textarea. */
function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal context to test");
  return input;
}

/** Press ⇧⌘W the way a user does, at the pane that holds focus. */
function closeTabChord(container: HTMLElement): { reachedTarget: boolean } {
  return pressKey(paneInput(container), "w", { meta: true, shift: true });
}

/** ⌘W, which closes one pane rather than the tab around it. */
function closePaneChord(container: HTMLElement): { reachedTarget: boolean } {
  return pressKey(paneInput(container), "w", { meta: true });
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
});

// `App` listens on `window` with capture, so a surviving instance would answer the
// next test's keys as well as its own.
afterEach(cleanup);

describe("a tab with nothing running in it", () => {
  it("closes_without_a_question_and_ends_the_shell_it_held", async () => {
    // The common case, and the reason the dialog is conditional: a tab of idle prompts
    // that needed confirming would train people to dismiss the dialog unread, which is
    // exactly what makes the running-command case above worthless.
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    const { reachedTarget } = closeTabChord(container);

    expect(reachedTarget).toBe(false);
    expect(dialog(container)).toBeNull();
    expect(useWorkspace.getState().tabs).toEqual([]);
    // The footer says closing the tab ends its shells. This is that claim.
    expect(closed).toEqual([`backend-${FIRST_PANE}`]);
  });

  it("takes_every_pane_in_a_split_with_it", async () => {
    // The gap ⌘W could not fill. `removePane` closes one pane and a tab with panes left
    // survives, so a split tab had no route to closing at all.
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await act(async () => {
      useWorkspace.getState().splitFocusedPane("row", {
        id: "pane-sibling",
        title: "Shell",
        cwd: "/sibling",
        threadId: null,
        exited: false,
        exitCode: null,
        bell: false,
      });
    });
    await panesReady(2);
    // Splitting re-parents the first pane: `PaneTree` returns a `PaneLeaf` for a leaf
    // root and a `div` for a split one, so React replaces rather than moves it and the
    // pane remounts. Measured here at this point, `pty_close` has already been called
    // once for the original shell and `pty_spawn` three times for two panes — the split
    // restarted the pane it split. That is a real defect and it is not this slice's;
    // the baseline is taken so the assertion below is a claim about closing the tab
    // rather than about a count that happens to come out right.
    const beforeClose = closed.length;

    closeTabChord(container);

    expect(useWorkspace.getState().tabs).toEqual([]);
    expect(useWorkspace.getState().panes).toEqual({});
    expect(closed.slice(beforeClose).sort()).toEqual([
      `backend-${FIRST_PANE}`,
      "backend-/sibling",
    ]);
  });
});

describe("a tab holding a command Tervin saw start", () => {
  it("asks_first_and_names_the_command_it_saw", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await emit("block://started", started());

    closeTabChord(container);

    const asked = dialog(container);
    expect(asked).not.toBeNull();
    // The command text as recorded, not a count and not a category. "One command is
    // still running" is not enough to decide with.
    expect(asked!.textContent).toContain("sleep 30");
    expect(useWorkspace.getState().tabs).toHaveLength(1);
    expect(closed).toEqual([]);
  });

  it("leaves_the_tab_its_panes_and_its_shell_when_the_answer_is_cancel", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await emit("block://started", started());
    closeTabChord(container);

    await act(async () => {
      fireEvent.click(dialogButton(container, "Cancel"));
    });

    expect(dialog(container)).toBeNull();
    expect(useWorkspace.getState().tabs).toHaveLength(1);
    expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(1);
    // The shell is untouched, which is the whole point of having asked.
    expect(closed).toEqual([]);
    expect(Object.keys(useWorkspace.getState().runningBlocks)).toHaveLength(1);
  });

  it("closes_the_tab_and_stops_reporting_the_command_when_the_answer_is_yes", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await emit("block://started", started());
    closeTabChord(container);

    await act(async () => {
      fireEvent.click(dialogButton(container, "Close tab"));
    });

    expect(dialog(container)).toBeNull();
    expect(useWorkspace.getState().tabs).toEqual([]);
    expect(closed).toEqual([`backend-${FIRST_PANE}`]);
    // A command whose pane has gone cannot still be observed, so it must not be left
    // pinned in the registry marking a tab that no longer exists.
    expect(useWorkspace.getState().runningBlocks).toEqual({});
  });

  it("takes_the_keyboard_so_escape_answers_the_question_and_not_the_shell", async () => {
    // `overlayOpen` is the single guard, and the dialog is in it. Without that, Escape
    // aimed at the dialog reaches the program in the pane instead — and the dialog,
    // having no other dismissal on the keyboard, would be stuck open.
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await emit("block://started", started());
    closeTabChord(container);

    const { reachedTarget } = pressKey(paneInput(container), "Escape");

    expect(reachedTarget).toBe(false);
    expect(dialog(container)).toBeNull();
    expect(useWorkspace.getState().tabs).toHaveLength(1);
  });
});

describe("a tab whose shell Tervin has no hook for", () => {
  it("says_it_was_not_observed_rather_than_closing_as_though_it_were_idle", async () => {
    // The honesty case. This pane has a live shell and no way to report a command
    // start, so an empty running list is an absence of evidence rather than evidence of
    // absence — and closing quietly would present the second as the first.
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    const hooklessTab = await tabWithPane(HOOKLESS_PANE, "pane-hookless");
    await act(async () => {
      useWorkspace.getState().setActiveTab(hooklessTab);
    });

    closeTabChord(container);

    const asked = dialog(container);
    expect(asked).not.toBeNull();
    expect(asked!.textContent).toContain("was not observed");
    // The pane's own sentence about why, rather than a paraphrase written here.
    expect(asked!.textContent).toContain(HOOKLESS_NOTE);
    expect(useWorkspace.getState().tabs).toHaveLength(2);
  });

  it("does_not_ask_about_a_tab_whose_panes_have_never_started_a_shell", async () => {
    // A tab that has never been on screen has no terminal mounted and no shell running,
    // which reads through the same three-state check as "no hook" and must not come out
    // the same. Asking here would put a dialog in front of every tab in a restored
    // session, which is the failure mode that makes people stop reading dialogs.
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    // A tab that exists and has never been selected, which is what every tab but one
    // is immediately after a session restore. Written into the store directly because
    // going through `addTab` would select it, and being selected is precisely the thing
    // that mounts a terminal and starts a shell.
    await act(async () => {
      useWorkspace.setState((s) => ({
        tabs: [
          ...s.tabs,
          {
            id: "tab-unopened",
            title: "Shell",
            titlePinned: false,
            root: leaf("pane-unopened"),
            activePaneId: "pane-unopened",
            zoomedPaneId: null,
          },
        ],
        panes: {
          ...s.panes,
          "pane-unopened": {
            id: "pane-unopened",
            title: "Shell",
            cwd: "/unopened",
            threadId: null,
            exited: false,
            exitCode: null,
            bell: false,
          },
        },
      }));
    });
    await settle();
    expect(spawnedIn).not.toContain("/unopened");

    const strip = [...container.querySelectorAll<HTMLElement>('[data-testid="surface-area"] [role="tab"]')];
    await act(async () => {
      fireEvent.click(strip[1]!.querySelector("[data-tab-close]")!);
    });

    expect(dialog(container)).toBeNull();
    expect(useWorkspace.getState().tabs.map((t) => t.id)).not.toContain("tab-unopened");
  });
});

describe("the ✕ in the tab strip", () => {
  it("appears_on_the_tab_under_the_pointer_rather_than_on_all_of_them", async () => {
    // Twenty tabs each wearing a cross is a row of crosses. The selected tab has none at
    // rest either, as the design draws it (spec 048); the pointer or the keyboard shows one.
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await tabWithPane(SECOND_TAB_PANE, "pane-second");
    await act(async () => {
      useWorkspace.getState().setActiveTab(useWorkspace.getState().tabs[0]!.id);
    });

    const tabs = [...container.querySelectorAll<HTMLElement>('[data-testid="surface-area"] [role="tab"]')];
    const background = tabs[1]!;
    const cross = background.querySelector<HTMLElement>("[data-tab-close]")!;
    expect(cross.style.visibility).toBe("hidden");
    expect(tabs[0]!.querySelector<HTMLElement>("[data-tab-close]")!.style.visibility).toBe(
      "hidden",
    );

    await act(async () => {
      fireEvent.mouseEnter(background);
    });

    expect(
      background.querySelector<HTMLElement>("[data-tab-close]")!.style.visibility,
    ).toBe("visible");
  });

  it("closes_the_tab_it_sits_on_without_selecting_that_tab_first", async () => {
    // The click has to stop at the ✕: the tab underneath it is a `role="tab"` button
    // whose own handler selects the tab. A background tab with something running is
    // where that shows — the answer is a dialog rather than a close, so a click that
    // reached the tab as well would move the workspace to the tab it is asking about.
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    const second = await tabWithPane(SECOND_TAB_PANE, "pane-second");
    await emit("block://started", started({ pane_id: `backend-${SECOND_TAB_PANE}` }));
    const first = useWorkspace.getState().tabs[0]!.id;
    await act(async () => {
      useWorkspace.getState().setActiveTab(first);
    });

    const background = [...container.querySelectorAll<HTMLElement>('[data-testid="surface-area"] [role="tab"]')][1]!;
    await act(async () => {
      fireEvent.click(background.querySelector("[data-tab-close]")!);
    });

    expect(dialog(container)).not.toBeNull();
    expect(useWorkspace.getState().activeTabId).toBe(first);
    expect(useWorkspace.getState().tabs.map((t) => t.id)).toContain(second);
  });
});

describe("the last tab", () => {
  it("leaves_a_workspace_that_still_says_what_to_press_and_answers_it", async () => {
    // A window with no tabs is the empty state, not a broken one. `activeTabId` goes to
    // null rather than to a tab that is not there, which is what the empty state and the
    // next ⌘T both depend on.
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    closeTabChord(container);

    expect(useWorkspace.getState().activeTabId).toBeNull();
    expect(container.textContent).toContain("No panes open");

    pressKey(document.body, "t", { meta: true });
    await panesReady(2);

    expect(useWorkspace.getState().tabs).toHaveLength(1);
    expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(1);
    expect(container.textContent).not.toContain("No panes open");
  });
});

describe("closing one pane with Command-W", () => {
  it("asks_before_killing_a_pane_with_a_command_still_running_in_it", async () => {
    // The defect, and the asymmetry that made it worse than it sounds. ⌘⇧W takes a whole
    // tab and has always confirmed; ⌘W takes one pane, is the far more frequent press,
    // and removed it on the keystroke with the PTY closing behind it. So the gesture that
    // destroys less was the one that destroyed a running build without a word.
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await emit("block://started", started());

    closePaneChord(container);

    const asked = dialog(container);
    expect(asked, "Command-W killed a pane with a command running and asked nothing").not.toBeNull();
    // The command as recorded, for the reason the tab case gives: "something is running"
    // is not enough to decide with.
    expect(asked!.textContent).toContain("sleep 30");
    // And nothing has happened yet. A dialog raised after the pane is gone is a notice.
    expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(1);
  });

  it("answers_the_question_as_a_pane_rather_than_as_the_tab_around_it", async () => {
    // The half that says the generalised dialog acts on the right unit: it is one
    // component for two scopes now, so confirming a pane question by closing the tab
    // would pass every assertion about the dialog merely appearing.
    //
    // The scope is proven by the button, and `dialogButton` is what makes that an
    // assertion rather than a comment: it throws on a label it cannot find, so reading
    // "Close pane" here fails against a dialog still offering "Close tab".
    //
    // The tab going too is not a second scope leaking in. `removePane` drops a tab whose
    // root it just emptied, so the last pane in a tab takes the tab with it either way,
    // and `takes_every_pane_in_a_split_with_it` above is where the two gestures genuinely
    // differ. Asserted as what happens rather than as what would be tidier.
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await emit("block://started", started());
    closePaneChord(container);

    await act(async () => {
      fireEvent.click(dialogButton(container, "Close pane"));
    });

    expect(useWorkspace.getState().panes).toEqual({});
    expect(closed).toEqual([`backend-${FIRST_PANE}`]);
  });

  it("leaves_the_pane_running_when_the_question_is_cancelled", async () => {
    backend();
    const { container } = await mountApp();
    await panesReady(1);
    await emit("block://started", started());
    closePaneChord(container);

    await act(async () => {
      fireEvent.click(dialogButton(container, "Cancel"));
    });

    expect(dialog(container)).toBeNull();
    expect(Object.keys(useWorkspace.getState().panes)).toHaveLength(1);
  });

  it("closes_a_quiet_pane_outright_rather_than_asking_about_nothing", async () => {
    // The ordinary press, unchanged. A confirmation on every ⌘W would be the fix that
    // makes the product worse than the bug did: the question has to be rare enough that
    // seeing it means something.
    backend();
    const { container } = await mountApp();
    await panesReady(1);

    closePaneChord(container);

    expect(dialog(container)).toBeNull();
    expect(useWorkspace.getState().panes).toEqual({});
  });
});
