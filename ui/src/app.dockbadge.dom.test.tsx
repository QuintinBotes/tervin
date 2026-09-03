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
 * the number in the chip are read out of the *same render*, so a badge fed from its own
 * derivation would fail here even while both derivations still agreed.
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
 * The number on the bell's badge, read off the rendered text.
 *
 * Parsed rather than taken from the store, because the store is the input both readings
 * share: reading it twice would prove only that one number equals itself.
 *
 * **This is not the Dock's number and the two agree only in a fixture like this one.** The
 * badge was the waiting chip until the v3 cluster, and the chip counted agents in a waiting
 * state, which is exactly what the Dock carries. The badge counts a longer list: decisions
 * with a deadline on them, agents waiting that have asked nothing, errors logged since
 * Debug was looked at, and commands that finished out of sight. Every one of those extra
 * sources is empty in the tests below, which is what makes the comparison in them a real
 * comparison; `the_bell_counts_more_than_the_dock_does` turns them all on and holds the
 * difference, so nothing here can quietly become a claim that the two are one number.
 */
function onTheBell(container: HTMLElement): number {
  const badge = container.querySelector('[data-testid="bell-badge"]');
  if (!badge) return 0;
  const shown = /^(\d+)/.exec(badge.textContent ?? "");
  if (!shown) throw new Error(`the bell badge reads "${badge.textContent}" and names no count`);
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
    // fact. It holds here because the bell's three other sources are empty, which is the
    // premise `the_bell_counts_more_than_the_dock_does` below makes into an assertion.
    expect(onTheDock()).toBe(onTheBell(container));
    // And the sentence, which is the live region rather than the badge: the badge is a
    // count and the announcement is what a screen reader hears.
    expect(container.querySelector('[data-testid="waiting-announcement"]')?.textContent).toBe(
      "2 agents waiting on you",
    );
  });

  it("the_bell_counts_more_than_the_dock_does", async () => {
    // **The premise the two assertions above rest on, made into an assertion of its own.**
    // They compare the Dock's number with the bell's badge and pass because the fixture
    // leaves the bell's other three sources empty. That is a true comparison and a fragile
    // one to leave implicit: a badge that quietly became a second copy of the waiting
    // count would pass both of them, and so would one that quietly stopped counting three
    // of its four sources.
    //
    // So this turns all four on at once. The Dock carries agents waiting on you and
    // nothing else, because that is the one number worth putting on an icon somebody sees
    // from another application; the badge carries everything the bell will list, because
    // pressing it is how you find out what any of it was.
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

    // One waiting agent, one decision, one row for however many errors, one finished
    // command. Four, and the errors are a row rather than four rows, which is why this
    // asserts the number and not the sum of the inputs.
    expect(onTheBell(container)).toBe(4);
    expect(container.querySelectorAll('[data-testid="bell-row"]')).toHaveLength(0);

    // And the Dock did not move, because none of the three things added is an agent
    // waiting on you.
    expect(onTheDock()).toBe(1);
    expect(onTheDock()).not.toBe(onTheBell(container));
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
    expect(onTheDock()).toBe(onTheBell(container));

    await emit("thread://state", { threadId: "thr_deps", state: "executing" });

    // Zero, and the host is what turns that into an absent badge rather than a badge
    // reading "0" — `macos::dock::badge_for` and the test beside it hold that half.
    expect(onTheDock()).toBe(0);
    expect(container.querySelector('[data-testid="bell-badge"]')).toBeNull();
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
