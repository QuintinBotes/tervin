/**
 * The chord a notice names is the chord that is bound.
 *
 * The plan notice said `⌘2` and had said it for the life of the surface. `⌘2` was
 * Agents; the plan review was `⌘5`. A reader who followed the instruction landed on the
 * wrong surface, and nothing went red, because a chord written as a string literal is not
 * a claim anything can check: `docs.chords.test.ts` scans the *documents* and stops at
 * the repository's Markdown.
 *
 * So the assertion here is not "the notice says ⌘4". That would be the same literal one
 * file further away, and the first version of this test made exactly that mistake in a
 * second way as well: it compared against a rendered chord with no platform stubbed, and
 * `formatChord` branches on the platform. The UI suite runs on `ubuntu-latest`, where
 * `navigator.platform` is empty and the primary modifier renders `Ctrl+`, so a test that
 * passed on the author's Mac failed in CI on a string the product never draws there.
 *
 * What is asserted instead is split in two, and neither half names a rendered chord:
 *
 * - **The binding.** `surface.specs` is `mod+4` and not `mod+3`, read out of the keymap as
 *   the `keys` string, which is what the defaults are written in and is the same on every
 *   platform. This is the half that catches the original defect coming back.
 * - **The notice.** It carries whatever `keysFor` answers, whatever that is. Rebind Specs
 *   and the sentence follows; that is the property the fix added.
 *
 * **The surface it names moved in phase 2b.** The plan review is drawn on Specs from then
 * on, and the sentence names the surface a reader will find on the rail rather than the
 * component still rendering there. The defect the file exists for is unchanged: a chord in
 * a literal cannot be checked, and this is what checks it.
 *
 * The rendered form is pinned once, in its own case, with the platform stubbed the way
 * `docs.readme.test.ts` stubs it — macOS is the only platform Tervin claims, so it is the
 * only notation worth pinning, and it is pinned where a reader can see the stub.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_BINDINGS, keymapFor } from "./keymap";
import { planReadyNotice, useWorkspace } from "./store";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("the notice a proposed plan writes", () => {
  it("is built from the binding rather than from a chord written out by hand", () => {
    const state = useWorkspace.getState();
    const bound = keymapFor(state.keybindings, state.customKeybindings).keysFor("surface.specs");

    expect(bound, "surface.specs resolves to no chord, so the notice has nothing to name").not
      .toBeNull();
    expect(
      planReadyNotice(state),
      `The notice does not name what surface.specs is bound to (${bound}). It named ⌘2 for ` +
        `the life of the surface, which is Agents: everyone who followed it landed ` +
        `somewhere else, and no test could see it because the chord was a literal.`,
    ).toBe(`A plan is ready for your decision. Open the Specs surface (${bound}).`);
  });

  it("names Specs's own chord, which is the defect it exists for", () => {
    const specs = DEFAULT_BINDINGS.find((b) => b.id === "surface.specs");
    const agents = DEFAULT_BINDINGS.find((b) => b.id === "surface.agents");

    expect(specs, "surface.specs is no longer a default binding").toBeDefined();
    expect(
      specs!.keys,
      `Specs is bound to ${specs!.keys}. The notice reads the binding now, so it would ` +
        `follow this and still be wrong in the way the original defect was wrong: the ` +
        `sentence sends a reader to the Specs surface, and this is the key that has to ` +
        `reach it.`,
    ).toBe("mod+4");
    // The two ids hold different keys, which is the whole of what the original defect
    // was: one sentence naming the other surface's chord. Asserted as a difference
    // rather than as Agents' own digit, because that digit has moved twice now and the
    // claim was never about which one it is.
    expect(agents?.keys, "Agents shares a chord with Specs, so the pair proves nothing").not.toBe(
      specs!.keys,
    );
  });

  it("follows the binding when Specs is rebound", () => {
    const state = useWorkspace.getState();
    const rebound = { ...state, keybindings: { "surface.specs": "mod+shift+y" } };
    const chord = keymapFor(rebound.keybindings, rebound.customKeybindings).keysFor("surface.specs");

    expect(planReadyNotice(rebound)).toBe(
      `A plan is ready for your decision. Open the Specs surface (${chord}).`,
    );
    expect(chord, "the override did not reach the keymap, so this case tests nothing").not.toBe(
      keymapFor({}, []).keysFor("surface.specs"),
    );
  });

  it("spells the chord the way macOS draws it", () => {
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    const state = useWorkspace.getState();

    expect(planReadyNotice(state)).toBe(
      "A plan is ready for your decision. Open the Specs surface (⌘4).",
    );
  });

  it("drops the parenthesis rather than naming a key that answers nothing", () => {
    const state = useWorkspace.getState();
    const unbound = { ...state, keybindings: { "surface.specs": "" } };

    expect(
      keymapFor(unbound.keybindings, unbound.customKeybindings).keysFor("surface.specs"),
      "an empty override no longer unbinds the action, so this case is not the one it tests",
    ).toBeNull();
    expect(planReadyNotice(unbound)).toBe("A plan is ready for your decision. Open the Specs surface.");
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
    const proposed = (id: string) =>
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
        payload: { type: "plan.proposed", steps: [] },
      });

    proposed("plan-1");
    proposed("plan-2");

    // The rail keys and clears its rows by their text: the same sentence twice is two
    // rows it cannot tell apart, and one dismissal that removes both.
    const sentence = planReadyNotice(useWorkspace.getState());
    expect(useWorkspace.getState().notices.filter((n) => n === sentence)).toHaveLength(1);
    expect(useWorkspace.getState().threads["thr_plans"]?.events).toHaveLength(2);
  });
});
