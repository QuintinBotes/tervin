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
import { useWorkspace } from "../../lib/store";
import { GraphSurface } from "../../surfaces/graph/GraphSurface";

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
