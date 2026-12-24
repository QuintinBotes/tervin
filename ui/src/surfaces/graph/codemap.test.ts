/**
 * The code map's overlay (spec 053 T004): which modules this window's agents read, proposed
 * to change and changed, placed on the map from what the events say and nothing else.
 *
 * Every event here is the shape an adapter's constructor writes, copied from it rather than
 * invented: Claude Code's `file.read`, `patch.proposed` and `patch.applied`
 * (`crates/agent-runtime/src/claude/normalize.rs`, the `Edit` request arm and the
 * successful-result arms), ACP's `file.read` and its Tervin-gated `patch.applied`
 * (`acp/normalize.rs`, on a completed tool call), and Codex's `file.changed` on a completed
 * `fileChange` item (`codex/normalize.rs`). Field names are `tervin-core/src/events.rs`'s
 * serde names, which `api.ts`'s `TervinEvent` mirrors. `raw` is null on all of them because
 * nothing here reads it.
 *
 * The claim this file exists for is FR-010: **an agent touched a file only if one of four
 * payload fields says so.** A command line, a tool summary and a link all name files, and
 * none of them is evidence that the agent did anything to one.
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type * as api from "../../lib/api";
import type { ThreadView } from "../../lib/store";
import { thread } from "./fleet.fixture";
import {
  aliasesFrom,
  IMPORT_FAMILY,
  OVERLAY_FIELDS,
  overlayFor,
  placePath,
  rollUp,
  touchesFrom,
  type MapNode,
  type Touch,
} from "./codemap";

const ROOT = "/Users/q/Projects/tervin";
/** Where `tervin_core::paths::worktrees_dir()` puts a Thread's checkout on macOS: under no part of the project. */
const WORKTREE = "/Users/q/Library/Application Support/tervin/worktrees/thr_iso";
/** The live playhead: every event recorded so far is at or before it. */
const LIVE = Infinity;

const CLAUDE = { runtime_id: "claude-code", display_name: "Claude Code", tier: "structured" };
const GEMINI = { runtime_id: "gemini-acp", display_name: "Gemini CLI", tier: "structured" };
const CODEX = { runtime_id: "codex", display_name: "Codex", tier: "structured" };

/**
 * A crate map as the cargo arm will draw it, with a root package and a crate nested in
 * another (`cargo fuzz` writes one at `<crate>/fuzz`), so "deepest" has something to choose.
 * The root is listed first and the nested crate last, so a first-match placement fails.
 */
const NODES: MapNode[] = [
  { id: "tervin", dir: "" },
  { id: "tervin-core", dir: "crates/tervin-core" },
  { id: "rules-engine", dir: "crates/rules-engine" },
  { id: "tervin-app", dir: "crates/tervin-app" },
  { id: "rules-engine-fuzz", dir: "crates/rules-engine/fuzz" },
];

let seq = 0;

function envelope(
  agent: api.TervinEvent["agent"],
  cwd: string | null,
  ts: string,
  summary: string,
  payload: api.TervinEvent["payload"],
  links: api.TervinEvent["links"] = [],
): api.TervinEvent {
  seq += 1;
  return { id: `evt_${seq}`, thread_id: "thr", ts, agent, project: ROOT, cwd, summary, raw: null, links, payload };
}

const AT = "2026-11-16T10:00:00.123456Z";

/** Claude Code's `Read` arm: the payload, the summary and the one file link beside it. */
function claudeRead(path: string, cwd = ROOT, ts = AT) {
  return envelope(CLAUDE, cwd, ts, `Read ${path}`, { type: "file.read", path }, [
    { target: "file", path },
  ]);
}

/** Claude Code's `Edit` request: a proposal, written before any result. */
function claudeProposed(path: string, cwd = ROOT, ts = AT) {
  return envelope(
    CLAUDE,
    cwd,
    ts,
    `Proposed change to ${path}`,
    { type: "patch.proposed", files: [{ path, kind: "modified" }] },
    [{ target: "file", path }],
  );
}

/** Claude Code's successful `Edit` result, which the runtime applied itself. */
function claudeApplied(path: string, cwd = ROOT, ts = AT) {
  return envelope(
    CLAUDE,
    cwd,
    ts,
    `Changed ${path}`,
    { type: "patch.applied", files: [{ path, kind: "modified" }], authority: "provider_native" },
    [{ target: "file", path }],
  );
}

/** ACP's `read` tool call, and the event Tervin's own `fs/read_text_file` answer is ingested as. */
function acpRead(path: string, cwd = ROOT, ts = AT) {
  return envelope(GEMINI, cwd, ts, `Read ${path}`, { type: "file.read", path }, [
    { target: "file", path },
  ]);
}

/** ACP's completed edit, which Tervin gated. */
function acpApplied(path: string, cwd = ROOT, ts = AT) {
  return envelope(
    GEMINI,
    cwd,
    ts,
    `Changed ${path}`,
    { type: "patch.applied", files: [{ path, kind: "modified" }], authority: "tervin" },
    [{ target: "file", path }],
  );
}

/** Codex's completed `fileChange` item: no links, and the path as Codex sent it. */
function codexChanged(path: string, cwd = ROOT, ts = AT) {
  return envelope(CODEX, cwd, ts, `Changed ${path}`, {
    type: "file.changed",
    change: { path, kind: "modified" },
  });
}

/**
 * The result arm of a `Read` call, in both adapters since `e994112`: `tool.completed` is
 * pushed first, then `file.read` (`claude/normalize.rs` and `acp/normalize.rs`, the
 * successful-result arms). `is_error: true` is a refused read, or one that found no file.
 */
function completed(isError: boolean, cwd = ROOT, ts = AT) {
  return envelope(CLAUDE, cwd, ts, "Read", {
    type: "tool.completed",
    tool_use_id: "toolu_read",
    tool_name: "Read",
    is_error: isError,
    output_summary: "",
  });
}

/** The request a build before `e994112` wrote `file.read` after, from the request alone. */
function requested(path: string, cwd = ROOT, ts = AT) {
  return envelope(CLAUDE, cwd, ts, `Read ${path}`, {
    type: "tool.requested",
    tool_use_id: "toolu_read",
    tool_name: "Read",
    input_summary: path,
  });
}

/**
 * The overlay as the view computes it: events, placed against the map's one root with the
 * aliases the Threads' own recorded placements admit, onto the nodes.
 */
function overlay(threads: Parameters<typeof touchesFrom>[0], root = ROOT, nodes = NODES, cut = LIVE) {
  const { touches } = touchesFrom(threads, cut);
  const aliases = aliasesFrom(threads);
  return overlayFor(
    nodes,
    touches.map((touch) => ({ ...touch, place: placePath(touch.path, touch.cwd, root, aliases) })),
  );
}

/** A Thread in a checkout of its own, as its start response recorded it. */
function isolated(path: string, repo: string, cwd = path): Pick<ThreadView, "placement"> {
  return { placement: { kind: "isolated", tier: "worktree", worktree: { path, cwd, repo, branch: "tervin/thr" } } };
}

/** A Thread launched into the project's own tree, at `path`, which may be below the root. */
function shared(path: string): Pick<ThreadView, "placement"> {
  return { placement: { kind: "shared", path, reason: "Isolation was turned off for this Thread." } };
}

const paths = (touches: readonly Touch[]) => touches.map((touch) => touch.path);

describe("where a path an event carries is placed", () => {
  it("a_path_an_event_carries_is_placed_on_the_deepest_node_whose_directory_holds_it", () => {
    const result = overlay([
      thread({
        events: [
          claudeRead(`${ROOT}/crates/rules-engine/fuzz/fuzz_targets/classify.rs`),
          claudeRead(`${ROOT}/crates/rules-engine/src/policy.rs`),
          claudeRead(`${ROOT}/Cargo.toml`),
        ],
      }),
    ]);

    // The nested crate, not the crate around it and not the root package, which both hold it too.
    expect(paths(result.nodes.get("rules-engine-fuzz")!.touches)).toEqual([
      `${ROOT}/crates/rules-engine/fuzz/fuzz_targets/classify.rs`,
    ]);
    expect(paths(result.nodes.get("rules-engine")!.touches)).toEqual([
      `${ROOT}/crates/rules-engine/src/policy.rs`,
    ]);
    // A file at the root is on the root package and nowhere deeper.
    expect(paths(result.nodes.get("tervin")!.touches)).toEqual([`${ROOT}/Cargo.toml`]);
    expect(result.outside).toEqual([]);
  });

  it("a_relative_path_is_read_against_the_events_own_cwd", () => {
    // The agent was working inside one crate and named files relative to it: one beside it,
    // and one in a neighbouring crate through `..`.
    const cwd = `${ROOT}/crates/rules-engine`;
    expect(placePath("src/policy.rs", cwd, ROOT, [])).toBe("crates/rules-engine/src/policy.rs");
    expect(placePath("./src/policy.rs", cwd, ROOT, [])).toBe("crates/rules-engine/src/policy.rs");
    expect(placePath("../tervin-core/src/ids.rs", cwd, ROOT, [])).toBe("crates/tervin-core/src/ids.rs");

    const result = overlay([
      thread({ events: [claudeRead("src/policy.rs", cwd), claudeRead("../tervin-core/src/ids.rs", cwd)] }),
    ]);
    expect(result.nodes.get("rules-engine")!.count).toBe(1);
    expect(result.nodes.get("tervin-core")!.count).toBe(1);

    // An event that recorded no cwd leaves a relative path nothing to be read against, and
    // the project root is not assumed for it: that would be placing it where no event said.
    expect(placePath("src/policy.rs", null, ROOT, [])).toBeNull();
  });

  it("a_path_in_a_thread_worktree_is_placed_by_its_place_in_that_tree", () => {
    // Its place in the worktree is its place in the repository the worktree was cut from,
    // which here is the map's root.
    const path = `${WORKTREE}/crates/tervin-core/src/ids.rs`;
    expect(placePath(path, WORKTREE, ROOT, [{ from: WORKTREE, to: ROOT }])).toBe("crates/tervin-core/src/ids.rs");

    const result = overlay([
      thread({ id: "thr_iso", ...isolated(WORKTREE, ROOT), events: [claudeApplied(path, WORKTREE)] }),
    ]);
    expect(paths(result.nodes.get("tervin-core")!.touches)).toEqual([path]);
    expect(result.outside).toEqual([]);

    // A worktree another tool keeps inside the project is on no Thread's placement, so it is
    // no alias and its paths are placed by the path the agent used: under `.claude/`, not on
    // `tervin-core`. The window resolves nothing, which is the stated limit.
    const nested = `${ROOT}/.claude/worktrees/x`;
    expect(placePath(`${nested}/crates/tervin-core/src/ids.rs`, null, ROOT, [])).toBe(
      ".claude/worktrees/x/crates/tervin-core/src/ids.rs",
    );
  });

  it("a_path_outside_every_tree_is_counted_and_never_placed", () => {
    // The plans file Claude Code writes in its own home directory: a real, successful write,
    // and on no part of this map.
    const plan = "/Users/q/.claude/plans/sharp-giraffe.md";
    expect(placePath(plan, ROOT, ROOT, [{ from: WORKTREE, to: ROOT }])).toBeNull();

    const result = overlay([
      thread({ events: [claudeApplied(plan), claudeRead(`${ROOT}/crates/tervin-app/src/lib.rs`)] }),
    ]);
    expect(paths(result.outside)).toEqual([plan]);
    for (const [, node] of result.nodes) expect(paths(node.touches)).not.toContain(plan);
    expect(result.nodes.get("tervin-app")!.count).toBe(1);
  });

  it("a_prefix_that_is_not_a_whole_component_does_not_place_a_path", () => {
    // A root: `/src/tervin` does not hold `/src/tervin-app/x`.
    expect(placePath("/src/tervin-app/x", null, "/src/tervin", [])).toBeNull();
    expect(placePath("/src/tervin/x", null, "/src/tervin", [])).toBe("x");
    // An alias: the worktree `/wt/t1` does not hold `/wt/t10/x`, so nothing is translated.
    expect(placePath("/wt/t10/x", null, "/src/tervin", [{ from: "/wt/t1", to: "/src/tervin" }])).toBeNull();

    // A node: `crates/tervin` does not hold `crates/tervin-app/src/lib.rs`.
    const nodes: MapNode[] = [
      { id: "tervin", dir: "crates/tervin" },
      { id: "tervin-app", dir: "crates/tervin-app" },
    ];
    const { touches } = touchesFrom(
      [thread({ events: [claudeRead(`${ROOT}/crates/tervin-app/src/lib.rs`)] })],
      LIVE,
    );
    const result = overlayFor(
      nodes,
      touches.map((touch) => ({ ...touch, place: placePath(touch.path, touch.cwd, ROOT, []) })),
    );
    expect(result.nodes.get("tervin")).toBeUndefined();
    expect(result.nodes.get("tervin-app")!.count).toBe(1);
  });
});

describe("one root, the map's own, and an alias only from a recorded isolated placement (T012)", () => {
  /** Where each of a Thread's touches was placed, in order. */
  const placesOf = (threads: ThreadView[], root: string, id: string) => {
    const aliases = aliasesFrom(threads);
    return touchesFrom(threads, LIVE)
      .touches.filter((touch) => touch.threadId === id)
      .map((touch) => placePath(touch.path, touch.cwd, root, aliases));
  };

  it("a_shared_thread_launched_in_a_subdirectory_keeps_its_place_under_the_map_root", () => {
    const launched = "/repo/crates/rules-engine";
    const threads = [
      thread({
        id: "thr_sub",
        ...shared(launched),
        events: [claudeRead("/repo/crates/rules-engine/src/policy.rs", launched)],
      }),
    ];
    expect(aliasesFrom(threads)).toEqual([]);
    // Never at `src/policy.rs`, which is where a launch directory taken for a root put it.
    expect(placesOf(threads, "/repo", "thr_sub")).toEqual(["crates/rules-engine/src/policy.rs"]);
    const result = overlay(threads, "/repo");
    expect([...result.nodes.keys()]).toEqual(["rules-engine"]);
    expect(result.nodes.get("tervin")).toBeUndefined();
  });

  it("a_thread_from_another_project_kept_in_the_window_places_nothing_on_this_map", () => {
    // The window was on /A, then moved to /B, and kept A's Threads. B's map has a `src/`.
    const threads = [
      thread({ id: "thr_a_shared", ...shared("/A"), events: [claudeRead("/A/src/main.ts", "/A")] }),
      thread({
        id: "thr_a_iso",
        ...isolated("/wt/a1", "/A"),
        events: [claudeApplied("/wt/a1/src/main.ts", "/wt/a1")],
      }),
    ];
    const result = overlay(threads, "/B", [{ id: "src", dir: "src" }]);
    expect(result.nodes.size).toBe(0);
    expect(paths(result.outside)).toEqual(["/A/src/main.ts", "/wt/a1/src/main.ts"]);
  });

  it("a_project_opened_below_its_repository_root_places_worktree_paths_by_the_same_offset", () => {
    // The project is `/repo/crates`; the Thread's worktree was cut from `/repo` and the agent
    // was launched at the project's own offset inside it.
    const cwd = "/wt/t1/crates/rules-engine";
    const threads = [
      thread({
        id: "thr_t1",
        ...isolated("/wt/t1", "/repo", cwd),
        events: [
          claudeRead("/wt/t1/crates/rules-engine/src/policy.rs", cwd),
          // Relative, so read against the event's own cwd before it is translated.
          claudeRead("src/classify.rs", cwd),
          // In the repository, above the project: not on this map.
          claudeApplied("/wt/t1/docs/notes.md", cwd),
        ],
      }),
    ];
    expect(placesOf(threads, "/repo/crates", "thr_t1")).toEqual([
      "rules-engine/src/policy.rs",
      "rules-engine/src/classify.rs",
      null,
    ]);
  });

  it("a_worktree_alias_is_admitted_only_from_a_recorded_isolated_placement", () => {
    // Through the derivation from Threads, never an alias list written here, so what is held
    // is the admission policy itself.
    const threads = [
      thread({ id: "thr_shared", ...shared("/wt/t1"), events: [claudeRead("/wt/t1/src/x.rs", "/wt/t1")] }),
      thread({
        id: "thr_iso",
        ...isolated("/wt/t2", "/repo"),
        events: [claudeApplied("/wt/t2/src/x.rs", "/wt/t2"), claudeRead("/wt/unrecorded/src/x.rs", "/wt/t2")],
      }),
      thread({ id: "thr_none", events: [claudeRead("/wt/t3/src/x.rs", "/wt/t3")] }),
    ];
    expect(aliasesFrom(threads)).toEqual([{ from: "/wt/t2", to: "/repo" }]);
    // A shared placement is the launch directory and never stands in for the root.
    expect(placesOf(threads, "/repo", "thr_shared")).toEqual([null]);
    // An isolated one translates through the repository it recorded; a directory named like
    // a worktree but on no Thread's placement holds nothing.
    expect(placesOf(threads, "/repo", "thr_iso")).toEqual(["src/x.rs", null]);
    // No recorded placement, no alias.
    expect(placesOf(threads, "/repo", "thr_none")).toEqual([null]);
  });

  it("a_symlinked_project_root_leaves_a_worktree_path_outside_only_when_its_translation_is_not_under_it", () => {
    // Review round 4's input: `/repo/current` is a committed link to `src`, the project was
    // opened through it, and git recorded the repository as `/repo`. Lexical, so the path as
    // the agent used it decides, in either direction.
    const aliases = [{ from: "/wt/t1", to: "/repo" }];
    expect(placePath("../current/x.ts", "/wt/t1/src", "/repo/current", aliases)).toBe("x.ts");
    expect(placePath("x.ts", "/wt/t1/src", "/repo/current", aliases)).toBeNull();
  });
});

describe("what counts as touching a file", () => {
  it("a_shell_command_that_names_a_file_puts_nothing_on_the_map", () => {
    const command = "cat crates/rules-engine/src/policy.rs";
    const risk = {
      level: "low",
      categories: ["read"],
      reasons: [],
      side_effects: [],
      matched_rule: null,
      enforceable: false,
    };
    const shell = thread({
      id: "thr_shell",
      events: [
        envelope(CLAUDE, ROOT, AT, `$ ${command}`, { type: "command.proposed", command, cwd: ROOT, risk }),
        envelope(CLAUDE, ROOT, AT, `$ ${command}`, { type: "command.started", command }),
        envelope(CLAUDE, ROOT, AT, `$ ${command}`, {
          type: "command.completed",
          command,
          exit_code: 0,
          duration_ms: 12,
          exit_code_reported: false,
          exit_observed: false,
        }),
      ],
    });
    // A Thread that did read something, so an empty overlay cannot pass this by being empty.
    const reader = thread({ id: "thr_reader", events: [claudeRead(`${ROOT}/crates/tervin-core/src/ids.rs`)] });

    const result = overlay([shell, reader]);
    expect(result.nodes.get("rules-engine")).toBeUndefined();
    expect([...result.nodes.keys()]).toEqual(["tervin-core"]);
    expect(touchesFrom([shell], LIVE).touches).toEqual([]);
  });

  it("a_tool_summary_that_names_a_file_puts_nothing_on_the_map", () => {
    const named = "crates/rules-engine/src/policy.rs";
    const globber = thread({
      id: "thr_glob",
      events: [
        envelope(CLAUDE, ROOT, AT, `Glob: ${named}`, {
          type: "tool.requested",
          tool_use_id: "toolu_01",
          tool_name: "Glob",
          input_summary: named,
        }),
        envelope(CLAUDE, ROOT, AT, `Glob: ${named}`, {
          type: "tool.completed",
          tool_use_id: "toolu_01",
          tool_name: "Glob",
          is_error: false,
          output_summary: `${ROOT}/${named}`,
        }),
      ],
    });
    const reader = thread({ id: "thr_reader", events: [acpRead(`${ROOT}/crates/tervin-core/src/ids.rs`)] });

    const result = overlay([globber, reader]);
    expect(result.nodes.get("rules-engine")).toBeUndefined();
    expect([...result.nodes.keys()]).toEqual(["tervin-core"]);
    expect(touchesFrom([globber], LIVE).touches).toEqual([]);
  });

  it("a_link_on_an_event_is_not_counted_a_second_time", () => {
    const path = `${ROOT}/crates/rules-engine/src/policy.rs`;
    const read = claudeRead(path);
    // The constructor's own link, which names the same file the payload does.
    expect(read.links).toEqual([{ target: "file", path }]);

    const { touches } = touchesFrom([thread({ events: [completed(false), read] })], LIVE);
    expect(touches).toHaveLength(1);
    expect(touches[0]).toMatchObject({ verb: "read", path });
  });

  it("a_proposed_change_is_never_counted_as_a_change", () => {
    const path = `${ROOT}/crates/rules-engine/src/policy.rs`;
    // A request with no result after it: refused, failed, or still waiting.
    const { touches } = touchesFrom([thread({ events: [claudeProposed(path)] })], LIVE);
    expect(touches.map((touch) => touch.verb)).toEqual(["proposed"]);

    // Once the result says it succeeded, the change is a second, separate touch.
    const both = touchesFrom([thread({ events: [claudeProposed(path), claudeApplied(path)] })], LIVE);
    expect(both.touches.map((touch) => touch.verb)).toEqual(["proposed", "changed"]);
  });

  it("three_threads_reading_one_crate_are_three_on_its_node", () => {
    const result = overlay([
      thread({
        id: "thr_a",
        events: [
          claudeRead(`${ROOT}/crates/rules-engine/src/policy.rs`),
          claudeRead(`${ROOT}/crates/rules-engine/src/classify.rs`),
        ],
      }),
      thread({
        id: "thr_b",
        runtimeId: "gemini-acp",
        events: [
          acpRead(`${ROOT}/crates/rules-engine/src/policy.rs`),
          acpApplied(`${ROOT}/crates/rules-engine/src/policy.rs`),
        ],
      }),
      thread({
        id: "thr_c",
        runtimeId: "codex",
        events: [codexChanged(`${ROOT}/crates/rules-engine/src/explain.rs`)],
      }),
    ]);

    const node = result.nodes.get("rules-engine")!;
    // Threads, not files and not events: five touches from three agents is three.
    expect(node.count).toBe(3);
    expect(node.word).toBe("Threads");
    expect(node.touches).toHaveLength(5);
    expect(new Set(node.touches.map((touch) => touch.threadId))).toEqual(
      new Set(["thr_a", "thr_b", "thr_c"]),
    );

    // One is said in the singular, because "1 Threads" is a sentence nobody would write.
    const one = overlay([thread({ events: [claudeRead(`${ROOT}/crates/tervin-core/src/ids.rs`)] })]);
    expect(one.nodes.get("tervin-core")).toMatchObject({ count: 1, word: "Thread" });
  });

  it("a_scrubbed_playhead_counts_only_what_had_happened_by_then", () => {
    const early = claudeRead(`${ROOT}/crates/rules-engine/src/policy.rs`, ROOT, "2026-11-16T10:01:00Z");
    const atCut = claudeRead(`${ROOT}/crates/rules-engine/src/classify.rs`, ROOT, "2026-11-16T10:03:00Z");
    const late = codexChanged(`${ROOT}/crates/tervin-core/src/ids.rs`, ROOT, "2026-11-16T10:05:00Z");
    const threads = [thread({ events: [early, atCut, late] })];

    // At or before: the same `Date.parse(ts) <= cut` the agent graph is cut by.
    const { touches } = touchesFrom(threads, Date.parse("2026-11-16T10:03:00Z"));
    expect(paths(touches)).toEqual([
      `${ROOT}/crates/rules-engine/src/policy.rs`,
      `${ROOT}/crates/rules-engine/src/classify.rs`,
    ]);
    expect(touchesFrom(threads, LIVE).touches).toHaveLength(3);
  });
});

describe("a read is drawn as read only with evidence it completed (T025)", () => {
  const P = `${ROOT}/crates/rules-engine/src/policy.rs`;
  const verbs = (events: api.TervinEvent[]) =>
    touchesFrom([thread({ events })], LIVE).touches.map((touch) => touch.verb);

  it("a_read_whose_call_completed_successfully_just_before_it_is_drawn_as_read", () => {
    // The order both adapters write since `e994112`: the request, its successful result, the read.
    expect(verbs([requested(P), completed(false), claudeRead(P)])).toEqual(["read"]);
    expect(verbs([completed(false), acpRead(P)])).toEqual(["read"]);
  });

  it("a_read_with_no_successful_completion_before_it_is_drawn_as_asked_to_read", () => {
    // The order every build before `e994112` stored: written from the request, before any result.
    expect(verbs([requested(P), claudeRead(P), completed(false)])).toEqual(["asked"]);
    // A read with nothing before it at all is no more evidence than one after its request.
    expect(verbs([claudeRead(P)])).toEqual(["asked"]);
    // The completion must be the event immediately before it: one with another event between
    // says nothing about this read, which is the stated limit of reading order.
    expect(verbs([completed(false), requested(P), claudeRead(P)])).toEqual(["asked"]);
  });

  it("a_read_after_a_failed_completion_is_drawn_as_asked_to_read", () => {
    // A refused read, or one that found no file, under an old build that wrote the request's
    // `file.read` after a previous call's failure.
    expect(verbs([completed(true), claudeRead(P)])).toEqual(["asked"]);
  });

  it("asked_to_read_is_never_counted_as_read_on_a_node", () => {
    const result = overlay([
      thread({ id: "thr_old", events: [requested(P), claudeRead(P)] }),
      thread({ id: "thr_new", events: [completed(false), claudeRead(`${ROOT}/crates/tervin-core/src/ids.rs`)] }),
    ]);
    // On its node, and with its own verb: the inspector says "asked to read", never "read".
    expect(result.nodes.get("rules-engine")!.touches.map((touch) => touch.verb)).toEqual(["asked"]);
    expect(result.nodes.get("tervin-core")!.touches.map((touch) => touch.verb)).toEqual(["read"]);
  });
});

describe("what the overlay says about the Threads it cannot see into", () => {
  it("a_codex_thread_says_it_reports_changes_and_not_reads", () => {
    const codex = thread({
      id: "thr_codex",
      runtimeId: "codex",
      events: [codexChanged(`${ROOT}/crates/tervin-core/src/ids.rs`)],
    });
    const claude = thread({ id: "thr_claude", events: [claudeRead(`${ROOT}/crates/tervin-core/src/ids.rs`)] });

    const result = touchesFrom([codex, claude], LIVE);
    // Said rather than drawn as a Thread that read nothing: Codex reads through the shell,
    // so no `file.read` is ever written for it.
    expect(result.noReads.get("thr_codex")).toBe("Codex reports changes, not reads");
    expect(result.noReads.has("thr_claude")).toBe(false);
    // Its changes are still counted.
    expect(result.touches.filter((touch) => touch.threadId === "thr_codex")).toHaveLength(1);
  });

  it("a_stored_thread_whose_events_are_not_loaded_is_named_as_not_included", () => {
    // How the store holds a Thread read back from the database: no events until it is opened.
    const stored = thread({ id: "thr_stored", state: "completed", storedOnly: true, events: [] });
    const live = thread({ id: "thr_live", events: [claudeRead(`${ROOT}/crates/tervin-core/src/ids.rs`)] });
    // A live Thread that has not touched a file yet is not "not included": its events are here.
    const quiet = thread({ id: "thr_quiet", events: [] });

    const result = touchesFrom([stored, live, quiet], LIVE);
    expect(result.notIncluded).toEqual(["thr_stored"]);
  });
});

describe("the four fields", () => {
  it("the_overlay_reads_four_payload_fields_and_no_others", () => {
    expect(OVERLAY_FIELDS).toEqual([
      { type: "file.read", field: "path", verb: "read" },
      { type: "patch.proposed", field: "files[].path", verb: "proposed" },
      { type: "patch.applied", field: "files[].path", verb: "changed" },
      { type: "file.changed", field: "change.path", verb: "changed" },
    ]);

    // The vocabulary and every field name in it, from the Rust enum the events are serialised
    // from, so a type or a field added there is in this test without anybody adding it here.
    const source = readFileSync(
      join(new URL("./", import.meta.url).pathname, "..", "..", "..", "..", "crates", "tervin-core", "src", "events.rs"),
      "utf8",
    );
    const start = source.indexOf("pub enum EventPayload {");
    expect(start, "EventPayload has moved: this test is reading the wrong file").toBeGreaterThan(-1);
    let depth = 0;
    let end = start;
    for (let i = source.indexOf("{", start); i < source.length; i++) {
      if (source[i] === "{") depth++;
      else if (source[i] === "}" && --depth === 0) {
        end = i;
        break;
      }
    }
    const body = source.slice(start, end);
    const kinds = [...body.matchAll(/#\[serde\(rename = "([a-z_]+\.[a-z_]+)"\)\]/g)].map((m) => m[1]!);
    // A field on its own line, or the one field of a variant written on one line
    // (`FileChanged { change: FileChange }`).
    const fields = new Set([...body.matchAll(/(?:^\s+|\{ )([a-z_]+): /gm)].map((m) => m[1]!));
    // 33 kinds today; a parse that found a handful has read the wrong span, and the loop
    // below would then pass over a vocabulary it never saw.
    expect(kinds.length).toBeGreaterThan(30);
    expect(kinds).toEqual(expect.arrayContaining(["file.read", "file.changed", "patch.proposed", "patch.applied"]));
    // The parse found the fields this test is about, so an empty set cannot pass it.
    for (const name of ["path", "files", "change", "input_summary", "output_summary", "command"]) {
      expect(fields.has(name), `${name} is a field events.rs declares`).toBe(true);
    }

    // A path the map would place, in every field and in the shape each nested field has.
    const P = `${ROOT}/crates/rules-engine/src/policy.rs`;
    const everything = (type: string): api.TervinEvent["payload"] => ({
      ...Object.fromEntries([...fields].map((name) => [name, P])),
      files: [{ path: P, kind: "modified" }],
      change: { path: P, kind: "modified" },
      steps: [{ description: P, touches: [P] }],
      kinds: [P],
      external_commits: [P],
      type,
    });
    const event = (type: string, payload = everything(type)) =>
      envelope(CLAUDE, ROOT, AT, P, payload, [
        { target: "file", path: P },
        { target: "diff_hunk", path: P, hunk_index: 0 },
      ]);

    // The control: each of the four, so loaded, is read, once, as its own verb; the read after
    // its call's successful result, which is what makes it `read` and not `asked` (T025).
    const own = touchesFrom(
      [
        thread({
          events: [
            completed(false),
            ...["file.read", "patch.proposed", "patch.applied", "file.changed"].map((t) => event(t)),
          ],
        }),
      ],
      LIVE,
    );
    expect(own.touches.map((touch) => touch.verb)).toEqual(["read", "proposed", "changed", "changed"]);

    // Every other type, and each of the four with its own field taken away, places nothing.
    const ownField: Record<string, string> = {
      "file.read": "path",
      "patch.proposed": "files",
      "patch.applied": "files",
      "file.changed": "change",
    };
    const events = kinds.map((type) => {
      const payload = everything(type);
      const own = ownField[type];
      if (own) delete payload[own];
      return event(type, payload);
    });
    const result = touchesFrom([thread({ events })], LIVE);
    expect(result.touches).toEqual([]);
  });
});

describe("module edges from a graph file (T017)", () => {
  /** Three children on screen at the top of a repository, by their project-relative paths. */
  const CHILDREN = [
    { id: "a", path: "crates/a" },
    { id: "b", path: "crates/b" },
    { id: "ui", path: "ui" },
  ];
  const pair = (from: string, to: string, relations: Record<string, number>): api.FilePair => ({ from, to, relations });

  it("file_pairs_roll_up_to_the_children_on_screen_and_a_pair_inside_one_child_is_no_edge", () => {
    const { edges } = rollUp(
      [
        pair("crates/a/src/x.rs", "crates/b/src/y.rs", { imports: 2 }),
        pair("crates/a/src/z.rs", "crates/b/src/lib.rs", { imports_from: 1 }),
        // Inside one child: its own business at this level, and no edge.
        pair("crates/a/src/x.rs", "crates/a/src/z.rs", { imports: 5 }),
        pair("crates/b/src/y.rs", "ui/src/App.tsx", { imports: 1 }),
        // An end under no child on screen: nothing to draw it between.
        pair("docs/notes.md", "crates/a/src/x.rs", { imports: 1 }),
        // `crates/a` does not hold `crates/ab`: whole components, as placement is.
        pair("crates/ab/x.rs", "crates/b/y.rs", { imports: 1 }),
      ],
      CHILDREN,
    );
    expect(edges).toEqual([
      { from: "a", to: "b", count: 3 },
      { from: "b", to: "ui", count: 1 },
    ]);

    // One level in, the same pairs roll up to that level's children instead.
    const inside = rollUp(
      [pair("crates/a/src/x.rs", "crates/a/tests/t.rs", { imports: 1 })],
      [
        { id: "src", path: "crates/a/src" },
        { id: "tests", path: "crates/a/tests" },
      ],
    );
    expect(inside.edges).toEqual([{ from: "src", to: "tests", count: 1 }]);
  });

  it("only_the_import_family_is_drawn_and_the_other_relations_are_counted", () => {
    const { edges, others } = rollUp(
      [
        pair("crates/a/x.rs", "crates/b/y.rs", { imports: 1, calls: 10 }),
        // Only relations outside the family: counted, and no edge at all.
        pair("crates/b/y.rs", "crates/a/x.rs", { contains: 2, calls: 1 }),
      ],
      CHILDREN,
    );
    expect(edges).toEqual([{ from: "a", to: "b", count: 1 }]);
    expect(others).toEqual({ calls: 11, contains: 2 });
    // D6's default, one list.
    expect([...IMPORT_FAMILY].sort()).toEqual(["depends_on", "dynamic_import", "imports", "imports_from", "re_exports"]);
  });
});
