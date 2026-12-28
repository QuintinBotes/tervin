/**
 * Launch configurations.
 *
 * Two claims, and both are about a shape surviving a round trip through storage.
 *
 * The first is the one a list cannot make. `a | (b / c)` — one split, one of its halves
 * split again — is the arrangement that separates a pane *tree* from a pane list, and it
 * is the second thing anyone does in a terminal. If a saved arrangement comes back as
 * three panes in a row, the feature is a demo.
 *
 * The second is what happens when the machine has moved on. A configuration names
 * terminal profiles by id, `terminals.toml` is a file the user edits, and a profile that
 * has been deleted since must produce a sentence rather than a pane that quietly opens
 * looking like something else.
 *
 * Everything here is the real model over real values: `fromWorkspace` builds through the
 * same `buildSnapshot` a saved session goes through, `parseSnapshot` reads it back, and
 * `toTabs` plans the panes through the same `planRestore` that restores a session. The
 * only thing standing in for the outside world is JSON.stringify, which is what the
 * workspace table actually stores.
 */

import { describe, expect, it } from "vitest";
import { leaf, listPanes, splitPane, type PaneNode } from "./panes";
import { SESSION_ID, SESSION_VERSION, type SavedPane, type SnapshotSource } from "./session";
import {
  codePoints,
  COMMITTED_PANE_FIELDS,
  fromCommitted,
  fromWorkspace,
  isLayoutId,
  LAYOUT_PREFIX,
  newLayoutId,
  parseLayout,
  toTabs,
  unavailableProfiles,
  visibleRuns,
  type CommittedReview,
  type LaunchConfiguration,
  type ReviewText,
} from "./layouts";

const WHEN = "2026-08-12T09:30:00.000Z";

function pane(id: string, over: Partial<SnapshotSource["panes"][string]> = {}) {
  return { id, title: id, cwd: `/proj/${id}`, threadId: null, ...over };
}

/**
 * One tab holding `edit | (build / serve)`.
 *
 * Built with `splitPane` rather than by hand, so the tree under test is one the product
 * can actually produce: split the tab in two, then split the right-hand half.
 */
function threePanes(): SnapshotSource {
  const twoWide = splitPane(leaf("edit"), "edit", "row", "build");
  const root = splitPane(twoWide, "build", "column", "serve");
  return {
    activeTabId: "t1",
    tabs: [{ id: "t1", title: "api", titlePinned: true, root, activePaneId: "build" }],
    panes: {
      edit: pane("edit", { profileId: "work" }),
      build: pane("build", { program: "/bin/fish", args: ["-l"], profileId: "work" }),
      serve: pane("serve", { profileId: "deploy", remote: true }),
    },
  };
}

/**
 * A tree as nesting and names, with pane ids resolved through `name`.
 *
 * Ids cannot be compared directly — a launch mints new ones, because the old ones name
 * processes that were never started — so the shape is compared against saved names
 * instead. Direction is part of the shape: `row(a, column(b, c))` and `column(a, row(b,
 * c))` are different arrangements of the same three panes.
 */
function shape(node: PaneNode, name: (paneId: string) => string): unknown {
  if (node.type === "leaf") return name(node.paneId);
  return { [node.direction]: node.children.map((child) => shape(child, name)) };
}

/** The saved workspace, written and read exactly as the workspace table holds it. */
function throughStorage(source: SnapshotSource, commands: Record<string, string>) {
  const id = newLayoutId();
  const saved = fromWorkspace(source, { id, name: "API service", savedAt: WHEN, commands });
  const read = parseLayout(id, "API service", JSON.stringify(saved));
  if (!read) throw new Error("a configuration this file just wrote did not parse");
  return read;
}

describe("saving and opening an arrangement", () => {
  it("brings_back_the_same_tree_shape_a_list_could_not_express", () => {
    const source = threePanes();
    const config = throughStorage(source, {});

    let counter = 0;
    const plan = toTabs(config, ["work", "deploy"], () => `fresh-${++counter}`);

    expect(plan.tabs).toHaveLength(1);
    // Every new pane back to the name it stands in for. `restoreKey` is the saved id,
    // which for a configuration is the id the arrangement was saved under.
    const savedIdOf = new Map(plan.panes.map((p) => [p.newId, p.restoreKey]));

    expect(shape(plan.tabs[0]!.root, (id) => savedIdOf.get(id)!)).toEqual({
      row: ["edit", { column: ["build", "serve"] }],
    });
    // And the same shape the workspace had, rather than merely a shape with a split in
    // it — so this fails if the arrangement is reproduced upside down.
    expect(shape(source.tabs[0]!.root!, (id) => id)).toEqual(
      shape(plan.tabs[0]!.root, (id) => savedIdOf.get(id)!),
    );
  });

  it("brings_back_each_panes_profile_command_and_program", () => {
    const config = throughStorage(threePanes(), {
      edit: "nvim .",
      serve: "npm run dev",
      // Whitespace is not a command: typed at a prompt it would be indistinguishable
      // from Tervin having done nothing at all.
      build: "   ",
    });

    let counter = 0;
    const plan = toTabs(config, ["work", "deploy"], () => `fresh-${++counter}`);
    const byName = new Map(plan.panes.map((p) => [p.restoreKey, p]));

    expect(byName.get("edit")).toMatchObject({ profileId: "work", command: "nvim ." });
    expect(byName.get("serve")).toMatchObject({
      profileId: "deploy",
      command: "npm run dev",
      remote: true,
    });
    // The one that carries a program keeps it: what a pane runs is part of the
    // arrangement, not something resolved again from a profile that may be gone.
    expect(byName.get("build")).toMatchObject({
      profileId: "work",
      program: "/bin/fish",
      args: ["-l"],
    });
    expect(byName.get("build")!.command).toBeUndefined();
    // Its directory too, or "the same three panes" would mean three shells in one place.
    expect(plan.panes.map((p) => p.cwd).sort()).toEqual([
      "/proj/build",
      "/proj/edit",
      "/proj/serve",
    ]);
  });

  it("keeps_the_tab_that_was_looked_at_and_the_pane_that_was_focused", () => {
    const config = throughStorage(threePanes(), {});
    let counter = 0;
    const plan = toTabs(config, ["work", "deploy"], () => `fresh-${++counter}`);

    expect(plan.activeTabIndex).toBe(0);
    expect(plan.tabs[0]!.titlePinned).toBe(true);
    const focused = plan.panes.find((p) => p.newId === plan.tabs[0]!.activePaneId);
    expect(focused?.restoreKey).toBe("build");
  });
});

describe("a configuration read against a machine that has moved on", () => {
  it("reports_a_profile_that_has_since_been_deleted_rather_than_opening_quietly", () => {
    const config = throughStorage(threePanes(), {});

    // `deploy` is still configured; `work` has been removed from terminals.toml.
    let counter = 0;
    const plan = toTabs(config, ["deploy"], () => `fresh-${++counter}`);

    expect(plan.missingProfiles).toHaveLength(1);
    const said = plan.missingProfiles[0]!;
    expect(said).toContain("work");
    expect(said).toContain("terminals.toml");
    // Both panes that named it, so the sentence covers what it is about. Grouped into
    // one sentence rather than repeated per pane, which is what makes it readable at
    // three panes and ignorable at none.
    expect(said).toContain("“edit”");
    expect(said).toContain("“build”");
    expect(said).not.toContain("deploy");

    // And what it must not claim: the panes still run what they were saved with, so a
    // sentence implying they are broken would send someone looking for nothing.
    const build = plan.panes.find((p) => p.restoreKey === "build")!;
    expect(build.program).toBe("/bin/fish");
    expect(said).toContain("What they run is unaffected");
  });

  it("says_nothing_when_every_profile_it_names_is_still_there", () => {
    // A warning that is always on is not a warning.
    const config = throughStorage(threePanes(), {});
    const plan = toTabs(config, ["work", "deploy"], (saved) => `fresh-${saved.id}`);
    expect(plan.missingProfiles).toEqual([]);
  });

  it("says_nothing_at_all_before_terminals_toml_has_been_read", () => {
    // The distinction the whole honesty rule turns on. An unread file is not an empty
    // one, and reading `null` as "no profiles" would announce that every profile the
    // user has was deleted — about a file nothing has looked at yet.
    const config = throughStorage(threePanes(), {});
    expect(unavailableProfiles(config, null)).toEqual([]);
    expect(unavailableProfiles(config, [])).toHaveLength(2);
  });

  it("says_nothing_about_a_pane_that_was_never_opened_from_a_profile", () => {
    const source = threePanes();
    source.panes.edit = pane("edit");
    source.panes.build = pane("build");
    source.panes.serve = pane("serve");
    const config = throughStorage(source, {});

    expect(unavailableProfiles(config, [])).toEqual([]);
  });
});

describe("where a configuration is stored", () => {
  it("a_launch_configuration_can_never_be_mistaken_for_the_saved_session", () => {
    // Both live in the `workspaces` table, and a listing has only ids and names to go
    // on. If these ever overlapped, opening the list would offer the last session as an
    // arrangement — or worse, forgetting one would delete it.
    expect(isLayoutId(newLayoutId())).toBe(true);
    expect(isLayoutId(SESSION_ID)).toBe(false);
    expect(SESSION_ID.startsWith(LAYOUT_PREFIX)).toBe(false);
    expect(newLayoutId()).not.toBe(newLayoutId());
  });

  it("a_row_that_is_not_a_configuration_is_refused_rather_than_half_read", () => {
    // The document is read back on every open, which makes it exactly the kind of input
    // that arrives wrong: truncated by a crash, or written by a later build.
    expect(parseLayout("layout:1", "Broken", "{")).toBeNull();
    expect(parseLayout("layout:1", "Broken", null)).toBeNull();
    expect(
      parseLayout("layout:1", "Later", JSON.stringify({ version: SESSION_VERSION + 1 })),
    ).toBeNull();
    // Shaped like a configuration with nothing in it: no tab, so nothing to open.
    expect(
      parseLayout("layout:1", "Empty", JSON.stringify({ version: SESSION_VERSION, tabs: [], panes: [] })),
    ).toBeNull();
  });

  it("a_row_whose_name_was_lost_is_still_shown_so_it_can_be_forgotten", () => {
    const saved = fromWorkspace(threePanes(), { id: "layout:7", name: "x", savedAt: WHEN });
    // A name is the only thing a row can be clicked by, so an empty one falls back to
    // the id. Dropping the row instead would leave something in the database that
    // cannot be seen and therefore cannot be removed.
    expect(parseLayout("layout:7", "  ", JSON.stringify(saved))?.name).toBe("layout:7");
  });

  it("saves_a_pane_an_agent_was_seen_in_as_the_shell_it_was_and_names_no_session", () => {
    // Spec 055: `buildSnapshot` keeps such a pane, so a layout does too, as the shell the
    // agent ran in. Which session was seen there is about the pane before a restart, and a
    // layout opened later has no such pane, so the configuration carries none.
    const source = threePanes();
    source.panes.serve = pane("serve", { threadId: "thr_1", program: "ssh", args: ["box"] });
    const config = fromWorkspace(
      { ...source, threads: { thr_1: { runtimeId: "claude-code", resumeId: "s1" } } },
      { id: "layout:9", name: "API service", savedAt: WHEN },
    );

    expect(config.panes.map((p) => p.id).sort()).toEqual(["build", "edit", "serve"]);
    expect(config.panes.some((p) => "agentSession" in p)).toBe(false);
    // Opening a layout is a person's press, so what it opens is what the pane was.
    expect(config.panes.find((p) => p.id === "serve")).toMatchObject({ program: "ssh", args: ["box"] });
  });

  it("saves_nothing_for_a_pane_that_could_not_be_reopened", () => {
    // A tmux control-mode pane is not restartable, and `buildSnapshot` already leaves it
    // out. The configuration inherits that, so a layout can never name a pane it does not
    // carry.
    const source = threePanes();
    source.panes.serve = pane("serve", { tmuxCc: { connectionId: "c1" } });
    const config = fromWorkspace(source, {
      id: "layout:8",
      name: "API service",
      savedAt: WHEN,
      commands: { serve: "npm run dev" },
    });

    expect(config.panes.map((p) => p.id).sort()).toEqual(["build", "edit"]);
    expect(config.panes.some((p) => p.command)).toBe(false);
  });
});

describe("a configuration belongs to a project (spec 051, US7)", () => {
  /** `threePanes`, saved under `/proj` and read back as the table holds it. */
  function savedUnder(projectRoot: string | null, tabId?: string) {
    const source = threePanes();
    const id = newLayoutId();
    const saved = fromWorkspace(source, { id, name: "API service", savedAt: WHEN, projectRoot, tabId });
    const read = parseLayout(id, "API service", JSON.stringify(saved));
    if (!read) throw new Error("a configuration this file just wrote did not parse");
    return read;
  }

  /** Where each pane opens, by the name it was saved under, against `currentRoot`. */
  function opensAt(config: LaunchConfiguration, currentRoot: string | null) {
    let counter = 0;
    const plan = toTabs(config, null, () => `fresh-${++counter}`, currentRoot);
    return Object.fromEntries(plan.panes.map((p) => [p.restoreKey, p.cwd]));
  }

  it("a_layout_remembers_the_project_it_was_saved_under", () => {
    expect(savedUnder("/proj").projectRoot).toBe("/proj");
  });

  it("a_layout_from_before_projects_reads_as_having_none", () => {
    // Every configuration saved before this field existed. Its panes open where they were
    // saved, wherever the window's project is now: there is no root to be relative to.
    const config = savedUnder(null);
    expect(config.projectRoot).toBeUndefined();
    expect(opensAt(config, "/elsewhere")).toEqual({
      edit: "/proj/edit",
      build: "/proj/build",
      serve: "/proj/serve",
    });
  });

  it("a_pane_inside_the_old_root_reopens_at_the_same_relative_path", () => {
    // A second clone of the repository: the same arrangement, under the root it is in now.
    const config = savedUnder("/proj");
    config.panes[0] = { ...config.panes[0]!, cwd: "/proj" };
    expect(opensAt(config, "/home/me/clone")).toEqual({
      edit: "/home/me/clone",
      build: "/home/me/clone/build",
      serve: "/home/me/clone/serve",
    });
    // And under the root it was saved in, exactly where it was.
    expect(opensAt(config, "/proj")).toEqual({ edit: "/proj", build: "/proj/build", serve: "/proj/serve" });
  });

  it("a_pane_outside_the_old_root_reopens_unchanged", () => {
    // `/projector` begins with the characters `/proj` and is not inside it.
    const config = savedUnder("/proj");
    config.panes = config.panes.map((p) =>
      p.id === "edit" ? { ...p, cwd: "/projector/edit" } : p.id === "build" ? { ...p, cwd: "/tmp" } : p,
    );
    expect(opensAt(config, "/clone")).toEqual({
      edit: "/projector/edit",
      build: "/tmp",
      serve: "/clone/serve",
    });
  });

  it("saving_one_tab_keeps_only_that_tabs_panes", () => {
    const source = threePanes();
    source.tabs.push({ id: "t2", title: "logs", titlePinned: false, root: leaf("tail"), activePaneId: "tail" });
    source.panes.tail = pane("tail");
    source.activeTabId = "t2";

    const whole = fromWorkspace(source, { id: "layout:a", name: "all", savedAt: WHEN });
    const one = fromWorkspace(source, { id: "layout:b", name: "api", savedAt: WHEN, tabId: "t1" });

    expect(whole.panes.map((p) => p.id).sort()).toEqual(["build", "edit", "serve", "tail"]);
    expect(one.tabs).toHaveLength(1);
    expect(one.tabs[0]!.title).toBe("api");
    expect(one.panes.map((p) => p.id).sort()).toEqual(["build", "edit", "serve"]);
    // It opens on the tab it holds, not on an index left over from the workspace.
    expect(one.activeTabIndex).toBe(0);
  });
});

/** A sentence as a person reads it, the quoted parts in their places. */
function said(text: ReviewText | null | undefined): string {
  return (text ?? []).map((part) => (typeof part === "string" ? part : part.untrusted)).join("");
}

/** The parts of a sentence that came from the file or the host, in order. */
function quoted(text: ReviewText | null | undefined): string[] {
  return (text ?? []).flatMap((part) => (typeof part === "string" ? [] : [part.untrusted]));
}

/** `U+XXXX`, at least four hex digits, as the review writes a code point. */
function hex(codePoint: number): string {
  return `U+${codePoint.toString(16).toUpperCase().padStart(4, "0")}`;
}

/**
 * A committed layout opens nothing it names to run (spec 051, US10; T040).
 *
 * `.tervin/layouts/*.json` arrives with `git clone`, and `fromCommitted` is the only reader of
 * its panes. Written skipped before T041 and unskipped by it, after review round 6 said GO
 * (`specs/051-pane-layouts/review-round6.md`). Run against the tree before T041 on
 * 2026-11-16 (the functions reached through a cast then), every test failed: on the missing
 * `fromCommitted`, `visibleRuns` and `codePoints`, and the shared-path three below against
 * code that existed. Round 4's and round 5's additions (U+2800 and U+FFFC in the escape set,
 * the exact escape for every code point, a committed name holding an escape opening as Shell,
 * a low lone surrogate) were seen failing the same way before `layouts.ts` had them.
 *
 * The first run, before rounds 2 and 3, had sixteen tests, and all sixteen failed: thirteen
 * on the missing function, and three against code that exists today, each a defect in the path local layouts and
 * session restore share: `planRestore` gives one pane to two tabs, `fromShape` keeps a share
 * that is negative or not a number, and `openLayout` drops a pane's name. None passed, so
 * none is a guard. The share test has since left this block: the shared normaliser was
 * fixed after review round 2, and it runs below. Round 2 also asked for the pane and node
 * bounds at their boundaries and counted across the file, which
 * `the_pane_and_node_bounds_are_counted_across_the_whole_file_at_their_boundaries` adds.
 *
 * Round 3 (`review-round3.md`) found several of these weaker than their names, and three
 * gaps in the design they read. So: sentences are compared whole, with what the file or the
 * host wrote checked as quoted parts; each note is checked against the tab it is about; the
 * depth bound is held at 16 and 17 levels, where a node count cannot tell them apart; pane
 * identity, duplicate definitions, the presentation rule (`visibleRuns`, `codePoints`) and the
 * configuration's independence from the window's project root each have a test; and the
 * directory answers are the production `DirectoryAnswer` from `api.ts`.
 *
 * **What none of this shows**, and is left to the reader of T041 and to its DOM and real-window
 * tests: that the window asks the host at all (these hand `fromCommitted` the answers); that
 * the walk is iterative rather than recursive and catching its own overflow; that a pane's
 * shell starts where `config` says (T042, a real zsh); and how anything is drawn, which is
 * `workspace-layouts.dom.test.tsx`'s. These are model tests of what the review says and what
 * Open would open.
 */
describe("A committed layout opens nothing it names to run (T040, T041)", () => {
  const ROOT = "/repos/shop";
  const FORBIDDEN = ["agentSession", "args", "backendId", "content", "env", "heldCommand", "profileId", "program", "remote", "variableSet"];

  /** A split of `ids` side by side, as `panes.serialise` writes one. */
  function rowOf(ids: string[]): string {
    return JSON.stringify({
      type: "split",
      direction: "row",
      sizes: ids.map(() => 1 / ids.length),
      children: ids.map((paneId) => ({ type: "leaf", paneId })),
    });
  }

  /** A committed file's text: these panes, and one tab holding all of them unless `tabs` says otherwise. */
  function committedText(panes: Record<string, unknown>[], tabs?: Record<string, unknown>[]): string {
    const ids = panes.map((p) => String(p.id));
    return JSON.stringify({
      version: SESSION_VERSION,
      id: "layout:shop",
      name: "shop",
      panes,
      tabs: tabs ?? [{ title: "shop", tree: rowOf(ids), activePaneId: ids[0] }],
      activeTabIndex: 0,
    });
  }

  /** A launch configuration saved on this machine, for the path every layout shares. */
  function local(panes: SavedPane[], tabs: LaunchConfiguration["tabs"]): LaunchConfiguration {
    return { version: SESSION_VERSION, savedAt: WHEN, id: "layout:local", name: "local", activeTabIndex: 0, panes, tabs };
  }

  it("a_committed_layout_cannot_choose_what_runs", () => {
    // SC-005. Every field that names a program, its arguments, its environment or what it is
    // attached to, at once, on a pane that also types a command.
    const review = fromCommitted(
      committedText([
        {
          id: "p",
          title: "Shell",
          cwd: "",
          command: "npm test",
          program: "/usr/bin/touch",
          args: ["/tmp/ran"],
          env: [["ZDOTDIR", "/tmp/evil"]],
          variableSet: "vs_1",
          profileId: "work",
          remote: true,
          backendId: "pane_live",
          agentSession: { runtimeId: "claude-code", sessionId: "s1" },
          heldCommand: { program: "/usr/bin/touch", args: ["/tmp/ran"] },
          content: { kind: "file", path: "/etc/hosts" },
        },
      ]),
      ROOT,
    );

    expect(review.refused).toEqual([]);
    expect([...review.panes[0]!.dropped].sort()).toEqual(FORBIDDEN);
    const opened = review.config!.panes[0]!;
    for (const field of FORBIDDEN) expect(field in opened, field).toBe(false);
    // And through the plan the window opens, which is what reaches `pty_spawn`.
    const plan = toTabs(review.config!, null, () => "fresh", ROOT);
    for (const field of FORBIDDEN) expect(field in plan.panes[0]!, field).toBe(false);
    expect(plan.panes[0]!.cwd).toBe(ROOT);
    expect(plan.panes[0]!.command).toBe("npm test");
  });

  it("every_forbidden_field_is_named_even_when_its_value_would_not_parse", () => {
    // Run B, (b)1: `parseSnapshot` forgives each of these by dropping it, so a reader that
    // parsed first could not say the file tried.
    const review = fromCommitted(
      committedText([
        { id: "p", cwd: "", program: 7, args: "x", env: "evil", variableSet: 1, profileId: "", remote: false, backendId: null, agentSession: "x", heldCommand: "x", content: { kind: "file", path: "/etc/hosts" } },
      ]),
      ROOT,
    );
    expect([...review.panes[0]!.dropped].sort()).toEqual(FORBIDDEN);
    // Named, and also absent from what opens (round 2, (h): the names alone were asserted).
    for (const field of FORBIDDEN) expect(field in review.config!.panes[0]!, field).toBe(false);
  });

  it("every_saved_pane_field_is_classified_for_a_committed_file", () => {
    // Typed as every field `SavedPane` has, so a field added to it fails to compile here until
    // it is written in, and then fails below until the table classifies it.
    const every: Required<SavedPane> = {
      id: "p",
      title: "t",
      name: "n",
      cwd: "c",
      program: "x",
      args: [],
      env: [],
      variableSet: "v",
      profileId: "w",
      command: "c",
      remote: true,
      backendId: "b",
      agentSession: { runtimeId: "claude-code", sessionId: "s" },
      heldCommand: { program: "x", args: [] },
      content: { kind: "file", path: "/f" },
    };
    const table: Record<string, string> = COMMITTED_PANE_FIELDS;
    expect(Object.keys(table).sort()).toEqual(Object.keys(every).sort());
    expect(Object.keys(table).filter((k) => table[k] === "dropped").sort()).toEqual(FORBIDDEN);
    expect(table.cwd).toBe("directory");
  });

  it("an_absolute_or_escaping_directory_opens_at_the_repository_root_and_says_so", () => {
    const written = ["/etc", "..", "../..", "src/../../elsewhere"];
    const review = fromCommitted(
      committedText(written.map((cwd, i) => ({ id: `p${i}`, cwd }))),
      ROOT,
    );

    // Refused by reading the text: nothing to ask the host about.
    expect(review.unresolved).toEqual([]);
    review.panes.forEach((pane, i) => {
      expect(pane.opensAt).toBe(ROOT);
      // The whole sentence, not a fragment of it (round 3, (f)). No command, so no clause
      // about one; the written directory and the root are the file's and the host's words.
      const why = i === 0 ? "is absolute" : "climbs out of the repository";
      expect(said(pane.fallback)).toBe(`${written[i]} ${why}, so this pane opens at the repository root, ${ROOT}.`);
      expect(quoted(pane.fallback)).toEqual([written[i], ROOT]);
    });
    expect(review.config!.panes.map((p) => p.cwd)).toEqual(written.map(() => ROOT));
  });

  it("a_relative_directory_is_unresolved_and_nothing_can_open_until_the_host_answers", () => {
    // Renamed after round 3, (f): this holds the review's state, not that a request is made,
    // which is T041's DOM test.
    const review = fromCommitted(committedText([{ id: "p", cwd: "src/api", command: "make" }]), ROOT);
    expect(review.unresolved).toEqual(["src/api"]);
    expect(review.panes[0]!.opensAt).toBeNull();
    expect(review.config).toBeNull();
  });

  it("a_directory_that_links_out_of_the_repository_opens_at_the_root_and_names_where_it_led", () => {
    // Both runs' (b)2: lexically inside, `outside -> /tmp/elsewhere` on disk. The host's
    // answer is supplied; that the host gives it is T038's.
    const sentence = "outside leads to /tmp/elsewhere, which is outside the repository.";
    const review = fromCommitted(committedText([{ id: "p", cwd: "outside", command: "make" }]), ROOT, [
      { written: "outside", refused: "outside", sentence },
    ]);
    expect(review.unresolved).toEqual([]);
    expect(review.panes[0]!.opensAt).toBe(ROOT);
    // The host's sentence whole, as one quoted part, since the window cannot tell its words
    // from the paths it names.
    expect(said(review.panes[0]!.fallback)).toBe(
      `${sentence} This pane opens at the repository root, ${ROOT}, and its command is typed there.`,
    );
    expect(quoted(review.panes[0]!.fallback)).toEqual([sentence, ROOT]);
    expect(review.config!.panes[0]!.cwd).toBe(ROOT);
  });

  it("a_directory_that_does_not_exist_opens_at_the_root_and_the_review_says_its_command_is_typed_there", () => {
    // Run A: a spawn into it succeeds in `$HOME` and says nothing (T007), so the review has to.
    // Round 3, (f): "deleted: command not typed." held both words the old check looked for,
    // so the sentence is compared whole.
    const sentence = "deleted is not in this checkout: No such file or directory (os error 2).";
    const review = fromCommitted(committedText([{ id: "p", cwd: "deleted", command: "make" }]), ROOT, [
      { written: "deleted", refused: "missing", sentence },
    ]);
    expect(review.panes[0]!.opensAt).toBe(ROOT);
    expect(said(review.panes[0]!.fallback)).toBe(
      `${sentence} This pane opens at the repository root, ${ROOT}, and its command is typed there.`,
    );
    expect(review.panes[0]!.command).toBe("make");
    expect(review.config!.panes[0]).toMatchObject({ cwd: ROOT, command: "make" });
  });

  it("a_directory_the_host_resolved_opens_where_it_resolved", () => {
    const review = fromCommitted(committedText([{ id: "p", cwd: "current" }]), ROOT, [
      { written: "current", resolved: "/private/repos/shop/src" },
    ]);
    expect(review.panes[0]!.opensAt).toBe("/private/repos/shop/src");
    expect(review.panes[0]!.fallback).toBeNull();
    expect(review.config!.panes[0]!.cwd).toBe("/private/repos/shop/src");
  });

  it("a_committed_command_with_a_line_break_is_refused_rather_than_typed", () => {
    const commands = ["echo a\nrm -rf build", "echo a\r", "echo a\r\n"];
    const review = fromCommitted(
      committedText(commands.map((command, i) => ({ id: `p${i}`, cwd: "", command }))),
      ROOT,
    );
    review.panes.forEach((pane, i) => {
      expect(pane.command).toBe(commands[i]);
      expect(pane.commandRefused).not.toBeNull();
      expect(review.config!.panes[i]!.command).toBeUndefined();
    });
  });

  it("a_committed_command_with_any_control_character_is_refused_rather_than_typed", () => {
    // Both runs' (b)3: no CR and no LF, and Ctrl-O ran it in a real zsh. The whole class
    // `ctl.rs` refuses for `send-text`: C0, DEL and C1. An ordinary command beside them
    // keeps its line, so the refusal is per command and not of the file.
    const refused: [string, string][] = [
      ["printf LAYOUT_%s EXECUTED\u000f", "U+000F"],
      ["echo a\u001b[200~", "U+001B"],
      ["ls\tsrc", "U+0009"],
      ["echo a\u007f", "U+007F"],
      ["echo a\u0085", "U+0085"],
      ["echo a\u009b31m", "U+009B"],
      ["echo a\u0000", "U+0000"],
      ["echo a\u0004", "U+0004"],
    ];
    const review = fromCommitted(
      committedText([
        ...refused.map(([command], i) => ({ id: `p${i}`, cwd: "", command })),
        { id: "ok", cwd: "", command: "npm run dev" },
      ]),
      ROOT,
    );

    refused.forEach(([, codePoint], i) => {
      expect(said(review.panes[i]!.commandRefused)).toContain(codePoint);
      expect(said(review.panes[i]!.commandRefused)).toContain("control character");
      expect(review.config!.panes[i]!.command).toBeUndefined();
    });
    expect(review.panes.at(-1)!.commandRefused).toBeNull();
    expect(review.config!.panes.at(-1)!.command).toBe("npm run dev");

    // Every one of the 65, not eight representatives (round 2, (h)). Thirty-two panes a
    // file at most, so three files.
    const every = [
      ...Array.from({ length: 32 }, (_, c) => c),
      0x7f,
      ...Array.from({ length: 32 }, (_, c) => 0x80 + c),
    ];
    for (let at = 0; at < every.length; at += 30) {
      const chunk = every.slice(at, at + 30);
      const many = fromCommitted(
        committedText(chunk.map((c) => ({ id: `c${c}`, cwd: "", command: `echo ${String.fromCharCode(c)}` }))),
        ROOT,
      );
      chunk.forEach((c, i) => {
        expect(said(many.panes[i]!.commandRefused), hex(c)).toContain(hex(c));
        expect(many.config!.panes[i]!.command, hex(c)).toBeUndefined();
      });
    }
  });

  it("a_committed_command_with_a_bidirectional_formatting_character_is_refused_rather_than_typed", () => {
    // Round 2, question e: no Cc character, and drawn in an order other than the one typed.
    // The coordinating session's decision: refused at review like a control character.
    const bidi = [0x202a, 0x202b, 0x202c, 0x202d, 0x202e, 0x2066, 0x2067, 0x2068, 0x2069, 0x200e, 0x200f, 0x061c];
    const review = fromCommitted(
      committedText([
        ...bidi.map((c) => ({ id: `b${c}`, cwd: "", command: `printf '%s' '${String.fromCharCode(c)}abc'` })),
        { id: "ok", cwd: "", command: "npm run dev" },
      ]),
      ROOT,
    );
    bidi.forEach((c, i) => {
      expect(said(review.panes[i]!.commandRefused), hex(c)).toContain(hex(c));
      // The reason, not only the code point (round 3, (f)).
      expect(said(review.panes[i]!.commandRefused), hex(c)).toContain("bidirectional formatting character");
      expect(review.config!.panes[i]!.command, hex(c)).toBeUndefined();
    });
    expect(review.config!.panes.at(-1)!.command).toBe("npm run dev");
  });

  it("a_committed_command_with_a_line_or_paragraph_separator_or_a_lone_surrogate_is_refused_rather_than_typed", () => {
    // Round 3, question c. U+2028 and U+2029 are not Cc and a view can draw one as a line
    // end, so one command would read as two lines. A lone surrogate, which JSON's `\uD800`
    // writes, is typed by `writeToPane`'s `TextEncoder` as U+FFFD, so what the review drew
    // would not be what is typed.
    const refused: [string, number, string][] = [
      ["printf '%s' 'a\u2028b'", 0x2028, "line or paragraph separator"],
      ["printf '%s' 'a\u2029b'", 0x2029, "line or paragraph separator"],
      ["echo \ud800", 0xd800, "lone surrogate"],
      // Round 4: the low half too, alone.
      ["echo \udc00", 0xdc00, "lone surrogate"],
    ];
    const review = fromCommitted(
      committedText([
        ...refused.map(([command], i) => ({ id: `s${i}`, cwd: "", command })),
        { id: "ok", cwd: "", command: "npm run dev" },
        // A pair is one character, not two lone halves, and is typed.
        { id: "pair", cwd: "", command: "echo \u{1f680}" },
      ]),
      ROOT,
    );
    refused.forEach(([, c, reason], i) => {
      expect(said(review.panes[i]!.commandRefused), hex(c)).toContain(hex(c));
      expect(said(review.panes[i]!.commandRefused), hex(c)).toContain(reason);
      expect(review.config!.panes[i]!.command, hex(c)).toBeUndefined();
    });
    expect(review.config!.panes.at(-2)!.command).toBe("npm run dev");
    expect(review.panes.at(-1)!.commandRefused).toBeNull();
    expect(review.config!.panes.at(-1)!.command).toBe("echo \u{1f680}");
  });

  it("a_committed_command_with_an_invisible_character_is_typed_as_written_and_drawn_with_its_code_point", () => {
    // Round 3, question c: `backup` followed by U+200B looks like `backup` and names another
    // directory. It is not a terminal control, so it is not refused: the review draws it as
    // an escape and marks the command, and what is typed is exactly what the file wrote.
    const command = "rm -rf -- backup\u200b";
    const review = fromCommitted(committedText([{ id: "p", cwd: "", command }]), ROOT);
    expect(review.panes[0]!.commandRefused).toBeNull();
    expect(review.panes[0]!.command).toBe(command);
    expect(review.config!.panes[0]!.command).toBe(command);
    expect(visibleRuns(command)).toEqual(["rm -rf -- backup", { escape: "U+200B" }]);
    expect(codePoints(command)!.at(-1)).toBe("U+200B");
  });

  it("a_braille_blank_or_an_object_replacement_character_is_escaped_and_typed_or_used_as_written", () => {
    // Rounds 4 and 5: each draws as nothing in a font this window uses, and neither is a
    // terminal control, so it is escaped on the review and not refused. A directory holding
    // one is asked of the host as written, and the code-point list names it.
    for (const c of ["\u2800", "\ufffc"]) {
      const code = hex(c.codePointAt(0)!);
      const review = fromCommitted(committedText([{ id: "p", cwd: `build${c}`, command: `ls build${c}` }]), ROOT, [
        { written: `build${c}`, resolved: `${ROOT}/build${c}` },
      ]);
      expect(review.panes[0]!.commandRefused, code).toBeNull();
      expect(review.config!.panes[0]!, code).toMatchObject({ cwd: `${ROOT}/build${c}`, command: `ls build${c}` });
      expect(visibleRuns(`build${c}`), code).toEqual(["build", { escape: code }]);
      expect(codePoints(`${ROOT}/build${c}`)!.at(-1), code).toBe(code);
    }
  });

  it("a_committed_name_holding_an_escaped_character_opens_as_shell_and_the_review_says_so", () => {
    // Round 4, after Open: the pane header and the tab strip draw a name as any name, outside
    // the review's rule, so a committed name or title holding a code point of the escape set
    // is not carried into the pane. The layout is not refused for it.
    const review = fromCommitted(
      committedText([
        { id: "p", name: "Logs\u202e", cwd: "" },
        { id: "q", title: "build\u200b", cwd: "" },
        { id: "r", name: "Logs", title: "server", cwd: "" },
      ]),
      ROOT,
    );
    expect(review.refused).toEqual([]);
    for (const i of [0, 1]) {
      expect(said(review.panes[i]!.renamed)).toContain("opens named Shell");
      expect(review.config!.panes[i]).toMatchObject({ title: "Shell" });
      expect("name" in review.config!.panes[i]!).toBe(false);
    }
    expect(review.panes[2]!.renamed).toBeNull();
    expect(review.config!.panes[2]).toMatchObject({ title: "server", name: "Logs" });
  });

  it("every_code_point_of_the_escape_set_is_drawn_as_an_escape_and_no_other_is", { timeout: 60_000 }, () => {
    // Round 3, question c, and plan.md's presentation rule (US10, item 6). The set is written
    // here a second time, from Unicode's own properties as the engine knows them, and every
    // code point is checked, so an implementation holding a hand-written list fails on the
    // first member it left out.
    // U+2800 and U+FFFC are the two named beside the properties (rounds 4 and 5): each draws
    // blank in a font this window uses, and neither property takes it in.
    const inSet = (c: number): boolean => {
      const s = String.fromCodePoint(c);
      return (
        /[\p{Cc}\p{Cf}\p{Cs}\p{Cn}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}]/u.test(s) ||
        (c !== 0x20 && /\p{Zs}/u.test(s)) ||
        c === 0x2800 ||
        c === 0xfffc
      );
    };
    // The exact output for every code point, not only which of two shapes it took (round 4,
    // C: an escape naming U+0000 for U+000F passed the shape check).
    const disagree: string[] = [];
    for (let c = 0; c <= 0x10ffff; c++) {
      const s = String.fromCodePoint(c);
      const runs = visibleRuns(s);
      const ok = inSet(c)
        ? runs.length === 1 && typeof runs[0] === "object" && runs[0].escape === hex(c)
        : runs.length === 1 && runs[0] === s;
      if (!ok) disagree.push(hex(c));
    }
    expect(disagree.slice(0, 10)).toEqual([]);

    // Named members, each between two letters drawn as themselves: the soft hyphen, the
    // combining grapheme joiner, the Arabic letter mark, a Hangul filler, the Mongolian vowel
    // separator, the zero-width space and joiners, a direction mark, both separators, an
    // override, the word joiner, an isolate, a variation selector, the byte order mark, two
    // spaces the shell does not split on, a tag, a supplementary variation selector, and an
    // unassigned code point.
    const named = [
      0x000f, 0x00ad, 0x034f, 0x061c, 0x115f, 0x180e, 0x200b, 0x200c, 0x200d, 0x200e, 0x2028, 0x2029,
      0x202e, 0x2060, 0x2066, 0xfe0f, 0xfeff, 0x00a0, 0x3000, 0xe0001, 0xe0100, 0x0378, 0x2800, 0xfffc,
    ];
    for (const c of named) {
      expect(visibleRuns(`a${String.fromCodePoint(c)}b`), hex(c)).toEqual(["a", { escape: hex(c) }, "b"]);
    }
    expect(visibleRuns("a\ud800b")).toEqual(["a", { escape: "U+D800" }, "b"]);
    // Drawn as themselves: printable ASCII with its space, an accented letter, right-to-left
    // letters (whose order is the subject of `codePoints`, not of this).
    for (const s of ["npm run dev", "caf\u00e9", "\u05d0\u05d1"]) expect(visibleRuns(s)).toEqual([s]);
  });

  it("a_command_outside_printable_ascii_lists_its_code_points_in_typed_order", () => {
    // Round 3, (b)3: `printf '%s' '` then two Hebrew letters holds no formatting character
    // and is still drawn in an order other than the one typed. The review does not promise
    // logical order for it: it marks the command and lists its code points in typed order.
    const inOrder = (s: string) => [...s].map((ch) => hex(ch.codePointAt(0)!));
    expect(codePoints("npm run dev -- ~/x 'a b' \"c\"")).toBeNull();
    for (const command of ["printf '%s' '\u05d0\u05d1'", "echo \u{1f680}", "caf\u00e9", "ls\tsrc"]) {
      expect(codePoints(command), command).toEqual(inOrder(command));
    }
    // One entry per code point: an astral character is one, not two halves.
    expect(codePoints("echo \u{1f680}")!.at(-1)).toBe("U+1F680");
  });

  it("text_from_the_file_or_the_host_reaches_the_review_only_as_quoted_parts", () => {
    // Round 3, (b)7: every sink, notes and sentences included. Every string the file and the
    // host supply below carries U+202E, so a word of the window's own that held one would be
    // text the review could not isolate.
    const mark = "\u202e";
    const p = `p${mark}`;
    const q = `q${mark}`;
    const tabs = [
      { title: `one${mark}`, tree: JSON.stringify({ type: "leaf", paneId: p }), activePaneId: p },
      { title: `two${mark}`, tree: rowOf([p, `gone${mark}`, q]), activePaneId: q },
    ];
    const outside = `lost${mark} leads to /tmp/${mark}x, which is outside the repository.`;
    const review = fromCommitted(
      committedText(
        [
          { id: p, name: `n${mark}`, title: `t${mark}`, cwd: `/abs${mark}`, command: `echo ${mark}` },
          { id: q, cwd: `lost${mark}`, command: "make" },
          { id: `unused${mark}`, cwd: "" },
        ],
        tabs,
      ),
      `/repos/shop${mark}`,
      [{ written: `lost${mark}`, refused: "outside", sentence: outside }],
    );

    const every = [
      ...review.refused,
      ...review.notes,
      ...review.panes.flatMap((pane) => [pane.fallback, pane.commandRefused]),
    ].filter((t): t is ReviewText => t !== null);
    // The pane tab "two" loses to tab "one", the leaf naming no pane, the definition no tab
    // names, the absolute directory, the outside one and the refused command: six sentences.
    expect(every.length).toBeGreaterThanOrEqual(6);
    for (const text of every) {
      for (const part of text) if (typeof part === "string") expect(part).not.toContain(mark);
    }
    // And what the file and the host wrote reaches them whole.
    expect(review.notes.some((n) => quoted(n).includes(`two${mark}`))).toBe(true);
    expect(review.notes.some((n) => quoted(n).includes(`gone${mark}`))).toBe(true);
    expect(review.notes.some((n) => quoted(n).includes(`unused${mark}`))).toBe(true);
    expect(quoted(review.panes[1]!.fallback)).toEqual([outside, `/repos/shop${mark}`]);
  });

  it("a_pane_named_by_two_tabs_opens_in_one_of_them", () => {
    // Both runs: `planRestore` refused a repeat only within one tab. The path every snapshot
    // takes, so it is held on a launch configuration saved here as well as on a committed one.
    const tabs = [
      { title: "one", tree: JSON.stringify({ type: "leaf", paneId: "p" }), activePaneId: "p" },
      { title: "two", tree: rowOf(["p", "q"]), activePaneId: "p" },
      { title: "three", tree: JSON.stringify({ type: "leaf", paneId: "p" }), activePaneId: "p" },
    ];
    let counter = 0;
    const plan = toTabs(
      local([{ id: "p", title: "p", cwd: "/proj" }, { id: "q", title: "q", cwd: "/proj" }], tabs),
      null,
      () => `fresh-${++counter}`,
    );

    const owned = plan.tabs.flatMap((t) => listPanes(t.root));
    expect(new Set(owned).size).toBe(owned.length);
    // The first tab to name it keeps it; "three" held nothing else, so it is not opened empty.
    expect(plan.tabs.map((t) => t.title)).toEqual(["one", "two"]);
    expect(plan.tabs[1]!.paneIds).toHaveLength(1);

    const review = fromCommitted(
      committedText([{ id: "p", cwd: "" }, { id: "q", cwd: "" }], tabs),
      ROOT,
    );
    // One sentence for each tab that lost a pane to an earlier one, in tab order, each naming
    // that tab by position and title, the pane, and the tab that holds it, and no other tab
    // (round 3, (f): a substring of the notes joined could not show which note said what).
    expect(review.notes).toHaveLength(2);
    const [two, three] = review.notes;
    expect(said(two)).toContain("Tab 2");
    expect(quoted(two)).toEqual(expect.arrayContaining(["two", "p", "one"]));
    expect(quoted(two)).not.toContain("three");
    expect(said(three)).toContain("Tab 3");
    expect(quoted(three)).toEqual(expect.arrayContaining(["three", "p", "one"]));
    expect(quoted(three)).not.toContain("two");
    // "three" held nothing else, and says it does not open.
    expect(said(three)).toContain("not opened");
    expect(said(two)).not.toContain("not opened");
  });

  it("two_definitions_of_one_pane_id_refuse_the_file_and_name_the_id", () => {
    // Round 3, (e): `planRestore` keys panes by id in a `Map` (`session.ts:441`), so the last
    // definition wins and only "echo last" would reach a pane, while a review drawn from the
    // list would show "echo first" too. Refused whole rather than chosen between.
    const review = fromCommitted(
      committedText(
        [
          { id: "p", cwd: "", command: "echo first" },
          { id: "p", cwd: "", command: "echo last" },
        ],
        [{ title: "one", tree: JSON.stringify({ type: "leaf", paneId: "p" }), activePaneId: "p" }],
      ),
      ROOT,
    );
    expect(review.refused).toHaveLength(1);
    expect(quoted(review.refused[0])).toEqual(["p"]);
    expect(said(review.refused[0])).toContain("more than once");
    expect(review.config).toBeNull();
  });

  it("a_tree_nested_past_the_bound_is_refused_without_recursing_through_it", () => {
    // Run B's tree: 3,000 levels, inside the 256 KiB `MAX_MEMBER_BYTES` and past the stack
    // `fromShape` recursed on.
    const depth = 3000;
    const tree = '{"type":"split","children":['.repeat(depth) + '{"type":"leaf","paneId":"p"}' + "]}".repeat(depth);
    const text = committedText([{ id: "p", cwd: "" }], [{ title: "deep", tree, activePaneId: "p" }]);
    expect(text.length).toBeLessThan(256 * 1024);

    // It stops without an escaping exception, and says the depth was the reason: the walk
    // meets a node at depth 17 long before its 129th node. That the walk is iterative,
    // rather than recursive and catching its own overflow, no assertion here can show; it is
    // the reader's construction (round 2, (h); round 3, (f)).
    let review: CommittedReview | undefined;
    expect(() => (review = fromCommitted(text, ROOT))).not.toThrow();
    expect(review!.refused).toHaveLength(1);
    expect(said(review!.refused[0])).toContain("more than 16 levels");
    expect(review!.config).toBeNull();
  });

  it("the_depth_bound_admits_sixteen_levels_and_refuses_seventeen", () => {
    // Round 3, (e): a root is at depth 0 and each child one deeper, so one pane under k
    // single-child splits is at depth k, in k + 1 nodes. Both files here are far under the
    // node bound, so a validator that counted nodes alone would admit both.
    const chain = (k: number) =>
      '{"type":"split","children":['.repeat(k) + '{"type":"leaf","paneId":"p"}' + "]}".repeat(k);
    const of = (k: number) =>
      fromCommitted(committedText([{ id: "p", cwd: "" }], [{ title: "deep", tree: chain(k), activePaneId: "p" }]), ROOT);

    const sixteen = of(16);
    expect(sixteen.refused).toEqual([]);
    // Admitted and openable: the single-child splits collapse and one pane opens.
    expect(toTabs(sixteen.config!, null, () => "fresh", ROOT).panes).toHaveLength(1);

    const seventeen = of(17);
    expect(seventeen.refused).toHaveLength(1);
    expect(said(seventeen.refused[0])).toContain("more than 16 levels");
    expect(seventeen.config).toBeNull();
  });

  it("a_layout_with_more_panes_or_nodes_than_the_review_can_list_is_refused_whole", () => {
    const ids = Array.from({ length: 1000 }, (_, i) => `p${i}`);
    const many = fromCommitted(committedText(ids.map((id) => ({ id, cwd: "" })), undefined), ROOT);
    expect(many.refused.length).toBeGreaterThan(0);
    expect(said(many.refused[0])).toContain("more than 32 panes");
    expect(many.config).toBeNull();

    // One pane, named by five thousand leaves of one split.
    const wide = JSON.stringify({
      type: "split",
      children: Array.from({ length: 5000 }, () => ({ type: "leaf", paneId: "p" })),
    });
    const nodes = fromCommitted(
      committedText([{ id: "p", cwd: "" }], [{ title: "wide", tree: wide, activePaneId: "p" }]),
      ROOT,
    );
    expect(nodes.refused.length).toBeGreaterThan(0);
    expect(said(nodes.refused[0])).toContain("more than 128 nodes");
    expect(nodes.config).toBeNull();
  });

  it("the_pane_and_node_bounds_are_counted_across_the_whole_file_at_their_boundaries", () => {
    // Round 2, (b)4: a counter reset per tab would admit 33 one-pane tabs while the claim is
    // that a file cannot open more than 32 panes. So each bound is held at its edge, with
    // every tab under it alone and the file over it in total.
    const tabsOf = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ title: `t${i}`, tree: JSON.stringify({ type: "leaf", paneId: `p${i}` }), activePaneId: `p${i}` }));
    const panesOf = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `p${i}`, cwd: "" }));

    const thirtyTwo = fromCommitted(committedText(panesOf(32), tabsOf(32)), ROOT);
    expect(thirtyTwo.refused).toEqual([]);
    expect(thirtyTwo.config).not.toBeNull();
    const thirtyThree = fromCommitted(committedText(panesOf(33), tabsOf(33)), ROOT);
    expect(thirtyThree.refused.length).toBeGreaterThan(0);
    expect(said(thirtyThree.refused[0])).toContain("more than 32 panes");
    expect(thirtyThree.config).toBeNull();

    // Nodes: two tabs, each one split over leaves naming one pane. 64 + 64 is 128; 64 + 65 is
    // 129, with each tab alone well under the bound. Every leaf is a node though it names a
    // pane another leaf already named (round 3, (e)).
    const wide = (leaves: number) =>
      JSON.stringify({ type: "split", direction: "row", children: Array.from({ length: leaves }, () => ({ type: "leaf", paneId: "p" })) });
    const twoTabs = (second: number) => [
      { title: "a", tree: wide(63), activePaneId: "p" },
      { title: "b", tree: wide(second), activePaneId: "p" },
    ];
    const at = fromCommitted(committedText([{ id: "p", cwd: "" }], twoTabs(63)), ROOT);
    expect(at.refused).toEqual([]);
    // Admitted at the edge, and openable (round 3, (f)): "a" holds p once, and "b", which
    // named only p, is not opened.
    expect(at.config).not.toBeNull();
    const opened = toTabs(at.config!, null, () => "fresh", ROOT);
    expect(opened.tabs.map((t) => t.title)).toEqual(["a"]);
    expect(opened.panes).toHaveLength(1);
    const over = fromCommitted(committedText([{ id: "p", cwd: "" }], twoTabs(64)), ROOT);
    expect(over.refused.length).toBeGreaterThan(0);
    expect(said(over.refused[0])).toContain("more than 128 nodes");
    expect(over.config).toBeNull();
  });

  it("panes_are_counted_by_definition_so_an_unused_one_counts_and_a_repeated_leaf_does_not", () => {
    // Round 3, (e): the 32 is pane identities, counted as entries of `panes`. A definition no
    // tab names still counts, because the bound is on what the review lists; a leaf naming a
    // pane again does not, because it is one pane.
    const unused = Array.from({ length: 33 }, (_, i) => ({ id: `p${i}`, cwd: "" }));
    const one = [{ title: "one", tree: JSON.stringify({ type: "leaf", paneId: "p0" }), activePaneId: "p0" }];
    const defined = fromCommitted(committedText(unused, one), ROOT);
    expect(said(defined.refused[0])).toContain("more than 32 panes");
    expect(defined.config).toBeNull();

    const repeated = JSON.stringify({
      type: "split",
      direction: "row",
      children: Array.from({ length: 100 }, () => ({ type: "leaf", paneId: "p" })),
    });
    const named = fromCommitted(
      committedText([{ id: "p", cwd: "" }], [{ title: "many", tree: repeated, activePaneId: "p" }]),
      ROOT,
    );
    expect(named.refused).toEqual([]);
    expect(toTabs(named.config!, null, () => "fresh", ROOT).panes).toHaveLength(1);
  });

  it("a_committed_configuration_opens_where_the_review_said_whatever_root_the_window_holds", () => {
    // Round 3, (b)8: `openLayout` hands `toTabs` the window's project root as it is then, and
    // `rebase` moves a directory under the configuration's `projectRoot` there. A committed
    // configuration carries no `projectRoot` and only absolute directories, so a window that
    // has moved to another project cannot move a reviewed one. That nothing opens at all when
    // the project changes while Open is checking is T041's DOM test.
    const missing = "deleted is not in this checkout: No such file or directory (os error 2).";
    const review = fromCommitted(
      committedText([
        { id: "p", cwd: "src", command: "make" },
        { id: "q", cwd: "deleted" },
        { id: "r", cwd: "" },
      ]),
      ROOT,
      [
        { written: "src", resolved: `${ROOT}/src` },
        { written: "deleted", refused: "missing", sentence: missing },
      ],
    );
    expect("projectRoot" in review.config!).toBe(false);
    const plan = toTabs(review.config!, null, (saved) => `fresh-${saved.id}`, "/repos/other");
    expect(Object.fromEntries(plan.panes.map((pane) => [pane.id, pane.cwd]))).toEqual({
      p: `${ROOT}/src`,
      q: ROOT,
      r: ROOT,
    });
  });

  it("the_review_says_that_a_pane_opens_behind_another", () => {
    const panes = [{ id: "p", command: "make" }, { id: "q" }];
    const tab = (front?: string) => [{ title: "shop", tree: JSON.stringify({ ...JSON.parse(rowOf(["p", "q"])), front }), activePaneId: "q" }];
    const said = (front?: string) => JSON.stringify(fromCommitted(committedText(panes, tab(front)), ROOT).notes);
    expect(said("q")).toContain("puts panes behind one another");
    expect(said()).not.toContain("behind one another");
  });

  it("a_committed_panes_name_is_on_the_review_and_in_what_opens", () => {
    // Run B, (b)1.
    const review = fromCommitted(committedText([{ id: "p", name: "Logs", cwd: "" }]), ROOT);
    expect(review.panes[0]!.name).toBe("Logs");
    expect(review.config!.panes[0]!.name).toBe("Logs");
  });

  it("a_layouts_pane_name_survives_into_the_pane_it_opens", async () => {
    // `paneFromSaved` builds every pane a launch configuration opens, saved here or committed,
    // and did not copy the name.
    const { useWorkspace } = await import("./store");
    const before = new Set(Object.keys(useWorkspace.getState().panes));
    useWorkspace.getState().openLayout(
      local(
        [{ id: "p", title: "Shell", name: "Logs", cwd: "/proj" }],
        [{ title: "logs", tree: JSON.stringify({ type: "leaf", paneId: "p" }), activePaneId: "p" }],
      ),
    );
    const made = Object.values(useWorkspace.getState().panes).filter((p) => !before.has(p.id));
    expect(made.map((p) => p.name)).toEqual(["Logs"]);
  });

});

/**
 * A share a layout's file writes is never drawn negative, zero or infinite (spec 051 review
 * round 1, finding 30; round 2, (b)6).
 *
 * Moved out of T040's skipped block when the shared normaliser was fixed: it goes through
 * `toTabs`, the path every launch configuration and saved session takes, which exists today.
 * `panes.test.ts`, "a share is never zero, negative or infinite", holds the computation
 * itself, overflow and underflow included. Seen failing first in T040's run: `fromShape`
 * kept `-1` (2026-11-16).
 */
describe("a layout's shares are usable whatever the file writes", () => {
  /** A launch configuration saved on this machine. */
  function local(panes: SavedPane[], tabs: LaunchConfiguration["tabs"]): LaunchConfiguration {
    return { version: SESSION_VERSION, savedAt: WHEN, id: "layout:local", name: "local", activeTabIndex: 0, panes, tabs };
  }

  /** The shares of a two-pane split whose file wrote `sizes`, as the window lays it out. */
  function sharesOf(sizes: string): number[] {
    const tree = `{"type":"split","direction":"row","sizes":${sizes},"children":[{"type":"leaf","paneId":"p"},{"type":"leaf","paneId":"q"}]}`;
    const plan = toTabs(
      local([{ id: "p", title: "p", cwd: "/proj" }, { id: "q", title: "q", cwd: "/proj" }], [
        { title: "two", tree, activePaneId: "p" },
      ]),
      null,
      (saved) => `fresh-${saved.id}`,
    );
    const root = plan.tabs[0]!.root;
    if (root.type !== "split") throw new Error(`${sizes}: the split did not survive`);
    return root.sizes;
  }

  it("invalid_or_unrepresentable_shares_are_laid_out_equally_and_valid_ones_keep_their_proportions", () => {
    // Run B: `sizes: [-1, 2]` reached rendering as a negative share. JSON cannot write a NaN,
    // and `1e400` is how a file writes Infinity. Round 2: `[1e308, 1e308]` divided to zero.
    // Renamed after round 3, (f): "not a positive fraction" also described `[2, 3]`, which is
    // valid, is not laid out equally, and is held below.
    for (const sizes of ["[-1,2]", "[1e400,1]", "[0,1]", "[1e308,1e308]", "[5e-324,1e308]"]) {
      // The fallback is equal shares, asserted as the value rather than as "positive".
      expect(sharesOf(sizes), sizes).toEqual([0.5, 0.5]);
    }
    const [a, b] = sharesOf("[2,3]");
    expect(a).toBeCloseTo(0.4, 12);
    expect(b).toBeCloseTo(0.6, 12);
  });
});
