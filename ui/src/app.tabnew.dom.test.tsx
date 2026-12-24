/**
 * @vitest-environment jsdom
 *
 * The binding called "New tab" makes a tab.
 *
 * `pane.new` and `tab.new` shared one arm in `runAction`, and that arm was
 * `addPane(makePane())`. So ⌘⇧N, labelled *New tab* in the keymap, in the command
 * palette and in the reference sheet, put a second pane into the tab already on screen.
 * The store's `addTab` had no caller in `runAction` at all.
 *
 * The asymmetry is what makes it worth a file rather than a line. `tab.close` closes a
 * real tab and takes every pane in it, so the pair was wrong in the direction that loses
 * work: ⌘⇧N put a pane beside yours and ⌘⇧W closed both of them.
 *
 * The `+` button was never part of this. It branches on the `newButtonAction`
 * preference and calls `addTab` then `addPane` when that says tab, which is where the
 * correct sequence was already written down. `tab.new` does not read that preference and
 * should not: it is the binding named *New tab*, not a button whose meaning is a
 * setting.
 *
 * The chord is ⌘T since spec 051, as in iTerm2, Ghostty and Warp. It was ⇧⌘N, and ⌘T was
 * New pane, which now has no default chord and is reached here as the palette reaches it.
 */

import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup } from "@testing-library/react";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace } from "./app.harness";
import { runAction } from "./App";
import { useWorkspace } from "./lib/store";

/** xterm's hidden textarea, which is where a keystroke in a pane actually lands. */
function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal context to test");
  return input;
}

beforeAll(installBrowserGaps);
beforeEach(resetWorkspace);
afterEach(cleanup);
// xterm parses on a timer of its own, and one that fires once jsdom is gone fails the whole run.
afterAll(() => new Promise((done) => setTimeout(done, 0)));

describe("the New tab binding", () => {
  it("adds_a_tab_rather_than_a_pane_in_the_tab_already_open", async () => {
    const { container } = await mountApp();
    const before = useWorkspace.getState();
    expect(before.tabs).toHaveLength(1);
    const panesBefore = Object.keys(before.panes).length;

    pressKey(paneInput(container), "t", { meta: true });

    const after = useWorkspace.getState();
    expect(after.tabs, "⌘T is labelled New tab and made no tab").toHaveLength(2);
    // One more pane, not two: the new tab needs one, and the tab that was already open
    // must not have gained one.
    expect(Object.keys(after.panes)).toHaveLength(panesBefore + 1);
  });

  it("makes_the_new_tab_the_active_one_and_gives_it_a_pane_to_be_usable", async () => {
    // `addTab` sets `root: null`, so a tab created without the `addPane` after it is an
    // empty rectangle with no shell in it. Both halves are asserted because the fix is
    // two calls and dropping either one leaves a plausible-looking bug.
    const { container } = await mountApp();

    pressKey(paneInput(container), "t", { meta: true });

    const s = useWorkspace.getState();
    const active = s.tabs.find((t) => t.id === s.activeTabId);
    expect(active, "no tab is active after making one").toBeTruthy();
    expect(active!.id).toBe(s.tabs[s.tabs.length - 1]!.id);
    expect(active!.root, "the new tab has no pane in it").not.toBeNull();
  });

  it("leaves_new_pane_making_a_pane_in_the_tab_that_is_open", async () => {
    // The other half of the split, and the reason the two arms were shared in the first
    // place. Without this, making `tab.new` correct by pointing both at `addTab` would
    // pass every assertion above.
    await mountApp();
    const tabsBefore = useWorkspace.getState().tabs.length;
    const panesBefore = Object.keys(useWorkspace.getState().panes).length;

    const s0 = useWorkspace.getState();
    act(() => void runAction("pane.new", s0.tabs[0]!.activePaneId));

    const s = useWorkspace.getState();
    expect(s.tabs).toHaveLength(tabsBefore);
    expect(Object.keys(s.panes)).toHaveLength(panesBefore + 1);
  });
});
