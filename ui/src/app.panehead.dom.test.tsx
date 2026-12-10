/**
 * @vitest-environment jsdom
 *
 * The line every pane opens with, and the four things it is not allowed to say.
 *
 * Since spec 048's phase 3 the header is the design's (`design/screens/TerminalSplit.html`):
 * the directory, the branch, what the agent is doing, split and close. The pane's name is
 * in it for a screen reader, and what Tervin can see of the shell is the directory's
 * tooltip, one line that does not change shape. `reads` below joins the two, so the claims
 * about what the header says are still claims about one place. It is the only thing on the terminal surface that describes
 * a *pane* rather than reporting what is happening inside one, and every field in it is a
 * claim that can be got wrong in the direction this product cares about: the reference
 * build ends the row `zsh · shell integration on · 3 runs`, and two of those three are
 * facts Tervin holds while the third is not.
 *
 * **The header is drawn on every pane** (it was split-only from R3 until spec 048 moved
 * the folder and branch into it). Most tests here still open a split, because "pane 1"
 * against "pane 2" and the focused mark are claims about a split; the claim about *when*
 * the header exists is its own describe at the foot of this file.
 *
 * So the assertions here are mostly refusals:
 *
 * - **No count of runs.** There is no per-pane total anywhere in the window — `blocks`
 *   is a filtered query over SQLite whose length is a fact about the last query — so the
 *   slot reports what is *running*, which the window watches directly, and says nothing
 *   at all when nothing is.
 * - **No claim about the hook before a session has answered.** "shell integration on"
 *   over a pane whose spawn is still in flight is a capability upgraded on the strength
 *   of configuration, which is the honesty rule's first clause.
 * - **The row does not change shape.** Not when the spawn answers, and not when a
 *   program claims the grid — the well switching to its darker ground must move nothing
 *   the reader was already looking at, and a header that gained or lost a segment in the
 *   same frame would be the one thing on the pane that did.
 *
 * Driven through the real component with a real `Terminal` behind it, and the alternate
 * screen through the real escape sequence rather than a flag, for the reason
 * `terminal-altscreen.dom.test.tsx` gives: the buffer type is xterm's answer and a
 * fixture that set the state itself would be asserting its own fixture.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "./app.harness";
import * as api from "./lib/api";
import { keymapFor } from "./lib/keymap";
import { keyContextFor, useWorkspace, type Pane } from "./lib/store";
import { buildSnapshot, parseSnapshot, planRestore } from "./lib/session";
import { paneUsesAltScreen } from "./components/TerminalPane";

/** What the *first* pane handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null = null;

/** How many sessions have been asked for, so each answer carries a backend id of its own. */
let spawned = 0;

/** What a program sends when it claims the whole terminal, and what it sends giving it back. */
const CLAIMS_THE_GRID = "\x1b[?1049h";
const GIVES_IT_BACK = "\x1b[?1049l";

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that nothing collapses. The header is the subject and a refusal
  // breakpoint would take the pane beside it off screen for a reason this file is not
  // about.
  setWindowWidth(1400);
  // jsdom does not implement it and xterm calls it when a pane takes focus.
  Element.prototype.scrollIntoView = () => {};
});

beforeEach(() => {
  feed = null;
  resetWorkspace();
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  spawned = 0;
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    spawned += 1;
    // The *first* pane's callback, not the last one to spawn. Every test here opens a
    // split, so a plain assignment would leave `feed` pointing at pane 2 while the test
    // holds pane 1's id — bytes written into the header's subject would land in the pane
    // beside it and the wait on them would never come back.
    feed ??= onOutput;
    return {
      pane_id: `backend_head_${spawned}`,
      shell: "zsh",
      integration_installed: true,
      integration_note: null,
    } as Awaited<ReturnType<typeof api.ptySpawn>>;
  });
});

afterEach(cleanup);

/** Every pane header on screen, in the order the panes are drawn. */
function heads(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>('[data-testid="pane-head"]')];
}

/** What one header reads: its text, and the directory's tooltip where the pane's facts are. */
function reads(index = 0): string {
  const head = heads()[index];
  if (!head) throw new Error(`no pane header at ${index}; the surface drew ${heads().length}`);
  return `${head.textContent ?? ""}\n${whereTitle(index)}`;
}

/** The directory's tooltip: the path, the facts joined by middots, then why the last holds. */
function whereTitle(index = 0): string {
  return heads()[index]?.querySelector('[data-testid="pane-head-where"]')?.getAttribute("title") ?? "";
}

/**
 * How many facts the right-hand end of one header is making.
 *
 * The number rather than the words, because the claim three of these tests make is about
 * the row's *shape*: what it says is allowed to change, and how many things are saying it
 * is not — a segment appearing or disappearing moves everything left of it under a reader
 * who was looking at the line.
 */
function factCount(index = 0): number {
  const facts = whereTitle(index).split("\n")[1];
  if (!facts) throw new Error(`no fact line in the header's tooltip at ${index}`);
  return facts.split(" · ").length;
}

/** Where a keystroke in a pane actually lands: xterm's own hidden textarea. */
function paneInput(): Element {
  const input = document.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal to split");
  return input;
}

/** Mount, and wait for the first pane's spawn to have been answered. */
async function openWorkspace(): Promise<string> {
  await mountApp();
  const paneId = useWorkspace.getState().tabs[0]?.activePaneId;
  if (!paneId) throw new Error("the workspace opened with no pane to test");
  await waitFor(() => expect(useWorkspace.getState().panes[paneId]?.backendId).toBeTruthy());
  return paneId;
}

/**
 * A second pane in the tab, for the claims that are about telling two panes apart.
 *
 * Through the chord rather than through the store, for the reason the ordering test below
 * gives: a pane pushed in from outside would be asserting the fixture's own arrangement,
 * and what every test here reads is the row the real split produces. Idempotent — a header
 * on screen means the tab is already split — so a test that calls it twice gets one split,
 * which matters where the fixture helper is called once per case.
 */
async function splitTheTab(): Promise<void> {
  if (heads().length > 1) return;
  const before = useWorkspace.getState().tabs[0]?.activePaneId;
  act(() => {
    pressKey(paneInput(), "d", { meta: true });
  });
  await waitFor(() => expect(heads().length).toBe(2));
  // The keyboard back where it was. A split gives it to the pane it just made, which is
  // right in the product and wrong as a fixture: every test here holds pane 1's id and
  // reads pane 1's header, and a helper that left `activePaneId` on pane 2 would silently
  // point a later `openWorkspace()` at the wrong pane.
  if (before) act(() => useWorkspace.getState().setActivePane(before));
}

describe("what the well's header says about its pane", () => {
  it("names_a_pane_by_its_place_in_the_tab_and_marks_only_the_one_with_the_keyboard", async () => {
    await openWorkspace();
    await splitTheTab();

    // Numbered by the walk over the tab's own tree, which is the order the chords step
    // through — not by mount order, and not by which one is selected.
    expect(reads(0)).toContain("pane 1");
    expect(reads(1)).toContain("pane 2");

    // The word, not only the ring. A state carried by a colour alone is the thing this
    // product's own rule refuses, and the accent outline on the well is exactly that
    // until something beside it says which state it means.
    const focused = heads().filter((head) =>
      head.querySelector('[data-testid="pane-head-focused"]'),
    );
    expect(
      focused.length,
      "the keyboard is in one pane, so exactly one header may say so",
    ).toBe(1);
    expect(focused[0]!.textContent).toContain("focused");
  });

  it("says_what_it_can_see_of_the_shell_before_the_session_has_answered_too", async () => {
    // The state that only exists for a moment and is the one worth holding: Tervin has
    // asked for a session and has not been told anything about it. A slot left empty
    // here, filled in when the spawn lands, is a row that changes shape under the reader
    // — and "shell integration on" here would be a capability claimed from configuration.
    // A held spawn, so the moment between asking for a session and being answered is a
    // state the test can stand still in rather than a race it has to win.
    const held: { answer: (() => void) | null } = { answer: null };
    vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
      feed ??= onOutput;
      await new Promise<void>((resolve) => {
        // The first pane's, which is the one the header under test belongs to. The split
        // below asks for a second session and that one is never answered, which is fine
        // and is not what is being read.
        held.answer ??= resolve;
      });
      return {
        pane_id: "backend_slow",
        shell: "zsh",
        integration_installed: true,
        integration_note: null,
      } as Awaited<ReturnType<typeof api.ptySpawn>>;
    });

    await mountApp();
    await waitFor(() => expect(held.answer).not.toBeNull());
    await splitTheTab();
    expect(reads()).toContain("no session yet");
    expect(reads()).not.toContain("shell integration on");
    const before = factCount();

    await act(async () => {
      held.answer!();
    });
    await waitFor(() => expect(reads()).toContain("shell integration on"));

    // And the row is the same shape it was: the claim changed, the number of things
    // making claims did not.
    expect(factCount()).toBe(before);
  });

  it("reports_what_is_running_and_never_a_total_it_cannot_defend", async () => {
    const paneId = await openWorkspace();
    await splitTheTab();

    // Nothing is running, so the slot is absent rather than drawn as a zero — and there
    // is no total anywhere in the line. The reference build ends this row `· 3 runs`,
    // counted off a list it invented; the store has no per-pane total to answer with.
    expect(reads()).not.toMatch(/\bruns\b/);
    expect(reads()).not.toContain("0 running");

    await act(async () => {
      useWorkspace.getState().noteBlockStarted(paneId, "block-1", "cargo test --workspace");
    });
    await waitFor(() => expect(reads()).toContain("1 running"));

    await act(async () => {
      useWorkspace.getState().clearRunningBlocks(paneId);
    });
    await waitFor(() => expect(reads()).not.toContain("running"));
  });

  it("moves_nothing_in_the_row_when_the_pane_changes_wells", async () => {
    const paneId = await openWorkspace();
    await splitTheTab();
    await waitFor(() => expect(reads()).toContain("shell integration on"));
    const before = factCount();

    await act(async () => {
      feed!(new TextEncoder().encode(CLAIMS_THE_GRID));
    });
    // Waited for rather than assumed: `write` is buffered, so the sequence is a byte in
    // a queue until xterm's parser reaches it.
    await waitFor(() => expect(paneUsesAltScreen(paneId)).toBe(true));

    // The claim about the hook is withdrawn while a program owns the grid — it is true
    // and beside the point, because a program painting the whole screen writes no prompt
    // marks — and what replaces it is what the pane is actually on.
    await waitFor(() => expect(reads()).toContain("alternate screen"));
    expect(reads()).not.toContain("shell integration on");
    expect(
      factCount(),
      "the well switching ground moved a segment of the header with it",
    ).toBe(before);

    await act(async () => {
      feed!(new TextEncoder().encode(GIVES_IT_BACK));
    });
    await waitFor(() => expect(paneUsesAltScreen(paneId)).toBe(false));
    await waitFor(() => expect(reads()).toContain("shell integration on"));
    expect(factCount()).toBe(before);
  });

  it("says_no_prompt_marks_rather_than_going_quiet_about_a_pane_it_cannot_read", async () => {
    const paneId = await openWorkspace();
    await splitTheTab();
    await waitFor(() => expect(reads()).toContain("shell integration on"));

    // What the backend writes when a command has taken the prompt somewhere the hook
    // does not reach. The tooltip carries the two words and, under them, the whole
    // sentence.
    const sentence =
      "Blocks are not forming in this pane: `ssh build-server` is running and no " +
      "prompt marks have arrived from inside it.";
    await act(async () => {
      useWorkspace.getState().setPaneNoBlocks(paneId, sentence);
    });

    await waitFor(() => expect(reads()).toContain("no prompt marks"));
    expect(reads()).not.toContain("shell integration on");
    expect(whereTitle()).toContain(`no prompt marks\n${sentence}`);
  });
});

describe("naming a pane", () => {
  it("wears_the_typed_name_where_the_ordinal_was_and_gives_it_back_when_it_is_cleared", async () => {
    const paneId = await openWorkspace();
    await splitTheTab();
    expect(reads()).toContain("pane 1");

    // The gesture the tab strip uses, so the two things this product lets you name are
    // named the same way.
    await act(async () => {
      fireEvent.doubleClick(
        heads()[0]!.querySelector('[data-testid="pane-head-name"]')!,
      );
    });
    const field = document.querySelector<HTMLInputElement>(
      '[data-testid="pane-head-rename"]',
    );
    if (!field) throw new Error("double-clicking the pane's name opened no field");
    // Seeded with what the pane is called, which for an unnamed pane is empty rather
    // than the ordinal: `pane 1` is what the header falls back to, not a name somebody
    // would want to edit into a different one.
    expect(field.value).toBe("");

    await act(async () => {
      fireEvent.change(field, { target: { value: "build" } });
      fireEvent.keyDown(field, { key: "Enter" });
    });

    expect(useWorkspace.getState().panes[paneId]?.name).toBe("build");
    expect(reads()).toContain("build");
    expect(reads()).not.toContain("pane 1");
    expect(document.querySelector('[data-testid="pane-head-rename"]')).toBeNull();

    // And back, by the same route with an empty name — the way out of a tab's pin
    // spelled the same way, so there is one undo to remember rather than two.
    await act(async () => {
      fireEvent.doubleClick(
        heads()[0]!.querySelector('[data-testid="pane-head-name"]')!,
      );
    });
    const again = document.querySelector<HTMLInputElement>(
      '[data-testid="pane-head-rename"]',
    )!;
    expect(again.value).toBe("build");
    await act(async () => {
      fireEvent.change(again, { target: { value: "   " } });
      fireEvent.keyDown(again, { key: "Enter" });
    });
    expect(useWorkspace.getState().panes[paneId]?.name).toBeUndefined();
    expect(reads()).toContain("pane 1");
  });

  it("takes_nothing_when_the_rename_is_abandoned", async () => {
    const paneId = await openWorkspace();
    await splitTheTab();

    await act(async () => {
      useWorkspace.getState().setRenamingPane(paneId);
    });
    const field = document.querySelector<HTMLInputElement>(
      '[data-testid="pane-head-rename"]',
    )!;
    await act(async () => {
      fireEvent.change(field, { target: { value: "build" } });
      fireEvent.keyDown(field, { key: "Escape" });
    });

    // Escape has to beat the blur that follows it, which is the case the tab strip needed
    // a ref for. Here closing the request first is what answers it: the field is gone
    // before `onBlur` runs, and the guard on a null value is what a late blur meets.
    expect(useWorkspace.getState().panes[paneId]?.name).toBeUndefined();
    expect(document.querySelector('[data-testid="pane-head-rename"]')).toBeNull();
    expect(reads()).toContain("pane 1");
  });

  it("resolves_a_terminal_chord_aimed_at_the_field_as_the_composers_rather_than_the_panes", async () => {
    // The constraint this field is drawn inside. It is an `<input>` *inside*
    // `.terminal-surface`, and `keyContextFor` answered `terminal` for anything in there
    // — so ⌘A selected the whole scrollback and ⌘K cleared the terminal while somebody
    // was typing a name into a box eight pixels above it. xterm's own helper textarea is
    // the carve-out and stays `terminal`, which is the element every other key test in
    // this repository types at.
    //
    // The six `when: "terminal"` bindings are what this moves, and no more than that is
    // claimed: ⌘D and ⌘W are `when: "global"`, which matches everywhere by design, and
    // they act on the pane from the Thread composer too. A field that suppressed them
    // would be a fourth context nobody asked for.
    const paneId = await openWorkspace();
    await act(async () => {
      useWorkspace.getState().setRenamingPane(paneId);
    });
    const field = document.querySelector<HTMLInputElement>(
      '[data-testid="pane-head-rename"]',
    )!;

    expect(keyContextFor(field, useWorkspace.getState())).toBe("composer");
    expect(keyContextFor(paneInput(), useWorkspace.getState())).toBe("terminal");

    // And what those two contexts resolve the same keystroke to, through the keymap the
    // window dispatches against rather than through a restatement of it.
    const keymap = keymapFor({});
    const selectAll = new KeyboardEvent("keydown", { key: "a", metaKey: true });
    expect(keymap.resolve(selectAll, "terminal")).toBe("terminal.selectAll");
    // Nothing, so the browser's own select-all runs in the field — which is what ⌘A in a
    // text box is for, and what selecting the whole scrollback instead was taking away.
    expect(keymap.resolve(selectAll, "composer")).toBeNull();

    // Clearing the terminal is the second pair, and the one the field was worst under:
    // typing a name into a box eight pixels above the scrollback could wipe it. In the
    // field the chord resolves to nothing, which leaves the browser's own handling of the
    // key in a text box.
    //
    // The chord is ⇧⌘K since spec 048 gave ⌘K to the palette in every context, so ⌘K can
    // no longer tell the two contexts apart and ⇧⌘K is the one asserted. What it proves is
    // unchanged: a chord aimed at a text box that wiped the buffer behind it is the whole
    // finding, and the field is a `composer`, where `terminal.clear` does not reach.
    //
    // ⌘K and ⌘P are asserted beside it because they are the claim that outlives a binding
    // decision: the field can reach a global binding at all, rather than only that it
    // stopped reaching a pane one.
    const clear = new KeyboardEvent("keydown", { key: "k", metaKey: true, shiftKey: true });
    expect(keymap.resolve(clear, "terminal")).toBe("terminal.clear");
    expect(keymap.resolve(clear, "composer")).toBeNull();

    const k = new KeyboardEvent("keydown", { key: "k", metaKey: true });
    expect(keymap.resolve(k, "composer")).toBe("palette.open");

    const p = new KeyboardEvent("keydown", { key: "p", metaKey: true });
    expect(keymap.resolve(p, "composer")).toBe("palette.open.previous");
  });

  it("survives_a_save_and_a_restore_where_the_programs_own_title_does_not", async () => {
    // The half that had to be built rather than wired: a name typed on a pane and gone
    // after a quit is worse than no rename at all. `oscTitle` deliberately does not come
    // back — it belongs to a process that no longer exists — and this does, because it
    // belongs to the person.
    const paneId = await openWorkspace();
    await act(async () => {
      useWorkspace.getState().renamePane(paneId, "build");
      useWorkspace.getState().setPaneTitle(paneId, "~/proj");
    });

    // Through the real snapshot functions rather than a hand-written file, so what is
    // asserted is that the writer and the reader agree.
    const snapshot = buildSnapshot(useWorkspace.getState(), "2026-08-27T00:00:00.000Z");
    expect(snapshot.panes[0]!.name).toBe("build");
    const parsed = parseSnapshot(JSON.stringify(snapshot));
    if (!parsed) throw new Error("the snapshot this workspace wrote did not parse back");
    const plan = planRestore(parsed, (saved) => `fresh-${saved.id}`);
    expect(plan.panes[0]!.name).toBe("build");
    // And the program's own title is not in the file at all, which is the contrast the
    // name is being saved against.
    expect(JSON.stringify(snapshot)).not.toContain("~/proj");
  });
});

describe("how the header says Tervin reaches this pane", () => {
  /** Put one pane's fields where `PaneHead` reads them, without spawning anything. */
  async function pane(over: Partial<Pane>): Promise<string> {
    const paneId = await openWorkspace();
    await splitTheTab();
    await act(async () => {
      useWorkspace.setState((s) => ({
        panes: { ...s.panes, [paneId]: { ...s.panes[paneId]!, ...over } },
      }));
    });
    return paneId;
  }

  it("names_a_local_pseudo_terminal_as_the_thing_tervin_opened_here", async () => {
    await openWorkspace();
    await splitTheTab();
    await waitFor(() => expect(reads()).toContain("local pty"));
  });

  it("names_ssh_and_tmux_from_what_was_launched_rather_than_from_the_kind_asked_for", async () => {
    // Every arm is an observation about the process Tervin started rather than about the
    // kind of connection somebody asked for, so the row cannot say `ssh` about a pane
    // running something else.
    await pane({ program: "/usr/bin/ssh", args: ["build-server"] });
    await waitFor(() => expect(reads()).toContain("ssh"));

    await pane({ program: undefined, args: undefined, tmuxCc: { connectionId: "c1" } });
    await waitFor(() => expect(reads()).toContain("tmux -CC"));
  });

  it("says_remote_and_why_rather_than_guessing_which_route_it_took", async () => {
    // The honest gap. A pane the connection layer marked as reaching beyond this machine
    // by a route the row cannot name: `ssh` would not be an observation about it, and
    // `local pty` would be wrong about where it reaches.
    await pane({ program: "/opt/thing/bridge", args: [], remote: true });
    await waitFor(() => expect(reads()).toContain("remote"));

    expect(whereTitle()).toContain("cannot name it");
  });

  it("names_no_shell_rather_than_dropping_the_slot_when_the_host_knows_none", async () => {
    // `Shell::from_env` answers null for an unset `$SHELL` and for anything outside the
    // five shells it knows, so this is ordinary rather than a moment during startup — a
    // machine whose login shell is `ksh` had this slot missing for good. The replacement
    // names no shell and guesses at none.
    await openWorkspace();
    await splitTheTab();
    await act(async () => {
      useWorkspace.setState((s) => ({
        environment: { ...s.environment!, shell: null },
        panes: Object.fromEntries(
          Object.entries(s.panes).map(([id, p]) => [id, { ...p, program: undefined }]),
        ),
      }));
    });

    await waitFor(() => expect(reads()).toContain("interactive session"));
    // And the row still opens on a word rather than on the middot that separates the
    // slot after it, which is what an absent first fact left behind.
    expect(whereTitle().split("\n")[1]!.split(" · ")[0]).toBe("interactive session");
  });
});

describe("a pane holding a command no restore ran", () => {
  it("names_no_shell_because_a_supervisor_may_have_handed_back_the_command_itself", async () => {
    await openWorkspace();
    await act(async () => {
      useWorkspace.setState((s) => ({
        environment: { ...s.environment!, shell: "zsh" },
        panes: Object.fromEntries(
          Object.entries(s.panes).map(([id, p]) => [
            id,
            { ...p, program: undefined, heldCommand: { program: "nvim", args: [] } },
          ]),
        ),
      }));
    });
    await waitFor(() => expect(whereTitle()).toContain("interactive session"));
    expect(whereTitle()).not.toContain("zsh");
  });
});

describe("when the header is drawn at all", () => {
  it("a_single_pane_has_a_header_too", async () => {
    await openWorkspace();

    // The folder and the branch moved here from the top bar (spec 048), so a pane that
    // hid its header until it was split would leave them nowhere. It was split-only from
    // R3, on the argument that one pane has nothing to be told apart from.
    expect(heads(), "a single pane drew no header").toHaveLength(1);

    act(() => {
      pressKey(paneInput(), "d", { meta: true });
    });
    // One each rather than one for the pair: the question is which of the two you are in.
    await waitFor(() => expect(heads()).toHaveLength(2));
    expect(reads(0)).toContain("pane 1");
    expect(reads(1)).toContain("pane 2");
  });

  it("keeps_the_header_on_a_zoomed_pane_because_the_tree_still_holds_the_other_one", async () => {
    await openWorkspace();
    await splitTheTab();

    // A zoom hides the siblings and leaves them in the tab's tree, which is what the
    // close button's condition reads: the zoomed pane can still be closed into its split.
    act(() => {
      useWorkspace.getState().toggleZoom();
    });
    await waitFor(() => expect(heads().length).toBeGreaterThan(0));
    expect(reads(0)).toContain("pane");
    expect(heads()[0]!.querySelector('[data-testid="pane-head-close"]')).not.toBeNull();
  });

  it("names_a_single_pane_for_a_screen_reader_and_draws_the_ordinal_for_nobody_else", async () => {
    const paneId = await openWorkspace();

    // `PaneTree` labels the pane's `role="group"` through `aria-labelledby`, so the name
    // element is always in the document: without it the group falls back to no name, an
    // unnamed box around xterm's unnamed list of rows (`docs/ACCESSIBILITY.md` §3). The
    // ordinal is not drawn, because the design's header opens on the directory.
    const box = document.querySelector<HTMLElement>(`[data-pane="${paneId}"]`)!;
    const named = box.querySelector<HTMLElement>('[data-testid="pane-head-name"]');
    expect(named, "a single pane carries no name element at all").not.toBeNull();
    expect(named!.textContent).toBe("pane 1");
    expect(box.getAttribute("aria-labelledby")).toBe(named!.id);
    expect(named!.className).toBe("sr-only");
  });

  it("opens_a_field_for_a_rename_asked_of_a_single_pane_and_draws_the_name_it_was_given", async () => {
    // "Rename pane" is in the command palette and in the pane's own context menu whether
    // or not the tab is split, so answering it has to open a field on a single pane.
    const paneId = await openWorkspace();

    await act(async () => {
      useWorkspace.getState().setRenamingPane(paneId);
    });
    const field = document.querySelector<HTMLInputElement>('[data-testid="pane-head-rename"]');
    if (!field) throw new Error("renaming a single pane opened no field");

    await act(async () => {
      fireEvent.change(field, { target: { value: "build" } });
      fireEvent.keyDown(field, { key: "Enter" });
    });
    expect(useWorkspace.getState().panes[paneId]?.name).toBe("build");
    // A name somebody typed is drawn, unlike the ordinal: it is the one thing in the
    // header nobody but a person writes.
    const named = document.querySelector<HTMLElement>('[data-testid="pane-head-name"]');
    expect(named!.textContent).toBe("build");
    expect(named!.className).not.toContain("sr-only");
  });
});

describe("what the header draws (spec 048, design/screens/TerminalSplit.html)", () => {
  function repo(branch: string): api.RepoStatus {
    return {
      root: "/Users/dev/proj",
      branch,
      head_sha: "abc1234",
      detached: false,
      upstream: "origin/main",
      ahead: 2,
      behind: 0,
      files: [],
      operation_in_progress: null,
    } as unknown as api.RepoStatus;
  }

  function observe(paneId: string, state: api.ThreadState): void {
    act(() => {
      useWorkspace.getState().observeThread(
        {
          id: "thr_head",
          pane_id: "backend_head_1",
          task_title: "fix the flaky checkout test",
          state,
          agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "1" },
        } as unknown as api.ObservedThread,
        paneId,
      );
    });
  }

  it("a_pane_header_names_its_folder_its_branch_and_what_its_agent_is_doing", async () => {
    vi.spyOn(api, "gitStatus").mockResolvedValue(repo("fix/checkout-retry"));
    const paneId = await openWorkspace();
    await act(async () => {
      useWorkspace.setState((s) => ({
        environment: { ...(s.environment ?? ({} as api.ShellEnvironment)), home: "/Users/dev" },
        panes: { ...s.panes, [paneId]: { ...s.panes[paneId]!, cwd: "/Users/dev/proj" } },
      }));
    });

    // The directory folded to `~`, and the branch git reported for that directory.
    await waitFor(() => {
      const head = heads()[0]!;
      expect(head.querySelector('[data-testid="pane-head-where"]')!.textContent).toBe("~/proj");
      expect(head.querySelector('[data-testid="pane-head-branch"]')!.textContent).toContain(
        "fix/checkout-retry",
      );
    });
    // Asked about the pane's own directory, not the project's.
    expect(api.gitStatus).toHaveBeenCalledWith("/Users/dev/proj");
    expect(heads()[0]!.querySelector('[data-testid="pane-head-branch"]')!.textContent).toContain(
      "↑2",
    );

    // An agent in the pane: its name and its state, in a word beside a glyph.
    observe(paneId, "executing");
    await waitFor(() =>
      expect(heads()[0]!.querySelector('[data-testid="pane-head-agent"]')?.textContent).toBe(
        "claude-code · Running",
      ),
    );
  });

  it("a_branch_tervin_could_not_read_is_not_drawn", async () => {
    // What the host answers for a directory outside the open project: a refusal. The
    // header draws nothing rather than the project's branch or a guess.
    vi.spyOn(api, "gitStatus").mockRejectedValue({
      code: "outside_project",
      message: "/tmp is outside the open project.",
    });
    await openWorkspace();
    await waitFor(() => expect(api.gitStatus).toHaveBeenCalled());
    await act(async () => {});
    expect(heads()[0]!.querySelector('[data-testid="pane-head-branch"]')).toBeNull();
  });

  it("a_waiting_agent_is_a_worded_badge_in_place_of_its_state", async () => {
    const paneId = await openWorkspace();
    observe(paneId, "waiting_for_permission");
    act(() => {
      useWorkspace.setState({
        pendingApprovals: [
          {
            id: "req_head",
            action: "git push --force-with-lease",
            kind: "command",
            cwd: "/Users/dev/proj",
            host: "local",
            thread_id: "thr_head",
            actor: "Claude Code",
            risk: { level: "high", categories: [], reasons: [], side_effects: [] },
            reason: "Force push can overwrite commits on the remote branch.",
            interceptable: true,
            created_at: new Date().toISOString(),
            available_scopes: [{ scope: "once" }],
          } as unknown as api.ApprovalRequest,
        ],
      });
    });
    const badge = heads()[0]!.querySelector('[data-testid="pane-head-waiting"]');
    expect(badge?.textContent).toBe("Waiting for approval");
    expect(heads()[0]!.querySelector('[data-testid="pane-head-agent"]')).toBeNull();
  });

  it("the_focused_pane_in_a_split_is_marked_by_a_line_and_by_its_name", async () => {
    await openWorkspace();
    await splitTheTab();
    // The line is a shape along the header's top edge, and a screen reader hears the word.
    const marked = heads().filter((head) => head.hasAttribute("data-focused"));
    expect(marked).toHaveLength(1);
    expect(marked[0]!.className).toContain("shadow-[inset_0_2px_0_var(--primary)]");
    expect(marked[0]!.querySelector('[data-testid="pane-head-focused"]')?.textContent).toBe(
      "focused",
    );
    expect(marked[0]!.textContent).toContain("pane 1");
  });

  it("only_a_second_pane_offers_close", async () => {
    await openWorkspace();
    // Closing the only pane is closing the tab, which is the tab's control.
    expect(heads()[0]!.querySelector('[data-testid="pane-head-close"]')).toBeNull();
    expect(heads()[0]!.querySelector('[data-testid="pane-head-split"]')).not.toBeNull();

    await splitTheTab();
    for (const head of heads()) {
      expect(head.querySelector('[data-testid="pane-head-close"]')).not.toBeNull();
    }
  });

  it("the_split_button_splits_the_pane_it_is_drawn_on", async () => {
    await openWorkspace();
    await act(async () => {
      fireEvent.click(heads()[0]!.querySelector('[data-testid="pane-head-split"]')!);
    });
    await waitFor(() => expect(heads()).toHaveLength(2));
  });

  it("input_broadcast_and_a_pending_key_prefix_are_said_in_words_in_the_header", async () => {
    const paneId = await openWorkspace();
    await splitTheTab();
    const tabId = useWorkspace.getState().tabs[0]!.id;
    const both = useWorkspace.getState().tabs[0]!.root
      ? heads().map((_, i) => Object.keys(useWorkspace.getState().panes)[i]!)
      : [];
    act(() => {
      useWorkspace.setState({
        broadcast: { tabId, paneIds: both } as never,
        pendingKeyPrefix: "mod+k",
      });
    });
    // Both change where typing goes, so both are words and neither is a colour.
    for (const head of heads()) {
      expect(head.querySelector('[data-testid="pane-head-broadcast"]')?.textContent).toBe(
        "Broadcast",
      );
    }
    // The prefix belongs to the pane with the keyboard and is said there once.
    const prefixed = heads().filter((head) =>
      head.querySelector('[data-testid="pane-head-key-prefix"]'),
    );
    expect(prefixed).toHaveLength(1);
    expect(prefixed[0]!.textContent).toContain("pending");
    expect(paneId).toBeTruthy();
  });

  it("the_header_does_not_change_the_terminals_row_count_when_a_badge_appears", async () => {
    // jsdom lays nothing out, so what is held is the half that decides it: the header's
    // height is a fixed class and a badge is drawn inside it, never as a row of its own
    // between the header and the grid.
    const paneId = await openWorkspace();
    const before = heads()[0]!.className;
    const boxChildren = document.querySelector(`[data-pane="${paneId}"] .terminal-surface`)
      ?.children.length;
    act(() => {
      useWorkspace.setState({ pendingKeyPrefix: "mod+k" });
    });
    const head = heads()[0]!;
    expect(head.className).toBe(before);
    expect(head.className).toContain("h-[34px]");
    expect(head.querySelector('[data-testid="pane-head-key-prefix"]')).not.toBeNull();
    expect(
      document.querySelector(`[data-pane="${paneId}"] .terminal-surface`)?.children.length,
    ).toBe(boxChildren);
  });
});
