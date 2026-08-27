/**
 * @vitest-environment jsdom
 *
 * What the Ledger surface may say, and the two things it may not.
 *
 * The ledger is the one surface whose whole value is that it is believed. So the tests
 * here are not about layout — they are about the three sentences that decide whether it
 * deserves to be:
 *
 *  1. **`observed` is not `allowed`.** A row whose gate could not have stopped anything
 *     must not read like one that could. This is the honesty rule at the exact point the
 *     product makes its central claim, and the failure mode is silent: a tint, and a
 *     reader who now believes they have a gate they do not have.
 *  2. **Tamper-evident is not signed**, and the sentence saying so is on screen whether
 *     or not anybody has checked — because it is a fact about what the seal *is*, not
 *     about what a check returned. Somebody reading a green "intact" without it would
 *     take it for a guarantee it is not.
 *  3. **A break names one row.** Every row after a break fails too, so a list would
 *     report one edit as hundreds of problems and bury the only one anybody can act on.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { LedgerSurface } from "./LedgerSurface";

function row(over: Partial<api.SealedRun> = {}): api.SealedRun {
  return {
    id: "run_1",
    parent_id: null,
    actor: { kind: "human" },
    intent: "cargo test --workspace",
    cwd: "/Users/dev/proj",
    repo_root: "/Users/dev/proj",
    worktree: null,
    branch: "main",
    started_at: "2026-01-01T00:00:00Z",
    ended_at: "2026-01-01T00:00:12Z",
    exit_code: 0,
    outcome: "ok",
    gate: "ungated",
    thread_id: null,
    block_id: "blk_1",
    cost_json: null,
    seq: 1,
    prev_hash: "0".repeat(64),
    hash: "a".repeat(64),
    ...over,
  };
}

async function show(rows: api.SealedRun[]): Promise<HTMLElement> {
  vi.spyOn(api, "ledgerRecent").mockResolvedValue(rows);
  let container!: HTMLElement;
  await act(async () => {
    container = render(<LedgerSurface />).container;
  });
  return container;
}

beforeEach(() => {
  vi.restoreAllMocks();
});
afterEach(cleanup);

describe("The Ledger surface", () => {
  it("says the seal is tamper_evident_and_not_signed_before_anybody_has_checked", async () => {
    // The caveat is a fact about what the seal is, so it does not wait for a result. A
    // reader who saw "intact" first and the caveat afterwards has already formed the
    // belief the caveat exists to prevent.
    const container = await show([row()]);
    const caveat = container.querySelector('[data-testid="ledger-caveat"]');
    expect(caveat?.textContent ?? "").toContain("Tamper-evident, not signed");
  });

  it("never_calls_a_verified_ledger_signed_or_proof", async () => {
    // The word the design's own palette command reaches for, and the one the product
    // cannot support: signing needs somewhere to keep a key, and there is nowhere honest
    // to put one in an application that is deliberately unsigned.
    vi.spyOn(api, "ledgerVerify").mockResolvedValue({ result: "intact", checked: 3 });
    const container = await show([row()]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="ledger-check"]')!);
    });
    await waitFor(() =>
      expect(container.querySelector('[data-testid="ledger-intact"]')).not.toBeNull(),
    );

    // Scoped to what the *check* reported. The caveat beside the button legitimately
    // contains the word — as "not signed" — and asserting over the whole surface would
    // be a test that fails on the one sentence keeping the surface honest.
    const result = container.querySelector('[data-testid="ledger-intact"]')?.textContent ?? "";
    expect(result).not.toMatch(/\bsigned\b/i);
    expect(result).not.toMatch(/\bproof\b/i);
    expect(result).not.toMatch(/\bguarantee/i);
    expect(result).toContain("3 rows checked");

    // And nowhere on the surface does the word appear as a claim rather than a denial.
    const claimsSigned = /(?<!not )\bsigned\b/i.test(container.textContent ?? "");
    expect(claimsSigned, "the surface claims something is signed").toBe(false);
  });

  it("a_broken_seal_names_one_row_and_not_every_row_after_it", async () => {
    vi.spyOn(api, "ledgerVerify").mockResolvedValue({
      result: "broken",
      checked: 1,
      at_seq: 2,
      run_id: "run_2",
      detail: "this row's contents do not match its own seal.",
    });
    const container = await show([row()]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="ledger-check"]')!);
    });
    await waitFor(() =>
      expect(container.querySelector('[data-testid="ledger-broken"]')).not.toBeNull(),
    );
    const said = container.querySelector('[data-testid="ledger-broken"]')?.textContent ?? "";
    expect(said).toContain("Row 2");
    expect(said).toContain("The 1 rows");
  });

  it("an_observed_action_is_never_drawn_as_one_a_gate_allowed", async () => {
    // The claim the whole product rests on. `observed` means Tervin watched it go past
    // and could not have prevented it; drawing it like `enforced_allow` tells the user
    // they have a gate they do not have.
    const container = await show([
      row({ id: "run_a", gate: "enforced_allow", seq: 1 }),
      row({ id: "run_b", gate: "observed", seq: 2 }),
    ]);
    const allowed = container.querySelector('[data-testid="ledger-gate-enforced_allow"]');
    const observed = container.querySelector('[data-testid="ledger-gate-observed"]');
    expect(allowed?.textContent).toBe(api.GATE_LABEL.enforced_allow);
    expect(observed?.textContent).toBe(api.GATE_LABEL.observed);
    expect(allowed?.textContent).not.toBe(observed?.textContent);
    // And the two are not distinguished by colour alone.
    expect(api.gateWasEnforceable("enforced_allow")).toBe(true);
    expect(api.gateWasEnforceable("observed")).toBe(false);
  });

  it("nothing_asked_is_not_written_as_allowed", async () => {
    // `ungated` is the absence of a question and `enforced_allow` is a decision.
    // Collapsing them turns a record of what Tervin did into a claim about what Tervin
    // decided — which is the most common row in the ledger, so getting it wrong
    // mislabels most of the file.
    expect(api.GATE_LABEL.ungated).toBe("Nothing asked");
    expect(api.GATE_LABEL.ungated).not.toMatch(/allow/i);
    expect(api.gateWasEnforceable("ungated")).toBe(false);
  });

  it("a_held_request_nobody_answered_is_not_labelled_a_refusal", async () => {
    // Nobody decided it. A label saying "denied" would attribute a decision to a person
    // who never took one, in the one record the product asks to be believed about.
    expect(api.GATE_LABEL.enforced_unanswered).not.toMatch(/refus|den/i);
    expect(api.GATE_LABEL.enforced_deny).toMatch(/refus/i);
  });

  it("an_action_that_never_ran_shows_no_exit_status_and_no_duration", async () => {
    // A refusal is a decision, not a process. A duration there would be a measurement of
    // the gate, and an exit code would be a claim that something exited.
    const container = await show([
      row({
        intent: "rm -rf /",
        outcome: "refused",
        gate: "enforced_deny",
        exit_code: null,
        block_id: null,
        ended_at: "2026-01-01T00:00:00Z",
        actor: { kind: "agent", runtime_id: "claude-code" },
      }),
    ]);
    const text = container.querySelector('[data-testid="ledger-row"]')?.textContent ?? "";
    expect(text).toContain(api.OUTCOME_LABEL.refused);
    expect(text).not.toMatch(/exit /);
    expect(text).not.toMatch(/0\.0s/);
    expect(text).toContain("claude-code");
  });

  it("a_run_whose_end_nobody_saw_is_not_reported_as_a_failure", async () => {
    // Calling it one would put a red row in the ledger for work that may well have
    // succeeded.
    expect(api.OUTCOME_LABEL.unobserved).not.toMatch(/fail/i);
    const container = await show([row({ outcome: "unobserved", exit_code: null })]);
    expect(container.textContent).toContain(api.OUTCOME_LABEL.unobserved);
  });

  it("an_empty_ledger_says_so_and_offers_the_thing_that_fills_it", async () => {
    const container = await show([]);
    const empty = container.querySelector('[data-testid="ledger-empty"]');
    expect(empty?.textContent ?? "").toContain("Nothing has run yet");
    expect(container.querySelector('[data-testid="ledger-rows"]')).toBeNull();
  });

  it("a_ledger_that_could_not_be_read_says_that_rather_than_saying_nothing_ran", async () => {
    // The two are opposite claims. An unreadable ledger rendered as an empty one tells
    // somebody nothing has happened on a machine where a great deal may have.
    vi.spyOn(api, "ledgerRecent").mockRejectedValue(new Error("database is locked"));
    let container!: HTMLElement;
    await act(async () => {
      container = render(<LedgerSurface />).container;
    });
    await waitFor(() =>
      expect(container.querySelector('[data-testid="ledger-unread"]')).not.toBeNull(),
    );
    const said = container.querySelector('[data-testid="ledger-unread"]')?.textContent ?? "";
    expect(said).toContain("could not be read");
    expect(said).toContain("says nothing about");
    expect(container.querySelector('[data-testid="ledger-empty"]')).toBeNull();
  });

  it("every_gate_and_outcome_the_host_can_send_has_a_phrase_on_this_side", () => {
    // Two lists that must not disagree. A word with no entry renders `undefined` in a
    // row whose entire job is to be read.
    const gates: api.LedgerGate[] = [
      "enforced_allow",
      "enforced_deny",
      "enforced_unanswered",
      "observed",
      "ungated",
    ];
    const outcomes: api.LedgerOutcome[] = ["ok", "failed", "interrupted", "unobserved", "refused"];
    expect(Object.keys(api.GATE_LABEL).sort()).toEqual([...gates].sort());
    expect(Object.keys(api.OUTCOME_LABEL).sort()).toEqual([...outcomes].sort());
    for (const g of gates) expect(api.GATE_LABEL[g]).toBeTruthy();
    for (const o of outcomes) expect(api.OUTCOME_LABEL[o]).toBeTruthy();
  });
});
