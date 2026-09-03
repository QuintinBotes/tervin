/**
 * @vitest-environment jsdom
 *
 * The queue on Agents is a surface somebody can reach.
 *
 * `ApprovalInbox` is mounted in exactly one place — the Threads column of the Agents
 * surface, above the Deck — and for as long as `deferralTarget` excluded Agents outright
 * it was a component nobody could get to. It draws nothing when it is empty, and every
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
import { act, cleanup, fireEvent } from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import * as api from "./lib/api";
import { useWorkspace, type ThreadView } from "./lib/store";

/**
 * Wide enough that zone 4 would fit, which is what `deferralTarget` reads.
 *
 * `inspectorForceClosed` is the gate on both arms of the hand-off, and `App` recomputes it
 * from `window.innerWidth` at mount. 1112 is the measured width at which the well still
 * holds 80 columns beside the inspector: the same number `app.layout.dom.test` walks
 * either side of, so mounting at it is mounting on the permissive side of the one
 * condition that can refuse the move for a reason the button cannot fix. It was 1048; the
 * 64 is the surface rail, which stands between the window edge and every surface.
 */
const INSPECTOR_FITS = 1112;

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
    expect(inbox(container)).not.toBeNull();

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
    expect(rows(container)).toHaveLength(3);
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
