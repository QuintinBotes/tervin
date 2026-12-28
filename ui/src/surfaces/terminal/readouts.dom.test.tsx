/**
 * @vitest-environment jsdom
 *
 * The readouts and the three controls the status bar carried.
 *
 * The bar under the terminal well was removed in spec 048's phase 3. What it said about one
 * pane is in that pane's header (`app.panefacts.dom.test.tsx` and `app.panehead.dom.test.tsx`
 * hold those through the real app), and what is left here is what `Readouts.tsx` still
 * draws: the two tool versions, the model, the cost, the disclosure level and the machine's
 * load, plus the background-task field, the way back from a reveal and the inspector toggle.
 *
 * Every claim is the same claim in a different field: what is drawn is derived from the
 * store on render, and a field with nothing behind it draws nothing. A `$0.00` for a runtime
 * that reports no price is the kind of thing that reads as working software and is a claim
 * Tervin cannot support.
 *
 * Each is mounted on its own rather than through the whole workspace. They are functions of
 * the store and of the host calls spied on below, and mounting `App` to reach them would
 * put an xterm instance behind assertions about a line of text. Whether the header draws
 * `Readouts` at all, which quiet chrome decides, is a claim about `PaneHead` and is held in
 * `app.panefacts.dom.test.tsx`.
 *
 * The two pure-data readings the header draws from, `isolationOf` and `modeOf`, are tested
 * here as functions of a Thread because they are the part of those claims that is not
 * layout.
 *
 * ## Where the cost fixtures come from
 *
 * `cost.updated` carries `CostSnapshot` from `crates/tervin-core/src/events.rs`, whose
 * every field is `skip_serializing_if = "Option::is_none"`, so a figure the runtime did
 * not report is *absent from the JSON*, not null and not zero. The fixtures below are
 * the two adapters as they actually behave: Claude Code fills the token fields and
 * `total_cost_usd` (`claude/normalize.rs`, `ingest_result`), and Codex fills the token
 * fields with `total_cost_usd: None` because it reports usage and not money
 * (`codex/normalize.rs`, `TurnCompleted`). The field names are transcribed across a seam
 * no compiler checks, which is why they are written out here in full rather than built by
 * a helper that could quietly agree with a mistake.
 */

import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render } from "@testing-library/react";
import * as api from "../../lib/api";
import {
  DEFAULT_APPEARANCE,
  appearanceFromStored,
  useKeymap,
  useWorkspace,
  type ThreadView,
} from "../../lib/store";
import { DEFAULT_DISCLOSURE } from "../../lib/disclosure";
import {
  BackgroundTasks,
  InspectorToggle,
  MACHINE_POLL_MS,
  Readouts,
  ReturnLink,
} from "./Readouts";
import { isolationOf, modeOf } from "./panefacts";

const THREAD = "thr_bar";

/** Every capability, with `cost_reporting` set to whatever the test is about. */
function capabilities(cost: api.CapabilityLevel): api.Capabilities {
  const unknown: api.CapabilityLevel = { level: "unknown" };
  return {
    tier: "structured",
    plan_mode: unknown,
    resume: unknown,
    fork: { level: "unknown" }, hold: { level: "unknown" }, compact: { level: "unknown" },
    tool_events: unknown,
    file_edits: unknown,
    native_permission_bridge: unknown,
    mcp: unknown,
    hooks: unknown,
    subagents: unknown,
    reasoning_text: unknown,
    image_input: unknown,
    cost_reporting: cost,
    model_selection: unknown,
    remote_execution: unknown,
    multi_turn: unknown,
    concurrent_turns: unknown,
    steer: unknown,
    channel_relay: unknown,
    skills: unknown,
    interrupt: unknown,
  };
}

/** Session facts as `thread_info` returns them. */
function info(
  metadata: Partial<api.SessionMetadata> = {},
  cost: api.CapabilityLevel = { level: "unknown" },
): api.ThreadInfo {
  return {
    thread_id: THREAD,
    profile_id: "p1",
    runtime_id: "claude-code",
    running: true,
    // A live Claude session: the next prompt continues it, and it refuses nothing.
    accepts_input: true,
    turn_active: false,
    metadata: {
      resume_id: null,
      model: null,
      permission_mode: null,
      runtime_version: null,
      tools: [],
      mcp_servers: [],
      slash_commands: [],
      instruction_sources: [],
      hook_runs: [],
      modes: [],
      ...metadata,
    },
    permissions: { mode: "", tervin_can_intercept: true, explanation: "", denials: [] },
    capabilities: capabilities(cost),
    diagnostics: [], placement: { kind: "shared", path: "/fixture", reason: "asked" },
  };
}

/** A Thread as the store holds one. */
function thread(over: Partial<ThreadView> = {}): ThreadView {
  return {
    id: THREAD,
    profileId: "p1",
    runtimeId: "claude-code",
    title: "apply the pending migration",
    state: "executing",
    events: [],
    capabilities: null,
    permissions: null,
    paneId: null,
    info: null,
    ...over,
  };
}

/** A `cost.updated`, carrying exactly the fields the runtime reported and no others. */
function costUpdated(snapshot: Record<string, number>): api.TervinEvent {
  return {
    id: `evt_${Math.random().toString(36).slice(2)}`,
    thread_id: THREAD,
    ts: new Date().toISOString(),
    agent: { runtime_id: "claude-code", display_name: "Claude Code", tier: "1" },
    project: "proj",
    cwd: "/Users/dev/proj",
    summary: "Usage updated",
    raw: null,
    links: [],
    payload: { type: "cost.updated", snapshot },
  };
}

/** The readouts, mounted over whatever the test put in the store. */
function readouts(): HTMLElement {
  const { container } = render(<Readouts paneId="pane_1" />);
  const el = container.querySelector<HTMLElement>('[data-testid="readouts"]');
  if (!el) throw new Error("the readouts are not on screen");
  return el;
}

/** What one slot says, or null where the slot drew nothing at all. */
function slot(el: HTMLElement, testid: string): string | null {
  return el.querySelector(`[data-testid="${testid}"]`)?.textContent ?? null;
}

beforeEach(() => {
  // Every readout test mounts the machine's load and the versions, which ask the host.
  // Answered with a promise that never settles unless the test settles it, so a test about
  // the cost is not also a test about an IPC call it did not make, and so no assertion in
  // this file depends on whether that call happened to have landed. `restoreMocks` in
  // `vite.config.ts` puts it back after each one.
  vi.spyOn(api, "systemLoad").mockReturnValue(new Promise<api.SystemLoad>(() => {}));
  // This one is asked exactly once per mount rather than on a timer, so a test that let it
  // settle would be asserting over fields it never asked about, including the two absence
  // sentences, which are the longest strings this line can hold.
  vi.spyOn(api, "toolchain").mockReturnValue(new Promise<api.Toolchain>(() => {}));

  useWorkspace.setState({
    // All four switched on, so each claim below is about the field and not the switch;
    // "each of the four has its own switch" turns them off one at a time.
    appearance: { ...DEFAULT_APPEARANCE, readouts: { ...DEFAULT_APPEARANCE.readouts, tokens: true, cost: true, load: true, versions: true } },
    threads: {},
    activeThreadId: null,
    pendingApprovals: [],
    tasks: [],
    notices: [],
    panes: {},
    inspectorOpen: false,
    inspectorForceClosed: false,
    // A reveal left behind by one test draws a `Back to ...` in the next test's controls,
    // which is a control that test never asked for.
    returnPlace: null,
    // A level left behind by one test would name itself in the next one's readout.
    disclosure: DEFAULT_DISCLOSURE,
  });
});

afterEach(cleanup);

describe("the cost and the model", () => {
  it("shows_no_cost_at_all_for_a_runtime_that_has_reported_none", () => {
    useWorkspace.setState({
      threads: {
        [THREAD]: thread({
          info: info(
            { model: "claude-opus-4" },
            { level: "unsupported", reason: "ACP reports no usage" },
          ),
        }),
      },
      activeThreadId: THREAD,
    });
    const el = readouts();

    expect(slot(el, "bar-cost")).toBeNull();
    // And nothing that looks like money anywhere else in the line, which is the failure a
    // missing element would still allow: a zero rendered into a neighbouring slot.
    expect(el.textContent).not.toContain("$");
    expect(el.textContent).not.toContain("tok");
    // The model beside it is drawn, which is what makes the absence above a statement
    // about cost rather than about readouts that have stopped reading the session at all.
    expect(slot(el, "bar-model")).toBe("claude-opus-4");
  });

  it("shows_no_cost_for_a_runtime_that_promises_one_until_it_has_actually_reported_it", () => {
    // The honesty rule in the direction that is easy to get wrong. `supported` is a
    // declaration; a snapshot is the thing itself, and the readout draws the second.
    useWorkspace.setState({
      threads: { [THREAD]: thread({ info: info({}, { level: "supported" }) }) },
      activeThreadId: THREAD,
    });
    expect(slot(readouts(), "bar-cost")).toBeNull();
  });

  it("puts_the_numbers_a_session_reported_into_the_readout_and_adds_up_only_the_fields_it_sent", () => {
    useWorkspace.setState({
      threads: {
        [THREAD]: thread({
          events: [
            costUpdated({ input_tokens: 12_000, output_tokens: 3400 }),
            // The newest snapshot is the current one; a Thread accumulates one per turn.
            costUpdated({
              input_tokens: 14_000,
              output_tokens: 4200,
              cache_read_tokens: 2000,
              total_cost_usd: 0.0342,
            }),
          ],
          info: info({}, { level: "supported" }),
        }),
      },
      activeThreadId: THREAD,
    });
    const el = readouts();

    expect(slot(el, "bar-cost")).toBe("20.2k tok · $0.03");
    // The composition is inspectable rather than asserted: `cache_write_tokens` was not
    // sent, so it is in neither the sum nor the breakdown.
    expect(el.querySelector("[data-testid='bar-cost']")?.getAttribute("title")).toBe(
      "Reported by this session:\n14,000 input\n4,200 output\n2,000 cache read",
    );
  });

  it("never_turns_a_token_count_into_a_price", () => {
    // Codex's shape: usage without money. A readout that filled in `$0.00` here would be
    // reporting a free turn, which is a claim about billing nobody made.
    useWorkspace.setState({
      threads: {
        [THREAD]: thread({ events: [costUpdated({ input_tokens: 812, output_tokens: 96 })] }),
      },
      activeThreadId: THREAD,
    });
    const el = readouts();

    expect(slot(el, "bar-cost")).toBe("908 tok");
    expect(el.textContent).not.toContain("$");
  });

  it("adds_a_codex_turn_up_to_the_tokens_it_processed_and_not_to_one_bucket_twice", () => {
    // The readout adds the four token fields, which is only sound because `CostSnapshot`
    // makes them disjoint by contract. Codex is the adapter that has to do work to keep
    // that contract: OpenAI counts the cached prefix *inside* `input_tokens`, so this
    // fixture is `codex/normalize.rs`'s own, `{input_tokens: 1200, output_tokens: 340,
    // cached_input_tokens: 900}`, after the adapter has taken the cached 900 back out.
    // Read straight across it would render `2.4k tok` for a turn that processed 1,540, a
    // 58% overstatement presented as an observed measurement.
    useWorkspace.setState({
      threads: {
        [THREAD]: thread({
          events: [costUpdated({ input_tokens: 300, output_tokens: 340, cache_read_tokens: 900 })],
        }),
      },
      activeThreadId: THREAD,
    });
    const el = readouts();

    expect(slot(el, "bar-cost")).toBe("1.5k tok");
    expect(el.querySelector("[data-testid='bar-cost']")?.getAttribute("title")).toBe(
      "Reported by this session:\n300 input\n340 output\n900 cache read",
    );
  });

  it("writes_a_cost_too_small_to_round_to_a_cent_as_less_than_one_and_never_as_zero", () => {
    useWorkspace.setState({
      threads: { [THREAD]: thread({ events: [costUpdated({ total_cost_usd: 0.0021 })] }) },
      activeThreadId: THREAD,
    });
    expect(slot(readouts(), "bar-cost")).toBe("<$0.01");
  });

  it("reads_the_panes_own_thread_before_the_focused_one", () => {
    // A model and a cost from some other session beside this pane's facts would change
    // subject halfway along the line.
    useWorkspace.setState({
      threads: {
        [THREAD]: thread({ info: info({ model: "claude-opus-4" }) }),
        thr_other: thread({ id: "thr_other", info: info({ model: "gpt-5" }) }),
      },
      activeThreadId: "thr_other",
      panes: {
        pane_1: {
          id: "pane_1",
          title: "Shell",
          cwd: "/Users/dev/proj",
          threadId: THREAD,
          exited: false,
          exitCode: null,
          bell: false,
        },
      },
    });
    expect(slot(readouts(), "bar-model")).toBe("claude-opus-4");
  });

  it("renders_no_element_for_a_field_with_nothing_behind_it_rather_than_an_empty_one", () => {
    // The rule in one assertion, over the whole line at once. An empty workspace has no
    // session and no cost, and the versions and the load have not been answered, so every
    // one of those is absent from the tree rather than present and blank: a slot drawn with
    // nothing in it is a gap in a line read left to right.
    const drawn = [...readouts().querySelectorAll("[data-testid]")].map((node) =>
      node.getAttribute("data-testid"),
    );

    expect(drawn).toEqual([]);
  });
});

/**
 * What the pane header says about where an agent's edits land and what mode it is in.
 *
 * The isolation indicator is the first field on that line that is about the *agent's* tree
 * rather than the pane's. The only tier the product can observe is the worktree
 * `git-service` cuts, so the honest reading is one tier or nothing. These are functions of
 * a Thread; how the header words them is `app.panefacts.dom.test.tsx`.
 */
describe("isolationOf and modeOf, the readings the pane header draws from", () => {
  /** A Thread Tervin cut a worktree for, working inside it. */
  const ISOLATED: api.ThreadPlacement = {
    kind: "isolated",
    tier: "worktree" as const,
    worktree: {
      path: "/Users/dev/Library/Application Support/tervin/worktrees/thr_bar",
      cwd: "/Users/dev/Library/Application Support/tervin/worktrees/thr_bar",
      repo: "/Users/dev/proj",
      branch: "tervin/thr_bar",
    },
  };

  it("says_Worktree_for_a_Thread_Tervin_cut_one_for_and_nothing_has_contradicted", () => {
    const isolation = isolationOf(thread({ placement: ISOLATED }));

    expect(isolation?.tier).toBe("Worktree");
    // The tier is one word and the sentence behind it is the placement note's, so the
    // header never becomes a second vocabulary for where an agent's edits land.
    expect(isolation?.note.claim).toContain("its own worktree on tervin/thr_bar");
    // And the checkout itself, in full. One word cannot carry it, and it is the fact that
    // tells one Thread's worktree from another's.
    expect(isolation?.path).toBe(
      "/Users/dev/Library/Application Support/tervin/worktrees/thr_bar",
    );
  });

  it("a_container_thread_reads_container_and_a_thread_with_no_placement_reads_nothing", () => {
    // Spec 008: the isolated arm names the tier the launch ran in, so a container launch is
    // never called a worktree. Moved from the status bar's band when the bar was removed.
    expect(isolationOf(thread({ placement: { ...ISOLATED, tier: "container" } }))?.tier).toBe(
      "Container",
    );
    expect(isolationOf(thread({ placement: undefined }))).toBeNull();
  });

  it("names_the_other_tier_as_the_place_it_is_rather_than_as_a_word_with_the_subject_missing", () => {
    // "Project directory" and not the Deck's "Shared". The Deck has a column header to
    // supply the subject and the header has none, so "Shared" there leaves the question
    // in the word: shared with whom. It is also what the switch behind it is called, so
    // the control and the statement of its consequence name one place.
    const isolation = isolationOf(
      thread({
        placement: {
          kind: "shared",
          path: "/Users/dev/proj",
          reason: "This directory is not a git repository, so there was no worktree to cut.",
        },
      }),
    );

    expect(isolation?.tier).toBe("Project directory");
    // Tervin's own reason for sharing, not one the header wrote: sharing happens because it
    // was asked for, because the directory is not a repository, because the repository has
    // no commits, or because git refused, and those are four different sentences.
    expect(`${isolation?.note.claim}\n${isolation?.note.detail}`).toContain(
      "This directory is not a git repository",
    );
    expect(isolation?.path).toBe("/Users/dev/proj");
  });

  it("does_not_withhold_a_shared_tier_because_the_runtime_reported_a_different_directory", () => {
    // The asymmetry, asserted rather than left to the comment. The isolated arm is
    // withheld when the runtime contradicts it, because that claim is the one that can
    // over-promise. Sharing promises nothing, so there is nothing a contradiction could
    // take away, and withholding it would replace a true statement with a blank.
    const isolation = isolationOf(
      thread({
        placement: {
          kind: "shared",
          path: "/Users/dev/proj",
          reason: "You asked for the project directory.",
        },
        info: info({ cwd: "/somewhere/else/entirely" }),
      }),
    );

    expect(isolation?.tier).toBe("Project directory");
  });

  it("says_nothing_where_no_checkout_was_watched_being_made_and_nothing_where_the_runtime_left_it", () => {
    // Two absences and one field. A Thread this window did not start has no placement at
    // all, and inventing one from the shape of a directory would be a claim about a
    // checkout nobody saw. A Thread whose runtime reports working somewhere else has a
    // placement and has contradicted it, which is the case `placementNote` exists for:
    // "Tervin cut a worktree" and "this agent's edits are isolated" are different
    // statements and only the first is Tervin's to make on its own.
    expect(isolationOf(thread())).toBeNull();
    expect(isolationOf(null)).toBeNull();
    expect(
      isolationOf(thread({ placement: ISOLATED, info: info({ cwd: "/Users/dev/proj" }) })),
    ).toBeNull();
  });

  it("shows_the_mode_the_running_session_is_in_not_the_one_the_next_thread_will_start_in", () => {
    // `activeMode` governs the *next* Thread; the picker that sets it says so beside
    // itself, and a header cannot. `modeOf` takes a Thread and nothing else, so the
    // setting cannot reach it, and this holds that: the store's value is set to the other
    // mode and the answer is still the session's.
    useWorkspace.setState({ activeMode: "plan" });
    const mode = modeOf(
      thread({
        info: info({
          permission_mode: "acceptEdits",
          modes: [
            { id: "plan", name: "Plan", description: "Proposes a plan and writes nothing." },
            {
              id: "acceptEdits",
              name: "Accept edits",
              description: "File edits go through without asking; commands still do.",
            },
          ],
        }),
      }),
    );

    expect(mode).toEqual({
      name: "accept edits",
      description: "File edits go through without asking; commands still do.",
    });
  });

  it("shows_a_mode_the_session_did_not_list_under_the_name_the_session_gave_it", () => {
    // A runtime is allowed to report a mode Tervin has no entry for. Renaming it to
    // something recognisable would be the interface inventing a state.
    expect(modeOf(thread({ info: info({ permission_mode: "danger-full-access" }) }))?.name).toBe(
      "danger-full-access",
    );
  });

  it("says_no_mode_where_the_session_reported_none", () => {
    expect(modeOf(thread({ info: info() }))).toBeNull();
    expect(modeOf(null)).toBeNull();
  });
});

/**
 * The runtime and the package manager at the left of the readouts.
 *
 * These two were absent for a reason the file's own header recorded as right at the time:
 * nothing in the tree read `node --version`, and a version drawn from nothing is the shape
 * of claim the honesty rule refuses. `tervin-app/src/toolchain.rs` is the source now, and
 * what these hold is the shape of what it may say: three sentences, with the two that are
 * not a version kept apart.
 */
describe("the two versions the readouts draw", () => {
  /** What the design's own strip reads. */
  function versions(over: Partial<api.Toolchain> = {}): api.Toolchain {
    return {
      node: { state: "version", text: "v22.11.0", note: "Reported by /opt/homebrew/bin/node itself." },
      pnpm: { state: "version", text: "10.32.1", note: "Reported by /opt/homebrew/bin/pnpm itself." },
      ...over,
    };
  }

  /** The readouts, with one answer from the host already delivered. */
  async function withVersions(chain: api.Toolchain): Promise<HTMLElement> {
    vi.spyOn(api, "toolchain").mockResolvedValue(chain);
    const el = readouts();
    // Asked on mount and answered on a microtask; nothing is drawn before it lands, which
    // is its own claim below.
    await act(async () => {});
    return el;
  }

  it("prints_what_each_program_printed_rather_than_a_version_written_here", async () => {
    const el = await withVersions(versions());

    // The `v` on one and not the other is the programs' own: `node --version` prints
    // `v22.11.0` and `pnpm --version` prints `10.32.1`. A readout that normalised either
    // would be inventing a version string rather than reporting one, and the two would
    // then disagree with what the user sees in their own shell.
    expect(slot(el, "bar-node")).toBe("node v22.11.0");
    expect(slot(el, "bar-pnpm")).toBe("pnpm 10.32.1");
    // Which install this came from, which is the only thing that tells two of them apart
    // on a machine with a version manager.
    expect(el.querySelector('[data-testid="bar-node"]')!.getAttribute("title")).toContain(
      "/opt/homebrew/bin/node",
    );
  });

  it("an_absence_it_observed_and_one_it_could_not_check_are_different_sentences", async () => {
    // The claim this whole field is most able to get wrong, and the most expensive one.
    // `not_installed` is an observation: the login shell answered and neither PATH has
    // it. `unknown` is "Tervin could not check", and drawing the first on the evidence of
    // the second is Tervin's own short PATH worded as the user's mistake, the defect
    // `tervin_core::binaries` exists to remove, one field along.
    const el = await withVersions(
      versions({
        node: { state: "not_installed", reason: "`node` is not installed: it is on neither Tervin's PATH nor your login shell's PATH." },
        pnpm: { state: "unknown", reason: "`pnpm` was not found on the PATH Tervin was started with, and your login shell's PATH could not be read ($SHELL is not set), so Tervin cannot tell whether it is installed." },
      }),
    );

    expect(slot(el, "bar-node")).toBe("node not installed");
    expect(slot(el, "bar-pnpm")).toBe("pnpm version unknown");
    // And the one that was not checked never says the word that means it was.
    expect(slot(el, "bar-pnpm")).not.toContain("not installed");
    expect(el.querySelector('[data-testid="bar-pnpm"]')!.getAttribute("title")).toContain(
      "cannot tell whether it is installed",
    );
  });

  it("a_version_holds_its_width_and_a_sentence_about_one_gives_way", async () => {
    // The rule the two load figures already carry, decided per state rather than per
    // field. `node v22...` is `CPU 5...`: 22.11.0 and 22.9.1 ellipse to the same string and
    // the reader has no way to tell which is installed. A sentence is prose, and prose
    // survives an ellipsis, so it shrinks like every other slot on the line.
    const el = await withVersions(
      versions({ pnpm: { state: "not_installed", reason: "`pnpm` is not installed." } }),
    );

    expect(el.querySelector<HTMLElement>('[data-testid="bar-node"]')!.className).toContain("flex-none");
    expect(el.querySelector<HTMLElement>('[data-testid="bar-pnpm"]')!.className).not.toContain("flex-none");
    // Both still ellipse with a title, which is the rule over every field and is
    // what keeps the shrink an ellipsis rather than a second line.
    for (const id of ["bar-node", "bar-pnpm"]) {
      const field = el.querySelector(`[data-testid="${id}"]`)!;
      expect(field.className, `${id} left the truncation rule`).toContain("text-ellipsis");
      expect(field.getAttribute("title"), `${id} has nothing to read the whole value from`).toBeTruthy();
    }
  });

  it("says_the_version_is_unknown_for_a_payload_the_interface_cannot_read", async () => {
    // The union in `api.ts` is written by hand and the host's enum is written in Rust,
    // and nothing compiles the two against each other. A renamed variant or a fourth arm
    // arrives as a shape this component has never seen; without an arm for it the switch
    // returns `undefined` and the readouts throw inside render. "Do not drop what you
    // cannot classify" is the rule, and the honest sentence is that the version is unknown.
    const el = await withVersions(
      versions({
        // Deliberately not a member of the union: this is the host being newer than the
        // interface, which no fixture that type-checks could otherwise express.
        node: { state: "throttled", retry_after: 30 } as unknown as api.ToolVersion,
      }),
    );

    expect(slot(el, "bar-node")).toBe("node version unknown");
    expect(slot(el, "bar-node")).not.toContain("not installed");
    // And the payload is kept rather than swallowed, so whoever looks can see what
    // actually arrived.
    expect(el.querySelector('[data-testid="bar-node"]')!.getAttribute("title")).toContain(
      "throttled",
    );
  });

  it("draws_nothing_at_all_until_the_host_has_answered", () => {
    // The default spy never settles, which is the state between mount and the answer. A
    // slot holding a dash is a gap in a line read left to right; one holding a version
    // nothing has reported yet is worse than that.
    const el = readouts();
    expect(el.querySelector('[data-testid="bar-node"]')).toBeNull();
    expect(el.querySelector('[data-testid="bar-pnpm"]')).toBeNull();
  });

  it("leads_the_line_in_the_order_the_design_draws_them", async () => {
    // The design's cluster is the runtime, the package manager, then what the session
    // reports, then the machine. Order is a claim the readouts can lose silently, a field
    // moved while editing the one beside it reads as working software, so it is held here
    // rather than in a comment.
    useWorkspace.setState({
      threads: {
        [THREAD]: thread({
          events: [costUpdated({ input_tokens: 14_000, total_cost_usd: 0.03 })],
          info: info({ model: "claude-opus-4" }, { level: "supported" }),
        }),
      },
      activeThreadId: THREAD,
    });
    vi.spyOn(api, "systemLoad").mockResolvedValue({
      cpu: { state: "observed", percent: 34, share: null },
      memory: { state: "observed", percent: 41, share: null },
    });
    const el = await withVersions(versions());

    const ids = [...el.querySelectorAll("[data-testid]")].map((n) => n.getAttribute("data-testid"));
    expect(ids).toEqual([
      "bar-node",
      "bar-pnpm",
      "bar-model",
      "bar-cost",
      "bar-cpu",
      "bar-ram",
    ]);
  });

  it("asks_once_rather_than_on_a_timer_because_a_version_is_not_a_measurement", async () => {
    vi.useFakeTimers();
    try {
      const asked = vi.spyOn(api, "toolchain").mockResolvedValue(versions());
      render(<Readouts paneId="pane_1" />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(asked).toHaveBeenCalledTimes(1);

      // Long past the interval the two figures beside these are read on. A version
      // changes when somebody installs a different one, which they do from a shell this
      // window is not watching, so polling for it would be spending subprocesses to
      // re-learn something the host already knows.
      await act(async () => {
        await vi.advanceTimersByTimeAsync(MACHINE_POLL_MS * 10);
      });
      expect(asked).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("a_host_that_could_not_be_reached_says_so_rather_than_leaving_the_fields_blank", async () => {
    // The IPC boundary itself failing, which is a different thing from the host refusing
    // and is still an answer Tervin does not have. It lands in the arm that says so: two
    // blank slots would read as readouts that had not been asked.
    vi.spyOn(api, "toolchain").mockRejectedValue(new Error("the command is not registered"));
    const el = readouts();
    await act(async () => {});

    expect(slot(el, "bar-node")).toBe("node version unknown");
    expect(el.querySelector('[data-testid="bar-node"]')!.getAttribute("title")).toContain(
      "the command is not registered",
    );
    expect(el.textContent).not.toContain("not installed");
  });
});

/**
 * The three controls at the right end of the terminal's tab band.
 *
 * Spec 15.5 asked for the inspector toggle and it was not built: on Terminal, Plan, Review
 * and History there was nothing to press, and the context inspector could only be reached
 * by a chord a first-run user has not been told, or by finding a row in the palette.
 *
 * **The claim here used to be that the toggle was the band's only control, and it was
 * passing vacuously.** The fixture had no `returnPlace`, so the conditional control was not
 * drawn and the count of one was a count of the fixture. What is worth holding is the shape
 * rather than the number: every control is at the band's own rung, and the task field
 * beside them is a fact drawn as text. So the fixture has all of them on screen.
 */
describe("the controls in the tab band", () => {
  /** The toggle as `TerminalSurface` mounts it: with the keymap in force. */
  function Toggle() {
    return <InspectorToggle keymap={useKeymap()} />;
  }

  const BACK = {
    label: "Back to the pane",
    surface: "terminal",
    tabId: "tab_1",
    paneId: "pane_1",
    threadId: null,
  } as const;

  /**
   * Mount once and hold the button.
   *
   * A control has to be the same node before and after it is pressed, or what is being
   * asserted is a second component's first render.
   */
  function mountToggle(): HTMLButtonElement {
    const { container } = render(<Toggle />);
    const button = container.querySelector('[data-testid="bar-inspector"]');
    if (!button) throw new Error("the inspector toggle is not drawn");
    return button as HTMLButtonElement;
  }

  it("every_control_is_a_band_button_and_the_task_field_beside_them_is_text", () => {
    useWorkspace.setState({
      // Open, because at rest the band draws no inspector control (spec 048: the design's
      // band is the tabs alone, and ⌘B and a palette row open it).
      inspectorOpen: true,
      returnPlace: { ...BACK },
      tasks: [
        {
          id: "task_1",
          kind: "index",
          title: "Index /Users/dev/proj",
          state: "running",
          progress: null,
        } as unknown as api.BackgroundTask,
      ],
    });
    const { container } = render(
      <>
        <BackgroundTasks />
        <ReturnLink />
        <Toggle />
      </>,
    );

    const buttons = [...container.querySelectorAll("button")];
    expect(buttons.map((b) => b.getAttribute("data-testid")).sort()).toEqual([
      "bar-inspector",
      "bar-return",
    ]);
    // Each at the smallest button height, 24px: a taller control in a band that clips its
    // overflow is cut top and bottom.
    for (const button of buttons) {
      expect(
        button.classList.contains("h-6"),
        `${button.getAttribute("data-testid")} is not at the band's rung`,
      ).toBe(true);
    }
    // And the other direction: a fact you can press is a fact that looks like it does
    // something.
    const tasks = container.querySelector('[data-testid="bar-tasks"]')!;
    expect(tasks.tagName).toBe("SPAN");
    expect(tasks.querySelector("button")).toBeNull();
  });

  it("offers_the_way_back_only_while_a_reveal_left_somewhere_to_return_to", () => {
    const { container } = render(<ReturnLink />);
    expect(container.querySelector('[data-testid="bar-return"]')).toBeNull();
    cleanup();

    act(() => useWorkspace.setState({ returnPlace: { ...BACK } }));
    const view = render(<ReturnLink />);
    const back = view.container.querySelector('[data-testid="bar-return"]')!;
    expect(back.textContent).toBe("Back to the pane");
  });

  it("names_what_pressing_the_toggle_does_and_draws_it_only_while_there_is_something_to_undo", () => {
    // A control reading `inspector` beside an open inspector reads as a label for the
    // column rather than as a way to close it. `aria-pressed` carries the state for
    // anything that cannot see the column itself. At rest the band is the tabs alone
    // (spec 048), so a closed inspector has no control here: ⌘B and the palette open it.
    useWorkspace.setState({ inspectorOpen: false });
    render(<Toggle />);
    expect(document.querySelector('[data-testid="bar-inspector"]')).toBeNull();

    act(() => useWorkspace.setState({ inspectorOpen: true }));
    const toggle = document.querySelector<HTMLButtonElement>('[data-testid="bar-inspector"]')!;
    expect(toggle.textContent).toBe("hide inspector");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
  });

  it("closes_the_context_inspector_from_the_toggle_and_leaves_the_band_at_rest", () => {
    useWorkspace.setState({ inspectorOpen: true });
    const toggle = mountToggle();

    act(() => toggle.click());
    expect(useWorkspace.getState().inspectorOpen).toBe(false);
    expect(document.querySelector('[data-testid="bar-inspector"]')).toBeNull();

    // And the chord's route opens it again, which is what puts the control back.
    act(() => useWorkspace.getState().toggleInspector());
    expect(useWorkspace.getState().inspectorOpen).toBe(true);
    expect(document.querySelector('[data-testid="bar-inspector"]')).not.toBeNull();
  });

  it("says_why_it_cannot_act_before_it_is_pressed_in_the_one_state_where_it_cannot", () => {
    // 15.4's defect-not-to-copy, and the reason this is a tooltip rather than only a
    // notice: a control that changes a label and does nothing is bad enough, and one that
    // will not say why until it has been clicked is worse. So a refusal of an inspector the
    // user asked for draws the control, which is the one closed state that does.
    //
    // One state and not two. `toggleInspector` refuses on the Agents surface as well, and
    // that refusal has no site here, because the band is not drawn on the Agents surface.
    // Asked for and refused by the window, which is the closed state that draws it.
    useWorkspace.setState({ inspectorForceClosed: true, inspectorOpen: true });
    const toggle = mountToggle();
    expect(toggle.getAttribute("title")).toContain("under 80 columns");

    // And where it can act and is open, the tooltip names the control. No chord: ⌘B pins
    // the Agents panel since spec 048 T066, and the inspector opens from the palette.
    act(() => useWorkspace.setState({ inspectorForceClosed: false, inspectorOpen: true }));
    expect(toggle.getAttribute("title")).toBe("The context inspector");
  });

  it("refuses_through_the_store_rather_than_silently_so_the_reason_reaches_the_notices", () => {
    useWorkspace.setState({ inspectorOpen: true, inspectorForceClosed: true, notices: [] });
    const toggle = mountToggle();
    act(() => toggle.click());

    // The preference is untouched, because pressing a control that cannot act must not
    // record an answer, and the sentence is where the user is looking.
    expect(useWorkspace.getState().inspectorOpen).toBe(true);
    expect(useWorkspace.getState().notices.join(" ")).toContain("under 80 columns");
  });
});

/**
 * The machine's own load, which is the one readout with a source outside the store.
 *
 * The figures are the design's: `34%` and `41%`, expanding to `34%, agents 8% of 34%`.
 * What the host actually answers is the argument these tests are about: a share is an
 * attribution and not a measurement, so the claims below are about the difference
 * between "8% of 34%", "at least 8% of 34%", no share at all, and no figure at all.
 *
 * `api.systemLoad` is spied on rather than reached. The reading itself is Rust and is
 * tested against this machine in `crates/tervin-app/src/system_load.rs`; what is under
 * test here is which sentence each answer becomes.
 */
describe("the machine's own load in the readouts", () => {
  /** A figure the host observed, with or without a share of it. */
  function observed(percent: number, share: api.LoadShare | null): api.LoadReading {
    return { state: "observed", percent, share };
  }

  /** The design's own strip: a third of the processors and two fifths of the memory. */
  function machineLoad(over: Partial<api.SystemLoad> = {}): api.SystemLoad {
    return {
      cpu: observed(34, { percent: 8, processes: 3, floor: null }),
      memory: observed(41, { percent: 12, processes: 3, floor: null }),
      ...over,
    };
  }

  /** The readouts, with one answer from the host already delivered. */
  async function withLoad(load: api.SystemLoad): Promise<HTMLElement> {
    vi.spyOn(api, "systemLoad").mockResolvedValue(load);
    const el = readouts();
    // The read is issued on mount and answers on a microtask; nothing is drawn before it
    // lands, which is its own claim below.
    await act(async () => {});
    return el;
  }

  /**
   * Put the pointer on the pair, the way React hears it.
   *
   * On one of the figures rather than on what wraps them, because the wrapper carries no
   * test id: `design/columns.test.ts` holds every `bar-*` id to truncating with a `title`,
   * and the wrapper is a hover region rather than a field. React synthesises
   * `onMouseEnter` up the chain from a `mouseover`, so this is the wrapper hearing it.
   * `mouseEnter` is not: React listens for the delegated pair.
   */
  function hover(el: HTMLElement): void {
    fireEvent.mouseOver(el.querySelector('[data-testid="bar-cpu"]')!);
  }

  /** And take it away again. */
  function unhover(el: HTMLElement): void {
    fireEvent.mouseOut(el.querySelector('[data-testid="bar-cpu"]')!);
  }

  it("draws_the_two_figures_and_expands_each_into_its_share_under_the_pointer", async () => {
    const el = await withLoad(machineLoad());

    // At rest the design draws the machine and nothing else: the share is the answer to
    // a question, and a line that answers questions nobody asked is a line nobody reads.
    expect(slot(el, "bar-cpu")).toBe("CPU 34%");
    expect(slot(el, "bar-ram")).toBe("RAM 41%");

    hover(el);
    // The design's sentence, with the subject it can actually support: the set counted is
    // every process this window started, which is its panes as much as the agents in
    // them, so the word is Tervin's rather than "agents".
    expect(slot(el, "bar-cpu")).toBe("CPU 34%, Tervin 8% of 34%");
    expect(slot(el, "bar-ram")).toBe("RAM 41%, Tervin 12% of 41%");
    // Against the machine total and not on a scale of its own, which is the whole of why
    // the host puts both on one denominator.
    expect(slot(el, "bar-cpu")).toContain("of 34%");
    // And the denominator survives the ellipsis. This field truncates at the narrowest
    // window the config permits, and "34%, Tervin 8%..." would drop the one part that
    // makes the share a claim rather than a number, so the whole sentence is in the title.
    expect(el.querySelector('[data-testid="bar-cpu"]')!.getAttribute("title")).toContain(
      "8% of that 34%",
    );

    unhover(el);
    expect(slot(el, "bar-cpu")).toBe("CPU 34%");
  });

  it("a_share_that_could_not_enumerate_descendants_is_drawn_as_a_floor", async () => {
    // What the host says when panes are held by a daemon: it walked what it could reach
    // and knows it did not reach everything.
    const floor =
      "Panes are held by the pane supervisor, which is not a child of this window.";
    const el = await withLoad(
      machineLoad({
        cpu: observed(34, { percent: 8, processes: 3, floor }),
        memory: observed(41, { percent: 12, processes: 3, floor }),
      }),
    );

    hover(el);
    // "at least 8% of 34%" and "8% of 34%" are different claims, and only the first may
    // be drawn from a walk that missed something.
    expect(slot(el, "bar-cpu")).toBe("CPU 34%, Tervin at least 8% of 34%");
    expect(slot(el, "bar-ram")).toBe("RAM 41%, Tervin at least 12% of 41%");
    // And why, without a hover: the reason the walk fell short is on the field itself.
    expect(el.querySelector('[data-testid="bar-cpu"]')!.getAttribute("title")).toContain(floor);
  });

  it("no_agent_running_draws_no_share_rather_than_zero", async () => {
    const el = await withLoad(
      machineLoad({ cpu: observed(34, null), memory: observed(41, null) }),
    );

    hover(el);
    // The machine figure and nothing after it. `0%` here would be a measurement of
    // something that is not there, and the reader has no way to tell one from the other.
    expect(slot(el, "bar-cpu")).toBe("CPU 34%");
    expect(slot(el, "bar-ram")).toBe("RAM 41%");
    expect(el.textContent).not.toContain("0%");
    expect(el.querySelector('[data-testid="bar-cpu"]')!.getAttribute("title")).toContain(
      "Nothing Tervin started is running",
    );
  });

  it("a_refused_reading_says_so_instead_of_drawing_a_figure", async () => {
    const reason = "ps could not be run (No such file or directory), so this machine's load is unread.";
    const el = await withLoad({
      cpu: { state: "refused", reason },
      memory: { state: "refused", reason },
    });

    // No figure, no dash, no gap: the sentence takes the place of both fields, once,
    // because both halves refuse together whenever it is the process table that failed.
    expect(el.querySelector('[data-testid="bar-cpu"]')).toBeNull();
    expect(el.querySelector('[data-testid="bar-ram"]')).toBeNull();
    expect(slot(el, "bar-load-refused")).toBe(reason);
    expect(el.textContent).not.toContain("%");
  });

  it("says_which_half_refused_when_only_one_of_them_did", async () => {
    // `vm_stat` failing while `ps` answers. One sentence for both would be attributing a
    // memory failure to the CPU figure that was read perfectly well.
    const reason = "vm_stat exited with 1, so this machine's memory is unread.";
    const el = await withLoad(
      machineLoad({ memory: { state: "refused", reason } }),
    );

    expect(slot(el, "bar-cpu")).toBe("CPU 34%");
    expect(slot(el, "bar-ram")).toBe(reason);
    expect(el.querySelector('[data-testid="bar-load-refused"]')).toBeNull();
  });

  it("draws_nothing_at_all_until_the_machine_has_answered", () => {
    // The default spy never settles, which is the state between mount and the first
    // reading. A slot holding a dash is a gap in a line read left to right, and one
    // holding a figure nothing has produced yet is worse than that.
    const el = readouts();
    expect(el.querySelector('[data-testid="bar-cpu"]')).toBeNull();
    expect(el.querySelector('[data-testid="bar-ram"]')).toBeNull();
    expect(el.querySelector('[data-testid="bar-load-refused"]')).toBeNull();
  });

  it("a_share_below_one_percent_is_not_rounded_away_to_a_zero", async () => {
    // An idle shell pane, which is the ordinary case rather than an edge one: it is a
    // process Tervin started and it is using a hundredth of a core. `0%` for it would be
    // the same zero the absent share above exists to avoid.
    const el = await withLoad(
      machineLoad({ cpu: observed(12, { percent: 0.04, processes: 1, floor: null }) }),
    );

    hover(el);
    expect(slot(el, "bar-cpu")).toBe("CPU 12%, Tervin 0.04% of 12%");
    // One process, named as one, because "1 processes" is the sort of thing a reader
    // stops on.
    expect(el.querySelector('[data-testid="bar-cpu"]')!.getAttribute("title")).toContain(
      "1 process Tervin started",
    );
  });

  it("the_pair_holds_its_width_too_so_a_figure_cannot_overflow_into_the_control_beside_it", async () => {
    // A `flex: none` child inside a parent that shrinks does not ellipse, it overflows
    // the parent, and what it overflows into here is the control beside it. This was
    // latent until the line ran out of room: photographed at 1440 with both side columns
    // open the pair was squeezed to 82.8px for 112.6px of content, and `RAM 64%` was
    // drawn under a button.
    //
    // jsdom lays nothing out, so what is asserted here is the declaration that stops it.
    const el = await withLoad(machineLoad());
    const pair = el.querySelector<HTMLElement>('[data-testid="bar-cpu"]')!.parentElement!;
    expect(pair.className).toContain("flex-none");

    // Expanded the pair is prose and takes the shrink like every other slot, which is the
    // same sentence each figure inside it already carries.
    hover(el);
    expect(el.querySelector<HTMLElement>('[data-testid="bar-cpu"]')!.parentElement!.className).not.toContain(
      "flex-none",
    );
  });

  it("a_resting_figure_holds_its_width_so_a_measurement_is_never_ellipsed", async () => {
    // The other half of the claim above, and it exists because the line failed it in a
    // photograph rather than in a test: at 1440 with the Threads column and the dock both
    // open, these two read `CPU 5...` and `RAM 7...`. An ellipsed measurement is not a
    // shortened measurement, five per cent and fifty per cent ellipse to the same string,
    // so the figure holds its seven characters and the prose slots beside it shrink
    // first. Expanded it is prose itself and takes the shrink like the rest.
    const el = await withLoad(
      machineLoad({ cpu: observed(34, { percent: 8, processes: 3, floor: null }) }),
    );
    for (const id of ["bar-cpu", "bar-ram"]) {
      const field = el.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
      // `flex-none`: the figure never shrinks below its content.
      expect(field.className, `${id} flex`).toContain("flex-none");
      // Still ellipsing, so the rule over every field is untouched and the expansion below
      // still elides rather than overflowing its neighbours.
      expect(field.className, `${id} left the truncation rule`).toContain("text-ellipsis");
    }
    cleanup();
  });

  it("both_figures_truncate_and_keep_the_whole_claim_reachable", async () => {
    // `design/columns.test.ts` makes this claim about every field, by reading the source
    // for a literal `data-testid="bar-..."`. These two are drawn by one component from a
    // prop, so that scan cannot see them and the same rule is asserted here over the
    // rendered readouts instead. It matters most for exactly these two: the expansion is
    // the longest thing this line says, and an ellipsis through it would drop the
    // denominator that makes the share a claim.
    const floor = "Panes are held by the pane supervisor.";
    for (const load of [
      machineLoad(),
      machineLoad({ cpu: observed(34, { percent: 8, processes: 3, floor }) }),
      machineLoad({ cpu: observed(34, null), memory: observed(41, null) }),
      machineLoad({ memory: { state: "refused", reason: "vm_stat would not answer." } }),
    ]) {
      const el = await withLoad(load);
      for (const id of ["bar-cpu", "bar-ram"]) {
        const field = el.querySelector(`[data-testid="${id}"]`)!;
        expect(field.className, `${id} does not truncate`).toContain("text-ellipsis");
        expect(field.getAttribute("title"), `${id} has nothing to read the value from`)
          .toBeTruthy();
      }
      cleanup();
    }
  });

  it("stops_reading_the_machine_while_the_window_is_not_visible", async () => {
    vi.useFakeTimers();
    try {
      const asked = vi.spyOn(api, "systemLoad").mockResolvedValue(machineLoad());
      render(<Readouts paneId="pane_1" />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(asked).toHaveBeenCalledTimes(1);

      await act(async () => {
        await vi.advanceTimersByTimeAsync(MACHINE_POLL_MS);
      });
      expect(asked).toHaveBeenCalledTimes(2);

      // Behind another window. The figures are still on screen in the sense that the DOM
      // has them, and nobody is reading them, and the reading costs what it costs.
      visible(false);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(MACHINE_POLL_MS * 4);
      });
      expect(asked).toHaveBeenCalledTimes(2);

      // Forward again, and read at once rather than waiting out the interval: a window
      // brought to the front must not show a figure taken before it went away.
      visible(true);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
      expect(asked).toHaveBeenCalledTimes(3);
    } finally {
      visible(true);
      Reflect.deleteProperty(document, "hidden");
      vi.useRealTimers();
    }
  });

  /** Put the window in front of or behind another one, the way the browser reports it. */
  function visible(shown: boolean): void {
    Object.defineProperty(document, "hidden", { configurable: true, get: () => !shown });
    document.dispatchEvent(new Event("visibilitychange"));
  }
});

describe("what mounting the readouts asks the host", () => {
  it("asks_the_host_for_both_the_versions_and_the_load_when_it_is_mounted", () => {
    // The control half of the quiet-chrome claim in `app.panefacts.dom.test.tsx`: without
    // it, that file's "the host is not asked" would pass on readouts that had simply
    // stopped asking, quiet or not.
    readouts();
    expect(api.systemLoad).toHaveBeenCalled();
    expect(api.toolchain).toHaveBeenCalled();
  });
});

describe("the four switches", () => {
  const ALL_OFF = {
    tokens: false, cost: false, load: false, versions: false, python: false, node: false, kube: false,
  };

  it("each_of_the_four_has_its_own_switch", async () => {
    useWorkspace.setState({
      threads: {
        [THREAD]: thread({
          events: [costUpdated({ input_tokens: 14_000, total_cost_usd: 0.03 })],
          info: info({ model: "claude-opus-4" }, { level: "supported" }),
        }),
      },
      activeThreadId: THREAD,
    });
    vi.spyOn(api, "systemLoad").mockResolvedValue({
      cpu: { state: "observed", percent: 34, share: null },
      memory: { state: "observed", percent: 41, share: null },
    });
    vi.spyOn(api, "toolchain").mockResolvedValue({
      node: { state: "version", text: "v22.11.0", note: "" },
      pnpm: { state: "version", text: "10.32.1", note: "" },
    });

    const drawnWith = async (on: Partial<typeof ALL_OFF>) => {
      cleanup();
      act(() =>
        useWorkspace.setState({
          appearance: { ...DEFAULT_APPEARANCE, readouts: { ...ALL_OFF, ...on } },
        }),
      );
      const el = readouts();
      await act(async () => {});
      return [...el.querySelectorAll("[data-testid]")].map((n) => n.getAttribute("data-testid"));
    };

    expect(await drawnWith({})).toEqual([]);
    expect(await drawnWith({ versions: true })).toEqual(["bar-node", "bar-pnpm"]);
    // Token use carries the model it was spent on, and no price.
    expect(await drawnWith({ tokens: true })).toEqual(["bar-model", "bar-cost"]);
    expect(slot(readouts(), "bar-cost")).not.toContain("$");
    cleanup();
    // Cost alone is the money the runtime reported, and no token count.
    expect(await drawnWith({ cost: true })).toEqual(["bar-cost"]);
    expect(slot(readouts(), "bar-cost")).not.toContain("tok");
    cleanup();
    expect(await drawnWith({ load: true })).toEqual(["bar-cpu", "bar-ram"]);
  });

  it("quiet_chrome_off_starts_all_four_on", () => {
    expect(appearanceFromStored({ quietChrome: false }).readouts).toEqual({
      ...ALL_OFF,
      tokens: true,
      cost: true,
      load: true,
      versions: true,
    });
    expect(appearanceFromStored({ quietChrome: true }).readouts).toEqual(ALL_OFF);
    expect(appearanceFromStored({}).readouts).toEqual(ALL_OFF);
    expect(DEFAULT_APPEARANCE.readouts).toEqual(ALL_OFF);
    // Once a choice is stored it is the choice, whatever the old field still says.
    expect(
      appearanceFromStored({ quietChrome: false, readouts: { ...ALL_OFF, load: true } }).readouts,
    ).toEqual({ ...ALL_OFF, load: true });
  });

  // `a_readout_called_from_the_palette_shows_once_without_changing_the_switch` is in
  // `components/palette.dom.test.tsx`, which mounts the palette the way the app does.
});
