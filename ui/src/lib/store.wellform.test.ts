/**
 * `appearance.wellForm`: the setting that exists because the design has not chosen yet.
 *
 * Decision 37 of the v3 specification is *decorations first, measured, with the
 * two-instance variant as the second prototype*, and it deliberately does not pick one.
 * Both arms and the default land together so that phase 2d's Task 4 adds an arm rather
 * than a switch, which is the ledger's own ruling for this pair of tasks.
 *
 * The real store and the real reader, nothing stubbed: what is under test is the decision,
 * and the decision is three lines of `store.ts`. What this cannot say is what a pane draws,
 * which is `TerminalPane` and the registry's own tests.
 */

import { describe, expect, it } from "vitest";
import {
  DEFAULT_APPEARANCE,
  appearanceFromStored,
  useWorkspace,
  wellFormFromStored,
} from "./store";

describe("which well form is in force", () => {
  it("starts_on_the_form_that_is_actually_built", () => {
    // Form A is the one prototype that exists today, so it is the default. A default of
    // `"b"` would put every new workspace on a form whose renderer is not written, and
    // the fallback would be form A anyway, which is a setting that lies about itself.
    expect(DEFAULT_APPEARANCE.wellForm).toBe("a");
    expect(useWorkspace.getState().appearance.wellForm).toBe("a");
  });

  it("carries_both_arms_so_the_second_one_is_an_addition_rather_than_a_switch", () => {
    // The ledger's ruling for tasks 2 and 4: the setting and both of its values land in
    // the first of the two, so building form B is filling an arm in rather than
    // introducing a choice. Asserted through the store's own setter, because a union that
    // only ever holds one value is a union nothing is holding to two.
    useWorkspace.getState().setAppearance({ wellForm: "b" });
    expect(useWorkspace.getState().appearance.wellForm).toBe("b");
    useWorkspace.getState().setAppearance({ wellForm: "a" });
    expect(useWorkspace.getState().appearance.wellForm).toBe("a");
  });

  it("reads_a_stored_row_back_as_one_of_the_two_and_never_as_whatever_it_held", () => {
    // The record is JSON in the workspace database rather than a control's output, so a
    // row written by a future build, or edited by hand, can hold a third name. A pane on a
    // form this build cannot draw is a pane drawing nothing, and the honest reading of a
    // value with no renderer behind it is the one there is.
    expect(wellFormFromStored("a")).toBe("a");
    expect(wellFormFromStored("b")).toBe("b");
    expect(wellFormFromStored("c")).toBe("a");
    expect(wellFormFromStored(undefined)).toBe("a");
    expect(wellFormFromStored(null)).toBe("a");
    expect(wellFormFromStored(3)).toBe("a");
  });

  it("survives_a_record_written_before_the_setting_existed", () => {
    // Every workspace stored before phase 2d. The field is absent rather than wrong, and
    // the answer is the default, which is the form those workspaces were already getting.
    const before = { ...DEFAULT_APPEARANCE } as Record<string, unknown>;
    delete before.wellForm;
    expect(appearanceFromStored(before).wellForm).toBe("a");
    // And a stored choice is kept, which is the whole point of it being a setting while
    // the owner is comparing the two.
    expect(appearanceFromStored({ ...before, wellForm: "b" }).wellForm).toBe("b");
  });
});
