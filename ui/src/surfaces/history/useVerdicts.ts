/**
 * History's list of verdicts (spec 011 T005): the open project's, newest first, from
 * `verdict_recent`, searched here. Every word is in `lib/strings.ts`; the rows are drawn by
 * `design/tervin/Verdicts.tsx`.
 */

import { useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { dayLabel, formatClock } from "../../lib/time";

const OUTCOME: Record<api.Verdict, Parameters<typeof t>[0]> = {
  approve: "verdicts.outcome.approve",
  send_back: "verdicts.outcome.sendBack",
  reject: "verdicts.outcome.reject",
};

/** Who gave it: a person at this machine, or the name the record gives whatever acted. */
function who(actor: api.VerdictEntry["actor"]): string {
  if (actor.kind === "person") return t("verdicts.who.person");
  const named = actor.runtime_id ?? actor.tool ?? actor.rule_id ?? actor.stored_name;
  return typeof named === "string" && named !== "" ? named : actor.kind.replace(/_/g, " ");
}

export interface VerdictRow {
  id: string;
  task: string;
  title: string;
  outcome: string;
  verdict: api.Verdict;
  note: string | null;
  who: string;
  when: string;
  at: string;
}

function row(entry: api.VerdictEntry): VerdictRow {
  return {
    id: entry.id,
    task: entry.task_key,
    title: entry.task_title,
    outcome: t(OUTCOME[entry.verdict]),
    verdict: entry.verdict,
    note: entry.note,
    who: who(entry.actor),
    when: `${dayLabel(entry.created_at)} ${formatClock(entry.created_at)}`,
    at: entry.created_at,
  };
}

type Read = { list: api.VerdictList } | { problem: string } | null;

export function useVerdicts() {
  const project = useWorkspace((s) => s.environment?.project_root ?? null);
  const switches = useWorkspace((s) => s.projectSwitches);
  const [read, setRead] = useState<Read>(null);
  const [query, setQuery] = useState("");
  const current = useRef(0);

  // The list is the project's it was read for, so it goes during render when the project
  // changes, as Usage's board figures do.
  const here = `${switches}\u0000${project ?? ""}`;
  const [drawnAt, setDrawnAt] = useState(here);
  if (here !== drawnAt) {
    setDrawnAt(here);
    setRead(null);
    setQuery("");
  }

  useEffect(() => {
    // Both say when to read and neither what: the host scopes the read to its own project.
    void project;
    void switches;
    const mine = ++current.current;
    void api.verdictRecent().then(
      (list) => mine === current.current && setRead({ list }),
      (error: unknown) => mine === current.current && setRead({ problem: describeError(error) }),
    );
    const live = current;
    return () => { live.current++; };
  }, [project, switches]);

  if (read === null) return { state: "reading" as const, sentence: t("verdicts.reading") };
  if ("problem" in read) return { state: "unread" as const, sentence: read.problem };
  const { list } = read;
  const all = list.verdicts.map(row);
  const needle = query.trim().toLowerCase();
  const rows = needle === ""
    ? all
    : all.filter((r) => [r.task, r.title, r.outcome, r.note ?? "", r.who].some((field) => field.toLowerCase().includes(needle)));
  const said = (n: number, key: Parameters<typeof t>[0]) => (n > 0 ? [t(key, { n })] : []);
  return {
    state: all.length === 0 ? ("empty" as const) : ("read" as const),
    // "None stored" only when nothing was left out: unreadable rows are verdicts too.
    sentence: all.length === 0 ? t(list.unreadable + list.unscoped > 0 ? "verdicts.noneListed" : "verdicts.none")
      : all.length < list.total ? t("verdicts.capped", { shown: all.length, n: list.total })
        : t("verdicts.total", { n: list.total }),
    notes: [...said(list.unreadable, "verdicts.unreadable"), ...said(list.unscoped, "verdicts.unscoped")],
    rows,
    query,
    onQuery: setQuery,
    count: needle === "" ? null : t("verdicts.matching", { k: rows.length, n: all.length }),
    noMatch: needle === "" || rows.length > 0 ? null
      : all.length < list.total ? t("verdicts.noMatch.capped", { shown: all.length })
        : t("verdicts.noMatch"),
  };
}
