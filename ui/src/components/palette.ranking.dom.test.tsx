/**
 * @vitest-environment jsdom
 *
 * Spec 17.4: what context is allowed to do to the order, what the category column has
 * to fit, and what the palette offers when it matches nothing at all.
 *
 * **The boost is bounded, and that is the claim worth a test.** Spec 17.4 asks for
 * "context-aware" ranking, and the honest version of it is not frecency: a fixed
 * `CONTEXT_BOOST` added to one named category under one named condition, smaller than
 * the 100 points between two of `rank`'s tiers. So it reorders rows that already
 * matched equally well and can never lift a subsequence match above a prefix match.
 * The first test asserts that at the tier boundary — every adjacent pair, with the
 * label-length tiebreak set to the worst case in the boost's favour — because the bound
 * is three numbers in a relationship, and three numbers drift.
 *
 * **`dirty` is the condition, not `files.length`.** `git-service` computes `dirty` to
 * exclude untracked files and says why in its own comment: a repository with build
 * output lying around is not one where somebody is working on a branch. A boost that
 * applied in every repository would mean nothing in any of them, so the branch test
 * asserts the untracked case explicitly rather than only the two obvious ones. Both
 * conditions are here — the branch one and the waiting-Thread one — and each is asserted
 * in both directions, because a boost that never turned off would be a preference
 * wearing the word "context".
 *
 * **The empty state is an action, and it obeys the picker rule.** The v2 mockup's line
 * is *"No matches. ⌘⏎ runs it in the focused pane."* Its shape is right and both of its
 * particulars are wrong — a picker sends no Return (`CLAUDE.md`), and ⌘⏎ already sends a prompt to an agent. What is built is
 * the shape with the existing mechanism: Return writes what was typed onto the focused
 * pane's prompt. The third test reads the bytes back and asserts there is no newline
 * among them, and that the workspace records no Block — the same pair of claims
 * `palette.git.dom.test.tsx` makes about the branch rows.
 *
 * A word about that second half. Nothing here drives a real shell, so "no Block
 * started" is the workspace's own record rather than a shell's report; the version of
 * this claim that a shell answers is `tests/e2e/pickers.e2e.ts`, which presses Return in
 * the pane afterwards and reads the Block that then appears. What is asserted here is
 * that no newline crossed the boundary, so no Return was sent.
 *
 * **The column is a measurement, not an estimate.** jsdom does not lay out text, so no
 * test can ask this screen how wide "Terminal profiles" is. The widths in `MEASURED`
 * were taken from the font the palette is actually drawn in, by summing each character's
 * `hmtx` advance, with kerning ignored, which makes every number an upper bound. The test
 * enforces that the palette's category vocabulary is exactly the set that was measured,
 * so a category added later fails here rather than quietly painting across the label
 * beside it.
 *
 * **The face and the size moved in spec 048, and every number moved with them.** The
 * table used to be Geist Sans at `--text-meta`'s 11.5px, the old `.meta` role, guarded by
 * `design/token-values.test.ts`. The palette is a redrawn region now: its dialog carries
 * `.tv`, so the face is `--font-sans`, which `design/theme.css` sets to Inter, and the
 * category span sets its own `fontSize: 12` inline. So the numbers below are
 * `@fontsource/inter/files/inter-latin-400-normal.woff`, the same face as the `woff2`
 * `design/fonts.css` names, at 12px. The size is asserted on the drawn row in the last
 * test, since no stylesheet holds it any more. The face is not asserted here: vitest
 * stubs a CSS import to an empty string, so this file cannot read `.tv` or `--font-sans`.
 *
 * The method was checked against the number it replaced: the same sum over
 * `geist-sans-latin-400-normal.woff` at 11.5px gives "Terminal profiles" 91.25px, which
 * is what this table recorded and what `design/columns.test.ts` still asserts as its own
 * soundness check for the old face.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
// The component's own text, through Vite rather than through `node:fs`: this file runs
// in jsdom, where `import.meta.url` is the URL the module is served at and not a path on
// disk.
import PALETTE_SOURCE from "./CommandPalette.tsx?raw";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  type RenderResult,
} from "@testing-library/react";
import { installBrowserGaps, mountApp, resetWorkspace, setWindowWidth } from "../app.harness";
import * as api from "../lib/api";
import { useWorkspace, type ThreadView } from "../lib/store";
import { CATEGORY_COLUMN, CommandPalette, CONTEXT_BOOST, rank, type Entry } from "./CommandPalette";
import { paneObservability } from "./TerminalPane";

/**
 * The measured width of every category label the palette can draw, in pixels.
 *
 * Taken from `inter-latin-400-normal.woff` at 12px by the method the header describes.
 * Kerning is ignored, so each number is an upper bound on what the browser will draw.
 * "Terminal profiles" is the widest, and is the one `CATEGORY_COLUMN` has to clear.
 */
const MEASURED: Record<string, number> = {
  Agents: 39.98,
  Alias: 27.16,
  Arrangement: 74.02,
  Branch: 40.15,
  Commit: 43.82,
  Connection: 65.11,
  File: 19.89,
  Folder: 36.05,
  Help: 26.17,
  History: 40.54,
  Keyboard: 54.95,
  Layout: 38.48,
  Notebook: 55.48,
  Panes: 34.82,
  "SSH host": 52.24,
  Show: 31.81,
  Surface: 44.34,
  Tab: 21.83,
  Task: 27.4,
  "Terminal profiles": 95.43,
  Text: 25.22,
  Waiting: 42.75,
  Workflow: 54.49,
  Workspace: 64.39,
};

/* ------------------------------------------------------------------ the ranker */

/** An entry with only the fields `rank` reads. `run` is never called by it. */
function entry(over: Partial<Entry> & { id: string; label: string; category: string }): Entry {
  return { hint: undefined, run: () => {}, ...over };
}

/**
 * A label long enough that the tiebreak takes its whole allowance.
 *
 * `rank` subtracts `min(label.length, 99) / 100`, so 99 characters is the largest
 * penalty a row can carry and one character is the smallest. Every pair below gives the
 * *unboosted, better-matching* row the long label and the *boosted, worse-matching* row
 * the short one — the arrangement in which a boost would break through first.
 */
const LONG = 120;

/* ------------------------------------------------------------- the DOM fixtures */

/** Two branches: one to be found by prefix, one that is simply the head. */
const BRANCHES: api.Branch[] = [
  {
    name: "production-fix",
    is_head: false,
    upstream: null,
    last_commit_sha: "1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b",
    last_commit_subject: "Take the retry off the hot path",
    last_commit_date: "2026-08-11T09:00:00+02:00",
  },
  {
    name: "main",
    is_head: true,
    upstream: "origin/main",
    last_commit_sha: "2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c",
    last_commit_subject: "Write down the road to 1.0",
    last_commit_date: "2026-08-12T09:00:00+02:00",
  },
];

/**
 * An SSH alias that prefix-matches the same query as the branch, with a shorter name.
 *
 * The pair is the whole of the second test: both rows are prefix matches, so they sit
 * in one tier and only the label-length tiebreak separates them — `prod` is shorter, so
 * it leads until the repository has something changed in it. Both are also the kind of
 * thing a person really has: a host called `prod` and a branch called `production-fix`.
 */
const SSH_HOSTS: api.SshHostInfo[] = [
  {
    alias: "prod",
    hostname: "10.0.0.9",
    user: "deploy",
    port: null,
    identity_file: null,
    proxy_jump: null,
    proxy_command: null,
    forward_agent: null,
    request_tty: null,
    source_file: "~/.ssh/config",
    is_pattern: false,
  },
];

/** Everything `connections` answers with, of which only the hosts matter here. */
const CONNECTIONS: api.Connections = {
  shells: [],
  ssh_hosts: SSH_HOSTS,
  ssh_warnings: [],
  multiplexers: [],
  wsl: [],
  tmux_control_mode: { level: "unknown" },
};

/** A repository status with the two facts the boost reads, and nothing else true. */
function repoStatus(over: Partial<api.RepoStatus>): api.RepoStatus {
  return {
    root: "/proj",
    branch: "main",
    head_sha: "2b3c4d5e6f7a8b9c0d1e2f3a4b5c6d7e8f9a0b1c",
    detached: false,
    upstream: "origin/main",
    ahead: 0,
    behind: 0,
    files: [],
    dirty: false,
    operation_in_progress: null,
    ...over,
  };
}

/** One untracked file, which is what `dirty` deliberately does not count. */
const UNTRACKED: api.FileStatus = {
  path: "target/debug/tervin",
  original_path: null,
  stage: "untracked",
  index_change: null,
  worktree_change: null,
};

/** One tracked edit, which is what it does. */
const TRACKED: api.FileStatus = {
  path: "crates/rules-engine/src/lib.rs",
  original_path: null,
  stage: "unstaged",
  index_change: null,
  worktree_change: "modified",
};

/**
 * A Thread stopped on a question, which is the other half of the boost's condition.
 *
 * `waiting_for_permission` rather than an approval request, because the two halves of
 * that condition are read the same way and this one needs nothing else in the store to
 * be true. `deckGroup` files it under "waiting on you", which is what the Deck's own
 * heading and the top bar's chip count.
 */
function waitingThread(): ThreadView {
  return {
    id: "th_1",
    profileId: "profile_1",
    runtimeId: "claude-code",
    title: "Rewrite the retry loop",
    state: "waiting_for_permission",
    events: [],
    capabilities: null,
    permissions: null,
    info: null,
  };
}

/**
 * A query no row can match, and a plausible thing to have typed.
 *
 * Long on purpose. `rank`'s loosest pass is a subsequence over label and category, and
 * a short query finds one of those in almost any sentence — so a two-word query would
 * make the empty state hard to reach and the test that reached it fragile.
 */
const UNMATCHABLE = "cargo test -p rules-engine --nocapture";

/* ------------------------------------------------------------------ DOM readers */

/** A palette row as it is drawn: the category column, the label, and any hint. */
function paletteRows(
  view: RenderResult,
): { category: string; label: string; hint: string | null }[] {
  return view.queryAllByTestId("palette-result").map((row) => {
    const spans = [...row.querySelectorAll("span")];
    if (spans.length < 2 || spans.length > 3) {
      throw new Error(`a palette row has ${spans.length} spans; this reader assumes 2 or 3`);
    }
    return {
      category: spans[0]!.textContent ?? "",
      label: spans[1]!.textContent ?? "",
      hint: spans.length === 3 ? (spans[2]!.textContent ?? "") : null,
    };
  });
}

/** Open the palette and type, the way somebody looking for something by name does. */
function search(view: RenderResult, query: string): void {
  act(() => useWorkspace.getState().setPalette(true));
  fireEvent.change(view.getByTestId("palette-input"), { target: { value: query } });
}

/**
 * Wait until both named labels are on screen, then answer with the order they are in.
 *
 * Both, because the sources they come from arrive on promises: an order read before the
 * branches landed would be an order over one row, and it would agree with whichever
 * expectation was written first.
 *
 * **The rows asked about have to share a group, and this checks that they do.** Since
 * spec 048 the list is drawn in four groups. Within one, rows are in ranking order;
 * across two, the group whose best row ranks higher is drawn first, so the order of two
 * rows from different groups says which group led and nothing about the two rows. A
 * pair that drifted into different groups would turn every claim made through this
 * helper into a claim about something else, so it is refused here.
 */
async function orderOf(view: RenderResult, labels: string[]): Promise<string[]> {
  let rows: ReturnType<typeof paletteRows> = [];
  await waitFor(() => {
    rows = paletteRows(view);
    const found = rows.filter((row) => labels.includes(row.label));
    if (found.length !== labels.length) {
      throw new Error(
        `waiting for ${labels.join(" and ")}; the palette drew ` +
          rows.map((r) => `${r.category}: ${r.label}`).join(" | "),
      );
    }
  });
  const groups = new Set(
    view
      .getAllByTestId("palette-result")
      .filter((row) => labels.includes(row.querySelectorAll("span")[1]?.textContent ?? ""))
      .map((row) => row.closest('[role="group"]')?.getAttribute("aria-label")),
  );
  expect([...groups], `${labels.join(" and ")} are not in one group`).toHaveLength(1);
  return rows.filter((row) => labels.includes(row.label)).map((row) => row.label);
}

/** What `writeToPane` sent, decoded back from the bytes it wrote. */
function written(): string[] {
  return vi
    .mocked(api.ptyWrite)
    .mock.calls.map((call) => new TextDecoder().decode(call[1] as Uint8Array));
}

/**
 * Mount the workspace and wait until its pane can actually send.
 *
 * Not "the spawn was called": until the backend id lands, `writeToPane` drops
 * everything, and an assertion about what the empty state sent would pass against a
 * pane that could not have sent it.
 */
async function openWorkspace(): Promise<RenderResult> {
  const view = await mountApp();
  const paneId = useWorkspace.getState().tabs[0]?.activePaneId;
  if (!paneId) throw new Error("the workspace opened with no pane to fill");
  await waitFor(() => expect(paneObservability(paneId)).toEqual({ kind: "observed" }));
  return view;
}

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  resetWorkspace();
  // Neither is in `resetWorkspace`, and both survive a `cleanup()`. The connections are
  // put in place rather than fetched, since the palette only scans when it finds none.
  useWorkspace.setState({ layouts: null, connections: CONNECTIONS });

  vi.spyOn(api, "gitBranches").mockResolvedValue(BRANCHES);
  vi.spyOn(api, "gitLog").mockResolvedValue([]);
  vi.spyOn(api, "connectionProfiles").mockResolvedValue({ profiles: [], unreadable: [] });
  vi.spyOn(api, "pathComplete").mockResolvedValue([]);
  vi.spyOn(api, "workspaceList").mockResolvedValue([]);
  vi.spyOn(api, "workspaceLoad").mockResolvedValue(null);
  vi.spyOn(api, "ptySpawn").mockResolvedValue({
    pane_id: "backend_pane",
    shell: "zsh",
    integration_installed: true,
    integration_note: null,
  });
  vi.spyOn(api, "ptyWrite").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyResize").mockResolvedValue(undefined);
  vi.spyOn(api, "ptyClose").mockResolvedValue(undefined);
  vi.spyOn(api, "uiLog").mockReturnValue(undefined);
  vi.spyOn(api, "on").mockResolvedValue(() => {});
});

// `App` listens on `window` with capture, so an instance left mounted would keep
// answering after its test finished.
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("what context is allowed to do to the order", () => {
  it("a_context_boost_never_moves_a_weak_match_above_a_prefix_match", () => {
    const boosted = new Set(["Branch"]);
    const q = "abc";

    // The five tiers, each as two rows: the one that matches better and is *not* in
    // context, with the longest label the tiebreak can charge for, and the one in
    // context that matches one tier worse, with the shortest.
    //
    // `weak` is deliberately the row somebody would rather see. The claim is that
    // wanting it there is not enough — this palette is navigated by typing two
    // characters and pressing Return, and a row that arrives at the top because of
    // something happening elsewhere in the workspace is how the wrong one gets taken.
    const strong = {
      prefix: entry({ id: "s1", label: `abc${"x".repeat(LONG)}`, category: "Alias" }),
      substring: entry({ id: "s2", label: `z abc${"x".repeat(LONG)}`, category: "Alias" }),
      haystack: entry({
        id: "s3",
        label: `zz${"x".repeat(LONG)}`,
        category: "Alias",
        hint: "abc",
      }),
      subsequence: entry({
        id: "s4",
        label: `a${"q".repeat(LONG)}b${"q".repeat(LONG)}c`,
        category: "Alias",
      }),
    };
    const weak = {
      substring: entry({ id: "w1", label: "zabc", category: "Branch" }),
      haystack: entry({ id: "w2", label: "x", category: "Branch", hint: "abc" }),
      subsequence: entry({ id: "w3", label: "abxc", category: "Branch" }),
      // "a" alone holds no b and no c; "a branch" holds both, through the category.
      category: entry({ id: "w4", label: "a", category: "Branch" }),
    };

    // Every adjacent pair of tiers, in the direction the boost pushes.
    for (const [better, worse] of [
      [strong.prefix, weak.substring],
      [strong.substring, weak.haystack],
      [strong.haystack, weak.subsequence],
      [strong.subsequence, weak.category],
    ] as const) {
      // Built worse-first, so a `rank` that lost its sort entirely would fail here
      // rather than pass on the order it was handed.
      const order = rank([worse, better], q, boosted).map((e) => e.id);
      expect(order, `${worse.id} in context outranked ${better.id}`).toEqual([
        better.id,
        worse.id,
      ]);
    }

    // And the arithmetic behind it, stated once rather than left implied by the four
    // cases above: the boost has to be smaller than the distance between two tiers,
    // less whatever the length tiebreak can add back.
    expect(CONTEXT_BOOST).toBeLessThan(100 - 0.99);

    // The other half, without which every assertion above would hold of a `rank` that
    // ignored `boosted` completely: inside one tier, the boost decides.
    const tied = [
      entry({ id: "t1", label: "abcd", category: "Alias" }),
      entry({ id: "t2", label: "abcde", category: "Branch" }),
    ];
    expect(rank(tied, q, new Set()).map((e) => e.id)).toEqual(["t1", "t2"]);
    expect(rank(tied, q, boosted).map((e) => e.id)).toEqual(["t2", "t1"]);
  });

  it("leaves two rows that score alike in the order they were built", () => {
    // The header claims this rather than arranging it: `Array.prototype.sort` is stable
    // in every engine Tervin ships on and the entry list is built in a fixed order, so
    // nothing in `rank` has to do anything for two identically-scoring rows to keep
    // their order. Asserted because "no code was needed" is exactly the kind of claim
    // that stops being true quietly — a comparator that fell back to something else on
    // a tie would reorder the palette between renders with nothing on screen to say why.
    //
    // Identical in every input the score reads: same tier, same label length, same
    // category, no hint and no chord. Run both ways round, so a sort that reversed
    // equal elements fails one of the two.
    const first = entry({ id: "e1", label: "abcx", category: "Alias" });
    const second = entry({ id: "e2", label: "abcy", category: "Alias" });
    expect(rank([first, second], "abc", new Set()).map((e) => e.id)).toEqual(["e1", "e2"]);
    expect(rank([second, first], "abc", new Set()).map((e) => e.id)).toEqual(["e2", "e1"]);
  });

  it("branches_rank_higher_only_when_the_repository_has_changes", async () => {
    const view = await openWorkspace();

    // A saved host called `prod` and a branch called `production-fix`. Both are prefix
    // matches for "prod", so they are in one tier, and the shorter label leads.
    act(() => useWorkspace.setState({ gitStatus: repoStatus({}) }));
    search(view, "prod");
    expect(await orderOf(view, ["prod", "production-fix"])).toEqual(["prod", "production-fix"]);

    // Untracked files are not changes. `git-service` decides this — a repository with
    // build output lying around is not one where somebody is working on a branch — and
    // the palette reads its answer rather than counting `files` itself, which would
    // boost branches in every repository that has ever been built in.
    act(() =>
      useWorkspace.setState({ gitStatus: repoStatus({ files: [UNTRACKED], dirty: false }) }),
    );
    expect(await orderOf(view, ["prod", "production-fix"])).toEqual(["prod", "production-fix"]);

    // One tracked edit, and the branch leads. Nothing about the query changed.
    act(() =>
      useWorkspace.setState({
        gitStatus: repoStatus({ files: [UNTRACKED, TRACKED], dirty: true }),
      }),
    );
    expect(await orderOf(view, ["prod", "production-fix"])).toEqual(["production-fix", "prod"]);

    // It is the Branch row that moved, not a row that happens to be named after one.
    const branch = paletteRows(view).find((row) => row.label === "production-fix");
    expect(branch?.category).toBe("Branch");
  });

  it("agent rows rank higher only while a Thread is waiting on the user", async () => {
    const view = await openWorkspace();

    // "New pane" and "New Thread" both start with "new", so they are in one tier and
    // the shorter label leads. This is the spec's second condition in the plainest form
    // it takes: with an agent stopped on a question, the row that gets you to an agent
    // is the one under the cursor.
    search(view, "new");
    expect(await orderOf(view, ["New pane", "New Thread"])).toEqual(["New pane", "New Thread"]);

    act(() => useWorkspace.setState({ threads: { th_1: waitingThread() } }));
    expect(await orderOf(view, ["New pane", "New Thread"])).toEqual(["New Thread", "New pane"]);

    // A Thread that is working is not waiting on anybody, and the palette goes back to
    // its ordinary order — the boost tracks the workspace rather than the existence of
    // a Thread, which is the difference between context and a preference.
    act(() =>
      useWorkspace.setState({ threads: { th_1: { ...waitingThread(), state: "editing" } } }),
    );
    expect(await orderOf(view, ["New pane", "New Thread"])).toEqual(["New pane", "New Thread"]);
  });
});

describe("a Thread's row (spec 005 T023)", () => {
  it("a_thread_row_names_its_role_as_its_hint", async () => {
    // The Role the launch recorded on the Thread, as its name; a Thread with none has no hint
    // rather than a stand-in word, and the row opens that Thread.
    const view = await openWorkspace();
    act(() =>
      useWorkspace.setState({
        threads: {
          th_1: { ...waitingThread(), state: "editing", role: { id: "role_t", name: "tester", glyph: "tester", colour: "#4ade80" } },
          th_2: { ...waitingThread(), id: "th_2", title: "Sweep the cache", state: "editing" },
        },
      }),
    );
    search(view, "open thread");
    await waitFor(() => expect(paletteRows(view).some((row) => row.label === "Open Thread, Sweep the cache")).toBe(true));
    const rows = paletteRows(view);
    expect(rows.find((row) => row.label === "Open Thread, Rewrite the retry loop")).toEqual({
      category: "Agents", label: "Open Thread, Rewrite the retry loop", hint: "tester",
    });
    expect(rows.find((row) => row.label === "Open Thread, Sweep the cache")!.hint).toBeNull();
    // A Role filter that would leave the opened Thread out of Agents is cleared.
    act(() => useWorkspace.setState({ agentsRoleFilter: { id: "role_other", name: "coder" } }));
    const press = (title: string) => {
      search(view, "open thread");
      const row = view.getAllByTestId("palette-result").find((one) => one.textContent?.includes(title))!;
      fireEvent.mouseEnter(row);
      fireEvent.click(row);
    };
    press("Rewrite the retry loop");
    expect(useWorkspace.getState().activeThreadId).toBe("th_1");
    expect(useWorkspace.getState().surface).toBe("agents");
    expect(useWorkspace.getState().agentsRoleFilter).toBeNull();
    // A row read back from the database has no events until opened, as the Agents row does it.
    const opened = vi.fn(() => Promise.resolve());
    act(() =>
      useWorkspace.setState((s) => ({
        openStoredThread: opened,
        threads: { ...s.threads, th_2: { ...s.threads.th_2!, storedOnly: true } },
      })),
    );
    press("Sweep the cache");
    expect(opened).toHaveBeenCalledExactlyOnceWith("th_2");
  });
});

describe("the empty state", () => {
  it("an_empty_result_types_the_query_at_the_pane_and_sends_no_return", async () => {
    const view = await openWorkspace();

    search(view, UNMATCHABLE);
    await waitFor(() => expect(paletteRows(view)).toHaveLength(0));

    const empty = view.getByTestId("palette-empty");
    expect(empty.textContent).toContain(`Nothing matches “${UNMATCHABLE}”`);
    expect(empty.textContent).toContain(
      "Return types it at the focused pane's prompt. No Return is sent with it; your shell's key bindings apply.",
    );

    fireEvent.keyDown(view.getByTestId("palette-input"), { key: "Enter" });

    // What crossed the boundary is the text and only the text. No newline, no carriage
    // return: the offer was to put it on the prompt, and that is the whole of what was
    // done. It is also verbatim — nothing quoted it, because the user typed a command
    // line rather than picking a path the palette chose for them.
    expect(written()).toEqual([UNMATCHABLE]);
    expect(written()[0]).not.toMatch(/[\r\n]/);

    // And no Block opened. The workspace's own record of commands in flight is empty and
    // so is its list of finished ones. No shell sits behind this lane, so this says
    // nothing about one; `tests/e2e/pickers.e2e.ts` is where a real one is driven.
    expect(useWorkspace.getState().runningBlocks).toEqual({});
    expect(useWorkspace.getState().blocks).toEqual([]);

    // The palette got out of the way, and it left the text where it can be read before
    // Return is pressed — a line typed into a pane on a surface nobody is looking at
    // cannot be read first, and reading it first is the whole of what the rule is worth.
    expect(useWorkspace.getState().paletteOpen).toBe(false);
    expect(useWorkspace.getState().surface).toBe("terminal");
  });

  it("does not offer a pane it does not have", async () => {
    // The palette on its own, over a workspace with no tabs in it: there is no focused
    // pane and nothing to put anything in. The offer must not be made — an empty state
    // naming a key that would do nothing is the dead end spec 17.4 exists to remove.
    act(() => useWorkspace.getState().setPalette(true));
    const view = render(<CommandPalette onNewPane={() => {}} />);
    fireEvent.change(view.getByTestId("palette-input"), { target: { value: UNMATCHABLE } });

    const empty = view.getByTestId("palette-empty");
    expect(empty.textContent).toContain("there is no focused pane to put it in");
    expect(empty.textContent).not.toContain("Return puts it");

    fireEvent.keyDown(view.getByTestId("palette-input"), { key: "Enter" });
    expect(api.ptyWrite).not.toHaveBeenCalled();
    // Still open, because nothing happened. A palette that closed on a Return it could
    // not answer would look exactly like one that had answered it.
    expect(useWorkspace.getState().paletteOpen).toBe(true);
  });
});

describe("the category column", () => {
  it("draws every category it can emit inside the width it reserves", () => {
    // Read out of the component rather than listed here, so a category added without a
    // measurement fails this rather than appearing on screen unmeasured. Both spellings
    // are covered: the literal on its own line, and the `is_dir ? "Folder" : "File"`
    // pair the file rows use.
    //
    // Up to the next comma, where this used to take the rest of the line: spec 048
    // wrote some entries on one line, and the rest of such a line holds the hint and
    // the argument of `run`, which are not categories. No category has a comma in it.
    const emitted = new Set<string>();
    for (const [, tail] of PALETTE_SOURCE.matchAll(/\bcategory:([^,\n]*)/g)) {
      for (const [, literal] of tail!.matchAll(/"([^"]+)"/g)) emitted.add(literal!);
    }

    expect(
      [...emitted].sort(),
      `A category the palette can draw has no measured width. Add it to MEASURED with ` +
        `the number the header says how to take, and widen CATEGORY_COLUMN if it does ` +
        `not fit — nothing clips this column, so a name too long for it paints across ` +
        `the label beside it.`,
    ).toEqual(Object.keys(MEASURED).sort());

    for (const [category, width] of Object.entries(MEASURED)) {
      expect(
        width,
        `“${category}” is wider than the column it is drawn in`,
      ).toBeLessThanOrEqual(CATEGORY_COLUMN);
    }
  });

  it("reserves that width on the row a person actually sees", async () => {
    const view = await openWorkspace();
    search(view, "prod");
    await orderOf(view, ["prod", "production-fix"]);

    // The measurement above is about a column; this is the column. Without it the
    // constant could be right and unused, which is the shape the old 74 was in once
    // "Terminal profiles" arrived beside it.
    const column = view.getAllByTestId("palette-result")[0]!.querySelector("span")!;
    expect(column.style.width).toBe(`${CATEGORY_COLUMN}px`);
    // The size every number in `MEASURED` was taken at. It is the span's own since spec
    // 048, so this is the only place it can be held.
    expect(column.style.fontSize).toBe("12px");
  });
});
