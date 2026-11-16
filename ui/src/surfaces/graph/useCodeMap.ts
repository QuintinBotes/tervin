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
 */

import { useEffect, useState } from "react";
import * as api from "../../lib/api";
import type { CodeMap as Map, CodeMapSource, DirEntry } from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t, type StringKey } from "../../lib/strings";
import type { GraphEdgeInput, GraphNodeInput } from "../../design/tervin/graph-layout";

/**
 * The sources, in the order their rows are drawn, and the root entry that says each is
 * there. A listing is all the offer reads, so a row says only what a name can tell: that
 * `graphify-out/` exists, not what is in it or when it was written (round 1, finding 8).
 */
const SOURCES: { source: CodeMapSource; present: (entry: DirEntry) => boolean }[] = [
  { source: "cargo", present: (e) => !e.is_dir && e.name === "Cargo.toml" },
  { source: "node", present: (e) => !e.is_dir && (e.name === "package.json" || e.name === "pnpm-workspace.yaml") },
  { source: "graph_file", present: (e) => e.is_dir && e.name === "graphify-out" },
];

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
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });

export interface CodeOffer {
  source: CodeMapSource;
  /** The button's words: read it, or show the one already read. Absent while it is drawn. */
  press: string | null;
  /** What pressing it does, or what it is doing, or why it failed, in the host's words. */
  says: string;
  onPress: () => void;
}

export interface CodeHeader {
  title: string;
  cannotTell: string;
  /** Bounds hit, things counted and not drawn, things named outside, the read's own notes. */
  lines: string[];
}

export function useCodeMap() {
  const root = useWorkspace((s) => s.environment?.project_root ?? null);
  const generation = useWorkspace((s) => s.codeMapGeneration);
  const maps = useWorkspace((s) => s.codeMaps);
  const shown = useWorkspace((s) => s.codeMapShown);
  const keep = useWorkspace((s) => s.keepCodeMap);
  const show = useWorkspace((s) => s.showCodeMap);

  // The listing is the root's it was asked for, and is not drawn for any other.
  const [listing, setListing] = useState<{ root: string; sources: CodeMapSource[] | null; failed?: string }>();
  useEffect(() => {
    if (root === null) return;
    let current = true;
    api.fsListDir(root).then(
      (entries) => current && setListing({ root, sources: SOURCES.filter((s) => entries.some(s.present)).map((s) => s.source) }),
      (e: unknown) => current && setListing({ root, sources: null, failed: describeError(e) }),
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
  return {
    sourcesLabel: t("graph.code.sources"),
    /** Null while the listing is out; a sentence when it failed. */
    listing: here === undefined ? t("graph.code.listing") : here.failed ? t("graph.code.unlisted", { detail: here.failed }) : null,
    /** Listed, and none of the files a map is read from is at the root. */
    noSource: here !== undefined && here.sources !== null && here.sources.length === 0,
    offers,
    header: map ? headerOf(map) : null,
    nodes: map ? nodesOf(map) : [],
    edges: map ? edgesOf(map) : [],
    drawn: map !== null,
  };
}

function headerOf(map: Map): CodeHeader {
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
      ...(map.truncated ? [map.truncated] : []),
      ...Object.entries(map.not_drawn).map(([what, n]) => t("graph.code.notDrawn", { n, what })),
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
