/**
 * The Code view's reads, and every word it says (spec 053 T009).
 *
 * **Opening the view lists the project's root and does nothing else** (FR-002). The listing
 * says which sources are there; a source is read only when somebody presses its row,
 * because the cargo source starts `cargo metadata`, and opening a view is not consent to
 * run anything. Nothing here asks git for anything or lists a Thread's worktrees.
 *
 * **An answer is kept only for the press that asked for it** (FR-016). A press captures the
 * root and the store's `codeMapGeneration`, and `keepCodeMap` keeps the answer only while
 * both are still what was captured; a failure is drawn only under the generation it was
 * asked in. The maps live in the store, so leaving the surface and coming back reads
 * nothing again.
 *
 * **The way into a package is `fs_list_dir`, one level per press** (T011, FR-009): the
 * command the file explorer uses, so nothing is added to the IPC surface. The trail is the
 * view's and starts at the top level on each visit. Below the top there are no edges unless
 * a graph file was read, because neither Cargo nor package.json knows which module uses
 * which, and the view says so rather than drawing a guess.
 *
 * **The agents on the map** (T012, FR-010 to FR-012): this window's Threads, cut at the
 * surface's playhead and placed by `codemap.ts`, on whatever level is drawn, with an
 * inspector saying who read, asked to read, proposed and changed what, and when.
 */

import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import type { CodeMap as Map, CodeMapSource, DirEntry, RepoStatus } from "../../lib/api";
import { describeError, useWorkspace, type ThreadView } from "../../lib/store";
import { t, type StringKey } from "../../lib/strings";
import type { GraphEdgeInput, GraphNodeInput } from "../../design/tervin/graph-layout";
import { aliasesFrom, overlayFor, placePath, rollUp, touchesFrom, type MapNode, type Verb } from "./codemap";

/**
 * The sources, in the order their rows are drawn, and the root entry that says each is
 * there. A listing is all the offer reads, so a row says only what a name can tell: that
 * `graphify-out/` exists, not what is in it or when it was written (round 1, finding 8).
 */
const SOURCES: { source: CodeMapSource; present: (entry: DirEntry) => boolean }[] = [
  { source: "cargo", present: (e) => !e.is_dir && e.name === "Cargo.toml" },
  { source: "node", present: (e) => !e.is_dir && (e.name === "package.json" || e.name === "pnpm-workspace.yaml") },
  { source: "graph_file", present: (e) => e.is_dir && e.name === "graphify-out" },
  // Proofmesh indexes git repositories. Nothing in a listing says it knows this one, so the
  // press says whether it does.
  { source: "proofmesh", present: (e) => e.name === ".git" },
];

/** The sources whose map is file pairs under the repository's own directories. */
const byFiles = (map: Map | null | undefined): map is Map => map?.source === "graph_file" || map?.source === "proofmesh";

/** The tag inside a node's circle: three mono characters' room, so the kind's short word. */
const KIND_TAG: Record<api.CodeNode["kind"], string> = {
  crate: "crate",
  package: "pkg",
  tsproject: "ts",
  directory: "dir",
};

const say = (source: CodeMapSource, what: "read" | "show" | "name" | "does") =>
  t(`graph.code.${source}.${what}` as StringKey);

/** The local clock to the second: a map read twice a minute apart is two different reads. */
const clock = (at: string | number) =>
  new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

export interface CodeOffer {
  source: CodeMapSource;
  /** The button's words: read it, or show the one already read. Absent while it is drawn. */
  press: string | null;
  /** What pressing it does, or what it is doing, or why it failed, in the host's words. */
  says: string;
  onPress: () => void;
}

/** One level below the top: a directory, its listing once it answers, or why it did not. */
interface Level {
  name: string;
  path: string;
  entries: DirEntry[] | null;
  failed?: string;
}

export interface CodeHeader {
  title: string;
  cannotTell: string;
  /** Bounds hit, things counted and not drawn, things named outside, the read's own notes. */
  lines: string[];
}

/**
 * What this window's Threads did on the nodes at this level (T012, FR-012): per node, each
 * Thread with its counts and every file with its verb and time; then what is outside, and
 * the Threads whose events are partly or wholly not here. Null when there is nothing to say.
 */
export interface CodeInspector {
  label: string;
  entries: { id: string; says: string; threads: { id: string; says: string; files: string[] }[] }[];
  notes: string[];
}

/** Each verb's word, in the order a Thread's line counts them. Keys written out, for `strings.test.ts`. */
const VERBS: [Verb, StringKey][] = [
  ["read", "graph.code.verb.read"],
  ["asked", "graph.code.verb.asked"],
  ["proposed", "graph.code.verb.proposed"],
  ["changed", "graph.code.verb.changed"],
];
const verbWord = (verb: Verb) => t(VERBS.find(([v]) => v === verb)![1]);

/**
 * The overlay on `nodes` and the inspector beside it, derived per render from the Threads
 * and the playhead, so a Thread launched after the map was read is placed as soon as the
 * window holds it. Nothing here asks the host anything: `codemap.ts` says how a path is placed.
 */
function agentsOn(threads: ThreadView[], cut: number, root: string, nodes: (MapNode & { name: string })[]) {
  const { touches, notIncluded, noReads } = touchesFrom(threads, cut);
  const aliases = aliasesFrom(threads);
  const overlay = overlayFor(
    nodes,
    touches.map((touch) => ({ ...touch, place: placePath(touch.path, touch.cwd, root, aliases) })),
  );
  // `Map` is this module's name for the code map, so the collection is named in full.
  const byId = new globalThis.Map(threads.map((thread) => [thread.id, thread]));
  const title = (id: string) => byId.get(id)?.title ?? id;

  const entries: CodeInspector["entries"] = nodes.flatMap((node) => {
    const on = overlay.nodes.get(node.id);
    if (!on) return [];
    const ids = [...new Set(on.touches.map((touch) => touch.threadId))];
    return [
      {
        id: node.id,
        says: t("graph.code.overlay.node", { name: node.name, n: on.count }),
        threads: ids.map((id) => {
          const mine = on.touches.filter((touch) => touch.threadId === id);
          const did = VERBS.flatMap(([verb]) => {
            const n = new Set(mine.filter((touch) => touch.verb === verb).map((touch) => touch.place)).size;
            return n > 0 ? [t("graph.code.overlay.count", { verb: verbWord(verb), n })] : [];
          }).join(", ");
          const thread = byId.get(id);
          const line = t("graph.code.overlay.thread", {
            title: title(id),
            runtime: thread?.displayName ?? thread?.runtimeId ?? "",
            did,
          });
          const sentence = noReads.get(id);
          return {
            id,
            says: sentence ? `${line}. ${sentence}` : line,
            files: mine.map((touch) =>
              t("graph.code.overlay.file", { verb: verbWord(touch.verb), path: touch.place!, time: clock(touch.at) }),
            ),
          };
        }),
      },
    ];
  });

  // One file named from two directories is one file, so a relative path is counted as read against its cwd.
  const outside = new Set(
    overlay.outside.map((touch) => (touch.path.startsWith("/") ? touch.path : `${touch.cwd}/${touch.path}`)),
  );
  const offLevel = new Set(overlay.onNoNode.map((touch) => touch.place)).size;
  const notes = [
    ...(outside.size > 0 ? [t("graph.code.overlay.outside", { n: outside.size })] : []),
    // Why a Thread's paths are outside when it has no alias to be translated through.
    ...[...new Set(overlay.outside.map((touch) => touch.threadId))]
      .filter((id) => !byId.get(id)?.placement)
      .map((id) => t("graph.code.overlay.unplaced", { title: title(id) })),
    ...(offLevel > 0 ? [t("graph.code.overlay.offLevel", { n: offLevel })] : []),
    ...notIncluded.map((id) => t("graph.code.overlay.notIncluded", { title: title(id) })),
    ...threads.filter((thread) => thread.eventsCut).map((thread) => t("graph.code.overlay.cut", { title: thread.title })),
  ];
  const inspector: CodeInspector | null =
    entries.length > 0 || notes.length > 0 ? { label: t("graph.code.overlay.label"), entries, notes } : null;
  return { overlay: overlay.nodes, inspector };
}

/** `cut` is the Graph surface's playhead, `Infinity` on the present. */
export function useCodeMap(cut: number) {
  const root = useWorkspace((s) => s.environment?.project_root ?? null);
  const generation = useWorkspace((s) => s.codeMapGeneration);
  const maps = useWorkspace((s) => s.codeMaps);
  const shown = useWorkspace((s) => s.codeMapShown);
  const keep = useWorkspace((s) => s.keepCodeMap);
  const show = useWorkspace((s) => s.showCodeMap);
  // HEAD as this window last observed it, for a graph file's header. Read, never asked for.
  const status = useWorkspace((s) => s.gitStatus);
  const threads = useWorkspace((s) => s.threads);

  // The listing is the root's it was asked for, and is not drawn for any other.
  const [listing, setListing] = useState<{
    root: string;
    entries: DirEntry[];
    sources: CodeMapSource[] | null;
    failed?: string;
  }>();
  useEffect(() => {
    if (root === null) return;
    let current = true;
    api.fsListDir(root).then(
      (entries) =>
        current &&
        setListing({ root, entries, sources: SOURCES.filter((s) => entries.some(s.present)).map((s) => s.source) }),
      (e: unknown) => current && setListing({ root, entries: [], sources: null, failed: describeError(e) }),
    );
    return () => {
      current = false;
    };
  }, [root]);

  // In flight and failed, each held with the generation it was asked under.
  const [reading, setReading] = useState<Partial<Record<CodeMapSource, number>>>({});
  const [failed, setFailed] = useState<Partial<Record<CodeMapSource, { generation: number; detail: string }>>>({});

  const read = async (source: CodeMapSource) => {
    if (root === null) return;
    const asked = { root, generation };
    setReading((r) => ({ ...r, [source]: generation }));
    setFailed((f) => ({ ...f, [source]: undefined }));
    try {
      keep(await api.codeMapRead(source), asked);
    } catch (e) {
      if (useWorkspace.getState().codeMapGeneration === asked.generation) {
        setFailed((f) => ({ ...f, [source]: { generation: asked.generation, detail: describeError(e) } }));
      }
    } finally {
      setReading((r) => ({ ...r, [source]: undefined }));
    }
  };

  const here = listing !== undefined && listing.root === root ? listing : undefined;
  const offers: CodeOffer[] = (here?.sources ?? []).map((source) => {
    const fault = failed[source]?.generation === generation ? failed[source]!.detail : null;
    if (reading[source] === generation) {
      return { source, press: null, says: t("graph.code.reading"), onPress: () => {} };
    }
    if (maps[source] && !fault) {
      return shown === source
        ? { source, press: null, says: t("graph.code.drawn"), onPress: () => {} }
        : { source, press: say(source, "show"), says: say(source, "does"), onPress: () => show(source) };
    }
    return { source, press: say(source, "read"), says: fault ?? say(source, "does"), onPress: () => void read(source) };
  });

  const map: Map | null = shown ? (maps[shown] ?? null) : null;

  // The levels opened into the map drawn now, and into no other: a switch of source, a new
  // read or a project change leaves them behind without an effect to clear them.
  const drawing = map ? `${generation}:${map.source}:${map.read_at}` : "";
  const [opened, setOpened] = useState<{ of: string; levels: Level[] }>({ of: "", levels: [] });
  const levels = opened.of === drawing ? opened.levels : [];
  const level = levels.at(-1);

  const open = (name: string, path: string) => {
    const depth = levels.length;
    setOpened({ of: drawing, levels: [...levels, { name, path, entries: null }] });
    // Kept only if the reader is still on that level of that map when the listing answers.
    const answer = (got: Partial<Level>) =>
      setOpened((now) =>
        now.of === drawing && now.levels.length === depth + 1 && now.levels[depth]!.path === path
          ? { of: drawing, levels: [...now.levels.slice(0, depth), { name, path, entries: null, ...got }] }
          : now,
      );
    api.fsListDir(path).then(
      (entries) => answer({ entries }),
      (e: unknown) => answer({ failed: describeError(e) }),
    );
  };

  // A graph file names no packages, so its top level is the repository's directories, as the
  // root listing gave them; every level below is a listing, whatever the source.
  const listed: DirEntry[] | null = level
    ? level.entries
    : byFiles(map)
      ? (here?.entries ?? []).filter((e) => e.is_dir)
      : null;

  const onNodeClick = (id: string) => {
    if (!map) return;
    const node = listed === null ? map.nodes.find((n) => n.id === id) : undefined;
    if (node) open(node.name, node.dir === "" ? map.root : `${map.root}/${node.dir}`);
    const entry = listed?.find((e) => e.path === id);
    if (entry?.is_dir) open(entry.name, entry.path);
  };

  // Module edges at the level on screen, from a graph file's pairs and nothing else.
  const rolled =
    byFiles(map) && listed
      ? rollUp(
          map.file_pairs,
          listed.map((e) => ({ id: e.path, path: e.path.slice(map.root.length + 1) })),
        )
      : null;

  // A level that has not answered, failed, or holds nothing draws no canvas and no overlay.
  const levelBlank = level !== undefined && (level.entries === null || level.entries.length === 0);
  // Each node's directory relative to the map's root, at every level, so a path is placed the
  // same way whichever level it is drawn at.
  const places = !map || levelBlank
    ? []
    : listed
      ? listed.map((e) => ({ id: e.path, dir: e.path.slice(map.root.length + 1), name: e.name }))
      : map.nodes.map((n) => ({ id: n.id, dir: n.dir, name: n.name }));
  const agents = map && !levelBlank ? agentsOn(Object.values(threads), cut, map.root, places) : null;
  const drawnNodes = !map ? [] : listed ? listed.map(nodeOfEntry) : nodesOf(map);

  const top = map ? say(map.source, "name") : "";
  return {
    sourcesLabel: t("graph.code.sources"),
    /** Null while the listing is out; a sentence when it failed. */
    listing: here === undefined ? t("graph.code.listing") : here.failed ? t("graph.code.unlisted", { detail: here.failed }) : null,
    /** Listed, and none of the files a map is read from is at the root. */
    noSource: here !== undefined && here.sources !== null && here.sources.length === 0,
    offers,
    header: map ? headerOf(map, status) : null,
    /** Proofmesh's snapshot is on screen, so how stale it is is drawn with it (#343). */
    proofmesh: map?.source === "proofmesh",
    // A count and its word beside the node and in its name, never a state (FR-012).
    nodes: drawnNodes.map((node) => {
      const on = agents?.overlay.get(node.id);
      return on ? { ...node, overlay: { count: on.count, word: on.word } } : node;
    }),
    inspector: agents?.inspector ?? null,
    edges: rolled
      ? rolled.edges.map((e) => ({ from: e.from, to: e.to, label: t("graph.code.imports", { n: e.count }) }))
      : map && !level
        ? edgesOf(map)
        : [],
    /** The relations between the children on screen that are not drawn, counted by name. */
    levelOthers:
      rolled && Object.keys(rolled.others).length > 0
        ? t("graph.code.others", {
            list: Object.entries(rolled.others)
              .map(([relation, n]) => `${count(n)} ${relation}`)
              .join(", "),
          })
        : null,
    drawn: map !== null,
    onNodeClick,
    trailLabel: t("graph.code.trail"),
    /** Empty at the top level, where the header already says what this is. */
    trail: level ? [top, ...levels.map((l) => l.name)].join(" / ") : "",
    up: level ? t("graph.code.up", { name: levels.at(-2)?.name ?? top }) : "",
    onUp: () => setOpened({ of: drawing, levels: levels.slice(0, -1) }),
    /** What this level is waiting on, why it is not drawn, or why it has no edges. */
    levelSays: !level
      ? null
      : level.failed
        ? t("graph.code.unlistedLevel", { name: level.name, detail: level.failed })
        : level.entries === null
          ? t("graph.code.listingLevel", { name: level.name })
          : level.entries.length === 0
            ? t("graph.code.emptyLevel")
            : byFiles(map)
              ? null
              : t("graph.code.noModuleEdges"),
    levelBlank,
  };
}

function nodeOfEntry(entry: DirEntry): GraphNodeInput {
  const ignored = t("graph.code.ignored");
  return {
    id: entry.path,
    tag: entry.is_dir ? "dir" : "file",
    role: entry.name,
    name: entry.ignored ? `${entry.name}, ${ignored}` : entry.name,
    caption: entry.ignored ? ignored : "",
    state: "idle",
    // A file has no way into it, so it is drawn and not pressed.
    inert: !entry.is_dir,
  };
}

/** A count as a reader writes it: 2,225. The interface is English only (`strings.ts`). */
const count = (n: number) => n.toLocaleString("en-US");

/**
 * Where a graph file came from, and the HEAD beside it (US5.2): HEAD is the one this window
 * last observed for this project, through its `git_status`, and nothing here asks for one.
 * A status for another root is no status for this one, so a project opened through a
 * symlink git resolves differently says "not observed", the safe direction.
 */
function provenanceOf(map: Map, status: RepoStatus | null): string {
  const { version, built_at_commit: built, modified_at: written } = map.origin;
  const head = status && status.root === map.root ? status.head_sha : null;
  const parts = [
    version ? t("graph.code.graphify", { version }) : t("graph.code.graphifyUnversioned"),
    !built
      ? t("graph.code.builtUnrecorded")
      : head === built
        ? t("graph.code.builtAtHead")
        : t("graph.code.builtAt", { commit: built.slice(0, 7) }),
    ...(written
      ? [t("graph.code.written", { when: new Date(written).toLocaleString([], { dateStyle: "medium", timeStyle: "short" }) })]
      : []),
  ];
  const tail = head === null ? t("graph.code.headUnobserved") : head === built ? null : t("graph.code.head", { sha: head.slice(0, 7) });
  return tail ? `${parts.join(", ")}; ${tail}` : parts.join(", ");
}

function headerOf(map: Map, status: RepoStatus | null): CodeHeader {
  const name = say(map.source, "name");
  const time = clock(map.read_at);
  const title = map.origin.program
    ? t("graph.code.readBy", { name, time, program: map.origin.program })
    : map.origin.file
      ? t("graph.code.readFrom", { name, time, file: map.origin.file })
      : `${name}, ${time}`;
  return {
    title,
    cannotTell: map.cannot_tell,
    lines: [
      ...(map.source === "graph_file" ? [provenanceOf(map, status)] : []),
      ...(map.truncated ? [map.truncated] : []),
      ...Object.entries(map.not_drawn).map(([what, n]) => t("graph.code.notDrawn", { n: count(n), what })),
      ...(map.outside.length > 0 ? [t("graph.code.outside", { paths: map.outside.join(", ") })] : []),
      ...map.notes,
    ],
  };
}

function nodesOf(map: Map): GraphNodeInput[] {
  return map.nodes.map((node) => ({
    id: node.id,
    tag: KIND_TAG[node.kind],
    role: node.name,
    name: node.name,
    caption: node.external_dependencies > 0 ? t("graph.code.external", { n: node.external_dependencies }) : "",
    state: "idle",
  }));
}

function edgesOf(map: Map): GraphEdgeInput[] {
  return map.edges.map((edge) => ({ from: edge.from, to: edge.to, label: edge.label }));
}
