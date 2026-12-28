/**
 * The code map's overlay (spec 053 FR-010 to FR-012): which modules this window's Threads
 * read, proposed to change and changed, placed on the map from what their events say.
 *
 * Pure: no IPC, no React, no store. The view hands it the store's Threads, the playhead's
 * cut, the map's one root, and the nodes on screen.
 *
 * **How a path is placed** (FR-011, spec 053 T012 after review rounds 1 to 4). There is one
 * root, the map's own. Each Thread whose recorded `placement` is `isolated` adds one alias,
 * from its worktree to the repository it was cut from, both as its start response recorded
 * them; a `shared` placement is the launch directory, possibly below the root, and adds
 * nothing, and a Thread with no recorded placement adds nothing. A path is read against its
 * event's own `cwd` when relative, normalised by its components, translated through the
 * deepest alias that holds it, and then placed relative to the root or not at all. Lexical
 * throughout: no git call and no IPC, which is why `thread_worktrees` (it runs `git status`)
 * is not on this path.
 *
 * **Placement is by the path the agent used, as its event recorded it.** The window has no
 * filesystem and resolves no symlink, so a place can be wrong in either direction. A link
 * inside the project credits the node the link sits under; a link to a target outside the
 * project is placed by its inside-looking path; and `worktree.repo` is git's resolved path,
 * so a project root opened through a symlink can leave a Thread's worktree paths outside this
 * map: a path is outside when, after the recorded alias translation, it is not lexically
 * under the map root (a relative path through the link, such as `../current/x.ts` from a
 * worktree `cwd`, can still land inside). None of the three is detected, and the inspector
 * says "placed by the path the agent used" wherever it draws a place.
 *
 * **An agent touched a file only if one of four payload fields says so.** A command line
 * (`cat src/x.rs`), a tool summary ("Read src/x.rs") and a link all name files, and none
 * is evidence that the agent did anything to one: the first two are text for a person and
 * reading a path out of them would be inferring from it, and a link duplicates the payload's
 * own path, so counting it would count the same touch twice (`research.md` R6). A Thread
 * that edits through the shell is absent from this map, as it is from Review's attribution.
 */

import type { ThreadView } from "../../lib/store";
import { t } from "../../lib/strings";

/** `asked` is a `file.read` with no evidence the read completed: drawn as "asked to read". */
export type Verb = "read" | "asked" | "proposed" | "changed";

/**
 * The four payload fields the overlay reads, and the verb each one is drawn as. One table,
 * and `touchesFrom` reads through it rather than beside it, so the list a test holds is the
 * list the code uses.
 *
 * `patch.proposed` is a request and is never a change: a refused or failed edit has one and
 * nothing after it. `file.changed` is a change for every runtime since spec 053 T005, which
 * made the transcript reader write it only on a successful result, as Codex already did.
 *
 * **`file.read`'s verb is a condition, not the row's word** (spec 053 T025). Since `e994112`
 * both adapters write it from a successful result, immediately after that call's
 * `tool.completed`; every build before wrote it from the request, and nothing in the event
 * says which build did. So it is `read` only where the event before it in the same Thread is
 * a `tool.completed` with `is_error` false, and `asked` otherwise. That reads order, which is
 * a stated limit: a stream that put another event between the two draws a completed read as
 * asked, the safe direction.
 */
export const OVERLAY_FIELDS = [
  { type: "file.read", field: "path", verb: "read" },
  { type: "patch.proposed", field: "files[].path", verb: "proposed" },
  { type: "patch.applied", field: "files[].path", verb: "changed" },
  { type: "file.changed", field: "change.path", verb: "changed" },
] as const satisfies readonly { type: string; field: string; verb: Verb }[];

/**
 * Runtimes that never write a `file.read`, keyed by runtime id, with what the view says for
 * one instead of drawing it as a Thread that read nothing.
 *
 * Codex reads through shell commands, so its reads arrive as command lines, which this map
 * does not read (`codex/normalize.rs` writes `file.changed` and no `file.read`).
 * shortcut: keyed by id because `Capabilities` has no field for whether a runtime reports
 * reads; when one is added to `tervin-core`, read it from `ThreadView.capabilities` instead.
 */
const NO_READS = () => new Map([["codex", t("codemap.codexReportsChangesNotReads")]]);

/** One file one Thread read, proposed to change or changed, as its event recorded it. */
export interface Touch {
  threadId: string;
  verb: Verb;
  /** The path as the event carried it: absolute, or relative to `cwd`. */
  path: string;
  cwd: string | null;
  /** `Date.parse` of the event's `ts`, for the inspector's "when". */
  at: number;
}

/**
 * A touch with its place on the map: the path relative to the map's root, or null when the
 * root does not hold it. Computed by the caller with `placePath`, because the root is the
 * map's and `overlayFor` is handed only the nodes.
 */
export interface PlacedTouch extends Touch {
  place: string | null;
}

/**
 * The least a node has to say for a path to be placed on it: its directory relative to the
 * map's root, `""` for a package at the root. Structural, so the drawn node type (spec 053
 * T008) satisfies it without this module importing that one.
 */
export interface MapNode {
  id: string;
  dir: string;
}

/** What one node carries: a count of Threads and its word, and the touches behind it. */
export interface NodeOverlay {
  count: number;
  word: string;
  touches: PlacedTouch[];
}

/** Path components with `.` and `..` resolved, so `a/../b` is not held by `a`. */
function components(path: string): string[] {
  const out: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    // Above `/` is `/`, as POSIX resolves it, and popping an empty list does nothing.
    if (part === "..") out.pop();
    else out.push(part);
  }
  return out;
}

/** Whether `outer` holds `inner` by whole components: `crates/tervin` does not hold `crates/tervin-app`. */
function holds(outer: readonly string[], inner: readonly string[]): boolean {
  return outer.length <= inner.length && outer.every((part, i) => part === inner[i]);
}

/** Values at a dotted field, where `name[]` steps into every element of an array. */
function valuesAt(value: unknown, steps: readonly string[]): unknown[] {
  const [step, ...rest] = steps;
  if (step === undefined) return [value];
  if (typeof value !== "object" || value === null) return [];
  const many = step.endsWith("[]");
  const next = (value as Record<string, unknown>)[many ? step.slice(0, -2) : step];
  if (!many) return valuesAt(next, rest);
  return Array.isArray(next) ? next.flatMap((item) => valuesAt(item, rest)) : [];
}

/**
 * Every file the Threads touched at or before `cut`, through the four fields alone.
 *
 * `cut` is a time in milliseconds, compared with `Date.parse(ts)` as the agent graph's
 * playhead is; a live playhead passes `Infinity`. An event whose stamp does not parse is at
 * no point on the timeline, so no playhead counts it.
 *
 * `notIncluded` names the Threads read back from the database whose events this window does
 * not hold, so they are said to be missing rather than drawn as having touched nothing.
 * `noReads` carries, per Thread, the sentence its runtime is described by when it never
 * reports a read.
 */
export function touchesFrom(
  threads: readonly ThreadView[],
  cut: number,
): { touches: Touch[]; notIncluded: string[]; noReads: Map<string, string> } {
  const touches: Touch[] = [];
  const notIncluded: string[] = [];
  const noReads = new Map<string, string>();
  for (const thread of threads) {
    // The store's own mark for a row read from disk, and empty events because opening it
    // replaces the row with one that holds them: both together are "not loaded".
    if (thread.storedOnly === true && thread.events.length === 0) {
      notIncluded.push(thread.id);
      continue;
    }
    const sentence = NO_READS().get(thread.runtimeId);
    if (sentence) noReads.set(thread.id, sentence);
    thread.events.forEach((event, i) => {
      const at = Date.parse(event.ts);
      if (!(at <= cut)) return;
      for (const { type, field, verb } of OVERLAY_FIELDS) {
        if (event.payload.type !== type) continue;
        const before = thread.events[i - 1]?.payload;
        const drawn =
          type !== "file.read" || (before?.type === "tool.completed" && before.is_error === false) ? verb : "asked";
        for (const path of valuesAt(event.payload, field.split("."))) {
          if (typeof path === "string" && path !== "") {
            touches.push({ threadId: thread.id, verb: drawn, path, cwd: event.cwd, at });
          }
        }
      }
    });
  }
  return { touches, notIncluded, noReads };
}

/** A Thread's own checkout and the repository it was cut from: a path under `from` is at the same place under `to`. */
export interface Alias {
  from: string;
  to: string;
}

/**
 * The aliases the Threads' recorded placements admit: one per `isolated` placement, and none
 * from anything else. Never inferred from a path's shape or a branch name, so a directory
 * named like a worktree but on no Thread's placement translates nothing.
 */
export function aliasesFrom(threads: readonly ThreadView[]): Alias[] {
  return threads.flatMap(({ placement }) =>
    placement?.kind === "isolated" ? [{ from: placement.worktree.path, to: placement.worktree.repo }] : [],
  );
}

/**
 * Where a path is on the map: relative to `root` by whole components, after the deepest of
 * `aliases` that holds it has translated it, or null when the root does not hold it.
 *
 * A relative path is read against the event's own `cwd` first, as Review's `repo_relative`
 * does, because a worktree's `cwd` is the worktree plus the project's offset in it. Without a
 * `cwd` it is null rather than read against the project root: that would place it where no
 * event said it was. The header comment says what lexical placement cannot see.
 */
export function placePath(
  path: string,
  cwd: string | null,
  root: string,
  aliases: readonly Alias[],
): string | null {
  const absolute = path.startsWith("/") ? path : cwd?.startsWith("/") ? `${cwd}/${path}` : null;
  // A root that is not absolute (an unknown project root arrives as "") holds nothing,
  // rather than holding every path because it has no components.
  if (absolute === null || !root.startsWith("/")) return null;
  let parts = components(absolute);
  let deepest: { from: string[]; to: string[] } | null = null;
  for (const alias of aliases) {
    if (!alias.from.startsWith("/") || !alias.to.startsWith("/")) continue;
    const from = components(alias.from);
    if (holds(from, parts) && (deepest === null || from.length > deepest.from.length)) {
      deepest = { from, to: components(alias.to) };
    }
  }
  if (deepest) parts = [...deepest.to, ...parts.slice(deepest.from.length)];
  const rootParts = components(root);
  return holds(rootParts, parts) ? parts.slice(rootParts.length).join("/") : null;
}

/**
 * The overlay on the nodes on screen: each placed touch on the deepest node whose directory
 * holds it, and a count of Threads, not of files or events, on each node touched.
 *
 * Two lists for what lands on no node, because they are different sentences. `outside` is
 * not under the map's root and is FR-011's "outside this map". `onNoNode` is in the project but
 * under none of the nodes drawn at this level, a file at the root of a crate map or a
 * sibling's file one level in, and is returned rather than dropped so the view can say so.
 */
export function overlayFor(
  nodes: readonly MapNode[],
  touches: readonly PlacedTouch[],
): { nodes: Map<string, NodeOverlay>; outside: PlacedTouch[]; onNoNode: PlacedTouch[] } {
  const dirs = nodes.map((node) => ({ id: node.id, parts: components(node.dir) }));
  const placed = new Map<string, PlacedTouch[]>();
  const outside: PlacedTouch[] = [];
  const onNoNode: PlacedTouch[] = [];
  for (const touch of touches) {
    if (touch.place === null) {
      outside.push(touch);
      continue;
    }
    const parts = components(touch.place);
    let deepest: { id: string; parts: string[] } | null = null;
    for (const dir of dirs) {
      if (holds(dir.parts, parts) && (deepest === null || dir.parts.length > deepest.parts.length)) {
        deepest = dir;
      }
    }
    if (deepest === null) onNoNode.push(touch);
    else placed.set(deepest.id, [...(placed.get(deepest.id) ?? []), touch]);
  }
  const overlay = new Map<string, NodeOverlay>();
  for (const [id, list] of placed) {
    const count = new Set(list.map((touch) => touch.threadId)).size;
    overlay.set(id, { count, word: count === 1 ? t("codemap.thread") : t("codemap.threads"), touches: list });
  }
  return { nodes: overlay, outside, onNoNode };
}

/**
 * The graphify relations drawn as a module edge (spec 053 D6's default): the ones that say a
 * file's code reads another file's. Every other relation (`calls`, `contains`, `uses` and
 * whatever graphify adds) is counted beside the map and not drawn, because a call or a
 * containment between two directories is not a dependency between them.
 *
 * - `imports`, `imports_from`: a static import, the dependency itself.
 * - `re_exports`: an import that is also handed on, so still a read of the other file.
 * - `dynamic_import`: an import made at run time; still the other file's code being loaded.
 * - `depends_on`: graphify's word for a declared dependency between files.
 */
export const IMPORT_FAMILY: ReadonlySet<string> = new Set([
  "imports",
  "imports_from",
  "re_exports",
  "dynamic_import",
  "depends_on",
]);

/**
 * A graph file's pairs rolled up to the children on screen (spec 053 FR-009): each pair goes
 * to the child that holds each end, by whole path components, and an edge is drawn between
 * two children only for the import family. A pair inside one child is that child's own
 * business at this level and no edge; a pair with an end under no child on screen is not
 * this level's to draw. `others` counts the other relations between children, by name.
 */
export function rollUp(
  pairs: readonly { from: string; to: string; relations: Record<string, number> }[],
  children: readonly { id: string; path: string }[],
): { edges: { from: string; to: string; count: number }[]; others: Record<string, number> } {
  const dirs = children.map((child) => ({ id: child.id, parts: components(child.path) }));
  const holder = (path: string) => {
    const parts = components(path);
    return dirs.find((dir) => holds(dir.parts, parts))?.id;
  };
  const counts = new Map<string, { from: string; to: string; count: number }>();
  const others: Record<string, number> = {};
  for (const pair of pairs) {
    const from = holder(pair.from);
    const to = holder(pair.to);
    if (from === undefined || to === undefined || from === to) continue;
    for (const [relation, n] of Object.entries(pair.relations)) {
      if (!IMPORT_FAMILY.has(relation)) {
        others[relation] = (others[relation] ?? 0) + n;
        continue;
      }
      const key = `${from}\n${to}`;
      const edge = counts.get(key) ?? { from, to, count: 0 };
      edge.count += n;
      counts.set(key, edge);
    }
  }
  const edges = [...counts.values()].sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to));
  return { edges, others };
}
