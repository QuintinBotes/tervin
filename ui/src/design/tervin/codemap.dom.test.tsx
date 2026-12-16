/**
 * @vitest-environment jsdom
 *
 * The Graph surface's Code view (spec 053 T009): what opening it reads, what each source's
 * row says pressing it does, what a map says about itself, and that an answer is kept only
 * for the press that asked for it.
 *
 * Drawn through `GraphSurface`, so the hook, the store and the markup are the ones the
 * window runs. The host is absent here, as it is under every jsdom test: `fsListDir` and
 * `codeMapRead` are given answers in the real shapes (`api.ts`'s mirrors of
 * `code_map.rs`), and every other command a test names is spied to show it was not asked.
 *
 * **Nothing runs on opening the view** (FR-002) is the claim the first test exists for:
 * the cargo row starts `cargo metadata`, and opening a view is not consent to run anything.
 */

import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type MockInstance } from "vitest";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import * as api from "../../lib/api";
import { installBrowserGaps, resetWorkspace, setWindowWidth } from "../../app.harness";
import { useWorkspace, type ThreadView } from "../../lib/store";
import { GraphSurface } from "../../surfaces/graph/GraphSurface";
import { thread } from "../../surfaces/graph/fleet.fixture";

const A = "/Users/q/Projects/tervin";
const B = "/Users/q/Projects/resume";

function environment(root: string): api.ShellEnvironment {
  return { project_root: root, notices: [] } as unknown as api.ShellEnvironment;
}

/** One root listing, in `fs_list_dir`'s shape: a name ending in `/` is a directory. */
function listing(root: string, names: string[]): api.DirEntry[] {
  return names.map((name) => {
    const dir = name.endsWith("/");
    const bare = dir ? name.slice(0, -1) : name;
    return { name: bare, path: `${root}/${bare}`, is_dir: dir, hidden: false, ignored: false, symlink: false };
  });
}

const EVERY_SOURCE = ["Cargo.toml", "package.json", "graphify-out/", "src/", "README.md"];

function map(source: api.CodeMapSource, root = A, over: Partial<api.CodeMap> = {}): api.CodeMap {
  const crates = source === "cargo";
  return {
    source,
    root,
    read_at: "2026-11-16T10:42:13Z",
    origin: {
      program: crates ? "/Users/q/.cargo/bin/cargo" : null,
      file: crates ? null : `${root}/package.json`,
      version: null,
      built_at_commit: null,
      modified_at: null,
    },
    nodes: crates
      ? [
          { id: "tervin-core", name: "tervin-core", dir: "crates/tervin-core", kind: "crate", external_dependencies: 2, dev_dependencies: [] },
          { id: "rules-engine", name: "rules-engine", dir: "crates/rules-engine", kind: "crate", external_dependencies: 0, dev_dependencies: [] },
        ]
      : [{ id: "tervin", name: "tervin", dir: "", kind: "package", external_dependencies: 40, dev_dependencies: [] }],
    edges: crates ? [{ from: "rules-engine", to: "tervin-core", kind: "path_dep", label: "path dependency" }] : [],
    file_pairs: [],
    cannot_tell: crates ? "Cargo knows crates, not modules" : "package.json knows declared dependencies, not imports",
    not_drawn: {},
    truncated: null,
    outside: [],
    notes: [],
    ...over,
  };
}

/** A promise the test settles, so an answer can arrive after the window has moved on. */
function later<T>() {
  let settle!: (value: T) => void;
  const promise = new Promise<T>((resolve) => {
    settle = resolve;
  });
  return { promise, settle };
}

let listDir: MockInstance<typeof api.fsListDir>;
let read: MockInstance<typeof api.codeMapRead>;
let unasked: MockInstance[];

beforeAll(() => {
  installBrowserGaps();
  setWindowWidth(1400);
});

beforeEach(() => {
  resetWorkspace();
  useWorkspace.setState({ environment: environment(A), surface: "graph", graphView: "code" });
  listDir = vi.spyOn(api, "fsListDir").mockImplementation(async (path) => listing(path ?? A, EVERY_SOURCE));
  read = vi.spyOn(api, "codeMapRead").mockImplementation(async (source) => map(source));
  unasked = [
    vi.spyOn(api, "threadWorktrees"),
    vi.spyOn(api, "gitBranches"),
    vi.spyOn(api, "gitStatus"),
  ];
  // A stored Thread's events stay unread, so one that was never opened stays that way.
  vi.spyOn(api, "threadEvents").mockReturnValue(new Promise(() => {}));
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const offer = () => screen.getByTestId("code-offer");
const rows = () => within(offer()).getAllByTestId("code-source");
const row = (label: string) => rows().find((el) => el.textContent?.includes(label))!;
const nodeNames = (container: HTMLElement) =>
  [...container.querySelectorAll('[data-slot="graph-node"]')].map((el) => el.getAttribute("aria-label"));

async function opened() {
  const view = render(<GraphSurface />);
  await waitFor(() => expect(rows().length).toBeGreaterThan(0));
  return view;
}

async function press(label: string) {
  await act(async () => fireEvent.click(within(offer()).getByRole("button", { name: label })));
}

const AT = "2026-11-16T10:00:00Z";
const CLAUDE = { runtime_id: "claude-code", display_name: "Claude Code", tier: "structured" };
const CODEX = { runtime_id: "codex", display_name: "Codex", tier: "structured" };
let seq = 0;

/** An event in the envelope every adapter writes, with the payload a constructor of its writes. */
function said(
  payload: api.TervinEvent["payload"],
  ts = AT,
  cwd: string | null = A,
  agent: api.TervinEvent["agent"] = CLAUDE,
): api.TervinEvent {
  seq += 1;
  return { id: `evt_${seq}`, thread_id: null, ts, agent, project: A, cwd, summary: "", raw: null, links: [], payload };
}

/** A read that completed: its call's successful result, then the read, as both adapters write it. */
const readOf = (path: string, ts = AT) => [
  said({ type: "tool.completed", tool_use_id: "toolu_r", tool_name: "Read", is_error: false, output_summary: "" }, ts),
  said({ type: "file.read", path }, ts),
];
/** A read with no completion before it: what a build before `e994112` stored. */
const askedOf = (path: string, ts = AT) => said({ type: "file.read", path }, ts);
const proposedOf = (path: string, ts = AT) => said({ type: "patch.proposed", files: [{ path, kind: "modified" }] }, ts);
const appliedOf = (path: string, ts = AT, cwd: string | null = A) =>
  said({ type: "patch.applied", files: [{ path, kind: "modified" }], authority: "provider_native" }, ts, cwd);
const codexChangedOf = (path: string, ts = AT) =>
  said({ type: "file.changed", change: { path, kind: "modified" } }, ts, A, CODEX);

/** This window's Threads, as the store holds them. */
function hold(...threads: ThreadView[]) {
  act(() => useWorkspace.setState({ threads: Object.fromEntries(threads.map((t) => [t.id, t])) }));
}

/** The words beside a node: its overlay, or null when it carries none. */
function overlayOn(container: HTMLElement, name: string) {
  const node = [...container.querySelectorAll('[data-slot="graph-node"]')].find(
    (el) => el.querySelector('[data-slot="graph-node-label"]')?.textContent === name,
  );
  return node?.querySelector('[data-slot="graph-node-overlay"]')?.textContent ?? null;
}

/** Move the window to another project the way the host's answer does: `refreshEnvironment`. */
async function moveTo(root: string) {
  vi.spyOn(api, "environment").mockResolvedValue(environment(root));
  await act(() => useWorkspace.getState().refreshEnvironment());
}

describe("what opening the Code view reads", () => {
  it("opening_the_code_view_lists_the_root_and_reads_and_runs_nothing_else", async () => {
    await opened();
    expect(listDir).toHaveBeenCalledTimes(1);
    expect(listDir).toHaveBeenCalledWith(A);
    expect(read).not.toHaveBeenCalled();
    for (const spy of unasked) expect(spy).not.toHaveBeenCalled();
    // Nothing is drawn as a map before a press, and the view says so.
    expect(document.querySelector('[data-slot="graph-canvas"]')).toBeNull();
    expect(screen.getByTestId("code-unread").textContent).toContain("No map read yet");
  });

  it("each_source_the_root_has_is_offered_with_what_pressing_it_does", async () => {
    await opened();
    // One row per source present at the root, in a fixed order, each a button and a sentence.
    expect(rows().map((el) => within(el).getByRole("button").textContent)).toEqual([
      "Read the Cargo workspace",
      "Read the package.json workspace",
      "Read graphify-out/graph.json",
    ]);
    expect(row("package.json").textContent).toContain("Reads package.json, pnpm-workspace.yaml and tsconfig.json as data");
    expect(row("package.json").textContent).toContain("Runs nothing");

    // A root holding only some of them is offered only those.
    cleanup();
    listDir.mockImplementation(async (path) => listing(path ?? A, ["pnpm-workspace.yaml", "src/"]));
    await opened();
    expect(rows().map((el) => within(el).getByRole("button").textContent)).toEqual([
      "Read the package.json workspace",
    ]);
  });

  it("the_offer_for_a_graph_file_names_no_commit_and_no_time", async () => {
    await opened();
    const text = row("graphify-out").textContent!;
    expect(text).toContain("a graph graphify wrote");
    // The listing knows a directory is there and nothing else: no commit, no time.
    expect(text).not.toMatch(/\b[0-9a-f]{7,40}\b/);
    expect(text).not.toMatch(/\d{1,2}:\d{2}/);
    expect(text).not.toMatch(/\b(?:built|written|commit|HEAD)\b/);
  });

  it("the_cargo_row_says_it_runs_cargo_metadata_from_your_home_directory", async () => {
    await opened();
    const text = row("Cargo").textContent!;
    expect(text).toContain("Runs cargo metadata --no-deps --offline");
    expect(text).toContain("with the cargo your environment selects");
    expect(text).toContain("from your home directory");
  });

  it("a_root_with_no_source_says_which_files_it_looked_for", async () => {
    listDir.mockImplementation(async (path) => listing(path ?? A, ["src/", "README.md"]));
    render(<GraphSurface />);
    const empty = await screen.findByTestId("code-no-source");
    for (const name of ["Cargo.toml", "package.json", "pnpm-workspace.yaml", "graphify-out/graph.json"]) {
      expect(empty.textContent).toContain(name);
    }
    expect(screen.queryAllByTestId("code-source")).toEqual([]);
    expect(read).not.toHaveBeenCalled();
  });
});

describe("what a map says about itself", () => {
  it("a_map_names_its_source_when_it_was_read_and_what_it_cannot_tell", async () => {
    const view = await opened();
    await press("Read the Cargo workspace");
    expect(read).toHaveBeenCalledWith("cargo");

    const header = screen.getByTestId("code-header");
    expect(header.textContent).toMatch(/Cargo workspace, read \d\d:\d\d:\d\d by \/Users\/q\/\.cargo\/bin\/cargo/);
    expect(header.textContent).toContain("Cargo knows crates, not modules");
    expect(nodeNames(view.container)).toEqual(["rules-engine", "tervin-core"]);
    expect(view.container.querySelector('[data-slot="graph-canvas"]')!.getAttribute("aria-label")).toBe(
      "2 packages, 1 dependency",
    );
    // A bound the read hit, and what it named and did not open, are said rather than left out.
    cleanup();
    useWorkspace.setState({ codeMaps: {}, codeMapShown: null });
    read.mockImplementation(async (source) =>
      map(source, A, {
        truncated: "Stopped at 2,000 packages; the rest are not drawn.",
        not_drawn: { "path dependencies on crates outside the workspace": 1 },
        outside: ["/Users/q/Projects/shared"],
        notes: ["A workspaces form Tervin does not read."],
      }),
    );
    await opened();
    await press("Read the Cargo workspace");
    const said = screen.getByTestId("code-header").textContent!;
    expect(said).toContain("Stopped at 2,000 packages; the rest are not drawn.");
    expect(said).toContain("1 path dependencies on crates outside the workspace, not drawn");
    expect(said).toContain("/Users/q/Projects/shared");
    expect(said).toContain("A workspaces form Tervin does not read.");
  });

  it("a_read_that_fails_says_the_hosts_sentence_and_draws_no_map", async () => {
    // US1.5 and US1.6: the binaries sentence, or cargo's status, verbatim; never an empty map.
    read.mockRejectedValue(new Error("cargo metadata exited with status 101"));
    const view = await opened();
    await press("Read the Cargo workspace");
    expect(row("Cargo").textContent).toContain("cargo metadata exited with status 101");
    expect(view.container.querySelector('[data-slot="graph-canvas"]')).toBeNull();
    expect(screen.queryByTestId("code-header")).toBeNull();
  });

  it("a_second_source_read_is_a_switch_and_never_a_merge", async () => {
    const view = await opened();
    await press("Read the Cargo workspace");
    await press("Read the package.json workspace");
    // The second source alone: neither says the other's node is the same thing (D10).
    expect(nodeNames(view.container)).toEqual(["tervin"]);
    expect(screen.getByTestId("code-header").textContent).toContain("package.json workspace");

    // The first is held, and showing it again reads nothing again.
    await press("Show the Cargo workspace");
    expect(nodeNames(view.container)).toEqual(["rules-engine", "tervin-core"]);
    expect(read).toHaveBeenCalledTimes(2);
  });
});

describe("a way into one package (T011)", () => {
  const CRATE = `${A}/crates/rules-engine`;

  beforeEach(() => {
    listDir.mockImplementation(async (path) => {
      if (path === CRATE) {
        return listing(CRATE, ["src/", "target/", "Cargo.toml"]).map((e) =>
          e.name === "target" ? { ...e, ignored: true } : e,
        );
      }
      if (path === `${CRATE}/src`) return listing(`${CRATE}/src`, ["policy.rs"]);
      return listing(path ?? A, EVERY_SOURCE);
    });
  });

  const into = async (container: HTMLElement, name: string) => {
    const node = [...container.querySelectorAll('[data-slot="graph-node"]')].find((el) =>
      el.getAttribute("aria-label")?.startsWith(name),
    )!;
    await act(async () => fireEvent.click(node));
  };

  it("the_breadcrumb_says_where_the_reader_is_and_goes_back_a_level", async () => {
    const view = await opened();
    await press("Read the Cargo workspace");
    // The top level has no trail: it is the map's own header that says where this is.
    expect(screen.queryByTestId("code-trail")).toBeNull();

    await into(view.container, "rules-engine");
    await waitFor(() => expect(screen.getByTestId("code-trail").textContent).toContain("Cargo workspace / rules-engine"));
    await into(view.container, "src");
    await waitFor(() =>
      expect(screen.getByTestId("code-trail").textContent).toContain("Cargo workspace / rules-engine / src"),
    );
    expect(view.container.querySelector('[data-slot="graph-canvas"]')!.textContent).toContain("policy.rs");

    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Up to rules-engine" })));
    expect(screen.getByTestId("code-trail").textContent).toContain("Cargo workspace / rules-engine");
    expect(screen.getByTestId("code-trail").textContent).not.toContain("/ src");
    await act(async () => fireEvent.click(screen.getByRole("button", { name: "Up to Cargo workspace" })));
    expect(screen.queryByTestId("code-trail")).toBeNull();
    expect(nodeNames(view.container)).toEqual(["rules-engine", "tervin-core"]);
  });

  it("a_level_with_no_graph_file_has_no_edges_and_says_where_module_edges_come_from", async () => {
    const view = await opened();
    await press("Read the Cargo workspace");
    expect(view.container.querySelectorAll('[data-slot="graph-edge"]')).toHaveLength(1);

    await into(view.container, "rules-engine");
    await waitFor(() => expect(screen.getByTestId("code-trail")).toBeTruthy());
    // Never a guess: Cargo's map has nothing to say inside a crate, and the view says so.
    expect(view.container.querySelectorAll('[data-slot="graph-edge"]')).toHaveLength(0);
    expect(view.container.textContent).toContain(
      "Neither Cargo nor package.json knows which module uses which. A graph file another tool wrote is where module edges come from.",
    );
  });

  it("an_ignored_directory_is_drawn_as_ignored_in_words", async () => {
    const view = await opened();
    await press("Read the Cargo workspace");
    await into(view.container, "rules-engine");
    await waitFor(() => expect(nodeNames(view.container)).toContain("target, ignored by git"));
    // In words under the node as well as in its name, and not on the ones git does not ignore.
    const target = [...view.container.querySelectorAll('[data-slot="graph-node"]')].find(
      (el) => el.getAttribute("aria-label") === "target, ignored by git",
    )!;
    expect(target.querySelector('[data-slot="graph-caption"]')!.textContent).toBe("ignored by git");
    expect(nodeNames(view.container)).toContain("src");
  });

  it("the_overlay_is_drawn_at_every_level_by_the_same_placement", async () => {
    // One read in the project's tree, and one change made in a Thread's own checkout of it:
    // both are `crates/rules-engine/src/policy.rs`, at every level the reader opens.
    const WT = "/Users/q/Library/Application Support/tervin/worktrees/thr_iso";
    hold(
      thread({ id: "thr_here", events: readOf(`${CRATE}/src/policy.rs`) }),
      thread({
        id: "thr_iso",
        placement: { kind: "isolated", tier: "worktree", worktree: { path: WT, cwd: WT, repo: A, branch: "tervin/thr_iso" } },
        events: [appliedOf(`${WT}/crates/rules-engine/src/policy.rs`, AT, WT)],
      }),
    );
    const view = await opened();
    await press("Read the Cargo workspace");
    expect(nodeNames(view.container)).toEqual(["rules-engine, 2 Threads", "tervin-core"]);

    await into(view.container, "rules-engine");
    await waitFor(() => expect(nodeNames(view.container)).toContain("src, 2 Threads"));
    expect(nodeNames(view.container)).toContain("target, ignored by git");

    await into(view.container, "src");
    await waitFor(() => expect(overlayOn(view.container, "policy.rs")).toBe("2 Threads"));
  });

  it("a_file_on_a_level_is_a_picture_and_not_a_control", async () => {
    const view = await opened();
    await press("Read the Cargo workspace");
    await into(view.container, "rules-engine");
    await waitFor(() => expect(nodeNames(view.container)).toContain("src"));
    // `Cargo.toml` is drawn, and there is no way into a file, so it is not a button that does nothing.
    const file = [...view.container.querySelectorAll('[data-slot="graph-node"]')].find((el) =>
      el.textContent?.includes("Cargo.toml"),
    )!;
    expect(file.getAttribute("role")).toBeNull();
    expect(file.getAttribute("tabindex")).toBeNull();
  });
});

describe("module edges from a graph file (T017)", () => {
  const BUILT = "5a8bd6d0c1e2f3a4b5c6d7e8f9a0b1c2d3e4f5a6";
  const HEAD = "7f9e887aa1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6";

  const graphFile = (): api.CodeMap =>
    map("graph_file", A, {
      origin: {
        program: null,
        file: "graphify-out/graph.json",
        version: "0.9.108",
        built_at_commit: BUILT,
        modified_at: "2026-11-15T09:00:00Z",
      },
      nodes: [],
      edges: [],
      file_pairs: [
        { from: "crates/a/src/lib.rs", to: "ui/src/App.tsx", relations: { imports: 1, calls: 4 } },
        { from: "crates/a/src/lib.rs", to: "crates/b/src/lib.rs", relations: { imports: 2 } },
      ],
      cannot_tell: "graphify's picture as of 5a8bd6d; links it inferred are not drawn",
      not_drawn: { "links graphify marked INFERRED": 2225, "links graphify marked AMBIGUOUS": 3 },
    });

  const status = (root: string, head: string) =>
    ({ root, head_sha: head, branch: "main", files: [] }) as unknown as api.RepoStatus;

  beforeEach(() => {
    read.mockImplementation(async (source) => (source === "graph_file" ? graphFile() : map(source)));
    listDir.mockImplementation(async (path) => listing(path ?? A, ["crates/", "ui/", "graphify-out/", "README.md"]));
  });

  const header = async () => {
    await opened();
    await press("Read graphify-out/graph.json");
    return screen.getByTestId("code-header").textContent!;
  };

  it("the_header_says_built_at_and_head_as_this_window_last_observed_it_or_built_at_head", async () => {
    useWorkspace.setState({ gitStatus: status(A, HEAD) });
    const said = await header();
    expect(said).toContain("graphify 0.9.108, built at 5a8bd6d, written ");
    expect(said).toContain("; HEAD is 7f9e887");

    // The commit the graph was built at is the one this window last saw checked out.
    cleanup();
    useWorkspace.setState({ codeMaps: {}, codeMapShown: null, gitStatus: status(A, BUILT) });
    const same = await header();
    expect(same).toContain("graphify 0.9.108, built at HEAD, written ");
    expect(same).not.toContain("HEAD is");
  });

  it("the_header_says_head_not_observed_when_the_window_has_no_status_for_this_root", async () => {
    // A status for another project is no status for this one.
    useWorkspace.setState({ gitStatus: status(B, HEAD) });
    expect(await header()).toContain("built at 5a8bd6d, written ");
    expect(screen.getByTestId("code-header").textContent).toContain("; HEAD not observed in this window");
    cleanup();
    useWorkspace.setState({ codeMaps: {}, codeMapShown: null, gitStatus: null });
    expect(await header()).toContain("; HEAD not observed in this window");
    // And nothing asked git for one.
    for (const spy of unasked) expect(spy).not.toHaveBeenCalled();
  });

  it("the_header_counts_what_graphify_inferred_and_was_not_drawn", async () => {
    const said = await header();
    expect(said).toContain("2,225 links graphify marked INFERRED, not drawn");
    expect(said).toContain("3 links graphify marked AMBIGUOUS, not drawn");
  });

  it("the_top_level_of_a_graph_file_is_the_repositorys_directories", async () => {
    await header();
    const canvas = document.querySelector('[data-slot="graph-canvas"]')!;
    // The root's directories, as `fs_list_dir` listed them; `README.md` is a file and is not one.
    expect(
      [...canvas.querySelectorAll('[data-slot="graph-node"]')].map((el) => el.getAttribute("aria-label")),
    ).toEqual(["crates", "graphify-out", "ui"]);
    // `crates/a` to `crates/b` is inside one directory here; `crates` to `ui` is the one edge.
    const edges = [...canvas.querySelectorAll('[data-slot="graph-edge"]')];
    expect(edges.map((edge) => edge.querySelector("title")!.textContent)).toEqual(["1 import link"]);
    expect(screen.getByTestId("code-level-others").textContent).toBe(
      "Between these, not drawn: 4 calls.",
    );
  });
});

describe("an answer is kept only for the press that asked for it", () => {
  it("changing_project_drops_the_map_and_returns_to_the_offer", async () => {
    const view = await opened();
    await press("Read the Cargo workspace");
    expect(nodeNames(view.container)).toHaveLength(2);

    await act(() => useWorkspace.getState().adoptProject(B));
    expect(useWorkspace.getState().codeMaps).toEqual({});
    await waitFor(() => expect(listDir).toHaveBeenLastCalledWith(B));
    expect(view.container.querySelector('[data-slot="graph-canvas"]')).toBeNull();
    expect(screen.getByTestId("code-unread")).toBeTruthy();
  });

  it("an_answer_for_a_project_left_while_it_was_read_is_dropped", async () => {
    const answer = later<api.CodeMap>();
    read.mockReturnValueOnce(answer.promise);
    const view = await opened();
    await press("Read the Cargo workspace");

    await moveTo(B);
    await act(async () => answer.settle(map("cargo", A)));
    expect(useWorkspace.getState().codeMaps).toEqual({});
    expect(view.container.querySelector('[data-slot="graph-canvas"]')).toBeNull();
  });

  it("an_answer_from_before_a_return_to_the_same_project_is_dropped", async () => {
    // A, press, B, A: the root string is A's again, and the answer is still not this press's.
    const answer = later<api.CodeMap>();
    read.mockReturnValueOnce(answer.promise);
    const view = await opened();
    await press("Read the Cargo workspace");

    await moveTo(B);
    await moveTo(A);
    await act(async () => answer.settle(map("cargo", A)));
    expect(useWorkspace.getState().codeMaps).toEqual({});
    expect(view.container.querySelector('[data-slot="graph-canvas"]')).toBeNull();
  });

  it("an_answer_naming_another_root_than_the_one_asked_about_is_dropped", async () => {
    read.mockImplementation(async (source) => map(source, "/Users/q/Projects/elsewhere"));
    const view = await opened();
    await press("Read the Cargo workspace");
    expect(useWorkspace.getState().codeMaps).toEqual({});
    expect(view.container.querySelector('[data-slot="graph-canvas"]')).toBeNull();
  });
});

describe("the agents on the map (T012)", () => {
  const RULES = `${A}/crates/rules-engine/src`;
  const CORE = `${A}/crates/tervin-core/src`;
  const WT = "/Users/q/Library/Application Support/tervin/worktrees/thr_iso";
  const inspector = () => screen.getByRole("region", { name: "Threads on this map" });
  const entries = () => [...inspector().querySelectorAll('[data-slot="code-overlay-entry"]')];

  async function drawn() {
    const view = await opened();
    await press("Read the Cargo workspace");
    return view;
  }

  it("three_threads_in_rules_engine_read_three_threads_on_its_node", async () => {
    hold(
      thread({ id: "thr_a", title: "tighten the policy", events: readOf(`${RULES}/policy.rs`) }),
      thread({
        id: "thr_b",
        runtimeId: "gemini-acp",
        title: "explain a refusal",
        events: [...readOf(`${RULES}/policy.rs`), appliedOf(`${RULES}/policy.rs`)],
      }),
      thread({ id: "thr_c", runtimeId: "codex", title: "rename a rule", events: [codexChangedOf(`${RULES}/explain.rs`)] }),
    );
    const view = await drawn();
    // Threads, not files and not events: four touches from three agents is three.
    expect(overlayOn(view.container, "rules-engine")).toBe("3 Threads");
    expect(overlayOn(view.container, "tervin-core")).toBeNull();
  });

  it("the_inspector_lists_each_thread_with_what_it_read_asked_to_read_proposed_and_changed_and_when", async () => {
    hold(
      thread({
        id: "thr_a",
        title: "tighten the policy",
        displayName: "Claude Code",
        events: [
          ...readOf(`${RULES}/policy.rs`, "2026-11-16T10:01:00Z"),
          askedOf(`${RULES}/classify.rs`, "2026-11-16T10:02:00Z"),
          proposedOf(`${RULES}/explain.rs`, "2026-11-16T10:03:00Z"),
          appliedOf(`${RULES}/explain.rs`, "2026-11-16T10:04:00Z"),
        ],
      }),
    );
    await drawn();
    const [entry] = entries();
    const text = entry!.textContent!;
    expect(text).toContain("rules-engine, 1 Thread.");
    expect(text).toContain(
      "tighten the policy (Claude Code): read 1 file, asked to read 1 file, proposed a change to 1 file, changed 1 file",
    );
    // Each file by its place on the map, with its verb and when, in the order it happened.
    const files = [...entry!.querySelectorAll('[data-slot="code-overlay-file"]')].map((el) => el.textContent);
    expect(files).toHaveLength(4);
    expect(files[0]).toMatch(/^read crates\/rules-engine\/src\/policy\.rs at \d\d:\d\d:\d\d$/);
    expect(files[1]).toMatch(/^asked to read crates\/rules-engine\/src\/classify\.rs at \d\d:\d\d:\d\d$/);
    expect(files[2]).toMatch(/^proposed a change to crates\/rules-engine\/src\/explain\.rs at \d\d:\d\d:\d\d$/);
    expect(files[3]).toMatch(/^changed crates\/rules-engine\/src\/explain\.rs at \d\d:\d\d:\d\d$/);
    // Asked to read is never counted as read.
    expect(text).not.toContain("read 2 files");
  });

  it("a_file_outside_the_map_is_counted_under_outside_this_map", async () => {
    hold(
      thread({
        events: [appliedOf("/Users/q/.claude/plans/sharp-giraffe.md"), ...readOf(`${RULES}/policy.rs`)],
      }),
    );
    const view = await drawn();
    expect(inspector().textContent).toContain("1 file outside this map");
    // Counted, and on no node.
    expect(overlayOn(view.container, "rules-engine")).toBe("1 Thread");
    expect(entries().map((el) => el.textContent).join(" ")).not.toContain("sharp-giraffe");
  });

  it("a_codex_thread_reads_reports_changes_not_reads", async () => {
    hold(thread({ id: "thr_c", runtimeId: "codex", title: "rename a rule", events: [codexChangedOf(`${RULES}/explain.rs`)] }));
    await drawn();
    const text = inspector().textContent!;
    expect(text).toContain("Codex reports changes, not reads");
    expect(text).toContain("changed 1 file");
    // Not drawn as a Thread that read nothing.
    expect(text).not.toMatch(/read 0/);
  });

  it("a_stored_thread_not_opened_is_named_as_not_included", async () => {
    hold(thread({ id: "thr_old", title: "last week's refactor", state: "completed", storedOnly: true, events: [] }));
    await drawn();
    expect(inspector().textContent).toContain(
      "last week's refactor is not included: this window does not hold its events.",
    );
  });

  it("the_overlay_follows_the_surfaces_playhead", async () => {
    hold(
      thread({ id: "thr_a", events: readOf(`${RULES}/policy.rs`, "2026-11-16T10:00:00Z") }),
      thread({ id: "thr_c", runtimeId: "codex", events: [codexChangedOf(`${CORE}/ids.rs`, "2026-11-16T10:10:00Z")] }),
    );
    const view = await drawn();
    expect(overlayOn(view.container, "tervin-core")).toBe("1 Thread");

    // One step back from the present, to before the last change: the same cut the agents are drawn at.
    act(() => fireEvent.keyDown(screen.getByRole("slider", { name: "Playhead" }), { key: "ArrowLeft" }));
    expect(overlayOn(view.container, "tervin-core")).toBeNull();
    expect(overlayOn(view.container, "rules-engine")).toBe("1 Thread");

    act(() => fireEvent.keyDown(screen.getByRole("slider", { name: "Playhead" }), { key: "ArrowRight" }));
    expect(overlayOn(view.container, "tervin-core")).toBe("1 Thread");
  });

  it("the_overlay_is_never_a_colour_alone", async () => {
    hold(
      thread({ id: "thr_a", events: readOf(`${RULES}/policy.rs`) }),
      thread({ id: "thr_b", events: readOf(`${RULES}/classify.rs`) }),
      thread({ id: "thr_c", events: readOf(`${CORE}/ids.rs`) }),
    );
    const view = await drawn();
    const carrying = [...view.container.querySelectorAll('[data-slot="graph-node"]')].filter((el) =>
      el.querySelector('[data-slot="graph-node-overlay"]'),
    );
    expect(carrying).toHaveLength(2);
    for (const node of carrying) {
      const words = node.querySelector('[data-slot="graph-node-overlay"]')!.textContent!;
      expect(words).toMatch(/^\d+ Threads?$/);
      // The count and its word in the node's name, and a package is never drawn as running.
      expect(node.getAttribute("aria-label")).toContain(`, ${words}`);
      expect(node.getAttribute("data-state")).toBe("idle");
    }
  });

  it("a_thread_launched_after_the_map_was_read_places_its_paths_in_its_worktree", async () => {
    const view = await drawn();
    expect(overlayOn(view.container, "rules-engine")).toBeNull();
    hold(
      thread({
        id: "thr_iso",
        placement: { kind: "isolated", tier: "worktree", worktree: { path: WT, cwd: WT, repo: A, branch: "tervin/thr_iso" } },
        events: [appliedOf(`${WT}/crates/rules-engine/src/policy.rs`, AT, WT)],
      }),
    );
    expect(overlayOn(view.container, "rules-engine")).toBe("1 Thread");
    // Nothing was read again for it, and nobody was asked where its worktree is.
    expect(read).toHaveBeenCalledTimes(1);
    for (const spy of unasked) expect(spy).not.toHaveBeenCalled();
  });

  it("a_thread_with_no_recorded_placement_says_so_in_the_inspector", async () => {
    hold(thread({ id: "thr_seen", title: "a session in a pane", events: [appliedOf(`${WT}/crates/rules-engine/src/policy.rs`, AT, WT)] }));
    const view = await drawn();
    expect(overlayOn(view.container, "rules-engine")).toBeNull();
    const text = inspector().textContent!;
    expect(text).toContain("1 file outside this map");
    expect(text).toContain(
      "a session in a pane has no recorded placement, so a file in a checkout of its own is not placed on this map.",
    );
  });

  it("a_thread_whose_loaded_events_reached_the_cap_says_its_later_events_are_not_on_the_map", async () => {
    hold(thread({ id: "thr_long", title: "a long session", eventsCut: true, events: readOf(`${RULES}/policy.rs`) }));
    const view = await drawn();
    // The beginning is on the map; the end is what is missing.
    expect(overlayOn(view.container, "rules-engine")).toBe("1 Thread");
    expect(inspector().textContent).toContain(
      "a long session: only its first events were loaded, so what it did later is not on this map.",
    );
  });

  it("the_view_calls_no_thread_worktrees_and_no_git", async () => {
    hold(
      thread({
        id: "thr_iso",
        placement: { kind: "isolated", tier: "worktree", worktree: { path: WT, cwd: WT, repo: A, branch: "tervin/thr_iso" } },
        events: [appliedOf(`${WT}/crates/rules-engine/src/policy.rs`, "2026-11-16T10:00:00Z", WT)],
      }),
      thread({ id: "thr_a", events: readOf(`${CORE}/ids.rs`, "2026-11-16T10:10:00Z") }),
    );
    await drawn();
    act(() => fireEvent.keyDown(screen.getByRole("slider", { name: "Playhead" }), { key: "ArrowLeft" }));
    for (const spy of unasked) expect(spy).not.toHaveBeenCalled();
    // The root listing and the one press, and nothing else reached the host for the map.
    expect(listDir).toHaveBeenCalledTimes(1);
    expect(read).toHaveBeenCalledTimes(1);
  });

  it("the_inspector_says_each_file_is_placed_by_the_path_the_agent_used", async () => {
    hold(
      thread({ id: "thr_a", events: readOf(`${RULES}/policy.rs`) }),
      thread({ id: "thr_b", events: [...readOf(`${CORE}/ids.rs`), appliedOf("/tmp/elsewhere.md")] }),
    );
    await drawn();
    expect(entries()).toHaveLength(2);
    for (const entry of entries()) expect(entry.textContent).toContain("placed by the path the agent used");
    // And the count outside, which a project opened through a symlink can put a worktree path in.
    expect(inspector().textContent).toContain("1 file outside this map, placed by the path the agent used.");
  });
});

describe("Proofmesh's snapshot as a source (#345)", () => {
  const snapshot = (): api.CodeMap =>
    map("proofmesh", A, {
      origin: { program: "proofmesh", file: null, version: null, built_at_commit: "1794201abc", modified_at: null },
      nodes: [],
      edges: [],
      file_pairs: [{ from: "crates/a/src/lib.rs", to: "ui/src/App.tsx", relations: { imports: 3 } }],
      cannot_tell: "Proofmesh snapshot snap_ee76 at 1794201; only the imports it resolved between files are drawn",
      not_drawn: { "imports Proofmesh did not resolve": 2 },
    });

  it("is_offered_in_a_git_repository_runs_only_on_a_press_and_draws_its_imports_between_directories", async () => {
    listDir.mockImplementation(async (path) => listing(path ?? A, ["crates/", "ui/", ".git/", "README.md"]));
    read.mockImplementation(async (source) => (source === "proofmesh" ? snapshot() : map(source)));
    await opened();
    expect(row("Proofmesh").textContent).toContain("Runs proofmesh export");
    expect(read).not.toHaveBeenCalled();
    await press("Read Proofmesh's snapshot");
    expect(read).toHaveBeenCalledWith("proofmesh");
    const header = screen.getByTestId("code-header").textContent!;
    expect(header).toContain("Proofmesh snapshot snap_ee76 at 1794201");
    expect(header).toContain("imports Proofmesh did not resolve");
    const canvas = document.querySelector('[data-slot="graph-canvas"]')!;
    const edges = [...canvas.querySelectorAll('[data-slot="graph-edge"]')];
    expect(edges.map((edge) => edge.querySelector("title")!.textContent)).toEqual(["3 import links"]);
    // #343: how stale the snapshot is, in the header with it.
    expect(within(screen.getByTestId("code-header")).getByTestId("proofmesh-fresh")).toBeTruthy();
  });

  it("is_not_offered_outside_a_git_repository", async () => {
    await opened();
    expect(rows().some((el) => el.textContent?.includes("Proofmesh"))).toBe(false);
  });
});
