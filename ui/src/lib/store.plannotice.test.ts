/**
 * The chord a notice names is the chord that is bound.
 *
 * The plan notice said `⌘2` and had said it for the life of the surface. `⌘2` is
 * Agents; Plan is `⌘5`. A reader who followed the instruction landed on the wrong
 * surface, and nothing went red, because a chord written as a string literal is not a
 * claim anything can check — `docs.chords.test.ts` scans the *documents* and stops at
 * the repository's Markdown.
 *
 * So the assertion here is not "the notice says ⌘5". That would be the same literal one
 * file further away, and the first version of this test made exactly that mistake in a
 * second way as well: it compared against `⌘5` with no platform stubbed, and
 * `formatChord` branches on the platform. The UI suite runs on `ubuntu-latest`, where
 * `navigator.platform` is empty and the primary modifier renders `Ctrl+`, so a test that
 * passed on the author's Mac failed in CI on a string the product never draws there.
 *
 * What is asserted instead is split in two, and neither half names a rendered chord:
 *
 * - **The binding.** `surface.plan` is `mod+5` and not `mod+2`, read out of the keymap as
 *   the `keys` string, which is what the defaults are written in and is the same on every
 *   platform. This is the half that catches the original defect coming back.
 * - **The notice.** It carries whatever `keysFor` answers, whatever that is. Rebind Plan
 *   and the sentence follows; that is the property the fix added.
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
    const bound = keymapFor(state.keybindings, state.customKeybindings).keysFor("surface.plan");

    expect(bound, "surface.plan resolves to no chord, so the notice has nothing to name").not
      .toBeNull();
    expect(
      planReadyNotice(state),
      `The notice does not name what surface.plan is bound to (${bound}). It named ⌘2 for ` +
        `the life of the surface, which is Agents: everyone who followed it landed ` +
        `somewhere else, and no test could see it because the chord was a literal.`,
    ).toBe(`A plan is ready for your decision. Open the Plan surface (${bound}).`);
  });

  it("names Plan's own chord, which is the defect it exists for", () => {
    const plan = DEFAULT_BINDINGS.find((b) => b.id === "surface.plan");
    const agents = DEFAULT_BINDINGS.find((b) => b.id === "surface.agents");

    expect(plan, "surface.plan is no longer a default binding").toBeDefined();
    expect(
      plan!.keys,
      `Plan is bound to ${plan!.keys}. The notice reads the binding now, so it would ` +
        `follow this and still be wrong in the way the original defect was wrong: the ` +
        `sentence sends a reader to the Plan surface, and this is the key that has to ` +
        `reach it.`,
    ).toBe("mod+5");
    expect(agents?.keys, "the chord the notice used to name is no longer Agents").toBe("mod+2");
  });

  it("follows the binding when Plan is rebound", () => {
    const state = useWorkspace.getState();
    const rebound = { ...state, keybindings: { "surface.plan": "mod+shift+9" } };
    const chord = keymapFor(rebound.keybindings, rebound.customKeybindings).keysFor("surface.plan");

    expect(planReadyNotice(rebound)).toBe(
      `A plan is ready for your decision. Open the Plan surface (${chord}).`,
    );
    expect(chord, "the override did not reach the keymap, so this case tests nothing").not.toBe(
      keymapFor({}, []).keysFor("surface.plan"),
    );
  });

  it("spells the chord the way macOS draws it", () => {
    vi.stubGlobal("navigator", { platform: "MacIntel" });
    const state = useWorkspace.getState();

    expect(planReadyNotice(state)).toBe(
      "A plan is ready for your decision. Open the Plan surface (⌘5).",
    );
  });

  it("drops the parenthesis rather than naming a key that answers nothing", () => {
    const state = useWorkspace.getState();
    const unbound = { ...state, keybindings: { "surface.plan": "" } };

    expect(
      keymapFor(unbound.keybindings, unbound.customKeybindings).keysFor("surface.plan"),
      "an empty override no longer unbinds the action, so this case is not the one it tests",
    ).toBeNull();
    expect(planReadyNotice(unbound)).toBe("A plan is ready for your decision. Open the Plan surface.");
  });
});
