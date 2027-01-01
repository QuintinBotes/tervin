/**
 * @vitest-environment jsdom
 *
 * Board, SCF (spec 042 US1): SCF's rows drawn as SCF's, under the line naming the server, and
 * never as Tasks. The host's reads are mocked here; `crates/tervin-app/tests/forge_read.rs`
 * holds what the host does with a real spawn.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { useExtras } from "../../lib/extras";
import { useWorkspace } from "../../lib/store";
import { BoardSurface } from "./BoardSurface";
import { ScfView } from "./ScfView";
import { ScfResult } from "./ScfResult";
import { ScfRunner } from "./ScfRunner";
import { StartScf } from "./StartScf";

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
  useExtras.setState({ now: null });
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
    decider_unsaid: false,
    votes: [],
    votes_unread: null,
    held: true,
    actions: ["approve", "reject"],
    digest: "digest-1",
    ...over,
  };
}

const switched = (on: boolean) =>
  useExtras.setState({ now: { project: "/p", readable: true, screens: [], services: [{ id: "service:scf", on }] } });

beforeEach(() => switched(true));

const HELD: api.ScfDeciding = { server: "https://scf.test", held: true, digest: "server-1" };

async function openGate(press = true) {
  vi.spyOn(api, "scfDecidingHeld").mockResolvedValue(HELD);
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

  it("what_scf_does_not_say_is_said_to_be_unsaid_and_never_guessed", async () => {
    const read = vi.spyOn(api, "scfApproval");
    const vote = { decision: "approve", approver_user_id: "u-1", created_at: "2027-01-01T09:00:00Z", note: "Reads right" };
    read.mockResolvedValue(approval({
      context: { revision: "abc" },
      votes: [{ ...vote, counted: true }, { ...vote, decision: "reject", counted: false }, { ...vote, approver_user_id: "u-3" }],
    }));
    await openGate();
    const rows = within(await screen.findByTestId("scf-votes")).getAllByRole("listitem").map((row) => row.textContent);
    expect(rows).toEqual([
      "approve by u-1, 2027-01-01T09:00:00Z Counted.Reads right",
      "reject by u-1, 2027-01-01T09:00:00Z Not counted: SCF refused this vote because the approval was decided first.Reads right",
      "approve by u-3, 2027-01-01T09:00:00Z This SCF does not say whether it counted.Reads right",
    ]);
    expect(screen.queryByText(/^This SCF cannot refuse an answer/)).toBeNull();
    expect(screen.queryByText(/^This SCF does not say whether you may answer/)).toBeNull();
    cleanup();

    read.mockResolvedValue(approval({ decider_unsaid: true, votes_unread: "SCF answered HTTP 500." }));
    await openGate();
    expect((await screen.findByTestId("scf-votes")).textContent).toContain("Tervin could not read the votes, so it cannot say who voted: SCF answered HTTP 500.");
    expect(screen.queryByText("SCF has no vote on this yet.")).toBeNull();
    expect(screen.getByText(/^This SCF does not say whether you may answer/)).toBeTruthy();
    expect(screen.getByText(/^This SCF cannot refuse an answer/)).toBeTruthy();
    expect(answers()).toEqual(["Approve in SCF", "Reject in SCF"]);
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

  it("an_approval_closed_before_its_answer_still_says_what_came_of_it", async () => {
    vi.spyOn(api, "scfApproval").mockResolvedValue(approval({}));
    let answer: (sent: api.ScfSent) => void = () => {};
    vi.spyOn(api, "scfDecide").mockReturnValue(new Promise((done) => { answer = done; }));
    const notice = vi.fn();
    const before = useWorkspace.getState().pushNotice;
    useWorkspace.setState({ pushNotice: notice });
    await openGate();
    fireEvent.click(await screen.findByRole("button", { name: "Approve in SCF" }));
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await act(async () => answer({ state: "recorded", words: "Approved in SCF." }));
    expect(notice).toHaveBeenCalledWith("SCF approval ap-1: Approved in SCF.");
    useWorkspace.setState({ pushNotice: before });
  });

  it("a_press_the_host_did_not_answer_is_quoted_and_leaves_nothing_to_press_again", async () => {
    vi.spyOn(api, "scfApproval").mockResolvedValue(approval({}));
    vi.spyOn(api, "scfDecide").mockRejectedValue("the host went away");
    const view = (await openGate(), screen.getByTestId("scf-approval"));
    fireEvent.click(await screen.findByRole("button", { name: "Approve in SCF" }));
    expect((await within(view).findByRole("alert")).textContent).toBe("the host went away");
    expect(view.querySelector('[data-state="not_sent"]')).toBeNull();
    expect(answers()).toEqual([]);
    expect(screen.getByRole("button", { name: "Read it again" })).toBeTruthy();
  });

  it("a_read_that_lands_after_the_tab_changed_is_not_drawn_under_the_other", async () => {
    let land: (read: api.ScfRead) => void = () => {};
    vi.spyOn(api, "scfDecidingHeld").mockResolvedValue(HELD);
    vi.spyOn(api, "scfRead").mockReturnValue(new Promise((done) => { land = done; }));
    render(<ScfView />);
    fireEvent.click(screen.getByTestId("scf-read"));
    fireEvent.click(screen.getByRole("tab", { name: "Approvals" }));
    await act(async () => land(answer("board", [{ id: "task-1", key: "SCF-1", status: "READY", title: "One" }])));
    expect(screen.queryByTestId("scf-row")).toBeNull();
    expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
  });

  it("the_deciding_token_leaves_the_window_once_and_the_field_is_emptied", async () => {
    vi.spyOn(api, "scfDecidingHeld").mockResolvedValue({ ...HELD, held: false });
    const hold = vi.spyOn(api, "scfDecidingHold").mockResolvedValue(HELD);
    vi.spyOn(api, "scfDecidingForget").mockResolvedValue({ ...HELD, held: false });
    const view = render(<ScfView />);
    fireEvent.click(screen.getByRole("tab", { name: "Approvals" }));
    const field = (await screen.findByLabelText("Deciding token for https://scf.test")) as HTMLInputElement;
    expect(field.type).toBe("password");
    fireEvent.change(field, { target: { value: "scfpat_pasted" } });
    fireEvent.click(screen.getByRole("button", { name: "Hold until Tervin closes" }));
    expect(field.value).toBe("");
    await screen.findByText("Tervin holds a deciding token for https://scf.test until it closes.");
    expect(hold.mock.calls).toEqual([["scfpat_pasted", "server-1"]]);
    expect(view.container.innerHTML).not.toContain("scfpat_pasted");
    fireEvent.click(screen.getByRole("button", { name: "Forget it" }));
    expect(await screen.findByLabelText("Deciding token for https://scf.test")).toBeTruthy();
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

  const card = (scf: api.ScfLink | null = null): api.TaskCard => ({
    task: {
      id: "tk-1", project_root: "/tmp/p", key: "TERVIN-1", spec_id: null, title: "Port the gate",
      body: "Every call goes through it.", role_id: null, status: "ready_for_agent", thread_id: null,
      branch: null, worktree: null, isolation: "worktree", port: null, archived_at: null, execution_mode: "single_agent",
      created_at: "2026-09-02T00:00:00Z", updated_at: "2026-09-02T00:00:00Z",
    },
    criteria: [],
    scf,
  });
  const SHEET: api.ScfStartSheet = {
    server: "https://scf.test",
    link: null,
    digest: "digest-2",
    body: {
      objective: "Port the gate", description: "Every call goes through it.",
      acceptance_criteria: [{ id: "AC-1", text: "It ports all of it" }], repo_targets: [{ repo: "acme/widgets" }],
    },
  };

  it("start_in_scf_shows_all_that_is_sent_and_sends_it_once_for_the_scf_task_picked", async () => {
    vi.spyOn(api, "scfStartSheet").mockResolvedValue(SHEET);
    vi.spyOn(api, "scfRead").mockResolvedValue(answer("board", [{ id: "scf-task-9", key: "SCF-9", status: "READY", title: "Nine" }]));
    const start = vi.spyOn(api, "scfStart").mockResolvedValue({ state: "recorded", words: "SCF accepted this as run r-1." });
    render(<StartScf card={card()} onClose={() => {}} />);
    const body = await screen.findByTestId("scf-start-body");
    for (const words of ["https://scf.test", "acme/widgets", "Port the gate", "Every call goes through it.", "AC-1 It ports all of it"]) {
      expect(body.textContent).toContain(words);
    }
    expect(screen.getByText(/Name none, and SCF makes one from this text/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Read SCF's board" }));
    fireEvent.click(await screen.findByRole("button", { name: "SCF-9 · READY · Nine" }));
    const press = screen.getByRole("button", { name: "Send and start in SCF" });
    act(() => { press.click(); press.click(); });
    await waitFor(() => expect(screen.getByTestId("scf-started").textContent).toBe("SCF accepted this as run r-1."));
    expect(start.mock.calls).toEqual([["tk-1", "scf-task-9", "digest-2"]]);
    expect(screen.queryByRole("button", { name: "Send and start in SCF" })).toBeNull();
  });

  it("a_start_names_no_scf_task_until_one_is_known_and_then_the_same_one_again", async () => {
    const read = vi.spyOn(api, "scfStartSheet");
    const start = vi.spyOn(api, "scfStart").mockResolvedValue({ state: "recorded", words: "SCF accepted this as run r-1." });
    const link: api.ScfLink = { server: "https://scf.test", scf_task_id: "scf-task-9", run_id: "r-1", workflow_run_id: null, at: "2026-12-24T09:00:00Z", unseen_at: null };
    // Never started, started on this server, and started on another one.
    for (const before of [null, link, { ...link, server: "https://other.test" }]) {
      // The card was read before the other window's start: the sheet says it, and the card does not.
      read.mockResolvedValue({ ...SHEET, link: before });
      render(<StartScf card={card()} onClose={() => {}} />);
      const press = await screen.findByRole("button", { name: "Send and start in SCF" });
      expect(screen.queryByTestId("scf-start-before") !== null).toBe(before !== null);
      fireEvent.click(press);
      await screen.findByTestId("scf-started");
      cleanup();
    }
    expect(start.mock.calls).toEqual([
      ["tk-1", null, "digest-2"],
      ["tk-1", "scf-task-9", "digest-2"],
      ["tk-1", null, "digest-2"],
    ]);
  });

  it("a_card_says_the_run_is_scfs_and_an_unseen_start_is_not_a_run", async () => {
    const link: api.ScfLink = { server: "https://scf.test", scf_task_id: "s", run_id: "r-1", workflow_run_id: null, at: "2026-12-24T09:00:00Z", unseen_at: null };
    vi.spyOn(api, "specList").mockResolvedValue([]);
    vi.spyOn(api, "scfSettingsGet").mockResolvedValue({ url: "https://scf.test", token_env: "SCF_TOKEN" });
    const list = vi.spyOn(api, "taskList").mockResolvedValue([card(link)]);
    const follow = vi.spyOn(api, "scfFollow").mockResolvedValue({} as never);
    render(<BoardSurface />);
    const line = await screen.findByTestId("board-card-scf");
    expect(line.textContent).toContain("SCF run r-1 on https://scf.test, asked for");
    expect(line.textContent).toContain("SCF's, not this Task's state.");
    await screen.findByRole("tab", { name: "SCF" });
    fireEvent.click(screen.getByRole("button", { name: "Task actions" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Follow its SCF run" }));
    await waitFor(() => expect(follow).toHaveBeenCalledWith("r-1"));
    fireEvent.click(screen.getByRole("button", { name: "Task actions" }));
    vi.spyOn(api, "scfStartSheet").mockRejectedValue("no remote");
    fireEvent.click(await screen.findByRole("menuitem", { name: "Start in SCF" }));
    expect((await screen.findByTestId("scf-start-before")).textContent).toContain("SCF was already asked for a run");
    expect((await screen.findByRole("alert")).textContent).toContain("no remote");
    cleanup();
    list.mockResolvedValue([card({ ...link, run_id: null, unseen_at: "2026-12-24T10:00:00Z" })]);
    render(<BoardSurface />);
    expect((await screen.findByTestId("board-card-scf")).textContent).toContain("its answer was not seen");
  });

  it("a_start_sheet_goes_with_the_project_it_was_opened_in", async () => {
    vi.spyOn(api, "specList").mockResolvedValue([]);
    vi.spyOn(api, "scfSettingsGet").mockResolvedValue({ url: "https://scf.test", token_env: "SCF_TOKEN" });
    vi.spyOn(api, "taskList").mockResolvedValue([card()]);
    vi.spyOn(api, "scfStartSheet").mockResolvedValue(SHEET);
    render(<BoardSurface />);
    await screen.findByRole("tab", { name: "SCF" });
    fireEvent.click(await screen.findByRole("button", { name: "Task actions" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: "Start in SCF" }));
    await screen.findByTestId("scf-start-body");
    act(() => useWorkspace.setState((s) => ({ projectSwitches: s.projectSwitches + 1 })));
    await screen.findByRole("button", { name: "Task actions" });
    expect(screen.queryByTestId("scf-start-body")).toBeNull();
  });

  it("the_scf_view_is_not_offered_until_a_server_is_named", async () => {
    vi.spyOn(api, "taskList").mockResolvedValue([card()]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    const asked = vi.spyOn(api, "scfSettingsGet").mockResolvedValue({ url: null, token_env: null });
    render(<BoardSurface />);
    await waitFor(() => expect(asked).toHaveBeenCalled());
    expect(screen.queryByRole("tab", { name: "SCF" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Task actions" }));
    await screen.findByRole("menuitem", { name: "Duplicate" });
    expect(screen.queryByRole("menuitem", { name: "Start in SCF" })).toBeNull();
  });

  it("the_scf_view_goes_when_scf_is_off_for_the_project_and_the_board_falls_back_to_its_tasks", async () => {
    const link: api.ScfLink = { server: "https://scf.test", scf_task_id: "s", run_id: "r-1", workflow_run_id: null, at: "2026-12-24T09:00:00Z", unseen_at: null };
    vi.spyOn(api, "taskList").mockResolvedValue([card(link)]);
    vi.spyOn(api, "specList").mockResolvedValue([]);
    vi.spyOn(api, "scfSettingsGet").mockResolvedValue({ url: "https://scf.test", token_env: "SCF_TOKEN" });
    const read = vi.spyOn(api, "scfRead");
    useWorkspace.setState({ boardView: "scf" });
    render(<BoardSurface />);
    await screen.findByRole("tab", { name: "SCF" });
    const before = read.mock.calls.length;

    // Nothing of it is drawn on no answer either.
    act(() => useExtras.setState({ now: null }));
    expect(screen.queryByRole("tab", { name: "SCF" })).toBeNull();
    act(() => switched(true));
    await screen.findByRole("tab", { name: "SCF" });
    act(() => switched(false));
    expect(screen.queryByRole("tab", { name: "SCF" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Task actions" }));
    await screen.findByRole("menuitem", { name: "Duplicate" });
    for (const name of ["Start in SCF", "Follow its SCF run"]) expect(screen.queryByRole("menuitem", { name })).toBeNull();
    expect(read.mock.calls.length).toBe(before);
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

  // ------------------------------------------------------------------ the local runner (#328)

  const RUNNER: api.ScfRunnerState = {
    server: "https://scf.test", registered: { id: "rn-1", observed_by: "runner:rn-1", at: "2026-12-24T09:00:00Z" },
    holding: null, digest: "server-1",
  };
  const LEASE: api.ScfLease = {
    server: "https://scf.test", run_id: "r-7", repo: "acme/widgets", base_branch: "main", base_commit: "a".repeat(40),
    branch: "scf/r-7", at: "2026-12-24T09:00:00Z", state: "held", words: "Leased from SCF.",
  };
  const RESULT: api.ScfResultSheet = {
    server: "https://scf.test", run_id: "r-7", repo: "acme/widgets", branch: "scf/r-7", base: "a".repeat(40),
    head: "b".repeat(40), files: [],
    commits: [
      { id: "b".repeat(40), author: "A <a@localhost>", committer: "A <a@localhost>", message: "Take the key out", files: [] },
      { id: "c".repeat(40), author: "A <a@localhost>", committer: "B <b@localhost>", message: "Retry", files: [
        { path: "key.txt", old_path: null, kind: "added", binary: true, hunks: [], added_lines: 0, removed_lines: 0, raw_header: [] },
      ] },
    ], uncommitted: [], blocked: null, digest: "digest-7",
    body: { status: "succeeded", summary: "2 commits made with Tervin.", attestation: { tool_calls: ["Bash", "Edit"], isolation: "git worktree" } },
  };

  it("tervin_registers_only_on_a_press_and_offers_no_run_before_it", async () => {
    const state = vi.spyOn(api, "scfRunnerState").mockResolvedValue({ ...RUNNER, registered: null });
    const register = vi.spyOn(api, "scfRunnerRegister").mockResolvedValue({ state: "recorded", words: "SCF registered this runner as rn-1." });
    render(<ScfRunner />);
    const press = await screen.findByRole("button", { name: "Register with https://scf.test" });
    expect(screen.queryByRole("button", { name: "Look at this run" })).toBeNull();
    expect(register).not.toHaveBeenCalled();
    state.mockResolvedValue(RUNNER);
    act(() => { press.click(); press.click(); });
    expect(await screen.findByRole("button", { name: "Look at this run" })).toBeTruthy();
    expect(register.mock.calls).toEqual([["server-1"]]);
    expect(screen.getByRole("status").textContent).toBe("SCF registered this runner as rn-1.");
  });

  it("a_runner_is_removed_on_a_second_press_that_says_what_it_can_end", async () => {
    vi.spyOn(api, "scfRunnerState").mockResolvedValue(RUNNER);
    const list = vi.spyOn(api, "scfRunnerList").mockResolvedValue({
      server: "https://scf.test", digest: "list-1",
      runners: ["rn-1", "rn-2", "rn-3"].map((id) => ({ id, name: "Tervin", observed_by: `external-runner:${id}`, here: id === "rn-1" })),
    });
    const remove = vi.spyOn(api, "scfRunnerRemove").mockResolvedValue({ state: "recorded", words: "SCF removed runner rn-2." });
    render(<ScfRunner />);
    await screen.findByLabelText("Id of the SCF run to take");
    expect(list).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "List my runners in SCF" }));
    const rows = () => within(screen.getByTestId("scf-runners")).getAllByRole("listitem").map((row) => row.textContent);
    await waitFor(() => expect(rows()).toEqual(["Tervinrn-1This Tervin'sRemove", "Tervinrn-2Remove", "Tervinrn-3Remove"]));
    fireEvent.click(screen.getByRole("button", { name: "Remove Tervin rn-2" }));
    expect(screen.getByText(/SCF ends that run as failed/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
    expect(remove).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Remove Tervin rn-2" }));
    const press = screen.getByRole("button", { name: "Remove it from SCF" });
    act(() => { press.click(); press.click(); });
    await waitFor(() => expect(rows()).toEqual(["Tervinrn-1This Tervin'sRemove", "Tervinrn-3Remove"]));
    expect(remove.mock.calls).toEqual([["rn-2", "list-1"]]);
    // One SCF did not say is gone leaves no list that could be out of date.
    remove.mockResolvedValue({ state: "unseen", words: "Sent, and SCF's answer was not seen." });
    fireEvent.click(screen.getByRole("button", { name: "Remove Tervin rn-3" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove it from SCF" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("was not seen"));
    expect(screen.queryByTestId("scf-runners")).toBeNull();
  });

  it("a_run_is_leased_only_after_it_was_shown_and_once", async () => {
    vi.spyOn(api, "scfRunnerState").mockResolvedValue(RUNNER);
    let answer = (_: api.ScfLeaseSheet) => {};
    const of = (run_id: string): api.ScfLeaseSheet => ({
      server: "https://scf.test", run_id, title: "Retry the charge", repo: "acme/widgets", status: "pending", summary: null, digest: `digest-${run_id}`,
    });
    const look = vi.spyOn(api, "scfLeaseLook").mockImplementation(async (id) => of(id));
    const take = vi.spyOn(api, "scfLeaseTake").mockResolvedValue({
      sent: { state: "recorded", words: "SCF leased this run to Tervin as TERVIN-9." }, task_id: "tk-9", task_key: "TERVIN-9",
    });
    render(<ScfRunner />);
    const field = await screen.findByLabelText("Id of the SCF run to take");
    fireEvent.change(field, { target: { value: " r-7 " } });
    expect(screen.queryByRole("button", { name: "Lease it and file a Task" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Look at this run" }));
    const sheet = await screen.findByTestId("scf-lease-sheet");
    for (const words of ["acme/widgets", "Retry the charge", "SCF leases a run once", "r-7"]) expect(sheet.textContent).toContain(words);
    // Another id typed is another run, which nobody has been shown.
    fireEvent.change(field, { target: { value: "r-8" } });
    expect(screen.queryByTestId("scf-lease-sheet")).toBeNull();
    // An answer about the first, come after the field names another, is not offered.
    look.mockReturnValueOnce(new Promise((done) => { answer = done; }));
    fireEvent.change(field, { target: { value: "r-7" } });
    fireEvent.click(screen.getByRole("button", { name: "Look at this run" }));
    fireEvent.change(field, { target: { value: "r-8" } });
    await act(async () => answer(of("r-7")));
    expect(screen.queryByRole("button", { name: "Lease it and file a Task" })).toBeNull();
    fireEvent.click(await screen.findByRole("button", { name: "Look at this run" }));
    const press = await screen.findByRole("button", { name: "Lease it and file a Task" });
    act(() => { press.click(); press.click(); });
    await waitFor(() => expect(screen.getByRole("status").textContent).toContain("TERVIN-9"));
    expect(take.mock.calls).toEqual([["r-8", "digest-r-8"]]);
    expect(screen.queryByRole("button", { name: "Lease it and file a Task" })).toBeNull();
  });

  it("the_result_sheet_shows_what_is_claimed_and_sends_it_once", async () => {
    vi.spyOn(api, "scfResultSheet").mockResolvedValue(RESULT);
    const send = vi.spyOn(api, "scfResultSend").mockResolvedValue({ state: "recorded", words: "Sent to SCF." });
    render(<ScfResult card={{ ...card(), lease: LEASE }} onClose={() => {}} />);
    const sheet = await screen.findByTestId("scf-result-sheet");
    for (const words of ["2 since aaaaaaaaaaaa, sent as scf/r-7", "Bash, Edit", "git worktree", "Not observed, so not claimed"]) {
      expect(sheet.textContent).toContain(words);
    }
    // What a later commit took away goes too, so it is on the sheet.
    const commits = screen.getByTestId("scf-result-commits").textContent;
    for (const words of ["Take the key out", "cccccccccccc by A <a@localhost>, committed by B <b@localhost>", "key.txt"]) {
      expect(commits).toContain(words);
    }
    const press = screen.getByRole("button", { name: "Send to SCF" });
    act(() => { press.click(); press.click(); });
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Sent to SCF."));
    expect(send.mock.calls).toEqual([["tk-1", "digest-7"]]);
    expect(screen.queryByRole("button", { name: "Send to SCF" })).toBeNull();
    expect(document.body.textContent).not.toMatch(/delivered/);
  });

  it("uncommitted_files_are_named_and_there_is_no_send", async () => {
    vi.spyOn(api, "scfResultSheet").mockResolvedValue({ ...RESULT, uncommitted: ["left.txt"], blocked: "These files are not committed." });
    render(<ScfResult card={{ ...card(), lease: LEASE }} onClose={() => {}} />);
    expect((await screen.findByTestId("scf-result-blocked")).textContent).toContain("left.txt");
    expect(screen.queryByRole("button", { name: "Send to SCF" })).toBeNull();
    expect(screen.getByRole("button", { name: "Give it back" })).toBeTruthy();
  });

  it("a_lost_lease_is_said_on_its_card_and_leaves_only_ask", async () => {
    vi.spyOn(api, "specList").mockResolvedValue([]);
    vi.spyOn(api, "scfSettingsGet").mockResolvedValue({ url: "https://scf.test", token_env: "SCF_TOKEN" });
    const words = "Lease lost. Tervin closed while it held it. The work is still in the Task's worktree.";
    vi.spyOn(api, "taskList").mockResolvedValue([{ ...card(), lease: { ...LEASE, state: "lost", words } }]);
    const sheet = vi.spyOn(api, "scfResultSheet");
    render(<BoardSurface />);
    expect((await screen.findByTestId("board-card-scf")).textContent).toBe(`SCF run r-7: ${words}`);
    await screen.findByRole("tab", { name: "SCF" });
    fireEvent.click(screen.getByRole("button", { name: "Task actions" }));
    const row = await screen.findByRole("menuitem", { name: "SCF run and result" });
    expect(screen.queryByRole("menuitem", { name: "Start in SCF" })).toBeNull();
    fireEvent.click(row);
    expect(await screen.findByRole("button", { name: "Ask SCF" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Give it back" })).toBeNull();
    expect(sheet).not.toHaveBeenCalled();
  });
});
