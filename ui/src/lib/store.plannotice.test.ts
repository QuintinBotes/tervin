/**
 * The chord a notice names is the chord that is bound.
 *
 * The plan notice said `⌘2` and had said it for the life of the surface. `⌘2` is
 * Agents; Plan is `⌘5`. A reader who followed the instruction landed on the wrong
 * surface, and nothing went red, because a chord written as a string literal is not a
 * claim anything can check — `docs.chords.test.ts` scans the *documents* and stops at
 * the repository's Markdown.
 *
 * So the assertion here is not "the notice says ⌘5". That would be the same literal
 * one file further away. It is that the notice names whatever `surface.plan` is bound
 * to *now*: rebind it and the test follows, which is the property the defect lacked.
 * The second case is the one a literal cannot express at all — an unbound action has
 * no chord to name, and the sentence has to lose its parenthesis rather than print an
 * empty one.
 */

import { describe, expect, it } from "vitest";
import { keymapFor } from "./keymap";
import { planReadyNotice, useWorkspace } from "./store";

describe("the notice a proposed plan writes", () => {
  it("names the chord surface.plan is bound to rather than one written out by hand", () => {
    const state = useWorkspace.getState();
    const bound = keymapFor(state.keybindings, state.customKeybindings).keysFor("surface.plan");

    expect(bound, "surface.plan has no default binding, so this rule measures nothing").toBe("⌘5");
    expect(
      planReadyNotice(state),
      `The notice does not name ${bound}. It named ⌘2 for the life of the surface, which ` +
        `is Agents: everyone who followed it landed somewhere else, and no test could see ` +
        `it because the chord was a literal.`,
    ).toBe(`A plan is ready for your decision. Open the Plan surface (${bound}).`);
  });

  it("follows the binding when Plan is rebound", () => {
    const state = useWorkspace.getState();
    const rebound = { ...state, keybindings: { "surface.plan": "mod+shift+9" } };

    expect(planReadyNotice(rebound)).toBe(
      "A plan is ready for your decision. Open the Plan surface (⇧⌘9).",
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
