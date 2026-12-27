/**
 * @vitest-environment jsdom
 *
 * Settings' Ledger section: three rows, and the three ways it could have lied.
 *
 * The rail's redesign asked for a Ledger page, and the honest content of one is small —
 * the ledger is deliberately a file with almost nothing to configure. What makes the
 * section worth testing is not that the rows are there; it is that each of them is one
 * press away from a claim the product may not make:
 *
 * - **The retention window does not reach the ledger.** `history.retention_days` prunes
 *   agent transcripts and saved scrollback at launch, and `retention_does_not_touch_the
 *   _ledger` in `crates/block-engine/src/store.rs` is the test that says the record is
 *   exempt — the database's own triggers refuse a `DELETE` on a sealed run. A window drawn
 *   on a page called Ledger, without that sentence, says the opposite.
 * - **An unchecked seal is not an intact one.** The reference build draws `seal unbroken`
 *   on a file nothing has read. Nothing has verified anything until the walk has run, and
 *   a walk that *failed* is not a broken seal either — those are three states, not two.
 * - **There is no whole-ledger export, and a seal is not "proof".** Runs copies one
 *   trace, so the dim control's reason distinguishes that from exporting the ledger; and
 *   the seal is tamper-evident rather than signed, which is the one claim
 *   `LedgerSurface.tsx`'s own header says the surface may not make.
 *
 * The panel is the real one, the store is the real store, and `sealState` is the surface's
 * own — the section imports it rather than wording a verification result a second time.
 * What is stood in for is the IPC boundary, which is the one thing a jsdom process cannot
 * have; `lib/ipc.registered.test.ts` is what proves the commands behind it exist.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { SettingsSurface } from "./SettingsSurface";

/** What `history_retention` answers with, in the shape the host sends. */
function retention(days: number): api.RetentionInfo {
  return { days, default_days: 30 };
}

/** Settings, open on the Ledger page, with the reads it fires on mount flushed. */
async function ledgerSection() {
  const view = render(<SettingsSurface />);
  fireEvent.click(view.getByTestId("settings-nav-ledger"));
  await act(async () => {});
  return view;
}

beforeEach(() => {
  vi.spyOn(api, "settingsSet").mockResolvedValue(undefined);
  vi.spyOn(api, "historyRetention").mockResolvedValue(retention(30));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the retention window, on a page about a record it does not prune", () => {
  it("says_the_ledger_is_exempt_rather_than_implying_the_window_covers_it", async () => {
    const view = await ledgerSection();
    const row = view.getByTestId("ledger-retention");

    // The window the host reported, and not the default written here: a row that printed
    // 30 whatever the host said would be this panel reporting a setting nobody read.
    expect(view.getByTestId("ledger-retention-window").textContent).toBe("30 days");

    // The clause that stops the row being a lie by placement.
    expect(row.textContent).toContain("The ledger is exempt");
    expect(row.textContent).toContain("refuses to delete a sealed run");
  });

  it("reports_zero_as_a_switched_off_prune_rather_than_as_nothing_kept", async () => {
    // Zero is the one value a bare "0 days" would invert: it means nothing is deleted, and
    // a row reading "0 days" beside a retention label reads as nothing is kept.
    vi.spyOn(api, "historyRetention").mockResolvedValue(retention(0));
    const view = await ledgerSection();
    expect(view.getByTestId("ledger-retention-window").textContent).toBe("Never prunes");
  });

  it("offers_no_second_control_for_a_window_that_is_set_somewhere_else", async () => {
    const view = await ledgerSection();
    const row = view.getByTestId("ledger-retention");

    // One control, and it is a route rather than a setting. The days are chosen on the
    // History surface, beside the transcripts the window deletes; a second set of buttons
    // here would be two readings of one key, and the one nobody is pressing goes stale on
    // screen the moment the other is.
    const controls = [...row.querySelectorAll("button, input, select")];
    expect(controls.map((c) => c.textContent)).toEqual(["Open History"]);
    expect(controls[0]!.getAttribute("title")).toContain("where the window is set");
  });

  it("says_an_unread_window_deletes_nothing_rather_than_drawing_a_blank", async () => {
    // A row that quietly lost its value would read as a ledger nothing prunes — which
    // happens to be true of the ledger and is not what a failed read is evidence for.
    vi.spyOn(api, "historyRetention").mockRejectedValue(new Error("database is locked"));
    const view = await ledgerSection();
    await waitFor(() =>
      expect(view.getByTestId("ledger-retention-window").textContent).toContain(
        "could not read it",
      ),
    );
    expect(view.getByTestId("ledger-retention-window").textContent).toContain(
      "Nothing is deleted",
    );
  });
});

describe("the seal check, which has three states and not two", () => {
  it("says_nothing_has_walked_it_before_anybody_presses_the_button", async () => {
    const view = await ledgerSection();
    const state = view.getByTestId("ledger-seal-state");
    expect(state.textContent).toContain("seal not checked");
    expect(state.textContent).toContain("nothing has walked it");
    // And it does not say the opposite. An unchecked chain is not an intact one, and the
    // two readings differ by one word — `seal checked` against `seal not checked` — so
    // the negative is anchored on the start of the line rather than on a substring both
    // of them contain.
    expect(state.textContent!.startsWith("seal checked")).toBe(false);
  });

  it("reports_what_the_walk_found_and_names_the_one_row_that_disagrees", async () => {
    vi.spyOn(api, "ledgerVerify").mockResolvedValue({
      result: "broken",
      checked: 412,
      at_seq: 87,
      run_id: "run_87",
      detail: "hash mismatch",
    });
    const view = await ledgerSection();
    fireEvent.click(view.getByTestId("ledger-check"));
    await waitFor(() =>
      expect(view.getByTestId("ledger-seal-state").textContent).toContain("seal broken"),
    );
    // One row, not hundreds: every row after a break fails too, which is what a chain
    // does, so naming them all would bury the only one anybody can act on.
    expect(view.getByTestId("ledger-seal-state").textContent).toContain("row 87");
  });

  it("draws_a_walk_that_did_not_finish_as_neither_intact_nor_broken", async () => {
    vi.spyOn(api, "ledgerVerify").mockRejectedValue(new Error("database is locked"));
    const view = await ledgerSection();
    fireEvent.click(view.getByTestId("ledger-check"));
    await waitFor(() => expect(view.queryByTestId("ledger-seal-unread")).not.toBeNull());

    // The failure is the third state. The seal reading itself has not moved, because
    // nothing was learned about the seal.
    expect(view.getByTestId("ledger-seal-unread").textContent).toContain(
      "The walk did not finish",
    );
    expect(view.getByTestId("ledger-seal-unread").textContent).toContain("database is locked");
    expect(view.getByTestId("ledger-seal-state").textContent).toContain("seal not checked");
    expect(view.getByTestId("ledger-seal-state").textContent).not.toContain("broken");

    // And the button is live again, because the walk is the only way out of not knowing.
    expect((view.getByTestId("ledger-check") as HTMLButtonElement).disabled).toBe(false);
  });

  it("says_the_seal_is_evidence_rather_than_a_signature", async () => {
    const view = await ledgerSection();
    const row = view.getByTestId("ledger-seal");
    expect(row.textContent).toContain("Tamper-evident, not signed");
    expect(row.textContent).toContain("can also reseal every row in it");
  });
});

describe("the whole-ledger export that does not exist", () => {
  it("draws_it_dim_with_the_reason_rather_than_leaving_the_row_out", async () => {
    const view = await ledgerSection();
    const control = view.getByTestId("ledger-export-refused") as HTMLButtonElement;

    // Dim rather than absent: a row that is not there says nothing about why it is not
    // there, and somebody who came looking for an export would read the absence as an
    // oversight rather than as a route nobody has built.
    expect(control.disabled).toBe(true);

    // The reason is text beside the control and not a tooltip on it, which is the rule
    // for every disabled control and is this product's own reason for having one: a
    // browser dispatches no pointer events to a disabled control, so a `title` alone is no
    // indication at all to touch, to keyboard, or to anyone not hovering. The claim is
    // unchanged and the element it is read off has moved.
    expect(control.getAttribute("title")).toBeNull();
    const reason = view.getByTestId("ledger-export").querySelector('[data-slot="disabled-reason"]')!;
    expect(reason.textContent).toBe(
      "No route exports the ledger as a whole; one trace can be copied in Runs, as Markdown or an unsigned in-toto statement.",
    );
    expect(control.getAttribute("aria-describedby")).toBe(reason.id);

    // And the row says the same fact in its own clause, which is what a reader who never
    // reaches the control still gets.
    expect(view.getByTestId("ledger-export").textContent).toContain(
      "No route exports the ledger as a whole; one trace can be copied in Runs, as Markdown or an unsigned in-toto statement.",
    );
  });

  it("never_calls_what_the_seal_gives_proof", async () => {
    // The single word this surface may not use, checked over everything the section says
    // rather than over the row that would have used it — the label of a control nobody
    // built is exactly where it would come back.
    const view = await ledgerSection();
    const section = view.getByTestId("settings-surface").textContent ?? "";
    expect(section).toContain("proof is the one word");
    expect(section.replace("proof is the one word", "")).not.toContain("proof");
  });
});
