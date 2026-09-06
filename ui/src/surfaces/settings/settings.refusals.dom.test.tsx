/**
 * @vitest-environment jsdom
 *
 * The settings Tervin refuses, said where the control would have been.
 *
 * Three rows in this panel are decisions rather than gaps, and the redesign's rule for
 * all three is the same: a refused setting is written out where a user goes looking for
 * it, never omitted and never drawn as a control that would not move. An omission reads
 * as a version that has not caught up; a greyed switch reads as a capability out of
 * reach. Both are claims about Tervin that are not true, which is why this is an honesty
 * test and not a layout one.
 *
 * Window opacity has a file of its own — `settings.translucency.dom.test.tsx` — because
 * its refusal is only worth anything if the *build* matches it, and asserting that means
 * reading `tauri.conf.json` and `Cargo.toml`. What is here is the other two, and the row
 * shape all three share.
 *
 * Each refusal is asserted against the thing that enforces it rather than against
 * itself:
 *
 * - `bypassPermissions` — `SessionMode::is_bypass` in `crates/agent-runtime/src/runtime.rs`,
 *   which takes the mode out of any agent's list however it is spelled, says in that
 *   session that it did, and refuses it by name if something sets it anyway.
 * - The signature — `SECURITY.md`, which records unsigned and unnotarised as deliberate
 *   and permanent, and the checksum as what replaces it.
 *
 * Neither Rust file is read here. That is deliberate: what a settings row must not do is
 * describe a decision that has been reversed, and the Rust side is tested where it lives
 * (`a_bypass_mode_is_recognised_however_an_agent_spells_it`). What this file holds is
 * that the panel still says so, in the section a reader would look in.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import { SettingsSurface } from "./SettingsSurface";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";

beforeEach(() => {
  useWorkspace.setState({ notices: [] });
  vi.spyOn(api, "agentsUnclassified").mockResolvedValue([]);
  vi.spyOn(api, "eventRawPayload").mockResolvedValue(null);
});

afterEach(cleanup);

/**
 * Settings, open on one section, after the reads that section starts have settled.
 *
 * Both of the sections this file reads are filed under Advanced now: neither the agents'
 * profiles nor About is one of the design's eight, and the ninth section is where what
 * does not fit under those eight keeps its home. Two presses, the section then the row.
 */
async function open(group: string) {
  const view = render(<SettingsSurface />);
  fireEvent.click(view.getByTestId("settings-nav-advanced"));
  fireEvent.click(view.getByTestId(`settings-nav-${group}`));
  await act(async () => {});
  return view;
}

describe("bypassPermissions", () => {
  it("is_named_in_agents_rather_than_left_out_of_the_list", async () => {
    const view = await open("agents");
    const row = view.getByTestId("bypass-permissions-refused");

    // Its own name, and its own spelling. A reader arrives looking for this word — it is
    // Claude Code's, not Tervin's — and a row calling it something else is a row they do
    // not find.
    expect(row.textContent).toContain("bypassPermissions");

    // The refusal, in the product's own words: what it would do, and what that cannot be
    // reconciled with. Both halves, because the first alone is a description of a
    // feature and the second alone is a slogan.
    expect(row.textContent).toContain("disable every check");
    expect(row.textContent).toContain("telling you your actions are reviewable");
  });

  it("says_what_tervin_does_about_it_rather_than_only_that_it_is_absent", async () => {
    const row = (await open("agents")).getByTestId("bypass-permissions-refused");

    // The half that makes this more than a missing menu item. An agent can offer the
    // mode over the wire, and the refusal is enforced there — removed from the list,
    // named in the session, and turned down if it is set anyway. A row that said only
    // "not offered" would leave a reader thinking an agent could still enter it.
    expect(row.textContent).toContain("removes it");
    expect(row.textContent).toContain("refuses it under every spelling");
    // Under every spelling, which is the fact `names_a_bypass` exists for: an exact match
    // on one identifier would let `bypass_all` straight through.
    expect(row.textContent).toContain("bypass_all");
  });

  it("offers_nothing_to_press_because_there_is_no_capability_behind_it", async () => {
    const row = (await open("agents")).getByTestId("bypass-permissions-refused");

    // Not a disabled switch. A dim control says Tervin could not; this says Tervin will
    // not, and the two are different facts. The row is the whole statement.
    expect(row.querySelector("input")).toBeNull();
    expect(row.querySelector("button")).toBeNull();
    expect(row.querySelector("select")).toBeNull();
  });
});

describe("the signature", () => {
  it("is_a_decision_on_the_record_in_about_rather_than_a_row_that_is_not_there", async () => {
    const view = await open("about");
    const row = view.getByTestId("signature-refused");

    expect(row.textContent).toContain("Unsigned by decision");
    // What replaces it, named. "Unsigned" on its own is the fact a reader is most likely
    // to act on wrongly — the checksum is what they should be checking, and SECURITY.md
    // is where the limits of it are written down.
    expect(row.textContent).toContain("checksum");
    expect(row.textContent).toContain("SECURITY.md");
  });

  it("is_drawn_after_the_version_the_question_is_asked_about", async () => {
    // The version line is drawn only once the host has answered with one, so the answer
    // is put in the store rather than waited for: this test is about where the row sits,
    // not about what the host said.
    act(() =>
      useWorkspace.setState({
        environment: { version: "2.2.0", home: "/Users/dev" } as api.ShellEnvironment,
      }),
    );
    const view = await open("about");
    const row = view.getByTestId("signature-refused");

    // Position is part of the claim: "what vouches for this build" is a question asked
    // immediately after being told which build it is, so the refusal has to follow the
    // line that names it rather than sit above it in the section.
    const version = view.getByTestId("about-version");
    expect(
      version.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("offers_nothing_to_press_because_there_is_no_capability_behind_it", async () => {
    const row = (await open("about")).getByTestId("signature-refused");
    expect(row.querySelector("input")).toBeNull();
    expect(row.querySelector("button")).toBeNull();
    expect(row.querySelector("select")).toBeNull();
  });
});

describe("a refused row's shape", () => {
  it("puts_the_sentence_in_the_column_the_controls_line_up_in", async () => {
    const row = (await open("about")).getByTestId("signature-refused");

    // The redesign's row: the label and its clause on the leading edge, the answer on the
    // trailing one, in a column of the same width every control in the panel gets. That
    // is what makes the refusal read as this row's answer rather than as a note about it
    // — the sentence is *where the button would have been*.
    const column = row.lastElementChild as HTMLElement;
    expect(column.style.width).toBe("200px");
    expect(column.style.justifyContent).toBe("flex-end");
    expect(column.textContent).toContain("Unsigned by decision");

    // And the label is not in it. A refusal that swallowed the row would leave the panel
    // with a sentence and no setting name to find it by.
    const lead = row.firstElementChild as HTMLElement;
    expect(lead.textContent).toContain("Signature");
    expect(lead.textContent).not.toContain("Unsigned by decision");
  });

  it("writes_no_rule_of_its_own_and_names_the_class_that_will_carry_one", async () => {
    const row = (await open("about")).getByTestId("signature-refused");

    // No inline rule, for the reason `design/components.test.ts` bans one across the four
    // files this dialog is built from: `.field-list` owns the hairline between two rows,
    // because a border written per row inside a frame cannot say "not the last".
    expect(row.style.borderBottom).toBe("");

    // And the hook for the one the reference *does* draw. It is under every settings row
    // there, the last included — the baseline the label, the clause and the answer sit on
    // together rather than a separator between two rows — so it is a rule on this class in
    // `base.css`, beside the one it is an exception to, and not a declaration here.
    expect(row.classList.contains("setting-row")).toBe(true);
  });

  it("names_the_setting_at_the_rung_the_control_beside_it_is_set_in", async () => {
    const row = (await open("about")).getByTestId("signature-refused");
    const label = (row.firstElementChild as HTMLElement).firstElementChild as HTMLElement;

    expect(label.textContent).toContain("Signature");
    // The body rung, and no weight written anywhere on it. This row's label names one
    // control sitting beside it, not a group stacked under it — `Field`'s 16/600 is the
    // group heading and was what this wore. What separates the label from its own clause
    // is ink and half a pixel, which is the reference's arrangement.
    expect(label.style.fontSize).toBe("var(--text-body)");
    expect(label.style.fontWeight).toBe("");
    expect(label.className).toBe("");
  });
});
