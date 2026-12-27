/**
 * The plan notice names where the plan is, and no chord.
 *
 * This file was written for a chord. The notice said `⌘2` for the life of the surface,
 * `⌘2` was Agents, and a reader who followed it landed on the wrong surface with nothing
 * red, because a chord written as a string literal is not a claim anything can check. The
 * fix made the sentence read the binding, and every case here held the sentence to
 * whatever `surface.specs` was bound to.
 *
 * **Spec 048 phase 2 removed the thing the chord was for.** Specs is a view of Board and
 * has no action, so there is no binding to read and `planReadyNotice()` takes no argument.
 * The defect the file exists for can now only come back one way: somebody writing a chord
 * into the sentence by hand again. So each of the five chord cases is restated as the
 * claim that survives it: no chord, on any platform, under any stored override, and the
 * two places a reader will actually find the plan.
 *
 * The sentence is read from `strings.ts` rather than repeated here in full, for the reason
 * the old header gave: a literal one file further away is the same literal.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { ACTION_STATUS, DEFAULT_BINDINGS, keymapFor } from "./keymap";
import { planReadyNotice, useWorkspace } from "./store";
import { t } from "./strings";

afterEach(() => {
  vi.unstubAllGlobals();
});

/**
 * Every way this product writes a chord: the macOS glyphs, the `Ctrl+` and `Alt+` prefixes
 * `formatChord` uses off macOS, and the `mod+` notation the keymap stores.
 */
const A_CHORD = /[⌘⇧⌥⌃]|Ctrl\+|Alt\+|Shift\+|mod\+/;

describe("the notice a proposed plan writes", () => {
  // Was "is built from the binding rather than from a chord written out by hand". There is
  // no binding to build it from, so what is held is the half that still means something:
  // nothing written out by hand either.
  it("names_no_chord_because_specs_has_no_action_to_bind", () => {
    expect(
      DEFAULT_BINDINGS.find((b) => b.id === "surface.specs"),
      "surface.specs is a default binding again, so the notice has a chord it could name " +
        "and this file should go back to holding the sentence to it",
    ).toBeUndefined();
    expect(Object.keys(ACTION_STATUS)).not.toContain("surface.specs");
    expect(keymapFor({}, []).keysFor("surface.specs")).toBeNull();

    expect(planReadyNotice()).toBe(t("app.notice.planReady"));
    expect(
      planReadyNotice(),
      "The notice names a chord, and no action reaches Specs. This is the original defect: " +
        "a chord in a literal, which nothing can check and which sent readers to Agents.",
    ).not.toMatch(A_CHORD);
  });

  // Was "names Specs's own chord, which is the defect it exists for". The sentence still
  // has to send a reader somewhere the plan is, and it now does that with two places
  // rather than one key.
  it("names_the_two_places_a_plan_is_found", () => {
    const sentence = planReadyNotice();

    expect(sentence).toMatch(/^A plan is ready for your decision\./);
    expect(sentence, "the waiting slot is where a click reaches the plan").toContain(
      "at the top of the sidebar",
    );
    expect(sentence, "Specs is a view of Board, and the sentence has to say so").toContain(
      "under Specs on the Board",
    );
  });

  // Was "follows the binding when Specs is rebound". A stored record from before the phase
  // can still hold that override; it is an orphan now and must not find its way back into
  // the sentence.
  it("a_stored_override_for_the_specs_action_that_is_gone_puts_no_chord_in_the_sentence", () => {
    const before = planReadyNotice();
    const stored = useWorkspace.getState().keybindings;
    useWorkspace.setState({ keybindings: { "surface.specs": "mod+shift+y" } });
    try {
      const state = useWorkspace.getState();
      expect(
        keymapFor(state.keybindings, state.customKeybindings).keysFor("surface.specs"),
        "the orphaned override resolves to a chord, so the action is back",
      ).toBeNull();
      expect(planReadyNotice()).toBe(before);
    } finally {
      useWorkspace.setState({ keybindings: stored });
    }
  });

  // Was "spells the chord the way macOS draws it", which pinned the rendered form with the
  // platform stubbed because `formatChord` branches on it. With no chord there is nothing
  // to render, so the claim is that the platform changes nothing.
  it("reads_the_same_on_macos_as_where_the_primary_modifier_is_ctrl", () => {
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    const onMac = planReadyNotice();
    vi.stubGlobal("navigator", { platform: "" });

    expect(planReadyNotice()).toBe(onMac);
    expect(onMac).not.toMatch(A_CHORD);
  });

  // Was "drops the parenthesis rather than naming a key that answers nothing". The
  // parenthesis was where the chord went, and an unbound Specs dropped it; Specs is always
  // unbound now, so it is always dropped.
  it("carries_no_parenthesis_where_the_chord_used_to_go", () => {
    expect(planReadyNotice()).not.toMatch(/[()]/);
  });

  it("is_said_once_when_a_second_plan_arrives_before_the_first_is_dismissed", () => {
    useWorkspace.setState({ threads: {}, heldThreadEvents: {}, notices: [] });
    useWorkspace.getState().upsertThread({
      id: "thr_plans",
      profileId: "claude",
      runtimeId: "claude-code",
      title: "two plans",
      state: "starting",
      events: [],
      capabilities: null,
      permissions: null,
      info: null,
    });
    const proposed = (id: string, steps: unknown[] = []) =>
      useWorkspace.getState().appendThreadEvent({
        id,
        thread_id: "thr_plans",
        ts: "2026-11-14T09:00:00Z",
        agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "structured" },
        project: "/repo",
        cwd: "/repo",
        summary: "Proposed a plan",
        raw: null,
        links: [],
        payload: { type: "plan.proposed", steps },
      });

    // An item ticked off is the agent keeping its place, and asks for no reading.
    proposed("ticked", [{ description: "Read", status: "completed" }]);
    expect(useWorkspace.getState().notices).toEqual([]);

    proposed("plan-1");
    proposed("plan-2");

    // The rail keys and clears its rows by their text: the same sentence twice is two
    // rows it cannot tell apart, and one dismissal that removes both.
    const sentence = planReadyNotice();
    expect(useWorkspace.getState().notices.filter((n) => n === sentence)).toHaveLength(1);
    expect(useWorkspace.getState().threads["thr_plans"]?.events).toHaveLength(3);
  });
});
