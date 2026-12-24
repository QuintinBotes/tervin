/**
 * Clarify on a spec-kit feature (spec 032 US4): the button opens a sheet holding every byte Tervin
 * would send, and Send starts that and nothing else. What the agent asks comes back as questions
 * of the feature, read with it.
 */

import { useEffect, useRef, useState } from "react";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";

export function useClarify(specId: string, onStarted: () => void) {
  const [sheet, setSheet] = useState<api.ClarifySheet | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState<"reading" | "starting" | null>(null);
  // The newest ask or press: an answer to an older one, or for a feature left since, is dropped.
  const turn = useRef(0);
  useEffect(() => () => { turn.current += 1; }, []);

  const show = (next: api.ClarifySheet | null, why: string | null, doing: typeof busy = null) => {
    setSheet(next);
    setProblem(why);
    setBusy(doing);
  };
  async function ask(profile?: string) {
    const mine = ++turn.current;
    // The last sheet goes at once: its Send would start the profile that was just left.
    show(null, null, "reading");
    try {
      const next = await api.clarifySheet(specId, profile);
      if (mine === turn.current) show(next, null);
    } catch (error) {
      if (mine === turn.current) show(null, describeError(error));
    }
  }
  async function send(id: string) {
    const mine = ++turn.current;
    show(null, null, "starting");
    try {
      await api.clarifyRun(id);
      useWorkspace.getState().pushNotice(t("clarify.started"));
      if (mine === turn.current) {
        show(null, null);
        onStarted();
      }
    } catch (error) {
      // These two say themselves what may be running; any other started nothing.
      const code = (error as { code?: string } | null)?.code ?? "";
      const why = ["launch_persistence", "process_unconfirmed"].includes(code)
        ? describeError(error)
        : t("clarify.notStarted", { reason: describeError(error) });
      if (mine === turn.current) show(null, why);
      else useWorkspace.getState().pushNotice(why);
    }
  }

  return {
    ask: sheet || busy ? null : () => void ask(),
    said: busy && t(busy === "reading" ? "clarify.reading" : "clarify.starting"),
    problem,
    sheet: sheet && {
      lines: [
        t("clarify.sends", { profile: sheet.profile, model: sheet.model ?? t("judge.model.own") }),
        ...sheet.lines,
      ],
      picker: {
        label: t("clarify.profile"), placeholder: sheet.profile, value: sheet.profile_id,
        groups: [{ label: t("clarify.profile"), rows: sheet.profiles.map(({ id, name, unmet }) =>
          ({ id, label: name, ...(unmet ? { unavailable: unmet } : {}) })) }],
        onChange: (id: string) => void ask(id),
      },
      prompt: sheet.prompt,
      onSend: () => void send(sheet.id),
      onCancel: () => { turn.current += 1; show(null, null); },
    },
  };
}
