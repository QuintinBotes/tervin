/**
 * What each pane runs in, for its header: the Python environment, the Node version and the
 * Kubernetes context its own shell reported (#1010).
 *
 * The host says when a shell has reported, and this asks for the answer only where a switch in
 * Settings, Readouts, draws it. `crates/tervin-app/src/runs_in.rs` says what each one is worth.
 */

import { useEffect, useState } from "react";
import { on, paneRunsIn, type PaneRunsIn } from "../lib/api";
import { useWorkspace } from "../lib/store";
import { t } from "../lib/strings";
import type { PaneHeaderRunsIn } from "../design/tervin/PaneHeader";

const KINDS = ["python", "node", "kube"] as const;
const NOTHING: PaneRunsIn = { python: null, node: null, kube: null };

const listeners = new Set<(paneId: string | null) => void>();
let listening = false;

/** One listener for the window, because a pane is mounted again whenever it moves. */
function subscribe(tell: (paneId: string | null) => void): () => void {
  if (!listening) {
    listening = true;
    void on<{ paneId: string }>("pane://runs-in", ({ paneId }) => {
      for (const each of listeners) each(paneId);
      // What was reported before the host knew of this listener was not heard.
    }).then(() => listeners.forEach((each) => each(null)));
  }
  listeners.add(tell);
  return () => void listeners.delete(tell);
}

/**
 * A name in the room a header has. The middle goes: a cloud's name for a cluster is long, and its
 * end is what tells production from the rest.
 */
function short(name: string): string {
  const letters = [...name];
  return letters.length <= 32 ? name : `${letters.slice(0, 10).join("")}…${letters.slice(-21).join("")}`;
}

/** What to draw beside a pane's branch, by the host's id for the pane. */
export function useRunsIn(backendId: string | null | undefined): PaneHeaderRunsIn[] {
  const wanted = useWorkspace((s) => KINDS.filter((kind) => s.appearance.readouts[kind]).join(" "));
  const [read, setRead] = useState<{ of: string; seen: PaneRunsIn } | null>(null);
  useEffect(() => {
    if (!backendId || !wanted) return;
    const kube = wanted.includes("kube");
    let newest = 0;
    let live = true;
    const ask = () => {
      const asked = ++newest;
      void paneRunsIn(backendId, kube)
        // A label that could not be read again is not one to go on showing.
        .catch(() => NOTHING)
        .then((seen) => {
          if (!live || asked !== newest) return;
          setRead((was) =>
            was?.of === backendId && JSON.stringify(was.seen) === JSON.stringify(seen) ? was : { of: backendId, seen },
          );
        });
    };
    ask();
    const leave = subscribe((paneId) => {
      // `kubectl config use-context` in one pane changes the file every other pane's name is from.
      if (kube || paneId === backendId || paneId === null) ask();
    });
    return () => {
      live = false;
      leave();
    };
  }, [backendId, wanted]);

  if (!backendId || read?.of !== backendId) return [];
  return KINDS.flatMap((kind) => {
    const seen = wanted.split(" ").includes(kind) ? read.seen[kind] : null;
    if (!seen) return [];
    return {
      kind,
      text: t(`paneHead.runsIn.${kind}`, { name: short(seen.text) }),
      title: `${seen.text}\n${t(`paneHead.runsIn.${kind}.why`)}\n${seen.from}`,
    };
  });
}

/** All three in one sentence each, for the command palette, whatever the switches say. */
export function runsInNotice(seen: PaneRunsIn | null): string {
  const said = KINDS.flatMap((kind) => (seen?.[kind] ? t(`paneHead.runsIn.${kind}`, { name: seen[kind].text }) : []));
  return said.length > 0 ? `${said.join(". ")}.` : t("paneHead.runsIn.none");
}
