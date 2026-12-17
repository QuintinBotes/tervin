import { useCallback, useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";

type Read = { value: api.KnowledgeStatus } | { problem: string } | null;

/**
 * The open project's text search (spec 014): whether it is switched on, what the last run
 * read, and a query over it.
 *
 * Read again when the project moves and whenever a `knowledge_index` task changes, which is
 * how a run the startup walk began, or a press, reaches this section.
 */
export function useTextSearch() {
  const project = useWorkspace((s) => s.environment?.project_root ?? null);
  const run = useWorkspace((s) => {
    const task = s.tasks.find((each) => each.kind === "knowledge_index");
    return task ? `${task.id}:${task.state}` : null;
  });
  const [read, setRead] = useState<Read>(null);
  const [said, setSaid] = useState<string | null>(null);
  const [found, setFound] = useState<api.KnowledgeFound | null>(null);
  const turn = useRef(0);
  /** Which query's answer may still be drawn: a project change or a newer query ends one. */
  const asked = useRef(0);

  const reread = useCallback(() => {
    const mine = ++turn.current;
    const keep = (value: Read) => { if (mine === turn.current) setRead(value); };
    api.knowledgeStatus().then((value) => keep({ value }), (error: unknown) => keep({ problem: describeError(error) }));
  }, []);

  useEffect(() => {
    asked.current += 1;
    setSaid(null);
    setFound(null);
  }, [project]);

  useEffect(() => {
    reread();
    return () => { turn.current += 1; };
  }, [project, run, reread]);

  const held = read !== null && "value" in read ? read.value : null;

  /** Each press sends its one change and nothing it last read, which may be stale by then. */
  function save(change: api.KnowledgeSettings) {
    return press(api.knowledgeSettingsSave(held?.project ?? "", change));
  }

  async function press(change: Promise<unknown>) {
    try {
      await change;
      setSaid(null);
    } catch (error) {
      setSaid(describeError(error));
    } finally {
      reread();
    }
  }

  return {
    project,
    status: held,
    problem: read !== null && "problem" in read ? read.problem : held?.problem ?? null,
    said,
    found,
    running: useWorkspace((s) => s.tasks.some((each) => each.kind === "knowledge_index" && each.state === "running")),
    switchTo: (on: boolean) => {
      if (!on) setFound(null);
      return save({ on });
    },
    transcriptsTo: (transcripts: boolean) => {
      // What was found was found under the old choice; a search still in flight is dropped.
      asked.current += 1;
      setFound(null);
      return save({ transcripts });
    },
    chooseEmbedder: (embedder: api.KnowledgeEmbedder | null) => save({ embedder }),
    reindex: () => press(api.knowledgeReindex()),
    search: async (query: string) => {
      const mine = ++asked.current;
      if (query.trim() === "") return setFound(null);
      try {
        const next = await api.knowledgeSearch(query);
        if (mine !== asked.current) return;
        setFound(next);
        setSaid(null);
      } catch (error) {
        if (mine === asked.current) setSaid(describeError(error));
      }
    },
  };
}
