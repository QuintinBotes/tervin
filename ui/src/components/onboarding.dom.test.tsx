/**
 * @vitest-environment jsdom
 *
 * First run: one dialog, four rows, a count that is counted, and no wizard.
 *
 * Four separate things can go wrong with a first-run flow, and only one of them is
 * about what it looks like.
 *
 * **It can open when it should not.** "First launch" here is an *observation* — the
 * settings row is absent — and the failure mode is treating a read that threw as the
 * same thing. Every test in this repository's jsdom lane boots the app behind an IPC
 * bridge that rejects (`app.harness.tsx`), which makes this tree the exact machine
 * where that mistake would be invisible: onboarding would open over every one of them
 * and each would look like a workspace that had merely gained an overlay.
 *
 * **It can cover a question.** This is the highest dialog in the product, so a setup
 * screen drawn over an approval sheet would hide the one thing the app is blocked on.
 * Spec 21.7 asks for that to be asserted rather than trusted, and the assertion has two
 * halves: the dialog is not drawn while a request is waiting, and stepping aside does
 * not spend the profile's one first run.
 *
 * **It can trap somebody.** Escape is the way out at any row, so what is asserted is
 * not that the overlay went away but that a terminal is there afterwards and takes
 * keystrokes. A dialog that closes onto a workspace with no pane in it is the same
 * defect as one that will not close.
 *
 * **It can claim something.** Two ways: writing before consent, and saying more was
 * carried across than was. Both are asserted below — nothing is written until one named
 * control is pressed, and what Tervin read and *cannot* carry across is on the same row
 * as what it can, in sentences this file holds in place so removing one has to be
 * deliberate. Those five sentences survived the wizard being replaced, which is what
 * "the form changed and the content did not" has to mean to be checkable.
 *
 * The IPC boundary is where the stubs are and the only place they are. The store, the
 * overlay guard, the window key handler, the real panes and the real Settings panel are
 * all live below it.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent } from "@testing-library/react";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as api from "../lib/api";
import {
  installBrowserGaps,
  mountApp,
  pressKey,
  resetWorkspace,
  setWindowWidth,
} from "../app.harness";
import { ONBOARDING_KEY, overlayOpen, useWorkspace } from "../lib/store";
import { DISCLOSURE_READS_TODAY } from "../lib/disclosure";
import {
  doneCount,
  DIALOG_WIDTH,
  IMPORT_SCOPE,
  NOT_CARRIED_ACROSS,
  NOTHING_CHANGED_YET,
  PRIVACY_ENUMERATED,
  PRIVACY_LINE,
  setupRows,
  type SetupInput,
} from "./Onboarding";

/** Settings written, by key, most recent last. */
let saved: [string, string][];
/** Every settings row the host holds, by key. Absent means the row is not there. */
let stored: Map<string, string>;
/** How many times the machine survey was actually asked for. */
let surveyCalls = 0;
/** What `environment` answers with, so a row can change after an install. */
let environment: api.ShellEnvironment;

/** Tervin's hook for one shell, in the shape `IntegrationStatus` arrives in. */
function integration(installed: boolean): api.IntegrationStatus {
  return {
    shell: "zsh",
    // The script is Tervin's own file and is written whether or not the startup file
    // loads it. `installed` is the half the row is about: the line is in place.
    script_written: true,
    script_path: "/Users/someone/.config/tervin/shell/tervin.zsh",
    installed,
    rc_path: "/Users/someone/.zshrc",
    proposed_line: 'source "$HOME/.config/tervin/shell/tervin.zsh"',
    mechanism: "source_line",
  };
}

/**
 * A shell environment in the shape `environment` answers with.
 *
 * `project_root` is the project row's answer and `integration` is the shell row's, so
 * two of the four rows are built out of this rather than out of the survey — which is
 * deliberate, because it is the record that is re-read after an install.
 */
function shellEnvironment(over: Partial<api.ShellEnvironment> = {}): api.ShellEnvironment {
  return {
    shell: "/bin/zsh",
    integration: [],
    aliases: {
      aliases: {},
      functions: [],
      global_aliases: {},
      shell: "zsh",
      notes: [],
      enumerated: true,
    },
    project_root: "/Users/someone/code/widget-service",
    home: "/Users/someone",
    notices: [],
    completion: null,
    supervisor: { kind: "window", socket: null, reason: "no daemon was asked for", lost: null },
    version: "0.1.0",
    ...over,
  };
}

/** A request the app is blocked on, as the engine hands one over. */
function pendingRequest(): api.ApprovalRequest {
  return {
    id: "req-1",
    action: "rm -rf build",
    kind: "command",
    cwd: "/tmp/project",
    host: "local",
    thread_id: null,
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
  };
}

/**
 * The host, with a settings table that answers rather than throws.
 *
 * `stored` starts empty, which is a profile that has never been through first run —
 * the state this whole file is about. A test that wants a returning user puts a row in
 * it before mounting.
 */
function backend(): void {
  saved = [];
  stored = new Map();
  surveyCalls = 0;
  environment = shellEnvironment();

  vi.spyOn(api, "settingsGet").mockImplementation(async (key) => stored.get(key) ?? null);
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
    stored.set(key, value);
  });
  vi.spyOn(api, "environment").mockImplementation(async () => environment);
  vi.spyOn(api, "onboardingSurvey").mockImplementation(async () => {
    surveyCalls += 1;
    return {};
  });
}

/** Let the startup chain finish: a settings read, a pane, and the flow's own decision. */
async function settle(ticks = 8): Promise<void> {
  await act(async () => {
    for (let i = 0; i < ticks; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

/** Mount, then wait for startup to have reached its decision about first run. */
async function launch(): Promise<HTMLElement> {
  const { container } = await mountApp();
  // Polled rather than slept against: the decision is one awaited IPC read past the
  // pane, so a slower machine must not turn this into a flaky suite.
  for (let i = 0; i < 60 && !useWorkspace.getState().onboardingOpen; i++) {
    await settle(1);
  }
  await settle(3);
  return container;
}

/**
 * Where a keystroke in a pane actually lands.
 *
 * xterm puts a hidden textarea inside the surface and reads the terminal's input from
 * it, so this is the real target rather than a stand-in for one. The same helper
 * `app.keys.dom.test.tsx` uses, and for the same reason.
 */
function paneInput(container: HTMLElement): Element {
  const input = container.querySelector(".terminal-surface .xterm-helper-textarea");
  if (!input) throw new Error("no pane rendered, so there is no terminal to be usable");
  return input;
}

function onboarding(container: HTMLElement): HTMLElement | null {
  return container.querySelector("[data-testid='onboarding']");
}

/** The four rows as they are drawn, in order, by the id each carries. */
function rowIds(container: HTMLElement): string[] {
  return [...container.querySelectorAll("[data-testid^='onboarding-row-']")].map((row) =>
    row.getAttribute("data-testid")!.replace("onboarding-row-", ""),
  );
}

/** One row's state word, which is the only thing on it that says where it stands. */
function stateWord(container: HTMLElement, id: string): string | null {
  return container.querySelector(`[data-testid='onboarding-state-${id}']`)?.textContent ?? null;
}

function progress(container: HTMLElement): string | null {
  return container.querySelector("[data-testid='onboarding-progress']")?.textContent ?? null;
}

/**
 * The repository root, found by walking up until `package.json` is under foot.
 *
 * `process.cwd()` is where the run was started, which is the root today and is not
 * something to depend on — a run started from `ui/` would silently read nothing and the
 * assertion below would fail with a path rather than with its own claim.
 */
function repoRoot(): string {
  let dir = process.cwd();
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, "package.json")) && existsSync(join(dir, "crates"))) return dir;
    dir = join(dir, "..");
  }
  throw new Error(`no repository root above ${process.cwd()}`);
}

function press(container: HTMLElement, testid: string): void {
  const button = container.querySelector(`[data-testid='${testid}']`);
  if (!button) throw new Error(`${testid} is not on screen`);
  fireEvent.click(button);
}

beforeAll(() => {
  installBrowserGaps();
  // Wide enough that no surface collapses; the width claims are made elsewhere.
  setWindowWidth(1400);
});

beforeEach(() => {
  vi.restoreAllMocks();
  resetWorkspace();
});

// `App` registers its keydown listener on `window` with capture, so a surviving
// instance would answer the next test's keys as well as its own.
afterEach(cleanup);

describe("when first run opens", () => {
  it("a_fresh_profile_opens_one_dialog_of_four_rows_and_no_steps", async () => {
    backend();
    const container = await launch();

    expect(useWorkspace.getState().onboardingOpen).toBe(true);
    const view = onboarding(container);
    expect(view).not.toBeNull();
    expect(view!.textContent).toContain("Set up Tervin");

    // Four rows, in the order spec 21.7 lists them, and no fifth. The disclosure level
    // is deliberately not among them: it is a preference with a safe default rather
    // than a setup step.
    expect(rowIds(container)).toEqual(["shell", "project", "agents", "import"]);
    // One card, 620px wide, and not two dialogs stacked.
    const cards = view!.querySelectorAll(".overlay-surface");
    expect(cards.length).toBe(1);
    expect((cards[0] as HTMLElement).style.width).toBe(`min(${DIALOG_WIDTH}px, 94vw)`);

    // The count, and nothing that spins: a bar would imply an order these four rows do
    // not have and a duration nothing here knows.
    expect(progress(container)).toMatch(/^[0-4] of 4 done$/);
    expect(view!.querySelector("progress")).toBeNull();
    expect(view!.querySelector("[role='progressbar']")).toBeNull();
    // And no step counter anywhere, which is the wizard this slice replaced.
    expect(view!.textContent).not.toMatch(/Step \d of \d/);

    // The terminal is already behind it, which is what makes every skip below land
    // somewhere usable rather than having to build one on the way out.
    paneInput(container);
    // Opening the flow writes nothing. The row is recorded when it is left, so a crash
    // mid-setup does not count as having been through it.
    expect(saved).toEqual([]);
  });

  it("a_settings_read_that_failed_is_not_treated_as_a_first_run", async () => {
    backend();
    // The host is there and cannot answer: a locked database, a command that has not
    // finished registering. This says nothing whatsoever about whether this profile has
    // seen first run, and the only honest response is to leave the workspace alone.
    vi.spyOn(api, "settingsGet").mockRejectedValue(new Error("database is locked"));

    const container = await launch();

    expect(useWorkspace.getState().onboardingOpen).toBe(false);
    expect(onboarding(container)).toBeNull();
    // Nothing was recorded either. A failed read must not be answered by writing a row
    // that would make the *next* launch skip a flow this profile may never have seen.
    expect(saved.filter(([key]) => key === ONBOARDING_KEY)).toEqual([]);
    // The workspace behind it is the ordinary one, with the keyboard where it belongs.
    expect(overlayOpen(useWorkspace.getState())).toBe(false);
    expect(pressKey(paneInput(container), "Escape").reachedTarget).toBe(true);
  });

  it("a_profile_that_has_already_been_through_it_is_left_alone", async () => {
    backend();
    // The other half of the observation. Without this the test above would still pass
    // on a build that never opened the flow at all.
    stored.set(ONBOARDING_KEY, "skipped");

    const container = await launch();

    expect(useWorkspace.getState().onboardingOpen).toBe(false);
    expect(onboarding(container)).toBeNull();
  });
});

/**
 * The count, and the rule behind it.
 *
 * `n of 4 done` is the one number on this screen, and the failure it can have is the
 * failure every progress indicator has: agreeing with a counter somebody kept rather
 * than with what is on screen. So it is counted off the same array the rows are drawn
 * from, and both halves are asserted — the pure rule here, the rendered string below.
 */
describe("the count of what is done", () => {
  /** A machine Tervin has read nothing about. */
  const NOTHING: SetupInput = {
    survey: { state: "unread" },
    environment: null,
    applied: null,
    offers: 0,
  };

  it("counts_rows_that_are_true_of_this_machine_rather_than_rows_that_were_visited", () => {
    expect(doneCount(setupRows(NOTHING))).toBe("0 of 4 done");
    // Every one of the four settled, three of them by facts about the machine and one
    // by the only control in the dialog that writes.
    const all: SetupInput = {
      survey: {
        state: "read",
        survey: {
          shell: { shell: "zsh", integration: integration(true) },
          project: { root: "/Users/someone/code/widget-service", truncated: false },
          agents: [
            {
              runtime_id: "codex",
              display_name: "Codex",
              tier: "enhanced_cli",
              presence: { state: "installed", version: "0.146.0" },
            },
          ],
        },
      },
      environment: shellEnvironment({ integration: [integration(true)] }),
      applied: [],
      offers: 0,
    };
    expect(doneCount(setupRows(all))).toBe("4 of 4 done");
  });

  it("a_survey_that_has_not_answered_says_reading_rather_than_none", () => {
    // The distinction the whole `SurveyState` type exists to keep: a probe that has not
    // come back is not evidence that a machine has nothing on it. Three rows read the
    // survey and all three have to say so, because "none found" on a first-run screen
    // is a claim about somebody's machine.
    const words = Object.fromEntries(setupRows(NOTHING).map((r) => [r.id, r.word]));
    expect(words).toEqual({
      shell: "reading this machine",
      project: "reading this machine",
      agents: "reading this machine",
      import: "reading this machine",
    });

    const failed = setupRows({ ...NOTHING, survey: { state: "failed", reason: "no" } });
    expect(failed.map((r) => r.word)).toEqual(["not read", "not read", "not read", "not read"]);
    expect(failed.every((r) => !r.done)).toBe(true);
  });

  it("an_agent_found_but_not_confirmed_is_not_counted_as_one_that_is_here", () => {
    // `AgentPresence` has no "absent" member: an agent whose absence was established is
    // not in the survey at all, so an `unknown` row is an open question rather than a
    // negative. Counting it as found would be the tier badge without the sentence,
    // which is the exact claim spec 19 forbids.
    const rows = setupRows({
      ...NOTHING,
      survey: {
        state: "read",
        survey: {
          agents: [
            {
              runtime_id: "claude-code",
              display_name: "Claude Code",
              tier: "structured",
              presence: { state: "unknown", reason: "`claude` was not on this process's PATH." },
            },
          ],
        },
      },
    });
    const agents = rows.find((r) => r.id === "agents")!;
    expect(agents.word).toBe("none confirmed");
    expect(agents.done).toBe(false);
  });

  it("a_machine_with_nothing_to_bring_across_is_settled_rather_than_stuck", () => {
    // The row cannot be completed by any action, because there is no action: the survey
    // answered and found nothing importable. Left undone it would hold the count at
    // three for good — a number saying there is something left to do when there is not.
    const rows = setupRows({
      ...NOTHING,
      survey: { state: "read", survey: {} },
      offers: 0,
    });
    const importRow = rows.find((r) => r.id === "import")!;
    expect(importRow.done).toBe(true);
    // And the word says which of the two settled states this is, so "applied" and
    // "there was nothing" do not read the same.
    expect(importRow.word).toBe("nothing found to bring across");
    expect(
      setupRows({ ...NOTHING, survey: { state: "read", survey: {} }, applied: [] }).find(
        (r) => r.id === "import",
      )!.word,
    ).toBe("nothing was ticked");
  });

  it("the_header_prints_the_same_count_the_rows_are_drawn_from", async () => {
    backend();
    // A machine where two of the four are already true: the hook is in, and a project is
    // open. Nothing here has been clicked, which is the point — the count is a reading
    // of the machine, so re-running setup after installing the hook from Settings opens
    // on a row that is already done.
    environment = shellEnvironment({ integration: [integration(true)] });
    const container = await launch();

    expect(stateWord(container, "shell")).toBe("installed");
    expect(stateWord(container, "project")).toBe("open");
    expect(progress(container)).toBe(doneCount(setupRows({
      survey: useWorkspace.getState().onboardingSurvey,
      environment: useWorkspace.getState().environment,
      applied: null,
      offers: 0,
    })));
    expect(progress(container)).toBe("3 of 4 done");
    // Each row says so on itself as well, so a state word and the count cannot part
    // company without one of the two failing.
    const done = (id: string) =>
      container
        .querySelector(`[data-testid='onboarding-row-${id}']`)!
        .getAttribute("data-done");
    expect([done("shell"), done("project"), done("agents"), done("import")]).toEqual([
      "true",
      "true",
      "false",
      "true",
    ]);
  });
});

describe("leaving first run", () => {
  it("escape_at_any_row_leaves_a_usable_terminal", async () => {
    backend();
    const container = await launch();
    expect(useWorkspace.getState().onboardingOpen).toBe(true);

    // Once per row, with the keyboard inside that row's part of the dialog: the rows
    // are independent, so "Escape works" has to be true wherever somebody has got to
    // rather than only at the top of the card.
    for (const id of ["shell", "project", "agents", "import"] as const) {
      if (!useWorkspace.getState().onboardingOpen) {
        act(() => {
          useWorkspace.getState().beginOnboarding();
        });
        await settle(2);
      }
      const row = container.querySelector(`[data-testid='onboarding-row-${id}']`);
      expect(row, `${id} is not on screen`).not.toBeNull();

      // Aimed at the pane, which is where a real Escape during first run lands: the
      // window handler runs in capture, so this is the only place the key can be
      // answered — a branch inside the overlay would never see it.
      const escape = pressKey(paneInput(container), "Escape");
      expect(escape.reachedTarget, `at ${id} the pane answered Escape`).toBe(false);
      await settle(2);

      // The flow is gone, the guard is down, and the terminal is both present and
      // taking keys — Escape is a real keystroke programs depend on, and it now reaches
      // the program in the pane rather than being eaten by an overlay that is not there.
      expect(useWorkspace.getState().onboardingOpen, `${id} stayed open`).toBe(false);
      expect(onboarding(container)).toBeNull();
      expect(overlayOpen(useWorkspace.getState())).toBe(false);
      expect(useWorkspace.getState().tabs.length).toBeGreaterThan(0);
      expect(pressKey(paneInput(container), "Escape").reachedTarget).toBe(true);
    }

    // Recorded, so it does not open again on the next launch. Written every time it is
    // left, which is what makes a re-run from Settings cost nothing to leave again.
    expect(saved.filter(([key]) => key === ONBOARDING_KEY).at(-1)).toEqual([
      ONBOARDING_KEY,
      "skipped",
    ]);
  });

  it("an_escape_that_closed_something_else_does_not_record_a_skipped_first_run", async () => {
    backend();
    stored.set(ONBOARDING_KEY, "skipped");
    const container = await launch();
    saved = [];

    // `overlay.close` calls `dismissOnboarding` unconditionally, because that handler is
    // where every overlay's Escape is answered. Without the guard inside it, dismissing
    // a command palette would write a settings row about a screen nobody saw.
    act(() => {
      useWorkspace.getState().setPalette(true);
    });
    pressKey(paneInput(container), "Escape");
    await settle(2);

    expect(useWorkspace.getState().paletteOpen).toBe(false);
    expect(saved).toEqual([]);
  });

  it("an_escape_aimed_at_a_palette_over_first_run_does_not_spend_the_first_run", async () => {
    backend();
    const container = await launch();
    expect(useWorkspace.getState().onboardingOpen).toBe(true);
    saved = [];

    // The real sequence, and the reason the guard is not just "is the flow up": every
    // `global` binding still resolves while first run is drawn, so ⌘P mounts the palette
    // over it and ⌘, mounts Settings *behind* its scrim. The Escape that follows is an
    // answer about the palette and about nothing else.
    act(() => {
      useWorkspace.getState().setPalette(true);
    });
    await settle(2);

    pressKey(paneInput(container), "Escape");
    await settle(2);

    expect(useWorkspace.getState().paletteOpen).toBe(false);
    expect(useWorkspace.getState().onboardingOpen, "the palette took first run with it").toBe(
      true,
    );
    expect(onboarding(container)).not.toBeNull();
    // The row is what makes this permanent: written once, it is what
    // `openOnboardingIfUnseen` reads on every later launch, and the only remaining way
    // in is a control in Settings this user has not seen.
    expect(saved.filter(([key]) => key === ONBOARDING_KEY)).toEqual([]);

    // And the next Escape, with nothing else on screen, is still the answer it always
    // was — the guard narrows what counts as one, it does not remove the way out.
    pressKey(paneInput(container), "Escape");
    await settle(2);

    expect(useWorkspace.getState().onboardingOpen).toBe(false);
    expect(saved.filter(([key]) => key === ONBOARDING_KEY).at(-1)).toEqual([
      ONBOARDING_KEY,
      "skipped",
    ]);
  });

  it("finishing_with_the_dialogs_own_control_records_that_it_was_finished", async () => {
    backend();
    const container = await launch();

    press(container, "onboarding-done");
    await settle(2);

    expect(useWorkspace.getState().onboardingOpen).toBe(false);
    // A different word from a skip. Both close the question; only one of them says the
    // dialog was read through, and collapsing them would throw that away for nothing.
    expect(saved.filter(([key]) => key === ONBOARDING_KEY).at(-1)).toEqual([
      ONBOARDING_KEY,
      "completed",
    ]);
  });
});

/**
 * The claim spec 21.7 asks be asserted rather than trusted.
 *
 * Onboarding is `zIndex: 170`, above every other dialog in the product, which is only
 * safe because it is mutually exclusive with them in practice. "In practice" is the
 * part that is worth a test: an approval sheet hidden behind a setup screen is the app
 * blocked on a question with the question covered up.
 */
describe("first run and a question the app is blocked on", () => {
  it("onboarding_is_not_drawn_over_a_permission_request_that_is_waiting", async () => {
    backend();
    const container = await launch();
    expect(onboarding(container)).not.toBeNull();
    saved = [];

    act(() => {
      useWorkspace.setState({ pendingApprovals: [pendingRequest()] });
    });
    await settle(2);

    // Gone from the screen, and the sheet is what is on it.
    expect(onboarding(container)).toBeNull();
    expect(container.querySelector("[data-testid='approval-sheet']")).not.toBeNull();
    // Stepped aside, not spent: the flag is still up and no row was written. Closing
    // instead would either record a first run the user never saw or drop it with no way
    // back except a control in Settings they have not found yet.
    expect(useWorkspace.getState().onboardingOpen).toBe(true);
    expect(saved.filter(([key]) => key === ONBOARDING_KEY)).toEqual([]);
    // The keyboard is still taken — by the sheet, which is the dialog that needs it.
    expect(overlayOpen(useWorkspace.getState())).toBe(true);

    // And it comes back the moment the question is answered, which is what makes
    // yielding different from closing.
    act(() => {
      useWorkspace.setState({ pendingApprovals: [] });
    });
    await settle(2);
    expect(onboarding(container)).not.toBeNull();
    expect(saved.filter(([key]) => key === ONBOARDING_KEY)).toEqual([]);
  });

  it("an_escape_aimed_at_the_sheet_over_first_run_does_not_spend_the_first_run", async () => {
    backend();
    const container = await launch();
    act(() => {
      useWorkspace.setState({ pendingApprovals: [pendingRequest()] });
    });
    await settle(2);
    saved = [];

    // Escape reaches `overlay.close`, which calls `dismissOnboarding` unconditionally.
    // The guard inside it asks whether the dialog is *drawn* rather than whether the
    // flag is up, so a key pressed at a sheet cannot record a setup screen as skipped.
    pressKey(paneInput(container), "Escape");
    await settle(2);

    expect(useWorkspace.getState().onboardingOpen).toBe(true);
    expect(saved.filter(([key]) => key === ONBOARDING_KEY)).toEqual([]);
  });
});

describe("while first run is up", () => {
  it("onboarding_takes_the_keyboard_from_the_pane_underneath", async () => {
    backend();
    const container = await launch();

    // `overlayOpen` is the single guard, and this is what it is for: the pane behind a
    // first-run flow is at a fresh prompt, and a pane still holding the keyboard would
    // run whatever is on that prompt instead of answering the dialog.
    expect(overlayOpen(useWorkspace.getState())).toBe(true);
    // The terminal has given the keyboard up rather than merely being covered, and it
    // has gone somewhere: focus is on the dialog's own card. The card and not a control
    // — the one primary button here ends setup, and focusing it would make Return, the
    // key people press at a dialog, the key that leaves.
    expect(document.activeElement).not.toBe(paneInput(container));
    expect(document.activeElement).toBe(onboarding(container)!.querySelector(".overlay-surface"));
    // And a key aimed at the pane is answered by the overlay rather than reaching the
    // program in it.
    expect(pressKey(paneInput(container), "Escape").reachedTarget).toBe(false);
    await settle(2);

    // The control: with the flow gone, the same key goes back to the terminal. Without
    // this the assertion above would still pass on a build that swallowed Escape
    // everywhere, which is the defect that makes vim unusable.
    expect(overlayOpen(useWorkspace.getState())).toBe(false);
    expect(pressKey(paneInput(container), "Escape").reachedTarget).toBe(true);
  });

  it("the_dialog_says_it_is_reading_the_machine_and_says_why_when_it_cannot", async () => {
    backend();
    // The survey spawns a probe per agent adapter, so this is the one thing in the
    // dialog with a window where it is live and the answer has not come back. Held open
    // here rather than resolved, so the running state is observed rather than inferred.
    let answer: (survey: api.OnboardingSurvey) => void = () => {};
    vi.spyOn(api, "onboardingSurvey").mockImplementation(
      () => new Promise((resolve) => (answer = resolve)),
    );

    const container = await launch();

    expect(container.querySelector("[data-testid='onboarding-survey-running']")).not.toBeNull();
    // Said once, at the top, rather than once per row: three rows read the survey, and
    // one fact repeated three times reads as three findings.
    expect(stateWord(container, "agents")).toBe("reading this machine");
    // Leaving is live throughout. The dialog never blocks, which is what makes the
    // slowest thing in it something a reader can walk away from.
    expect(container.querySelector("[data-testid='onboarding-done']")).not.toBeNull();

    await act(async () => {
      answer({});
      await new Promise((resolve) => setTimeout(resolve, 1));
    });
    expect(container.querySelector("[data-testid='onboarding-survey-running']")).toBeNull();
  });

  it("a_survey_that_failed_is_not_drawn_as_a_machine_with_nothing_on_it", async () => {
    backend();
    vi.spyOn(api, "onboardingSurvey").mockRejectedValue(new Error("the host did not answer"));

    const container = await launch();
    await settle(4);

    const failed = container.querySelector("[data-testid='onboarding-survey-failed']");
    expect(failed).not.toBeNull();
    // The host's own words, and the distinction that matters said out loud: an empty
    // screen here would be a claim about somebody's machine that Tervin never made.
    expect(failed!.textContent).toContain("the host did not answer");
    expect(failed!.textContent).toContain("not the same as an empty machine");
    // Into the dialog and not onto the notice rail, which is drawn underneath this
    // overlay: a sentence pushed there while the flow is up is one nobody can read.
    expect(
      useWorkspace.getState().notices.filter((n) => n.includes("the host did not answer")),
    ).toEqual([]);
    // And there is a way to ask again, because a failed probe is not a verdict.
    expect(container.querySelector("[data-testid='onboarding-survey-retry']")).not.toBeNull();
  });

  it("an_agent_that_tervin_cannot_gate_says_so_on_the_row_that_lists_it", async () => {
    backend();
    // Codex's own note, verbatim from `codex/runtime.rs`. It is attached to an install
    // that answered `--version`, so nothing about the row says "something went wrong" —
    // and a first-run list drawing the tier badge and dropping this sentence would be
    // claiming a gate for an agent Tervin can only watch.
    const cannotGate =
      "Tervin reads Codex but cannot gate it: `codex exec` has no approval request to answer. Codex's own sandbox decides what runs.";
    const openQuestion =
      "`claude` was not found on this process's PATH, and the login shell would not say what is on its own.";
    vi.spyOn(api, "onboardingSurvey").mockResolvedValue({
      agents: [
        {
          runtime_id: "codex",
          display_name: "Codex",
          tier: "enhanced_cli",
          presence: { state: "installed", version: "0.146.0", path: "/opt/homebrew/bin/codex" },
          notes: [cannotGate],
        },
        {
          runtime_id: "claude-code",
          display_name: "Claude Code",
          tier: "structured",
          presence: { state: "unknown", reason: openQuestion },
          notes: [openQuestion, "Install Claude Code to use it here. Tervin runs without it."],
        },
      ],
    });

    const container = await launch();
    await settle(4);

    const row = container.querySelector("[data-testid='onboarding-row-agents']")!;
    expect(row.textContent).toContain(cannotGate);
    expect(row.textContent).toContain("Install Claude Code to use it here.");
    // The open question is the second column already. Said twice on one row it reads as
    // two findings about one agent.
    expect(row.textContent!.split(openQuestion)).toHaveLength(2);
    // One of the two answered `--version`, so the row counts one and not two.
    expect(stateWord(container, "agents")).toBe("1 found");
  });

  it("the_agents_row_says_tervin_does_not_install_them_rather_than_offering_a_control", async () => {
    backend();
    vi.spyOn(api, "onboardingSurvey").mockResolvedValue({
      agents: [
        {
          runtime_id: "codex",
          display_name: "Codex",
          tier: "enhanced_cli",
          presence: { state: "installed" },
        },
      ],
    });
    const container = await launch();
    await settle(4);

    const row = container.querySelector("[data-testid='onboarding-row-agents']")!;
    // No control at all rather than a dimmed one: Tervin does not install agents, and a
    // greyed-out button would be a control offering something it cannot do.
    expect(row.querySelectorAll("button").length).toBe(0);
    expect(row.textContent).toContain("Tervin does not install agents");
  });

  it("a_terminal_whose_palette_was_refused_is_listed_with_the_reason", async () => {
    backend();
    // The rule `onboarding.rs` keeps refusals in the response for: a list of terminals
    // that silently skips one reads as a list that checked it and found nothing.
    vi.spyOn(api, "onboardingSurvey").mockResolvedValue({
      palettes: [
        {
          source: "terminal_app",
          display_name: "Terminal.app",
          path: "~/Library/Preferences/com.apple.Terminal.plist",
          outcome: {
            state: "refused",
            // The shape of the real TERMINAL_APP_REASON in session-manager's palette.rs,
            // shortened: the preferences file is refused, and the reason names the route
            // that works — a .terminal export through the theme editor.
            reason:
              "Terminal.app keeps its colours as archived NSColor objects inside a preferences file that carries every profile on this machine, so Tervin did not read it. Export the profile and import the .terminal file in the theme editor.",
          },
        },
        {
          source: "ghostty",
          display_name: "Ghostty",
          path: "~/.config/ghostty/config",
          outcome: {
            state: "read",
            colors: [
              "#1d1f21", "#cc6666", "#b5bd68", "#f0c674",
              "#81a2be", "#b294bb", "#8abeb7", "#c5c8c6",
              "#666666", "#d54e53", "#b9ca4a", "#e7c547",
              "#7aa6da", "#c397d8", "#70c0b1", "#eaeaea",
            ],
          },
        },
      ],
    });

    const container = await launch();
    await settle(4);

    const refused = container.querySelector(
      "[data-testid='onboarding-palette-refused-terminal_app']",
    );
    expect(refused).not.toBeNull();
    expect(refused!.textContent).toContain("archived NSColor objects");
    // The one that was read is drawn as sixteen swatches, each named: a colour with no
    // name is decoration, and this one is the evidence for the row.
    const read = container.querySelector("[data-testid='onboarding-palette-ghostty']");
    expect(read?.children.length).toBe(16);
    expect(read?.querySelector("[aria-label='#cc6666']")).not.toBeNull();
  });
});

/**
 * The two rows whose subject is a fact about this machine rather than a list.
 *
 * Both have the same failure available to them — saying a thing is true because a
 * setting was read rather than because something was observed — and the shell row has
 * one more: writing to a file the user owns, which is the only other write in the whole
 * dialog.
 */
describe("the shell and project rows", () => {
  it("the_shell_row_says_installed_only_after_the_host_has_been_asked_again", async () => {
    backend();
    environment = shellEnvironment({ integration: [integration(false)] });
    const installs: string[] = [];
    vi.spyOn(api, "shellIntegrationInstall").mockImplementation(async (shell) => {
      installs.push(shell);
      // The host writes, and the row still says "not installed" until the environment
      // is read again — which is the whole point of reading the state off the record
      // that gets re-read rather than off the call's return.
      environment = shellEnvironment({ integration: [integration(true)] });
      return {};
    });

    const container = await launch();
    expect(stateWord(container, "shell")).toBe("not installed");
    expect(progress(container)).toBe("2 of 4 done");
    // The line that would be appended is on screen before anything is pressed.
    expect(container.querySelector("[data-testid='onboarding-shell-path']")?.textContent).toBe(
      'source "$HOME/.config/tervin/shell/tervin.zsh"',
    );

    press(container, "onboarding-shell-install");
    await settle(6);

    expect(installs).toEqual(["zsh"]);
    expect(stateWord(container, "shell")).toBe("installed");
    // The path it went into, which is the evidence, replaces the line it proposed.
    expect(container.querySelector("[data-testid='onboarding-shell-path']")?.textContent).toBe(
      "/Users/someone/.zshrc",
    );
    // And the count moved with it, because the count is a reading of the rows.
    expect(progress(container)).toBe("3 of 4 done");
  });

  it("an_install_that_failed_says_so_in_the_row_rather_than_on_a_rail_nobody_can_see", async () => {
    backend();
    environment = shellEnvironment({ integration: [integration(false)] });
    vi.spyOn(api, "shellIntegrationInstall").mockRejectedValue(
      new Error("/Users/someone/.zshrc is not writable"),
    );

    const container = await launch();
    const railBefore = [...useWorkspace.getState().notices];
    press(container, "onboarding-shell-install");
    await settle(6);

    const failed = container.querySelector("[data-testid='onboarding-shell-failed']");
    expect(failed?.textContent).toContain("is not writable");
    expect(failed?.textContent).toContain("Your startup file is as it was");
    // The notice rail is drawn *under* this overlay, so a sentence pushed there while
    // the dialog is up is one nobody can read.
    expect(useWorkspace.getState().notices).toEqual(railBefore);
    // Still not installed, and the count did not move on the strength of a call.
    expect(stateWord(container, "shell")).toBe("not installed");
  });

  it("the_program_name_this_row_matches_on_is_the_one_rust_detects", () => {
    // `environment.shell` is a path to a binary and `IntegrationStatus["shell"]` is the
    // shell's own name; for two of the five they differ, and matching `nu` against
    // `nushell` by string equality is how the row silently stops finding the status it
    // is about. The table in `Onboarding.tsx` is `Shell::detect` read back on this side,
    // so this reaches across and fails if the two part company — the same move
    // `ipc.registered.test.ts` makes into `crates/`, and for the same reason.
    const rust = readFileSync(
      join(repoRoot(), "crates", "shell-integration", "src", "lib.rs"),
      "utf8",
    );
    for (const arm of [
      '"zsh" => Some(Self::Zsh)',
      '"bash" | "sh" => Some(Self::Bash)',
      '"fish" => Some(Self::Fish)',
      '"pwsh" | "powershell" => Some(Self::PowerShell)',
      '"nu" | "nushell" => Some(Self::Nushell)',
    ]) {
      expect(rust, `Shell::detect no longer has the arm this row was written against`).toContain(
        arm,
      );
    }
  });

  it("a_shell_that_loads_whole_files_is_not_promised_a_backup_of_one", async () => {
    backend();
    // nushell loads whole files out of its own autoload directory, so the install writes
    // a file of Tervin's and edits nothing the user owns. The row that promised a backup
    // of a startup file would be describing somebody else's install — and the string in
    // `proposed_line` is a *destination* here rather than a line, which is the reason
    // `mechanism` exists at all.
    environment = shellEnvironment({
      shell: "/opt/homebrew/bin/nu",
      integration: [
        {
          shell: "nushell",
          script_written: true,
          script_path: "/Users/someone/.config/tervin/shell/tervin.nu",
          installed: false,
          rc_path: null,
          proposed_line: "/Users/someone/Library/Application Support/nushell/vendor/autoload/tervin.nu",
          mechanism: "vendor_autoload",
        },
      ],
    });

    const container = await launch();
    const row = container.querySelector("[data-testid='onboarding-row-shell']")!;
    expect(stateWord(container, "shell")).toBe("not installed");
    expect(row.textContent).toContain("nothing you own is edited");
    expect(row.textContent).not.toContain("backed up first");
    // And the destination is drawn with a tooltip saying it is a file Tervin writes
    // rather than a line about to be appended to something of theirs.
    expect(
      container.querySelector("[data-testid='onboarding-shell-path']")?.getAttribute("title"),
    ).toContain("Tervin writes this file");
  });

  it("a_shell_whose_hook_state_could_not_be_read_is_not_offered_an_install", async () => {
    backend();
    // The environment answered and reported no integration status for this shell, so
    // Tervin knows the name of the program and neither the file it would edit nor the
    // line it would add. A button here would be appending to somebody's startup file on
    // an inference.
    const container = await launch();

    expect(stateWord(container, "shell")).toBe("not read");
    expect(container.querySelector("[data-testid='onboarding-shell-install']")).toBeNull();
    const row = container.querySelector("[data-testid='onboarding-row-shell']")!;
    expect(row.textContent).toContain("could not read whether its hook is installed");
    expect(row.textContent).toContain("Settings → Shell integration");
  });

  it("the_project_row_draws_the_whole_path_and_says_where_a_different_one_is_opened", async () => {
    backend();
    const container = await launch();

    // In full and in mono, because a path is machine text and an abbreviated one names
    // nothing on disk.
    const root = container.querySelector("[data-testid='onboarding-project-root']");
    expect(root?.textContent).toBe("/Users/someone/code/widget-service");
    expect(root?.className).toContain("mono");

    // No picker here, and the row says where one is: a second route into `chooseProject`
    // from inside an overlay would report its failures onto the notice rail this overlay
    // is drawn on top of.
    const row = container.querySelector("[data-testid='onboarding-row-project']")!;
    expect(row.querySelectorAll("button").length).toBe(0);
    expect(
      container.querySelector("[data-testid='onboarding-project-note']")?.textContent,
    ).toContain("Open a different project");
  });
});

describe("what first run does not claim", () => {
  it("the_screen_says_what_it_cannot_carry_across", async () => {
    backend();
    vi.spyOn(api, "onboardingSurvey").mockResolvedValue({
      vscode: {
        settings_path: "~/Library/Application Support/Code/User/settings.json",
        font_family: "Berkeley Mono",
        font_size: 13,
        tab_size: 2,
        keybindings_path: "~/Library/Application Support/Code/User/keybindings.json",
      },
      ssh: {
        hosts: [{ alias: "build-box", target: "build.example.com" }],
        config_path: "~/.ssh/config",
      },
    });

    const container = await launch();
    await settle(4);

    // In the row that offers the import, because that is the sentence this one exists
    // to qualify.
    const row = container.querySelector("[data-testid='onboarding-row-import']")!;
    expect(
      container.querySelector("[data-testid='onboarding-import-note']")?.textContent,
    ).toBe(IMPORT_SCOPE);

    // Three things Tervin read and will not copy, each said where it is shown rather
    // than left to be inferred from a missing checkbox.
    expect(row.textContent).toContain(NOT_CARRIED_ACROSS);
    expect(row.textContent).toContain("no tab-width setting to put it in");
    expect(row.textContent).toContain("Nothing to bring across");
    // And none of the three has a box beside it, which is what the sentences are
    // explaining: a control that applied nothing would be worse than the explanation.
    expect(row.querySelector("[data-testid='onboarding-choice-ssh:build-box']")).toBeNull();
    expect(row.querySelector("[data-testid='onboarding-choice-vscode:tab']")).toBeNull();
  });

  it("none_of_the_five_carried_sentences_still_points_at_a_step", () => {
    // The five paragraphs spec 21.7 requires be carried across rather than rewritten for
    // the new form. Carrying a sentence is not the same as leaving every word of it: one
    // of the five opened "The next step lists", which was true of the wizard and became a
    // pointer at a screen that is not coming. Its claim is unchanged and its deixis is
    // not, and this is the assertion that keeps the other four from acquiring one.
    for (const sentence of [
      IMPORT_SCOPE,
      NOTHING_CHANGED_YET,
      NOT_CARRIED_ACROSS,
      PRIVACY_LINE,
      PRIVACY_ENUMERATED,
    ]) {
      expect(sentence, `"${sentence}" names a step in a dialog with none`).not.toMatch(
        /\bstep\b/i,
      );
    }
    // And the claims themselves, which is the half that had to survive: each names the
    // thing it is accountable for.
    //
    // Two of the three now read the claim off a different sentence than they did, and
    // both moved because a sweep cut a *restatement* rather than a claim. `IMPORT_SCOPE`
    // said "Nothing here is changed until you have been through that list" and
    // `NOTHING_CHANGED_YET` said the same thing with the control that ends it named, one
    // line below on the same screen; the consent claim is asserted where it is made, and
    // the assertion here is what `IMPORT_SCOPE` is left accountable for. `NOT_CARRIED_ACROSS`
    // opened "Some of what Tervin found stays where it is", which was a heading for the
    // sentence behind it — so what is checked is the sentence's own claim, which names
    // the three things and says why none of them is copied.
    expect(IMPORT_SCOPE).toContain("a box beside each thing it can bring across");
    expect(NOTHING_CHANGED_YET).toContain("Nothing has been changed yet");
    expect(NOTHING_CHANGED_YET).toContain("nothing is written until you press Apply");
    expect(NOT_CARRIED_ACROSS).toContain("read from their own files");
    expect(NOT_CARRIED_ACROSS).toContain("there is nothing to copy");
  });

  it("the_privacy_line_is_the_claim_the_rust_enumeration_actually_proves", async () => {
    backend();
    const container = await launch();

    const line = container.querySelector("[data-testid='onboarding-privacy']");
    expect(line?.textContent).toBe(PRIVACY_LINE);
    // `crates/tervin-app/tests/nothing_leaves_this_machine.rs` asserts the body of a
    // real turn against a real endpoint, byte for byte: the prompt and the attachments
    // and nothing else. That is a claim about content, and this is the sentence for it.
    expect(PRIVACY_LINE).toContain("nothing you did not attach");
    // The mockup closes on the absolute, and writing the enumeration is what disproved
    // it: opening a saved SSH connection reaches a host with no agent anywhere near it,
    // and so does asking whether that host is up. So it stays off this screen for a
    // better reason than before — not unproven now, but false.
    expect(onboarding(container)!.textContent).not.toContain(
      "Nothing leaves this machine until you run an agent",
    );
  });

  it("the_dialog_names_every_place_tervin_reaches_the_network", async () => {
    backend();
    const container = await launch();

    const enumerated = container.querySelector(
      "[data-testid='onboarding-privacy-enumerated']",
    );
    expect(enumerated?.textContent).toBe(PRIVACY_ENUMERATED);
    // Four, named rather than counted: the OUTBOUND list in the Rust test is this
    // paragraph's evidence, one readable clause per destination. A summary that said "a
    // few places" would leave the reader to decide which, which is the opposite of a
    // disclosure.
    expect(PRIVACY_ENUMERATED).toContain("model endpoint you configured");
    expect(PRIVACY_ENUMERATED).toContain("when you open a saved connection");
    expect(PRIVACY_ENUMERATED).toContain("whether it is reachable");
    // The update check is the one destination Tervin chose rather than the user, so
    // its clause must carry its gate: named as off, with the turning-on in Settings.
    // `no_request_leaves_before_consent` in crates/tervin-app/tests/update_check.rs is
    // the test that makes this sentence true rather than hopeful.
    expect(PRIVACY_ENUMERATED).toContain("releases API");
    expect(PRIVACY_ENUMERATED).toContain("is off until you turn it on in Settings");
    // And the part a reader would otherwise fill in wrongly: the agent's own connection
    // is the agent's, not Tervin's, and Tervin cannot speak for it.
    expect(PRIVACY_ENUMERATED).toContain("talks to its own provider");
  });

  it("the_disclosure_level_is_not_a_row_and_the_dialog_points_at_where_it_lives", async () => {
    backend();
    const container = await launch();
    const view = onboarding(container)!;

    // Spec 21.7 took the level out of first run: it is a preference with a safe default
    // rather than a setup step, so there is no picker here and nothing in this dialog
    // writes it.
    expect(view.querySelector("[data-testid='onboarding-disclosure-guided']")).toBeNull();
    expect(rowIds(container)).not.toContain("disclosure");
    expect(useWorkspace.getState().disclosure).toBe("standard");

    // What is on screen is the level in force and where it is changed.
    const note = view.querySelector("[data-testid='onboarding-disclosure-note']");
    expect(note?.textContent).toContain("Standard");
    expect(note?.textContent).toContain("Settings → Appearance");
    // And nothing else. The sentence spelling out what each level does, and what none of
    // them takes away, was drawn here as a second line; it is now only in Settings,
    // beside the control that sets the level, which is the one screen a reader can act on
    // it from. Asserted as an absence rather than left to chance, because a screen read
    // once by somebody with nothing to check it against is the worst place in the product
    // to describe behaviour. `settings.disclosure.dom.test.tsx` holds that sentence where
    // it now lives, and `disclosure.safety.dom.test.tsx` the static guarantee behind it.
    expect(view.querySelector("[data-testid='onboarding-reads-today']")).toBeNull();
    expect(view.textContent).not.toContain(DISCLOSURE_READS_TODAY);
  });
});

describe("running it again", () => {
  it("settings_can_run_the_setup_again", async () => {
    backend();
    // A profile that has been through it, which is the only kind of profile that can
    // ever press this button.
    stored.set(ONBOARDING_KEY, "completed");
    const container = await launch();
    expect(onboarding(container)).toBeNull();

    act(() => {
      useWorkspace.getState().setSettings(true);
    });
    await settle(2);

    press(container, "run-onboarding-again");
    await settle(2);

    expect(useWorkspace.getState().onboardingOpen).toBe(true);
    expect(onboarding(container)).not.toBeNull();
    // Settings closes with it. Two overlays at once would need a second answer to what
    // Escape closes, and the flow is the one that must have it.
    expect(useWorkspace.getState().settingsOpen).toBe(false);
    // The stored row is not consulted: "Run setup again" is a request, and a control
    // that quietly declined because a row already said `completed` would be the silent
    // dead control `DESIGN.md` rejects outright.
    expect(useWorkspace.getState().onboardingOpen).toBe(true);
  });

  it("the_palette_can_run_the_setup_again", async () => {
    backend();
    stored.set(ONBOARDING_KEY, "completed");
    const container = await launch();
    expect(onboarding(container)).toBeNull();

    // Spec 21.7 asks for this route as well as the one in Settings: somebody who left
    // the dialog and wants it back is at the keyboard, not in a preferences panel. The
    // row is found by its label rather than by position, so a change to the ranking
    // does not silently make this a test of the first row in the list.
    act(() => {
      useWorkspace.getState().setPalette(true);
    });
    await settle(2);
    const rows = [...container.querySelectorAll("[data-testid='palette-result']")];
    const row = rows.find((r) => r.textContent?.includes("Run first-run setup"));
    expect(row, "the palette has no row that runs first-run setup").toBeTruthy();
    // Hover then click, which is what the palette's own geometry requires: a hovered row
    // *is* the row Return runs, so `onMouseEnter` moves the selection and the click runs
    // the selected one.
    fireEvent.mouseEnter(row!);
    fireEvent.click(row!);
    await settle(2);

    expect(useWorkspace.getState().onboardingOpen).toBe(true);
    expect(onboarding(container)).not.toBeNull();
    // Opening it read nothing and wrote nothing: the stored row is only touched when
    // the dialog is left.
    expect(saved.filter(([key]) => key === ONBOARDING_KEY)).toEqual([]);
  });

  it("the_end_to_end_fixture_seeds_the_row_that_keeps_first_run_off_every_scenario", () => {
    // The desktop lane builds a throwaway `HOME` per run, which is exactly the profile
    // this flow opens over. `tests/e2e/fixture.ts` writes the row with raw SQL, so the
    // key is a string literal there and cannot import this one — and a rename here that
    // left that literal behind would put the setup dialog in front of every desktop
    // scenario and change every screenshot baseline with it. Reaching across from
    // vitest is the same move `ipc.registered.test.ts` makes into `crates/`, and for
    // the same reason.
    //
    // Resolved from the repository root rather than from `import.meta.url`: this file
    // runs under jsdom, where the module URL is the dev server's and its `pathname`
    // is `/src/components/` rather than a path on disk.
    const fixture = readFileSync(join(repoRoot(), "tests", "e2e", "fixture.ts"), "utf8");

    expect(fixture).toContain(`('${ONBOARDING_KEY}', 'skipped')`);
  });

  it("re_entering_the_flow_does_not_run_the_machine_survey_a_second_time", async () => {
    backend();
    const container = await launch();
    expect(surveyCalls).toBe(1);

    // Out and back in. The survey costs a subprocess per agent adapter, so re-reading it
    // because somebody re-opened the dialog is a real cost paid for an answer already
    // held.
    pressKey(paneInput(container), "Escape");
    await settle(2);
    act(() => {
      useWorkspace.getState().beginOnboarding();
    });
    await settle(4);

    expect(surveyCalls).toBe(1);
  });
});

/**
 * Consent, and the moment it stops being a list of offers.
 *
 * The claim under test is not "the button calls the host". It is that *nothing* in this
 * dialog writes until that one control is pressed — not rendering it, not the survey
 * arriving, not ticking a box — and that what is then applied is exactly what was left
 * ticked and nothing else.
 *
 * The host side of the same claim is asserted where it can be asserted properly, against
 * a real filesystem: `crates/tervin-app/tests/onboarding_apply.rs` fingerprints a real
 * throwaway home before and after declining everything.
 */
describe("when the checklist is applied", () => {
  /** A machine with one of each kind of thing Tervin can carry across. */
  const FOUND: api.OnboardingSurvey = {
    profiles: [
      {
        profile: {
          id: "claude-work",
          name: "Claude · Work",
          runtime_id: "claude-code",
          binary: "claude",
          args: [],
          env: { CLAUDE_CONFIG_DIR: "~/.claude-work" },
          secrets_from_env: ["ANTHROPIC_API_KEY"],
          sensitive: true,
        },
        source: "config directory ~/.claude-work",
      },
    ],
    vscode: {
      settings_path: "~/Library/Application Support/Code/User/settings.json",
      font_family: "Berkeley Mono, Menlo",
      font_size: 15,
    },
    folders: [
      {
        path: "/Users/someone/code/widget-service",
        display: "~/code/widget-service",
        source: "~/.claude/projects",
      },
    ],
  };

  /** Every request the host was asked to apply, most recent last. */
  let applied: api.OnboardingChoices[];

  function hostApplies(report?: Partial<api.ApplyReport>): void {
    applied = [];
    vi.spyOn(api, "onboardingApply").mockImplementation(async (choices) => {
      applied.push(choices);
      return {
        settings_path: "~/Library/Application Support/tervin/workspace.sqlite3",
        items: choices.profiles.map((profile) => ({
          id: `profile:${profile.id}`,
          label: profile.name,
          outcome: {
            state: "wrote" as const,
            path: "~/Library/Application Support/tervin/agents.toml",
          },
        })),
        ...report,
      };
    });
  }

  /** The dialog, with the survey answered and the checklist drawn. */
  async function checklist(survey: api.OnboardingSurvey = FOUND): Promise<HTMLElement> {
    backend();
    hostApplies();
    vi.spyOn(api, "onboardingSurvey").mockResolvedValue(survey);
    const container = await launch();
    await settle(4);
    return container;
  }

  it("nothing_is_written_until_the_apply_control_is_pressed", async () => {
    const container = await checklist();
    const view = onboarding(container)!;

    // The sentence that makes the claim, and the control that ends it, on the same
    // screen — a "nothing has changed yet" with no named expiry is why people click
    // through consent screens. The sentence names "Apply and continue", which is why
    // the label still reads that way now that there is no step to continue to.
    expect(view.textContent).toContain(NOTHING_CHANGED_YET);
    const apply = container.querySelector("[data-testid='onboarding-apply']");
    expect(apply).not.toBeNull();
    expect(apply!.textContent).toBe("Apply and continue");
    // Three things to bring across, counted off the list that is on the same screen.
    expect(stateWord(container, "import")).toBe("3 to bring across");

    // Reading the machine wrote nothing, and every offer arrived ticked.
    expect(applied).toEqual([]);
    expect(saved).toEqual([]);
    for (const id of [
      "profile:claude-work",
      "appearance:font",
      "folder:/Users/someone/code/widget-service",
    ]) {
      const box = view.querySelector<HTMLInputElement>(`[data-testid='onboarding-choice-${id}']`);
      expect(box, `${id} has no box on the checklist`).not.toBeNull();
      expect(box!.checked).toBe(true);
    }

    // Ticking and unticking are still reading.
    fireEvent.click(
      container.querySelector("[data-testid='onboarding-choice-appearance:font']")!,
    );
    await settle(2);
    expect(applied).toEqual([]);
    expect(saved).toEqual([]);
    expect(useWorkspace.getState().appearance.fontFamily).not.toBe("Berkeley Mono, Menlo");

    const font = container.querySelector<HTMLInputElement>(
      "[data-testid='onboarding-choice-appearance:font']",
    );
    expect(font!.checked).toBe(false);

    press(container, "onboarding-apply");
    await settle(4);
    expect(applied.length).toBe(1);
  });

  it("an_untick_survives_the_dialog_stepping_aside_for_a_request", async () => {
    const container = await checklist();

    fireEvent.click(
      container.querySelector("[data-testid='onboarding-choice-appearance:font']")!,
    );
    await settle(2);

    // The dialog unmounts while a request is up, which is the whole reason the refusal
    // is not React state: coming back with everything re-ticked would silently accept
    // something somebody said no to, and the next press of Apply would write it.
    act(() => {
      useWorkspace.setState({ pendingApprovals: [pendingRequest()] });
    });
    await settle(2);
    expect(onboarding(container)).toBeNull();

    act(() => {
      useWorkspace.setState({ pendingApprovals: [] });
    });
    await settle(2);

    const font = container.querySelector<HTMLInputElement>(
      "[data-testid='onboarding-choice-appearance:font']",
    );
    expect(font, "the checklist did not come back").not.toBeNull();
    expect(font!.checked, "an unticked offer came back ticked").toBe(false);

    press(container, "onboarding-apply");
    await settle(4);
    expect(useWorkspace.getState().appearance.fontFamily).not.toBe("Berkeley Mono, Menlo");
  });

  it("an_unticked_item_is_not_in_what_is_applied", async () => {
    const container = await checklist();

    // The install is refused; the folder and the font are not.
    fireEvent.click(
      container.querySelector("[data-testid='onboarding-choice-profile:claude-work']")!,
    );
    await settle(1);
    press(container, "onboarding-apply");
    await settle(4);

    expect(applied.length).toBe(1);
    expect(applied[0]!.profiles).toEqual([]);
    expect(applied[0]!.folders).toEqual(["/Users/someone/code/widget-service"]);
    // The folder crossed as the real path and not the `~` beside it on screen, which
    // would name nothing on disk.
    expect(applied[0]!.folders[0]!.startsWith("/")).toBe(true);
    // The font was ticked, so it is in force and stored.
    expect(useWorkspace.getState().appearance.fontFamily).toBe("Berkeley Mono, Menlo");
    expect(useWorkspace.getState().appearance.fontSize).toBe(15);
    expect(saved.some(([key]) => key === "appearance")).toBe(true);
  });

  it("the_summary_replaces_the_offers_in_the_row_that_made_them", async () => {
    const container = await checklist();
    press(container, "onboarding-apply");
    await settle(6);

    // The row is a report now rather than a list of offers: the two cannot both be
    // true, and there is no step to walk back to where the button still sits.
    const view = onboarding(container)!;
    expect(container.querySelector("[data-testid='onboarding-apply']")).toBeNull();
    expect(
      container.querySelector("[data-testid='onboarding-choice-profile:claude-work']"),
    ).toBeNull();
    expect(container.querySelector("[data-testid='onboarding-applied']")).not.toBeNull();
    expect(stateWord(container, "import")).toBe("applied");

    const profile = view.querySelector("[data-testid='onboarding-applied-profile:claude-work']");
    expect(profile?.textContent).toContain("Claude · Work");
    expect(profile?.textContent).toContain(
      "~/Library/Application Support/tervin/agents.toml",
    );
    // The half applied on this side names the settings database the host resolved for
    // it, rather than a location spelled out in the interface.
    const font = view.querySelector("[data-testid='onboarding-applied-appearance:font']");
    expect(font?.textContent).toContain("Berkeley Mono, Menlo at 15");
    expect(font?.textContent).toContain("workspace.sqlite3");
  });

  it("an_item_that_failed_is_on_the_summary_beside_the_ones_that_did_not", async () => {
    backend();
    vi.spyOn(api, "onboardingSurvey").mockResolvedValue(FOUND);
    applied = [];
    vi.spyOn(api, "onboardingApply").mockImplementation(async (choices) => {
      applied.push(choices);
      return {
        settings_path: "~/Library/Application Support/tervin/workspace.sqlite3",
        items: [
          {
            id: "profile:claude-work",
            label: "Claude · Work",
            outcome: {
              state: "wrote",
              path: "~/Library/Application Support/tervin/agents.toml",
            },
          },
          {
            id: "folder:/Users/someone/code/widget-service",
            label: "~/code/widget-service",
            outcome: {
              state: "failed",
              reason: "~/code/widget-service is not a directory now, so it was not added.",
            },
          },
        ],
      };
    });

    const container = await launch();
    await settle(4);
    press(container, "onboarding-apply");
    await settle(6);

    const view = onboarding(container)!;
    // Both rows, and the failure says what happened rather than being dropped from a
    // summary that would then read as complete.
    expect(view.textContent).toContain("~/Library/Application Support/tervin/agents.toml");
    expect(view.textContent).toContain("is not a directory now");
  });

  it("a_host_that_refused_the_call_says_nothing_was_applied_and_keeps_the_list", async () => {
    backend();
    vi.spyOn(api, "onboardingSurvey").mockResolvedValue(FOUND);
    vi.spyOn(api, "onboardingApply").mockRejectedValue(new Error("the database is locked"));

    const container = await launch();
    await settle(4);
    press(container, "onboarding-apply");
    await settle(6);

    // Nothing moved on, because nothing happened. The host writes first and this side
    // writes second, so a refused call leaves a machine nobody has touched — and the
    // row that says so is the one whose button can try again.
    const failed = container.querySelector("[data-testid='onboarding-apply-failed']");
    expect(failed?.textContent).toContain("the database is locked");
    expect(failed?.textContent).toContain("exactly as it was");
    expect(container.querySelector("[data-testid='onboarding-apply']")).not.toBeNull();
    expect(
      container.querySelector("[data-testid='onboarding-choice-profile:claude-work']"),
    ).not.toBeNull();
    // Still three to bring across, because none of them was.
    expect(stateWord(container, "import")).toBe("3 to bring across");

    // And the half this side owns did not go ahead on its own.
    expect(useWorkspace.getState().appearance.fontFamily).not.toBe("Berkeley Mono, Menlo");
    expect(saved).toEqual([]);
  });

  it("declining_everything_writes_nothing_and_the_row_says_so", async () => {
    const container = await checklist();

    for (const id of [
      "profile:claude-work",
      "appearance:font",
      "folder:/Users/someone/code/widget-service",
    ]) {
      fireEvent.click(container.querySelector(`[data-testid='onboarding-choice-${id}']`)!);
    }
    await settle(2);
    press(container, "onboarding-apply");
    await settle(6);

    // The host was asked for nothing, and this side wrote nothing of its own.
    expect(applied.length).toBe(1);
    expect(applied[0]).toEqual({ profiles: [], folders: [] });
    expect(saved).toEqual([]);
    expect(useWorkspace.getState().appearance.fontFamily).not.toBe("Berkeley Mono, Menlo");
    // And the row says which of the two settled states it is in, rather than reading the
    // same as a machine that had nothing on it.
    expect(container.querySelector("[data-testid='onboarding-applied-none']")).not.toBeNull();
    expect(stateWord(container, "import")).toBe("nothing was ticked");
  });

  it("an_accepted_palette_is_registered_as_a_theme_and_is_not_applied", async () => {
    const container = await checklist({
      palettes: [
        {
          source: "ghostty",
          display_name: "Ghostty",
          path: "~/.config/ghostty/config",
          outcome: {
            state: "read",
            colors: [
              "#1d1f21", "#cc6666", "#b5bd68", "#f0c674",
              "#81a2be", "#b294bb", "#8abeb7", "#c5c8c6",
              "#666666", "#d54e53", "#b9ca4a", "#e7c547",
              "#7aa6da", "#c397d8", "#70c0b1", "#eaeaea",
            ],
          },
        },
      ],
    });

    const before = useWorkspace.getState().appearance.themeId;
    press(container, "onboarding-apply");
    await settle(6);

    const palettes = useWorkspace.getState().customPalettes;
    expect(palettes.map((p) => p.id)).toEqual(["imported-ghostty"]);
    // Offered, never adopted: the palette is in the picker and the workspace still looks
    // exactly as it did. The sixteen colours are the user's; the foreground and cursor
    // around them are not, and the imported palette's own note says so.
    expect(useWorkspace.getState().appearance.themeId).toBe(before);
    expect(palettes[0]!.note).toContain("only the sixteen came across");
    expect(onboarding(container)!.textContent).toContain("Ghostty palette");
  });
});
