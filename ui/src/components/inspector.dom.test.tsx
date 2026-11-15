/**
 * @vitest-environment jsdom
 *
 * Zone 4: the context inspector, and what ⌘B now means.
 *
 * Five claims, and each is a defect this slice was written to remove:
 *
 *  - ⌘B opens a column and closes it. It used to switch the workspace to the Agents
 *    surface under a label that had been rewritten to admit as much.
 *  - Nothing about the column animates. A 330px panel that slides reflows the terminal
 *    beside it for the length of the animation, which moves text somebody is reading.
 *  - On the Agents surface the chord says why it cannot act. Spec 15.4 names the v3
 *    build's version of this as a defect not to copy: there, ⌘B on a surface with no
 *    inspector changes a label and nothing else.
 *  - A permission request answered from the inspector and the same request answered
 *    from the sheet leave the process identically. Two renderings drifting apart is two
 *    audit entries for one decision, and the audit record is what a user goes back to.
 *  - A changed file in the footer lands on Review with that file's diff open, which is
 *    the whole purpose of the panel: it says where to go next, and then you leave.
 *
 * ## What is real here
 *
 * The whole application is mounted, through `app.harness`, with no backend behind the
 * IPC boundary — the same lane `app.zones.dom.test.tsx` runs in and for the reason its
 * header gives. The two Tauri calls these claims are *about* are spied rather than
 * absent: `rules_resolve` is what leaves the process when a decision is made, and
 * `git_diff` is what Review reads, so both are asserted against directly.
 *
 * jsdom lays nothing out, so "does not animate" is asserted as the declarations that
 * reach the elements — inline styles and the shipped stylesheet — rather than as a
 * measured frame. A painted pixel is spec 22's screenshot.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { installBrowserGaps, mountApp, pressKey, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { NO_INSPECTOR_ON_AGENTS, useWorkspace, type ThreadView } from "../lib/store";

/** The shipped stylesheet, found from either working directory vitest may run in. */
function baseCss(): string {
  for (const candidate of ["ui/src/design/base.css", "src/design/base.css"]) {
    const path = resolve(process.cwd(), candidate);
    if (existsSync(path)) return readFileSync(path, "utf8");
  }
  throw new Error(`base.css was not found from ${process.cwd()}`);
}

/** A Thread as the store holds one, with every field a card reads spelled out. */
function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_a1b2c3f2a",
    profileId: "profile_1",
    runtimeId: "claude-code",
    title: "Add hunk-level revert to the Review surface",
    state: "waiting_for_permission",
    events: [],
    capabilities: { tier: "enhanced_cli" } as unknown as api.Capabilities,
    permissions: null,
    info: null,
    paneId: null,
    ...over,
  };
}

/**
 * A request waiting on an answer, belonging to a Thread.
 *
 * High risk and interceptable: the case where the answer really does stop the command,
 * which is where getting the outcome wrong costs the most.
 */
function pendingRequest(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  return {
    id: "req-1",
    action: "rm -rf build",
    kind: "command",
    cwd: "/tmp/project",
    host: "local",
    thread_id: "thr_a1b2c3f2a",
    actor: "claude",
    risk: {
      level: "high",
      categories: ["filesystem_write"],
      reasons: ["Removes a directory tree"],
      side_effects: ["build/ is deleted"],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Deletes files under the project root.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }, { scope: "workspace" }],
    ...over,
  };
}

/** A file as `git status` reports one. */
function changed(path: string): api.FileStatus {
  return {
    path,
    original_path: null,
    stage: "unstaged",
    index_change: null,
    worktree_change: "modified",
  };
}

/** A diff as `git diff` reports one, with a hunk whose text names the file. */
function diff(path: string): api.FileDiff {
  return {
    path,
    old_path: null,
    kind: "modified",
    binary: false,
    added_lines: 1,
    removed_lines: 0,
    raw_header: [],
    hunks: [
      {
        old_start: 1,
        old_lines: 1,
        new_start: 1,
        new_lines: 2,
        section: `in ${path}`,
        lines: [
          { kind: "context", content: "unchanged", old_lineno: 1, new_lineno: 1 },
          { kind: "added", content: `added to ${path}`, old_lineno: null, new_lineno: 2 },
        ],
      },
    ],
  } as unknown as api.FileDiff;
}

const inspector = () => document.querySelector('[data-testid="context-inspector"]');
const sheet = () => document.querySelector('[data-testid="approval-sheet"]');

/**
 * The whole store, minus what only a mounted component decides.
 *
 * `inspectorPin` is in here because leaving it out is what let a defect through. The
 * sheet's hand-off used to press Pin on the user's behalf and nothing retracted it, so
 * one answered request left the panel frozen on that Thread for the rest of the session
 * — and the comparison below, which is meant to prove the two answering surfaces leave
 * the same state, could not see the field they differed in.
 */
function decisionState() {
  const s = useWorkspace.getState();
  return {
    pendingApprovals: s.pendingApprovals,
    notices: s.notices,
    deferredApprovalId: s.deferredApprovalId,
    inspectorPin: s.inspectorPin,
  };
}

/** Press ⌘B the way the window handler sees it, aimed at nothing in particular. */
function toggleChord() {
  return pressKey(document.body, "b", { meta: true });
}

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that nothing collapses: width is spec 15.8's question, not this one.
  setWindowWidth(1400);
  Element.prototype.scrollIntoView = () => {};
  const sheetEl = document.createElement("style");
  sheetEl.textContent = baseCss();
  document.head.append(sheetEl);
});

beforeEach(() => {
  resetWorkspace();
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockResolvedValue(undefined);
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend_1",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  } as Awaited<ReturnType<typeof api.ptySpawn>>);
  // The preference is written through this, and one claim below reads what it wrote.
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  // What the host answers once a decision has been made: the rules engine drops the
  // request from its pending set, so the re-read comes back empty.
  vi.spyOn(api, "rulesPending").mockResolvedValue([]);
  vi.spyOn(api, "rulesResolve").mockResolvedValue({
    result: "approved",
    command: "rm -rf build",
  });
});

// `App` listens on `window` with capture, so an instance left mounted would go on
// answering keystrokes into the next test.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("opening and closing zone 4", () => {
  it("the_toggle_chord_puts_the_inspector_beside_the_surface_and_takes_it_away_again", async () => {
    await mountApp();
    expect(inspector()).toBeNull();

    expect(toggleChord().reachedTarget).toBe(false);
    const panel = inspector();
    if (!panel) throw new Error("the chord did not open the inspector");

    // Beside the surface, not inside it: a sibling in the row that is zone 2, so every
    // surface keeps its own layout and the panel is next to whatever is on screen.
    const area = document.querySelector('[data-testid="surface-area"]')!;
    expect(panel.parentElement).toBe(area);
    expect(getComputedStyle(area).display).toBe("flex");
    expect(panel.getAttribute("aria-label")).toBe("Context inspector");

    // And the choice is remembered, because a column you have to re-open on every
    // restart is one you stop opening.
    expect(useWorkspace.getState().inspectorOpen).toBe(true);
    expect(api.settingsSet).toHaveBeenCalledWith("inspectorOpen", "true");

    toggleChord();
    expect(inspector()).toBeNull();
    expect(useWorkspace.getState().inspectorOpen).toBe(false);
    expect(api.settingsSet).toHaveBeenCalledWith("inspectorOpen", "false");
  });

  it("declares_no_transition_on_anything_that_would_reflow_the_terminal", async () => {
    await mountApp();
    act(() => useWorkspace.getState().setInspectorOpen(true));
    const panel = inspector();
    if (!panel) throw new Error("the inspector is not on screen");

    // Every declaration reaching every element in the panel, from both places one can
    // come from: the element's own inline style, and every rule in the shipped
    // stylesheet whose selector matches it.
    const declarations: string[] = [];
    const collect = (style: CSSStyleDeclaration, where: string) => {
      for (const property of Array.from(style)) {
        if (!property.startsWith("transition") && property !== "animation") continue;
        const value = style.getPropertyValue(property).trim();
        if (!value || value === "none" || value === "all 0s ease 0s") continue;
        declarations.push(`${where} ${property}: ${value}`);
      }
    };

    for (const el of [panel, ...Array.from(panel.querySelectorAll("*"))]) {
      for (const styleSheet of Array.from(document.styleSheets)) {
        for (const rule of Array.from(styleSheet.cssRules)) {
          if (!(rule instanceof CSSStyleRule)) continue;
          if (!el.matches(rule.selectorText)) continue;
          collect(rule.style, rule.selectorText);
        }
      }
      collect((el as HTMLElement).style, "inline");
    }

    // Colour and opacity may move; nothing that changes a box may. A width or a
    // transform that animates re-lays-out the terminal beside it on every frame.
    const layout = declarations.filter(
      (d) => !/\b(color|background-color|border-color|opacity|fill|stroke)\b/.test(d),
    );
    expect(
      layout,
      "the inspector animates a layout property, which reflows output while it runs",
    ).toEqual([]);

    // Non-vacuity: the walk really visited the panel's own elements, so an empty list
    // above is an absence of transitions rather than an absence of elements.
    expect(panel.querySelectorAll("*").length).toBeGreaterThan(4);
  });

  it("on_the_agents_surface_the_chord_states_a_reason_and_changes_no_layout", async () => {
    await mountApp();
    act(() => useWorkspace.getState().setSurface("agents"));
    const before = document.querySelector('[data-testid="surface-area"]')!.childElementCount;

    // Handled, so the keystroke does not fall through into whatever is running in a
    // pane — and answered, so it is not a chord that quietly does nothing.
    expect(toggleChord().reachedTarget).toBe(false);

    expect(inspector()).toBeNull();
    expect(useWorkspace.getState().inspectorOpen).toBe(false);
    expect(document.querySelector('[data-testid="surface-area"]')!.childElementCount).toBe(before);

    // Picked out of the rail rather than counted as the whole of it: startup in this
    // lane has no backend, so the rail already carries what Tervin says about that.
    const said = () =>
      useWorkspace
        .getState()
        .notices.filter((n) => n.startsWith("The Agents surface is the Thread"));
    expect(said()).toHaveLength(1);
    // The sentence names where it does work rather than naming a chord, because a chord
    // written into a sentence goes stale the moment somebody rebinds it.
    //
    // Read from the constant rather than quoted. This used to assert the words
    // "Terminal, Plan, Review or History", which is four of the seven surfaces that draw
    // the column — the sentence was wrong about Ledger, Tasks and Debug, and quoting it
    // here made the test agree with it.
    expect(said()[0]).toBe(NO_INSPECTOR_ON_AGENTS);

    // Pressed twice, it says the same thing once: a refusal that stacked up a rail full
    // of identical lines would be worse than the silence it replaced.
    toggleChord();
    expect(said()).toHaveLength(1);
  });

  it("takes_the_inspector_off_the_agents_surface_without_forgetting_it_was_open", async () => {
    // The other half of the same rule, and the half a chord cannot reach: the panel is
    // already open and the user walks onto the surface that is the Thread. It must not
    // be drawn there — an inspector beside `ThreadPanel` is the same Thread twice — and
    // the preference must survive the visit, because a layout that forgets what you
    // asked for is worse than one that never offered it.
    await mountApp();
    act(() => useWorkspace.getState().setInspectorOpen(true));
    expect(inspector()).not.toBeNull();

    act(() => useWorkspace.getState().setSurface("agents"));
    expect(inspector()).toBeNull();
    expect(useWorkspace.getState().inspectorOpen).toBe(true);

    act(() => useWorkspace.getState().setSurface("terminal"));
    expect(inspector()).not.toBeNull();
  });

  it("keeps_the_inspector_on_a_pinned_thread_while_the_focus_moves", async () => {
    const other = thread({ id: "thr_zzzz", title: "Something else entirely", state: "executing" });
    useWorkspace.setState({
      threads: { [thread().id]: thread(), [other.id]: other },
      activeThreadId: thread().id,
      inspectorOpen: true,
    });
    await mountApp();

    expect(inspector()!.textContent).toContain("Add hunk-level revert");
    fireEvent.click(document.querySelector('[data-testid="inspector-pin"]')!);
    act(() => useWorkspace.getState().setActiveThread(other.id));

    // Frozen on its subject, which is what pinning is for. Without it the panel would
    // follow the focus away from the Thread it was opened to watch.
    expect(inspector()!.textContent).toContain("Add hunk-level revert");
    expect(inspector()!.textContent).not.toContain("Something else entirely");

    // And still closable, which is what "never permanent" means operationally.
    fireEvent.click(document.querySelector('[data-testid="inspector-close"]')!);
    expect(inspector()).toBeNull();
  });

  it("derives_the_thread_state_it_shows_rather_than_being_told_it", async () => {
    // Unenforceable: Tervin is holding a request it cannot actually stop. Every surface
    // that shows this Thread has to say "observed" rather than presenting a gate.
    useWorkspace.setState({
      threads: { [thread().id]: thread() },
      activeThreadId: thread().id,
      pendingApprovals: [pendingRequest({ interceptable: false })],
      // Answered here rather than in the sheet, so the card is the rendering on screen.
      deferredApprovalId: "req-1",
      inspectorOpen: true,
    });
    await mountApp();

    const state = document.querySelector('[data-testid="inspector-thread-state"]')!;
    expect(state.textContent).toBe("waiting for permission · observed");
    expect(state.getAttribute("title")).toContain("cannot stop it");

    // The meta line is the tier and enough of the id to tell two Threads apart.
    expect(inspector()!.textContent).toContain("Tier 2");
    expect(inspector()!.textContent).toContain("f2a");
  });

  it("names_no_decider_for_a_permission_tervin_has_no_request_for", async () => {
    // The card used to read "Tervin is not holding the request — its runtime is deciding
    // this one", concluded from `pendingApprovals` having no entry for the Thread. That
    // is an absence, not evidence, and two ordinary things produce it while Tervin is in
    // fact holding the request: `permission.requested` and the state change arrive on
    // different channels, so the list is empty between them on *every* request; and a
    // failed `rules_pending` leaves it empty until the next event. Either way the panel
    // whose subject is the gate was announcing there was no gate.
    useWorkspace.setState({
      threads: { [thread().id]: thread({ state: "waiting_for_permission" }) },
      activeThreadId: thread().id,
      pendingApprovals: [],
      inspectorOpen: true,
    });
    await mountApp();

    const text = inspector()!.textContent ?? "";
    expect(text).toContain("Waiting for permission.");
    expect(text).toContain("Tervin has no request for this Thread");
    // The claim about who is deciding is what had to go: Tervin cannot see that from
    // here, and saying it inverted the one fact this panel exists to report.
    expect(text).not.toContain("runtime is deciding");
  });
});

describe("answering a permission request", () => {
  /** Set the workspace up with one Thread and one request waiting on it. */
  function waiting() {
    useWorkspace.setState({
      threads: { [thread().id]: thread() },
      activeThreadId: thread().id,
      pendingApprovals: [pendingRequest()],
    });
  }

  it("the_inspector_and_the_sheet_send_the_same_decision_and_leave_the_same_state", async () => {
    // First: the whole journey through the inspector. The sheet is up, the user moves
    // the request into the panel, and answers it there.
    waiting();
    await mountApp();
    expect(sheet()).not.toBeNull();

    await act(async () => {
      fireEvent.click(document.querySelector('[data-testid="approval-to-inspector"]')!);
    });

    // Moving it is not deciding it: nothing has left the process yet, and the request
    // is still pending with the action still blocked.
    expect(api.rulesResolve).not.toHaveBeenCalled();
    expect(useWorkspace.getState().pendingApprovals).toHaveLength(1);
    // Exactly one rendering is on screen — the modal has stepped aside for the card.
    expect(sheet()).toBeNull();
    const card = document.querySelector('[data-testid="inspector-permission"]');
    if (!card) throw new Error("the request did not arrive in the inspector");
    expect(card.textContent).toContain("rm -rf build");

    await act(async () => {
      fireEvent.click(document.querySelector('[data-testid="inspector-approve"]')!);
    });
    const fromInspector = decisionState();
    const inspectorCalls = vi.mocked(api.rulesResolve).mock.calls;

    // Then: the same request, answered in the sheet, from a workspace reset to the
    // same starting point.
    cleanup();
    vi.mocked(api.rulesResolve).mockClear();
    vi.mocked(api.rulesPending).mockClear();
    resetWorkspace();
    waiting();
    await mountApp();

    await act(async () => {
      // "Allow once" is the redesign's word for the same decision the inspector's
      // `inspector-approve` sends. The two surfaces are deliberately not asserted to use
      // the same *label* — the whole claim below is that they send the same call and
      // leave the same state — but they do have to be the same decision, so this picks
      // the sheet's once-scoped button by the words on it rather than by position.
      const approve = [...document.querySelectorAll("button")].find(
        (b) => b.textContent === "Allow once",
      );
      if (!approve) throw new Error("the sheet drew no once-scoped approval");
      fireEvent.click(approve);
    });

    // One call each, the same call, and the same state afterwards. Anything else is
    // two audit entries for one decision.
    expect(inspectorCalls).toHaveLength(1);
    expect(vi.mocked(api.rulesResolve).mock.calls).toEqual(inspectorCalls);
    expect(api.rulesResolve).toHaveBeenCalledWith("req-1", {
      outcome: "approve",
      scope: { scope: "once" },
    });
    await waitFor(() => expect(useWorkspace.getState().pendingApprovals).toHaveLength(0));
    expect(decisionState()).toEqual({ ...fromInspector, deferredApprovalId: null });

    // And the pending set was re-read from the host rather than inferred by dropping
    // the answered request locally — a scope wider than `once` leaves a grant behind.
    const resolved = vi.mocked(api.rulesResolve).mock.invocationCallOrder[0]!;
    const reread = vi.mocked(api.rulesPending).mock.invocationCallOrder[0]!;
    expect(reread).toBeGreaterThan(resolved);
  });

  it("denying_from_the_inspector_sends_a_deny_and_never_an_approval", async () => {
    waiting();
    useWorkspace.setState({ inspectorOpen: true, deferredApprovalId: "req-1" });
    await mountApp();

    await act(async () => {
      fireEvent.click(document.querySelector('[data-testid="inspector-deny"]')!);
    });

    expect(api.rulesResolve).toHaveBeenCalledTimes(1);
    expect(api.rulesResolve).toHaveBeenCalledWith("req-1", {
      outcome: "deny",
      reason: "Denied by the user.",
    });
  });

  it("closing_the_inspector_puts_an_unanswered_request_back_in_front_of_the_user", async () => {
    // The rule that makes the hand-off safe: the sheet's absence is derived from the
    // panel still showing the request, so there is no state that can leave a pending
    // request with nowhere at all to be answered.
    waiting();
    useWorkspace.setState({ inspectorOpen: true, deferredApprovalId: "req-1" });
    await mountApp();
    expect(sheet()).toBeNull();

    act(() => useWorkspace.getState().setInspectorOpen(false));

    expect(sheet()).not.toBeNull();
    expect(useWorkspace.getState().pendingApprovals).toHaveLength(1);
  });

  it("stops_following_the_answered_request_s_thread_once_it_has_been_answered", async () => {
    // The hand-off has to stop the panel following the focus away — otherwise the button
    // puts the question somewhere the user is about to leave — and it did that by pinning
    // the Thread. A pin is durable and nothing retracts it, so the panel stayed on that
    // Thread for the rest of the session, with an *Unpin* button the user never pressed
    // Pin on as the only clue. Held by derivation now, it lasts exactly as long as the
    // request is pending.
    const other = thread({ id: "thr_zzzz", title: "Something else entirely", state: "executing" });
    useWorkspace.setState({
      threads: { [thread().id]: thread(), [other.id]: other },
      activeThreadId: thread().id,
      pendingApprovals: [pendingRequest()],
    });
    await mountApp();

    await act(async () => {
      fireEvent.click(document.querySelector('[data-testid="approval-to-inspector"]')!);
    });
    // While it is pending the question holds the panel, even as the focus moves off.
    act(() => useWorkspace.getState().setActiveThread(other.id));
    expect(inspector()!.textContent).toContain("Add hunk-level revert");
    expect(useWorkspace.getState().inspectorPin).toBeNull();

    await act(async () => {
      fireEvent.click(document.querySelector('[data-testid="inspector-approve"]')!);
    });
    await waitFor(() => expect(useWorkspace.getState().pendingApprovals).toHaveLength(0));

    // Answered, so the hold is over and the panel is about the Thread in focus again.
    expect(inspector()!.textContent).toContain("Something else entirely");
    expect(inspector()!.textContent).not.toContain("Add hunk-level revert");
  });

  it("offers_no_hand_off_for_a_request_that_belongs_to_no_thread", async () => {
    // A command Tervin classified in a pane has no Thread and therefore no card. An
    // absent control is correct here; a disabled one would be the silent disabled
    // control docs/DESIGN.md rejects by name.
    useWorkspace.setState({ pendingApprovals: [pendingRequest({ thread_id: null })] });
    await mountApp();

    expect(sheet()).not.toBeNull();
    expect(document.querySelector('[data-testid="approval-to-inspector"]')).toBeNull();
  });
});

describe("the changed-file footer", () => {
  it("opens_review_on_the_file_that_was_clicked_rather_than_the_first_one", async () => {
    const paths = ["crates/rules-engine/src/lib.rs", "ui/src/components/ReviewPanel.tsx"];
    vi.spyOn(api, "gitDiff").mockResolvedValue(paths.map(diff));
    // Answered by the host rather than written into the store: startup re-reads the
    // status, and a fixture set beside that read would be overwritten by the null a
    // failing call produces.
    vi.spyOn(api, "gitStatus").mockResolvedValue({
      root: "/proj",
      branch: "v1",
      head_sha: null,
      detached: false,
      upstream: null,
      ahead: 0,
      behind: 0,
      files: paths.map(changed),
      dirty: true,
      operation_in_progress: null,
    });
    useWorkspace.setState({ inspectorOpen: true });
    await mountApp();
    await waitFor(() =>
      expect(document.querySelectorAll('[data-testid="inspector-changed-file"]').length)
        .toBeGreaterThan(0),
    );

    const rows = document.querySelectorAll('[data-testid="inspector-changed-file"]');
    expect(rows).toHaveLength(2);
    // The second, deliberately: selecting the first would also be what Review does on
    // its own, so only the second proves the selection crossed the surfaces.
    await act(async () => {
      fireEvent.click(rows[1]!);
    });

    expect(useWorkspace.getState().surface).toBe("review");
    expect(useWorkspace.getState().reviewFile).toBe(paths[1]);

    // And Review is showing that file's diff, not the first file's — which is the
    // claim, since a panel holding its selection in local state would mount on the
    // first row and look identical in the store.
    await waitFor(() => {
      const surface = document.querySelector('[data-testid="surface-area"]')!;
      expect(surface.textContent).toContain(`added to ${paths[1]}`);
    });
    expect(
      document.querySelector('[data-testid="surface-area"]')!.textContent,
    ).not.toContain(`added to ${paths[0]}`);
  });

  it("opens_the_untracked_file_it_named_rather_than_some_other_file_s_diff", async () => {
    // `git status` lists untracked files and `git diff` in every mode is blind to them,
    // so the row promised "Open newfile.rs in Review" and Review opened whichever file
    // its list happened to start with — silently. Both halves are fixed: `git_diff`
    // answers for an untracked path, and Review asks for the selection by name instead
    // of falling through to the first row.
    const tracked = "crates/rules-engine/src/lib.rs";
    const untracked = "newfile.rs";
    vi.spyOn(api, "gitDiff").mockImplementation(async (_mode, path) =>
      // The whole-list call carries the tracked file; the by-path call is the only one
      // that can answer for the untracked one, which is what the row now relies on.
      path === untracked ? [diff(untracked)] : path ? [] : [diff(tracked)],
    );
    vi.spyOn(api, "gitStatus").mockResolvedValue({
      root: "/proj",
      branch: "v1",
      head_sha: null,
      detached: false,
      upstream: null,
      ahead: 0,
      behind: 0,
      files: [changed(tracked), { ...changed(untracked), stage: "untracked", worktree_change: "untracked" }],
      dirty: true,
      operation_in_progress: null,
    });
    useWorkspace.setState({ inspectorOpen: true });
    await mountApp();
    await waitFor(() =>
      expect(document.querySelectorAll('[data-testid="inspector-changed-file"]').length).toBe(2),
    );

    const rows = document.querySelectorAll('[data-testid="inspector-changed-file"]');
    expect(rows[1]!.getAttribute("title")).toBe(`Open ${untracked} in Review`);
    await act(async () => {
      fireEvent.click(rows[1]!);
    });

    await waitFor(() => {
      const surface = document.querySelector('[data-testid="surface-area"]')!;
      expect(surface.textContent).toContain(`added to ${untracked}`);
    });
    expect(useWorkspace.getState().reviewFile).toBe(untracked);
    // The failure this replaces, asserted as an absence: the tracked file's diff on
    // screen after asking for the untracked one is exactly what used to happen.
    expect(
      document.querySelector('[data-testid="surface-area"]')!.textContent,
    ).not.toContain(`added to ${tracked}`);
  });

  it("routes_a_wholly_untracked_directory_to_review_without_promising_a_diff_of_it", async () => {
    // `git status --untracked-files=normal` reports one entry for a directory nothing in
    // it is tracked in, and there is no diff of a directory to open. Promising one and
    // then showing another file is the same lie one row up, so the row says what it
    // actually does.
    const directory = "sub/";
    vi.spyOn(api, "gitDiff").mockResolvedValue([diff("sub/deep/other.rs")]);
    vi.spyOn(api, "gitStatus").mockResolvedValue({
      root: "/proj",
      branch: "v1",
      head_sha: null,
      detached: false,
      upstream: null,
      ahead: 0,
      behind: 0,
      files: [{ ...changed(directory), stage: "untracked", worktree_change: "untracked" }],
      dirty: true,
      operation_in_progress: null,
    });
    useWorkspace.setState({ inspectorOpen: true, reviewFile: "something/else.rs" });
    await mountApp();
    await waitFor(() =>
      expect(document.querySelectorAll('[data-testid="inspector-changed-file"]').length).toBe(1),
    );

    const row = document.querySelector('[data-testid="inspector-changed-file"]')!;
    expect(row.getAttribute("title")).toBe(`Everything untracked under ${directory}, in Review`);
    await act(async () => {
      fireEvent.click(row);
    });

    expect(useWorkspace.getState().surface).toBe("review");
    // Nothing claimed, so Review opens its own first row rather than being told a path
    // it cannot honour. Review derives the open file from its list now and no longer
    // writes it back into the store, so what is read is the file it drew.
    await waitFor(() =>
      expect(document.querySelector('[data-testid="review-file"]')?.textContent).toContain("sub/deep/other.rs"),
    );
  });

  it("says_which_of_the_two_silences_it_is_when_there_is_no_git_status", async () => {
    // `refreshGit` answers null both for a directory that is not a repository and for
    // a call that failed, and the panel cannot tell those apart — so it says what it
    // has rather than picking one.
    useWorkspace.setState({ inspectorOpen: true, gitStatus: null });
    await mountApp();

    const footer = document.querySelector('[data-testid="inspector-changed-files"]')!;
    expect(footer.textContent).toContain("No git status.");
    expect(document.querySelectorAll('[data-testid="inspector-changed-file"]')).toHaveLength(0);
  });
});
