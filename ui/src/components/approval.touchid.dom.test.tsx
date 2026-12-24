/**
 * @vitest-environment jsdom
 *
 * The approval sheet when a decision was not put through.
 *
 * Slice 18.4b. With "Require a fingerprint" on, pressing Approve on a High or Critical
 * request can end in neither an approval nor a denial: `commands::resolve_request` asks
 * the sensor first, and a prompt that is cancelled — or a Mac that cannot put one up —
 * refuses the resolution. Nothing runs, no audit row is written, and the request is still
 * pending, so the sheet stays exactly where it was.
 *
 * That is the failure this file is about. The sheet looking unchanged is the *correct*
 * end state and also indistinguishable, from the outside, from a button that has stopped
 * working — at the moment somebody is waiting to learn whether an action they were asked
 * about is going ahead. "Silent disabled controls" is an instant reject in
 * `docs/DESIGN.md`, and a silent no-op control is the same defect one step along.
 *
 * The host is stood in for at the Tauri boundary and nowhere else: the store's real
 * `resolveApproval` runs, the real word travels through `lastApprovalAnswer`, and
 * `crates/tervin-app/tests/approval_decision_path.rs` owns whether the host sends that
 * word for the right reasons.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, waitFor } from "@testing-library/react";
import * as api from "../lib/api";
import { useWorkspace } from "../lib/store";
import { ApprovalSheet } from "./ApprovalSheet";

/** A Critical request: exactly the level the Touch ID gate is about. */
function critical(): api.ApprovalRequest {
  return {
    id: "req-touchid",
    action: "sudo launchctl unload /Library/LaunchDaemons/com.example.plist",
    kind: "command",
    cwd: "/tmp/project",
    host: "local",
    thread_id: null,
    actor: "claude",
    risk: {
      level: "critical",
      categories: ["privilege"],
      reasons: ["Runs with elevated privileges"],
      side_effects: ["A system daemon is unloaded"],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Runs as root.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }, { scope: "workspace" }],
  };
}

/** The store's own decision path, captured before any test can disturb it. */
const decisionPath = useWorkspace.getState().resolveApproval;

beforeEach(() => {
  // Still pending afterwards, because nothing was decided. This is the host's honest
  // answer and it is what makes the sheet's silence possible in the first place.
  vi.spyOn(api, "rulesPending").mockResolvedValue([critical()]);
  useWorkspace.setState({
    pendingApprovals: [critical()],
    notices: [],
    lastApprovalAnswer: null,
    resolveApproval: decisionPath,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function approveOnce(container: HTMLElement) {
  const found = [...container.querySelectorAll("button")].find(
    (b) => b.textContent === "Allow once",
  );
  if (!found) throw new Error("the sheet offers no Approve once button");
  fireEvent.click(found);
}

describe("an approval that was not confirmed on the sensor", () => {
  it("says_nothing_was_decided_rather_than_leaving_the_button_looking_broken", async () => {
    vi.spyOn(api, "rulesResolve").mockResolvedValue({
      result: "unconfirmed",
      command: null,
    } as unknown as Awaited<ReturnType<typeof api.rulesResolve>>);

    const view = render(<ApprovalSheet />);
    approveOnce(view.container);

    const said = await view.findByTestId("approval-not-confirmed");
    // The three facts somebody needs, in the order they need them: it was not decided,
    // the action did not run, and the question is still open.
    expect(said.textContent).toContain("nothing was decided");
    expect(said.textContent).toContain("has not run");
    expect(said.textContent).toContain("still waiting");
    // And a way forward that is true: the prompt is finished with, so pressing again
    // asks again. "The same answer" rather than "Approve", which is the name of no
    // control on this sheet — the three that grant read Allow once, Allow for this task
    // and Allow for this workspace, and all three read Acknowledge on an observed
    // action. The claim is unchanged: this arm names the retry and the arm below does
    // not.
    expect(said.textContent).toContain("Press the same answer again to retry");
  });

  it("sends_a_mac_that_cannot_ask_to_the_setting_rather_than_to_the_sensor", async () => {
    vi.spyOn(api, "rulesResolve").mockResolvedValue({
      result: "unavailable",
      command: null,
    } as unknown as Awaited<ReturnType<typeof api.rulesResolve>>);

    const view = render(<ApprovalSheet />);
    approveOnce(view.container);

    const said = await view.findByTestId("approval-not-confirmed");
    // A different sentence from the cancelled prompt, because a different thing has to
    // happen: pressing again would fail again for as long as the machine cannot ask.
    expect(said.textContent).toContain("could not ask for a fingerprint");
    expect(said.textContent).toContain("Settings → macOS");
    expect(said.textContent).not.toContain("Press the same answer again");
  });

  it("keeps_the_sheet_and_the_edit_because_nothing_was_decided", async () => {
    vi.spyOn(api, "rulesResolve").mockResolvedValue({
      result: "unconfirmed",
      command: null,
    } as unknown as Awaited<ReturnType<typeof api.rulesResolve>>);

    const view = render(<ApprovalSheet />);
    const box = view.getByTestId("approval-action") as HTMLTextAreaElement;
    fireEvent.change(box, { target: { value: "sudo launchctl unload /tmp/other.plist" } });

    fireEvent.click(view.getByText("Run edited line if Tervin Rules allow it"));

    await view.findByTestId("approval-not-confirmed");
    // The edit is still the answer the person typed, and the request it belongs to is
    // still on screen asking about it. Clearing it would make them type it again to find
    // out whether the second attempt confirms.
    expect(box.value).toBe("sudo launchctl unload /tmp/other.plist");
    expect(view.getByTestId("approval-sheet")).toBeTruthy();
    // The decisions are live again rather than left disabled behind the sentence.
    expect(view.queryByTestId("approval-deciding")).toBeNull();
  });

  it("says_nothing_when_the_decision_did_go_through", async () => {
    vi.spyOn(api, "rulesResolve").mockResolvedValue({
      result: "approved",
      command: "sudo launchctl unload /Library/LaunchDaemons/com.example.plist",
    });

    const view = render(<ApprovalSheet />);
    approveOnce(view.container);

    // An ordinary approval — with the setting off, or with a fingerprint confirmed — is
    // the common case and gets no extra sentence at all. A confirmation notice on every
    // decision is how people stop reading them.
    await waitFor(() => expect(api.rulesResolve).toHaveBeenCalled());
    expect(view.queryByTestId("approval-not-confirmed")).toBeNull();
  });

  it("tells_the_person_when_their_approval_stood_but_was_not_recorded", async () => {
    // #587: the host could not write the row, and a person's own approval stands.
    const notice = "Your approval stood, but Tervin could not write it to the audit log: no room.";
    vi.spyOn(api, "rulesResolve").mockResolvedValue({ result: "approved", command: null, notice });

    const view = render(<ApprovalSheet />);
    approveOnce(view.container);

    await waitFor(() => expect(useWorkspace.getState().notices).toContainEqual(expect.stringContaining(notice)));
  });

  it("clears_the_sentence_when_a_different_request_comes_to_the_front", async () => {
    vi.spyOn(api, "rulesResolve").mockResolvedValue({
      result: "unconfirmed",
      command: null,
    } as unknown as Awaited<ReturnType<typeof api.rulesResolve>>);

    const view = render(<ApprovalSheet />);
    approveOnce(view.container);
    await view.findByTestId("approval-not-confirmed");

    // A refusal belongs to the decision it was asked for. Carried onto the next request,
    // it would report a fingerprint prompt that was never put up for it.
    const next = { ...critical(), id: "req-other", action: "sudo rm -rf /var/db/thing" };
    useWorkspace.setState({ pendingApprovals: [next] });

    await waitFor(() => expect(view.queryByTestId("approval-not-confirmed")).toBeNull());
  });
});
