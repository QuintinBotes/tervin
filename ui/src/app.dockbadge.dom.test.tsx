/**
 * @vitest-environment jsdom
 *
 * The Dock badge is the waiting count, and not a second opinion about it.
 *
 * Slice 18.2a. The badge could have been computed in Rust — `ThreadState::needs_user`
 * is right there — and the reason it is not is the whole of what this file asserts. Two
 * counts of the same thing agree on the day they are written and drift on the day
 * somebody adds a state to one partition; the failure that produces is a number on the
 * Dock icon claiming an agent is waiting when the Deck says none is, seen minutes later
 * by a user who now trusts neither. So the window pushes the number it is already
 * drawing, and "the badge matches the Deck's waiting count" is true by construction.
 *
 * That construction is what the middle assertion holds: the count handed to the host and
 * the number in the sidebar's waiting slot are read out of the *same render*, so a badge
 * fed from its own derivation would fail here even while both derivations still agreed.
 * The number on screen was the waiting chip, then the bell's badge, and since spec 048
 * removed the top bar it is the sentence at the top of the sidebar.
 *
 * The Threads are driven in over the events the host actually emits — `thread://observed`
 * for an agent Tervin found in a pane, `thread://state` for every move it makes after
 * that — rather than by writing the store, so what is exercised is the wire the running
 * app uses. An approval reaches the badge the same way: the badge follows the Deck's
 * grouping, and a request being answered arrives here as the Thread leaving
 * `waiting_for_permission`.
 *
 * **What this cannot reach.** No badge appears on a Dock icon in jsdom, and none appears
 * in any binary `cargo test` builds either — a Dock tile belongs to a running
 * application. Everything from `dock_badge_set` inwards is
 * `crates/tervin-app/tests/macos_capabilities.rs`; the icon itself is a hand check, the
 * capability row says so, and it has not been done.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { useWorkspace } from "./lib/store";

/** Every handler the app subscribed, by event name. */
let listeners: Map<string, Set<(payload: unknown) => void>>;
/** Every count handed to the host, in the order it was handed over. */
let badges: number[];

/** A Thread as `thread://observed` announces one. */
function observed(id: string, title: string): api.ObservedThread {
  return {
    id,
    agent: {
      runtime_id: "claude-code",
      display_name: "Claude Code",
      tier: "1",
    },
    // Working, not waiting: the badge's starting point has to be zero for the first
    // assertion to be about the change rather than about the fixture.
    state: "executing",
    task_title: title,
    project: "proj",
    cwd: "/Users/dev/proj",
    pane_id: "pane-1",
    resume_id: null,
  };
}

function backend(): void {
  listeners = new Map();
  badges = [];

  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const set = listeners.get(event) ?? new Set();
    set.add(handler as (payload: unknown) => void);
    listeners.set(event, set);
    return Promise.resolve(() => {
      set.delete(handler as (payload: unknown) => void);
    });
  });

  // The one call under test. Recorded rather than merely counted: the argument is the
  // claim, and a badge set to the wrong number is the failure this file exists for.
  vi.spyOn(api, "dockBadgeSet").mockImplementation(async (count: number) => {
    badges.push(count);
  });

  // The rest of the boundary is absent rather than stubbed — the harness's arrangement —
  // except for the two calls whose rejection would leave no workspace to look at.
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend-dockbadge",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
}

/** Deliver one backend event to everything listening for it, and settle the render. */
async function emit(event: string, payload: unknown): Promise<void> {
  await act(async () => {
    for (const handler of listeners.get(event) ?? []) handler(payload);
  });
  await act(async () => {
    // Effects run on the commit the event caused; a handful of ticks is a deadline for
    // the microtask queue rather than an expected duration.
    for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

/** The last number the host was given for the Dock icon. */
function onTheDock(): number {
  const last = badges.at(-1);
  if (last === undefined) throw new Error("the app never set a Dock badge at all");
  return last;
}

/**
 * The number in the sidebar's waiting slot, read off the sentence it draws.
 *
 * Parsed rather than taken from the store, because the store is the input both readings
 * share: reading it twice would prove only that one number equals itself.
 *
 * **This is the Dock's number, where the bell's badge was not.** The bell counted a longer
 * list: decisions, errors logged since Diagnostics was looked at, commands that finished
 * out of sight. Spec 048 deleted the bell and split that list by what it is. The slot's
 * sentence counts agents waiting on you, through the same `threadsNeedingUser` the Dock
 * is fed from; a held command no agent is behind is a row under the sentence and not a
 * number in it; an error is the problem row at the foot of the sidebar.
 * `the_dock_counts_agents_and_not_the_other_things_the_sidebar_lists` turns the others on
 * and holds that none of them moves either number.
 *
 * Quiet, the slot draws no count at all. That is read as zero only if it says so in
 * words, so a slot that failed to draw is not mistaken for one with nothing in it.
 */
function onTheSidebar(container: HTMLElement): number {
  const sentence = container.querySelector('[data-testid="waiting-sentence"]');
  if (!sentence) {
    const slot = container.querySelector('[data-testid="waiting-slot"]');
    if (slot?.textContent !== "Nothing is waiting on you") {
      throw new Error(`the waiting slot reads "${slot?.textContent}" and is neither a count nor quiet`);
    }
    return 0;
  }
  const shown = /^(\d+)/.exec(sentence.textContent ?? "");
  if (!shown) throw new Error(`the waiting slot reads "${sentence.textContent}" and names no count`);
  return Number(shown[1]);
}

beforeAll(() => {
  installBrowserGaps();
  // jsdom implements neither, and the Deck pins its list to the newest row with both.
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.scrollTo = () => {};
});

beforeEach(() => {
  setWindowWidth(1400);
  resetWorkspace();
  backend();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the Dock badge", () => {
  it("carries_the_number_of_agents_the_deck_says_are_waiting_on_you", async () => {
    const { container } = await mountApp();
    // Nothing is waiting yet, and the badge says so rather than being left unset: the
    // first thing a fresh window does to the Dock icon is clear it.
    expect(onTheDock()).toBe(0);

    await emit("thread://observed", observed("thr_migration", "apply the pending migration"));
    await emit("thread://observed", observed("thr_deps", "upgrade the lockfile"));
    // A third one that never stops, so "waiting" and "running" are different numbers
    // for the rest of this test. Without it a badge counting every Thread would pass.
    await emit("thread://observed", observed("thr_docs", "rewrite the README"));
    expect(onTheDock()).toBe(0);

    // Two of the three agents stop and ask. This is the state the product is built
    // around, and the badge is what says so while Tervin is behind another window.
    await emit("thread://state", { threadId: "thr_migration", state: "waiting_for_permission" });
    await emit("thread://state", { threadId: "thr_deps", state: "waiting_for_permission" });

    expect(onTheDock()).toBe(2);

    // The claim the feature is actually making, from one render: the icon and the count
    // on screen are the same number, because they are the same derivation of the same
    // fact. Read off the sidebar's waiting slot since spec 048 deleted the bell whose
    // badge this compared against.
    expect(onTheDock()).toBe(onTheSidebar(container));
    // And the live region, which says the slot's sentence to someone not looking at it.
    expect(container.querySelector('[data-testid="waiting-announcement"]')?.textContent).toBe(
      "2 agents are waiting on you",
    );
  });

  // Was `the_bell_counts_more_than_the_dock_does`. The bell is deleted; what the test
  // held is kept, that the Dock carries agents waiting on you and nothing else, against
  // the three places the bell's longer list went.
  it("the_dock_counts_agents_and_not_the_other_things_the_sidebar_lists", async () => {
    // **The premise the assertions around this one rest on, made into an assertion of its
    // own.** They compare the Dock's number with the sidebar's and pass with nothing else
    // in the fixture. A Dock badge that quietly started counting held commands, errors or
    // finished commands would pass both of them.
    //
    // So this turns the others on at once. The Dock carries agents waiting on you and
    // nothing else, because that is the one number worth putting on an icon somebody sees
    // from another application.
    const { container } = await mountApp();
    await emit("thread://observed", observed("thr_migration", "apply the pending migration"));
    await emit("thread://state", { threadId: "thr_migration", state: "awaiting_input" });
    expect(onTheDock()).toBe(1);

    act(() =>
      useWorkspace.setState({
        // A decision, which belongs to a Thread of its own so it is a second row rather
        // than the same wait counted twice.
        pendingApprovals: [
          {
            id: "req_1",
            action: "rm -rf ./build",
            kind: "command",
            cwd: "/Users/dev/proj",
            host: "local",
            thread_id: "thr_other",
            actor: "claude",
            risk: {
              level: "high",
              categories: [],
              reasons: [],
              side_effects: [],
              matched_rule: null,
              enforceable: true,
            },
            reason: "Deletes a directory",
            interceptable: true,
            created_at: "2026-01-01T00:00:00Z",
            available_scopes: [],
          } as unknown as api.ApprovalRequest,
        ],
        unseenLogErrors: 4,
        finishedBlocks: {
          pane_x: {
            blockId: "blk_1",
            paneId: "pane_x",
            command: "cargo test",
            status: "failed",
          },
        },
      }),
    );

    // The held command is listed, because "1 agent" beside a command nobody can see
    // would hide it, and it is a row rather than a number: no agent is behind it. The
    // bell's badge read 4 here, one for each kind of thing.
    const slot = container.querySelector('[data-testid="waiting-slot"]')!;
    expect([...slot.querySelectorAll("button")].map((row) => row.textContent)).toEqual([
      expect.stringContaining("apply the pending migration"),
      expect.stringContaining("rm -rf ./build"),
    ]);
    expect(onTheSidebar(container)).toBe(1);

    // The errors are a problem and not a wait: one row at the foot of the sidebar,
    // however many there are.
    expect(container.querySelector('[data-testid="problem-row"]')?.textContent).toContain(
      "4 errors logged since you last opened Diagnostics",
    );
    // The finished command is in neither, and in no number.
    expect(container.querySelector('[data-testid="sidebar"]')?.textContent).not.toContain(
      "cargo test",
    );

    // And the Dock did not move, because none of the three things added is an agent
    // waiting on you.
    expect(onTheDock()).toBe(1);
    expect(onTheDock()).toBe(onTheSidebar(container));
  });

  it("clears_rather_than_reading_zero_once_the_last_request_is_answered", async () => {
    const { container } = await mountApp();
    await emit("thread://observed", observed("thr_migration", "apply the pending migration"));
    await emit("thread://observed", observed("thr_deps", "upgrade the lockfile"));
    await emit("thread://state", { threadId: "thr_migration", state: "waiting_for_permission" });
    await emit("thread://state", { threadId: "thr_deps", state: "waiting_for_permission" });
    expect(onTheDock()).toBe(2);

    // Approved, both of them. An answer reaches the badge as the Thread's own state
    // change — the badge follows the Deck's grouping, not the pending-request list — so
    // this is the event a resolution actually produces.
    await emit("thread://state", { threadId: "thr_migration", state: "executing" });
    expect(onTheDock()).toBe(1);
    expect(onTheDock()).toBe(onTheSidebar(container));

    await emit("thread://state", { threadId: "thr_deps", state: "executing" });

    // Zero, and the host is what turns that into an absent badge rather than a badge
    // reading "0" — `macos::dock::badge_for` and the test beside it hold that half.
    expect(onTheDock()).toBe(0);
    // The sidebar does the same in its own terms: no count, and the quiet sentence.
    expect(container.querySelector('[data-testid="waiting-sentence"]')).toBeNull();
    expect(onTheSidebar(container)).toBe(0);
  });

  it("is_not_set_again_when_a_waiting_thread_carries_on_emitting_events", async () => {
    await mountApp();
    await emit("thread://observed", observed("thr_migration", "apply the pending migration"));
    await emit("thread://state", { threadId: "thr_migration", state: "waiting_for_permission" });
    expect(onTheDock()).toBe(1);
    const settled = badges.length;

    // A Thread waiting on a decision keeps talking — a transcript line, a plan step, a
    // tool result already in flight — and every one of those replaces the Thread object
    // the count is derived from. The effect is keyed on the number, so the Dock hears
    // none of it; keyed on the list it would cross IPC several times a second while
    // nothing about the answer changed.
    for (let i = 0; i < 3; i++) {
      await emit("thread://event", {
        id: `evt_${i}`,
        thread_id: "thr_migration",
        ts: new Date().toISOString(),
        agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "1" },
        project: "proj",
        cwd: "/Users/dev/proj",
        summary: "Read a file",
        raw: null,
        links: [],
        payload: { type: "runtime.unclassified", raw: {} },
      });
    }

    expect(badges.length).toBe(settled);
  });
});
