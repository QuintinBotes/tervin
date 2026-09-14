/**
 * @vitest-environment jsdom
 *
 * The queue on Agents is a surface somebody can reach.
 *
 * The queue is drawn in exactly one place, the inbox band at the top of the Agents
 * surface, and for as long as `deferralTarget` excluded Agents outright it was a band
 * nobody could get to. It was `ApprovalInbox.tsx` above the Deck when this was written,
 * and phase 2c re-composed both onto `surfaces/agents/`; 2c's retirement task deleted the
 * component, and neither the route nor the defect below moved with it. It draws nothing when it is empty, and every
 * time it was not empty the approval sheet's own `.overlay-scrim` was over it at
 * z-index 100: full-window, dimmed and taking the keyboard. The component's docstring
 * ("Every decision waiting on you, in one place") described a surface with no route to
 * it, and a request belonging to no Thread — a command a rule held — had no hand-off
 * anywhere in the product, because the inspector's card shows one Thread and can never
 * take that one.
 *
 * `approvals.dom.test.tsx` asserts the derivation and renders the two components
 * separately, which is the right shape for the store's half and cannot make this claim:
 * two separate `render` calls prove nothing about a scrim covering a queue, because in
 * that test the scrim and the queue were never in the same tree. So the whole
 * application is mounted here, both are drawn by `App` from one state, and what is
 * asserted is the composition — the sheet's own wiring at `App.tsx`'s
 * `{approvalSheetOpen(s) && <ApprovalSheet />}` and the inbox's place in the column.
 *
 * Three requests rather than one, because the sheet answers `pendingApprovals[0]` and
 * the queue's whole reason to exist is the other two. One of the three belongs to no
 * Thread, which is the case that has nowhere else to go.
 *
 * Nothing here crosses IPC; see `app.harness.tsx` for why the backend is absent rather
 * than mocked.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, waitFor } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import * as api from "./lib/api";
import { useWorkspace, type ThreadView } from "./lib/store";

/**
 * Wide enough that zone 4 would fit, which is what `deferralTarget` reads.
 *
 * `inspectorForceClosed` is the gate on both arms of the hand-off, and `App` recomputes it
 * from `window.innerWidth` at mount. 1111 is the measured width at which the well still
 * holds 80 columns beside the inspector: the same number `app.layout.dom.test` walks
 * either side of, so mounting at it is mounting on the permissive side of the one
 * condition that can refuse the move for a reason the button cannot fix. It was 1048 plus
 * the surface rail's collapsed 64, less the pixel xterm.js 6.0.0 gave back at the
 * scrollbar.
 */
const INSPECTOR_FITS = 1111;

/**
 * One pixel under it, which is the state the two cases at the foot of this file are about.
 *
 * `App` recomputes `inspectorForceClosed` from `window.innerWidth` at mount, so a width is
 * how a test reaches that flag through the real chain rather than by writing it into the
 * store. 1110 is the width at which the well would hold 79 columns beside the inspector,
 * which is the one condition the hand-off refuses for a reason no button can fix.
 */
const INSPECTOR_DOES_NOT_FIT = 1110;

/**
 * A Thread the workspace knows about, so two of the three requests have an owner.
 *
 * `events` is empty rather than absent: the Deck is drawn below the queue on this
 * surface and reads every Thread's last event, so a fixture without the array takes the
 * whole column down before either surface renders.
 */
const THREAD: ThreadView = {
  id: "thr-1",
  profileId: "profile_1",
  runtimeId: "claude-code",
  title: "Tidy the build directory",
  state: "waiting_for_permission",
  events: [],
  capabilities: { tier: "enhanced_cli" } as unknown as api.Capabilities,
  permissions: null,
  info: null,
  paneId: null,
};

/**
 * Three held requests, as `rules_pending` serves them.
 *
 * Only the fields these two surfaces consult are real. `blast` is absent throughout —
 * "Where this is pointed" is `approval.blast.dom.test.tsx`'s claim and drawing it here
 * would put a second reason on screen for a row appearing.
 */
function held(id: string, action: string, threadId: string | null): api.ApprovalRequest {
  return {
    id,
    action,
    kind: "command",
    cwd: "/tmp/project",
    host: "local",
    thread_id: threadId,
    actor: "claude-code",
    risk: {
      level: "high",
      categories: ["filesystem"],
      reasons: ["Deletes files under the project root"],
      side_effects: ["Files are removed"],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Deletes files under the project root.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }],
  } as unknown as api.ApprovalRequest;
}

const WAITING = [
  held("req-1", "rm -rf build/artifacts", "thr-1"),
  held("req-2", "rm -rf dist", "thr-1"),
  // The one with no Thread: a command a rule held, which the inspector's card cannot
  // show at all. Before the queue was a destination this request had no hand-off.
  held("req-3", "chmod -R 777 vendor", null),
];

beforeAll(installBrowserGaps);

beforeEach(() => {
  resetWorkspace();
  setWindowWidth(INSPECTOR_FITS);
  useWorkspace.setState({
    surface: "agents",
    threads: { [THREAD.id]: THREAD },
    pendingApprovals: WAITING,
  });
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** The sheet's full-window scrim, which is the thing that was over the queue. */
function sheet(container: HTMLElement): Element | null {
  return container.querySelector('[data-testid="approval-sheet"]');
}

function inbox(container: HTMLElement): Element | null {
  return container.querySelector('[data-testid="approval-inbox"]');
}

function rows(container: HTMLElement): NodeListOf<Element> {
  return container.querySelectorAll('[data-testid="approval-inbox-row"]');
}

describe("The queue of decisions on the Agents surface", () => {
  it("is_drawn_under_the_sheet_and_is_reachable_once_the_request_is_moved_out_of_it", async () => {
    const { container } = await mountApp();

    // Both in one tree, which is the state that was the defect: the queue is mounted
    // and listing all three, and the sheet is over it. Being in the document is not
    // being reachable — the scrim covers the window and holds the keyboard — so this is
    // asserted as the starting position rather than as the fix.
    expect(sheet(container)).not.toBeNull();
    // Agents is fetched when it is opened, so the queue follows the empty fallback.
    await waitFor(() => expect(inbox(container)).not.toBeNull());

    const move = container.querySelector<HTMLButtonElement>(
      '[data-testid="approval-to-queue"]',
    );
    if (!move) throw new Error("the mounted app offered no hand-off on the surface with a queue");

    await act(async () => {
      fireEvent.click(move);
    });

    // The scrim is gone from the real tree, which is what makes the rows underneath it
    // something a person can press.
    expect(sheet(container)).toBeNull();
    expect(inbox(container)).not.toBeNull();
    // Moving is not deciding. Nothing left the process and all three are still waiting.
    expect(useWorkspace.getState().pendingApprovals).toHaveLength(3);
  });

  it("lists_every_pending_request_including_the_one_that_belongs_to_no_thread", async () => {
    const { container } = await mountApp();
    await act(async () => {
      fireEvent.click(
        container.querySelector<HTMLButtonElement>('[data-testid="approval-to-queue"]')!,
      );
    });

    // Three, not one: the sheet answers `pendingApprovals[0]` and the other two are the
    // reason the queue exists. The count heading is asserted with them because it is
    // read before the rows are.
    await waitFor(() => expect(rows(container)).toHaveLength(3));
    expect(
      container.querySelector('[data-testid="approval-inbox-count"]')?.textContent,
    ).toBe("3 decisions waiting on you");

    const text = Array.from(rows(container)).map((r) => r.textContent ?? "");
    // Oldest first, and never re-sorted by risk — all three carry the same level here,
    // so what this asserts is the order they were asked in.
    expect(text[0]).toContain("rm -rf build/artifacts");
    expect(text[1]).toContain("rm -rf dist");
    // The request the inspector could never have taken.
    expect(text[2]).toContain("chmod -R 777 vendor");
  });

  it("brings_the_sheet_back_when_the_surface_holding_the_question_is_left", async () => {
    const { container } = await mountApp();
    await act(async () => {
      fireEvent.click(
        container.querySelector<HTMLButtonElement>('[data-testid="approval-to-queue"]')!,
      );
    });
    expect(sheet(container)).toBeNull();

    // Walking off Agents leaves the queue behind, so the request has nowhere to be
    // answered and the sheet returns. Nothing remembers to put it back — `App` reads
    // `approvalSheetOpen`, which is derived, and this is the composition end of the
    // claim `approvals.dom.test.tsx` makes about the derivation itself.
    await act(async () => {
      useWorkspace.setState({ surface: "terminal" });
    });
    expect(sheet(container)).not.toBeNull();
  });
});

/**
 * The width condition, and the surface that is no longer subject to it.
 *
 * `deferralTarget` gated both of its arms on `inspectorForceClosed`, and for the queue that
 * was a *proxy*: the flag says the window is too narrow for the well plus the inspector, and
 * what mattered to the queue was `App`'s `NARROW`, below which a two-column surface collapsed
 * and the Agents list column went behind a button. The proxy erred safe and said so in the
 * docblock. `NARROW` is deleted with the 1280 window minimum that put its width out of reach,
 * and the Agents surface has been one full-width column since the redesign in any case, so
 * the gate moved to the inspector's arm alone and Agents now answers `"queue"` whatever the
 * flag says.
 *
 * **That is a behaviour change and nothing held it.** The commit that made it argued it in
 * the docblock and shipped no test at the combination it changed: this file mounts at a width
 * where the inspector fits, and `approvals.dom.test.tsx` sets no width at all, so Agents with
 * a force-closed inspector was a state the suite never entered. These two cases are that
 * state, from both sides of the surface check.
 */
describe("the hand-off at a width too narrow for the inspector", () => {
  it("still_offers_the_queue_on_agents_because_the_queue_does_not_need_a_second_column", async () => {
    setWindowWidth(INSPECTOR_DOES_NOT_FIT);
    const { container } = await mountApp();

    // The precondition, read off the store rather than assumed from the width: the whole
    // point of driving this through `window.innerWidth` is that the flag is computed, so a
    // threshold that moved would otherwise leave this case quietly testing the wide window
    // again.
    expect(useWorkspace.getState().inspectorForceClosed).toBe(true);
    expect(useWorkspace.getState().surface).toBe("agents");

    const move = container.querySelector<HTMLButtonElement>(
      '[data-testid="approval-to-queue"]',
    );
    expect(
      move,
      "the queue's hand-off was refused for a width the queue does not care about",
    ).not.toBeNull();
    // And it is the queue's hand-off rather than the inspector's, which is the half a
    // present-or-absent check would miss: the two are one control with two destinations.
    expect(
      container.querySelector('[data-testid="approval-to-inspector"]'),
    ).toBeNull();

    await act(async () => {
      fireEvent.click(move!);
    });

    // The request is answerable where it was sent. A move that closed the sheet and put the
    // request somewhere nobody can reach is the defect this whole file exists for, and a
    // narrow window is exactly where it would have come back.
    expect(sheet(container)).toBeNull();
    expect(inbox(container)).not.toBeNull();
    expect(rows(container)).toHaveLength(3);
    expect(Array.from(rows(container)).map((r) => r.textContent ?? "")[0]).toContain(
      "rm -rf build/artifacts",
    );
  });

  it("offers_nothing_at_all_on_a_surface_with_no_queue_and_no_room_for_the_inspector", async () => {
    // The complement, and what makes the case above a distinction rather than a
    // description. Off Agents there is no queue, and below the threshold there is no
    // inspector either, so `deferralTarget` answers null and the sheet keeps the request:
    // a hand-off drawn here would close the sheet, place the request nowhere, and
    // `approvalSheetOpen` would put the sheet straight back.
    setWindowWidth(INSPECTOR_DOES_NOT_FIT);
    useWorkspace.setState({ surface: "terminal" });
    const { container } = await mountApp();

    expect(useWorkspace.getState().inspectorForceClosed).toBe(true);
    expect(sheet(container)).not.toBeNull();
    expect(container.querySelector('[data-testid="approval-to-queue"]')).toBeNull();
    expect(container.querySelector('[data-testid="approval-to-inspector"]')).toBeNull();
  });
});
