/**
 * How stale Proofmesh's snapshot is, drawn beside each of its answers (#343): Review's Reach and
 * deletions, the code map's Proofmesh source, the launch row and an opened approval impact line. With it, the `proofmesh watch` sidecar
 * that keeps the snapshot fresh: its full command line, where it stands, its own last line and
 * what an index may hold in memory, and a press that starts or stops it for the open project.
 *
 * Every sentence but the two button labels is the host's.
 */

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import * as api from "@/lib/api";
import { describeError, useWorkspace } from "@/lib/store";
import { t } from "@/lib/strings";

/** How long after one read ends the next starts, while it is on screen: `proofmesh status`
 * reads the tree, and one slower than this must not be overtaken by the next. */
const EVERY_MS = 30_000;

export function ProofmeshFresh() {
  const here = useWorkspace((s) => `${s.projectSwitches}\u0000${s.environment?.project_root ?? ""}`);
  const [fresh, setFresh] = useState<{ here: string; value: api.ProofmeshFreshness } | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Only the latest read is drawn: an earlier one answering late is older.
  const latest = useRef(0);

  function take(read: Promise<api.ProofmeshFreshness>, asked: string) {
    const mine = ++latest.current;
    return read.then(
      (value) => { if (mine === latest.current) { setFresh({ here: asked, value }); setProblem(null); } },
      (error: unknown) => { if (mine === latest.current) setProblem(describeError(error)); },
    );
  }

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    let gone = false;
    const read = () => void take(api.proofmeshFreshness(), here).finally(() => {
      if (!gone) timer = setTimeout(read, EVERY_MS);
    });
    read();
    return () => { gone = true; clearTimeout(timer); };
  }, [here]);

  const value = fresh?.here === here ? fresh.value : null;
  function press() {
    if (!value || busy) return;
    setBusy(true);
    void take(value.watch.running ? api.proofmeshWatchStop() : api.proofmeshWatchStart(value.project), here)
      .finally(() => setBusy(false));
  }

  return (
    <div data-testid="proofmesh-fresh" className="flex flex-col gap-1 text-xs">
      <p className="m-0" data-state={value?.state ?? "reading"}>{value?.line ?? t("proofmeshFresh.proofmeshReadingHowCurrentIts")}</p>
      {value && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-muted-foreground">
          <Button variant="outline" size="sm" disabled={busy || (!value.watch.running && !value.watch.command)} onClick={press}>
            {value.watch.running ? t("proofmeshFresh.stopKeepingItFresh") : t("proofmeshFresh.keepItFresh")}
          </Button>
          <span className="min-w-0">{value.watch.note}</span>
        </div>
      )}
      {value?.watch.command && (
        <p className="m-0 font-mono text-muted-foreground [overflow-wrap:anywhere]">{t("proofmeshFresh.runs", { command: value.watch.command })}</p>
      )}
      {value?.watch.last && (
        <p className="m-0 text-muted-foreground [overflow-wrap:anywhere]">{t("proofmeshFresh.proofmeshSaid", { last: value.watch.last })}</p>
      )}
      {value && <p className="m-0 text-muted-foreground">{value.watch.budget}</p>}
      {problem && <p className="m-0 text-destructive" role="alert">{problem}</p>}
    </div>
  );
}
