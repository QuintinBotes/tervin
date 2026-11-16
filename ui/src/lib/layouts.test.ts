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
import * as layoutsModule from "./layouts";
import {
  fromWorkspace,
  isLayoutId,
  LAYOUT_PREFIX,
  newLayoutId,
  parseLayout,
  toTabs,
  unavailableProfiles,
  type LaunchConfiguration,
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

  it("saves_nothing_for_a_pane_that_could_not_be_reopened", () => {
    // A pane hosting an agent Tervin launched is not restartable, and `buildSnapshot`
    // already leaves it out. The configuration inherits that, so a layout can never
    // name a pane it does not carry.
    const source = threePanes();
    source.panes.serve = pane("serve", { threadId: "thr_1" });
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

/** How the host answered for one directory a committed layout names (`workspace_layout_dirs`, T039). */
type DirectoryAnswer =
  | { written: string; resolved: string }
  | {
      written: string;
      refused: "missing" | "outside" | "not_a_directory" | "not_relative";
      sentence: string;
    };

/** One pane as the review screen draws it. */
interface CommittedPaneReview {
  id: string;
  name?: string;
  /** Where its shell starts, or null while the host has not answered for its directory. */
  opensAt: string | null;
  /** Why that is not where the file said, or null when it is. */
  fallback: string | null;
  /** The command as the file wrote it, shown whether or not it will be typed. */
  command: string | null;
  /** Why it will not be typed, or null when it will. */
  commandRefused: string | null;
  /** Every forbidden field the raw pane carried, whatever its value. */
  dropped: string[];
}

/** What `fromCommitted` (T041) answers: the review, and the snapshot Open would open. */
interface CommittedReview {
  /** Reasons the file opens nothing at all; empty when it can. */
  refused: string[];
  /** Sentences about its structure: a pane two tabs named, a share that was not a fraction. */
  notes: string[];
  /** Relative directories the host has not answered for yet. */
  unresolved: string[];
  panes: CommittedPaneReview[];
  /** Null while anything is refused or unresolved. */
  config: LaunchConfiguration | null;
}

/** T041's export, reached through a cast so this file compiles before it exists. */
function fromCommitted(text: string, root: string, answers?: DirectoryAnswer[]): CommittedReview {
  const built = (layoutsModule as unknown as { fromCommitted?: typeof fromCommitted }).fromCommitted;
  if (!built) throw new Error("fromCommitted is T041's and is not built");
  return built(text, root, answers);
}

/**
 * A committed layout opens nothing it names to run (spec 051, US10; T040).
 *
 * `.tervin/layouts/*.json` arrives with `git clone`, and `fromCommitted` is the only reader of
 * its panes. **Skipped until T041 is built**: T039 and T041 are NO-GO in both runs of review
 * round 1 (`specs/051-pane-layouts/review-round1.md`, `review-round1b.md`), and T041 waits on
 * round 2. The function is reached through a cast, as T035 reaches `addToBroadcast`, and the
 * shape these read is the one plan.md's US10 section specifies.
 *
 * Run unskipped on 2026-11-16, all sixteen failed. Thirteen failed on the missing function.
 * Three failed against code that exists today, each a defect in the path local layouts and
 * session restore share: `planRestore` gives one pane to two tabs, `fromShape` keeps a share
 * that is negative or not a number, and `openLayout` drops a pane's name. None passed, so
 * none is a guard. The share test has since left this block: the shared normaliser was
 * fixed after review round 2, and it runs below. Round 2 also asked for the pane and node
 * bounds at their boundaries and counted across the file, which
 * `the_pane_and_node_bounds_are_counted_across_the_whole_file_at_their_boundaries` adds.
 */
describe.skip("A committed layout opens nothing it names to run (T040; fromCommitted is T041's, after review round 2)", () => {
  const ROOT = "/repos/shop";
  const FORBIDDEN = ["args", "backendId", "env", "profileId", "program", "remote"];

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
          profileId: "work",
          remote: true,
          backendId: "pane_live",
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
        { id: "p", cwd: "", program: 7, args: "x", env: "evil", profileId: "", remote: false, backendId: null },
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
      profileId: "w",
      command: "c",
      remote: true,
      backendId: "b",
    };
    const table = (layoutsModule as unknown as { COMMITTED_PANE_FIELDS?: Record<string, string> })
      .COMMITTED_PANE_FIELDS;
    expect(table, "COMMITTED_PANE_FIELDS is T041's").toBeDefined();
    expect(Object.keys(table!).sort()).toEqual(Object.keys(every).sort());
    expect(Object.keys(table!).filter((k) => table![k] === "dropped").sort()).toEqual(FORBIDDEN);
    expect(table!.cwd).toBe("directory");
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
      expect(pane.fallback).toContain(written[i]);
    });
    expect(review.config!.panes.map((p) => p.cwd)).toEqual(written.map(() => ROOT));
  });

  it("a_relative_directory_is_asked_of_the_host_before_anything_can_open", () => {
    const review = fromCommitted(committedText([{ id: "p", cwd: "src/api", command: "make" }]), ROOT);
    expect(review.unresolved).toEqual(["src/api"]);
    expect(review.panes[0]!.opensAt).toBeNull();
    expect(review.config).toBeNull();
  });

  it("a_directory_that_links_out_of_the_repository_opens_at_the_root_and_names_where_it_led", () => {
    // Both runs' (b)2: lexically inside, `outside -> /tmp/elsewhere` on disk.
    const review = fromCommitted(committedText([{ id: "p", cwd: "outside", command: "make" }]), ROOT, [
      {
        written: "outside",
        refused: "outside",
        sentence: "outside leads to /tmp/elsewhere, which is outside the repository.",
      },
    ]);
    expect(review.unresolved).toEqual([]);
    expect(review.panes[0]!.opensAt).toBe(ROOT);
    expect(review.panes[0]!.fallback).toContain("/tmp/elsewhere");
    expect(review.config!.panes[0]!.cwd).toBe(ROOT);
  });

  it("a_directory_that_does_not_exist_opens_at_the_root_and_the_review_says_its_command_is_typed_there", () => {
    // Run A: a spawn into it succeeds in `$HOME` and says nothing (T007), so the review has to.
    const review = fromCommitted(committedText([{ id: "p", cwd: "deleted", command: "make" }]), ROOT, [
      { written: "deleted", refused: "missing", sentence: "deleted does not exist in this checkout." },
    ]);
    expect(review.panes[0]!.opensAt).toBe(ROOT);
    expect(review.panes[0]!.fallback).toContain("deleted");
    // The sentence the name promises: that the command is typed at the root instead.
    expect(review.panes[0]!.fallback).toMatch(/typed/);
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
      expect(review.panes[i]!.commandRefused).toContain(codePoint);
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
        const hex = `U+${c.toString(16).toUpperCase().padStart(4, "0")}`;
        expect(many.panes[i]!.commandRefused, hex).toContain(hex);
        expect(many.config!.panes[i]!.command, hex).toBeUndefined();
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
      const hex = `U+${c.toString(16).toUpperCase().padStart(4, "0")}`;
      expect(review.panes[i]!.commandRefused, hex).toContain(hex);
      expect(review.config!.panes[i]!.command, hex).toBeUndefined();
    });
    expect(review.config!.panes.at(-1)!.command).toBe("npm run dev");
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
    // One sentence for each tab that lost a pane to an earlier one, naming that tab.
    expect(review.notes).toHaveLength(2);
    expect(review.notes.join("\n")).toContain("two");
    expect(review.notes.join("\n")).toContain("three");
  });

  it("a_tree_nested_past_the_bound_is_refused_without_recursing_through_it", () => {
    // Run B's tree: 3,000 levels, inside the 256 KiB `MAX_MEMBER_BYTES` and past the stack
    // `fromShape` recursed on.
    const depth = 3000;
    const tree = '{"type":"split","children":['.repeat(depth) + '{"type":"leaf","paneId":"p"}' + "]}".repeat(depth);
    const text = committedText([{ id: "p", cwd: "" }], [{ title: "deep", tree, activePaneId: "p" }]);
    expect(text.length).toBeLessThan(256 * 1024);

    let review: CommittedReview | undefined;
    expect(() => (review = fromCommitted(text, ROOT))).not.toThrow();
    expect(review!.refused.length).toBeGreaterThan(0);
    expect(review!.config).toBeNull();
  });

  it("a_layout_with_more_panes_or_nodes_than_the_review_can_list_is_refused_whole", () => {
    const ids = Array.from({ length: 1000 }, (_, i) => `p${i}`);
    const many = fromCommitted(committedText(ids.map((id) => ({ id, cwd: "" })), undefined), ROOT);
    expect(many.refused.length).toBeGreaterThan(0);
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
    expect(thirtyThree.config).toBeNull();

    // Nodes: two tabs, each one split over leaves naming one pane. 64 + 64 is 128; 64 + 65 is
    // 129, with each tab alone well under the bound.
    const wide = (leaves: number) =>
      JSON.stringify({ type: "split", direction: "row", children: Array.from({ length: leaves }, () => ({ type: "leaf", paneId: "p" })) });
    const twoTabs = (second: number) => [
      { title: "a", tree: wide(63), activePaneId: "p" },
      { title: "b", tree: wide(second), activePaneId: "p" },
    ];
    const at = fromCommitted(committedText([{ id: "p", cwd: "" }], twoTabs(63)), ROOT);
    expect(at.refused).toEqual([]);
    const over = fromCommitted(committedText([{ id: "p", cwd: "" }], twoTabs(64)), ROOT);
    expect(over.refused.length).toBeGreaterThan(0);
    expect(over.config).toBeNull();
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

  it("a_share_that_is_not_a_positive_fraction_is_taken_as_an_equal_one", () => {
    // Run B: `sizes: [-1, 2]` reached rendering as a negative share. JSON cannot write a NaN,
    // and `1e400` is how a file writes Infinity. Round 2: `[1e308, 1e308]` divided to zero.
    for (const sizes of ["[-1,2]", "[1e400,1]", "[0,1]", "[1e308,1e308]", "[5e-324,1e308]"]) {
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
      // The fallback is equal shares, asserted as the value rather than as "positive".
      expect(root.sizes, sizes).toEqual([0.5, 0.5]);
    }
  });
});
