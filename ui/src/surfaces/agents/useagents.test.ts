/**
 * @vitest-environment jsdom
 *
 * The Agents surface's rules, against the real store and the fake Tauri boundary.
 *
 * The hook is where every word on a row is decided, so these are the claims the surface's
 * DOM tests cannot make cheaply: the order the table opens in, which deadline a waiting
 * request is under, and what each of the three absent readings answers instead of a zero.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type * as api from "../../lib/api";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { agentsHeading, lastMessage, useAgents } from "./useAgents";

const ipc = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke: ipc, Channel: class {} }));

/** A minute of clock, in milliseconds, for the fixtures that measure a span. */
const MINUTE = 60_000;

function at(offsetMs: number): string {
  return new Date(Date.now() - offsetMs).toISOString();
}

function event(ts: string, over: Record<string, unknown> = {}): api.TervinEvent {
  return {
    id: `ev_${ts}_${Math.random().toString(36).slice(2)}`,
    ts,
    summary: "did a thing",
    payload: { type: "tool.started" },
    ...over,
  } as unknown as api.TervinEvent;
}

function costEvent(ts: string, snapshot: Record<string, unknown>): api.TervinEvent {
  return {
    id: `ev_cost_${ts}`,
    ts,
    summary: "cost",
    payload: { type: "cost.updated", snapshot },
  } as unknown as api.TervinEvent;
}

function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: "thr_one",
    profileId: "p1",
    runtimeId: "claude-code",
    title: "fix the flaky auth test",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  };
}

/** A request as the host sends one: with a deadline, or with none. */
function request(over: Partial<api.ApprovalRequest> = {}): api.ApprovalRequest {
  const made: api.ApprovalRequest = {
    id: "req",
    action: "rm -rf ./build",
    kind: "command",
    cwd: "/repo",
    host: "local",
    thread_id: "thr_one",
    actor: "claude-code",
    risk: {
      level: "high",
      categories: ["filesystem_write"],
      reasons: ["Removes a directory tree"],
      side_effects: [],
      matched_rule: null,
      enforceable: true,
    },
    reason: "Deletes files.",
    interceptable: true,
    created_at: "2026-01-01T00:00:00Z",
    available_scopes: [{ scope: "once" }],
    ...over,
  } as api.ApprovalRequest;
  // A hook request is made the length of its hold before it expires; an older runtime's
  // hold is three and a half seconds, which is what these rows read back.
  const until = Date.parse(made.holds_until ?? "");
  if (Number.isFinite(until) && over.created_at === undefined) {
    made.created_at = new Date(until - 3_500).toISOString();
  }
  return made;
}

function seed(threads: ThreadView[], over: Record<string, unknown> = {}): void {
  useWorkspace.setState({
    surface: "agents",
    threads: Object.fromEntries(threads.map((t) => [t.id, t])),
    activeThreadId: null,
    pendingApprovals: [],
    tasks: [],
    notices: [],
    agents: null,
    threadsLoaded: "loaded",
    ...over,
  });
}

beforeEach(() => {
  seed([]);
  ipc.mockReset();
  ipc.mockImplementation(async (command: string) => {
    if (command === "thread_info") return null;
    throw new Error(`Unexpected IPC: ${command}`);
  });
});
afterEach(cleanup);

describe("the order the table opens in", () => {
  it("puts_what_is_asking_first_and_what_tervin_cannot_read_last", () => {
    // The design's own sort, and the argument is how soon a reader has to do something
    // about a row. Idle is not in the design's four because that build had no such state;
    // this one does, and a Thread whose state Tervin cannot read is the row it can say
    // least about, so it goes last rather than being folded into "done".
    seed([
      thread({ id: "a", state: "idle" }),
      thread({ id: "b", state: "failed" }),
      thread({ id: "c", state: "completed" }),
      thread({ id: "d", state: "executing" }),
      thread({ id: "e", state: "waiting_for_permission" }),
    ]);
    const { result } = renderHook(() => useAgents());
    expect(result.current.rows.map((row) => row.id)).toEqual(["e", "d", "c", "b", "a"]);
  });

  it("orders_the_rows_inside_one_group_by_the_longest_run_first", () => {
    // Longest first inside a group, which puts the work that has been going on unattended
    // at the top of the group that is asking about it.
    seed([
      thread({ id: "short", state: "executing", events: [event(at(MINUTE)), event(at(0))] }),
      thread({ id: "long", state: "executing", events: [event(at(30 * MINUTE)), event(at(0))] }),
    ]);
    const { result } = renderHook(() => useAgents());
    expect(result.current.rows.map((row) => row.id)).toEqual(["long", "short"]);
  });

  it("sorts_a_row_nobody_timed_under_every_row_that_has_one", () => {
    // An absent duration is not a short one. A Thread read back from the database has no
    // events until it is opened, so it has no span, and sorting it as zero would put every
    // stored row at the bottom of its group as though it had barely run.
    seed([
      thread({ id: "untimed", state: "executing", events: [] }),
      thread({ id: "timed", state: "executing", events: [event(at(MINUTE)), event(at(0))] }),
    ]);
    const { result } = renderHook(() => useAgents());
    expect(result.current.rows.map((row) => row.id)).toEqual(["timed", "untimed"]);
    expect(result.current.rows[1]!.duration).toBe("not recorded");
  });
});

describe("which deadline a waiting answer is under", () => {
  it("says_an_agent_waits_for_as_long_as_you_take_when_nothing_holds_the_call", () => {
    // `holds_until` absent is the ACP gate and the `can_use_tool` bridge, both of which
    // block on the answer. It is the only thing on a request that separates the two kinds.
    seed([thread({ state: "waiting_for_permission" })], {
      pendingApprovals: [request({ holds_until: null })],
    });
    const { result } = renderHook(() => useAgents());
    expect(result.current.decisions[0]!.deadline.word).toBe("waits for your answer");
    expect(result.current.rows[0]!.deadline?.word).toBe("waits for your answer");
  });

  it("names_the_hook_and_its_three_and_a_half_seconds_when_one_is_set", () => {
    seed([thread({ state: "waiting_for_permission" })], {
      pendingApprovals: [
        request({ holds_until: new Date(Date.now() + 3_000).toISOString() }),
      ],
    });
    const { result } = renderHook(() => useAgents());
    expect(result.current.decisions[0]!.deadline.word).toBe("held about 3.5 seconds");
    expect(result.current.decisions[0]!.deadline.why).toContain("3.5 seconds");
    // And the row is not marked late, because the answer still reaches it.
    expect(result.current.decisions[0]!.tooLate).toBeNull();
  });

  it("says_it_is_too_late_rather_than_counting_a_deadline_down", () => {
    // Never a countdown: a number ticking towards zero would be Tervin narrating a race it
    // has already lost in most cases, since a queue is read at human speed.
    seed([thread({ state: "waiting_for_permission" })], {
      pendingApprovals: [request({ holds_until: new Date(Date.now() - MINUTE).toISOString() })],
    });
    const { result } = renderHook(() => useAgents());
    expect(result.current.decisions[0]!.deadline.word).toBe("not answered in time");
    expect(result.current.decisions[0]!.tooLate).not.toBeNull();
    // The buttons stay: the decision is still recorded and still meets the agent's retry.
    expect(result.current.decisions[0]!.approve.disabled).toBeFalsy();
  });

  it("gives_a_row_holding_two_requests_the_deadline_of_the_one_already_past", () => {
    // The weakest of the things waiting decides, the way `threadStatus` picks
    // enforceability: the request whose answer no longer stops anything is what the row has
    // to say, and averaging the two would describe neither.
    seed([thread({ state: "waiting_for_permission" })], {
      pendingApprovals: [
        request({ id: "open", holds_until: null }),
        request({ id: "gone", holds_until: new Date(Date.now() - MINUTE).toISOString() }),
      ],
    });
    const { result } = renderHook(() => useAgents());
    expect(result.current.rows[0]!.deadline?.word).toBe("not answered in time");
  });

  it("draws_no_deadline_at_all_on_a_row_with_nothing_waiting", () => {
    seed([thread({ state: "executing" })]);
    const { result } = renderHook(() => useAgents());
    expect(result.current.rows[0]!.deadline).toBeNull();
  });
});

describe("the cost walk", () => {
  it("reports_the_newest_snapshot_a_runtime_priced_and_not_the_first", () => {
    seed([
      thread({
        events: [
          costEvent(at(2 * MINUTE), { total_cost_usd: 0.4 }),
          costEvent(at(MINUTE), { total_cost_usd: 1.25 }),
        ],
      }),
    ]);
    const { result } = renderHook(() => useAgents());
    expect(result.current.rows[0]!.cost).toBe("$1.25");
  });

  it("says_nothing_rather_than_zero_where_the_snapshot_priced_nothing", () => {
    // An absent field is absent rather than zero: a provider that does not price its turns
    // omits it, and `$0.00` would be Tervin saying the turn was free.
    seed([thread({ events: [costEvent(at(MINUTE), { input_tokens: 4200 })] })]);
    const { result } = renderHook(() => useAgents());
    expect(result.current.rows[0]!.cost).toBe("not reported");
    expect(result.current.rows[0]!.costWhy).toContain("does not price its turns");
  });

  it("says_nothing_for_a_thread_whose_events_are_still_on_disk", () => {
    seed([thread({ storedOnly: true, events: [] })]);
    const { result } = renderHook(() => useAgents());
    expect(result.current.rows[0]!.cost).toBe("not reported");
  });
});

describe("rows read back after a webview reload (#427)", () => {
  it("a_thread_the_host_still_holds_is_interrupted_and_not_forgotten_before_anybody_opens_it", async () => {
    const row = (id: string) => ({
      id, agent: { runtime_id: "codex", display_name: "Codex" }, state: "executing", task_title: id,
      cwd: "/repo", created_at: at(MINUTE), updated_at: at(MINUTE), has_plan: false,
    });
    ipc.mockImplementation(async (command: string, args: { threadId: string }) => {
      if (command === "threads_recent") return [row("held"), row("gone")];
      if (command !== "thread_info") throw new Error(`Unexpected IPC: ${command}`);
      return args.threadId === "held"
        ? { thread_id: "held", profile_id: "p1", running: true, accepts_input: true, turn_active: true,
            metadata: {}, permissions: {}, capabilities: { interrupt: { level: "supported" } },
            placement: {
              kind: "isolated", tier: "worktree",
              worktree: { path: "/wt/held", cwd: "/wt/held", repo: "/repo", branch: "tervin/held" },
            } }
        : null;
    });
    await useWorkspace.getState().loadRecentThreads();
    await vi.waitFor(() => expect(useWorkspace.getState().threads.held!.info).not.toBeNull());

    const { result } = renderHook(() => useAgents());
    const of = (id: string) => result.current.rows.find((r) => r.id === id)!;
    expect(of("held").group).toBe("running");
    expect(of("held").stop).not.toBeNull();
    expect(of("held").kebab.map((item) => item.label)).not.toContain("Forget");
    expect(of("held").isolation).toBe("Worktree");
    expect(of("held").titleWhy).toContain("tervin/held");
    expect(of("gone").isolation).toBe("not recorded");
    // The one whose session went is a record, as before.
    expect(of("gone").stop).toBeNull();
    expect(of("gone").kebab.map((item) => item.label)).toContain("Forget");

    // Once it ends it is one too, and its worktree may be gone with it.
    expect(of("held").terminal).not.toBeNull();
    ipc.mockImplementation(async () => null);
    await act(() => useWorkspace.getState().refreshThreadInfo("held"));
    expect(of("held").isolation).toBe("not recorded");
    expect(of("held").terminal).toBeNull();
  });
});

describe("the three columns that are an absence first", () => {
  it("the_isolation_column_reads_the_threads_own_tier_and_not_recorded_without_one", () => {
    const placed = (id: string, tier: string) =>
      thread({
        id,
        placement: {
          kind: "isolated",
          tier,
          worktree: { path: `/repo/wt/${id}`, cwd: `/repo/wt/${id}`, repo: "/repo", branch: id },
        } as unknown as ThreadView["placement"],
      });
    seed([placed("boxed", "container"), placed("sandboxed", "gvisor"), placed("plain", "worktree"), thread({ id: "unplaced", state: "idle" })]);
    const { result } = renderHook(() => useAgents());
    const by = new Map(result.current.rows.map((row) => [row.id, row]));
    expect(by.get("boxed")!.isolation).toBe("Container");
    expect(by.get("sandboxed")!.isolation).toBe("gVisor");
    expect(by.get("plain")!.isolation).toBe("Worktree");
    expect(by.get("unplaced")!.isolation).toBe("not recorded");
  });

  it("names_the_isolation_tervin_placed_and_refuses_to_guess_one_it_did_not", () => {
    seed([
      thread({
        id: "own",
        placement: {
          kind: "worktree",
          worktree: { path: "/repo/wt/thr", branch: "thread/one" },
        } as unknown as ThreadView["placement"],
      }),
      thread({
        id: "shared",
        state: "completed",
        placement: {
          kind: "shared",
          reason: "The project is not a git repository.",
        } as unknown as ThreadView["placement"],
      }),
      thread({ id: "unplaced", state: "idle" }),
    ]);
    const { result } = renderHook(() => useAgents());
    const by = new Map(result.current.rows.map((row) => [row.id, row]));
    expect(by.get("own")!.isolation).toBe("Worktree");
    expect(by.get("shared")!.isolation).toBe("Shared");
    // Null rather than "Worktree": Tervin did not place this Thread, so where its edits
    // land is not something it watched being decided.
    expect(by.get("unplaced")!.isolation).toBe("not recorded");
    expect(by.get("unplaced")!.isolationClass).toBe("meta dim");
  });

  it("the_role_word_is_the_threads_role_and_never_the_profile_or_the_runtime_id", () => {
    // Spec 005, FR-006: a Thread has a Role of its own now, the host's record of the board
    // launch. A profile names a configuration and a runtime id a program; neither is a job.
    seed([
      thread({
        id: "named",
        profileId: "p1",
        role: { id: "role_7f", name: "Tester", glyph: null, colour: "#4ADE80" },
      }),
      thread({ id: "bare", profileId: "p1" }),
    ], {
      agents: {
        profiles: [
          { id: "p1", name: "Reviewer", runtime_id: "claude-code" },
        ],
      } as unknown as api.AgentsOverview,
    });
    const { result } = renderHook(() => useAgents());
    const by = new Map(result.current.rows.map((row) => [row.id, row]));
    expect(by.get("named")!.roleWord).toBe("Tester");
    expect(by.get("named")!.role).toBeNull();
    expect(by.get("bare")!.roleWord).toBe("no role");
    expect(by.get("bare")!.role).toBeNull();
    // The profile is still the agent's name, and it is not the role.
    expect(by.get("bare")!.agent).toBe("Reviewer");
  });

  it("says_no_spec_on_every_row_because_nothing_in_this_build_writes_one", () => {
    seed([thread({})]);
    const { result } = renderHook(() => useAgents());
    expect(result.current.rows[0]!.spec).toBe("no spec");
    expect(result.current.rows[0]!.specWhy).toContain("phase 3");
  });
});

describe("the words an absence is drawn as", () => {
  it("draws_a_phrase_in_every_unobserved_cell_and_never_a_zero_or_a_dash", () => {
    // The three phrases, asserted where they are decided, so `$0.00` or `0s` could not
    // arrive at a call site unnoticed: a cost of zero is a claim that the turn was free and
    // a duration of zero is a claim that the work took no time, and neither is what an
    // absence means. A dash would be worse than either, because it reads as a value
    // somebody chose.
    seed([thread({ id: "bare", state: "idle", events: [] })]);
    const { result } = renderHook(() => useAgents());
    const row = result.current.rows[0]!;
    expect(row.duration).toBe("not recorded");
    expect(row.cost).toBe("not reported");
    expect(row.isolation).toBe("not recorded");
    for (const cell of [row.duration, row.cost, row.isolation]) {
      expect(cell, "an unobserved cell was drawn as a number").not.toMatch(/\d/);
      expect(cell, "an unobserved cell was drawn as a dash").not.toMatch(/^[-\u2013]$/);
    }
    // And each says why, because a phrase with no reason behind it is a shrug.
    expect(row.durationWhy).toContain("no two ends");
    expect(row.costWhy).toContain("does not price its turns");
    expect(row.isolationWhy).toContain("did not place");
  });

  it("counts_one_observed_event_as_no_interval_rather_than_as_no_time", () => {
    // A Thread that stopped after saying one thing has a first event and a last event that
    // are the same event. Measuring between them gave `0.0s`, which reads as a run that
    // took no time rather than as a run nobody timed.
    seed([
      thread({ id: "once", state: "completed", events: [event(at(MINUTE))] }),
      thread({ id: "twice", state: "completed", events: [event(at(MINUTE)), event(at(0))] }),
    ]);
    const { result } = renderHook(() => useAgents());
    const by = new Map(result.current.rows.map((row) => [row.id, row]));
    expect(by.get("once")!.duration).toBe("not recorded");
    // The other one is a real interval and is drawn as one, so the claim above is about the
    // single event rather than about the column having stopped working.
    expect(by.get("twice")!.duration).toBe("1m 00s");
  });

  it("keeps_a_live_thread_measurable_from_one_event_because_the_other_end_is_the_clock", () => {
    // The exception, and it is not an inconsistency: a running Thread's last thing has not
    // finished, so the second end of the interval is now, which is observed.
    seed([thread({ id: "live", state: "executing", events: [event(at(90_000))] })]);
    const { result } = renderHook(() => useAgents());
    expect(result.current.rows[0]!.duration).toMatch(/^1m \d\ds$/);
  });
});

describe("the state word and its suffix", () => {
  it("writes_the_observed_suffix_into_the_label_rather_than_leaving_it_to_a_call_site", () => {
    // The honesty rule's own marker, and it is part of the word rather than a decoration a
    // component adds: a call site that composes it is a call site that can leave it off.
    // A request Tervin watched go past rather than held, which is `enforceableFor`'s first
    // arm: the weakest of the things waiting is what the word has to describe.
    seed([thread({ id: "seen", state: "waiting_for_permission" })], {
      pendingApprovals: [request({ thread_id: "seen", interceptable: false })],
    });
    const { result } = renderHook(() => useAgents());
    expect(result.current.rows[0]!.pill.label).toBe("waiting for permission · observed");
  });

  it("leaves_the_suffix_off_a_thread_tervin_actually_holds", () => {
    seed([thread({ id: "held", state: "executing" })]);
    const { result } = renderHook(() => useAgents());
    expect(result.current.rows[0]!.pill.label).toBe("executing");
  });
});

describe("what the heading counts", () => {
  it("counts_agents_rather_than_decisions_and_says_which_at_zero", () => {
    // Three sentences at zero rather than one: "none", "not read yet" and "could not be
    // read" are different claims, and only the first is news.
    expect(agentsHeading([], "loaded")).toBe("No agents yet");
    expect(agentsHeading([], "pending")).toBe("Reading what this project has run");
    expect(agentsHeading([], "failed")).toBe("What this project has run could not be read");
    expect(
      agentsHeading([thread({ id: "a", state: "waiting_for_permission" }), thread({ id: "b" })], "loaded"),
    ).toBe("1 of 2 agents needs you");
  });
});

describe("the sentence for a reach nobody worked out", () => {
  it("takes_the_unknown_reach_sentence_from_the_catalogue_rather_than_from_a_call_site", () => {
    // `inbox.reach.none` is on `UNSHORTENABLE`, because the short form of it ("no paths")
    // is a claim that the command touches nothing and the true claim is that nothing
    // looked. A literal at a call site is outside that guard.
    seed([thread({ state: "waiting_for_permission" })], {
      pendingApprovals: [request({ blast: undefined })],
    });
    const { result } = renderHook(() => useAgents());
    expect(result.current.decisions[0]!.reach).toBeNull();
    expect(result.current.decisions[0]!.reachNone).toBe(
      "Tervin found no paths here, so where it reaches is not known.",
    );
  });
});

describe("the queue's order", () => {
  it("ranks_by_what_a_request_reaches_and_puts_an_unknown_reach_above_them_all", () => {
    // The bottom of a queue ordered by reach is where the narrowest requests sit, and a
    // request nothing could classify is not narrow: nothing looked.
    seed([thread({ state: "waiting_for_permission" })], {
      pendingApprovals: [
        request({
          id: "narrow",
          action: "rm -rf ./build",
          blast: {
            named: [
              {
                text: "./build",
                resolved: "/repo/build",
                reach: "inside_worktree",
                recursive: true,
              },
            ],
            widenings: [],
          },
        }),
        request({
          id: "wide",
          action: "rm -rf /usr/local/lib",
          blast: {
            named: [
              {
                text: "/usr/local/lib",
                resolved: "/usr/local/lib",
                reach: "system_root",
                recursive: true,
              },
            ],
            widenings: [],
          },
        }),
        request({ id: "unknown", action: "chmod -R 777 vendor", blast: undefined }),
      ],
    });
    const { result } = renderHook(() => useAgents());
    expect(result.current.decisions.map((row) => row.id)).toEqual(["unknown", "wide", "narrow"]);
  });
});

describe("filtering by role (spec 010 T041)", () => {
  it("filtering_by_a_role_keeps_only_threads_launched_as_that_role_and_says_which_role_is_on", () => {
    const coder: api.ThreadRole = { id: "role_coder", name: "Coder", glyph: "coder", colour: "#000000" };
    const tester: api.ThreadRole = { id: "role_tester", name: "Tester", glyph: "tester", colour: "#000000" };
    seed(
      [
        thread({ id: "a", role: coder }),
        thread({ id: "b", state: "completed", role: tester }),
        thread({ id: "c", state: "completed", role: coder }),
        // No role: in no role's list, as the Roles view has it in no node.
        thread({ id: "d" }),
      ],
      { pendingApprovals: [request({ id: "req_a", thread_id: "a" }), request({ id: "req_b", thread_id: "b" })] },
    );
    act(() => useWorkspace.getState().setAgentsRoleFilter({ id: "role_coder", name: "Coder" }));
    const { result } = renderHook(() => useAgents());
    // All three groups narrow: the requests waiting on you, the running and the finished.
    expect(result.current.rows.map((row) => row.id).sort()).toEqual(["a", "c"]);
    expect(result.current.decisions.map((decision) => decision.id)).toEqual(["req_a"]);
    expect(result.current.roleFilter?.label).toBe("Showing Threads launched as Coder");
    // A visible way out, and pressing it shows every Thread again.
    act(() => result.current.roleFilter!.clear.onClick!());
    expect(result.current.roleFilter).toBeNull();
    expect(result.current.rows).toHaveLength(4);
  });
});

describe("circuit-breaker's phase on a running agent (spec 022)", () => {
  const under = async (phases: api.BreakerPhase[], over: Partial<ThreadView> = {}) => {
    ipc.mockImplementation(async (command: string) => {
      if (command === "circuit_breaker_phases") return phases;
      throw new Error(`Unexpected IPC: ${command}`);
    });
    seed([thread({ id: "t", state: "executing", ...over })]);
    const { result } = renderHook(() => useAgents());
    await act(async () => {});
    return result.current.rows[0]!.activity!;
  };
  const since = new Date(2026, 0, 2, 10, 41).toISOString();
  const observe = { thread_id: "t", state: "OBSERVE", since, problem: null };

  it("the_phase_is_the_first_clause_of_the_doing_text", async () => {
    expect(await under([observe])).toMatch(/^OBSERVE since .*10:41, circuit-breaker · [A-Z]/);
  });
  it("no_session_adds_no_clause", async () => {
    expect(await under([])).not.toContain("circuit-breaker");
    expect(await under([{ ...observe, thread_id: "another" }])).not.toContain("circuit-breaker");
  });
  it("a_host_that_never_asks_reads_observed", async () => {
    expect(await under([observe], { permissions: { tervin_can_intercept: false } as ThreadView["permissions"] })).toMatch(/circuit-breaker · observed · /);
  });
  it("the_clause_never_names_a_phase_the_status_did_not_return", async () => {
    const said = await under([{ ...observe, state: null, since: null, problem: "`cb` is not installed" }]);
    expect(said).toMatch(/^circuit-breaker session open; `cb` could not be asked · /);
    expect(said).not.toMatch(/OBSERVE|VERIFY/);
  });
});

it("the_last_message_is_the_agents_own_and_not_its_reasoning_or_a_subagents", () => {
  const said = (text: string, over = {}) => event(at(0), { payload: { type: "agent.message", text, ...over } });
  expect(lastMessage(thread({ events: [
    said("the root's report"),
    said("a subagent's words", { parent_tool_use_id: "toolu_1" }),
    said("a thought", { is_reasoning: true }),
  ] }))).toBe("the root's report");
});
