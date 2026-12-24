/**
 * @vitest-environment jsdom
 *
 * Board, SCF (spec 042 US1): SCF's rows drawn as SCF's, under the line naming the server, and
 * never as Tasks. The host's reads are mocked here; `crates/tervin-app/tests/forge_read.rs`
 * holds what the host does with a real spawn.
 */

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { useWorkspace } from "../../lib/store";
import { BoardSurface } from "./BoardSurface";
import { ScfView } from "./ScfView";

function answer(kind: api.ScfCommand, rows: Array<Record<string, unknown>>): api.ScfRead {
  return {
    cli: "forge-cli",
    kind,
    observed_by: "https://scf.test",
    recorded_at: "2026-12-17T09:41:00+00:00",
    rows,
  };
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  useWorkspace.setState({ boardView: "tasks" });
});

async function readAs(kind: api.ScfCommand, rows: Array<Record<string, unknown>>) {
  vi.spyOn(api, "scfRead").mockResolvedValue(answer(kind, rows));
  const view = render(<ScfView />);
  if (kind !== "board") fireEvent.click(screen.getByRole("tab", { name: new RegExp(kind === "runs" ? "Run" : kind, "i") }));
  fireEvent.click(screen.getByTestId("scf-read"));
  await waitFor(() => expect(screen.getByTestId("scf-provenance")).toBeTruthy());
  return view;
}

function approval(over: Partial<api.ScfApproval>): api.ScfApproval {
  return {
    id: "ap-1",
    server: "https://scf.test",
    read_at: "2026-12-17T09:41:00Z",
    approval: { gate_type: "pr", status: "pending" },
    context: {},
    cannot_decide: null,
    held: true,
    actions: ["approve", "reject"],
    digest: "digest-1",
    ...over,
  };
}

async function openGate(press = true) {
  vi.spyOn(api, "scfDecidingHeld").mockResolvedValue(true);
  await readAs("approvals", [{ id: "ap-1", gate_type: "pr", status: "pending" }]);
  if (press) fireEvent.click(screen.getByRole("button", { name: "Open" }));
}

const answers = () => screen.queryAllByRole("button", { name: /in SCF$/ }).map((button) => button.textContent);

describe("Board, SCF", () => {
  it("every_scf_row_says_observed_and_names_the_server", async () => {
    await readAs("board", [
      { key: "SCF-1", status: "READY", title: "One" },
      { key: "SCF-2", status: "DONE", title: "Two" },
    ]);
    expect(screen.getByTestId("scf-provenance").textContent).toBe(
      "From SCF at https://scf.test, read 2026-12-17T09:41:00+00:00, through forge-cli. Observed, not Tervin's.",
    );
    const rows = screen.getAllByTestId("scf-row");
    expect(rows).toHaveLength(2);
    for (const row of rows) expect(within(row).getByText("Observed")).toBeTruthy();
    expect(rows[0]!.textContent).toContain("SCF-1");
  });

  it("a_row_with_unknown_fields_has_a_raw_disclosure", async () => {
    await readAs("board", [
      { key: "SCF-1", status: "READY", title: "Known" },
      { key: "SCF-2", status: "READY", title: "More", lane: { deep: true } },
    ]);
    const [plain, extra] = screen.getAllByTestId("scf-row");
    expect(within(plain!).queryByTestId("scf-raw")).toBeNull();
    expect(within(extra!).getByTestId("scf-raw").textContent).toContain('"deep": true');
  });

  it("an_approval_is_read_only_when_it_is_opened_and_draws_what_scf_says_must_be_shown", async () => {
    const opened = vi.spyOn(api, "scfApproval").mockResolvedValue(
      approval({
        context: {
          goal: "Merge the port",
          requirements: [{ section: "Acceptance criteria", text: "It ports <b>all</b>" }],
          diff: { files: [{ path: "src/gate.rs" }], additions: 7 },
          risk_flags: [{ severity: "warning", message: "Touches auth" }],
          precedents: [{ decision: "reject", reason: "Too wide" }],
          run_held: "No runner is connected.",
          held_somewhere_new: "kept",
        },
      }),
    );
    await openGate(false);
    expect(screen.queryByRole("button", { name: /in SCF$/ })).toBeNull();
    expect(opened).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    const gate = await screen.findByTestId("scf-approval");
    await within(gate).findByText("Merge the port");
    expect(opened).toHaveBeenCalledTimes(1);
    for (const words of [
      "It ports <b>all</b>", "src/gate.rs", "Touches auth", "Too wide",
      "SCF says no agent could run even once this is approved: No runner is connected.",
      "This gate is SCF's, not Tervin's.", '"held_somewhere_new": "kept"',
    ]) expect(gate.textContent).toContain(words);
    expect(answers()).toEqual(["Approve in SCF", "Reject in SCF"]);
  });

  it("without_details_there_is_no_approve_and_scfs_sentence_is_drawn", async () => {
    vi.spyOn(api, "scfApproval").mockResolvedValue(
      approval({ actions: ["reject"], context: { details_missing: "SCF kept no change for this gate." } }),
    );
    await openGate();
    expect((await screen.findByTestId("scf-details-missing")).textContent).toContain("SCF kept no change for this gate.");
    expect(answers()).toEqual(["Reject in SCF"]);
  });

  it("what_scf_would_refuse_and_what_no_token_can_answer_say_so_and_offer_nothing", async () => {
    const read = vi.spyOn(api, "scfApproval");
    read.mockResolvedValue(approval({ actions: [], cannot_decide: "You asked for this one." }));
    await openGate();
    expect(await screen.findByText("SCF would not take your answer: You asked for this one.")).toBeTruthy();
    expect(answers()).toEqual([]);
    cleanup();
    read.mockResolvedValue(approval({ actions: [], held: false }));
    await openGate();
    expect(await screen.findByText(/^Read only\. Hold a deciding token/)).toBeTruthy();
    expect(answers()).toEqual([]);
  });

  it("two_presses_send_one_answer_with_the_note_and_the_digest_that_was_shown", async () => {
    const read = vi.spyOn(api, "scfApproval").mockResolvedValue(approval({}));
    let answer: (sent: api.ScfSent) => void = () => {};
    const decide = vi.spyOn(api, "scfDecide").mockReturnValue(new Promise((done) => { answer = done; }));
    await openGate();
    const approve = await screen.findByRole("button", { name: "Approve in SCF" });
    fireEvent.change(screen.getByLabelText(/^Note/), { target: { value: "Reads right" } });
    act(() => { approve.click(); approve.click(); });
    expect(decide.mock.calls).toEqual([["ap-1", "approve", "Reads right", "digest-1"]]);
    expect(screen.getByRole("button", { name: "Sending to SCF…" }).hasAttribute("disabled")).toBe(true);
    await act(async () => answer({ state: "unseen", words: "Sent, and SCF's answer was not seen. SCF may have recorded it." }));
    // Neither approved nor failed, nothing left to press, and nothing asked again by itself.
    const sent = screen.getByTestId("scf-sent");
    expect(sent.textContent).toBe("Sent, and SCF's answer was not seen. SCF may have recorded it.");
    expect(answers()).toEqual([]);
    expect(read).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Read it again" }));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  });

  it("the_deciding_token_leaves_the_window_once_and_the_field_is_emptied", async () => {
    vi.spyOn(api, "scfDecidingHeld").mockResolvedValue(false);
    const hold = vi.spyOn(api, "scfDecidingHold").mockResolvedValue(true);
    vi.spyOn(api, "scfDecidingForget").mockResolvedValue(false);
    const view = render(<ScfView />);
    fireEvent.click(screen.getByRole("tab", { name: "Approvals" }));
    const field = (await screen.findByLabelText("Deciding token")) as HTMLInputElement;
    expect(field.type).toBe("password");
    fireEvent.change(field, { target: { value: "scfpat_pasted" } });
    fireEvent.click(screen.getByRole("button", { name: "Hold until Tervin closes" }));
    expect(field.value).toBe("");
    await screen.findByText("Tervin holds a deciding token for this server until it closes.");
    expect(hold.mock.calls).toEqual([["scfpat_pasted"]]);
    expect(view.container.innerHTML).not.toContain("scfpat_pasted");
    fireEvent.click(screen.getByRole("button", { name: "Forget it" }));
    expect(await screen.findByLabelText("Deciding token")).toBeTruthy();
  });

  it("a_refused_schema_is_quoted", async () => {
    vi.spyOn(api, "scfRead").mockRejectedValue("forge-cli answered in a format Tervin does not read: scf.cli/v9");
    render(<ScfView />);
    fireEvent.click(screen.getByTestId("scf-read"));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "forge-cli answered in a format Tervin does not read: scf.cli/v9",
      ),
    );
    expect(screen.queryByTestId("scf-row")).toBeNull();
  });

  it("starting_a_run_is_named_as_absent_and_no_control_is_dimmed", () => {
    render(<ScfView />);
    const deferred = screen.getByTestId("scf-deferred");
    expect(deferred.textContent).toContain("Starting an SCF run from a Task waits for SCF's API.");
    expect(within(deferred).queryByRole("button")).toBeNull();
    for (const button of screen.getAllByRole("button")) expect(button.hasAttribute("disabled")).toBe(false);
  });

  it("a_run_is_asked_for_by_id_and_there_is_no_list_of_runs", async () => {
    render(<ScfView />);
    fireEvent.click(screen.getByRole("tab", { name: "Run" }));
    expect(screen.getByText("forge-cli has no command that lists runs. Give a run's id.")).toBeTruthy();
    expect(screen.getByTestId("scf-argument")).toBeTruthy();
  });

  it("no_scf_row_is_drawn_in_a_task_column", async () => {
    vi.spyOn(api, "taskList").mockResolvedValue([]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    vi.spyOn(api, "scfSettingsGet").mockResolvedValue({ url: "https://scf.test", token_env: "SCF_TOKEN" });
    vi.spyOn(api, "scfRead").mockResolvedValue(answer("board", [{ key: "SCF-9", status: "READY", title: "Nine" }]));
    const view = render(<BoardSurface />);
    fireEvent.mouseDown(await screen.findByRole("tab", { name: "SCF" }));
    fireEvent.click(screen.getByRole("tab", { name: "SCF" }));
    await waitFor(() => expect(useWorkspace.getState().boardView).toBe("scf"));
    fireEvent.click(await screen.findByTestId("scf-read"));
    await waitFor(() => expect(screen.getByTestId("scf-row")).toBeTruthy());
    expect(view.container.querySelector('[data-testid^="board-card-"]')).toBeNull();
    expect(view.container.textContent).toContain("SCF-9");
  });

  it("the_scf_view_is_not_offered_until_a_server_is_named", async () => {
    vi.spyOn(api, "taskList").mockResolvedValue([]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const asked = vi.spyOn(api, "scfSettingsGet").mockResolvedValue({ url: null, token_env: null });
    render(<BoardSurface />);
    await waitFor(() => expect(asked).toHaveBeenCalled());
    expect(screen.queryByRole("tab", { name: "SCF" })).toBeNull();
  });

  it("follow_takes_the_run_that_was_read_and_not_what_the_field_says_now", async () => {
    vi.spyOn(api, "scfRead").mockResolvedValue(answer("runs", [{ id: "r-1", status: "running" }]));
    const follow = vi.spyOn(api, "scfFollow").mockResolvedValue({} as never);
    render(<ScfView />);
    fireEvent.click(screen.getByRole("tab", { name: "Run" }));
    fireEvent.change(screen.getByTestId("scf-argument"), { target: { value: "r-1" } });
    fireEvent.click(screen.getByTestId("scf-read"));
    await waitFor(() => expect(screen.getByTestId("scf-provenance")).toBeTruthy());
    fireEvent.change(screen.getByTestId("scf-argument"), { target: { value: "r-2" } });
    fireEvent.click(screen.getByTestId("scf-follow"));
    await waitFor(() => expect(follow).toHaveBeenCalledWith("r-1"));
  });
});
