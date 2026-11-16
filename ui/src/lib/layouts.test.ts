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
import { leaf, splitPane, type PaneNode } from "./panes";
import { SESSION_ID, SESSION_VERSION, type SnapshotSource } from "./session";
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
