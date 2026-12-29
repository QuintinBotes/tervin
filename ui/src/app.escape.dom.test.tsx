/**
 * @vitest-environment jsdom
 *
 * Escape closes every overlay that takes the keyboard, and the four that it did not.
 *
 * `overlayOpen()` is the single guard: while it answers true the terminal has given up
 * the keyboard, `keyContextFor` resolves in the `overlay` context, and Escape resolves
 * to `overlay.close`. That handler runs on `window` in capture and consumes the key, so
 * an Escape branch written inside an overlay's own field is never reached. `App.tsx`
 * says this about four of the overlays it closes, and each note is correct.
 *
 * The defect is what follows from those two facts together. An overlay that
 * `overlayOpen` counts and `overlay.close` does not close is an overlay Escape cannot
 * leave: the key is resolved, consumed, and closes nothing, while the terminal beneath
 * stays muted because the guard still answers true. The panel sits there and the one key
 * everybody presses to get out of a dialog does nothing at all. `workspaceDirOpen` was
 * fixed for exactly this and its comment in `App.tsx` describes the symptom precisely.
 *
 * Four more had it: the directory jump (⌘J, reported from the running app), command
 * history, saved commands, and connections. Two of the four have a query field, which is
 * the case that reads worst, because the field holds the keyboard and looks like it
 * should answer.
 *
 * **This file is written as the rule rather than as five more cases.** The list below is
 * derived from `overlayOpen` itself, so an overlay added to that function and forgotten
 * in `overlay.close` fails here without anybody remembering to come back. That is the
 * whole reason the bug happened five times: each fix was a line, and nothing held the
 * pair together.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup } from "@testing-library/react";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace } from "./app.harness";
import { overlayOpen, useWorkspace } from "./lib/store";
import { WORKTREE_TAB } from "./lib/templates";

/**
 * Where a keystroke in a pane actually lands.
 *
 * xterm puts a hidden textarea inside the surface and reads the terminal's input from
 * it, so this is the real target rather than a stand-in for one. Copied from
 * `app.keys.dom.test.tsx` rather than shared, because it is three lines and the harness
 * is the file every mounting test in this lane already imports.
 */
function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal context to test");
  return input;
}

beforeAll(installBrowserGaps);
beforeEach(resetWorkspace);
afterEach(cleanup);

/**
 * Every overlay this file drives, as the store call that opens it.
 *
 * Hand-written, and the assertion below is what stops that being a weakness: the set of
 * names here is compared against the fields `overlayOpen` actually reads, so a new
 * overlay is a failure in `every_overlay_the_guard_counts_is_driven_here` rather than a
 * silent gap. The four excluded are excluded by argument, not by omission, and each says
 * why on its own line.
 */
const OVERLAYS: { field: string; open: () => void }[] = [
  { field: "paletteOpen", open: () => useWorkspace.getState().setPalette(true) },
  { field: "searchOpen", open: () => useWorkspace.getState().setSearch(true) },
  { field: "universalSearchOpen", open: () => useWorkspace.getState().setUniversalSearch(true) },
  { field: "connectionsOpen", open: () => useWorkspace.getState().setConnections(true) },
  { field: "savedCommandsOpen", open: () => useWorkspace.getState().setSavedCommands(true) },
  { field: "savedPromptsOpen", open: () => useWorkspace.getState().setSavedPrompts(true) },
  { field: "webPageOpen", open: () => useWorkspace.getState().setWebPage(true) },
  { field: "keptSignIns", open: () => useWorkspace.setState({ keptSignIns: { address: "a.test", problem: null } }) },
  {
    field: "hostText",
    open: () =>
      useWorkspace.setState({
        hostText: {
          session: "tervin-0123456789ab",
          host: "build-1", title: "a.txt", line: null,
          answer: { found: { kind: "file", text: "a\n" }, notes: [], at: "2026-12-28T10:00:00Z" },
        },
      }),
  },
  { field: "workspaceDirOpen", open: () => useWorkspace.getState().setWorkspaceDirOpen(true) },
  { field: "workflowsOpen", open: () => useWorkspace.getState().setWorkflowsOpen(true) },
  { field: "notebooksOpen", open: () => useWorkspace.getState().setNotebooksOpen(true) },
  { field: "commandHistoryOpen", open: () => useWorkspace.getState().setCommandHistory(true) },
  { field: "describeCommandOpen", open: () => useWorkspace.getState().setDescribeCommand(true) },
  {
    field: "commandFile",
    open: () =>
      useWorkspace.setState({
        commandFile: {
          id: 1, path: "/w/a.command", target: null, text: "true\n", refused: null,
          from_internet: null, rules: null, line: "/w/a.command", cwd: "/w", seal: "s",
        },
      }),
  },
  { field: "tabTemplate", open: () => useWorkspace.getState().openLayout(WORKTREE_TAB) },
  { field: "directoryJumpOpen", open: () => useWorkspace.getState().setDirectoryJump(true) },
  { field: "pasteHistoryOpen", open: () => useWorkspace.getState().setPasteHistory(true) },
  { field: "referenceOpen", open: () => useWorkspace.getState().setReference(true) },
  { field: "welcomeOpen", open: () => useWorkspace.getState().setWelcome(true) },
  { field: "profileMenuOpen", open: () => useWorkspace.getState().setProfileMenu(true) },
  {
    // As `lib/cover` opens it: the answer takes the question away.
    field: "pendingCopy",
    open: () => {
      const { setPendingCopy } = useWorkspace.getState();
      setPendingCopy(() => setPendingCopy(null));
    },
  },
];

/**
 * The overlays deliberately not driven above, each with the reason.
 *
 * `markdownFile` and `completionMenu` are not booleans, and `pendingClose` is a question
 * rather than a panel: Escape answers it, and what that answer *means* is argued at its
 * own call site in `App.tsx` and asserted in its own file. What this file is about is the
 * mechanical pairing, so a value-carrying overlay would only make the loop below take a
 * shape that hides it.
 */
const ARGUED_ELSEWHERE = [
  "markdownFile",
  "completionMenu",
  "pendingClose",
];

describe("Escape leaves every overlay that took the keyboard", () => {
  for (const { field, open } of OVERLAYS) {
    it(`closes_the_${field.replace(/([A-Z])/g, "_$1").toLowerCase()}_overlay`, async () => {
      const { container } = await mountApp();
      act(open);

      // The precondition, and it is half the point: while this is true the terminal is
      // muted and Escape is resolved in the overlay context. An overlay that failed here
      // would be one the guard does not count, which is a different defect.
      expect(overlayOpen(useWorkspace.getState()), `${field} is not counted by overlayOpen`).toBe(
        true,
      );

      const { reachedTarget } = pressKey(paneInput(container), "Escape");

      // Consumed, so it never reached the program underneath.
      expect(reachedTarget).toBe(false);
      // And it actually closed something. Before this file, these two assertions came
      // apart for five overlays: the key was consumed and the panel stayed put.
      expect(
        overlayOpen(useWorkspace.getState()),
        `Escape was consumed and ${field} stayed open, so nothing can dismiss it from the keyboard`,
      ).toBe(false);
    });
  }

  it("every_overlay_the_guard_counts_is_driven_here", () => {
    // What keeps the hand-written list honest. `overlayOpen` is read as source rather
    // than called, because calling it says whether an overlay is open and this asks
    // which overlays exist. A field added to the guard and to nothing else lands here.
    const source = overlayOpen.toString();
    const counted = [...source.matchAll(/state\.([A-Za-z]+)/g)].map((m) => m[1]!);
    const unique = [...new Set(counted)].sort();

    const driven = new Set([...OVERLAYS.map((o) => o.field), ...ARGUED_ELSEWHERE]);
    const missed = unique.filter((field) => !driven.has(field));

    expect(
      missed,
      `overlayOpen counts these and this file does not drive them. An overlay the guard ` +
        `counts but overlay.close does not close is one Escape cannot leave: the key is ` +
        `consumed, the panel stays, and the terminal underneath stays muted. Add it to ` +
        `OVERLAYS, or to ARGUED_ELSEWHERE with the reason.`,
    ).toEqual([]);

    // The guard is genuinely being read, rather than a regex quietly matching nothing.
    expect(unique.length).toBeGreaterThan(12);
  });
});
