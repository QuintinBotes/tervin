/**
 * @vitest-environment jsdom
 *
 * First run: it opens on evidence, it never blocks, and it claims nothing.
 *
 * Three separate things can go wrong with a first-run flow, and only one of them is
 * about what it looks like.
 *
 * **It can open when it should not.** "First launch" here is an *observation* — the
 * settings row is absent — and the failure mode is treating a read that threw as the
 * same thing. Every test in this repository's jsdom lane boots the app behind an IPC
 * bridge that rejects (`app.harness.tsx`), which makes this tree the exact machine
 * where that mistake would be invisible: onboarding would open over every one of them
 * and each would look like a workspace that had merely gained an overlay.
 *
 * **It can trap somebody.** The flow is skippable at every step and Escape is the way
 * out, so what is asserted is not that the overlay went away but that a terminal is
 * there afterwards and takes keystrokes. A dialog that closes onto a workspace with no
 * pane in it is the same defect as one that will not close.
 *
 * **It can claim something.** Applying is real now, and there are two ways for that to
 * be dishonest: writing before consent, and saying more was carried across than was.
 * Both are asserted below — nothing is written until one named control is pressed, and
 * what Tervin read and *cannot* carry across is on the same screen as what it can, in
 * sentences this file holds in place so removing one has to be deliberate.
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
import {
  IMPORT_SCOPE,
  NOT_CARRIED_ACROSS,
  NOTHING_CHANGED_YET,
  PRIVACY_ENUMERATED,
  PRIVACY_LINE,
} from "./Onboarding";

/** Settings written, by key, most recent last. */
let saved: [string, string][];
/** Every settings row the host holds, by key. Absent means the row is not there. */
let stored: Map<string, string>;
/** How many times the machine survey was actually asked for. */
let surveyCalls = 0;

/**
 * A shell environment in the shape `environment` answers with.
 *
 * Only `project_root` is read by anything below — it is step 1's one true statement
 * about the machine — but the whole shape is built rather than cast, so a field added
 * to the boundary fails the type-check here rather than at run time on a real host.
 */
const ENVIRONMENT: api.ShellEnvironment = {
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
};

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

  vi.spyOn(api, "settingsGet").mockImplementation(async (key) => stored.get(key) ?? null);
  vi.spyOn(api, "settingsSet").mockImplementation(async (key, value) => {
    saved.push([key, value]);
    stored.set(key, value);
  });
  vi.spyOn(api, "environment").mockImplementation(async () => ENVIRONMENT);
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
  for (let i = 0; i < 60 && useWorkspace.getState().onboardingStep === null; i++) {
    await settle(1);
  }
  await settle(2);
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
  it("a_fresh_profile_opens_onboarding_at_step_one", async () => {
    backend();
    const container = await launch();

    expect(useWorkspace.getState().onboardingStep).toBe(1);
    const view = onboarding(container);
    expect(view).not.toBeNull();
    // The mockup's own words, which is what makes this step 1 rather than any step.
    expect(view!.textContent).toContain("Where do you work today?");
    expect(view!.textContent).toContain("Tervin brings your setup across. This takes about a minute.");
    expect(
      container.querySelector("[data-testid='onboarding-progress']")?.textContent,
    ).toBe("Step 1 of 3");

    // And the terminal is already behind it, which is what makes every skip below land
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

    expect(useWorkspace.getState().onboardingStep).toBeNull();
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

    expect(useWorkspace.getState().onboardingStep).toBeNull();
    expect(onboarding(container)).toBeNull();
  });
});

describe("leaving first run", () => {
  it("escape_at_any_step_leaves_a_usable_terminal", async () => {
    backend();
    const container = await launch();
    expect(useWorkspace.getState().onboardingStep).toBe(1);

    for (const step of [1, 2, 3] as const) {
      if (useWorkspace.getState().onboardingStep === null) {
        act(() => {
          useWorkspace.getState().beginOnboarding();
        });
      }
      act(() => {
        useWorkspace.getState().setOnboardingStep(step);
      });
      await settle(2);
      expect(onboarding(container)).not.toBeNull();

      // Aimed at the pane, which is where a real Escape during first run lands: the
      // window handler runs in capture, so this is the only place the key can be
      // answered — a branch inside the overlay would never see it.
      const escape = pressKey(paneInput(container), "Escape");
      expect(escape.reachedTarget, `step ${step} did not consume Escape`).toBe(false);
      await settle(2);

      // The flow is gone, the guard is down, and the terminal is both present and
      // taking keys — Escape is a real keystroke programs depend on, and it now reaches
      // the program in the pane rather than being eaten by an overlay that is not there.
      expect(useWorkspace.getState().onboardingStep, `step ${step} stayed open`).toBeNull();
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
    expect(useWorkspace.getState().onboardingStep).toBe(1);
    saved = [];

    // The real sequence, and the reason the guard is not just "is the flow up": every
    // `global` binding still resolves while first run is drawn, so ⌘K mounts the palette
    // over it and ⌘, mounts Settings *behind* its scrim. The Escape that follows is an
    // answer about the palette and about nothing else.
    act(() => {
      useWorkspace.getState().setPalette(true);
    });
    await settle(2);

    pressKey(paneInput(container), "Escape");
    await settle(2);

    expect(useWorkspace.getState().paletteOpen).toBe(false);
    expect(useWorkspace.getState().onboardingStep, "the palette took first run with it").toBe(1);
    expect(onboarding(container)).not.toBeNull();
    // The row is what makes this permanent: written once, it is what
    // `openOnboardingIfUnseen` reads on every later launch, and the only remaining way
    // in is a control in Settings this user has not seen.
    expect(saved.filter(([key]) => key === ONBOARDING_KEY)).toEqual([]);

    // And the next Escape, with nothing else on screen, is still the answer it always
    // was — the guard narrows what counts as one, it does not remove the way out.
    pressKey(paneInput(container), "Escape");
    await settle(2);

    expect(useWorkspace.getState().onboardingStep).toBeNull();
    expect(saved.filter(([key]) => key === ONBOARDING_KEY).at(-1)).toEqual([
      ONBOARDING_KEY,
      "skipped",
    ]);
  });

  it("finishing_at_step_three_records_that_it_was_finished", async () => {
    backend();
    const container = await launch();
    act(() => {
      useWorkspace.getState().setOnboardingStep(3);
    });
    await settle(2);

    press(container, "onboarding-done");
    await settle(2);

    expect(useWorkspace.getState().onboardingStep).toBeNull();
    // A different word from a skip. Both close the question; only one of them says the
    // three steps were read, and collapsing them would throw that away for nothing.
    expect(saved.filter(([key]) => key === ONBOARDING_KEY).at(-1)).toEqual([
      ONBOARDING_KEY,
      "completed",
    ]);
  });
});

describe("while first run is up", () => {
  it("onboarding_takes_the_keyboard_from_the_pane_underneath", async () => {
    backend();
    const container = await launch();

    // `overlayOpen` is the single guard, and this is what it is for: step 3 is a row of
    // buttons answered with Return, and the pane behind a first-run flow is at a fresh
    // prompt. A pane still holding the keyboard would run whatever is on that prompt
    // instead of choosing a disclosure level.
    expect(overlayOpen(useWorkspace.getState())).toBe(true);
    // The terminal has given the keyboard up rather than merely being covered, and it
    // has gone somewhere: focus is inside the flow, on the control that moves it on.
    // Named rather than only excluded — "not the pane" is also true of a workspace
    // where nothing at all has focus and Tab starts from the top of the document.
    expect(document.activeElement).not.toBe(paneInput(container));
    expect(document.activeElement).toBe(
      container.querySelector("[data-testid='onboarding-next']"),
    );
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

  it("the_step_that_reads_the_machine_says_so_while_it_runs_and_says_why_when_it_cannot", async () => {
    backend();
    // The survey spawns a probe per agent adapter, so this is the one step with a
    // window where a control is live and the answer has not come back. Held open here
    // rather than resolved, so the running state is observed rather than inferred.
    let answer: (survey: api.OnboardingSurvey) => void = () => {};
    vi.spyOn(api, "onboardingSurvey").mockImplementation(
      () => new Promise((resolve) => (answer = resolve)),
    );

    const container = await launch();
    act(() => {
      useWorkspace.getState().setOnboardingStep(2);
    });
    await settle(2);

    expect(container.querySelector("[data-testid='onboarding-survey-running']")).not.toBeNull();
    // Continue stays live while it runs. What is behind it is a step rather than a
    // result, and disabling the only way forward because a probe is slow would make the
    // flow feel stuck at the one point it has nothing to say yet.
    expect(container.querySelector("[data-testid='onboarding-next']")).not.toBeNull();
    // And it is plain Continue rather than the applying control: there is no list yet,
    // so a button offering to apply one would be offering to apply nothing.
    expect(container.querySelector("[data-testid='onboarding-apply']")).toBeNull();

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
    // Startup raises its own sentences here — the harness has no backend at all, so
    // several reads that are not this one have already failed. What is asserted below
    // is that the survey adds nothing to that list, which is a claim about this call
    // rather than about the rail being empty.
    const railBefore = [...useWorkspace.getState().notices];

    act(() => {
      useWorkspace.getState().setOnboardingStep(2);
    });
    await settle(4);

    const failed = container.querySelector("[data-testid='onboarding-survey-failed']");
    expect(failed).not.toBeNull();
    // The host's own words, and the distinction that matters said out loud: an empty
    // screen here would be a claim about somebody's machine that Tervin never made.
    expect(failed!.textContent).toContain("the host did not answer");
    expect(failed!.textContent).toContain("not the same as a machine with nothing on it");
    // Into the step and not onto the notice rail, which is drawn underneath this
    // overlay: a sentence pushed there while the flow is up is one nobody can read.
    expect(useWorkspace.getState().notices).toEqual(railBefore);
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
    act(() => {
      useWorkspace.getState().setOnboardingStep(2);
    });
    await settle(4);

    const view = onboarding(container)!;
    expect(view.textContent).toContain(cannotGate);
    expect(view.textContent).toContain("Install Claude Code to use it here.");
    // The open question is the second column already. Said twice on one row it reads as
    // two findings about one agent.
    expect(view.textContent!.split(openQuestion)).toHaveLength(2);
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
            reason:
              "Terminal.app stores its colours as archived NSColor objects, which Tervin has no decoder for. The sixteen can be entered by hand in the theme editor.",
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
    act(() => {
      useWorkspace.getState().setOnboardingStep(2);
    });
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
    // On step 1, where the mockup's "Tervin brings your setup across" is, because that
    // is the sentence this one exists to qualify.
    expect(
      container.querySelector("[data-testid='onboarding-import-note']")?.textContent,
    ).toBe(IMPORT_SCOPE);

    act(() => {
      useWorkspace.getState().setOnboardingStep(2);
    });
    await settle(4);

    const view = onboarding(container)!;
    // Three things Tervin read and will not copy, each said where it is shown rather
    // than left to be inferred from a missing checkbox.
    expect(view.textContent).toContain(NOT_CARRIED_ACROSS);
    expect(view.textContent).toContain("no tab-width setting to put it in");
    expect(view.textContent).toContain("There is nothing to bring across");
    // And none of the three has a box beside it, which is what the sentences are
    // explaining: a control that applied nothing would be worse than the explanation.
    expect(view.querySelector("[data-testid='onboarding-choice-ssh:build-box']")).toBeNull();
    expect(view.querySelector("[data-testid='onboarding-choice-vscode:tab']")).toBeNull();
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

  it("the_closing_step_names_every_place_tervin_reaches_the_network", async () => {
    backend();
    const container = await launch();
    act(() => {
      useWorkspace.getState().setOnboardingStep(3);
    });
    await settle(2);

    const enumerated = container.querySelector(
      "[data-testid='onboarding-privacy-enumerated']",
    );
    expect(enumerated?.textContent).toBe(PRIVACY_ENUMERATED);
    // Three, named rather than counted: the OUTBOUND list in the Rust test has three
    // entries and this paragraph is the readable form of it. A summary that said "a few
    // places" would leave the reader to decide which, which is the opposite of a
    // disclosure.
    expect(PRIVACY_ENUMERATED).toContain("model endpoint you configured");
    expect(PRIVACY_ENUMERATED).toContain("when you open a saved connection");
    expect(PRIVACY_ENUMERATED).toContain("whether it is reachable");
    // And the part a reader would otherwise fill in wrongly: the agent's own connection
    // is the agent's, not Tervin's, and Tervin cannot speak for it.
    expect(PRIVACY_ENUMERATED).toContain("talks to its own provider");
  });

  it("the_level_picker_repeats_what_actually_reads_the_level", async () => {
    backend();
    const container = await launch();
    act(() => {
      useWorkspace.getState().setOnboardingStep(3);
    });
    await settle(2);

    const view = onboarding(container)!;
    expect(view.textContent).toContain("How much do you want to see?");
    expect(view.textContent).toContain(
      "You can change this later in Settings — it only affects how much Tervin explains.",
    );
    // The same sentence Settings carries, from the same module. A first-run screen is
    // the worst place in the product to describe behaviour it does not have: it is read
    // once, by somebody with nothing to check it against.
    expect(view.querySelector("[data-testid='onboarding-reads-today']")?.textContent).toContain(
      "no level removes a safety confirmation",
    );

    // And the picker is wired to the same store the rail and Settings read.
    press(container, "onboarding-disclosure-guided");
    expect(useWorkspace.getState().disclosure).toBe("guided");
    expect(
      container.querySelector("[data-testid='onboarding-disclosure-guided']")?.getAttribute(
        "aria-pressed",
      ),
    ).toBe("true");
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

    expect(useWorkspace.getState().onboardingStep).toBe(1);
    expect(onboarding(container)).not.toBeNull();
    // Settings closes with it. Two overlays at once would need a second answer to what
    // Escape closes, and the flow is the one that must have it.
    expect(useWorkspace.getState().settingsOpen).toBe(false);
    // The stored row is not consulted: "Run setup again" is a request, and a control
    // that quietly declined because a row already said `completed` would be the silent
    // dead control `DESIGN.md` rejects outright.
    expect(useWorkspace.getState().onboardingStep).not.toBeNull();
  });

  it("the_end_to_end_fixture_seeds_the_row_that_keeps_first_run_off_every_scenario", () => {
    // The desktop lane builds a throwaway `HOME` per run, which is exactly the profile
    // this flow opens over. `tests/e2e/fixture.ts` writes the row with raw SQL, so the
    // key is a string literal there and cannot import this one — and a rename here that
    // left that literal behind would put step 1 in front of every desktop scenario and
    // change every screenshot baseline with it. Reaching across from vitest is the same
    // move `ipc.registered.test.ts` makes into `crates/`, and for the same reason.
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

    act(() => {
      useWorkspace.getState().setOnboardingStep(2);
    });
    await settle(4);
    expect(surveyCalls).toBe(1);

    // Out and back in. The survey costs a subprocess per agent adapter, so re-reading it
    // because somebody pressed Back is a real cost paid for an answer already held.
    pressKey(paneInput(container), "Escape");
    await settle(2);
    act(() => {
      useWorkspace.getState().beginOnboarding();
      useWorkspace.getState().setOnboardingStep(2);
    });
    await settle(4);

    expect(surveyCalls).toBe(1);
  });
});

/**
 * Consent, and the moment it stops being a list of offers.
 *
 * The claim under test is not "the button calls the host". It is that *nothing* on this
 * screen writes until that one control is pressed — not rendering it, not the survey
 * arriving, not ticking a box, not walking to the next step and back — and that what is
 * then applied is exactly what was left ticked and nothing else.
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

  /** Step 2, with the survey answered and the checklist drawn. */
  async function checklist(survey: api.OnboardingSurvey = FOUND): Promise<HTMLElement> {
    backend();
    hostApplies();
    vi.spyOn(api, "onboardingSurvey").mockResolvedValue(survey);
    const container = await launch();
    act(() => {
      useWorkspace.getState().setOnboardingStep(2);
    });
    await settle(4);
    return container;
  }

  it("nothing_is_written_until_the_apply_control_is_pressed", async () => {
    const container = await checklist();
    const view = onboarding(container)!;

    // The sentence that makes the claim, and the control that ends it, on the same
    // screen — a "nothing has changed yet" with no named expiry is why people click
    // through consent screens.
    expect(view.textContent).toContain(NOTHING_CHANGED_YET);
    expect(container.querySelector("[data-testid='onboarding-apply']")).not.toBeNull();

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

    // Ticking, unticking and walking the flow are all still reading.
    fireEvent.click(
      container.querySelector("[data-testid='onboarding-choice-appearance:font']")!,
    );
    act(() => {
      useWorkspace.getState().setOnboardingStep(1);
      useWorkspace.getState().setOnboardingStep(2);
    });
    await settle(2);
    expect(applied).toEqual([]);
    expect(saved).toEqual([]);
    expect(useWorkspace.getState().appearance.fontFamily).not.toBe("Berkeley Mono, Menlo");

    // And an untick survives the walk, because losing it would silently re-accept
    // something that was refused.
    const font = container.querySelector<HTMLInputElement>(
      "[data-testid='onboarding-choice-appearance:font']",
    );
    expect(font!.checked).toBe(false);

    press(container, "onboarding-apply");
    await settle(4);
    expect(applied.length).toBe(1);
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

  it("the_summary_names_where_every_applied_item_went", async () => {
    const container = await checklist();
    press(container, "onboarding-apply");
    await settle(6);

    // Applying moves the flow on, and the summary is on the screen it lands on rather
    // than on the one it left.
    expect(useWorkspace.getState().onboardingStep).toBe(3);
    const view = onboarding(container)!;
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

    // The checklist is gone: a list of offers and a report of writes cannot both be
    // true, so going back shows what happened rather than the button that did it.
    act(() => {
      useWorkspace.getState().setOnboardingStep(2);
    });
    await settle(2);
    expect(container.querySelector("[data-testid='onboarding-apply']")).toBeNull();
    expect(
      container.querySelector("[data-testid='onboarding-choice-profile:claude-work']"),
    ).toBeNull();
    expect(container.querySelector("[data-testid='onboarding-applied']")).not.toBeNull();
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
    act(() => {
      useWorkspace.getState().setOnboardingStep(2);
    });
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
    act(() => {
      useWorkspace.getState().setOnboardingStep(2);
    });
    await settle(4);
    press(container, "onboarding-apply");
    await settle(6);

    // Nothing moved on, because nothing happened. The host writes first and this side
    // writes second, so a refused call leaves a machine nobody has touched — and the
    // screen that says so is the one whose button can try again.
    expect(useWorkspace.getState().onboardingStep).toBe(2);
    const failed = container.querySelector("[data-testid='onboarding-apply-failed']");
    expect(failed?.textContent).toContain("the database is locked");
    expect(failed?.textContent).toContain("exactly as it was");
    expect(container.querySelector("[data-testid='onboarding-apply']")).not.toBeNull();
    expect(
      container.querySelector("[data-testid='onboarding-choice-profile:claude-work']"),
    ).not.toBeNull();

    // And the half this side owns did not go ahead on its own.
    expect(useWorkspace.getState().appearance.fontFamily).not.toBe("Berkeley Mono, Menlo");
    expect(saved).toEqual([]);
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
