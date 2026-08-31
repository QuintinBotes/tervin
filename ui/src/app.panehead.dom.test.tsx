/**
 * @vitest-environment jsdom
 *
 * The line the well opens with, and the four things it is not allowed to say.
 *
 * The redesign gives every pane a 29px header — `pane 1`, the directory, `focused`, and
 * at the right-hand end what Tervin can see of the shell. It is the only thing on the
 * terminal surface that describes a *pane* rather than reporting what is happening
 * inside one, and every field in it is a claim that can be got wrong in the direction
 * this product cares about: the reference build ends the row `zsh · shell integration
 * on · 3 runs`, and two of those three are facts Tervin holds while the third is not.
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

/** Whatever the pane last handed `ptySpawn` to deliver PTY output through. */
let feed: ((bytes: Uint8Array) => void) | null = null;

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
  vi.spyOn(api, "ptySpawn").mockImplementation(async (_request, onOutput) => {
    feed = onOutput;
    return {
      pane_id: "backend_head",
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

/** What one header reads, with the separators the row draws between its facts. */
function reads(index = 0): string {
  const head = heads()[index];
  if (!head) throw new Error(`no pane header at ${index}; the surface drew ${heads().length}`);
  return head.textContent ?? "";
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
  const group = heads()[index]?.querySelector('[data-testid="pane-head-facts"]');
  if (!group) throw new Error(`no fact group in the header at ${index}`);
  return group.children.length;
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

describe("what the well's header says about its pane", () => {
  it("names_a_pane_by_its_place_in_the_tab_and_marks_only_the_one_with_the_keyboard", async () => {
    await openWorkspace();
    expect(reads()).toContain("pane 1");
    // The word, not only the ring. A state carried by a colour alone is the thing this
    // product's own rule refuses, and the accent outline on the well is exactly that
    // until something beside it says which state it means.
    expect(heads()[0]!.textContent).toContain("focused");

    // Through the chord rather than through the store, because the ordering under test
    // is the one a split produces and a pane pushed in from outside would be asserting
    // the fixture's own arrangement.
    act(() => {
      pressKey(paneInput(), "d", { meta: true });
    });
    await waitFor(() => expect(heads().length).toBe(2));

    // Numbered by the walk over the tab's own tree, which is the order the chords step
    // through — not by mount order, and not by which one is selected.
    expect(reads(0)).toContain("pane 1");
    expect(reads(1)).toContain("pane 2");

    const focused = heads().filter((head) =>
      head.querySelector('[data-testid="pane-head-focused"]'),
    );
    expect(
      focused.length,
      "the keyboard is in one pane, so exactly one header may say so",
    ).toBe(1);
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
      feed = onOutput;
      await new Promise<void>((resolve) => {
        held.answer = resolve;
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
    await waitFor(() => expect(reads()).toContain("shell integration on"));

    // What the backend writes when a command has taken the prompt somewhere the hook
    // does not reach. The header carries the two words and the whole sentence goes in
    // the tooltip, which is the same split the status rail makes with the same value.
    const sentence =
      "Blocks are not forming in this pane: `ssh build-server` is running and no " +
      "prompt marks have arrived from inside it.";
    await act(async () => {
      useWorkspace.getState().setPaneNoBlocks(paneId, sentence);
    });

    await waitFor(() => expect(reads()).toContain("no prompt marks"));
    expect(reads()).not.toContain("shell integration on");
    const group = heads()[0]!.querySelector('[data-testid="pane-head-facts"]')!;
    const slot = [...group.children].find((span) =>
      span.textContent?.includes("no prompt marks"),
    );
    expect(slot?.getAttribute("title")).toBe(sentence);
  });
});

describe("naming a pane", () => {
  it("wears_the_typed_name_where_the_ordinal_was_and_gives_it_back_when_it_is_cleared", async () => {
    const paneId = await openWorkspace();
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

    // ⌘K is the second pair, and the one the field was worst under: it clears the
    // terminal in a pane, so typing a name into a box eight pixels above the scrollback
    // could wipe it. In the field it now resolves to nothing, which leaves the browser's
    // own handling of the key in a text box.
    //
    // This used to assert `palette.open` for the composer side, because ⌘K held both
    // meanings. The palette moved to ⌘P for the reason this very test describes: the
    // terminal is the default surface, so the chord the top bar advertised for the
    // palette cleared the screen wherever people actually stood. ⌘P is asserted below
    // instead, and it is the stronger claim of the two, because it says the field can
    // reach a global binding rather than only that it stopped reaching a pane one.
    const k = new KeyboardEvent("keydown", { key: "k", metaKey: true });
    expect(keymap.resolve(k, "terminal")).toBe("terminal.clear");
    expect(keymap.resolve(k, "composer")).toBeNull();

    const p = new KeyboardEvent("keydown", { key: "p", metaKey: true });
    expect(keymap.resolve(p, "composer")).toBe("palette.open");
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
    await act(async () => {
      useWorkspace.setState((s) => ({
        panes: { ...s.panes, [paneId]: { ...s.panes[paneId]!, ...over } },
      }));
    });
    return paneId;
  }

  it("names_a_local_pseudo_terminal_as_the_thing_tervin_opened_here", async () => {
    await openWorkspace();
    await waitFor(() => expect(reads()).toContain("local pty"));
  });

  it("names_ssh_tmux_and_serial_from_what_was_launched_rather_than_from_the_kind_asked_for", async () => {
    // Every arm is an observation about the process Tervin started. `screen` is the case
    // that makes the distinction worth drawing: it is a multiplexer people run locally,
    // so the program alone says nothing and the `/dev/` argument is the evidence.
    await pane({ program: "/usr/bin/ssh", args: ["build-server"] });
    await waitFor(() => expect(reads()).toContain("ssh"));

    await pane({ program: "/usr/bin/screen", args: ["/dev/tty.usbserial", "115200"] });
    await waitFor(() => expect(reads()).toContain("serial"));

    await pane({ program: undefined, args: undefined, tmuxCc: { connectionId: "c1" } });
    await waitFor(() => expect(reads()).toContain("tmux -CC"));
  });

  it("says_remote_and_why_rather_than_guessing_which_route_it_took", async () => {
    // The honest gap. A pane the connection layer marked as reaching beyond this machine
    // by a route the row cannot name: neither `ssh` nor `serial` would be an observation,
    // and one of them would be wrong about the other.
    await pane({ program: "/opt/thing/bridge", args: [], remote: true });
    await waitFor(() => expect(reads()).toContain("remote"));

    const group = heads()[0]!.querySelector('[data-testid="pane-head-facts"]')!;
    const slot = [...group.children].find((span) => span.textContent?.includes("remote"))!;
    expect(slot.getAttribute("title")).toContain("cannot name it");
  });

  it("names_no_shell_rather_than_dropping_the_slot_when_the_host_knows_none", async () => {
    // `Shell::from_env` answers null for an unset `$SHELL` and for anything outside the
    // five shells it knows, so this is ordinary rather than a moment during startup — a
    // machine whose login shell is `ksh` had this slot missing for good. The replacement
    // names no shell and guesses at none.
    await openWorkspace();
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
    const group = heads()[0]!.querySelector('[data-testid="pane-head-facts"]')!;
    expect(group.children[0]!.textContent).toBe("interactive session");
  });
});
