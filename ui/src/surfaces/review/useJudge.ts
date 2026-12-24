/**
 * An arena's judge in Review (spec 031 US4): Ask a judge opens a sheet holding every byte Tervin
 * would send, Send starts that and nothing else, and what came back is drawn as one agent's
 * opinion. Nothing here can pick a lane or record a verdict.
 */

import { useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { short } from "./usePullRequest";

/** With its date: a test seen to pass at 14:02 last week is not one seen today. */
const when = (iso: string) => new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" });
const modelOf = (model: string | null) => model ?? t("judge.model.own");

/** What was seen of the test a criterion names, in one lane's own commands. */
export function criterionLine({ text, test_name, seen }: api.CriterionSeen): string {
  const test = test_name ?? "";
  if (seen.kind === "no_test") return t("criterion.noTest", { text });
  if (seen.kind === "not_seen") return t("criterion.notSeen", { text, test });
  return t(seen.kind === "passed" ? "criterion.passed" : "criterion.failed",
    { text, test, command: seen.command, time: when(seen.at) });
}

function sheetLane(lane: api.JudgeSheet["lanes"][number]): string {
  const letter = lane.letter.toUpperCase();
  const beside = lane.uncommitted === null ? t("judge.lane.unread")
    : lane.uncommitted > 0 ? t("judge.lane.uncommitted", { n: lane.uncommitted }) : null;
  return [
    lane.left_out ? t("judge.lane.out", { letter, why: lane.left_out })
      : t("judge.lane.files", { letter, tip: short(lane.tip ?? ""), n: lane.files.length, files: lane.files.join(", ") }),
    ...(beside ? [beside] : []),
  ].join("; ");
}

export function useJudge({ task, review, open, here, reread }: {
  task: string | null;
  review: api.ArenaReview | null;
  /** Whether a lane is still to be picked, which is the only time an opinion can be asked for. */
  open: boolean;
  /** The project and its switch, so an answer about the last one is dropped. */
  here: string;
  reread: () => void;
}) {
  const key = `${here}\u0000${task ?? ""}`;
  const [held, setHeld] = useState<{ key: string; sheet: api.JudgeSheet | null; problem: string | null; busy: "reading" | "starting" | null } | null>(null);
  // Dropped as the Task changes: coming back asks again rather than drawing a sheet from before.
  if (held && held.key !== key) setHeld(null);
  const now = held?.key === key ? held : null;
  // The newest ask or press: an answer to an older one is dropped.
  const turn = useRef(0);
  const read = useRef(reread);
  useEffect(() => { read.current = reread; });
  useEffect(() => () => { turn.current += 1; }, [key]);

  useEffect(() => {
    const listening = api.onArenaJudged(({ task_id, problem }) => {
      if (problem && task_id === task) setHeld({ key, sheet: null, problem, busy: null });
      else if (problem) useWorkspace.getState().pushNotice(problem);
      // Whichever Task it was: the listing holds them all, and choosing one does not read it again.
      read.current();
    }).catch(() => () => {});
    return () => void listening.then((stop) => stop());
  }, [key, task]);

  if (!task || !review) return null;

  async function ask(id: string, profile?: string) {
    const mine = ++turn.current;
    // The last sheet goes at once: its Send would start the profile that was just left.
    setHeld({ key, sheet: null, problem: null, busy: "reading" });
    try {
      const sheet = await api.arenaJudgeSheet(id, profile);
      if (mine === turn.current) setHeld({ key, sheet, problem: null, busy: null });
    } catch (error) {
      if (mine === turn.current) setHeld({ key, sheet: null, problem: describeError(error), busy: null });
    }
  }
  async function run(sheet: api.JudgeSheet) {
    const mine = ++turn.current;
    setHeld({ key, sheet: null, problem: null, busy: "starting" });
    let problem: string | null = null;
    try {
      await api.arenaJudgeRun(sheet.id);
    } catch (error) {
      // The agent started and only its record was not saved: it is running, and its end will be said.
      // One not seen to end may be running too.
      problem = ["launch_persistence", "process_unconfirmed"].includes((error as { code?: string } | null)?.code ?? "")
        ? describeError(error)
        : t("judge.notStarted", { reason: describeError(error) });
    }
    if (mine === turn.current) setHeld({ key, sheet: null, problem, busy: null });
    else if (problem) useWorkspace.getState().pushNotice(problem);
    read.current();
  }

  const tips = new Map(review.lanes.map((lane) => [lane.letter, lane.tip]));
  const sheet = now?.sheet ?? null;
  return {
    ask: open && !review.judging && !sheet && !now?.busy ? { label: t("judge.ask"), onPress: () => void ask(task) } : null,
    said: now?.busy === "reading" ? t("judge.asking") : now?.busy === "starting" ? t("judge.starting")
      : review.judging ? t("judge.running") : null,
    problem: now?.problem ?? null,
    sheet: open && sheet && !review.judging ? {
      lines: [t("judge.sends", { profile: sheet.profile, model: modelOf(sheet.model) }), t("judge.held"), t("judge.beside"), t("judge.opinion")],
      picker: {
        label: t("judge.profile"), placeholder: sheet.profile, value: sheet.profile_id,
        groups: [{ label: t("judge.profile"), rows: sheet.profiles.map(({ id, name, unmet }) =>
          ({ id, label: name, ...(unmet ? { unavailable: unmet } : {}) })) }],
        onChange: (id: string) => void ask(task, id),
      },
      lanes: sheet.lanes.map((lane) => ({ letter: lane.letter, line: sheetLane(lane) })),
      prompt: sheet.prompt,
      onSend: () => void run(sheet),
      onCancel: () => { turn.current += 1; setHeld(null); },
    } : null,
    opinions: review.opinions.map((opinion) => ({
      id: opinion.thread_id,
      by: `${t("judge.by", { profile: opinion.profile_name, model: modelOf(opinion.model) })} · ${when(opinion.at)}`,
      shown: t("judge.shown", { lanes: opinion.shown.map(({ letter, tip }) =>
        t("judge.shown.lane", { letter: letter.toUpperCase(), tip: short(tip) })).join(", ") }),
      moved: opinion.shown.flatMap(({ letter, tip }) => {
        const at = tips.get(letter) ?? null;
        if (at === tip) return [];
        return [t(at ? "judge.moved" : "judge.unread", { letter: letter.toUpperCase() })];
      }),
      answer: opinion.answer,
      problem: opinion.problem,
    })),
  };
}
