/**
 * @vitest-environment jsdom
 *
 * What the Ledger surface may say, and the things it may not.
 *
 * The ledger is the one surface whose whole value is that it is believed. So the tests
 * here are not about layout. They are about the sentences that decide whether it
 * deserves to be:
 *
 *  1. **`observed` is not `allowed`.** A row whose gate could not have stopped anything
 *     must not read like one that could. This is the honesty rule at the exact point the
 *     product makes its central claim, and the failure mode is silent: a tint, and a
 *     reader who now believes they have a gate they do not have.
 *  2. **Tamper-evident is not signed**, and the sentence saying so is on screen whether
 *     or not anybody has checked, because it is a fact about what the seal *is*, not
 *     about what a check returned. Somebody reading a green "intact" without it would
 *     take it for a guarantee it is not.
 *  3. **A break names one row.** Every row after a break fails too, so a list would
 *     report one edit as hundreds of problems and bury the only one anybody can act on.
 *  4. **An unchecked seal is not an intact one.** The design this surface was rebuilt
 *     from draws `seal unbroken · 412 runs` on a file nothing has read. Both halves of
 *     that are claims Tervin cannot make on arrival, and the two tests below are what
 *     stop either coming back.
 *  5. **No number on this surface is invented.** The reference build is seeded with
 *     `412 stored`; the real count is what this window loaded, and the size of the file
 *     is known only to the thing that walks it.
 *
 * The redesign changed the words and not the claims. Where a test below reads differently
 * from the one it replaces, the assertion is on the new vocabulary: `yes` / `no` /
 * `not asked` in a Stoppable column instead of the host's `GATE_LABEL` phrases in a row,
 * and the claim it makes about the surface is the same one or a stronger one. The host's
 * phrases are still checked, because they are still what the tooltips carry and still the
 * vocabulary the row arrived in.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../../lib/api";
import { LedgerSurface } from "./LedgerSurface";
import { useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";

function row(over: Partial<api.LedgerRow> = {}): api.LedgerRow {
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
    // Null on every row a person's own command writes, which is what this row is.
    task_id: null,
    spec_hash: null, role_id: null, role_name: null,
    seq: 1,
    prev_hash: "0".repeat(64),
    hash: "a".repeat(64),
    ...over,
  };
}

async function show(rows: api.LedgerRow[]): Promise<HTMLElement> {
  vi.spyOn(api, "ledgerRecent").mockResolvedValue(rows);
  let container!: HTMLElement;
  await act(async () => {
    container = render(<LedgerSurface />).container;
  });
  return container;
}

/**
 * The rendered rows and their cells, by class rather than by a test id.
 *
 * The cells carry their content and tooltips inside real table elements.
 * Reading them in order makes the column *order* part of every
 * assertion below. That is the stronger claim: a Stoppable value that appeared under
 * "What happened" would pass a test that found it by name.
 */
function rows(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>("tbody tr")];
}

function cells(row: HTMLElement): HTMLElement[] {
  return [...row.querySelectorAll<HTMLElement>("td")].map((cell, index) => {
    const content = cell.firstElementChild as HTMLElement;
    return index === RAN ? content.firstElementChild as HTMLElement : content;
  });
}

/** The six columns, in the order the table names them. */
const WHO = 0;
const RAN = 1;
const WHEN = 2;
const DURATION = 3;
const HAPPENED = 4;
const STOPPABLE = 5;

function chip(container: HTMLElement, label: string): HTMLElement {
  const found = [...container.querySelectorAll<HTMLElement>('[data-slot="filter-chip"]')].find(
    (c) => c.textContent === label,
  );
  if (!found) throw new Error(`no filter chip reads "${label}"`);
  return found;
}

beforeEach(() => {
  vi.restoreAllMocks();
});
afterEach(cleanup);

describe("The Ledger surface", () => {
  it("a_cb_refusal_row_names_circuit_breaker_and_its_state", async () => {
    const refused = (by: string, detail: string) => row({
      id: `refused-${by}`, outcome: "refused", gate: "enforced_deny", exit_code: null, refusal: { by, detail },
    });
    const container = await show([
      refused("circuit-breaker", "circuit-breaker: Edit is a mutation and this session is in OBSERVE."),
      // `cb` gave no answer, so the refusal was Tervin's and circuit-breaker is not credited.
      refused("tervin", "circuit-breaker: `cb` was not found."),
      row({ id: "run_old", outcome: "refused", gate: "enforced_deny", exit_code: null }),
    ]);
    const said = rows(container).map((r) => r.querySelector('[data-slot="refusal"]')?.textContent ?? null);
    expect(said).toEqual([
      "circuit-breaker: Edit is a mutation and this session is in OBSERVE.",
      "Tervin: circuit-breaker: `cb` was not found.",
      null,
    ]);
  });

  it("a_rewritten_command_says_what_tervins_hook_was_shown_and_is_not_drawn_as_allowed", async () => {
    const asked = "ls (as the agent asked for it; another hook rewrote it)";
    const said = "Tervin's hook was shown `ls`; your `PreToolUse:Bash` hook rewrote it to `ls -a`, which Tervin's hook did not assess";
    const container = await show([
      row({ id: "rewritten-a", intent: asked, gate: "observed", rewritten: said }),
      row({ id: "run_plain" }),
    ]);
    const drawn = rows(container).map((r) => r.querySelector('[data-slot="rewritten"]')?.textContent ?? null);
    expect(drawn).toEqual([said, null]);
    expect(cells(rows(container)[0]!)[RAN]!.textContent).toBe(asked);
    // Nothing offers to type the words at a prompt.
    expect(rows(container)[0]!.querySelector(`[title="${t("ledger.row.does")}"]`)).toBeNull();
  });

  it("says the seal is tamper_evident_and_not_signed_before_anybody_has_checked", async () => {
    // The caveat is a fact about what the seal is, so it does not wait for a result. A
    // reader who saw "intact" first and the caveat afterwards has already formed the
    // belief the caveat exists to prevent.
    const container = await show([row()]);
    const caveat = container.querySelector('[data-testid="ledger-caveat"]');
    expect(caveat?.textContent ?? "").toContain("Tamper-evident, not signed");
  });

  it("keeps_the_caveat_with_the_seal_it_is_about_rather_than_in_a_band_of_its_own", async () => {
    // The redesign draws three regions on this surface, the header, the row that narrows
    // the list, and the table, and the caveat used to be a fourth, stretched across the
    // page between the first two. It is a sentence about the seal, so it belongs in the
    // column the seal state and the two seal controls are already in: same information,
    // no region, and nothing on this surface says what a seal is at a distance from one.
    const container = await show([row()]);
    const caveat = container.querySelector('[data-testid="ledger-caveat"]')!;
    expect(caveat.textContent ?? "").toContain("Tamper-evident, not signed");
    const cluster = caveat.parentElement!;
    expect(cluster.querySelector('[data-testid="ledger-seal-state"]')).not.toBeNull();
    expect(cluster.querySelector('[data-testid="ledger-check"]')).not.toBeNull();
  });

  it("writes_every_reading_of_the_seal_in_the_face_machine_text_is_written_in", async () => {
    // The state, the count of rows walked and the row number a break names are all things
    // somebody compares character by character, which is the product's own test for
    // whether a string is mono. Drawn in the chrome sans they read as prose about the
    // ledger rather than as a value out of it.
    vi.spyOn(api, "ledgerVerify").mockResolvedValue({ result: "intact", checked: 3 });
    const container = await show([row()]);
    const state = container.querySelector('[data-testid="ledger-seal-state"]')!;
    expect(state.className).toContain("mono");
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="ledger-check"]')!);
    });
    await waitFor(() => expect(state.textContent).toBe("seal checked"));
    // Green only once something has walked the file, so the tone follows the word rather
    // than arriving with the surface.
    expect(state.className).toContain("text-success");
  });

  it("separates_what_you_ran_from_what_ran_without_you_by_more_than_the_word", async () => {
    // `You` in the row's own ink and every other actor a step back in the muted ink, so a
    // column read down splits before any name in it has been read. Reinforcement and
    // never the carrier: the name is still different and the role suffix beside it still
    // says what kind of thing ran the command.
    const container = await show([
      row({ id: "mine", seq: 1 }),
      row({ id: "theirs", actor: { kind: "agent", runtime_id: "codex" }, seq: 2 }),
    ]);
    const [mine, theirs] = rows(container).map((r) => cells(r)[WHO]!);
    const name = (cell: HTMLElement) => cell.querySelector("[data-who]")!;
    expect(name(mine!).className).not.toContain("text-muted-foreground");
    expect(name(theirs!).className).toContain("text-muted-foreground");
    // The words carry it on their own, which is what keeps the half-step of ink from
    // being a state told by colour.
    expect(name(mine!).textContent).toBe("You");
    expect(name(theirs!).textContent).toBe("Codex");
    expect(theirs!.querySelector("[data-who-role]")?.textContent).toBe("agent");
  });

  it("lines_up_the_two_columns_a_reader_scans_down_and_quiets_the_clock", async () => {
    // `exit 101` over `exit 0` is only a column if the digits sit on the same x, which
    // proportional figures do not give. And the clock is the quietest thing in the table
    // on purpose, because a row is found by its time and read for what happened. So it is
    // the machine face at the metadata rung rather than the row's own 12.5px chrome sans.
    const container = await show([
      row({ id: "a", outcome: "failed", exit_code: 101, seq: 1 }),
      row({ id: "b", outcome: "ok", exit_code: 0, seq: 2 }),
    ]);
    for (const r of rows(container)) {
      expect(cells(r)[HAPPENED]!.className).toContain("tabular");
      const clock = cells(r)[WHEN]!;
      expect(clock.className).toContain("tabular");
      expect(clock.className).toContain("mono");
      expect(clock.className).toContain("text-muted-foreground");
      // Not the row's size: 12px is the rung under it, and a clock at the row's own
      // size competes with the command beside it.
      expect(clock.className).toContain("text-xs");
    }
  });

  it("an_unchecked_seal_is_reported_as_unchecked_and_never_as_unbroken", async () => {
    // The reference build draws `seal unbroken` on arrival. Nothing has read the file at
    // that point, so it is a claim about a check that did not happen, the same shape as
    // an "approved" over an action nothing gated, one surface up.
    const container = await show([row()]);
    const state = container.querySelector('[data-testid="ledger-seal-state"]');
    expect(state?.textContent).toBe("seal not checked");
    expect(state?.className).not.toMatch(/text-success/);
    const said = container.textContent ?? "";
    expect(said).not.toMatch(/unbroken/i);
    expect(said).not.toMatch(/\bintact\b/i);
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
    // contains the word, as "not signed", and asserting over the whole surface would
    // be a test that fails on the one sentence keeping the surface honest.
    const result = container.querySelector('[data-testid="ledger-intact"]')?.textContent ?? "";
    expect(result).not.toMatch(/\bsigned\b/i);
    expect(result).not.toMatch(/\bproof\b/i);
    expect(result).not.toMatch(/\bguarantee/i);
    // The number is the host's, reported as the host counted it.
    expect(result).toContain("Walked all 3 runs");
    expect(container.querySelector('[data-testid="ledger-seal-state"]')?.textContent).toBe(
      "seal checked",
    );

    // And nowhere on the surface does the word appear as a claim rather than a denial.
    const claimsSigned = /(?<!not )\bsigned\b/i.test(container.textContent ?? "");
    expect(claimsSigned, "the surface claims something is signed").toBe(false);
    const claimsProof = /\bproof\b/i.test(container.textContent ?? "");
    expect(claimsProof, "the surface offers the ledger as proof").toBe(false);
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
    // The count of rows that still verify, which is the half that keeps one break from
    // reading as a whole file. `row before it verifies` rather than the `rows … verify`
    // this used to assert: the sentence is a catalogue entry now and its plural is the
    // catalogue's, so a chain one row long no longer says "The 1 rows before it verify".
    expect(said).toContain("The 1 row before it verifies");
    // And the state beside the button agrees with the sentence rather than staying green.
    expect(container.querySelector('[data-testid="ledger-seal-state"]')?.textContent).toBe(
      "seal broken",
    );
  });

  it("a_ledger_that_ends_short_of_its_record_says_where_and_is_not_drawn_intact", async () => {
    vi.spyOn(api, "ledgerVerify").mockResolvedValue({
      result: "end_mismatch",
      checked: 40,
      recorded_seq: 50,
      last_seq: 40,
      detail: "the ledger recorded row 50 as its last, and row 40 is last now",
    });
    const container = await show([row()]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="ledger-check"]')!);
    });
    await waitFor(() =>
      expect(container.querySelector('[data-testid="ledger-end-mismatch"]')).not.toBeNull(),
    );
    const said = container.querySelector('[data-testid="ledger-end-mismatch"]')?.textContent ?? "";
    expect(said).toContain("recorded row 50 as its last, and row 40 is last now");
    expect(said).toContain("The 40 rows present verify.");
    expect(container.querySelector('[data-testid="ledger-seal-state"]')?.textContent).toBe(
      "end does not match",
    );
  });

  it("an_observed_action_is_never_drawn_as_one_a_gate_allowed", async () => {
    // The claim the whole product rests on. `observed` means Tervin watched it go past
    // and could not have prevented it; drawing it like `enforced_allow` tells the user
    // they have a gate they do not have. The Gate column answers in one word (spec 048
    // phase 6 named the gate where the Stoppable column said yes or no), so the test is
    // that the two words differ and that the sentence behind each says which.
    const container = await show([
      row({ id: "run_a", gate: "enforced_allow", seq: 1 }),
      row({ id: "run_b", gate: "observed", seq: 2 }),
    ]);
    const [allowed, observed] = rows(container).map((r) => cells(r)[STOPPABLE]!);
    expect(allowed!.textContent).toBe("Allowed");
    expect(observed!.textContent).toBe("Observed");
    expect(observed!.getAttribute("title")).toContain("could not stop it");
    expect(observed!.getAttribute("title")).toContain("recorded, not approved");
    // And the two are not distinguished by colour alone: the words differ before the
    // tones do, and the host still answers the underlying question the same way.
    expect(allowed!.textContent).not.toBe(observed!.textContent);
    expect(api.gateWasEnforceable("enforced_allow")).toBe(true);
    expect(api.gateWasEnforceable("observed")).toBe(false);
  });

  it("a_row_this_build_cannot_read_is_drawn_as_unreadable_and_never_as_a_known_word", async () => {
    // #195 and #304: the reader substituted observed, unobserved and an outside tool.
    const container = await show([
      row({ gate: "unreadable", outcome: "unreadable", actor: { kind: "unreadable" } }),
    ]);
    const [only] = rows(container);
    const gate = cells(only!)[STOPPABLE]!;
    expect(gate.textContent).toBe("Unreadable");
    expect(gate.getAttribute("title")).toContain("cannot read");
    const said = only!.textContent ?? "";
    expect(said).toContain("an ending this build cannot read");
    expect(said).not.toMatch(/Observed|no result reported|You\b/);
  });

  it("nothing_asked_is_not_written_as_allowed", async () => {
    // `ungated` is the absence of a question and `enforced_allow` is a decision.
    // Collapsing them turns a record of what Tervin did into a claim about what Tervin
    // decided, which is the most common row in the ledger, so getting it wrong
    // mislabels most of the file.
    expect(api.GATE_LABEL.ungated).toBe("Nothing asked");
    expect(api.GATE_LABEL.ungated).not.toMatch(/allow/i);
    expect(api.gateWasEnforceable("ungated")).toBe(false);

    const container = await show([row({ gate: "ungated" })]);
    const cell = cells(rows(container)[0]!)[STOPPABLE]!;
    // Neither "Allowed" nor "Observed": no rule asked, which is a third answer and not a
    // weaker version of either.
    expect(cell.textContent).toBe("Not asked");
    expect(cell.getAttribute("title")).toMatch(/no rule asked/i);
  });

  it("a_held_request_nobody_answered_is_not_labelled_a_refusal", async () => {
    // Nobody decided it. A label saying "denied" would attribute a decision to a person
    // who never took one, in the one record the product asks to be believed about.
    expect(api.GATE_LABEL.enforced_unanswered).not.toMatch(/refus|den/i);
    expect(api.GATE_LABEL.enforced_deny).toMatch(/refus/i);
  });

  it("never_says_you_stopped_it_about_a_decision_the_row_does_not_record", async () => {
    // The reference build writes "you stopped it" in this column. A gate can refuse
    // without anybody being asked, because a rule with `Effect::Deny` matches and the run
    // never reaches a person, and the row records the gate, not who was behind it. So the
    // sentence names what happened to the run and attributes it to nobody.
    const container = await show([
      row({ outcome: "refused", gate: "enforced_deny", exit_code: null }),
    ]);
    const cell = cells(rows(container)[0]!)[HAPPENED]!;
    expect(cell.textContent).toBe("stopped before it ran");
    expect(container.textContent).not.toMatch(/you stopped it/i);
    // "stopped", never "denied", is the redesign's word for this everywhere it appears.
    expect(cell.textContent).not.toMatch(/den(y|ied)/i);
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
    const only = rows(container)[0]!;
    expect(only.textContent ?? "").not.toMatch(/exit /);
    expect(only.textContent ?? "").not.toMatch(/0\.0s/);
    // The host's own phrase for the outcome is what the cell summarises, and it is still
    // in reach, with no duration beside it, because there was none to measure.
    const outcome = cells(only)[HAPPENED]!.getAttribute("title") ?? "";
    expect(outcome).toContain(api.OUTCOME_LABEL.refused);
    expect(outcome).not.toMatch(/\d+(\.\d+)?s/);
  });

  it("a_run_whose_end_nobody_saw_is_not_reported_as_a_failure", async () => {
    // Calling it one would put a red row in the ledger for work that may well have
    // succeeded.
    expect(api.OUTCOME_LABEL.unobserved).not.toMatch(/fail/i);
    const container = await show([row({ outcome: "unobserved", exit_code: null })]);
    const cell = cells(rows(container)[0]!)[HAPPENED]!;
    expect(cell.textContent).toBe("no result reported");
    expect(cell.textContent).not.toMatch(/fail/i);
    // And it is not "exit 0" either: no result is not a result of zero.
    expect(cell.textContent).not.toMatch(/exit/i);
    expect(cell.getAttribute("title")).toContain(api.OUTCOME_LABEL.unobserved);
  });

  it("draws_no_running_row_because_a_ledger_row_is_written_when_it_is_over", async () => {
    // The reference build lists a `running` command. A row is written when its outcome is
    // known, so there is no in-flight state for this surface to render and a word for one
    // would be a state the data cannot be in.
    const container = await show([
      row({ id: "a", outcome: "ok", seq: 1 }),
      row({ id: "b", outcome: "failed", exit_code: 101, seq: 2 }),
      row({ id: "c", outcome: "interrupted", exit_code: null, seq: 3 }),
      row({ id: "d", outcome: "unobserved", exit_code: null, seq: 4 }),
      row({ id: "e", outcome: "refused", exit_code: null, seq: 5 }),
    ]);
    expect(container.textContent).not.toMatch(/\brunning\b/i);
  });

  it("every_gate_and_outcome_the_host_can_send_renders_a_word_rather_than_a_blank", async () => {
    // Two vocabularies that must not disagree, checked where it matters: on screen. A
    // word with no entry renders `undefined`, or worse an empty cell, in a row whose
    // entire job is to be read.
    const gates: api.LedgerGate[] = [
      "enforced_allow",
      "enforced_deny",
      "enforced_unanswered",
      "observed",
      "ungated",
      "unreadable",
    ];
    const outcomes: api.LedgerOutcome[] = ["ok", "failed", "interrupted", "unobserved", "refused", "unreadable"];

    const container = await show([
      ...gates.map((gate, i) => row({ id: `g${i}`, gate, seq: i + 1 })),
      ...outcomes.map((outcome, i) => row({ id: `o${i}`, outcome, seq: i + 10 })),
    ]);
    for (const r of rows(container)) {
      const c = cells(r);
      expect(c[STOPPABLE]!.textContent).toBeTruthy();
      expect(c[STOPPABLE]!.textContent).not.toContain("undefined");
      expect(c[HAPPENED]!.textContent).toBeTruthy();
      expect(c[HAPPENED]!.textContent).not.toContain("undefined");
    }

    // And the host's own phrases are still complete, because they are what the tooltips
    // above are written from.
    expect(Object.keys(api.GATE_LABEL).sort()).toEqual([...gates].sort());
    expect(Object.keys(api.OUTCOME_LABEL).sort()).toEqual([...outcomes].sort());
    for (const g of gates) expect(api.GATE_LABEL[g]).toBeTruthy();
    for (const o of outcomes) expect(api.OUTCOME_LABEL[o]).toBeTruthy();
  });

  it("speaks_the_redesigns_vocabulary_in_every_place_it_speaks_at_all", async () => {
    // The words are a rule rather than a preference, and a tooltip is as much a place the
    // product speaks as a cell is, which is where the old vocabulary would survive a
    // rewrite of the visible text. So this reads the whole surface: its prose, every
    // `title`, every placeholder and every accessible name.
    const gates: api.LedgerGate[] = [
      "enforced_allow",
      "enforced_deny",
      "enforced_unanswered",
      "observed",
      "ungated",
    ];
    const container = await show([
      ...gates.map((gate, i) => row({ id: `g${i}`, gate, seq: i + 1 })),
      row({ id: "wt", worktree: "/tmp/copy", outcome: "refused", exit_code: null, seq: 9 }),
    ]);
    const attribute = (name: string) =>
      [...container.querySelectorAll(`[${name}]`)].map((el) => el.getAttribute(name) ?? "");
    const spoken = [
      container.textContent ?? "",
      ...attribute("title"),
      ...attribute("placeholder"),
      ...attribute("aria-label"),
    ].join(" ");

    for (const forbidden of [
      // A gate is stoppable or it is not. "Enforceable" is the host's word for the same
      // fact and it is not a word anybody says.
      /enforceab/i,
      // "Observed" was the label on a row Tervin could not have stopped. It describes
      // what Tervin did rather than what the reader can rely on.
      /\bobserved\b/i,
      /\bden(y|ied|ial)\b/i,
      // The Git feature, which is not what a person cares about: it is the agent's own
      // copy of the repo.
      /\bworktree\b/i,
      // One word for the mechanism, and it is `seal`.
      /\bhash\b/i,
      /\bchain\b/i,
    ]) {
      expect(spoken, `the surface still says ${forbidden}`).not.toMatch(forbidden);
    }
  });

  it("names_an_agent_rather_than_its_identifier_and_keeps_the_identifier_in_reach", async () => {
    // `agent:claude-code` is a machine talking to itself. The plain name is what the
    // column draws; the id the runtime called itself is what the tooltip carries, so
    // nothing is invented and nothing is lost.
    const container = await show([
      row({ id: "a", actor: { kind: "agent", runtime_id: "claude-code" }, seq: 1 }),
      row({ id: "b", actor: { kind: "trigger", name: "build failed" }, seq: 2 }),
      row({ id: "c", actor: { kind: "external", tool: "tervin ctl" }, seq: 3 }),
      row({ id: "d", actor: { kind: "human" }, seq: 4 }),
    ]);
    const who = rows(container).map((r) => cells(r)[WHO]!);
    expect(who[0]!.textContent).toBe("Claude Codeagent");
    expect(who[0]!.getAttribute("title")).toContain("claude-code");
    expect(who[1]!.textContent).toBe("build failedtrigger");
    expect(who[2]!.textContent).toBe("tervin ctloutside");
    // An outside caller names itself and cannot prove it, which is the sentence that
    // stops the row reading as an identity Tervin verified.
    expect(who[2]!.getAttribute("title")).toMatch(/cannot prove/i);
    expect(who[3]!.textContent).toBe("You");
    expect(container.textContent).not.toContain("agent:claude-code");
  });

  it("leaves_an_unknown_runtime_id_alone_rather_than_inventing_a_name_for_it", async () => {
    // A prettifier would put a product name on the row for something Tervin has never
    // seen. The id is at least what the adapter called itself.
    const container = await show([
      row({ actor: { kind: "agent", runtime_id: "some-agent-nobody-ships" } }),
    ]);
    expect(cells(rows(container)[0]!)[WHO]!.textContent).toBe("some-agent-nobody-shipsagent");
  });

  it("counts_what_this_window_loaded_and_invents_no_number_for_what_it_did_not", async () => {
    // The reference build reads `12 of 12 shown · 412 stored`. Nothing in `ledger_recent`
    // knows the second number, and a surface that printed it would be reporting the size
    // of a file it never asked about.
    const container = await show([row({ id: "a", seq: 1 }), row({ id: "b", seq: 2 })]);
    const count = container.querySelector('[data-testid="ledger-count"]')?.textContent ?? "";
    expect(count).toContain("2 of 2 shown");
    expect(count).toContain("newest first");
    expect(count).not.toMatch(/stored/);
    expect(container.textContent).not.toContain("412");
  });

  it("says_the_list_is_a_page_when_it_is_one_and_asks_for_the_page_it_names", async () => {
    // The sweep before this redesign corrected the opening sentence because
    // `ledgerRecent` returns the newest page and the surface claimed the file. The
    // sentence is now the header's one line and says nothing about completeness, so the
    // count is where that correction lives, and it is only true if the page the count
    // names is the page that was asked for.
    const asked = vi.spyOn(api, "ledgerRecent").mockResolvedValue([]);
    const full = Array.from({ length: 200 }, (_, i) => row({ id: `r${i}`, seq: i + 1 }));
    asked.mockResolvedValue(full);
    let container!: HTMLElement;
    await act(async () => {
      container = render(<LedgerSurface />).container;
    });
    const count = container.querySelector('[data-testid="ledger-count"]')?.textContent ?? "";
    expect(count).toContain("the newest 200");
    expect(asked).toHaveBeenCalledWith(200);

    // And a list under the limit says nothing about paging, because there is no boundary
    // anywhere near it.
    cleanup();
    const short = await show([row()]);
    expect(short.querySelector('[data-testid="ledger-count"]')?.textContent ?? "").not.toContain(
      "newest 200",
    );
  });

  it("a_filter_chip_narrows_the_list_and_says_which_one_is_chosen", async () => {
    const container = await show([
      row({ id: "mine", seq: 1 }),
      row({ id: "theirs", actor: { kind: "agent", runtime_id: "codex" }, seq: 2 }),
    ]);
    expect(rows(container)).toHaveLength(2);
    expect(chip(container, "All").getAttribute("aria-pressed")).toBe("true");

    await act(async () => {
      fireEvent.click(chip(container, "Agents"));
    });
    expect(rows(container)).toHaveLength(1);
    expect(cells(rows(container)[0]!)[WHO]!.textContent).toBe("Codexagent");
    // The fill is reinforcement, not the only copy: something that cannot see it is told.
    expect(chip(container, "Agents").getAttribute("aria-pressed")).toBe("true");
    expect(chip(container, "All").getAttribute("aria-pressed")).toBe("false");
    expect(container.querySelector('[data-testid="ledger-count"]')?.textContent).toContain(
      "1 of 2 shown",
    );
  });

  it("a_row_whose_actor_is_unresolved_names_nobody_and_is_neither_you_nor_not_you", async () => {
    // #307: a line run in a pane opened for a Thread, which the person or the agent typed.
    const container = await show([row({ id: "tagged", actor: { kind: "unresolved" }, seq: 1 })]);
    const who = cells(rows(container)[0]!)[WHO]!;
    expect(who.textContent).toBe("Not known");
    for (const filter of ["You", "Not you", "Agents"]) {
      await act(async () => {
        fireEvent.click(chip(container, filter));
      });
      expect(rows(container), filter).toHaveLength(0);
    }
  });

  it("filters_couldnt_stop_to_what_tervin_watched_rather_than_to_what_it_never_asked_about", async () => {
    // The chip is the filter for runs Tervin could not have prevented. `ungated` is not
    // one of those: nothing asked about it, which is a different fact and the one the
    // `Not asked` in the column already tells.
    const container = await show([
      row({ id: "seen", gate: "observed", seq: 1 }),
      row({ id: "unasked", gate: "ungated", seq: 2 }),
      row({ id: "held", gate: "enforced_allow", seq: 3 }),
    ]);
    await act(async () => {
      fireEvent.click(chip(container, "Couldn't stop"));
    });
    expect(rows(container)).toHaveLength(1);
    expect(cells(rows(container)[0]!)[STOPPABLE]!.textContent).toBe("Observed");
    // And the chip says in a sentence what its two words cannot.
    expect(chip(container, "Couldn't stop").getAttribute("title")).toMatch(/could not have prevented/i);
  });

  it("narrows_by_the_three_fields_a_row_actually_carries", async () => {
    // The reference build's placeholder offers output, notes and hosts. A `SealedRun` has
    // none of those, and a field claiming to search them would come back empty and look
    // broken rather than look honest.
    const container = await show([
      row({ id: "a", intent: "cargo test --workspace", seq: 1 }),
      row({
        id: "b",
        intent: "pnpm exec vitest run",
        cwd: "/Users/dev/other",
        actor: { kind: "agent", runtime_id: "codex" },
        seq: 2,
      }),
    ]);
    const field = container.querySelector<HTMLInputElement>('[data-testid="ledger-search"]')!;
    expect(field.placeholder).toBe("narrow by command, who ran it, or directory");
    expect(field.placeholder).not.toMatch(/output|note|host/i);

    // The command.
    await act(async () => {
      fireEvent.change(field, { target: { value: "vitest" } });
    });
    expect(rows(container)).toHaveLength(1);

    // The name the column draws, rather than the identifier behind it.
    await act(async () => {
      fireEvent.change(field, { target: { value: "codex" } });
    });
    expect(rows(container)).toHaveLength(1);

    // The directory.
    await act(async () => {
      fireEvent.change(field, { target: { value: "/Users/dev/other" } });
    });
    expect(rows(container)).toHaveLength(1);
  });

  it("says_the_filters_matched_nothing_rather_than_drawing_an_empty_table", async () => {
    // A header over no rows is silent, and this is a different fact from an empty ledger:
    // the rows are there and the filters are hiding them. So the way out is a control
    // that puts them back, and it says what it writes.
    const container = await show([row(), row({ id: "two", seq: 2 })]);
    const field = container.querySelector<HTMLInputElement>('[data-testid="ledger-search"]')!;
    await act(async () => {
      fireEvent.change(field, { target: { value: "nothing matches this" } });
    });
    const none = container.querySelector('[data-testid="ledger-nomatch"]');
    expect(none?.textContent ?? "").toContain("No run matches that");
    // It does not claim the ledger is empty; it names how many rows are being hidden.
    expect(none?.textContent ?? "").toContain("2 rows this window loaded");
    expect(container.querySelector('[data-testid="ledger-empty"]')).toBeNull();

    const back = [...container.querySelectorAll("button")].find(
      (b) => b.textContent === "Clear the search and filters",
    )!;
    await act(async () => {
      fireEvent.click(back);
    });
    expect(rows(container)).toHaveLength(2);
    expect(field.value).toBe("");
  });

  it("an_empty_ledger_says_so_and_offers_the_thing_that_fills_it", async () => {
    const container = await show([]);
    const empty = container.querySelector('[data-testid="ledger-empty"]');
    expect(empty?.textContent ?? "").toContain("No rows in the ledger.");
    expect(rows(container)).toHaveLength(0);
    // No table at all: a header over nothing, on a surface that has never had a row, is
    // furniture explaining columns that do not exist yet.
    expect(container.querySelector("thead")).toBeNull();
  });

  it("an_empty_ledger_checked_as_intact_says_no_rows_are_present_and_nowhere_that_nothing_ran", async () => {
    // An empty ledger verifies as intact with nothing checked. What the screen can say is that no rows are
    // there; that nothing ran is history neither the read nor the check establishes. Read
    // over the whole rendered screen, because a corrected result beside an empty state that
    // still says otherwise is the same claim made one element over.
    vi.spyOn(api, "ledgerVerify").mockResolvedValue({ result: "intact", checked: 0 });
    const container = await show([]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="ledger-check"]')!);
    });
    await waitFor(() =>
      expect(container.querySelector('[data-testid="ledger-intact"]')).not.toBeNull(),
    );
    const said = container.textContent ?? "";
    expect(said).toContain("No rows are present.");
    expect(said).toContain("No rows in the ledger.");
    expect(said).not.toMatch(/nothing (has )?(yet )?(run|ran)|never ran/i);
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
    // And it stops saying it is reading, because it is not.
    expect(container.querySelector('[data-testid="ledger-reading"]')).toBeNull();
  });

  it("draws_the_export_route_it_does_not_have_as_disabled_with_the_reason_on_it", async () => {
    // The whole-ledger route is absent even though Runs can copy one trace, so the
    // control stays on screen with a reason that distinguishes those two scopes.
    const container = await show([row()]);
    const button = container.querySelector<HTMLButtonElement>('[data-testid="ledger-export"]')!;
    expect(button.disabled).toBe(true);
    const reason = container.querySelector(`[id="${button.getAttribute("aria-describedby")}"]`)!;
    expect(reason.textContent).toBe(
      "No route exports the ledger as a whole; one trace can be copied in Runs, as Markdown or an unsigned in-toto statement.",
    );
    expect(button.getAttribute("title")).toBeNull();
    // And it does not call what it would write "proof": the seal is tamper-evident, and
    // a button offering proof would undo the caveat beside it.
    expect(button.textContent).not.toMatch(/proof/i);
  });

  it("says_what_a_row_is_in_exactly_one_line_beside_the_seal", async () => {
    // Since spec 048 phase 6 this is History's Decisions view, and History's header names
    // the surface; the view draws no title of its own, and its one line sits with the seal.
    const container = await show([row()]);
    expect(container.querySelector("h1, h2")).toBeNull();
    const line = container.querySelector('[data-testid="ledger-line"]')?.textContent ?? "";
    expect(line).toBe("One command or one agent turn, each row sealing the one before it.");
    // One sentence. A second one on a surface header is the rule the redesign states and
    // the shape the old surface had.
    expect(line.split(".").filter((part) => part.trim() !== "")).toHaveLength(1);
  });

  it("draws_six_columns_in_design_order_and_keeps_the_whole_clock_in_reach", async () => {
    const wide = await show([row()]);
    expect([...wide.querySelectorAll("thead th")].map((h) => h.textContent)).toEqual([
      "Who",
      "What they ran",
      "When",
      "Duration",
      "What happened",
      "Gate",
    ]);
    expect(cells(rows(wide)[0]!)).toHaveLength(6);
    // A row from another day draws a date rather than a bare clock, because `17:38` on a
    // row from last week is a wrong answer rather than a short one, and the whole stamp is
    // in reach either way.
    const clock = cells(rows(wide)[0]!)[WHEN]!;
    expect(clock.textContent).toBeTruthy();
    expect(clock.textContent).not.toMatch(/^\d{2}:\d{2}$/);
    expect(clock.getAttribute("title")).toContain("2026");
    // The column that carries a term rather than a word carries the sentence too.
    expect(wide.querySelector('[data-testid="ledger-stoppable-explanation"]')?.textContent)
      .toMatch(/held this before it ran/i);
    expect(cells(rows(wide)[0]!)[DURATION]!.textContent).toBe("12s");

    // **A narrow window used to drop `When`, and the second track list is gone with the
    // threshold that chose it.** `COLUMNS_NARROW` moved the stamp into the tooltip on
    // `What happened` in the same breath, on the argument that a column which survived by
    // becoming unreadable would be worse than one that moved. That argument is unchanged
    // and unreachable: it was selected by `window.innerWidth < 860` and the window config
    // refuses anything under 1280. The clock stays visible at every permitted width.
  });

  it("keeps_the_whole_of_a_command_in_reach_when_the_column_clips_it", async () => {
    // The column is fluid and the command is somebody else's text, so the cell is the one
    // place either can be recovered from. `Cell` writes the tooltip from the same string
    // it renders; this is the surface's half, the directory the run happened in, which
    // has no column of its own and is one of the three things the field searches.
    const container = await show([
      row({ intent: "git commit -m 'hold the scroll region across the reflow'" }),
    ]);
    const ran = cells(rows(container)[0]!)[RAN]!;
    expect(ran.textContent).toBe("git commit -m 'hold the scroll region across the reflow'");
    expect(ran.getAttribute("title")).toContain("git commit");
    expect(ran.getAttribute("title")).toContain("/Users/dev/proj");
  });

  it("says_its_own_copy_of_the_repo_rather_than_naming_the_git_feature", async () => {
    const container = await show([row({ worktree: "/Users/dev/proj/.tervin/wt/thread-1" })]);
    const ran = cells(rows(container)[0]!)[RAN]!;
    expect(ran.getAttribute("title")).toContain("its own copy of the repo");
    expect(container.textContent).not.toMatch(/worktree/i);
  });

  it("draws_a_row_it_cannot_type_safely_as_something_other_than_a_control", async () => {
    // An agent turn's intent can be a whole prompt, and a newline in it is not text a
    // shell holds; it is a Return, which would run whatever came before it. A row that
    // cannot be written without submitting something is not offered as one that can.
    const container = await show([
      row({ id: "typeable", intent: "git status", seq: 1 }),
      row({
        id: "not",
        intent: "Refactor the reflow path\nand keep the tests green",
        actor: { kind: "agent", runtime_id: "claude-code" },
        seq: 2,
      }),
    ]);
    const [first, second] = rows(container);
    // All of it, on its own lines: a cut one had only a tooltip for the rest.
    const drawn = cells(second!)[RAN]!;
    expect(drawn.textContent).toContain("Refactor the reflow path\nand keep the tests green");
    expect(drawn.className).toContain("whitespace-pre-wrap");
    expect(drawn.className).not.toContain("text-ellipsis");
    expect(first!.tagName).toBe("TR");
    expect(first!.tabIndex).toBe(0);
    // What the press writes, rather than what the control is.
    expect(cells(first!)[RAN]!.parentElement!.getAttribute("title")).toMatch(/No Return is sent with it; your shell's key bindings apply/);
    expect(second!.tagName).toBe("TR");
    expect(second!.hasAttribute("tabindex")).toBe(false);
    expect(cells(second!)[RAN]!.parentElement!.getAttribute("title")).toBeNull();
  });

  it("offers_the_thread_only_on_a_row_that_names_one", async () => {
    // A person's own command has no Thread and never will, so the absent control is the
    // honest answer rather than a disabled one. A greyed button would offer a route that
    // does not exist rather than one that is unavailable.
    const container = await show([
      row({ id: "mine", seq: 1 }),
      row({
        id: "agents",
        actor: { kind: "agent", runtime_id: "codex" },
        thread_id: "thr_7",
        seq: 2,
      }),
    ]);
    const [mine, agents] = rows(container);
    expect(mine!.querySelector('[data-testid="ledger-open-thread"]')).toBeNull();
    expect(agents!.querySelector('[data-testid="ledger-open-thread"]')).not.toBeNull();
  });

  it("crosses_to_the_thread_without_typing_the_command_the_row_would_fill", async () => {
    // The row itself fills its command at a prompt, and the crossing sits inside it. A
    // click that did both would type a command nobody asked for on the way to reading a
    // record, which is the picker rule broken by a stray bubble.
    const reveal = vi
      .spyOn(useWorkspace.getState(), "revealThread")
      .mockResolvedValue(true);
    const container = await show([
      row({
        id: "agents",
        actor: { kind: "agent", runtime_id: "codex" },
        intent: "git status",
        thread_id: "thr_7",
      }),
    ]);
    const before = useWorkspace.getState().surface;
    await act(async () => {
      fireEvent.click(
        rows(container)[0]!.querySelector('[data-testid="ledger-open-thread"]')!,
      );
    });
    expect(reveal).toHaveBeenCalledWith("thr_7", "Back to the Ledger");
    // The row's own action did not also fire: `fill` moves to the terminal surface, and
    // the surface is where it was.
    expect(useWorkspace.getState().surface).toBe(before);
  });

  it("says_a_thread_is_gone_rather_than_moving_to_an_empty_one", async () => {
    // Retention prunes agent history and `forgetThread` removes it outright, so a ledger
    // row outliving what it names is ordinary. Arriving at an empty timeline under that
    // Thread's name would be the window claiming to show something it has nothing for.
    vi.spyOn(useWorkspace.getState(), "revealThread").mockResolvedValue(false);
    const notices: string[] = [];
    vi.spyOn(useWorkspace.getState(), "pushNotice").mockImplementation((text: string) => {
      notices.push(text);
    });
    const container = await show([
      row({
        actor: { kind: "agent", runtime_id: "codex" },
        thread_id: "thr_gone",
      }),
    ]);
    await act(async () => {
      fireEvent.click(
        rows(container)[0]!.querySelector('[data-testid="ledger-open-thread"]')!,
      );
    });
    await waitFor(() => expect(notices).toHaveLength(1));
    expect(notices[0]).toMatch(/no longer in this workspace/);
  });

  it("the_thread_control_keeps_return_and_space_from_activating_its_row", async () => {
    const reveal = vi.spyOn(useWorkspace.getState(), "revealThread").mockResolvedValue(true);
    const notice = vi.spyOn(useWorkspace.getState(), "pushNotice");
    const container = await show([row({ thread_id: "thr_7" })]);
    const button = container.querySelector('[data-testid="ledger-open-thread"]')!;
    for (const key of ["Enter", " "]) fireEvent.keyDown(button, { key });
    expect(notice).not.toHaveBeenCalled();
    await act(async () => fireEvent.click(button));
    expect(reveal).toHaveBeenCalledExactlyOnceWith("thr_7", "Back to the Ledger");
    expect(notice).not.toHaveBeenCalled();
  });

  it("completed_outcome_pills_always_carry_words_and_never_claim_live_work", async () => {
    const outcomes: api.SealedRun["outcome"][] = ["ok", "failed", "interrupted", "unobserved", "refused"];
    const container = await show(outcomes.map((outcome) => row({ id: outcome, outcome })));
    for (const run of rows(container)) {
      const outcome = cells(run)[HAPPENED]!.querySelector('[data-slot="outcome"]')!;
      expect(outcome.textContent).toBeTruthy();
      expect(outcome.hasAttribute("data-live")).toBe(false);
    }
  });

});

describe("what the check names (spec 016 E9)", () => {
  it("an_intact_check_names_the_head_hash_and_says_the_tail_cannot_be_proven_present", async () => {
    vi.spyOn(api, "ledgerVerify").mockResolvedValue({
      result: "intact", checked: 3, head: { seq: 3, hash: "3f9a2c1" + "0".repeat(57) },
    });
    const container = await show([row()]);
    await act(async () => {
      fireEvent.click(container.querySelector('[data-testid="ledger-check"]')!);
    });
    const said = await waitFor(() => container.querySelector('[data-testid="ledger-intact"]')!.textContent);
    expect(said).toContain("row 3");
    expect(said).toContain("3f9a2c1");
    expect(said).toMatch(/cut from the end together with the ledger's record of its end could not be told/);
  });

  it("each_entry_draws_the_first_seven_of_its_hash", async () => {
    const container = await show([row({ id: "one", seq: 1, hash: "b7e01d4" + "f".repeat(57) })]);
    const seal = rows(container)[0]!.querySelector('[data-slot="seal"]')!;
    expect(seal.textContent).toBe("b7e01d4");
    expect(seal.getAttribute("title")).toContain("b7e01d4" + "f".repeat(57));
  });
});
