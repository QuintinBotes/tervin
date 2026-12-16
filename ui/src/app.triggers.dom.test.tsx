/**
 * @vitest-environment jsdom
 *
 * What the workspace does when a trigger the user wrote matches a line of output.
 *
 * The notify action is entirely this: the host says which trigger matched and what it
 * matched, and the notice rail says it back — for a trigger that asked to, and no other.
 * Nothing here decides whether a line matched; that is the scanner's, proven against real
 * terminal output in `crates/tervin-app/tests/triggers_over_a_pty.rs`. What is tested here
 * is the half only the interface can get wrong: saying it once, saying what matched, not
 * saying it for a trigger that did not ask, and not turning a flood of matches into a
 * flood of rows.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup } from "@testing-library/react";
import * as api from "./lib/api";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "./app.harness";
import { forgetTriggerRuns, TRIGGER_NOTICE_WINDOW_MS } from "./lib/triggers";

/** Every handler currently subscribed, by event name. */
let listeners: Map<string, Set<(payload: unknown) => void>>;

function backend(): void {
  listeners = new Map();

  vi.spyOn(api, "on").mockImplementation((event, handler) => {
    const set = listeners.get(event) ?? new Set();
    set.add(handler as (payload: unknown) => void);
    listeners.set(event, set);
    return Promise.resolve(() => {
      set.delete(handler as (payload: unknown) => void);
    });
  });

  vi.spyOn(api, "agentsOverview").mockResolvedValue({
    profiles: [],
    default_profile: null,
    launch_options: {},
    tiers: {}, model_selection: {},
    profiles_path: "~/Library/Application Support/tervin/agents.toml",
    mcp_path: "~/Library/Application Support/tervin/mcp.json",
  });
  vi.spyOn(api, "agentsDiscovery").mockResolvedValue({
    discovered: [],
    import_candidates: [],
  });
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend-1",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "blocksQuery").mockResolvedValue([]);
}

/** Deliver a backend event to everything listening for it. */
async function emit(event: string, payload: unknown): Promise<void> {
  await act(async () => {
    for (const handler of listeners.get(event) ?? []) handler(payload);
  });
  await act(async () => {
    for (let i = 0; i < 4; i++) await new Promise((resolve) => setTimeout(resolve, 1));
  });
}

/**
 * Let the notice window elapse, which is when a burst's row is rewritten.
 *
 * Real time rather than a fake clock, because this file drives the mounted app and the
 * window is a `setTimeout` inside `lib/triggers.ts`. Half a second is the whole cost.
 */
async function settleNotices(): Promise<void> {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, TRIGGER_NOTICE_WINDOW_MS + 50));
  });
}

/** Every sentence on the rail, in order. */
function notices(container: HTMLElement): string[] {
  return [...container.querySelectorAll('[data-testid="notice"]')].map((n) => n.textContent ?? "");
}

function fired(over: Partial<api.TriggerFired> = {}): api.TriggerFired {
  return {
    paneId: "backend-1",
    blockId: "block-1",
    triggerId: "t-1",
    triggerName: "Rust error",
    line: 1,
    text: "error[E0308]: mismatched types",
    // The ordinary case: a trigger that notifies, runs nothing and starts nothing. What
    // happens when either list is not empty is `lib/triggers.test.ts` against the step
    // runner's own ports, and `lib/triggers.thread.test.ts` against the host's.
    notify: true,
    run: [],
    startThread: [],
    // Nothing withheld: the trigger is the user's own. What a project trigger's
    // held-back match produces is asserted where the gate is.
    withheld: null,
    match: null,
    project: null,
    ...over,
  };
}

beforeAll(installBrowserGaps);

beforeEach(() => {
  setWindowWidth(1400);
  resetWorkspace();
  // What each trigger has done recently outlives a component, deliberately — it is what
  // stops a trigger firing on its own output — so it has to be cleared here or one
  // test's cooldown becomes the next one's silence.
  forgetTriggerRuns();
  backend();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("a trigger matching a line of output", () => {
  it("names_the_trigger_and_shows_the_line_it_matched", async () => {
    const { container } = await mountApp();
    await emit(api.TRIGGER_FIRED_EVENT, fired());

    const shown = notices(container).filter((n) => n.includes("Rust error"));
    expect(shown).toHaveLength(1);
    // Both halves, because either alone is unusable: the name is how the user knows
    // which of their triggers spoke, and the line is the evidence it is about.
    expect(shown[0]).toContain("Rust error");
    expect(shown[0]).toContain("error[E0308]: mismatched types");
  });

  it("claims_nothing_beyond_the_match", async () => {
    // This sentence is about the match and only the match. Running a command is a
    // separate act with a separate outcome — Tervin Rules decides it after this — and
    // a notice implying it had already happened would be claiming an outcome nobody has
    // yet. Highlighting and starting a Thread are not implied either: the first is the
    // mark on the Block's own output rather than anything said here, and the second
    // cannot have happened yet — it waits for the command this matched in to finish, and
    // says its own sentence when it does.
    const { container } = await mountApp();
    await emit(api.TRIGGER_FIRED_EVENT, fired());

    const shown = notices(container).find((n) => n.includes("Rust error")) ?? "";
    expect(shown).toMatch(/matched/);
    expect(shown).not.toMatch(/ran|running|highlight|Thread|captured/i);
  });

  it("does_not_run_a_command_in_a_pane_that_is_no_longer_open", async () => {
    // The whole of what this file can claim about the run action: that the event
    // reaches it at all. A trigger naming a pane the workspace has no terminal for has
    // nowhere to submit — there is no second pane that would be the same act — so it is
    // refused by name rather than run somewhere else or dropped in silence. What
    // happens when the pane *is* there is `lib/triggers.test.ts`.
    const { container } = await mountApp();
    await emit(
      api.TRIGGER_FIRED_EVENT,
      fired({ paneId: "backend-closed", run: ["cargo fmt"] }),
    );

    const shown = notices(container).find((n) => n.includes("no longer open")) ?? "";
    expect(shown).toContain("Rust error");
    expect(shown).toContain("cargo fmt");
  });

  it("gathers_a_second_match_onto_the_trigger_s_own_row_rather_than_adding_one", async () => {
    // One row per trigger, rewritten with what it has matched. Two rows for two lines of
    // one build is how a rail with no cap on it starts, and the pane is the region those
    // rows take their height from.
    const { container } = await mountApp();
    await emit(api.TRIGGER_FIRED_EVENT, fired({ text: "error[E0308]: mismatched types" }));
    await emit(api.TRIGGER_FIRED_EVENT, fired({ line: 9, text: "error[E0433]: no such module" }));
    await settleNotices();

    const shown = notices(container).filter((n) => n.includes("Rust error"));
    expect(shown).toHaveLength(1);
    // Counted, and showing the most recent: a row that kept the first line while a build
    // scrolled past would be describing something that stopped being the news.
    expect(shown[0]).toContain("2 lines");
    expect(shown[0]).toContain("error[E0433]: no such module");
  });

  it("a_thousand_matches_are_one_row_and_not_a_thousand", async () => {
    // `MAX_FIRES_PER_WINDOW` caps reporting at a thousand a second per pane, which bounds
    // the event rate and not what the rail accumulates — `cc -Wall` over three thousand
    // warnings used to leave a thousand permanent rows, each dismissable only by hand,
    // each taking its height from the only region that shrinks. The cap's own comment
    // says it exists so the interface is not handed a list nobody can read.
    const { container } = await mountApp();
    for (let i = 0; i < 1000; i++) {
      await act(async () => {
        for (const handler of listeners.get(api.TRIGGER_FIRED_EVENT) ?? []) {
          handler(fired({ line: i, text: `warning: unused variable ${i}` }));
        }
      });
    }
    await settleNotices();

    const shown = notices(container).filter((n) => n.includes("Rust error"));
    expect(shown).toHaveLength(1);
    expect(shown[0]).toContain("1000 lines");
  });

  it("says_nothing_for_a_trigger_that_did_not_ask_to_say_so", async () => {
    // `notify` is an action a trigger names, and a committed `.tervin/triggers.toml` can
    // leave it off. The rail used to carry a line for every match whatever the trigger
    // asked for, which made the box a control that changed nothing — and put a cloned
    // repository's author-supplied name, and a line of the reader's own output, on screen
    // on the strength of a listing that never said it would.
    const { container } = await mountApp();
    await emit(api.TRIGGER_FIRED_EVENT, fired({ notify: false }));
    await settleNotices();

    expect(notices(container).filter((n) => n.includes("Rust error"))).toEqual([]);
  });

  it("shows_a_match_from_a_pane_that_has_no_block_to_point_at", async () => {
    // The `ssh build-server` pane. No Block, so no line number — and the notice is the
    // only thing that will ever say the trigger fired, so it has to work without one.
    const { container } = await mountApp();
    await emit(
      api.TRIGGER_FIRED_EVENT,
      fired({ blockId: null, line: null, text: "error: connection reset by peer" }),
    );

    const shown = notices(container).filter((n) => n.includes("Rust error"));
    expect(shown).toHaveLength(1);
    expect(shown[0]).toContain("error: connection reset by peer");
  });

  it("cuts_a_matched_line_too_long_to_draw_rather_than_filling_the_rail", async () => {
    // A matched line is whatever the pane printed, and the scanner reads up to 8 KiB of
    // one. Undrawable either way; the point is that the rail stays one line per notice.
    const { container } = await mountApp();
    await emit(api.TRIGGER_FIRED_EVENT, fired({ text: `error: ${"x".repeat(4000)}` }));

    const shown = notices(container).find((n) => n.includes("Rust error")) ?? "";
    expect(shown.length).toBeLessThan(300);
    expect(shown).toContain("…");
  });
});

describe("more matches than Tervin reports", () => {
  it("says_matches_were_dropped_once_however_many_bursts_arrive", async () => {
    // The cap is reached by a trigger matching thousands of lines a second, so the host
    // sends one of these per chunk. A notice naming the count would be a new sentence
    // every time and the rail would carry the flood instead of the pane.
    const { container } = await mountApp();
    await emit(api.TRIGGERS_SUPPRESSED_EVENT, { paneId: "backend-1", count: 412 });
    await emit(api.TRIGGERS_SUPPRESSED_EVENT, { paneId: "backend-1", count: 1300 });
    await emit(api.TRIGGERS_SUPPRESSED_EVENT, { paneId: "backend-1", count: 87 });

    const shown = notices(container).filter((n) => n.includes("not shown"));
    expect(shown).toHaveLength(1);
    // Said plainly: matches went missing, and the rail is not pretending otherwise.
    expect(shown[0]).toContain("Some matches were not shown");
  });
});

describe("a trigger the loop guard turns off", () => {
  it("says_so_in_the_rail_in_the_hosts_words", async () => {
    // 016 T074: a trigger whose action keeps firing it is turned off by the host, and the
    // person is told which one and why rather than finding it off later.
    const { container } = await mountApp();
    const sentence =
      "Rebuild on error turned itself off at 21:43: its action was carried out 10 times within a minute, and the 11th was not.";
    await emit(api.TRIGGER_TRIPPED_EVENT, {
      paneId: "backend-1",
      triggerId: "t_loop",
      sentence,
    });

    const shown = notices(container).filter((n) => n.includes("Rebuild on error"));
    expect(shown).toHaveLength(1);
    expect(shown[0]).toContain(sentence);
  });
});
