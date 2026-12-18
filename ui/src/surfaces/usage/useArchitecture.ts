import { useCallback, useState } from "react";
import { create } from "zustand";
import { paneWriteRefusal, writeToPane } from "../../components/TerminalPane";
import * as api from "../../lib/api";
import { describeError, useWorkspace } from "../../lib/store";
import { t } from "../../lib/strings";
import { useHostRead } from "../review/useHostRead";

interface Diagnosis {
  project: string;
  busy: boolean;
  last: api.UnknotDiagnosis | null;
  problem: string | null;
}

// Returning from the pane must not cost a second recorded run. Keep one answer in
// this window, scoped to the visit to the project that produced it.
const useDiagnosis = create<Diagnosis>(() => ({ project: "", busy: false, last: null, problem: null }));

export function useArchitecture() {
  const architecture = useHostRead(api.unknotArchitecture);
  const project = useWorkspace((s) => `${s.projectSwitches}\u0000${s.environment?.project_root ?? ""}`);
  const result = useDiagnosis();
  const current = result.project === project ? result : null;

  async function diagnose() {
    if (current?.busy) return;
    useDiagnosis.setState({ project, busy: true, problem: null, last: current?.last ?? null });
    try {
      const last = await api.unknotDiagnose();
      if (useDiagnosis.getState().project === project) useDiagnosis.setState({ last, busy: false });
    } catch (error) {
      if (useDiagnosis.getState().project === project) {
        useDiagnosis.setState({ problem: describeError(error), busy: false });
      }
    }
  }

  return { architecture, current, diagnose };
}

export function useFinding(id: string) {
  const [open, setOpen] = useState(false);
  const read = useCallback(() => api.unknotExplain(id), [id]);
  const explanation = useHostRead(open ? read : null);
  // Only an Unknot finding id may become shell text. The host accepts up to twelve digits.
  const command = /^F-[0-9]{1,12}$/.test(id) ? t("unknot.accept", { id }) : null;

  function fill() {
    if (!command) return;
    const { tabs, activeTabId, pushNotice, setSurface } = useWorkspace.getState();
    const pane = tabs.find((tab) => tab.id === activeTabId)?.activePaneId;
    const wrote = pane ? writeToPane(pane, command) : null;
    if (wrote !== "written") {
      pushNotice(wrote === null ? t("ledger.fill.noPane") : paneWriteRefusal(wrote, t("ledger.fill.noShell")));
      return;
    }
    setSurface("terminal");
  }

  return { explanation, open, toggle: () => setOpen(!open), command, fill };
}

export function answerText(value: unknown): string {
  if (value == null || (typeof value === "string" && !value.trim())
    || (typeof value === "object" && Object.keys(value).length === 0)) return t("unknot.noAnswer");
  return typeof value === "string" ? value : JSON.stringify(value);
}

export function alternatives(value: unknown): string[] {
  return (Array.isArray(value) ? value : [value]).map((item: unknown) =>
    answerText(item && typeof item === "object" && "id" in item ? item.id : item));
}
